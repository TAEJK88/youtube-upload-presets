import { browser } from 'wxt/browser';
import { DEFAULTS } from '../claims/core';
import { channelKeys, chKey } from '../claims/keys';
import type { ClaimsOp } from '../claims/ops';
import type { AdsScan, Autopilot, ClaimScan, ClaimsCfg, CollabScan, FollowUp, RenameHistory, ResultEntry, Run, Songs } from '../claims/types';
import { INVITE_ACCEPTED_KEY, type InviteAccepted } from '../invite-keys';
import type { RenameSet } from '../rename-titles';
import { sendMessage } from '../messages';

// What the Copyright tab shows from chrome.storage.local for the bound tab's channel (the
// channel comes from that tab's ClaimsState), followed live. The panel writes through the
// background like the page does (claims:op, D20); it never writes these keys itself.
export interface ClaimsData {
  ch: string;
  cfg: ClaimsCfg;
  scan: ClaimScan | null;
  adsScan: AdsScan | null;
  adsResults: Record<string, ResultEntry>;
  collabScan: CollabScan | null;
  collabResults: Record<string, ResultEntry>;
  collabLinks: Record<string, string>;
  inviteAccepted: InviteAccepted; // what invited channels accepted, written by the invite watcher (P5-invite-two-step)
  trimQueue: string[];
  trimResults: Record<string, ResultEntry>;
  trimRun: Run | null;
  adsRun: Run | null;
  collabRun: Run | null;
  rescheduleRun: Run | null;
  renameSet: RenameSet;
  renameRun: Run | null;
  renameHistory: RenameHistory;
  followUp: FollowUp;
  autopilot: Autopilot;
  songs: Songs;
  collabHandles: string; // the channels picked for the next invite, comma-separated
  collabChannels: string[]; // the saved ones (chips)
  logOpen: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const obj = <T>(v: unknown, d: T): T => (isObj(v) ? (v as T) : d);

// The stored pattern set, or an empty one: only its well-formed parts are kept.
function toRenameSet(v: unknown): RenameSet {
  const o = obj<Partial<RenameSet>>(v, {});
  const lines = Array.isArray(o.lines) ? o.lines.filter((l): l is string => typeof l === 'string') : [];
  const rev = typeof o.rev === 'number' && Number.isFinite(o.rev) ? o.rev : 0;
  const rolls: Record<string, number> = {};
  for (const [id, n] of Object.entries(obj<Record<string, unknown>>(o.rolls, {}))) if (typeof n === 'number' && Number.isFinite(n)) rolls[id] = n;
  return { lines, rev, rolls };
}

export function toClaimsData(ch: string, raw: Record<string, unknown>): ClaimsData {
  const k = (name: Parameters<typeof chKey>[0]) => raw[chKey(name, ch)];
  return {
    ch,
    cfg: { ...DEFAULTS, ...obj<Partial<ClaimsCfg>>(raw.cfg, {}) }, // cfg() (4605)
    scan: obj<ClaimScan | null>(k('claimScan'), null),
    adsScan: obj<AdsScan | null>(k('adsScan'), null),
    adsResults: obj(k('adsResults'), {}),
    collabScan: obj<CollabScan | null>(k('collabScan'), null),
    collabResults: obj(k('collabResults'), {}),
    collabLinks: obj(k('collabLinks'), {}),
    inviteAccepted: obj(raw[INVITE_ACCEPTED_KEY], {}),
    trimQueue: Array.isArray(k('trimQueue')) ? (k('trimQueue') as unknown[]).filter((x): x is string => typeof x === 'string') : [],
    trimResults: obj(k('trimResults'), {}),
    trimRun: obj<Run | null>(k('trimRun'), null),
    adsRun: obj<Run | null>(k('adsRun'), null),
    collabRun: obj<Run | null>(k('collabRun'), null),
    rescheduleRun: obj<Run | null>(k('rescheduleRun'), null),
    renameSet: toRenameSet(k('renameSet')),
    renameRun: obj<Run | null>(k('renameRun'), null),
    renameHistory: obj(k('renameHistory'), {}),
    followUp: obj(k('followUp'), {}),
    autopilot: obj<Autopilot>(k('autopilot'), { on: false, next: 0 }), // getAP() (5823)
    songs: obj(raw.songHistory, {}),
    collabHandles: typeof raw.collabHandles === 'string' ? raw.collabHandles : '',
    collabChannels: Array.isArray(raw.collabChannels) ? raw.collabChannels.filter((x): x is string => typeof x === 'string') : [],
    logOpen: raw.logOpen === true,
  };
}

// Follows one channel's keys: one full read, then each change is applied from its event
// (re-reading 17 keys, the song history among them, per run-item write would cost seconds at size).
export function watchClaims(ch: string, fn: (d: ClaimsData) => void): () => void {
  const names = [...channelKeys(ch), INVITE_ACCEPTED_KEY];
  const keys = new Set(names);
  let raw: Record<string, unknown> | null = null;
  let early: Record<string, { newValue?: unknown }>[] = [];
  let failed = false; // the read was refused: the next change tries again
  let last: ClaimsData | null = null;
  // The same cfg object while its key is untouched: the settings form tells a real change by it.
  const emit = (cfgChanged: boolean) => {
    const d = toClaimsData(ch, raw!);
    last = last && !cfgChanged ? { ...d, cfg: last.cfg } : d;
    fn(last);
  };
  const apply = (changes: Record<string, { newValue?: unknown }>) => {
    for (const [k, c] of Object.entries(changes)) {
      if (!keys.has(k)) continue;
      if (c.newValue === undefined) delete raw![k];
      else raw![k] = c.newValue;
    }
  };
  const changed = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area !== 'local' || !Object.keys(changes).some((k) => keys.has(k))) return;
    if (!raw) {
      early.push(changes); // before the first read lands
      if (failed) read();
      return;
    }
    apply(changes);
    emit('cfg' in changes);
  };
  const read = () => {
    failed = false;
    void browser.storage.local.get(names).then((got) => {
      raw = got;
      early.forEach(apply);
      early = [];
      emit(true);
    }).catch((e) => {
      failed = true;
      console.error('[ytup] read copyright data', e);
    });
  };
  browser.storage.onChanged.addListener(changed);
  read();
  return () => browser.storage.onChanged.removeListener(changed);
}

export const claimsWrite = (op: ClaimsOp) => sendMessage('claims:op', op);
