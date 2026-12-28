# Deploying the Web Version (Cloudflare Workers or Pages)

Notes Editor builds as a static web app (`dist/`) with a lightweight `/api/share/*` handler for optional read-only public links. Notes are cached in the browser's IndexedDB and synced directly from your browser to Google Drive or your private GitHub repository.

## Running locally in a browser

```bash
npm install
npm run dev:vite
```

To create a production static bundle:

```bash
npm run build
```

This outputs the static site into `dist/`.

## Hosting on Cloudflare Workers (recommended — default Git deploy)

`wrangler.jsonc` configures Cloudflare Workers with Static Assets so `dist/` is served at the edge and `/api/*` routes automatically invoke `src/share/worker.ts` (including CORS headers so Windows and Android apps can also call `/api/share/*`):

1. Push this repository to GitHub and connect it to a **Cloudflare Workers** project.
2. Configure the build and deploy settings:
   - **Build command:** `npm run build`
   - **Deploy command:** `npm run deploy:worker` (or `npx wrangler deploy` if you don't use public links yet)
3. Add build environment variables under **Settings → Build → Variables and secrets**:
   - `VITE_GOOGLE_WEB_CLIENT_ID` *(optional)* — your Google OAuth 2.0 **Web application** Client ID for one-click Google sign-in.
   - `PUBLIC_SHARES_KV_ID` *(optional, for public links)* — the 32-character Workers KV namespace ID (created under **Storage & Databases → Workers KV**). `scripts/deploy-worker.mjs` binds it as `PUBLIC_SHARES` during each deploy via a temporary gitignored config inside `.wrangler/`, so the binding survives every Git redeploy without ever committing your KV ID to git.

## Hosting on Cloudflare Pages

1. Push this repository to GitHub (or connect your existing repo in the Cloudflare dashboard).
2. In **Cloudflare Pages**, create a new project and connect the repository.
3. Configure the build settings:
   - **Framework preset:** `None`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Add environment variables under **Settings → Environment variables** (optional, required only if you want one-click Google sign-in without entering a Client ID manually):
   - `VITE_GOOGLE_WEB_CLIENT_ID` — your Google OAuth 2.0 **Web application** Client ID.
5. Deploy. Every push to your production branch rebuilds `dist/` automatically.

## Setting up Google Sign-In (`VITE_GOOGLE_WEB_CLIENT_ID`)

The web version uses Google Identity Services (GIS) in the browser — **no Client Secret is needed or used on web**.

1. Open [Google Cloud Console](https://console.cloud.google.com/) and enable the **Google Drive API**.
2. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**.
3. Choose **Web application**.
4. Under **Authorized JavaScript origins**, add:
   - Your deployed origin (for example `https://your-project.pages.dev` or your custom domain).
   - `http://localhost:1420` (or your local Vite dev origin) if testing locally.
5. Copy the generated Client ID into `VITE_GOOGLE_WEB_CLIENT_ID` in Cloudflare Pages (or paste it directly into the in-app **Continue with Google** screen).

## Personal web links

Every open page updates the URL hash to `#/page/<encoded-path>` (for example `#/page/Projects/Launch%20checklist`). Use **Copy web link** in a page's menu or breadcrumb right-click menu to bookmark or jump directly to a note. Personal links are owner-only: if you open one while signed out, the app shows the Welcome/sign-in screen without exposing any note content and navigates to the target page once you sign in.

## Public links (Cloudflare Pages Functions + KV)

Public links (`#/p/<id>`) publish a read-only snapshot of a single note so anyone with the link can view it without signing in, while all other notes remain private. They work identically for both **Google Drive** and **GitHub** accounts.

`functions/api/share/[[id]].ts` deploys automatically with Cloudflare Pages. To enable public links:

1. In the Cloudflare dashboard, go to **Storage & Databases → Workers KV** and create a namespace (for example `notes-editor-public-shares`).
2. Open your Cloudflare Pages project and go to **Settings → Functions → KV namespace bindings**.
3. Add a binding for both **Production** and **Preview**:
   - **Variable name:** `PUBLIC_SHARES`
   - **KV namespace:** the namespace you created above
4. Redeploy the project.

In the web app, click **Share** in the page header (or **Share…** in a page menu) to **Make public**, **Copy public link**, **Update** the published snapshot after further edits, or **Turn off** the link (which deletes the snapshot from KV). Share records are stored in `.notes-editor/shares.json` and sync across your devices. Without a `PUBLIC_SHARES` KV binding, personal links still work and public link actions show a clear configuration error (`HTTP 503`).

### Default Web app URL for Windows & Android builds (`VITE_DEFAULT_WEB_APP_URL`)

When you sign in on your deployed `https://` web app, its origin is saved into `.notes-editor/shares.json` and synced to Windows and Android automatically. If you build desktop or Android binaries locally and want sharing ready even before opening the web app once, you can optionally set `VITE_DEFAULT_WEB_APP_URL` in a local gitignored `.env.local` file (for example `VITE_DEFAULT_WEB_APP_URL=https://notes-editor.example.workers.dev`). Any synced `webUrl` in `.notes-editor/shares.json` automatically overrides this build-time default.

## Web limits

- **Account modes:** Google Drive, GitHub, and **Try demo** only (there is no local-only "This device only" mode on web).
- **Tab-only sync:** Sync runs only while the browser tab is open; closing the tab stops background sync.
- **Browser storage:** Clearing browser site data (IndexedDB / `localStorage`) removes your local cached copy and saved sign-in tokens.
- **Token storage:** GitHub and Google access tokens are stored in browser storage (`localStorage`), not an OS keychain. Only sign in on browsers you trust.
- **Google session expiry:** Google Identity Services browser tokens expire after roughly 1 hour; when a session expires, the app prompts you to sign in again to continue syncing.
