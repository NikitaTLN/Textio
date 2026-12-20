# Textio

Textio is a lightweight desktop editor for Markdown and other plain-text formats.
It opens to a quiet page for writing, with a toolbar for everything you need to
start. Turn on Zen mode and only your text is left, with the rendered view, file
explorer, searchable commands, and settings a shortcut away.

[Website](https://nikitatln.github.io/Textio/) · [GitHub Releases](https://github.com/NikitaTLN/Textio/releases) · [SHA-256 checksums](https://nikitatln.github.io/Textio/downloads/SHA256SUMS.txt)

## Download Textio 0.3.0

New in 0.3.0 — run [`textio .`](#from-the-terminal) to open the current
folder in the file explorer.

| Platform | Download | Installation |
|---|---|---|
| Windows x64 (Experimental) | [Download the EXE](https://nikitatln.github.io/Textio/downloads/Textio-Windows-x64-Setup.exe) | Run the installer and follow the prompts. The installer is unsigned, so Windows may show an unknown-publisher or SmartScreen warning. |
| macOS (Apple silicon) | [Download the DMG](https://nikitatln.github.io/Textio/downloads/Textio-macOS-arm64.dmg) | Open the disk image, drag **Textio** to **Applications**, and launch it from there. The app is ad hoc signed and unnotarized, so Gatekeeper may block the first launch. |

Windows support is experimental. The target for a warm start is under 300 ms.

To verify a download, run the command for your platform in the download folder
and compare its result with the matching line in
[SHA256SUMS.txt](https://nikitatln.github.io/Textio/downloads/SHA256SUMS.txt).

- **Windows PowerShell** — `Get-FileHash .\Textio-Windows-x64-Setup.exe -Algorithm SHA256`
- **macOS Terminal** — `shasum -a 256 Textio-macOS-arm64.dmg`

If Gatekeeper blocks Textio and you trust your download, try launching it once,
then look for **Open Anyway** under **System Settings → Privacy & Security**.
[Apple’s instructions](https://support.apple.com/en-us/102445).

## Start writing

1. Open a file with `Ctrl+O` or drop it onto the window. Start a blank document
   with `Ctrl+N` and save with `Ctrl+S`. On macOS, use Cmd in place of Ctrl.
2. Click the eye in the top right or press `Ctrl+E` to see the rendered document.
   Press `Esc` or `Ctrl+E` to return to the editor.
3. Press `Ctrl+K` to search the command palette. Open **Settings** with `Ctrl+,`
   to change the theme, fonts, or writing layout.
4. Select some text and click a toolbar button, such as **Highlight**, to format
   it. Press `Ctrl+.` for **Zen mode**, which puts the toolbar away, and again to
   bring it back. Choose which buttons you want in **Settings → Interface**.
5. Press `Ctrl+Shift+E` to open or close the file explorer. Choose **Open Folder…** in
   the command palette to browse a different folder.

| Edit in the Ink theme | Read in the Paper theme |
|---|---|
| ![Markdown source with syntax highlighting in the Textio editor](docs/screenshots/edit.png) | ![The same document rendered in Textio's reading view](docs/screenshots/view.png) |

<details>
<summary>Focus mode and typewriter scrolling</summary>

![The current paragraph stays bright and the cursor line stays centered in the Night theme](docs/screenshots/focus.png)

</details>

## Formats

Textio picks the format from the filename. Change it for the current document
from the **Format** menu on macOS or with **Format: …** in the command palette.

| Format | Extensions |
|---|---|
| Markdown (CommonMark and GFM, footnotes, front matter, math in Typst or LaTeX, Obsidian extras) | `.md`, `.markdown`, `.mdown` |
| AsciiDoc | `.adoc`, `.asciidoc` |
| Org-mode | `.org` |
| Djot | `.dj`, `.djot` |
| Textile | `.textile` |
| Plain text | `.txt` and other extensions |

### Math

Markdown documents can hold math, written the way [Typst](https://typst.app/docs/reference/math/)
does it: `$a^2 + b^2 = c^2$` in a line, and `$ sum_(k=1)^n k = (n(n+1))/2 $`,
with spaces inside the dollar signs, as a block. To write LaTeX instead, or to
turn math off, choose **Math** in the settings.

### Obsidian extras

Markdown documents can use what Obsidian adds to Markdown:

| Write | Get |
|---|---|
| `==text==` | Highlighted text |
| `%%text%%` | A comment that only shows in the editor |
| `> [!tip] Title` | A callout. Add `-` after the bracket to fold it |
| `[[Note]]`, `[[Note#Heading\|text]]` | A link to another note |
| `![[picture.png]]`, `![[picture.png\|300]]` | A picture, with a width if you like |

In an Obsidian vault, notes and pictures are found by name wherever they are.

## Shortcuts and settings

On macOS, all command palette actions are also in the system menu bar.
Use Cmd in place of Ctrl. Replace uses `Cmd+Option+F`.

| Action | Shortcut |
|---|---|
| Command palette | `Ctrl+K` |
| Settings | `Ctrl+,` |
| New / New window | `Ctrl+N` / `Ctrl+Shift+N` |
| Open | `Ctrl+O` |
| Toggle File Explorer | `Ctrl+Shift+E` |
| Save / Save As | `Ctrl+S` / `Ctrl+Shift+S` |
| Switch between edit and view | `Ctrl+E` |
| Bold / Italic / Highlight | `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+H` |
| Find / Replace | `Ctrl+F` / `Ctrl+H` |
| Zen mode | `Ctrl+.` |
| Toggle the status line | `Ctrl+/` |
| Zoom in / out / reset | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` |

- **Appearance and fonts.** Choose separate light and dark themes from 16
  built-ins, or duplicate one in **Themes** and edit, import, or export it as
  JSON. Choose installed fonts separately for the editor, view, and interface.
  Appearance also controls the page insets. Fresh settings use
  24 px at the sides and 32 px at the top. Saved insets carry over on upgrade.
  The corner button and line-number gutter have their own space.
- **Interface.** Zen mode leaves only your text. Without it, choose the toolbar's
  buttons one by one. The button that switches between edit and view and the
  status line have their own switches, so you can remove everything.
- **Writing.** Focus mode dims other paragraphs. Typewriter scrolling keeps your
  cursor line centered. **Line number gap** sets the space between line numbers
  and text from 0 to 64 px (12 px by default). You can set it even when line
  numbers are hidden. Both modes use the full available width by default.
  Set a 20–400 character limit independently in **Writing → Column width** and
  **View → Content width**. Nearby cursor moves and short scrolls glide, while
  distant jumps are instant. Smooth motion respects the system’s reduced-motion
  preference. Enable **Vim keys** for modal editing and `:w`, `:q`, and `:wq`.
- **Files.** Textio restores the last file and cursor position and asks before
  closing with unsaved changes. Find recent files in the command palette or
  under **File → Open Recent** on macOS.
  The file explorer stays beside the document while you browse and filter a
  folder, open files, or create and rename files and folders. Turn on
  **Show hidden files** in Settings to include hidden entries, or turn off the
  filter field to keep only the tree.
  Optional autosave saves files you’ve already named and pauses if the file
  changes on disk. A notice lets you reload it. Choose **Export as HTML…** to
  save the rendered document with the current theme, fonts, and view width.
  The view loads local images relative to the document. Save the HTML export
  beside the source document to keep those image references working.
- **Links.** In the view, web links open in your browser. A link to another
  document Textio can open, such as `[setup](docs/setup.md)`, opens it in a new
  window. Links to other kinds of files show a notice instead.

Settings apply immediately and each section can be reset. Textio stores them in
`settings.json` and custom themes in `themes/` in its app config folder
(`~/Library/Application Support/com.nikitatln.textio/` on macOS).

## From the terminal

Run `textio .` to browse the current folder in the file explorer, or
`textio "My notes"` to open another folder. Run `textio notes.md` to edit a file
or `textio --view notes.md` to open it for reading. If the path doesn't exist,
Textio creates a file when you save the document.

On macOS, with Textio in Applications and `~/.local/bin` on your `PATH`:

```sh
mkdir -p ~/.local/bin
ln -s /Applications/Textio.app/Contents/MacOS/textio ~/.local/bin/textio
```

On Windows, add the folder containing `textio.exe` to your user `Path`
and open a new terminal. On Linux, put the `textio` binary on your `PATH`.

## Develop

Install Node.js, pnpm, Rust, and the
[Tauri 2 system dependencies](https://tauri.app/start/prerequisites/).
The [product brief](PROMPT.md) and [repository guide](AGENTS.md) describe the
project and its performance budgets.

| Task | Command |
|---|---|
| Install dependencies | `pnpm install` |
| Run the desktop app in dev mode | `pnpm tauri dev` |
| Frontend tests | `pnpm test` |
| Rust tests | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Release build | `pnpm tauri build` |
| Startup JavaScript size | `pnpm build && pnpm size` |
| Startup time | `pnpm tauri build --no-bundle && pnpm measure` |

## Refresh the downloads

Update the version in this README and [the website](site/index.html) with the
app version. Run the [installer workflow](.github/workflows/installers.yml)
on the release commit or push a `v*` tag from `main`. Download both installers
from the same successful run for that commit. In their folder, run

```sh
shasum -a 256 Textio-Windows-x64-Setup.exe Textio-macOS-arm64.dmg > SHA256SUMS.txt
```

Attach both installers and `SHA256SUMS.txt` to the corresponding GitHub
Release before publishing it as the latest stable release.

In **Settings → Pages**, set the source to **GitHub Actions**. In
**Settings → Environments → github-pages**, allow deployments from `main`.
Publishing a stable release refreshes the site automatically. After replacing
release assets or enabling Pages, run **Pages** on `main` from the Actions tab.
The workflow publishes `site/` and both downloads together after verifying
their checksums.
