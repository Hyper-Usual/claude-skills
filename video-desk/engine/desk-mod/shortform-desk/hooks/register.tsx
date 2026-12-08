import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type {
  DashGroup,
  DashItem,
  DashIntake,
  DashSnapshot,
  DashStep,
  DashTodo,
  DeskHand,
  DeskLocal,
  DeskPlace,
  DeskPlay,
  DeskStatus,
  DeskView,
} from '../types'

// =================================================================================================================
// The Video Desk as a pane (7 Dec 2026, the owner: "change it to be a mod instead" of the claude.ai artifact).
// Same five places as the desk page: Your turn, Claude's working, Shipped, All videos, Style; a project page over them.
// Data is this Mac's own: ~/shortform-editor/dash/dash.json (sf dash; the menubar refreshes it) and the local desk db
// (desk/db: hand-offs, approvals) that Studio and the artifact share. Picking clips, checking graphics and watching and
// approving happen in the pane, with video (frames + ffplay, below); the cut check, looks and notes open in Studio
// (http://127.0.0.1:8765). "Start now" hands a step to Claude in this chat at once and records the hand-off for Studio.
// =================================================================================================================

const P = 'shortform-desk'
const dash = atom({ plugin: 'shortform-desk', key: 'dash' } as const, null, { shape: 'dash-2' })
const local = atom({ plugin: 'shortform-desk', key: 'local' } as const, { hand: {}, rev: {} }, { shape: 'local-1' })
const status = atom({ plugin: 'shortform-desk', key: 'status' } as const, { isLoading: false })
const view = atom({ plugin: 'shortform-desk', key: 'view' } as const, { place: 'home', company: 'all', project: null }, { shape: 'view-2' })
const thumbsAt = atom({ plugin: 'shortform-desk', key: 'thumbsAt' } as const, 0)

const PANE = 'video-desk'
const PANE_TITLE = 'Video desk'
const ROOT = '__HOME__/shortform-editor'
const SF = `${ROOT}/sf`
const DASH = `${ROOT}/dash/dash.json`
const DB = `${ROOT}/desk/db`
const MINI = `${ROOT}/dash/thumbs_mini`
const STUDIO = 'http://127.0.0.1:8765/'
const POLL_MS = 20000

const PLACES: { id: DeskPlace; name: string }[] = [
  { id: 'home', name: 'Your turn' },
  { id: 'working', name: "Claude's working" },
  { id: 'shipped', name: 'Shipped' },
  { id: 'videos', name: 'All videos' },
  { id: 'notes', name: 'Notes' },
  { id: 'style', name: 'Style' },
]
const TALIAS: Record<string, string> = { clips: 'pick', pick: 'pick', review: 'cut', cut: 'cut', watch: 'cut', storyboard: 'cut', board: 'cut', graphics: 'gfx', gfx: 'gfx', looks: 'looks', look: 'looks', transcript: 'trans', cutcheck: 'trans' }
const SKILL: Record<string, string> = { episode: 'podcast-edit-local', clip: 'podcast-clips-local', reel: 'reel-edit-local', longform: 'longform-edit-local' }
const STEPL: Record<string, string> = { prep: 'Prep', edit: 'Edit', cutcheck: 'Check the cut', render: 'Render', ready: 'Episode shipped', pick: 'Pick clips', look: 'Look', cut: 'Cut clips', approve: 'Approve', ship: 'Clips shipped' }

type Tone = 'you' | 'claude' | 'done' | 'bad' | 'idle'

// ---------------------------------------------------------------------------------------------------------------
// Small helpers (as the desk page has them)
// ---------------------------------------------------------------------------------------------------------------
const pad2 = (n: number) => String(n).padStart(2, '0')
const shortTitle = (t: string) => String(t || '').replace(/^Deeper Diligence - /, '')
const itemName = (it: DashItem) => (it.kind === 'clip' && it.n ? `${pad2(it.n)} · ` : '') + String(it.title || '').replace(/^\d\d · /, '')
const parseAt = (a: unknown) => {
  const t = typeof a === 'number' ? a : Date.parse(String(a || ''))
  return Number.isFinite(t) ? t : 0
}
const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const whenStr = (t: number) => {
  const d = new Date(t)
  return d.toDateString() === new Date().toDateString() ? hhmm(t) : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${hhmm(t)}`
}
const fmtDur = (s?: number) => {
  if (!s) return ''
  const m = Math.floor(s / 60)
  return m >= 60 ? `${Math.floor(m / 60)}h${pad2(m % 60)}` : `${m}:${pad2(Math.round(s % 60))}`
}
/** The hourly autopilot (cron 5 * * * *, UTC). */
const nextRun = () => {
  const d = new Date()
  d.setUTCSeconds(0, 0)
  if (d.getUTCMinutes() >= 5) d.setUTCHours(d.getUTCHours() + 1)
  d.setUTCMinutes(5)
  return d.getTime()
}
const kindName = (x: DashItem) => (x.rkind === 'podcast' ? 'Podcast' : x.rkind === 'longform' || x.rkind === 'long form' ? 'Long form' : 'Short')
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

// ---------------------------------------------------------------------------------------------------------------
// Projects and tasks: the desk page's model, ported (dashboard/src/desk.js: allProjects, tasksOf, claudeWork, stepsOf)
// ---------------------------------------------------------------------------------------------------------------
type Proj = { key: string; kind: string; title: string; path: string; company: string | null; steps: DashStep[]; todo: DashTodo[]; items: DashItem[]; slug: string | null; single?: boolean }
type Task = { id: string; kind: string; p: Proj; slug: string | null; items: DashItem[]; todo: DashTodo[]; verb: string; title: string; sub: string; sig: string }
type Sent = { at: number; what: string; via?: string }
type Work =
  | { kind: 'steps'; p: Proj; running: DashItem[]; queued: DashItem[]; todo: DashTodo[] }
  | { kind: 'sent'; p: Proj; t: Task; s: Sent }
  | { kind: 'intake'; x: DashIntake }

type Ctx = { snap: DashSnapshot | null; loc: DeskLocal; company: string }

const slugOf = (items: DashItem[]) => items.map(i => i.review?.slug).find(Boolean) ?? null
function allProjects(snap: DashSnapshot | null): Proj[] {
  const out: Proj[] = []
  for (const g of snap?.groups ?? []) {
    if (g.kind === 'reels') {
      for (const it of g.items)
        out.push({ key: `i:${it.id}`, kind: it.kind === 'longform' ? 'longform' : 'reel', title: it.title, path: it.path, company: it.company ?? null, steps: [], todo: [], items: [it], slug: slugOf([it]), single: true })
    } else out.push({ key: g.key, kind: g.kind, title: g.title, path: g.path, company: g.company ?? null, steps: g.steps ?? [], todo: g.todo ?? [], items: g.items ?? [], slug: slugOf(g.items ?? []) })
  }
  return out
}
const inCo = (c: Ctx, x: { company?: string | null } | null | undefined) => c.company === 'all' || (x?.company ?? null) === c.company
const projects = (c: Ctx) => allProjects(c.snap).filter(p => inCo(c, p))
const filed = (p: Proj) => !!p.company && p.kind !== 'batch'
const intake = (c: Ctx) => (c.snap?.intake?.items ?? []).filter(x => inCo(c, x))
const approvalOf = (c: Ctx, slug: string | null, it: DashItem) => {
  const s = slug && it.review ? c.loc.rev[slug]?.[it.review.item] : undefined
  return s && s.state === 'approved' && s.v === it.review?.v ? s : null
}

const taskKind = (stage: string) => (stage === 'cutcheck' ? 'trans' : stage === 'look' ? 'looks' : stage === 'graphics' || stage === 'board' ? 'gfx' : stage === 'review' ? 'cut' : 'project')
// JSON.stringify turns undefined into null inside arrays, as the page's sigOf does: the same sig on both sides.
const sigOf = (t: { kind: string; todo: DashTodo[]; items: DashItem[] }) =>
  JSON.stringify([t.kind, t.todo.map(x => x.text), t.items.map(i => [i.id, i.label, i.review ? i.review.v : undefined, i.graphics ? i.graphics.wait : undefined])])

function describe(c: Ctx, t: Omit<Task, 'verb' | 'title' | 'sub' | 'sig'>): { verb: string; title: string; sub: string } {
  const n = t.items.length
  const num = (s: string) => +((/\((\d+)\)/.exec(s || '') ?? [])[1] ?? 0)
  if (t.kind === 'trans') return { verb: 'Check the cut', title: 'Check the cut', sub: "Claude's proposed cut, before the edit: struck words, pauses, the waveform. Approve starts the edit." }
  if (t.kind === 'pick') return { verb: 'Pick clips', title: 'Pick clips', sub: t.todo[0] ? t.todo[0].text.replace(/^Pick clips:\s*/i, '').replace(/\s*\([^)]*tab\)\s*$/i, '') : '' }
  if (t.kind === 'looks') return { verb: 'Pick a look', title: 'Pick a look', sub: n > 1 ? `${n} videos wait for a look` : 'The first video of this brand: choose how it looks' }
  if (t.kind === 'gfx') {
    const g = t.items.reduce((s, i) => s + (num(i.label) || (i.graphics?.wait?.length ?? 0)), 0)
    const board = t.items.some(i => i.stage === 'board')
    return { verb: 'Check graphics', title: board ? 'OK the angles and graphics' : 'Check graphics', sub: board ? 'The angles and graphics board' : g ? `${plural(g, 'graphic')} to OK or veto` : 'Graphics to OK or veto' }
  }
  if (t.kind === 'cut') {
    const ok = t.items.filter(i => approvalOf(c, t.slug, i)).length
    const v = n === 1 ? t.items[0] : null
    return {
      verb: 'Watch',
      title: n === 1 ? 'Watch and approve' : `Watch and approve ${n} videos`,
      sub: v
        ? `${itemName(v)}${v.review?.v ? ` · v${v.review.v}` : ''}`
        : `${ok ? `${ok} of ${n} approved · ` : ''}${t.items.map(i => (i.n ? pad2(i.n) : itemName(i))).slice(0, 8).join(', ')}${n > 8 ? '…' : ''}`,
    }
  }
  const x = t.todo[0]?.text ?? t.items[0]?.todo?.[0]?.text ?? t.items[0]?.label ?? ''
  return { verb: 'Open', title: 'Needs you', sub: x }
}

function tasksOf(c: Ctx, p: Proj): Task[] {
  if (!filed(p)) return []
  const by = new Map<string, Omit<Task, 'verb' | 'title' | 'sub' | 'sig'>>()
  const add = (kind: string) => {
    if (kind !== 'project' && kind !== 'trans' && !p.slug) kind = 'project' // the cut check comes before any desk package
    let t = by.get(kind)
    if (!t) by.set(kind, (t = { id: `${p.key}:${kind}`, kind, p, slug: p.slug, items: [], todo: [] }))
    return t
  }
  for (const t of p.todo ?? []) if (t.who === 'you') add(TALIAS[t.tab ?? ''] ?? 'project').todo.push(t)
  for (const i of p.items) if (i.who === 'you') add(taskKind(i.stage)).items.push(i)
  const order = ['trans', 'pick', 'looks', 'gfx', 'cut', 'project']
  return [...by.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).map(t => ({ ...t, ...describe(c, t), sig: sigOf(t) }))
}

/** A hand-off counts while the desk still shows the same thing waiting; an approval of the current version counts too. */
function sentOf(c: Ctx, t: Task): Sent | null {
  const h = c.loc.hand[t.id]
  if (h && h.sig === t.sig) return { at: parseAt(h.at), what: h.what ?? t.title, via: h.via }
  if (t.kind === 'cut' && t.slug && t.items.length && t.items.every(i => approvalOf(c, t.slug, i))) {
    return { at: Math.max(...t.items.map(i => parseAt(approvalOf(c, t.slug, i)?.at))), what: t.items.length === 1 ? 'Approved' : `Approved all ${t.items.length}` }
  }
  return null
}
const allTasks = (c: Ctx) => projects(c).flatMap(p => tasksOf(c, p))
const yourTasks = (c: Ctx) => allTasks(c).filter(t => !sentOf(c, t))

function claudeWork(c: Ctx): Work[] {
  const rows: Work[] = []
  for (const p of projects(c).filter(filed)) {
    const items = p.items.filter(i => i.who === 'claude')
    const todo = (p.todo ?? []).filter(t => t.who === 'claude')
    if (items.length || todo.length) rows.push({ kind: 'steps', p, running: items.filter(i => i.stage === 'running'), queued: items.filter(i => i.stage !== 'running'), todo })
  }
  for (const t of allTasks(c)) {
    const s = sentOf(c, t)
    if (s) rows.push({ kind: 'sent', p: t.p, t, s })
  }
  for (const x of intake(c)) rows.push({ kind: 'intake', x })
  const rank = (r: Work) => (r.kind === 'sent' ? 0 : r.kind === 'steps' && r.running.length ? 1 : r.kind === 'intake' ? 2 : 3)
  return rows.sort((a, b) => rank(a) - rank(b))
}

function stepsOf(c: Ctx, p: Proj): { label: string; note?: string; state: 'done' | 'you' | 'claude' | 'todo' }[] {
  const ts = tasksOf(c, p).filter(t => !sentOf(c, t))
  const you = (k: string) => ts.some(t => t.kind === k)
  if (p.steps.length) {
    const whoNow = (k: string) => ((k === 'pick' && you('pick')) || (k === 'look' && you('looks')) || (k === 'cut' && you('gfx')) || (k === 'approve' && you('cut')) ? 'you' : 'claude')
    return p.steps.map(s => ({ label: STEPL[s.key] ?? s.label, note: s.note, state: s.state === 'done' ? 'done' : s.state === 'now' ? whoNow(s.key) : 'todo' }))
  }
  const it = p.items[0]
  if (!it) return []
  const order = ['Plan', 'Look', 'Graphics', 'Render', 'Approve', 'Shipped']
  const cur = ({ plan: 0, look: 1, looks: 1, graphics: 2, film: 2, export: 2, board: 2, render: 3, rerender: 3, running: 3, review: 4, upload: 4, deliver: 4, ready: 6, done: 6, skipped: 6 } as Record<string, number>)[it.stage] ?? 0
  return order.map((label, i) => ({ label, state: i < cur ? 'done' : i === cur ? (it.who === 'you' ? 'you' : 'claude') : 'todo' }))
}

function statusOf(c: Ctx, p: Proj): { tone: Tone; text: string } {
  const all = tasksOf(c, p)
  const ts = all.filter(t => !sentOf(c, t))
  if (ts[0]) return { tone: 'you', text: `Your turn: ${ts[0].verb.toLowerCase()}` }
  if (all.some(t => sentOf(c, t))) return { tone: 'claude', text: 'With Claude' }
  const ci = p.items.find(i => i.who === 'claude')
  if (ci) return { tone: 'claude', text: ci.stage === 'running' ? ci.label : `Claude: ${ci.label.toLowerCase()}` }
  if ((p.todo ?? []).some(t => t.who === 'claude')) return { tone: 'claude', text: 'Claude: next step' }
  if (p.items.some(i => i.stage === 'ready')) return { tone: 'done', text: 'Shipped' }
  if (p.items.some(i => i.who === 'you')) return { tone: 'idle', text: 'To watch' }
  return { tone: 'done', text: 'Done' }
}

const shippedSorted = (c: Ctx) =>
  (c.snap?.produced ?? []).filter(x => inCo(c, x)).slice().sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || (b.mtime ?? 0) - (a.mtime ?? 0))


// ---------------------------------------------------------------------------------------------------------------
// The Mac: this session runs on it, so the pane reads files and runs commands itself
// ---------------------------------------------------------------------------------------------------------------
let dashMtime = 0
let polling = false
let localSig = ''
// Thumbnails, by size: 'row' (sips -Z 108, ~3 KB) for list rows, 'card' (-Z 300, ~10 KB) for the 3:4 video cards.
// Keyed `${size}:${path}` (the latest) and `${size}:${path}:${mtime}` (made already).
const thumbCache = new Map<string, string>()
/** The terminal's copies: `${size}:${path}` -> a PNG on disk. */
const thumbPng = new Map<string, string>()
let thumbsBusy = false
const THUMB_SIZES = { row: { z: 108, q: 50 }, card: { z: 300, q: 55 } } as const

async function readJson($: any, path: string): Promise<any> {
  try {
    return JSON.parse(await $.fs.read(path))
  } catch {
    return null
  }
}

async function readLocal($: any, snap: DashSnapshot | null): Promise<DeskLocal> {
  const hand = ((await readJson($, `${DB}/desk/handoffs.json`)) ?? {}) as Record<string, DeskHand>
  const slugs = new Set<string>()
  for (const p of allProjects(snap)) if (p.slug) slugs.add(p.slug)
  const rev: DeskLocal['rev'] = {}
  for (const s of slugs) {
    const st = await readJson($, `${DB}/rev/${s}~status.json`)
    if (st && typeof st === 'object') rev[s] = st
  }
  return { hand, rev }
}

/** Re-read dash.json when it changed (the menubar and every sf stage rewrite it), and the local desk db each time.
 * Writes only what changed, so the pane redraws only when there is something new to show. */
async function poll($: any, force = false) {
  if (polling) return
  polling = true
  try {
    let snap = (await read($, dash)) as DashSnapshot | null
    const st = await $.fs.stat(DASH).catch(() => null)
    if (st && (force || st.mtimeMs !== dashMtime || !snap)) {
      const s = await readJson($, DASH)
      if (s && Array.isArray(s.groups)) {
        snap = s as DashSnapshot
        dashMtime = st.mtimeMs
        await update($, dash, () => snap)
      }
    }
    const loc = await readLocal($, snap)
    const sig = JSON.stringify(loc)
    if (force || sig !== localSig) {
      localSig = sig
      await update($, local, () => loc)
    }
    const error = snap ? undefined : "Couldn't read ~/shortform-editor/dash/dash.json yet"
    const cur = (await read($, status)) as DeskStatus
    if (cur.error !== error) await update($, status, (x: DeskStatus) => ({ ...x, error }))
    if (snap) void loadThumbs($, snap)
    void loadThreads($)
    void loadInspo($)
  } catch (err: any) {
    await update($, status, (x: DeskStatus) => ({ ...x, error: String(err?.message ?? err) }))
  } finally {
    polling = false
  }
}

/** Refresh: sf dash scans every project again (takes a while), then the pane re-reads it. */
async function rescan($: any) {
  const s = (await read($, status)) as DeskStatus
  if (s.isLoading) return
  await update($, status, (x: DeskStatus) => ({ ...x, isLoading: true, note: 'Scanning your projects…' }))
  try {
    const r = await $.process.run([SF, 'dash'], { cwd: ROOT, timeoutMs: 180000 })
    await update($, status, (x: DeskStatus) => ({ ...x, note: r.exitCode === 0 ? undefined : `sf dash exited ${r.exitCode}` }))
  } catch (err: any) {
    await update($, status, (x: DeskStatus) => ({ ...x, note: `sf dash: ${String(err?.message ?? err)}` }))
  }
  await update($, status, (x: DeskStatus) => ({ ...x, isLoading: false }))
  jobs.clear()
  await poll($, true)
}

/** Small copies of each dash thumb (sips), kept in dash/thumbs_mini/<size>/, read into the pane as base64. */
async function loadThumbs($: any, snap: DashSnapshot) {
  if (thumbsBusy) return
  thumbsBusy = true
  let got = 0
  try {
    const all = [...(snap.groups ?? []).flatMap(g => g.items), ...(snap.produced ?? [])].filter(x => x.thumb)
    const seen = new Set<string>()
    for (const x of all) {
      const src = String(x.thumb)
      if (seen.has(src)) continue
      seen.add(src)
      const st = await $.fs.stat(src).catch(() => null)
      if (!st) continue
      for (const [size, o] of Object.entries(THUMB_SIZES)) {
        const made = `${size}:${src}:${st.mtimeMs}`
        if (termSeen && !thumbPng.has(`${size}:${src}`)) {
          const png = `${MINI}/${size}-png/${src.split('/').pop()?.replace(/\.[a-z0-9]+$/i, '')}.png`
          const ps = await $.fs.stat(png).catch(() => null)
          let ok = !!ps && ps.mtimeMs >= st.mtimeMs
          if (!ok) {
            await $.process.run(['mkdir', '-p', `${MINI}/${size}-png`])
            const r = await $.process.run(['sips', '-s', 'format', 'png', '-Z', String(o.z), src, '--out', png]).catch(() => null)
            ok = !!r && r.exitCode === 0
          }
          if (ok) {
            thumbPng.set(`${size}:${src}`, png)
            got += 1
          }
        }
        if (thumbCache.has(made)) continue
        const dir = `${MINI}/${size}`
        const dst = `${dir}/${src.split('/').pop()}`
        const ds = await $.fs.stat(dst).catch(() => null)
        if (!ds || ds.mtimeMs < st.mtimeMs) {
          await $.process.run(['mkdir', '-p', dir])
          const r = await $.process.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', String(o.q), '-Z', String(o.z), src, '--out', dst]).catch(() => null)
          if (!r || r.exitCode !== 0) continue
        }
        const b = await $.fs.read(dst, { as: 'bytes' }).catch(() => null)
        if (b?.base64) {
          thumbCache.set(made, '1')
          thumbCache.set(`${size}:${src}`, b.base64)
          got += 1
        }
      }
    }
  } finally {
    thumbsBusy = false
  }
  if (got) await update($, thumbsAt, () => Date.now())
}

async function openOnMac($: any, target: string, reveal = false) {
  try {
    const r = await $.process.run(reveal ? ['open', '-R', target] : ['open', target])
    if (r.exitCode !== 0) $.ui.toast(`Couldn't open ${target.split('/').pop()}`)
  } catch {
    $.ui.toast("Couldn't open it on your Mac")
  }
}

/** A hand-off goes where Studio and the artifact see it: Studio's db API, else the file itself. */
async function recordHand($: any, id: string, rec: Omit<DeskHand, 'at'>) {
  const cur = ((await readJson($, `${DB}/desk/handoffs.json`)) ?? {}) as Record<string, DeskHand>
  const now = Date.now()
  const next: Record<string, DeskHand> = {}
  for (const [k, v] of Object.entries(cur)) if (v && now - parseAt(v.at) < 14 * 86400e3) next[k] = v // keep two weeks
  next[id] = { ...rec, at: now }
  const body = JSON.stringify(next)
  let ok = false
  try {
    const r = await $.http.fetch(`${STUDIO}api/db/desk/handoffs`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body })
    ok = !!r?.ok
  } catch {}
  if (!ok) {
    try {
      await $.process.run(['mkdir', '-p', `${DB}/desk`])
      await $.fs.write(`${DB}/desk/handoffs.json`, body)
    } catch {}
  }
  await update($, local, (l: DeskLocal) => ({ ...l, hand: next }))
}

/** "Start now": hand a step that's Claude's to Claude in this chat, now, instead of waiting for the hourly run. */
async function startNow($: any, w: Extract<Work, { kind: 'steps' }>) {
  const p = w.p
  const it = w.queued[0]
  const what = (it && (it.todo?.[0]?.text || it.label)) || w.todo[0]?.text || 'the next step'
  const kind = it ? it.kind : p.kind
  const sig = JSON.stringify([w.queued.map(i => [i.id, i.label]), w.todo.map(t => t.text)])
  void $.prompt.submit({
    asUser: true,
    text:
      `From the video desk: start now on ${p.title} (${kind}): ${what}. Folder: ${it?.path ?? p.path}. ` +
      `Skill: ${SKILL[kind] ?? 'video editing'}; go up to my next stop, then say in one line what waits for me.`,
  })
  await recordHand($, `start:${p.key}`, { sig, what: 'Start now', via: 'relay' })
  $.ui.toast('Sent to Claude in this chat')
}

/** "Ask Claude" on a decision of his: hand the whole task over (he decides in words instead of on the page). */
async function askAbout($: any, t: Task) {
  void $.prompt.submit({
    asUser: true,
    text:
      `From the video desk: "${t.title}" on ${t.p.title} (${t.p.kind}) — ${t.sub}. Folder: ${t.items[0]?.path ?? t.p.path}. ` +
      `Show me what you need from me for this step here in the chat (sf desk has the desk's notes), using ${SKILL[t.items[0]?.kind ?? t.p.kind] ?? 'the editing skill'}.`,
  })
}

const setView = ($: any, f: (v: DeskView) => DeskView) => update($, view, f)

// ---------------------------------------------------------------------------------------------------------------
// Video in the pane (7 Dec 2026, the owner: "the mod can play a clip inside of it, I've seen others do it"). Done the way the
// video mods do it (ssenge/ClaudeVideoMod, brogrammerMW/claude-youtube-mod): ONE ffmpeg decodes in real time (-re), rewrites
// one small jpeg 12 times a second (-update 1 -atomic_writing 1) and sends the sound as raw PCM through a named pipe to
// ffplay (-nodisp): one decoder, one clock, so picture and sound stay together and playback starts at once. Those mods draw
// the frame with the terminal's Image and $.ui.blit; the desktop pane has neither, so the frame goes in as an Svg image,
// redrawn on every new frame. The cut check plays sound only, the kept stretches alone (aselect), paced by the pipe.
// ---------------------------------------------------------------------------------------------------------------
const FFMPEG = '/opt/homebrew/bin/ffmpeg'
const FFPLAY = '/opt/homebrew/bin/ffplay'
const FFPROBE = '/opt/homebrew/bin/ffprobe'
const PLAY_DIR = `${ROOT}/dash/pane_play`
const FPS = 12
const VF = `fps=${FPS},scale='if(gt(iw,ih),384,-2)':'if(gt(iw,ih),-2,384)'`
// The terminal shows real pixels (Image): 24 fps PNGs at 540 px, which the terminal reads itself from the file, swapped
// in place with $.ui.blit, so no frame passes through the mod and nothing redraws per frame.
const TFPS = 24
const TVF = `fps=${TFPS},scale='if(gt(iw,ih),540,-2)':'if(gt(iw,ih),-2,540)'`
/** The surface that drew the pane last: where the next video plays and which pictures get made. */
let lastSurface = 'desktop'
let termSeen = false
const IDLE: DeskPlay = { key: '', label: '', state: 'idle', t: 0, seg: 0, frame: '' }
const play = atom({ plugin: 'shortform-desk', key: 'play' } as const, IDLE)

type Seg = { file: string; from: number; to: number }
/** What to play: segments of files end to end (a clip across episode parts), or sound only over kept stretches (`keep`). */
type PlayReq = { key: string; label: string; wide: boolean; segs: Seg[]; audioOnly?: boolean; keep?: [number, number][] }
type Run = { dir: string; kids: any[]; term: boolean }

let pReq: PlayReq | null = null
let pSeg = 0
let pGen = 0 // bumps on every start, pause and stop: a stale run sees it and lets go
let pRun: Run | null = null
let pFrom = 0 // the source time this run started at
let pClock = { t: 0, at: 0 } // ffplay's clock (seconds of sound played this run) and when it was read
let pTimer: { cancel: () => void } | null = null
let pFrame = '' // the frame on screen (base64 jpeg); the atom holds only its id, so $.state stays small
let pShown = ''
let pSecond = -1
/** The terminal's frame: the file and how many times it changed (Image's generation). */
let pTerm = { file: '', gen: 0, mtime: 0 }

const hashStr = (s: string) => {
  let x = 5381
  for (let i = 0; i < s.length; i++) x = ((x * 33) ^ s.charCodeAt(i)) >>> 0
  return x.toString(36)
}
const fmtT = (s: number) => {
  s = Math.max(0, s || 0)
  const m = Math.floor(s / 60)
  return m >= 60 ? `${Math.floor(m / 60)}:${pad2(m % 60)}:${pad2(Math.floor(s % 60))}` : `${m}:${pad2(Math.floor(s % 60))}`
}

/** Output seconds between source times a and b: only the kept stretches when there are any. */
function keptBetween(req: PlayReq, a: number, b: number) {
  if (!req.keep) return Math.max(0, b - a)
  let s = 0
  for (const [x, y] of req.keep) {
    const lo = Math.max(x, a)
    const hi = Math.min(y, b)
    if (hi > lo) s += hi - lo
  }
  return s
}
/** The source time `o` seconds of output after source time `from`. */
function srcAfter(req: PlayReq, from: number, o: number) {
  if (!req.keep) return from + o
  let left = Math.max(0, o)
  for (const [x, y] of req.keep) {
    if (y <= from) continue
    const lo = Math.max(x, from)
    if (y - lo >= left) return lo + left
    left -= y - lo
  }
  return req.keep[req.keep.length - 1]?.[1] ?? from
}
/** ffmpeg's filter keeping only the kept stretches after `from` (times relative to it), the next 150 at most. */
function aselectFor(keep: [number, number][], from: number, to: number) {
  const r = keep.filter(([x, y]) => y > from && x < to).slice(0, 150).map(([x, y]) => [Math.max(x, from) - from, Math.min(y, to) - from]).filter(([x, y]) => (y ?? 0) > (x ?? 0))
  return `aselect='${r.map(([x, y]) => `between(t,${(x ?? 0).toFixed(3)},${(y ?? 0).toFixed(3)})`).join('+') || '0'}',asetpts=N/SR/TB`
}

const estOut = () => pClock.t + Math.min(1, Math.max(0, (Date.now() - pClock.at) / 1000))
function stopTicker() {
  try {
    pTimer?.cancel()
  } catch {}
  pTimer = null
}
/** Ends a run: its two children (leaving their streams), and anything still holding its folder. */
async function killRun($: any, run: Run | null) {
  if (!run) return
  for (const k of run.kids) {
    try {
      void k.return?.()
    } catch {}
  }
  await $.process.run(['pkill', '-f', run.dir]).catch(() => null)
}

async function tick($: any) {
  const run = pRun
  const req = pReq
  if (!run || !req) return
  const t = srcAfter(req, pFrom, estOut())
  if (req.audioOnly) {
    if (Math.floor(t) !== pSecond) {
      pSecond = Math.floor(t)
      await update($, play, (p: DeskPlay): DeskPlay => ({ ...p, t }))
    }
    return
  }
  if (run.term) {
    const st = await $.fs.stat(`${run.dir}/frame.png`).catch(() => null)
    if (!st || (pTerm.file === `${run.dir}/frame.png` && st.mtimeMs === pTerm.mtime) || run !== pRun) return
    const first = pTerm.file !== `${run.dir}/frame.png`
    pTerm = { file: `${run.dir}/frame.png`, gen: pTerm.gen + 1, mtime: st.mtimeMs }
    const r = first ? null : await $.ui.blit({ requestId: PANE, key: 'vid', source: { file: pTerm.file, format: 'png', generation: pTerm.gen } }).catch(() => null)
    // the first frame (or a pane that wasn't showing it) needs a redraw; after that only the time, once a second
    if (first || !r || r.deny || Math.floor(t) !== pSecond) {
      pSecond = Math.floor(t)
      await update($, play, (p: DeskPlay): DeskPlay => ({ ...p, t, frame: `${pTerm.file}:${first || !r || r.deny ? pTerm.gen : 'b'}` }))
    }
    return
  }
  const st = await $.fs.stat(`${run.dir}/frame.jpg`).catch(() => null)
  if (!st || `${run.dir}:${st.mtimeMs}` === pShown) return
  const b = await $.fs.read(`${run.dir}/frame.jpg`, { as: 'bytes' }).catch(() => null)
  if (!b?.base64 || run !== pRun) return
  pFrame = b.base64
  pShown = `${run.dir}:${st.mtimeMs}`
  await update($, play, (p: DeskPlay): DeskPlay => ({ ...p, t, frame: pShown }))
}

