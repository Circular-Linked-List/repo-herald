# Repo Herald

[English](README.md)

把 repository 狀態推送到 Discord 的 GitHub Action：

- **Push**：分支、推送者，以及每筆 commit（短 sha、訊息第一行、作者）
- **CI 失敗**：workflow、分支、commit、作者、觸發者，以及失敗的 job

Push 通知與 CI 失敗通知可以送到不同的 Discord 頻道。

> [!NOTE]
> 這是 **private** repo，只有 `Circular-Linked-List` 組織內的 private repo 能使用，而且本 repo 的 **Settings → Actions → General → Access** 必須設為 *Accessible from repositories in the 'Circular-Linked-List' organization*。

## 設定

### 1. 建立 Discord webhook

每個要推送的頻道各建一個：**伺服器設定 → 整合 → Webhook → 新 Webhook**，選擇頻道後按 **複製 Webhook 網址**。

### 2. 存成 repository secret

在要監看的 repo：**Settings → Secrets and variables → Actions → New repository secret**，例如：

| Secret | 值 |
|---|---|
| `DISCORD_PUSH_WEBHOOK` | 接收 push 通知頻道的 webhook |
| `DISCORD_CI_WEBHOOK` | 接收 CI 失敗通知頻道的 webhook |

兩種通知要送同一個頻道的話，兩個 input 傳同一個 secret 即可。

### 3. 新增 workflow

`.github/workflows/discord-notify.yml`：

```yaml
name: Discord notify

on:
  push:
  workflow_run:
    workflows: [CI]        # 要監看的 CI workflow 的 `name:`
    types: [completed]

permissions:
  actions: read            # 列出失敗的 job 用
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

| Input | 必填 | 預設 | 說明 |
|---|---|---|---|
| `push-webhook` | 否 | — | push 通知用的 Discord webhook URL。留空 = 不發 push 通知。 |
| `ci-failure-webhook` | 否 | — | CI 失敗通知用的 Discord webhook URL。留空 = 不發 CI 通知。 |
| `github-token` | 否 | `${{ github.token }}` | 用來列出失敗的 job，需要 `actions: read`。 |

## 會發哪些通知

**Push**（`push` 事件）

| 情況 | 是否通知 |
|---|---|
| 分支有新 commit | 是，最多列 10 筆，其餘顯示 `…and N more commits` |
| 推送 tag | 是，`New tag: <tag>` |
| 新建分支、沒有新 commit | 是，`New branch: <branch>` |
| 刪除分支或 tag | 否 |
| 既有分支移動但沒有新 commit（例如 force-push 回舊 commit） | 是，`Branch reset to <sha>` |

**CI 失敗**（`workflow_run` 事件）：run 的結果為 `failure`、`timed_out`、`startup_failure` 或 `cancelled` 時通知，其他結果略過。若無法讀取 job 清單（例如沒給 `actions: read`），仍會送出不含 job 清單的通知，並在 log 留下 warning。

## 注意事項

- `workflow_run` 只有在 workflow 檔位於**預設分支**時才會觸發。
- `workflows:` 要填 CI workflow 的 `name:`，不是檔名。
- 要過濾分支，直接用 GitHub 原生的 `on.push.branches` 與 `on.workflow_run.branches`。
- commit 訊息裡的 mention（`@everyone`、`@user`）不會 ping 任何人。

## 開發

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build    # 用 ncc 打包到 dist/；改完要連同 dist/ 一起 commit
```

`dist/` 沒更新時 CI 會失敗。發版時推一個 tag（例如 `v1.0.0`），再把 `v1` tag 移到同一個 commit。
