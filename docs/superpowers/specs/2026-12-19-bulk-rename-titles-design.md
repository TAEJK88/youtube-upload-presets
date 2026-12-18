# Rename videos across the channel

**Date:** 2026-12-19
**Target:** `extension/` (the Chrome extension)
**Status:** design under review, not yet implemented

## Why

The channel's existing video titles don't rank in search and don't pull viewers. The person wants
to give already-uploaded videos new titles, written from title patterns they set themselves, with
random variation so the channel does not end up with hundreds of near-identical titles.

## What the person decided

- New titles come from **title patterns the person writes**, not from AI and not learned from
  other videos.
- Randomness takes **both forms**: several patterns, one drawn per video; and inside a pattern,
  spots where one word or phrase is drawn from a list.
- Which videos are renamed: **the whole channel in one list, and the person unticks videos by
  hand.** No filters.
- Titles are written **one video at a time through Studio's own video edit page** (the way
  Reschedule does it), not through Studio's internal API.

## Goals

- Write a set of title patterns with random spots, and see every proposed title before anything
  changes.
- Rename many or all of a channel's videos in one run that can be left open, stopped and resumed.
- Never lose an old title: every rename can be undone.

## Non-goals

- AI-written titles or keyword suggestions (could come later).
- Changing descriptions, tags, thumbnails or anything other than the title.
- Filters, or different pattern sets for different groups of videos.
- Writing through Studio's internal API.
- Renaming new uploads automatically, or rotating titles over time / measuring which title wins.

## Anti-goals (a failure even if it works)

- A title changes that the person never saw in the preview.
- The whole channel renamed by one accidental click.
- Many videos ending up with exactly the same title.
- A video left half-edited, with unsaved changes in Studio, or the run moving on past a
  "Leave site?" prompt.
- Renaming videos on a channel other than the one the person meant (the locked-channel rule still
  applies).

## How it works

### Where it lives

A new group in the Tools tab beside Reschedule (`entrypoints/sidepanel/tabs/CopyrightTab.tsx`,
`ToolGroup`), working on the channel of the Studio tab the panel is attached to.

### The pattern set

- A list of title patterns, one per line. Each video draws one line at random. Writing a line
  twice makes it twice as likely (no weight field). *(my call)*
- Inside a line, `{a|b|c}` is a random spot: one option is drawn per video. A brace group with no
  `|` stays a variable, as in presets today.
- Variables and `[[ ... ]]` work as in preset titles (`lib/template.ts` `render`): `[[ ]]` is
  dropped when a variable inside it is empty.
- Variables for an existing video *(my calls; the video has no file name any more)*:
  - `{title}`: its current title.
  - `{artists}`, `{track1}`, `{trackcount}`: from the tracklist in its current description
    (`parseTracks`), at most 4 artists.
  - `{year}`, `{producer}`: the same settings the upload presets use.
  - `{name}`, `{filename}`, `{bpm}`, `{n}`, `{date}`: empty, so `[[ ]]` drops them.
- Stored per channel, separate from upload presets, so rename patterns never leak into uploads.
  One set per channel is enough for now. *(my call)*
- The panel shows a live sample of a few rendered titles while the set is edited.

### The rules every title follows

- Draws are **fixed per video**: seeded from the video id plus a per-video re-roll count (the
  approach `pickArtists` uses), so the preview and the applied title are the same, and reopening
  the list shows the same proposals until the set changes.
- **No exact duplicates** in one proposal: when a draw equals a title already proposed (or an
  existing title on the channel), the next seed is tried, a few times; if it still collides, the
  row is flagged in the preview.
- Over 100 characters (`TITLE_MAX`): drop one artist at a time, as uploads do; still over, cut at
  a word. `<` and `>` are removed (`clean`).
- A row whose rendered title equals its current title is marked "no change" and cannot be ticked.

### The list

- Reads every upload on the channel (`creator/list_creator_videos`, the paging `listVideos` in
  `lib/claims/claims.ts` already does, up to its 400-page cap), with title, views, upload date
  and description.
- Each row: current title, proposed new title, views, date, a tick box, a re-roll button, and the
  new title editable by hand. *(hand edit: my call)*
- Includes Shorts and every visibility (public, unlisted, private, scheduled); leaves out drafts and
  videos still processing, which have no normal edit page. *(my call)*
- Editing the pattern set re-renders every row except ones edited by hand; re-roll on a hand-edited
  row replaces the hand edit. *(my call)*
- **Nothing is ticked when the list opens.** "Select all" and "Clear" buttons. *(my call)*
- Clearly shows how many are ticked and roughly how long the run will take.

### The run

- "Rename N videos" asks for confirmation first, with the count.
- Same machinery as Reschedule (`startRescheduleRun` / `reschedStep`): a per-channel run record in
  storage, one video at a time behind the automation lock, refused while an upload or another job
  runs, Stop at any time, survives the page reloads between videos, ends if left stale from an
  earlier session.
- Per video: open `/video/<id>/edit`, check that the title on the page still equals the title
  the person saw (if not: skip it as "changed in Studio"), put the new title in the title box,
  Save, then confirm with Studio's own data that the title changed.
- Unsaved changes after a failed Save stop the run, as Reschedule does; it never navigates away
  from them.
- Each row ends as renamed, skipped (with why) or failed (with why); a summary toast at the end.
- Element names and Studio texts go in `SEL` / `TXT` (`lib/studio/sel.ts`, `lib/studio/txt.ts`);
  UI strings through `L(th, en)`.

### Undo

- Every successful rename is recorded per channel: video id, old title, new title, time.
  Kept until the person clears it. *(my call)*
- "Restore old titles" lists the recorded videos and runs the same machinery in reverse, with the
  same check: a video whose title is no longer the one we set is skipped, not overwritten.
- The history is included in "Export everything" backups like the other per-channel data.

## Approaches considered (how titles are written)

| Approach | Trade-off | Outcome |
|---|---|---|
| Studio edit page, one video at a time | Same as the rest of the extension, looks like a person editing, reuses the lock and Stop; slow (seconds per video) | **Chosen** |
| Studio internal API | Very fast; the extension has never written through it, breaks silently when YouTube changes it, may look automated | Rejected |
| API first, edit page as fallback | Usually fast with a safety net; nearly double the work and keeps the API risk | Rejected |
| Fill the title, person presses Save | Safest; defeats renaming a whole channel | Rejected |

The edit-page run can be sped up later with the API if it proves too slow.

## Constraints

- Studio markup only through `SEL` / `TXT`; messages between panel and tab are shape-checked as
  in `lib/studio/reschedule.ts`.
- UI in English and Thai; the project's component library and design reference; motion only from
  transitions.dev recipes and tokens, with reduced-motion guards.
- `npm run check` (tsc + vitest + ui-check) must pass; the title-building rules are pure functions
  with unit tests.

## Left to the builder

- Storage keys, message names, file split, and the run record's exact shape.
- Pacing between videos, and whether to reuse Reschedule's step code or share it.
- Screen layout within the project's design reference, including how a long list (hundreds or
  thousands of rows) stays fast.
- How Studio's data is used to confirm a saved title, and which Studio page element is the
  edit-page title box.
