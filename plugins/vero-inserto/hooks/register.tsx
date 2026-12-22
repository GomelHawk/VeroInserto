import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Entry, Tree, View } from '../types'
import {
  MOVE_LABELS,
  REMOVE_LABELS,
  REPLACE_NO,
  REPLACE_QUESTION,
  REPLACE_YES,
  RESTART_NOTE,
  cacheDirOf,
  fillRefusedToast,
  legacyBand,
  legacyCopies,
  legacyMarkdown,
  legacyToast,
  moveSteps,
  removeSteps,
  sourceOf,
  stoppedBand,
  stoppedMarkdown,
  stoppedToast,
} from './source-check'
import type { LegacyCopy, ScopeSettings, Source } from './source-check'
import { DEFAULT_IGNORE, chainOf, draftLine, filterRows, hasHidden, ignoredNames, isPluginsOwn, join, listed, mention, parentOf, treeRows, trigger, triggerOf, unpastable } from './tree'
import type { Draft, Row } from './tree'
import type { PaneMessage, PaneProps } from './pane'
import { enter, keyOf, roomFor, topFor } from './cursor'

// VeroInserto - From tree to prompt.
// Type @@ in the prompt, pick a file or folder from your project tree, and its @path lands at the cursor.
//
// The second @ of @@ (the `trigger` option) opens a pane with the project tree; a pick
// puts `@path ` where the @@ was, the mention Claude Code reads, and closes the pane. The
// folder of the pick is open, its row under the focus, the next time. While the pane is up the
// draft is kept by the plugin and the box is empty: the engine gives a pane the keys only
// over an empty box. Nothing is written anywhere: the tree is read with `$.fs.list`, kept
// in `$.state` for the session, and gone with it.
//
// The first part of this module is what every Vero plugin shares: the source check and
// its stopped mode, the command, the band above the prompt. The plugin's own hooks follow
// "the plugin's own hooks"; every one of them starts with the stopped check.

const PLUGIN = 'vero-inserto'
const DISPLAY = 'VeroInserto'
// What the move leaves in place, for the stopped message: a phrase such as
// "VeroInserto's cache lives in ~/.cache/vero-inserto". `undefined` when the plugin keeps nothing.
const KEEPS: string | undefined = undefined

const PANE = 'vero-inserto'
const TITLE = 'VeroInserto'
// The drawing's key in the pane: one instance per open.
const clientKey = (t: Tree) => `tree-${t.opens}`
// The ring stops above and below the drawing: the filter Input holds the keys at open, and
// Up or Down in it moves the ring to one of these, which the focus hook turns into a
// cursor move and sends the ring back. Their labels are the draft line and the reload.
const HEAD = 'head'
const FOOT = 'foot'
// The drawing's height, as the last drawing had it: the window is sized by it between
// drawings (a cursor move, a scroll).
let lastHeight = 20
// Rows drawn at most: the engine scrolls the pane, and a tree past this is cut and counted.
const MAX_ROWS = 400
// Entries read at most when the filter needs the whole tree, and kept at most from one
// folder; past it the filter searches what was read and the pane says so.
const MAX_ENTRIES = 20_000
// The pane's height while it sits above the prompt, in rows.
const PANE_ROWS = 20
// How long after the @@ edit the pane opens. The editor applies the hook's answer (the
// emptied box) once the hook has returned, and only then may a pane take the keys; opened
// from inside the hook it never could.
const OPEN_AFTER_MS = 50

const TOAST = {
  error: 'VeroInserto could not do that.',
  unreadable: 'VeroInserto could not draw the project tree.',
  paused: 'VeroInserto is paused: see the band above the prompt.',
  noRoom: (reason: string) => `VeroInserto: no room for the tree pane (${reason}). Type /vero-inserto to open it anyway.`,
  noEditor: 'VeroInserto: the editor is VeroScritto - /plugin install vero-scritto@vero-plugins, then restart Claude Code.',
  hidden: 'VeroInserto: that name holds hidden characters (drawn as <U+...>); it is not pasted or opened.',
  quote: 'VeroInserto: a name with both a space and a double quote cannot be written as a mention.',
}

// The command that opens a file in VeroScritto's editor pane: the path, then
// `--back vero-inserto`, which VeroScritto runs when its editor closes. Its answer when the
// editor has the file starts with this; anything else means it has not.
const EDITOR_COMMAND = 'vero-scritto'
const EDITOR_OPENED = 'VeroScritto: editing '
const BACK = '--back'

