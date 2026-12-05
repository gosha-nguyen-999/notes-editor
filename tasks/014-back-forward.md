# Task 014: Back and forward

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Go back to the page you were on before, and forward again, like a browser: Alt+[ / Alt+], the mouse's back / forward buttons, and two arrow buttons on Windows. Task 013 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Shortcuts" (Alt+[ / Alt+], browser-safe shortcuts).
- `src/core/device-state.ts` (`placeOf`), `src/core/page-paths.ts`, `src/ui/App.tsx` (`openPage`, rename / move / trash handlers), `src/ui/Breadcrumb.tsx`.

## Core logic: `src/core/nav-history.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
export const MAX_HISTORY = 100;

export class NavHistory {
  current(): string | null;
  canBack(): boolean;
  canForward(): boolean;
  /** Adds a page after the current one, dropping any forward pages. Visiting the current page does nothing. Oldest dropped beyond MAX_HISTORY. */
  visit(path: string): void;
  back(): string | null;    // the page to open, or null
  forward(): string | null;
  remap(from: string, to: string): void; // after rename / move, also for pages below
  /** After a page goes to the trash: removes it and the pages below it, joins equal neighbours.
   *  If the current page was removed, the nearest earlier page becomes current. */
  forget(path: string): void;
}
```
In memory only (not saved between runs).

## Rules
- Every page open adds a visit (tree, switcher, search, create, restore, the start-up page), except opens done by back / forward themselves.
- Back / forward: flush the autosave, then open the page at its saved place (`placeOf`, as at start-up; cursor at the start if none), expand its parents and select it in the tree. If the page no longer exists, `forget` it and try the next one in the same direction.
- Rename / move → `remap`; trash → `forget`. If the open page is trashed, the page closes as now; the history doesn't open another page by itself.
- Closing the page ("Choose a page") is not a visit.

## Screen spec (Windows, wide layout)
```
│ ‹  ›   Work › Week 2
```
- Two small buttons "‹" and "›" left of the breadcrumb, `--text-muted`, disabled (lower opacity, no hover) when there is nothing to go back / forward to. Tooltips "Back (Alt+[)" and "Forward (Alt+])".
- **Alt+[** / **Alt+]** anywhere, also when the editor has focus. The mouse's back / forward buttons (`mouseup` with `button` 3 / 4) do the same; stop the web view from doing its own navigation.
- Shown also in the "Choose a page" and trash views (the trash view isn't a history entry).

## Phone
No change: Android's Back button keeps moving between screens as now.

## Screenshots
- Windows: `windows-nav.png` (a page open after a few visits, Back enabled, Forward disabled).
- Check, no screenshot: open home, then Week 2, edit it, press Alt+[: the edit is saved and home opens at its previous cursor place; Alt+] returns to Week 2 at the edit.

## Tests
- `tests/nav-history.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Back / forward on the phone, a history list or menu, keeping history between runs.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshot in `tasks/screenshots/014/` and the check described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
