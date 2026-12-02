import type { ClientModule, ClientSurface, RenderElement } from 'claude-code'

import type { Action, Cursor, Key } from './cursor'
import { EDIT, enter, hit, press, roomFor, settle } from './cursor'
import type { Row } from './tree'

// The rows on screen: the surface module the pane's `Client` runs. It draws the window of
// rows and the line of counts, and takes clicks and, once a click has given it the keys,
// keys. The cursor's row and the window's first row are the hooks module's (`cursorKey`,
// `top`): the keys at open go to the pane's filter Input, and the hooks module moves the
// cursor from there; this drawing asks for moves by posting, so there is one owner.

// What the hooks module hands the drawing.
export type PaneProps = {
  // the rows as the tree or the filter has them, and how many were cut past the cap
  rows: Row[]
  hidden: number
  filter: string
  isLoading: boolean
  // the whole-tree read stopped at the cap
  isCapped: boolean
  maxEntries: number
  // the row under the cursor, by key; absent, the first row. And the window's first row.
  cursorKey?: string
  top: number
  // the region's height: the rows the hooks module asked for
  height: number
  // VeroScritto is enabled: a file row has its edit button
  canEdit: boolean
}

// What the drawing posts: what a key or a click asks for, and where the cursor went.
export type PaneMessage = Action | { kind: 'cursor'; key: string }

// `col`: 0 on the row's name, 1 on its edit button (a file row only), the drawing's own
// since only its keys reach it.
type State = { col: 0 | 1 }


// The latest props of each instance, for the handlers, which run between renders.
const latest = new WeakMap<ClientSurface<State>, PaneProps>()

// The line under the rows: what is above and below the window, what the cap cut.
function footerOf(props: PaneProps, top: number, room: number): string {
  const parts: string[] = []
  if (top > 0) parts.push(`↑ ${top} more`)
  const below = props.rows.length - top - room
  if (below > 0) parts.push(`↓ ${below} more`)
  if (props.hidden > 0) parts.push(`${props.hidden} more: type a filter`)
  if (props.isCapped) parts.push(`first ${props.maxEntries} entries only`)
  return parts.join(' · ')
}

// The lines above the rows: the loading line, the note when there is nothing to show.
const headerOf = (props: PaneProps) => (props.isLoading ? 1 : 0) + (props.rows.length === 0 && !props.isLoading ? 1 : 0)

// The rows the window may show, as the hooks module counts them too.
const roomOf = (props: PaneProps) => roomFor(props.rows.length, props.height, headerOf(props), props.hidden > 0 || props.isCapped)

// The cursor as the props and the state have it: on the row keyed `cursorKey` (the first
// row when that one is gone), the window where the hooks module put it.
function cursorOf(st: State, props: PaneProps, room: number): Cursor {
  const seed: Cursor = { at: 0, key: props.cursorKey, col: st.col, top: props.top }
  return settle(seed, props.rows, room, props.canEdit)
}

function onKey(s: ClientSurface<State>, k: Key) {
  const st = s.state
  const props = latest.get(s)
  if (st === undefined || props === undefined) return
  const room = roomOf(props)
  const c = cursorOf(st, props, room)
  const { cursor, action } = press(c, k, props.rows, room, props.filter, props.canEdit)
  if (action !== undefined) s.post(action satisfies PaneMessage)
  else if (cursor.key !== undefined && cursor.key !== c.key) s.post({ kind: 'cursor', key: cursor.key } satisfies PaneMessage)
  if (cursor.col !== st.col) s.setState({ col: cursor.col })
}

function onPointer(s: ClientSurface<State>, e: { type: string; x: number; y: number; button?: string }) {
  const st = s.state
  const props = latest.get(s)
  if (st === undefined || props === undefined || e.type !== 'down' || e.button !== 'left') return
  // a click on a name does what Enter does there (a folder opens, a file or a paste row
  // pastes); on the edit button, and only there, it edits; past them, nothing
  const room = roomOf(props)
  const top = cursorOf(st, props, room).top
  const i = top + e.y - headerOf(props)
  const row = props.rows[i]
  const col = row === undefined || i < top || i >= top + room ? undefined : hit(row, e.x, props.canEdit)
  if (row === undefined || col === undefined) return
  s.setState({ col })
  s.post(enter(row, col) satisfies PaneMessage)
}

const Pane: ClientModule<PaneProps, State> = (props, s) => {
  const { Box, Text } = s.elements
  latest.set(s, props)
  if (s.state === undefined) {
    s.setState({ col: 0 })
    s.onKey(k => onKey(s, k))
    s.onPointer(e => onPointer(s, e))
    return Text({ children: ' ' })
  }
  const st = s.state
  const room = roomOf(props)
  const c = cursorOf(st, props, room)
  if (c.col !== st.col) s.setState({ col: c.col })

  const lines: RenderElement[] = []
  if (props.isLoading) lines.push(Text({ dimColor: true, children: 'Reading...' }))
  if (props.rows.length === 0 && !props.isLoading) lines.push(Text({ dimColor: true, children: props.filter === '' ? 'Nothing here.' : 'Nothing matches.' }))

  const last = Math.min(props.rows.length, c.top + room)
  for (let i = c.top; i < last; i++) {
    const row = props.rows[i]
    if (row === undefined) break
    const isHere = i === c.at
    // the indent is layout, not spaces in the text: a desktop's proportional font collapses those
    const parts: RenderElement[] = [Text({ inverse: isHere && c.col === 0 ? true : undefined, dimColor: row.kind === 'paste' && !isHere, wrap: 'truncate-end', children: row.label })]
    if (row.kind === 'file' && props.canEdit) {
      parts.push(Text({ children: ' ' }))
      parts.push(Text({ inverse: isHere && c.col === 1 ? true : undefined, dimColor: !(isHere && c.col === 1), children: EDIT }))
    }
    lines.push(Box({ flexDirection: 'row', paddingLeft: row.indent, children: parts }))
  }
  const footer = footerOf(props, c.top, room)
  if (footer !== '') lines.push(Text({ dimColor: true, wrap: 'truncate-end', children: footer }))

  return Box({ flexDirection: 'column', children: lines })
}

export default Pane
