# Task 074: Web Welcome (Google Drive / GitHub / Try demo), Personal Web Links & Cloudflare Pages Deploy

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Make the Web version (from `npm run build` / `npm run dev:vite`) ready to host on Cloudflare Pages:
1. **Web Welcome screen with no local-only mode:** shows **Continue with Google**, **Sync with GitHub**, and **Try demo** (hides **"This device only"** and desktop-only **"Notes folder…"**).
2. **Demo mode:** `"Try demo"` seeds browser IndexedDB with a small curated showcase of sample notes (nested pages, table, checkboxes, toggle, icons) and shows a compact top banner with **Reset demo** and **Connect my account**.
3. **Personal web links (owner-only):** `#/page/<encoded-path>` hash routing on web so any note has a bookmarkable/copyable link that opens directly when signed in (or shows the Welcome/sign-in screen when signed out without leaking anything, then opens the target page after sign-in), plus **Copy web link** in the breadcrumb and page menus on web.
4. **Cloudflare Pages deploy & web limits docs:** `docs/WEB-DEPLOY.md` and an updated `README.md` section stating the web limits clearly.

Windows and Android Tauri behavior stays unchanged.

## Read first
- `docs/DECISIONS.md` (section 3 "Web limits (V2)").
- `src/platform/index.ts` (`isWebRuntime`, `clearWebNotesStorage`, `resetWebStorage`).
- `src/core/account.ts`, `src/core/page-icons.ts`, `src/core/page-paths.ts`.
- `src/ui/WelcomeScreen.tsx`, `src/ui/Breadcrumb.tsx`, `src/ui/RowMenu.tsx`, `src/ui/PageView.tsx`, `src/ui/App.tsx`.
- `README.md`.
- `AGENTS.md` (no new dependencies; never edit `tests/`; no real repos/tokens/personal note titles anywhere).

## Steps

### 1. Add `"demo"` account mode in `src/core/account.ts`
- Extend the `Account` union with:
  ```ts
  | { version: 1; mode: "demo"; deviceName: string; deviceId?: string }
  ```
- Update `parseAccount` and `serializeAccount` to round-trip `mode: "demo"` (same validation rules as `"device"`). Keep all existing `"device"`, `"github"`, and `"google"` behavior unchanged.

### 2. Create `src/core/web-links.ts` (pure personal web link helpers)
- Export:
  - `PERSONAL_PAGE_HASH_PREFIX = "#/page/"`
  - `buildPersonalPageHash(pagePath: string): string`
    - Splits `pagePath` on `/`, trims leading/trailing slashes, encodes each non-empty segment with `encodeURIComponent`, joins with `/`, and prefixes with `#/page/`.
    - Returns `""` if `pagePath` has no non-empty segments.
    - Example: `"Work/Week 2/Q&A"` → `"#/page/Work/Week%202/Q%26A"`.
  - `parsePersonalPageHash(hash: string): string | null`
    - Accepts `"#/page/..."` or `"/page/..."` (normalizing optional leading `#`).
    - Must start with `#/page/`; splits the remainder on `/` and decodes each segment with `decodeURIComponent` (catching malformed `%` sequences and returning `null`).
    - Rejects empty paths, empty segments, `.` or `..` segments, `\`, or control characters (`[\u0000-\u001F\u007F]`).
    - Returns the clean `/`-separated page path (e.g. `"Work/Week 2/Q&A"`), or `null` for non-matching or unsafe hashes.
  - `buildPersonalPageUrl(currentUrl: string, pagePath: string): string`
    - Strips any existing `#...` fragment from `currentUrl` and appends `buildPersonalPageHash(pagePath)`.
    - Returns the stripped base URL if `pagePath` is empty.

### 3. Create `src/core/demo-notes.ts` (curated web demo workspace)
- Export:
  - `DEMO_START_PAGE = "Welcome"`
  - `export interface DemoDataset { files: Record<string, string>; icons: Record<string, string>; startPage: string; }`
  - `buildDemoDataset(): DemoDataset`
    - Returns a clean, generic, inviting 5–7 page demo dataset (no personal data, no real repos):
      - `Welcome.md` — concise intro showcasing headings, checkboxes, a small Markdown table, a `<details>` toggle block, and a `[[Projects/Launch checklist]]` page link.
      - `Projects.md` — parent overview page.
      - `Projects/Launch checklist.md` — nested checklist + table.
      - `Projects/Reading list.md` — nested page with toggles and links.
      - `Quick notes.md` — short scratchpad note.
    - `icons`: a few tasteful icons using values supported by `src/core/page-icons.ts` (e.g. emoji and `svg:...` presets, including `"Welcome"` and `"Projects"`).
  - `seedDemoWorkspace(notesFs: FileSystem): Promise<DemoDataset>`
    - Writes every file in `dataset.files` to `notesFs` and writes `.notes-editor/icons.json` via `PageIconsStore` (or `serializePageIcons`).
    - Returns the dataset.

