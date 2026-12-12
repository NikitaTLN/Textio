# Textio

A very lightweight, fast, calm desktop editor for Markdown and other
Markdown-like formats (AsciiDoc, Org-mode, Djot, Textile, plain text).

Open it and you get a page of text, nothing else. Call up the preview, the
command palette, settings, themes, and fonts when you need them.

**Status:** everything in the first brief is built. [`PROMPT.md`](PROMPT.md) is
that brief; agent instructions are in [`AGENTS.md`](AGENTS.md). It is built and
measured on macOS so far; Linux and Windows builds are untested.

| Edit: the raw text, colored | View: the rendered document |
|---|---|
| ![The editor showing a Markdown file with its markup colored, in the dark Ink theme](docs/screenshots/edit.png) | ![The same file rendered, in the light Paper theme](docs/screenshots/view.png) |

![Focus mode and typewriter scrolling in the Night theme: only the paragraph with the cursor is bright, and it sits in the middle of the window](docs/screenshots/focus.png)

## Two modes

- **Edit:** the raw text, exactly as it is in the file. Nothing is rendered;
  the markup and the code blocks are only colored.
- **View:** the rendered document, for reading.

The small button in the top right corner switches between them: an eye opens
the view, code brackets go back to the text. So does `Ctrl+E`, and `Esc` leaves
the view. The button is the only control on screen; Settings → Appearance can
hide it.

| Format | Extensions |
|---|---|
| Markdown (CommonMark and GFM, footnotes, front matter, optional math) | `.md` `.markdown` `.mdown` |
| AsciiDoc | `.adoc` `.asciidoc` |
| Org-mode | `.org` |
| Djot | `.dj` `.djot` |
| Textile | `.textile` |
| Plain text | `.txt` and everything else |

## Settings

`Ctrl+,` opens the settings over the editor; `Esc` closes them. Every change
takes effect at once, in every open window, and each section has its own
**Reset to defaults**.

| Section | What you can set |
|---|---|
| Appearance | light, dark, or follow the system; which theme each of the two uses; zoom; padding at the sides and the top; the status line; the corner button |
| Fonts | font, size, line height, and letter spacing for the editor and the view; ligatures; the interface font |
| Writing | line wrapping, column width, line numbers, current-line highlight, tab width, tabs or spaces, spell check, smooth cursor, smooth scrolling, Vim keys, focus mode, typewriter scrolling |
| View | maximum width, math, front matter |
| Files | the format of new documents; autosave and its delay; clear the recent files |
| Shortcuts | a list of every shortcut |

They are stored in `settings.json` in the app's config folder
(`~/Library/Application Support/com.nikitatln.textio/` on macOS). A broken file
or a bad value never stops Textio from starting: that setting falls back to its
default.

## Fonts

Textio bundles no fonts. Until you choose one, the editor uses a wide, open
monospace font (Menlo on macOS, Cascadia Mono or Consolas on Windows, DejaVu
Sans Mono on Linux) and the view uses a book face (Charter on macOS, Sitka or
Cambria on Windows, Bitstream Charter or Noto Serif on Linux). In Settings → Fonts,
the editor, the view, and the interface each have a font picker: a searchable
list of the fonts installed on your computer, each shown in its own typeface,
with a filter for monospace fonts. You can also type the name of a font that
isn't in the list. If it isn't installed, Textio says so and uses the system
font.

## Themes

Sixteen themes are built in. Pick one for light mode and one for dark mode in
Settings → Appearance.

| Light | Dark |
|---|---|
| **Paper**: warm white, the default | **Ink**: charcoal, the default |
| **Sepia**: aged paper | **Contrast**: black and white, at least 7:1 for all text |
| **Mist**: cool blue-grey | **Night**: deep navy |
| **Meadow**: soft green | **Forest**: dark green |
| **Blossom**: pale rose | **Dusk**: purple with amber |
| **Claude Light**: cream with a clay accent | **Claude Dark**: warm charcoal with a clay accent |
| **Codex Light**: plain white and black | **Codex Dark**: neutral near-black |
| **VS Code Light**: the colors of Light+ | **VS Code Dark**: the colors of Dark+ |

The last six follow the look of the apps they are named after, so Textio can
sit next to them without standing out. Textio is not affiliated with any of
them.

**Edit themes…** there, or **Themes** in the command palette, opens the theme
editor:

- Duplicate any theme to start your own. Built-in themes are read-only.
- Every color has a picker and a hex field. A sample document next to them
  shows the editor and the view in the theme as you change it.
- Each text color shows its contrast with the background, and is marked when
  it is below 4.5:1.