const EMPTY_TREE: Tree = { root: '', folders: {}, expanded: [], filter: '', isWhole: false, isCapped: false, isLoading: false, opens: 0 }
const tree = atom({ plugin: 'vero-inserto', key: 'tree' } as const, EMPTY_TREE)

const INITIAL: View = { source: { kind: 'dev' }, scritto: false }
const view = atom({ plugin: 'vero-inserto', key: 'view' } as const, INITIAL)

// A new session or turn starts from nothing, except where this copy came from and whether
// VeroScritto is here: those are re-read, never forgotten.
const reset = ($: EngineInterface) => update($, view, cur => ({ ...INITIAL, source: cur.source, legacy: cur.legacy, scritto: cur.scritto }))

// --- the source check -------------------------------------------------------------------
// VeroInserto works only when installed from VeroPlugins (the `vero-plugins` marketplace) or
// loaded as a development copy. A copy from any other marketplace is stopped: every hook
// passes through, and the band above the prompt holds the commands that move it. A home
// copy beside an older copy of itself (enabled in the settings under another marketplace)
// stops too, so two copies never act together.

async function checkSource($: EngineInterface): Promise<{ source: Source; legacy?: LegacyCopy }> {
  try {
    let root = $.plugin.root
    let source = sourceOf(root)
    if (source.kind === 'dev') {
      // the test seam: only a development copy consults it, so no installed copy can opt out
      const testRoot = await $.env.get('VERO_TEST_ROOT')
      if (testRoot) source = sourceOf((root = testRoot))
    }
    if (source.kind !== 'home') return { source }
    const sources: ScopeSettings[] = []
    for (const scope of ['user', 'project', 'local'] as const) {
      sources.push({ scope, settings: await $.settings.read({ source: scope }).catch(() => undefined) })
    }
    // an old copy counts only when its install folder exists: a settings line alone never pauses
    for (const legacy of legacyCopies(PLUGIN, sources)) {
      const dir = cacheDirOf(root, legacy.marketplace, PLUGIN)
      if (dir !== undefined && (await $.fs.exists(dir).catch(() => false))) return { source, legacy }
    }
    return { source }
  } catch {
    return { source: { kind: 'dev' } }
  }
}

const isStopped = (v: View) => v.source.kind === 'foreign' || v.legacy !== undefined

// While a copy works, its source is re-read at most this often: another copy appearing
// beside it mid-session is rare, and the band tells the person to restart anyway. A
// stopped copy re-reads on every turn, so the old copy's removal is seen at the next Enter.
const RECHECK_MS = 10_000
let checkedAt = -Infinity

async function refreshSource($: EngineInterface, isForced: boolean): Promise<{ source: Source; legacy?: LegacyCopy }> {
  const v = await read($, view)
  const now = await $.clock.now()
  if (!isForced && !isStopped(v) && now - checkedAt < RECHECK_MS) return { source: v.source, legacy: v.legacy }
  checkedAt = now
  return checkSource($)
}

// Whether VeroScritto is here: its command `vero-scritto`, registered by the plugin
// `vero-scritto`. A list that cannot be read is no editor.
async function checkEditor($: EngineInterface): Promise<boolean> {
  return isPluginsOwn(EDITOR_COMMAND, await $.command.list().catch(() => []))
}

// The stopped message: the command's answer.
function stoppedMessage(v: View): string {
  if (v.legacy !== undefined) return legacyMarkdown(DISPLAY, PLUGIN, v.legacy)
  return stoppedMarkdown(DISPLAY, PLUGIN, v.source.kind === 'foreign' ? v.source.marketplace : '', KEEPS)
}

// Puts one move command into the prompt box, for the person to press Enter on. A draft
// already there is never overwritten without asking.
async function fillCommand($: EngineInterface, command: string, isConfirmed = false) {
  if (!isConfirmed) {
    const { text } = await $.prompt.read()
    if (text.trim() !== '' && text !== command) {
      await update($, view, cur => ({ ...cur, confirmingFill: command }))
      return
    }
  }
  await update($, view, cur => ({ ...cur, confirmingFill: undefined }))
  const filled = await $.prompt.fill({ text: command, mode: 'replace' })
  if (!filled.isFilled) $.ui.toast(fillRefusedToast(DISPLAY))
}

// Every press runs through here, so a failure is a toast rather than an unhandled
// rejection.
const pressed = ($: EngineInterface, work: () => Promise<unknown>) => () => {
  void work().catch(() => $.ui.toast(TOAST.error))
}

