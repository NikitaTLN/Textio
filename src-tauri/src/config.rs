//! Start-up data: the settings, themes, and session, read before the window exists.

use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tauri::webview::Color;
use tauri::{AppHandle, Manager};

/// The themes that ship with Textio, in the order they are listed.
const BUILTIN: [(&str, &str); 16] = [
    ("paper", include_str!("../../src/themes/paper.json")),
    ("ink", include_str!("../../src/themes/ink.json")),
    ("sepia", include_str!("../../src/themes/sepia.json")),
    ("contrast", include_str!("../../src/themes/contrast.json")),
    ("mist", include_str!("../../src/themes/mist.json")),
    ("meadow", include_str!("../../src/themes/meadow.json")),
    ("blossom", include_str!("../../src/themes/blossom.json")),
    ("night", include_str!("../../src/themes/night.json")),
    ("forest", include_str!("../../src/themes/forest.json")),
    ("dusk", include_str!("../../src/themes/dusk.json")),
    ("claude-light", include_str!("../../src/themes/claude-light.json")),
    ("claude-dark", include_str!("../../src/themes/claude-dark.json")),
    ("codex-light", include_str!("../../src/themes/codex-light.json")),
    ("codex-dark", include_str!("../../src/themes/codex-dark.json")),
    ("vscode-light", include_str!("../../src/themes/vscode-light.json")),
    ("vscode-dark", include_str!("../../src/themes/vscode-dark.json")),
];

fn nonempty_dir(value: Option<std::ffi::OsString>) -> Option<PathBuf> {
    value.filter(|dir| !dir.is_empty()).map(PathBuf::from)
}

/// An empty override should still let benchmarks use a private directory.
pub fn dir_override() -> Option<PathBuf> {
    nonempty_dir(std::env::var_os("TEXTIO_CONFIG_DIR"))
}

/// Where settings.json, session.json, and themes/ live.
pub fn dir(app: &AppHandle) -> PathBuf {
    dir_override().unwrap_or_else(|| app.path().app_config_dir().unwrap_or_default())
}

/// A JSON file as a value. A missing or broken file gives `Null`; a broken one is logged.
fn read_json(path: &Path) -> Value {
    let Ok(text) = std::fs::read_to_string(path) else {
        return Value::Null;
    };
    serde_json::from_str(&text).unwrap_or_else(|err| {
        eprintln!("textio: ignoring {}: {err}", path.display());
        Value::Null
    })
}

fn builtin(id: &str) -> Option<Value> {
    let (_, json) = BUILTIN.iter().find(|(builtin, _)| *builtin == id)?;
    Some(serde_json::from_str(json).expect("built-in themes are valid JSON"))
}

/// A custom theme is the file `themes/<id>.json`, so an id must be a safe file
/// name and must not shadow a built-in theme.
fn custom_path(dir: &Path, id: &str) -> Result<PathBuf, String> {
    let safe = !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "-_".contains(c));
    if !safe || BUILTIN.iter().any(|(builtin, _)| *builtin == id) {
        return Err(format!("\"{id}\" can't be used as the id of a custom theme"));
    }
    Ok(dir.join("themes").join(format!("{id}.json")))
}

/// The theme with this id, built-in or custom, as it is in its file. The page
/// checks it against the schema. The id always comes from the file name.
pub fn load_theme(dir: &Path, id: &str) -> Result<Value, String> {
    if let Some(theme) = builtin(id) {
        return Ok(theme);
    }
    let text = std::fs::read_to_string(custom_path(dir, id)?).map_err(|_| format!("the theme \"{id}\" was not found"))?;
    let mut theme: Value = serde_json::from_str(&text).map_err(|err| format!("the theme \"{id}\" is not valid JSON: {err}"))?;
    if let Some(object) = theme.as_object_mut() {
        object.insert("id".into(), id.into());
    }
    Ok(theme)
}

