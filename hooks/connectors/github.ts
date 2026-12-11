import type { EngineInterface } from 'claude-code'

import type { Found } from './types'

const PR_FIELDS = 'number,title,url,author,reviews,updatedAt'
const MY_FIELDS = 'number,title,url,isDraft,reviewDecision,reviewRequests,reviews,comments,statusCheckRollup'

let me: string | null = null

export async function gh($: EngineInterface, args: string[]): Promise<any> {
  const run = await $.process.run(['gh', ...args], { timeoutMs: 60_000 })
  if (run.exitCode !== 0) throw new Error(run.stderr.trim().split('\n')[0] || `gh exited ${run.exitCode}`)
  return JSON.parse(run.stdout)
}

// PRs of the repository in the session's folder, through the GitHub CLI (`gh`).
export async function fetchGithub($: EngineInterface): Promise<Found> {
  let repo: string
  try {
    repo = (await gh($, ['repo', 'view', '--json', 'nameWithOwner'])).nameWithOwner
  } catch {
    return { repo: null } // Not a GitHub repository: nothing to list, and no error.
  }
  me ??= (await gh($, ['api', 'user'])).login as string
  const [reqs, mine] = await Promise.all([
    gh($, ['pr', 'list', '--search', 'user-review-requested:@me', '--json', PR_FIELDS, '--limit', '50']),
    gh($, ['pr', 'list', '--author', '@me', '--json', MY_FIELDS, '--limit', '30']),
  ])
  return { repo, me, reqs, mine }
}
