import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCEPT_STALE, createAcceptRun, leaveStuckSwitcher, type AcceptDeps, type AcceptRun } from '../lib/accept-run';
import type { AcceptQueue } from '../lib/invite-keys';
import type { InviteEnv } from '../lib/invite';

const HOME = 'UChome0000000000000000';
const A = 'UCaaaa0000000000000000';
const B = 'UCbbbb0000000000000000';
const link = (ch: string) => `https://studio.youtube.com/channel/${ch}/collaboration/${HOME}`;
const item = (handle: string, channel: string, videoIds = ['v1']) => ({ handle, name: handle.slice(1), channel, link: link(channel), videoIds });
const KEY = 'inviteAcceptQueue';

// One browser: the store outlives pages, each tab keeps its own sessionStorage, and page() is a page load.
function browser() {
  const store: Record<string, unknown> = {};
  const ended = vi.fn();
  const switchTo = vi.fn();
  const tab = () => {
    const session = new Map<string, string>();
    return (url: string, over: Partial<AcceptDeps> = {}) => {
      const u = new URL(url);
      const nav: string[] = [];
      const location = { hostname: u.hostname, pathname: u.pathname, search: u.search, get href() { return url; }, set href(v: string) { nav.push(v); } };
      const timers: { fn: () => void; dead: boolean }[] = [];
      const env = {
        location, console: { info() {} },
        setInterval: (fn: () => void) => { const t = { fn, dead: false }; timers.push(t); return t; },
        clearInterval: (t: { dead: boolean }) => { t.dead = true; },
        session: { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => void session.set(k, v), removeItem: (k: string) => void session.delete(k) },
        getValue: (k: string, d: unknown) => (k in store ? structuredClone(store[k]) : d),
        setValue: (k: string, v: unknown) => { store[k] = structuredClone(v); },
      } as unknown as InviteEnv;
      const halt = vi.fn();
      const run = createAcceptRun(env, {
        here: () => (u.pathname.match(/channel\/(UC\w+)/) || [])[1] ?? 'unknown',
        switchTo, mayLeave: async () => true, visitEnded: () => false, page: () => 'free', halt, ended, ...over,
      });
      return { run, nav, halt, env, poll: () => timers.filter((t) => !t.dead).forEach((t) => t.fn()) };
    };
  };
  const q = () => store[KEY] as AcceptQueue;
  return { store, tab, q, states: () => q().items.map((i) => i.state), ended, switchTo };
}
const studio = (ch: string) => `https://studio.youtube.com/channel/${ch}`;
const card = (ch: string) => `${studio(ch)}/videos/upload?d=acd&v=v1&inviterChannelId=${HOME}`;

// time going by with the page awake
const pass = async (run: AcceptRun, ms: number) => {
  for (let t = 0; t < ms; t += 10_000) { vi.setSystemTime(Date.now() + 10_000); await run.tick(); }
};
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(1_000_000); });
afterEach(() => vi.useRealTimers());

