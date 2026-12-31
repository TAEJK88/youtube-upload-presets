import { afterFlush, SWITCH_KEY } from './channel-switch';
import { INVITE_ACCEPTED_KEY, INVITE_NEXT_KEY, INVITE_QUEUE_KEY, type AcceptItem, type AcceptQueue, type InviteAccepted } from './invite-keys';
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
const SWITCHER_LIMIT = 60_000; // on www.youtube.com: the switcher looks for the channel for 30 s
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
  ended(q: AcceptQueue): void;
}

export interface AcceptRun {
  start(items: Omit<AcceptItem, 'state'>[], from: string, home: { handle: string; name: string }): void;
  tick(): Promise<void>;
  current(): AcceptQueue | null; // the round that is on, in any tab
  mine(): boolean; // …and this tab drives it
  stop(): boolean; // true: a round was on
}
export const noAcceptRun: AcceptRun = { start() {}, tick: async () => {}, current: () => null, mine: () => false, stop: () => false };

export function createAcceptRun(env: InviteEnv, deps: AcceptDeps): AcceptRun {
  const read = () => {
    const q = env.getValue<AcceptQueue | null>(INVITE_QUEUE_KEY, null);
    return acceptFresh(q) ? q : null;
  };
  const write = (q: AcceptQueue) => env.setValue(INVITE_QUEUE_KEY, { ...q, beat: Date.now() });
  let token = '';
  try { token = env.session?.getItem(TAB_KEY) ?? ''; } catch { /* storage refused: this tab drives no round after a page load */ }
  const own = () => {
    const q = read();
    return q && token && q.token === token ? q : null;
  };
  const dropSwitch = () => {
    env.setValue(INVITE_NEXT_KEY, null);
    env.setValue(SWITCH_KEY, null);
  };
  const setItem = (q: AcceptQueue, at: number, state: AcceptItem['state']) =>
    write({ ...q, at: Date.now(), items: q.items.map((x, i) => (i === at ? { ...x, state } : x)) });
  let driving = false;
  const end = (q: AcceptQueue) => {
    driving = false; // over, not stopped: this page may still accept a link opened by hand
    const over = { ...q, active: false };
    write(over);
    deps.ended(over);
  };
  // YouTube said nothing is left, or every invited video was seen accepted.
  const accepted = (q: AcceptQueue, it: AcceptItem) => {
    const pair = (env.getValue<InviteAccepted>(INVITE_ACCEPTED_KEY, {}) || {})[it.channel]?.[q.from];
    return !!pair && ((pair.clearedAt ?? 0) >= q.started || (it.videoIds.length > 0 && it.videoIds.every((v) => !!pair.videos?.[v])));
  };
  const onInviteOf = (it: AcceptItem) =>
    env.location.pathname.startsWith(`/channel/${it.channel}`) && /\/collaboration\/|[?&]d=acd\b|inviterChannelId=/.test(env.location.pathname + env.location.search);

  async function leave(): Promise<void> {
    if (deps.here() === 'unknown' || !(await deps.mayLeave())) return;
    const q = own(); // a Stop may have landed while the lock was asked for
    if (!q || q.returning || q.items.some(inFlight)) return;
    const next = q.items.findIndex((i) => i.state === 'pending');
    const it = q.items[next];
    if (it) {
      setItem(q, next, 'switching');
      if (deps.here() === it.channel) afterFlush(env.flush, () => { env.location.href = it.link; });
      else deps.switchTo({ handle: it.handle, name: it.name }, it.link);
      return;
    }
    if (deps.here() === q.from || !q.home.handle) return end(q);
    write({ ...q, returning: true, at: Date.now() });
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
      token = Math.random().toString(36).slice(2);
      try { env.session?.setItem(TAB_KEY, token); } catch { /* as above */ }
      const now = Date.now();
      driving = true;
      write({ token, started: now, at: now, beat: now, active: true, returning: false, from, home, items: items.map((i) => ({ ...i, state: 'pending' as const })) });
    },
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
      if (Date.now() - q.beat > BEAT_EVERY) write(q);
      const at = q.items.findIndex(inFlight);
      const it = q.items[at];
      if (it) {
        const late = Date.now() - q.at > (it.state === 'switching' ? SWITCH_LIMIT : VISIT_LIMIT);
        // …or its visit was over before this module was up (a quick "No new requests yet")
        if (it.state === 'switching' && (onInviteOf(it) || (deps.visitEnded() && deps.here() === it.channel))) return setItem(q, at, 'accepting');
        if (!late && !(it.state === 'accepting' && deps.visitEnded())) return;
        if (it.state === 'switching') dropSwitch();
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
    stop() {
      const q = read();
      if (!q) return false;
      dropSwitch();
      write({ ...q, active: false });
      if (driving) deps.halt();
      driving = false;
      return true;
    },
  };
}

// On www.youtube.com the round can only get stuck on the channel switcher (no row for the channel, a
// notice that never confirms). sessionStorage is per site, so the token can't be read here; the page
// itself tells: the switcher, while the round waits for a switch. Back in Studio the driver goes on.
export function leaveStuckSwitcher(env: InviteEnv): void {
  if (env.location.hostname !== 'www.youtube.com' || !/^\/(account|channel_switcher)/.test(env.location.pathname)) return;
  const steady = env.steadyInterval ?? env.setInterval;
  const waiting = () => {
    const q = env.getValue<AcceptQueue | null>(INVITE_QUEUE_KEY, null);
    return acceptFresh(q) && (q.returning || q.items.some((i) => i.state === 'switching')) ? q : null;
  };
  // Opened by hand while a round is on elsewhere: not the round's page.
  const first = waiting();
  if (!first || !env.getValue(SWITCH_KEY, null)) return;
  const timer = steady(() => {
    const q = waiting();
    if (!q || q.token !== first.token || q.at !== first.at) return void env.clearInterval(timer);
    if (Date.now() - q.at < SWITCHER_LIMIT) return;
    env.clearInterval(timer);
    env.setValue(INVITE_NEXT_KEY, null);
    env.setValue(SWITCH_KEY, null);
    env.setValue(INVITE_QUEUE_KEY, {
      ...q, at: Date.now(), beat: Date.now(), active: !q.returning,
      items: q.items.map((i) => (i.state === 'switching' ? { ...i, state: 'failed' as const } : i)),
    } satisfies AcceptQueue);
    console.info('[ytup] accept round: the channel switcher did not switch — going back to Studio');
    afterFlush(env.flush, () => { env.location.href = HOME + '/'; });
  }, 1000);
}
