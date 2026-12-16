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
  activity.js              Snapshot refresh, offline fallback, and timeline feed
  organization.js          Language chart, repository cards, and community directory renderer
  hub.js                   KPI counters, section navigation, and scroll reveal
data/
  activity.json            Pre-built public organization snapshot
scripts/
  fetch_activity.py        Atomic snapshot builder using GitHub GraphQL and REST APIs
```

## Activity updates

The dashboard loads `data/activity.json` from the site and checks it every five minutes while the page is visible. **Refresh** checks for a newer published copy immediately. Visitors make no GitHub API requests. If a request fails or returns an older file, the dashboard keeps the newest valid snapshot it has seen, using `generated_at` to compare versions. Browser storage also preserves that copy across reloads when available.

When enabled, the **Refresh organization activity** workflow collects data with GitHub credentials on a five-minute schedule. If collection or publication is delayed or disabled, Refresh can only show the last published data.

If GitHub limits collection, the scheduled job keeps the last successful activity and its timestamp. It publishes a temporary `api_limit` notice with a UTC reset or retry time in Unix seconds. The dashboard also handles limits on the activity file itself. It shows a reset time only when one is provided. Otherwise it shows the next retry time. The page retries automatically when visible and online.

## Local development

Serve the directory with any static HTTP server:

```sh
python3 -m http.server 8080
```

To rebuild `data/activity.json` locally using an authenticated `gh` CLI session:

```sh
python3 scripts/fetch_activity.py
```
