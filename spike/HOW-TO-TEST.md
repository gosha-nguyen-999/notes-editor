# Stage 0 Gate — How to Test

This throwaway app checks whether **Tauri 2 + CodeMirror 6** works well enough on both Windows and Android before building the real notes editor (`docs/DECISIONS.md`, section 4).

## Before you start (GitHub test setup)

> Never use your real notes repo or a broad GitHub token.

1. Create a throwaway **test repository** on GitHub (for example, `your-username/stage0-test`) initialized with a `README.md`.
2. Create a **fine-grained personal access token** scoped **only** to that throwaway test repo, with **Contents: Read and write** permission.

## Run on Windows

From a PowerShell terminal in the repository root:

```powershell
cd spike
npm install
npm run tauri dev
```

The **Stage 0 Gate** window will open with a 500-line nested English + Vietnamese checklist.

## Install on an Android phone (Android 12+)

The debug APK is built at:

```text
spike/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

To rebuild it locally if needed (or add `--target aarch64` for a smaller arm64-only APK):

```powershell
cd spike
npm run tauri android build -- --apk --debug
```

### Option A: Install over USB with ADB
1. On your phone, enable **Developer options** and **USB debugging**, then connect via USB and accept the debugging prompt.
2. Run:
   ```powershell
   adb install -r spike/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
   ```

### Option B: Copy the APK directly to the phone
1. Copy `app-universal-debug.apk` to your phone (USB file transfer, Google Drive, etc.).
2. Open it in the phone's Files app.
3. If prompted, allow **Install unknown apps** for your Files app, then tap **Install**.

## Quick guide to the buttons

- **Files:** writes `Test/Sample note.md` in app-private storage, reads it back, compares contents, and lists the folder.
- **Token:** first tap opens a password prompt and saves your test token in OS secure storage (Windows Credential Manager / Android Keystore). Every tap after that — including after closing and reopening the app — reads it back and logs only the last 4 characters (`ends …abcd`).
- **GitHub:** first tap asks for your throwaway `owner/repo` name, then reads `README.md` and creates `stage0/test-<timestamp>.md` via the GitHub Contents API.
- **Notify:** asks for notification permission if needed; on Android schedules a reminder for **10 seconds** later (switch away from the app after tapping so you see it arrive, then tap it to confirm it reopens the app); on Windows shows a notification immediately.
- **Reset text:** restores the 500-line sample checklist.
- **Leaving the app (Check 9):** once both Token and GitHub repo are saved, switch to another app or go to the phone Home screen. The app listens for `visibilitychange` (`hidden`) and immediately starts writing `stage0/leave-<timestamp>.md` to your test repo. Check GitHub to see whether the file appeared.
- **Bottom toolbar (`Tab`, `Shift+Tab`, `[ ]`, `Undo`, `Redo`):** sits directly above the keyboard on Android; tapping buttons should not close the keyboard.

## Stage 0 Checks

Fill in **Result** (`PASS` / `FAIL`) and any **Notes** as you test on PC and phone.

| # | Check | Passes if | Result | Notes |
|---|---|---|---|---|
| 1 | Vietnamese typing on Android (Gboard Telex) | Accents, backspace and suggestions behave normally in a 500-line checklist | | |
| 2 | Vietnamese typing on Windows (Unikey, Windows Vietnamese keyboard) | Same | | |
| 3 | Typing speed on the phone | No visible lag on a 500-line, 5-level checklist | | |
| 4 | Toolbar above the phone keyboard | Stays visible, never hidden behind the keyboard | | |
| 5 | Files in app-private storage | Write, read back and list a note | | |
| 6 | Token storage | Saved securely, survives an app restart | | |
| 7 | GitHub calls | Read and write a file in a test repo | | |
| 8 | Spell check | Misspelled words are underlined | | |
| 9 | Leaving the app on Android | The app notices when you switch away, and a small GitHub write still finishes | | |
| 10 | Reminder notification on Android | The notification permission is asked once, and a scheduled notification appears and opens the app | | |
