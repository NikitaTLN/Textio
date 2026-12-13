use serde_json::{json, Value};
use std::fs::{self, DirEntry, OpenOptions};
use std::io::{self, ErrorKind};
use std::path::{Component, Path, PathBuf};

const WALK_DEPTH: usize = 12;
const WALK_FILES: usize = 20_000;

fn hidden(entry: &DirEntry) -> bool {
    if entry.file_name().to_string_lossy().starts_with('.') {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const HIDDEN: u32 = 0x2;
        entry
            .metadata()
            .is_ok_and(|m| m.file_attributes() & HIDDEN != 0)
    }
    #[cfg(not(windows))]
    false
}

fn entry_value(path: &Path, name: &str, directory: bool) -> Value {
    json!({ "path": path, "name": name, "directory": directory })
}

#[tauri::command(async)]
pub fn explorer_list(
    folder: String,
    show_hidden: bool,
    reveal: Option<String>,
) -> Result<Vec<Value>, String> {
    let entries = fs::read_dir(folder).map_err(|err| err.to_string())?;
    Ok(entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if !show_hidden && hidden(&entry) && path.to_str() != reveal.as_deref() {
                return None;
            }
            let name = path.file_name()?.to_str()?;
            let file_type = entry.file_type().ok()?;
            let directory = if file_type.is_symlink() {
                match fs::metadata(&path) {
                    Ok(target) if target.is_dir() => true,
                    Ok(target) if !target.is_file() => return None,
                    _ => false,
                }
            } else if file_type.is_dir() || file_type.is_file() {
                file_type.is_dir()
            } else {
                return None;
            };
            Some(entry_value(&path, name, directory))
        })
        .collect())
}

#[derive(Default)]
struct Walk {
    files: Vec<Value>,
    limited: bool,
}

fn walk(
    entries: fs::ReadDir,
    root: &Path,
    depth: usize,
    show_hidden: bool,
    limit: usize,
    result: &mut Walk,
) {
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if matches!(name, ".git" | "node_modules" | "target") || (!show_hidden && hidden(&entry)) {
            continue;
        }
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_symlink() && !path.is_file() {
            continue;
        }
        if kind.is_dir() {
            if depth == WALK_DEPTH {
                result.limited = true;
            } else if let Ok(children) = fs::read_dir(&path) {
                walk(children, root, depth + 1, show_hidden, limit, result);
            }
        } else if kind.is_file() || kind.is_symlink() {
            let relative = path.strip_prefix(root).expect("walk stays under its root");
            let folder = relative.parent().and_then(Path::to_str).unwrap_or_default();
            let mut file = entry_value(&path, name, false);
            file["folder"] = json!(folder);
            file["parent"] = json!(path.parent());
            file["relative"] = json!(relative);
            result.files.push(file);
        }
        if result.files.len() >= limit {
            result.limited = true;
            break;
        }
    }
}

#[tauri::command(async)]
pub fn explorer_walk(folder: String, show_hidden: bool) -> Result<Value, String> {
    let root = Path::new(&folder);
    let entries = fs::read_dir(root).map_err(|err| err.to_string())?;
    let mut result = Walk::default();
    walk(entries, root, 0, show_hidden, WALK_FILES, &mut result);
    Ok(json!({ "files": result.files, "limited": result.limited }))
}

