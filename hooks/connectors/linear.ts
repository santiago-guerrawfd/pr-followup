import type { EngineInterface } from 'claude-code'

import type { Ticket } from '../classify'
import type { Settings } from '../settings'
import type { Found } from './types'

// Tickets assigned to you, through a connected Linear MCP server.
export async function fetchLinear($: EngineInterface, settings: Settings): Promise<Found> {
  const res = await $.mcp.call(settings.linearServer, 'list_issues', {
    assignee: 'me',
    updatedAt: `-P${settings.ticketDays}D`,
    limit: 100,
    fields: ['id', 'title', 'url', 'status', 'statusType', 'updatedAt'],
  })
  const text = (res.content.find(b => b.type === 'text') as { text?: string } | undefined)?.text ?? ''
  if (res.isError) throw new Error(text.slice(0, 120) || 'list_issues failed')
  const issues = (JSON.parse(text).issues ?? []) as Omit<Ticket, 'source'>[]
  return { tickets: issues.map(t => ({ ...t, source: 'linear' })) }
}
