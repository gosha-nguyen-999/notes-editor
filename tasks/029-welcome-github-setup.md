# Task 029: Welcome screen, GitHub token setup and secure token storage

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
On first launch the user picks **This device only** or **Sync with GitHub**. The GitHub path guides them through making a fine-grained token for their notes repo, checks it, and stores it in the system's secure storage. Nothing is synced yet; that's tasks 030–031. A "Sign out / clear token" action removes it. Task 028 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Repos, setup and security", "Welcome and sign-in screen", "Storage provider and sign-in", "Settings" (token: device only, OS credential store), "Security".
- The notes-folder screen from task 027 (Windows), `src/platform/index.ts`, `src/core/device-state.ts` (device-only JSON files).

## Core logic: `src/core/account.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
export interface RepoRef { owner: string; repo: string }
/** owner/repo, https://github.com/owner/repo(.git), github.com/…, git@github.com:owner/repo.git; GitHub's name rules. */
export function parseRepoInput(text: string): RepoRef | null;
export type TokenKind = "fine-grained" | "classic" | "invalid";
export function tokenKind(text: string): TokenKind;   // only fine-grained tokens are accepted
/** https://github.com/settings/personal-access-tokens/new?name=…&description=…&target_name=owner&expires_in=366&contents=write */
export function tokenCreationUrl(ref: RepoRef, deviceName: string): string;
export type AccessResult =
  | { ok: true; defaultBranch: string; isEmpty: boolean }
  | { ok: false; reason: "bad-token" | "not-found" | "read-only" | "rate-limited" | "offline" | "error"; message: string };
export interface RepoResponse { status: number; body?: {...} | null; rateLimitRemaining?: number | null }
/** Reads GET /repos/{owner}/{repo}; null response = offline. */
export function interpretRepoResponse(r: RepoResponse | null): AccessResult;
export type Account =
  | { version: 1; mode: "device"; deviceName: string }
  | { version: 1; mode: "github"; deviceName: string; owner: string; repo: string; branch: string };
export function isValidBranch(b: string): boolean;     // git's ref name rules
export function parseAccount(text: string | null): Account | null;  // null → show the welcome screen
export function serializeAccount(a: Account): string;  // never contains the token
export function defaultDeviceName(platform: "windows" | "android", hostname: string | null): string;
```
GitHub's URL parameters for pre-filling fine-grained tokens are fairly new. Open the link once and check that the name, owner, expiry and Contents permission come pre-filled. If a parameter is ignored, say so in the PR; the guide text below covers the rest by hand.

## Token storage (Rust, behind `src/platform`)
- Commands `token_save(account_key, token)`, `token_load(account_key) -> Option<String>`, `token_clear(account_key)`. `account_key` is `github:<owner>/<repo>`.
- **Windows**: the Windows Credential Manager through the `keyring` crate (allowed), target name `notes-editor:<account_key>`.
- **Android**: a small Kotlin part of the app (a Tauri mobile plugin inside this repo, not a new dependency):
  - It encrypts the token with an AES-GCM key held in the Android Keystore (alias `notes-editor-token`), and stores the ciphertext in the app's private files.
  - If the key is gone after a backup restore, treat the token as missing.
- The token is never written to a JSON file, a log or the console. The account file (`account.json` in the device folder) holds only `serializeAccount`.
- Check the app's CSP: `connect-src` allows `https://api.github.com` (needed now for the check) and nothing broader.

## Screens
Use `theme.css`. A centred column, max 480 px, on both platforms.

**Welcome**
```
Notes Editor
Plain markdown notes, synced to your own GitHub.

[ This device only ]      Notes stay on this device. You can connect GitHub later.
[ Sync with GitHub  ]     Your notes repo keeps every device in step.
```
- **Offline**: "Sync with GitHub" is greyed out with "Needs an internet connection" (`navigator.onLine` plus the `online` and `offline` events).
- On Windows, both choices then ask for the notes folder (the task 027 component) unless one is already set.
- **This device only**: writes `{mode: "device"}`, then opens the app.

**Connect GitHub** (one screen with three numbered steps):
1. **Your notes repo**. One field, "owner/repo or its GitHub link", checked with `parseRepoInput` as you type. Below it: "Don't have one? Create it from the template", linking to the `notes-template` repo's "Use this template" page; task 037 makes the repo, so the link can point to a constant set in one place.
2. **Make a token for this device**, with a **Create token on GitHub** button that opens `tokenCreationUrl` through `openExternal`. Short guide text:
   - Repository access: *Only select repositories* → your notes repo.
   - Permissions: *Contents → Read and write*.
   - Generate, copy it, and save it in your password manager.
   - One token per device; don't reuse it on another device.
3. **Paste the token**. A password field with a show/hide eye. A classic token gives "This is a classic token, which can reach all your repos. Please make a fine-grained one." Then **Connect**:
   - It calls `GET https://api.github.com/repos/{owner}/{repo}` with `Authorization: Bearer <token>` and shows `interpretRepoResponse`'s message on failure.
   - On success it saves the token, writes the account with the default branch, and opens the app.
   - A small "Branch: main · change" link lets the user pick another branch name, checked with `isValidBranch`.
- **Device name**: a field at the bottom, prefilled with `defaultDeviceName`, using the hostname from Rust on Windows.

**Account menu** (sidebar top menu, next to "Notes folder…"):
- **GitHub** mode: shows `owner/repo · branch · device name`, with **Update token…** (step 3 alone, for an expired token) and **Sign out / clear token**. Signing out clears the token and switches to device-only mode. Local notes stay untouched (confirm first).
- **Device-only** mode: **Connect GitHub…** opens the Connect screen.

## Screenshots
- Windows: `windows-welcome.png`, `windows-connect.png` (filled in, error shown for a wrong token), `windows-account-menu.png`.
- Android emulator: `android-welcome.png`, `android-connect.png`.
- Check, no screenshot:
  - A real fine-grained token for a test repo connects.
  - A read-only token gives the read-only message.
  - After a restart the token loads from Credential Manager (on Windows, `cmdkey /list` shows the entry; say so but don't paste the token).
  - Sign out removes it.
  - Offline greys out GitHub.
  - Whether the token page came pre-filled.

## Tests
- `tests/account.test.ts`. Make it pass. Don't edit it.
- Rust tests where possible (the Windows keyring round trip can be an `#[ignore]` test run by hand).
- All other tests must still pass.

## Out of scope
- Syncing, downloading or uploading (030–031), second-device detection and the import choices (036), Google (V2), the template repo itself (037).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/029/` and the checks described in the pull request.
- [x] No new dependencies except the `keyring` crate.
- [x] Pull request opened with the description from `AGENTS.md`.
