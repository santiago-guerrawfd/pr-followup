import type { Item, Kind, Note } from '../types'

type Author = { login: string } | null
type Review = { id: string; author: Author; state: string; submittedAt: string }
type Comment = { id: string; author: Author; createdAt: string }
type Check = {
  name?: string
  context?: string
  conclusion?: string
  state?: string
  status?: string
  startedAt?: string
}
export type ReqPr = {
  number: number
  title: string
  url: string
  author: Author
  reviews: Review[]
  updatedAt: string
}
export type MyPr = {
  number: number
  title: string
  url: string
  isDraft: boolean
  reviewDecision: string
  reviewRequests?: { login?: string; slug?: string; name?: string }[]
  reviews: Review[]
  comments: Comment[]
  statusCheckRollup: Check[]
}
export type Ticket = {
  // The connector's id, e.g. `linear`.
  source: string
  id: string
  title: string
  url: string
  status: string
  statusType: string
  updatedAt: string
}
export type Row = {
  target: string
  kind: Kind
  reason: string
  ref: string
  number?: number
  title: string
  url: string
  info: string[]
  items: Item[]
  isNew: boolean
}

// Drawn green by the pane; no emoji is a hollow green circle.
export const APPROVED = '○'
// Drawn red by the pane.
export const REJECTED = '✕'

export const ICON: Record<Kind, string> = {
  rereview: '🔁',
  review: '👀',
  changes: '🔴',
  ci: '❌',
  comment: '💬',
  waiting: '⏳',
  ticket: '🎫',
  mine: '·',
  noted: '📝',
  done: '🟣',
}

const RED = new Set(['FAILURE', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'ERROR'])
const DONE = new Set(['completed', 'canceled'])
export const KEEP_AFTER_DONE_MS = 2 * 24 * 60 * 60_000
// These stay listed while they are true; the rest leave once seen.
export const STICKY: ReadonlySet<Kind> = new Set(['rereview', 'review', 'changes', 'ci', 'waiting', 'mine', 'noted', 'done'])
// Most urgent first: a PR's row takes the first kind it has.
export const PRIORITY: Kind[] = ['rereview', 'review', 'changes', 'ci', 'comment', 'waiting', 'ticket', 'noted', 'done', 'mine']
const SHORT: Record<Kind, string> = {
  rereview: 're-review',
  review: 'review',
  changes: 'changes',
  ci: 'CI red',
  comment: 'feedback',
  waiting: 're-requested',
  ticket: 'ticket',
  mine: 'open',
  noted: 'noted',
  done: 'merged',
}

const login = (a: Author) => a?.login ?? 'ghost'
const human = (state: string) => state.toLowerCase().replace('_', ' ')

// A rerun leaves the old run in the rollup: judge each check by its newest run.
function latestChecks(checks: Check[]): Map<string, Check> {
  const latest = new Map<string, Check>()
  for (const c of checks) {
    const name = c.name ?? c.context ?? '?'
    const prev = latest.get(name)
    if (!prev || (c.startedAt ?? '') >= (prev.startedAt ?? '')) latest.set(name, c)
  }
  return latest
}

export function failingChecks(checks: Check[]): string[] {
  return [...latestChecks(checks)]
    .filter(([, c]) => RED.has(c.conclusion ?? c.state ?? ''))
    .map(([name]) => name)
    .sort()
}

function ciLine(checks: Check[]): string | null {
  const latest = [...latestChecks(checks).values()]
  if (latest.length === 0) return null
  const failing = failingChecks(checks)
  if (failing.length > 0) return `CI: failing ${failing.join(', ')}`
  const running = latest.filter(c => (c.status && c.status !== 'COMPLETED') || c.state === 'PENDING').length
  return running > 0 ? `CI: running (${running})` : 'CI: green'
}

// One mark per reviewer, by their latest verdict: ○ approved, ✕ changes requested.
function reviewersLine(reviews: Review[]): string | null {
  const byWho = new Map<string, string>()
  for (const r of reviews) {
    if (r.state === 'APPROVED') byWho.set(login(r.author), APPROVED)
    if (r.state === 'CHANGES_REQUESTED') byWho.set(login(r.author), REJECTED)
  }
  return byWho.size === 0 ? null : `Reviews: ${[...byWho.values()].join(' ')}`
}

