// The pane's cursor: which row it is on, whether it stands on the row's name or its edit
// button, and the window of rows drawn around it. Pure functions over plain data, so the
// surface module stays a drawing and tests/cursor.test.ts drives every key without the
// engine.

import type { Row } from './tree'

export type Key = { key: string; ctrl?: true; shift?: true; meta?: true }

export type Cursor = {
  // the row under the cursor, and its key, so a redraw with other rows finds it again
  at: number
  key?: string
  // 0 on the row's name, 1 on its edit button (a file row only)
  col: 0 | 1
  // the first row the window shows
  top: number
}

// What a key asks of the hooks module.
export type Action =
  | { kind: 'toggle'; path: string }
  | { kind: 'paste'; path: string; isDir: boolean }
  | { kind: 'edit'; path: string }
  | { kind: 'filter'; text: string }
  | { kind: 'reload' }

export type Moved = { cursor: Cursor; action?: Action }

export const keyOf = (row: Row) => `${row.kind}:${row.path}`

export const START: Cursor = { at: 0, col: 0, top: 0 }

// The cursor on `rows` as they stand now: its row found by key when the rows changed
// under it, else its index clamped; the window moved to keep it in view. Off the edit
// button when there is none (`canEdit` false: VeroScritto is not enabled).
export function settle(c: Cursor, rows: readonly Row[], room: number, canEdit: boolean): Cursor {
  const found = c.key === undefined ? -1 : rows.findIndex(row => keyOf(row) === c.key)
  const at = Math.max(0, Math.min(rows.length - 1, found >= 0 ? found : c.at))
  const row = rows[at]
  const col = canEdit && row !== undefined && row.kind === 'file' ? c.col : 0
  const key = row === undefined ? undefined : keyOf(row)
  // the same object when nothing moved: a drawing sets its state only on a change
  const next = at === c.at && col === c.col && key === c.key ? c : { ...c, at, col, key }
  return inView(next, rows, room)
}

// The window's first row with row `at` inside it, moved from `top` as little as needed.
export function topFor(top: number, at: number, count: number, room: number): number {
  const size = Math.max(1, room)
  let next = Math.max(0, Math.min(Math.max(0, count - size), top))
  if (at < next) next = at
  if (at >= next + size) next = at - size + 1
  return next
}

// The rows the window may show: the region's rows less a footer line, which is there
// whenever the rows do not all fit or the cap cut some, and the lines above the rows.
export function roomFor(count: number, height: number, header: number, hasNote: boolean): number {
  const bare = Math.max(1, height - header)
  const hasFooter = count > bare || hasNote
  return Math.max(1, height - header - (hasFooter ? 1 : 0))
}

function inView(c: Cursor, rows: readonly Row[], room: number): Cursor {
  const top = topFor(c.top, c.at, rows.length, room)
  return top === c.top ? c : { ...c, top }
}

// The cursor moved to row `at`, on the name.
function to(c: Cursor, rows: readonly Row[], room: number, at: number): Cursor {
  const i = Math.max(0, Math.min(rows.length - 1, at))
  const row = rows[i]
  return inView({ ...c, at: i, col: 0, key: row === undefined ? undefined : keyOf(row) }, rows, room)
}

// The wheel or the scroll keys: the window moves by `by` rows, and the cursor stays in
// it.
export function scroll(c: Cursor, rows: readonly Row[], room: number, by: number): Cursor {
  const size = Math.max(1, room)
  const top = Math.max(0, Math.min(Math.max(0, rows.length - size), c.top + by))
  const at = Math.max(top, Math.min(top + size - 1, c.at))
  return at === c.at ? { ...c, top } : to({ ...c, top }, rows, room, at)
}

// What `key` does: the arrows and the pages move, Right and Left step onto and off a
// file's edit button (with `canEdit` only), Enter acts on what the cursor stands on,
// typing and Backspace edit the filter, ctrl+r reads the tree again. Esc never arrives:
// it closes the pane.
export function press(c: Cursor, key: Key, rows: readonly Row[], room: number, filter: string, canEdit: boolean): Moved {
  const row = rows[c.at]
  if (key.ctrl) {
    switch (key.key) {
      case 'r':
        return { cursor: c, action: { kind: 'reload' } }
      case 'home':
        return { cursor: to(c, rows, room, 0) }
      case 'end':
        return { cursor: to(c, rows, room, rows.length - 1) }
      default:
        return { cursor: c }
    }
  }
  if (key.meta) return { cursor: c }
  switch (key.key) {
    case 'up':
      return { cursor: to(c, rows, room, c.at - 1) }
    case 'down':
      return { cursor: to(c, rows, room, c.at + 1) }
    case 'pageup':
      return { cursor: to(c, rows, room, c.at - Math.max(1, room - 1)) }
    case 'pagedown':
      return { cursor: to(c, rows, room, c.at + Math.max(1, room - 1)) }
    case 'home':
      return { cursor: to(c, rows, room, 0) }
    case 'end':
      return { cursor: to(c, rows, room, rows.length - 1) }
    case 'right':
      return { cursor: canEdit && row !== undefined && row.kind === 'file' ? { ...c, col: 1 } : c }
    case 'left':
      return { cursor: { ...c, col: 0 } }
    case 'return':
      return { cursor: c, action: row === undefined ? undefined : enter(row, c.col) }
    case 'backspace':
      return { cursor: c, action: filter === '' ? undefined : { kind: 'filter', text: filter.slice(0, -1) } }
    case 'tab':
    case 'delete':
    case 'insert':
      return { cursor: c }
    case 'space':
      return { cursor: c, action: { kind: 'filter', text: `${filter} ` } }
    default:
      return key.key.length === 1 ? { cursor: c, action: { kind: 'filter', text: filter + key.key } } : { cursor: c }
  }
}

// The edit button's text, and what a click at cell `x` of a row lands on: the name (0),
// the edit button (1, drawn with `canEdit` only), or nothing past them.
export const EDIT = '[ edit ]'
export function hit(row: Row, x: number, canEdit: boolean): 0 | 1 | undefined {
  const name = row.indent + row.label.length
  if (x < name) return 0
  if (canEdit && row.kind === 'file' && x >= name + 1 && x < name + 1 + EDIT.length) return 1
  return undefined
}

// Enter, or a click: the name opens or closes a folder, pastes a paste row or a file;
// the edit button opens the file in the editor.
export function enter(row: Row, col: 0 | 1): Action {
  if (col === 1 && row.kind === 'file') return { kind: 'edit', path: row.path }
  if (row.kind === 'dir') return { kind: 'toggle', path: row.path }
  return { kind: 'paste', path: row.path, isDir: row.kind === 'paste' }
}
