# Repo Herald

[繁體中文](README.zh_tw.md)

A GitHub Action that posts the status of a repository to Discord:

- **Push**: branch, pusher, and each commit (short sha, first line of the message, author)
- **CI failure**: workflow, branch, commit, author, who triggered it, and the failed jobs

Push and CI failure notifications can go to different Discord channels.

> [!NOTE]
> This is a **private** repository. Only private repositories in the `Circular-Linked-List` organization can use it, and only while **Settings → Actions → General → Access** is set to *Accessible from repositories in the 'Circular-Linked-List' organization*.

## Setup

### 1. Create Discord webhooks

For each channel you want to post to: **Server Settings → Integrations → Webhooks → New Webhook**, pick the channel, then **Copy Webhook URL**.

### 2. Store them as repository secrets

In the repository to watch: **Settings → Secrets and variables → Actions → New repository secret**, for example:

| Secret | Value |
|---|---|
| `DISCORD_PUSH_WEBHOOK` | webhook of the channel for push notifications |
| `DISCORD_CI_WEBHOOK` | webhook of the channel for CI failures |

To use one channel for both, pass the same secret to both inputs.

### 3. Add a workflow

`.github/workflows/discord-notify.yml`:

```yaml
name: Discord notify

on:
  push:
  workflow_run:
    workflows: [CI]        # the `name:` of the CI workflow(s) to watch
    types: [completed]

permissions:
  actions: read            # to list the failed jobs
  contents: read

jobs:
  notify:
    runs-on: ubuntu-latest
    steps:
      - uses: Circular-Linked-List/repo-herald@v1
        with:
          push-webhook: ${{ secrets.DISCORD_PUSH_WEBHOOK }}
          ci-failure-webhook: ${{ secrets.DISCORD_CI_WEBHOOK }}
```

## Inputs

| Input | Required | Default | Description |
|---|---|---|---|
| `push-webhook` | no | — | Discord webhook URL for push notifications. Empty = no push notifications. |
| `ci-failure-webhook` | no | — | Discord webhook URL for CI failure notifications. Empty = no CI notifications. |
| `github-token` | no | `${{ github.token }}` | Used to list the failed jobs. Needs `actions: read`. |

## What gets posted

**Push** (`push` event)

| Case | Posted? |
|---|---|
| Commits pushed to a branch | Yes, up to 10 commits listed, then `…and N more commits` |
| Tag pushed | Yes, `New tag: <tag>` |
| New branch with no new commits | Yes, `New branch: <branch>` |
| Branch or tag deleted | No |
| Existing branch moved with no new commits (e.g. force-push to an older commit) | Yes, `Branch reset to <sha>` |

**CI failure** (`workflow_run` event): posted when the run's conclusion is `failure`, `timed_out`, `startup_failure` or `cancelled`. Other conclusions are ignored. If the job list cannot be read (for example `actions: read` is missing), the notification is still sent without it and the step logs a warning.

## Notes

- `workflow_run` only fires when the workflow file is on the **default branch**.
- `workflows:` must match the `name:` of the CI workflow, not its file name.
- Filter branches with GitHub's own `on.push.branches` and `on.workflow_run.branches`.
- Mentions in commit messages (`@everyone`, `@user`) never ping anyone.

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build    # bundles to dist/ with ncc; commit dist/ with your change
```

CI fails if `dist/` is out of date. To release, push a tag such as `v1.0.0` and move the `v1` tag to it.
