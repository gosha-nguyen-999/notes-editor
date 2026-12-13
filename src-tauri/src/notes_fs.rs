use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

const BLOCKED_ATTACHMENT_EXTENSIONS: &[&str] = &[
    ".exe", ".bat", ".cmd", ".com", ".msi", ".ps1", ".vbs", ".vbe", ".js", ".jse", ".wsf",
    ".wsh", ".scr", ".pif", ".lnk", ".hta", ".reg", ".sh", ".apk",
];

pub fn is_blocked_attachment_extension(path: &str) -> bool {
    let base = path.rsplit(['/', '\\']).next().unwrap_or(path);
    let Some(dot) = base.rfind('.') else {
        return false;
    };
    if dot == 0 || dot == base.len() - 1 {
        return false;
    }
    let ext = base[dot..].to_ascii_lowercase();
    BLOCKED_ATTACHMENT_EXTENSIONS.contains(&ext.as_str())
}

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EntryKind {
    File,
    Dir,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct DirEntry {
    pub name: String,
    pub kind: EntryKind,
}

pub struct NotesFs {
    root: PathBuf,
}

impl NotesFs {
    /// Everything happens inside `root`. The root folder is created when first needed.
    pub fn new(root: PathBuf) -> NotesFs {
        NotesFs {
            root: normalize_root(root),
        }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn list(&self, path: &str) -> Result<Vec<DirEntry>, String> {
        let full = self.resolve(path, true)?;
        let read_dir = match fs::read_dir(&full) {
            Ok(rd) => rd,
            Err(e) if is_missing_error(&e) => return Ok(Vec::new()),
            Err(e) => return Err(format!("Failed to list \"{path}\": {e}")),
        };

        let mut entries = Vec::new();
        for item in read_dir {
            let entry = item.map_err(|e| format!("Failed to read entry in \"{path}\": {e}"))?;
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            let file_type = entry
                .file_type()
                .map_err(|e| format!("Failed to inspect \"{name}\": {e}"))?;

            let kind = if file_type.is_dir() {
                EntryKind::Dir
            } else if file_type.is_file() {
                EntryKind::File
            } else {
                // Follow symlinks if any exist
                match fs::metadata(entry.path()) {
                    Ok(meta) if meta.is_dir() => EntryKind::Dir,
                    Ok(meta) if meta.is_file() => EntryKind::File,
                    _ => continue,
                }
            };

            entries.push(DirEntry { name, kind });
        }

        Ok(entries)
    }

    pub fn exists(&self, path: &str) -> Result<Option<EntryKind>, String> {
        let full = self.resolve(path, true)?;
        if path.is_empty() {
            return Ok(Some(EntryKind::Dir));
        }

        match fs::metadata(&full) {
            Ok(meta) if meta.is_dir() => Ok(Some(EntryKind::Dir)),
            Ok(meta) if meta.is_file() => Ok(Some(EntryKind::File)),
            Ok(_) => Ok(None),
            Err(e) if is_missing_error(&e) => Ok(None),
            Err(e) => Err(format!("Failed to inspect \"{path}\": {e}")),
        }
    }

    pub fn read_text(&self, path: &str) -> Result<String, String> {
        let full = self.resolve(path, false)?;
        fs::read_to_string(&full).map_err(|e| format!("Failed to read \"{path}\": {e}"))
    }

    pub fn read_bytes(&self, path: &str) -> Result<Vec<u8>, String> {
        let full = self.resolve(path, false)?;
        fs::read(&full).map_err(|e| format!("Failed to read \"{path}\": {e}"))
    }

    /// Recursively lists `""` and all non-hidden subfolders in a single call.
    pub fn list_all(&self) -> Result<HashMap<String, Vec<DirEntry>>, String> {
        let mut out = HashMap::new();
        let mut stack = vec![String::new()];
        while let Some(dir) = stack.pop() {
            let entries = self.list(&dir)?;
            for entry in &entries {
                if entry.kind == EntryKind::Dir && !entry.name.starts_with('.') {
                    let child = if dir.is_empty() {
                        entry.name.clone()
                    } else {
                        format!("{dir}/{}", entry.name)
                    };
                    stack.push(child);
                }
            }
            out.insert(dir, entries);
        }
        Ok(out)
    }

    /// Reads many UTF-8 text files in one call. Missing files are omitted; invalid paths fail.
    pub fn read_many_text(&self, paths: &[String]) -> Result<HashMap<String, String>, String> {
        let mut resolved = Vec::with_capacity(paths.len());
        for path in paths {
            resolved.push((path.as_str(), self.resolve(path, false)?));
        }

        if resolved.len() < 32 {
            let mut out = HashMap::with_capacity(resolved.len());
            for (path, full) in resolved {
                if let Ok(text) = fs::read_to_string(&full) {
                    out.insert(path.to_string(), text);
                }
            }
            return Ok(out);
        }

        let workers = std::thread::available_parallelism()
            .map(|n| n.get().clamp(2, 6))
            .unwrap_or(4);
        let chunk_size = resolved.len().div_ceil(workers);
        let partial: Result<Vec<Vec<(String, String)>>, String> = std::thread::scope(|scope| {
            let handles: Vec<_> = resolved
                .chunks(chunk_size)
                .map(|chunk| {
                    scope.spawn(move || {
                        let mut local = Vec::with_capacity(chunk.len());
                        for (path, full) in chunk {
                            if let Ok(text) = fs::read_to_string(full) {
                                local.push(((*path).to_string(), text));
                            }
                        }
                        local
                    })
                })
                .collect();
            let mut results = Vec::with_capacity(handles.len());
            for h in handles {
                let batch = h
                    .join()
                    .map_err(|_| "Worker thread panicked while reading files.".to_string())?;
                results.push(batch);
            }
            Ok(results)
        });
        let partial = partial?;

        let mut out = HashMap::with_capacity(resolved.len());
        for batch in partial {
            for (k, v) in batch {
                out.insert(k, v);
            }
        }
        Ok(out)
    }

    pub fn write_text(&self, path: &str, text: &str) -> Result<(), String> {
        self.write_bytes(path, text.as_bytes())
    }

    pub fn write_bytes(&self, path: &str, bytes: &[u8]) -> Result<(), String> {
        let full = self.resolve(path, false)?;

        if let Ok(meta) = fs::metadata(&full) {
            if meta.is_dir() {
                return Err(format!("Cannot write file over directory \"{path}\""));
            }
        }

        let parent = full
            .parent()
            .ok_or_else(|| format!("Invalid target path \"{path}\""))?;
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create parent directories for \"{path}\": {e}"))?;

        let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let tmp_name = format!(".tmp-{}-{seq}", std::process::id());
        let tmp_path = parent.join(tmp_name);

        let write_result = (|| -> std::io::Result<()> {
            let mut file = File::create(&tmp_path)?;
            file.write_all(bytes)?;
            file.sync_all()?;
            Ok(())
        })();

        if let Err(e) = write_result {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("Failed to write \"{path}\": {e}"));
        }

        if let Err(e) = fs::rename(&tmp_path, &full) {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("Failed to finalize write for \"{path}\": {e}"));
        }

        Ok(())
    }

    pub fn rename(&self, from: &str, to: &str) -> Result<(), String> {
        let from_full = self.resolve(from, false)?;
        let to_full = self.resolve(to, false)?;

        let from_meta = fs::metadata(&from_full)
            .map_err(|e| format!("Source not found \"{from}\": {e}"))?;

        if from_meta.is_dir() && to.starts_with(&format!("{from}/")) {
            return Err(format!("Cannot move directory \"{from}\" into \"{to}\""));
        }

        let is_case_only = from != to && from.to_lowercase() == to.to_lowercase();

        if is_case_only {
            let (parent_dir, target_name) = match to.rsplit_once('/') {
                Some((parent, name)) => (parent, name),
                None => ("", to),
            };
            let existing_entries = self.list(parent_dir)?;
            if existing_entries.iter().any(|e| e.name == target_name) {
                return Err(format!("Target already exists: \"{to}\""));
            }
        } else {
            match fs::metadata(&to_full) {
                Ok(_) => return Err(format!("Target already exists: \"{to}\"")),
                Err(e) if is_missing_error(&e) => {}
                Err(e) => return Err(format!("Failed to inspect target \"{to}\": {e}")),
            }
        }

        if let Some(parent) = to_full.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create target parent for \"{to}\": {e}"))?;
        }

        fs::rename(&from_full, &to_full)
            .map_err(|e| format!("Failed to rename \"{from}\" to \"{to}\": {e}"))
    }

    pub fn remove(&self, path: &str) -> Result<(), String> {
        let full = self.resolve(path, false)?;
        let meta =
            fs::metadata(&full).map_err(|e| format!("Path not found \"{path}\": {e}"))?;

        if meta.is_dir() {
            fs::remove_dir(&full)
                .map_err(|e| format!("Failed to remove directory \"{path}\": {e}"))
        } else {
            fs::remove_file(&full).map_err(|e| format!("Failed to remove file \"{path}\": {e}"))
        }
    }

    pub fn resolve_attachment_for_open(&self, path: &str) -> Result<PathBuf, String> {
        let full = self.resolve(path, false)?;
        let parts: Vec<&str> = path.split('/').collect();
        if parts.len() < 3 || parts[parts.len() - 2] != ".assets" {
            return Err("Invalid attachment path.".to_string());
        }
        for part in &parts[..parts.len() - 2] {
            if part.starts_with('.') {
                return Err("Invalid attachment path.".to_string());
            }
        }
        if parts[parts.len() - 1].starts_with('.') {
            return Err("Invalid attachment path.".to_string());
        }
        if is_blocked_attachment_extension(path) {
            return Err("This file type can't be opened directly.".to_string());
        }
        match fs::metadata(&full) {
            Ok(meta) if meta.is_file() => Ok(full),
            _ => Err("Attachment not found.".to_string()),
        }
    }

    fn resolve(&self, path: &str, allow_empty: bool) -> Result<PathBuf, String> {
        if path.is_empty() {
            if allow_empty {
                return Ok(to_platform_path(&self.root));
            }
            return Err("Path cannot be empty".to_string());
        }

        if path.starts_with('/') || path.ends_with('/') {
            return Err(format!("Invalid path \"{path}\": leading or trailing slash"));
        }
        if path.contains('\\') || path.contains(':') || path.contains('\0') {
            return Err(format!("Invalid path \"{path}\": forbidden separator"));
        }

        let mut full = self.root.clone();
        for segment in path.split('/') {
            if segment.is_empty() || segment == "." || segment == ".." {
                return Err(format!("Invalid path \"{path}\": invalid segment"));
            }
            full.push(segment);
        }

        Ok(to_platform_path(&full))
    }
}