type Input = {
  repo: string | null
  me: string | null
  reqs: ReqPr[]
  mine: MyPr[]
  tickets: Ticket[]
  ignore: ReadonlySet<string>
  // Check-name prefixes that never count, like preview deploys.
  ignoreChecks?: readonly string[]
}

// Every item that could show, before `seen` is applied.
export function collect({ repo, me, reqs, mine, tickets, ignore, ignoreChecks = [] }: Input): Omit<Item, 'isNew'>[] {
  const out: Omit<Item, 'isNew'>[] = []

  for (const pr of reqs) {
    const mineCount = pr.reviews.filter(r => login(r.author) === me).length
    out.push({
      key: `${repo}#${pr.number}:rr:${mineCount}`,
      kind: mineCount > 0 ? 'rereview' : 'review',
      target: `${repo}#${pr.number}`,
      ref: `#${pr.number}`,
      number: pr.number,
      title: pr.title,
      url: pr.url,
      who: login(pr.author),
      note: mineCount > 0 ? 're-review requested' : 'review requested',
      at: pr.updatedAt,
      info: [`Author: ${login(pr.author)}`, `Your reviews: ${mineCount || 'none yet'}`],
    })
  }

  for (const pr of mine) {
    const checks = pr.statusCheckRollup.filter(c => !ignoreChecks.some(prefix => (c.name ?? c.context ?? '').startsWith(prefix)))
    const reviews = pr.reviews.filter(r => r.state !== 'PENDING' && login(r.author) !== me)
    const reviewed = new Set(reviews.map(r => login(r.author)))
    const waiting = (pr.reviewRequests ?? []).map(r => r.login ?? r.slug ?? r.name ?? '?')
    const reasked = waiting.filter(who => reviewed.has(who))
    const waitingLine = waiting.length === 0 ? null : `Waiting on: ${waiting.map(w => (reviewed.has(w) ? `${w} (re-review)` : w)).join(', ')}`
    const info = [waitingLine, reviewersLine(reviews), ciLine(checks)].filter((l): l is string => l !== null)
    const base = { target: `${repo}#${pr.number}`, ref: `#${pr.number}`, number: pr.number, title: pr.title, url: pr.url, info }
    const changes = reviews.filter(r => r.state === 'CHANGES_REQUESTED').at(-1)

    // Once I re-request the reviewer who asked for changes, the ball is in their court.
    const needsMe = pr.reviewDecision === 'CHANGES_REQUESTED' && changes && !reasked.includes(login(changes.author))
    if (needsMe) {
      out.push({ ...base, key: `${repo}#${pr.number}:cr:${changes.id}`, kind: 'changes', who: login(changes.author), note: 'changes requested', at: changes.submittedAt })
    }
    // A newer changes request puts the ball back in my court; who is still asked stays in the details.
    if (reasked.length > 0 && !needsMe) {
      const from = reasked.join(', ')
      const hadChanges = changes && reasked.includes(login(changes.author))
      out.push({ ...base, key: `${repo}#${pr.number}:wait:${from}`, kind: 'waiting', who: from, note: hadChanges ? 're-review requested after changes' : 're-review requested', at: '' })
    }

    const failing = failingChecks(checks)
    if (failing.length > 0) {
      out.push({ ...base, key: `${repo}#${pr.number}:ci:${failing.join(',')}`, kind: 'ci', note: 'CI failed', at: '' })
    }

    const feedback = [
      ...reviews.map(r => ({ id: r.id, who: login(r.author), at: r.submittedAt, note: human(r.state) })),
      ...pr.comments
        .filter(c => login(c.author) !== me && !ignore.has(login(c.author)) && !login(c.author).endsWith('[bot]'))
        .map(c => ({ id: c.id, who: login(c.author), at: c.createdAt, note: 'commented' })),
    ].sort((a, b) => a.at.localeCompare(b.at))
    const last = feedback.at(-1)
    if (last && last.id !== changes?.id) {
      out.push({ ...base, key: `${repo}#${pr.number}:fb:${last.id}`, kind: 'comment', who: last.who, note: last.note, at: last.at })
    }

    // Always list my open PRs, so a PR stays put once its feedback is seen and notes fit a quiet one.
    const state = pr.isDraft ? 'draft' : pr.reviewDecision === 'APPROVED' ? 'approved' : 'in review'
    out.push({ ...base, key: `${repo}#${pr.number}:mine`, kind: 'mine', note: state, at: '' })
  }

  for (const t of tickets) {
    if (DONE.has(t.statusType)) continue
    out.push({
      key: `${t.source}:${t.id}:${t.updatedAt}`,
      kind: 'ticket',
      target: `${t.source}:${t.id}`,
      ref: t.id,
      title: t.title,
      url: t.url,
      note: t.status,
      at: t.updatedAt,
      info: [`Status: ${t.status}`],
    })
  }

  return out
}