### 4. Update `src/ui/WelcomeScreen.tsx` for Web vs Desktop/Android
- Add optional props:
  - `webMode?: boolean`
  - `onTryDemo?: () => void`
- Behavior:
  - When `webMode` is `true`:
    - Do **NOT** render **"This device only"** (no local-only mode on web).
    - Render **Continue with Google** (primary), **Sync with GitHub**, and (when `onTryDemo` is provided) **Try demo** (enabled even when offline, with description `"Explore sample notes in your browser. Nothing is uploaded."`).
    - Render a subtle storage-limits note below the options:
      `"Syncs while this tab is open. Clearing browser site data removes your local copy and saved sign-in."`
  - When `webMode` is `false` or omitted: keep the existing desktop/Android layout unchanged.

### 5. Wire Web Welcome, Demo Mode, Sign-out & Personal Links in `src/ui/App.tsx`, `Breadcrumb.tsx`, `PageView.tsx`, `RowMenu.tsx`
- **Web Welcome & no local-only mode (`App.tsx`):**
  - Pass `webMode={isWebRuntime()}` and `onTryDemo={isWebRuntime() ? () => void handleTryDemo() : undefined}` to `WelcomeScreen`.
  - On startup when `isWebRuntime()` is true: if `parsedAccount === null` OR `parsedAccount.mode === "device"`, set `setupStep("welcome")`.
  - Hide desktop-only features on web:
    - `onOpenNotesFolder={platform === "desktop" && !isWebRuntime() ? ... : undefined}`
    - Skip the Windows 259-char `longPaths` toast when `isWebRuntime()` is true.
    - Use `"Web browser"` as the default device name on web (`isWebRuntime() ? "Web browser" : defaultDeviceName(devicePlatform, deviceHostname)`).
  - **Web sign-out:** when `isWebRuntime()` and the user confirms `sign-out` (Google or GitHub), call `resetWebStorage()`, clear in-memory `account`, `tree`, `openPath`, `conflicts`, clear `window.location.hash` if set, and set `setupStep("welcome")` (never fall back to `mode: "device"` on web!).
- **Demo mode (`App.tsx`):**
  - `handleTryDemo`: calls `clearWebNotesStorage()`, calls `seedDemoWorkspace(notesFileSystem())`, saves `{ version: 1, mode: "demo", deviceName: "Web browser" }` to `deviceFileSystem()`, clears cached device/fold/peek state so the demo opens cleanly on `DEMO_START_PAGE` (`"Welcome"`), and sets `setupStep("none")`.
  - When `isWebRuntime() && account?.mode === "demo"`, render a compact, clean banner (`className="demo-banner"`) at the top of the app with:
    - Text: `"Demo mode — changes stay in this browser."`
    - **Reset demo** button: clears web notes (`clearWebNotesStorage()`), re-seeds via `seedDemoWorkspace(notesFileSystem())`, reloads tree/icons/page, opens `DEMO_START_PAGE`, and shows toast `"Demo notes reset."`.
    - **Connect my account** button: opens `setupStep("welcome")` (and allow `Cancel` / `Back` from Connect screens to return cleanly).
  - **Clean switch from Demo → Google Drive / GitHub:** when connecting Google Drive or GitHub while `accountRef.current?.mode === "demo"`, call `clearWebNotesStorage()` before syncing/checking the remote repo so demo notes are never uploaded or merged into the user's real notes!
- **Personal web links (`#/page/<encoded-path>`):**
  - On web (`isWebRuntime()`):
    - Capture any initial `parsePersonalPageHash(window.location.hash)` into a ref (`pendingHashPathRef`) at startup.
    - When signed out, keep showing `WelcomeScreen` (never reveal any page content). After the user signs in (or enters demo) and the tree loads — or after initial sync populates the tree — if `pendingHashPathRef.current` exists in `nextTree`, open it, expand its ancestors, and clear `pendingHashPathRef.current`.
    - Whenever `openPath` changes on web (and `setupStep === "none"`), update the URL hash to `buildPersonalPageHash(openPath)` using `window.history.replaceState(null, "", buildPersonalPageHash(openPath))` (avoiding noisy history entries and `hashchange` loops).
    - Listen to `window` `"hashchange"` on web: parse `window.location.hash` with `parsePersonalPageHash`; if it differs from the current `openPath`:
      - If found in `tree`, open it and expand its ancestors.
      - If not found (and `account` is loaded), show toast `"That page wasn't found in this workspace."`.
  - **Copy web link menu action (web only):**
    - Add optional `onCopyWebLink?: (path: string) => void` to `Breadcrumb.tsx` (in the right-click menu next to `Copy link`) and `PageView.tsx`, and optional `onCopyWebLink?: () => void` to `RowMenu.tsx` (next to `Copy link`).
    - Label: `"Copy web link"`.
    - In `App.tsx`, pass `onCopyWebLink` ONLY when `isWebRuntime()` is true: copies `buildPersonalPageUrl(window.location.href, path)` via `copyText(...)` and shows toast `"Web link copied."`.