fn child(folder: &str, name: &str) -> Result<PathBuf, String> {
    let mut parts = Path::new(name).components();
    if name.contains(['/', '\\', '\0'])
        || !matches!(
            (parts.next(), parts.next()),
            (Some(Component::Normal(_)), None)
        )
    {
        return Err("Enter a single file or folder name.".into());
    }
    #[cfg(windows)]
    {
        let device = name
            .split('.')
            .next()
            .unwrap_or_default()
            .trim_end()
            .to_ascii_uppercase();
        if name.contains([':', '*', '?', '"', '<', '>', '|'])
            || name.ends_with(['.', ' '])
            || matches!(
                device.as_str(),
                "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
            )
            || device
                .strip_prefix("COM")
                .or_else(|| device.strip_prefix("LPT"))
                .is_some_and(|number| {
                    matches!(
                        number,
                        "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                    )
                })
        {
            return Err("Windows can't use that name.".into());
        }
    }
    let folder = Path::new(folder);
    if !folder.is_absolute() {
        return Err("Choose an absolute folder path.".into());
    }
    Ok(folder.join(name))
}

fn file_error(err: io::Error) -> String {
    if err.kind() == ErrorKind::AlreadyExists {
        "That name already exists.".into()
    } else {
        err.to_string()
    }
}

#[tauri::command(async)]
pub fn explorer_create_file(folder: String, name: String) -> Result<PathBuf, String> {
    let path = child(&folder, &name)?;
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(file_error)?;
    Ok(path)
}

#[tauri::command(async)]
pub fn explorer_create_folder(folder: String, name: String) -> Result<PathBuf, String> {
    let path = child(&folder, &name)?;
    fs::create_dir(&path).map_err(file_error)?;
    Ok(path)
}

// std::fs::rename can replace a destination created after an existence check.
#[cfg(any(target_os = "macos", all(target_os = "linux", target_env = "gnu")))]
fn rename_exclusive(from: &Path, to: &Path) -> io::Result<()> {
    use std::ffi::{c_char, c_int, c_uint, CString};
    use std::os::unix::ffi::OsStrExt;
    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    #[cfg(target_os = "macos")]
    let status = {
        extern "C" {
            fn renamex_np(from: *const c_char, to: *const c_char, flags: c_uint) -> c_int;
        }
        const RENAME_EXCL: c_uint = 4;
        // Both arguments are live, NUL-terminated paths.
        unsafe { renamex_np(from.as_ptr(), to.as_ptr(), RENAME_EXCL) }
    };
    #[cfg(target_os = "linux")]
    let status = {
        extern "C" {
            fn renameat2(
                from_dir: c_int,
                from: *const c_char,
                to_dir: c_int,
                to: *const c_char,
                flags: c_uint,
            ) -> c_int;
        }
        const AT_FDCWD: c_int = -100;
        const RENAME_NOREPLACE: c_uint = 1;
        // Both arguments are live, NUL-terminated paths.
        unsafe {
            renameat2(
                AT_FDCWD,
                from.as_ptr(),
                AT_FDCWD,
                to.as_ptr(),
                RENAME_NOREPLACE,
            )
        }
    };
    if status == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

#[cfg(windows)]
fn rename_exclusive(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileExW(from: *const u16, to: *const u16, flags: u32) -> i32;
    }
    let parent = fs::canonicalize(from.parent().expect("a validated child has a parent"))?;
    let wide = |path: &Path| {
        let path = parent.join(path.file_name().expect("a validated child has a name"));
        path.as_os_str()
            .encode_wide()
            .chain([0])
            .collect::<Vec<_>>()
    };
    // Both arguments are NUL-terminated paths, without MOVEFILE_REPLACE_EXISTING.
    let status = unsafe { MoveFileExW(wide(from).as_ptr(), wide(to).as_ptr(), 0) };
    if status != 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

#[cfg(not(any(
    windows,
    target_os = "macos",
    all(target_os = "linux", target_env = "gnu")
)))]
fn rename_exclusive(_from: &Path, _to: &Path) -> io::Result<()> {
    Err(io::Error::new(
        ErrorKind::Unsupported,
        "This platform doesn't support renaming without replacement.",
    ))
}

#[tauri::command(async)]
pub fn explorer_rename(folder: String, old_name: String, name: String) -> Result<PathBuf, String> {
    let from = child(&folder, &old_name)?;
    let to = child(&folder, &name)?;
    if from != to {
        if let Err(err) = rename_exclusive(&from, &to) {
            if err.kind() != ErrorKind::AlreadyExists
                || old_name.to_lowercase() != name.to_lowercase()
            {
                return Err(file_error(err));
            }
            rename_case(&from, &to, &old_name, &name)?;
        }
    }
    Ok(to)
}

