# Google Drive Stage-0 Prototype — Feasibility & Setup Report

This throwaway prototype (`prototypes/gdrive-stage0/`) validates the OAuth 2.0 + PKCE and Google Drive REST API v3 primitives needed for **Feature 6 (Google Sign-In & Google Drive sync)** in `docs/DECISIONS.md` without modifying `src/`, `src-tauri/`, `package.json`, or `Cargo.toml`.

---

## 1. Google Cloud Console Setup (Required Before Live Testing)

1. **Create a Google Cloud Project** (e.g. `notes-editor-sync`) and enable the **Google Drive API** under *APIs & Services → Library*.
2. **Configure the OAuth Consent Screen** (*Google Auth Platform → Branding / Audience / Data Access*):
   - **User Type:** External.
   - **Scopes (non-sensitive):**
     - `https://www.googleapis.com/auth/drive.appdata` (hidden app-private folder for device registry, sync metadata, and workspace pointer).
     - `https://www.googleapis.com/auth/drive.file` (per-file access only to files/folders created or opened by this app — avoids Google's restricted-scope security audit).
   - **Privacy Policy URL:** Required before publishing out of Testing mode (a simple static GitHub Pages privacy page stating notes stay in the user's own Drive with zero developer servers is sufficient).
   - **Leave Testing Mode ("In production"):** While an External OAuth app is in **Testing** mode, Google **expires refresh tokens after 7 days**, forcing weekly re-logins. Publishing the consent screen (with only `drive.appdata` + `drive.file`, both non-sensitive scopes) removes the 7-day expiry without needing a paid CASA security audit.
3. **Create OAuth 2.0 Client IDs** (*APIs & Services → Credentials*):
   - **Desktop app (Windows):** Type = *Desktop app*. Supports loopback redirects (`http://127.0.0.1:<ephemeral-port>/callback`) + PKCE S256. Google still issues a `client_secret` for Desktop clients (Google's token endpoint expects it for Desktop-type clients even with PKCE; it is not considered confidential by Google, and must never be committed to git — load via env/build config).
   - **Android app:** Type = *Android*. Requires the app's Android `package_name` (from `src-tauri/tauri.conf.json`) and the signing keystore's **SHA-1 fingerprint** (`keytool -list -v -keystore ...`). No client secret is used on Android.

### Running the Desktop Live Gate
```powershell
$env:GOOGLE_CLIENT_ID = "<desktop-client-id>.apps.googleusercontent.com"
$env:GOOGLE_CLIENT_SECRET = "<desktop-client-secret>"   # if required by your Desktop client
node prototypes/gdrive-stage0/run-proto.mjs
```
The script performs a 6-step end-to-end check: `appDataFolder` JSON round-trip, folder creation, `.md` + `.png` multipart upload & byte verification, optimistic version-check pass + stale conflict rejection, folder move (`addParents`/`removeParents`), and full cleanup.

---

## 2. Mapping Drive API v3 onto Our Sync Engine (`src/core/sync-run.ts`)

Our existing `Remote` interface in `src/core/sync-run.ts` is Git-tree shaped (`getHead`, `getFiles`, `createTree`, `createCommit`, `updateRef` with atomic CAS). Google Drive v3 differs in four fundamental ways that our provider-agnostic sync layer must accommodate:

| Sync capability | GitHub (`Remote`) | Google Drive v3 | Required design adaptation |
| --- | --- | --- | --- |
| **Atomic multi-file commit** | Single `updateRef` CAS commits all adds/edits/renames/deletes together | **None** — every file create, update, move, and trash is a separate HTTP call | **Move / sync journal** in `appDataFolder` (or local `sync-state.json`): record planned renames/moves before executing so an interrupted sync resumes idempotently without losing or duplicating notes. |
| **Compare-and-swap (CAS) on update** | `updateRef(commit, expected)` rejects if branch moved | **None** — `PATCH /upload/drive/v3/files/{id}` overwrites unconditionally | **Optimistic version check** (`updateFileChecked`): read `version` + `md5Checksum` immediately before upload (reject with `DriveConflictError` if changed) and re-check `version` after upload; if another device raced during upload, pull remote revision and run 3-way merge. |
| **Unique paths** | Git trees enforce unique paths per folder | Drive allows **multiple non-trashed files with the exact same `name` in the same folder** | Run `findDuplicateNames(files)` on every sync listing; deterministically pick canonical file (or surface/merge duplicates rather than silently hiding one). |
| **Version history** | Repo-wide commit log | **Per-file revisions only** (`GET /drive/v3/files/{id}/revisions`) | Maps cleanly to our existing per-page **History** panel (`page-history.ts`), using Drive's per-file revision list instead of Git commits. |

### `appDataFolder` + `drive.file` Workspace Discovery
- Store `workspace.json` (root notes folder `id`) and `devices/<deviceId>.json` inside `appDataFolder` (`drive.appdata` scope).
- Store actual `.md` notes and `.assets/` files inside a visible Drive folder (e.g. `Notes Editor/`) created under `drive.file` scope so users can still inspect or back up their plain Markdown files in Google Drive.

---

## 3. Android Sign-In Feasibility (Tauri 2)

Two viable paths exist for Android Google Sign-In in Tauri 2:

1. **Chrome Custom Tabs + OAuth 2.0 PKCE + App Links / Custom URI Scheme (Recommended for v1 Drive):**
   - Uses the exact same OAuth 2.0 + PKCE code path as Desktop (`buildGoogleAuthUrl`, `deriveCodeChallenge`, token exchange/refresh), keeping one shared pure-TS auth implementation.
   - Launches Android Chrome Custom Tabs (never an embedded WebView, which Google blocks with `disallowed_useragent`) and redirects back to the app via a registered Android redirect URI (`com.googleusercontent.apps.<client-id>:/oauth2redirect`).
   - Zero third-party Rust/Gradle Google Play Services plugin lock-in; works even on devices without up-to-date Play Services Credential Manager.
2. **Community `tauri-plugin-google-auth` (Native Credential Manager / Play Services):**
   - Gives a native one-tap bottom sheet on Android, but adds a community native plugin dependency, Play Services coupling, and extra Gradle/ProGuard maintenance; also requires requesting Drive OAuth authorization separately via `AuthorizationClient` (`drive.appdata` + `drive.file` scopes are not granted by Sign-In ID tokens alone).

### Real-Device Gate Still Needed Before Full Implementation
Before building full Drive sync on Android, verify on a physical Windows PC + Android phone signed into the **same Google account** with the **same Google Cloud project**:
1. A folder + `.md` file created by the Windows Desktop OAuth client under `drive.file` scope is **visible and writable** by the Android OAuth client in the same Google Cloud project (Google documents `drive.file` as scoped per-project, not per-client-ID, but verifying cross-client visibility on a real device is a mandatory gate).
2. Refresh tokens stored in Windows Credential Manager and Android Keystore silently refresh access tokens after > 1 hour without prompting.