describe('accept round', () => {
  it('accepts on every channel in order, then goes back to the first one', async () => {
    const b = browser();
    const load = b.tab();
    const home = load(studio(HOME));
    home.run.start([item('@a', A), item('@b', B)], HOME, { handle: '@home', name: 'Home' });
    await home.run.tick();
    expect(b.switchTo).toHaveBeenLastCalledWith({ handle: '@a', name: 'a' }, link(A));
    expect(b.states()).toEqual(['switching', 'pending']);

    let done = false;
    const onA = load(card(A), { visitEnded: () => done });
    await onA.run.tick();
    expect(b.states()).toEqual(['accepting', 'pending']);
    await onA.run.tick(); // still at it: no switch under the visit
    expect(b.switchTo).toHaveBeenCalledTimes(1);
    b.store.inviteAccepted = { [A]: { [HOME]: { videos: { v1: 5 } } } };
    done = true;
    await onA.run.tick();
    expect(b.states()).toEqual(['done', 'pending']);
    await onA.run.tick();
    expect(b.switchTo).toHaveBeenLastCalledWith({ handle: '@b', name: 'b' }, link(B));

    const onB = load(card(B), { visitEnded: () => true });
    await onB.run.tick();
    b.store.inviteAccepted = { [B]: { [HOME]: { clearedAt: Date.now() } } }; // "No new requests yet"
    await onB.run.tick();
    await onB.run.tick();
    expect(b.switchTo).toHaveBeenLastCalledWith({ handle: '@home', name: 'Home' }, studio(HOME));
    expect(b.ended).not.toHaveBeenCalled();

    const back = load(studio(HOME));
    await back.run.tick();
    expect(b.ended).toHaveBeenCalledWith(expect.objectContaining({ active: false }));
    expect(b.states()).toEqual(['done', 'done']);
    expect(back.run.current()).toBe(null);
    await back.run.tick(); // over, not stopped: this page may still accept a link opened by hand
    expect(back.halt).not.toHaveBeenCalled();
  });

  it('a switch that never lands is given up, and the next channel still gets its turn', async () => {
    const b = browser();
    const p = b.tab()(studio(HOME));
    p.run.start([item('@a', A), item('@b', B)], HOME, { handle: '@home', name: 'Home' });
    await p.run.tick();
    b.store.inviteAfterSwitch = { link: link(A) };
    await pass(p.run, 121_000);
    expect(b.store.inviteAfterSwitch).toBe(null); // its link must not open on a later switch
    await p.run.tick();
    expect(b.states()).toEqual(['failed', 'switching']);
  });

  it('a visit that ends with a video still waiting is not called accepted', async () => {
    const b = browser();
    const load = b.tab();
    const p = load(studio(HOME));
    p.run.start([item('@a', A, ['v1', 'v2'])], HOME, { handle: '@home', name: 'Home' });
    await p.run.tick();
    b.store.inviteAccepted = { [A]: { [HOME]: { videos: { v1: 5 }, clearedAt: 1 } } }; // cleared before this round
    const onA = load(card(A), { visitEnded: () => true });
    await onA.run.tick();
    await onA.run.tick();
    expect(b.states()).toEqual(['failed']);
  });

  it('a channel with no newly invited video is accepted only once YouTube says nothing is left', async () => {
    const b = browser();
    const load = b.tab();
    const p = load(studio(HOME));
    p.run.start([item('@a', A, [])], HOME, { handle: '@home', name: 'Home' });
    await p.run.tick();
    const onA = load(card(A), { visitEnded: () => true });
    b.store.inviteAccepted = { [A]: { [HOME]: { videos: { old: 5 } } } };
    await onA.run.tick();
    await onA.run.tick();
    expect(b.states()).toEqual(['failed']);
  });

  it('each page of a long visit is progress; one that goes quiet is given up', async () => {
    const b = browser();
    const load = b.tab();
    const p = load(studio(HOME));
    p.run.start([item('@a', A)], HOME, { handle: '@home', name: 'Home' });
    await p.run.tick();
    await load(card(A)).run.tick();
    for (let i = 0; i < 5; i++) {
      vi.setSystemTime(Date.now() + 200_000);
      const next = load(card(A)); // the watcher reopened the link for the next video
      await next.run.tick();
      expect(b.states()).toEqual(['accepting']);
    }
    const last = load(card(A));
    await pass(last.run, 241_000);
    expect(b.states()).toEqual(['failed']);
  });

  it('waits while an upload is in the way, and stays alive meanwhile', async () => {
    const b = browser();
    let free = false;
    const p = b.tab()(studio(HOME), { mayLeave: async () => free });
    p.run.start([item('@a', A)], HOME, { handle: '@home', name: 'Home' });
    for (let i = 0; i < 40; i++) { vi.setSystemTime(Date.now() + 30_000); await p.run.tick(); } // 20 minutes
    expect(b.switchTo).not.toHaveBeenCalled();
    expect(p.run.current()).not.toBe(null);
    free = true;
    await p.run.tick();
    expect(b.switchTo).toHaveBeenCalledTimes(1);
  });

  it('Stop while the lock is being asked for: no switch', async () => {
    const b = browser();
    let grant!: (v: boolean) => void;
    const p = b.tab()(studio(HOME), { mayLeave: () => new Promise((r) => { grant = r; }) });
    p.run.start([item('@a', A)], HOME, { handle: '@home', name: 'Home' });
    const t = p.run.tick();
    expect(p.run.stop()).toBe(true);
    grant(true);
    await t;
    expect(b.switchTo).not.toHaveBeenCalled();
    expect(p.run.stop()).toBe(false);
  });

  it('Stop pressed in another tab halts the page that is accepting', async () => {
    const b = browser();
    const load = b.tab();
    const p = load(studio(HOME));
    p.run.start([item('@a', A), item('@b', B)], HOME, { handle: '@home', name: 'Home' });
    await p.run.tick();
    const onA = load(card(A));
    await onA.run.tick();
    b.tab()(studio(HOME)).run.stop();
    await onA.run.tick();
    expect(onA.halt).toHaveBeenCalledTimes(1);
    await onA.run.tick();
    expect(b.switchTo).toHaveBeenCalledTimes(1);
  });

  it('goes on after the computer slept, and sleep is not counted as time the visit took', async () => {
    const b = browser();
    const load = b.tab();
    const p = load(studio(HOME));
    p.run.start([item('@a', A), item('@b', B)], HOME, { handle: '@home', name: 'Home' });
    await p.run.tick();
    const onA = load(card(A));
    await onA.run.tick();
    vi.setSystemTime(Date.now() + 3_600_000);
    await onA.run.tick();
    expect(onA.halt).not.toHaveBeenCalled();
    expect(b.states()).toEqual(['accepting', 'pending']);
    expect(b.tab()(studio(A)).run.current()).not.toBe(null); // alive again for the other tabs
  });

  it('a tab restored long after does not resume its old round', async () => {
    const b = browser();
    const load = b.tab();
    load(studio(HOME)).run.start([item('@a', A)], HOME, { handle: '@home', name: 'Home' });
    vi.setSystemTime(Date.now() + ACCEPT_STALE + 1);
    const again = load(studio(HOME));
    await again.run.tick();
    expect(again.run.mine()).toBe(false);
    expect(b.switchTo).not.toHaveBeenCalled();
  });

  it('a Stop is not undone by the driving tab writing its state just after', async () => {
    const b = browser();
    const p = b.tab()(studio(HOME));
    p.run.start([item('@a', A)], HOME, { handle: '@home', name: 'Home' });
    const before = b.q();
    b.tab()(studio(HOME)).run.stop();
    b.store[KEY] = before;
    await p.run.tick();
    expect(p.run.current()).toBe(null);
    expect(b.switchTo).not.toHaveBeenCalled();
    p.run.start([item('@b', B)], HOME, { handle: '@home', name: 'Home' }); // a new run right after
    expect(b.store.inviteAcceptStop).toBe(null);
    await p.run.tick();
    expect(b.states()).toEqual(['switching']);
  });

  it('uploads may start while it waits on the first channel, not once it has left', async () => {
    const b = browser();
    const p = b.tab()(studio(HOME));
    expect(p.run.away()).toBe(false);
    p.run.start([item('@a', A)], HOME, { handle: '@home', name: 'Home' });
    expect(p.run.away()).toBe(false);
    await p.run.tick();
    expect(p.run.away()).toBe(true);
    expect(b.tab()(studio(HOME)).run.away()).toBe(true);
  });

  it('a failed first switch lets a video waiting on the first channel upload, then goes on', async () => {
    const b = browser();
    let free = true;
    const p = b.tab()(studio(HOME), { mayLeave: async () => free });
    p.run.start([item('@a', A), item('@b', B)], HOME, { handle: '@home', name: 'Home' });
    await p.run.tick();
    expect(p.run.away()).toBe(true);
    free = false; // a video was added to this channel's queue meanwhile
    await pass(p.run, 140_000);
    expect(b.states()).toEqual(['failed', 'pending']);
    expect(p.run.away()).toBe(false); // else that upload could never start, nor the round go on
    free = true;
    await p.run.tick();
    expect(b.states()).toEqual(['failed', 'switching']);
    expect(p.run.away()).toBe(true);
  });

  it('ends when Studio never says which channel this is', async () => {
    const b = browser();
    const load = b.tab();
    load(studio(HOME)).run.start([item('@a', A)], HOME, { handle: '@home', name: 'Home' });
    const blank = load('https://studio.youtube.com/');
    await pass(blank.run, 100_000);
    expect(b.ended).not.toHaveBeenCalled();
    await pass(blank.run, 40_000);
    expect(b.ended).toHaveBeenCalledTimes(1);
  });

  it('another tab sees the round but never drives it', async () => {
    const b = browser();
    b.tab()(studio(HOME)).run.start([item('@a', A)], HOME, { handle: '@home', name: 'Home' });
    const other = b.tab()(studio(HOME));
    await other.run.tick();
    expect(other.run.current()).not.toBe(null);
    expect(other.run.mine()).toBe(false);
    expect(b.switchTo).not.toHaveBeenCalled();
    other.run.start([item('@b', B)], HOME, { handle: '@home', name: 'Home' }); // refused: one is on
    expect(b.q().items.map((i) => i.handle)).toEqual(['@a']);
  });

  it('a round whose tab was closed stops counting as on', () => {
    const b = browser();
    b.tab()(studio(HOME)).run.start([item('@a', A)], HOME, { handle: '@home', name: 'Home' });
    vi.setSystemTime(Date.now() + ACCEPT_STALE + 1);
    expect(b.tab()(studio(HOME)).run.current()).toBe(null);
  });

  it('without the first channel\'s @handle it ends where it is', async () => {
    const b = browser();
    const load = b.tab();
    const p = load(studio(HOME));
    p.run.start([item('@a', A)], HOME, { handle: '', name: 'Home' });
    await p.run.tick();
    const onA = load(card(A), { visitEnded: () => true });
    await onA.run.tick();
    await onA.run.tick();
    await onA.run.tick();
    expect(b.switchTo).toHaveBeenCalledTimes(1);
    expect(b.ended).toHaveBeenCalledTimes(1);
  });
});

