import type { MyPr, ReqPr, Ticket } from '../classify'

// What a connector gives back. Leave out what it does not know about.
export type Found = {
  repo?: string | null
  me?: string | null
  reqs?: ReqPr[]
  mine?: MyPr[]
  tickets?: Ticket[]
}
