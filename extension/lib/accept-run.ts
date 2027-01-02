import { ACCEPT_ROUND_KEY, afterFlush, SWITCH_KEY, SWITCH_TTL } from './channel-switch';
import { INVITE_ACCEPTED_KEY, INVITE_NEXT_KEY, INVITE_QUEUE_KEY, INVITE_STOP_KEY, INVITE_TRIED_KEY, onInvitePage, type AcceptItem, type AcceptQueue, type AcceptStop, type InviteAccepted, type InviteTried } from './invite-keys';
import type { InviteEnv } from './invite';

// The accept round: after a Collab run, every invited channel of the user's own is switched to and
// its invites accepted, one channel after the other, then the tab goes back to the channel it
// started on. A switch loads new pages (and passes through www.youtube.com), so the round lives in
// storage and each page picks it up again. Only the tab that started it drives it: its token is in
// that tab's sessionStorage.
const TAB_KEY = 'ytup-accept-round';
export const ACCEPT_STALE = 300_000; // no sign of life for this long: the tab is gone, the round is over
const BEAT_EVERY = 20_000;
const SWITCH_LIMIT = 120_000; // the switch, its Oops recovery, and opening the link
const VISIT_LIMIT = 240_000; // a visit with no end: above the watcher's own 180 s
const ASLEEP = 90_000; // no tick for this long: the computer slept, and that is not time a step took
const SWITCHER_LIMIT = 90_000; // on www.youtube.com: the switcher looks for the channel for 30 s (60 s in a hidden tab)
const HOME = 'https://studio.youtube.com';

export const acceptFresh = (q: AcceptQueue | null | undefined): q is AcceptQueue =>
  !!q && q.active === true && Array.isArray(q.items) && Date.now() - q.beat < ACCEPT_STALE;

const inFlight = (i: AcceptItem) => i.state === 'switching' || i.state === 'accepting';

export interface AcceptDeps {
  here(): string; // the channel this tab is on, 'unknown' while Studio loads
  switchTo(t: { handle: string; name: string }, next: string): void;
  mayLeave(): Promise<boolean>; // no upload or job in the way, and the automation lock is ours
  visitEnded(): boolean; // the invite watcher on this page is through
  halt(): void; // stop accepting on this page
  page(): 'free' | 'typing' | 'left'; // a visit round moves only a page nobody works in (lib/studio/page-quiet.ts)
  ended(q: AcceptQueue): void;
}

export interface AcceptRun {
  start(items: Omit<AcceptItem, 'state'>[], from: string, home: { handle: string; name: string }): void;
  // A visit round: the channel this tab is on accepts its own invites, then the tab goes `back`.
  // false: a round or a channel switch is on.
  visit(items: (Omit<AcceptItem, 'state'> & { inviter: string })[], here: string, name: string, back: string, asked?: boolean): boolean;
  tried(me: string, inviter: string): number; // when its link was last opened from here, or stopped; 0: never
  accepted(): InviteAccepted;
  tick(): Promise<void>;
  current(): AcceptQueue | null; // the round that is on, in any tab
  mine(): boolean; // …and this tab drives it
  away(): boolean; // it is moving through the channels: no tab may start an upload
  stop(): boolean; // true: a round was on
  forgetStop(): void; // accepting is asked for again
}
export const noAcceptRun: AcceptRun = { start() {}, visit: () => false, tried: () => 0, accepted: () => ({}), tick: async () => {}, current: () => null, mine: () => false, away: () => false, stop: () => false, forgetStop() {} };