describe('the channel switcher that does not switch', () => {
  const SWITCHER = 'https://www.youtube.com/account?next=x';
  const waiting = async (b: ReturnType<typeof browser>) => {
    const p = b.tab()(studio(HOME));
    p.run.start([item('@a', A), item('@b', B)], HOME, { handle: '@home', name: 'Home' });
    await p.run.tick();
    b.store.pendingChannelSwitch = { at: Date.now(), next: studio(A), handle: '@a' };
  };

  it('no row for the first channel: the driver ends the round and says so', async () => {
    const b = browser();
    const load = b.tab();
    const p = load(studio(HOME));
    p.run.start([item('@a', A)], HOME, { handle: '@home', name: 'Home' });
    b.store[KEY] = { ...b.q(), returning: true, items: [{ ...b.q().items[0]!, state: 'done' }] };
    b.store.pendingChannelSwitch = { at: Date.now(), next: studio(HOME), handle: '@home' };
    const www = load(SWITCHER);
    leaveStuckSwitcher(www.env);
    vi.setSystemTime(Date.now() + 90_000);
    www.poll();
    const onA = load(studio(A), { mayLeave: async () => false });
    await onA.run.tick();
    expect(b.ended).toHaveBeenCalledTimes(1);
    expect(b.switchTo).not.toHaveBeenCalled();
  });

  it('a www page YouTube lands on after the pick is left too, in the round\'s own tab only', async () => {
    const b = browser();
    await waiting(b);
    const load = b.tab();
    leaveStuckSwitcher(load(SWITCHER).env);
    b.store.pendingChannelSwitch = null; // picked
    const landed = load('https://www.youtube.com/');
    const other = b.tab()('https://www.youtube.com/');
    leaveStuckSwitcher(landed.env);
    leaveStuckSwitcher(other.env);
    vi.setSystemTime(Date.now() + 90_000);
    other.poll();
    expect(other.nav).toEqual([]);
    landed.poll();
    expect(landed.nav).toEqual(['https://studio.youtube.com/']);
  });

  it('goes back to Studio after a while with that channel marked, and the round still on', async () => {
    const b = browser();
    await waiting(b);
    const www = b.tab()(SWITCHER);
    leaveStuckSwitcher(www.env);
    www.poll();
    expect(www.nav).toEqual([]);
    vi.setSystemTime(Date.now() + 90_000);
    www.poll();
    expect(www.nav).toEqual(['https://studio.youtube.com/']);
    expect(b.states()).toEqual(['failed', 'pending']);
    expect(b.q().active).toBe(true);
    expect(b.store.pendingChannelSwitch).toBe(null);
  });

  it('the computer slept on the switcher: back to Studio, where the round goes on', async () => {
    const b = browser();
    const load = b.tab();
    const p = load(studio(HOME));
    p.run.start([item('@a', A), item('@b', B)], HOME, { handle: '@home', name: 'Home' });
    await p.run.tick();
    b.store.pendingChannelSwitch = { at: Date.now(), next: studio(A), handle: '@a' };
    const www = load(SWITCHER);
    leaveStuckSwitcher(www.env);
    vi.setSystemTime(Date.now() + 3_600_000);
    www.poll();
    expect(www.nav).toEqual(['https://studio.youtube.com/']);
    await load(studio(HOME)).run.tick();
    expect(b.states()).toEqual(['failed', 'switching']);
  });

  it('leaves a switcher page alone that is not the round\'s', async () => {
    const b = browser();
    await waiting(b);
    b.store.pendingChannelSwitch = null; // picked already, or opened by hand
    const byHand = b.tab()(SWITCHER);
    leaveStuckSwitcher(byHand.env);
    vi.setSystemTime(Date.now() + 90_000);
    byHand.poll();
    expect(byHand.nav).toEqual([]);
  });
});

