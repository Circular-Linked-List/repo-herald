import { beforeEach, describe, expect, it, vi } from 'vitest'

const ctx = vi.hoisted(() => ({
  eventName: '',
  payload: {} as Record<string, unknown>,
  repo: { owner: 'acme', repo: 'app' },
}))
const inputs = vi.hoisted(() => ({}) as Record<string, string>)
const paginate = vi.hoisted(() => vi.fn())

vi.mock('@actions/core', () => ({
  getInput: (name: string) => inputs[name] ?? '',
  setSecret: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
  setFailed: vi.fn(),
}))
vi.mock('@actions/github', () => ({
  context: ctx,
  getOctokit: () => ({ paginate, rest: { actions: { listJobsForWorkflowRunAttempt: {} } } }),
}))

import * as core from '@actions/core'
import { run } from '../src/main.js'

const repository = { full_name: 'acme/app', html_url: 'https://github.com/acme/app' }
const pushPayload = {
  ref: 'refs/heads/main',
  compare: 'https://github.com/acme/app/compare/a...b',
  commits: [{ id: 'a'.repeat(40), message: 'hello', url: 'https://c/1', author: { name: 'alice' } }],
  pusher: { name: 'alice' },
  repository,
}
const workflowRun = (conclusion: string | null) => ({
  workflow_run: {
    id: 42,
    name: 'CI',
    run_number: 7,
    run_attempt: 2,
    conclusion,
    html_url: 'https://github.com/acme/app/actions/runs/42',
    head_branch: 'main',
    head_sha: 'b'.repeat(40),
    repository,
  },
})

const fetchMock = vi.fn()
const sentTo = () => fetchMock.mock.calls.map(([url]) => url)
const sentBody = () => JSON.parse(fetchMock.mock.calls[0][1].body)

beforeEach(() => {
  vi.clearAllMocks()
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetchMock)
  paginate.mockResolvedValue([{ name: 'test', html_url: 'https://j/1', conclusion: 'failure' }])
  for (const k of Object.keys(inputs)) delete inputs[k]
  Object.assign(inputs, {
    'push-webhook': 'https://discord.test/push',
    'ci-failure-webhook': 'https://discord.test/ci',
    'github-token': 'token',
  })
})

describe('run', () => {
  it('sends push events to the push webhook without pings', async () => {
    Object.assign(ctx, { eventName: 'push', payload: pushPayload })
    await run()
    expect(sentTo()).toEqual(['https://discord.test/push'])
    expect(sentBody().embeds[0].title).toBe('[acme/app:main] 1 new commit')
    expect(sentBody().allowed_mentions).toEqual({ parse: [] })
    expect(core.setSecret).toHaveBeenCalledWith('https://discord.test/push')
    expect(core.setFailed).not.toHaveBeenCalled()
  })

  it.each(['failure', 'timed_out', 'startup_failure', 'cancelled'])(
    'sends a %s run to the CI webhook with its failed jobs',
    async (conclusion) => {
      Object.assign(ctx, { eventName: 'workflow_run', payload: workflowRun(conclusion) })
      await run()
      expect(sentTo()).toEqual(['https://discord.test/ci'])
      expect(paginate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ run_id: 42, attempt_number: 2 }))
      expect(sentBody().embeds[0].fields.at(-1)).toEqual({ name: 'Failed jobs', value: '[test](https://j/1)' })
    },
  )

  it.each(['success', 'skipped', 'neutral', null])('ignores a %s run', async (conclusion) => {
    Object.assign(ctx, { eventName: 'workflow_run', payload: workflowRun(conclusion) })
    await run()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(paginate).not.toHaveBeenCalled()
  })

  it('still notifies when the job list cannot be read', async () => {
    paginate.mockRejectedValue(new Error('Resource not accessible by integration'))
    Object.assign(ctx, { eventName: 'workflow_run', payload: workflowRun('failure') })
    await run()
    expect(core.warning).toHaveBeenCalledWith(expect.stringContaining('actions: read'))
    expect(sentTo()).toEqual(['https://discord.test/ci'])
    expect(sentBody().embeds[0].fields.map((f: { name: string }) => f.name)).not.toContain('Failed jobs')
    expect(core.setFailed).not.toHaveBeenCalled()
  })

  it('skips an event whose webhook is not set', async () => {
    delete inputs['ci-failure-webhook']
    Object.assign(ctx, { eventName: 'workflow_run', payload: workflowRun('failure') })
    await run()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(core.info).toHaveBeenCalledWith('ci-failure-webhook is not set; skipping.')
    expect(core.setFailed).not.toHaveBeenCalled()
  })

  it('warns on unsupported events', async () => {
    Object.assign(ctx, { eventName: 'pull_request', payload: {} })
    await run()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(core.warning).toHaveBeenCalled()
  })

  it('fails the step when Discord rejects the message', async () => {
    fetchMock.mockResolvedValue(new Response('{"message":"Unknown Webhook"}', { status: 404 }))
    Object.assign(ctx, { eventName: 'push', payload: pushPayload })
    await run()
    expect(core.setFailed).toHaveBeenCalledWith('Discord webhook returned 404: {"message":"Unknown Webhook"}')
  })
})
