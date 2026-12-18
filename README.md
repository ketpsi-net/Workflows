# Workflows

Shared GitHub Actions for the KetPsi repositories: reusable workflows and composite actions for testing, publishing
NuGet packages and publishing release notes (to GitHub Releases and to the website).

Repository: `ketpsi-net/Workflows`. Callers reference a major tag, e.g. `@v2`.

## Contents

### Reusable workflows (`.github/workflows/`)

| Workflow | What it does |
|---|---|
| [`branch-flow.yml`](.github/workflows/branch-flow.yml) | Says whether a pull request's checks should run under the `feature → dev → release/* → main` flow. Promotion PRs skip. Output: `should-run`. |
| [`dotnet-tests.yml`](.github/workflows/dotnet-tests.yml) | Builds and tests (listed projects or the whole solution), TRX check report, merged Cobertura coverage with a minimum, optional pack. |
| [`dotnet-aot-smoke.yml`](.github/workflows/dotnet-aot-smoke.yml) | Publishes an app with Native AOT per framework, fails on IL2xxx/IL3xxx warnings, runs the binary. |
| [`nuget-pack.yml`](.github/workflows/nuget-pack.yml) | Verifies the tag, packs packages in dependency order (each restores the earlier ones from a local feed) and uploads them as one artifact. |
| [`npm-ci.yml`](.github/workflows/npm-ci.yml) | Runs install, typecheck, test and build commands of an npm repository, in order. |
| [`npm-pack.yml`](.github/workflows/npm-pack.yml) | Verifies the tag, builds and tests, checks every package version equals the tag, packs the packages in order and uploads the tarballs. |
| [`release-notes.yml`](.github/workflows/release-notes.yml) | Publishes the tag's notes from `release_notes.md` as the GitHub release, then tells the website to import it. |

### Composite actions (`actions/`)

| Action | What it does |
|---|---|
| [`verify-release-tag`](actions/verify-release-tag/action.yml) | Stable tags on the tip of `main`, `-preview.N` tags on the tip of a release branch, tag equal to `<Version>` in `version.props`. |
| [`nuget-pack`](actions/nuget-pack/action.yml) | Builds helper projects (generators), packs a project at the tag's version. Outputs `package-path`, `package-id`. |
| [`nuget-publish`](actions/nuget-publish/action.yml) | Downloads the `nuget-pack` artifact, logs in with trusted publishing (`NuGet/login`) and pushes the packages in order. |
| [`npm-publish`](actions/npm-publish/action.yml) | Publishes the `npm-pack` tarballs in order with npm trusted publishing and provenance; skips published versions, prereleases go to `next`. |
| [`nuget-push`](actions/nuget-push/action.yml) | Pushes a package with `--skip-duplicate`. |
| [`nuget-wait`](actions/nuget-wait/action.yml) | Polls the flat container API until a version is served. |
| [`github-release`](actions/github-release/action.yml) | Extracts one version's notes and creates the GitHub release (keeps an existing one unless `overwrite`). |

They are usable on their own: `uses: ketpsi-net/Workflows/actions/nuget-wait@v2`.

## Using it in a package repository

Replace the repository's `deploy.workflow.yml` and `unit-tests.workflow.yml` with callers of these workflows, then
delete its `.github/workflows/actions/` folder. A deploy workflow:

```yaml
on:
  push:
    tags: ['*.*.*', '*.*.*-preview.*']

jobs:
  pack:
    uses: ketpsi-net/Workflows/.github/workflows/nuget-pack.yml@v2
    with:
      # One project per line, in dependency order; after "|" the projects to build first.
      packages: |
        src/KetPsi.Mediator.Abstractions/KetPsi.Mediator.Abstractions.csproj
        src/KetPsi.Mediator/KetPsi.Mediator.csproj | src/KetPsi.Mediator.Generator/KetPsi.Mediator.Generator.csproj

  # Trusted publishing: this job must be in this repository's own workflow file (see below).
  push:
    needs: pack
    runs-on: self-hosted
    permissions:
      id-token: write
    steps:
      - uses: ketpsi-net/Workflows/actions/nuget-publish@v2
        with:
          nuget-user: ${{ vars.NUGET_USER }}

  release-notes:
    needs: push
    uses: ketpsi-net/Workflows/.github/workflows/release-notes.yml@v2
    permissions:
      contents: write
    with:
      website-repository: ${{ vars.WEBSITE_REPOSITORY }}
    secrets:
      website-token: ${{ secrets.WEBSITE_DISPATCH_TOKEN }}
```

A reusable workflow can only narrow the caller's permissions, so a calling job must grant what the workflow needs
(`dotnet-tests.yml`: `checks: write`, `pull-requests: write`; `release-notes.yml`: `contents: write`).

## NuGet trusted publishing

