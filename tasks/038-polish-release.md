# Task 038: Polish, performance check, and the v1 release builds

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
The last v1 task:
- fix the small visual issues collected during review;
- measure the app at the real expected size;
- produce the release builds: an unsigned Windows installer and an Android APK signed with a release key.

Task 037 must be merged first.

## Read first
- `docs/DECISIONS.md`:
  - "Expected scale" and **Performance targets**;
  - **Builds** and **Distribution (v1)**: unsigned installer, directly installed APK.
- `tasks/ROADMAP.md`: the 038 line lists the polish items.

## 1. Polish
Fix each item. For each one, give a before/after pair of screenshots, or one screenshot when only the after state matters:
- Android status bar colour: match the app's background in light and dark mode, with readable icons.
- Match bar arrow colour (find bar, task 024): the same colour as the other icons, including when disabled.
- Code font weight: inline code and code blocks no heavier than the body text.
- Nested list indent on screen: wider, so levels are easy to tell apart. Display only; the file keeps the `listIndent` spaces.
- Fold arrow alignment on headings: centred on the heading's first line at every heading size.
- Empty toggle guide stubs: no guide line drawn on blank lines just before `</details>`.
- Find bar **Aa** / **W** buttons: a clear "on" state (filled background or accent colour), with `aria-pressed`.
- Android token store (`TokenStorePlugin.load`): delete the token file only on `AEADBadTagException`, `KeyPermanentlyInvalidatedException` or `UnrecoverableKeyException`. Any other error is returned as an error, so a one-off Keystore failure doesn't make the user paste the token again.
- Welcome screen on the phone: the options sit low on the screen; place them nearer the top.
- Android notification icon (task 035): the sync reminder shows a generic "i". Give it the app's own monochrome small icon.
- Anything else small you notice. List it in the pull request, and keep each fix small.

## 2. Performance check at full scale
- **Sample notes**: add `src/core/sample-notes.ts`. The tests rely on these names:
  ```ts
  export interface SampleOptions { pages?: number; depth?: number; seed?: number }
  export const SAMPLE_DEFAULTS = { pages: 450, depth: 8, seed: 1 };
  export const LONG_PAGE = "Daily checklist";          // the 500-line checklist, nested 5 levels
  export function generateSampleNotes(o?: SampleOptions): Record<string, string>;   // path → text
  ```
  - Deterministic for a seed, valid names, and every child folder has its page.
  - Typical pages are 100–250 lines, mixing paragraphs, lists, checkboxes and Vietnamese words.
- **Loading them**: in development builds only (`import.meta.env.DEV`), add a sidebar `⋯` menu item **Fill with sample notes**. It only works on an empty notes folder. Never show it in release builds.
- **Measure** on Windows and on the Android emulator, with the sample notes, against the targets:
  - start under 3 s;
  - page switch under 200 ms;
  - search under 500 ms;
  - no visible typing lag in `Daily checklist`, including Enter and Backspace on list items near its end;
  - app size under 100 MB.
- Put a table of the numbers in the pull request. The targets are warning signs, not blockers. If one is missed, say where the time goes; fix it only if the fix is small, otherwise propose a follow-up.

## 3. Release builds
- **Version**: keep `0.1.0` unless told otherwise. It must match in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` (a test checks this).
- **Windows**:
  - `npm run tauri build` makes the NSIS installer (`targets: ["nsis"]` is enough). Unsigned.
  - Check it on a clean install: the installer, the Start menu entry, first start, the tray, and an uninstall that leaves the notes folder untouched.
- **Android release APK**:
  - Create a release keystore **outside the repo**, for example in the user's profile folder.
  - Read the keystore path and passwords from `src-tauri/gen/android/keystore.properties`, added to `.gitignore`, following the Tauri Android signing guide.
  - Never commit the keystore or its passwords.
  - In the pull request, tell the user where the keystore is, and that losing it means future updates can't install over this version. They must back it up, for example in their password manager.
  - Build with `npm run tauri android build -- --apk` for `aarch64`. Check it installs on the emulator and over the previous debug build (if not, say so: uninstalling first is expected when the signature changes).
- **App size**: the installer and APK sizes go in the table.
- Don't publish a GitHub Release. Put the commands and the file paths in the pull request, and the user uploads them.

## Screenshots
- `tasks/screenshots/038/`: the polish pairs, `windows-installer.png`, `android-release-installed.png`.

## Tests
- `tests/release.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Code signing for Windows, the Play Store, auto-update, GitHub Actions builds, the web version (all V2 or later).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots, the performance table and the build paths in the pull request.
- [x] No keystore or password in the repo (`git log -p` checked).
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
