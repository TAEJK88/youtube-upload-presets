# Rename Videos Across the Channel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Tools-tab group that proposes new titles for a channel's uploads from the person's own
patterns (random pattern per video, random words inside a pattern), lets them tick videos, and
renames them one at a time through Studio's edit page, with undo.

**Architecture:** A pure title engine (`lib/rename-titles.ts`) used by the side panel to render
proposals. The Studio tab answers `rename:list` (the channel's uploads, with tracklist variables
parsed from descriptions, never the descriptions themselves) and `rename:apply` (starts a run).
The run lives in `lib/claims/claims.ts` beside Reschedule's and uses the same lock, Stop,
status card and per-channel run record; the edit-page clicks live in `lib/studio/rename-page.ts`.

**Tech Stack:** TypeScript, WXT Chrome extension, React side panel, vitest + happy-dom.

**Spec:** `docs/superpowers/specs/2026-12-19-bulk-rename-titles-design.md`

## Global Constraints

- Work on branch `feat/bulk-rename-titles`. Commit after every task; end commit messages with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- `cd extension && npm run check` (tsc + vitest + ui-check) passes at the end of every task.
- Every UI and log string goes through `L(th, en)` (`lib/i18n.ts`), Thai first.
- Studio element names only in `SEL` (`lib/studio/sel.ts`); Studio text regexes only in `TXT`.
- Titles: at most `TITLE_MAX` (100, `lib/constants.ts`) by `.length`, `<` `>` removed (`clean`).
- Motion: only transitions.dev recipes and tokens, each with a `prefers-reduced-motion` guard
  (global rule); the panel's look follows the existing Tools views (`RescheduleView.tsx`).
- Messages from panel to tab are shape-checked before use (as `lib/studio/reschedule.ts` does).
- Fields of Studio's answers this plan has not seen live are marked `UNVERIFIED` in a comment and
  listed in the README's live checks (Task 7), the way `draftUrl` is in `sel.ts`.

**Deviation from the spec, to confirm with the person:** the spec says rename history goes into
"Export everything" backups "like the other per-channel data". The extension's backup
(`lib/backup.ts` `buildBackup`) holds presets, settings and copyright settings only, on purpose:
no per-channel data. This plan keeps history in the browser like claim scans and adds a CSV
download of it instead (Task 6).

## Review Focus

1. A pattern with a typo (`{artsts}`, an unclosed `{a|b`, `[[` without `]]`): the panel warns, and
   no row whose title still holds `{`, `}`, `[[` or `]]` can be ticked. Test in Task 1 and Task 6.
2. Empty or all-blank pattern set: no proposals, Apply disabled, no crash. Test in Task 1.
3. A video renamed by hand in Studio between the list and the run: skipped as "changed in
   Studio", never overwritten. Test in Task 4.
4. Stop pressed after the new title is typed but before Save: the run stops, never navigates away
   from the unsaved change, and the row says so. Test in Task 4 and Task 5.
5. Restore on a video whose title changed again after our rename: skipped, history kept. Test in
   Task 5.

---

### Task 1: Title engine

**Files:**
- Modify: `extension/lib/template.ts` (extract the seeded generator from `pickArtists`)
- Create: `extension/lib/rename-titles.ts`
- Test: `extension/tests/rename-titles.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // lib/template.ts
  export function seededRand(seed: string): () => number; // the FNV + mulberry generator pickArtists uses today
  // lib/rename-titles.ts
  export interface RenameRow { videoId: string; title: string; views: number; at: number; artists: string[]; track1: string; trackcount: string }
  export interface RenameEnv { year: string; producer: string }
  export interface RenameSet { lines: string[]; rev: number; rolls: Record<string, number> } // stored at renameSet:<ch>
  export interface Proposal { videoId: string; from: string; to: string; same: boolean; dup: boolean; broken: boolean }
  export const RENAME_VARS: readonly string[]; // title artists track1 trackcount year producer name filename bpm n date
  export const ARTIST_MAX = 4;
  export function resolveSpins(line: string, rand: () => number): string;
  export function drawTitle(row: RenameRow, lines: string[], env: RenameEnv, seed: string): string;
  export function proposeTitles(rows: RenameRow[], set: RenameSet, env: RenameEnv): Proposal[];
  export function patternProblems(lines: string[]): string[]; // L() messages, one per problem
  ```

