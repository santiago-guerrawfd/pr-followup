import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { FlowEntry, Kind, Note, Snapshot } from '../types'
import { APPROVED, ICON, REJECTED, collect, fill, isExpired, linkify, noteItems, shortTitle, toRows, withSeen } from './classify'
import type { MyPr, ReqPr, Row, Ticket } from './classify'
import { LABELS, fetchFrom } from './connectors'
import { gh } from './connectors/github'
import { readSettings } from './settings'
import type { Settings } from './settings'

const PANE = 'pr-followup'
const KEEP = 1000
const EMPTY: Snapshot = { repo: null, items: [], checkedAt: null, error: null }
const snap = atom({ plugin: 'pr-followup', key: 'snap' } as const, EMPTY, { shape: 'snap-3' })
const notesAtom = atom({ plugin: 'pr-followup', key: 'notes' } as const, {}, { shape: 'notes-1' })
const openAtom = atom({ plugin: 'pr-followup', key: 'open' } as const, null)
const DEFAULT_FLOW = 'main'
const flowsAtom = atom({ plugin: 'pr-followup', key: 'flows' } as const, { [DEFAULT_FLOW]: [] } as Record<string, FlowEntry[]>, { shape: 'flows-1' })
const activeFlowAtom = atom({ plugin: 'pr-followup', key: 'activeFlow' } as const, DEFAULT_FLOW)

const LABEL: Partial<Record<Kind, string>> = { rereview: 're-review', review: 'review', changes: 'changes', ci: 'CI', comment: 'feedback', ticket: 'tickets' }
const BAND: Kind[] = ['rereview', 'review', 'changes', 'ci', 'comment', 'ticket']
const ALERT: ReadonlySet<Kind> = new Set(['rereview', 'review', 'changes', 'ci', 'comment'])
const BUTTON: Partial<Record<Kind, string>> = { changes: 'Triage', review: 'Review', rereview: 'Review', ci: 'Fix CI' }
// The same buttons in a narrow pane: borderless, one emoji each.
const BUTTON_EMOJI: Partial<Record<Kind, string>> = { changes: '🩺', review: '👀', rereview: '👀', ci: '🔧' }

let settings: Settings = readSettings({})
let isPolling = false

function ago(now: number, iso: string): string {
  if (!iso) return ''
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000))
  if (min < 60) return `${min}m`
  if (min < 48 * 60) return `${Math.round(min / 60)}h`
  return `${Math.round(min / 1440)}d`
}

function clip(text: string, width: number): string {
  return text.length <= width ? text : `${text.slice(0, Math.max(1, width - 1))}…`
}

// A terminal link needs Cmd+click; a button opens on a plain click or Enter.
async function openUrl($: EngineInterface, url: string): Promise<void> {
  if (!url.startsWith('https://')) return
  const { platform } = await $.session.info()
  const argv =
    platform === 'macos' ? ['open', url] : platform === 'windows' ? ['cmd', '/c', 'start', '""', url] : ['xdg-open', url]
  await $.process.run(argv)
}

// `ticketUrl` with `{id}` wins; else a Linear-style `/issue/` link from any listed ticket is reused.
function ticketLinker(items: { kind: Kind; url: string }[]): ((id: string) => string) | null {
  if (settings.ticketUrl.includes('{id}')) return id => settings.ticketUrl.replaceAll('{id}', id)
  const base = items.find(i => i.kind === 'ticket' && i.url.includes('/issue/'))?.url.split('/issue/')[0]
  return base ? id => `${base}/issue/${id}` : null
}

async function storedList($: EngineInterface, key: string): Promise<string[] | undefined> {
  return (await $.store.get(key)) as string[] | undefined
}

// The store outlives /clear and restarts; the atoms are only what the pane draws from.
async function storedNotes($: EngineInterface): Promise<Record<string, Note>> {
  return ((await $.store.get('notes')) as Record<string, Note> | undefined) ?? {}
}

type Flows = { flows: Record<string, FlowEntry[]>; active: string }