export function withSeen(all: Omit<Item, 'isNew'>[], seen: ReadonlySet<string>): Item[] {
  return all
    .map(item => ({ ...item, isNew: !seen.has(item.key) }))
    .filter(item => item.isNew || STICKY.has(item.kind))
}

// A PR with notes stays listed after it leaves every list, until its notes expire.
export function noteItems(notes: Record<string, Note>, listed: ReadonlySet<string>): Item[] {
  return Object.values(notes)
    .filter(n => !listed.has(n.target))
    .map(n => ({
      key: `${n.target}:${n.doneAt ? 'done' : 'noted'}`,
      kind: n.doneAt ? ('done' as const) : ('noted' as const),
      target: n.target,
      ref: n.ref,
      number: n.number,
      title: n.title,
      url: n.url,
      note: n.doneAt ? 'merged or closed' : 'has notes',
      at: n.doneAt ?? '',
      info: [],
      isNew: false,
    }))
}

export function isExpired(note: { doneAt?: string }, now: number): boolean {
  return note.doneAt !== undefined && now - Date.parse(note.doneAt) > KEEP_AFTER_DONE_MS
}

export function toRows(items: Item[]): Row[] {
  const groups = new Map<string, Item[]>()
  for (const item of items) groups.set(item.target, [...(groups.get(item.target) ?? []), item])

  const rank = (k: Kind) => PRIORITY.indexOf(k)
  return [...groups.values()]
    .map(group => {
      const sorted = [...group].sort((a, b) => rank(a.kind) - rank(b.kind))
      const top = sorted[0]!
      const isApproved = sorted.some(i => i.kind === 'mine' && i.note === 'approved')
      const label = (i: Omit<Item, 'isNew'>) =>
        i.kind === 'mine' || i.kind === 'ticket'
          ? `${i.kind === 'mine' && i.note === 'approved' ? APPROVED : ICON[i.kind]} ${i.note ?? SHORT[i.kind]}`
          : `${ICON[i.kind]} ${SHORT[i.kind]}`
      // A PR's own state shows only when it is all there is, or when it is good news.
      const shown = sorted.filter(
        (i, n) => sorted.findIndex(o => o.kind === i.kind) === n && (i.kind !== 'mine' || top.kind === 'mine' || isApproved),
      )
      const reason = shown.map(label).join(' · ')
      return {
        target: top.target,
        kind: top.kind,
        reason,
        ref: top.ref,
        number: top.number,
        title: top.title,
        url: top.url,
        info: sorted.find(i => i.info.length > 0)?.info ?? [],
        items: sorted,
        isNew: sorted.some(i => i.isNew),
      }
    })
    .sort((a, b) => rank(a.kind) - rank(b.kind))
}

export function fill(template: string, item: { url: string; number?: number }, repo: string | null): string {
  return template
    .replaceAll('{url}', item.url)
    .replaceAll('{number}', String(item.number ?? ''))
    .replaceAll('{repo}', repo ?? '')
    .trim()
}

// `fix(services): put a fee…` → `fix(services)`; a title with no prefix keeps its first words.
export function shortTitle(title: string): string {
  const prefix = title.match(/^([a-z]+(?:\([^)]*\))?!?):/)?.[1]
  if (prefix) return prefix
  return title.length <= 24 ? title : `${title.slice(0, 23)}…`
}

export type Part = string | { text: string; href: string }

// Turns `#123`, `ABC-45` and https links in a note into link parts.
export function linkify(text: string, repo: string, ticketUrl: ((id: string) => string) | null): Part[] {
  const parts: Part[] = []
  let last = 0
  for (const m of text.matchAll(/https:\/\/\S+|#\d+|\b[A-Z]{2,10}-\d+\b/g)) {
    const token = m[0]
    const href = token.startsWith('https://')
      ? token
      : token.startsWith('#')
        ? `https://github.com/${repo}/pull/${token.slice(1)}`
        : ticketUrl
          ? ticketUrl(token)
          : null
    if (!href) continue
    if (m.index > last) parts.push(text.slice(last, m.index))
    parts.push({ text: token, href })
    last = m.index + token.length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}