// --- the tree ---------------------------------------------------------------------------

// The project folder. `$.state` starts empty after a /clear or /resume, with no
// session.start to set it: then the engine is asked.
async function rootOf($: EngineInterface): Promise<string> {
  const { root } = await read($, tree)
  if (root !== '') return root
  const cwd = await $.session.cwd()
  await update($, tree, cur => ({ ...cur, root: cwd }))
  return cwd
}

// One folder as the tree shows it, read from the project.
async function listFolder($: EngineInterface, root: string, path: string, ignored: ReadonlySet<string>): Promise<Entry[]> {
  const entries = await $.fs.list(path === '' ? root : `${root}/${path}`)
  return listed(entries, ignored)
}

// One folder, read once: a folder already in the tree is left as it is.
async function loadFolder($: EngineInterface, path: string, ignored: ReadonlySet<string>) {
  const t = await read($, tree)
  if (t.folders[path] !== undefined) return
  const entries = await listFolder($, await rootOf($), path, ignored)
  await update($, tree, cur => ({ ...cur, folders: { ...cur.folders, [path]: entries.slice(0, MAX_ENTRIES) }, isCapped: cur.isCapped || entries.length > MAX_ENTRIES }))
}

// Every folder, for the filter: breadth first from what is read already, until the cap.
// A folder that cannot be read is shown empty. One read at a time; a second call while
// one runs does nothing.
async function loadWhole($: EngineInterface, ignored: ReadonlySet<string>) {
  const t = await read($, tree)
  if (t.isWhole || t.isLoading) return
  await update($, tree, cur => ({ ...cur, isLoading: true }))
  try {
    const root = await rootOf($)
    const folders = { ...t.folders }
    let isCapped = false
    if (folders[''] === undefined) {
      const entries = await listFolder($, root, '', ignored)
      isCapped = entries.length > MAX_ENTRIES
      folders[''] = entries.slice(0, MAX_ENTRIES)
    }
    let count = Object.values(folders).reduce((n, entries) => n + entries.length, 0)
    const queue: string[] = []
    for (const dir of Object.keys(folders)) {
      for (const entry of folders[dir] ?? []) {
        if (entry.kind === 'dir' && folders[join(dir, entry.name)] === undefined) queue.push(join(dir, entry.name))
      }
    }
    for (let dir = queue.shift(); dir !== undefined; dir = queue.shift()) {
      if (count >= MAX_ENTRIES) {
        isCapped = true
        break
      }
      const listing = await listFolder($, root, dir, ignored).catch(() => [] as Entry[])
      // one folder brings no more than the room left
      const entries = listing.slice(0, Math.max(0, MAX_ENTRIES - count))
      if (entries.length < listing.length) isCapped = true
      folders[dir] = entries
      count += entries.length
      for (const entry of entries) if (entry.kind === 'dir') queue.push(join(dir, entry.name))
    }
    await update($, tree, cur => ({ ...cur, folders: { ...cur.folders, ...folders }, isWhole: true, isCapped: isCapped || cur.isCapped, isLoading: false }))
  } catch (error) {
    await update($, tree, cur => ({ ...cur, isLoading: false }))
    throw error
  }
}

// Opens the pane over the project tree, the root read first. Opened on the person's @@
// it is unasked in the engine's eyes and waits undrawn on a narrow terminal; the draft
// then goes straight back and the toast names the command, whose open is placed at any
// width.
async function openPane($: EngineInterface, ignored: ReadonlySet<string>) {
  await loadFolder($, '', ignored)
  // after a /clear or /resume nothing has looked for VeroScritto yet
  if (!(await read($, view)).scritto && (await checkEditor($))) await update($, view, cur => ({ ...cur, scritto: true }))
  await update($, tree, cur => ({ ...cur, opens: cur.opens + 1, top: 0 }))
  const opened = await $.ui.open({ id: PANE, title: TITLE, focus: true, closeOnEscape: true, rows: PANE_ROWS })
  if (!opened.isPlaced) {
    await restoreDraft($, '')
    $.ui.toast(TOAST.noRoom(opened.reason))
  }
}

// The kept draft goes back into the box with `middle` where the @@ was, and is kept no
// more. Nothing kept: nothing done. The box's cursor lands at the end of the text: a
// fill places it nowhere else, which is where it was unless the @@ stood mid-draft.
async function restoreDraft($: EngineInterface, middle: string): Promise<boolean> {
  const t = await read($, tree)
  const draft = t.draft
  if (draft === undefined) return true
  await update($, tree, cur => ({ ...cur, draft: undefined }))
  const filled = await $.prompt.fill({ text: draft.before + middle + draft.after, mode: 'replace' })
  if (!filled.isFilled) await update($, tree, cur => ({ ...cur, draft }))
  return filled.isFilled
}