Rules the tests pin:
- Lines are trimmed; blank lines dropped. A line drawn by `Math.floor(rand() * lines.length)`;
  duplicates weigh more simply by being there twice.
- Spin: `{…|…}` with no nested braces (`/\{([^{}]*\|[^{}]*)\}/g`), options trimmed, empty option
  allowed (`{ 🔥|}` may draw nothing). Spins resolve before `render()`. `{word}` is a variable.
- Variables: `title` = row.title; `artists` = first `ARTIST_MAX` of `row.artists` joined `, `;
  `track1`, `trackcount` from the row; `year`, `producer` from env; the rest are `''`.
  Over `TITLE_MAX`: drop one artist at a time (as `makeTitle` does), then cut at the last space
  before 100; then `clean` and collapse whitespace (`renderTitle`).
- Seed: `${videoId}|${set.rev}|${set.rolls[videoId] ?? 0}`; collision retry k = 1..7 appends `|${k}`.
- `proposeTitles` walks rows in order; a draw is a collision when it equals (case-insensitive)
  another proposal's `to` or any row's current title other than its own. After 8 tries keep the
  first draw with `dup: true`. `same` = `to === from`. `broken` = `to` contains `{`, `}`, `[[` or `]]`.

- [ ] **Step 1: Write the failing tests** in `tests/rename-titles.test.ts`:
  - `seededRand('x')` returns the same sequence twice; `pickArtists` output unchanged for a fixed
    seed (copy one current output into the test before refactoring).
  - `resolveSpins('{Chill|Smooth} Mix', () => 0) === 'Chill Mix'`; `() => 0.99` gives `'Smooth Mix'`;
    `'{artists} Mix'` is unchanged; `'{a|b'` is unchanged.
  - `drawTitle` with lines `['{title} | {Chill|Dark} R&B[[ ({trackcount} Songs)]] {year}']`, row
    `{ title: 'Old', trackcount: '' … }`, env `{ year: '2026' }` gives `'Old | Chill R&B 2026'` or
    `'Old | Dark R&B 2026'` and the same answer for the same seed every time.
  - Long title: 6 artists of 30 chars each → result length ≤ 100 and fewer artists than 4.
  - `proposeTitles` on 3 rows and the single line `'Mix'` → first `to: 'Mix', dup: false`, the
    others `dup: true`; with lines `['{A|B|C|D|E|F|G|H}']` and 3 rows → three distinct titles.
  - A row whose draw equals its own title → `same: true`.
  - `proposeTitles(rows, { lines: ['', '  '], rev: 0, rolls: {} }, env)` → `[]`.
  - Changing `rev` or `rolls[videoId]` changes that row's draw (pick lines so it must).
  - `patternProblems(['{artsts} Mix', '{a|b', '[[x'])` → 3 messages (unknown variable, unclosed
    brace, unclosed `[[`); `patternProblems(['{title} {A|B}'])` → `[]`.
  - `broken: true` when the line is `'{a|b Mix'`.
- [ ] **Step 2:** `cd extension && npx vitest run tests/rename-titles.test.ts` — FAIL (module missing).
- [ ] **Step 3:** Extract `seededRand` in `lib/template.ts` and use it in `pickArtists`; implement
  `lib/rename-titles.ts` with the signatures above.
- [ ] **Step 4:** `npx vitest run tests/rename-titles.test.ts tests/template.test.mjs` — PASS.
- [ ] **Step 5:** Commit `feat(rename): title engine with random patterns and spins`.

### Task 2: Storage keys and the panel's data

