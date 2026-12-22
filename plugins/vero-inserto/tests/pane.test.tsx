import { describe, expect, mock, test } from 'claude-code/testing'
import type { Plugin, TestBody } from 'claude-code/testing'
import type { CommandInfo, On, PromptEditInput, PromptEditResult } from 'claude-code'

import type { Listed } from '../hooks/tree'

// The plugin's own behaviour, driven through the engine on both surfaces: the @@ trigger,
// the pane's drawing and its keys, what Enter does on each row, the filter, the edit
// button, the options, the stopped copy. Hooks beneath the plugin stand for the project
// on disk, the prompt box, the panes, the toasts.

type World = {
  // the environment the module reads: VERO_TEST_ROOT stands in for the plugin's root
  env?: Record<string, string>
  // what each settings file holds
  settings?: Partial<Record<'user' | 'project' | 'local', Record<string, unknown>>>
  // the project on disk: each folder's entries by absolute path
  disk?: Record<string, Listed[]>
  // a prompt box that refuses fills (a dialog is open)
  cannotFill?: boolean
  // a terminal too narrow for an unasked pane
  noRoom?: boolean
  // VeroScritto's paste hook beneath this one: it takes a paste into the empty box
  editorTakesPastes?: boolean
  // the session's slash commands, as $.command.list() answers
  commands?: CommandInfo[]
  // commands registered by the plugins beneath at the session's start
  registersAtStart?: CommandInfo[]
}

const DISK: Record<string, Listed[]> = {
  '/repo': [
    { name: 'zeta.txt', kind: 'file' },
    { name: 'src', kind: 'dir' },
    { name: 'node_modules', kind: 'dir' },
    { name: 'README.md', kind: 'file' },
    { name: '.git', kind: 'dir' },
    { name: 'Alpha.md', kind: 'file' },
    { name: 'link', kind: 'other' },
  ],
  '/repo/src': [
    { name: 'app.ts', kind: 'file' },
    { name: 'lib', kind: 'dir' },
  ],
  '/repo/src/lib': [{ name: 'util.ts', kind: 'file' }],
  '/repo/node_modules': [{ name: 'left-pad', kind: 'dir' }],
  '/repo/.git': [{ name: 'HEAD', kind: 'file' }],
}

