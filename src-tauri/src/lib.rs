pub mod notes_fs;

use notes_fs::{display_path, to_platform_path, DirEntry, EntryKind, NotesFs};
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::RwLock;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

const CONFIG_FILENAME: &str = "config.json";
const NO_NOTES_FOLDER_ERROR: &str = "No notes folder chosen.";

static PROBE_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppConfig {
    notes_root: Option<String>,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn read_config(app_data_dir: &Path) -> AppConfig {
    let path = to_platform_path(&app_data_dir.join(CONFIG_FILENAME));
    let Ok(text) = fs::read_to_string(&path) else {
        return AppConfig::default();
    };
    serde_json::from_str::<AppConfig>(&text).unwrap_or_default()
}

fn write_config(app_data_dir: &Path, config: &AppConfig) -> Result<(), String> {
    let dir = to_platform_path(app_data_dir);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Couldn't create app config folder: {e}"))?;

    let mut json = serde_json::to_string_pretty(config)
        .map_err(|e| format!("Couldn't encode config: {e}"))?;
    json.push('\n');

    let seq = PROBE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp_path = to_platform_path(
        &app_data_dir.join(format!(".config-tmp-{}-{seq}", std::process::id())),
    );
    let target_path = to_platform_path(&app_data_dir.join(CONFIG_FILENAME));

    let write_res = (|| -> std::io::Result<()> {
        let mut file = File::create(&tmp_path)?;
        file.write_all(json.as_bytes())?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(e) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Couldn't save config: {e}"));
    }

    if let Err(e) = fs::rename(&tmp_path, &target_path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Couldn't save config: {e}"));
    }

    Ok(())
}

fn clean_path_components(path: &Path) -> PathBuf {
    let mut clean = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                clean.pop();
            }
            other => clean.push(other.as_os_str()),
        }
    }
    clean
}

fn is_drive_or_fs_root(path: &Path) -> bool {
    !path.components().any(|c| matches!(c, Component::Normal(_)))
}

fn normalize_for_compare(path: &Path) -> PathBuf {
    let resolved = fs::canonicalize(to_platform_path(path))
        .unwrap_or_else(|_| clean_path_components(path));
    let displayed = display_path(&resolved);
    #[cfg(windows)]
    {
        PathBuf::from(displayed.to_lowercase())
    }
    #[cfg(not(windows))]
    {
        PathBuf::from(displayed)
    }
}

fn dir_has_markdown_pages(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(to_platform_path(dir)) else {
        return false;
    };
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_file() && name.to_lowercase().ends_with(".md") {
            return true;
        }
        if ft.is_dir() && dir_has_markdown_pages(&entry.path()) {
            return true;
        }
    }
    false
}

pub fn validate_notes_root(raw_path: &Path, app_data_dir: &Path) -> Result<PathBuf, String> {
    let raw_str = raw_path.as_os_str().to_string_lossy();
    if raw_str.trim().is_empty() {
        return Err("Please choose a folder.".to_string());
    }
    if !raw_path.is_absolute() {
        return Err("Please choose an absolute folder path.".to_string());
    }

    let cleaned = clean_path_components(&PathBuf::from(display_path(raw_path)));
    if is_drive_or_fs_root(&cleaned) {
        return Err(
            "A drive root can't be used as your notes folder. Choose a subfolder instead."
                .to_string(),
        );
    }

    let platform_path = to_platform_path(&cleaned);
    let meta = match fs::metadata(&platform_path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Err("That folder doesn't exist.".to_string());
        }
        Err(e) => {
            return Err(format!("Couldn't open that folder: {e}"));
        }
    };

    if !meta.is_dir() {
        return Err("That path is a file, not a folder.".to_string());
    }

    let canonical = fs::canonicalize(&platform_path).unwrap_or_else(|_| cleaned.clone());
    let canonical_display = PathBuf::from(display_path(&canonical));
    if is_drive_or_fs_root(&canonical_display) {
        return Err(
            "A drive root can't be used as your notes folder. Choose a subfolder instead."
                .to_string(),
        );
    }

    let cmp_target = normalize_for_compare(&canonical_display);
    let cmp_app_data = normalize_for_compare(app_data_dir);
    if cmp_target == cmp_app_data || cmp_target.starts_with(&cmp_app_data) {
        let legacy_notes = app_data_dir.join("notes");
        let cmp_legacy = normalize_for_compare(&legacy_notes);
        let is_populated_legacy = cmp_target == cmp_legacy && dir_has_markdown_pages(&canonical_display);
        if !is_populated_legacy {
            return Err("Please choose a folder outside the app's data folder.".to_string());
        }
    }

    let dot_git = to_platform_path(&canonical_display.join(".git"));
    if let Ok(git_meta) = fs::symlink_metadata(&dot_git) {
        if git_meta.is_file() {
            return Err(
                "This folder contains a .git file (like a git submodule or worktree). Choose a regular folder or a full repository checkout instead."
                    .to_string(),
            );
        }
    }

    // Verify we can create and remove a temporary probe file inside the folder.
    let seq = PROBE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let probe_name = format!(".notes-editor-write-test-{}-{seq}", std::process::id());
    let probe_path = to_platform_path(&canonical_display.join(probe_name));
    match File::create(&probe_path) {
        Ok(mut f) => {
            let write_ok = f.write_all(b"ok");
            drop(f);
            let remove_ok = fs::remove_file(&probe_path);
            if write_ok.is_err() || remove_ok.is_err() {
                let _ = fs::remove_file(&probe_path);
                return Err(
                    "The app can't write and remove files in this folder. Check its permissions or choose another folder."
                        .to_string(),
                );
            }
        }
        Err(_) => {
            return Err(
                "The app can't write to this folder. Check its permissions or choose another folder."
                    .to_string(),
            );
        }
    }

    Ok(canonical_display)
}

