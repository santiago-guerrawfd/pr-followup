import { expect, test } from 'claude-code/testing'

import { collect, failingChecks, fill, isExpired, linkify, shortTitle, toRows, withSeen } from './classify'

const me = 'santi'
const author = (login: string) => ({ login })
const pr = { title: 'Fees', url: 'https://github.com/o/r/pull/7', number: 7 }

test('a review request on a PR I already reviewed is a re-review', async () => {
  const all = collect({
    repo: 'o/r',
    me,
    reqs: [
      { ...pr, author: author('carol'), updatedAt: '2026-12-10T10:00:00Z', reviews: [{ id: 'r1', author: author(me), state: 'APPROVED', submittedAt: '' }] },
      { ...pr, number: 8, author: author('carol'), updatedAt: '2026-12-10T10:00:00Z', reviews: [] },
    ],
    mine: [],
    tickets: [],
    ignore: new Set(),
  })
  expect(all.map(i => i.kind)).toEqual(['rereview', 'review'])
})

test('changes requested stays after seen; a bot comment never counts; plain feedback leaves once seen', async () => {
  const all = collect({
    repo: 'o/r',
    me,
    reqs: [],
    mine: [
      {
        ...pr,
        isDraft: false,
        reviewDecision: 'CHANGES_REQUESTED',
        reviews: [{ id: 'cr1', author: author('alice'), state: 'CHANGES_REQUESTED', submittedAt: '2026-12-10T09:00:00Z' }],
        comments: [{ id: 'c1', author: author('deploy-app'), createdAt: '2026-12-10T11:00:00Z' }],
        statusCheckRollup: [],
      },
      {
        ...pr,
        number: 9,
        isDraft: false,
        reviewDecision: 'REVIEW_REQUIRED',
        reviews: [],
        comments: [{ id: 'c2', author: author('carol'), createdAt: '2026-12-10T11:00:00Z' }],
        statusCheckRollup: [],
      },
    ],
    tickets: [],
    ignore: new Set(['deploy-app']),
  })
  expect(all.map(i => `${i.ref}:${i.kind}`)).toEqual(['#7:changes', '#7:mine', '#9:comment', '#9:mine'])

  const seen = new Set(all.map(i => i.key))
  const after = withSeen(all, seen)
  expect(after.map(i => `${i.ref}:${i.kind}`)).toEqual(['#7:changes', '#7:mine', '#9:mine'])
  // One row per PR: the urgent reason leads, and a PR whose feedback was seen stays listed.
  expect(toRows(after).map(r => `${r.ref}:${r.reason}`)).toEqual(['#7:🔴 changes', '#9:· in review'])
})

test('a check that failed and then passed on a rerun is green', async () => {
  expect(
    failingChecks([
      { name: 'lint', conclusion: 'FAILURE', startedAt: '2026-12-10T09:00:00Z' },
      { name: 'lint', conclusion: 'SUCCESS', startedAt: '2026-12-10T10:00:00Z' },
      { name: 'tests', conclusion: 'TIMED_OUT', startedAt: '2026-12-10T10:00:00Z' },
    ]),
  ).toEqual(['tests'])
})

test('done tickets drop out and the command template is filled', async () => {
  const all = collect({
    repo: 'o/r',
    me,
    reqs: [],
    mine: [],
    tickets: [
      { source: 'linear', id: 'ABC-1', title: 'a', url: 'u1', status: 'Done', statusType: 'completed', updatedAt: 't' },
      { source: 'linear', id: 'ABC-2', title: 'b', url: 'u2', status: 'In Progress', statusType: 'started', updatedAt: 't' },
    ],
    ignore: new Set(),
  })
  expect(all.map(i => i.ref)).toEqual(['ABC-2'])
  expect(fill('/triage {url}', { url: 'https://x/pull/7', number: 7 }, 'o/r')).toBe(
    '/triage https://x/pull/7',
  )
})

test('notes on a merged PR live exactly 2 days after the merge', async () => {
  const note = { target: 'o/r#7', repo: 'o/r', number: 7, ref: '#7', title: 't', url: 'u', todos: [], doneAt: '2026-12-10T00:00:00Z' }
  const merged = Date.parse('2026-12-10T00:00:00Z')
  expect(isExpired(note, merged + 47 * 3_600_000)).toBe(false)
  expect(isExpired(note, merged + 49 * 3_600_000)).toBe(true)
  expect(isExpired({ ...note, doneAt: undefined }, merged + 100 * 86_400_000)).toBe(false)
})