function fakeWorld(on: On, world: World = {}) {
  const seen = {
    toasts: [] as string[],
    filled: [] as { text: string; mode: string }[],
    opened: [] as Record<string, unknown>[],
    closed: [] as string[],
    listed: [] as string[],
    // what this plugin asked VeroScritto to open
    ran: [] as string[],
    // where the ring landed, as the chain left it
    focused: [] as string[],
  }
  mock.store(on, {})
  const clock = mock.clock(on)
  on('env.get', ($, e) => ({ value: world.env?.[e.name] }))
  on('settings.read', ($, e) => ({ value: (e.source && world.settings?.[e.source as 'user']) ?? {} }))
  on('command.list', () => ({ value: world.commands ?? [] }))
  on('fs.list', ($, e) => {
    seen.listed.push(e.path)
    const entries = (world.disk ?? DISK)[e.path]
    if (entries === undefined) throw new Error(`no such folder: ${e.path}`)
    return { value: entries.map(entry => ({ ...entry, size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.fill', ($, e) => {
    if (world.cannotFill) return { isFilled: false, text: '' }
    seen.filled.push({ text: e.text, mode: e.mode ?? 'replace' })
    return { isFilled: true, text: e.text }
  })
  // the engine's own editor: the splice applied, the cursor after it
  on('prompt.edit', ($, e) =>
    world.editorTakesPastes && e.key === undefined && e.text === ''
      ? { text: '', cursor: 0 }
      : { text: e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end), cursor: e.start + e.inputText.length },
  )
  on('ui.open', ($, e) => {
    seen.opened.push({ id: e.id, title: e.title, focus: e.focus, closeOnEscape: e.closeOnEscape, rows: e.rows })
    return { value: world.noRoom ? { isPlaced: false, reason: '100 columns; 144 needed' } : { isPlaced: true } }
  })
  on('ui.close', ($, e) => {
    seen.closed.push(e.id)
    return { value: undefined }
  })
  // the ring's landing, as the engine would make it: the element the chain names
  on('ui.focus', ($, e) => {
    if (e.element !== undefined) seen.focused.push(e.element)
    return {}
  })
  on('command.run', { command: 'vero-scritto' }, ($, e, next) => {
    seen.ran.push(e.args)
    return next(e)
  })
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine: band</Text>
  })
  on('session.start', ($, e) => {
    if (world.registersAtStart !== undefined) world.commands = [...(world.commands ?? []), ...world.registersAtStart]
    return { cwd: e.cwd }
  })
  on('session.end', () => ({ sessionId: 'S1' }))
  on('turn.start', () => ({ turnId: 'T1' }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('ui.toast', ($, e) => {
    seen.toasts.push(e.text)
    return { value: undefined }
  })
  return { ...seen, clock }
}

type T = Parameters<TestBody>[0]
type Surface = 'terminal' | 'desktop'

const start = ($: T, surface: Surface, cwd = '/repo') => $.session.start({ cwd, surface, isInteractive: true })

// The main prompt box's editor, as the engine raises it.
const editor = ($: T) => $.prompt as unknown as { edit: (e: PromptEditInput) => Promise<PromptEditResult> }

// The person types one @ at `cursor` of `text`: what the editor then shows.
const typeAt = ($: T, text: string, cursor: number) =>
  editor($).edit({ origin: { kind: 'composer' }, text, cursor, start: cursor, end: cursor, inputText: '@' })

// @@ typed at the end of `text` and the pane opened: the second @, then the moment the
// pane waits for the editor.
async function trigger($: T, seen: { clock: { advance: (ms: number) => Promise<void> } }, text = '') {
  const box = await typeAt($, `${text}@`, text.length + 1)
  await seen.clock.advance(50)
  return box
}

const PANE = { title: 'VeroInserto', isFocused: true as boolean, bodyColumns: 60, placement: 'inline' as const, scroll: { offset: 0, bodyRows: 20 } as { offset: number; bodyRows: number }, view: {} }
const mountPane = ($: T, surface: Surface, props: Partial<typeof PANE> = {}) =>
  $.ui.mount({ plugin: 'vero-inserto', surface, component: 'Pane', props: { ...PANE, ...props }, requestId: 'vero-inserto' })
type Pane = Awaited<ReturnType<typeof mountPane>>

// The drawing: each open of the pane is a new instance, keyed by its number; a test
// counts the opens it causes.
let opens = 1
const IN = () => `tree-${opens}`

// Keys to the drawing: a string is one named key; `typed` sends a word character by character.
const keys = async (pane: Pane, ...list: (string | { key: string; ctrl?: true })[]) => {
  for (const one of list) await pane.key({ ...(typeof one === 'string' ? { key: one } : one), in: IN() })
}
const typed = async (pane: Pane, text: string) => {
  for (const ch of text) await pane.key({ key: ch === ' ' ? 'space' : ch, in: IN() })
}

// The rows as drawn: label, indent, and where the cursor is (col 0 the name, 1 the edit button).
type Drawn = { label: string; indent: number; col?: 0 | 1 }
const el = (node: unknown) => node as { type?: string; props?: Record<string, unknown>; children?: unknown[] }
async function rowsOf(pane: Pane): Promise<Drawn[]> {
  const root = el(await pane.drawn({ in: IN() }))
  const out: Drawn[] = []
  for (const child of root.children ?? []) {
    const box = el(child)
    if (box.type !== 'Box' || box.props?.flexDirection !== 'row') continue
    const [name, , edit] = (box.children ?? []).map(el)
    const row: Drawn = { label: String((name?.children ?? [''])[0]), indent: Number(box.props?.paddingLeft ?? 0) }
    if (name?.props?.inverse === true) row.col = 0
    else if (edit?.props?.inverse === true) row.col = 1
    out.push(row)
  }
  return out
}
const labels = async (pane: Pane) => (await rowsOf(pane)).map(row => row.label)
const cursor = async (pane: Pane) => {
  const row = (await rowsOf(pane)).find(one => one.col !== undefined)
  return row === undefined ? undefined : `${row.label}:${row.col}`
}
const texts = async (pane: Pane) => (await pane.findAll({ type: 'Text', in: IN() })).map(one => one.text)
const head = async (pane: Pane) => (await pane.find({ key: 'head' }))?.text
const filterOf = async (pane: Pane) => (await pane.find({ key: 'filter' }))?.props.value

// The keys as they arrive at open, through the filter Input's ring: Up and Down land the
// ring on the stop above or below the drawing, Enter submits the field, letters change it.
const ring = ($: T, where: 'up' | 'down') =>
  $.ui.focus({ component: 'Pane', requestId: 'vero-inserto', element: where === 'up' ? 'head' : 'foot', origin: { kind: 'person' } })
const field = ($: T, text: string, kind: 'change' | 'submit' = 'change') => $.ui.input({ plugin: 'vero-inserto', key: 'filter', text, kind })

const run = async ($: T) => {
  const out = await $.command.run({ command: 'vero-inserto', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })
  return (out as { text?: string }).text ?? ''
}

// VeroScritto, as this plugin sees it: a command that takes the file and says so, and
// one standing for its editor closing, which hands back with `/vero-inserto --back`.
// (A command hook may not run a command itself, so the close rides the next turn.)
const EDITOR: Plugin = {
  name: 'vero-scritto',
  register(on) {
    let isUp = false
    on('command.run', { command: 'vero-scritto' }, async ($, e) => {
      await $.ui.open({ id: 'vero-scritto', title: 'VeroScritto', focus: true })
      isUp = true
      return { text: `VeroScritto: editing ${e.args}. ^S saves, ^Q closes.` }
    })
    on('turn.start', async ($, e, next) => {
      if (isUp) {
        isUp = false
        await $.ui.close({ id: 'vero-scritto' })
        await $.command.run({ command: 'vero-inserto', args: '--back' })
      }
      return next(e)
    })
  },
}

const closeEditor = ($: T) => $.turn.start({ text: 'next', turnId: 'T2' })

// VeroScritto refusing the file (a folder, too large): its command answers, no pane.
const REFUSING_EDITOR: Plugin = {
  name: 'vero-scritto',
  register(on) {
    on('command.run', { command: 'vero-scritto' }, () => ({ text: 'could not open' }))
  },
}

const FOREIGN = '/h/.claude/plugins/cache/some-marketplace/vero-inserto/0.1.0'

// VeroScritto's command, registered by VeroScritto: the edit button is drawn.
const SCRITTO_COMMAND: CommandInfo = { name: 'vero-scritto', description: 'VeroScritto', source: 'plugin', plugin: 'vero-scritto' }
const SCRITTO = (): World => ({ commands: [SCRITTO_COMMAND] })
const editButtons = async (pane: Pane) => (await texts(pane)).filter(one => one === '[ edit ]').length

for (const surface of ['terminal', 'desktop'] as const) {
  describe(`the tree on ${surface}`, () => {
    test('@@ at the end of a draft: the box is emptied, the pane opens as a dialog over the root and shows the draft', async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      expect(await trigger($, seen, 'see ')).toEqual({ text: '', cursor: 0 })
      expect(seen.opened).toEqual([{ id: 'vero-inserto', title: 'VeroInserto', focus: true, closeOnEscape: true, rows: 20 }])
      expect(seen.listed).toEqual(['/repo'])
      expect(seen.toasts).toEqual([])
      expect(seen.filled).toEqual([])
      const pane = await mountPane($, surface)
      expect(await pane.find({ type: 'Client' })).toBeDefined()
      // folders first, then files, A to Z; .git, node_modules and the link left out
      expect(await labels(pane)).toEqual(['▸ src/', 'Alpha.md', 'README.md', 'zeta.txt'])
      expect((await rowsOf(pane)).map(row => row.indent)).toEqual([0, 2, 2, 2])
      expect(await cursor(pane)).toBe('▸ src/:0')
      expect(await head(pane)).toBe('draft: see ▮')
      expect((await pane.find({ key: 'filter' }))?.props.placeholder).toBe('type to filter the whole tree')
      expect((await pane.find({ key: 'filter' }))?.props.autoFocus).toBe(true)
      // the ring stops around the drawing, and nothing else to walk
      expect((await pane.findAll({ type: 'Button' })).map(one => one.key)).toEqual(['head', 'foot'])
    })

    test('after a /clear, which starts no session: @@ reads the same project again, from nothing', async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      await $.session.end({ reason: 'clear', sessionId: 'S1', resume: { id: 'S1' } })
      seen.listed.length = 0
      await trigger($, seen)
      expect(seen.toasts).toEqual([])
      expect(seen.listed).toEqual(['/repo'])
      expect(seen.opened).toHaveLength(2)
      opens = 1 // a new session counts its opens from nothing
      const pane = await mountPane($, surface)
      expect(await labels(pane)).toEqual(['▸ src/', 'Alpha.md', 'README.md', 'zeta.txt'])
      expect(await head(pane)).toBe('draft: ▮')
    })

    test('a session whose state starts empty (a real /clear or /resume): @@ asks the engine for the project folder', async ($, on) => {
      const seen = fakeWorld(on)
      on('session.cwd', () => ({ value: '/repo' }))
      opens = 1
      // no session.start: nothing has set the root
      await trigger($, seen)
      expect(seen.toasts).toEqual([])
      expect(seen.listed).toEqual(['/repo'])
      expect(await labels(await mountPane($, surface))).toEqual(['▸ src/', 'Alpha.md', 'README.md', 'zeta.txt'])
    })

    test('the keys at open: Up and Down from the filter move the cursor, the ring goes back to the filter; Enter acts; typing filters', async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      const pane = await mountPane($, surface)
      expect(await cursor(pane)).toBe('▸ src/:0')
      await ring($, 'down')
      expect(await cursor(pane)).toBe('Alpha.md:0')
      expect(seen.focused.slice(-1)).toEqual(['filter'])
      await ring($, 'down')
      await ring($, 'down')
      await ring($, 'down') // past the end: stays
      expect(await cursor(pane)).toBe('zeta.txt:0')
      await ring($, 'up')
      expect(await cursor(pane)).toBe('README.md:0')
      // Enter in the field: the cursor's row acts
      await field($, '', 'submit')
      expect(seen.filled).toEqual([{ text: 'see @README.md ', mode: 'replace' }])
      expect(seen.closed).toEqual(['vero-inserto'])
      // the pane again: typing filters, Enter pastes the cursor's row
      await trigger($, seen, 'see @README.md ')
      opens = 2
      await field($, 'util')
      expect(await filterOf(pane)).toBe('util')
      expect(await labels(pane)).toEqual(['src/lib/util.ts'])
      await field($, 'util', 'submit')
      expect(seen.filled[1]).toEqual({ text: 'see @README.md @src/lib/util.ts ', mode: 'replace' })
      // Enter on a filter nothing matches clears it, as the engine clears the field
      await trigger($, seen, 'see @README.md @src/lib/util.ts ')
      opens = 3
      await field($, 'nothing here')
      expect(await labels(pane)).toEqual([])
      await field($, 'nothing here', 'submit')
      expect(await filterOf(pane)).toBe('')
      expect((await labels(pane))[0]).toBe('▾ src/')
    })

    test('@@ in the middle of a draft: the pick goes between the two sides', async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      expect(await typeAt($, 'read @ now', 6)).toEqual({ text: '', cursor: 0 })
      await seen.clock.advance(50)
      expect(seen.opened.length).toBe(1)
      const pane = await mountPane($, surface)
      expect(await head(pane)).toBe('draft: read ▮ now')
      await keys(pane, 'down', 'down', 'return')
      expect(seen.filled).toEqual([{ text: 'read @README.md  now', mode: 'replace' }])
      expect(seen.closed).toEqual(['vero-inserto'])
    })

    test('typing in the prompt while the pane is up: the draft comes back with the key where @@ was, the pane closes', async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      expect(await editor($).edit({ origin: { kind: 'composer' }, text: '', cursor: 0, start: 0, end: 0, inputText: 'x' })).toEqual({ text: 'see x', cursor: 5 })
      expect(seen.closed).toEqual(['vero-inserto'])
      expect(seen.filled).toEqual([])
      // and @@ again starts over from the full draft
      expect(await typeAt($, 'see x@', 6)).toEqual({ text: '', cursor: 0 })
      await seen.clock.advance(50)
      opens = 2
      const pane = await mountPane($, surface)
      expect(await head(pane)).toBe('draft: see x▮')
    })

    test('@@ again after a pick: the pick is part of the draft now', async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      await keys(pane, 'down', 'down', 'return')
      expect(seen.filled).toEqual([{ text: '@README.md ', mode: 'replace' }])
      await trigger($, seen, '@README.md ')
      opens = 2
      await keys(pane, 'down', 'down', 'down', 'return')
      expect(seen.filled[1]).toEqual({ text: '@README.md @zeta.txt ', mode: 'replace' })
    })

    test("the last pick's folder is open next time, its row under the cursor; a root pick starts at the top", async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      await keys(pane, 'return') // src open
      await keys(pane, 'down', 'down', 'return') // lib open
      await keys(pane, 'down', 'down', 'return') // util.ts picked
      expect(seen.filled).toEqual([{ text: '@src/lib/util.ts ', mode: 'replace' }])
      await trigger($, seen, '@src/lib/util.ts ')
      opens = 2
      expect((await labels(pane)).slice(0, 5)).toEqual(['▾ src/', '@ src/', '▾ lib/', '@ lib/', 'util.ts'])
      expect(await cursor(pane)).toBe('▾ lib/:0')

      // a folder picked is the folder remembered
      await keys(pane, 'up', 'return') // @ src/
      expect(seen.filled[1]).toEqual({ text: '@src/lib/util.ts @src/ ', mode: 'replace' })
      await trigger($, seen, '@src/lib/util.ts @src/ ')
      opens = 3
      expect(await cursor(pane)).toBe('▾ src/:0')

      // a pick at the root: the cursor starts at the top again
      await keys(pane, 'end', 'up', 'return') // README.md
      expect(seen.filled[2]).toEqual({ text: '@src/lib/util.ts @src/ @README.md ', mode: 'replace' })
      await trigger($, seen, '@src/lib/util.ts @src/ @README.md ')
      opens = 4
      expect(await cursor(pane)).toBe('▾ src/:0')
    })

    test('a pick through the filter opens its folders in the tree', async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      await typed(pane, 'util')
      expect(await labels(pane)).toEqual(['src/lib/util.ts'])
      await keys(pane, 'return')
      expect(seen.filled).toEqual([{ text: '@src/lib/util.ts ', mode: 'replace' }])
      await trigger($, seen, '@src/lib/util.ts ')
      opens = 2
      // the filter stays as it was until cleared
      expect(await labels(pane)).toEqual(['src/lib/util.ts'])
      await keys(pane, 'backspace', 'backspace', 'backspace', 'backspace')
      expect((await labels(pane)).slice(0, 3)).toEqual(['▾ src/', '@ src/', '▾ lib/'])
    })

    test('the trigger option: @# opens the pane, @@ is the engine\'s', { options: { trigger: '@#' } }, async ($, on) => {
      const seen = fakeWorld(on)
      await start($, surface)
      expect(await typeAt($, 'see @', 5)).toEqual({ text: 'see @@', cursor: 6 })
      expect(await editor($).edit({ origin: { kind: 'composer' }, text: 'see @', cursor: 5, start: 5, end: 5, inputText: '#' })).toEqual({ text: '', cursor: 0 })
      await seen.clock.advance(50)
      expect(seen.opened.length).toBe(1)
      expect(await run($)).toContain('- `trigger`: **@#**')
    })

    test('one @, a third @, another key: the engine edits, no pane', async ($, on) => {
      const seen = fakeWorld(on)
      await start($, surface)
      expect(await typeAt($, 'see ', 4)).toEqual({ text: 'see @', cursor: 5 })
      expect(await typeAt($, '@@', 2)).toEqual({ text: '@@@', cursor: 3 })
      expect(await editor($).edit({ origin: { kind: 'composer' }, text: '@', cursor: 1, start: 1, end: 1, inputText: 'x' })).toEqual({ text: '@x', cursor: 2 })
      await seen.clock.advance(50)
      expect(seen.opened).toEqual([])
    })

    test('Enter on a file pastes @path with a space where the @@ was, and closes the pane', async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      await keys(pane, 'down', 'down', 'return')
      expect(seen.filled).toEqual([{ text: '@README.md ', mode: 'replace' }])
      expect(seen.closed).toEqual(['vero-inserto'])
      expect(seen.toasts).toEqual([])
    })

    test('Enter on a folder opens it: a paste row, then its entries; the paste row pastes @folder/', async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      await keys(pane, 'return')
      expect(seen.listed).toEqual(['/repo', '/repo/src'])
      expect(await labels(pane)).toEqual(['▾ src/', '@ src/', '▸ lib/', 'app.ts', 'Alpha.md', 'README.md', 'zeta.txt'])
      await keys(pane, 'down', 'down', 'return')
      expect(await labels(pane)).toEqual(['▾ src/', '@ src/', '▾ lib/', '@ lib/', 'util.ts', 'app.ts', 'Alpha.md', 'README.md', 'zeta.txt'])
      expect((await rowsOf(pane)).map(row => row.indent)).toEqual([0, 2, 2, 4, 6, 4, 2, 2, 2])
      expect(seen.filled).toEqual([])
      await keys(pane, 'down', 'return')
      expect(seen.filled).toEqual([{ text: '@src/lib/ ', mode: 'replace' }])
      expect(seen.closed).toEqual(['vero-inserto'])
    })

    test('Enter on a folder again closes it; a folder is read once', async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      await keys(pane, 'return', 'return')
      expect(await labels(pane)).toEqual(['▸ src/', 'Alpha.md', 'README.md', 'zeta.txt'])
      await keys(pane, 'return')
      expect(seen.listed).toEqual(['/repo', '/repo/src'])
    })

    test('the tree stays open across turns, and a new session starts from nothing', async ($, on) => {
      const seen = fakeWorld(on, { disk: { ...DISK, '/other': [{ name: 'only.txt', kind: 'file' }] } })
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      await keys(pane, 'return')
      await $.turn.start({ text: 'next', turnId: 'T2' })
      expect((await labels(pane))[0]).toBe('▾ src/')
      await start($, surface, '/other')
      await trigger($, seen)
      expect(await labels(pane)).toEqual(['only.txt'])
    })

    test('the filter: typing reads the whole tree, every matching path is a row, each a paste', async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      await typed(pane, 'lib')
      expect(seen.listed).toEqual(['/repo', '/repo/src', '/repo/src/lib'])
      expect(await filterOf(pane)).toBe('lib')
      expect(await labels(pane)).toEqual(['src/lib/', 'src/lib/util.ts'])
      expect(await cursor(pane)).toBe('src/lib/:0')
      await keys(pane, 'return')
      expect(seen.filled).toEqual([{ text: '@src/lib/ ', mode: 'replace' }])

      // the command's pane keeps no draft: a pick goes in at the cursor; nothing matching
      // says so; an empty filter is the tree again, read once
      await run($)
      opens = 2
      await keys(pane, 'backspace', 'backspace', 'backspace')
      await typed(pane, 'util')
      await keys(pane, 'return')
      expect(seen.filled[1]).toEqual({ text: '@src/lib/util.ts ', mode: 'insert' })
      await run($)
      opens = 3
      await typed(pane, ' no such thing')
      expect(await texts(pane)).toContain('Nothing matches.')
      for (let i = 0; i < 'util no such thing'.length; i++) await keys(pane, 'backspace')
      expect((await labels(pane))[0]).toBe('▾ src/')
      expect(seen.listed.length).toBe(3)
    })

    test('the ignore option names what the tree leaves out', { options: { ignore: 'src, zeta.txt' } }, async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      expect(await labels(pane)).toEqual(['▸ .git/', '▸ node_modules/', 'Alpha.md', 'README.md'])
      expect(await run($)).toContain('- `ignore`: **src, zeta.txt**')
      expect(await run($)).toContain('- `trigger`: **@@**')
    })

    test('Right steps onto the edit button, Enter there: the pane closes with the draft kept, VeroScritto opens the file, and the tree is back when the editor closes', { plugins: [EDITOR] }, async ($, on) => {
      const seen = fakeWorld(on, SCRITTO())
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      const pane = await mountPane($, surface)
      await keys(pane, 'right')
      expect(await cursor(pane)).toBe('▸ src/:0')
      await keys(pane, 'down', 'down', 'right')
      expect(await cursor(pane)).toBe('README.md:1')
      await keys(pane, 'return')
      expect(seen.closed).toEqual(['vero-inserto'])
      expect(seen.opened.map(one => one.id)).toEqual(['vero-inserto', 'vero-scritto'])
      expect(seen.filled).toEqual([])
      expect(seen.toasts).toEqual([])
      // the editor closes (ctrl+q there) and hands back: the tree pane opens again, the draft still kept
      await closeEditor($)
      opens = 2
      expect(seen.closed).toEqual(['vero-inserto', 'vero-scritto'])
      expect(seen.opened.map(one => one.id)).toEqual(['vero-inserto', 'vero-scritto', 'vero-inserto'])
      expect(seen.filled).toEqual([])
      expect(await head(pane)).toBe('draft: see ▮')
      // typing in the prompt meanwhile ends it: the draft comes back with the key
      await keys(pane, 'down', 'down', 'right', 'return')
      await editor($).edit({ origin: { kind: 'composer' }, text: '', cursor: 0, start: 0, end: 0, inputText: 'x' })
      await closeEditor($)
      expect(seen.opened.map(one => one.id)).toEqual(['vero-inserto', 'vero-scritto', 'vero-inserto', 'vero-scritto'])
    })

    test('a paste while VeroScritto has the file goes to the editor beneath: the draft stays kept, the tree comes back', { plugins: [EDITOR] }, async ($, on) => {
      const seen = fakeWorld(on, { ...SCRITTO(), editorTakesPastes: true })
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      const pane = await mountPane($, surface)
      await keys(pane, 'down', 'down', 'right', 'return')
      expect(seen.opened.map(one => one.id)).toEqual(['vero-inserto', 'vero-scritto'])
      expect(await editor($).edit({ origin: { kind: 'composer' }, text: '', cursor: 0, start: 0, end: 0, inputText: 'pasted' })).toEqual({ text: '', cursor: 0 })
      expect(seen.filled).toEqual([])
      await closeEditor($)
      opens = 2
      expect(seen.opened.map(one => one.id)).toEqual(['vero-inserto', 'vero-scritto', 'vero-inserto'])
      expect(await head(pane)).toBe('draft: see ▮')
    })

    test('a name with hidden characters is drawn marked and is neither pasted nor opened; a name with a space is pasted in quotes', async ($, on) => {
      const seen = fakeWorld(on, { ...SCRITTO(), disk: { '/repo': [{ name: 'a\u202Eb.md', kind: 'file' }, { name: 'my notes.md', kind: 'file' }] } })
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      const pane = await mountPane($, surface)
      expect(await labels(pane)).toEqual(['a<U+202E>b.md', 'my notes.md'])
      await keys(pane, 'return')
      await keys(pane, 'right', 'return')
      expect(seen.filled).toEqual([])
      expect(seen.ran).toEqual([])
      expect(seen.closed).toEqual([])
      expect(seen.toasts).toEqual([
        'VeroInserto: that name holds hidden characters (drawn as <U+...>); it is not pasted or opened.',
        'VeroInserto: that name holds hidden characters (drawn as <U+...>); it is not pasted or opened.',
      ])
      await keys(pane, 'left', 'down', 'return')
      expect(seen.filled).toEqual([{ text: 'see @"my notes.md" ', mode: 'replace' }])
    })

    test('one huge folder brings no more than the cap into the tree, and the pane says so', async ($, on) => {
      const many = Array.from({ length: 20_005 }, (_, i) => ({ name: `f${String(i).padStart(5, '0')}.txt`, kind: 'file' as const }))
      const seen = fakeWorld(on, { disk: { '/repo': [{ name: 'big', kind: 'dir' }], '/repo/big': many, '/other': [{ name: 'big', kind: 'dir' }], '/other/big': many } })
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      // opened in the tree: one folder's read
      await keys(pane, 'return')
      await typed(pane, 'f')
      expect((await texts(pane)).join('\n')).toContain('19600 more: type a filter · first 20000 entries only')
      // read for the filter: the room left
      await start($, surface, '/other')
      opens = 1
      await trigger($, seen)
      await typed(pane, 'f')
      expect((await texts(pane)).join('\n')).toContain('19599 more: type a filter · first 20000 entries only')
    })

    test('a click: a folder name opens it, a file name pastes, the edit button edits, empty space nothing', async ($, on) => {
      const seen = fakeWorld(on, SCRITTO())
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      const pane = await mountPane($, surface)
      // the drawing holds the rows alone: row 0 is its first line
      const at = (y: number, x: number) => pane.pointer({ type: 'down', x, y, button: 'left', in: IN() })
      await at(0, 3) // ▸ src/
      expect(seen.listed).toEqual(['/repo', '/repo/src'])
      expect((await labels(pane))[1]).toBe('@ src/')
      expect(await cursor(pane)).toBe('▾ src/:0')
      await at(5, 40) // past README.md's edit button: nothing
      expect(seen.filled).toEqual([])
      expect(seen.closed).toEqual([])
      await at(5, 2 + 9 + 2) // README.md's [ edit ]
      expect(seen.ran).toEqual(['"README.md" --back vero-inserto'])
      expect(seen.closed).toEqual(['vero-inserto'])
      // the pane came back (VeroScritto's command failed): a click on a file name pastes it
      opens = 2
      await at(6, 4) // zeta.txt
      expect(seen.filled).toEqual([{ text: 'see @zeta.txt ', mode: 'replace' }])
    })

    test('with VeroScritto here every file has [ edit ] and the command names it', async ($, on) => {
      const seen = fakeWorld(on, SCRITTO())
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      expect(await editButtons(pane)).toBe(3)
      expect(await run($)).toContain('the edit button beside a file opens it in VeroScritto')
    })

    test('without VeroScritto\'s own command - settings that enable it, or a vero-scritto command of another plugin: no [ edit ], Right stays on the name, a click past a name does nothing, the command says nothing of editing', async ($, on) => {
      const seen = fakeWorld(on, {
        settings: { project: { enabledPlugins: { 'vero-scritto@vero-plugins': true } } },
        commands: [{ ...SCRITTO_COMMAND, plugin: 'other' }, { name: 'vero-scritto', description: '', source: 'user' }],
      })
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      const pane = await mountPane($, surface)
      expect(await labels(pane)).toEqual(['▸ src/', 'Alpha.md', 'README.md', 'zeta.txt'])
      expect(await editButtons(pane)).toBe(0)
      await keys(pane, 'down', 'down', 'right')
      expect(await cursor(pane)).toBe('README.md:0')
      // where README.md's [ edit ] would be
      await pane.pointer({ type: 'down', x: 2 + 9 + 2, y: 2, button: 'left', in: IN() })
      expect(seen.ran).toEqual([])
      expect(seen.closed).toEqual([])
      await keys(pane, 'return')
      expect(seen.ran).toEqual([])
      expect(seen.filled).toEqual([{ text: 'see @README.md ', mode: 'replace' }])
      expect(await run($)).not.toContain('VeroScritto')
    })

    test('whether VeroScritto is here is kept across a /clear, which starts no session', async ($, on) => {
      const world: World = SCRITTO()
      const seen = fakeWorld(on, world)
      opens = 1
      await start($, surface)
      world.commands = []
      await $.session.end({ reason: 'clear', sessionId: 'S1', resume: { id: 'S1' } })
      await trigger($, seen)
      const pane = await mountPane($, surface)
      expect(await editButtons(pane)).toBe(3)
    })

    test('a session whose state starts empty (a real /clear or /resume): VeroScritto is looked for as the pane opens', async ($, on) => {
      const seen = fakeWorld(on, SCRITTO())
      on('session.cwd', () => ({ value: '/repo' }))
      opens = 1
      // no session.start: nothing has looked for VeroScritto
      await trigger($, seen)
      expect(await editButtons(await mountPane($, surface))).toBe(3)
      expect(await run($)).toContain('the edit button beside a file opens it in VeroScritto')
    })

    test('VeroScritto arriving or leaving mid-session: [ edit ] follows at the next turn', async ($, on) => {
      const world: World = {}
      const seen = fakeWorld(on, world)
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      expect(await editButtons(pane)).toBe(0)
      world.commands = [SCRITTO_COMMAND]
      await $.turn.start({ text: 'next', turnId: 'T2' })
      expect(await editButtons(pane)).toBe(3)
      world.commands = []
      await $.turn.start({ text: 'next', turnId: 'T3' })
      expect(await editButtons(pane)).toBe(0)
    })

    test('the press asks again: VeroScritto gone since the drawing, nothing runs, the pane stays with the draft and loses [ edit ], a toast names the install', { plugins: [EDITOR] }, async ($, on) => {
      const world: World = SCRITTO()
      const seen = fakeWorld(on, world)
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      const pane = await mountPane($, surface)
      expect(await editButtons(pane)).toBe(3)
      world.commands = [{ ...SCRITTO_COMMAND, plugin: 'other' }]
      await keys(pane, 'down', 'down', 'right', 'return')
      expect(seen.ran).toEqual([])
      expect(seen.closed).toEqual([])
      expect(seen.filled).toEqual([])
      expect(seen.toasts).toEqual(['VeroInserto: the editor is VeroScritto - /plugin install vero-scritto@vero-plugins, then restart Claude Code.'])
      expect(await head(pane)).toBe('draft: see ▮')
      expect(await editButtons(pane)).toBe(0)
    })

    test('--back alone, with no edit pending, opens nothing and shows nothing', async ($, on) => {
      const seen = fakeWorld(on)
      await start($, surface)
      const out = await $.command.run({ command: 'vero-inserto', args: '--back', origin: { kind: 'plugin', name: 'vero-scritto' }, presentation: { isFullscreen: true, columns: 120 } })
      expect((out as { text?: string }).text).toBe(undefined)
      expect(seen.opened).toEqual([])
    })

    test('the edit button when VeroScritto is listed but its command fails: the pane comes straight back with the draft, a toast names the install', async ($, on) => {
      const seen = fakeWorld(on, SCRITTO())
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      const pane = await mountPane($, surface)
      await keys(pane, 'down', 'down', 'right', 'return')
      expect(seen.closed).toEqual(['vero-inserto'])
      expect(seen.opened.map(one => one.id)).toEqual(['vero-inserto', 'vero-inserto'])
      expect(seen.filled).toEqual([])
      opens = 2
      expect(await head(pane)).toBe('draft: see ▮')
      expect(seen.toasts).toEqual(['VeroInserto: the editor is VeroScritto - /plugin install vero-scritto@vero-plugins, then restart Claude Code.'])
      // the path goes quoted, with the way back
      expect(seen.ran).toEqual(['"README.md" --back vero-inserto'])
    })

    test('the edit button when the editor refuses the file: the pane comes straight back', { plugins: [REFUSING_EDITOR] }, async ($, on) => {
      const seen = fakeWorld(on, SCRITTO())
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      const pane = await mountPane($, surface)
      await keys(pane, 'down', 'down', 'right', 'return')
      expect(seen.closed).toEqual(['vero-inserto'])
      expect(seen.opened.map(one => one.id)).toEqual(['vero-inserto', 'vero-inserto'])
      expect(seen.filled).toEqual([])
      expect(seen.toasts).toEqual([])
    })

    test('ctrl+r reads the root and the open folders again', async ($, on) => {
      const disk: Record<string, Listed[]> = { ...DISK }
      const seen = fakeWorld(on, { disk })
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      await keys(pane, 'return')
      disk['/repo'] = [...(DISK['/repo'] ?? []), { name: 'new.txt', kind: 'file' }]
      disk['/repo/src'] = [{ name: 'app.ts', kind: 'file' }]
      expect(await labels(pane)).toEqual(['▾ src/', '@ src/', '▸ lib/', 'app.ts', 'Alpha.md', 'README.md', 'zeta.txt'])
      await keys(pane, { key: 'r', ctrl: true })
      expect(await labels(pane)).toEqual(['▾ src/', '@ src/', 'app.ts', 'Alpha.md', 'new.txt', 'README.md', 'zeta.txt'])
      // an open folder that is gone closes
      delete disk['/repo/src']
      await keys(pane, { key: 'r', ctrl: true })
      expect(await labels(pane)).toEqual(['▸ src/', 'Alpha.md', 'new.txt', 'README.md', 'zeta.txt'])
    })

    test('a tree taller than the pane: a window of rows that follows the cursor, the counts under it, the wheel', async ($, on) => {
      const files: Listed[] = Array.from({ length: 30 }, (_, i) => ({ name: `f${String(i).padStart(2, '0')}.txt`, kind: 'file' }))
      const seen = fakeWorld(on, { disk: { '/repo': files } })
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      // 12 rows: the draft line, the filter and the reload take three; the counts one; eight rows show
      const pane = await mountPane($, surface, { scroll: { offset: 0, bodyRows: 12 } })
      expect(await labels(pane)).toEqual(['f00.txt', 'f01.txt', 'f02.txt', 'f03.txt', 'f04.txt', 'f05.txt', 'f06.txt', 'f07.txt'])
      expect(await texts(pane)).toContain('↓ 22 more')
      // through the filter's ring, the window follows the cursor
      for (let i = 0; i < 10; i++) await ring($, 'down')
      expect(await cursor(pane)).toBe('f10.txt:0')
      expect((await labels(pane))[0]).toBe('f03.txt')
      expect(await texts(pane)).toContain('↑ 3 more · ↓ 19 more')
      // and after a click, the drawing's own keys do the same
      await keys(pane, 'pagedown')
      expect(await cursor(pane)).toBe('f17.txt:0')
      await keys(pane, 'end')
      expect(await cursor(pane)).toBe('f29.txt:0')
      expect((await labels(pane))[0]).toBe('f22.txt')
      await keys(pane, 'home')
      expect((await labels(pane))[0]).toBe('f00.txt')
      // the wheel: the window moves, the cursor stays inside it
      await $.ui.scroll({ component: 'Pane', requestId: 'vero-inserto', offset: 0, by: 3, bodyRows: 12, contentRows: 30, origin: { kind: 'person' } })
      expect((await labels(pane))[0]).toBe('f03.txt')
      expect(await cursor(pane)).toBe('f03.txt:0')
    })

    test('a prompt box that refuses the fill: a toast, the pane stays, the draft is still kept', async ($, on) => {
      const seen = fakeWorld(on, { cannotFill: true })
      opens = 1
      await start($, surface)
      await trigger($, seen, 'see ')
      const pane = await mountPane($, surface)
      await keys(pane, 'down', 'down', 'return')
      expect(seen.toasts).toEqual(['VeroInserto: close the dialog and press the button again.'])
      expect(seen.closed).toEqual([])
      expect(await head(pane)).toBe('draft: see ▮')
    })

    test('no room for the pane: the draft goes straight back, a toast names the reason and the command', async ($, on) => {
      const seen = fakeWorld(on, { noRoom: true })
      await start($, surface)
      await trigger($, seen, 'see ')
      expect(seen.filled).toEqual([{ text: 'see ', mode: 'replace' }])
      expect(seen.toasts).toEqual(['VeroInserto: no room for the tree pane (100 columns; 144 needed). Type /vero-inserto to open it anyway.'])
    })

    test("the command's pane keeps no draft: a pick goes in at the cursor", async ($, on) => {
      const seen = fakeWorld(on)
      opens = 1
      await start($, surface)
      await run($)
      const pane = await mountPane($, surface)
      expect(await head(pane)).toBe('files')
      await keys(pane, 'down', 'down', 'return')
      expect(seen.filled).toEqual([{ text: '@README.md ', mode: 'insert' }])
    })

    test('a folder that cannot be read: a toast, nothing else', async ($, on) => {
      const seen = fakeWorld(on, { disk: { '/repo': [{ name: 'locked', kind: 'dir' }] } })
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      await keys(pane, 'return')
      expect(seen.toasts).toEqual(['VeroInserto could not do that.'])
      expect(await labels(pane)).toEqual(['▸ locked/'])
    })

    test('a pane that cannot be drawn: one dim line, never a blank pane', async ($, on) => {
      let isUnreadable = false
      const seen = fakeWorld(on)
      on('state.get', ($, e, next) => (isUnreadable ? { deny: 'no state' } : next(e)))
      opens = 1
      await start($, surface)
      await trigger($, seen)
      isUnreadable = true
      const pane = await mountPane($, surface)
      expect((await pane.findAll({ type: 'Text' })).map(one => one.text)).toEqual(['VeroInserto could not draw the project tree.'])
      // reload stays on offer, and reads again
      isUnreadable = false
      await pane.press({ key: 'reload' })
      expect(await labels(pane)).toEqual(['▸ src/', 'Alpha.md', 'README.md', 'zeta.txt'])
    })

    test('the command opens the pane and describes the plugin', async ($, on) => {
      const seen = fakeWorld(on)
      await start($, surface)
      const text = await run($)
      expect(text).toContain('**VeroInserto** - *From tree to prompt.*')
      expect(text).toContain('- `ignore`: **.git, node_modules**')
      expect(seen.opened.length).toBe(1)
      expect(seen.listed).toEqual(['/repo'])
    })

    test('a stopped copy: @@ is the engine\'s, no pane, and the command answers the move', async ($, on) => {
      const seen = fakeWorld(on, { env: { VERO_TEST_ROOT: FOREIGN } })
      await start($, surface)
      expect(await typeAt($, '@', 1)).toEqual({ text: '@@', cursor: 2 })
      await seen.clock.advance(50)
      expect(seen.opened).toEqual([])
      expect(seen.listed).toEqual([])
      expect(await run($)).toContain('**VeroInserto is paused.**')
      expect(seen.opened).toEqual([])
    })

    test('a pane left open in a stopped copy: one dim line saying it is paused', async ($, on) => {
      const world: World = {}
      const seen = fakeWorld(on, world)
      opens = 1
      await start($, surface)
      await trigger($, seen)
      const pane = await mountPane($, surface)
      expect(await labels(pane)).toEqual(['▸ src/', 'Alpha.md', 'README.md', 'zeta.txt'])
      world.env = { VERO_TEST_ROOT: FOREIGN }
      await seen.clock.advance(10_000)
      await $.turn.start({ text: 'next', turnId: 'T2' })
      const lines = await pane.findAll({ type: 'Text' })
      expect(lines.map(one => one.text)).toEqual(['VeroInserto is paused: see the band above the prompt.'])
      expect(lines[0]?.props.dimColor).toBe(true)
    })
  })
}

