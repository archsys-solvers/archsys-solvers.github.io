#!/usr/bin/env python3
"""Build the public portal snapshot from GitHub REST and GraphQL, atomically."""
from __future__ import annotations

import argparse
import calendar
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from http.client import HTTPException
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

ORG = "archsys-solvers"
OWNER = "ahmedez-zouine"
PORTAL = f"{ORG}.github.io"
CONTACT = "ahmed.ezzouine@um5r.ac.ma"
ORCID = "https://orcid.org/0009-0006-3939-0642"
X_URL = "https://x.com/AHMED_EZZ0UINE"
FOUNDER_BIO = "Scientific Computing Engineer"
OWNER_ALIASES = {"ahmed ez-zouine", "ahmed ezzouine", "azouine", "ubuntu"}
ACTION_BOTS = {"github-actions[bot]", "github-actions"}
META_REPOS = {".github", PORTAL}
REPO_DESCRIPTIONS = {
    ".github": "Organization profile, architecture benchmark summaries, and shared configuration for archsys-solvers.",
    PORTAL: "Public engineering activity hub, repository telemetry dashboard, and organization portal for archsys-solvers.",
}
OUT = Path(__file__).resolve().parents[1] / "data" / "activity.json"
API = "https://api.github.com"
ACTOR = "login avatarUrl url"
PAGE = "pageInfo { hasNextPage endCursor }"
GUARD = "databaseId nameWithOwner isPrivate visibility"
COMMIT_STAT_LIMIT = 20
EMAIL = re.compile(r"[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.I)
PHONE = re.compile(r"(?<![\w/.])(?:\+\d{1,3}[ .()-]*)?(?:\(\d{2,4}\)[ .-]*|\d{2,4}[ .-])\d{2,4}[ .-]\d{3,4}(?![\w/.])|(?<![\w/.])\+\d{9,15}\b")
PUBLICATION = re.compile(
    r"\b(?:Elsevier|Journal of Computer Languages|COLA|ACM Transactions|"
    r"peer[ -]review(?:ed)?|under review|manuscripts?)\b", re.I)
SECRET = re.compile(r"\b(?:gh[pousr]_[a-zA-Z0-9_]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b")
REDACTED = "Details available on GitHub."


def clean(value):
    """Apply the portal's public-copy rules to free text, never to identity keys."""
    if not value:
        return ""
    lines = []
    for line in value.replace("\u2013", "-").replace("\u2014", "-").splitlines():
        if PUBLICATION.search(line):
            lines.append(REDACTED)
            continue
        line = EMAIL.sub(lambda m: CONTACT if m[0].lower() == CONTACT else "[email omitted]", line)
        lines.append(SECRET.sub("[credential omitted]", PHONE.sub("[contact omitted]", line)))
    return "\n".join(lines).strip()


def iso(value):
    return value.strftime("%Y-%m-%dT%H:%M:%SZ")


def utc_iso(value):
    if not value:
        return None
    dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return iso(dt.astimezone(timezone.utc))


def actor(raw, fallback=None):
    raw = raw or {}
    return {"login": clean(raw.get("login") or fallback or "Unknown author"),
            "avatar": raw.get("avatarUrl") or raw.get("avatar_url"),
            "url": raw.get("html_url") or (raw.get("url") if raw.get("avatarUrl") else None)}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        # Never forward a credential or follow a repository transfer.
        return None


class GraphQLUnavailable(RuntimeError):
    """A credential may have public REST access without GraphQL repository access."""


class RateLimited(RuntimeError):
    """Only public timing data may be included with the last good snapshot."""

    def __init__(self, headers):
        now = int(time.time())
        reset = headers.get("X-RateLimit-Reset", "")
        reset = int(reset) if reset.isdecimal() else 0
        delay = headers.get("Retry-After", "")
        try:
            retry = now + int(delay) if delay.isdecimal() else int(parsedate_to_datetime(delay).timestamp())
        except (ValueError, TypeError, OverflowError):
            retry = 0
        if reset > now and reset >= retry:
            self.notice = {"reset_at": reset}
        else:
            self.notice = {"retry_at": retry if retry > now else now + 300}
        super().__init__("GitHub API limit reached")


class GitHub:
    def __init__(self, token):
        self.token = token
        self.opener = build_opener(NoRedirect())

    def request(self, path, params=None, body=None, *, public=False):
        url = API + path + ("?" + urlencode(params) if params else "")
        headers = {"Accept": "application/vnd.github+json", "User-Agent": "archsys-public-activity",
                   "X-GitHub-Api-Version": "2022-11-28"}
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        payload = json.dumps(body).encode() if body is not None else None
        if payload:
            headers["Content-Type"] = "application/json"
        req = Request(url, headers=headers, data=payload)
        for attempt in range(3):
            try:
                with self.opener.open(req, timeout=60) as response:
                    result = json.load(response)
                    if path == "/graphql" and any(e.get("type") == "RATE_LIMITED" for e in result.get("errors") or []):
                        raise RateLimited(response.headers)
                    return result, response.headers
            except HTTPError as exc:
                if exc.code == 429 or (exc.code == 403 and (
                        exc.headers.get("X-RateLimit-Remaining") == "0" or exc.headers.get("Retry-After"))):
                    raise RateLimited(exc.headers) from exc
                if public and self.token and body is None and exc.code in (403, 404) and exc.headers.get("X-RateLimit-Remaining") != "0":
                    return GitHub(None).request(path, params)
                if exc.code not in (500, 502, 503, 504) or attempt == 2:
                    raise
                time.sleep(max(2 ** attempt, min(int(exc.headers.get("Retry-After", "0")), 60)))
            except (TimeoutError, URLError, HTTPException):
                if attempt == 2:
                    raise
                time.sleep(2 ** attempt)

    def get(self, path, params=None, *, public=False):
        return self.request(path, params, public=public)[0]

    def pages(self, path, params=None, *, public=False):
        result, page = [], 1
        while True:
            data, headers = self.request(path, {**(params or {}), "per_page": 100, "page": page}, public=public)
            result.extend(data)
            if 'rel="next"' not in headers.get("Link", ""):
                return result
            page += 1

    def optional(self, path, params=None, *, pages=False, public=False):
        try:
            return (self.pages if pages else self.get)(path, params, public=public)
        except HTTPError as exc:
            if exc.code in (400, 401, 403, 404) and exc.headers.get("X-RateLimit-Remaining") != "0":
                return None
            raise

    def connection(self, repo, declarations, variables, selection, path):
        query = ("query($org:String!, $repo:String!, $after:String" + declarations + "){"
                 "repository(owner:$org,name:$repo){" + GUARD + " " + selection + "}}")
        args = dict(org=ORG, repo=repo["name"], after=None, **variables)
        while True:
            try:
                result = self.request("/graphql", body={"query": query, "variables": args})[0]
            except HTTPError as exc:
                if exc.code == 400:
                    try:
                        time.sleep(1)
                        result = self.request("/graphql", body={"query": query, "variables": args})[0]
                    except HTTPError as retry_exc:
                        if retry_exc.code in (400, 401, 403, 404) and retry_exc.headers.get("X-RateLimit-Remaining") != "0":
                            raise GraphQLUnavailable from retry_exc
                        raise
                elif exc.code in (401, 403, 404) and exc.headers.get("X-RateLimit-Remaining") != "0":
                    raise GraphQLUnavailable from exc
                else:
                    raise
            if result.get("errors"):
                # Messages can contain privileged response values. Log only the error class.
                types = {e.get("type", "query error") for e in result["errors"]}
                if types <= {"NOT_FOUND", "FORBIDDEN", "INSUFFICIENT_SCOPES", "UNAUTHORIZED"}:
                    raise GraphQLUnavailable
                raise RuntimeError(f"GraphQL {repo['name']} {path}: {', '.join(sorted(types))}")
            node = result["data"]["repository"]
            if not node:
                raise GraphQLUnavailable
            if (node["isPrivate"] is not False or node["visibility"] != "PUBLIC"
                    or node["databaseId"] != repo["id"]
                    or node["nameWithOwner"].lower() != repo["full_name"].lower()):
                raise RuntimeError("Repository visibility or identity changed. Retry the snapshot.")
            connection = node
            for key in path.split("."):
                connection = connection[key]
            yield from connection["nodes"]
            page = connection["pageInfo"]
            if not page["hasNextPage"]:
                return
            if not page["endCursor"] or page["endCursor"] == args["after"]:
                raise RuntimeError("GitHub did not advance the pagination cursor.")
            args["after"] = page["endCursor"]


def client():
    candidates = [(name, os.environ.get(name)) for name in ("ORG_ACTIVITY_TOKEN", "GITHUB_TOKEN")]
    if not os.getenv("GITHUB_ACTIONS"):
        try:
            proc = subprocess.run(["gh", "auth", "token", "--hostname", "github.com"],
                                  capture_output=True, text=True, timeout=12, check=False)
            if proc.returncode == 0:
                candidates.append(("gh auth token", proc.stdout.strip()))
        except (OSError, subprocess.TimeoutExpired):
            pass
    for name, token in candidates:
        if token:
            api = GitHub(token)
            try:
                api.get(f"/orgs/{ORG}", public=True)
            except HTTPError as exc:
                if exc.code == 401:
                    continue
                raise
            print(f"Using {name} for the public snapshot.", flush=True)
            return api
    raise RuntimeError("GitHub authentication is required. Sign in with gh auth login or set a workflow secret.")


def public_repos(api):
    rows = api.pages(f"/orgs/{ORG}/repos", {"type": "public", "sort": "full_name"}, public=True)
    return [r for r in rows if r.get("private") is False and r.get("visibility") == "public"
            and r["owner"]["login"].lower() == ORG
            and r["full_name"].lower() == (ORG + "/" + r["name"]).lower()]


HISTORY = """
object(oid:$tip) { ... on Commit { history(first:75,after:$after) {
    nodes { oid message committedDate url additions deletions
        parents { totalCount } author { name email user { LOGIN_FIELDS } } }
    PAGINATION
} } }
""".replace("LOGIN_FIELDS", ACTOR).replace("PAGINATION", PAGE)


def branch_history(api, repo):
    selection = 'refs(refPrefix:"refs/heads/",first:100,after:$after){ nodes{name target{oid}} ' + PAGE + '}'
    heads = list(api.connection(repo, "", {}, selection, "refs"))
    heads.sort(key=lambda h: (h["name"] != repo["default_branch"], h["name"]))
    commits, tips = {}, {}
    for head in heads:
        tip = head["target"]["oid"]
        if tip not in tips:
            hashes = []
            for c in api.connection(repo, ",$tip:GitObjectID!", {"tip": tip}, HISTORY, "object.history"):
                hashes.append(c["oid"])
                commits.setdefault(c["oid"], dict(c, branches=[]))
            tips[tip] = hashes
        for sha in tips[tip]:
            commits[sha]["branches"].append(clean(head["name"]))
    return commits


PULLS = """
pullRequests(first:75,after:$after) { nodes {
    number title state url createdAt updatedAt closedAt mergedAt
    author { LOGIN_FIELDS } mergedBy { LOGIN_FIELDS } reviews { totalCount }
    additions deletions changedFiles headRefName baseRefName headRepository { isPrivate visibility }
} PAGINATION }
""".replace("LOGIN_FIELDS", ACTOR).replace("PAGINATION", PAGE)


def pull_events(api, repo):
    for p in api.connection(repo, "", {}, PULLS, "pullRequests"):
        source = p.get("headRepository")
        if source and (source["isPrivate"] is not False or source["visibility"] != "PUBLIC"):
            continue
        yield dict(type="pr", repo=repo["name"], title=clean(p["title"]), number=p["number"],
                   ref=f"#{p['number']}", url=p["url"], author=actor(p["author"]), state=p["state"].lower(),
                   date=p["mergedAt"] or p["closedAt"] or p["createdAt"], created_at=p["createdAt"],
                   updated_at=p["updatedAt"], closed_at=p["closedAt"], merged_at=p["mergedAt"],
                   merged_by=actor(p["mergedBy"]) if p["mergedBy"] else None, head=clean(p["headRefName"]),
                   base=clean(p["baseRefName"]), reviews=p["reviews"]["totalCount"], changed_files=p["changedFiles"],
                   additions=p["additions"], deletions=p["deletions"])


def issue_events(api, repo, path):
    for i in api.pages(path + "/issues", {"state": "all"}, public=True):
        if "pull_request" in i:
            continue
        yield dict(type="issue", repo=repo["name"], title=clean(i["title"]), number=i["number"],
                   ref=f"#{i['number']}", url=i["html_url"], author=actor(i["user"]), state=i["state"],
                   date=i["closed_at"] or i["created_at"], created_at=i["created_at"], updated_at=i["updated_at"],
                   closed_at=i["closed_at"], comments=i["comments"], assignees=[actor(u) for u in i["assignees"]],
                   labels=[{"name": clean(lab["name"]), "color": lab["color"]} for lab in i["labels"]])


def publication_events(api, repo, path):
    for rel in api.pages(path + "/releases", public=True):
        if rel.get("draft") is False and rel["published_at"]:
            yield dict(type="release", repo=repo["name"], ref=clean(rel["tag_name"]),
                       title=clean(rel["name"] or rel["tag_name"]), body=clean(rel.get("body")),
                       date=utc_iso(rel["published_at"]), url=rel["html_url"], author=actor(rel["author"]))
    for m in api.pages(path + "/milestones", {"state": "all"}, public=True):
        yield dict(type="milestone", repo=repo["name"], ref=f"#{m['number']}", number=m["number"],
                   title=clean(m["title"]), date=utc_iso(m["closed_at"] or m["created_at"]), url=m["html_url"],
                   author=actor(m["creator"]), state=m["state"], created_at=utc_iso(m["created_at"]),
                   updated_at=utc_iso(m["updated_at"]), closed_at=utc_iso(m["closed_at"]), due_on=utc_iso(m["due_on"]))


def tag_events(api, repo):
    selection = """
    refs(refPrefix:"refs/tags/",first:100,after:$after) { nodes { name target {
      ... on Tag { oid message tagger { date name email user { LOGIN_FIELDS } }
        target { oid ... on Commit { committedDate author { name email user { LOGIN_FIELDS } } } } }
      ... on Commit { oid committedDate author { name email user { LOGIN_FIELDS } } }
    } } PAGINATION }
    """.replace("LOGIN_FIELDS", ACTOR).replace("PAGINATION", PAGE)
    for ref in api.connection(repo, "", {}, selection, "refs"):
        target = ref["target"] or {}
        tagger = target.get("tagger") or {}
        inner = target.get("target") or {}
        raw_date = tagger.get("date") or target.get("committedDate") or inner.get("committedDate")
        date = utc_iso(raw_date)
        if not date:
            continue
        name = ref["name"]
        commit_sha = inner.get("oid") or (target.get("oid") if "committedDate" in target else None)
        git_author = tagger if (tagger.get("user") or tagger.get("email") or tagger.get("name")) else (
            target.get("author") or inner.get("author") or {}
        )
        raw_msg = clean(target.get("message"))
        body = "" if raw_msg == clean(name) else raw_msg
        url = repo["html_url"] + "/releases/tag/" + quote(name, safe="")
        yield dict(type="tag", repo=repo["name"], ref=clean(name), title=clean(name),
                   sha=commit_sha, body=body, date=date,
                   date_kind="tagged" if tagger.get("date") else "commit",
                   url=url, _git_author=git_author, author=actor(git_author.get("user"), git_author.get("name")))


def rest_commit(row):
    commit = row["commit"]
    return dict(oid=row["sha"], message=commit["message"], committedDate=commit["committer"]["date"],
                url=row["html_url"], author={**(commit.get("author") or {}), "user": row.get("author")},
                parents={"totalCount": len(row["parents"])}, additions=(row.get("stats") or {}).get("additions"),
                deletions=(row.get("stats") or {}).get("deletions"), branches=[])


def rest_history(api, repo, path):
    branches = api.pages(path + "/branches", public=True)
    branches.sort(key=lambda branch: (branch["name"] != repo["default_branch"], branch["name"]))
    commits, histories = {}, {}
    for branch in branches:
        tip = branch["commit"]["sha"]
        if tip not in histories:
            rows = api.pages(path + "/commits", {"sha": tip}, public=True)
            histories[tip] = [row["sha"] for row in rows]
            for row in rows:
                if row["sha"] not in commits:
                    commits[row["sha"]] = rest_commit(row)
        for sha in histories[tip]:
            commits[sha]["branches"].append(clean(branch["name"]))
    return commits


def line_counts(row):
    counts = {field: row.get(field) for field in ("additions", "deletions")}
    return counts if all(type(value) is int and value >= 0 for value in counts.values()) else None


def fill_commit_stats(api, results, previous):
    # REST commit lists omit stats. Reuse counts for the same repository ID and SHA.
    repo_ids = {repo["name"]: repo.get("id") for repo in previous.get("repos", [])}
    saved = {}
    for event in previous.get("events", []):
        repo_id = repo_ids.get(event.get("repo"))
        if event.get("type") == "commit" and repo_id is not None and (counts := line_counts(event)):
            saved[repo_id, event["sha"]] = counts

    pending = []
    for metadata, commits, _, _ in results:
        for sha, commit in commits.items():
            if line_counts(commit):
                continue
            counts = saved.get((metadata["id"], sha))
            if counts:
                commit.update(counts)
            else:
                pending.append((metadata["name"], sha, commit))

    pending.sort(key=lambda item: item[2]["committedDate"], reverse=True)
    for repo, sha, commit in pending[:COMMIT_STAT_LIMIT]:
        path = f"/repos/{ORG}/{quote(repo, safe='')}/commits/{quote(sha, safe='')}"
        try:
            detail, headers = api.request(path, {"per_page": 1}, public=True)
        except HTTPError as error:
            if error.code in (404, 409, 422) and error.headers.get("X-RateLimit-Remaining") != "0":
                continue
            print(f"Commit detail requests stopped (HTTP {error.code}).", flush=True)
            break
        except (URLError, TimeoutError):
            print("Commit detail requests stopped because GitHub was unavailable.", flush=True)
            break
        if detail.get("sha") == sha and (counts := line_counts(detail.get("stats") or {})):
            commit.update(counts)
        if int(headers.get("X-RateLimit-Remaining", "6")) <= 5:
            break


def rest_pulls(api, repo, path):
    for row in api.pages(path + "/pulls", {"state": "all"}, public=True):
        detail = path + f"/pulls/{row['number']}"
        p = api.get(detail, public=True)
        head = p["head"].get("repo")
        if head and (head.get("private") is not False or head.get("visibility", "public") != "public"):
            continue
        merged = p.get("merged_at")
        yield dict(type="pr", repo=repo["name"], title=clean(p["title"]), number=p["number"],
                   ref=f"#{p['number']}", url=p["html_url"], author=actor(p["user"]),
                   state="merged" if merged else p["state"], date=merged or p["closed_at"] or p["created_at"],
                   created_at=p["created_at"], updated_at=p["updated_at"], closed_at=p["closed_at"], merged_at=merged,
                   merged_by=actor(p["merged_by"]) if p.get("merged_by") else None, head=clean(p["head"]["ref"]),
                   base=clean(p["base"]["ref"]), reviews=len(api.pages(detail + "/reviews", public=True)),
                   changed_files=p["changed_files"], additions=p["additions"], deletions=p["deletions"])


def rest_tags(api, repo, path, commits):
    for tag in api.pages(path + "/tags", public=True):
        name = tag["name"]
        sha = tag["commit"]["sha"]
        commit = commits.get(sha) or rest_commit(api.get(path + "/commits/" + quote(sha, safe=""), public=True))
        git_author = commit.get("author") or {}
        yield dict(type="tag", repo=repo["name"], ref=clean(name), title=clean(name),
                   sha=sha, body="", date=utc_iso(commit["committedDate"]),
                   date_kind="commit", url=repo["html_url"] + "/releases/tag/" + quote(name, safe=""),
                   _git_author=git_author, author=actor(git_author.get("user"), git_author.get("name")))


def docs_link(api, repo, path):
    if not repo["has_pages"]:
        return None
    page = api.optional(path + "/pages", public=True)
    if page is not None:
        return page["html_url"] if page.get("public") is True else None
    # A public Pages homepage supplied by the repository owner is also usable.
    homepage = repo.get("homepage") or ""
    return homepage if urlsplit(homepage).hostname == PORTAL else None


def collect_repo(api, repo):
    name = repo["name"]
    path = "/repos/" + ORG + "/" + quote(name, safe="")
    print(f"Reading public repository {name}", flush=True)
    detail = api.get(path, public=True)
    if (detail.get("private") is not False or detail.get("visibility") != "public"
            or detail["id"] != repo["id"] or detail["full_name"].lower() != repo["full_name"].lower()):
        raise RuntimeError("Repository identity changed before metadata collection.")
    try:
        commits = branch_history(api, detail)
        pulls = list(pull_events(api, detail))
        tags = list(tag_events(api, detail))
    except GraphQLUnavailable:
        print(f"Using public REST for {name} because GraphQL access is unavailable.", flush=True)
        commits = rest_history(api, detail, path)
        pulls = list(rest_pulls(api, detail, path))
        tags = list(rest_tags(api, detail, path, commits))
    issues = list(issue_events(api, repo, path))
    publications = list(publication_events(api, repo, path))
    releases = [e for e in publications if e["type"] == "release"]
    milestones = [e for e in publications if e["type"] != "release"]
    releases_by_ref = {rel["ref"]: rel for rel in releases if rel.get("ref")}
    merged_tags = []
    for t in tags:
        rel = releases_by_ref.pop(t["ref"], None)
        if rel:
            rel_title = rel["title"] if rel.get("title") and rel["title"] != t["ref"] else t["title"]
            t = {
                **t,
                "title": rel_title,
                "body": rel.get("body") or t.get("body") or "",
                "url": rel.get("url") or t["url"],
                "is_release": True,
                "released_at": rel.get("date"),
            }
            if rel.get("author") and rel["author"].get("url"):
                t["author"] = rel["author"]
        merged_tags.append(t)
    unmatched_releases = list(releases_by_ref.values())

    def latest(rows):
        if rows:
            e = max(rows, key=lambda row: row["date"])
            return {"name": e["ref"] or e["title"], "title": e["title"], "url": e["url"], "date": e["date"], "type": "release" if e.get("is_release") else e["type"]}

    runs = api.optional(path + "/actions/runs", {"per_page": 1}, public=True)
    ci = None
    ci_status = "available" if runs is not None else "unavailable"
    if runs and runs["workflow_runs"]:
        run = runs["workflow_runs"][0]
        source = run.get("head_repository")
        if (run["repository"].get("private") is False and run["repository"]["id"] == repo["id"]
                and (not source or source.get("private") is False)):
            ci = {"name": clean(run["name"]), "status": run["conclusion"] or run["status"], "url": run["html_url"]}
        else:
            ci_status = "unavailable"
    licence = detail.get("license") or {}
    raw_desc = clean(detail.get("description"))
    if not raw_desc or raw_desc.lower().startswith("dsc of "):
        raw_desc = REPO_DESCRIPTIONS.get(name, raw_desc)
    metadata = dict(id=detail["id"], name=name, url=repo["html_url"], description=raw_desc,
                    created_at=detail["created_at"],
                    languages=api.get(path + "/languages", public=True), topics=[clean(t) for t in detail["topics"]],
                    license=licence.get("spdx_id") if licence.get("spdx_id") != "NOASSERTION" else licence.get("name"),
                    default_branch=clean(detail["default_branch"]), stars=detail["stargazers_count"],
                    forks=detail["forks_count"], watchers=detail["subscribers_count"], issues=len(issues),
                    open_issues=sum(i["state"] == "open" for i in issues), prs=len(pulls),
                    open_prs=sum(p["state"] == "open" for p in pulls), merges=sum(p["state"] == "merged" for p in pulls),
                    commits=len(commits), tags=len(merged_tags) + len(unmatched_releases), pushed_at=detail["pushed_at"],
                    archived=detail["archived"], fork=detail["fork"], docs_url=docs_link(api, repo, path), ci=ci, ci_status=ci_status,
                    latest_release=latest(releases) or latest(merged_tags), latest_tag=latest(merged_tags))
    outside = api.optional(path + "/collaborators", {"affiliation": "outside"}, pages=True)
    return metadata, commits, pulls + issues + milestones + unmatched_releases + merged_tags, outside


def members(api):
    viewer = api.optional(f"/user/memberships/orgs/{ORG}")
    rows, admins, access = None, None, "public"
    if viewer and viewer.get("state") == "active":
        rows = api.optional(f"/orgs/{ORG}/members", {"role": "all"}, pages=True)
        admins = api.optional(f"/orgs/{ORG}/members", {"role": "admin"}, pages=True) if rows is not None else None
        if rows is not None:
            access = "available" if admins is not None else "partial"
    if rows is None:
        rows = api.pages(f"/orgs/{ORG}/public_members", public=True)
    owners = {u["login"].lower() for u in admins or []} | {OWNER}
    return [{**actor(u), "role": "Owner" if u["login"].lower() in owners else ("Member" if admins is not None else None)} for u in rows], access


def identity_maps(results, public_people):
    # Match only unambiguous, GitHub-linked email addresses. A generic local name
    # shared by multiple authors is insufficient evidence of identity.
    emails = defaultdict(dict)
    names = defaultdict(dict)
    profiles = {p["login"].lower(): p for p in public_people}

    def record(mapping, key, profile):
        if key:
            mapping[key.strip().casefold()][profile["login"].lower()] = profile

    for _, commits, _, _ in results:
        for c in commits.values():
            git = c["author"] or {}
            if git.get("user"):
                who = actor(git["user"])
                if who["login"].lower() in ACTION_BOTS:
                    continue
                profiles[who["login"].lower()] = who
                record(emails, git.get("email"), who)
                record(names, git.get("name"), who)
    if OWNER in profiles:
        record(emails, CONTACT, profiles[OWNER])
    return emails, names, profiles


def resolve_author(git, emails, names, profiles):
    if git.get("user"):
        who = actor(git["user"])
        if who["login"].lower() in ACTION_BOTS and OWNER in profiles:
            return profiles[OWNER]
        return who
    email = (git.get("email") or "").strip().casefold()
    name = (git.get("name") or "").strip()
    if OWNER in profiles and (
        email.startswith("aez-zoui@")
        or name.casefold() in OWNER_ALIASES
        or name.casefold() in ACTION_BOTS
        or "github-actions[bot]" in email
    ):
        return profiles[OWNER]
    matching = emails.get(email, {})
    if len(matching) == 1:
        return next(iter(matching.values()))
    noreply = re.fullmatch(r"(?:\d+\+)?([\w-]+)@users\.noreply\.github\.com", email)
    if noreply and noreply[1] in profiles:
        return profiles[noreply[1]]
    matching = names.get(name.casefold(), {})
    if len(matching) == 1 and not email:
        return next(iter(matching.values()))
    return actor(None, name)


def normalize_bio(raw_bio):
    cleaned = clean(raw_bio)
    alnum = re.sub(r"[^A-Za-z0-9]", "", cleaned)
    return cleaned if len(alnum) >= 4 else FOUNDER_BIO


def user_location(api, login, cache):
    key = (login or "").lower()
    if not key or key not in cache:
        detail = api.optional("/users/" + quote(login, safe=""), public=True) if login else None
        cache[key] = detail or {}
    loc = clean((cache[key].get("location") or "").strip())
    return loc or None


def collect(api, previous):
    now = datetime.now(timezone.utc)
    last_day = calendar.monthrange(now.year - 1, now.month)[1]
    since = iso(now.replace(year=now.year - 1, day=min(now.day, last_day)))
    org = api.get(f"/orgs/{ORG}", public=True)
    registered = public_repos(api)
    found = api.get(f"/users/{OWNER}", public=True)
    user_cache = {OWNER: found}
    founder = dict(actor(found), name="Ahmed EZ-ZOUINE", role="Founder & Organization Owner",
                   bio=FOUNDER_BIO, location=user_location(api, OWNER, user_cache),
                   website=found.get("blog") or None, x=X_URL, orcid=ORCID, email=CONTACT)
    people, member_access = members(api)
    if member_access == "public":
        prev_vis = (previous.get("visibility") or {}).get("members")
        prev_members = previous.get("members") or []
        if prev_vis in ("available", "partial") and prev_members:
            merged = {}
            for p in prev_members:
                if p.get("login"):
                    merged[p["login"].lower()] = dict(p)
            for p in people:
                key = p["login"].lower()
                if key in merged:
                    merged[key].update({k: v for k, v in p.items() if v is not None})
                else:
                    merged[key] = dict(p)
            people = list(merged.values())
            member_access = prev_vis
    if all(p["login"].lower() != OWNER for p in people):
        people.append({**actor(found), "role": "Owner"})
    for p in people:
        p["location"] = user_location(api, p["login"], user_cache) or p.get("location")
    followers = [{**actor(u), "location": user_location(api, u["login"], user_cache)}
                 for u in api.pages(f"/users/{ORG}/followers", public=True)]
    results = [collect_repo(api, repo) for repo in registered]
    fill_commit_stats(api, results, previous)
    # Recheck visibility after collection and before serialization, using immutable IDs.
    allowed = {(r["id"], r["full_name"].lower()) for r in public_repos(api)}
    if allowed != {(r["id"], r["full_name"].lower()) for r in registered}:
        raise RuntimeError("Public repository inventory changed during the snapshot. Retry.")

    emails, names, profiles = identity_maps(results, people)
    repos, events, collaborators = [], [], {}
    authors, languages = Counter(), Counter()
    available = 0
    for metadata, commits, items, outside in results:
        for ev in items:
            git_author = ev.pop("_git_author", None)
            if git_author and not (ev.get("author") or {}).get("url"):
                ev["author"] = resolve_author(git_author, emails, names, profiles)
        metadata["commits_year"] = 0
        for field in ("additions", "deletions"):
            quantities = [c[field] for c in commits.values()]
            metadata[field] = None if None in quantities else sum(quantities)
        for sha, c in commits.items():
            who = resolve_author(c["author"] or {}, emails, names, profiles)
            key = who["login"].lower()
            profiles.setdefault(key, who)
            authors[key] += 1
            if c["committedDate"] >= since:
                metadata["commits_year"] += 1
            msg_lines = clean(c["message"]).split("\n")
            title = msg_lines[0].strip() if msg_lines else "Commit"
            body = "\n".join(msg_lines[1:]).strip()
            items.append(dict(type="commit", repo=metadata["name"], sha=sha, ref=sha[:7],
                              title=title or "Commit", body=body,
                              date=c["committedDate"], url=c["url"], author=who,
                              branch=c["branches"][0], branches=c["branches"], is_merge=c["parents"]["totalCount"] > 1,
                              additions=c["additions"], deletions=c["deletions"]))
        if outside is not None:
            available += 1
            for u in outside:
                login = u["login"].lower()
                if login in ACTION_BOTS or login.endswith("[bot]"):
                    continue
                collaborators[login] = {**actor(u), "location": user_location(api, u["login"], user_cache)}
        languages.update(metadata["languages"])
        repos.append(metadata)
        events.extend(items)

    repos.sort(key=lambda r: (r["name"] in META_REPOS, -r["commits_year"], -r["stars"], -r["commits"], r["name"].lower()))
    totals = {key: sum(r.get(key, 0) for r in repos) for key in ("stars", "forks", "watchers", "commits", "prs", "merges", "issues", "tags")}
    totals["repos"] = len(repos)
    totals["members"] = len(people)
    totals["contributors"] = len(authors)
    totals["followers"] = org["followers"]
    totals["merge_events"] = sum(
        1 for e in events if (e["type"] == "pr" and e.get("state") == "merged") or (e["type"] == "commit" and e.get("is_merge"))
    )
    heat = Counter(e["date"][:10] for e in events if e["date"] >= since)
    org_data = dict(login=org["login"], name=clean(org.get("name")) or org["login"], description=clean(org["description"]),
                    url=org["html_url"], avatar=org["avatar_url"], created_at=org["created_at"],
                    followers=org["followers"], public_repos=len(repos))
    collab_access = "available" if available == len(repos) else ("partial" if available else "unavailable")
    if collab_access != "available":
        prev_collab_vis = (previous.get("visibility") or {}).get("collaborators")
        if prev_collab_vis == "available":
            member_logins = {p["login"].lower() for p in people}
            for p in previous.get("collaborators") or []:
                login = (p.get("login") or "").lower()
                if login and login not in member_logins and login not in ACTION_BOTS and not login.endswith("[bot]"):
                    collaborators.setdefault(login, dict(p))
            collab_access = "available"
    return dict(schema_version=2, window_days=(now - datetime.fromisoformat(since.replace("Z", "+00:00"))).days,
                org=org_data, totals=totals, languages=dict(languages.most_common()), founder=founder,
                repos=repos, members=people, followers=followers,
                visibility=dict(members=member_access, collaborators=collab_access),
                collaborators=sorted(collaborators.values(), key=lambda p: p["login"].lower()),
                contributors=[{**profiles[key], "commits": num} for key, num in authors.most_common()],
                heatmap=dict(sorted(heat.items())), events=sorted(events, key=lambda e: (e["date"], e["url"]), reverse=True))


def publication_view(snapshot):
    """Detect independent changes so a scheduled refresh never keeps triggering itself."""
    # Entire histories including refresh commits still go into every published snapshot.
    view = {k: v for k, v in snapshot.items() if k not in {"generated_at", "repos", "events", "totals", "heatmap", "contributors"}}
    events = snapshot.get("events", [])
    view["events"] = [e for e in events if not (
        e["repo"] == PORTAL and e["type"] == "commit"
        and e["author"]["login"].lower() in (ACTION_BOTS | {OWNER})
        and e["title"] == "chore: refresh organization activity")]
    view["repos"] = []
    for repo in snapshot.get("repos", []):
        if repo["name"] == PORTAL:
            # The snapshot file also changes language byte counts for JSON if detected.
            repo = {k: v for k, v in repo.items() if k not in {"commits", "commits_year", "additions",
                                                               "deletions", "pushed_at", "ci"}}
        view["repos"].append(repo)
    return view


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scheduled", action="store_true", help="ignore refresh-only differences when deciding to publish")
    args = parser.parse_args()
    previous = json.loads(OUT.read_text()) if OUT.exists() else {}
    limit = previous.pop("api_limit", {})
    if args.scheduled and (limit.get("reset_at") or limit.get("retry_at") or 0) > time.time():
        print("Waiting for the GitHub API limit to clear.")
        return
    try:
        snapshot = collect(client(), previous)
    except RateLimited as error:
        if not args.scheduled or not previous.get("generated_at"):
            raise
        print("::warning::GitHub API limit reached. Keeping the previous activity snapshot.")
        write_snapshot({**previous, "api_limit": error.notice})
        return
    generated_at = previous.pop("generated_at", None)
    same = publication_view(previous) == publication_view(snapshot) if args.scheduled else previous == snapshot
    if same:
        if limit:
            write_snapshot({"generated_at": generated_at, **previous})
        print("Snapshot unchanged.")
        return
    write_snapshot({"generated_at": iso(datetime.now(timezone.utc)), **snapshot})


def write_snapshot(snapshot):
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=OUT.parent, delete=False) as tmp:
        json.dump(snapshot, tmp, ensure_ascii=False, separators=(",", ":"))
        tmp.write("\n")
        name = tmp.name
    os.chmod(name, 0o644)
    os.replace(name, OUT)
    print(f"Wrote {len(snapshot['repos'])} public repositories and {len(snapshot['events'])} timeline records.")


if __name__ == "__main__":
    try:
        main()
    except HTTPError as err:
        sys.exit(f"Snapshot failed ({err.code} on {err.url}): {err}")
    except (URLError, RuntimeError, TimeoutError) as err:
        sys.exit(f"Snapshot failed: {err}")
