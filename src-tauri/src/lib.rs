mod config;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::webview::Color;
use tauri::{AppHandle, State, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_window_state::StateFlags;

struct Startup {
    started: Instant,
    /// Set by `--measure-startup`: log the start time and quit.
    measure: bool,
}

#[tauri::command(async)]
fn read_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|err| err.to_string())
}

#[tauri::command(async)]
fn write_file(path: String, text: String) -> Result<(), String> {
    std::fs::write(path, text).map_err(|err| err.to_string())
}

#[tauri::command(async)]
fn save_session(app: AppHandle, session: serde_json::Value) -> Result<(), String> {
    config::save(&config::dir(&app), "session.json", &session).map_err(|err| err.to_string())
}

#[tauri::command(async)]
fn save_settings(app: AppHandle, settings: serde_json::Value) -> Result<(), String> {
    config::save(&config::dir(&app), "settings.json", &settings).map_err(|err| err.to_string())
}

#[tauri::command(async)]
fn new_window(app: AppHandle) -> Result<(), String> {
    open_window(&app, false, false).map_err(|err| err.to_string())
}

/// Opens an editor window. The first one reopens the last file; later ones start empty.
fn open_window(app: &AppHandle, first: bool, measure: bool) -> tauri::Result<()> {
    static OPENED: AtomicUsize = AtomicUsize::new(1);
    let label = match first {
        true => "main".to_owned(),
        false => format!("main-{}", OPENED.fetch_add(1, Ordering::Relaxed)),
    };
    let boot = config::boot(&config::dir(app), measure, first);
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
/// instead of ending the process, so each can ask about unsaved changes.
#[cfg(target_os = "macos")]
fn mac_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem as Item, Submenu};
    let quit = MenuItem::with_id(app, "quit", "Quit Textio", true, Some("Cmd+Q"))?;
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

pub fn run(started: Instant) {
    let measure = std::env::args().any(|arg| arg == "--measure-startup");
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
        .invoke_handler(tauri::generate_handler![
            read_file,
            write_file,
            save_session,
            save_settings,
            new_window,
            set_background,
            startup_done
        ]);
    #[cfg(target_os = "macos")]
    let builder = builder
        .enable_macos_default_menu(false)
        .menu(mac_menu)
        .on_menu_event(|app, event| {
            if event.id() == "quit" {
                use tauri::Manager;
                for window in app.webview_windows().values() {
                    let _ = window.close();
                }
            }
        });
    builder
        .setup(move |app| Ok(open_window(app.handle(), true, measure)?))
        .run(tauri::generate_context!())
        .expect("error while running Textio");
}
