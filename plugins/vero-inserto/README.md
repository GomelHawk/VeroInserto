<p align="center">
  <img src="https://raw.githubusercontent.com/GomelHawk/VeroInserto/main/assets/horizontal-logo.png"
       alt="VeroInserto - From tree to prompt."
       width="600">
</p>

<p align="center">
  <a href="https://github.com/GomelHawk/VeroInserto/actions/workflows/ci.yml"><img src="https://github.com/GomelHawk/VeroInserto/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/GomelHawk/VeroInserto/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/Claude%20Code-plugin-8a63d2.svg" alt="Claude Code plugin">
</p>

To point Claude at a file you type `@` and its path. The built-in list that opens on `@`
finds a file by name, but when you only know roughly where something is, or want a whole
folder, you end up typing paths from memory.

VeroInserto adds a second way: type `@@` and a pane shows your project as a tree. Open
folders, walk it with the arrow keys or type a few letters to filter, press Enter on a
file or a folder, and `@its/path` lands in your prompt right where you were typing. The
pane closes and you go on writing.

<p align="center">
  <img src="https://raw.githubusercontent.com/GomelHawk/VeroInserto/main/assets/promo.png"
       alt="VeroInserto at work in Claude Code"
       width="840">
</p>

## What you get

- **`@@` opens the tree**, wherever you are in the prompt, and the keys go to it. Your
  draft waits meanwhile, shown in the pane, and comes back with the path you picked where
  the `@@` was, as `@path` (`@"path"` when it holds a space), the form Claude Code reads.
- **A real tree.** Folders first, then files, A to Z. Open a folder to see inside; its
  first row pastes the folder itself, as `@folder/`.
- **A filter.** Type in the box at the top and every matching path in the project is
  listed; Enter pastes the first one.
- **Keyboard first.** Up and Down walk the rows, Enter picks, Esc closes with nothing
  pasted. The mouse works too.
- **It remembers where you were.** The next time the pane opens, the folder of your last
  pick is open and the cursor is on it.
- **Nothing written anywhere.** The tree is read from your project and forgotten when the
  session ends.

## Install

Two commands, typed inside Claude Code. Type the first, press Enter and wait for
`✔ Successfully added marketplace: vero-plugins`, then type the second:

```
/plugin marketplace add GomelHawk/VeroPlugins
```

```
/plugin install vero-inserto@vero-plugins
```

Then restart Claude Code. If you already added VeroPlugins for another Vero plugin, only
the second command is needed. There is nothing to configure and no API key involved.

> Type each line on its own. If a panel appears asking for a `marketplace source`, it
> wants only `GomelHawk/VeroPlugins` and nothing else on the line.

Prefer a terminal? The same two commands work there, back to back:

```bash
claude plugin marketplace add GomelHawk/VeroPlugins
claude plugin install vero-inserto@vero-plugins
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then
**Plugins**, **Add marketplace** with `GomelHawk/VeroPlugins`, then **Add plugin**.

To check it took, type `/vero-inserto`: it describes the plugin.

**Only from VeroPlugins.** VeroInserto works only when installed from VeroPlugins. A copy
installed from anywhere else pauses and shows, above the prompt, the buttons that move
it here: press them one after another, pressing Enter after each, then restart Claude
Code. VeroInserto keeps no data of its own, so nothing is lost on the way.

<details>
<summary>Installing from a copy of this repository</summary>

```bash
git clone https://github.com/GomelHawk/VeroInserto
cd VeroInserto
./install.sh                                    # for you, in every project
./install.sh --scope project ~/work/our-app     # for everyone who works in our-app
```

`install.sh` checks the plugin and installs it from VeroPlugins. `--scope project DIR`
writes VeroInserto into `DIR/.claude/settings.json` - VeroPlugins and the plugin, never the
path of your copy - so once that file is committed, everyone who trusts the folder gets
VeroInserto without installing anything themselves. `--scope local DIR` does the same in
`DIR/.claude/settings.local.json`, for you alone. Without a copy of the repository, the
same team install is two commands run inside that project:

```bash
claude plugin marketplace add GomelHawk/VeroPlugins --scope project
claude plugin install vero-inserto@vero-plugins --scope project
```
</details>

## Using it

**Type `@@`** anywhere in the prompt. Your draft leaves the prompt box for a moment and the
pane opens above the prompt (beside the conversation in a wide fullscreen terminal), with
the keys, your draft on its first line with a mark where the `@@` was, and the filter
line under it:

```
╭ VeroInserto ──────────────────────────────────────────────╮
│ draft: fix the test in ▮                                  │
│ type to filter the whole tree                             │
│ ▸ src/                                                    │
│ ▸ tests/                                                  │
│   package.json [ edit ]                                   │
│   README.md [ edit ]                                      │
│ ↻ reload                                                  │
╰───────────────────────────────────────────────────────────╯
```

**Walk it** with Up and Down: the row under the cursor is highlighted. Enter on a folder
opens it; its first row pastes the folder itself, the rows under it are its files and
folders:

```
│ ▾ src/                                                    │
│   @ src/                                                  │
│   ▸ lib/                                                  │
│     app.ts [ edit ]                                       │
```

**Enter on a file**, or on an `@ folder/` row, puts your draft back with the path where the
`@@` was, and closes the pane. A file becomes `@src/app.ts `, a folder `@src/ `, with a
space after it so you can keep typing. Claude Code reads these the same way as a path you
typed after `@` yourself: the file is given to Claude, a folder is listed for it. The
cursor lands at the end of the prompt; with `@@` typed mid-sentence, move it back. A click
on a name does the same as Enter there: a folder opens, a file is pasted.

**Edit beside a file**: with [VeroScritto](https://github.com/GomelHawk/VeroScritto)
installed, the micro editor pane for changing a couple of words without asking Claude,
every file has an `[ edit ]` button, and a click on it opens the file in VeroScritto. (After a click anywhere in the rows,
Right and Left also move the cursor onto the button and back, and Enter there edits.) The tree closes, the editor opens over
the file with the keys, and when you close the editor the tree is back where it was, your
draft still waiting on its line. VeroScritto is installed separately
(`/plugin install vero-scritto@vero-plugins`); without it there is no `[ edit ]` button.

**Filter** instead of walking: just type. Every path in the project that holds the letters
is listed, folders with a slash after them, and the filter line shows what you typed. Enter
pastes the row under the cursor. Several words match paths holding all of them (`lib ts`).
Backspace edits the filter; clear it to get the tree back.

**A tall tree** shows as many rows as fit, the window following the cursor, with `↑ 12
more` and `↓ 30 more` under the rows. The wheel moves the rows too. **↻ reload** at the
bottom, a click on it, reads the project again, for files made since the pane first
opened; after a click in the rows, ctrl+r does the same, and PgUp, PgDn, Home and End move
by pages and to the ends.

**Esc closes** the pane and puts your draft back as it was. Typing in the prompt box while
the pane is up does the same: the draft comes back with that key where the `@@` was, and
the pane closes. If the keys are in the prompt while the pane is still open,
`/vero-inserto` or a click in the pane brings them back.

**Next time** the pane opens with the folder of your last pick open and the cursor on its
row, so a second file from the same place is a few keys away. After a pick at the top
level, the cursor starts at the top. Open folders and the filter stay as you left them for
the rest of the session; a new session starts afresh.

**Another trigger.** `@@` is the default. If you type `@@` in your prompts for other
reasons, set the `trigger` option to another two to four characters, `@#` say; the pane
then opens on those, and `@@` is left alone.

