# Notes Editor

A light personal notes editor: plain markdown files with nested pages, toggles, and checklists, synced through your own private GitHub repository. Native apps for Windows and Android, built to work offline first.

## Download

Download the latest Windows installer and Android APK from [GitHub Releases](https://github.com/gosha-nguyen-999/notes-editor/releases).

## Web version

You can also run Notes Editor directly in any modern browser (for macOS, Linux, or quick access without installing):

- **Continue with Google** — sync notes to a `Notes Editor` folder in your Google Drive.
- **Sync with GitHub** — sync with your own private GitHub repository.
- **Try demo** — explore a curated set of sample notes in browser storage with **Reset demo** and **Connect my account** actions (nothing is uploaded).

**Web limits:** Sync runs only while the tab is open, clearing browser site data removes your local cached copy and saved sign-in, tokens are stored in browser storage rather than an OS keychain, and Google web sessions expire after about an hour (prompting you to reconnect).

See [`docs/WEB-DEPLOY.md`](docs/WEB-DEPLOY.md) for hosting your own static copy on Cloudflare Pages and setting up `VITE_GOOGLE_WEB_CLIENT_ID`.

## First start

1. **Choose how to use it:**
   - **This device only** — edit local markdown files with no account required.
   - **Sync with GitHub** — sync across devices using your own private repository.
2. **Choose a notes folder (Windows):** pick any folder on your computer where your `.md` files live (Android stores them in app storage).
3. **Create your notes repository (if syncing):** open the [notes template](https://github.com/gosha-nguyen-999/notes-template), click **Use this template**, and choose **Private** so your notes stay yours.
4. **Connect the app:** paste your `owner/repo` and follow the in-app guide to create a fine-grained GitHub token limited to that single repository (`Contents: Read and write`).

## Syncing a second device

Install Notes Editor on another PC or Android phone, choose **Sync with GitHub**, and create a **separate** fine-grained token for that device pointing to the same repository.

- If the new device has no local notes yet, your existing notes download automatically.
- If the new device already has local notes, the app asks whether to **Merge them in**, **Import as a separate folder** (for example `Imported from Pixel 9`), or **Discard local notes** (keeping a local backup for 30 days).

## Using AI agents with your notes

> **Warning:** Read this before giving any AI agent access to your notes repository.
>
> - Giving an agent access sends your note contents to that AI provider.
> - Use a separate fine-grained token per agent, limited to your notes repository, so each agent can be revoked on its own.
> - Start with **read-only** access (`Contents: Read-only`) unless you want the agent to edit notes.
> - Keep passwords, API keys, recovery codes, and other secrets out of your notes.

Because your notes are plain markdown files in GitHub, coding agents and assistants can read or commit to your notes repository directly — the app treats their commits like another device syncing. Point agents at `NOTES-FORMAT.md` in your notes repository for the page layout, naming rules, toggles, checkboxes, and `Inbox.md` format.

## Development

Built with Tauri 2, React, TypeScript, CodeMirror 6, and a thin Rust native layer.

### Commands

```bash
npm install          # install dependencies
npm run dev          # run the Windows Tauri app in dev mode
npm run dev:vite     # run the Vite frontend server alone
npm run build        # type-check and build the frontend
npm test             # run the Vitest test suite
npm run test:rust    # run the Rust unit and filesystem tests
npm run typecheck    # run TypeScript type checking
```

Android debug APK (`aarch64`):

```bash
npm run tauri android build -- --apk --debug --target aarch64
```

### Workflow and docs

Work is tracked in sequential task files under [`tasks/`](tasks/ROADMAP.md) following the implementer/reviewer workflow in [`AGENTS.md`](AGENTS.md). Design and planning docs live in [`docs/`](docs/):

- [`docs/DECISIONS.md`](docs/DECISIONS.md) — master plan and agreed design decisions
- [`docs/PLAN-REVIEW.md`](docs/PLAN-REVIEW.md) — plan review notes
- [`docs/HANDOFF.md`](docs/HANDOFF.md) — planning handoff notes
