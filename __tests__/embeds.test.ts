import { describe, expect, it } from 'vitest'
import { buildCiFailureEmbed, buildPushEmbed, type Commit, type PushPayload, type WorkflowRun } from '../src/embeds.js'

const repository = { full_name: 'acme/app', html_url: 'https://github.com/acme/app' }

const commit = (i: number, message = `commit ${i}\n\nbody`): Commit => ({
  id: `${i}`.padStart(40, 'a'),
  message,
  url: `https://github.com/acme/app/commit/${i}`,
  timestamp: '2026-12-15T10:00:00Z',
  author: { name: `dev${i}` },
})

const push = (over: Partial<PushPayload> = {}): PushPayload => ({
  ref: 'refs/heads/main',
  compare: 'https://github.com/acme/app/compare/a...b',
  commits: [commit(1)],
  head_commit: commit(1),
  pusher: { name: 'alice' },
  sender: { login: 'alice', avatar_url: 'https://avatars/alice', html_url: 'https://github.com/alice' },
  repository,
  ...over,
})

describe('buildPushEmbed', () => {
  it('lists a single commit with sha, first line and author', () => {
    const e = buildPushEmbed(push())!
    expect(e.title).toBe('[acme/app:main] 1 new commit')
    expect(e.url).toBe('https://github.com/acme/app/compare/a...b')
    expect(e.description).toBe('[`aaaaaaa`](https://github.com/acme/app/commit/1) commit 1 — dev1')
    expect(e.author).toEqual({ name: 'alice', url: 'https://github.com/alice', icon_url: 'https://avatars/alice' })
  })

  it('caps the list at 10 commits', () => {
    const commits = Array.from({ length: 12 }, (_, i) => commit(i + 1))
    const e = buildPushEmbed(push({ commits }))!
    const lines = e.description!.split('\n')
    expect(e.title).toBe('[acme/app:main] 12 new commits')
    expect(lines).toHaveLength(11)
    expect(lines[10]).toBe('…and 2 more commits')
  })

  it('keeps slashes in branch names', () => {
    expect(buildPushEmbed(push({ ref: 'refs/heads/feature/x' }))!.title).toBe('[acme/app:feature/x] 1 new commit')
  })

  it('truncates long commit messages', () => {
    const e = buildPushEmbed(push({ commits: [commit(1, 'x'.repeat(300))] }))!
    expect(e.description).toContain(`${'x'.repeat(99)}… — dev1`)
  })

  it('announces a tag push', () => {
    const e = buildPushEmbed(push({ ref: 'refs/tags/v1.2.0', commits: [], created: true }))!
    expect(e.title).toBe('[acme/app] New tag: v1.2.0')
    expect(e.url).toBe('https://github.com/acme/app/tree/v1.2.0')
    expect(e.description).toContain('commit 1')
  })

  it('announces a new branch without new commits', () => {
    const e = buildPushEmbed(push({ ref: 'refs/heads/dev', commits: [], created: true }))!
    expect(e.title).toBe('[acme/app] New branch: dev')
    expect(e.url).toBe('https://github.com/acme/app/tree/dev')
  })

  it('announces a branch moved back without new commits', () => {
    const e = buildPushEmbed(push({ commits: [], created: false }))!
    expect(e.title).toBe('[acme/app:main] Branch reset to aaaaaaa')
    expect(e.url).toBe('https://github.com/acme/app/tree/main')
    expect(e.description).toBe('[`aaaaaaa`](https://github.com/acme/app/commit/1) commit 1 — dev1')
  })

  it('falls back to `after` when a reset has no head commit', () => {
    const e = buildPushEmbed(push({ commits: [], head_commit: null, after: 'c'.repeat(40) }))!
    expect(e.title).toBe('[acme/app:main] Branch reset to ccccccc')
    expect(e.description).toBeUndefined()
  })

  it('skips deletions', () => {
    expect(buildPushEmbed(push({ deleted: true, commits: [], head_commit: null }))).toBeNull()
    expect(buildPushEmbed(push({ ref: 'refs/tags/v1', deleted: true, commits: [] }))).toBeNull()
  })
})

const run = (over: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id: 42,
  name: 'CI',
  run_number: 7,
  run_attempt: 1,
  conclusion: 'failure',
  html_url: 'https://github.com/acme/app/actions/runs/42',
  head_branch: 'main',
  head_sha: 'b'.repeat(40),
  head_commit: { message: 'fix things\n\ndetails', author: { name: 'Bob' } },
  actor: { login: 'bob' },
  triggering_actor: { login: 'carol' },
  updated_at: '2026-12-15T10:05:00Z',
  repository,
  ...over,
})

describe('buildCiFailureEmbed', () => {
  it('shows the run, branch, commit, author and trigger', () => {
    const e = buildCiFailureEmbed(run())
    expect(e.title).toBe('[acme/app] CI #7 failure')
    expect(e.url).toBe('https://github.com/acme/app/actions/runs/42')
    expect(e.fields).toEqual([
      { name: 'Branch', value: 'main', inline: true },
      { name: 'Author', value: 'Bob', inline: true },
      { name: 'Triggered by', value: 'carol', inline: true },
      { name: 'Commit', value: '[`bbbbbbb`](https://github.com/acme/app/commit/' + 'b'.repeat(40) + ') fix things' },
    ])
  })

  it('lists only failed, timed out and cancelled jobs', () => {
    const e = buildCiFailureEmbed(run(), [
      { name: 'lint', html_url: 'https://j/1', conclusion: 'success' },
      { name: 'test', html_url: 'https://j/2', conclusion: 'failure' },
      { name: 'e2e', html_url: 'https://j/3', conclusion: 'timed_out' },
      { name: 'deploy', html_url: null, conclusion: 'skipped' },
      { name: 'build', html_url: null, conclusion: 'cancelled' },
    ])
    expect(e.fields!.at(-1)).toEqual({ name: 'Failed jobs', value: '[test](https://j/2)\n[e2e](https://j/3)\nbuild' })
  })

  it('omits the job field when the job list is unavailable', () => {
    expect(buildCiFailureEmbed(run()).fields!.map((f) => f.name)).not.toContain('Failed jobs')
  })

  it('keeps the job field within the 1024 character limit', () => {
    const jobs = Array.from({ length: 30 }, (_, i) => ({
      name: `job-${i}-${'n'.repeat(100)}`,
      html_url: `https://github.com/acme/app/actions/runs/42/job/${1e9 + i}`,
      conclusion: 'failure',
    }))
    const value = buildCiFailureEmbed(run(), jobs).fields!.at(-1)!.value
    expect(value.length).toBeLessThanOrEqual(1024)
    expect(value).toMatch(/…and \d+ more$/)
  })

  it('falls back when commit details are missing', () => {
    const e = buildCiFailureEmbed(run({ head_commit: null, head_branch: null, triggering_actor: null }))
    expect(e.fields!.map((f) => f.value)).toEqual(['—', '—', 'bob', expect.stringMatching(/^\[`bbbbbbb`\]\(.+\)$/)])
  })
})