/// Every theme: the built-in ones first, then the custom ones by id. A custom
/// theme that can't be read is listed with its error instead of its content.
pub fn list_themes(dir: &Path) -> Vec<Value> {
    let mut themes: Vec<Value> = BUILTIN.iter().map(|(id, _)| json!({ "id": id, "builtin": true, "theme": builtin(id) })).collect();
    let mut ids: Vec<String> = std::fs::read_dir(dir.join("themes"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| Some(entry.file_name().to_str()?.strip_suffix(".json")?.to_owned()))
        .filter(|id| custom_path(dir, id).is_ok())
        .collect();
    ids.sort();
    for id in ids {
        themes.push(match load_theme(dir, &id) {
            Ok(theme) => json!({ "id": id, "builtin": false, "theme": theme }),
            Err(error) => json!({ "id": id, "builtin": false, "error": error }),
        });
    }
    themes
}

pub fn save_theme(dir: &Path, theme: &Value) -> Result<(), String> {
    let path = custom_path(dir, theme["id"].as_str().unwrap_or(""))?;
    let write = || -> std::io::Result<()> {
        std::fs::create_dir_all(dir.join("themes"))?;
        std::fs::write(path, serde_json::to_string_pretty(theme)?)
    };
    write().map_err(|err| err.to_string())
}

pub fn delete_theme(dir: &Path, id: &str) -> Result<(), String> {
    std::fs::remove_file(custom_path(dir, id)?).map_err(|err| err.to_string())
}

/// The theme for one of the two slots at start. A theme that can't be loaded
/// is replaced by `fallback`, with a line for the page to show.
fn start_theme(dir: &Path, id: &str, fallback: &str, notices: &mut Vec<String>) -> Value {
    load_theme(dir, id).unwrap_or_else(|problem| {
        notices.push(format!("Using the theme {fallback} instead: {problem}."));
        builtin(fallback).expect("the fallback is a built-in theme")
    })
}

pub struct Boot {
    /// Runs in the page before any of its scripts and hands it the start-up data.
    pub script: String,
    #[cfg(target_os = "macos")]
    pub settings: Value,
    pub recent: Vec<String>,
    mode: String,
    light: Color,
    dark: Color,
}

impl Boot {
    /// The window background for the active theme, so there is never a white
    /// flash. `system_dark` is what the OS says; it only matters in system mode.
    pub fn background(&self, system_dark: bool) -> Color {
        match self.mode.as_str() {
            "dark" => self.dark,
            "light" => self.light,
            _ if system_dark => self.dark,
            _ => self.light,
        }
    }
}

/// `restore` says whether the window reopens the last file; `open` is a file
/// it should open instead.
pub fn boot(dir: &Path, measure: bool, restore: bool, open: Option<Value>) -> Boot {
    let settings = read_json(&dir.join("settings.json"));
    let session = read_json(&dir.join("session.json"));
    let mut notices = Vec::new();
    let light = start_theme(dir, settings["lightTheme"].as_str().unwrap_or("paper"), "paper", &mut notices);
    let dark = start_theme(dir, settings["darkTheme"].as_str().unwrap_or("ink"), "ink", &mut notices);
    let background = |theme: &Value, fallback| {
        let (r, g, b) = theme["colors"]["background"].as_str().and_then(parse_hex).unwrap_or(fallback);
        Color(r, g, b, 255)
    };
    let data = json!({
        "settings": settings,
        "themes": { "light": light, "dark": dark },
        "session": session,
        "restore": restore,
        "open": open,
        "notices": notices,
        "measure": measure,
    });
    Boot {
        script: format!("window.__TEXTIO__ = {data};"),
        mode: settings["mode"].as_str().unwrap_or("system").to_owned(),
        light: background(&light, (255, 255, 255)),
        dark: background(&dark, (0, 0, 0)),
        #[cfg(target_os = "macos")]
        settings,
        recent: recent_files(&session),
    }
}

const RECENT_MAX: usize = 10;

pub fn recent_files(session: &Value) -> Vec<String> {
    let mut recent = Vec::new();
    for path in session["recent"].as_array().into_iter().flatten().filter_map(Value::as_str) {
        if !path.is_empty() && !recent.iter().any(|entry| entry == path) {
            recent.push(path.to_owned());
            if recent.len() == RECENT_MAX {
                break;
            }
        }
    }
    recent
}

/// Updates the shared list only for an open, save, or explicit clear.
pub fn change_recent(recent: &mut Vec<String>, path: Option<&Value>) -> bool {
    match path {
        Some(Value::String(path)) if !path.is_empty() && recent.first() != Some(path) => {
            recent.retain(|entry| entry != path);
            recent.insert(0, path.clone());
            recent.truncate(RECENT_MAX);
        }
        Some(Value::Null) if !recent.is_empty() => recent.clear(),
        _ => return false,
    }
    true
}

/// Writes `settings.json` or `session.json`.
pub fn save(dir: &Path, name: &str, value: &Value) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    std::fs::write(dir.join(name), serde_json::to_string_pretty(value)?)
}