describe('VeroScritto registering after this plugin', () => {
  test('VeroScritto registers its command in its session.start beneath this one: [ edit ] is drawn from the first open', async ($, on) => {
    const seen = fakeWorld(on, { registersAtStart: [SCRITTO_COMMAND] })
    opens = 1
    await start($, 'terminal')
    await trigger($, seen)
    const pane = await mountPane($, 'terminal')
    expect(await editButtons(pane)).toBe(3)
    await $.turn.start({ text: 'next', turnId: 'T2' })
    expect(await editButtons(pane)).toBe(3)
  })
})

// Another plugin closing VeroInserto's pane at a turn whose prompt asks for it: the close
// passes through this plugin's ui.close hook, as the person's close does.
const CLOSER: Plugin = {
  name: 'closer',
  register(on) {
    on('turn.start', async ($, e, next) => {
      if (e.text === 'close the tree') await $.ui.close({ id: 'vero-inserto' })
      return next(e)
    })
  },
}

describe('a copy stopped while the pane is up', () => {
  test('a close of the pane passes through: the kept draft is not filled into the box', { plugins: [CLOSER] }, async ($, on) => {
    const world: World = {}
    const seen = fakeWorld(on, world)
    opens = 1
    await start($, 'terminal')
    await trigger($, seen, 'see ')
    // moved mid-session: the next turn past the recheck finds the copy stopped
    world.env = { VERO_TEST_ROOT: FOREIGN }
    await seen.clock.advance(10_000)
    await $.turn.start({ text: 'next', turnId: 'T2' })
    expect(await run($)).toContain('**VeroInserto is paused.**')
    await $.turn.start({ text: 'close the tree', turnId: 'T3' })
    expect(seen.closed).toEqual(['vero-inserto'])
    expect(seen.filled).toEqual([])
  })
})
