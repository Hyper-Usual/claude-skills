/** Who acts next on a video: Claude, the owner, or nobody (done). */
export type DeskWho = 'claude' | 'you' | 'done'

export type DashTodo = { who: DeskWho; text: string; tab?: string; url?: string }

export type DashMosaic = { w: number; h: number; c: string }

export type DashReview = { url: string; item: string; v: number | null; slug?: string; uploaded?: boolean }

/** One video, as `sf dash` reports it. */
export type DashItem = {
  id: string
  kind: string
  path: string
  title: string
  video?: string | null
  stage: string
  label: string
  who: DeskWho
  todo: DashTodo[]
  dur?: number
  w?: number
  h?: number
  thumb?: string
  mosaic?: DashMosaic
  mtime?: number
  review?: DashReview | null
  n?: number
  brand?: string
  company?: string | null
  raw?: string
  /** produced (Ready folder) items */
  date?: string
  rkind?: string
  dir?: string
  caption?: boolean
  graphics?: { n: number; ok: number; wait?: string[] } | null
}

/** One step of a podcast's way from footage to Ready. */
export type DashStep = { key: string; label: string; state: 'done' | 'now' | 'todo'; note?: string }

/** Footage dropped in Media Library/To Edit/<Company>/ that isn't a project yet. */
export type DashIntake = {
  company: string
  brand?: string | null
  path: string
  kind: string
  state: string
  files?: number
  name?: string
}

export type DashGroup = {
  key: string
  kind: string
  title: string
  path: string
  items: DashItem[]
  todo?: DashTodo[]
  company?: string | null
  steps?: DashStep[]
}

export type DashBrand = {
  name: string
  display: string
  guide?: number
  looks?: string[]
  missing?: string[]
  accent?: string
  learned?: boolean
}

/** The `sf dash` snapshot (~/shortform-editor/dash/dash.json), the fields the desk reads. */
export type DashSnapshot = {
  at: string
  groups: DashGroup[]
  brands?: DashBrand[]
  library?: { items: { id: string }[]; inbox?: number }
  companies?: string[]
  produced?: DashItem[]
  intake?: { items: DashIntake[] }
}

/** A hand-off: something the owner sent to Claude, from the desk (desk/db/desk/handoffs.json, shared with Studio). */
export type DeskHand = { sig: string; what?: string; via?: string; doc?: string; at: number | string }

/** One item's approval on a package (desk/db/rev/<slug>~status.json). */
export type DeskApproval = { v?: number | null; state?: string; at?: string }

/** What the local desk db says: hand-offs, and approvals per package slug. */
export type DeskLocal = { hand: Record<string, DeskHand>; rev: Record<string, Record<string, DeskApproval>> }

export type DeskStatus = { isLoading: boolean; error?: string; readAt?: number; note?: string }

export type DeskPlace = 'home' | 'working' | 'shipped' | 'videos' | 'notes' | 'style'

/** Where the pane is: one of the five places, or a project page (by key) over it. */
export type DeskView = { place: DeskPlace; company: string; project?: string | null; showUnfiled?: boolean; theme?: 'light' | 'dark'; job?: string | null; edit?: string | null }

/** The pane's player: which video (by key), where it is (seconds into segment `seg`'s file) and the frame shown (its id). */
export type DeskPlay = {
  key: string
  label: string
  state: 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error'
  t: number
  seg: number
  frame: string
  err?: string
}

declare module 'claude-code' {
  interface PluginState {
    'shortform-desk': {
      dash: Shaped<DashSnapshot | null>
      local: Shaped<DeskLocal>
      status: DeskStatus
      view: Shaped<DeskView>
      thumbsAt: number
      play: DeskPlay
      jobAt: number
    }
  }
}
