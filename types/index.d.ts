export type Kind =
  | 'rereview'
  | 'review'
  | 'changes'
  | 'comment'
  | 'waiting'
  | 'ci'
  | 'ticket'
  | 'mine'
  | 'noted'
  | 'done'

export type Item = {
  key: string
  kind: Kind
  target: string
  ref: string
  number?: number
  title: string
  url: string
  who?: string
  note?: string
  at: string
  info: string[]
  isNew: boolean
}

export type Snapshot = {
  repo: string | null
  items: Item[]
  checkedAt: number | null
  error: string | null
}

export type Todo = { text: string; isDone: boolean }

export type Note = {
  target: string
  repo: string
  number: number
  ref: string
  title: string
  url: string
  todos: Todo[]
  doneAt?: string
}

export type FlowEntry = {
  target: string
  repo: string
  number: number
  ref: string
  title: string
  url: string
  doneAt?: string
}

declare module 'claude-code' {
  interface PluginState {
    'pr-followup': {
      snap: Shaped<Snapshot>
      notes: Shaped<Record<string, Note>>
      open: string | null
      flows: Shaped<Record<string, FlowEntry[]>>
      activeFlow: string
    }
  }
}