/** Play a request from segment `seg` at source time `t` (default: the segment's start). */
async function playStart($: any, req: PlayReq, seg = 0, t?: number) {
  const s = req.segs[seg]
  if (!s) return
  const gen = ++pGen
  const old = pRun
  pRun = null
  stopTicker()
  void killRun($, old)
  pReq = req
  pSeg = seg
  await update($, play, (): DeskPlay => ({ key: req.key, label: req.label, state: 'loading', t: t ?? s.from, seg, frame: pShown }))
  if (!(s.to > s.from)) {
    const r = await $.process.run([FFPROBE, '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', s.file]).catch(() => null)
    s.to = parseFloat(r?.stdout ?? '') || s.from + 60
  }
  const at = Math.max(s.from, Math.min(t ?? s.from, s.to - 0.3))
  const dir = `${PLAY_DIR}/run-${gen}`
  await $.process.run(['mkdir', '-p', dir]).catch(() => null)
  const fifo = await $.process.run(['mkfifo', `${dir}/pcm`]).catch(() => null)
  if (gen !== pGen) return
  if (!fifo || fifo.exitCode !== 0) {
    await update($, play, (p: DeskPlay): DeskPlay => ({ ...p, state: 'error', err: "Couldn't set up the player (mkfifo)" }))
    return
  }
  const ff = [FFMPEG, '-v', 'error', '-nostdin', ...(req.audioOnly ? [] : ['-re']), '-ss', at.toFixed(3), '-t', (s.to - at).toFixed(3), '-i', s.file]
  const term = lastSurface === 'terminal'
  if (!req.audioOnly && term) ff.push('-map', '0:v:0', '-vf', TVF, '-compression_level', '1', '-f', 'image2', '-update', '1', '-atomic_writing', '1', `${dir}/frame.png`)
  else if (!req.audioOnly) ff.push('-map', '0:v:0', '-vf', VF, '-q:v', '6', '-f', 'image2', '-update', '1', '-atomic_writing', '1', `${dir}/frame.jpg`)
  ff.push('-map', '0:a:0', ...(req.keep ? ['-af', aselectFor(req.keep, at, s.to)] : []), '-ar', '48000', '-ac', '2', '-f', 's16le', '-y', `${dir}/pcm`)
  const sound = $.process.spawn({ argv: [FFPLAY, '-nodisp', '-autoexit', '-stats', '-f', 's16le', '-ar', '48000', '-ch_layout', 'stereo', '-i', `${dir}/pcm`] })
  const decoder = $.process.spawn({ argv: ff })
  const run: Run = { dir, kids: [sound, decoder], term }
  pRun = run
  pFrom = at
  pClock = { t: 0, at: Date.now() + 300 } // ffplay takes a moment to start; its own clock takes over once it talks
  pSecond = -1
  await update($, play, (p: DeskPlay): DeskPlay => ({ ...p, state: 'playing', t: at, err: undefined }))
  pTimer = $.clock.every(term ? 40 : 80, () => void tick($))
  let why = ''
  void (async () => {
    try {
      for await (const ch of decoder) why += String(ch?.text ?? '')
    } catch {}
  })()
  void (async () => {
    let heard = false
    try {
      for await (const ch of sound) {
        if (gen !== pGen) break
        heard = true
        const m = [...String(ch?.text ?? '').matchAll(/(-?\d+\.\d+)\s+M-A:/g)].pop()
        const ck = Number(m?.[1])
        if (ck > 0) pClock = { t: ck, at: Date.now() }
      }
    } catch {}
    if (gen !== pGen) return
    pRun = null
    stopTicker()
    void killRun($, run)
    if (!heard) {
      const msg = why.trim().split('\n').pop()
      await update($, play, (p: DeskPlay): DeskPlay => ({ ...p, state: 'error', err: msg ? `ffmpeg: ${msg.slice(0, 120)}` : "Couldn't play the sound (ffplay)" }))
      return
    }
    if (seg + 1 < req.segs.length) return void playStart($, req, seg + 1)
    await update($, play, (p: DeskPlay): DeskPlay => ({ ...p, state: 'ended', t: s.to }))
  })()
}

async function playPause($: any) {
  if (!pReq) return
  const t = Math.min(pReq.segs[pSeg]?.to ?? 0, srcAfter(pReq, pFrom, estOut()))
  pGen++
  const run = pRun
  pRun = null
  stopTicker()
  void killRun($, run)
  await update($, play, (p: DeskPlay): DeskPlay => ({ ...p, state: 'paused', t }))
}
async function playSeek($: any, d: number) {
  const req = pReq
  if (!req) return
  const p = (await read($, play)) as DeskPlay
  const cur = p.state === 'playing' && pRun ? srcAfter(req, pFrom, estOut()) : p.t
  const s = req.segs[pSeg]
  let to = Math.max(s?.from ?? 0, cur + d)
  if (req.keep) to = srcAfter(req, to, 0) // out of a cut stretch, onto the next kept one
  await playStart($, req, pSeg, to)
}
async function playStop($: any) {
  pGen++
  const run = pRun
  pRun = null
  stopTicker()
  void killRun($, run)
  pReq = null
  pFrame = ''
  pShown = ''
  pTerm = { file: '', gen: 0, mtime: 0 }
  await update($, play, () => IDLE)
}

/** Jump to a point of the whole request (seconds of output: segments end to end, kept stretches only). */
async function playJump($: any, req: PlayReq, out: number) {
  let left = Math.max(0, out)
  for (let i = 0; i < req.segs.length; i++) {
    const s = req.segs[i]!
    const len = keptBetween(req, s.from, s.to)
    if (left < len || i === req.segs.length - 1) return playStart($, req, i, srcAfter(req, s.from, Math.min(left, Math.max(0, len - 0.3))))
    left -= len
  }
}

/** Seconds into the whole request (its segments end to end, kept stretches only): where the player is, and how long. */
function playPos(req: PlayReq, p: DeskPlay) {
  let before = 0
  for (let i = 0; i < p.seg; i++) before += keptBetween(req, req.segs[i]?.from ?? 0, req.segs[i]?.to ?? 0)
  const s = req.segs[p.seg]
  const total = req.segs.reduce((a, x) => a + keptBetween(req, x.from, x.to), 0)
  return { pos: before + keptBetween(req, s?.from ?? 0, p.t), total }
}

// ---------------------------------------------------------------------------------------------------------------
// Jobs in the pane: pick clips, check graphics, watch and approve. The package (dashboard/data/<slug>.json, written by
// sf review) has the candidates and graphics; his calls go to the desk db as Studio writes them (rev/<slug>~picker,
// ~motion, ~status), through Studio's db API or the file itself, so Studio, the artifact and the skills read the same.
// ---------------------------------------------------------------------------------------------------------------
type Job = { pkg: any; docs: Record<string, any>; at: number }
const jobs = new Map<string, Job>()
const jobBusy = new Set<string>()
const jobAt = atom({ plugin: 'shortform-desk', key: 'jobAt' } as const, 0)
const gfxImg = new Map<string, { b64: string; w: number; h: number; png?: string }>()
const pickSel = new Map<string, Set<number>>() // `${slug}:${n}` → the sentences in the clip
const pickHooks = new Map<string, Set<string>>()
const cardOpen = new Map<string, boolean>()
const notes = new Map<string, string>()
const DONE = new Set(['final', 'made', 'picked', 'skipped']) // decided before: made, shipped, or skipped on an earlier round
const JOB_KINDS = new Set(['pick', 'gfx', 'cut', 'looks', 'trans'])
const bumpJob = ($: any) => update($, jobAt, () => Date.now())

async function loadJob($: any, slug: string, force = false) {
  if (jobBusy.has(slug)) return
  jobBusy.add(slug)
  try {
    const f = `${ROOT}/dashboard/data/${slug}.json`
    const st = await $.fs.stat(f).catch(() => null)
    const cur = jobs.get(slug)
    let pkg = cur?.pkg ?? null
    if (st && (force || !cur || cur.at !== st.mtimeMs)) pkg = await readJson($, f)
    const docs: Record<string, any> = {}
    for (const k of ['picker', 'motion', 'status', 'looks', 'hooks']) docs[k] = (await readJson($, `${DB}/rev/${slug}~${k}.json`)) ?? {}
    jobs.set(slug, { pkg, docs, at: st?.mtimeMs ?? 0 })
    await bumpJob($)
    if (pkg) void loadGfxImgs($, slug, pkg)
  } finally {
    jobBusy.delete(slug)
  }
}

/** The graphic stills come inline in the package (~35 KB each): sips makes a 360 px copy for the pane, kept on disk. */
async function loadGfxImgs($: any, slug: string, pkg: any) {
  let got = 0
  for (const it of pkg.items ?? [])
    for (const g of it.graphics ?? []) {
      const srcs: [string, string][] = g.variants?.length ? g.variants.map((v: any) => [String(v.L), String(v.img ?? '')]) : g.img ? [['', String(g.img)]] : []
      for (const [L, img] of srcs) {
        const key = `${slug}/${it.id}/${g.id}/${g.hash ?? ''}/${L}`
        if (gfxImg.has(key)) continue
        const small = await shrinkImg($, key, img)
        if (small) {
          gfxImg.set(key, small)
          got++
        }
      }
    }
  // the shots' stills of each item's latest version (the watch screen's shot list)
  for (const it of pkg.items ?? []) {
    const V = it.versions?.[it.versions.length - 1]
    for (const sh of V?.shots ?? []) {
      if (!sh.thumb) continue
      const key = `${slug}/${it.id}/v${V.v}/s${sh.n}`
      if (gfxImg.has(key)) continue
      const small = await shrinkImg($, key, String(sh.thumb), 200)
      if (small) {
        gfxImg.set(key, small)
        got++
      }
    }
  }
  const LK = pkg.looks
  if (LK?.looks?.length) {
    const want: [string, string][] = []
    if (LK.sheet?.src) want.push([`${slug}/looks/${LK.round}/sheet`, String(LK.sheet.src)])
    for (const lk of LK.looks) for (const f of lk.frames ?? []) if (f.thumb) want.push([`${slug}/looks/${LK.round}/${lk.id}/${f.n}`, String(f.thumb)])
    for (const [key, img] of want) {
      if (gfxImg.has(key)) continue
      const small = await shrinkImg($, key, img, key.endsWith('/sheet') ? 1120 : 360)
      if (small) {
        gfxImg.set(key, small)
        got++
      }
    }
  }
  if (got) await bumpJob($)
}
async function shrinkImg($: any, key: string, img: string, z = 360) {
  const name = hashStr(key)
  const dst = `${MINI}/gfx/${name}.jpg`
  if (!(await $.fs.stat(dst).catch(() => null))) {
    let src = ''
    const m = /^data:image\/[a-z+.-]+;base64,(.+)$/s.exec(img)
    if (m) {
      src = `${MINI}/gfx/${name}.src`
      await $.fs.write(src, { base64: m[1] })
    } else if (img.startsWith('/')) src = img
    else return null
    const r = await $.process.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '60', '-Z', String(z), src, '--out', dst]).catch(() => null)
    if (!r || r.exitCode !== 0) return null
  }
  const dims = await $.process.run(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', dst]).catch(() => null)
  const w = +((/pixelWidth: (\d+)/.exec(dims?.stdout ?? '') ?? [])[1] ?? 0) || 203
  const hh = +((/pixelHeight: (\d+)/.exec(dims?.stdout ?? '') ?? [])[1] ?? 0) || 360
  const b = await $.fs.read(dst, { as: 'bytes' }).catch(() => null)
  // the terminal's copy (it reads PNG files itself)
  const png = `${MINI}/gfx/${name}.png`
  if (!(await $.fs.stat(png).catch(() => null))) await $.process.run(['sips', '-s', 'format', 'png', dst, '--out', png]).catch(() => null)
  return b?.base64 ? { b64: b.base64 as string, w, h: hh, png } : null
}

/** Save one of his calls where Studio keeps it: Studio's db API, else the file. */
async function revSet($: any, slug: string, k: string, val: any) {
  const body = JSON.stringify(val)
  let ok = false
  try {
    const r = await $.http.fetch(`${STUDIO}api/db/rev/${encodeURIComponent(`${slug}~${k}`)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body })
    ok = !!r?.ok
  } catch {}
  if (!ok) {
    try {
      await $.fs.write(`${DB}/rev/${slug}~${k}.json`, body)
      ok = true
    } catch {}
  }
  if (!ok) $.ui.toast("Couldn't save that on this Mac")
  const j = jobs.get(slug)
  if (j) j.docs = { ...j.docs, [k]: val }
  await bumpJob($)
  return ok
}

// --- pick clips (ws.js renderPicker / savePick / sendPicks) ---
const candKey = (slug: string, c: any) => `${slug}:${c.n}`
function selOf(slug: string, PK: any, c: any, doc: any) {
  const key = candKey(slug, c)
  const d = doc[`c${c.n}`]
  if (!pickSel.has(key)) pickSel.set(key, new Set(d?.lines ?? c.lines.filter((l: any) => l.in).map((l: any) => l.a)))
  if (!pickHooks.has(key)) pickHooks.set(key, new Set(d?.hooks ?? (c.hooks ?? []).slice(0, PK.hooks_n || 3)))
  return { sel: pickSel.get(key)!, hk: pickHooks.get(key)! }
}
function epParts(pkg: any, PK: any, slug: string) {
  const it = (pkg.items ?? []).find((x: any) => x.id === (PK.item || 'ep'))
  const V = it?.versions?.[it.versions.length - 1]
  if (!V) return []
  if (V.parts?.length) return V.parts.filter((p: any) => p.file).map((p: any) => ({ file: `${ROOT}/review/${slug}/${p.file}`, t0: +p.t0 || 0, dur: +p.dur || 0 }))
  return V.file ? [{ file: `${ROOT}/review/${slug}/${V.file}`, t0: 0, dur: +V.duration || 0 }] : []
}
/** A clip plays from its first kept sentence (or the one pressed) to its last, in the full episode, across its parts. */
function clipReq(slug: string, c: any, sel: Set<number>, parts: { file: string; t0: number; dur: number }[], from?: any): PlayReq | null {
  if (!parts.length) return null
  const ls = c.lines.filter((l: any) => sel.has(l.a) && l.et != null)
  const start = from?.et ?? ls[0]?.et
  if (start == null) return null
  const last = ls[ls.length - 1]
  const end = last && last.ee != null && last.ee > start ? last.ee + 0.3 : start + 30
  const segs = parts.filter(p => p.t0 < end && p.t0 + p.dur > start).map(p => ({ file: p.file, from: Math.max(start, p.t0) - p.t0, to: Math.min(end, p.t0 + p.dur) - p.t0 }))
  return segs.length ? { key: `clip:${slug}:${c.n}`, label: c.title, wide: true, segs } : null
}
async function setPick($: any, slug: string, PK: any, c: any, state: string | null) {
  const J = jobs.get(slug)
  const doc = { ...(J?.docs.picker ?? {}) }
  const { sel, hk } = selOf(slug, PK, c, doc)
  if (!state) delete doc[`c${c.n}`]
  else doc[`c${c.n}`] = { state, title: c.title, lines: [...sel], hooks: (c.hooks ?? []).filter((x: string) => hk.has(x)), by: 'owner', at: new Date().toISOString() }
  await revSet($, slug, 'picker', doc)
}
async function sendPicks($: any, t: Task) {
  const slug = t.slug!
  const J = jobs.get(slug)
  const PK = J?.pkg?.picker
  if (!J || !PK) return
  const doc = J.docs.picker ?? {}
  const stOf = (c: any) => doc[`c${c.n}`]?.state ?? null
  const mk = PK.cands.filter((c: any) => stOf(c) === 'make')
  const sk = PK.cands.filter((c: any) => stOf(c) === 'skip')
  const open = PK.cands.filter((c: any) => !stOf(c) && !DONE.has(c.state))
  const line = (c: any) => {
    const { sel, hk } = selOf(slug, PK, c, doc)
    const len = Math.round(c.lines.filter((l: any) => sel.has(l.a)).reduce((s: number, l: any) => s + (l.dur || 0), 0))
    const hooks = (c.hooks ?? []).filter((x: string) => hk.has(x)).map((x: string) => `"${x}"`).join(', ')
    return `${pad2(c.n)} ${c.title} (~${len}s; hooks: ${hooks || 'none ticked'})`
  }
  const text =
    `Desk: the owner's clip picks for ${PK.episode} (${slug}) are in, saved in rev/${slug}~picker with the sentences and hooks. ` +
    `Make: ${mk.map(line).join('; ') || 'none'}. Skip: ${sk.map((c: any) => pad2(c.n)).join(', ') || 'none'}.${open.length ? ` Undecided (leave out): ${open.map((c: any) => pad2(c.n)).join(', ')}.` : ''}`
  void $.prompt.submit({ asUser: true, text: text.slice(0, 3900) })
  await recordHand($, t.id, { sig: t.sig, doc: JSON.stringify(doc), what: `${plural(mk.length, 'clip')} picked`, via: 'relay' })
  await playStop($)
  await setView($, v => ({ ...v, job: null }))
  $.ui.toast('Picks sent to Claude in this chat')
}

// --- check graphics (ws.js renderGfx / saveG / sendGfx) ---
const isIdea = (g: any) => g.kind === 'idea'
const gKey = (it: any, g: any) => `${it.id}/${isIdea(g) ? 'idea:' : ''}${g.id}`
const YES = ['ok', 'pick', 'approve']
const NO = ['veto', 'pass']
function gState(doc: any, it: any, g: any): string | null {
  const x = doc?.[gKey(it, g)]
  return !x ? null : x.hash === g.hash ? x.state : 'changed'
}
const gItems = (pkg: any) => (pkg?.items ?? []).filter((i: any) => i.graphics?.length)
async function saveG($: any, slug: string, it: any, g: any, state: string, choice?: string) {
  const J = jobs.get(slug)
  const doc = { ...(J?.docs.motion ?? {}) }
  const key = gKey(it, g)
  const note = (notes.get(`${slug}/${key}`) ?? (doc[key]?.hash === g.hash ? doc[key]?.note : '') ?? '').trim()
  if ((state === 'veto' || (state === 'pass' && !isIdea(g))) && !note) {
    $.ui.toast(state === 'veto' ? 'Write what to change in the note, then press Veto.' : "Say what's off in the note, then pass.")
    return
  }
  doc[key] = { state, note, hash: g.hash, name: g.name || g.idea || g.id, by: 'owner', at: new Date().toISOString(), ...(choice ? { choice } : {}) }
  await revSet($, slug, 'motion', doc)
}
async function sendGfx($: any, t: Task) {
  const slug = t.slug!
  const J = jobs.get(slug)
  if (!J?.pkg) return
  const doc = J.docs.motion ?? {}
  const parts = gItems(J.pkg).map((it: any) => {
    const gs = it.graphics.filter((g: any) => !isIdea(g))
    const ideas = it.graphics.filter(isIdea)
    const by = (s: string) => gs.filter((g: any) => gState(doc, it, g) === s)
    const note = (g: any) => String(doc[gKey(it, g)]?.note ?? '').slice(0, 240)
    const vs = [...by('veto'), ...by('pass')].map((g: any) => `${g.id} ("${note(g)}")`)
    const pk = by('pick').map((g: any) => `${g.id}=${doc[gKey(it, g)]?.choice}`)
    const ia = ideas.filter((g: any) => gState(doc, it, g) === 'approve').map((g: any) => g.id)
    const ip = ideas.filter((g: any) => gState(doc, it, g) === 'pass').map((g: any) => g.id + (note(g) ? ` ("${note(g)}")` : ''))
    const open = it.graphics.filter((g: any) => ![...YES, ...NO].includes(gState(doc, it, g) ?? '')).map((g: any) => (isIdea(g) ? 'idea ' : '') + g.id)
    return (
      `${it.id}: OK ${by('ok').map((g: any) => g.id).join(', ') || 'none'}${pk.length ? `; picked ${pk.join(', ')}` : ''}; veto ${vs.join(', ') || 'none'}` +
      (ideas.length ? `; ideas approved ${ia.join(', ') || 'none'}, passed ${ip.join(', ') || 'none'}` : '') +
      (open.length ? `; not decided ${open.join(', ')}` : '')
    )
  })
  void $.prompt.submit({ asUser: true, text: `Desk: the owner's graphics calls for ${J.pkg.title} (${slug}) are in, saved in rev/${slug}~motion: ${parts.join(' | ')}.`.slice(0, 3900) })
  await recordHand($, t.id, { sig: t.sig, doc: JSON.stringify(doc), what: 'Graphics calls', via: 'relay' })
  await playStop($)
  await setView($, v => ({ ...v, job: null }))
  $.ui.toast('Graphics calls sent to Claude in this chat')
}

// --- notes (Studio's pins: server.py comment): desk/inbox.jsonl for Claude + a thread doc, through Studio or the files ---
const sessionNotes: { anchor: string; text: string; at: number }[] = []
const drafts = new Map<string, string>()
async function addNote($: any, anchor: string, text: string, kind = 'note') {
  text = text.trim()
  if (!text) return false
  const rec: Record<string, unknown> = { at: new Date().toISOString().slice(0, 19), anchor: anchor.slice(0, 300), text: text.slice(0, 4000), kind, from: 'desk' }
  let ok = false
  try {
    const r = await $.http.fetch(`${STUDIO}api/comment`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rec) })
    ok = !!r?.ok
  } catch {}
  if (!ok) {
    try {
      const id = `t${Date.now()}`
      const inbox = `${ROOT}/desk/inbox.jsonl`
      const cur = await $.fs.read(inbox).catch(() => '')
      await $.fs.write(inbox, `${cur}${JSON.stringify({ ...rec, id })}\n`)
      await $.fs.write(`${DB}/threads/${id}.json`, JSON.stringify({ ...rec, id, resolved: false }))
      ok = true
    } catch {}
  }
  if (ok) sessionNotes.push({ anchor, text, at: Date.now() })
  $.ui.toast(ok ? 'Note saved for Claude' : "Couldn't save the note")
  await bumpJob($)
  return ok
}
/** Studio's time in an anchor: mm:ss.s. */
const fmtA = (s: number) => {
  s = Math.max(0, s || 0)
  const m = Math.floor(s / 60)
  return `${pad2(m)}:${(s - m * 60).toFixed(1).padStart(4, '0')}`
}

// --- pick a look (ws.js renderLooks / pickLook) ---
async function pickLook($: any, t: Task, lk: any) {
  const slug = t.slug!
  const LK = jobs.get(slug)?.pkg?.looks
  if (!LK) return
  void $.prompt.submit({ asUser: true, text: `Desk: the owner picked look ${lk.id} (${lk.name}) for ${LK.title} (${slug}). Saved in rev/${slug}~looks.` })
  await revSet($, slug, 'looks', { look: lk.id, name: lk.name, round: LK.round, by: 'owner', at: new Date().toISOString() })
  await recordHand($, t.id, { sig: t.sig, what: `Look ${lk.id} picked`, via: 'relay' })
  $.ui.toast(`Look ${lk.id} picked: sent to Claude in this chat`)
}

// --- the cut check (dashboard/transcript.html; engine/cutcheck.py --json / --save / --approve, as Studio's server runs it) ---
const PYV = '__HOME__/.podcast-venv/bin/python'
const CUTCHECK = `${ROOT}/engine/cutcheck.py`
type Para = { spk: string; from: number; to: number; ids: number[] }
type CC = { ep: string; j: any; cut: Set<number>; keep: Set<number>; time: any[]; words: Record<string, string>; paras: Para[]; dirty: boolean; page: number; edit: number | null; busy?: string; mode?: 'cut' | 'fix'; fix?: number | null; fixAll?: { from: string; to: string; ids: number[] } | null }
const ccs = new Map<string, CC>()
const ccErr = new Map<string, string>()
const ccBusy = new Set<string>()
const lastJson = (out: string) => {
  try {
    return JSON.parse(String(out).trim().split('\n').pop() ?? '')
  } catch {
    return null
  }
}
/** The transcript in paragraphs: a new one at each change of speaker, after a long pause, or every ~70 words. */
function parasOf(words: any[]): Para[] {
  const out: Para[] = []
  let cur: Para | null = null
  words.forEach((w, i) => {
    const [, , s, e, spk] = w
    if (!cur || cur.spk !== spk || cur.ids.length >= 70 || (cur.ids.length >= 25 && s - cur.to > 1.5)) {
      cur = { spk, from: s, to: e, ids: [] }
      out.push(cur)
    }
    cur.ids.push(i)
    cur.to = e
  })
  return out
}
async function loadCC($: any, ep: string) {
  if (ccBusy.has(ep)) return
  ccBusy.add(ep)
  ccErr.delete(ep)
  try {
    const r = await $.process.run([PYV, CUTCHECK, '--json', ep], { cwd: ROOT, timeoutMs: 170000 }).catch((e: any) => ({ exitCode: 1, stdout: '', stderr: String(e?.message ?? e) }))
    const j = r.exitCode === 0 ? lastJson(r.stdout) : null
    if (!j?.words) ccErr.set(ep, String(r.stderr || r.stdout || 'cutcheck failed').trim().split('\n').pop() ?? 'cutcheck failed')
    else ccs.set(ep, { ep, j, cut: new Set(j.edits?.cut_ids ?? []), keep: new Set(j.edits?.keep_ids ?? []), time: j.edits?.time ?? [], words: j.edits?.words ?? {}, paras: parasOf(j.words), dirty: false, page: 0, edit: null })
  } finally {
    ccBusy.delete(ep)
    await bumpJob($)
  }
}
const claudeCut = (cc: CC, id: number) => {
  const r = cc.j.reason?.[id]
  return !!r && r !== 'desk'
}
const isCut = (cc: CC, id: number) => !cc.keep.has(id) && (cc.cut.has(id) || claudeCut(cc, id))
async function toggleWords($: any, cc: CC, idxs: number[], to?: 'cut' | 'keep') {
  for (const i of idxs) {
    const id = cc.j.words[i]?.[0]
    if (id == null) continue
    const want = to ?? (isCut(cc, id) ? 'keep' : 'cut')
    if (want === 'keep') {
      cc.cut.delete(id)
      if (claudeCut(cc, id)) cc.keep.add(id)
    } else {
      cc.keep.delete(id)
      if (!claudeCut(cc, id)) cc.cut.add(id)
    }
  }
  cc.dirty = true
  await bumpJob($)
}
// spelling fixes (Studio's C / Correct all) and pauses cut on the timeline (Studio's pause chips: 0.12 s kept each side)
const normW = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '')
function fixWord(cc: CC, i: number, text: string) {
  const w = cc.j.words[i]
  if (!w) return
  const id = String(w[0])
  const t = text.trim().replace(/\s+/g, ' ').split(' ').slice(0, 12).join(' ')
  if (t === String(w[1])) delete cc.words[id]
  else cc.words[id] = t
  cc.fix = null
  cc.dirty = true
  // the same word elsewhere, not fixed yet: offer to correct them all
  const from = normW(String(w[1]))
  const ids = from && t ? (cc.j.words as any[]).filter(x => x[0] !== w[0] && normW(String(x[1])) === from && cc.words[String(x[0])] === undefined).map(x => Number(x[0])) : []
  cc.fixAll = ids.length ? { from: String(w[1]), to: t, ids } : null
}
const PAUSE = 0.6
const pauseOp = (cc: CC, a: number, b: number) => cc.time.findIndex((o: any) => o[0] === 'cut' && Math.abs(+o[1] - (a + 0.12)) < 0.05 && Math.abs(+o[2] - (b - 0.12)) < 0.05)
function togglePause(cc: CC, a: number, b: number) {
  const i = pauseOp(cc, a, b)
  if (i >= 0) cc.time = cc.time.filter((_, j) => j !== i)
  else cc.time = [...cc.time, ['cut', +(a + 0.12).toFixed(2), +(b - 0.12).toFixed(2)]]
  cc.dirty = true
}

async function saveCC($: any, cc: CC) {
  cc.busy = 'Saving…'
  await bumpJob($)
  const edits = { cut_ids: [...cc.cut], keep_ids: [...cc.keep], time: cc.time, words: cc.words }
  const r = await $.process.run([PYV, CUTCHECK, '--save', cc.ep], { cwd: ROOT, stdin: JSON.stringify(edits), timeoutMs: 170000 }).catch(() => null)
  const j = r?.exitCode === 0 ? lastJson(r.stdout) : null
  cc.busy = undefined
  if (!j) {
    $.ui.toast(`Couldn't save the cut: ${String(r?.stderr ?? '').trim().split('\n').pop() || 'cutcheck failed'}`)
    await bumpJob($)
    return false
  }
  Object.assign(cc.j, { reason: j.reason, held: j.held, segments: j.segments, out_duration: j.out_duration, edits: j.edits })
  cc.cut = new Set(j.edits?.cut_ids ?? [])
  cc.keep = new Set(j.edits?.keep_ids ?? [])
  cc.time = j.edits?.time ?? []
  cc.dirty = false
  await bumpJob($)
  return true
}
/** Listen from a paragraph: the cut as it will sound (kept stretches of the mix only). */
async function listenCC($: any, cc: CC, from: number) {
  if (cc.dirty && !(await saveCC($, cc))) return
  const keep = (cc.j.segments ?? []) as [number, number][]
  const end = keep[keep.length - 1]?.[1] ?? +cc.j.src_duration
  await playStart($, { key: `cc:${cc.ep}`, label: String(cc.j.title), wide: false, audioOnly: true, keep, segs: [{ file: String(cc.j.audio), from, to: end }] })
}
async function approveCC($: any, t: Task, cc: CC) {
  if (cc.dirty && !(await saveCC($, cc))) return
  cc.busy = 'Approving: the edit starts…'
  await bumpJob($)
  const r = await $.process.run([PYV, CUTCHECK, '--approve', cc.ep], { cwd: ROOT, timeoutMs: 170000 }).catch(() => null)
  cc.busy = undefined
  if (!r || r.exitCode !== 0) {
    $.ui.toast(`Couldn't approve: ${String(r?.stderr ?? '').trim().split('\n').pop() || 'cutcheck failed'}`)
    await bumpJob($)
    return
  }
  const ed = cc.j.edits ?? {}
  const nc = ed.cut_ids?.length ?? 0
  const nk = ed.keep_ids?.length ?? 0
  const nt = ed.time?.length ?? 0
  const what = nc + nk + nt ? `${nc} extra word cuts, ${nk} words restored, ${nt} timeline trims` : "no changes to Claude's proposal"
  const dur = +cc.j.out_duration || 0
  void $.prompt.submit({
    asUser: true,
    text:
      `Desk: the owner approved the cut of "${cc.j.title}" (${what}; ${Math.floor(dur / 60)}:${pad2(Math.floor(dur % 60))} before the intro). ` +
      'The edit is running (pipeline.sh edit; `sf after` notifies). Next: podcast-edit-local step 4 (check) and ' +
      `step 5 (desk with the clip picker) once \`sf wait\` says EDIT DONE. Episode: ${cc.ep}`,
  })
  await recordHand($, t.id, { sig: t.sig, what: 'Cut approved', via: 'relay' })
  ccs.delete(cc.ep)
  await playStop($)
  await setView($, v => ({ ...v, job: null }))
  $.ui.toast('Cut approved: the edit is running')
}