// Before named flows there was one list under `flow`; it becomes the default flow.
async function storedFlows($: EngineInterface): Promise<Flows> {
  const saved = (await $.store.get('flows')) as Record<string, FlowEntry[]> | undefined
  const flows = saved ?? { [DEFAULT_FLOW]: ((await $.store.get('flow')) as FlowEntry[] | undefined) ?? [] }
  const wanted = (await $.store.get('activeFlow')) as string | undefined
  const active = wanted && flows[wanted] ? wanted : (Object.keys(flows)[0] ?? DEFAULT_FLOW)
  return { flows: flows[active] ? flows : { ...flows, [active]: [] }, active }
}

async function saveFlows($: EngineInterface, { flows, active }: Flows): Promise<void> {
  await update($, flowsAtom, () => flows)
  await update($, activeFlowAtom, () => active)
  await $.store.set('flows', flows)
  await $.store.set('activeFlow', active)
}

// Switches to the named flow, creating it when new.
async function switchFlow($: EngineInterface, name: string): Promise<string> {
  const clean = name.trim()
  const { flows, active } = await storedFlows($)
  if (!clean) return active
  await saveFlows($, { flows: flows[clean] ? flows : { ...flows, [clean]: [] }, active: clean })
  return clean
}

// Renames the active flow in place, so the tab order stays.
async function renameFlow($: EngineInterface, to: string): Promise<string> {
  const clean = to.trim()
  const { flows, active } = await storedFlows($)
  if (!clean || clean === active) return active
  if (flows[clean]) throw new Error(`a flow named "${clean}" already exists.`)
  const next = Object.fromEntries(Object.entries(flows).map(([name, list]) => [name === active ? clean : name, list]))
  await saveFlows($, { flows: next, active: clean })
  return clean
}

async function deleteFlow($: EngineInterface, name: string): Promise<void> {
  const { flows, active } = await storedFlows($)
  const rest = { ...flows }
  delete rest[name]
  const next = Object.keys(rest).length > 0 ? rest : { [DEFAULT_FLOW]: [] }
  await saveFlows($, { flows: next, active: next[active] ? active : Object.keys(next)[0]! })
}

async function editNotes($: EngineInterface, fn: (notes: Record<string, Note>) => Record<string, Note>): Promise<void> {
  const next = fn(await storedNotes($))
  await update($, notesAtom, () => next)
  await $.store.set('notes', next)
}

async function loadNotes($: EngineInterface): Promise<void> {
  const notes = await storedNotes($)
  const { flows, active } = await storedFlows($)
  await update($, notesAtom, () => notes)
  await update($, flowsAtom, () => flows)
  await update($, activeFlowAtom, () => active)
}

// Edits the active flow only.
async function editFlow($: EngineInterface, fn: (flow: FlowEntry[]) => FlowEntry[]): Promise<void> {
  const { flows, active } = await storedFlows($)
  await saveFlows($, { flows: { ...flows, [active]: fn(flows[active] ?? []) }, active })
}

async function addToFlow($: EngineInterface, entry: FlowEntry): Promise<void> {
  await editFlow($, flow => (flow.some(f => f.target === entry.target) ? flow : [...flow, entry]))
}