- **Styling (`src/ui/App.css`):**
  - Style `.demo-banner` cleanly (subtle tinted surface, compact single row, responsive on narrow mobile screens, subtle secondary buttons matching existing UI tokens) and `.welcome-web-note` on the Welcome screen.

### 6. Docs: `docs/WEB-DEPLOY.md` and `README.md`
- Create `docs/WEB-DEPLOY.md` covering:
  - Hosting on **Cloudflare Pages** (Framework preset: `None`, Build command: `npm run build`, Build output directory: `dist`).
  - Configuring `VITE_GOOGLE_WEB_CLIENT_ID` (Google Cloud Console → OAuth 2.0 Web Client → Authorized JavaScript origins; no Client Secret needed on web).
  - Running locally in a browser (`npm run dev:vite` / `npm run build`).
  - **Web limits** (syncs only while tab is open, clearing site data removes local copy and saved sign-in, tokens live in browser storage, Google web sessions expire after ~1 hour and prompt reconnect, Google Drive / GitHub / Demo only).
- Update `README.md` with a brief **Web version** section describing Google Drive, GitHub, and Try demo, summarizing the web limits, and linking to `docs/WEB-DEPLOY.md`.

## Screenshots
Save in `tasks/screenshots/074/`:
1. `01-web-welcome.png` — Web Welcome screen in Chrome (`npm run dev:vite`) showing **Continue with Google**, **Sync with GitHub**, and **Try demo** (confirming **"This device only"** is NOT shown).
2. `02-web-demo-workspace.png` — Demo mode open on `Welcome` showing the demo banner (**Reset demo** / **Connect my account**), sample notes/icons/table/toggle, and the `#/page/Welcome` personal URL hash in the browser.

## Tests
`tests/web-welcome-demo-links.test.ts` covers:
- `Account` `"demo"` mode parsing & serialization round-trip (plus backward compatibility with `"device"`, `"github"`, `"google"`).
- `buildPersonalPageHash`, `parsePersonalPageHash`, and `buildPersonalPageUrl` (nested paths, spaces, punctuation, Vietnamese Unicode, malformed `%` encodings, `..`/control-char rejection, replacing existing hashes).
- `buildDemoDataset` and `seedDemoWorkspace` on `WebFileSystem` + `MemoryKvStore` (files, nested pages, table/toggle/page-link showcase, icons written cleanly, idempotent reset after `clearAll()`).
- UI wiring checks on `WelcomeScreen.tsx`, `Breadcrumb.tsx`, `RowMenu.tsx`, `App.tsx`, `docs/WEB-DEPLOY.md`, and `README.md`.

Run:
- `npx vitest run tests/web-welcome-demo-links.test.ts`
- `npm test`
- `npm run typecheck`
- `npm run build`
- `npm run test:rust`

## Out of scope
- Public read-only sharing links (`functions/api/share/[[id]].ts`, Cloudflare KV, `#/p/<id>` viewer) — that is **Task 075**.
- Any changes to Windows or Android Tauri desktop/mobile flows.
- Any new npm or Cargo dependencies.

## Done when
- [x] `src/core/account.ts` supports `mode: "demo"` cleanly without breaking existing account modes.
- [x] `src/core/web-links.ts` implements `buildPersonalPageHash`, `parsePersonalPageHash`, and `buildPersonalPageUrl`.
- [x] `src/core/demo-notes.ts` builds and seeds the curated demo workspace with icons.
- [x] `WelcomeScreen.tsx` hides `"This device only"` and shows Google Drive, GitHub, Try demo, and the web limits note when `webMode` is true.
- [x] Demo mode banner (**Reset demo**, **Connect my account**), clean demo→account cleanup, and web sign-out (`resetWebStorage` → Welcome) work in `App.tsx`.
- [x] Personal `#/page/...` hash routing, `hashchange` handling, post-sign-in deep-link open, and **Copy web link** menu item work on web.
- [x] `docs/WEB-DEPLOY.md` and `README.md` document Cloudflare Pages deploy and web limits.
- [x] Screenshots saved in `tasks/screenshots/074/`.
- [x] `tests/web-welcome-demo-links.test.ts`, full `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` all pass.