// A pick: the mention goes where the @@ was (the kept draft around it) or, with no draft
// kept (the command's pane), at the cursor; then the pane closes. The pick's folder (a
// picked folder itself) is remembered: open, under the focus, next time. A box that
// takes no fill (a dialog is up) says so, and the pane stays for a second try.
async function paste($: EngineInterface, path: string, isDir: boolean) {
  const t = await read($, tree)
  const isFilled =
    t.draft !== undefined ? await restoreDraft($, mention(path, isDir)) : (await $.prompt.fill({ text: mention(path, isDir), mode: 'insert' })).isFilled
  if (!isFilled) {
    $.ui.toast(fillRefusedToast(DISPLAY))
    return
  }
  const lastDir = isDir ? path : parentOf(path)
  await update($, tree, cur => ({
    ...cur,
    lastDir,
    expanded: [...cur.expanded, ...chainOf(lastDir).filter(dir => !cur.expanded.includes(dir))],
  }))
  await $.ui.close({ id: PANE })
}

// The edit button beside a file, drawn while VeroScritto is here: the pane closes, the
// draft stays kept, and VeroScritto opens the file in its editor and says so; this pane
// opens again, draft and all, when VeroScritto runs `/vero-inserto --back` as that editor
// closes. When its command fails a toast names the install command; when the editor did
// not take the file, its own toast says why; either way this pane comes straight back.
async function openInEditor($: EngineInterface, path: string, ignored: ReadonlySet<string>) {
  // the press asks again: the command must still be VeroScritto's own
  if (!(await checkEditor($))) {
    await update($, view, cur => ({ ...cur, scritto: false }))
    $.ui.toast(TOAST.noEditor)
    return
  }
  await update($, tree, cur => ({ ...cur, isEditing: true }))
  await $.ui.close({ id: PANE })
  let isUp = false
  try {
    const { text } = await $.command.run({ command: EDITOR_COMMAND, args: `"${path}" ${BACK} ${PLUGIN}` })
    isUp = text !== undefined && text.startsWith(EDITOR_OPENED)
  } catch {
    $.ui.toast(TOAST.noEditor)
  }
  if (!isUp) await backFromEditor($, ignored)
}

// The editor closed: this pane comes back where it was, the kept draft on its first line.
async function backFromEditor($: EngineInterface, ignored: ReadonlySet<string>) {
  await update($, tree, cur => ({ ...cur, isEditing: false }))
  await openPane($, ignored)
}

// What a key or a click asks for, from the drawing or from the filter Input.
async function act($: EngineInterface, m: PaneMessage, ignored: ReadonlySet<string>) {
  switch (m.kind) {
    case 'toggle':
      await update($, tree, cur => ({ ...cur, cursorKey: `dir:${m.path}` }))
      return toggleFolder($, m.path, ignored)
    case 'paste': {
      // a name that would smuggle hidden text into the prompt, or that no mention holds
      const why = unpastable(m.path)
      if (why !== undefined) {
        $.ui.toast(TOAST[why])
        return
      }
      // the next open starts on the pick's folder, not on the picked row
      await update($, tree, ({ cursorKey: _, ...cur }) => cur)
      return paste($, m.path, m.isDir)
    }
    case 'edit':
      if (hasHidden(m.path)) {
        $.ui.toast(TOAST.hidden)
        return
      }
      return openInEditor($, m.path, ignored)
    case 'filter':
      return setFilter($, m.text, ignored)
    case 'reload':
      return reload($, ignored)
    case 'cursor': {
      const t = await read($, tree)
      const at = rowsOf(t).findIndex(row => keyOf(row) === m.key)
      return at < 0 ? undefined : placeCursor($, at)
    }
  }
}

// Enter in the filter Input: what the cursor's row does on Enter. With nothing matching,
// the filter is cleared: the engine empties the field on Enter, and the two must agree.
async function actOnCursor($: EngineInterface, ignored: ReadonlySet<string>) {
  const t = await read($, tree)
  const rows = rowsOf(t)
  const row = rows[cursorOf(t, rows)]
  if (row !== undefined) await act($, enter(row, 0), ignored)
  else if (t.filter !== '') await setFilter($, '', ignored)
}

