import { describe, expect, test } from 'claude-code/testing'

import type { Cursor, Key } from '../hooks/cursor'
import { EDIT, START, enter, hit, press, scroll, settle } from '../hooks/cursor'
import type { Row } from '../hooks/tree'

// The cursor, key by key: where it goes, what it asks for, how the window follows it.

const file = (path: string, indent = 2): Row => ({ kind: 'file', path, label: path.split('/').pop() ?? path, depth: 0, indent })
const dir = (path: string, isExpanded = false): Row => ({ kind: 'dir', path, label: `${isExpanded ? '▾' : '▸'} ${path}/`, depth: 0, indent: 0, isExpanded })
const pasteRow = (path: string): Row => ({ kind: 'paste', path, label: `@ ${path}/`, depth: 1, indent: 2 })

const ROWS: Row[] = [dir('src', true), pasteRow('src'), file('src/app.ts', 4), file('Alpha.md'), file('README.md'), file('zeta.txt')]
const ROOM = 4

const ctrl = (key: string): Key => ({ key, ctrl: true })

function walk(c: Cursor, ...keys: (Key | string)[]): Cursor {
  let out = c
  for (const one of keys) out = press(out, typeof one === 'string' ? { key: one } : one, ROWS, ROOM, '', true).cursor
  return out
}

describe('moving', () => {
  test('Up and Down walk the rows, clamped at the ends, and the window follows', () => {
    let c = settle(START, ROWS, ROOM, true)
    expect([c.at, c.top]).toEqual([0, 0])
    c = walk(c, 'down', 'down', 'down', 'down')
    expect([c.at, c.top, c.key]).toEqual([4, 1, 'file:README.md'])
    c = walk(c, 'down', 'down')
    expect([c.at, c.top]).toEqual([5, 2])
    c = walk(c, 'up', 'up', 'up', 'up', 'up', 'up')
    expect([c.at, c.top]).toEqual([0, 0])
  })

  test('PgDn and PgUp move by a page less one; Home and End to the ends', () => {
    let c = walk(settle(START, ROWS, ROOM, true), 'pagedown')
    expect(c.at).toBe(3)
    c = walk(c, 'pageup')
    expect(c.at).toBe(0)
    expect(walk(c, 'end').at).toBe(5)
    expect(walk(c, 'end', 'home').at).toBe(0)
    expect(walk(c, ctrl('end')).at).toBe(5)
  })

  test('Right steps onto a file row\'s edit button, Left off it; a folder row has none', () => {
    let c = walk(settle(START, ROWS, ROOM, true), 'right')
    expect(c.col).toBe(0)
    c = walk(c, 'down', 'down', 'right')
    expect([c.at, c.col]).toEqual([2, 1])
    expect(walk(c, 'left').col).toBe(0)
    // a move leaves the button
    expect(walk(c, 'down').col).toBe(0)
  })

  test('without VeroScritto there is no edit button: Right stays on the name, and a cursor on the button leaves it', () => {
    const c = walk(settle(START, ROWS, ROOM, true), 'down', 'down')
    expect(press(c, { key: 'right' }, ROWS, ROOM, '', false).cursor.col).toBe(0)
    const onButton = walk(c, 'right')
    expect(onButton.col).toBe(1)
    expect(settle(onButton, ROWS, ROOM, false).col).toBe(0)
  })
})

describe('acting', () => {
  test('Enter on each kind of row, and on the edit button', () => {
    expect(enter(ROWS[0] as Row, 0)).toEqual({ kind: 'toggle', path: 'src' })
    expect(enter(ROWS[1] as Row, 0)).toEqual({ kind: 'paste', path: 'src', isDir: true })
    expect(enter(ROWS[3] as Row, 0)).toEqual({ kind: 'paste', path: 'Alpha.md', isDir: false })
    expect(enter(ROWS[3] as Row, 1)).toEqual({ kind: 'edit', path: 'Alpha.md' })
    const c = walk(settle(START, ROWS, ROOM, true), 'down', 'down', 'down', 'right')
    expect(press(c, { key: 'return' }, ROWS, ROOM, '', true).action).toEqual({ kind: 'edit', path: 'Alpha.md' })
  })

  test('typing edits the filter; Backspace too; ctrl+r reloads', () => {
    const c = settle(START, ROWS, ROOM, true)
    expect(press(c, { key: 'u' }, ROWS, ROOM, '', true).action).toEqual({ kind: 'filter', text: 'u' })
    expect(press(c, { key: 'space' }, ROWS, ROOM, 'lib', true).action).toEqual({ kind: 'filter', text: 'lib ' })
    expect(press(c, { key: 'backspace' }, ROWS, ROOM, 'lib', true).action).toEqual({ kind: 'filter', text: 'li' })
    expect(press(c, { key: 'backspace' }, ROWS, ROOM, '', true).action).toBe(undefined)
    expect(press(c, ctrl('r'), ROWS, ROOM, '', true).action).toEqual({ kind: 'reload' })
    expect(press(c, { key: 'f5' }, ROWS, ROOM, '', true).action).toBe(undefined)
  })
})

describe('a click', () => {
  test('lands on the name, on the edit button only within it, or on nothing', () => {
    const row = file('Alpha.md') // indent 2, label 8 cells: the button at 11..18
    expect(hit(row, 0, true)).toBe(0)
    expect(hit(row, 9, true)).toBe(0)
    expect(hit(row, 10, true)).toBe(undefined)
    expect(hit(row, 11, true)).toBe(1)
    expect(hit(row, 11 + EDIT.length - 1, true)).toBe(1)
    expect(hit(row, 11 + EDIT.length, true)).toBe(undefined)
    expect(hit(row, 40, true)).toBe(undefined)
    expect(hit(dir('src'), 3, true)).toBe(0)
    expect(hit(dir('src'), 30, true)).toBe(undefined)
  })

  test('without VeroScritto, past the name is nothing', () => {
    expect(hit(file('Alpha.md'), 9, false)).toBe(0)
    expect(hit(file('Alpha.md'), 11, false)).toBe(undefined)
  })
})

describe('the rows changing', () => {
  test('the cursor finds its row by key, or clamps', () => {
    const c = walk(settle(START, ROWS, ROOM, true), 'down', 'down', 'down', 'down')
    expect(c.key).toBe('file:README.md')
    const fewer = [dir('src'), file('Alpha.md'), file('README.md'), file('zeta.txt')]
    expect(settle(c, fewer, ROOM, true).at).toBe(2)
    expect(settle(c, [dir('src')], ROOM, true).at).toBe(0)
    expect(settle(c, [], ROOM, true).at).toBe(0)
  })

  test('the window moves by the wheel, the cursor kept inside it', () => {
    let c = settle(START, ROWS, ROOM, true)
    c = scroll(c, ROWS, ROOM, 2)
    expect([c.top, c.at]).toEqual([2, 2])
    c = scroll(c, ROWS, ROOM, -5)
    expect([c.top, c.at]).toEqual([0, 2])
    c = scroll(c, ROWS, ROOM, 50)
    expect([c.top, c.at]).toEqual([2, 2])
  })
})
