// Pure builders for Discord embeds. Only the payload fields we read are typed.

export interface Commit {
  id: string
  message: string
  url: string
  timestamp?: string
  author: { name: string }
}

export interface PushPayload {
  ref: string
  after?: string
  created?: boolean
  deleted?: boolean
  compare?: string
  commits?: Commit[]
  head_commit?: Commit | null
  pusher?: { name?: string }
  sender?: { login?: string; avatar_url?: string; html_url?: string }
  repository: { full_name: string; html_url: string }
}

export interface WorkflowRun {
  id: number
  name: string
  run_number: number
  run_attempt?: number
  conclusion: string | null
  html_url: string
  head_branch: string | null
  head_sha: string
  head_commit?: { message: string; author?: { name?: string } } | null
  actor?: { login?: string } | null
  triggering_actor?: { login?: string } | null
  updated_at?: string
  repository: { full_name: string; html_url: string }
}

export interface Job {
  name: string
  html_url: string | null
  conclusion: string | null
}

export interface Embed {
  title: string
  url?: string
  description?: string
  color: number
  author?: { name: string; url?: string; icon_url?: string }
  fields?: { name: string; value: string; inline?: boolean }[]
  timestamp?: string
}

export const FAILURE_CONCLUSIONS = ['failure', 'timed_out', 'startup_failure', 'cancelled']
const FAILED_JOB_CONCLUSIONS = ['failure', 'timed_out', 'cancelled']
const MAX_ITEMS = 10
const BLUE = 0x3498db
const RED = 0xe74c3c

const truncate = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)
const firstLine = (message: string) => truncate(message.split('\n')[0], 100)
const shortSha = (sha: string) => sha.slice(0, 7)
const commitLine = (c: Commit) => `[\`${shortSha(c.id)}\`](${c.url}) ${firstLine(c.message)} — ${c.author.name}`

/** Returns null when the push should not be announced (deletions). */
export function buildPushEmbed(p: PushPayload): Embed | null {
  if (p.deleted) return null

  const repo = p.repository.full_name
  const commits = p.commits ?? []
  const head = p.head_commit
  const pusher = p.pusher?.name ?? p.sender?.login
  const base = {
    color: BLUE,
    author: pusher ? { name: pusher, url: p.sender?.html_url, icon_url: p.sender?.avatar_url } : undefined,
    timestamp: head?.timestamp,
  }

  if (p.ref.startsWith('refs/tags/')) {
    const tag = p.ref.slice('refs/tags/'.length)
    return {
      ...base,
      title: truncate(`[${repo}] New tag: ${tag}`, 256),
      url: `${p.repository.html_url}/tree/${tag}`,
      description: head ? commitLine(head) : undefined,
    }
  }

  const branch = p.ref.replace(/^refs\/heads\//, '')

  if (commits.length === 0) {
    // New branch, or an existing branch moved without new commits (e.g. force-push back to an older commit).
    const sha = shortSha(head?.id ?? p.after ?? '')
    return {
      ...base,
      title: truncate(p.created ? `[${repo}] New branch: ${branch}` : `[${repo}:${branch}] Branch reset to ${sha}`, 256),
      url: `${p.repository.html_url}/tree/${branch}`,
      description: head ? commitLine(head) : undefined,
    }
  }

  const lines = commits.slice(0, MAX_ITEMS).map(commitLine)
  if (commits.length > MAX_ITEMS) lines.push(`…and ${commits.length - MAX_ITEMS} more commits`)
  const n = commits.length
  return {
    ...base,
    title: truncate(`[${repo}:${branch}] ${n} new commit${n === 1 ? '' : 's'}`, 256),
    url: p.compare,
    description: truncate(lines.join('\n'), 4096),
  }
}

/** `jobs` undefined = job list unavailable; the field is then omitted. */
export function buildCiFailureEmbed(run: WorkflowRun, jobs?: Job[]): Embed {
  const repo = run.repository
  const commit = `[\`${shortSha(run.head_sha)}\`](${repo.html_url}/commit/${run.head_sha})`
  const fields: NonNullable<Embed['fields']> = [
    { name: 'Branch', value: run.head_branch || '—', inline: true },
    { name: 'Author', value: run.head_commit?.author?.name || '—', inline: true },
    { name: 'Triggered by', value: run.triggering_actor?.login || run.actor?.login || '—', inline: true },
    { name: 'Commit', value: run.head_commit ? `${commit} ${firstLine(run.head_commit.message)}` : commit },
  ]

  const failed = (jobs ?? []).filter((j) => j.conclusion && FAILED_JOB_CONCLUSIONS.includes(j.conclusion))
  if (failed.length > 0) {
    // Discord caps a field value at 1024 chars; stop early rather than cut a link in half.
    const lines: string[] = []
    for (const j of failed.slice(0, MAX_ITEMS)) {
      const name = truncate(j.name, 80)
      const line = j.html_url ? `[${name}](${j.html_url})` : name
      if (lines.join('\n').length + line.length + 40 > 1024) break
      lines.push(line)
    }
    if (failed.length > lines.length) lines.push(`…and ${failed.length - lines.length} more`)
    fields.push({ name: 'Failed jobs', value: lines.join('\n') })
  }

  return {
    title: truncate(`[${repo.full_name}] ${run.name} #${run.run_number} ${run.conclusion}`, 256),
    url: run.html_url,
    color: RED,
    fields,
    timestamp: run.updated_at,
  }
}