/// `#rrggbb` as red, green, blue.
pub fn parse_hex(color: &str) -> Option<(u8, u8, u8)> {
    let hex = color.strip_prefix('#').filter(|h| h.len() == 6 && h.is_ascii())?;
    let channel = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).ok();
    Some((channel(0)?, channel(2)?, channel(4)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_config_override_is_unset() {
        assert_eq!(nonempty_dir(None), None);
        assert_eq!(nonempty_dir(Some("".into())), None);
        for dir in ["relative/path", " config ", " "] {
            assert_eq!(nonempty_dir(Some(dir.into())), Some(PathBuf::from(dir)));
        }
    }

    /// A fresh, empty folder for one test.
    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("textio-test-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("themes")).unwrap();
        dir
    }

    /// The data the page receives, parsed back out of the script.
    fn data(boot: &Boot) -> Value {
        let json = boot.script.strip_prefix("window.__TEXTIO__ = ").unwrap().strip_suffix(';').unwrap();
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn missing_settings_start_with_defaults() {
        let boot = boot(Path::new("/nonexistent/textio"), false, true, None);
        let data = data(&boot);
        assert!(data["settings"].is_null());
        assert!(data["session"].is_null());
        assert_eq!(data["themes"]["light"]["id"], "paper");
        assert_eq!(data["themes"]["dark"]["id"], "ink");
        assert_eq!(boot.background(false), Color(0xfa, 0xf8, 0xf3, 255));
        assert_eq!(boot.background(true), Color(0x1d, 0x1f, 0x23, 255));
    }

    #[test]
    fn recent_file_updates_keep_the_shared_order_and_only_clear_on_request() {
        let session = json!({ "recent": ["/a.md", false, "/b.md", "/a.md"] });
        let mut recent = recent_files(&session);
        assert_eq!(recent, ["/a.md", "/b.md"]);
        assert!(change_recent(&mut recent, Some(&json!("/b.md"))));
        assert!(change_recent(&mut recent, Some(&json!("/c.md"))));
        assert!(!change_recent(&mut recent, None));
        assert_eq!(recent, ["/c.md", "/b.md", "/a.md"]);
        for i in 0..15 {
            assert!(change_recent(&mut recent, Some(&json!(format!("/{i}.md")))));
        }
        assert_eq!(recent.len(), 10);
        assert_eq!(recent[0], "/14.md");
        assert!(change_recent(&mut recent, Some(&Value::Null)));
        assert!(!change_recent(&mut recent, None));
        assert!(recent.is_empty());
    }

    #[test]
    fn broken_settings_start_with_defaults() {
        let dir = temp("broken");
        std::fs::write(dir.join("settings.json"), "{ not json").unwrap();
        std::fs::write(dir.join("session.json"), "[1, 2").unwrap();
        let data = data(&boot(&dir, true, true, None));
        assert!(data["settings"].is_null());
        assert!(data["session"].is_null());
        assert_eq!(data["themes"]["light"]["id"], "paper");
        assert_eq!(data["measure"], true);
    }

    #[test]
    fn wrong_typed_settings_fall_back() {
        let dir = temp("types");
        std::fs::write(dir.join("settings.json"), r#"{"mode": 7, "lightTheme": [], "darkTheme": "../../etc/passwd"}"#).unwrap();
        let data = data(&boot(&dir, false, true, None));
        assert_eq!(data["themes"]["light"]["id"], "paper");
        assert_eq!(data["themes"]["dark"]["id"], "ink");
    }

    #[test]
    fn a_fixed_mode_ignores_the_os_theme() {
        let dir = temp("dark");
        std::fs::write(dir.join("settings.json"), r#"{"mode": "dark"}"#).unwrap();
        assert_eq!(boot(&dir, false, true, None).background(false), Color(0x1d, 0x1f, 0x23, 255));
        std::fs::write(dir.join("settings.json"), r#"{"mode": "light"}"#).unwrap();
        assert_eq!(boot(&dir, false, true, None).background(true), Color(0xfa, 0xf8, 0xf3, 255));
    }

    #[test]
    fn a_custom_theme_loads_and_a_broken_one_falls_back_with_a_notice() {
        let dir = temp("custom");
        std::fs::write(dir.join("themes/mine.json"), r##"{"id": "other", "colors": {"background": "#102030"}}"##).unwrap();
        std::fs::write(dir.join("themes/bad.json"), "nope").unwrap();
        std::fs::write(dir.join("settings.json"), r#"{"mode": "light", "lightTheme": "mine", "darkTheme": "bad"}"#).unwrap();
        let boot = boot(&dir, false, true, None);
        let data = data(&boot);
        // The id is the file name, whatever the file says.
        assert_eq!(data["themes"]["light"]["id"], "mine");
        assert_eq!(data["themes"]["dark"]["id"], "ink");
        assert_eq!(boot.background(true), Color(0x10, 0x20, 0x30, 255));
        let notices = data["notices"].as_array().unwrap();
        assert_eq!(notices.len(), 1);
        assert!(notices[0].as_str().unwrap().contains("\"bad\" is not valid JSON"), "{notices:?}");
    }

    #[test]
    fn a_theme_that_is_gone_falls_back_with_a_notice() {
        let dir = temp("gone");
        std::fs::write(dir.join("settings.json"), r#"{"lightTheme": "sepia", "darkTheme": "deleted"}"#).unwrap();
        let data = data(&boot(&dir, false, true, None));
        assert_eq!(data["themes"]["light"]["id"], "sepia");
        assert_eq!(data["themes"]["dark"]["id"], "ink");
        assert!(data["notices"][0].as_str().unwrap().contains("\"deleted\" was not found"));
    }

    #[test]
    fn custom_themes_are_saved_listed_and_deleted_as_files() {
        let dir = temp("store");
        let names = |dir: &Path| list_themes(dir).iter().map(|t| t["id"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
        let builtin: Vec<&str> = BUILTIN.iter().map(|(id, _)| *id).collect();
        assert_eq!(names(&dir), builtin);
        assert_eq!(builtin[..4], ["paper", "ink", "sepia", "contrast"]);

        save_theme(&dir, &json!({ "id": "zebra", "name": "Zebra" })).unwrap();
        save_theme(&dir, &json!({ "id": "apple", "name": "Apple" })).unwrap();
        std::fs::write(dir.join("themes/broken.json"), "{").unwrap();
        std::fs::write(dir.join("themes/notes.txt"), "not a theme").unwrap();
        let themes = list_themes(&dir);
        let custom = &themes[builtin.len()..];
        assert_eq!(names(&dir)[builtin.len()..], ["apple", "broken", "zebra"]);
        assert_eq!(themes[0]["builtin"], true);
        assert_eq!(custom[0]["builtin"], false);
        assert_eq!(custom[0]["theme"]["name"], "Apple");
        assert!(custom[1]["error"].as_str().unwrap().contains("not valid JSON"));
        assert_eq!(load_theme(&dir, "zebra").unwrap()["name"], "Zebra");

        delete_theme(&dir, "apple").unwrap();
        assert!(!dir.join("themes/apple.json").exists());
        assert!(load_theme(&dir, "apple").is_err());
    }

    #[test]
    fn a_theme_id_cannot_leave_the_folder_or_replace_a_built_in_theme() {
        let dir = temp("ids");
        for id in ["../evil", "a/b", "", "Paper", "paper", "ink", "with space", ".hidden"] {
            assert!(save_theme(&dir, &json!({ "id": id })).is_err(), "{id}");
            assert!(delete_theme(&dir, id).is_err(), "{id}");
        }
        assert!(save_theme(&dir, &json!({ "name": "no id" })).is_err());
        assert_eq!(load_theme(&dir, "paper").unwrap()["name"], "Paper");
    }

    #[test]
    fn saved_files_come_back_at_the_next_start() {
        let dir = temp("session");
        save(&dir, "session.json", &json!({ "lastFile": "/tmp/a.md", "cursor": 12 })).unwrap();
        save(&dir, "settings.json", &json!({ "vimKeys": true })).unwrap();
        let first = data(&boot(&dir, false, true, None));
        assert_eq!(first["session"]["lastFile"], "/tmp/a.md");
        assert_eq!(first["session"]["cursor"], 12);
        assert_eq!(first["settings"]["vimKeys"], true);
        assert_eq!(first["restore"], true);
        assert!(first["open"].is_null());
        let asked = data(&boot(&dir, false, false, Some(json!({ "path": "/tmp/b.md", "view": true }))));
        assert_eq!(asked["restore"], false);
        assert_eq!(asked["open"]["path"], "/tmp/b.md");
    }

    #[test]
    fn hex_colors() {
        assert_eq!(parse_hex("#faf8f3"), Some((250, 248, 243)));
        assert_eq!(parse_hex("faf8f3"), None);
        assert_eq!(parse_hex("#fff"), None);
        assert_eq!(parse_hex("#gggggg"), None);
        assert_eq!(parse_hex("#ééé"), None);
    }
}
