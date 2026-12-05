pub mod notes_fs;

use notes_fs::{DirEntry, EntryKind, NotesFs};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

pub struct FsRoots {
    notes: NotesFs,
    device: NotesFs,
}

impl FsRoots {
    pub fn new(notes_root: PathBuf, device_root: PathBuf) -> Self {
        Self {
            notes: NotesFs::new(notes_root),
            device: NotesFs::new(device_root),
        }
    }

    pub fn select(&self, root: &str) -> Result<&NotesFs, String> {
        match root {
            "notes" => Ok(&self.notes),
            "device" => Ok(&self.device),
            other => Err(format!("Unknown file system root \"{other}\"")),
        }
    }
}

#[tauri::command]
async fn fs_list(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<Vec<DirEntry>, String> {
    roots.select(&root)?.list(&path)
}

#[tauri::command]
async fn fs_exists(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<Option<EntryKind>, String> {
    roots.select(&root)?.exists(&path)
}

#[tauri::command]
async fn fs_read_text(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<String, String> {
    roots.select(&root)?.read_text(&path)
}

#[tauri::command]
async fn fs_write_text(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
    text: String,
) -> Result<(), String> {
    roots.select(&root)?.write_text(&path, &text)
}

#[tauri::command]
async fn fs_rename(
    roots: State<'_, FsRoots>,
    root: String,
    from: String,
    to: String,
) -> Result<(), String> {
    roots.select(&root)?.rename(&from, &to)
}

#[tauri::command]
async fn fs_remove(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<(), String> {
    roots.select(&root)?.remove(&path)
}

const BLOCKED_LINK_MESSAGE: &str = "This kind of link can't be opened.";

const BLOCKED_SCHEMES: &[&str] = &[
    "file",
    "javascript",
    "data",
    "vbscript",
    "ms-msdt",
    "search-ms",
    "search",
    "ms-officecmd",
    "ms-cxh",
    "ms-appinstaller",
    "shell",
];

fn validate_external_href(href: &str) -> Result<&str, String> {
    let trimmed = href.trim();
    if trimmed.is_empty() || trimmed.starts_with('\\') || trimmed.starts_with('/') {
        return Err(BLOCKED_LINK_MESSAGE.to_string());
    }
    let Some(colon) = trimmed.find(':') else {
        return Err(BLOCKED_LINK_MESSAGE.to_string());
    };
    let scheme = &trimmed[..colon];
    // Reject single-character schemes (e.g. Windows drive letters C:\...) and malformed schemes.
    if scheme.len() < 2
        || !scheme.as_bytes()[0].is_ascii_alphabetic()
        || !scheme
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'-' | b'.'))
    {
        return Err(BLOCKED_LINK_MESSAGE.to_string());
    }
    if BLOCKED_SCHEMES
        .iter()
        .any(|blocked| scheme.eq_ignore_ascii_case(blocked))
    {
        return Err(BLOCKED_LINK_MESSAGE.to_string());
    }
    Ok(trimmed)
}

#[tauri::command]
async fn open_external(app: AppHandle, href: String) -> Result<(), String> {
    let validated = validate_external_href(&href)?;
    app.opener()
        .open_url(validated, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn read_clipboard_text(app: AppHandle) -> Result<String, String> {
    app.clipboard().read_text().map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let base = app.path().app_data_dir()?;
            app.manage(FsRoots::new(base.join("notes"), base.join("device")));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fs_list,
            fs_exists,
            fs_read_text,
            fs_write_text,
            fs_rename,
            fs_remove,
            open_external,
            read_clipboard_text,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn fresh_base(label: &str) -> PathBuf {
        let seq = TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "notes-roots-{}-{}-{seq}",
            label,
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn device_root_cannot_reach_notes_folder() {
        let base = fresh_base("isolation");
        let roots = FsRoots::new(base.join("notes"), base.join("device"));

        let notes = roots.select("notes").unwrap();
        let device = roots.select("device").unwrap();

        notes.write_text("x.md", "secret note").unwrap();
        device.write_text("device-state.json", "{}").unwrap();

        assert!(device.exists("../notes/x.md").is_err());
        assert!(device.read_text("../notes/x.md").is_err());
        assert!(device.write_text("../notes/x.md", "nope").is_err());
        assert!(device.list("../notes").is_err());
        assert!(device.rename("device-state.json", "../notes/x.md").is_err());
        assert!(device.remove("../notes/x.md").is_err());

        // Unknown root names are rejected
        assert!(roots.select("other").is_err());
        assert!(roots.select("../notes").is_err());

        // Original note is untouched
        assert_eq!(notes.read_text("x.md").unwrap(), "secret note");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn external_href_blocks_unsafe_schemes() {
        assert_eq!(
            validate_external_href("https://example.com/a"),
            Ok("https://example.com/a")
        );
        assert_eq!(
            validate_external_href("mailto:hello@example.com"),
            Ok("mailto:hello@example.com")
        );
        assert_eq!(
            validate_external_href("slack://channel?id=1"),
            Ok("slack://channel?id=1")
        );
        assert!(validate_external_href("file:///C:/secret.txt").is_err());
        assert!(validate_external_href("FILE:///etc/passwd").is_err());
        assert!(validate_external_href("javascript:alert(1)").is_err());
        assert!(validate_external_href("data:text/html,hi").is_err());
        assert!(validate_external_href(r"C:\Windows\System32\calc.exe").is_err());
        assert!(validate_external_href("c:/x").is_err());
        assert!(validate_external_href(r"\\server\share\x").is_err());
        assert!(validate_external_href("/etc/passwd").is_err());
        assert!(validate_external_href("vbscript:msgbox(1)").is_err());
        assert!(validate_external_href("ms-msdt:/id").is_err());
        assert!(validate_external_href("MS-MSDT:/id").is_err());
        assert!(validate_external_href("search-ms:query=x").is_err());
        assert!(validate_external_href("search:query=x").is_err());
        assert!(validate_external_href("ms-officecmd:x").is_err());
        assert!(validate_external_href("ms-cxh:x").is_err());
        assert!(validate_external_href("ms-appinstaller:x").is_err());
        assert!(validate_external_href("shell:desktop").is_err());
        assert!(validate_external_href("not a url").is_err());
    }
}