export function createAcceptRun(env: InviteEnv, deps: AcceptDeps): AcceptRun {
  let driving = false;
  let token = '';
  let unknownSince = 0;
  let leaving = false; // this page is on its way to a link: what it shows is not the next visit
  try { token = env.session?.getItem(TAB_KEY) ?? ''; } catch { /* storage refused: this tab drives no round after a page load */ }
  // The driving page itself is the sign of life: after the computer slept it goes on, however old the
  // beat. A page that loads needs a fresh one (a tab restored the next day does not resume a round).
  const read = () => {
    const q = env.getValue<AcceptQueue | null>(INVITE_QUEUE_KEY, null);
    if (!q || !q.token || env.getValue<AcceptStop | null>(INVITE_STOP_KEY, null)?.token === q.token) return null;
    return (driving && q.active && q.token === token) || acceptFresh(q) ? q : null;
  };
  const write = (q: AcceptQueue) => env.setValue(INVITE_QUEUE_KEY, { ...q, beat: Date.now() });
  const own = () => {
    const q = read();
    return q && token && q.token === token ? q : null;
  };
  const dropSwitch = () => {
    env.setValue(INVITE_NEXT_KEY, null);
    env.setValue(SWITCH_KEY, null);
  };
  const setItem = (q: AcceptQueue, at: number, state: AcceptItem['state']) =>
    write({ ...q, at: Date.now(), away: q.away || state === 'switching', items: q.items.map((x, i) => (i === at ? { ...x, state } : x)) });
  const end = (q: AcceptQueue) => {
    driving = false; // over, not stopped: this page may still accept a link opened by hand
    const over = { ...q, active: false };
    write(over);
    deps.ended(over);
    if (over.back && deps.here() === over.from && deps.page() === 'free' && env.location.href !== over.back) afterFlush(env.flush, () => { env.location.href = over.back!; });
  };
  const begin = (items: Omit<AcceptItem, 'state'>[], from: string, home: { handle: string; name: string }, visit: Pick<AcceptQueue, 'back' | 'asked'> = {}) => {
    token = Math.random().toString(36).slice(2);
    try { env.session?.setItem(TAB_KEY, token); } catch { /* as above */ }
    env.setValue(INVITE_STOP_KEY, null); // an earlier Stop does not hold this round's pages back
    const now = Date.now();
    driving = true;
    write({ token, started: now, at: now, beat: now, active: true, returning: false, away: false, from, home, ...visit, items: items.map((i) => ({ ...i, state: 'pending' as const })) });
  };
  const noteTried = (list: { channel: string; inviter: string }[]) => {
    const all = { ...(env.getValue<InviteTried>(INVITE_TRIED_KEY, {}) || {}) };
    for (const { channel, inviter } of list) all[channel] = { ...all[channel], [inviter]: Date.now() };
    env.setValue(INVITE_TRIED_KEY, all);
  };
  const fresh = (key: string) => {
    const p = env.getValue<{ at?: number } | null>(key, null);
    return !!p && Date.now() - (p.at || 0) < SWITCH_TTL;
  };
  // YouTube said nothing is left, or every invited video was seen accepted.
  const accepted = (q: AcceptQueue, it: AcceptItem) => {
    const pair = (env.getValue<InviteAccepted>(INVITE_ACCEPTED_KEY, {}) || {})[it.channel]?.[it.inviter ?? q.from];
    return !!pair && ((pair.clearedAt ?? 0) >= q.started || (it.videoIds.length > 0 && it.videoIds.every((v) => !!pair.videos?.[v])));
  };
  const onInviteOf = (it: AcceptItem) =>
    env.location.pathname.startsWith(`/channel/${it.channel}`) && onInvitePage(env.location);

  async function leave(): Promise<void> {
    const here = deps.here();
    const now = own();
    if (here === 'unknown') {
      // Studio is still loading; a page that never says its channel must not keep the round (and uploads) waiting
      if (now && Date.now() - (unknownSince ||= Date.now()) > SWITCH_LIMIT) end(now);
      return;
    }
    unknownSince = 0;
    if (now && !now.items.some((i) => i.state === 'pending') && (here === now.from || !now.home.handle)) return end(now);
    // A switch that failed left it on the first channel: a video waiting there may be uploaded, or the
    // round would wait for an upload that nobody may start.
    if (now?.away && here === now.from) write({ ...now, away: false });
    if (!(await deps.mayLeave())) return;
    const q = own(); // a Stop may have landed while the lock was asked for
    if (!q || q.returning || q.items.some(inFlight)) return;
    const next = q.items.findIndex((i) => i.state === 'pending');
    const it = q.items[next];
    // The user may have gone on working since it started: then the rest waits for another time.
    if (it && q.back && !(q.asked && env.location.href === q.back)) {
      const page = deps.page();
      if (page === 'left' || (page === 'typing' && Date.now() - q.at > SWITCH_LIMIT)) return end(q);
      if (page === 'typing') return;
    }
    if (it) {
      if (q.back) noteTried([{ channel: it.channel, inviter: it.inviter ?? q.from }]);
      setItem(q, next, 'switching');
      if (deps.here() === it.channel) {
        leaving = true;
        afterFlush(env.flush, () => { env.location.href = it.link; });
      }
      else deps.switchTo({ handle: it.handle, name: it.name }, it.link);
      return;
    }
    write({ ...q, returning: true, away: true, at: Date.now() });
    deps.switchTo(q.home, `${HOME}/channel/${q.from}`);
  }

  // A page of the round that has just loaded is progress: the visit's time starts again. The
  // watcher limits how often it reopens the link, so this can't go on for ever.
  const loaded = own();
  if (loaded?.items.some((i) => i.state === 'accepting')) write({ ...loaded, at: Date.now() });

  driving = !!loaded;
  let busy = false;
  return {
    start(items, from, home) {
      if (!items.length || read()) return;
      begin(items, from, home);
    },
    visit(items, here, name, back, asked = false) {
      if (!items.length || read() || fresh(SWITCH_KEY) || fresh(INVITE_NEXT_KEY)) return false;
      begin(items, here, { handle: '', name }, { back, asked });
      return true;
    },
    tried: (me, inviter) => (env.getValue<InviteTried>(INVITE_TRIED_KEY, {}) || {})[me]?.[inviter] ?? 0,
    accepted: () => env.getValue<InviteAccepted>(INVITE_ACCEPTED_KEY, {}) || {},
    async tick() {
      const q = own();
      if (!q) {
        // stopped, from this tab or another one
        if (driving) deps.halt();
        driving = false;
        return;
      }
      driving = true;
      if (busy) return;
      const gap = Date.now() - q.beat;
      if (gap > ASLEEP) return write({ ...q, at: Date.now() });
      if (gap > BEAT_EVERY) write(q);
      const at = q.items.findIndex(inFlight);
      const it = q.items[at];
      // Another channel, or a page to work on, opened by hand: not ours to move, and nothing waits for it.
      if (q.back) {
        const here = deps.here();
        if ((here !== 'unknown' && here !== q.from) || (it?.state === 'accepting' && deps.page() === 'left')) {
          deps.halt();
          return end(q);
        }
      }
      if (it) {
        const late = Date.now() - q.at > (it.state === 'switching' ? SWITCH_LIMIT : VISIT_LIMIT);
        // …or its visit was over before this module was up (a quick "No new requests yet")
        if (it.state === 'switching' && !leaving && (onInviteOf(it) || (deps.visitEnded() && deps.here() === it.channel))) return setItem(q, at, 'accepting');
        if (!late && !(it.state === 'accepting' && deps.visitEnded())) return;
        if (it.state === 'switching') dropSwitch();
        leaving = false; // the link did not open in time: this page goes on
        return setItem(q, at, accepted(q, it) ? 'done' : 'failed');
      }
      if (q.returning) {
        if (deps.here() === q.from) return end(q);
        if (Date.now() - q.at > SWITCH_LIMIT) {
          dropSwitch();
          end(q);
        }
        return;
      }
      busy = true;
      try { await leave(); } finally { busy = false; }
    },
    current: read,
    mine: () => !!own(),
    away: () => !!read()?.away,
    forgetStop: () => env.setValue(INVITE_STOP_KEY, null),
    stop() {
      const q = read();
      if (!q) return false;
      dropSwitch();
      noteTried(q.items.map((i) => ({ channel: i.channel, inviter: i.inviter ?? q.from }))); // stopped: none of them starts again by itself
      env.setValue(ACCEPT_ROUND_KEY, null);
      env.setValue(INVITE_STOP_KEY, { token: q.token, at: Date.now(), from: q.from, channels: q.items.map((i) => i.channel) } satisfies AcceptStop);
      write({ ...q, active: false });
      if (driving) deps.halt();
      driving = false;
      return true;
    },
  };
}

