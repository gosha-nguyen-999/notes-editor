# Task 078: Default Web App URL (`VITE_DEFAULT_WEB_APP_URL`), Auto-Sync New Origin & Compact Share UX

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Remove the one-time manual Web app URL friction on Windows and Android and make the **Share** dialog cleaner:
1. Support an optional build-time default `VITE_DEFAULT_WEB_APP_URL` (set locally in gitignored `.env.local` — never commit real personal URLs to git) as fallback when `.notes-editor/shares.json` has no `webUrl` yet.
2. Auto-update synced `.notes-editor/shares.json` `webUrl` whenever you sign in on a different `https://` web origin (for example if you later switch to a custom domain).
3. In `ShareDialog.tsx`, when `webUrl` is already configured (and not being edited), lead immediately with **Personal link** and **Public link** and tuck the Web app URL into a compact one-line footer (`Web app: <url> · Change`).
4. Fix the **Device name** input reset bug in `ConnectGitHubScreen.tsx` and `ConnectGoogleScreen.tsx` where clearing the field immediately snapped it back to `"Web browser"` / the default name.
5. Clarify Step 2 in `ConnectGitHubScreen.tsx` so it clearly states you can skip to Step 3 and paste a saved token (and explains that GitHub won't show a token again after creation).
6. Fix `tokenCreationUrl` in `src/core/account.ts` to use `expires_in=365` instead of `366` (GitHub rejects 366 days with *"The requested expiration (366 days) exceeds the allowed limit of 365 days"*).

## Read first
- `src/core/public-shares.ts` (`normalizeWebAppUrl`, `setPublicSharesWebUrl`).
- `src/ui/ShareDialog.tsx`, `src/ui/App.tsx`, `src/ui/App.css`.
- `docs/WEB-DEPLOY.md`.
- `AGENTS.md` (zero new dependencies; never edit `tests/`; never commit real personal URLs, repos, or tokens).

## Steps

### 1. Add `resolveEffectiveWebUrl` in `src/core/public-shares.ts`
- Export:
  ```ts
  export function resolveEffectiveWebUrl(params: {
    isWeb: boolean;
    currentHref?: string | null;
    syncedWebUrl?: string | null;
    defaultWebUrl?: string | null;
  }): string | null
  ```
- Behavior:
  - When `isWeb` is `true`: returns `normalizeWebAppUrl(currentHref)`.
  - When `isWeb` is `false` (Windows/Android): returns `normalizeWebAppUrl(syncedWebUrl) ?? normalizeWebAppUrl(defaultWebUrl)`.

### 2. Wire `VITE_DEFAULT_WEB_APP_URL` and origin auto-update in `src/ui/App.tsx`
- Read `const ENV_DEFAULT_WEB_APP_URL = normalizeWebAppUrl((import.meta.env.VITE_DEFAULT_WEB_APP_URL as string | undefined) ?? null);`
- Use `resolveEffectiveWebUrl` in both `getEffectiveWebUrl()` and `effectiveWebUrl`.
- Update the Web auto-record `useEffect`:
  - Whenever `isWebRuntime()`, signed in (`account?.mode === "google" || account?.mode === "github"`), `publicSharesLoadedRef.current` is true, and `window.location.origin.startsWith("https://")`, if `normalized !== publicSharesData.webUrl`, save `normalized` into synced `.notes-editor/shares.json` via `setPublicSharesWebUrl`. (This updates `webUrl` both on first visit AND if you later move your web app to a custom domain.)

### 3. Compact Web app URL footer in `src/ui/ShareDialog.tsx` & `src/ui/App.css`
- When `showWebUrlConfig` is `true`:
  - If `!webUrl || editingUrl`: show the Web app URL input form at the top (so entering or changing the URL is front-and-center).
  - If `webUrl && !editingUrl`: render **Personal link (only you)** and **Public link (anyone with the link)** first, and place a compact single-line footer (`className="share-web-url-footer"`) at the bottom showing `Web app:` + the URL + a compact **Change** button.
- Style `.share-web-url-footer` cleanly in `src/ui/App.css` (muted small text, ellipsis truncation for long URLs, subtle inline **Change** button).

### 4. Fix Device name reset bug in `ConnectGitHubScreen.tsx` & `ConnectGoogleScreen.tsx`
- Both screens currently have a `useEffect` with `deviceName` in the dependency array that immediately resets `deviceName` back to `defaultDeviceNameValue` whenever the user clears the input (`!deviceName`).
- Track `const [deviceNameEdited, setDeviceNameEdited] = useState(false);` (set to `true` in the Device name input's `onChange`), and only auto-populate `defaultDeviceNameValue` inside `useEffect` when `!deviceNameEdited` — so clearing or backspacing `"Web browser"` stays empty until the user types their own name.

### 5. Clarify Step 2 token guide in `src/ui/ConnectGitHubScreen.tsx`
- Update Step 2's heading and copy so users know they do **not** have to create a new token every time:
  - Heading: `Use an existing token, or create one`
  - Short note above the button: `Already have a saved token for this repo? Skip straight to Step 3 and paste it.`
  - Button label: `Create new token on GitHub`
  - Guide bullets:
    - `Repository access: Only select repositories → your notes repo.`
    - `Permissions: Contents → Read and write.`
    - `Generate, copy it, and save it in your password manager (GitHub won't show it again).`
    - `Optional: create a separate token for shared or untrusted devices so you can revoke it on its own.`

### 6. Fix `expires_in` in `src/core/account.ts` (`366` → `365`)
- Update `tokenCreationUrl` in `src/core/account.ts` (line 106) so `url.searchParams.set("expires_in", "365")` (GitHub enforces a 365-day maximum in non-leap years; `tests/account.test.ts` has been updated to expect `"365"`).

### 7. Document `VITE_DEFAULT_WEB_APP_URL` in `docs/WEB-DEPLOY.md`
- Add a brief note explaining that desktop/Android builds can optionally bake in a default web app URL via `VITE_DEFAULT_WEB_APP_URL` in local gitignored `.env.local` (overridden automatically by `.notes-editor/shares.json` whenever synced).

## Screenshots
Save in `tasks/screenshots/078/`:
1. `01-share-dialog-compact-footer.png` — Desktop `ShareDialog` with a configured placeholder Web app URL (`https://notes-editor.example.workers.dev`) leading immediately with **Personal link** and **Public link**, with the compact one-line **Web app** footer + **Change** button at the bottom.

## Tests
`tests/default-web-url-and-share-ux.test.ts` covers:
- `resolveEffectiveWebUrl` precedence: live browser href on web, synced `webUrl` over build default on desktop/Android, build default fallback when synced `webUrl` is absent/invalid, `null` when both absent/invalid.
- `App.tsx` wiring (`VITE_DEFAULT_WEB_APP_URL`, `resolveEffectiveWebUrl`, origin auto-update when `normalized !== publicSharesData.webUrl`).
- `ShareDialog.tsx` compact footer wiring (`share-web-url-footer`, `Personal link` / `Public link` rendered before the compact footer).
- `docs/WEB-DEPLOY.md` mentions `VITE_DEFAULT_WEB_APP_URL`.

Run:
- `npx vitest run tests/default-web-url-and-share-ux.test.ts`
- `npm test`
- `npm run typecheck`
- `npm run build`
- `npm run test:rust`

## Out of scope
- Auto-publishing edits to public snapshots on save/sync (manual **Update** stays intentional).
- Any hardcoded personal Cloudflare subdomain in tracked files.
- Any new npm or Cargo dependencies.

## Done when
- [x] `resolveEffectiveWebUrl` is exported from `src/core/public-shares.ts`.
- [x] `App.tsx` reads `VITE_DEFAULT_WEB_APP_URL`, uses `resolveEffectiveWebUrl`, and auto-updates synced `webUrl` when visiting a different `https://` web origin.
- [x] `ShareDialog.tsx` shows Personal & Public links first and tucks configured `webUrl` into a compact footer with **Change**.
- [x] `ConnectGitHubScreen.tsx` and `ConnectGoogleScreen.tsx` no longer reset `deviceName` back to the default after the user edits/clears it.
- [x] `ConnectGitHubScreen.tsx` Step 2 clearly explains you can reuse a saved token (skip to Step 3) and that GitHub won't show a token again.
- [x] `src/core/account.ts` sets `expires_in` to `"365"` (passes `tests/account.test.ts`).
- [x] `docs/WEB-DEPLOY.md` documents `VITE_DEFAULT_WEB_APP_URL`.
- [x] Screenshot saved in `tasks/screenshots/078/`.
- [x] `tests/default-web-url-and-share-ux.test.ts`, full `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` all pass.
