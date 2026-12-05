# Task 037: Template repo content and README

Status: To do
<!-- To do → In progress → In review → Done -->

## Goal
A new user gets a ready notes repo in one click. They open the public `notes-template` repo, click GitHub's **Use this template**, choose **Private**, and connect the app to the copy. The copy has:
- a welcome page with child pages that show the features;
- default settings;
- `NOTES-FORMAT.md`, the rules for AI agents.

The project README is rewritten for users. Task 036 must be merged first.

The content lives in this repo under `template/`, so it is reviewed and tested like code. **The user** creates the public GitHub repo from it; you don't create or push any repo.

## Read first
- `docs/DECISIONS.md`:
  - "v1 onboarding" (the template repo);
  - "Agent access" under V2: what `NOTES-FORMAT.md` says, and the **clear warning** that must come before any agent setup steps;
  - "Welcome and sign-in screen".
- `src/core/second-device.ts` (`classifyRepo`): the template must count as **fresh**. `src/core/settings.ts` (defaults). `src/core/names.ts` (page names).

## `template/` contents
- **`Welcome.md`**: what the app is, in a few lines; how pages and child pages work; the main shortcuts (taken from the defaults, not invented); where quick notes go (`Inbox.md`, Ctrl+Alt+N on Windows). End with a short checklist: "- [x] Make your own copy of this template", "- [ ] Connect the app to it", "- [ ] Write your first page".
- **Child pages of Welcome**, at least:
  - `Welcome/Toggles and folding.md` (with a real `<details>` toggle, one open by default, one nested);
  - `Welcome/Checklists.md` (checked, unchecked and nested items);
  - `Welcome/Pages and links.md` (child pages, links between pages);
  - one grandchild page, to show deeper nesting.
  - Every page must open cleanly in the app and use only what the app shows well.
- **`NOTES-FORMAT.md`**: the rules for agents and other tools, from DECISIONS:
  - `X.md` plus `X/` for child pages;
  - the page name rules (NFC; no `\ / : * ? " < > |`; no leading dot; no trailing dot or space; not CON, PRN, AUX, NUL, COM1–9, LPT1–9; at most 255 bytes with `.md`);
  - toggles as `<details><summary>…</summary>…</details>` with blank lines inside, `open` for open by default;
  - checkboxes `- [ ]` and `- [x]`;
  - don't touch `.notes-editor/` or `.trash/`;
  - quick notes go to the end of `Inbox.md` as `- ` items.
  - It's a page too, so it shows in the app. That's intended.
- **`.github/README.md`**: GitHub shows this on the repo page, and as a dot folder it is never synced or shown as a page. It covers:
  1. What this is.
  2. **Use this template**, then **Private**: "Your notes are your own; keep the copy private".
  3. Install the app and choose **Sync with GitHub**; the app's guide covers the token.
  4. An "Using AI agents with your notes" section that **starts with the warning** before any steps: an agent with access sends your note contents to that AI provider; use a separate token per agent, so each can be revoked alone; start read-only; keep passwords and other secrets out of notes. Then point agents at `NOTES-FORMAT.md`.
- **`.notes-editor/settings.json`**: `serializeSettings(defaultSettings())`, byte for byte.
- **`.gitattributes`**: `* text=auto eol=lf`.
- Nothing else. No `.notes-editor/devices/`, no `.trash/`, nothing personal: no names, emails, tokens or links to anyone's private repos.

## Project `README.md` (root of this repo)
Rewrite it for users. The current one says "There is no code yet."
- what the app is (two lines);
- download: Windows installer and Android APK from GitHub Releases (task 038 makes them);
- first start: notes folder (Windows), **This device only** or **Sync with GitHub** (link to the template repo, `https://github.com/<owner>/notes-template`, where `<owner>` is the owner of this repo's `origin`);
- syncing a second device;
- an AI agents section with the same warning first;
- a short "Development" section: commands from `package.json`, the `tasks/` workflow from `AGENTS.md`, and links to `docs/`.

## In the app
- In the Connect screen (task 029), next to the repo field, add the link "Don't have a notes repo yet? Make one from the template". It opens `https://github.com/<owner>/notes-template/generate` in the browser, through the link opener from task 022. Keep the URL as one constant, `TEMPLATE_REPO_URL`, in `src/core/account.ts`.

## For the user (write these steps in the pull request)
How to publish the template:
1. Create a public repo `notes-template`.
2. Copy `template/` into it, including dot files.
3. Push.
4. In Settings, tick **Template repository**.

## Screenshots
- `windows-template-welcome.png`: the app opened on a folder holding a copy of `template/`, showing Welcome with its children in the tree.
- `windows-connect-template-link.png`.
- Check, no screenshot: each template page opens, folds and toggles normally, and editing nothing leaves the files unchanged on disk (no rewrite on open).

## Tests
- `tests/template.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Creating or publishing GitHub repos, the release builds (038), page templates (wishlist).

## Done when
- [ ] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [ ] Screenshots in `tasks/screenshots/037/`, and the publishing steps in the pull request.
- [ ] No new dependencies.
- [ ] Pull request opened with the description from `AGENTS.md`.
