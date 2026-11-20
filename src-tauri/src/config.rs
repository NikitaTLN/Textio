//! Start-up data: the settings, themes, and session, read before the window exists.

use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tauri::webview::Color;
use tauri::{AppHandle, Manager};

const PAPER: &str = include_str!("../../src/themes/paper.json");
const INK: &str = include_str!("../../src/themes/ink.json");

/// Where settings.json, session.json, and themes/ live. `TEXTIO_CONFIG_DIR`
/// overrides it, so tests and measurements can run against a clean folder.
pub fn dir(app: &AppHandle) -> PathBuf {
    match std::env::var_os("TEXTIO_CONFIG_DIR") {
        Some(dir) => dir.into(),
        None => app.path().app_config_dir().unwrap_or_default(),
    }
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

fn parse_theme(text: &str) -> Option<Value> {
    let theme: Value = serde_json::from_str(text).ok()?;
    theme["colors"]["background"].is_string().then_some(theme)
}

/// The theme with this id: a built-in one, or a custom one from `themes/`.
/// A missing or broken theme falls back to the built-in `fallback`.
fn theme(dir: &Path, id: &str, fallback: &'static str) -> Value {
    let found = match id {
        "paper" => parse_theme(PAPER),
        "ink" => parse_theme(INK),
        // The id becomes a file name, so it must not be able to leave the folder.
        _ if !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c)) => {
            std::fs::read_to_string(dir.join("themes").join(format!("{id}.json")))
                .ok()
                .and_then(|text| parse_theme(&text))
        }
        _ => None,
    };
    found.unwrap_or_else(|| parse_theme(fallback).expect("built-in themes are valid"))
}

pub struct Boot {
    /// Runs in the page before any of its scripts and hands it the start-up data.
    pub script: String,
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
    let light = theme(dir, settings["lightTheme"].as_str().unwrap_or("paper"), PAPER);
    let dark = theme(dir, settings["darkTheme"].as_str().unwrap_or("ink"), INK);
    let background = |theme: &Value, fallback| {
        let (r, g, b) = theme["colors"]["background"].as_str().and_then(parse_hex).unwrap_or(fallback);
        Color(r, g, b, 255)
    };
    let boot = Boot {
        script: String::new(),
        mode: settings["mode"].as_str().unwrap_or("system").to_owned(),
        light: background(&light, (255, 255, 255)),
        dark: background(&dark, (0, 0, 0)),
    };
    let data = json!({
        "settings": settings,
        "themes": { "light": light, "dark": dark },
        "session": read_json(&dir.join("session.json")),
        "restore": restore,
        "open": open,
        "measure": measure,
    });
    Boot { script: format!("window.__TEXTIO__ = {data};"), ..boot }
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
    fn custom_theme_loads_and_a_broken_one_falls_back() {
        let dir = temp("custom");
        std::fs::write(dir.join("themes/mine.json"), r##"{"id": "mine", "colors": {"background": "#102030"}}"##).unwrap();
        std::fs::write(dir.join("themes/bad.json"), "nope").unwrap();
        std::fs::write(dir.join("settings.json"), r#"{"mode": "light", "lightTheme": "mine", "darkTheme": "bad"}"#).unwrap();
        let boot = boot(&dir, false, true, None);
        let data = data(&boot);
        assert_eq!(data["themes"]["light"]["id"], "mine");
        assert_eq!(data["themes"]["dark"]["id"], "ink");
        assert_eq!(boot.background(true), Color(0x10, 0x20, 0x30, 255));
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
