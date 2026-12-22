# Changelog

## 1.1.1 - 2026-12-22

### Fixed

- **`@@` works after `/clear` and `/resume`.** It showed "VeroInserto could not do that."
  until Claude Code was restarted; now the tree opens on your project.
- **The `[ edit ]` buttons are there right after `/clear` and `/resume`** when VeroScritto
  is installed, without sending a prompt first.

## 1.1.0 - 2026-12-02

### New

- **Edit a file without leaving the tree.** With
  [VeroScritto](https://github.com/GomelHawk/VeroScritto), the small editor pane,
  installed, every file has an `[ edit ]` button beside it: a click opens the file in
  VeroScritto, and when you close the editor the tree is back where it was, your draft
  still waiting. VeroScritto is installed separately; without it there is no `[ edit ]`
  button.
- **Just type to filter.** The keys go to the filter line as the pane opens, so letters
  filter the whole project at once while Up and Down still walk the rows. Enter acts on
  the row under the cursor, which is highlighted.
- **Big trees fit.** The pane shows as many rows as fit, follows the cursor, says how many
  more are above and below, and scrolls with the wheel.
- **↻ reload** at the bottom reads the project again, for files made since the pane first
  opened.
- **The mouse works.** A click on a folder opens it, a click on a file pastes it. After a
  click in the rows, Right and Left reach `[ edit ]` (with VeroScritto), PgUp, PgDn, Home and End move by
  pages and to the ends, and ctrl+r reloads.

### Changed

- Your draft is on the pane's first line and the filter line under it.
- The terminal's Close button is gone: Esc closes the pane, the draft back as it was.
- When the keys are in the prompt while the pane is open, `/vero-inserto` or a click in
  the pane brings them back.
- A copy installed from somewhere else offers to remove the marketplace it came from only
  when that marketplace holds Vero plugins only.

### Fixed

- **After `/clear` the tree still shows your project.**
- **A name you cannot see is not pasted.** A file or folder name holding control, bidi,
  zero-width or other invisible format characters is drawn with them marked as `<U+XXXX>`, and a pick or `[ edit ]`
  on it shows a message instead. A path with a space is pasted as `@"path"`, so Claude
  Code reads all of it.
- **A folder with a very large number of files** keeps its first 20,000 entries, and the
  pane says so.
- **A paste into the editor opened from `[ edit ]`** goes to the editor, and the tree
  still comes back when the editor closes.
- A settings line naming a copy that is not installed no longer pauses the plugin.
- A session, a turn and `/clear` go on even when Claude Code cannot save the plugin's
  state; `/vero-inserto` is always there.
- A tree that cannot be drawn says so in one line, with **↻ reload** under it.

## 1.0.1 - 2026-10-20

### Fixed

- **The tree is indented in the desktop app too.** Folders and files sat flush left there;
  the terminal was fine.
- **The icon's frame matches the other Vero logos**, slate grey instead of white.

## 1.0.0 - 2026-10-20

From tree to prompt.

### New

- **`@@` opens your project tree** in a pane, with the keys. Walk it with the arrows, open
  folders, or type a few letters to filter every path in the project. Enter on a file or
  on a folder's `@` row puts `@path` into the prompt where the `@@` was, and the pane
  closes. Your draft waits in the pane meanwhile and comes back with the pick, or as it
  was on Esc.
- **It remembers where you were.** The next time the pane opens, the folder of your last
  pick is open and the focus is on its row.
- **`/vero-inserto`** opens the same pane and describes the plugin. Two options: `trigger`
  (what opens the pane, `@@` by default) and `ignore` (what the tree never shows,
  `.git, node_modules` by default).
- Nothing is written anywhere: the tree is read from the project and forgotten with the
  session.
- Installs from [VeroPlugins](https://github.com/GomelHawk/VeroPlugins), the one
  marketplace for every Vero plugin. A copy installed from anywhere else pauses and shows,
  above the prompt, the buttons that move it there.
