# Collab: saved channel chips and accepting on every invited channel

Approved in conversation on 2026-12-31.

## Why

The owner runs several channels and adds them to each other's videos. Today the @handles are one
text box to retype, and after a run only the first invited channel is switched to and accepted;
the rest wait for "Accept now", one by one. The goal: pick videos, tap a few channels, walk away.

## What it does

- **Chips.** Step 1 of the Collab list shows the saved channels as chips. Type an @handle and press
  Enter (or a comma) to save one. Tap a chip to include or skip it; × forgets it. Chips are shared
  by all channels; the open channel's own chip is hidden. At most 10 are included per run.
- **Already filled in.** Channels invited with this tool before the update become chips once.
  Collaborators added by hand in Studio do not.
- **Accept round.** When the invites finish, the tab switches to each invited channel that is the
  user's own, accepts there, and returns to the channel it started on.
- **Failures.** A channel that can't be switched to, or whose videos still wait, is marked and the
  round goes on. "Accept now" stays for a retry, unchanged.
- **Uploads.** The round waits for uploads before it leaves a channel (a switch hits every Studio tab).
- **Stop** ends the round too, and stopping an invite run no longer starts one.
- Follows the "Auto-accept channel permission invites" setting. Channels that are not the user's own
  still need their link sent.

## Approaches

1. **A stored round, driven by the Studio tab that started it (chosen).** Survives every page load,
   shows progress, can be stopped; reuses the two-step switch and the invite watcher as they are.
2. Chain the next switch from inside the invite watcher. Less code, but the watcher also runs for links
   opened by hand and on www.youtube.com, and knows nothing of uploads or the automation lock.
3. Accept through Studio's internal API. No page changes, but no known endpoint; too fragile.

## How it is built

| File | Part |
|---|---|
| `lib/accept-run.ts` (new) | The round: stored state (`inviteAcceptQueue`), the driver tick, the www.youtube.com way out |
| `lib/invite.ts` | Says when a visit ended; can be halted; more rounds when more videos wait |
| `lib/claims/claims.ts` | Starts the round, status card, lock, Stop; other jobs hold while it runs |
| `lib/collab-channels.ts` (new) | Chip list rules (typed text, merge, one-time seed) |
| `lib/claims/keys.ts`, `ops.ts`, `lib/migrations.ts`, `lib/panel/claims-data.ts` | `collabChannels` key, its list op, the seed, the read |
| `entrypoints/sidepanel/tabs/copyright/ChannelChips.tsx` (new), `CollabView.tsx` | The chips |

- **One tab drives.** Its sessionStorage holds the round's token. Another tab only sees that a round
  is on. A round with no sign of life for 5 minutes (tab closed) counts as over.
- **Limits.** Switch 120 s, a visit with no progress 240 s, www.youtube.com 90 s. Time the computer slept is not counted.
- **Done** means YouTube said no request is left, or every invited video was seen accepted.
- **Lock.** Each switch first takes the shared automation lock. The lock is lost while the tab is on
  www.youtube.com, so once the round has left its first channel every tab also refuses to start an
  upload (`away()`, read from the stored round).
- **Stop** is a key of its own (`inviteAcceptStop`): a page that was still loading sees it.

## Tests that matter

Two channels accepted in order, then home · a failing channel does not stop the next · Stop halts ·
upload running holds the switch · another tab never drives · an abandoned round is not "on" ·
a switcher without the channel's row goes back to Studio · text left in the box is still invited ·
a chip for the open channel is never invited.
