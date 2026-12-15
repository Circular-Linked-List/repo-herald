import * as core from '@actions/core'
import * as github from '@actions/github'
import {
  buildCiFailureEmbed,
  buildPushEmbed,
  FAILURE_CONCLUSIONS,
  type Embed,
  type Job,
  type PushPayload,
  type WorkflowRun,
} from './embeds.js'

export async function run(): Promise<void> {
  try {
    const { eventName, payload } = github.context
    if (eventName !== 'push' && eventName !== 'workflow_run') {
      core.warning(`Unsupported event "${eventName}"; only push and workflow_run are handled.`)
      return
    }

    const inputName = eventName === 'push' ? 'push-webhook' : 'ci-failure-webhook'
    const webhook = core.getInput(inputName)
    if (!webhook) {
      core.info(`${inputName} is not set; skipping.`)
      return
    }
    core.setSecret(webhook)

    let embed: Embed | null
    if (eventName === 'push') {
      embed = buildPushEmbed(payload as unknown as PushPayload)
    } else {
      const wr = payload.workflow_run as WorkflowRun
      embed =
        wr.conclusion && FAILURE_CONCLUSIONS.includes(wr.conclusion)
          ? buildCiFailureEmbed(wr, await listJobs(wr))
          : null
    }

    if (!embed) {
      core.info('Nothing to notify for this event.')
      return
    }
    await send(webhook, embed)
    core.info('Notification sent to Discord.')
  } catch (err) {
    core.setFailed(err instanceof Error ? err.message : String(err))
  }
}

async function listJobs(wr: WorkflowRun): Promise<Job[] | undefined> {
  try {
    const octokit = github.getOctokit(core.getInput('github-token'))
    const { owner, repo } = github.context.repo
    return await octokit.paginate(octokit.rest.actions.listJobsForWorkflowRunAttempt, {
      owner,
      repo,
      run_id: wr.id,
      attempt_number: wr.run_attempt ?? 1,
      per_page: 100,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    core.warning(`Could not list jobs of run ${wr.id} (the workflow needs "actions: read"): ${msg}`)
    return undefined
  }
}

async function send(webhook: string, embed: Embed): Promise<void> {
  const res = await fetch(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // Never ping anyone because of text that came from a commit message.
    body: JSON.stringify({ embeds: [embed], allowed_mentions: { parse: [] } }),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`Discord webhook returned ${res.status}: ${await res.text()}`)
}
