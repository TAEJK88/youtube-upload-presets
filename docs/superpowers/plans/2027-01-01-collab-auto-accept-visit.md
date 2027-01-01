# Collab Auto-accept On Visit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** An invited channel accepts its own waiting collab invites when it is opened.

**Architecture:** A pure function works out what waits for a channel from every inviter's stored links and results. The accept round (`lib/accept-run.ts`) gains a "visit" form that stays on one channel. The copyright tick starts it; the panel shows the switch and the list from `ClaimsState`.

**Tech Stack:** WXT, React, TypeScript, vitest.

**Spec:** docs/superpowers/specs/2027-01-01-collab-auto-accept-visit-design.md

## Global Constraints
- Every user-facing text in Thai and English through `L()`.
- Setting `collabAutoAccept: boolean`, default `false`. `autoAcceptInvite === false` turns this off too.
- `PROTOCOL` goes up by one (ClaimsState gains a field).

## Review Focus
- Second inviter: the first visit's ended page must not count as the second's visit (Task 2).
- The channel is switched by hand mid-round: the round ends, no switch (Task 2).
- YouTube confirms nothing: no second automatic try, also after a reload (Tasks 2, 3).
- A video being edited, a dialog, or ticked videos: nothing moves (Task 3).
- An invite sent after the last try is a new batch (Task 3).

### Task 1: What waits for this channel
**Files:** create `lib/waiting-invites.ts`; modify `lib/sync-store.ts`, `lib/claims/store.ts`; test `tests/waiting-invites.test.ts`
**Produces:** `waitingInvites(me: string, from: InviterData[], accepted: InviteAccepted): WaitingInvites[]` with `InviterData { id, name, links, results }` and `WaitingInvites { inviter, name, link, videoIds, newest }`; `SyncStore.keys(): string[]`; `storedKeys(): string[]`
- [ ] Tests: counts only this channel's videos; accepted and cleared ones are out; two spellings of one handle are one entry; another channel's link is out
- [ ] Implement, pass

### Task 2: A visit round
**Files:** modify `lib/invite-keys.ts`, `lib/accept-run.ts`, `lib/invite.ts`; test `tests/accept-run.test.ts`
**Produces:** `AcceptItem.inviter?`, `AcceptQueue.back?`, `INVITE_TRIED_KEY`; `AcceptRun.visit(items, here, name, back): boolean`, `.tried(me, inviter): number`, `.accepted(): InviteAccepted`
- [ ] Tests: two inviters in turn then back to the page; ends on another channel without a switch; tried time survives a reload; refused while a switch is pending
- [ ] Implement, pass

### Task 3: Starting it
**Files:** create `lib/studio/page-quiet.ts`; modify `lib/settings.ts`, `lib/messages.ts`, `lib/claims/types.ts`, `lib/claims/claims.ts`, `entrypoints/studio.content.ts`; tests `tests/page-quiet.test.ts`, `tests/claims-runs.test.ts`
**Produces:** `pageQuiet(): boolean`; `ClaimsState.invited: { inviter: string; name: string; videos: number }[]`; `claims:acceptWaiting(): void`; `acceptWaitingFromPanel(): void`
- [ ] Tests: starts once when on; not when off, tried, busy or not quiet; "Accept now" ignores switch, tried and quiet
- [ ] Implement, pass

### Task 4: The switch
**Files:** create `entrypoints/sidepanel/tabs/copyright/InvitedHere.tsx`; modify `CopyrightTab.tsx`; test `tests/panel-invited.test.tsx`
- [ ] Tests: shows without a video list, writes the setting, lists what waits, sends `claims:acceptWaiting`, is off limits while `autoAcceptInvite` is off
- [ ] Implement, pass; typecheck, all tests, UI check; changelog and README
