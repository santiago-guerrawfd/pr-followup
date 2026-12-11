import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const PANE = {
  plugin: 'pr-followup',
  component: 'Pane',
  requestId: 'pr-followup',
  props: {
    title: 'Follow-up',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const SNAP = {
  repo: 'o/r',
  checkedAt: 0,
  error: null,
  items: [
    {
      key: 'k', kind: 'mine', target: 'o/r#7', ref: '#7', number: 7,
      title: 'fix(db): x', url: 'https://github.com/o/r/pull/7', note: 'approved', at: '', info: [], isNew: false,
    },
  ],
}

// A shaped atom is stored as `{ shape, value }`; the pane draws from `snap` alone.
const seed = (on: Parameters<TestBody>[1]) => {
  on('state.get', (_, e) =>
    e.key === 'snap'
      ? { value: { value: { shape: 'snap-3', value: SNAP }, version: 1 } }
      : { value: { value: undefined, version: 0 } },
  )
  on('clock.now', () => ({ value: Date.parse('2026-12-10T12:00:00Z') }))
}

test('the pane draws a PR row and the merge flow on every surface', async ($, on) => {
  seed(on)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ key: 'name:o/r#7' }))?.text).toBe('#7 fix(db)')
    expect((await ui.find({ type: 'Text', text: /Merge flow/ }))?.text).toBe('Merge flow')
    await ui.unmount()
  }
})

test('the pane shows a tab per merge flow and only the active flow\'s PRs', async ($, on) => {
  on('state.get', (_, e) =>
    e.key === 'flows'
      ? { value: { value: { shape: 'flows-1', value: { main: [], release: [{ target: 'o/r#9', repo: 'o/r', number: 9, ref: '#9', title: 'feat: y', url: 'https://github.com/o/r/pull/9' }] } }, version: 1 } }
      : e.key === 'activeFlow'
        ? { value: { value: 'release', version: 1 } }
        : { value: { value: undefined, version: 0 } },
  )
  on('clock.now', () => ({ value: Date.parse('2026-12-10T12:00:00Z') }))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ key: 'flowtab:main' }))?.text).toBe('main')
  expect((await ui.find({ key: 'flowtab:release' }))?.text).toBe('release')
  expect(await ui.find({ key: 'flowname:o/r#9' })).toBeTruthy()
  await ui.unmount()
})

test('a narrow pane shows only the PR number and emoji buttons', async ($, on) => {
  seed(on)

  for (const [bodyColumns, label] of [[40, '#7'], [80, '#7 fix(db)']] as const) {
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns } })
    expect((await ui.find({ key: 'name:o/r#7' }))?.text).toBe(label)
    expect((await ui.find({ key: 'open:o/r#7' }))?.text).toBe(bodyColumns < 60 ? '🔗' : 'Open')
    await ui.unmount()
  }
})
