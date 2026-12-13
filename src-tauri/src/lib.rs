mod cli;
mod config;
mod explorer;
mod fonts;

use serde_json::Value;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::utils::config::{AppDirectoriesOverride, AppDirectoryOverrides};
use tauri::webview::Color;
use tauri::{AppHandle, State, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_window_state::StateFlags;

struct Startup {
    started: Instant,
    /// Set by `--measure-startup`: log the start time and quit.
    measure: bool,
}

/// Files the OS asked a running Textio to open, until a window takes them.
#[derive(Default)]
struct Pending(Mutex<VecDeque<Value>>);

#[tauri::command(async)]
fn read_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|err| match err.kind() {
        // The page tells this one apart: a missing file can be a new document.
        std::io::ErrorKind::NotFound => "not found".into(),
        _ => err.to_string(),
    })
}

/// When the file was last changed, in milliseconds since 1970, or nothing when
/// it can't be read. The page compares this to notice changes made elsewhere.
#[tauri::command(async)]
fn file_modified(path: String) -> Option<u64> {
    let changed = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(changed.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

/// Whether `path` is a file, not a folder or nothing. A link in the view asks
/// first, because opening a path that isn't there would start a new file.
#[tauri::command(async)]
fn is_file(path: String) -> bool {
    std::path::Path::new(&path).is_file()
}

#[tauri::command(async)]
fn write_file(path: String, text: String) -> Result<(), String> {
    std::fs::write(path, text).map_err(|err| err.to_string())
}

#[tauri::command(async)]
fn save_session(app: AppHandle, session: Value) -> Result<(), String> {
    config::save(&config::dir(&app), "session.json", &session).map_err(|err| err.to_string())
}

/// Saves the settings and tells the other windows, so they all show the same.
#[tauri::command(async)]
fn save_settings(window: WebviewWindow, settings: Value) -> Result<(), String> {
    use tauri::{Emitter, Manager};
    let app = window.app_handle();
    for label in app.webview_windows().keys().filter(|label| *label != window.label()) {
        let _ = app.emit_to(label, "settings-saved", &settings);
    }
    config::save(&config::dir(app), "settings.json", &settings).map_err(|err| err.to_string())
}

/// The installed fonts. Async, so the scan runs off the main thread.
#[tauri::command(async)]
fn list_fonts() -> &'static [Value] {
    fonts::list()
}

#[tauri::command(async)]
fn list_themes(app: AppHandle) -> Vec<Value> {
    config::list_themes(&config::dir(&app))
}

#[tauri::command(async)]
fn load_theme(app: AppHandle, id: String) -> Result<Value, String> {
    config::load_theme(&config::dir(&app), &id)
}

/// Saves a custom theme and tells the other windows, which may be using it.
#[tauri::command(async)]
fn save_theme(window: WebviewWindow, theme: Value) -> Result<(), String> {
    use tauri::{Emitter, Manager};
    let app = window.app_handle();
    config::save_theme(&config::dir(app), &theme)?;
    for label in app.webview_windows().keys().filter(|label| *label != window.label()) {
        let _ = app.emit_to(label, "theme-saved", &theme["id"]);
    }
    Ok(())
}

#[tauri::command(async)]
fn delete_theme(app: AppHandle, id: String) -> Result<(), String> {
    config::delete_theme(&config::dir(&app), &id)
}

/// Opens another window: empty, or on the file in `request`.
#[tauri::command(async)]
fn new_window(app: AppHandle, request: Option<Value>) -> Result<(), String> {
    open_window(&app, false, false, false, request).map_err(|err| err.to_string())
}

/// The next file the OS asked Textio to open, if any.
#[tauri::command]
fn take_open_request(pending: State<Pending>) -> Option<Value> {
    pending.0.lock().unwrap().pop_front()
}

/// Opens an editor window. `restore` reopens the last file; `request` opens another one.
fn open_window(app: &AppHandle, first: bool, measure: bool, restore: bool, request: Option<Value>) -> tauri::Result<()> {
    static OPENED: AtomicUsize = AtomicUsize::new(1);
    let label = match first {
        true => "main".to_owned(),
        false => format!("main-{}", OPENED.fetch_add(1, Ordering::Relaxed)),
    };
    let boot = config::boot(&config::dir(app), measure, restore, request);
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::default())
        .title("Textio")
        .inner_size(880.0, 720.0)
        .min_inner_size(320.0, 240.0)
        .visible(false)
        .background_color(boot.background(false))
        .initialization_script(&boot.script)
        // The window only ever shows the app itself. Links go to the system browser.
        .on_navigation(|url| matches!(url.host_str(), Some("localhost" | "tauri.localhost")))
        .build()?;
    // Only an existing window can say which theme the OS is in. Fix the
    // background before anything is on screen, then show the window at
    // once: the page paints into a window that already has its color.
    if window.theme().is_ok_and(|theme| theme == Theme::Dark) {
        let _ = window.set_background_color(Some(boot.background(true)));
    }
    window.show()?;
    window.set_focus()
}

