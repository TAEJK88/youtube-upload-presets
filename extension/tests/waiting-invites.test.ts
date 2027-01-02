import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '../lib/sync-store';
import { waitingInvites, type InviterData } from '../lib/waiting-invites';

const ME = 'UCme000000000000000000';
const X = 'UCxx000000000000000000';
const Y = 'UCyy000000000000000000';
const link = (to: string, from: string) => `https://studio.youtube.com/channel/${to}/collaboration/${from}`;
const res = (msg: string, date = '2027-01-01T10:00:00.000Z') => ({ state: 'done', msg, date });
const from = (id: string, over: Partial<InviterData> = {}): InviterData => ({ id, name: 'X', links: { '@me': link(ME, id) }, results: { a: res('Invited @me'), b: res('Invited @me, @other') }, ...over });

describe('waitingInvites', () => {
  it('lists the videos each channel invited this one to', () => {
    expect(waitingInvites(ME, [from(X), from(Y, { name: 'Y', results: { c: res('Invited @me', '2027-01-02T00:00:00.000Z') } })], {})).toEqual([
      { inviter: X, name: 'X', link: link(ME, X), videoIds: ['a', 'b'], newest: Date.parse('2027-01-01T10:00:00.000Z') },
      { inviter: Y, name: 'Y', link: link(ME, Y), videoIds: ['c'], newest: Date.parse('2027-01-02T00:00:00.000Z') },
    ]);
  });
  it('leaves out what was accepted, and everything invited before "none left"', () => {
    expect(waitingInvites(ME, [from(X)], { [ME]: { [X]: { videos: { a: 1 } } } })[0]?.videoIds).toEqual(['b']);
    expect(waitingInvites(ME, [from(X)], { [ME]: { [X]: { clearedAt: Date.parse('2027-01-01T11:00:00.000Z') } } })).toEqual([]);
  });
  it('leaves out other channels, failed invites, and a link that names another inviter', () => {
    expect(waitingInvites(ME, [from(X, { links: { '@other': link(Y, X) } })], {})).toEqual([]);
    expect(waitingInvites(ME, [from(X, { results: { a: { state: 'failed', msg: 'Invited @me', date: '' } } })], {})).toEqual([]);
    expect(waitingInvites(ME, [from(X, { links: { '@me': link(ME, Y) } })], {})).toEqual([]);
  });
  it('two spellings of the handle are one channel, each video once', () => {
    const d = from(X, { links: { '@me': link(ME, X), '@Me': link(ME, X) }, results: { a: res('Invited @ME'), b: res('Invited @me') } });
    expect(waitingInvites(ME, [d], {}).map((w) => w.videoIds)).toEqual([['a', 'b']]);
  });
});

it('a store names the keys it holds', () => {
  const s = createMemoryStore({ a: 1, b: 2 });
  s.set('a', undefined);
  s.set('c', 3);
  expect(s.keys().sort()).toEqual(['b', 'c']);
});
