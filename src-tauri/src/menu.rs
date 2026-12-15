use serde_json::Value;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem as Item, Submenu};
use tauri::{AppHandle, Emitter, Manager, Wry};

const FORMATS: &[&str] = &[
    "Markdown",
    "AsciiDoc",
    "Org-mode",
    "Djot",
    "Textile",
    "Plain text",
];
const RECENT_PREFIX: &str = "recent:";
const CLEAR_RECENT: &str = "Clear Recent Files";
const QUIT: &str = "quit";

struct Checked {
    item: CheckMenuItem<Wry>,
    setting: &'static str,
    default: bool,
}

struct MacMenu {
    checks: Vec<Checked>,
    recent: Submenu<Wry>,
}

pub fn install(app: &AppHandle, settings: &Value, recent_files: &[String]) -> tauri::Result<()> {
    let mut checks = Vec::new();
    let action = |id, label, key| MenuItem::with_id(app, id, label, true, key);
    let mut toggle = |id, label, key, setting: &'static str, default| {
        let checked = settings[setting].as_bool().unwrap_or(default);
        let item = CheckMenuItem::with_id(app, id, label, true, checked, key)?;
        checks.push(Checked {
            item: item.clone(),
            setting,
            default,
        });
        Ok::<_, tauri::Error>(item)
    };
    let line = Item::separator(app)?;
    let recent = Submenu::new(app, "Open Recent", true)?;
    fill_recent(app, &recent, recent_files)?;
    let format = Submenu::new(app, "Format", true)?;
    for name in FORMATS {
        format.append(&MenuItem::with_id(
            app,
            format!("Format: {name}"),
            name,
            true,
            None::<&str>,
        )?)?;
    }

    let menu = Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                "Textio",
                true,
                &[
                    &Item::about(app, None, None)?,
                    &line,
                    &action("Settings", "Settings…", Some("Cmd+,"))?,
                    &line,
                    &Item::hide(app, None)?,
                    &Item::hide_others(app, None)?,
                    &Item::show_all(app, None)?,
                    &line,
                    &MenuItem::with_id(app, QUIT, "Quit Textio", true, Some("Cmd+Q"))?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "File",
                true,
                &[
                    &action("New", "New", Some("Cmd+N"))?,
                    &action("New Window", "New Window", Some("Cmd+Shift+N"))?,
                    &action("Open…", "Open…", Some("Cmd+O"))?,
                    &action("Open Folder…", "Open Folder…", None)?,
                    &recent,
                    &line,
                    &action("Save", "Save", Some("Cmd+S"))?,
                    &action("Save As…", "Save As…", Some("Cmd+Shift+S"))?,
                    &action("Export as HTML…", "Export as HTML…", None)?,
                    &toggle("Toggle Autosave", "Autosave", None, "autosave", false)?,
                    &line,
                    &Item::close_window(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &Item::undo(app, None)?,
                    &Item::redo(app, None)?,
                    &line,
                    &Item::cut(app, None)?,
                    &Item::copy(app, None)?,
                    &Item::paste(app, None)?,
                    &Item::select_all(app, None)?,
                    &line,
                    &action("Find", "Find", Some("Cmd+F"))?,
                    &action("Replace", "Replace", Some("Cmd+Alt+F"))?,
                    &line,
                    &toggle("Toggle Vim Keys", "Vim Keys", None, "vimKeys", false)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Text",
                true,
                &[
                    &action("Bold", "Bold", Some("Cmd+B"))?,
                    &action("Italic", "Italic", Some("Cmd+I"))?,
                    &action("Strikethrough", "Strikethrough", None)?,
                    &action("Highlight", "Highlight", Some("Cmd+Shift+H"))?,
                    &action("Inline Code", "Inline Code", None)?,
                    &action("Hidden Comment", "Hidden Comment", None)?,
                    &line,
                    &action("Heading 1", "Heading 1", None)?,
                    &action("Heading 2", "Heading 2", None)?,
                    &action("Heading 3", "Heading 3", None)?,
                    &action("Normal Text", "Normal Text", None)?,
                    &line,
                    &action("Bullet List", "Bullet List", None)?,
                    &action("Numbered List", "Numbered List", None)?,
                    &action("Task List", "Task List", None)?,
                    &action("Quote", "Quote", None)?,
                    &line,
                    &action("Insert Link", "Insert Link", None)?,
                    &action("Insert Image…", "Insert Image…", None)?,
                    &action("Insert Table", "Insert Table", None)?,
                    &action("Insert Code Block", "Insert Code Block", None)?,
                    &action("Insert Math", "Insert Math", None)?,
                    &action("Insert Callout", "Insert Callout", None)?,
                    &action("Insert Horizontal Line", "Insert Horizontal Line", None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "View",
                true,
                &[
                    &action(
                        "Switch Between Edit and View",
                        "Switch Between Edit and View",
                        Some("Cmd+E"),
                    )?,
                    &action("Command Palette", "Command Palette", Some("Cmd+K"))?,
                    &action("Themes", "Themes…", None)?,
                    &line,
                    &action(
                        "Toggle File Explorer",
                        "File Explorer",
                        Some("Cmd+Shift+E"),
                    )?,
                    &action(
                        "Reveal Current File in Explorer",
                        "Reveal Current File in Explorer",
                        None,
                    )?,
                    &line,
                    &toggle("Toggle Zen Mode", "Zen Mode", Some("Cmd+."), "zen", false)?,
                    &toggle(
                        "Toggle Status Line",
                        "Status Line",
                        Some("Cmd+/"),
                        "statusLine",
                        false,
                    )?,
                    &toggle("Toggle Focus Mode", "Focus Mode", None, "focusMode", false)?,
                    &toggle(
                        "Toggle Typewriter Scrolling",
                        "Typewriter Scrolling",
                        None,
                        "typewriter",
                        false,
                    )?,
                    &toggle(
                        "Toggle Smooth Cursor",
                        "Smooth Cursor",
                        None,
                        "smoothCursor",
                        true,
                    )?,
                    &toggle(
                        "Toggle Smooth Scrolling",
                        "Smooth Scrolling",
                        None,
                        "smoothScrolling",
                        true,
                    )?,
                    &line,
                    &action("Zoom In", "Zoom In", Some("Cmd+="))?,
                    &action("Zoom Out", "Zoom Out", Some("Cmd+-"))?,
                    &action("Reset Zoom", "Actual Size", Some("Cmd+0"))?,
                    &action("Increase Padding", "Increase Padding", None)?,
                    &action("Decrease Padding", "Decrease Padding", None)?,
                    &line,
                    &Item::fullscreen(app, Some("Enter Full Screen"))?,
                ],
            )?,
            &format,
            &Submenu::with_items(
                app,
                "Window",
                true,
                &[&Item::minimize(app, None)?, &Item::maximize(app, None)?],
            )?,
        ],
    )?;
    app.set_menu(menu)?;
    app.manage(MacMenu { checks, recent });
    Ok(())
}

fn fill_recent(app: &AppHandle, submenu: &Submenu<Wry>, paths: &[String]) -> tauri::Result<()> {
    let clear = MenuItem::with_id(
        app,
        CLEAR_RECENT,
        CLEAR_RECENT,
        !paths.is_empty(),
        None::<&str>,
    )?;
    while submenu.remove_at(0)?.is_some() {}
    for path in paths {
        let name = path
            .rsplit('/')
            .next()
            .filter(|name| !name.is_empty())
            .unwrap_or(path);
        let ambiguous = paths
            .iter()
            .filter(|other| other.rsplit('/').next() == Some(name))
            .count()
            > 1;
        // Muda interprets single ampersands as mnemonics, even on macOS.
        let label = (if ambiguous { path } else { name }).replace('&', "&&");
        let item = MenuItem::with_id(
            app,
            format!("{RECENT_PREFIX}{path}"),
            label,
            true,
            None::<&str>,
        )?;
        submenu.append(&item)?;
    }
    if !paths.is_empty() {
        submenu.append(&Item::separator(app)?)?;
    }
    submenu.append(&clear)
}

pub fn update_recent(app: &AppHandle, paths: Vec<String>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Err(err) = fill_recent(&handle, &handle.state::<MacMenu>().recent, &paths) {
            eprintln!("textio: could not update Open Recent: {err}");
        }
    });
}

pub fn update_checks(app: &AppHandle, settings: Value) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        for check in &handle.state::<MacMenu>().checks {
            let checked = settings[check.setting].as_bool().unwrap_or(check.default);
            if check.item.is_checked().ok() != Some(checked) {
                let _ = check.item.set_checked(checked);
            }
        }
    });
}

pub fn selected(app: &AppHandle, id: &str) {
    if id == QUIT {
        // Close each window through its normal unsaved-changes check.
        for window in app.webview_windows().values() {
            let _ = window.close();
        }
    } else if let Some(window) = super::front_window(app) {
        let selection = if let Some(path) = id.strip_prefix(RECENT_PREFIX) {
            serde_json::json!({ "path": path })
        } else {
            serde_json::json!({ "action": id })
        };
        let _ = app.emit_to(window.label(), "menu-action", selection);
    }
}