// On www.youtube.com the round can get stuck: no row for the channel, a notice that never confirms, or
// YouTube landing somewhere else after the pick. sessionStorage is per site, so Studio's token can't be
// read here; the switcher page with the round's switch still pending is the round's tab, and notes the
// token for www's later pages in the same tab. Back in Studio the driver goes on.
export function leaveStuckSwitcher(env: InviteEnv): void {
  if (env.location.hostname !== 'www.youtube.com') return;
  const steady = env.steadyInterval ?? env.setInterval;
  const waiting = () => {
    const q = env.getValue<AcceptQueue | null>(INVITE_QUEUE_KEY, null);
    return q?.active && env.getValue<AcceptStop | null>(INVITE_STOP_KEY, null)?.token !== q.token
      && (q.returning || q.items.some((i) => i.state === 'switching')) ? q : null;
  };
  const first = waiting();
  if (!first || !acceptFresh(first)) return;
  let noted = '';
  try { noted = env.session?.getItem(TAB_KEY) ?? ''; } catch { /* storage refused */ }
  const onSwitcher = /^\/(account|channel_switcher)/.test(env.location.pathname) && !!env.getValue(SWITCH_KEY, null);
  if (noted !== first.token && !onSwitcher) return; // another tab, or opened by hand
  try { env.session?.setItem(TAB_KEY, first.token); } catch { /* as above */ }
  const timer = steady(() => {
    const q = waiting();
    if (!q || q.token !== first.token || q.at !== first.at) return void env.clearInterval(timer);
    // the sign of life here too, so a computer that slept on this page still finds its round
    if (Date.now() - q.beat > BEAT_EVERY) env.setValue(INVITE_QUEUE_KEY, { ...q, beat: Date.now() });
    if (Date.now() - q.at < SWITCHER_LIMIT) return;
    env.clearInterval(timer);
    env.setValue(INVITE_NEXT_KEY, null);
    env.setValue(SWITCH_KEY, null);
    env.setValue(INVITE_QUEUE_KEY, {
      // no way home: the driver ends the round where it is, and says so
      ...q, at: Date.now(), beat: Date.now(), returning: false, home: q.returning ? { ...q.home, handle: '' } : q.home,
      items: q.items.map((i) => (i.state === 'switching' ? { ...i, state: 'failed' as const } : i)),
    } satisfies AcceptQueue);
    console.info('[ytup] accept round: the channel switcher did not switch — going back to Studio');
    afterFlush(env.flush, () => { env.location.href = HOME + '/'; });
  }, 1000);
}