**`/vero-inserto`** opens the same pane and describes the plugin. It is also the way in
when the pane has no room: on a narrow terminal a pane opened by `@@` waits unseen and a
message says so, while the command's pane is shown at any width.

| Key | What it does |
| :-- | :-- |
| Up, Down | the row above or below |
| Enter | open or close a folder; paste a file or an `@ folder/` row |
| letters, Backspace | filter the whole project; clear the filter for the tree |
| Esc | close the pane, the draft back as it was |
| a click | on a folder: opens it; on a file: pastes it; on `[ edit ]` (with VeroScritto): the editor; on `↻ reload`: reads the project again |
| after a click in the rows | Right and Left onto `[ edit ]` and back (with VeroScritto); PgUp, PgDn, Home, End; ctrl+r |

**What the tree shows.** Everything in the project folder, hidden files included, except
the names in the `ignore` option: `.git` and `node_modules` by default. Links are left
out. The filter reads the whole project the first time it is used, up to 20,000 entries;
past that it searches what was read and the pane says so. A name holding a character
that does not show (a control, bidi, zero-width or other format character) is drawn
with each such character as `<U+XXXX>` and is neither pasted nor opened; a message says
why.

## Options

Change them in `/config`. `/vero-inserto` shows their current values.

| Option | Default | What it does |
| :-- | :-- | :-- |
| `trigger` | `@@` | What opens the pane when typed in the prompt: two to four characters, no spaces |
| `ignore` | `.git, node_modules` | Folder and file names the tree never shows, separated by commas |

## Updating

Nothing updates by itself, and Claude Code will not tell you a new version exists. New
versions are announced at
[github.com/GomelHawk/VeroInserto/releases](https://github.com/GomelHawk/VeroInserto/releases);
watch the repository if you want an email.

Inside Claude Code, one command at a time, same as installing:

```
/plugin marketplace update vero-plugins
```

```
/plugin update vero-inserto@vero-plugins
```

Then restart Claude Code. From a terminal, where you can run them back to back:

```bash
claude plugin marketplace update vero-plugins
claude plugin update vero-inserto@vero-plugins
```

`claude plugin list` shows which version you have.

## Uninstalling

Inside Claude Code:

```
/plugin uninstall vero-inserto@vero-plugins
```

or, from a clone, `./uninstall.sh` (`./uninstall.sh --scope project ~/work/our-app` for a
project install). VeroInserto writes no files anywhere; nothing is left behind. The
VeroPlugins marketplace stays registered for your other Vero plugins.

## Good to know

| | |
| :-- | :-- |
| `@@` does nothing | A copy installed from another marketplace is paused: see the band above the prompt. Or a third `@` was typed: `@@@` stays as it is. Or the `trigger` option is set to something else. |
| The prompt box went empty | Your draft is in the pane's first line and comes back with the pick, or as it was on Esc. |
| The pane opened but the keys stay at the prompt | Something else held them: a dialog, a button in the band above the prompt, another pane. `/vero-inserto` or a click in the pane brings them. |
| "no room for the tree pane" | The terminal is too narrow for a pane opened by `@@`. Type `/vero-inserto`, or widen the terminal. |
| A folder is missing | Its name is in the `ignore` option, or it is a link. |
| The filter misses files | The project has more than 20,000 entries; the filter searches the first 20,000 read. Open the folder in the tree instead. |
| The pane shows beside another plugin's pane | Open panes share one frame as tabs; a click on a tab, or Tab and Enter, switches. Esc closes only the tree. |

## Requirements

Claude Code with plugin support, in the terminal or the desktop app. Nothing else to install.

## Contributing

How to test changes, what CI checks and how releases reach users are in
[CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
