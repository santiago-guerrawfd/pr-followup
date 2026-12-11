import { expect, test } from 'claude-code/testing'

import { readSettings } from './settings'

test('settings fall back on bad values instead of breaking the mod', async () => {
  const s = readSettings({ connectors: ' github , linear ,', pollMinutes: 0, ticketDays: 'x', icons: '{bad json', showBand: 'false' })
  expect(s.connectors).toEqual(['github', 'linear'])
  expect(s.pollMs).toBe(120_000)
  expect(s.ticketDays).toBe(14)
  expect(s.icons).toEqual({})
  expect(s.showBand).toBe(false)
})

test('icon overrides keep only string values, and review drives re-review too', async () => {
  const s = readSettings({ icons: '{"review":"🔍","ci":5}', onReviewRequested: '/review {number}', pollMinutes: 5 })
  expect(s.icons).toEqual({ review: '🔍' })
  expect(s.commands.rereview).toBe('/review {number}')
  expect(s.pollMs).toBe(300_000)
})
