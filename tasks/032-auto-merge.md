# Task 032: Three-way automatic merge

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
When the same page changed on two devices but on different lines, sync merges the changes automatically, as git does. Only changes to the same lines are left as a conflict (task 033 shows those). Task 031 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Automatic merge (v1)" (a three-way merge with a ready-made library), "Sync".
- `src/core/sync-run.ts` (`MergeFn`, where `merge` is called), and the app wiring from task 031 (the merge that always returns `null`).

## Core logic: `src/core/merge.ts`
The tests rely on this exact name:
```ts
/** Line-based three-way merge. The merged text, or null when both sides changed the same lines
 *  (including an edit to a line the other side deleted, and different text added at the same place). */
export function mergeText(base: string, local: string, remote: string): string | null;
```
- **Library**: use `node-diff3` (MIT, small, no dependencies, has TypeScript types). Its `diff3Merge` with `excludeFalseConflicts: true` on arrays of lines does what we need: a block with `conflict` means return `null`, otherwise join the `ok` lines. Check its current version and licence before adding it. If it turns out unsuitable, a small own diff3 over an LCS is fine too; say which you chose and why.
- Split and join on `"\n"` only, so `"\r"` stays part of a line and the text is kept exactly.
- **Shortcuts before calling the library**: `local === remote` or `remote === base` → `local`; `local === base` → `remote`.
- Changes to neighbouring lines with no unchanged line between them count as a conflict (the same as git). The tests don't depend on this either way.
- Speed: a 500-line page with changes on both sides merges in well under 50 ms. Check it once and put the time in the PR.

## In the app
- Pass `mergeText` as `merge` to `runSync`, replacing the always-null merge.
- The sync toast mentions merges: "Synced: 2 sent, 1 received, 1 merged".
- If the open page was merged, it reloads keeping the cursor, as for any downloaded change (task 031).
- Pages left in conflict are still only counted in the toast ("1 page needs attention"). The conflict screen is task 033.

## Checks
- No screenshots. In the PR, describe a real check with two "devices" on a throwaway repo (as in task 031):
  - edit different lines of one page on each, sync both, and both end up with both edits;
  - edit the same line on each: the second sync reports a conflict and both texts stay as they were;
  - edit a line in the app while the same page gets a far-away edit on github.com: it merges.

## Tests
- `tests/merge.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass (`tests/sync-run.test.ts` uses its own test merge, so it doesn't change).

## Out of scope
- Conflict screens and keep-both copies (033), word-level merging, merging pages that were renamed on one side.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] The checks described in the pull request.
- [x] No new dependencies except `node-diff3`.
- [x] Pull request opened with the description from `AGENTS.md`.
