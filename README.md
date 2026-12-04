# archsys-solvers.github.io

Public engineering activity dashboard and organization portal for **[archsys-solvers](https://github.com/archsys-solvers)**.

* **Live dashboard:** [https://archsys-solvers.github.io/](https://archsys-solvers.github.io/)
* **Solver documentation:** [https://archsys-solvers.github.io/data-oriented-solver/](https://archsys-solvers.github.io/data-oriented-solver/)
* **GitHub organization:** [https://github.com/archsys-solvers](https://github.com/archsys-solvers)
* **Contact:** [ahmed.ezzouine@um5r.ac.ma](mailto:ahmed.ezzouine@um5r.ac.ma)

## What is on the dashboard

* **Commit activity scatter chart:** Plots public commits by date and UTC hour across `7 days`, `30 days` (default), `12 weeks`, and `All time`, with repository filtering, keyboard navigation, and click-to-inspect commit cards linking directly to GitHub.
* **Activity overview &amp; contribution telemetry:** Six organization totals (repositories, commits, pull requests, issues, members, followers) above a full-width emerald contribution chart with `30D`, `60D`, `90D`, `6M`, and `1Y` windows.
* **Language &amp; repository breakdown:** Byte-accurate language distribution across all public repositories alongside 12-month commit rankings.
* **Searchable activity timeline:** Filterable log of commits, pull requests, merges, and issues by repository, contributor, date slice, or search text.
* **Repositories &amp; people directory:** Repository cards with CI status, branch/tag counts, and language breakdown, plus founder, contributor, member, and follower directories.

## Project layout

```text
index.html                 Page structure and SVG icon sprite
assets/
  activity.css             Layout, hero, scatter card, overview, and responsive rules
  feed.css                 Contribution telemetry chart and activity timeline styles
  organization.css         Language breakdown, repository cards, and people directory styles
  commit-chart.js          Canvas commit scatter plot and multi-repository legend organizer
  activity.js              Snapshot loader, ETag-cached live GitHub sync, and timeline feed
  organization.js          Language chart, repository cards, and community directory renderer
  hub.js                   KPI counters, section navigation, and scroll reveal
data/
  activity.json            Pre-built public organization snapshot
scripts/
  fetch_activity.py        Atomic snapshot builder using GitHub GraphQL and REST APIs
```

## Live sync &amp; rate-limit handling

The site renders `data/activity.json` on first paint with zero GitHub API calls required. In the background (every 10 minutes while open, or immediately when clicking **Sync now**), `assets/activity.js` checks public GitHub REST endpoints using cached `ETag` (`If-None-Match`) headers. Endpoints that return `304 Not Modified` cost zero requests against GitHub's unauthenticated rate limit, and only repositories with newer `pushed_at` timestamps fetch incremental branch commits and language totals.

## Local development

Serve the directory with any static HTTP server:

```sh
python3 -m http.server 8080
```

To rebuild `data/activity.json` locally using an authenticated `gh` CLI session:

```sh
python3 scripts/fetch_activity.py
```