**Files:**
- Modify: `extension/lib/claims/keys.ts`, `extension/lib/claims/ops.ts`, `extension/lib/claims/types.ts`, `extension/lib/panel/claims-data.ts`
- Test: `extension/tests/claims-keys-ops.test.ts`, `extension/tests/panel-claims-data.test.ts`

**Interfaces:**
- Consumes: `RenameSet` (Task 1).
- Produces:
  - `CH_KEYS` gains `'renameSet'`, `'renameRun'`, `'renameHistory'`.
  - `ops.ts`: `MERGE` gains `renameRun`, `renameHistory`; `RUNS` gains `renameRun`.
  - `types.ts`: `RunItem` gains `from?: string; to?: string`; `Run` gains `restore?: boolean`;
    `export type RenameHistory = Record<string, { from: string; to: string; at: string }>`.
  - `ClaimsData` gains `renameSet: RenameSet` (default `{ lines: [], rev: 0, rolls: {} }`),
    `renameRun: Run | null`, `renameHistory: RenameHistory` (default `{}`).

- [ ] **Step 1: Write failing tests:** `isClaimsOp({ op: 'merge', key: 'renameHistory:UCabc', entries: { v1: { from: 'a', to: 'b', at: 'x' } } })` is true; `runItem` on `renameRun:UCabc` is true; `merge` on `renameSet:UCabc` is false (set only); `toClaimsData('UCabc', {})` has the three defaults; a stored `renameSet:UCabc` comes through.
- [ ] **Step 2:** `npx vitest run tests/claims-keys-ops.test.ts tests/panel-claims-data.test.ts` — FAIL.
- [ ] **Step 3:** Add the keys, sets, types and `toClaimsData` fields.
- [ ] **Step 4:** Same command — PASS; then `npm run check` — PASS (other tests listing `CH_KEYS` may need the new names).
- [ ] **Step 5:** Commit `feat(rename): per-channel storage for patterns, run and history`.

### Task 3: The channel read and the two messages

**Files:**
- Modify: `extension/lib/claims/claims.ts` (add `listForRename`, `titleOf`; export them), `extension/lib/messages.ts`, `extension/entrypoints/studio.content.ts`
- Create: `extension/lib/studio/rename.ts`
- Test: `extension/tests/rename.test.ts`, `extension/tests/claims-youtubei.test.ts` (`toRenameRow`)

