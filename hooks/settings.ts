import type { Kind } from '../types'

// Every value a person can change, read once from the plugin's options.
export type Settings = {
  connectors: string[]
  commands: Partial<Record<Kind, string>>
  ignoreAuthors: ReadonlySet<string>
  ignoreChecks: string[]
  pollMs: number
  ticketDays: number
  ticketUrl: string
  linearServer: string
  icons: Partial<Record<Kind, string>>
  showBand: boolean
  desktopAlerts: boolean
  openOnStart: boolean
}

const list = (v: unknown) =>
  String(v ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)

const num = (v: unknown, fallback: number, min: number) => {
  const n = Number(v)
  return Number.isFinite(n) && n >= min ? n : fallback
}

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : fallback)

// A bad JSON value is ignored rather than breaking the mod.
function icons(v: unknown): Partial<Record<Kind, string>> {
  if (!v) return {}
  try {
    const parsed = JSON.parse(String(v))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).filter(([, icon]) => typeof icon === 'string')) as Partial<Record<Kind, string>>
  } catch {
    return {}
  }
}

export function readSettings(options: Record<string, unknown>): Settings {
  const review = String(options.onReviewRequested ?? '')
  return {
    connectors: list(options.connectors ?? 'github'),
    commands: {
      changes: String(options.onChangesRequested ?? ''),
      review,
      rereview: review,
      ci: String(options.onCiFailed ?? ''),
    },
    ignoreAuthors: new Set(list(options.ignoreAuthors)),
    ignoreChecks: list(options.ignoreChecks),
    pollMs: num(options.pollMinutes, 2, 1) * 60_000,
    ticketDays: Math.round(num(options.ticketDays, 14, 1)),
    ticketUrl: String(options.ticketUrl ?? ''),
    linearServer: String(options.linearServer || 'linear'),
    icons: icons(options.icons),
    showBand: bool(options.showBand, true),
    desktopAlerts: bool(options.desktopAlerts, true),
    openOnStart: bool(options.openOnStart, true),
  }
}