// --- watch and approve (ws.js approve) ---

// ---------------------------------------------------------------------------------------------------------------
// The finished episode's transcript beside the player (Studio's Review transcript; engine/eptranscript.py, the same calls):
// every word with its time in the finished file, cut words struck; his fixes, cuts and restores wait in desk_review.json
// (--save) until Send merges them into desk_cuts.json (--send) and Claude gets the script's note.
// ---------------------------------------------------------------------------------------------------------------
const EPTX = `${ROOT}/engine/eptranscript.py`
type ETx = { ep: string; j: any; cut: Set<number>; keep: Set<number>; words: Record<string, string>; page: number; edit: number | null; mode: 'cut' | 'fix'; fix: number | null; find: string; busy?: string }
const etxs = new Map<string, ETx>()
const etxErr = new Map<string, string>()
const etxBusy = new Set<string>()
const TX_PAGE = 20

async function loadETx($: any, ep: string) {
  if (etxBusy.has(ep)) return
  etxBusy.add(ep)
  etxErr.delete(ep)
  try {
    const r = await $.process.run([PYV, EPTX, '--json', ep], { cwd: ROOT, timeoutMs: 170000 }).catch((e: any) => ({ exitCode: 1, stdout: '', stderr: String(e?.message ?? e) }))
    const j = r.exitCode === 0 ? lastJson(r.stdout) : null
    if (!j?.lines) etxErr.set(ep, String(r.stderr || r.stdout || 'eptranscript failed').trim().split('\n').pop() ?? 'eptranscript failed')
    else {
      const pd = j.pending ?? {}
      const old = etxs.get(ep)
      etxs.set(ep, { ep, j, cut: new Set(pd.cut_ids ?? []), keep: new Set(pd.keep_ids ?? []), words: { ...(pd.words ?? {}) }, page: old?.page ?? 0, edit: null, mode: 'cut', fix: null, find: old?.find ?? '' })
    }
  } finally {
    etxBusy.delete(ep)
    await bumpJob($)
  }
}
const txIn = (x: ETx, w: any[]) => (w[3] ? !x.cut.has(w[0]) : x.keep.has(w[0]))
const txText = (x: ETx, w: any[]) => x.words[String(w[0])] ?? String(w[1])
const txPending = (x: ETx) => x.cut.size + x.keep.size + Object.keys(x.words).length
async function saveETx($: any, x: ETx) {
  const body = JSON.stringify({ cut_ids: [...x.cut].sort((a, b) => a - b), keep_ids: [...x.keep].sort((a, b) => a - b), time: [], words: x.words })
  const r = await $.process.run([PYV, EPTX, '--save', x.ep], { cwd: ROOT, stdin: body, timeoutMs: 60000 }).catch(() => null)
  if (!r || r.exitCode !== 0) $.ui.toast(`Couldn't save the transcript change: ${String(r?.stderr ?? '').trim().split('\n').pop() || 'eptranscript failed'}`)
  await bumpJob($)
}
async function txToggle($: any, x: ETx, w: any[]) {
  const id = Number(w[0])
  if (txIn(x, w)) {
    if (w[3]) x.cut.add(id)
    else x.keep.delete(id)
  } else if (w[3]) x.cut.delete(id)
  else x.keep.add(id)
  await saveETx($, x)
}
async function txFix($: any, x: ETx, w: any[], text: string) {
  const id = String(w[0])
  const t = text.trim()
  if (t === String(w[1]) || (!t && !x.words[id])) delete x.words[id]
  else x.words[id] = t
  x.fix = null
  await saveETx($, x)
}
async function sendETx($: any, x: ETx, t: Task) {
  x.busy = 'Sending…'
  await bumpJob($)
  await saveETx($, x)
  const r = await $.process.run([PYV, EPTX, '--send', x.ep], { cwd: ROOT, timeoutMs: 60000 }).catch(() => null)
  x.busy = undefined
  const j = r && r.exitCode === 0 ? lastJson(r.stdout) : null
  if (!j?.sent) {
    $.ui.toast(j ? 'Nothing to send' : `Couldn't send: ${String(r?.stderr ?? '').trim().split('\n').pop() || 'eptranscript failed'}`)
    await bumpJob($)
    return
  }
  void $.prompt.submit({ asUser: true, text: String(j.note) })
  await recordHand($, `${t.id}:tx`, { sig: `${t.sig}:tx:${Date.now()}`, what: `Transcript changes sent (${j.what})`, via: 'relay' })
  $.ui.toast(`Sent to Claude: ${j.what}`)
  await loadETx($, x.ep)
}

/** Copy text to the Mac's clipboard. */
async function copyText($: any, text: string, what: string) {
  const r = await $.process.run(['pbcopy'], { stdin: text }).catch(() => null)
  $.ui.toast(r && r.exitCode === 0 ? `${what} copied` : `Couldn't copy ${what.toLowerCase()}`)
}


// ---------------------------------------------------------------------------------------------------------------
// Notes: every thread in desk/db/threads (what the desk's note boxes write; Claude answers with `sf desk resolve <id>
// "reply"`, which sets resolved + reply). Studio hides answered ones; here they stay readable, with Claude's reply.
// ---------------------------------------------------------------------------------------------------------------
type Thread = { id: string; at: string; anchor: string; text: string; kind?: string; from?: string; resolved?: boolean; reply?: string; resolved_at?: string }
let threads: Thread[] = []
let threadsSig = ''
async function loadThreads($: any) {
  const ents: any[] = await $.fs.list(`${DB}/threads`).catch(() => [])
  const files = ents.filter(e => e.kind === 'file' && String(e.name).endsWith('.json'))
  const sig = files.map(e => `${e.name}:${e.size ?? ''}:${e.mtimeMs ?? ''}`).join('|')
  if (sig === threadsSig) return
  const out: Thread[] = []
  for (const e of files) {
    const j = await readJson($, `${DB}/threads/${e.name}`)
    if (j?.anchor) out.push({ ...j, id: String(j.id ?? String(e.name).slice(0, -5)) })
  }
  out.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  threads = out
  threadsSig = sig
  await bumpJob($)
}
async function resolveThread($: any, th: Thread) {
  const p = `${DB}/threads/${th.id}.json`
  const cur = (await readJson($, p)) ?? th
  await $.fs.write(p, JSON.stringify({ ...cur, resolved: true, resolved_at: new Date().toISOString().slice(0, 19), resolved_by: 'owner' })).catch(() => null)
  threadsSig = ''
  await loadThreads($)
  $.ui.toast('Note resolved')
}
/** The decision screen a note is about, when it is still waiting on him. */
function threadJob(c: Ctx, th: Thread): Task | null {
  const a = th.anchor
  const tasks = allTasks({ ...c, company: 'all' })
  if (a.startsWith('cutcheck ')) return tasks.find(t => t.kind === 'trans' && (t.p.path === a.slice(9) || t.items[0]?.path === a.slice(9))) ?? null
  const slug = a.split(/[/~ ]/)[0]
  const kind = /\/pick c|~clips|~picker/.test(a) ? 'pick' : /\/(looks|sheet) /.test(a) ? 'looks' : /\/gfx |~gfx/.test(a) ? 'gfx' : 'cut'
  return tasks.find(t => t.slug === slug && t.kind === kind) ?? tasks.find(t => t.slug === slug) ?? null
}


// ---------------------------------------------------------------------------------------------------------------
// The clip editor in the pane (Studio's /editor, dashboard/editor.html). Every change is the same call Studio makes:
// engine/server.py's own functions, run through a small bridge (no Studio needed): save_plan (plan.json replaced, built,
// history kept, the old plan put back if the build fails), job (render, preview, layout check, ship), rule (a note scoped
// "this series" / "always" -> brands/<b>/notes.md), asset (a sticker or song from a file -> <clip>/assets, GIFs to sprites).
// What it can't do without a browser: the live composited frame (the overlays are engine HTML) and dragging on the frame;
// the render and the base preview play in the pane, and place / size / timing are fields and nudges.
// ---------------------------------------------------------------------------------------------------------------
const BRIDGE = [
  'import sys, json, os',
  `sys.path.insert(0, ${JSON.stringify(`${ROOT}/engine`)}); os.chdir(${JSON.stringify(`${ROOT}/engine`)})`,
  'import server',
  "fn, a = sys.argv[1], json.loads(sys.stdin.read() or '[]')",
  'try:',
  "    if fn not in ('clip', 'save_plan', 'job', 'rule', 'asset', 'upload'): raise ValueError('not allowed: ' + fn)",
  "    if fn == 'upload':",
  '        class H: pass',
  '        h = H(); h.headers = {"Content-Length": str(os.path.getsize(a[1]))}; h.rfile = open(a[1], "rb")',
  '        r = server.upload(a[0], h)',
  "    elif fn == 'asset':",
  '        class H: pass',
  '        h = H(); h.headers = {"Content-Length": str(os.path.getsize(a[1]))}; h.rfile = open(a[1], "rb")',
  '        r = server.asset(a[0], os.path.basename(a[1]), h)',
  '    else:',
  '        r = getattr(server, fn)(*a)',
  "    print(json.dumps({'ok': r}, default=str))",
  'except Exception as e:',
  "    print(json.dumps({'error': str(getattr(e, 'msg', None) or (e.args[0] if e.args else e))}))",
].join('\n')
async function studioCall($: any, fn: string, args: any[], timeoutMs = 170000): Promise<{ ok?: any; error?: string }> {
  const r = await $.process.run([PYV, '-c', BRIDGE, fn], { cwd: `${ROOT}/engine`, stdin: JSON.stringify(args), timeoutMs }).catch((e: any) => ({ exitCode: 1, stdout: '', stderr: String(e?.message ?? e) }))
  const j = lastJson(r.stdout)
  if (j) return j
  return { error: String(r.stderr || r.stdout || 'failed').trim().split('\n').pop() }
}

type Ed = {
  d: string; J: any; plan: any; undo: any[]; redo: any[]; dirty: boolean; busy?: string; msg?: string; bad?: boolean
  open: Set<string>; capScope: 'all' | 'one'; capK: number; wsel: number | null; fixing: boolean; cutArm: boolean; ov: number | null
  qa?: string; shipArm: boolean; nscope: 'here' | 'video' | 'series' | 'always'; status: string; watching: { cancel: () => void } | null; capPage: number
}
const eds = new Map<string, Ed>()
const edErr = new Map<string, string>()
const edBusy = new Set<string>()
const clone = (o: any) => JSON.parse(JSON.stringify(o ?? null))
const r3 = (x: number) => Math.round(x * 1000) / 1000
const r1 = (x: number) => Math.round(x * 10) / 10