// Some filesystems reject an exclusive rename to a second spelling of the
// same entry. Keep both legs exclusive, including any rollback.
fn rename_case(from: &Path, to: &Path, old_name: &str, name: &str) -> Result<(), String> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let folder = from.parent().expect("a validated child has a parent");
    let folded = name.to_lowercase();
    let mut found = false;
    for entry in fs::read_dir(folder).map_err(file_error)? {
        let name = entry.map_err(file_error)?.file_name();
        if name == old_name {
            found = true;
        } else if name.to_string_lossy().to_lowercase() == folded {
            return Err("That name already exists.".into());
        }
    }
    if !found {
        return Err("The original name no longer exists.".into());
    }
    let serial = NEXT.fetch_add(1, Ordering::Relaxed);
    let temporary = folder.join(format!(".textio-rename-{}-{serial}", std::process::id()));
    rename_exclusive(from, &temporary).map_err(file_error)?;
    if let Err(err) = rename_exclusive(&temporary, to) {
        if rename_exclusive(&temporary, from).is_err() {
            return Err(format!(
                "{} The original is at {}.",
                file_error(err),
                temporary.display()
            ));
        }
        return Err(file_error(err));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    struct Folder(PathBuf);

    impl Folder {
        fn new() -> Self {
            let time = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path =
                std::env::temp_dir().join(format!("textio-explorer-{}-{time}", std::process::id()));
            fs::create_dir(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> String {
            self.0.to_str().unwrap().into()
        }

        fn file(&self, path: &str) {
            fs::write(self.0.join(path), path).unwrap();
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    #[test]
    fn list_marks_folders_and_obeys_the_hidden_setting() {
        let root = Folder::new();
        root.file("a.md");
        root.file(".hidden");
        fs::create_dir(root.0.join("notes")).unwrap();
        let visible = explorer_list(root.path(), false, None).unwrap();
        assert_eq!(visible.len(), 2);
        assert!(visible.contains(&entry_value(&root.0.join("notes"), "notes", true)));
        assert!(visible.contains(&entry_value(&root.0.join("a.md"), "a.md", false)));
        assert_eq!(explorer_list(root.path(), true, None).unwrap().len(), 3);
    }

    #[test]
    fn list_reports_a_missing_folder() {
        let root = Folder::new();
        let missing = root.0.join("missing");
        assert!(explorer_list(missing.to_str().unwrap().into(), false, None).is_err());
    }

    #[test]
    fn walk_skips_build_folders_and_obeys_the_depth_bound() {
        let root = Folder::new();
        for skip in [".git", "node_modules", "target"] {
            fs::create_dir(root.0.join(skip)).unwrap();
            root.file(&format!("{skip}/hidden.md"));
        }
        let within = (0..WALK_DEPTH).fold(root.0.clone(), |path, _| path.join("more"));
        let beyond = within.join("one-more");
        fs::create_dir_all(&beyond).unwrap();
        fs::write(within.join("yes.md"), "").unwrap();
        fs::write(beyond.join("no.md"), "").unwrap();
        root.file(".visible-with-setting");
        let walked = explorer_walk(root.path(), true).unwrap();
        assert_eq!(walked["limited"], true);
        let files = walked["files"].as_array().unwrap();
        assert_eq!(files.len(), 2);
        assert!(files.iter().any(|f| f["name"] == "yes.md"));
        assert!(files.iter().any(|f| f["name"] == ".visible-with-setting"));
        let visible = explorer_walk(root.path(), false).unwrap();
        assert_eq!(visible["files"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn walk_enforces_a_file_limit_across_folders() {
        let root = Folder::new();
        for folder in ["a", "b"] {
            fs::create_dir(root.0.join(folder)).unwrap();
            for name in ["one", "two"] {
                root.file(&format!("{folder}/{name}"));
            }
        }
        let mut result = Walk::default();
        walk(
            fs::read_dir(&root.0).unwrap(),
            &root.0,
            0,
            false,
            3,
            &mut result,
        );
        assert_eq!(WALK_FILES, 20_000);
        assert_eq!(result.files.len(), 3);
        assert!(result.limited);
    }

    #[cfg(unix)]
    #[test]
    fn listing_follows_folder_links_but_the_walk_does_not() {
        let root = Folder::new();
        root.file("a.md");
        std::os::unix::fs::symlink(&root.0, root.0.join("loop")).unwrap();
        assert!(explorer_list(root.path(), false, None)
            .unwrap()
            .contains(&entry_value(&root.0.join("loop"), "loop", true)));
        let walked = explorer_walk(root.path(), false).unwrap();
        assert_eq!(walked["files"].as_array().unwrap().len(), 1);
        assert_eq!(walked["limited"], false);
    }

    #[test]
    fn creating_refuses_an_existing_name() {
        let root = Folder::new();
        let file = explorer_create_file(root.path(), "notes.md".into()).unwrap();
        fs::write(&file, "keep this").unwrap();
        assert!(explorer_create_file(root.path(), "notes.md".into()).is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "keep this");
        explorer_create_folder(root.path(), "notes".into()).unwrap();
        assert!(explorer_create_folder(root.path(), "notes".into()).is_err());
        assert!(explorer_create_file(root.path(), "../outside".into()).is_err());
    }

    #[test]
    fn renaming_refuses_to_replace_a_file_or_folder_and_allows_case_changes() {
        let root = Folder::new();
        root.file("first.md");
        root.file("second.md");
        assert!(explorer_rename(root.path(), "first.md".into(), "second.md".into()).is_err());
        assert_eq!(
            fs::read_to_string(root.0.join("second.md")).unwrap(),
            "second.md"
        );
        let renamed = explorer_rename(root.path(), "first.md".into(), "FIRST.md".into()).unwrap();
        assert_eq!(fs::read_to_string(renamed).unwrap(), "first.md");
        assert!(fs::read_dir(&root.0)
            .unwrap()
            .flatten()
            .any(|entry| entry.file_name() == "FIRST.md"));
        for folder in ["older", "newer"] {
            fs::create_dir(root.0.join(folder)).unwrap();
        }
        assert!(explorer_rename(root.path(), "older".into(), "newer".into()).is_err());
    }
}