async function addToFlowByNumber($: EngineInterface, repo: string | null, text: string): Promise<void> {
  const number = Number(text.trim().replace(/^#/, ''))
  if (!repo || !Number.isInteger(number) || number <= 0) return
  try {
    await addToFlow($, await lookupPr($, repo, number))
  } catch (err) {
    $.ui.toast(`Could not add #${number}: ${(err as Error).message}`)
  }
}

async function moveFlow($: EngineInterface, target: string, delta: -1 | 1): Promise<void> {
  await editFlow($, flow => {
    const from = flow.findIndex(f => f.target === target)
    const to = from + delta
    if (from < 0 || to < 0 || to >= flow.length) return flow
    const next = [...flow]
    ;[next[from], next[to]] = [next[to]!, next[from]!]
    return next
  })
}

async function removeFromFlow($: EngineInterface, target: string): Promise<void> {
  await editFlow($, flow => flow.filter(f => f.target !== target))
}

// A tracked PR no longer in any list: ask GitHub if it is done, and drop it 2 days after.
async function pruneTracked($: EngineInterface, listed: ReadonlySet<string>): Promise<void> {
  const now = await $.clock.now()
  const cache = new Map<string, string | undefined>()
  const doneAt = async (t: { target: string; repo: string; number: number; doneAt?: string }) => {
    if (t.doneAt || listed.has(t.target)) return t.doneAt
    if (!cache.has(t.target)) {
      try {
        const pr = await gh($, ['pr', 'view', String(t.number), '--repo', t.repo, '--json', 'state,mergedAt,closedAt'])
        cache.set(t.target, pr.state === 'OPEN' ? undefined : (pr.mergedAt ?? pr.closedAt ?? new Date(now).toISOString()))
      } catch {
        cache.set(t.target, undefined) // Offline or no access: try again next poll.
      }
    }
    return cache.get(t.target)
  }

  const notes: Record<string, Note> = {}
  for (const note of Object.values(await storedNotes($))) {
    const next = { ...note, doneAt: await doneAt(note) }
    if (!isExpired(next, now)) notes[note.target] = next
  }
  await editNotes($, () => notes)

  const { flows, active } = await storedFlows($)
  const pruned: Record<string, FlowEntry[]> = {}
  for (const [name, entries] of Object.entries(flows)) {
    const kept: FlowEntry[] = []
    for (const entry of entries) {
      const next = { ...entry, doneAt: await doneAt(entry) }
      if (!isExpired(next, now)) kept.push(next)
    }
    pruned[name] = kept
  }
  await saveFlows($, { flows: pruned, active })
}

async function poll($: EngineInterface): Promise<void> {
  if (isPolling) return
  isPolling = true
  try {
    // Another open session may have changed the notes or the flow.
    await loadNotes($)
    const errors: string[] = []
    // `as` keeps TypeScript from narrowing these to null; the connectors set them in callbacks.
    let repo = null as string | null
    let me = null as string | null
    const reqs: ReqPr[] = []
    const mine: MyPr[] = []
    const tickets: Ticket[] = []

    // One failing connector shows its error and leaves the others' items in place.
    await Promise.all(
      settings.connectors.map(async id => {
        try {
          const found = await fetchFrom($, id, settings)
          repo = found.repo ?? repo
          me = found.me ?? me
          reqs.push(...(found.reqs ?? []))
          mine.push(...(found.mine ?? []))
          tickets.push(...(found.tickets ?? []))
        } catch (err) {
          errors.push(`${LABELS[id] ?? id}: ${(err as Error).message}`)
        }
      }),
    )

    const all = collect({ repo, me, reqs, mine, tickets, ignore: settings.ignoreAuthors, ignoreChecks: settings.ignoreChecks })
    const storedSeen = await storedList($, 'seen')
    // First run ever: take today's state as the baseline instead of alerting on all of it.
    const seen = new Set(storedSeen ?? all.map(i => i.key))
    if (!storedSeen) await $.store.set('seen', [...seen].slice(-KEEP))
    const notified = new Set((await storedList($, 'notified')) ?? [...seen])

    const items = withSeen(all, seen)
    for (const item of items) {
      if (!settings.desktopAlerts || !ALERT.has(item.kind) || notified.has(item.key)) continue
      notified.add(item.key)
      void $.ui.notify(`${item.ref} ${item.title}${item.who ? ` — ${item.who}` : ''}`, {
        title: `${ICON[item.kind]} ${item.note ?? item.kind}`,
      })
    }
    await $.store.set('notified', [...notified].slice(-KEEP))

    if (repo && errors.length === 0) await pruneTracked($, new Set(all.map(i => i.target)))

    const checkedAt = await $.clock.now()
    await update($, snap, () => ({ repo, items, checkedAt, error: errors.join(' · ') || null }))
  } finally {
    isPolling = false
  }
}

async function markSeen($: EngineInterface): Promise<void> {
  const current = await read($, snap)
  const seen = new Set((await storedList($, 'seen')) ?? [])
  for (const item of current.items) seen.add(item.key)
  await $.store.set('seen', [...seen].slice(-KEEP))
  await update($, snap, s => ({ ...s, items: withSeen(s.items, seen) }))
}

async function toggleOpen($: EngineInterface, target: string): Promise<void> {
  await update($, openAtom, open => (open === target ? null : target))
}

type PrRef = { target: string; repo: string; number: number; ref: string; title: string; url: string }

// Appends todos, skipping any the note already has.
async function addTodos($: EngineInterface, pr: PrRef, texts: string[]): Promise<string[]> {
  const clean = texts.map(t => t.trim()).filter(Boolean)
  let todos: string[] = []
  await editNotes($, notes => {
    const note: Note = notes[pr.target] ?? { ...pr, todos: [] }
    const have = new Set(note.todos.map(t => t.text))
    const added = clean.filter(t => !have.has(t)).map(text => ({ text, isDone: false }))
    todos = [...note.todos, ...added].map(t => t.text)
    return { ...notes, [pr.target]: { ...note, todos: [...note.todos, ...added] } }
  })
  return todos
}

async function lookupPr($: EngineInterface, repo: string, number: number): Promise<PrRef> {
  const pr = await gh($, ['pr', 'view', String(number), '--repo', repo, '--json', 'number,title,url'])
  return { target: `${repo}#${pr.number}`, repo, number: pr.number, ref: `#${pr.number}`, title: pr.title, url: pr.url }
}

async function addNoteByNumber($: EngineInterface, repoArg: string | undefined, number: number, texts: string[]): Promise<string> {
  const repo = repoArg || (await read($, snap)).repo
  if (!repo) throw new Error('No GitHub repository here; pass repo as owner/name.')
  if (!Number.isInteger(number) || number <= 0) throw new Error('pr must be a positive PR number.')
  const todos = await addTodos($, await lookupPr($, repo, number), texts)
  return `Note on ${repo}#${number}:\n${todos.map(t => `- ${t}`).join('\n')}`
}

async function editTodo($: EngineInterface, target: string, index: number, op: 'toggle' | 'remove'): Promise<void> {
  await editNotes($, notes => {
    const note = notes[target]
    if (!note) return notes
    const todos =
      op === 'remove' ? note.todos.filter((_, i) => i !== index) : note.todos.map((t, i) => (i === index ? { ...t, isDone: !t.isDone } : t))
    const rest = { ...notes }
    delete rest[target]
    return todos.length === 0 ? rest : { ...notes, [target]: { ...note, todos } }
  })
}

function openPane($: EngineInterface) {
  return $.ui.open({ id: PANE, title: 'Follow-up' })
}

const NOTE_TOOL = 'add_note'

export const register: Register = (on, options) => {
  settings = readSettings(options as Record<string, unknown>)
  Object.assign(ICON, settings.icons)

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'followup',
      description: 'PRs and tickets waiting on you. Args: refresh, seen, note <PR number> <text>, flow [name], flow rename <new name>',
    })
    await $.tool.register({
      name: NOTE_TOOL,
      description:
        'Add todos to the follow-up note of a GitHub PR, shown in the /followup pane. Use it for a manual step someone must remember (a deploy order, a step after merge) or a fact needed later. Never put secrets in a note.',
      inputSchema: {
        type: 'object',
        properties: {
          pr: { type: 'number', description: 'The PR number.' },
          repo: { type: 'string', description: 'owner/name. Defaults to the repository in this folder.' },
          todos: { type: 'array', items: { type: 'string' }, description: 'One action or fact each, in order.' },
        },
        required: ['pr', 'todos'],
      },
      searchHint: 'pr follow-up note todo remember',
    })
    await loadNotes($)
    if (settings.openOnStart) void openPane($)
    void poll($)
    $.clock.every(settings.pollMs, () => void poll($))

    return next(e)
  })

  // /clear and /resume start a new session with empty state and no session.start.
  on('session.load', async ($, e, next) => {
    const result = await next(e)
    await loadNotes($)
    if (settings.openOnStart) void openPane($)
    void poll($)
    return result
  })

  on('tool.run', { tool: `mcp__pr-followup__${NOTE_TOOL}` }, async ($, e) => {
    const input = e as unknown as { pr?: unknown; repo?: unknown; todos?: unknown }
    const todos = Array.isArray(input.todos) ? input.todos.filter((t): t is string => typeof t === 'string') : []
    if (todos.length === 0) return { deny: 'todos must hold at least one string.' }
    try {
      const text = await addNoteByNumber($, typeof input.repo === 'string' ? input.repo : undefined, Number(input.pr), todos)
      return { result: { ok: true }, content: [{ type: 'text', text }] }
    } catch (err) {
      return { deny: (err as Error).message }
    }
  })

  on('command.run', { command: 'followup' }, async ($, e) => {
    const arg = e.args.trim()
    if (arg === 'refresh') {
      await poll($)
      const s = await read($, snap)
      return { text: `Checked: ${s.items.length} item(s).${s.error ? ` ${s.error}` : ''}` }
    }
    if (arg === 'seen') {
      await markSeen($)
      return { text: 'Marked everything as seen.' }
    }
    const rename = arg.match(/^flow\s+rename\s+(.+)$/s)
    if (rename) {
      try {
        return { text: `Merge flow renamed to ${await renameFlow($, rename[1]!)}.` }
      } catch (err) {
        return { text: `Could not rename: ${(err as Error).message}` }
      }
    }
    const flowArg = arg.match(/^flow(?:\s+(.+))?$/s)
    if (flowArg) {
      const name = flowArg[1] ? await switchFlow($, flowArg[1]) : (await storedFlows($)).active
      const { flows } = await storedFlows($)
      return { text: `Merge flow: ${name}. All flows: ${Object.keys(flows).join(', ')}` }
    }
    const note = arg.match(/^note\s+#?(\d+)\s+(.+)$/s)
    if (note) {
      try {
        return { text: await addNoteByNumber($, undefined, Number(note[1]), [note[2]!]) }
      } catch (err) {
        return { text: `Could not add the note: ${(err as Error).message}` }
      }
    }
    const opened = await openPane($)
    const panes = await $.ui.panes()
    return { text: opened.isPlaced ? 'Follow-up pane opened.' : `Pane not shown: ${opened.reason ?? 'unknown'} · panes: ${JSON.stringify(panes)}` }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!settings.showBand || e.props.hasSurvey) return next(e)
    const s = await read($, snap)
    const parts = BAND.map(kind => [kind, s.items.filter(i => i.kind === kind).length] as const)
      .filter(([, n]) => n > 0)
      .map(([kind, n]) => `${ICON[kind]} ${n} ${LABEL[kind]}`)
    if (parts.length === 0) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const hasNew = s.items.some(i => i.isNew && BAND.includes(i.kind))

    return (
      <Box>
        <Text bold={hasNew} dimColor={!hasNew}>
          {parts.join(' · ')}{' '}
        </Text>
        <Button key="open" label="/followup" plain onPress={() => void openPane($)} />
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Link, Text } = $.ui.resolve(e)
    const s = await read($, snap)
    const notes = await read($, notesAtom)
    const flows = await read($, flowsAtom)
    const activeFlow = await read($, activeFlowAtom)
    const flow = flows[activeFlow] ?? []
    const openTarget = await read($, openAtom)
    const now = await $.clock.now()
    const cols = e.props.bodyColumns
    const rows = toRows([...s.items, ...noteItems(notes, new Set(s.items.map(i => i.target)))])
    const byTarget = new Map(rows.map(r => [r.target, r]))
    const ticketUrl = ticketLinker(s.items)
    // Below this width a row shows only the PR number, so the reason and buttons still fit.
    const isNarrow = cols < 60
    const NAME_W = isNarrow ? 8 : 22
    const nameLabel = (ref: string, title: string) => (isNarrow ? ref : `${ref} ${clip(shortTitle(title), NAME_W - ref.length - 2)}`)

    // Paints the approval circle green inside a dim reason line.
    const reasonText = (reason: string, isDim = true, wrap: 'wrap' | 'truncate' = 'truncate') => (
      <Text dimColor={isDim} wrap={wrap}>
        {reason.split(/([○✕])/).map(part =>
          part === APPROVED ? <Text color="green">{part}</Text> : part === REJECTED ? <Text color="red">{part}</Text> : part,
        )}
      </Text>
    )

    const noteText = (text: string, repo: string, isDone: boolean) => (
      <Text dimColor={isDone} strikethrough={isDone} wrap="wrap">
        {' '}
        {linkify(text, repo, ticketUrl).map(part =>
          typeof part === 'string' ? part : <Link href={part.href}>{part.text}</Link>,
        )}
      </Text>
    )

    // One labeled row: the label in a fixed column, the value wraps beside it.
    const fact = (label: string, value: string) => (
      <Box>
        <Box width={11} flexShrink={0}>
          <Text dimColor>{label}</Text>
        </Box>
        <Box flexGrow={1} flexShrink={1}>
          {reasonText(value, false, 'wrap')}
        </Box>
      </Box>
    )

    const detail = (row: Row) => {
      const todos = notes[row.target]?.todos ?? []
      const repo = row.target.split('#')[0] ?? ''
      const inFlow = flow.some(f => f.target === row.target)
      return (
        <Box flexDirection="column" paddingLeft={3} marginBottom={1}>
          <Text bold wrap="wrap">
            {row.title.replace(/^[a-z]+(?:\([^)]*\))?!?:\s*/, '')}
          </Text>
          <Box flexDirection="column" marginTop={1}>
            {row.items
              .filter(i => i.kind !== 'mine')
              .map((i, n) =>
                fact(n === 0 ? 'Activity' : '', `${ICON[i.kind]} ${i.note ?? i.kind}${i.who ? ` — ${i.who}` : ''}${i.at ? ` · ${ago(now, i.at)} ago` : ''}`),
              )}
            {row.info.map(line => {
              const at = line.indexOf(': ')
              return at < 0 ? fact('', line) : fact(line.slice(0, at), line.slice(at + 2))
            })}
          </Box>
          {row.number !== undefined && (
            <Box flexDirection="column" marginTop={1}>
              {todos.map((todo, index) => (
                <Box>
                  <Button key={`todo:${row.target}:${index}`} plain label={todo.isDone ? '☑' : '☐'} onPress={() => editTodo($, row.target, index, 'toggle')} />
                  <Box flexGrow={1} flexShrink={1}>
                    {noteText(todo.text, repo, todo.isDone)}
                  </Box>
                  <Button key={`del:${row.target}:${index}`} plain dimColor label="✕" onPress={() => editTodo($, row.target, index, 'remove')} />
                </Box>
              ))}
              <Input
                key={`add:${row.target}`}
                value=""
                placeholder="Add a note"
                submitLabel="add"
                onSubmit={text => void addTodos($, { target: row.target, repo, number: row.number!, ref: row.ref, title: row.title, url: row.url }, [text])}
              />
              <Button
                key={`flow:${row.target}`}
                label={inFlow ? '− Merge flow' : '+ Merge flow'}
                onPress={() =>
                  inFlow
                    ? removeFromFlow($, row.target)
                    : addToFlow($, { target: row.target, repo, number: row.number!, ref: row.ref, title: row.title, url: row.url })
                }
              />
            </Box>
          )}
        </Box>
      )
    }

    const line = (row: Row) => {
      const actionItem = row.items.find(i => settings.commands[i.kind])
      const command = actionItem ? fill(settings.commands[actionItem.kind]!, row, s.repo) : ''
      const open = (notes[row.target]?.todos ?? []).filter(t => !t.isDone).length
      const isOpen = openTarget === row.target
      return (
        <Box key={row.target} flexDirection="column">
          <Box width={cols}>
            <Box width={NAME_W} flexShrink={1} overflow="hidden">
              <Button
                key={`name:${row.target}`}
                plain
                label={`${nameLabel(row.ref, row.title)}${row.isNew ? '•' : ''}`}
                onPress={() => toggleOpen($, row.target)}
              />
            </Box>
            <Box flexGrow={1} flexShrink={1} minWidth={Math.min(row.reason.length + 2, 16)}>
              {reasonText(row.reason)}
            </Box>
            <Box flexShrink={0} justifyContent="flex-end" gap={1}>
              {open > 0 && <Text dimColor>📝{open}</Text>}
              {command && actionItem && (
                <Button key={`run:${row.target}`} plain={isNarrow || undefined} label={(isNarrow ? BUTTON_EMOJI : BUTTON)[actionItem.kind]} onPress={() => void $.prompt.submit({ text: command })} />
              )}
              <Button key={`open:${row.target}`} plain={isNarrow || undefined} label={isNarrow ? '🔗' : 'Open'} onPress={() => openUrl($, row.url)} />
            </Box>
          </Box>
          {isOpen && detail(row)}
        </Box>
      )
    }

    // The flow is worked top to bottom: the first PR not merged yet is the one to push now.
    const nowIndex = flow.findIndex(f => !f.doneAt)
    const flowView = (
      <Box flexDirection="column" marginTop={1}>
        <Box gap={1} flexWrap="wrap">
          <Text bold>Merge flow</Text>
          {Object.keys(flows).map(name => (
            <Button key={`flowtab:${name}`} plain onPress={() => switchFlow($, name)}>
              <Text bold={name === activeFlow} color={name === activeFlow ? 'green' : undefined} dimColor={name !== activeFlow}>
                {name}
              </Text>
            </Button>
          ))}
          {/* Only an empty flow can be deleted, so one click never loses a list. */}
          {flow.length === 0 && Object.keys(flows).length > 1 && (
            <Button key="flow:delete" plain dimColor label="✕ delete flow" onPress={() => deleteFlow($, activeFlow)} />
          )}
        </Box>
        {flow.length === 0 && <Text dimColor>Empty. Open a PR above and press "+ Merge flow", or add one by number.</Text>}
        {flow.map((entry, index) => {
          const row = byTarget.get(entry.target)
          const state = entry.doneAt ? `${ICON.done} merged ${ago(now, entry.doneAt)} ago` : row ? row.reason : '· open'
          const mark = entry.doneAt ? '✔' : index === nowIndex ? '▶' : '·'
          return (
            <Box key={`flow:${entry.target}`} flexDirection="column">
              <Box width={cols}>
                <Box width={5} flexShrink={0}>
                  <Text color={index === nowIndex ? 'green' : undefined} dimColor={!!entry.doneAt} bold={index === nowIndex}>
                    {mark} {index + 1}
                  </Text>
                </Box>
                <Box width={NAME_W} flexShrink={0}>
                  <Button
                    key={`flowname:${entry.target}`}
                    plain
                    dimColor={!!entry.doneAt}
                    label={nameLabel(entry.ref, entry.title)}
                    onPress={() => openUrl($, entry.url)}
                  />
                </Box>
                <Box flexGrow={1} flexShrink={1}>
                  {reasonText(state)}
                </Box>
                <Box flexShrink={0} gap={1}>
                  <Button key={`up:${entry.target}`} plain dimColor label="↑" onPress={() => moveFlow($, entry.target, -1)} />
                  <Button key={`down:${entry.target}`} plain dimColor label="↓" onPress={() => moveFlow($, entry.target, 1)} />
                  <Button key={`rm:${entry.target}`} plain dimColor label="✕" onPress={() => removeFromFlow($, entry.target)} />
                </Box>
              </Box>
              {index < flow.length - 1 && <Text dimColor>  │</Text>}
            </Box>
          )
        })}
        <Input key="flow:add" value="" placeholder="Add a PR by number (#1234)" submitLabel="add" onSubmit={text => addToFlowByNumber($, s.repo, text)} />
        <Input
          key="flow:rename"
          value=""
          placeholder={`Rename "${activeFlow}"`}
          submitLabel="rename"
          onSubmit={text => void renameFlow($, text).catch(err => $.ui.toast(`Could not rename: ${(err as Error).message}`))}
        />
        <Input key="flow:new" value="" placeholder="New flow (name)" submitLabel="create" onSubmit={text => void switchFlow($, text)} />
      </Box>
    )

    return (
      <Box flexDirection="column">
        <Box width={cols} justifyContent="space-between">
          <Text dimColor wrap="truncate">
            {s.repo ?? 'No GitHub repo here'}
            {s.checkedAt ? ` · ${ago(now, new Date(s.checkedAt).toISOString())} ago` : ' · checking…'}
          </Text>
          <Box gap={1} flexShrink={0}>
            <Button key="refresh" plain label="↻" onPress={() => poll($)} />
            <Button key="seen" plain label="✓ seen" onPress={() => markSeen($)} />
          </Box>
        </Box>
        {s.error && <Text color="red">{s.error}</Text>}
        <Box flexDirection="column" marginTop={1}>
          {rows.map(line)}
        </Box>
        {s.checkedAt && rows.length === 0 && <Text dimColor>Nothing is waiting on you.</Text>}
        {flowView}
      </Box>
    )
  })
}
