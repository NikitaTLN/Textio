//! The command line: `textio [--view] [file]`.

use serde_json::{json, Value};
use std::path::Path;

const USAGE: &str = "\
Textio: a calm editor for Markdown and other plain-text formats.

Usage: textio [options] [file]

  file             Open this file. One that doesn't exist yet is created when
                   you save.
  -v, --view       Open the file rendered, in the view mode, not in the editor.
  -h, --help       Show this help.
  -V, --version    Show the version.
";

#[derive(Debug, Default, PartialEq)]
pub struct Cli {
    /// The file to open, as the page receives it: `{ "path": …, "view": … }`.
    pub open: Option<Value>,
    /// `--measure-startup`: log the start time and quit.
    pub measure: bool,
    /// `--await-open`: the file to open arrives in an event right after the
    /// start, so the last file isn't reopened. Only Textio itself passes this.
    pub await_open: bool,
}

/// What to print and the exit code, when the arguments ask for that instead of the app.
#[derive(Debug, PartialEq)]
pub struct Exit(pub String, pub i32);

pub fn parse(args: impl IntoIterator<Item = String>, cwd: &Path) -> Result<Cli, Exit> {
    let mut cli = Cli::default();
    let mut view = false;
    let mut file: Option<String> = None;
    let mut flags = true;
    for arg in args {
        match arg.as_str() {
            "--" if flags => flags = false,
            "-v" | "--view" if flags => view = true,
            "--measure-startup" if flags => cli.measure = true,
            "--await-open" if flags => cli.await_open = true,
            "-h" | "--help" if flags => return Err(Exit(USAGE.into(), 0)),
            "-V" | "--version" if flags => return Err(Exit(format!("textio {}\n", env!("CARGO_PKG_VERSION")), 0)),
            _ if flags && arg.len() > 1 && arg.starts_with('-') => {
                return Err(Exit(format!("textio: unknown option {arg}\n\n{USAGE}"), 2));
            }
            _ if file.is_some() => {
                return Err(Exit("textio: one file at a time; each file gets its own window\n".into(), 2));
            }
            _ => file = Some(arg),
        }
    }
    cli.open = file.map(|file| json!({ "path": cwd.join(file), "view": view }));
    Ok(cli)
}

/// The `textio://` link that asks a running Textio to open this file. A link
/// can also name a file that doesn't exist yet, which a file URL can't.
#[cfg(any(target_os = "macos", test))]
pub fn to_url(request: &Value) -> Option<String> {
    let file = tauri::Url::from_file_path(request["path"].as_str()?).ok()?;
    let view = if request["view"] == true { "?view" } else { "" };
    Some(format!("textio{}{view}", &file.as_str()["file".len()..]))
}

/// The file a link or a file URL from the OS asks for.
#[cfg(any(target_os = "macos", test))]
pub fn from_url(url: &tauri::Url) -> Option<Value> {
    let file = match url.scheme() {
        "file" => url.clone(),
        "textio" => tauri::Url::parse(&format!("file://{}", url.path())).ok()?,
        _ => return None,
    };
    Some(json!({ "path": file.to_file_path().ok()?, "view": url.query() == Some("view") }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cwd() -> &'static Path {
        Path::new(if cfg!(windows) { r"C:\home\me" } else { "/home/me" })
    }

    fn parse_args(args: &[&str]) -> Result<Cli, Exit> {
        parse(args.iter().map(|arg| arg.to_string()), cwd())
    }

    #[test]
    fn no_arguments_just_start_the_app() {
        assert_eq!(parse_args(&[]), Ok(Cli::default()));
    }

    #[test]
    fn a_file_is_opened_relative_to_the_current_folder() {
        let cli = parse_args(&["notes/todo.md"]).unwrap();
        assert_eq!(cli.open, Some(json!({ "path": cwd().join("notes/todo.md"), "view": false })));
        let absolute = if cfg!(windows) { r"D:\tmp\a.md" } else { "/tmp/a.md" };
        let cli = parse_args(&[absolute]).unwrap();
        assert_eq!(cli.open, Some(json!({ "path": absolute, "view": false })));
    }

    #[test]
    fn view_can_come_before_or_after_the_file() {
        for args in [["--view", "a.md"], ["a.md", "-v"]] {
            assert_eq!(parse_args(&args).unwrap().open, Some(json!({ "path": cwd().join("a.md"), "view": true })));
        }
    }

    #[test]
    fn a_file_named_like_an_option_goes_after_two_dashes() {
        let cli = parse_args(&["--", "--view"]).unwrap();
        assert_eq!(cli.open, Some(json!({ "path": cwd().join("--view"), "view": false })));
    }

    #[test]
    fn help_version_and_mistakes_exit_instead_of_starting() {
        assert!(matches!(parse_args(&["--help"]), Err(Exit(text, 0)) if text.contains("Usage: textio")));
        assert!(matches!(parse_args(&["-V"]), Err(Exit(text, 0)) if text.starts_with("textio ")));
        assert!(matches!(parse_args(&["--nope"]), Err(Exit(text, 2)) if text.contains("unknown option --nope")));
        assert!(matches!(parse_args(&["a.md", "b.md"]), Err(Exit(_, 2))));
    }

    #[test]
    fn the_flags_textio_passes_to_itself_are_understood() {
        let cli = parse_args(&["--measure-startup", "--await-open"]).unwrap();
        assert!(cli.measure && cli.await_open && cli.open.is_none());
    }

    #[test]
    fn a_request_survives_the_trip_through_a_link() {
        for request in [
            json!({ "path": cwd().join("My notes").join("día 1 100%.md"), "view": true }),
            json!({ "path": cwd().join("new file?.md"), "view": false }),
        ] {
            let url = to_url(&request).unwrap();
            assert!(url.starts_with("textio:///"), "{url}");
            assert_eq!(from_url(&tauri::Url::parse(&url).unwrap()), Some(request));
        }
    }

    #[test]
    fn a_file_dropped_on_the_app_opens_in_the_editor() {
        let file = if cfg!(windows) { "file:///C:/home/me/a%20b.md" } else { "file:///home/me/a%20b.md" };
        let url = tauri::Url::parse(file).unwrap();
        assert_eq!(from_url(&url), Some(json!({ "path": cwd().join("a b.md"), "view": false })));
        assert_eq!(from_url(&tauri::Url::parse("https://example.com/a.md").unwrap()), None);
    }
}