**Interfaces:**
- Consumes: `RenameRow`, `RenameEnv` (Task 1); `startRenameRun` (Task 5; mocked in this task's tests, as `tests/reschedule.test.ts` mocks `startRescheduleRun`).
- Produces:
  ```ts
  // lib/claims/claims.ts
  export const RENAME_MASK: Record<string, unknown>; // videoId, title, description, privacy, timePublishedSeconds, metrics (UNVERIFIED), status/draft fields (UNVERIFIED)
  export function toRenameRow(v: unknown): RenameRow | null; // null for drafts and videos still processing
  async function listForRename(): Promise<RenameRow[] | null>; // listVideos(RENAME_MASK, …) paging; null when Studio isn't ready
  async function titleOf(videoId: string): Promise<string | null>; // creator/get_creator_videos, mask { videoId, title }
  // lib/messages.ts
  export type RenameList = { rows: RenameRow[]; env: RenameEnv } | { error: string };
  export type RenameResult = { started: number } | { error: string };
  'rename:list'(): RenameList;
  'rename:apply'(d: { items: { videoId: string; from: string; to: string }[]; restore?: boolean }): RenameResult;
  // lib/studio/rename.ts
  export async function renameList(): Promise<RenameList>;
  export async function renameApply(d: unknown): Promise<RenameResult>;
  ```
- `toRenameRow` parses the description with `parseTracks` and keeps only `artistList`, `track1`,
  `trackcount`: the description itself never leaves the tab. `env` is `{ year: settings.year,
  producer: settings.producer || channel name }` (as `lib/studio/channel.ts` builds it).
- `renameApply` refuses (one `L()` error, nothing started) when: no items, more than 20,000,
  duplicate ids, any `videoId` not a string, any `from`/`to` not a string, `to` empty, over 100,
  or holding `<`, `>`, `{`, `}`. It does not re-read titles: each video is checked on its page
  (Task 4). Wire both messages in `studio.content.ts` next to `reschedule:*`, `rename:apply`
  through `unlessUserscript` like `reschedule:apply`.

- [ ] **Step 1: Write failing tests:** `toRenameRow` on a fixture answer (title, a description with a 3-line tracklist, a view count, a time) gives the row; on a draft fixture gives `null`. `renameList` answers `{ rows, env }`, and `{ error }` (never `[]`) when the read rejects or returns null. `renameApply` starts with exactly the items given; each refusal case above returns `{ error }` and `startRenameRun` is not called; `restore: true` is passed through.
- [ ] **Step 2:** `npx vitest run tests/rename.test.ts tests/claims-youtubei.test.ts` — FAIL.
- [ ] **Step 3:** Implement as specified.
- [ ] **Step 4:** Same command — PASS.
- [ ] **Step 5:** Commit `feat(rename): read the channel's uploads and accept a rename request`.

### Task 4: Renaming on the edit page

**Files:**
- Modify: `extension/lib/studio/reschedule-page.ts` (extract the Save-and-wait tail)
- Create: `extension/lib/studio/rename-page.ts`
- Test: `extension/tests/rename-page.test.ts`, `extension/tests/reschedule-page.test.ts` (must still pass unchanged)

**Interfaces:**
- Produces:
  ```ts
  // lib/studio/reschedule-page.ts
  export async function savePage(stage: (idx: number, detail: string) => void, idx: number): Promise<PageResult>; // the current Save click + SAVE_WAIT_MS wait + 1.5 s settle
  // lib/studio/rename-page.ts
  export type RenamePageResult = PageResult & { skipped?: string; already?: boolean };
  export async function renameOnEditPage(from: string, to: string, stage: (idx: number, detail: string) => void, stillOn: () => boolean): Promise<RenamePageResult>;
  ```
- Steps inside `renameOnEditPage`: wait up to 25 s for the title box on the edit page
  (`getTitleBox(getDetailsHost())` from `automation.ts`, which already covers
  `/video/<id>/edit`); read its trimmed text. Equal to `to` → `{ error: '', dirty: false, already: true }`.
  Not equal to `from` → `{ error: '', dirty: false, skipped: L('ชื่อถูกแก้ใน Studio แล้ว', 'Changed in Studio') }`.
  Otherwise stage 1, `setEditable(box, to)`, wait until the box reads `to` (else error, dirty =
  `unsavedChanges()`); `stillOn()` false → `{ error: Stopped, dirty: unsavedChanges() }`; then
  `savePage(stage, 2)`.

- [ ] **Step 1: Write failing tests** with happy-dom and a minimal edit-page fixture (follow `tests/reschedule-page.test.ts`): title equals `from` → box ends as `to` and Save clicked, `{ error: '', dirty: false }`; title equals `to` → `already`, Save not clicked; title is a third value → `skipped`, box untouched; `stillOn` false after typing → `error: 'Stopped'`, `dirty: true`, Save not clicked; no title box → error, `dirty: false`.
- [ ] **Step 2:** `npx vitest run tests/rename-page.test.ts` — FAIL.
- [ ] **Step 3:** Extract `savePage`, implement `renameOnEditPage`.
- [ ] **Step 4:** `npx vitest run tests/rename-page.test.ts tests/reschedule-page.test.ts tests/reschedule-run.test.ts` — PASS.
- [ ] **Step 5:** Commit `feat(rename): set a video's title on its edit page`.

### Task 5: The run

**Files:**
- Modify: `extension/lib/claims/claims.ts`, `extension/lib/self-reload.ts` (comment only, if it lists the runs)
- Test: `extension/tests/rename-run.test.ts` (follow `tests/reschedule-run.test.ts`)

**Interfaces:**
- Consumes: `renameOnEditPage`, `unsavedChanges` (Task 4), `titleOf` (Task 3), the keys (Task 2).
- Produces (exported from `claims.ts`): `startRenameRun(items: { videoId: string; from: string; to: string }[], restore?: boolean): Promise<string>` ('' = started, else the refusal), `renameStep()`, `stopRenameRun(reason?)`.
- Mirror Reschedule exactly: every place `claims.ts` reads `getReschedRun()` or `reschedBusy`
  (`runActive`, the tick at ~184–189 where Reschedule goes by a running upload only,
  `lockUnsure` ~198, reload ~241, `otherJobBusy`, `computeStatus` ~1234, the busy/dispatch block
  ~1285–1301, `stopAll`, `busyRun` ~1495) gets the same treatment for `getRenameRun()` /
  `renameBusy`, with `except: 'rename'`. `RUN_MAX_AGE` applies.
- Per item: `location.pathname` not `/video/<id>/edit` → navigate (as Reschedule); else
  `renameOnEditPage(item.from, item.to, …)`. Results:
  - `already` → `renamed` with msg `L('ชื่อนี้อยู่แล้ว', 'Already has this title')`.
  - `skipped` → state `skipped`, msg the reason.
  - `dirty` → `failed`, and the run stops without navigating (Reschedule's dirty branch).
  - saved → stage 3, `titleOf(videoId) === to` → `renamed`, else `failed`
    `L('บันทึกแล้ว แต่ Studio ยังไม่แสดงชื่อใหม่', "Saved, but Studio doesn't show the new title")`.
- History, on `renamed` only: not restore → `merge renameHistory { [id]: { from: prev && prev.to === item.from ? prev.from : item.from, to: item.to, at } }`; restore → `merge renameHistory { [id]: null }`.
- Status card: steps `[L('เปิดคลิป','Open video'), L('ใส่ชื่อ','Set title'), 'Save', L('ตรวจผล','Verify')]`, title `L('กำลังเปลี่ยนชื่อ คลิป X จาก N', 'Renaming: video X of N')` (restore: `L('กำลังคืนชื่อเดิม …', 'Restoring old titles: …')`). Final toast summary counts renamed / skipped / failed / not done.

- [ ] **Step 1: Write failing tests:** two items, page mock answers saved and `titleOf` confirms → both `renamed`, history holds `{ from, to }`; renaming an already-renamed video keeps the original `from`; `skipped` and `already` paths; `dirty` → `failed`, run inactive, `location.href` unchanged; restore run deletes the history entry; restore with `skipped` keeps it; another job active → `startRenameRun` returns the "Another job is still running" refusal; `stopAll()` ends the run.
- [ ] **Step 2:** `npx vitest run tests/rename-run.test.ts` — FAIL.
- [ ] **Step 3:** Implement in `claims.ts`.
- [ ] **Step 4:** `npm run check` — PASS (Reschedule's tests included).
- [ ] **Step 5:** Commit `feat(rename): run renames one video at a time behind the automation lock`.

### Task 6: The panel

**Files:**
- Create: `extension/entrypoints/sidepanel/tabs/copyright/RenameView.tsx`
- Modify: `extension/entrypoints/sidepanel/tabs/CopyrightTab.tsx`
- Test: `extension/tests/panel-rename.test.tsx` (follow `tests/panel-reschedule.test.tsx` and `tests/panel-fake.tsx`)

**Interfaces:**
- Consumes: `proposeTitles`, `patternProblems`, `RenameSet` (Task 1); `ClaimsData.renameSet/renameRun/renameHistory` (Task 2); `rename:list`, `rename:apply` (Task 3); `lib/panel/download.ts` for the CSV.
- `CopyrightTab.tsx`: `ToolTab` and `ToolGroup` gain `'rename'`; `groupOf`, `groupName`
  (`L('เปลี่ยนชื่อ', 'Rename')`), the group list and a `TabsContent` pane beside Reschedule's.
- `RenameView({ channelName, data, busy, open })`, top to bottom:
  1. **Patterns:** a textarea, one pattern per line, saved on blur as `claims:op set renameSet:<ch>`
     `{ lines, rev: rev + 1, rolls: {} }` only when the lines changed. Under it: each
     `patternProblems` message, and 3 sample titles drawn for the first 3 loaded rows (or a
     made-up row before loading).
  2. **List:** loads with `rename:list` when the group first opens (as Reschedule does); an error
     shows with a Retry button, never an empty list. Header: ticked count, estimate
     `≈ N × RENAME_SEC_PER_VIDEO (20 s)` as minutes/hours, Select all (eligible rows only), Clear.
     Rows: tick box, current title, proposed title in an input (typing stores a hand edit in
     component state; a hand edit shows a "edited" mark), views, date, a re-roll button that saves
     `rolls[videoId] + 1` and drops that row's hand edit. Rows with `same` or `broken` cannot be
     ticked and say why; `dup` rows show a warning but can be ticked. Nothing ticked on load;
     a new list or a new `rev` clears the ticks. Show 200 rows, then "Show 200 more".
  3. **Apply:** `L(`เปลี่ยนชื่อ ${n} คลิป`, `Rename ${n} videos`)`, disabled with 0 ticked or while
     `busy`; asks first through `useAsk()` with the count; sends `rename:apply`. While the run is
     active, rows follow `data.renameRun` states (renamed ✅, skipped ⏭ with reason, failed ❌ with
     reason, pending ⏳), as `RescheduleView` does.
  4. **History:** count of recorded renames; "Restore old titles" (items: history entries whose
     loaded row's current title equals `to`, sent as `{ from: to, to: from }` with `restore: true`,
     confirmed first); "⬇ CSV" (video id, old title, new title, time; cells quoted as the other
     CSVs are) and "Clear history" (confirmed, `claims:op set renameHistory:<ch>` with no value).
- Motion: invoke the `transitions-dev` skill for any animated state (row state changes, Show
  more); tokens only, reduced-motion guard.

- [ ] **Step 1: Write failing tests:** loads and shows rows with proposals; nothing ticked at start; Select all skips `same`/`broken`; editing patterns then blur sends one `set` with `rev + 1`; typo pattern shows its problem and its rows can't be ticked; Apply asks, then sends exactly the ticked `{ videoId, from, to }` with hand edits applied; re-roll sends `rolls` + 1; run states render per row; Restore sends only entries whose current title is still ours; list error shows Retry, not "no videos"; Thai labels under the Thai language (as `tests/panel-i18n.test.tsx` checks).
- [ ] **Step 2:** `npx vitest run tests/panel-rename.test.tsx` — FAIL.
- [ ] **Step 3:** Implement `RenameView.tsx` and the `CopyrightTab.tsx` wiring.
- [ ] **Step 4:** `npm run check` — PASS (ui-check included).
- [ ] **Step 5:** Commit `feat(rename): Rename group in the Tools tab`.

### Task 7: Docs

**Files:**
- Modify: `extension/README.md`, `extension/CHANGELOG.md`

- [ ] **Step 1:** README (English and Thai sections): what Rename does, the pattern syntax
  (`{a|b}`, variables, `[[ ]]`, repeat a line to make it likelier), that history stays in this
  browser (CSV to keep a copy), and live checks for every `UNVERIFIED` field: the view count, the
  publish time and the draft/processing fields in `RENAME_MASK`, and `titleOf`'s answer.
- [ ] **Step 2:** CHANGELOG: an "Unreleased" section with the feature, in the file's existing style.
- [ ] **Step 3:** `npm run check` — PASS; `graphify update .` from the repo root if `graphify-out/` exists.
- [ ] **Step 4:** Commit `docs(rename): README and changelog`.