describe('visit round: an invited channel accepts its own invites', () => {
  const X = 'UCxxxx0000000000000000';
  const Y = 'UCyyyy0000000000000000';
  const PAGE = `${studio(A)}/videos/upload?sort=x`;
  const from = (inviter: string, videoIds = ['v1']) => ({ handle: inviter, name: inviter, channel: A, inviter, link: `${studio(A)}/collaboration/${inviter}`, videoIds });
  const cardOf = (inviter: string) => `${studio(A)}/videos/upload?d=acd&v=v1&inviterChannelId=${inviter}`;

  it('goes to each inviter\'s link in turn without a switch, then back to the page it started on', async () => {
    const b = browser();
    const load = b.tab();
    const first = load(PAGE);
    expect(first.run.visit([from(X), from(Y)], A, 'Mine', PAGE)).toBe(true);
    await first.run.tick();
    expect(first.nav).toEqual([from(X).link]);

    let done = false;
    const onX = load(cardOf(X), { visitEnded: () => done });
    await onX.run.tick();
    expect(b.states()).toEqual(['accepting', 'pending']);
    b.store.inviteAccepted = { [A]: { [X]: { videos: { v1: 5 } } } };
    done = true;
    await onX.run.tick();
    await onX.run.tick();
    expect(onX.nav).toEqual([from(Y).link]);
    await onX.run.tick(); // the page is still here, its visit over: that says nothing about the next
    expect(b.states()).toEqual(['done', 'switching']);

    const onY = load(cardOf(Y), { visitEnded: () => true });
    await onY.run.tick();
    await onY.run.tick(); // nothing seen accepted from Y
    expect(b.states()).toEqual(['done', 'failed']);
    await onY.run.tick();
    expect(b.ended).toHaveBeenCalledTimes(1);
    expect(onY.nav).toEqual([PAGE]);
    expect(b.switchTo).not.toHaveBeenCalled();
    expect(onY.run.current()).toBeNull();
  });

  it('an invite counts as tried once its link is opened, also over a page load', async () => {
    const b = browser();
    const load = b.tab();
    const p = load(PAGE);
    p.run.visit([from(X), from(Y)], A, 'Mine', PAGE);
    expect(p.run.tried(A, X)).toBe(0);
    await p.run.tick();
    expect(load(PAGE).run.tried(A, X)).toBe(Date.now());
    expect(load(PAGE).run.tried(A, Y)).toBe(0);
  });

  it('ends without moving a page the user went to work on', async () => {
    const b = browser();
    const load = b.tab();
    const p = load(PAGE, { page: () => 'left' });
    p.run.visit([from(X)], A, 'Mine', PAGE);
    await p.run.tick(); // before the link
    expect([p.nav, p.run.current()]).toEqual([[], null]);

    load(PAGE).run.visit([from(X), from(Y)], A, 'Mine', PAGE);
    await load(PAGE).run.tick();
    let page: 'free' | 'left' = 'free';
    const onX = load(cardOf(X), { page: () => page });
    await onX.run.tick();
    expect(b.states()).toEqual(['accepting', 'pending']);
    page = 'left'; // …and during the visit
    await onX.run.tick();
    expect([onX.nav, onX.run.current()]).toEqual([[], null]);
    expect(onX.halt).toHaveBeenCalled();
    expect(onX.run.tried(A, Y)).toBe(0); // its turn comes another time
  });

  it('waits while something is typed; "Accept now" goes from any page', async () => {
    const b = browser();
    const load = b.tab();
    let page: 'free' | 'typing' | 'left' = 'typing';
    const p = load(PAGE, { page: () => page });
    p.run.visit([from(X)], A, 'Mine', PAGE);
    await p.run.tick();
    expect([p.nav, b.states()]).toEqual([[], ['pending']]);
    page = 'free';
    await p.run.tick();
    expect(p.nav).toEqual([from(X).link]);

    const c = browser();
    const edit = c.tab()(`https://studio.youtube.com/channel/${A}/editing`, { page: () => 'left' });
    edit.run.visit([from(X)], A, 'Mine', `https://studio.youtube.com/channel/${A}/editing`, true);
    await edit.run.tick();
    expect(edit.nav).toEqual([from(X).link]);
  });

  it('ends at once when the channel is switched by hand during a visit', async () => {
    const b = browser();
    const load = b.tab();
    const p = load(PAGE);
    p.run.visit([from(X)], A, 'Mine', PAGE);
    await p.run.tick();
    await load(cardOf(X)).run.tick();
    expect(b.states()).toEqual(['accepting']);
    const other = load(studio(B));
    await other.run.tick();
    expect(other.run.current()).toBeNull();
    expect(other.nav).toEqual([]);
  });

  it('what a Stop ended, of either kind, does not start again by itself', () => {
    const b = browser();
    const p = b.tab()(studio(HOME));
    p.run.start([item('@a', A)], HOME, { handle: '@home', name: 'Home' });
    p.run.stop();
    expect(p.run.tried(A, HOME)).toBe(Date.now());
    p.run.visit([from(X)], HOME, 'Mine', PAGE);
    p.run.stop();
    expect(p.run.tried(A, X)).toBe(Date.now());
  });

  it('ends where it is when the channel was switched by hand', async () => {
    const b = browser();
    const load = b.tab();
    load(PAGE).run.visit([from(X)], A, 'Mine', PAGE);
    const other = load(studio(B));
    await other.run.tick();
    expect(b.ended).toHaveBeenCalledTimes(1);
    expect(b.switchTo).not.toHaveBeenCalled();
    expect(other.nav).toEqual([]);
  });

  it('does not start during another round or a pending channel switch', () => {
    const b = browser();
    const load = b.tab();
    b.store.inviteAfterSwitch = { at: Date.now(), channel: A, link: link(A) };
    expect(load(PAGE).run.visit([from(X)], A, 'Mine', PAGE)).toBe(false);
    expect(load(PAGE).run.tried(A, X)).toBe(0);
    b.store.inviteAfterSwitch = null;
    expect(load(PAGE).run.visit([from(X)], A, 'Mine', PAGE)).toBe(true);
    expect(load(PAGE).run.visit([from(Y)], A, 'Mine', PAGE)).toBe(false);
  });

  it('Stop leaves the page where it is', async () => {
    const b = browser();
    const load = b.tab();
    load(PAGE).run.visit([from(X)], A, 'Mine', PAGE);
    const onX = load(cardOf(X));
    expect(onX.run.stop()).toBe(true);
    await onX.run.tick();
    expect(onX.nav).toEqual([]);
    expect(b.ended).not.toHaveBeenCalled();
  });
});