pub struct FsRoots {
    app_data_dir: PathBuf,
    notes: RwLock<Option<NotesFs>>,
    device: NotesFs,
}

impl FsRoots {
    pub fn new(app_data_dir: PathBuf, notes_root: Option<PathBuf>) -> Self {
        let device_root = app_data_dir.join("device");
        Self {
            app_data_dir,
            notes: RwLock::new(notes_root.map(NotesFs::new)),
            device: NotesFs::new(device_root),
        }
    }

    pub fn from_app_data(app_data_dir: PathBuf) -> Self {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        let notes_root = Some(app_data_dir.join("notes"));

        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        let notes_root = {
            let cfg = read_config(&app_data_dir);
            cfg.notes_root.and_then(|raw| {
                let p = PathBuf::from(&raw);
                if p.is_absolute() && to_platform_path(&p).is_dir() {
                    Some(p)
                } else {
                    None
                }
            })
        };

        Self::new(app_data_dir, notes_root)
    }

    pub fn with_root<T>(
        &self,
        root: &str,
        f: impl FnOnce(&NotesFs) -> Result<T, String>,
    ) -> Result<T, String> {
        match root {
            "notes" => {
                let guard = self
                    .notes
                    .read()
                    .map_err(|_| "Notes folder state lock error".to_string())?;
                let Some(ref nfs) = *guard else {
                    return Err(NO_NOTES_FOLDER_ERROR.to_string());
                };
                f(nfs)
            }
            "device" => f(&self.device),
            other => Err(format!("Unknown file system root \"{other}\"")),
        }
    }

    pub fn notes_root(&self) -> Option<String> {
        let guard = self.notes.read().ok()?;
        guard.as_ref().map(|nfs| display_path(nfs.root()))
    }

    pub fn legacy_notes_root(&self) -> Option<String> {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            None
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let legacy = self.app_data_dir.join("notes");
            if to_platform_path(&legacy).is_dir() && dir_has_markdown_pages(&legacy) {
                Some(display_path(&legacy))
            } else {
                None
            }
        }
    }

    pub fn set_notes_root(&self, raw_path: &str) -> Result<String, String> {
        let validated = validate_notes_root(Path::new(raw_path), &self.app_data_dir)?;
        let display = display_path(&validated);

        write_config(
            &self.app_data_dir,
            &AppConfig {
                notes_root: Some(display.clone()),
            },
        )?;

        let mut guard = self
            .notes
            .write()
            .map_err(|_| "Notes folder state lock error".to_string())?;
        *guard = Some(NotesFs::new(validated));
        Ok(display)
    }
}

#[tauri::command]
async fn get_notes_root(roots: State<'_, FsRoots>) -> Result<Option<String>, String> {
    Ok(roots.notes_root())
}

