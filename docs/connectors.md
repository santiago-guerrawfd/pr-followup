# Writing a connector

A connector reads items from one place (GitHub, Linear, Jira, any MCP server) and hands them to the mod. The mod does the rest: it sorts them, draws them, alerts on new ones, and remembers what you have seen.

## The contract

A connector is one async function. It returns a `Found` (`hooks/connectors/types.ts`), with only the fields it knows about:

```ts
type Found = {
  repo?: string | null // `owner/name` of the repository the PRs belong to
  me?: string | null   // your login, so your own reviews and comments are skipped
  reqs?: ReqPr[]       // PRs that ask for your review
  mine?: MyPr[]        // your open PRs
  tickets?: Ticket[]   // tickets assigned to you
}
```

`ReqPr`, `MyPr` and `Ticket` live in `hooks/classify.ts`. They follow the shape `gh pr list --json` and the Linear MCP server return.

A thrown error shows in the pane as `<Label>: <message>`. The other connectors keep working.

## Add one in three steps

1. Write `hooks/connectors/<id>.ts`:

   ```ts
   import type { EngineInterface } from 'claude-code'

   import type { Settings } from '../settings'
   import type { Found } from './types'

   export async function fetchJira($: EngineInterface, settings: Settings): Promise<Found> {
     const res = await $.mcp.call('jira', 'search_issues', { jql: 'assignee = currentUser() AND resolution = Unresolved' })
     const text = (res.content.find(b => b.type === 'text') as { text?: string } | undefined)?.text ?? ''
     if (res.isError) throw new Error(text.slice(0, 120) || 'search failed')
     const issues = JSON.parse(text).issues ?? []
     return {
       tickets: issues.map((i: any) => ({
         source: 'jira',
         id: i.key,
         title: i.fields.summary,
         url: i.self,
         status: i.fields.status.name,
         statusType: i.fields.status.statusCategory.key === 'done' ? 'completed' : 'started',
         updatedAt: i.fields.updated,
       })),
     }
   }
   ```

   The MCP server and tool names above are an example. Use the ones your server lists in `/mcp`.

2. In `hooks/connectors/index.ts`, add its label to `LABELS` and a `case` to `fetchFrom`:

   ```ts
   case 'jira':
     return fetchJira($, settings)
   ```

   Keep the `switch`. Claude Code refuses a mod that passes `$` through a dynamic call, like a function picked from a table.

3. Turn it on: set `connectors` to `github,jira`.

Then run `claude plugin validate .` and `claude plugin test .`.

## Tips

- A ticket whose `statusType` is `completed` or `canceled` is hidden.
- `source` prefixes the ticket's key, so two connectors never collide.
- Need a new setting? Add it to `userConfig` in `.claude-plugin/plugin.json` and read it in `hooks/settings.ts`.
- Reach outside the mod only through `$`: `$.mcp.call` for MCP servers, `$.process.run` for a CLI. The module has no Node or network of its own.
