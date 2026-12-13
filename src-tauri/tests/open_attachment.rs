use notes_editor_lib::notes_fs::{is_blocked_attachment_extension, NotesFs};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

static COUNTER: AtomicUsize = AtomicUsize::new(0);

struct TempRoot(PathBuf);

impl Drop for TempRoot {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn setup() -> (TempRoot, NotesFs) {
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    let p = std::env::temp_dir().join(format!(
        "notes-open-attachment-test-{}-{}",
        std::process::id(),
        n
    ));
    let _ = std::fs::remove_dir_all(&p);
    let fs = NotesFs::new(p.clone());
    (TempRoot(p), fs)
}

#[test]
fn resolves_existing_safe_page_attachment() {
    let (_root, fs) = setup();
    fs.write_bytes("Work/Week 2/.assets/spec.pdf", b"%PDF-1.4")
        .unwrap();

    let resolved = fs
        .resolve_attachment_for_open("Work/Week 2/.assets/spec.pdf")
        .unwrap();
    assert!(resolved.is_file());
    assert!(resolved.to_string_lossy().ends_with("spec.pdf"));
}

#[test]
fn rejects_blocked_extensions_non_asset_paths_missing_files_and_escapes() {
    let (_root, fs) = setup();
    fs.write_bytes("Work/Week 2/.assets/run.bat", b"@echo off")
        .unwrap();
    fs.write_bytes("Work/Week 2/.assets/tool.EXE", b"MZ")
        .unwrap();
    fs.write_bytes("Work/Week 2/plain.pdf", b"%PDF").unwrap();
    fs.write_bytes(".assets/root.pdf", b"%PDF").unwrap();
    fs.write_bytes("Work/Week 2/.assets/sub/nested.pdf", b"%PDF")
        .unwrap();

    assert!(is_blocked_attachment_extension("run.bat"));
    assert!(is_blocked_attachment_extension("Work/.assets/tool.EXE"));
    assert!(!is_blocked_attachment_extension("Work/.assets/spec.pdf"));

    assert!(fs
        .resolve_attachment_for_open("Work/Week 2/.assets/run.bat")
        .is_err());
    assert!(fs
        .resolve_attachment_for_open("Work/Week 2/.assets/tool.EXE")
        .is_err());
    assert!(fs
        .resolve_attachment_for_open("Work/Week 2/plain.pdf")
        .is_err());
    assert!(fs
        .resolve_attachment_for_open(".assets/root.pdf")
        .is_err());
    assert!(fs
        .resolve_attachment_for_open("Work/Week 2/.assets/sub/nested.pdf")
        .is_err());
    assert!(fs
        .resolve_attachment_for_open("../outside/.assets/a.pdf")
        .is_err());
    assert!(fs
        .resolve_attachment_for_open("Work/Week 2/.assets/missing.pdf")
        .is_err());
}