#[tauri::command]
async fn get_legacy_notes_root(roots: State<'_, FsRoots>) -> Result<Option<String>, String> {
    Ok(roots.legacy_notes_root())
}

#[tauri::command]
async fn set_notes_root(roots: State<'_, FsRoots>, path: String) -> Result<String, String> {
    roots.set_notes_root(&path)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn pick_notes_folder(
    app: AppHandle,
    initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    let mut builder = app.dialog().file().set_title("Choose notes folder");
    if let Some(dir) = initial_dir {
        let p = PathBuf::from(&dir);
        if to_platform_path(&p).is_dir() {
            builder = builder.set_directory(p);
        }
    }
    builder.pick_folder(move |folder| {
        let picked = folder
            .and_then(|f| f.into_path().ok())
            .map(|p| display_path(&p));
        let _ = tx.send(picked);
    });
    tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .map_err(|e| e.to_string())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
async fn pick_notes_folder(_initial_dir: Option<String>) -> Result<Option<String>, String> {
    Ok(None)
}

#[tauri::command]
async fn fs_list(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<Vec<DirEntry>, String> {
    roots.with_root(&root, |nfs| nfs.list(&path))
}

#[tauri::command]
async fn fs_exists(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<Option<EntryKind>, String> {
    roots.with_root(&root, |nfs| nfs.exists(&path))
}

#[tauri::command]
async fn fs_read_text(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<String, String> {
    roots.with_root(&root, |nfs| nfs.read_text(&path))
}

#[tauri::command]
async fn fs_write_text(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
    text: String,
) -> Result<(), String> {
    roots.with_root(&root, |nfs| nfs.write_text(&path, &text))
}

#[tauri::command]
async fn fs_rename(
    roots: State<'_, FsRoots>,
    root: String,
    from: String,
    to: String,
) -> Result<(), String> {
    roots.with_root(&root, |nfs| nfs.rename(&from, &to))
}

#[tauri::command]
async fn fs_remove(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<(), String> {
    roots.with_root(&root, |nfs| nfs.remove(&path))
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
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.plugin(tauri_plugin_dialog::init());

    builder
        .setup(|app| {
            let base = app.path().app_data_dir()?;
            app.manage(FsRoots::from_app_data(base));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_notes_root,
            get_legacy_notes_root,
            set_notes_root,
            pick_notes_folder,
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
        let roots = FsRoots::new(base.clone(), Some(base.join("notes")));

        roots
            .with_root("notes", |notes| notes.write_text("x.md", "secret note"))
            .unwrap();
        roots
            .with_root("device", |device| {
                device.write_text("device-state.json", "{}")
            })
            .unwrap();

        assert!(roots
            .with_root("device", |d| d.exists("../notes/x.md"))
            .is_err());
        assert!(roots
            .with_root("device", |d| d.read_text("../notes/x.md"))
            .is_err());
        assert!(roots
            .with_root("device", |d| d.write_text("../notes/x.md", "nope"))
            .is_err());
        assert!(roots.with_root("device", |d| d.list("../notes")).is_err());
        assert!(roots
            .with_root("device", |d| d.rename("device-state.json", "../notes/x.md"))
            .is_err());
        assert!(roots
            .with_root("device", |d| d.remove("../notes/x.md"))
            .is_err());

        // Unknown root names are rejected
        assert!(roots.with_root("other", |d| d.list("")).is_err());
        assert!(roots.with_root("../notes", |d| d.list("")).is_err());

        // Original note is untouched
        let text = roots
            .with_root("notes", |notes| notes.read_text("x.md"))
            .unwrap();
        assert_eq!(text, "secret note");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn unset_notes_root_fails_with_clear_error() {
        let base = fresh_base("unset");
        let roots = FsRoots::new(base.clone(), None);
        assert_eq!(roots.notes_root(), None);
        let err = roots.with_root("notes", |n| n.list("")).unwrap_err();
        assert!(
            err.to_lowercase().contains("no notes folder"),
            "unexpected error: {err}"
        );
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn set_notes_root_accepts_valid_folder_and_persists_in_config() {
        let base = fresh_base("valid-app");
        let notes = fresh_base("valid-notes");
        fs::create_dir_all(&base).unwrap();
        fs::create_dir_all(&notes).unwrap();

        let roots = FsRoots::from_app_data(base.clone());
        assert_eq!(roots.notes_root(), None);

        let chosen = roots.set_notes_root(notes.to_str().unwrap()).unwrap();
        assert!(!chosen.starts_with(r"\\?\"));
        assert_eq!(roots.notes_root().as_deref(), Some(chosen.as_str()));

        // Notes operations now work against the swapped folder
        roots
            .with_root("notes", |n| n.write_text("Hello.md", "# Hi"))
            .unwrap();
        assert_eq!(fs::read_to_string(notes.join("Hello.md")).unwrap(), "# Hi");

        // Restart remembers the chosen folder from config.json
        let reloaded = FsRoots::from_app_data(base.clone());
        assert_eq!(reloaded.notes_root().as_deref(), Some(chosen.as_str()));

        // If the folder is removed/renamed outside the app, next startup leaves root unset
        fs::remove_dir_all(&notes).unwrap();
        let after_missing = FsRoots::from_app_data(base.clone());
        assert_eq!(after_missing.notes_root(), None);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn set_notes_root_rejects_missing_file_drive_root_app_data_and_relative() {
        let base = fresh_base("reject-app");
        let other = fresh_base("reject-other");
        fs::create_dir_all(&base).unwrap();
        fs::create_dir_all(&other).unwrap();

        let roots = FsRoots::new(base.clone(), None);

        // Missing folder
        let missing = other.join("does-not-exist");
        assert!(roots.set_notes_root(missing.to_str().unwrap()).is_err());

        // Existing file instead of folder
        let file_path = other.join("plain.txt");
        fs::write(&file_path, "hi").unwrap();
        assert!(roots.set_notes_root(file_path.to_str().unwrap()).is_err());

        // Drive root (C:\ on Windows, / on Unix)
        #[cfg(windows)]
        let drive_root = r"C:\";
        #[cfg(not(windows))]
        let drive_root = "/";
        assert!(roots.set_notes_root(drive_root).is_err());

        // Inside app data folder (root itself, device subfolder, and arbitrary subfolder)
        let inside = base.join("inside");
        let empty_legacy = base.join("notes");
        fs::create_dir_all(&inside).unwrap();
        fs::create_dir_all(&empty_legacy).unwrap();
        assert!(roots.set_notes_root(base.to_str().unwrap()).is_err());
        assert!(roots.set_notes_root(inside.to_str().unwrap()).is_err());
        assert!(roots.set_notes_root(empty_legacy.to_str().unwrap()).is_err());

        // Relative path
        assert!(roots.set_notes_root("relative/notes").is_err());
        assert!(roots.set_notes_root("").is_err());

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&other);
    }

    #[test]
    fn set_notes_root_handles_dot_git_file_vs_directory() {
        let base = fresh_base("git-app");
        let with_git_file = fresh_base("git-file");
        let with_git_dir = fresh_base("git-dir");
        fs::create_dir_all(&base).unwrap();
        fs::create_dir_all(&with_git_file).unwrap();
        fs::create_dir_all(with_git_dir.join(".git")).unwrap();
        fs::write(with_git_file.join(".git"), "gitdir: ../real/.git").unwrap();

        let roots = FsRoots::new(base.clone(), None);

        // .git as a file is rejected
        assert!(roots.set_notes_root(with_git_file.to_str().unwrap()).is_err());

        // .git as a directory (normal git checkout) is allowed
        assert!(roots.set_notes_root(with_git_dir.to_str().unwrap()).is_ok());

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&with_git_file);
        let _ = fs::remove_dir_all(&with_git_dir);
    }

    #[test]
    fn legacy_notes_folder_with_pages_is_detected_and_allowed_for_migration() {
        let base = fresh_base("legacy-app");
        let legacy = base.join("notes");
        fs::create_dir_all(&legacy).unwrap();

        let roots = FsRoots::new(base.clone(), None);
        assert_eq!(roots.legacy_notes_root(), None);

        fs::write(legacy.join("Welcome.md"), "# Welcome").unwrap();
        assert!(roots.legacy_notes_root().is_some());

        let chosen = roots.set_notes_root(legacy.to_str().unwrap()).unwrap();
        assert_eq!(roots.notes_root().as_deref(), Some(chosen.as_str()));
        assert_eq!(
            fs::read_to_string(legacy.join("Welcome.md")).unwrap(),
            "# Welcome"
        );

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
