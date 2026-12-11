import { expect, mock, test } from 'claude-code/testing'
import type { ProcessRunResult } from 'claude-code'
import type { TestBody } from 'claude-code/testing'

const note = { target: 'o/r#7', repo: 'o/r', number: 7, ref: '#7', title: 'fix(db): x', url: 'https://github.com/o/r/pull/7', todos: [{ text: 'check #8', isDone: false }] }
const entry = { target: 'o/r#7', repo: 'o/r', number: 7, ref: '#7', title: 'fix(db): x', url: 'https://github.com/o/r/pull/7' }
const myPr = { ...entry, isDraft: false, reviewDecision: '', reviewRequests: [], reviews: [], comments: [], statusCheckRollup: [] }

type On = Parameters<TestBody>[1]

function fakeEngine(on: On, store: Map<string, unknown>, mine: unknown[] = []) {
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return { value: undefined }
  })
  mock.clock(on)
  on('process.run', (_, e) => {
    const args = e.argv.join(' ')
    const out = args.startsWith('gh repo view')
      ? { nameWithOwner: 'o/r' }
      : args.startsWith('gh api user')
        ? { login: 'me' }
        : args.startsWith('gh pr view 7')
          ? { number: 7, title: 'fix(db): x', url: 'https://github.com/o/r/pull/7', state: 'OPEN', mergedAt: null, closedAt: null }
          : args.startsWith('gh pr list --author')
            ? mine
            : []
    return { value: { exitCode: 0, stdout: JSON.stringify(out), stderr: '' } as ProcessRunResult }
  })
  on('command.run', () => ({ text: '' }))
}

// The kit's run takes the engine's full input; only these two fields matter here.
const run = async ($: Parameters<TestBody>[0], args: string) =>
  String(((await $.command.run({ command: 'followup', args } as Parameters<typeof $.command.run>[0])) as { text?: string }).text)

test('a poll after /clear keeps the saved notes and merge flows', { options: { connectors: 'github' } }, async ($, on) => {
  // What /clear leaves: the store still full, the session state empty, and no session.start.
  const flows = { main: [entry], release: [] }
  const store = new Map<string, unknown>([['notes', { 'o/r#7': note }], ['flows', flows], ['activeFlow', 'release'], ['seen', []], ['notified', []]])
  fakeEngine(on, store)

  await run($, 'refresh')

  expect(store.get('notes')).toEqual({ 'o/r#7': note })
  expect(store.get('flows')).toEqual(flows)
  expect(store.get('activeFlow')).toBe('release')
})

test('the single merge flow saved before named flows becomes the "main" flow', { options: { connectors: 'github' } }, async ($, on) => {
  const store = new Map<string, unknown>([['flow', [entry]], ['seen', []], ['notified', []]])
  fakeEngine(on, store)

  await run($, 'refresh')

  expect(store.get('flows')).toEqual({ main: [entry] })
  expect(store.get('activeFlow')).toBe('main')
})

test('/followup flow <name> creates and switches flows, keeping each list apart', async ($, on) => {
  const store = new Map<string, unknown>([['flows', { main: [entry] }], ['seen', []], ['notified', []]])
  fakeEngine(on, store)

  expect(await run($, 'flow release')).toBe('Merge flow: release. All flows: main, release')
  expect(store.get('flows')).toEqual({ main: [entry], release: [] })
  expect(store.get('activeFlow')).toBe('release')

  expect(await run($, 'flow main')).toBe('Merge flow: main. All flows: main, release')
  expect(store.get('activeFlow')).toBe('main')
})

test('/followup flow rename renames the active flow, keeps its PRs and refuses a taken name', async ($, on) => {
  const store = new Map<string, unknown>([['flows', { main: [entry], release: [] }], ['activeFlow', 'main'], ['seen', []], ['notified', []]])
  fakeEngine(on, store)

  expect(await run($, 'flow rename checkout')).toBe('Merge flow renamed to checkout.')
  expect(store.get('flows')).toEqual({ checkout: [entry], release: [] })
  expect(Object.keys(store.get('flows') as object)).toEqual(['checkout', 'release'])
  expect(store.get('activeFlow')).toBe('checkout')

  expect(await run($, 'flow rename release')).toBe('Could not rename: a flow named "release" already exists.')
  expect(store.get('flows')).toEqual({ checkout: [entry], release: [] })
})

test('/followup note appends a todo once, after the ones already there', async ($, on) => {
  const store = new Map<string, unknown>([['notes', { 'o/r#7': note }], ['seen', []], ['notified', []]])
  fakeEngine(on, store)
  await run($, 'refresh')

  await run($, 'note #7 deploy after #8')
  await run($, 'note 7 deploy after #8')

  const saved = store.get('notes') as Record<string, typeof note>
  expect(saved['o/r#7']?.todos.map(t => t.text)).toEqual(['check #8', 'deploy after #8'])
})

test('a failing connector shows its error and keeps the other connectors', { options: { connectors: 'github,linear' } }, async ($, on) => {
  const store = new Map<string, unknown>([['seen', []], ['notified', []]])
  fakeEngine(on, store, [myPr])
  on('mcp.call', () => ({ value: { content: [{ type: 'text', text: 'unauthorized' }], isError: true } }))

  expect(await run($, 'refresh')).toBe('Checked: 1 item(s). Linear: unauthorized')
})

test('the add_note tool adds todos, and refuses an empty list', async ($, on) => {
  const store = new Map<string, unknown>([['seen', []], ['notified', []]])
  fakeEngine(on, store)
  await run($, 'refresh')

  const call = (input: Record<string, unknown>) =>
    $.tool.call({ tool: 'mcp__pr-followup__add_note', ...input } as Parameters<typeof $.tool.call>[0])

  expect((await call({ pr: 7, todos: [] })).isError).toBe(true)
  await call({ pr: 7, todos: ['run the backfill'] })

  const saved = store.get('notes') as Record<string, typeof note>
  expect(saved['o/r#7']?.todos).toEqual([{ text: 'run the backfill', isDone: false }])
})