#[tauri::command]
fn set_background(window: WebviewWindow, color: String) {
    if let Some((r, g, b)) = config::parse_hex(&color) {
        let _ = window.set_background_color(Some(Color(r, g, b, 255)));
    }
}

#[tauri::command]
fn startup_done(app: AppHandle, startup: State<Startup>) {
    if startup.measure {
        let epoch = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis());
        println!("startup_ms={} ready_epoch_ms={epoch}", startup.started.elapsed().as_millis());
        app.exit(0);
    }
}

/// macOS always has a menu bar, and its Edit menu is what makes Cmd+C and
/// Cmd+V work. This is the smallest standard one. Quit closes the windows
/// instead of ending the process, so each can ask about unsaved changes, and
/// Settings is where a Mac user looks for it.
#[cfg(target_os = "macos")]
fn mac_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem as Item, Submenu};
    let quit = MenuItem::with_id(app, "quit", "Quit Textio", true, Some("Cmd+Q"))?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, Some("Cmd+,"))?;
    let line = Item::separator(app)?;
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                "Textio",
                true,
                &[
                    &Item::about(app, None, None)?,
                    &line,
                    &settings,
                    &line,
                    &Item::hide(app, None)?,
                    &Item::hide_others(app, None)?,
                    &Item::show_all(app, None)?,
                    &line,
                    &quit,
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
                ],
            )?,
            &Submenu::with_items(
                app,
                "Window",
                true,
                &[
                    &Item::minimize(app, None)?,
                    &Item::maximize(app, None)?,
                    &Item::fullscreen(app, None)?,
                    &line,
                    &Item::close_window(app, None)?,
                ],
            )?,
        ],
    )
}

/// Run from a terminal, the app inside Textio.app hands the request to macOS
/// and returns at once. macOS starts Textio, or passes the file to the one
/// already running, so there is never a second copy in the Dock.
#[cfg(target_os = "macos")]
fn hand_to_macos(cli: &cli::Cli) -> bool {
    use std::io::IsTerminal;
    if cli.measure || cli.await_open || !std::io::stdin().is_terminal() {
        return false;
    }
    let exe = std::env::current_exe().and_then(|exe| exe.canonicalize());
    let Some(bundle) = exe.ok().and_then(|exe| Some(exe.ancestors().nth(3)?.to_owned())) else {
        return false;
    };
    if bundle.extension().is_none_or(|ext| ext != "app") {
        return false; // a plain binary, as in development: just run it
    }
    let mut open = std::process::Command::new("open");
    open.arg("-a").arg(bundle);
    if let Some(url) = cli.open.as_ref().and_then(cli::to_url) {
        open.arg(url).args(["--args", "--await-open"]);
    }
    open.status().is_ok_and(|status| status.success())
}