test('after I re-request the reviewer who asked for changes, the PR waits on them instead of asking me to triage', async () => {
  const base = {
    ...pr,
    isDraft: false,
    reviewDecision: 'CHANGES_REQUESTED',
    reviews: [{ id: 'cr1', author: author('alice'), state: 'CHANGES_REQUESTED', submittedAt: '2026-12-10T09:00:00Z' }],
    comments: [],
    statusCheckRollup: [],
  }
  const run = (reviewRequests: { login: string }[]) =>
    toRows(withSeen(collect({ repo: 'o/r', me, reqs: [], mine: [{ ...base, reviewRequests }], tickets: [], ignore: new Set() }), new Set()))

  expect(run([]).map(r => r.reason)).toEqual(['🔴 changes'])
  const [row] = run([{ login: 'alice' }, { login: 'carol' }])
  expect(row?.reason).toBe('⏳ re-requested')
  expect(row?.items.map(i => i.note)).toContain('re-review requested after changes')

  // A draft still shows the re-request: the case that hid #3598 and #3468.
  const draft = toRows(withSeen(collect({ repo: 'o/r', me, reqs: [], mine: [{ ...base, isDraft: true, reviewRequests: [{ login: 'alice' }] }], tickets: [], ignore: new Set() }), new Set()))
  expect(draft.map(r => `${r.kind}:${r.reason}`)).toEqual(['waiting:⏳ re-requested'])
  expect(row?.info[0]).toBe('Waiting on: alice (re-review), carol')
})

test('a new changes request drops the re-request label, even while another reviewer is re-requested', async () => {
  const rows = toRows(
    withSeen(
      collect({
        repo: 'o/r',
        me,
        reqs: [],
        mine: [
          {
            ...pr,
            isDraft: false,
            reviewDecision: 'CHANGES_REQUESTED',
            reviewRequests: [{ login: 'bob' }],
            reviews: [
              { id: 'cr1', author: author('bob'), state: 'CHANGES_REQUESTED', submittedAt: '2026-12-08T20:38:00Z' },
              { id: 'cr2', author: author('alice'), state: 'CHANGES_REQUESTED', submittedAt: '2026-12-10T23:07:00Z' },
            ],
            comments: [],
            statusCheckRollup: [],
          },
        ],
        tickets: [],
        ignore: new Set(),
      }),
      new Set(),
    ),
  )
  expect(rows.map(r => r.reason)).toEqual(['🔴 changes'])
  // Who is still asked to review stays in the details.
  expect(rows[0]?.info[0]).toBe('Waiting on: bob (re-review)')
})

test('a row name keeps only the conventional-commit prefix', async () => {
  expect(shortTitle('fix(api): retry a request only when it is safe (ABC-33)')).toBe('fix(api)')
  expect(shortTitle('feat!: drop v1')).toBe('feat!')
  expect(shortTitle('Bump deps')).toBe('Bump deps')
})

test('a note links PRs, tickets and URLs and leaves the rest as text', async () => {
  expect(linkify('wait for #3525 then ABC-12, see https://x.dev/a', 'o/r', id => `https://tickets.example/${id}`)).toEqual([
    'wait for ',
    { text: '#3525', href: 'https://github.com/o/r/pull/3525' },
    ' then ',
    { text: 'ABC-12', href: 'https://tickets.example/ABC-12' },
    ', see ',
    { text: 'https://x.dev/a', href: 'https://x.dev/a' },
  ])
  expect(linkify('ABC-12 alone', 'o/r', null)).toEqual(['ABC-12 alone'])
})

test('preview-deploy checks never turn CI red, and approved shows a check', async () => {
  const rows = toRows(
    withSeen(
      collect({
        repo: 'o/r',
        me,
        reqs: [],
        mine: [
          {
            ...pr,
            isDraft: false,
            reviewDecision: 'APPROVED',
            reviews: [],
            comments: [],
            statusCheckRollup: [
              { name: 'preview-deploy - api', conclusion: 'FAILURE', startedAt: 't' },
              { name: 'lint', conclusion: 'SUCCESS', startedAt: 't' },
            ],
          },
        ],
        tickets: [],
        ignore: new Set(),
        ignoreChecks: ['preview-deploy'],
      }),
      new Set(),
    ),
  )
  expect(rows.map(r => r.reason)).toEqual(['○ approved'])
  expect(rows[0]?.info).toContain('CI: green')
})