// The Reload button: every folder is read again - the root, the open ones, and the whole
// tree when a filter is up. An open folder that is gone closes.
async function reload($: EngineInterface, ignored: ReadonlySet<string>) {
  const t = await read($, tree)
  await update($, tree, cur => ({ ...cur, folders: {}, isWhole: false, isCapped: false }))
  await loadFolder($, '', ignored)
  for (const dir of t.expanded) {
    await loadFolder($, dir, ignored).catch(() => update($, tree, cur => ({ ...cur, expanded: cur.expanded.filter(one => one !== dir) })))
  }
  if (t.filter.trim() !== '') await loadWhole($, ignored)
}


// What a post from the drawing holds, once checked: it is data from code, not a fact.
function messageOf(data: unknown): PaneMessage | undefined {
  if (typeof data !== 'object' || data === null) return undefined
  const m = data as Record<string, unknown>
  if (m.kind === 'toggle' && typeof m.path === 'string') return { kind: 'toggle', path: m.path }
  if (m.kind === 'paste' && typeof m.path === 'string') return { kind: 'paste', path: m.path, isDir: m.isDir === true }
  if (m.kind === 'edit' && typeof m.path === 'string') return { kind: 'edit', path: m.path }
  if (m.kind === 'filter' && typeof m.text === 'string') return { kind: 'filter', text: m.text }
  if (m.kind === 'reload') return { kind: 'reload' }
  if (m.kind === 'cursor' && typeof m.key === 'string') return { kind: 'cursor', key: m.key }
  return undefined
}

// The rows as the pane shows them now, and how many the cap cut.
function pageOf(t: Tree): { rows: Row[]; hidden: number } {
  const filter = t.filter.trim()
  return filter === '' ? treeRows(t.folders, t.expanded, MAX_ROWS) : filterRows(t.folders, filter, MAX_ROWS)
}
const rowsOf = (t: Tree) => pageOf(t).rows

// The cursor's row: the one keyed `cursorKey`, else the last pick's folder, else the first.
function cursorOf(t: Tree, rows: readonly Row[]): number {
  const byKey = t.cursorKey === undefined ? -1 : rows.findIndex(row => keyOf(row) === t.cursorKey)
  if (byKey >= 0) return byKey
  const byLast = t.lastDir === undefined || t.filter.trim() !== '' ? -1 : rows.findIndex(row => row.kind === 'dir' && row.path === t.lastDir)
  return Math.max(0, byLast)
}

// The rows the drawing's window shows at once, as the drawing counts them too.
function roomOf(t: Tree, rows: readonly Row[], hidden: number): number {
  const header = (t.isLoading ? 1 : 0) + (rows.length === 0 && !t.isLoading ? 1 : 0)
  return roomFor(rows.length, lastHeight, header, hidden > 0 || t.isCapped)
}

// The cursor on row `at`, the window moved as little as needed to show it.
async function placeCursor($: EngineInterface, at: number) {
  const t = await read($, tree)
  const { rows, hidden } = pageOf(t)
  const row = rows[Math.max(0, Math.min(rows.length - 1, at))]
  if (row === undefined) return
  const top = topFor(t.top ?? 0, rows.indexOf(row), rows.length, roomOf(t, rows, hidden))
  await update($, tree, cur => ({ ...cur, cursorKey: keyOf(row), top }))
}

// Up or Down from the filter Input: the cursor moves one row.
async function moveCursor($: EngineInterface, by: number) {
  const t = await read($, tree)
  await placeCursor($, cursorOf(t, rowsOf(t)) + by)
}

// The wheel or the scroll keys: the window moves by `by` rows, the cursor stays inside it.
async function scrollRows($: EngineInterface, by: number) {
  const t = await read($, tree)
  const { rows, hidden } = pageOf(t)
  const room = roomOf(t, rows, hidden)
  const top = Math.max(0, Math.min(Math.max(0, rows.length - room), (t.top ?? 0) + by))
  const at = Math.max(top, Math.min(top + room - 1, cursorOf(t, rows)))
  const row = rows[at]
  await update($, tree, cur => (row === undefined ? { ...cur, top } : { ...cur, top, cursorKey: keyOf(row) }))
}

// A folder row: closes an open folder, reads and opens a closed one.
async function toggleFolder($: EngineInterface, path: string, ignored: ReadonlySet<string>) {
  const t = await read($, tree)
  if (t.expanded.includes(path)) {
    await update($, tree, cur => ({ ...cur, expanded: cur.expanded.filter(one => one !== path) }))
    return
  }
  await loadFolder($, path, ignored)
  await update($, tree, cur => ({ ...cur, expanded: [...cur.expanded, path] }))
}

