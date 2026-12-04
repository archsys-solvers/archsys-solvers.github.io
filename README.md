# archsys-solvers.github.io

Official organization portal and apex landing page for **[archsys-solvers](https://github.com/archsys-solvers)**.

* **Live Website:** [https://archsys-solvers.github.io/](https://archsys-solvers.github.io/)
* **Flagship Solvers Documentation:** [https://archsys-solvers.github.io/data-oriented-solver/](https://archsys-solvers.github.io/data-oriented-solver/)
* **Contact & Inquiries:** [ahmed.ezzouine@um5r.ac.ma](mailto:ahmed.ezzouine@um5r.ac.ma)

## Activity refresh

The portal displays `data/activity.json` immediately and checks for public repository changes about every two and a half minutes while open. It checks public membership about every five minutes. **Sync now** checks both. If GitHub limits the public API, the live site can still pick up a newer snapshot from the public `main` branch.

After `.github/workflows/activity.yml` is included on `main`, GitHub Actions refreshes the snapshot on portal pushes and every five minutes when GitHub runs the schedule. You can also run **Actions → Refresh organization activity → Run workflow**. A trusted organization webhook relay can request a refresh with the `organization-activity` repository dispatch event.

For the full accepted member roster and outside collaborators on public repositories, add `ORG_ACTIVITY_TOKEN` under **Settings → Secrets and variables → Actions** in this repository. Use an owner-created fine-grained token for `archsys-solvers` with read access to organization **Members** and repository **Metadata**, scoped to the public repositories. The workflow can refresh public data with `GITHUB_TOKEN` alone. [GitHub token setup](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#creating-a-fine-grained-personal-access-token) · [Collaborator permissions](https://docs.github.com/en/rest/collaborators/collaborators#list-repository-collaborators)