async function loadEd($: any, dir: string) {
  if (edBusy.has(dir)) return
  edBusy.add(dir)
  edErr.delete(dir)
  try {
    const r = await studioCall($, 'clip', [dir])
    if (!r.ok) edErr.set(dir, r.error ?? 'build failed')
    else {
      const old = eds.get(dir)
      const J = r.ok
      eds.set(dir, {
        d: dir, J, plan: clone(J.plan), undo: old?.undo ?? [], redo: old?.redo ?? [], dirty: old?.dirty ?? false,
        open: old?.open ?? new Set(['cap']), capScope: old?.capScope ?? 'all', capK: old?.capK ?? 0, wsel: null, fixing: false, cutArm: false, ov: old?.ov ?? null,
        qa: old?.qa, shipArm: false, nscope: old?.nscope ?? 'here', status: String(J.status ?? ''), watching: old?.watching ?? null, capPage: old?.capPage ?? 0,
      })
    }
  } finally {
    edBusy.delete(dir)
    await bumpJob($)
  }
}
/** Every edit: the whole plan to save_plan, which builds it; Undo keeps the plan before. */
async function commit($: any, ed: Ed, pl: any, what: string) {
  if (ed.busy) {
    $.ui.toast('Still saving the last change…')
    return false
  }
  ed.busy = 'Saving…'
  await bumpJob($)
  const prev = clone(ed.plan)
  const r = await studioCall($, 'save_plan', [ed.d, pl])
  ed.busy = undefined
  if (!r.ok) {
    ed.msg = `Not saved: ${r.error}`
    ed.bad = true
    await bumpJob($)
    return false
  }
  ed.undo.push(prev)
  ed.redo = []
  ed.J = r.ok
  ed.plan = clone(r.ok.plan)
  ed.dirty = true
  ed.msg = `Saved (${what}). Nothing is baked in until Render.`
  ed.bad = false
  await bumpJob($)
  return true
}
async function edStep($: any, ed: Ed, from: any[], to: any[]) {
  if (ed.busy || !from.length) return
  const pl = from.pop()
  to.push(clone(ed.plan))
  ed.busy = 'Saving…'
  await bumpJob($)
  const r = await studioCall($, 'save_plan', [ed.d, pl])
  ed.busy = undefined
  if (!r.ok) {
    from.push(pl)
    to.pop()
    ed.msg = `Failed: ${r.error}`
    ed.bad = true
  } else {
    ed.J = r.ok
    ed.plan = clone(r.ok.plan)
    ed.dirty = true
    ed.msg = 'Done'
    ed.bad = false
  }
  await bumpJob($)
}
function setCapKey($: any, ed: Ed, key: string, v: any, id: number | null) {
  const pl = clone(ed.plan)
  const c = (pl.captions = { ...(pl.captions || {}) })
  if (id != null) {
    const L = (c.lines = { ...(c.lines || {}) })
    const o = { ...(L[id] || {}) }
    if (v == null || v === '') delete o[key]
    else o[key] = v
    if (Object.keys(o).length) L[id] = o
    else delete L[id]
    if (!Object.keys(L).length) delete c.lines
  } else if (v == null || v === '') delete c[key]
  else c[key] = v
  return commit($, ed, pl, id != null ? 'this caption' : 'all captions')
}
function toggleIn($: any, ed: Ed, key: string, id: number, what: string) {
  const pl = clone(ed.plan)
  const a = new Set<number>((pl[key] || []).map(Number))
  if (a.has(id)) a.delete(id)
  else a.add(id)
  if (a.size) pl[key] = [...a].sort((x, y) => x - y)
  else delete pl[key]
  return commit($, ed, pl, what)
}
function setMusic($: any, ed: Ed, o: Record<string, any>) {
  const pl = clone(ed.plan)
  const m = typeof pl.music === 'string' ? { file: pl.music } : { ...(pl.music || {}) }
  Object.assign(m, o)
  for (const k of Object.keys(m)) if (m[k] == null || ((k === 'start' || k === 'offset') && !m[k])) delete m[k]
  pl.music = m
  return commit($, ed, pl, 'music')
}
function setOvKey($: any, ed: Ed, n: number, k: string, v: any) {
  const pl = clone(ed.plan)
  if (v == null || (k !== 'pos' && v === 1)) delete pl.overlays[n][k]
  else pl.overlays[n][k] = v
  return commit($, ed, pl, k)
}
function nudgeOv($: any, ed: Ed, n: number, key: 'at' | 'until', dd: number) {
  const W: any[] = ed.J.words ?? []
  const o = ed.plan.overlays?.[n]
  if (!o || !W.length) return
  const i = Math.max(0, W.findIndex(w => w.id === o[key]))
  const j = Math.max(0, Math.min(W.length - 1, i + dd))
  const pl = clone(ed.plan)
  pl.overlays[n][key] = W[j].id
  delete pl.overlays[n].dt
  if (key === 'at' && pl.overlays[n].until != null && W[j].id > pl.overlays[n].until) pl.overlays[n].until = W[j].id
  return commit($, ed, pl, 'timing')
}
function removeOv($: any, ed: Ed, n: number) {
  const pl = clone(ed.plan)
  const o = pl.overlays?.[n]
  if (!o || o.type !== 'gif') return
  pl.overlays.forEach((q: any, i: number) => {
    if (i > n && q.type === 'motion' && q.id == null) q.id = `m${i}`
  })
  pl.overlays.splice(n, 1)
  ed.ov = null
  return commit($, ed, pl, `removed ${ovLabel(o, n)}`)
}
const ovLabel = (o: any, n: number) => {
  const t = o.type === 'motion' ? 'Motion' : o.type === 'gif' ? (o.frames > 1 ? 'GIF' : 'Image') : o.type === 'card' ? o.kind || 'card' : o.type
  const x = o.name || o.text || o.title || o.label || o.word || (o.type === 'gif' ? String(o.src || '').split('/').pop()?.replace(/(\.sprite)?\.\w+$/, '') : '')
  return `${n + 1} ${t}${x ? ` · ${String(x).slice(0, 28)}` : ''}`
}
/** A sticker or song from a file on this Mac (the pane's stand-in for dropping it on the frame). */
async function addFile($: any, ed: Ed, path: string) {
  const p = path.trim().replace(/^['"]|['"]$/g, '').replace(/\\ /g, ' ')
  if (!p) return
  ed.busy = `Adding ${p.split('/').pop()}…`
  await bumpJob($)
  const r = await studioCall($, 'asset', [ed.d, p])
  ed.busy = undefined
  if (!r.ok) {
    ed.msg = `Could not add it: ${r.error}`
    ed.bad = true
    await bumpJob($)
    return
  }
  const a = r.ok
  const pl = clone(ed.plan)
  if (a.kind === 'audio') {
    const m = typeof pl.music === 'object' && pl.music ? pl.music : {}
    pl.music = { file: a.src, gain_db: m.gain_db != null ? m.gain_db : -22 }
    if (m.start) pl.music.start = m.start
    if (await commit($, ed, pl, 'song')) ed.open.add('snd')
    return
  }
  const t = edT(ed)
  const Wd: any[] = ed.J.words ?? []
  const w0 = Wd.find(w => w.t1 > t) ?? Wd[Wd.length - 1]
  const w1 = Wd.find(w => w.t1 >= (w0?.t0 ?? 0) + 2.4) ?? Wd[Wd.length - 1]
  const o: any = { type: 'gif', src: a.src, w: 380, aspect: a.aspect, pos: [0.5, 0.36], at: w0?.id, until: w1?.id }
  if (a.frames > 1) Object.assign(o, { frames: a.frames, cols: a.cols, rows: a.rows, fps: a.fps })
  pl.overlays = [...(pl.overlays || []), o]
  if (await commit($, ed, pl, a.frames > 1 ? 'GIF' : 'image')) {
    ed.ov = pl.overlays.length - 1
    ed.open.add('ov')
  }
}
/** Where he is in this clip: the render or preview playing, else 0. */
const edT = (ed: Ed) => (pReq && (pReq.key === `edr:${ed.d}` || pReq.key === `edb:${ed.d}`) ? pClockT() : 0)
const pClockT = () => (pReq ? srcAfter(pReq, pFrom, estOut()) : 0)

async function edJob($: any, ed: Ed, job: 'render' | 'preview' | 'qa' | 'ship') {
  ed.busy = { render: 'Starting the render…', preview: 'Making the preview…', qa: 'Checking the layout…', ship: 'Shipping to Ready…' }[job]
  ed.shipArm = false
  await bumpJob($)
  const r = await studioCall($, 'job', [ed.d, { job }])
  ed.busy = undefined
  if (!r.ok) {
    ed.msg = `${job === 'ship' ? 'Ship failed' : 'Failed'}: ${r.error}`
    ed.bad = true
  } else if (job === 'qa') {
    ed.qa = String(r.ok.text ?? '')
    ed.open.add('warn')
    ed.msg = 'Layout check done'
    ed.bad = false
  } else {
    ed.msg = job === 'ship' ? 'Shipped to Ready' : job === 'render' ? 'Rendering: the status line follows it' : 'Making the preview: the status line follows it'
    ed.bad = false
    if (job === 'ship') void $.prompt.submit({ asUser: true, text: `Desk: the owner shipped ${ed.J.name} to Ready from the clip editor (${ed.d}).` })
    if (job === 'render' || job === 'preview') watchEd($, ed)
  }
  await bumpJob($)
}
/** Follow a running render / preview by its status line (what Studio's events stream shows); reload the clip when it ends. */
function watchEd($: any, ed: Ed) {
  try {
    ed.watching?.cancel()
  } catch {}
  let n = 0
  ed.watching = $.clock.every(3000, () =>
    void (async () => {
      n++
      let line = ''
      for (const p of [`${ed.d}/_sf/status.txt`, `${ed.d}/shorts/status.txt`]) {
        const txt = await $.fs.read(p).catch(() => null)
        if (txt != null) {
          line = String(txt).trim().split('\n').pop() ?? ''
          break
        }
      }
      if (line !== ed.status) {
        ed.status = line
        await bumpJob($)
      }
      if (/^(DONE|FAILED)/.test(line) || n > 400) {
        try {
          ed.watching?.cancel()
        } catch {}
        ed.watching = null
        if (/^DONE render/.test(line)) ed.dirty = false
        void loadEd($, ed.d)
      }
    })(),
  )
}
/** A note from the editor, as Studio sends it: just here / this video / this series / always (the last two become a rule). */
async function edNote($: any, ed: Ed, text: string, love = false) {
  text = text.trim()
  const t = edT(ed)
  // what is selected, as Studio's noteCtx: a graphic, or a caption (a word picked in it)
  const ctx = ed.ov != null && ed.plan.overlays?.[ed.ov] ? ovLabel(ed.plan.overlays[ed.ov], ed.ov) : ed.wsel != null ? 'this caption' : ''
  const sc = ed.nscope
  if (love) text = `Love this (${ctx ? `${ctx}, ` : ''}${fmtA(t)})${text ? `: ${text}` : ''}`
  if (!text) return false
  const rv = ed.J.review
  const where = rv ? `${rv.slug}/${rv.item} v${rv.v}` : `editor/${ed.J.name}`
  let tag = ''
  if (sc === 'series' || sc === 'always') {
    const said = `${ctx && !love ? `[${ctx}, ${fmtA(t)}] ` : ''}${text}`
    const r = await studioCall($, 'rule', [ed.d, { said, rule: said, scope: sc }])
    if (!r.ok) {
      $.ui.toast(`Rule not saved: ${r.error}`)
      return false
    }
    tag = ` [rule #${r.ok.n}, ${sc === 'always' ? 'always' : 'this series'}]`
  }
  const head = `[clip editor${sc === 'video' ? ', whole video' : ''}${ctx && sc === 'here' && !love ? `, ${ctx}` : ''}]${tag} `
  const ok = await addNote($, sc === 'here' ? `${where} @${fmtA(t)}` : where, head + text, 'send')
  if (ok && tag) $.ui.toast(`Saved as a rule${tag}: the next edits follow it`)
  return ok
}


// ---------------------------------------------------------------------------------------------------------------
// Style: the brand book (dashboard/data/brand-<b>.json, what Studio's Brand tab draws) and Inspiration (the tastebook:
// dash.json library + desk/db/inspo; a link is saved there and sent to the Mac with `sf taste request <base64>`, a file
// goes through Studio's upload function first), as dashboard/src/desk.js does it.
// ---------------------------------------------------------------------------------------------------------------
const brandDocs = new Map<string, { mt: number; j: any }>()
const brandBusy = new Set<string>()
let styleTab: 'brand' | 'taste' = 'brand'
let brandSel = ''
async function loadBrand($: any, name: string) {
  if (brandBusy.has(name)) return
  brandBusy.add(name)
  try {
    const f = `${ROOT}/dashboard/data/brand-${name}.json`
    const st = await $.fs.stat(f).catch(() => null)
    if (!st || brandDocs.get(name)?.mt === st.mtimeMs) return
    const j = await readJson($, f)
    if (!j) return
    brandDocs.set(name, { mt: st.mtimeMs, j })
    await bumpJob($)
    const want: [string, string, number][] = []
    if (j.sheet?.src) want.push([`brand/${name}/sheet`, String(j.sheet.src), 760])
    ;(j.logos ?? []).forEach((l: any, i: number) => l.src && want.push([`brand/${name}/logo/${i}`, String(l.src), 240]))
    for (const lk of j.looks ?? []) (lk.frames ?? []).forEach((fr: string, i: number) => fr && want.push([`brand/${name}/look/${lk.id}/${i}`, String(fr), 240]))
    for (const m of j.motion?.library ?? []) if (m.img) want.push([`brand/${name}/m/${m.num}`, String(m.img), 300])
    let got = 0
    for (const [key, img, z] of want) {
      if (gfxImg.has(key)) continue
      const small = await shrinkImg($, key, img, z)
      if (small) {
        gfxImg.set(key, small)
        if (++got % 4 === 0) await bumpJob($)
      }
    }
    if (got) await bumpJob($)
  } finally {
    brandBusy.delete(name)
  }
}
/** A brand book section's blocks ({p} paragraphs, {ul} lists) as markdown. */
const blocksMd = (blocks: any[]) => (blocks ?? []).map(b => (b.ul ? (b.ul as string[]).map(x => `- ${x}`).join('\n') : String(b.p ?? ''))).join('\n\n')

const LIKES: [string, string][] = [['look', 'Look and colours'], ['effects', 'Effects and transitions'], ['captions', 'Captions'], ['graphics', 'Graphics'], ['hook', 'Hook'], ['pacing', 'Pacing and cuts'], ['sound', 'Music and sound'],
  ['copy', 'Copy and headline'], ['layout', 'Layout and type'], ['angle', 'Angle and offer'], ['product', 'Product shots'], ['cta', 'Call to action']]
const FMTS: [string, string, string[]][] = [['short-form', 'Short form', ['look', 'effects', 'captions', 'graphics', 'hook', 'pacing', 'sound']],
  ['ads-video', 'Video ad', ['hook', 'angle', 'copy', 'product', 'look', 'captions', 'graphics', 'pacing', 'sound', 'cta']],
  ['ads-static', 'Static ad', ['copy', 'layout', 'look', 'angle', 'product', 'cta']]]
const FMT_COPY: Record<string, [string, string, string]> = {
  'short-form': ['Paste a video you like (Instagram, TikTok, YouTube…)', 'What should the edits copy? (optional)', 'look,effects'],
  'ads-video': ['Paste a video ad (Meta Ad Library, TikTok, YouTube…)', 'What works in it? (optional)', 'hook,angle'],
  'ads-static': ['Paste a link to the ad or the image (Instagram images need the file)', 'What works in it? (optional)', 'copy,layout'],
}
const URL_OK = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/[^\s'"<>]*$/i
/** desk.js keyUrl: host + path, lower case, no trailing slash, plus ?v= (YouTube) / ?id= (Ad Library). */
function keyUrl(u: string) {
  const m = /^[a-z]+:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i.exec(String(u || '').trim())
  if (!m) return String(u || '').trim().toLowerCase()
  const q = new Map<string, string>()
  for (const kv of (m[3] ?? '').slice(1).split('&')) {
    const [a, b] = kv.split('=')
    if (a && b && !q.has(a)) q.set(a, decodeURIComponent(b))
  }
  const k = ['v', 'id'].filter(p => q.get(p)).map(p => `${p}=${q.get(p)}`).join('&')
  return `${m[1]}${m[2] ?? ''}`.replace(/\/+$/, '').toLowerCase() + (k ? `?${k}` : '')
}
type Inspo = { id: string; url?: string; note?: string; likes?: string[]; company?: string; format?: string; state?: string; at?: number; name?: string; upload?: string; lib?: any }
let inspoDocs: Inspo[] = []
let inspoSig = ''
const inForm = { fmt: 'short-form', url: '', note: '', file: '', likes: new Set(['look', 'effects']), company: '', msg: '', bad: false, busy: false, fmtFilter: '' }
async function loadInspo($: any) {
  const ents: any[] = await $.fs.list(`${DB}/inspo`).catch(() => [])
  const files = ents.filter(e => e.kind === 'file' && String(e.name).endsWith('.json'))
  const sig = files.map(e => `${e.name}:${e.size ?? ''}:${e.mtimeMs ?? ''}`).join('|')
  if (sig === inspoSig) return
  const out: Inspo[] = []
  for (const e of files) {
    const j = await readJson($, `${DB}/inspo/${e.name}`)
    if (j) out.push({ ...j, id: String(e.name).slice(0, -5) })
  }
  inspoDocs = out
  inspoSig = sig
  await bumpJob($)
}
/** Studio's list: the db docs matched to what the Mac studied (by page id, else URL), then the library's own. */
function inspoItems(c: Ctx): Inspo[] {
  const lib = ((c.snap?.library?.items ?? []) as any[]).filter(x => x.status !== 'removed')
  const byUrl = new Map(lib.filter(x => x.url).map(x => [keyUrl(x.url), x]))
  const byPage = new Map(lib.filter(x => x.page_id).map(x => [x.page_id, x]))
  const out: Inspo[] = []
  const seen = new Set<string>()
  for (const dd of inspoDocs) {
    const L = byPage.get(dd.id) ?? (dd.url ? byUrl.get(keyUrl(dd.url)) : null)
    if (L && seen.has(L.id)) continue
    out.push({ ...dd, lib: L ?? null })
    if (L) seen.add(L.id)
  }
  for (const x of lib) if (!seen.has(x.id)) out.push({ id: `lib-${x.id}`, url: x.url, note: x.note, likes: x.likes ?? [], company: x.company ?? '', format: x.format, lib: x, at: (x.added ?? 0) * 1000 })
  return out.filter(x => c.company === 'all' || !x.company || x.company === c.company).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
}
async function sendInspo($: any, docs: Inspo[]) {
  const reqs = docs.map(x => ({ id: x.id, url: x.url || '', upload: x.upload || undefined, name: x.name || undefined, note: x.note || '', likes: x.likes || [], company: x.company || '', format: x.format || 'short-form' }))
  const b = await $.process.run(['base64'], { stdin: JSON.stringify(reqs) }).catch(() => null)
  const b64 = String(b?.stdout ?? '').replace(/\s+/g, '')
  const r = b64 ? await $.process.run([`${ROOT}/sf`, 'taste', 'request', b64], { cwd: ROOT, timeoutMs: 40000 }).catch(() => null) : null
  const res = r ? lastJson(r.stdout) ?? {} : null
  if (!res) {
    inForm.msg = "Saved. Your Mac didn't take it yet (sf taste request failed)."
    inForm.bad = true
    return
  }
  const ok = new Set((res.added ?? []).map((a: any) => a.page_id))
  for (const x of docs) if (ok.has(x.id)) await $.fs.write(`${DB}/inspo/${x.id}.json`, JSON.stringify({ ...docOf(x), state: 'sent', sentAt: new Date().toISOString() })).catch(() => null)
  if ((res.invalid ?? []).length) {
    inForm.msg = docs.some(x => x.upload) ? `Your Mac couldn't take ${res.invalid[0]}: add it again.` : `Not a link we can use: ${res.invalid[0]}`
    inForm.bad = true
  } else {
    inForm.msg = `On your Mac: it's downloading and studying ${ok.size === 1 ? 'it' : 'them'} now (about a minute).`
    inForm.bad = false
  }
  inspoSig = ''
  void loadInspo($)
  $.clock.after(45000, () => void rescan($))
}
const docOf = (x: Inspo) => {
  const { id: _i, lib: _l, ...rest } = x
  return rest
}
async function addInspo($: any, c: Ctx) {
  const url = inForm.url.trim()
  const file = inForm.file.trim().replace(/^['"]|['"]$/g, '').replace(/\\ /g, ' ')
  const fmt = inForm.fmt
  if (!url && !file) {
    inForm.msg = fmt === 'ads-static' ? 'Paste a link to the ad, or the path of the image.' : 'Paste a link to the video, or the path of the file.'
    inForm.bad = true
    return bumpJob($)
  }
  if (url && !file && !URL_OK.test(url)) {
    inForm.msg = 'Paste a full https link.'
    inForm.bad = true
    return bumpJob($)
  }
  const like = FMTS.find(f => f[0] === fmt)?.[2] ?? []
  const base: Inspo = { id: '', note: inForm.note.trim().slice(0, 500), likes: [...inForm.likes].filter(k => like.includes(k)), company: inForm.company || (c.company !== 'all' ? c.company : ''), format: fmt, state: 'queued', at: Date.now() }
  inForm.busy = true
  inForm.msg = 'Sending it to your Mac…'
  inForm.bad = false
  await bumpJob($)
  await $.process.run(['mkdir', '-p', `${DB}/inspo`]).catch(() => null)
  if (file) {
    const uid = `u${Date.now().toString(36)}${Math.floor(Math.random() * 1e8).toString(36)}`.slice(0, 20)
    const up = await studioCall($, 'upload', [uid, file], 300000)
    if (!up.ok?.ok) {
      inForm.msg = `Couldn't take the file: ${up.error ?? 'upload failed'}`
      inForm.bad = true
      inForm.busy = false
      return bumpJob($)
    }
    const x: Inspo = { ...base, id: `f${uid.slice(1)}`, name: String(file.split('/').pop()).replace(/[^\w.\- ]+/g, '_').slice(-100), upload: uid }
    await $.fs.write(`${DB}/inspo/${x.id}.json`, JSON.stringify(docOf(x))).catch(() => null)
    inForm.file = ''
    inForm.note = ''
    await sendInspo($, [x])
  } else {
    const h = await $.process.run(['shasum', '-a', '1'], { stdin: keyUrl(url) }).catch(() => null)
    const id = `i${String(h?.stdout ?? '').slice(0, 12)}`
    const x: Inspo = { ...base, id, url }
    await $.fs.write(`${DB}/inspo/${id}.json`, JSON.stringify(docOf(x))).catch(() => null)
    inForm.url = ''
    inForm.note = ''
    await sendInspo($, [x])
  }
  inForm.busy = false
  await bumpJob($)
}
async function removeInspo($: any, x: Inspo) {
  if (!x.id.startsWith('lib-')) await $.process.run(['rm', '-f', `${DB}/inspo/${x.id}.json`]).catch(() => null)
  if (x.lib && /^[0-9a-f]{8}$/.test(x.lib.id)) {
    await $.process.run([`${ROOT}/sf`, 'taste', 'remove', x.lib.id], { cwd: ROOT, timeoutMs: 40000 }).catch(() => null)
    await rescan($)
  }
  inspoSig = ''
  await loadInspo($)
  $.ui.toast('Removed from the tastebook')
}

async function approveItem($: any, t: Task, it: DashItem) {
  const slug = t.slug!
  const r = it.review
  if (!r) return
  void $.prompt.submit({ asUser: true, text: `Desk: the owner approved ${r.item} v${r.v} (${it.title}) in ${slug}. Saved in rev/${slug}~status.` })
  const doc = { ...((await readJson($, `${DB}/rev/${slug}~status.json`)) ?? {}) }
  doc[r.item] = { v: r.v, state: 'approved', by: 'owner', at: new Date().toISOString(), via: 'relay' }
  await revSet($, slug, 'status', doc)
  await poll($, true)
  $.ui.toast(`Approved ${itemName(it)}`)
}

// ---------------------------------------------------------------------------------------------------------------
// Drawing, in the desk's look (dashboard/src/shell.html, "Hyper Usual skin", 7 Dec 2026): paper ground, ink text and ink
// pill buttons, one green, 14px cards with hairline borders, small tracked labels with a hairline, one phrase per heading in
// green, the mark (three strokes: flat, tilted, upright), nav ticks that stand up green on the current place.
// The pane can't load the desk's fonts (Mona Sans, JetBrains Mono): sans is the app's, labels and numbers are its mono.
// ---------------------------------------------------------------------------------------------------------------
type Pal = {
  bg: string; card: string; panel2: string; paper2: string; ink: string; muted: string; line: string; rule: string
  accent: string; onAccent: string; tint: string; green: string
  you: string; youSoft: string; claude: string; claudeSoft: string; done: string; doneSoft: string; bad: string; badSoft: string
  badge: string; onBadge: string; hoverCard: string
}
// The desk's --hu-* / --bg..--bad variables, light and dark (:root and @media (prefers-color-scheme: dark)).
const LIGHT: Pal = {
  bg: '#f7f5f2', card: '#ffffff', panel2: '#f9f8f5', paper2: '#eeeae2', ink: '#10120f', muted: '#62665f', line: '#e2ded7', rule: '#c5c6c0',
  accent: '#1d6b47', onAccent: '#f7f5f2', tint: '#dcebe2', green: '#2f8f63',
  you: '#1d6b47', youSoft: '#dcebe2', claude: '#4b4f48', claudeSoft: '#eeeae2', done: '#2f8f63', doneSoft: '#e6f1ea', bad: '#a8432f', badSoft: '#f4e3dd',
  badge: 'rgba(16,18,15,0.74)', onBadge: '#f7f5f2', hoverCard: '#10120f',
}
const DARK: Pal = {
  bg: '#10120f', card: '#181a17', panel2: '#1e211d', paper2: '#262622', ink: '#f7f5f2', muted: '#a3a89f', line: '#2c302a', rule: '#4a4e47',
  accent: '#8fd6b0', onAccent: '#10120f', tint: '#1d3127', green: '#2f8f63',
  you: '#8fd6b0', youSoft: '#1d3127', claude: '#cfcabe', claudeSoft: '#262622', done: '#6ccb98', doneSoft: '#1a2e23', bad: '#f0907e', badSoft: '#3a231e',
  badge: 'rgba(16,18,15,0.74)', onBadge: '#f7f5f2', hoverCard: '#f7f5f2',
}

type Draw = { E: any; c: Ctx; k: Pal; svg: boolean; img: boolean; wide: boolean; budget: { left: number }; play: DeskPlay }

/** A picture in the terminal: the terminal reads the PNG itself (kitty, Ghostty, iTerm2), sized in cells (~8 x 17 px). */
function tpic(d: Draw, file: string | undefined, W: number, H: number, alt: string, key?: string, generation?: number) {
  if (!d.img || !file) return null
  const { Image } = d.E
  const source = generation === undefined ? { file, format: 'png' } : { file, format: 'png', generation }
  return <Image key={key} source={source} columns={Math.max(2, Math.min(255, Math.round(W / 8)))} rows={Math.max(1, Math.min(255, Math.round(H / 17)))} alt={alt || ' '} />
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const avgColor = (it?: DashItem | null) => {
  const m = it?.mosaic
  if (!m || !m.c || m.c.length < 6) return null
  let r = 0, g = 0, b = 0
  const n = Math.floor(m.c.length / 6)
  for (let i = 0; i < n; i++) {
    r += parseInt(m.c.slice(i * 6, i * 6 + 2), 16)
    g += parseInt(m.c.slice(i * 6 + 2, i * 6 + 4), 16)
    b += parseInt(m.c.slice(i * 6 + 4, i * 6 + 6), 16)
  }
  return `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})`
}
const isWide = (it?: DashItem | null) => !!it && !!it.w && !!it.h && it.w > it.h

/** A thumbnail. Rows: vertical 45x80 or wide 96x54 (the desk's .thumb sizes); cards: the 3:4 frame, where a vertical
 * video fills it and a wide one sits whole on its own colour (.vmedia). Radius 10 as the skin has it. */
function thumb(d: Draw, it: DashItem | undefined | null, size: 'row' | 'card', tw?: number, th?: number) {
  const wide = isWide(it)
  const W = tw ?? (size === 'card' ? 176 : wide ? 96 : 45)
  const H = th ?? (size === 'card' ? Math.round((W * 4) / 3) : wide ? 54 : 80)
  if (!d.svg) return it?.thumb ? tpic(d, thumbPng.get(`${size}:${it.thumb}`) ?? thumbPng.get(`row:${it.thumb}`), W, size === 'card' && wide ? Math.round((W * 9) / 16) : H, `Thumbnail: ${it.title}`) : null
  const b64 = it?.thumb ? thumbCache.get(`${size}:${it.thumb}`) ?? thumbCache.get(`row:${it.thumb}`) : undefined
  const fill = avgColor(it) ?? d.k.paper2
  const r = size === 'card' ? 0 : 10
  const useImg = !!b64 && d.budget.left > b64.length + 500
  if (useImg) d.budget.left -= b64!.length + 500
  const fit = size === 'card' && wide ? 'xMidYMid meet' : 'xMidYMin slice'
  const img = useImg ? `<image href="data:image/jpeg;base64,${b64}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="${fit}" clip-path="url(#c)"/>` : ''
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><clipPath id="c"><rect width="${W}" height="${H}" rx="${r}"/></clipPath></defs><rect width="${W}" height="${H}" rx="${r}" fill="${fill}"/>${img}</svg>`
  const { Svg } = d.E
  return size === 'card' ? <Svg source={source} alt={it ? `Thumbnail: ${it.title}` : 'No thumbnail'} /> : <Svg source={source} alt={it ? `Thumbnail: ${it.title}` : 'No thumbnail'} width={W} height={H} />
}

/** The mark: three strokes, flat (ink), tilted and upright (green). */
function mark(d: Draw) {
  if (!d.svg) return null
  const { Svg } = d.E
  const st = 'stroke-width="2.2" stroke-linecap="square"'
  const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 16" width="30" height="16"><line x1="1.3" y1="8" x2="8.7" y2="8" stroke="${d.k.ink}" ${st}/><line x1="12.38" y1="10.62" x2="17.62" y2="5.38" stroke="${d.k.green}" ${st}/><line x1="25" y1="11.7" x2="25" y2="4.3" stroke="${d.k.green}" ${st}/></svg>`
  return <Svg source={source} alt="Video Desk" width={26} height={14} />
}

/** Words in the desk's ink, or another of its colours. Every Text says its colour: the pane paints its own paper. */
function T(d: Draw, text: string, o: { color?: string; size?: string; weight?: string; mono?: boolean; wrap?: string; maxLines?: number; tabular?: boolean; strike?: boolean; key?: string } = {}) {
  const { Text } = d.E
  return (
    <Text key={o.key} color={o.color ?? d.k.ink} size={o.size} weight={o.weight} mono={o.mono} wrap={o.wrap} maxLines={o.maxLines} tabular={o.tabular} strikethrough={o.strike}>
      {text}
    </Text>
  )
}

/** A heading with one phrase in green (desk.js hEm). */
function h1(d: Draw, before: string, em: string, after = '') {
  const { Text } = d.E
  return (
    <Text size="title" weight="medium" color={d.k.ink}>
      {before}
      <Text color={d.k.accent}>{em}</Text>
      {after}
    </Text>
  )
}

/** The desk's .btn: a pill in sentence case. primary = ink with a tick that stands up green on hover; secondary = bordered;
 * quiet = words only. */
function btn(d: Draw, key: string, label: string, onPress: () => void, kind: 'primary' | 'secondary' | 'quiet' = 'secondary', small = false) {
  const { Box, Button, Text } = d.E
  const k = d.k
  if (kind === 'quiet') {
    return (
      <Box key={`${key}~q`}>
        <Button key={key} plain label={label} onPress={onPress}>
          <Text color={k.muted} hover={{ color: k.ink }} weight="medium" size={small ? 'footnote' : undefined}>{label}</Text>
        </Button>
      </Box>
    )
  }
  const primary = kind === 'primary'
  return (
    <Box
      key={`${key}~pill`}
      backgroundColor={primary ? k.ink : k.card}
      borderStyle="round"
      borderColor={primary ? k.ink : k.line}
      paddingX={small ? 'sm' : 'md'} paddingY={0}
      hover={primary ? { backgroundColor: k.accent, borderColor: k.accent } : { borderColor: k.ink }}
    >
      <Button key={key} plain label={label} onPress={onPress}>
        <Text color={primary ? k.bg : k.ink} hover={primary ? { color: k.onAccent } : undefined} weight="medium" size={small ? 'footnote' : undefined}>{label}</Text>
        {primary ? <Text color={k.bg} hover={{ color: '#8fd6b0' }} weight="medium">{'  —'}</Text> : null}
      </Button>
    </Box>
  )
}

/** The desk's .pill: a soft ground with its tone's words. */
function pill(d: Draw, tone: Tone, text: string) {
  const { Box } = d.E
  const k = d.k
  const fg = { you: k.you, claude: k.claude, done: k.done, bad: k.bad, idle: k.muted }[tone]
  const bg = { you: k.youSoft, claude: k.claudeSoft, done: k.doneSoft, bad: k.badSoft, idle: k.panel2 }[tone]
  return (
    <Box backgroundColor={bg} borderStyle="round" borderColor={tone === 'idle' ? k.line : bg} paddingX="sm" paddingY={0}>
      {T(d, text, { color: fg, size: 'footnote', weight: 'semibold', wrap: 'truncate' })}
    </Box>
  )
}

/** The desk's .co: the company as a small tag. */
function coChip(d: Draw, company: string | null | undefined) {
  if (!company) return null
  const { Box } = d.E
  return (
    <Box backgroundColor={d.k.panel2} borderStyle="round" borderColor={d.k.line} paddingX="sm" paddingY={0}>
      {T(d, company, { size: 'caption', weight: 'semibold' })}
    </Box>
  )
}

function meta(d: Draw, xs: any[]) {
  const { Box } = d.E
  return (
    <Box flexDirection="row" flexWrap="wrap" columnGap="xs" rowGap={0} alignItems="center">
      {xs.filter(Boolean).map(m => (typeof m === 'string' ? T(d, m, { color: d.k.muted, size: 'footnote' }) : m))}
    </Box>
  )
}

/** Stage pips (.pips): a short bar per stage, done green, his turn green-deep, Claude's grey. */
function pips(d: Draw, p: Proj) {
  if (!d.svg) return null
  const st = stepsOf(d.c, p)
  if (!st.length) return null
  const { Svg } = d.E
  const k = d.k
  const col = (s: string) => (s === 'done' ? k.done : s === 'you' ? k.you : s === 'claude' ? k.claude : k.line)
  const w = st.length * 15
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="4" viewBox="0 0 ${w} 4">${st.map((s, i) => `<rect x="${i * 15}" y="0" width="12" height="4" rx="2" fill="${col(s.state)}"/>`).join('')}</svg>`
  return <Svg source={source} alt={st.map(s => `${s.label}: ${s.state}`).join(', ')} width={w} height={4} />
}

/** A hairline: the line between rows, or an eyebrow's rule. A 1px SVG line (a Box's height counts text cells).
 * Without a width it takes the row's width (the markup is wider than any pane and is drawn "up to the slot"). */
function hair(d: Draw, color: string, width?: number) {
  if (!d.svg) return null
  const { Svg } = d.E
  const w = width ?? 4000
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="1" viewBox="0 0 ${w} 1" preserveAspectRatio="none"><rect width="${w}" height="1" fill="${color}"/></svg>`
  return width ? <Svg source={source} alt="" width={width} height={1} /> : <Svg source={source} alt="" height={1} />
}

/** One row of a list (.lrow): thumbnail, title, meta, actions on the right. */
function row(d: Draw, key: string, it: DashItem | null | undefined, title: string, metaXs: any[], right: any[]) {
  const { Box } = d.E
  return (
    <Box key={key} flexDirection="row" gap="md" alignItems="center" paddingX="md" paddingY="sm">
      {it !== undefined ? thumb(d, it, 'row') : null}
      <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} gap={0}>
        {T(d, title, { weight: 'semibold', wrap: 'wrap' })}
        {meta(d, metaXs)}
      </Box>
      <Box flexDirection="row" gap="sm" alignItems="center" flexShrink={0}>
        {right.filter(Boolean)}
      </Box>
    </Box>
  )
}

/** A list (.list): one 14px card, rows parted by hairlines. */
function list(d: Draw, rows: any[]) {
  const { Box } = d.E
  const out: any[] = []
  rows.filter(Boolean).forEach((r, i) => {
    if (i) out.push(hair(d, d.k.line))
    out.push(r)
  })
  return (
    <Box flexDirection="column" backgroundColor={d.k.card} borderStyle="round" borderColor={d.k.line} overflow="hidden">
      {out}
    </Box>
  )
}

/** A section: the eyebrow (small tracked label + hairline), what it holds below. */
function section(d: Draw, title: string, kids: any[], extra?: any) {
  const { Box } = d.E
  return (
    <Box flexDirection="column" gap="sm" marginTop="lg">
      <Box flexDirection="row" alignItems="center" gap="md">
        <Box flexShrink={0}>{T(d, title.toUpperCase(), { color: d.k.muted, size: 'caption', weight: 'semibold' })}</Box>
        {hair(d, d.k.rule, 110)}
        <Box flexGrow={1} />
        {extra ?? null}
      </Box>
      {kids}
    </Box>
  )
}

function vhead(d: Draw, title: any, sub?: string) {
  const { Box } = d.E
  return (
    <Box flexDirection="column" gap={0} marginTop="sm">
      {typeof title === 'string' ? T(d, title, { size: 'title', weight: 'medium' }) : title}
      {sub ? T(d, sub, { color: d.k.muted }) : null}
    </Box>
  )
}

function empty(d: Draw, text: string) {
  const { Box } = d.E
  return (
    <Box borderStyle="round" borderColor={d.k.line} backgroundColor={d.k.card} paddingX="md" paddingY="md" alignItems="center">
      {T(d, text, { color: d.k.muted })}
    </Box>
  )
}

function taskRow($: any, d: Draw, t: Task) {
  const inPane = t.kind === 'project' || (!t.slug && t.kind !== 'trans')
  const inJob = JOB_KINDS.has(t.kind) && (!!t.slug || t.kind === 'trans') // every decision of his opens in the pane
  const open = inJob
    ? () =>
        void (async () => {
          await setView($, v => ({ ...v, job: t.id }))
          if (t.kind === 'trans') ccs.delete(t.items[0]?.path ?? t.p.path)
          else if (t.kind !== 'cut') await loadJob($, t.slug!, true)
        })()
    : inPane
      ? () => void setView($, v => ({ ...v, project: t.p.key }))
      : () => void setView($, v => ({ ...v, project: t.p.key }))
  return row(d, `t:${t.id}`, t.items[0] ?? t.p.items[0] ?? null, `${t.title} · ${shortTitle(t.p.title)}`, [coChip(d, t.p.company), t.sub], [
    btn(d, `ask:${t.id}`, 'Ask Claude', () => void askAbout($, t), 'quiet', true),
    btn(d, `go:${t.id}`, t.verb, open, 'primary'),
  ])
}

function workRow($: any, d: Draw, w: Work, i: number) {
  if (w.kind === 'intake') {
    const x = w.x
    const label = x.state === 'prepping' ? 'Prepping…' : x.state === 'copying' ? 'Still copying' : x.state === 'failed' ? 'Prep failed' : `Starts by ${hhmm(nextRun())}`
    return row(d, `w:in:${x.path}`, null, x.name ?? String(x.path).split('/').pop() ?? x.path, [coChip(d, x.company), x.kind === 'podcast' ? 'New episode footage' : x.kind === 'longform' ? 'New long form footage' : 'New footage', plural(x.files ?? 1, 'file')], [
      pill(d, x.state === 'failed' ? 'bad' : 'claude', label),
    ])
  }
  const p = w.p
  const go = btn(d, `wp:${p.key}:${i}`, 'Open', () => void setView($, v => ({ ...v, project: p.key })), 'quiet', true)
  if (w.kind === 'sent') {
    return row(d, `w:s:${w.t.id}`, w.t.items[0] ?? p.items[0] ?? null, `${w.s.what || w.t.title} · ${shortTitle(p.title)}`, [coChip(d, p.company), `You sent it ${whenStr(w.s.at)}`, w.s.via === 'relay' ? 'a Claude chat has it' : `the hourly run takes it by ${hhmm(nextRun())}`], [
      pill(d, 'claude', 'With Claude'),
      go,
    ])
  }
  const what = [
    ...w.running.map(it => `${p.single ? '' : `${itemName(it)}: `}${it.todo?.[0]?.text || it.label}`),
    ...w.queued.map(it => `${p.single ? '' : `${itemName(it)}: `}${it.label}`),
    ...w.todo.map(t => t.text),
  ]
  const right: any[] = []
  if (w.running.length) right.push(pill(d, 'claude', 'Running now'))
  else if (w.queued.length || w.todo.length) {
    const sig = JSON.stringify([w.queued.map(it => [it.id, it.label]), w.todo.map(t => t.text)])
    const hd = d.c.loc.hand[`start:${p.key}`]
    if (hd && hd.sig === sig) right.push(pill(d, 'claude', `Asked ${whenStr(parseAt(hd.at))}`))
    else {
      right.push(pill(d, 'idle', `Next run ${hhmm(nextRun())}`))
      right.push(btn(d, `start:${p.key}`, 'Start now', () => void startNow($, w), 'secondary', true))
    }
  }
  right.push(go)
  return row(d, `w:p:${p.key}`, w.running[0] ?? w.queued[0] ?? p.items[0] ?? null, shortTitle(p.title), [coChip(d, p.company), what.slice(0, 2).join(' · ') + (what.length > 2 ? ` · +${what.length - 2} more` : '')], right)
}

/** Play any video from a list in the pane (the dock at the top shows it). */
function playItem($: any, x: DashItem, file: string) {
  const wide = x.w && x.h ? x.w > x.h : x.kind === 'longform' || x.rkind === 'podcast' || x.rkind === 'longform'
  return playStart($, { key: `v:${x.id}`, label: x.title || itemName(x), wide: !!wide, segs: [{ file, from: 0, to: x.dur ?? 0 }] })
}
/** The dock: a video started from a list plays here, above the page. */
function dock($: any, d: Draw) {
  const { Box } = d.E
  if (!pReq || !pReq.key.startsWith('v:') || d.play.key !== pReq.key || d.play.state === 'idle') return null
  return (
    <Box flexDirection="column" gap="xs" backgroundColor={d.k.card} borderStyle="round" borderColor={d.k.line} paddingX="md" paddingY="sm">
      {T(d, `NOW PLAYING · ${pReq.label}`, { color: d.k.muted, size: 'caption', mono: true, wrap: 'truncate-end' })}
      {playerView($, d, pReq, '')}
    </Box>
  )
}

function shippedRow($: any, d: Draw, x: DashItem) {
  const f = x.video ?? x.path
  return row(d, `s:${x.id}`, x, x.title, [coChip(d, x.company), kindName(x), fmtDur(x.dur), x.caption ? null : pill(d, 'you', 'No caption yet')], [
    f ? btn(d, `play:${x.id}`, '▶ Play', () => void playItem($, x, String(f)), 'secondary', true) : null,
    x.dir ? btn(d, `fin:${x.id}`, 'Finder', () => void openOnMac($, String(x.dir), true), 'quiet', true) : null,
  ])
}

/** A video card (.vcard): the 3:4 frame with its badge, title, meta, a foot of status and buttons. Rows on narrow surfaces. */
function card(d: Draw, key: string, it: DashItem | null | undefined, title: string, badge: string, metaXs: any[], foot: any[], go?: () => void) {
  if (!d.wide) return row(d, key, it ?? null, title, [badge, ...metaXs], [...foot, go ? btn(d, `${key}:open`, 'Open', go, 'quiet', true) : null])
  const { Box } = d.E
  const k = d.k
  return (
    <Box key={key} flexDirection="column" width={22} backgroundColor={k.card} borderStyle="round" borderColor={k.line} overflow="hidden" hover={{ borderColor: k.hoverCard }}>
      <Box position="relative" backgroundColor={k.panel2} overflow="hidden">
        {thumb(d, it, 'card', 176, 235)}
        {badge ? (
          <Box position="absolute" right={1} bottom={1} backgroundColor={k.badge} borderStyle="round" borderColor={k.badge} paddingX="sm" paddingY={0}>
            {T(d, badge, { color: k.onBadge, size: 'caption', mono: true, wrap: 'truncate' })}
          </Box>
        ) : null}
      </Box>
      <Box flexDirection="column" gap={0} paddingX="sm" paddingTop="sm">
        {T(d, title, { weight: 'semibold', wrap: 'wrap', maxLines: 2 })}
        {meta(d, metaXs)}
      </Box>
      <Box flexDirection="row" flexWrap="wrap" gap="sm" alignItems="center" paddingX="sm" paddingY="sm">
        {foot.filter(Boolean)}
        {go ? btn(d, `${key}:open`, 'Open', go, 'secondary', true) : null}
      </Box>
    </Box>
  )
}
function cards(d: Draw, items: any[]) {
  const { Box } = d.E
  return d.wide ? <Box flexDirection="row" flexWrap="wrap" gap="md">{items}</Box> : list(d, items)
}

function projCard($: any, d: Draw, p: Proj) {
  const clips = p.items.filter(i => i.kind === 'clip' && i.stage !== 'skipped').length
  const n = p.kind === 'batch' ? p.items.length : clips
  const badge = p.kind === 'episode' || p.kind === 'batch' ? plural(n, 'clip') : fmtDur(p.items[0]?.dur)
  const s = statusOf(d.c, p)
  return card(d, `p:${p.key}`, p.items.find(i => i.thumb) ?? p.items[0], shortTitle(p.title), badge, [coChip(d, p.company), p.kind === 'batch' ? 'Cut before the desk' : pips(d, p)], [pill(d, s.tone, s.text)], () =>
    void setView($, v => ({ ...v, project: p.key })),
  )
}

// ---------- the five places ----------
function home($: any, d: Draw) {
  const { Box } = d.E
  const ts = yourTasks(d.c)
  const co = d.c.company === 'all' ? '' : ` for ${d.c.company}`
  const work = claudeWork(d.c)
  const ps = shippedSorted(d.c).slice(0, 3)
  return (
    <Box flexDirection="column" gap="sm">
      {vhead(
        d,
        ts.length ? h1(d, `${plural(ts.length, 'thing')} `, `need${ts.length === 1 ? 's' : ''} you`, co) : h1(d, 'Nothing ', 'needs you', co),
        ts.length ? 'Open one, decide, send it. Claude does the rest and comes back here when it needs you again.' : 'Claude has everything it needs. New footage in Media Library/To Edit starts by itself.',
      )}
      {ts.length ? <Box marginTop="sm">{list(d, ts.map(t => taskRow($, d, t)))}</Box> : null}
      {work.length ? section(d, `Claude's working on ${work.length}`, [list(d, work.slice(0, 4).map((w, i) => workRow($, d, w, i)))], btn(d, 'seeWork', 'See all', () => void setView($, v => ({ ...v, place: 'working' })), 'quiet', true)) : null}
      {ps.length ? section(d, 'Just shipped', [list(d, ps.map(x => shippedRow($, d, x)))], btn(d, 'seeShip', 'See all', () => void setView($, v => ({ ...v, place: 'shipped' })), 'quiet', true)) : null}
    </Box>
  )
}

function working($: any, d: Draw) {
  const { Box } = d.E
  const work = claudeWork(d.c)
  return (
    <Box flexDirection="column" gap="sm">
      {vhead(d, h1(d, "Claude's ", 'working'), `Start now hands a step to Claude in this chat at once; otherwise the hourly run takes it (next at ${hhmm(nextRun())}).`)}
      <Box marginTop="sm">{work.length ? list(d, work.map((w, i) => workRow($, d, w, i))) : empty(d, 'Claude has nothing in progress.')}</Box>
    </Box>
  )
}

function shipped($: any, d: Draw) {
  const { Box } = d.E
  const ps = shippedSorted(d.c)
  const byDate: { date: string; list: DashItem[] }[] = []
  for (const x of ps) {
    const last = byDate[byDate.length - 1]
    if (last && last.date === (x.date ?? '')) last.list.push(x)
    else byDate.push({ date: x.date ?? '', list: [x] })
  }
  const dateName = (s: string) => {
    const dt = s ? new Date(`${s}T12:00:00`) : null
    return dt && !isNaN(+dt) ? `Recorded ${dt.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: dt.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })}` : 'Undated'
  }
  return (
    <Box flexDirection="column" gap="sm">
      {vhead(d, 'Shipped', `${plural(ps.length, 'video')} in Media Library/Ready, by recording date.`)}
      {ps.length
        ? byDate.map(g =>
            section(d, dateName(g.date), [
              cards(
                d,
                g.list.map(x =>
                  card(d, `sc:${x.id}`, x, x.title, fmtDur(x.dur), [coChip(d, x.company), kindName(x)], [
                    x.caption ? null : pill(d, 'you', 'No caption yet'),
                    x.video || x.path ? btn(d, `play:${x.id}`, '▶ Play', () => void playItem($, x, String(x.video ?? x.path)), 'secondary', true) : null,
                    x.dir ? btn(d, `fin:${x.id}`, 'Finder', () => void openOnMac($, String(x.dir), true), 'quiet', true) : null,
                  ]),
                ),
              ),
            ]),
          )
        : empty(d, 'Nothing shipped yet. Approved videos land in Media Library/Ready.')}
    </Box>
  )
}

function videos($: any, d: Draw, showUnfiled: boolean) {
  const { Box } = d.E
  const ps = projects(d.c)
  const live = (a: Proj, b: Proj) => (a.items.some(i => i.who !== 'done') ? 0 : 1) - (b.items.some(i => i.who !== 'done') ? 0 : 1)
  const fresh = intake(d.c)
  const secs: [string, Proj[]][] = [
    ['Podcast episodes', ps.filter(p => p.company && (p.kind === 'episode' || p.kind === 'batch')).sort(live)],
    ['Reels', ps.filter(p => filed(p) && p.kind === 'reel').sort(live)],
    ['Long form', ps.filter(p => filed(p) && p.kind === 'longform').sort(live)],
  ]
  const unfiled = ps.filter(p => !p.company)
  return (
    <Box flexDirection="column" gap="sm">
      {vhead(d, 'All videos', 'Every project on your Mac. Open one to see where it stands and what comes next.')}
      {fresh.length
        ? section(d, 'Just dropped in To Edit', [
            cards(
              d,
              fresh.map(x =>
                card(d, `in:${x.path}`, null, x.name ?? String(x.path).split('/').pop() ?? '', plural(x.files ?? 1, 'file'), [coChip(d, x.company), x.kind === 'podcast' ? 'New episode footage' : 'New footage'], [
                  pill(d, x.state === 'failed' ? 'bad' : 'claude', x.state === 'prepping' ? 'Prepping…' : x.state === 'copying' ? 'Still copying' : x.state === 'failed' ? 'Prep failed' : `Starts by ${hhmm(nextRun())}`),
                ]),
              ),
            ),
          ])
        : null}
      {secs.filter(([, l]) => l.length).map(([t, l]) => section(d, t, [cards(d, l.map(p => projCard($, d, p)))]))}
      {unfiled.length
        ? section(
            d,
            `Not filed · ${unfiled.length}`,
            showUnfiled ? [cards(d, unfiled.map(p => projCard($, d, p)))] : [T(d, 'Folders outside To Edit/<Company>', { color: d.k.muted, size: 'footnote' })],
            btn(d, 'unfiled', showUnfiled ? 'Hide' : 'Show', () => void setView($, v => ({ ...v, showUnfiled: !v.showUnfiled })), 'quiet', true),
          )
        : null}
    </Box>
  )
}

function style($: any, d: Draw) {
  const { Box } = d.E
  const k = d.k
  return (
    <Box flexDirection="column" gap="sm">
      {vhead(d, 'Style', 'The brand book per company, and the tastebook of videos and ads you like.')}
      <Box flexDirection="row" gap="xs">
        {btn(d, 'st:brand', 'Brand book', () => void ((styleTab = 'brand'), bumpJob($)), styleTab === 'brand' ? 'secondary' : 'quiet', true)}
        {btn(d, 'st:taste', `Inspiration · ${inspoItems(d.c).length}`, () => void ((styleTab = 'taste'), bumpJob($)), styleTab === 'taste' ? 'secondary' : 'quiet', true)}
      </Box>
      {styleTab === 'brand' ? brandBook($, d) : tastebook($, d)}
    </Box>
  )
}

function swatch(d: Draw, hex: string, key: string) {
  const { Svg, Text } = d.E
  if (d.svg) return <Svg key={key} source={`<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28"><rect x="0.5" y="0.5" width="27" height="27" rx="7" fill="${esc(hex)}" stroke="${d.k.line}"/></svg>`} alt={hex} width={28} height={28} />
  return <Text key={key} color={hex}>██</Text>
}

function brandBook($: any, d: Draw) {
  const { Box, Markdown } = d.E
  const k = d.k
  const brands = (d.c.snap?.brands ?? []).filter(b => d.c.company === 'all' || b.display === d.c.company)
  if (!brands.length) return empty(d, 'No brand for this company yet.')
  const name = brands.some(b => b.name === brandSel) ? brandSel : brands[0]!.name
  const B = brandDocs.get(name)?.j
  if (!B || !brandDocs.has(name)) void loadBrand($, name)
  const sec = (id: string, title: string, kids: any[], open = true) => {
    const key = `bb:${name}:${id}`
    const on = cardOpen.get(key) ?? open
    return section(d, title, on ? [...kids, noteBox($, d, key, `brand-${name}/${id}`, `A comment on ${title.toLowerCase()} (Enter saves it)`)] : [], btn(d, `bbo:${id}`, on ? 'Hide' : 'Show', () => {
      cardOpen.set(key, !on)
      void bumpJob($)
    }, 'quiet', true))
  }
  const md = (key: string, text: string) => (Markdown ? <Markdown key={key} text={text} /> : T(d, text, { wrap: 'wrap', size: 'footnote', key }))
  return (
    <Box flexDirection="column" gap="sm">
      {brands.length > 1 ? (
        <Box flexDirection="row" gap="xs">
          {brands.map(b => btn(d, `bsel:${b.name}`, b.display, () => void ((brandSel = b.name), loadBrand($, b.name), bumpJob($)), b.name === name ? 'secondary' : 'quiet', true))}
        </Box>
      ) : null}
      {!B ? (
        empty(d, 'Reading the brand book…')
      ) : (
        <Box flexDirection="column" gap="sm">
          <Box flexDirection="row" gap="md" alignItems="center" flexWrap="wrap">
            {(B.logos ?? []).slice(0, 1).map((_: any, i: number) => stillOf(d, `brand/${name}/logo/${i}`, 64, `${B.display} logo`))}
            <Box flexDirection="column" gap={0}>
              {T(d, String(B.display), { size: 'title', weight: 'medium' })}
              {meta(d, [B.at ? `updated ${whenStr(parseAt(B.at))}` : null, B.picked ? `in use: ${Object.entries(B.picked).map(([kk, v]) => `${kk} look ${v}`).join(', ')}` : null, B.bookFile ? String(B.bookFile) : null])}
            </Box>
          </Box>
          {(B.missing ?? []).length ? T(d, `Missing: ${B.missing.join('; ')}`, { color: k.you, size: 'footnote', wrap: 'wrap' }) : null}
          {B.sheet?.src ? sec('sheet', 'Brand sheet', [stillOf(d, `brand/${name}/sheet`, d.wide ? 560 : 300, `${B.display} brand sheet`)]) : null}
          {sec('palette', `Palette · ${(B.palette ?? []).length}`, [
            <Box key="pal" flexDirection="column" gap="xs">
              {(B.palette ?? []).map((p: any, i: number) => (
                <Box key={`pal:${i}`} flexDirection="row" gap="sm" alignItems="center">
                  {swatch(d, String(p.hex), `sw:${i}`)}
                  <Box flexDirection="column" gap={0} flexGrow={1} flexShrink={1} minWidth={0}>
                    {T(d, `${p.name} · ${p.hex}`, { weight: 'semibold', size: 'footnote' })}
                    {T(d, `${p.role ?? ''}${p.aka?.length ? ` · aka ${p.aka.join(', ')}` : ''}`, { color: k.muted, size: 'caption', wrap: 'wrap' })}
                  </Box>
                  {btn(d, `palc:${i}`, 'Copy', () => void copyText($, String(p.hex), String(p.hex)), 'quiet', true)}
                </Box>
              ))}
            </Box>,
          ])}
          {sec('type', 'Type', [
            <Box key="type" flexDirection="column" gap="xs">
              {(B.type ?? []).map((t: any, i: number) => (
                <Box key={`ty:${i}`} flexDirection="column" gap={0}>
                  {T(d, `${t.role}: ${t.family} ${t.weight}${t.italic ? ' italic' : ''}${t.tracking ? ` · tracking ${t.tracking}` : ''}`, { color: k.muted, size: 'caption', mono: true })}
                  {T(d, String(t.sample ?? ''), { weight: +t.weight >= 600 ? 'bold' : undefined, size: t.role === 'display' ? 'title' : undefined, wrap: 'wrap' })}
                </Box>
              ))}
            </Box>,
          ])}
          {(B.captions ?? []).length
            ? sec('captions', 'Captions', [
                <Box key="caps" flexDirection="row" gap="md" flexWrap="wrap">
                  {(B.captions ?? []).map((c: any, i: number) => (
                    <Box key={`cp:${i}`} flexDirection="column" gap="xs">
                      {T(d, `${c.name}${c.id ? ` (${c.id})` : ''} · ${c.family} ${c.weight} · ${c.size}px · ${c.style}`, { color: k.muted, size: 'caption' })}
                      <Box backgroundColor={c.style === 'box' ? String(c.box) : k.ink} paddingX="sm" paddingY="xs" borderStyle="round" borderColor={k.line}>
                        <d.E.Text>
                          <d.E.Text color={String(c.fg)} weight="bold">{'Words '}</d.E.Text>
                          <d.E.Text color={String(c.active)} weight="bold">{'said now '}</d.E.Text>
                          <d.E.Text color={k.muted} weight="bold">{'not said yet'}</d.E.Text>
                        </d.E.Text>
                      </Box>
                    </Box>
                  ))}
                </Box>,
              ])
            : null}
          {(B.logos ?? []).length
            ? sec('logos', `Logos · ${B.logos.length}`, [
                <Box key="logos" flexDirection="row" gap="md" flexWrap="wrap" alignItems="flex-end">
                  {B.logos.map((l: any, i: number) => (
                    <Box key={`lg:${i}`} flexDirection="column" gap="xs">
                      {stillOf(d, `brand/${name}/logo/${i}`, 120, String(l.name))}
                      {T(d, String(l.name), { color: k.muted, size: 'caption' })}
                    </Box>
                  ))}
                </Box>,
              ])
            : null}
          {(B.looks ?? []).length
            ? sec('looks', `Looks · ${B.looks.length}`, [
                <Box key="looks" flexDirection="column" gap="sm">
                  {B.looks.map((lk: any) => (
                    <Box key={`lk:${lk.id}`} flexDirection="column" gap="xs">
                      {T(d, `${lk.id} · ${lk.name}${(lk.used ?? []).length ? ` · used for ${lk.used.join(', ')}` : ''}`, { weight: 'semibold' })}
                      {T(d, String(lk.desc ?? ''), { color: k.muted, size: 'footnote', wrap: 'wrap' })}
                      <Box flexDirection="row" gap="sm" flexWrap="wrap">
                        {(lk.frames ?? []).map((_: any, i: number) => (
                          <Box key={`lkf:${lk.id}:${i}`} flexDirection="column" gap={0}>
                            {stillOf(d, `brand/${name}/look/${lk.id}/${i}`, 96, `${lk.name} frame ${i + 1}`)}
                            {T(d, String(lk.labels?.[i] ?? ''), { color: k.muted, size: 'caption', wrap: 'wrap' })}
                          </Box>
                        ))}
                      </Box>
                    </Box>
                  ))}
                </Box>,
              ])
            : null}
          {(B.rules ?? []).length ? sec('rules', 'Rules the editor follows', B.rules.map((r: any, i: number) => md(`ru:${i}`, `**${r.title}**\n\n${blocksMd(r.blocks)}`)), false) : null}
          {(B.motion?.library ?? []).length
            ? sec('motion', `Motion library · ${B.motion.library.length}`, [
                <Box key="mlib" flexDirection="column" gap="sm">
                  {B.motion.library.map((m: any) => (
                    <Box key={`ml:${m.num}`} flexDirection="row" gap="sm" alignItems="flex-start">
                      {stillOf(d, `brand/${name}/m/${m.num}`, 96, String(m.name))}
                      <Box flexDirection="column" gap={0} flexGrow={1} flexShrink={1} minWidth={0}>
                        {T(d, `${m.num} · ${m.name}`, { weight: 'semibold', size: 'footnote' })}
                        {meta(d, [m.status, m.used != null ? `used ${m.used}×` : null, m.grew_from && m.grew_from !== 'new' ? `grew from ${m.grew_from}` : null])}
                        {T(d, `What: ${m.what ?? ''}`, { size: 'caption', wrap: 'wrap' })}
                        {T(d, `For: ${m.for ?? ''}`, { size: 'caption', wrap: 'wrap' })}
                        {T(d, `Not for: ${m.not_for ?? ''}`, { size: 'caption', wrap: 'wrap', color: k.muted })}
                        {m.tied_to ? T(d, `Tied to: ${m.tied_to}`, { size: 'caption', wrap: 'wrap', color: k.muted }) : null}
                      </Box>
                    </Box>
                  ))}
                </Box>,
              ], false)
            : null}
          {B.motion?.standard
            ? sec('standard', 'Motion standard', [
                md(
                  'mstd',
                  [
                    `**${B.motion.standard.headline ?? ''}** ${B.motion.standard.why ?? ''}`,
                    (B.motion.standard.principles ?? []).map((x: string) => `- ${x}`).join('\n'),
                    (B.motion.standard.tells ?? []).length ? `**Tells, and what to do instead**\n\n${B.motion.standard.tells.map((x: any) => `- ${x.tell} → ${x.instead}`).join('\n')}` : '',
                    (B.motion.standard.watch ?? []).length ? `**Watch for**\n\n${B.motion.standard.watch.map((x: any) => `- ${x.move}: ${x.why} → ${x.instead}`).join('\n')}` : '',
                    (B.motion.standard.questions ?? []).length ? `**Questions before a graphic**\n\n${B.motion.standard.questions.map((x: string) => `- ${x}`).join('\n')}` : '',
                  ].filter(Boolean).join('\n\n'),
                ),
              ], false)
            : null}
          {(B.motion?.notes ?? []).length ? sec('mnotes', 'Notes → rules', B.motion.notes.map((n: any, i: number) => T(d, `#${n.n} ${n.rule} (${n.scope}${n.count ? `, said ${n.count}×` : ''}${n.promoted ? ', promoted' : ''})`, { size: 'footnote', wrap: 'wrap', key: `mn:${i}` })), false) : null}
          {(B.book ?? []).length ? sec('book', `Brand book · ${B.book.length} sections`, B.book.map((s: any, i: number) => md(`bk:${i}`, `**${s.title}**\n\n${blocksMd(s.blocks)}`)), false) : null}
          {B.files
            ? sec('files', 'Files', [
                <Box key="files" flexDirection="column" gap="xs">
                  {(B.files.guidelines ?? []).length ? T(d, `Guidelines: ${B.files.guidelines.join(' · ')}`, { size: 'footnote', wrap: 'wrap' }) : null}
                  {(B.files.links ?? []).map((l: any, i: number) => T(d, `${l.url}${l.note ? ` · ${l.note}` : ''}`, { size: 'footnote', wrap: 'wrap', key: `fl:${i}` }))}
                  <Box flexDirection="row" gap="sm" flexWrap="wrap">
                    {B.files.guidelinesDir ? btn(d, 'fgd', 'Guidelines folder', () => void openOnMac($, String(B.files.guidelinesDir), true), 'quiet', true) : null}
                    {B.files.inspirationDir ? btn(d, 'fid', 'Inspiration folder', () => void openOnMac($, String(B.files.inspirationDir), true), 'quiet', true) : null}
                  </Box>
                </Box>,
              ], false)
            : null}
        </Box>
      )}
    </Box>
  )
}

function tastebook($: any, d: Draw) {
  const { Box, Input } = d.E
  const k = d.k
  const all = inspoItems(d.c)
  const items = inForm.fmtFilter ? all.filter(x => (x.lib?.format ?? x.format ?? 'short-form') === inForm.fmtFilter) : all
  const fmtLikes = FMTS.find(f => f[0] === inForm.fmt)?.[2] ?? []
  const [urlLab, noteLab] = FMT_COPY[inForm.fmt] ?? FMT_COPY['short-form']!
  const stateOf = (x: Inspo): [Tone, string] => {
    const L = x.lib
    if (L && L.status === 'ready') return ['done', 'Studied']
    if (L && L.status === 'failed') return ['bad', "Couldn't download"]
    if (L) return ['claude', L.status === 'downloading' ? 'Downloading…' : 'Studying…']
    return x.state === 'sent' ? ['claude', 'Sent to your Mac'] : ['you', 'Waiting for your Mac']
  }
  const companies = d.c.snap?.companies ?? []
  return (
    <Box flexDirection="column" gap="sm">
      <Box flexDirection="column" gap="xs" backgroundColor={k.card} borderStyle="round" borderColor={k.line} paddingX="md" paddingY="sm">
        {T(d, 'Add something you like', { weight: 'semibold' })}
        {choices(d, 'inf', 'Format', inForm.fmt, FMTS.map(f => [f[0], f[1]] as [string, string]), v => {
          inForm.fmt = v
          inForm.likes = new Set((FMT_COPY[v]?.[2] ?? '').split(','))
          void bumpJob($)
        })}
        {T(d, urlLab, { color: k.muted, size: 'caption' })}
        <Input key="inurl" placeholder="https://…" value={inForm.url} submitLabel="add" onInput={(v: string) => void (inForm.url = v)} onSubmit={(v: string) => void ((inForm.url = v), addInspo($, d.c))} />
        {T(d, 'Or a file on this Mac (paste or drag its path)', { color: k.muted, size: 'caption' })}
        <Input key="infile" placeholder="/Users/…/ad.png" value={inForm.file} submitLabel="add" onInput={(v: string) => void (inForm.file = v)} onSubmit={(v: string) => void ((inForm.file = v), addInspo($, d.c))} />
        {T(d, noteLab, { color: k.muted, size: 'caption' })}
        <Input key="innote" placeholder="" value={inForm.note} submitLabel="add" onInput={(v: string) => void (inForm.note = v)} onSubmit={(v: string) => void ((inForm.note = v), addInspo($, d.c))} />
        <Box flexDirection="row" gap="xs" flexWrap="wrap" alignItems="center">
          {T(d, 'I like', { color: k.muted, size: 'caption' })}
          {fmtLikes.map(lk => btn(d, `inl:${lk}`, `${inForm.likes.has(lk) ? '☑' : '☐'} ${LIKES.find(l => l[0] === lk)?.[1] ?? lk}`, () => {
            if (inForm.likes.has(lk)) inForm.likes.delete(lk)
            else inForm.likes.add(lk)
            void bumpJob($)
          }, 'quiet', true))}
        </Box>
        {companies.length ? choices(d, 'inc', 'For', inForm.company || (d.c.company !== 'all' ? d.c.company : ''), [['', 'Any company'], ...companies.map(c => [c, c] as [string, string])], v => void ((inForm.company = v), bumpJob($))) : null}
        <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
          {btn(d, 'inadd', inForm.busy ? 'Sending…' : 'Add to the tastebook', () => void addInspo($, d.c), 'primary')}
          {inForm.msg ? T(d, inForm.msg, { color: inForm.bad ? k.bad : k.accent, size: 'footnote', wrap: 'wrap' }) : null}
        </Box>
      </Box>
      {choices(d, 'inff', 'Show', inForm.fmtFilter, [['', `All · ${all.length}`], ...FMTS.map(f => [f[0], f[1]] as [string, string])], v => void ((inForm.fmtFilter = v), bumpJob($)))}
      {items.length ? null : empty(d, 'Nothing here yet.')}
      {items.map(x => {
        const L = x.lib
        const [tone, lab] = stateOf(x)
        const stats = L
          ? L.kind === 'image'
            ? [L.aspect ? `aspect ${L.aspect}` : null, L.size ? String(L.size) : null]
            : [L.duration ? fmtDur(+L.duration) : null, L.shots ? `${L.shots} shots` : null, L.avg_shot ? `${L.avg_shot}s a shot` : null, L.cuts_per_min ? `${L.cuts_per_min} cuts/min` : null]
          : []
        const sk = `insh:${x.id}`
        return (
          <Box key={`in:${x.id}`} flexDirection="column" gap="xs" backgroundColor={k.card} borderStyle="round" borderColor={k.line} paddingX="md" paddingY="sm">
            <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
              {T(d, String(L?.title ?? x.name ?? x.url ?? x.id), { weight: 'semibold', wrap: 'wrap' })}
              <Box flexGrow={1} />
              {pill(d, tone, lab)}
            </Box>
            {meta(d, [x.company || null, (FMTS.find(f => f[0] === (L?.format ?? x.format))?.[1]) ?? null, ...stats])}
            {(x.likes ?? []).length ? T(d, `Likes: ${(x.likes ?? []).map(lk => LIKES.find(l => l[0] === lk)?.[1] ?? lk).join(' · ')}`, { size: 'caption', color: k.muted }) : null}
            {x.note ? T(d, `“${x.note}”`, { size: 'footnote', wrap: 'wrap' }) : null}
            {L?.first_3s ? T(d, `First 3 s: ${L.first_3s}`, { size: 'caption', wrap: 'wrap', color: k.muted }) : null}
            {cardOpen.get(sk) && L?.sheet ? stillOf(d, `taste/${L.id}/sheet`, d.wide ? 520 : 280, 'Every shot') : null}
            <Box flexDirection="row" gap="sm" flexWrap="wrap">
              {L?.sheet ? btn(d, `insb:${x.id}`, cardOpen.get(sk) ? 'Hide the shots' : 'Show every shot', () => {
                cardOpen.set(sk, !cardOpen.get(sk))
                if (!gfxImg.has(`taste/${L.id}/sheet`)) void shrinkImg($, `taste/${L.id}/sheet`, String(L.sheet), 760).then(m => m && (gfxImg.set(`taste/${L.id}/sheet`, m), bumpJob($)))
                void bumpJob($)
              }, 'quiet', true) : null}
              {L?.notes ? btn(d, `inn:${x.id}`, 'Notes', () => void openOnMac($, String(L.notes)), 'quiet', true) : null}
              {L?.path ? btn(d, `inp:${x.id}`, 'Finder', () => void openOnMac($, String(L.path), true), 'quiet', true) : null}
              {x.url ? btn(d, `inu:${x.id}`, 'Open link', () => void openOnMac($, String(x.url)), 'quiet', true) : null}
              {btn(d, `inr:${x.id}`, 'Remove', () => void removeInspo($, x), 'quiet', true)}
            </Box>
          </Box>
        )
      })}
    </Box>
  )
}

function project($: any, d: Draw, p: Proj) {
  const { Box } = d.E
  const k = d.k
  const ts = tasksOf(d.c, p)
  const st = stepsOf(d.c, p)
  const work = claudeWork(d.c).filter(w => w.kind === 'steps' && w.p.key === p.key)
  const s = statusOf(d.c, p)
  const items = p.items.filter(i => i.stage !== 'skipped' || p.items.length < 3)
  const stp = (x: (typeof st)[number], i: number) => {
    const fg = x.state === 'done' ? k.done : x.state === 'you' ? k.you : x.state === 'claude' ? k.claude : k.muted
    const bg = x.state === 'done' ? k.doneSoft : x.state === 'you' ? k.youSoft : x.state === 'claude' ? k.claudeSoft : k.card
    const bd = x.state === 'you' ? k.you : x.state === 'claude' ? k.claude : x.state === 'done' ? bg : k.line
    return (
      <Box key={`stp${i}`} flexDirection="row" alignItems="center" gap="sm">
        {i ? T(d, '›', { color: k.rule, size: 'footnote' }) : null}
        <Box backgroundColor={bg} borderStyle="round" borderColor={bd} paddingX="sm" paddingY={0}>
          {T(d, `${x.label}${x.note ? ` ${x.note}` : ''}`, { color: fg, size: 'footnote', weight: x.state === 'you' || x.state === 'claude' ? 'semibold' : 'regular' })}
        </Box>
      </Box>
    )
  }
  return (
    <Box flexDirection="column" gap="sm">
      <Box flexDirection="row">{btn(d, 'back', '← Back', () => void setView($, v => ({ ...v, project: null })), 'quiet', true)}</Box>
      <Box flexDirection="row" justifyContent="space-between" alignItems="flex-start" flexWrap="wrap" gap="sm">
        <Box flexDirection="column" flexShrink={1} gap={0}>
          {T(d, shortTitle(p.title), { size: 'title', weight: 'medium' })}
          <Box flexDirection="row" columnGap="xs" flexWrap="wrap" alignItems="center" marginTop="sm">
            {coChip(d, p.company)}
            {pill(d, s.tone, s.text)}
          </Box>
          {p.path ? T(d, p.path, { color: k.muted, size: 'caption', mono: true, wrap: 'truncate-middle' }) : null}
        </Box>
        <Box flexDirection="row" gap="sm">
          {p.path ? btn(d, 'pfin', 'Finder', () => void openOnMac($, p.path, true), 'quiet', true) : null}
        </Box>
      </Box>
      {st.length ? (
        <Box flexDirection="row" flexWrap="wrap" columnGap="xs" rowGap="xs" alignItems="center">
          {st.map(stp)}
        </Box>
      ) : null}
      {ts.length || work.length
        ? section(d, 'Now', [
            list(d, [
              ...ts.map(t => {
                const sent = sentOf(d.c, t)
                return sent ? row(d, `pt:${t.id}`, t.items[0] ?? null, t.title, [`${sent.what} ${whenStr(sent.at)}`], [pill(d, 'claude', 'With Claude')]) : taskRow($, d, t)
              }),
              ...work.map((w, i) => workRow($, d, w, i)),
            ]),
          ])
        : null}
      {section(d, p.kind === 'episode' ? 'Episode and clips' : p.kind === 'batch' ? 'Clips' : 'Video', [
        list(
          d,
          items.map(it => {
            const tone: Tone = it.who === 'you' ? 'you' : it.who === 'claude' ? 'claude' : 'done'
            const f = it.video ?? it.raw
            return row(d, `it:${it.id}`, it, itemName(it), [fmtDur(it.dur), it.review?.v ? `v${it.review.v}` : null], [
              pill(d, tone, it.label),
              f ? btn(d, `ip:${it.id}`, '▶ Play', () => void playItem($, it, String(f)), 'quiet', true) : null,
              it.path && /\/shorts\/|\/Reels?\//i.test(it.path) && it.kind !== 'episode' ? btn(d, `ie:${it.id}`, 'Edit', () => void setView($, v => ({ ...v, edit: it.path })), 'quiet', true) : null,
            ])
          }),
        ),
      ])}
    </Box>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// The job screens: the player, pick clips, check graphics, watch and approve
// ---------------------------------------------------------------------------------------------------------------

/** Two or three pills of which one is his call (Make / Skip, OK / Veto): the chosen one filled. */
function segBtns(d: Draw, key: string, opts: [string, string][], cur: string | null, onPick: (v: string) => void) {
  const { Box, Button, Text } = d.E
  const k = d.k
  return (
    <Box flexDirection="row" gap="xs" flexShrink={0}>
      {opts.map(([v, label]) => {
        const on = cur === v
        const bad = v === 'skip' || v === 'veto' || v === 'pass'
        return (
          <Box key={`${key}:${v}~pill`} backgroundColor={on ? (bad ? k.badSoft : k.ink) : k.card} borderStyle="round" borderColor={on ? (bad ? k.bad : k.ink) : k.line} paddingX="sm" paddingY={0} hover={{ borderColor: k.ink }}>
            <Button key={`${key}:${v}`} plain label={label} onPress={() => onPick(v)}>
              <Text color={on ? (bad ? k.bad : k.bg) : k.ink} weight="medium" size="footnote">{on ? `✓ ${label}` : label}</Text>
            </Button>
          </Box>
        )
      })}
    </Box>
  )
}

/** The player where the video is: a Play button, or (while it plays) the frame, the controls and the time. */
function playerView($: any, d: Draw, req: PlayReq | null, startLabel: string, missing = "This video isn't on this Mac") {
  if (!req) return T(d, missing, { color: d.k.muted, size: 'footnote' })
  const { Box, Svg } = d.E
  const k = d.k
  const p = d.play
  if (p.key !== req.key || p.state === 'idle') return btn(d, `pl:${req.key}`, startLabel, () => void playStart($, req), 'secondary', true)
  const r = pReq && pReq.key === req.key ? pReq : req // the running one knows its length (ffprobe)
  const W = r.wide ? 384 : 216
  const H = r.wide ? 216 : 384
  const img = pFrame && d.svg ? `<image href="data:image/jpeg;base64,${pFrame}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" clip-path="url(#pc)"/>` : ''
  if (img) d.budget.left -= pFrame.length
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><clipPath id="pc"><rect width="${W}" height="${H}" rx="10"/></clipPath></defs><rect width="${W}" height="${H}" rx="10" fill="#10120f"/>${img}</svg>`
  const { pos, total } = playPos(r, p)
  const going = p.state === 'playing' || p.state === 'loading'
  const long = total > 120
  const say = p.state === 'loading' ? 'Starting…' : p.state === 'error' ? p.err ?? "Couldn't play it" : `${fmtT(pos)} / ${fmtT(total)}`
  return (
    <Box key={`pv:${r.key}`} flexDirection="column" gap="xs">
      {d.svg && !r.audioOnly ? <Svg source={source} alt={`${r.label} at ${fmtT(pos)}`} width={W} height={H} /> : null}
      {d.img && !r.audioOnly && pTerm.file ? tpic(d, pTerm.file, r.wide ? 576 : 243, r.wide ? 324 : 432, `${r.label} at ${fmtT(pos)}`, 'vid', pTerm.gen) : null}
      {d.img && !r.audioOnly && !pTerm.file ? T(d, p.state === 'error' ? '' : 'The picture starts in a moment…', { color: k.muted, size: 'footnote' }) : null}
      <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
        {going
          ? btn(d, 'pl:pause', 'Pause', () => void playPause($), 'secondary', true)
          : btn(d, 'pl:play', p.state === 'ended' ? 'Play again' : 'Play', () => void (p.state === 'ended' || p.state === 'error' ? playStart($, r) : playSeek($, 0)), 'secondary', true)}
        {long ? btn(d, 'pl:b60', '−1m', () => void playSeek($, -60), 'quiet', true) : null}
        {btn(d, 'pl:b10', '−10s', () => void playSeek($, -10), 'quiet', true)}
        {btn(d, 'pl:f10', '+10s', () => void playSeek($, 10), 'quiet', true)}
        {long ? btn(d, 'pl:f60', '+1m', () => void playSeek($, 60), 'quiet', true) : null}
        {btn(d, 'pl:stop', 'Close', () => void playStop($), 'quiet', true)}
        {T(d, say, { color: p.state === 'error' ? k.bad : k.muted, size: 'footnote', mono: true, tabular: true })}
      </Box>
      {total > 0 && p.state !== 'error' ? scrub($, d, r, pos, total) : null}
    </Box>
  )
}

/** The scrub bar: 30 steps, each a button that jumps there; played ones in the accent. */
function scrub($: any, d: Draw, r: PlayReq, pos: number, total: number) {
  const { Box, Button, Text } = d.E
  const N = 30
  const at = Math.min(N - 1, Math.floor((pos / total) * N))
  return (
    <Box key={`sb:${r.key}`} flexDirection="row" gap={0}>
      {Array.from({ length: N }, (_, i) => (
        <Box key={`sb:${i}~b`}>
          <Button key={`sb:${i}`} plain label={`Jump to ${fmtT((i / N) * total)}`} onPress={() => void playJump($, r, (i / N) * total)}>
            <Text color={i < at ? d.k.accent : i === at ? d.k.ink : d.k.line} hover={{ color: d.k.ink }}>{i === at ? '┃' : '━'}</Text>
          </Button>
        </Box>
      ))}
    </Box>
  )
}

const leaveJob = async ($: any) => {
  await playStop($)
  await setView($, v => ({ ...v, job: null }))
}

function jobHead($: any, d: Draw, t: Task, title: string, sub: string) {
  const { Box } = d.E
  return (
    <Box flexDirection="column" gap="sm">
      <Box flexDirection="row">{btn(d, 'jback', '← Back', () => void leaveJob($), 'quiet', true)}</Box>
      <Box flexDirection="row" justifyContent="space-between" alignItems="flex-start" flexWrap="wrap" gap="sm">
        <Box flexDirection="column" flexShrink={1} gap={0}>
          {T(d, title, { size: 'title', weight: 'medium' })}
          <Box flexDirection="row" columnGap="xs" flexWrap="wrap" alignItems="center" marginTop="sm">
            {coChip(d, t.p.company)}
            {T(d, `${shortTitle(t.p.title)}${sub ? ` · ${sub}` : ''}`, { color: d.k.muted, size: 'footnote' })}
          </Box>
        </Box>
        <Box flexDirection="row" gap="sm" alignItems="center">
          {btn(d, 'jask', 'Ask Claude', () => void askAbout($, t), 'quiet', true)}
        </Box>
      </Box>
    </Box>
  )
}

/** Where the job stands, and the one button that hands his calls to Claude. */
function sendBar(d: Draw, key: string, summary: string, label: string, onPress: () => void, sent: Sent | null) {
  const { Box } = d.E
  return (
    <Box flexDirection="row" alignItems="center" gap="md" backgroundColor={d.k.panel2} borderStyle="round" borderColor={d.k.line} paddingX="md" paddingY="sm" flexWrap="wrap">
      <Box flexGrow={1} flexShrink={1} minWidth={0}>
        {T(d, summary, { wrap: 'wrap' })}
      </Box>
      {sent ? pill(d, 'claude', `Sent ${whenStr(sent.at)}`) : null}
      {btn(d, key, label, onPress, 'primary')}
    </Box>
  )
}

function candCard($: any, d: Draw, slug: string, PK: any, c: any, doc: any, parts: { file: string; t0: number; dur: number }[]) {
  const { Box, Button, Text } = d.E
  const k = d.k
  const key = candKey(slug, c)
  const st: string | null = doc[`c${c.n}`]?.state ?? null
  const { sel, hk } = selOf(slug, PK, c, doc)
  const len = Math.round(c.lines.filter((l: any) => sel.has(l.a)).reduce((s: number, l: any) => s + (l.dur || 0), 0))
  const done = !st && DONE.has(c.state)
  const expanded = cardOpen.get(key) ?? !done // open, unless it was decided on an earlier round
  const spk = (l: any) => String((PK.speakers ?? {})[l.spk] ?? l.spk ?? '').split(' ')[0]
  const resave = () => (st ? setPick($, slug, PK, c, st) : bumpJob($)) // a decided clip keeps its sentences and hooks saved
  const was = ({ final: 'Shipped', made: 'Made already', picked: 'Picked before', skipped: 'Skipped before' } as Record<string, string>)[c.state] ?? c.state
  return (
    <Box key={`cand:${key}`} flexDirection="column" gap="xs" backgroundColor={k.card} borderStyle="round" borderColor={st === 'make' ? k.accent : k.line} paddingX="md" paddingY="sm">
      <Box flexDirection="row" gap="sm" alignItems="center">
        {T(d, pad2(c.n), { color: k.muted, mono: true, size: 'footnote' })}
        <Box flexGrow={1} flexShrink={1} minWidth={0}>
          {T(d, c.title, { weight: 'semibold', wrap: 'wrap' })}
        </Box>
        {done ? pill(d, 'idle', was) : null}
        {T(d, `~${len}s`, { color: k.muted, size: 'footnote', mono: true })}
        {segBtns(d, `mk:${key}`, [['make', 'Make'], ['skip', 'Skip']], st, v => void setPick($, slug, PK, c, st === v ? null : v))}
      </Box>
      {c.why ? T(d, c.why, { color: k.muted, size: 'footnote', wrap: 'wrap' }) : null}
      {c.hooks?.length ? (
        <Box flexDirection="column" gap={0}>
          {T(d, 'HOOKS TO MAKE, ONE VERSION EACH', { color: k.muted, size: 'caption', weight: 'semibold' })}
          {c.hooks.map((hook: string, i: number) => {
            const on = hk.has(hook)
            return (
              <Box key={`hk:${key}:${i}~b`}>
                <Button
                  key={`hk:${key}:${i}`}
                  plain
                  label={hook}
                  onPress={() => {
                    if (on) hk.delete(hook)
                    else hk.add(hook)
                    void resave()
                  }}
                >
                  <Text color={on ? k.ink : k.muted} hover={{ color: k.ink }}>{`${on ? '☑' : '☐'} ${hook}`}</Text>
                </Button>
              </Box>
            )
          })}
        </Box>
      ) : null}
      <Box flexDirection="row" gap="sm" alignItems="flex-start" flexWrap="wrap">
        {playerView($, d, clipReq(slug, c, sel, parts), '▶ Play clip', "The full episode isn't on this Mac")}
        {btn(d, `exp:${key}`, expanded ? 'Hide sentences' : `Sentences · ${c.lines.length}`, () => {
          cardOpen.set(key, !expanded)
          void bumpJob($)
        }, 'quiet', true)}
        {btn(d, `cn:${key}`, cardOpen.get(`note:${key}`) ? 'Hide note' : 'Note', () => {
          cardOpen.set(`note:${key}`, !cardOpen.get(`note:${key}`))
          void bumpJob($)
        }, 'quiet', true)}
      </Box>
      {cardOpen.get(`note:${key}`) ? noteBox($, d, `pk:${key}`, `${slug}/pick c${c.n}`, `A note on clip ${pad2(c.n)} (Enter saves it)`) : null}
      {expanded ? (
        <Box flexDirection="column" gap={0}>
          {c.lines.map((l: any) => {
            const on = sel.has(l.a)
            return (
              <Box key={`ln:${key}:${l.a}`} flexDirection="row" gap="sm" alignItems="flex-start">
                <Box width={9} flexShrink={0}>
                  {l.et != null
                    ? btn(d, `lp:${key}:${l.a}`, `▶ ${fmtT(l.et)}`, () => {
                        const r = clipReq(slug, c, sel, parts, l)
                        if (r) void playStart($, r)
                      }, 'quiet', true)
                    : T(d, 'cut', { color: k.muted, size: 'footnote' })}
                </Box>
                <Box key={`lt:${key}:${l.a}~b`} flexGrow={1} flexShrink={1} minWidth={0}>
                  <Button
                    key={`lt:${key}:${l.a}`}
                    plain
                    label={on ? 'Take this sentence out of the clip' : 'Put this sentence in the clip'}
                    onPress={() => {
                      if (on) sel.delete(l.a)
                      else sel.add(l.a)
                      void resave()
                    }}
                  >
                    <Text color={on ? k.ink : k.muted} strikethrough={!on} hover={{ color: k.ink }} wrap="wrap">
                      <Text weight="semibold">{`${spk(l)} `}</Text>
                      {`${l.text}${l.et == null ? ' (cut from the episode)' : ''}`}
                    </Text>
                  </Button>
                </Box>
              </Box>
            )
          })}
        </Box>
      ) : null}
    </Box>
  )
}

function pickJob($: any, d: Draw, t: Task, J: Job) {
  const { Box } = d.E
  const slug = t.slug!
  const PK = J.pkg?.picker
  if (!PK?.cands?.length) {
    return (
      <Box flexDirection="column" gap="sm">
        {jobHead($, d, t, 'Pick clips', '')}
        {empty(d, "No clip candidates in this package yet: Claude hasn't made them.")}
      </Box>
    )
  }
  const doc = J.docs.picker ?? {}
  const stOf = (c: any) => doc[`c${c.n}`]?.state ?? null
  const cands: any[] = PK.cands
  const live = cands.filter(c => stOf(c) || !DONE.has(c.state))
  const before = cands.filter(c => !stOf(c) && DONE.has(c.state))
  const mk = cands.filter(c => stOf(c) === 'make').length
  const sk = cands.filter(c => stOf(c) === 'skip').length
  const open = cands.filter(c => !stOf(c) && !DONE.has(c.state)).length
  const parts = epParts(J.pkg, PK, slug)
  const showBefore = cardOpen.get(`${slug}:before`) ?? false
  return (
    <Box flexDirection="column" gap="sm">
      {jobHead($, d, t, 'Pick clips', PK.episode ? String(PK.episode) : '')}
      {sendBar(d, 'sendPicks', `${mk} to make · ${sk} skipped · ${open} undecided`, 'Send picks to Claude', () => void sendPicks($, t), sentOf(d.c, t))}
      {live.length ? live.map(c => candCard($, d, slug, PK, c, doc, parts)) : empty(d, 'Every candidate here is decided. Show the ones from before to change one.')}
      {before.length
        ? section(
            d,
            `Made, shipped or skipped before · ${before.length}`,
            showBefore ? before.map(c => candCard($, d, slug, PK, c, doc, parts)) : [],
            btn(d, `fold:${slug}`, showBefore ? 'Hide' : 'Show', () => {
              cardOpen.set(`${slug}:before`, !showBefore)
              void bumpJob($)
            }, 'quiet', true),
          )
        : null}
    </Box>
  )
}

/** The item's latest render on this Mac (review/<slug>/<file>), for "play this moment". */
function itemFile(it: any, slug: string) {
  const V = it?.versions?.[it.versions.length - 1]
  return V?.file ? { file: `${ROOT}/review/${slug}/${V.file}`, wide: !!V.wide } : null
}

function gCard($: any, d: Draw, slug: string, it: any, g: any, i: number, doc: any) {
  const { Box, Button, Input, Svg, Text } = d.E
  const k = d.k
  const key = gKey(it, g)
  const nk = `${slug}/${key}`
  const st = gState(doc, it, g)
  const x = doc[key]
  const noteVal = notes.get(nk) ?? (x && x.hash === g.hash ? x.note ?? '' : '')
  const idea = isIdea(g)
  const dirs = !idea && !!g.variants?.length
  const chosen = st === 'pick' ? x?.choice : null
  const img = (L: string, W: number) => {
    const m = gfxImg.get(`${slug}/${it.id}/${g.id}/${g.hash ?? ''}/${L}`)
    if (!d.svg) return m ? tpic(d, m.png, W, Math.round((W * m.h) / m.w), `${g.name ?? g.id}${L ? `, direction ${L}` : ''}`) : null
    const H = m ? Math.round((W * m.h) / m.w) : Math.round((W * 16) / 9)
    const use = !!m && m.b64.length < 120000 && d.budget.left > m.b64.length + 500
    if (use) d.budget.left -= m!.b64.length + 500
    const pic = use ? `<image href="data:image/jpeg;base64,${m!.b64}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" clip-path="url(#gc)"/>` : ''
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><clipPath id="gc"><rect width="${W}" height="${H}" rx="10"/></clipPath></defs><rect width="${W}" height="${H}" rx="10" fill="${k.paper2}"/>${pic}</svg>`
    return <Svg source={source} alt={`${g.name ?? g.id}${L ? `, direction ${L}` : ''}`} width={W} height={H} />
  }
  const head = idea ? g.name || `Idea ${g.id}` : `${i + 1}. ${g.name}${dirs ? ': pick a direction' : ''}`
  const when = idea ? `${g.at ? `@${g.at} · ` : ''}${g.source || 'video'}` : `${fmtT(g.t0)}–${fmtT(g.t1)}${g.layer === 'behind' ? ' · behind' : ''}${g.full ? ' · full screen' : ''}`
  const stText =
    st === 'changed' ? (idea ? 'Pitched again since your last call' : dirs ? 'New directions since your last call' : 'Redrawn since your last call')
    : st === 'ok' ? "OK'd"
    : st === 'veto' ? 'Vetoed: gets redrawn'
    : st === 'approve' ? 'Approved: three stills come next'
    : st === 'pass' ? (idea ? 'Passed' : 'Passed on all three: new ones come back')
    : st === 'pick' ? `Picked ${chosen}: only this one gets animated`
    : ''
  const tone: Tone = st === 'changed' ? 'you' : st && NO.includes(st) ? 'bad' : 'done'
  const src = itemFile(it, slug)
  const moment: PlayReq | null = !idea && src && g.t0 != null ? { key: `gfx:${nk}`, label: String(g.name ?? g.id), wide: src.wide, segs: [{ file: src.file, from: Math.max(0, +g.t0 - 1.5), to: +(g.t1 ?? +g.t0 + 5) + 1.5 }] } : null
  const why: { q: string; a: string }[] | null = Array.isArray(g.why) ? g.why : null
  const showWhy = cardOpen.get(`why:${nk}`) ?? false
  const choices: [string, string][] = idea ? [['approve', 'Approve'], ['pass', 'Pass']] : dirs ? [['pass', 'Pass on all three']] : [['ok', 'OK'], ['veto', 'Veto']]
  return (
    <Box key={`g:${nk}`} flexDirection="column" gap="xs" backgroundColor={k.card} borderStyle="round" borderColor={st && YES.includes(st) ? k.accent : st && NO.includes(st) ? k.bad : k.line} paddingX="md" paddingY="sm">
      <Box flexDirection="row" gap="md" alignItems="flex-start">
        {!idea && !dirs ? img('', 150) : null}
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} gap="xs">
          {T(d, head, { weight: 'semibold', wrap: 'wrap' })}
          {T(d, when, { color: k.muted, size: 'footnote', mono: true })}
          <Box flexDirection="row" gap="xs" flexWrap="wrap">
            {g.gate ? pill(d, 'done', 'Motion gate: pass') : null}
            {g.lib ? pill(d, 'idle', `From library ${g.lib}`) : null}
            {stText ? pill(d, tone, stText) : null}
          </Box>
          {g.line ? T(d, `“${g.line}”`, { color: k.muted, wrap: 'wrap' }) : null}
          {idea && g.idea ? T(d, String(g.idea), { wrap: 'wrap' }) : null}
          {g.desc ? T(d, String(g.desc), { wrap: 'wrap' }) : null}
          {g.said ? T(d, `“${g.said}”`, { color: k.muted, size: 'footnote', wrap: 'wrap' }) : null}
          {idea && typeof g.why === 'string' ? T(d, `Why nothing we have works: ${g.why}`, { color: k.muted, size: 'footnote', wrap: 'wrap' }) : null}
          {idea && g.checked ? T(d, `Checked against the library: ${g.checked}`, { color: k.muted, size: 'footnote', wrap: 'wrap' }) : null}
          {why?.length
            ? btn(d, `why:${nk}`, showWhy ? 'Hide why' : `Why it deserves to exist · ${why.length}`, () => {
                cardOpen.set(`why:${nk}`, !showWhy)
                void bumpJob($)
              }, 'quiet', true)
            : null}
          {showWhy && why ? why.map((w, j) => <Box key={`w:${nk}:${j}`}>{T(d, `${w.q} ${w.a}`, { size: 'footnote', wrap: 'wrap' })}</Box>) : null}
        </Box>
      </Box>
      {dirs ? (
        <Box flexDirection="row" gap="sm" flexWrap="wrap">
          {g.variants.map((v: any) => (
            <Box key={`v:${nk}:${v.L}`} flexDirection="column" gap="xs" borderStyle="round" borderColor={chosen === v.L ? k.accent : k.line} paddingX="sm" paddingY="sm">
              {img(String(v.L), 140)}
              <Box key={`vp:${nk}:${v.L}~b`}>
                <Button key={`vp:${nk}:${v.L}`} plain label={`Direction ${v.L}`} onPress={() => void saveG($, slug, it, g, 'pick', String(v.L))}>
                  <Text color={chosen === v.L ? k.accent : k.ink} hover={{ color: k.accent }} weight="semibold">{`${chosen === v.L ? '✓ ' : ''}Direction ${v.L}`}</Text>
                </Button>
              </Box>
              {v.label ? T(d, String(v.label), { color: k.muted, size: 'footnote', wrap: 'wrap' }) : null}
            </Box>
          ))}
        </Box>
      ) : null}
      <Input
        key={`gn:${nk}`}
        placeholder={idea ? 'A note (say why if you pass)' : dirs ? "What's off (needed to pass on all three)" : 'What to change (needed for a veto)'}
        value={noteVal}
        submitLabel="save note"
        onInput={(v: string) => void notes.set(nk, v)}
        onSubmit={(v: string) => {
          notes.set(nk, v)
          if (st && st !== 'changed') void saveG($, slug, it, g, st, x?.choice)
        }}
      />
      <Box flexDirection="row" gap="sm" alignItems="flex-start" flexWrap="wrap">
        {segBtns(d, `gs:${nk}`, choices, st, v => void saveG($, slug, it, g, v))}
        {moment ? playerView($, d, moment, '▶ Play this moment') : null}
      </Box>
    </Box>
  )
}

function gfxJob($: any, d: Draw, t: Task, J: Job) {
  const { Box } = d.E
  const slug = t.slug!
  const its = gItems(J.pkg)
  if (!its.length) {
    return (
      <Box flexDirection="column" gap="sm">
        {jobHead($, d, t, t.title, '')}
        {empty(d, "No graphics in this package yet: Claude hasn't proposed any.")}
      </Box>
    )
  }
  const doc = J.docs.motion ?? {}
  let n = 0
  let ok = 0
  let no = 0
  for (const it of its)
    for (const g of it.graphics) {
      const s = gState(doc, it, g) ?? ''
      n++
      if (YES.includes(s)) ok++
      else if (NO.includes(s)) no++
    }
  return (
    <Box flexDirection="column" gap="sm">
      {jobHead($, d, t, 'Check graphics', String(J.pkg.title ?? ''))}
      {sendBar(d, 'sendGfx', `${ok} OK · ${no} vetoed or passed · ${n - ok - no} to decide`, 'Send calls to Claude', () => void sendGfx($, t), sentOf(d.c, t))}
      {its.map((it: any) => (
        <Box key={`gi:${it.id}`} flexDirection="column">
          {section(d, String(it.label || it.title || it.id), it.graphics.map((g: any, i: number) => gCard($, d, slug, it, g, i, doc)))}
        </Box>
      ))}
    </Box>
  )
}

/** A version of a package item, as the player plays it: its file, or its parts end to end. */
function verReq(slug: string, it: any, V: any, label: string): PlayReq | null {
  if (!V) return null
  const segs: Seg[] = V.parts?.length
    ? V.parts.filter((p: any) => p.file).map((p: any) => ({ file: `${ROOT}/review/${slug}/${p.file}`, from: 0, to: +p.dur || 0 }))
    : V.file
      ? [{ file: `${ROOT}/review/${slug}/${V.file}`, from: 0, to: +V.duration || 0 }]
      : []
  return segs.length ? { key: `watch:${slug}:${it.id}:v${V.v}`, label, wide: !!V.wide, segs } : null
}
/** Which version of an item the watch screen shows (`<slug>/<item>` -> v); absent, the latest. */
const verPick = new Map<string, number>()

/** Ship or skip one hook version (rev/<slug>~hooks: {<item>: {v, skip: ['B'], at}}, what the skill reads). */
async function setHook($: any, slug: string, item: string, v: number, hook: string, ship: boolean) {
  const doc = { ...((jobs.get(slug)?.docs.hooks ?? (await readJson($, `${DB}/rev/${slug}~hooks.json`))) ?? {}) }
  const skip = new Set<string>(doc[item]?.v === v ? doc[item].skip ?? [] : [])
  if (ship) skip.delete(hook)
  else skip.add(hook)
  doc[item] = { v, skip: [...skip].sort(), at: new Date().toISOString() }
  await revSet($, slug, 'hooks', doc)
  $.ui.toast(ship ? `Hook ${hook} ships` : `Hook ${hook} skipped`)
}

function cutJob($: any, d: Draw, t: Task) {
  const { Box } = d.E
  const n = t.items.length
  const ok = t.items.filter(i => approvalOf(d.c, t.slug, i)).length
  const J = t.slug ? jobs.get(t.slug) : undefined
  if (!J && t.slug) void loadJob($, t.slug)
  return (
    <Box flexDirection="column" gap="sm">
      {jobHead($, d, t, n === 1 ? 'Watch and approve' : `Watch and approve ${n} videos`, n > 1 ? `${ok} of ${n} approved` : '')}
      {t.items.map(it => watchItem($, d, t, it, J))}
    </Box>
  )
}

/** One video to watch: its versions, the player, the hook versions, the shots (or chapters), a note at the playhead. */
function watchItem($: any, d: Draw, t: Task, it: DashItem, J: Job | undefined) {
  const { Box } = d.E
  const k = d.k
  const slug = t.slug ?? ''
  const a = approvalOf(d.c, t.slug, it)
  const r = it.review
  const P = r && J?.pkg ? (J.pkg.items ?? []).find((x: any) => x.id === r.item) : null
  const vers: any[] = P?.versions ?? []
  const latest = vers[vers.length - 1]
  const vk = `${slug}/${r?.item}`
  const V = vers.find(x => x.v === (verPick.get(vk) ?? latest?.v)) ?? latest
  const old = !!V && !!latest && V.v !== latest.v
  const fallback: PlayReq | null = it.video
    ? { key: `watch:${it.id}`, label: itemName(it), wide: it.w && it.h ? it.w > it.h : it.kind === 'longform', segs: [{ file: String(it.video), from: 0, to: it.dur ?? 0 }] }
    : null
  const req = (V && verReq(slug, P, V, itemName(it))) || fallback
  const vNum = V?.v ?? r?.v
  const playing = !!req && d.play.key === req.key && d.play.state !== 'idle'
  const where = () => (r ? `${slug}/${r.item} v${vNum}` : slug)
  const hooks: any[] = V?.hooks ?? []
  const hdoc = J?.docs.hooks?.[r?.item ?? ''] ?? null
  const skipped = new Set<string>(hdoc && hdoc.v === vNum ? hdoc.skip ?? [] : [])
  const shots: any[] = V?.shots ?? []
  const chapters: any[] = (P?.id === 'ep' && J?.pkg?.yt?.chapters) || []
  const showShots = cardOpen.get(`shots:${vk}`) ?? false
  return (
    <Box key={`wa:${it.id}`} flexDirection="column" gap="sm" backgroundColor={k.card} borderStyle="round" borderColor={a ? k.accent : k.line} paddingX="md" paddingY="sm">
      <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} gap={0}>
          {T(d, itemName(it), { weight: 'semibold', wrap: 'wrap' })}
          {meta(d, [V?.label ? String(V.label) : vNum ? `v${vNum}` : null, V?.duration ? fmtDur(+V.duration) : fmtDur(it.dur), V ? null : it.label])}
        </Box>
        {P?.project && P.id !== 'ep' ? btn(d, `edit:${it.id}`, 'Edit this clip', () => void (async () => {
          await playStop($)
          await setView($, v => ({ ...v, edit: String(P.project) }))
        })(), 'secondary', true) : null}
        {a ? pill(d, 'done', `Approved ${whenStr(parseAt(a.at))}`) : old ? pill(d, 'claude', `Approve is for v${latest.v}`) : btn(d, `ap:${it.id}`, 'Approve', () => void approveItem($, t, it), 'primary')}
      </Box>
      {vers.length > 1 ? (
        <Box flexDirection="row" gap="xs" alignItems="center" flexWrap="wrap">
          {T(d, 'Version', { color: k.muted, size: 'caption', mono: true })}
          {vers.map(x =>
            btn(d, `ver:${it.id}:${x.v}`, `v${x.v}${x === latest ? ' · latest' : ''}`, () => {
              verPick.set(vk, x.v)
              void playStop($)
            }, x.v === V?.v ? 'secondary' : 'quiet', true),
          )}
        </Box>
      ) : null}
      {playerView($, d, req, '▶ Watch')}
      {hooks.length > 1 ? (
        <Box flexDirection="column" gap="xs">
          {T(d, 'HOOK VERSIONS · untick one to skip it', { color: k.muted, size: 'caption', mono: true })}
          {hooks.map(hk => {
            const ship = !skipped.has(hk.hook)
            const hreq: PlayReq | null = hk.file ? { key: `hook:${slug}:${r?.item}:${vNum}:${hk.hook}`, label: `Hook ${hk.hook}`, wide: !!V?.wide, segs: [{ file: `${ROOT}/review/${slug}/${hk.file}`, from: 0, to: 0 }] } : null
            const nk = `hk:${it.id}:${hk.hook}`
            return (
              <Box key={`hk:${it.id}:${hk.hook}`} flexDirection="column" gap="xs" paddingX="sm" paddingY="xs" borderStyle="round" borderColor={ship ? k.line : k.rule}>
                <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
                  {T(d, `Hook ${hk.hook}`, { weight: 'semibold', size: 'footnote', color: ship ? k.ink : k.muted })}
                  {T(d, String(hk.text ?? ''), { size: 'footnote', wrap: 'wrap', color: ship ? k.ink : k.muted, strike: !ship })}
                  <Box flexGrow={1} />
                  {btn(d, `hks:${it.id}:${hk.hook}`, ship ? '☑ Ship this hook' : '☐ Skipped', () => void setHook($, slug, r!.item, vNum!, hk.hook, !ship), 'quiet', true)}
                  {btn(d, `hkn:${it.id}:${hk.hook}`, cardOpen.get(nk) ? 'Hide note' : 'Note', () => {
                    cardOpen.set(nk, !cardOpen.get(nk))
                    void bumpJob($)
                  }, 'quiet', true)}
                </Box>
                {playerView($, d, hreq, `▶ Play hook ${hk.hook}`, "This hook's video isn't on this Mac")}
                {cardOpen.get(nk) ? noteBox($, d, nk, `${where()} hook ${hk.hook}`, `A note on hook ${hk.hook} (Enter saves it)`) : null}
              </Box>
            )
          })}
        </Box>
      ) : null}
      {chapters.length ? (
        <Box flexDirection="column" gap={0}>
          {T(d, `CHAPTERS · ${chapters.length}`, { color: k.muted, size: 'caption', mono: true })}
          {chapters.map((ch: any, i: number) => {
            const on = playing && d.play.t >= +ch.t && (i === chapters.length - 1 || d.play.t < +chapters[i + 1].t)
            return (
              <Box key={`ch:${it.id}:${i}`} flexDirection="row" gap="sm" alignItems="center" backgroundColor={on ? k.tint : undefined} paddingX="xs">
                {btn(d, `ch:${it.id}:${i}`, String(ch.stamp ?? fmtT(+ch.t)), () => void (req && playJump($, req, +ch.t)), 'quiet', true)}
                {T(d, String(ch.title ?? ''), { size: 'footnote', wrap: 'wrap' })}
              </Box>
            )
          })}
        </Box>
      ) : null}
      {shots.length
        ? section(
            d,
            `${P?.id === 'ep' ? 'Parts' : 'Shots'} · ${shots.length}`,
            showShots
              ? shots.map(sh => {
                  const on = playing && d.play.t >= +sh.t0 && d.play.t < +sh.t1
                  const nk = `sh:${it.id}:${sh.n}`
                  return (
                    <Box key={`sh:${it.id}:${sh.n}`} flexDirection="column" gap="xs" paddingX="sm" paddingY="xs" backgroundColor={on ? k.tint : undefined}>
                      <Box flexDirection="row" gap="sm" alignItems="flex-start">
                        {stillOf(d, `${slug}/${P?.id}/v${V?.v}/s${sh.n}`, V?.wide ? 96 : 54, `Shot ${sh.n}`)}
                        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} gap={0}>
                          {T(d, `${sh.n}. ${sh.shot ?? ''}`, { weight: 'semibold', size: 'footnote', wrap: 'wrap' })}
                          {meta(d, [`${fmtT(+sh.t0)}–${fmtT(+sh.t1)}`, sh.in ? `in: ${sh.in}` : null])}
                          {sh.line ? T(d, `“${sh.line}”`, { size: 'footnote', color: k.muted, wrap: 'wrap' }) : null}
                          {(sh.overlays ?? []).map((o: string, i: number) => T(d, `▸ ${o}`, { size: 'caption', color: k.muted, wrap: 'wrap', key: `ov:${it.id}:${sh.n}:${i}` }))}
                        </Box>
                        <Box flexDirection="column" gap="xs">
                          {btn(d, `shp:${it.id}:${sh.n}`, '▶ From here', () => void (req && playJump($, req, +sh.t0)), 'quiet', true)}
                          {btn(d, `shn:${it.id}:${sh.n}`, cardOpen.get(nk) ? 'Hide note' : 'Note', () => {
                            cardOpen.set(nk, !cardOpen.get(nk))
                            void bumpJob($)
                          }, 'quiet', true)}
                        </Box>
                      </Box>
                      {cardOpen.get(nk) ? noteBox($, d, nk, `${where()} shot ${sh.n}`, `A note on shot ${sh.n} (Enter saves it)`) : null}
                    </Box>
                  )
                })
              : [],
            btn(d, `shots:${it.id}`, showShots ? 'Hide' : 'Show', () => {
              cardOpen.set(`shots:${vk}`, !showShots)
              void bumpJob($)
            }, 'quiet', true),
          )
        : null}
      {P?.id === 'ep' && P.project && !old
        ? section(d, 'Transcript', cardOpen.get(`tx:${vk}`) ? [txView($, d, t, String(P.project), req)] : [], btn(d, `txo:${it.id}`, cardOpen.get(`tx:${vk}`) ? 'Hide' : 'Show', () => {
            cardOpen.set(`tx:${vk}`, !cardOpen.get(`tx:${vk}`))
            void bumpJob($)
          }, 'quiet', true))
        : null}
      {P?.id === 'ep' && J?.pkg?.yt?.titles?.length
        ? section(d, 'Titles and description', cardOpen.get(`yt:${slug}`) ? [titlesView($, d, slug, J.pkg.yt)] : [], btn(d, `yto:${it.id}`, cardOpen.get(`yt:${slug}`) ? 'Hide' : 'Show', () => {
            cardOpen.set(`yt:${slug}`, !cardOpen.get(`yt:${slug}`))
            void bumpJob($)
          }, 'quiet', true))
        : null}
      {r || slug ? noteBox($, d, `w:${it.id}`, () => `${where()} @${fmtA(playing ? d.play.t : 0)}`, `Note at ${fmtT(playing ? d.play.t : 0)} (pause where you mean; Enter saves it)`) : null}
    </Box>
  )
}

/** The finished episode's transcript: lines with their time (plays from there), struck cut words, folded long cuts;
 * per line, cut or restore words, or fix a spelling; a find box; Send hands the changes to Claude. */
function txView($: any, d: Draw, t: Task, ep: string, req: PlayReq | null) {
  const { Box, Button, Input, Text } = d.E
  const k = d.k
  const x = etxs.get(ep)
  if (!x) {
    if (!etxBusy.has(ep) && !etxErr.has(ep)) void loadETx($, ep)
    return etxErr.has(ep) ? T(d, `The transcript isn't ready: ${etxErr.get(ep)}`, { color: k.bad, size: 'footnote', wrap: 'wrap' }) : T(d, 'Reading the transcript…', { color: k.muted, size: 'footnote' })
  }
  const spk = new Map<string, any>((x.j.speakers ?? []).map((s: any) => [s.tag, s]))
  const all: any[] = x.j.lines ?? []
  const q = x.find.trim().toLowerCase()
  const shown = q ? all.map((ln, n) => ({ ln, n })).filter(({ ln }) => ln.w.map((w: any[]) => txText(x, w)).join(' ').toLowerCase().includes(q)) : all.map((ln, n) => ({ ln, n }))
  const pages = Math.max(1, Math.ceil(shown.length / TX_PAGE))
  const page = Math.min(x.page, pages - 1)
  const playing = !!req && d.play.key === req.key && d.play.state !== 'idle'
  const go = (pg: number) => () => {
    x.page = Math.max(0, Math.min(pages - 1, pg))
    void bumpJob($)
  }
  const here = () => {
    const i = shown.findIndex(({ ln }, j) => ln.t <= d.play.t && (j === shown.length - 1 || shown[j + 1]!.ln.t > d.play.t))
    if (i >= 0) go(Math.floor(i / TX_PAGE))()
  }
  const n = txPending(x)
  return (
    <Box key={`tx:${ep}`} flexDirection="column" gap="xs">
      <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
        {T(d, n ? `${n} change${n === 1 ? '' : 's'} not in the video yet` : 'Click Edit on a line to cut, restore or fix words', { color: n ? k.you : k.muted, size: 'footnote' })}
        <Box flexGrow={1} />
        {n ? btn(d, 'txundo', 'Undo all', () => {
          x.cut.clear()
          x.keep.clear()
          x.words = {}
          void saveETx($, x)
        }, 'quiet', true) : null}
        {n ? btn(d, 'txsend', x.busy ?? 'Send to Claude', () => void sendETx($, x, t), 'primary') : null}
      </Box>
      <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
        <Box flexGrow={1} minWidth={0}>
          <Input key="txfind" placeholder="Find in the transcript" value={x.find} submitLabel="find" onInput={(v: string) => void ((x.find = v), (x.page = 0), bumpJob($))} onSubmit={(v: string) => void ((x.find = v), (x.page = 0), bumpJob($))} />
        </Box>
        {playing ? btn(d, 'txhere', 'Go to playhead', here, 'quiet', true) : null}
        {page > 0 ? btn(d, 'txprev', '‹ Earlier', go(page - 1), 'quiet', true) : null}
        {T(d, `${page + 1} / ${pages}`, { color: k.muted, size: 'caption', mono: true })}
        {page < pages - 1 ? btn(d, 'txnext', 'Later ›', go(page + 1), 'quiet', true) : null}
      </Box>
      {shown.slice(page * TX_PAGE, (page + 1) * TX_PAGE).map(({ ln, n: li }, j) => {
        const s = spk.get(ln.spk)
        const next = shown[page * TX_PAGE + j + 1]?.ln
        const on = playing && d.play.t >= ln.t && (!next || d.play.t < next.t)
        const editing = x.edit === li
        // runs of the same state; 12+ cut words in a row fold into a chip
        const runs: { on: boolean; s: string; n: number; fixed: boolean }[] = []
        for (const w of ln.w) {
          const inV = txIn(x, w)
          const fixed = x.words[String(w[0])] !== undefined
          const last = runs[runs.length - 1]
          if (last && last.on === inV && !fixed && !last.fixed) {
            last.s += ` ${txText(x, w)}`
            last.n++
          } else runs.push({ on: inV, s: (runs.length ? ' ' : '') + txText(x, w), n: 1, fixed })
        }
        return (
          <Box key={`txl:${li}`} flexDirection="column" gap="xs" paddingX="sm" paddingY="xs" backgroundColor={on ? k.tint : undefined}>
            <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
              {btn(d, `txt:${li}`, fmtT(+ln.t), () => void (req && playJump($, req, +ln.t)), 'quiet', true)}
              {T(d, String(s?.name ?? ln.spk), { color: String(s?.color ?? k.ink), weight: 'semibold', size: 'footnote' })}
              <Box flexGrow={1} />
              {editing ? btn(d, `txm:${li}`, x.mode === 'cut' ? 'Fix spelling instead' : 'Cut words instead', () => {
                x.mode = x.mode === 'cut' ? 'fix' : 'cut'
                x.fix = null
                void bumpJob($)
              }, 'quiet', true) : null}
              {btn(d, `txe:${li}`, editing ? 'Done' : 'Edit', () => {
                x.edit = editing ? null : li
                x.fix = null
                void bumpJob($)
              }, 'quiet', true)}
            </Box>
            {editing ? (
              <Box flexDirection="row" flexWrap="wrap" columnGap="xs" rowGap={0}>
                {ln.w.map((w: any[]) => {
                  const inV = txIn(x, w)
                  const fixed = x.words[String(w[0])] !== undefined
                  if (x.fix === w[0])
                    return (
                      <Box key={`txw:${li}:${w[0]}~b`} minWidth={16}>
                        <Input key={`txf:${w[0]}`} value={txText(x, w)} submitLabel="fix" onSubmit={(v: string) => void txFix($, x, w, v)} />
                      </Box>
                    )
                  return (
                    <Box key={`txw:${li}:${w[0]}~b`}>
                      <Button key={`txw:${li}:${w[0]}`} plain label={x.mode === 'fix' ? `Fix "${txText(x, w)}"` : inV ? `Cut "${txText(x, w)}"` : `Bring back "${txText(x, w)}"`} onPress={() => {
                        if (x.mode === 'fix') {
                          x.fix = Number(w[0])
                          void bumpJob($)
                        } else void txToggle($, x, w)
                      }}>
                        <Text color={fixed ? k.accent : inV ? k.ink : k.bad} strikethrough={!inV} underline={fixed} hover={{ color: k.accent }}>{txText(x, w)}</Text>
                      </Button>
                    </Box>
                  )
                })}
              </Box>
            ) : (
              <Text color={k.ink} wrap="wrap">
                {runs.map((r, ri) =>
                  !r.on && r.n >= 12 ? (
                    <Text key={`txr:${li}:${ri}`} color={k.muted}>{` [${r.n} words cut] `}</Text>
                  ) : (
                    <Text key={`txr:${li}:${ri}`} color={r.fixed ? k.accent : r.on ? k.ink : k.muted} strikethrough={!r.on}>{r.s}</Text>
                  ),
                )}
              </Text>
            )}
          </Box>
        )
      })}
    </Box>
  )
}

/** Titles and the description (Studio's Titles tab): each title with its length, Copy and a note; the description,
 * Copy description / Copy all; the warnings. */
function titlesView($: any, d: Draw, slug: string, yt: any) {
  const { Box } = d.E
  const k = d.k
  const titles: string[] = yt.titles ?? []
  const desc = String(yt.description ?? '')
  return (
    <Box key={`yt:${slug}`} flexDirection="column" gap="xs">
      {(yt.warn ?? []).map((w: string, i: number) => T(d, `⚠ ${w}`, { color: k.bad, size: 'footnote', wrap: 'wrap', key: `ytw:${i}` }))}
      {titles.map((tt, i) => {
        const nk = `ytn:${slug}:${i}`
        return (
          <Box key={`ytt:${i}`} flexDirection="column" gap="xs">
            <Box flexDirection="row" gap="sm" alignItems="center">
              {T(d, `${i + 1}`, { color: k.muted, mono: true, size: 'footnote' })}
              <Box flexGrow={1} flexShrink={1} minWidth={0}>{T(d, tt, { wrap: 'wrap', weight: 'medium' })}</Box>
              {T(d, `${tt.length}`, { color: tt.length > 70 ? k.bad : k.muted, mono: true, size: 'caption' })}
              {btn(d, `ytc:${i}`, 'Copy', () => void copyText($, tt, 'Title'), 'quiet', true)}
              {btn(d, `ytnb:${i}`, cardOpen.get(nk) ? 'Hide note' : 'Note', () => {
                cardOpen.set(nk, !cardOpen.get(nk))
                void bumpJob($)
              }, 'quiet', true)}
            </Box>
            {cardOpen.get(nk) ? noteBox($, d, nk, `${slug}/titles t${i + 1}`, `A note on title ${i + 1} (Enter saves it)`) : null}
          </Box>
        )
      })}
      <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap" marginTop="sm">
        {T(d, `DESCRIPTION · ${desc.length} / 5000`, { color: desc.length > 5000 ? k.bad : k.muted, size: 'caption', mono: true })}
        <Box flexGrow={1} />
        {btn(d, 'ytcd', 'Copy description', () => void copyText($, desc, 'Description'), 'quiet', true)}
        {btn(d, 'ytca', 'Copy all', () => void copyText($, `${titles.map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\n${desc}`, 'Titles and description'), 'quiet', true)}
      </Box>
      <Box paddingX="sm" paddingY="xs" backgroundColor={k.panel2} borderStyle="round" borderColor={k.line}>
        {T(d, desc, { size: 'footnote', wrap: 'wrap' })}
      </Box>
      {noteBox($, d, `ytd:${slug}`, `${slug}/titles`, 'A note on the titles or description (Enter saves it)')}
    </Box>
  )
}

/** Notes: what waits for Claude, then what Claude answered (with the reply); each can open its screen, be resolved
 * or get a follow-up note on the same spot. */
function notesPlace($: any, d: Draw) {
  const { Box } = d.E
  const k = d.k
  const mineOnly = (th: Thread) => th.kind !== 'cutcheck'
  const open = threads.filter(th => !th.resolved && mineOnly(th))
  const answered = threads.filter(th => th.resolved && mineOnly(th)).slice(0, 40)
  const rowOf = (th: Thread) => {
    const job = threadJob(d.c, th)
    const rk = `thr:${th.id}`
    return (
      <Box key={`th:${th.id}`} flexDirection="column" gap="xs" backgroundColor={k.card} borderStyle="round" borderColor={th.resolved ? k.line : k.you} paddingX="md" paddingY="sm">
        <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
          {T(d, th.anchor, { color: k.muted, size: 'caption', mono: true, wrap: 'wrap' })}
          <Box flexGrow={1} />
          {T(d, whenStr(parseAt(th.at)), { color: k.muted, size: 'caption' })}
        </Box>
        {T(d, th.text, { size: 'footnote', wrap: 'wrap' })}
        {th.reply ? T(d, `Claude: ${th.reply}`, { size: 'footnote', wrap: 'wrap', color: k.accent }) : th.resolved ? T(d, 'Resolved', { size: 'caption', color: k.muted }) : T(d, 'Waiting for Claude', { size: 'caption', color: k.you })}
        <Box flexDirection="row" gap="sm" flexWrap="wrap">
          {job ? btn(d, `tho:${th.id}`, `Open: ${job.verb}`, () => void ((async () => {
            if (job.slug && JOB_KINDS.has(job.kind)) void loadJob($, job.slug)
            await setView($, v => ({ ...v, job: job.id }))
          })()), 'secondary', true) : null}
          {!th.resolved ? btn(d, `thr:${th.id}`, 'Resolve', () => void resolveThread($, th), 'quiet', true) : null}
          {btn(d, `thf:${th.id}`, cardOpen.get(rk) ? 'Cancel' : 'Follow up', () => {
            cardOpen.set(rk, !cardOpen.get(rk))
            void bumpJob($)
          }, 'quiet', true)}
        </Box>
        {cardOpen.get(rk) ? noteBox($, d, rk, th.anchor, 'A follow-up on the same spot (Enter saves it)') : null}
      </Box>
    )
  }
  return (
    <Box flexDirection="column" gap="sm">
      {h1(d, 'Your ', 'notes', ' and what Claude said')}
      {section(d, `Waiting for Claude · ${open.length}`, open.length ? open.map(rowOf) : [empty(d, 'Nothing waiting: every note has an answer.')])}
      {section(d, `Answered · ${answered.length}`, answered.map(rowOf))}
    </Box>
  )
}

/** A labelled input that sets a value on Enter. */
function fld(d: Draw, key: string, label: string, value: string, on: (v: string) => void, minWidth = 10) {
  const { Box, Input } = d.E
  return (
    <Box key={`f:${key}`} flexDirection="column" gap={0} minWidth={minWidth}>
      {T(d, label, { color: d.k.muted, size: 'caption' })}
      <Input key={key} value={value} submitLabel="set" onSubmit={(v: string) => on(v)} />
    </Box>
  )
}
/** A labelled row of choices, the current one marked. */
function choices(d: Draw, key: string, label: string, cur: any, opts: [any, string][], on: (v: any) => void) {
  const { Box } = d.E
  return (
    <Box key={`c:${key}`} flexDirection="row" gap="xs" alignItems="center" flexWrap="wrap">
      {T(d, label, { color: d.k.muted, size: 'caption' })}
      {opts.map(([v, l]) => btn(d, `${key}:${v}`, l, () => on(v), String(v) === String(cur) ? 'secondary' : 'quiet', true))}
    </Box>
  )
}
/** − value + */
function stepper(d: Draw, key: string, label: string, v: number, show: (x: number) => string, step: number, lo: number, hi: number, on: (x: number) => void) {
  const { Box } = d.E
  const clamp = (x: number) => Math.max(lo, Math.min(hi, Math.round(x * 1000) / 1000))
  return (
    <Box key={`s:${key}`} flexDirection="row" gap="xs" alignItems="center">
      {T(d, label, { color: d.k.muted, size: 'caption' })}
      {btn(d, `${key}:-`, '−', () => on(clamp(v - step)), 'quiet', true)}
      {T(d, show(v), { mono: true, size: 'footnote', tabular: true })}
      {btn(d, `${key}:+`, '+', () => on(clamp(v + step)), 'quiet', true)}
    </Box>
  )
}
function edSection($: any, d: Draw, ed: Ed, id: string, title: string, body: () => any) {
  const on = ed.open.has(id)
  return section(d, title, on ? [body()] : [], btn(d, `eds:${id}`, on ? 'Hide' : 'Show', () => {
    if (on) ed.open.delete(id)
    else ed.open.add(id)
    void bumpJob($)
  }, 'quiet', true))
}

/** The clip editor: jobs, the render / preview, captions, words, sound, graphics, warnings, a note. */
function editorView($: any, d: Draw, dir: string) {
  const { Box, Button, Input, Text } = d.E
  const k = d.k
  const ed = eds.get(dir)
  const back = () =>
    void (async () => {
      await playStop($)
      try {
        ed?.watching?.cancel()
      } catch {}
      if (ed) ed.watching = null
      await setView($, v => ({ ...v, edit: null }))
    })()
  const head = <Box flexDirection="row">{btn(d, 'edback', '← Back', back, 'quiet', true)}</Box>
  if (!ed) {
    const err = edErr.get(dir)
    if (!err && !edBusy.has(dir)) void loadEd($, dir)
    return (
      <Box flexDirection="column" gap="sm">
        {head}
        {err ? empty(d, `Couldn't open this clip: ${err}`) : empty(d, 'Building the clip (the same build Studio runs)…')}
        {err ? btn(d, 'edretry', 'Try again', () => void loadEd($, dir), 'secondary', true) : null}
      </Box>
    )
  }
  const J = ed.J
  const pl = ed.plan ?? {}
  const W: any[] = J.words ?? []
  const wById = new Map<number, any>(W.map(w => [w.id, w]))
  const caps: any[] = J.captions ?? []
  const wide = +J.W > +J.H
  const rReq: PlayReq | null = J.out_exists ? { key: `edr:${dir}`, label: `${J.name} (render)`, wide, segs: [{ file: String(J.out), from: 0, to: +J.duration || 0 }] } : null
  const bReq: PlayReq | null = J.base?.file ? { key: `edb:${dir}`, label: `${J.name} (preview)`, wide, segs: [{ file: String(J.base.file), from: 0, to: +J.duration || 0 }] } : null
  const jump = (t: number) => {
    const r = pReq && (pReq.key === rReq?.key || pReq.key === bReq?.key) ? pReq : rReq ?? bReq
    if (r) void playJump($, r, t)
  }
  const kind = J.kind === 'longform' ? 'long form' : J.kind === 'clip' ? 'podcast clip' : 'reel'

  // captions: all, or the selected one (its own overrides under captions.lines[<first word id>])
  const one = ed.capScope === 'one'
  const ck = Math.min(ed.capK, Math.max(0, caps.length - 1))
  const ph = caps[ck]
  const cid = ph?.words?.[0]?.id ?? null
  const lines = (pl.captions || {}).lines || {}
  const own = one && cid != null ? lines[cid] || {} : {}
  const c = { ...(J.cap || {}), ...own }
  const setC = (key: string, v: any) => void setCapKey($, ed, key, v, one ? cid : null)
  const colour = (key: string, label: string) => fld(d, `edc:${key}`, `${label} (#hex)`, String(c[key] ?? ''), v => setC(key, /^#?[0-9a-f]{6}$/i.test(v.trim()) ? `#${v.trim().replace('#', '')}` : v.trim() || null))
  const em = new Set<number>((pl.emphasis || []).map(Number))
  const bl = new Set<number>((pl.bleep || []).map(Number))
  const music = !pl.music ? null : typeof pl.music === 'string' ? { file: pl.music } : pl.music
  const ovs: any[] = pl.overlays ?? []
  const SKIP = new Set(['type', 'kind', 'anim', 'style', 'font', 'color', 'bg', 'accent', 'ink', 'hl', 'src', 'logo', 'id', 'layer', 'desc'])
  const CAP_PAGE = 10
  const capPages = Math.max(1, Math.ceil(caps.length / CAP_PAGE))
  const cpg = Math.min(ed.capPage, capPages - 1)
  const wordLbl = (id: number) => {
    const w = wById.get(id)
    return w ? `“${w.w}” (${fmtT(+w.t0)})` : '-'
  }

  return (
    <Box flexDirection="column" gap="sm">
      {head}
      <Box flexDirection="row" justifyContent="space-between" alignItems="flex-start" flexWrap="wrap" gap="sm">
        <Box flexDirection="column" flexShrink={1} gap={0}>
          {T(d, String(J.name), { size: 'title', weight: 'medium' })}
          {meta(d, [`Clip editor · ${J.brand} ${kind}`, fmtDur(+J.duration), `${J.W}×${J.H}`])}
        </Box>
        <Box flexDirection="row" gap="xs" alignItems="center" flexWrap="wrap">
          {btn(d, 'edundo', `Undo${ed.undo.length ? ` (${ed.undo.length})` : ''}`, () => void edStep($, ed, ed.undo, ed.redo), 'quiet', true)}
          {ed.redo.length ? btn(d, 'edredo', 'Redo', () => void edStep($, ed, ed.redo, ed.undo), 'quiet', true) : null}
          {btn(d, 'edrender', 'Render', () => void edJob($, ed, 'render'), 'primary')}
          {btn(d, 'edpreview', 'New preview', () => void edJob($, ed, 'preview'), 'quiet', true)}
          {btn(d, 'edqa', 'Layout check', () => void edJob($, ed, 'qa'), 'quiet', true)}
          {J.out_exists && !ed.dirty
            ? btn(d, 'edship', ed.shipArm ? 'Yes, ship to Ready' : 'Ship', () => {
                if (ed.shipArm) void edJob($, ed, 'ship')
                else {
                  ed.shipArm = true
                  void bumpJob($)
                }
              }, ed.shipArm ? 'primary' : 'secondary', true)
            : null}
          {btn(d, 'edfinder', 'Finder', () => void openOnMac($, dir, true), 'quiet', true)}
        </Box>
      </Box>
      <Box flexDirection="column" gap={0} backgroundColor={k.panel2} borderStyle="round" borderColor={k.line} paddingX="md" paddingY="xs">
        {T(d, ed.busy ?? ed.msg ?? (ed.dirty ? 'Changed since the last render: Render bakes it in.' : 'Ready'), { color: ed.bad ? k.bad : k.ink, size: 'footnote', wrap: 'wrap' })}
        {ed.status ? T(d, `Mac: ${ed.status}`, { color: k.muted, size: 'caption', mono: true, wrap: 'wrap' }) : null}
      </Box>
      <Box flexDirection="row" gap="md" flexWrap="wrap" alignItems="flex-start">
        {rReq ? (
          <Box flexDirection="column" gap="xs">
            {T(d, ed.dirty ? 'LAST RENDER · older than your changes' : 'LAST RENDER', { color: k.muted, size: 'caption', mono: true })}
            {playerView($, d, rReq, '▶ Watch the render')}
          </Box>
        ) : null}
        {bReq ? (
          <Box flexDirection="column" gap="xs">
            {T(d, J.base?.ok ? 'PREVIEW · the cuts, no graphics' : 'PREVIEW · out of date (New preview)', { color: k.muted, size: 'caption', mono: true })}
            {playerView($, d, bReq, '▶ Watch the preview')}
          </Box>
        ) : null}
        {!rReq && !bReq ? T(d, 'No render or preview yet: New preview makes one (about a minute).', { color: k.muted, size: 'footnote' }) : null}
      </Box>

      {edSection($, d, ed, 'cap', 'Captions', () => (
        <Box flexDirection="column" gap="sm">
          {choices(d, 'edcs', 'Change', ed.capScope, [['all', 'All captions'], ['one', `This caption (${ck + 1}: “${(ph?.words ?? []).slice(0, 3).map((w: any) => w.w).join(' ')}…”)`]], v => {
            ed.capScope = v
            void bumpJob($)
          })}
          {!one ? choices(d, 'edst', 'Style', c.style || 'box', [['box', 'Box'], ['pop', 'Pop'], ['plain', 'Plain']], v => setC('style', v)) : null}
          {!one ? choices(d, 'eden', 'Comes in', c.enter || 'scale', [['scale', 'Grow'], ['rise', 'Rise'], ['fade', 'Fade'], ['none', 'Cut']], v => setC('enter', v === 'scale' ? null : v)) : null}
          {!one ? choices(d, 'edfo', 'Font', c.font || 'display', [['display', 'Display'], ['serif', 'Serif'], ['body', 'Body']], v => setC('font', v)) : null}
          {choices(d, 'edwe', 'Weight', c.weight || 800, [400, 500, 600, 700, 800, 900].map(x => [x, String(x)] as [number, string]), v => setC('weight', +v))}
          <Box flexDirection="row" gap="sm" flexWrap="wrap">
            {fld(d, 'edsize', 'Size (px)', String(one && ph?.size ? ph.size : c.size || 64), v => setC('size', Math.round(+v) || null))}
            {fld(d, 'edy', 'Height (0-1)', String(one && ph?.y != null ? ph.y : c.y || 0.7), v => setC('y', r3(+v)))}
            {colour('fg', 'Text')}
            {colour('active', 'Highlight')}
            {colour('emphasis', 'Emphasis')}
          </Box>
          {(c.style || 'box') === 'box' ? (
            <Box flexDirection="row" gap="md" flexWrap="wrap" alignItems="center">
              {colour('box', 'Box')}
              {fld(d, 'edrad', 'Corners (px)', String(c.radius != null ? c.radius : 18), v => setC('radius', Math.max(0, Math.round(+v))))}
              {stepper(d, 'edba', 'Box opacity', c.box_alpha != null ? +c.box_alpha : 0.8, x => `${Math.round(x * 100)}%`, 0.05, 0, 1, x => setC('box_alpha', x))}
              {stepper(d, 'eddim', 'Words not said yet', c.dim != null ? +c.dim : 0.45, x => `${Math.round(x * 100)}%`, 0.05, 0, 1, x => setC('dim', x))}
            </Box>
          ) : null}
          {Object.keys(J.colors || {}).length ? T(d, `Brand colours: ${[...new Set(Object.values(J.colors as Record<string, string>).filter(v => /^#[0-9a-f]{6}$/i.test(v)))].join(' · ')}`, { color: k.muted, size: 'caption', mono: true, wrap: 'wrap' }) : null}
          {one && cid != null && lines[cid] ? btn(d, 'edcapreset', 'Reset this caption', () => {
            const q = clone(ed.plan)
            const cc = (q.captions = { ...(q.captions || {}) })
            const L = (cc.lines = { ...(cc.lines || {}) })
            delete L[cid]
            if (!Object.keys(L).length) delete cc.lines
            void commit($, ed, q, 'reset caption')
          }, 'quiet', true) : null}
        </Box>
      ))}

      {edSection($, d, ed, 'words', `Words · ${caps.length} captions`, () => (
        <Box flexDirection="column" gap="xs">
          {T(d, 'Pick a word to fix how it is spelled (empty hides it), emphasise it, bleep it or cut it out of the video. The time plays from there.', { color: k.muted, size: 'footnote', wrap: 'wrap' })}
          <Box flexDirection="row" gap="sm" alignItems="center">
            {cpg > 0 ? btn(d, 'edcp', '‹ Earlier', () => void ((ed.capPage = cpg - 1), bumpJob($)), 'quiet', true) : null}
            {T(d, `${cpg + 1} / ${capPages}`, { color: k.muted, size: 'caption', mono: true })}
            {cpg < capPages - 1 ? btn(d, 'edcn', 'Later ›', () => void ((ed.capPage = cpg + 1), bumpJob($)), 'quiet', true) : null}
          </Box>
          {caps.slice(cpg * CAP_PAGE, (cpg + 1) * CAP_PAGE).map((cp, x) => {
            const n = cpg * CAP_PAGE + x
            const selW = cp.words.find((w: any) => w.id === ed.wsel)
            return (
              <Box key={`cap:${n}`} flexDirection="column" gap="xs" paddingX="sm" paddingY="xs" backgroundColor={n === ck ? k.tint : undefined}>
                <Box flexDirection="row" gap="xs" alignItems="center" flexWrap="wrap">
                  {btn(d, `capt:${n}`, fmtT(+cp.t0), () => {
                    ed.capK = n
                    jump(+cp.t0)
                    void bumpJob($)
                  }, 'quiet', true)}
                  {cp.words.map((w: any) => {
                    const fixed = (pl.word_fixes || {})[w.id] !== undefined
                    return (
                      <Box key={`cw:${w.id}~b`}>
                        <Button key={`cw:${w.id}`} plain label={`Word “${w.w}”`} onPress={() => {
                          ed.wsel = ed.wsel === w.id ? null : w.id
                          ed.capK = n
                          ed.fixing = false
                          ed.cutArm = false
                          void bumpJob($)
                        }}>
                          <Text color={bl.has(w.id) ? k.bad : em.has(w.id) ? k.accent : k.ink} weight={em.has(w.id) ? 'bold' : undefined} underline={fixed || w.id === ed.wsel} backgroundColor={w.id === ed.wsel ? k.youSoft : undefined} hover={{ color: k.accent }}>{bl.has(w.id) ? 'f***' : w.w}</Text>
                        </Button>
                      </Box>
                    )
                  })}
                </Box>
                {selW ? (
                  <Box flexDirection="row" gap="xs" alignItems="center" flexWrap="wrap">
                    {ed.fixing ? (
                      <Box minWidth={20}>
                        <Input key={`cwf:${selW.id}`} value={(pl.word_fixes || {})[selW.id] ?? selW.w} submitLabel="fix" onSubmit={(v: string) => {
                          const q = clone(ed.plan)
                          q.word_fixes = q.word_fixes || {}
                          const said = wById.get(selW.id)?.w
                          if (said != null && v === said) delete q.word_fixes[selW.id]
                          else q.word_fixes[selW.id] = v
                          ed.fixing = false
                          void commit($, ed, q, 'word')
                        }} />
                      </Box>
                    ) : btn(d, 'cwfix', 'Fix', () => void ((ed.fixing = true), bumpJob($)), 'quiet', true)}
                    {btn(d, 'cwem', em.has(selW.id) ? 'No emphasis' : 'Emphasis', () => void toggleIn($, ed, 'emphasis', selW.id, 'emphasis'), 'quiet', true)}
                    {btn(d, 'cwbl', bl.has(selW.id) ? 'Unbleep' : 'Bleep', () => void toggleIn($, ed, 'bleep', selW.id, 'bleep'), 'quiet', true)}
                    {btn(d, 'cwcut', ed.cutArm ? `Yes, cut “${selW.w}” out` : 'Cut', () => {
                      if (!ed.cutArm) {
                        ed.cutArm = true
                        return void bumpJob($)
                      }
                      const q = clone(ed.plan)
                      q.drop = [...(q.drop || []), selW.id]
                      ed.wsel = null
                      ed.cutArm = false
                      void commit($, ed, q, 'cut a word').then(ok => {
                        if (ok && !ed.J.base?.ok) void edJob($, ed, 'preview')
                      })
                    }, ed.cutArm ? 'primary' : 'quiet', true)}
                  </Box>
                ) : null}
              </Box>
            )
          })}
          {Object.keys(pl.word_fixes || {}).length
            ? T(d, `Word fixes: ${Object.entries(pl.word_fixes).map(([id, v]) => `${wById.get(+id)?.w ?? id} → ${v || '(hidden)'}`).join(' · ')}`, { color: k.muted, size: 'caption', wrap: 'wrap' })
            : null}
        </Box>
      ))}

      {edSection($, d, ed, 'snd', 'Sound', () => (
        <Box flexDirection="column" gap="sm">
          {stepper(d, 'edvoice', 'Voice level', +pl.voice_db || 0, x => `${x > 0 ? '+' : ''}${x} dB`, 1, -12, 6, x => {
            const q = clone(ed.plan)
            if (x) q.voice_db = x
            else delete q.voice_db
            void commit($, ed, q, 'voice level')
          })}
          {music ? (
            <Box flexDirection="column" gap="xs">
              {T(d, `♫ ${String(music.file).split('/').pop()}${J.music_url === null ? ' (file not found)' : ''}`, { weight: 'semibold', size: 'footnote' })}
              {stepper(d, 'edmg', 'Level', music.gain_db != null ? +music.gain_db : -22, x => `${x} dB`, 1, -40, -6, x => void setMusic($, ed, { gain_db: x }))}
              <Box flexDirection="row" gap="sm" alignItems="flex-end" flexWrap="wrap">
                {fld(d, 'edms', 'Comes in at (s into the video)', String(+music.start || 0), v => void setMusic($, ed, { start: Math.max(0, r1(+v)) }))}
                {btn(d, 'edmsp', 'At playhead', () => void setMusic($, ed, { start: r1(edT(ed)) }), 'quiet', true)}
                {fld(d, 'edmo', 'Plays the song from (s)', String(+music.offset || 0), v => void setMusic($, ed, { offset: Math.max(0, r1(+v)) }))}
                {btn(d, 'edmo-', '−1s', () => void setMusic($, ed, { offset: Math.max(0, r1((+music.offset || 0) - 1)) }), 'quiet', true)}
                {btn(d, 'edmo+', '+1s', () => void setMusic($, ed, { offset: r1((+music.offset || 0) + 1) }), 'quiet', true)}
              </Box>
              {btn(d, 'edmrm', 'Remove song', () => {
                const q = clone(ed.plan)
                delete q.music
                void commit($, ed, q, 'no music')
              }, 'quiet', true)}
            </Box>
          ) : T(d, 'No song.', { color: k.muted, size: 'footnote' })}
          {fld(d, 'edsong', music ? 'Replace the song: a file on this Mac (mp3, wav, m4a; paste or drag its path)' : 'Add a song: a file on this Mac (mp3, wav, m4a; paste or drag its path)', '', v => void addFile($, ed, v), 30)}
          {T(d, bl.size ? `Bleeped: ${[...bl].map(id => wordLbl(id)).join(', ')}` : 'No bleeped words (pick one under Words, then Bleep).', { color: k.muted, size: 'caption', wrap: 'wrap' })}
          {T(d, 'Render mixes it properly: the song ducks under the voice, −14 LUFS.', { color: k.muted, size: 'caption' })}
        </Box>
      ))}

      {edSection($, d, ed, 'ov', `Graphics · ${ovs.length}`, () => (
        <Box flexDirection="column" gap="xs">
          {ovs.map((o, n) => {
            const open = ed.ov === n
            const ps = Array.isArray(o.pos) ? o.pos : null
            return (
              <Box key={`ov:${n}`} flexDirection="column" gap="xs" paddingX="sm" paddingY="xs" borderStyle="round" borderColor={open ? k.ink : k.line}>
                <Box flexDirection="row" gap="sm" alignItems="center">
                  {T(d, ovLabel(o, n), { weight: 'semibold', size: 'footnote' })}
                  {T(d, `${o.at != null ? wordLbl(o.at) : ''}${o.until != null ? ` → ${wordLbl(o.until)}` : ''}`, { color: k.muted, size: 'caption' })}
                  <Box flexGrow={1} />
                  {btn(d, `ovo:${n}`, open ? 'Close' : 'Edit', () => void ((ed.ov = open ? null : n), bumpJob($)), 'quiet', true)}
                </Box>
                {open ? (
                  <Box flexDirection="column" gap="xs">
                    {o.type === 'motion' ? T(d, `${o.desc ?? ''} A Motion graphic: its text and drawing live in the film (ask Claude). Here you move, resize and retime it.`, { color: k.muted, size: 'footnote', wrap: 'wrap' }) : null}
                    {o.type !== 'motion'
                      ? Object.entries(o)
                          .filter(([kk, v]) => !SKIP.has(kk) && (typeof v === 'string' || (Array.isArray(v) && v.length && v.every(x => typeof x === 'string'))))
                          .map(([kk, v]) =>
                            fld(d, `ovf:${n}:${kk}`, Array.isArray(v) ? `${kk} (separate with |)` : kk, Array.isArray(v) ? (v as string[]).join(' | ') : String(v), nv => {
                              const q = clone(ed.plan)
                              q.overlays[n][kk] = Array.isArray(v) ? nv.split('|').map(x => x.trim()).filter(Boolean) : nv
                              void commit($, ed, q, kk)
                            }, 30),
                          )
                      : null}
                    {o.at != null ? (
                      <Box flexDirection="row" gap="xs" alignItems="center">
                        {T(d, `from ${wordLbl(o.at)}`, { size: 'footnote' })}
                        {btn(d, `ova-:${n}`, '◀ word', () => void nudgeOv($, ed, n, 'at', -1), 'quiet', true)}
                        {btn(d, `ova+:${n}`, 'word ▶', () => void nudgeOv($, ed, n, 'at', 1), 'quiet', true)}
                      </Box>
                    ) : null}
                    {o.until != null ? (
                      <Box flexDirection="row" gap="xs" alignItems="center">
                        {T(d, `until ${wordLbl(o.until)}`, { size: 'footnote' })}
                        {btn(d, `ovu-:${n}`, '◀ word', () => void nudgeOv($, ed, n, 'until', -1), 'quiet', true)}
                        {btn(d, `ovu+:${n}`, 'word ▶', () => void nudgeOv($, ed, n, 'until', 1), 'quiet', true)}
                      </Box>
                    ) : null}
                    {o.type === 'motion' ? (
                      <Box flexDirection="row" gap="sm" flexWrap="wrap">
                        {fld(d, `ovsx:${n}`, 'Move x', String((o.shift || [0, 0])[0]), v => void setOvKey($, ed, n, 'shift', [r3(+v), (o.shift || [0, 0])[1]]))}
                        {fld(d, `ovsy:${n}`, 'Move y', String((o.shift || [0, 0])[1]), v => void setOvKey($, ed, n, 'shift', [(o.shift || [0, 0])[0], r3(+v)]))}
                        {fld(d, `ovsc:${n}`, 'Size', String(o.scale || 1), v => void setOvKey($, ed, n, 'scale', r3(+v)))}
                      </Box>
                    ) : (
                      <Box flexDirection="row" gap="sm" flexWrap="wrap">
                        {fld(d, `ovx:${n}`, 'x (0-1)', ps ? String(ps[0]) : String(o.pos || 'default'), v => void setOvKey($, ed, n, 'pos', [r3(+v), ps ? ps[1] : 0.5]))}
                        {fld(d, `ovy:${n}`, 'y (0-1)', ps ? String(ps[1]) : '', v => void setOvKey($, ed, n, 'pos', [ps ? ps[0] : 0.5, r3(+v)]))}
                        {fld(d, `ovr:${n}`, 'Size', String(o.resize || 1), v => void setOvKey($, ed, n, 'resize', r3(+v)))}
                      </Box>
                    )}
                    {o.type === 'gif' ? btn(d, `ovrm:${n}`, 'Remove sticker', () => void removeOv($, ed, n), 'quiet', true) : null}
                  </Box>
                ) : null}
              </Box>
            )
          })}
          {fld(d, 'edsticker', '+ Sticker: a GIF or image on this Mac (paste or drag its path); it goes on the word at the playhead', '', v => void addFile($, ed, v), 30)}
        </Box>
      ))}

      {(J.warnings ?? []).length || ed.qa
        ? edSection($, d, ed, 'warn', `Warnings · ${(J.warnings ?? []).length}`, () => (
            <Box flexDirection="column" gap="xs">
              {(J.warnings ?? []).map((w: string, i: number) => T(d, `⚠ ${w}`, { color: k.bad, size: 'footnote', wrap: 'wrap', key: `edw:${i}` }))}
              {ed.qa ? T(d, `Layout check:\n${ed.qa}`, { size: 'footnote', mono: true, wrap: 'wrap' }) : null}
            </Box>
          ))
        : null}

      {section(d, 'Note to Claude', [
        <Box key="ednote" flexDirection="column" gap="xs">
          {choices(d, 'edns', 'For', ed.nscope, [['here', 'Just here'], ['video', 'This video'], ['series', 'This series'], ['always', 'Always']], v => void ((ed.nscope = v), bumpJob($)))}
          {T(d, {
            here: `Pinned at ${fmtA(edT(ed))} on this video (pause the render where you mean).`,
            video: 'About this whole video.',
            series: `Becomes a rule for every ${J.brand} ${kind} from now on (the brand's notes), and Claude hears about it.`,
            always: `Becomes a rule for everything ${J.brand} makes from now on (the brand's notes), and Claude hears about it.`,
          }[ed.nscope], { color: k.muted, size: 'caption', wrap: 'wrap' })}
          <Input key="ednotein" placeholder="Your note (Enter sends it to Claude)" value={drafts.get(`ed:${dir}`) ?? ''} submitLabel="send" onInput={(v: string) => void drafts.set(`ed:${dir}`, v)} onSubmit={(v: string) =>
            void (async () => {
              if (await edNote($, ed, v)) drafts.set(`ed:${dir}`, '')
              await bumpJob($)
            })()} />
          <Box flexDirection="row">{btn(d, 'edlove', '♥ Love this', () => void (async () => {
            if (await edNote($, ed, drafts.get(`ed:${dir}`) ?? '', true)) drafts.set(`ed:${dir}`, '')
            await bumpJob($)
          })(), 'quiet', true)}</Box>
        </Box>,
      ])}
    </Box>
  )
}

/** A note for Claude, pinned where Studio pins it (`<slug>/<anchor>`); Enter saves it. Notes saved here are listed under it. */
function noteBox($: any, d: Draw, key: string, anchor: string | (() => string), placeholder: string) {
  const { Box, Input } = d.E
  const k = d.k
  const a = typeof anchor === 'string' ? anchor : anchor()
  const match = (x: string) => x === a || (typeof anchor !== 'string' && x.startsWith(a.replace(/ @.*$/, '')))
  const saved = threads.filter(th => match(th.anchor)).reverse()
  const mine = [...saved.map(th => ({ anchor: th.anchor, text: th.text, reply: th.reply, done: !!th.resolved })), ...sessionNotes.filter(n => match(n.anchor) && !saved.some(th => th.anchor === n.anchor && th.text === n.text)).map(n => ({ ...n, reply: undefined as string | undefined, done: false }))]
  return (
    <Box key={`nb:${key}`} flexDirection="column" gap="xs">
      <Input
        key={`note:${key}`}
        placeholder={placeholder}
        value={drafts.get(key) ?? ''}
        submitLabel="save note"
        onInput={(v: string) => void drafts.set(key, v)}
        onSubmit={(v: string) =>
          void (async () => {
            if (await addNote($, typeof anchor === 'string' ? anchor : anchor(), v)) drafts.set(key, '')
            await bumpJob($)
          })()
        }
      />
      {mine.map((n, i) => (
        <Box key={`nn:${key}:${i}`} flexDirection="column" gap={0}>
          <Box flexDirection="row" gap="sm">
            {T(d, n.anchor.replace(/^[^/]+\//, ''), { color: k.muted, size: 'caption', mono: true })}
            {T(d, n.text, { size: 'footnote', wrap: 'wrap', color: n.done && !n.reply ? k.muted : k.ink })}
          </Box>
          {n.reply ? T(d, `Claude: ${n.reply}`, { size: 'footnote', wrap: 'wrap', color: k.accent }) : null}
        </Box>
      ))}
    </Box>
  )
}

/** A still from the package, made small for the pane (loadGfxImgs). */
function stillOf(d: Draw, key: string, W: number, alt: string) {
  const m = gfxImg.get(key)
  if (!d.svg) return m ? tpic(d, m.png, W, Math.round((W * m.h) / m.w), alt) : null
  const { Svg } = d.E
  const H = m ? Math.round((W * m.h) / m.w) : Math.round((W * 16) / 9)
  const use = !!m && m.b64.length < 120000 && d.budget.left > m.b64.length + 500
  if (use) d.budget.left -= m!.b64.length + 500
  const pic = use ? `<image href="data:image/jpeg;base64,${m!.b64}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" clip-path="url(#sc)"/>` : ''
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><clipPath id="sc"><rect width="${W}" height="${H}" rx="10"/></clipPath></defs><rect width="${W}" height="${H}" rx="10" fill="${d.k.paper2}"/>${pic}</svg>`
  return <Svg source={source} alt={alt} width={W} height={H} />
}

function looksJob($: any, d: Draw, t: Task, J: Job) {
  const { Box } = d.E
  const k = d.k
  const slug = t.slug!
  const LK = J.pkg?.looks
  if (!LK?.looks?.length) {
    return (
      <Box flexDirection="column" gap="sm">
        {jobHead($, d, t, 'Pick a look', '')}
        {empty(d, 'No looks in this package yet.')}
      </Box>
    )
  }
  const doc = J.docs.looks ?? {}
  const picked = doc.round === LK.round ? doc.look : null
  return (
    <Box flexDirection="column" gap="sm">
      {jobHead($, d, t, 'Pick a look', String(LK.title ?? ''))}
      {T(d, LK.sheet ? 'The brand sheet first: the palette, type and rules every edit follows. Below it, the same three moments (hook, middle, ending) in each look. Pick one, or leave a note to change a detail first.' : 'The same three moments (hook, middle, ending) in each look. Pick one, or leave a note to change a detail first.', { color: k.muted, wrap: 'wrap' })}
      {LK.sheet
        ? section(d, `Brand sheet${LK.sheet.built ? ` · built ${LK.sheet.built}` : ''}`, [
            <Box key="sheet" flexDirection="column" gap="xs">
              {stillOf(d, `${slug}/looks/${LK.round}/sheet`, 560, 'Brand sheet: palette, type, every look on video, voice and hook rules')}
              {noteBox($, d, `sheet:${slug}`, `${slug}/sheet r${LK.round}`, 'A note on the brand sheet (Enter saves it)')}
            </Box>,
          ])
        : null}
      {LK.looks.map((lk: any) => (
        <Box key={`lk:${lk.id}`} flexDirection="column" gap="sm" backgroundColor={k.card} borderStyle="round" borderColor={picked === lk.id ? k.accent : k.line} paddingX="md" paddingY="sm">
          <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
            {T(d, String(lk.id), { color: k.accent, weight: 'bold', mono: true })}
            <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} gap={0}>
              {T(d, String(lk.name ?? ''), { weight: 'semibold', wrap: 'wrap' })}
              {lk.desc ? T(d, String(lk.desc), { color: k.muted, size: 'footnote', wrap: 'wrap' }) : null}
            </Box>
            {picked === lk.id ? pill(d, 'done', 'Picked') : btn(d, `look:${lk.id}`, 'Use this look', () => void pickLook($, t, lk), picked ? 'secondary' : 'primary')}
          </Box>
          <Box flexDirection="row" gap="sm" flexWrap="wrap">
            {(lk.frames ?? []).map((f: any) => (
              <Box key={`lf:${lk.id}:${f.n}`} flexDirection="column" gap={0}>
                {stillOf(d, `${slug}/looks/${LK.round}/${lk.id}/${f.n}`, 150, `Look ${lk.id}, ${f.label} at ${fmtT(+f.t)}`)}
                {T(d, `${f.label ?? ''} · ${fmtT(+f.t)}`, { color: k.muted, size: 'caption' })}
              </Box>
            ))}
          </Box>
          {noteBox($, d, `look:${slug}:${lk.id}`, `${slug}/looks r${LK.round} ${lk.id}`, `A note on look ${lk.id} (Enter saves it)`)}
        </Box>
      ))}
    </Box>
  )
}

const PER_PAGE = 24
function ccJob($: any, d: Draw, t: Task) {
  const { Box, Button, Input, Text } = d.E
  const k = d.k
  const ep = t.items[0]?.path ?? t.p.path
  const cc = ccs.get(ep)
  if (!cc) {
    const err = ccErr.get(ep)
    if (!err && !ccBusy.has(ep)) void loadCC($, ep)
    return (
      <Box flexDirection="column" gap="sm">
        {jobHead($, d, t, 'Check the cut', '')}
        {err ? empty(d, `Couldn't read the cut: ${err}`) : empty(d, 'Reading the transcript and Claude\'s proposed cut…')}
        {err ? btn(d, 'ccretry', 'Try again', () => void loadCC($, ep), 'secondary', true) : null}
      </Box>
    )
  }
  const j = cc.j
  const spk = new Map<string, any>((j.speakers ?? []).map((s: any) => [s.tag, s]))
  const nClaude = Object.values(j.reason ?? {}).filter(r => r !== 'desk').length
  const pages = Math.max(1, Math.ceil(cc.paras.length / PER_PAGE))
  const page = Math.min(cc.page, pages - 1)
  const p = d.play
  const live = p.key === `cc:${ep}` && p.state !== 'idle'
  const req: PlayReq | null = live && pReq ? pReq : null
  const go = (n: number) => () => {
    cc.page = Math.max(0, Math.min(pages - 1, n))
    cc.edit = null
    void bumpJob($)
  }
  const summary =
    `${fmtT(+j.out_duration)} after the cut, from ${fmtT(+j.src_duration)} · Claude cut ${plural(nClaude, 'word')}` +
    (cc.cut.size || cc.keep.size ? ` · you: ${cc.cut.size} more cut, ${cc.keep.size} restored` : '') +
    (cc.time.length ? ` · ${plural(cc.time.length, 'pause')} cut` : '') +
    (Object.keys(cc.words).length ? ` · ${plural(Object.keys(cc.words).length, 'spelling')} fixed` : '') +
    (cc.dirty ? ' · not saved yet' : '')
  return (
    <Box flexDirection="column" gap="sm">
      {jobHead($, d, t, 'Check the cut', String(j.title ?? ''))}
      <Box flexDirection="row" alignItems="center" gap="md" backgroundColor={k.panel2} borderStyle="round" borderColor={k.line} paddingX="md" paddingY="sm" flexWrap="wrap">
        <Box flexGrow={1} flexShrink={1} minWidth={0}>
          {T(d, cc.busy ?? summary, { wrap: 'wrap' })}
        </Box>
        {cc.dirty ? btn(d, 'ccsave', 'Save', () => void saveCC($, cc), 'secondary', true) : null}
        {cc.cut.size || cc.keep.size || cc.time.length || Object.keys(cc.words).length
          ? btn(d, 'ccundo', 'Undo my changes', () => {
              cc.cut.clear()
              cc.keep.clear()
              cc.time = []
              cc.words = {}
              cc.fixAll = null
              cc.dirty = true
              void bumpJob($)
            }, 'quiet', true)
          : null}
        {btn(d, 'ccapprove', 'Approve the cut', () => void approveCC($, t, cc), 'primary')}
      </Box>
      {T(d, "Struck words are cut. Edit a paragraph to cut or bring back words (one tap each), cut a pause (⏸) or fix a spelling; Listen plays it as the edit will sound (Claude's cut and yours).", { color: k.muted, size: 'footnote', wrap: 'wrap' })}
      {(() => {
        const by = new Map<string, number>()
        for (const r of Object.values(j.reason ?? {}) as string[]) if (r !== 'desk') by.set(r, (by.get(r) ?? 0) + 1)
        return by.size ? T(d, `Claude's cuts: ${[...by].sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(' · ')}`, { color: k.muted, size: 'caption', mono: true, wrap: 'wrap' }) : null
      })()}
      {cc.fixAll ? (
        <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap" backgroundColor={k.youSoft} paddingX="md" paddingY="xs" borderStyle="round" borderColor={k.line}>
          {T(d, `“${cc.fixAll.from}” appears ${plural(cc.fixAll.ids.length, 'more time')}.`, { size: 'footnote' })}
          {btn(d, 'ccfixall', `Correct all to “${cc.fixAll.to}”`, () => {
            const fa = cc.fixAll!
            for (const id of fa.ids) cc.words[String(id)] = fa.to
            cc.fixAll = null
            cc.dirty = true
            void bumpJob($)
          }, 'secondary', true)}
          {btn(d, 'ccfixno', 'Just this one', () => {
            cc.fixAll = null
            void bumpJob($)
          }, 'quiet', true)}
        </Box>
      ) : null}
      {req ? playerView($, d, req, '') : null}
      <Box flexDirection="row" gap="sm" alignItems="center">
        {page > 0 ? btn(d, 'ccprev', '‹ Earlier', go(page - 1), 'quiet', true) : null}
        {T(d, `Part ${page + 1} of ${pages} · ${fmtT(cc.paras[page * PER_PAGE]?.from ?? 0)}–${fmtT(cc.paras[Math.min(cc.paras.length, (page + 1) * PER_PAGE) - 1]?.to ?? 0)}`, { color: k.muted, size: 'footnote', mono: true })}
        {page < pages - 1 ? btn(d, 'ccnext', 'Later ›', go(page + 1), 'quiet', true) : null}
      </Box>
      {list(
        d,
        cc.paras.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((pa, x) => {
          const n = page * PER_PAGE + x
          const s = spk.get(pa.spk)
          const editing = cc.edit === n
          const here = live && p.t >= pa.from && p.t <= pa.to + 0.5
          const text = (i: number) => cc.words[String(j.words[i][0])] ?? String(j.words[i][1])
          // the words in runs of the same state: one Text each, struck when cut
          const runs: { cut: boolean; s: string }[] = []
          for (const i of pa.ids) {
            const c = isCut(cc, j.words[i][0])
            const last = runs[runs.length - 1]
            if (last && last.cut === c) last.s += ` ${text(i)}`
            else runs.push({ cut: c, s: (runs.length ? ' ' : '') + text(i) })
          }
          const allCut = pa.ids.every(i => isCut(cc, j.words[i][0]))
          return (
            <Box key={`pa:${n}`} flexDirection="column" gap="xs" paddingX="md" paddingY="sm" backgroundColor={here ? k.tint : undefined}>
              <Box flexDirection="row" gap="sm" alignItems="center" flexWrap="wrap">
                {T(d, String(s?.name ?? pa.spk), { color: String(s?.color ?? k.ink), weight: 'semibold', size: 'footnote' })}
                {T(d, fmtT(pa.from), { color: k.muted, size: 'caption', mono: true })}
                <Box flexGrow={1} />
                {btn(d, `ccl:${n}`, '▶ Listen', () => void listenCC($, cc, pa.from), 'quiet', true)}
                {btn(d, `cca:${n}`, allCut ? 'Bring it all back' : 'Cut it all', () => void toggleWords($, cc, pa.ids, allCut ? 'keep' : 'cut'), 'quiet', true)}
                {editing ? btn(d, `ccm:${n}`, cc.mode === 'fix' ? 'Cut words instead' : 'Fix spelling instead', () => {
                  cc.mode = cc.mode === 'fix' ? 'cut' : 'fix'
                  cc.fix = null
                  void bumpJob($)
                }, 'quiet', true) : null}
                {btn(d, `cce:${n}`, editing ? 'Done' : 'Edit words', () => {
                  cc.edit = editing ? null : n
                  cc.fix = null
                  void bumpJob($)
                }, 'quiet', true)}
              </Box>
              {editing ? (
                <Box flexDirection="row" flexWrap="wrap" columnGap="xs" rowGap={0}>
                  {pa.ids.flatMap((i, x) => {
                    const c = isCut(cc, j.words[i][0])
                    const fixed = cc.words[String(j.words[i][0])] !== undefined
                    const out: any[] = []
                    if (cc.mode === 'fix' && cc.fix === i)
                      out.push(
                        <Box key={`w:${n}:${i}~b`} minWidth={16}>
                          <Input key={`wf:${i}`} value={text(i)} submitLabel="fix" onSubmit={(v: string) => void (fixWord(cc, i, v), bumpJob($))} />
                        </Box>,
                      )
                    else
                      out.push(
                        <Box key={`w:${n}:${i}~b`}>
                          <Button key={`w:${n}:${i}`} plain label={cc.mode === 'fix' ? `Fix "${text(i)}"` : c ? `Bring back "${text(i)}"` : `Cut "${text(i)}"`} onPress={() => {
                            if (cc.mode === 'fix') {
                              cc.fix = i
                              void bumpJob($)
                            } else void toggleWords($, cc, [i])
                          }}>
                            <Text color={fixed ? k.accent : c ? k.bad : k.ink} strikethrough={c} underline={fixed} hover={{ color: k.accent }}>{text(i)}</Text>
                          </Button>
                        </Box>,
                      )
                    // a pause after this word (within the paragraph): one tap cuts it, keeping 0.12 s each side
                    const nx = pa.ids[x + 1]
                    if (nx !== undefined) {
                      const a = +j.words[i][3]
                      const b = +j.words[nx][2]
                      if (b - a >= PAUSE) {
                        const gone = pauseOp(cc, a, b) >= 0
                        out.push(
                          <Box key={`ps:${n}:${i}~b`}>
                            <Button key={`ps:${n}:${i}`} plain label={gone ? `Keep the ${(b - a).toFixed(1)} s pause` : `Cut the ${(b - a).toFixed(1)} s pause`} onPress={() => void (togglePause(cc, a, b), bumpJob($))}>
                              <Text color={gone ? k.bad : k.muted} strikethrough={gone} mono size="caption" hover={{ color: k.accent }}>{`⏸${(b - a).toFixed(1)}s`}</Text>
                            </Button>
                          </Box>,
                        )
                      }
                    }
                    return out
                  })}
                </Box>
              ) : (
                <Text color={k.ink} wrap="wrap">
                  {runs.map((r, ri) =>
                    r.cut ? (
                      <Text key={`r:${n}:${ri}`} color={k.muted} strikethrough>
                        {r.s}
                      </Text>
                    ) : (
                      <Text key={`r:${n}:${ri}`} color={k.ink}>
                        {r.s}
                      </Text>
                    ),
                  )}
                </Text>
              )}
            </Box>
          )
        }),
      )}
      <Box flexDirection="row" gap="sm" alignItems="center">
        {page > 0 ? btn(d, 'ccprev2', '‹ Earlier', go(page - 1), 'quiet', true) : null}
        {page < pages - 1 ? btn(d, 'ccnext2', 'Later ›', go(page + 1), 'quiet', true) : null}
      </Box>
    </Box>
  )
}

function jobView($: any, d: Draw, t: Task | null) {
  const { Box } = d.E
  if (!t) {
    return (
      <Box flexDirection="column" gap="sm">
        <Box flexDirection="row">{btn(d, 'jback', '← Back', () => void leaveJob($), 'quiet', true)}</Box>
        {empty(d, "That decision isn't waiting on you anymore.")}
      </Box>
    )
  }
  if (t.kind === 'cut') return cutJob($, d, t)
  if (t.kind === 'trans') return ccJob($, d, t)
  const J = t.slug ? jobs.get(t.slug) : undefined
  if (!J || !J.pkg) {
    if (!J && t.slug) void loadJob($, t.slug)
    return (
      <Box flexDirection="column" gap="sm">
        {jobHead($, d, t, t.title, '')}
        {empty(d, J ? 'This video has no desk package on this Mac yet.' : 'Reading the package…')}
      </Box>
    )
  }
  return t.kind === 'pick' ? pickJob($, d, t, J) : t.kind === 'looks' ? looksJob($, d, t, J) : gfxJob($, d, t, J)
}

/** The header (header.top): the mark and name, the five places with their ticks, the company, refresh, light/dark. */
function header($: any, d: Draw, v: DeskView, nYou: number, inProject: boolean, st: DeskStatus) {
  const { Box, Button, Text } = d.E
  const k = d.k
  const companies = ['all', ...(d.c.snap?.companies ?? [])]
  return (
    <Box flexDirection="column" gap="sm" paddingBottom="xs">
      <Box flexDirection="row" flexWrap="wrap" alignItems="center" columnGap="md" rowGap="xs">
        <Box flexDirection="row" alignItems="center" gap="sm">
          {mark(d)}
          {T(d, 'Video Desk', { weight: 'semibold' })}
        </Box>
        {PLACES.map(pl => {
          const cur = !inProject && v.place === pl.id
          return (
            <Box key={`nav:${pl.id}~b`}>
              <Button key={`nav:${pl.id}`} plain label={pl.name} onPress={() => void (async () => {
                if (v.job) await playStop($)
                await setView($, x => ({ ...x, place: pl.id, project: null, job: null }))
              })()}>
                <Text color={cur ? k.green : k.rule} hover={{ color: cur ? k.green : k.ink }} weight="bold">{cur ? '│ ' : '— '}</Text>
                <Text color={cur ? k.ink : k.muted} hover={{ color: k.ink }} weight="medium">{pl.name}</Text>
                {pl.id === 'home' && nYou ? <Text color={k.you} backgroundColor={k.youSoft} mono size="caption">{` ${nYou} `}</Text> : null}
              </Button>
            </Box>
          )
        })}
        <Box flexGrow={1} />
        {btn(d, 'refresh', st.isLoading ? 'Scanning…' : '↻', () => void rescan($), 'quiet', true)}
        {btn(d, 'theme', v.theme === 'dark' ? 'Light' : 'Dark', () => void setView($, x => ({ ...x, theme: x.theme === 'dark' ? 'light' : 'dark' })), 'quiet', true)}
      </Box>
      <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap="sm">
        {companies.map(co => {
          const on = d.c.company === co
          return (
            <Box key={`co:${co}~pill`} backgroundColor={on ? k.card : k.bg} borderStyle="round" borderColor={on ? k.ink : k.line} paddingX="sm" paddingY={0} hover={{ borderColor: k.ink }}>
              <Button key={`co:${co}`} plain label={co === 'all' ? 'All companies' : co} onPress={() => void setView($, x => ({ ...x, company: co }))}>
                <Text color={on ? k.ink : k.muted} weight="medium" size="footnote">{co === 'all' ? 'All companies' : co}</Text>
              </Button>
            </Box>
          )
        })}
        <Box flexGrow={1} />
        {T(d, st.isLoading ? st.note ?? 'Scanning…' : d.c.snap ? `Scanned ${whenStr(parseAt(d.c.snap.at))}` : '', { color: k.muted, size: 'footnote' })}
      </Box>
      {hair(d, k.line)}
    </Box>
  )
}

async function drawDesk($: any, e: any) {
  const E = $.ui.resolve(e) as any
  const { Box } = E
  await read($, thumbsAt) // redraw when thumbnails arrive
  await read($, jobAt) // ... and when a job's package, calls or stills change
  const pl = (await read($, play)) as DeskPlay
  const snap = (await read($, dash)) as DashSnapshot | null
  const loc = (await read($, local)) as DeskLocal
  const st = (await read($, status)) as DeskStatus
  const v = (await read($, view)) as DeskView
  const c: Ctx = { snap, loc: loc ?? { hand: {}, rev: {} }, company: v.company || 'all' }
  const wide = e.surface === 'desktop' || e.surface === 'vscode'
  const k = v.theme === 'dark' ? DARK : LIGHT
  const d: Draw = { E, c, k, svg: !!E.Svg, img: !!E.Image, wide, budget: { left: 600000 }, play: pl }
  lastSurface = String(e.surface)
  if (d.img && !termSeen) {
    termSeen = true
    if (snap) void loadThumbs($, snap) // PNG copies for the terminal
  }
  const nYou = snap ? yourTasks(c).length : 0
  const proj = v.project ? allProjects(snap).find(p => p.key === v.project) : null
  const jt = v.job ? allTasks({ ...c, company: 'all' }).find(x => x.id === v.job) ?? null : null

  let bodyEl: any
  if (!snap) bodyEl = empty(d, st.error ?? 'Reading your projects…')
  else if (v.edit) bodyEl = editorView($, d, v.edit)
  else if (v.job) bodyEl = jobView($, d, jt)
  else if (proj) bodyEl = project($, d, proj)
  else if (v.place === 'working') bodyEl = working($, d)
  else if (v.place === 'shipped') bodyEl = shipped($, d)
  else if (v.place === 'videos') bodyEl = videos($, d, !!v.showUnfiled)
  else if (v.place === 'style') bodyEl = style($, d)
  else if (v.place === 'notes') bodyEl = notesPlace($, d)
  else bodyEl = home($, d)

  return (
    <Box flexDirection="column" gap="sm">
      {header($, d, v, nYou, !!proj || !!v.job, st)}
      {st.note && !st.isLoading ? T(d, st.note, { color: k.bad, size: 'footnote' }) : null}
      {dock($, d)}
      {bodyEl}
    </Box>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------------------------------------------
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'videos', description: 'Open the Video desk: what needs you, what Claude is doing, shipped videos, every project' })
    void $.ui.open({ id: PANE, title: PANE_TITLE })
    await update($, play, () => IDLE) // a reload drops the player (ffplay goes with the old module)
    void (async () => {
      await $.process.run(['pkill', '-f', `${PLAY_DIR}/run-`]).catch(() => null)
      await $.process.run(['find', PLAY_DIR, '-mindepth', '1', '-maxdepth', '1', '-mtime', '+1', '-exec', 'rm', '-rf', '{}', '+']).catch(() => null)
    })()
    void poll($, true)
    $.clock.every(POLL_MS, () => void poll($))
    return next(e)
  })

  on('command.run', { command: 'videos' }, async $ => {
    await $.ui.open({ id: PANE, title: PANE_TITLE, focus: true })
    void poll($, true)
    return { text: 'Video desk opened.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => drawDesk($, e))
}