// The filter box: its text, and the whole tree once there is something to search for.
async function setFilter($: EngineInterface, text: string, ignored: ReadonlySet<string>) {
  await update($, tree, cur => ({ ...cur, filter: text }))
  if (text.trim() !== '') await loadWhole($, ignored)
}

// What `/vero-inserto` answers while the plugin works: the name, the slogan, what it does,
// and the options' values.
function statusText(what: string, ignore: string, canEdit: boolean): string {
  const edit = canEdit ? 'the edit button beside a file opens it in VeroScritto, ' : ''
  return [
    '**VeroInserto** - *From tree to prompt.*',
    '',
    `Type \`${what}\` in the prompt: a pane shows your project tree and takes the keys; your draft is ` +
      'kept meanwhile and shown in the pane. The arrows walk it, Enter opens a folder or pastes ' +
      `a file, an open folder's first row pastes the folder, ${edit}and the box at the top filters the ` +
      `whole tree. The pick goes where the \`${what}\` was, as \`@path\`, the way Claude Code reads a file ` +
      'mention, the draft comes back around it, and the pane closes. Esc closes it with the draft ' +
      "back as it was. Next time, the last pick's folder is open with the cursor on it. `/vero-inserto` " +
      'opens the same pane.',
    '',
    'Options (change them in `/config`):',
    `- \`trigger\`: **${what}** - what opens the pane; two to four characters`,
    `- \`ignore\`: **${ignore}** - folder and file names the tree leaves out`,
  ].join('\n')
}

