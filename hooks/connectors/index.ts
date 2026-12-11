import type { EngineInterface } from 'claude-code'

import type { Settings } from '../settings'
import { fetchGithub } from './github'
import { fetchLinear } from './linear'
import type { Found } from './types'

// Every connector the mod knows, by the id the `connectors` setting uses.
// To add one: write a file next to this one, add its label here and its case below.
export const LABELS: Record<string, string> = {
  github: 'GitHub',
  linear: 'Linear',
}

// A switch, not a table of functions: the engine refuses `$` passed through a dynamic call.
export async function fetchFrom($: EngineInterface, id: string, settings: Settings): Promise<Found> {
  switch (id) {
    case 'github':
      return fetchGithub($)
    case 'linear':
      return fetchLinear($, settings)
    default:
      throw new Error(`unknown connector "${id}"`)
  }
}

export type { Found } from './types'
