# Changelog

The version is `version` in `package.json` (the manifest's version). A release is the tag
`v<version>` on GitHub with the zip attached.

## Unreleased

- **Waiting invites accepted when you open the invited channel.** Tools → Collab has a switch,
  "Auto-accept waiting collab invites" (off at first, one for all your channels). With it on, a
  channel you invited accepts what waits when you open it in Studio, then goes back to the page you
  were on. It starts only from the dashboard, Content or Analytics, never during an upload or while
  you type or edit, and tries each batch of invites once. What still waits is listed there, with
  **Accept now**. It knows the invites sent with this extension in this Chrome profile.

## 5.2.8 — 2026-12-31

Collab remembers your channels and accepts the invites on all of them. To update, follow README,
"Update"; the extension ID stays `cllefnlbgkbdnmifojjflfcpholhniio`, so presets, settings and
history stay. This release also brings everything under 5.2.7, which was not published.

- **Saved channels in Collab.** The channels you invite are chips now: type an @handle and press
  Enter to save one, tap to include or skip it, × to forget it. Channels you invited before are
  there already. Up to 10 per run, shared by all your channels.
- **Invites accepted on every channel.** After inviting, the tab goes to each invited channel that
  is yours, accepts there, and comes back to the channel you started on. Before, it stopped at the
  first one. The status card shows each channel; one that fails doesn't hold up the rest. It waits
  for uploads, and **Stop** ends it. It follows "Auto-accept channel permission invites".
- **Stop** on a Collab run no longer switches channel to accept what was already sent.
- More than 15 videos can be accepted on one channel in one go.

## 5.2.7 — 2026-12-31

Collaboration invites are more reliable end to end, and you can pick videos for Collab directly
from Studio's Content table. To update, follow README, "Update"; the extension ID stays
`cllefnlbgkbdnmifojjflfcpholhniio`, so presets, settings and history stay.

- **Pick Collab videos from Studio's selection bar.** In Studio's Content → Videos list, tick
  uploaded videos and press **🤝 Collab (N)** in Studio's bulk bar (after "More actions"). The
  side panel opens straight to Tools → Collab with those videos loaded and pre-ticked; drafts
  are skipped with a notice.
- **Two-step invite acceptance & panel tracking.** Accepting invites on another channel now
  switches to the target channel first and opens the invite link after landing, using a
  background-safe timer so unfocused tabs keep moving. Tools → Collab shows which invited
  videos are still waiting and offers an **Accept now** button per invite link.
- **Reliable invite & error-dialog handling.** Sending invites waits cleanly for Studio's
  collaborator picker and Save state; accepting invites avoids double-clicking slow live
  accepts, stops immediately on "No new requests yet", and dismisses covering "Oops, something
  went wrong." error dialogs cleanly.
- **Rename** in the Tools tab gives a channel's uploads new titles from your own patterns. Write
  one pattern per line; each video draws one line, and `{a|b|c}` in a line draws one option per
  video, so the titles don't all read the same. `{title}` is the current title; `{artists}`,
  `{track1}` and `{trackcount}` come from the description's tracklist. Every video's new title
  shows next to the old one before anything changes, and can be drawn again or typed by hand.
  Nothing is ticked when the list opens. The ticked videos are renamed one at a time on their
  Studio page, behind the same lock and Stop as Reschedule; a video whose title changed in Studio
  since the list is skipped. Every rename is recorded in this browser: **Restore old titles** puts
  them back, and **⬇ CSV** downloads the record (it is not in the backup file).

## 5.2.6 — 2026-12-02

A short video can now upload as a single song, without a preset. To update, follow README,
"Update"; the extension ID stays `cllefnlbgkbdnmifojjflfcpholhniio`, so presets, settings and
history stay.

- **Single-track mode.** A queued video shorter than 20 minutes uploads as one song once its
  length is read. It uses no preset and no .txt, so there are no tracklist, chapter or
  claimed-song checks, and it takes no preset EP number. The switch on each queue card overrides
  the length either way, and Start waits until the queued videos' lengths are read.
- **Title from the file name, plus an ending.** A single track's title is its file name in Title
  Case followed by the title ending, "(Official Music)" by default: `midnight drive.mp4` uploads
  as "Midnight Drive (Official Music)". The ending is not added twice, and a long name is cut so
  the ending still fits in 100 characters. Change or clear it in Settings → Single track → Title
  ending.
- **Your own description templates.** Settings → Single track keeps a list of description
  templates and the default one; a queue card can pick another. `{name}` is the song name without
  the ending. Tags and visibility (Private by default) are set there too, apart from presets.
- **YouTube's single-file dialog too.** With Settings → Single-file upload → Auto-fill details on,
  a short video picked or dropped in Studio's own upload dialog is filled in the same way.

Also new since 5.2.5:

- **Reschedule** in the Tools tab moves scheduled videos to new release times, with the same
  Schedule releases controls as the Upload tab.
- **Re-add lost files** brings back every file lost to a Studio reload in one pick.
- Each claim in the Copyright tab shows the tracklist song where the claim starts.
- Release times use a calendar and a time picker, with Now and Tomorrow chips; thumbnails keep
  their preview.
- Manual uploads in YouTube's dialog no longer fill in details unless Auto-fill details is on.
- CSV exports no longer contain cells a spreadsheet would run as a formula.
- Stop also stops a copyright follow-up check or Auto-pilot cycle already waiting on YouTube, and
  Studio's release dates are matched again when shown without leading zeros.

## 5.2.5 — 2026-10-25

Each YouTube channel now has its own upload queue. To update, follow README, "Update"; the
extension ID stays `cllefnlbgkbdnmifojjflfcpholhniio`, so presets, settings and history stay.

- **One queue per channel.** A Studio tab shows, saves and uploads only the videos queued for its
  own channel.
- **Your old queue moves once.** After updating, the queue from the older version goes to the
  first channel you open in Studio, with the toast "Your queue from the older version moved to
  this channel (N videos)". If those videos were meant for another channel, clear them here and
  queue them on the right channel.
- **Other channels keep saving.** While one channel uploads, edits on another channel's tab are
  saved. Still only one upload runs at a time.
- **Start waits for the channel.** If the tab does not know its channel yet, Start says "This tab
  doesn't know its channel yet, so the queue isn't saved — wait a moment, then click Start again".
- Title and preset edits remembered for a file now belong to its channel.

## 5.2.4 — 2026-10-22

The Upload tab's clear button now empties the whole queue, not only the finished videos. To
update, follow README, "Update"; the extension ID stays `cllefnlbgkbdnmifojjflfcpholhniio`, so
presets, settings and history stay.

- **Clear the whole queue.** The trash button in the Upload tab's footer removes every video in
  the list: waiting, failed and done. It asks first, "Clear 72 video(s) from the queue?", with
  Cancel in focus; nothing is removed until you press **Clear 72**. It can't be undone; the
  video files on your disk are not touched.
- It is off while the queue uploads, here or in another Studio tab, and with an empty list.
- Clearing during a daily-limit pause also ends the pause, so an empty queue does not "resume".

## 5.2.3 — 2026-10-18

Every fold in the panel now opens and closes the same way. To update, follow README, "Update";
the extension ID stays `cllefnlbgkbdnmifojjflfcpholhniio`, so presets, settings and history stay.

- **A queue card's details** (preset, title, release time, artists) grow open and fold away with
  the card's chevron, instead of appearing at once. Folded, they are out of the tab order.
- **The schedule box's release times** fold the same way under its header.
- With "Reduce motion" on, the folds open and close at once.

## 5.2.2 — 2026-10-18

The Claim list folds away and shrinks to one line per claim, like the Collab and Ads off lists.
To update, follow README, "Update"; the extension ID stays `cllefnlbgkbdnmifojjflfcpholhniio`,
so presets, settings and history stay.

- **Fold the Claim list.** Above the claims a bar reads `▾ Claims (12) · 3 picked`. Press it to
  fold the list away (the ticks stay) so `✂ Trim selected` is in reach; with a search on it reads
  `Showing 2 of 12 claims · 3 picked`.
- **Compact rows.** `☰ Compact rows` / `▤ Full rows` puts each claim on one line: the tick, the
  video, the song and claimant under it, and as icons what a trim is decided on (⛔ an impact,
  the share when it is half the video or more, ⏰ scheduled, ★ your own song, the trim's state), with their text on
  hover. "No Trim option" and a failed trim's reason stay in words. A scan of 16 claims or more
  opens compact.
- **Tabs.** "Get the update" in the update banner and a channel in the channel bar open their tab
  through the same helper as the lists, which logs a tab the browser refuses.
- **One chevron.** Every fold in the panel (the lists, the schedule box, a queue card) turns its
  chevron with the same motion, and none with "Reduce motion" on.

## 5.2.1 — 2026-10-17

Long video lists in Collab and Ads off fold away and shrink to one line per video, so the step
under them is in reach without a long scroll. To update, follow README, "Update"; the extension ID
stays `cllefnlbgkbdnmifojjflfcpholhniio`, so presets, settings and history stay.

- **Fold the list.** Above the videos in Collab (step 2) and Ads off, a bar reads
  `▾ Video list (40) · 3 picked`. Press it to fold the whole list away and press again to bring it
  back; the ticks stay. With a search on it reads `Showing 1 of 40 videos · 3 picked`, a search
  typed while the list is folded opens it, and a search that finds nothing says so.
- **Compact rows.** `☰ Compact rows` / `▤ Full rows` puts each video on one line: the tick, the
  title (the full title on hover), ✅ / ⚠ as icons (their text on hover) and privacy · length.
  A failure keeps its reason in words under the line. A scan of 16 videos or more opens compact,
  a shorter one opens with full cards; a newer scan starts again from its own size.
- **Video titles** in Collab, Ads off, the Claim list and the upload queue open Studio through
  one helper, which now logs a tab the browser refuses instead of failing silently.

## 5.2.0 — 2026-10-16

The Tools tab in three groups, so Ads and Collab no longer look like copyright tools. To
update, follow README, "Update"; the extension ID stays `cllefnlbgkbdnmifojjflfcpholhniio`, so
presets, settings and history stay.

- **Three groups.** Under the status card, the Tools tab opens on three buttons: **Copyright**,
  **Ads off** and **Collab**, each with its count (claims, videos with ads off, videos read).
  Copyright keeps its four tools (Claim list, Songs, Fix tracklist, Options) in an underlined
  bar below, and opens again on the one it was left on.
- **Ads off** shows its scan in three numbers (off, only off in settings, ineligible) and says
  whether Auto-pilot turns ads on too, with a button to change it in Options.
- **Collab** is laid out as three steps: the channels to invite, the videos to pick, and the
  invite link to send.
- **Which group is working.** While a scan or run goes on, the status card names its group and
  that group's button shows a dot.

## 5.1.1 — 2026-10-15

Apply a preset to drafts already in Studio, and Tools sub-tabs that fit a narrow panel. To
update, follow README, "Update"; the extension ID stays `cllefnlbgkbdnmifojjflfcpholhniio`, so
presets, settings and history stay.

- **Apply preset to ticked drafts.** In Studio's Content → Videos list, tick drafts and press
  **Apply preset (N)** in Studio's selection bar, after "More actions". The drafts go into the
  Upload queue with the preset picked in the panel, sorted by title, and the panel opens. Press
  **Start upload**: each draft gets its title, description and tags from the preset, its
  visibility or release time, and is saved, as an uploaded file is. No file is uploaded again.
  Ticked videos that are not drafts are skipped, and a message says how many. A draft has no
  `.txt`, so `{txt}` is empty; `{name}` and `{filename}` are the draft's title in Studio.
  Retry on such a card goes on in its draft.
- **Tools sub-tabs in a narrow panel.** Below about 480px of panel the sub-tabs are two to a
  row instead of three, so "Claim list (3)", "Fix tracklist" and the Thai labels with their
  counts are no longer cut off.

## 5.1.0 — 2026-10-15

The Copyright tab is now the **Tools** tab, with its own sub-tab for each tool. To update,
follow README, "Update"; the extension ID stays `cllefnlbgkbdnmifojjflfcpholhniio`, so
presets, settings and history stay.

- **One sub-tab per tool.** Under the status card and Stop, the Tools tab has six sub-tabs:
  Claim list, Songs, Fix tracklist, Ads, Collab and Options. They replace the buttons that
  opened each tool over the pane. A tool keeps what was typed or ticked in it when you switch
  to another one and back. Changing channel starts every tool again.
- **Ads and Collab open from their sub-tab.** With no check yet for the channel, the sub-tab
  offers "Check for ads off" or "Read video list". A finished check or scan opens its sub-tab.
- **A finished run is not run again by a second click.** After a run, the videos it turned on
  (Ads) or invited (Collab) are unticked; a failed one stays ticked to try again. A new ads or
  Collab batch is refused while the previous one is still running.
- **Options follows settings saved elsewhere.** A setting saved from another panel window
  shows in the open form, and Save writes only what was changed in this one. Cancel drops the
  changes made here.
- Rescan, Recheck and Reload list stay available while another Studio tab runs a job. Trim,
  Turn on ads and Invite wait for that job to end.

## 5.0.3 — 2026-10-15

A fix for accepting collaboration invites. To update, follow README, "Update"; the extension ID
stays `cllefnlbgkbdnmifojjflfcpholhniio`, so presets, settings and history stay.

- **Accepting an invite waits for YouTube to load it.** Before, Accept was pressed as soon as
  the invite card showed, before its details had loaded, and YouTube showed an error. Now the
  card must stay unchanged for about 5 seconds first, a request in the "Collaboration requests"
  list is opened after about 3 seconds, and that list is closed as empty only after it has had
  no rows for about 8 seconds (it may still be loading them).
- **Several invites are accepted from one click on the link.** After each accept, YouTube
  removes the inviting channel from the address, so the extension could not open the invite
  link again for the next request, and the link had to be opened again by hand. It now
  remembers the inviting channel from the start.
- The invite steps (`[ytup] invite: …`) are now in the debug report's log.

## 5.0.2 — 2026-10-15

Two more fixes for switching channels. To update, follow README, "Update"; the extension ID
stays `cllefnlbgkbdnmifojjflfcpholhniio`, so presets, settings and history stay.

- **A switch picks the channel by its @handle, never by its name.** YouTube's channel
  switcher lists each channel by name and @handle only. Before, a channel with no stored
  @handle was picked by the first row starting with its name, so "TrapSoul Mix" could pick
  "TrapSoul Mix 2" and move every Studio tab to the wrong channel. Now Switch in the channel
  list looks a missing @handle up on the channel's public YouTube page and remembers it. If
  none is found, it says "Couldn't find the @handle of "…", so not switching" and stays on
  the current channel; use YouTube's own Switch account then.
- **No more Oops after a switch when the channel's own page refuses.** After a switch, the
  extension opens the channel's page again when YouTube shows "Oops, you don't have
  permission to view this page". Sometimes that page kept refusing, while Studio's own
  "Return to Studio" worked. Now, after two tries, it opens the Studio home page once, as
  that button does. You then land on the channel's dashboard rather than the page you came
  from.

## 5.0.1 — 2026-10-15

A fix for switching channels. To update, follow README, "Update"; the extension ID stays
`cllefnlbgkbdnmifojjflfcpholhniio`, so presets, settings and history stay.

- **Switching channels no longer sticks on "Oops, you don't have permission to view this
  page".** Right after a switch, YouTube often lands on that page (`?sttick=0`) before the
  new channel takes effect, and the extension then loads the channel's page again by itself.
  In 5.0.0 that step failed on every Studio tab ("TypeError: Illegal invocation" in the debug
  log, hundreds of times), so the tab stayed on Oops although the switch had worked. It now
  loads the page again and the tab arrives in Studio.

## 5.0.0 — 2026-10-15

The first release of the extension. It replaces the Tampermonkey userscript (v4.27.1); see
`README.md`, "Install" and "Moving from the userscript", and `PARITY.md` for every difference.

What is different from the userscript:

- The panel is Chrome's side panel (toolbar button or Alt+P). It is docked, not see-through.
- Files are dropped on the side panel. The queue survives reloads and channel switches. After
  a browser restart, or after the extension is reloaded or updated, the queued files must be
  asked for again: pressing Start does it (so does "Re-grant access"), with no Chrome prompt
  expected. In between, the extension keeps hold of the queued files, looks at their access
  again whenever the panel is shown, and asks inside the Start click. Chrome's source code
  suggests that holding a file is what keeps it readable; this is not yet confirmed in
  Chrome (README item 88).
- To be asked once instead: when that banner shows, and before pressing Start or "Re-grant
  access", its "Always allow…" button (also Settings → Troubleshooting) opens a page in a
  tab where Chrome can show its own question; pick "Allow on every visit" there. After that
  the queued files are expected to stay readable through restarts and updates with no
  click; that part is from Chrome's documentation and not yet confirmed in Chrome (README
  item 89).
- A preset's artist list is a pool: `{artists}` is a random pick from it for each video, not
  the names found in the tracklist (a preset with an empty pool still reads the tracklist).
  The pool is edited as chips.
- One Studio tab works at a time: an upload run, or a trim / ads / Collab run.
- Auto-pilot wakes its Studio tab on time, and a desktop notification says when a cycle is due
  and no Studio tab is open.
- The language changes without a reload.

New in this release:

- One extension ID on every computer and for every folder: `cllefnlbgkbdnmifojjflfcpholhniio`.
  A test build installed before 5.0.0 has another ID: see README, "Update".
- **Update available.** About once a day the extension looks at this repo's latest GitHub
  release, and the panel shows a banner with a link when it is newer than the installed
  version. The banner stays until you update.
- **The move file.** Import reads the file the userscript's last version (v4.29.0) exports
  with "Export everything for the extension": your upload history, channel list and language
  come along when you say the file is yours.
- **The Tampermonkey script still on.** While it is on in a Studio tab, the extension starts
  no upload and no copyright run there, its copyright steps wait, it does not press Save on a
  trim for you, and a queue already running stops after its current video. The side panel and
  the status card say so. Scans, the status and Stop keep working.
- **Per week** (the userscript did not have this). The schedule box has a second way to make
  the release times, next to "Every N days/hours", which is unchanged and stays the default:
  a number of videos a week (1 to 7) between two times of day. The days change from week to
  week, are spread over the week and never hold two videos; the times are quarter hours
  inside the window and change from video to video. "Shuffle" draws another set. Not yet
  tried in Chrome (README item 90).
- Studio tabs opened before this build must be reloaded once: the tab and the panel now check
  that they are the same build.
- The round Studio button opens the side panel on the tab of what is running (Upload during a
  run, Copyright during copyright work). A click on the "queue finished" notification and a
  multi-file pick in Studio's own dialog show the Upload tab. A panel that is already open
  switches too.
- While another Studio tab runs the queue or copyright work, a multi-file pick or drop in this
  tab is left to YouTube's own upload, and the page now says so.
- When the progress display or the round Studio button in the page fails, the page says so
  once ("The progress bar stopped … try reloading the page"), as the userscript did.
- The message shown in the Studio page (toast) has the look it had in the userscript: a dark
  glass box and a white tick.
- "Pick a whole folder" and a dropped folder take the files at every depth. More than 2000
  files in the picked or dropped folders is refused with a message; a folder that can't be
  read is passed over with a message; hidden files are left out.
- The trim question and the Auto-pilot question open with Cancel selected: Enter does not
  start a trim or turn Auto-pilot on (a trim cannot be undone). A double-click on Trim
  selected or on the Auto-pilot switch cannot answer the question either: a press in its first
  0.8 s and the second click of a double-click are ignored, and Cancel stays selected.
- An ads, trim or Collab run that waits for the upload queue now says what ends the wait:
  "upload or remove the videos still waiting in the queue". Failed videos don't hold it back,
  and the ads and trim message no longer says to remove them.
- **Additions the userscript did not have: the daily upload limit.** When Studio reports
  YouTube's daily upload limit the queue pauses instead of ending: the refused video goes back
  to Queued, the panel shows "Paused: daily upload limit … resumes <time>", and 24 hours later
  a Studio tab on that channel goes on by itself (Start resumes sooner, Stop cancels the
  pause). The pause survives reloads and a browser restart. Before Start, a warning says when
  this browser's uploads to the channel in the last 24 hours plus the queue go over your own
  number (Settings → "Daily upload limit", default 15, 0 = off). It is an estimate and blocks
  nothing: YouTube publishes no number and counts uploads from every device. Studio's real
  limit message has not been seen yet (README item 93).
- **Addition the userscript did not have: batches.** After 15 videos (Settings → "Batch
  size", 0 = off, 50 at most) the queue waits until Studio has finished uploading them, then
  goes on. The batch's last video is not saved while its own dialog still says "Uploading".
  Whether the batch's earlier uploads have finished cannot be read from Studio so far; the
  queue then says "Could not check…" and goes on (README item 91).
- **Addition the userscript did not have: retry on the draft.** A video that fails after its
  file became a draft in Studio is no longer uploaded again. The queue opens that draft's
  upload dialog again and redoes what is left (details, thumbnail, release time, Save), twice
  by itself before it moves on; the card says "Retrying on the draft (1 of 2)…". **Retry** on
  such a card asks "Resume draft" (selected) or "Upload again". When the draft cannot be
  opened the card is the error it was, with its draft id. How Studio opens a draft's dialog
  is a guess that has not been tried in Chrome (README item 94).
- **Resume drafts (N).** When failed videos are drafts in Studio, the Upload tab shows one
  button above Start that puts all of them back in line and starts the queue: each is
  finished in its draft, no file is uploaded again. Failed videos with no draft stay errors
  and a toast says how many. Drafts being resumed are not counted in the daily-limit warning
  and their video files need not be readable. Not tried in Chrome (README item 94).
- A failed video whose Studio dialog cannot be closed now stops the queue with one message;
  the videos after it stay Queued. Before, each of them failed with "An upload dialog is still
  open" and was shown the first video's draft id. A video that never handed its file to
  Studio gets no draft id any more.
  Cards an earlier build of 5.0.0 left that way are repaired when the Studio tab loads the
  queue: the cards that failed on "An upload dialog is still open" lose the draft id that
  was not theirs, and the card that owns the draft can be resumed.
- "Could not open the calendar": the clicks go to the date field that is in the dialog at
  that moment, and the message says when the Studio tab was in the background. The cause of
  the failure seen on a 3.5-hour video is not known.

Not in the extension yet:

- "Copy a pattern from a video" (userscript v4.28.0). Planned as 5.1.0.
- The schedule summary's tooltip lists the times of the videos already scheduled on the
  channel, without their titles.
- The copyright activity log keeps only the lines logged while a side panel is open on the
  tab; what happened with the panel closed is not shown.
- After a question closes, keyboard focus does not go back to the button that asked.

Not carried over from the userscript: claim scans, trim results, the trim list, Ads and
Collab lists, Auto-pilot on/off (scan again and turn Auto-pilot on again), and videos waiting
in the queue. The claimed-songs history moves as a CSV.

The extension has no icon artwork yet: Chrome shows its own tile with a letter, and desktop
notifications show a red dot.
