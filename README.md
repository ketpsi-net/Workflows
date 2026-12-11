# Workflows

Shared GitHub Actions for the KetPsi repositories: reusable workflows and composite actions for testing, publishing
NuGet packages and publishing release notes (to GitHub Releases and to the website).

Repository: `ketpsi-net/Workflows`. Callers reference a major tag, e.g. `@v1`.

## Contents

### Reusable workflows (`.github/workflows/`)

| Workflow | What it does |
|---|---|
| [`branch-flow.yml`](.github/workflows/branch-flow.yml) | Says whether a pull request's checks should run under the `feature → dev → release/* → main` flow. Promotion PRs skip. Output: `should-run`. |
| [`dotnet-tests.yml`](.github/workflows/dotnet-tests.yml) | Builds and tests (listed projects or the whole solution), TRX check report, merged Cobertura coverage with a minimum, optional pack. |
| [`dotnet-aot-smoke.yml`](.github/workflows/dotnet-aot-smoke.yml) | Publishes an app with Native AOT per framework, fails on IL2xxx/IL3xxx warnings, runs the binary. |
| [`nuget-release.yml`](.github/workflows/nuget-release.yml) | Verifies the tag, then packs and pushes packages in up to three dependency stages, waiting for nuget.org between stages. |
| [`release-notes.yml`](.github/workflows/release-notes.yml) | Publishes the tag's notes from `release_notes.md` as the GitHub release, then tells the website to import it. |

### Composite actions (`actions/`)

| Action | What it does |
|---|---|
| [`verify-release-tag`](actions/verify-release-tag/action.yml) | Stable tags on the tip of `main`, `-preview.N` tags on the tip of a release branch, tag equal to `<Version>` in `version.props`. |
| [`nuget-pack`](actions/nuget-pack/action.yml) | Builds helper projects (generators), packs a project at the tag's version. Outputs `package-path`, `package-id`. |
| [`nuget-push`](actions/nuget-push/action.yml) | Pushes a package with `--skip-duplicate`. |
| [`nuget-wait`](actions/nuget-wait/action.yml) | Polls the flat container API until a version is served. |
| [`github-release`](actions/github-release/action.yml) | Extracts one version's notes and creates the GitHub release (keeps an existing one unless `overwrite`). |

They are usable on their own: `uses: ketpsi-net/Workflows/actions/nuget-wait@v1`.

## Using it in a package repository

Replace the repository's `deploy.workflow.yml` and `unit-tests.workflow.yml` with callers of these workflows, then
delete its `.github/workflows/actions/` folder. A deploy workflow:

```yaml
on:
  push:
    tags: ['*.*.*', '*.*.*-preview.*']

jobs:
  nuget:
    uses: ketpsi-net/Workflows/.github/workflows/nuget-release.yml@v1
    permissions:
      contents: read
      id-token: write
    with:
      nuget-user: ${{ vars.NUGET_USER }}
      stage1: '[{ "project": "src/KetPsi.Mediator.Abstractions/KetPsi.Mediator.Abstractions.csproj" }]'
      stage2: |
        [{ "project": "src/KetPsi.Mediator/KetPsi.Mediator.csproj",
           "build": "src/KetPsi.Mediator.Generator/KetPsi.Mediator.Generator.csproj" }]

  release-notes:
    needs: nuget
    uses: ketpsi-net/Workflows/.github/workflows/release-notes.yml@v1
    permissions:
      contents: write
    with:
      website-repository: ${{ vars.WEBSITE_REPOSITORY }}
    secrets:
      website-token: ${{ secrets.WEBSITE_DISPATCH_TOKEN }}
```

A reusable workflow can only narrow the caller's permissions, so a calling job must grant what the workflow needs
(`dotnet-tests.yml`: `checks: write`, `pull-requests: write`; `nuget-release.yml`: `id-token: write`;
`release-notes.yml`: `contents: write`).

## NuGet trusted publishing

`nuget-release.yml` holds no API key. Right before each push, [`NuGet/login`](https://github.com/NuGet/login)
exchanges the job's GitHub OIDC token for a nuget.org API key that is valid for one hour.

Setup on nuget.org, signed in as the account that owns the packages (*Account → Trusted Publishing*): add one GitHub
Actions policy per package repository:

| Field | Value |
|---|---|
| Repository Owner | `ketpsi-net` |
| Repository | the package repository, e.g. `KetPsi.Mediator` |
| Workflow File | `deploy.workflow.yml` (file name only) |
| Environment | empty |

A policy covers every package of the owner it is created for. A new policy is temporary for 7 days and becomes
permanent after its first successful publish.

The nuget.org docs don't say whether *Workflow File* is matched against the caller (`deploy.workflow.yml`) or against
this repository's `nuget-release.yml`, which runs the login (GitHub puts the latter in the token's
`job_workflow_ref` claim). If the first release's login step is rejected with a policy mismatch, add a second policy
with *Workflow File* `nuget-release.yml` and the same owner and repository, then re-run the failed jobs.

Set the organization variable `NUGET_USER` to the nuget.org user name (not the e-mail). The `NUGET_API_KEY` and
`NUGET_SOURCE` secrets are no longer used; delete them, and revoke the key on nuget.org, once a release has gone through.

## Release notes → website

```
tag pushed ─► nuget-release.yml ─► release-notes.yml
                                     ├─ github-release: notes of the tag from release_notes.md → GitHub release
                                     └─ website: repository_dispatch "release-published" { repository, tag }
                                                   │
website repo: .github/workflows/release-notes.yml ◄┘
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
   repositories). Tag it: `git tag v1 && git push origin v1`; move `v1` forward for compatible changes.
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
Tag `v1` only after a caller has run the change from a branch ref (`@my-branch`).