No API key is stored. Right before pushing, [`NuGet/login`](https://github.com/NuGet/login) exchanges the job's GitHub
OIDC token for a nuget.org API key that is valid for one hour.

nuget.org checks the token's `job_workflow_ref` claim: the workflow file that defines the job must be in the policy's
repository. A job defined in a reusable workflow of this repository carries `ketpsi-net/Workflows/...` and is
rejected, so packing is shared (`nuget-pack.yml`) but the push runs in a job of the package repository's own
`deploy.workflow.yml`, through the `nuget-publish` action (a composite action runs inside the caller's job).

On nuget.org, signed in as the account that owns the packages (*Account → Trusted Publishing*), add one GitHub Actions
policy per package repository:

| Field | Value |
|---|---|
| Repository Owner | `ketpsi-net` |
| Repository | the package repository, e.g. `KetPsi.Mediator` |
| Workflow File | `deploy.workflow.yml` (file name only) |
| Environment | empty |

A policy covers every package of the owner it is created for. A new policy is temporary for 7 days and becomes
permanent after its first successful publish.

Set the variable (not secret) `NUGET_USER` to the nuget.org user name that created the policies (not the e-mail).
The `NUGET_API_KEY` and `NUGET_SOURCE` secrets are no longer used; delete them, and revoke the key on nuget.org, once a
release has gone through.

## npm packages

Same split as NuGet: `npm-pack.yml` builds and packs, and the publish runs in a job of the package repository's own
deploy workflow through the `npm-publish` action, because npm trusted publishing names that workflow file.

```yaml
on:
  push:
    tags: ['*.*.*', '*.*.*-preview.*']

jobs:
  pack:
    uses: ketpsi-net/Workflows/.github/workflows/npm-pack.yml@v2
    with:
      commands: |
        npm ci
        npm run typecheck
        npm test
        npm run build
      # One folder per line, in publishing order; after "|" a command to run before packing that folder.
      packages: |
        packages/core
        packages/ui

  publish:
    needs: pack
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - uses: ketpsi-net/Workflows/actions/npm-publish@v2
```

- **GitHub-hosted runner:** npm trusted publishing and provenance don't support self-hosted runners, so the `publish`
  job must use `ubuntu-latest` (the action fails early otherwise). The npm workflows default to `ubuntu-latest` too.
- **npmjs.com setup:** on each package's *Settings → Trusted publishing*, add GitHub Actions with organization
  `ketpsi-net`, the repository, workflow file `deploy.workflow.yml` and no environment. A package must exist on the
  registry before a trusted publisher can be added, so publish a new package's first version by hand.
- **Versions and dist-tags:** every package's `package.json` version must equal the tag (a leading `v` is ignored).
  Prereleases are published under `next`, releases under `latest`. Versions already on the registry are skipped.
- Provenance needs a public source repository.

## Release notes → website

```
tag pushed ─► nuget-pack.yml ─► push (nuget-publish) ─► release-notes.yml
                                                          ├─ github-release: notes of the tag from release_notes.md → GitHub release
                                                          └─ website: repository_dispatch "release-published" { repository, tag }
                                                                        │
website repo: .github/workflows/release-notes.yml ◄─────────────────────┘
  downloads the product's GitHub Releases → tools/releases/import-github-releases.mjs --repository --version
  → web/content/releases/<product>/<version>.md → content build check → commit to main → runs web.yml (deploy)
```

`release_notes.md` may be either layout:

- **One release per file:** `# KetPsi.Mediator 3.0.0` and the notes below it. The title must name the tagged version,
  so stale notes fail the release instead of being published under the wrong version.
- **Changelog:** `## 3.0.2`, `## 2.0.0 (unreleased)`, … The tagged version's section is taken, and its `###`
  headings become `##`.

If a GitHub release already exists for the tag (for example, written by hand), it is kept and the website imports it.

### One-time setup

1. **This repository** is public (or, if private, *Settings → Actions → General → Access* allows the `ketpsi-net`
   repositories). Tag it with the major version (`git tag v2 && git push origin v2`); move that tag forward for compatible changes and start a new major (`v3`) for breaking ones.
2. **Organization `ketpsi-net`** (or each package repository):
   - variable `WEBSITE_REPOSITORY` = `<owner>/<website repository>`;
   - secret `WEBSITE_DISPATCH_TOKEN` = a fine-grained personal access token with access to **only** the website
     repository and **Contents: Read and write** (needed for `repository_dispatch`);
   - variable `NUGET_USER` and the nuget.org policies (see [NuGet trusted publishing](#nuget-trusted-publishing)).
3. **Website repository:** `.github/workflows/release-notes.yml` is in place, and *Settings → Actions → General →
   Workflow permissions* allows *Read and write*.
4. **New product:** add it to the website's `content/releases/products.yml` and to the `products` map in
   `tools/releases/import-github-releases.mjs`.

To re-send a release by hand, run **release-notes** in the website repository's Actions tab with the repository and tag.

## Developing

`ci.yml` lints every workflow with actionlint and runs `node --test "actions/**/*.test.js"`.
Move the major tag only after a caller has run the change from a branch ref (`@my-branch`).
