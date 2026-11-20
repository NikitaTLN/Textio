//! The installed fonts, for the font pickers.

use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::OnceLock;

/// Every installed font family, sorted by name, with whether it is monospaced:
/// `{ "family": …, "monospace": … }`. Reading the system's fonts takes a
/// moment, so it happens once per session, the first time a font picker asks.
pub fn list() -> &'static [Value] {
    static FONTS: OnceLock<Vec<Value>> = OnceLock::new();
    FONTS.get_or_init(|| {
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        families(db.faces().filter_map(|face| Some((face.families.first()?.0.as_str(), face.monospaced))))
    })
}

/// One entry per family from a list of font faces. A family counts as
/// monospaced when any of its faces is.
fn families<'a>(faces: impl Iterator<Item = (&'a str, bool)>) -> Vec<Value> {
    let mut found: BTreeMap<String, (&str, bool)> = BTreeMap::new();
    for (family, monospace) in faces {
        // Names that start with a dot are the system's private fonts.
        if family.is_empty() || family.starts_with('.') {
            continue;
        }
        found.entry(family.to_lowercase()).or_insert((family, false)).1 |= monospace;
    }
    found.into_values().map(|(family, monospace)| json!({ "family": family, "monospace": monospace })).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn faces_become_sorted_families_without_repeats_or_private_fonts() {
        let faces = [("Zilla", false), ("menlo", false), ("Arial", false), ("Menlo", true), (".SF NS", false), ("", true), ("Arial", false)];
        let list = families(faces.into_iter());
        let names: Vec<&str> = list.iter().map(|font| font["family"].as_str().unwrap()).collect();
        assert_eq!(names, ["Arial", "menlo", "Zilla"]);
        assert_eq!(list[0]["monospace"], false);
        assert_eq!(list[1]["monospace"], true);
    }

    #[test]
    fn the_installed_fonts_are_listed_once_and_kept_for_the_session() {
        let fonts = list();
        // A machine without any fonts gives an empty list, which is still a list.
        for pair in fonts.windows(2) {
            let (a, b) = (pair[0]["family"].as_str().unwrap(), pair[1]["family"].as_str().unwrap());
            assert!(a.to_lowercase() < b.to_lowercase(), "{a} should come before {b}");
        }
        assert!(fonts.iter().all(|font| font["monospace"].is_boolean()));
        assert!(std::ptr::eq(fonts, list()));
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        assert!(fonts.len() > 10, "a desktop system has fonts");
    }
}
