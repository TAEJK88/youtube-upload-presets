// Storage the invite watcher shares with the switch flow and the side panel (P5-invite-two-step).
// No imports: the panel reads these too.

// An invite link to open once the switch to its channel has landed: the switcher's `next` is
// the channel's own page, because a /collaboration/ link opened straight from the switch did not
// bring up the requests (seen 2026-10-15 on BLXD) while the same link opened from that page did.
export const INVITE_NEXT_KEY = 'inviteAfterSwitch';
// token: the one the switching tab keeps in its sessionStorage (lib/invite.ts)
export interface InviteNext { at: number; channel: string; link: string; token?: string }

// invitee channel id → inviter channel id → the videos seen accepted (videoId → time) and the
// last time a visit to the invite link found no request left (then everything invited before
// it is no longer waiting).
export const INVITE_ACCEPTED_KEY = 'inviteAccepted';
export interface InviteAcceptedPair { videos?: Record<string, number>; clearedAt?: number }
export type InviteAccepted = Record<string, Record<string, InviteAcceptedPair>>;

// /channel/<invitee>/collaboration/<inviter> (with optional trailing slash or ?si=… query), the link Studio's invite dialog gives.
export const COLLAB_LINK = /^https:\/\/studio\.youtube\.com\/channel\/(UC[\w-]{10,})\/collaboration\/(UC[\w-]{10,})(?:\/?(?:\?.*)?)$/;

// An address that is an invite's own page: the link, or the card it redirects to.
export const onInvitePage = (l: { pathname: string; search: string }): boolean => /\/collaboration\/|[?&]d=acd\b|inviterChannelId=/.test(l.pathname + l.search);

// The accept round after a Collab run (lib/accept-run.ts). `at`: the last step forward; `beat`: the
// last sign of life of the tab driving it; `from`: the channel that invited, and where it returns.
export const INVITE_QUEUE_KEY = 'inviteAcceptQueue';
// Stop, in a key of its own: a heartbeat of the driving tab can't write over it, and a page that was
// already loading when it was pressed sees it (lib/invite.ts watchInvite).
export const INVITE_STOP_KEY = 'inviteAcceptStop';
export interface AcceptStop { token: string; at: number; from: string; channels: string[] }
export interface AcceptItem {
  handle: string; name: string; channel: string; link: string; videoIds: string[];
  inviter?: string; // in a visit round: who invited (otherwise it is the round's `from`)
  state: 'pending' | 'switching' | 'accepting' | 'done' | 'failed';
}
export interface AcceptQueue {
  token: string; started: number; at: number; beat: number; active: boolean; returning: boolean;
  away: boolean; // not (or no longer) on its first channel: uploads wait until it is over
  from: string; home: { handle: string; name: string }; items: AcceptItem[];
  // A visit round: an invited channel accepting its own invites, each item another inviter. It never
  // switches channel, and ends on this page, the one it was started from.
  back?: string;
  asked?: boolean; // …with "Accept now": it may leave the page that was pressed on, whatever is open there
}

// invitee channel id → inviter channel id → when a visit round last went to that invite link, so one
// batch of invites is tried by itself once.
export const INVITE_TRIED_KEY = 'inviteAutoTried';
export type InviteTried = Record<string, Record<string, number>>;