/// The window the user is working in.
#[cfg(target_os = "macos")]
fn front_window(app: &AppHandle) -> Option<WebviewWindow> {
    use tauri::Manager;
    let windows = app.webview_windows();
    let focused = windows.values().find(|window| window.is_focused().unwrap_or(false));
    focused.or_else(|| windows.values().next()).cloned()
}

/// A file dropped on the Dock icon, opened from Finder, or sent by `textio file`.
#[cfg(target_os = "macos")]
fn opened(app: &AppHandle, urls: &[tauri::Url]) {
    use tauri::{Emitter, Manager};
    app.state::<Pending>().0.lock().unwrap().extend(urls.iter().filter_map(cli::from_url));
    // One window decides: it takes the file if it is empty, or opens a new window.
    // If no page is listening yet, it asks for pending files when it starts.
    if let Some(window) = front_window(app) {
        let _ = app.emit_to(window.label(), "open-request", ());
        let _ = window.set_focus();
    }
}

pub fn run(started: Instant) {
    let cwd = std::env::current_dir().unwrap_or_default();
    let cli = match cli::parse(std::env::args().skip(1), &cwd) {
        Ok(cli) => cli,
        Err(cli::Exit(text, code)) => {
            print!("{text}");
            std::process::exit(code);
        }
    };
    #[cfg(target_os = "macos")]
    if hand_to_macos(&cli) {
        return;
    }
    let cli::Cli { open, measure, await_open } = cli;
    let config_dir = config::dir_override();
    let measurement_dir = if measure && config_dir.is_none() {
        let timestamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
        let dir = std::env::temp_dir().join(format!("textio-measure-{}-{timestamp}", std::process::id()));
        std::fs::create_dir(&dir).expect("could not create the startup measurement directory");
        Some(dir)
    } else {
        None
    };
    let mut context = tauri::generate_context!();
    if let Some(dir) = config_dir.or_else(|| measurement_dir.clone()) {
        // The window-state plugin resolves its path through Tauri before our setup runs.
        let dir = std::path::absolute(dir).expect("could not resolve the Textio config directory");
        context.config_mut().app.app_directories_override = Some(AppDirectoriesOverride::Directories(
            AppDirectoryOverrides { config: Some(dir), ..Default::default() },
        ));
    }
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            // The window is shown by hand in `setup`, so its visibility isn't restored.
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .build(),
        )
        .manage(Startup { started, measure })
        .manage(Pending::default())
        .invoke_handler(tauri::generate_handler![
            read_file,
            write_file,
            file_modified,
            is_file,
            explorer::explorer_list,
            explorer::explorer_walk,
            explorer::explorer_create_file,
            explorer::explorer_create_folder,
            explorer::explorer_rename,
            save_session,
            save_settings,
            list_fonts,
            list_themes,
            load_theme,
            save_theme,
            delete_theme,
            new_window,
            take_open_request,
            set_background,
            startup_done
        ]);
    #[cfg(target_os = "macos")]
    let builder = builder
        .enable_macos_default_menu(false)
        .menu(mac_menu)
        .on_menu_event(|app, event| {
            use tauri::{Emitter, Manager};
            if event.id() == "quit" {
                for window in app.webview_windows().values() {
                    let _ = window.close();
                }
            } else if event.id() == "settings" {
                if let Some(window) = front_window(app) {
                    let _ = app.emit_to(window.label(), "open-settings", ());
                }
            }
        });
    builder
        .setup(move |app| {
            let restore = open.is_none() && !await_open;
            Ok(open_window(app.handle(), true, measure, restore, open)?)
        })
        .build(context)
        .expect("error while starting Textio")
        .run(move |_app, event| {
            if let (tauri::RunEvent::Exit, Some(dir)) = (&event, &measurement_dir) {
                let _ = std::fs::remove_dir_all(dir);
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                opened(_app, &urls);
            }
        });
}