fn is_missing_error(err: &std::io::Error) -> bool {
    if matches!(err.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) {
        return true;
    }
    #[cfg(windows)]
    {
        // ERROR_DIRECTORY (267) when traversing through a file as if it were a folder
        if err.raw_os_error() == Some(267) {
            return true;
        }
    }
    false
}

fn normalize_root(root: PathBuf) -> PathBuf {
    let abs = if root.is_absolute() {
        root
    } else {
        std::env::current_dir()
            .map(|cwd| cwd.join(&root))
            .unwrap_or(root)
    };

    let mut clean = PathBuf::new();
    for comp in abs.components() {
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

#[cfg(windows)]
pub(crate) fn to_platform_path(path: &Path) -> PathBuf {
    let s = path.as_os_str().to_string_lossy();
    if s.starts_with(r"\\?\") || s.starts_with(r"\\.\") {
        return path.to_path_buf();
    }
    if let Some(unc) = s.strip_prefix(r"\\") {
        return PathBuf::from(format!(r"\\?\UNC\{unc}"));
    }
    PathBuf::from(format!(r"\\?\{s}"))
}

#[cfg(not(windows))]
pub(crate) fn to_platform_path(path: &Path) -> PathBuf {
    path.to_path_buf()
}

pub(crate) fn display_path(path: &Path) -> String {
    let s = path.as_os_str().to_string_lossy();
    if let Some(rest) = s
        .strip_prefix(r"\\?\UNC\")
        .or_else(|| s.strip_prefix(r"\\?\unc\"))
    {
        return format!(r"\\{rest}");
    }
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        return rest.to_string();
    }
    s.into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fresh_dir(label: &str) -> PathBuf {
        let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "notes-fs-unit-{}-{}-{seq}",
            label,
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn case_only_rename_checks_exact_target_name_in_parent_dir() {
        let root = fresh_dir("case-only");
        let nfs = NotesFs::new(root.clone());

        nfs.write_text("sub/work.md", "w").unwrap();
        // Exact entry "Work.md" does not exist in "sub", so capitals-only rename succeeds.
        nfs.rename("sub/work.md", "sub/Work.md").unwrap();
        assert_eq!(nfs.read_text("sub/Work.md").unwrap(), "w");

        // Exact same name still fails (not case-only, target exists).
        assert!(nfs.rename("sub/Work.md", "sub/Work.md").is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(not(windows))]
    #[test]
    fn case_only_rename_refuses_existing_exact_target_on_case_sensitive_fs() {
        let root = fresh_dir("case-sensitive-clash");
        let nfs = NotesFs::new(root.clone());

        nfs.write_text("work.md", "lower").unwrap();
        nfs.write_text("Work.md", "upper").unwrap();

        assert!(nfs.rename("work.md", "Work.md").is_err());
        assert_eq!(nfs.read_text("work.md").unwrap(), "lower");
        assert_eq!(nfs.read_text("Work.md").unwrap(), "upper");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn list_all_and_read_many_text_batch_safely() {
        let root = fresh_dir("batch");
        let nfs = NotesFs::new(root.clone());

        nfs.write_text("Top.md", "top body").unwrap();
        nfs.write_text("Top/Child.md", "child body").unwrap();
        nfs.write_text(".hidden/Secret.md", "hidden").unwrap();

        let tree = nfs.list_all().unwrap();
        assert!(tree.contains_key(""));
        assert!(tree.contains_key("Top"));
        assert!(!tree.contains_key(".hidden"));

        let texts = nfs
            .read_many_text(&[
                "Top.md".to_string(),
                "Top/Child.md".to_string(),
                "Missing.md".to_string(),
            ])
            .unwrap();
        assert_eq!(texts.get("Top.md").map(String::as_str), Some("top body"));
        assert_eq!(
            texts.get("Top/Child.md").map(String::as_str),
            Some("child body")
        );
        assert!(!texts.contains_key("Missing.md"));

        assert!(nfs.read_many_text(&["../escape.md".to_string()]).is_err());

        let _ = fs::remove_dir_all(&root);
    }
}
