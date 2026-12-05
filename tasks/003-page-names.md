# Task 003: Page name rules

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
One pure TypeScript module that cleans and checks page names, finds name clashes, and sorts names in natural order. Every create, rename, move, sync and import will use it, so it must be exactly right. Task 002 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 1, "Page names" and "Notes and nested pages".

## Where
`src/core/names.ts`. Pure TypeScript: no Tauri, DOM or Node imports.

## API (the tests rely on these exact names)
```ts
export type NameError = "empty" | "forbidden-char" | "leading-dot" | "reserved";

export type NameResult =
  | { ok: true; name: string; trimmed: boolean }
  | { ok: false; error: NameError; char?: string };

/** Clean a page title typed by the user, or reject it. */
export function cleanPageName(input: string): NameResult;

/** Returns the sibling that `name` would clash with, or null.
 *  `self` is the page's current name when renaming. Changing only the capitals of yourself is allowed. */
export function findClash(name: string, siblings: string[], self?: string): string | null;

/** Natural, case-insensitive order: "Week 2" before "Week 10". */
export function compareNatural(a: string, b: string): number;

export const MAX_NAME_BYTES = 252; // 255-byte file name limit minus ".md"
```

## Rules for cleanPageName, in this order
1. Normalise to **NFC**.
2. Remove trailing dots and spaces.
3. Empty or only whitespace → `empty`.
4. Starts with `.` → `leading-dot`.
5. Contains any of `/ \ : * ? " < > |`, or a control character (U+0000–U+001F) → `forbidden-char`, with `char` set to the first offending character.
6. Windows reserved name, ignoring case: `CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9` → `reserved`. (`COM10` and `Console` are fine.)
7. Longer than `MAX_NAME_BYTES` in UTF-8 → trim to fit, **at a whole character** (grapheme cluster: use `Intl.Segmenter`, so emoji sequences are never cut), then remove trailing dots and spaces again. `trimmed: true`.

## findClash
Compare with NFC plus case-insensitive matching. Return the sibling exactly as it was passed in. If `self` is given, skip the sibling equal to `self` (exact match).

## compareNatural
Use `Intl.Collator("vi", { numeric: true, sensitivity: "base" })`. If it returns 0, fall back to a plain comparison so the order is stable.

## Tests
- `tests/names.test.ts`. Make it pass. Don't edit it.

## Out of scope
- Using these functions anywhere (later tasks), and any interface.

## Done when
- [x] `npm test` passes (the whole suite).
- [x] `npm run typecheck` passes.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