- Changes save themselves. **Revert** goes back to the theme as it was when
  you selected it.
- Import and export themes as `.json` files to share them.

Your themes are files in `themes/` in the app's config folder. A theme file
that is broken or incomplete is not applied; Textio says what is wrong with it.

## From the terminal

```
textio                    start Textio
textio notes.md           open a file in the editor
textio --view notes.md    open it rendered, for reading
textio new-idea.md        a file that doesn't exist yet is created when you save
```

Each file opens in its own window. If the only window is still empty, the file
opens there. On macOS the command returns at once and hands the file to the
running app, so there is only ever one Textio in the Dock. You can also drop a
file on the Dock icon or pick Textio under Open With in Finder.

To get the command on macOS, link it once into a folder on your `PATH`:

```
ln -s /Applications/Textio.app/Contents/MacOS/textio ~/.local/bin/textio
```

On Linux and Windows the `textio` binary is the command.

## Goals

- Starts fast. Small bundle and binary.
- No tabs, toolbars, or sidebars. Every action is in a command palette (`Ctrl+K`).
- Light, dark, sepia, and high-contrast themes, plus a theme editor for your own themes.
- A font picker for the editor, view, and UI fonts.
- macOS, Linux, and Windows, built with Tauri 2.

## Shortcuts

On macOS, use Cmd instead of Ctrl.

| Action | Shortcut |
|---|---|
| Command palette: every action, searchable | `Ctrl+K` |
| Settings | `Ctrl+,` (on macOS also **Textio → Settings…**) |
| New | `Ctrl+N` |
| New window | `Ctrl+Shift+N` |
| Open | `Ctrl+O`, or drop a file on the window |
| Save | `Ctrl+S` |
| Save As | `Ctrl+Shift+S` |
| Switch between edit and view | `Ctrl+E` |
| Find | `Ctrl+F` |
| Replace | `Ctrl+H` (`Cmd+Option+F` on macOS) |
| Status line (format, words, cursor) | `Ctrl+/` |
| Zoom in, out, reset | `Ctrl +`, `Ctrl -`, `Ctrl 0` |

Only in the command palette: **Export as HTML…**, **Themes**, **Increase
Padding**, **Decrease Padding**, **Toggle Smooth Cursor**, **Toggle Smooth
Scrolling**, **Toggle Vim Keys**, **Toggle Focus Mode**, **Toggle Typewriter Scrolling**, **Toggle
Autosave**, **Format: …** to change the format of the open document, **Open
Recent: …** for the last 10 files, and **Clear Recent Files**.

With Vim keys on, the editor works like Vim's normal, insert, and visual modes,
and `:w`, `:q`, and `:wq` save and close.

Textio reopens the last file at the same cursor position, and asks before
closing a window with unsaved changes.

## Writing and files

- **Page width** follows the window in both modes. For a centered column,
  choose a limit of 20–400 characters in Settings → Writing or Settings → View.
  The two limits are independent. In `settings.json`, zero means full width.
  On upgrade, the old 72-character editor and 68-character view defaults
  become full width. Other limits stay as they were.
- **Padding** in Settings → Appearance sets the side and top insets in pixels.
  **Increase Padding** and **Decrease Padding** in the palette adjust the sides.
  Small windows keep room for text. The corner button and line numbers have
  their own space, even with zero padding.
- **Smooth motion** lets the cursor glide between nearby positions and fade
  as it blinks. Short keyboard moves scroll smoothly. Long jumps go straight
  to the destination. Both motion settings are on by default and respect the
  system's reduced motion preference.
- **Focus mode** dims every paragraph except the one you are in.
- **Typewriter scrolling** keeps the line you are typing in the middle of the
  window.
- **Autosave** saves a document that already has a file, a moment after you
  stop typing. It never asks for a name and never writes over a change made by
  another program.
- **Changed on disk:** if another program changes the open file, a quiet line
  offers to reload it. Nothing is reloaded on its own.
- **Export as HTML** writes the rendered document as one file with the current
  theme and fonts inside it, so it looks the same anywhere.

## Develop

You need Node, pnpm, Rust, and the
[Tauri 2 system dependencies](https://tauri.app/start/prerequisites/).

| Task | Command |
|---|---|
| Install | `pnpm install` |
| Run in dev mode | `pnpm tauri dev` |
| Frontend tests | `pnpm test` |
| Rust tests | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Release build | `pnpm tauri build` |
| Start-up JS size | `pnpm build && pnpm size` |
| Start time | `pnpm tauri build --no-bundle && pnpm measure` |