export const register: Register = (on, config) => {
  const what = triggerOf(config.trigger)
  const ignore = typeof config.ignore === 'string' && config.ignore.trim() !== '' ? config.ignore : DEFAULT_IGNORE
  const ignored = ignoredNames(ignore)

  // Each step fails quiet: the session starts whatever happens here.
  on('session.start', async ($, e, next) => {
    const { source, legacy } = await refreshSource($, true).catch(() => ({ source: INITIAL.source, legacy: undefined }))
    await update($, view, () => ({ ...INITIAL, source, legacy })).catch(() => undefined)
    // a new session starts from nothing: the tree is read again, from this project
    await update($, tree, () => ({ ...EMPTY_TREE, root: e.cwd })).catch(() => undefined)
    await $.command
      .register({
        name: 'vero-inserto',
        description: 'VeroInserto: opens the project tree to pick a path from; describes the plugin',
      })
      .catch(() => undefined)
    // stopped: the command answers, the band says how to move; nothing else happens
    if (legacy !== undefined) $.ui.toast(legacyToast(DISPLAY, legacy), { timeoutMs: 8000 })
    else if (source.kind === 'foreign') $.ui.toast(stoppedToast(DISPLAY, source.marketplace), { timeoutMs: 8000 })
    // VeroScritto registers its command in its own session.start: asked once every
    // plugin's has run, whichever side of this one it sits
    const done = await next(e)
    const scritto = await checkEditor($)
    await update($, view, cur => ({ ...cur, scritto })).catch(() => undefined)
    return done
  })

  // A /clear ends the conversation with no session.start after it: the project stays the
  // same, so the root is kept and the tree is read again from it.
  on('session.end', async ($, e, next) => {
    const done = await next(e)
    await reset($).catch(() => undefined)
    await update($, tree, cur => ({ ...EMPTY_TREE, root: cur.root })).catch(() => undefined)
    return done
  })

  // The source is read again each turn: an install or uninstall mid-session is picked up
  // here (every turn while stopped, at most every 10 s while working). Whether VeroScritto
  // is here is read again at each main turn's start.
  on('turn.start', async ($, e, next) => {
    try {
      const { source, legacy } = await refreshSource($, false)
      const scritto = e.agentId === undefined ? await checkEditor($) : (await read($, view)).scritto
      await update($, view, () => ({ ...INITIAL, source, legacy, scritto }))
    } catch {
      // the turn starts whatever happens here
    }
    return next(e)
  })

  // The command: stopped, the message; working, the pane (this open is the person's own,
  // so it is placed at any width) and the description. `--back`, from VeroScritto as its
  // editor closes: the pane comes back when the edit button sent the file there, and
  // nothing shows.
  on('command.run', { command: 'vero-inserto' }, async ($, e) => {
    const v = await read($, view)
    if (isStopped(v)) return { text: stoppedMessage(v) }
    if (e.args.trim() === BACK) {
      if ((await read($, tree)).isEditing) await backFromEditor($, ignored).catch(() => $.ui.toast(TOAST.error))
      return {}
    }
    await openPane($, ignored).catch(() => $.ui.toast(TOAST.error))
    return { text: statusText(what, ignore, (await read($, view)).scritto) }
  }).catch(() => ({ text: TOAST.error }))

  // The band above the prompt: nothing, unless this copy is stopped. Then the reason and
  // the buttons that put the move commands into the prompt box, with what the plugins
  // beneath drew kept under it. No ×: the row stays until the copy is moved.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const v = await read($, view)
    if (e.props.hasSurvey || !isStopped(v)) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const below = await next(e)
    const legacy = v.legacy
    const marketplace = v.source.kind === 'foreign' ? v.source.marketplace : ''
    const fill = (command: string, isConfirmed = false) => pressed($, () => fillCommand($, command, isConfirmed))

    const buttons =
      v.confirmingFill !== undefined ? (
        <Box flexDirection="row" gap={1}>
          <Text>{REPLACE_QUESTION}</Text>
          <Button key="vero-inserto-move:replace" variant="primary" onPress={fill(v.confirmingFill, true)}>
            {REPLACE_YES}
          </Button>
          <Button key="vero-inserto-move:cancel" onPress={pressed($, () => update($, view, cur => ({ ...cur, confirmingFill: undefined })))}>
            {REPLACE_NO}
          </Button>
        </Box>
      ) : legacy !== undefined ? (
        <Box flexDirection="row" gap={2}>
          {removeSteps(PLUGIN, legacy).map((command, i) => (
            <Button key={`vero-inserto-move:remove-${i + 1}`} onPress={fill(command)}>
              {REMOVE_LABELS[i]}
            </Button>
          ))}
          <Text dimColor>{RESTART_NOTE}</Text>
        </Box>
      ) : (
        <Box flexDirection="row" gap={2}>
          {moveSteps(PLUGIN, marketplace).map((command, i) => (
            <Button key={`vero-inserto-move:${i + 1}`} onPress={fill(command)}>
              {MOVE_LABELS[i]}
            </Button>
          ))}
          <Text dimColor>{RESTART_NOTE}</Text>
        </Box>
      )

    return (
      <Box flexDirection="column">
        <Text>{legacy !== undefined ? legacyBand(DISPLAY, legacy) : stoppedBand(DISPLAY, marketplace)}</Text>
        {buttons}
        {below}
      </Box>
    )
  }).catch(($, e, next) => next(e))

  // --- the plugin's own hooks ----------------------------------------------------------

  // The trigger: the second @ of @@. The draft on either side is kept, the box is emptied
  // (the hook answers the box itself, so the key is consumed), and the pane opens a moment
  // later, once the editor has drawn that answer, over an empty box that lets it take the
  // keys. While a draft is kept, any typing in the box means the person went back to the
  // prompt: the draft returns with that key where the @@ was and the pane closes. Any
  // other edit is the engine's.
  on('prompt.edit', async ($, e, next) => {
    const v = await read($, view)
    if (isStopped(v)) return next(e)
    const t = await read($, tree)
    const draft = trigger(e, what)
    if (draft !== undefined) {
      const kept: Draft = t.draft ?? draft
      await update($, tree, cur => ({ ...cur, draft: kept }))
      void $.clock
        .sleep(OPEN_AFTER_MS)
        .then(() => openPane($, ignored))
        .catch(() => $.ui.toast(TOAST.error))
      return { text: '', cursor: 0 }
    }
    if (t.draft !== undefined) {
      // while VeroScritto has the file, a paste may be its own: a hook beneath that takes
      // it off the box (the box comes up unchanged) keeps the round trip going
      if (t.isEditing && e.key === undefined && e.inputText !== '') {
        const below = await next(e)
        if (below.text === e.text) return below
      }
      const { before, after } = t.draft
      await update($, tree, cur => ({ ...cur, draft: undefined, isEditing: false }))
      void $.ui.close({ id: PANE }).catch(() => undefined)
      return { text: before + e.inputText + after, cursor: before.length + e.inputText.length }
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // The person closes the pane (Esc, the close mark): the kept draft goes back as it was.
  // The plugin's own close after a pick does not pass through here; `paste()` has put the
  // draft back already, with the pick in it. The close for the edit button keeps the
  // draft: the pane is coming back.
  on('ui.close', async ($, e, next) => {
    if (isStopped(await read($, view))) return next(e)
    const done = await next(e)
    if (e.id === PANE && !(await read($, tree)).isEditing) await restoreDraft($, '')
    return done
  }).catch(($, e, next) => next(e))

  // The wheel or the scroll keys over the pane: the window moves; the engine, whose
  // content fits, has nothing to scroll itself.
  on('ui.scroll', async ($, e, next) => {
    if (e.component !== 'Pane' || e.requestId !== PANE) return next(e)
    await scrollRows($, e.by)
    return {}
  }).catch(($, e, next) => next(e))

  // What the drawing posts: a folder to open or close, a pick, the edit button, the
  // filter's text, a reload. Each changes the tree, and the next drawing gets the rows.
  on('ui.message', async ($, e, next) => {
    const v = await read($, view)
    const t0 = await read($, tree)
    if (isStopped(v) || e.requestId !== PANE || e.element !== clientKey(t0)) return next(e)
    const m = messageOf(e.data)
    if (m === undefined) return next(e)
    await act($, m, ignored).catch(() => $.ui.toast(TOAST.error))
    return {}
  }).catch(($, e, next) => next(e))

  // The ring moving in the pane: a landing on the stop above or below the drawing is Up
  // or Down from the filter Input; the cursor moves, the ring goes back to the Input.
  on('ui.focus', async ($, e, next) => {
    if (e.component !== 'Pane' || e.requestId !== PANE || e.origin.kind !== 'person') return next(e)
    if (e.element !== HEAD && e.element !== FOOT) return next(e)
    await moveCursor($, e.element === HEAD ? -1 : 1)
    return next({ ...e, element: 'filter' })
  }).catch(($, e, next) => next(e))

  // The pane: its whole body is the drawing (hooks/pane.ts), which holds the cursor and
  // takes the keys: Up and Down walk the rows, Right and Left step onto and off a file's
  // edit button (drawn while VeroScritto is here), Enter acts, typing filters, Esc
  // closes (`closeOnEscape`). It is handed the rows: with no filter the tree, with one
  // every matching path, flat.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const { Box, Text, Button } = table
    const v = await read($, view)
    if (isStopped(v)) return <Text dimColor>{TOAST.paused}</Text>
    if (!('Client' in table) || !('Input' in table)) return <Text dimColor>VeroInserto draws its tree in the terminal and in Claude Code Desktop.</Text>
    const { Client, Input } = table
    const t = await read($, tree)
    const filter = t.filter.trim()
    const { rows, hidden } = filter === '' ? treeRows(t.folders, t.expanded, MAX_ROWS) : filterRows(t.folders, filter, MAX_ROWS)
    // the drawing takes the rows less the three lines around it; a percentage height of a
    // frame that grows to its content collapses to the first drawing's height
    const height = Math.max(3, e.props.scroll.bodyRows - 3)
    lastHeight = height
    const at = cursorOf(t, rows)
    const cursor = rows[at]
    const top = topFor(t.top ?? 0, at, rows.length, roomOf(t, rows, hidden))
    const props: PaneProps = { rows, hidden, filter: t.filter, isLoading: t.isLoading, isCapped: t.isCapped, maxEntries: MAX_ENTRIES, height, top, canEdit: v.scritto }
    if (cursor !== undefined) props.cursorKey = keyOf(cursor)
    const head = t.draft !== undefined ? `draft: ${draftLine(t.draft, Math.max(20, e.props.bodyColumns - 8))}` : 'files'
    return (
      <Box flexDirection="column">
        <Button key={HEAD} plain dimColor onPress={() => undefined}>
          {head}
        </Button>
        <Input
          key="filter"
          placeholder="type to filter the whole tree"
          value={t.filter}
          submitLabel="pick"
          autoFocus
          onInput={value => void setFilter($, value, ignored).catch(() => $.ui.toast(TOAST.error))}
          onSubmit={() => void actOnCursor($, ignored).catch(() => $.ui.toast(TOAST.error))}
        />
        <Client key={clientKey(t)} module="./pane.ts" props={props} width="100%" height={height} />
        <Button key={FOOT} plain dimColor onPress={pressed($, () => reload($, ignored))}>
          ↻ reload
        </Button>
      </Box>
    )
  }).catch(($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Text dimColor>{TOAST.unreadable}</Text>
        <Button key="reload" plain dimColor onPress={pressed($, () => reload($, ignored).then(() => $.ui.invalidate('ui.render')))}>
          ↻ reload
        </Button>
      </Box>
    )
  })
}
