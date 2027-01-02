import { ACCEPT_ROUND_KEY, afterFlush, SWITCHED_KEY, SWITCH_KEY, SWITCH_TTL, type SwitchEnv } from './channel-switch';
import { acceptLabelMatches, INVITE_URL, normText } from './collab';
import { L } from './i18n';
import { COLLAB_LINK, INVITE_ACCEPTED_KEY, INVITE_NEXT_KEY, INVITE_QUEUE_KEY, INVITE_STOP_KEY, INVITE_TRIED_KEY, type AcceptQueue, type AcceptStop, type InviteAccepted, type InviteNext } from './invite-keys';
import { clearSteady, steadyInterval } from './steady-tick';
import { SEL } from './studio/sel';
import { TXT } from './studio/txt';
import type { SyncStore } from './sync-store';

export interface InviteEnv extends SwitchEnv {
  getComputedStyle: (el: Element) => { visibility: string };
  setTimeout: (fn: () => void, ms: number) => unknown;
  // An interval that keeps its pace in a hidden tab (lib/steady-tick.ts); tests leave it out.
  steadyInterval?: (fn: () => void, ms: number) => number | ReturnType<typeof setInterval>;
  // This tab's sessionStorage, which outlives the trip through www.youtube.com: only the tab
  // that started a switch opens its invite link afterwards. Tests may leave it out.
  session?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  // A visit is over and the link is not opened again (the accept round moves on, lib/accept-run.ts).
  onVisitEnd?: () => void;
}
const STOP_HOLDS = 60_000; // a page that was on its way when Stop was pressed has loaded by then
const NEXT_TAB = 'ytup-invite-next'; // sessionStorage: the InviteNext token this tab is waiting for
// me / inviter: the pair the round belongs to, so another pair's round does not count as a reopen
interface AcceptRound { n: number; at: number; me?: string; inviter?: string }
const ROUND_TTL = 300000;
export const sameRound = (r: AcceptRound | null | undefined, me: string | undefined, inviter: string | undefined) =>
  !!r && !!me && r.me === me && r.inviter === inviter && Date.now() - r.at < ROUND_TTL;

// An accept that YouTube refused shows as a toast; the card closes all the same.
const TOAST = 'tp-yt-paper-toast, ytcp-toast, yt-notification-action-renderer';
const ACCEPT_FAILED = /went wrong|try again|couldn.?t|can.?t|unable|error|ผิดพลาด|ลองอีกครั้ง|ลองใหม่|ไม่สามารถ/i;
// Live Studio shows "No new requests yet" / "ยังไม่มีคำขอใหม่" when 0 requests remain,
// and "Oops, something went wrong." / ytcp-error-section when the list dialog errors out.
const NO_REQUESTS = /no new requests|ยังไม่มีคำขอใหม่/i;
const OOPS_DIALOG = /oops,?\s*something went wrong|เกิดข้อผิดพลาด/i;
const CLOSE_BTN = `${SEL.dialogClose}, ytcp-icon-button[aria-label="Close"], ytcp-icon-button[aria-label="ปิด"], button[aria-label="Close"], button[aria-label="ปิด"]`;
const INVITE_DIALOG_HOSTS = `${SEL.inviteListDialog}, ytcp-collaboration-acceptance-dialog`;
const CONFIRM_POLLS = 3; // polls after the card closed with no error before the video counts as accepted
const ACCEPT_RETRY_MS = 10000; // live Accept can take 5–6 s to close; don't double-click while in flight

export function createInviteWatcher(env: InviteEnv) {
  const { document, location, getComputedStyle, setInterval, clearInterval, setTimeout, console, getValue, setValue } = env;
  const steady = env.steadyInterval ?? setInterval;
  const go = (url: string) => afterFlush(env.flush, () => { if (!halted) location.href = url; });
  const oops = () => TXT.noPermission.test(document.body.innerText || '');
  const shown = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const toastFailed = () => [...document.querySelectorAll(TOAST)].some((t) => shown(t) && ACCEPT_FAILED.test(t.textContent || ''));

  // P5-invite-two-step: what was accepted (the `v` the card's URL had), and the last visit that
  // found no request left. The Collab list reads it to show what still waits.
  const editPair = (me: string, inviter: string, fn: (p: { videos?: Record<string, number>; clearedAt?: number }) => void) => {
    const all = getValue<InviteAccepted>(INVITE_ACCEPTED_KEY, {}) || {};
    const pair = { ...all[me]?.[inviter] };
    pair.videos = { ...pair.videos };
    fn(pair);
    setValue(INVITE_ACCEPTED_KEY, { ...all, [me]: { ...all[me], [inviter]: pair } });
  };
  const readPair = (me: string, inviter: string) => (getValue<InviteAccepted>(INVITE_ACCEPTED_KEY, {}) || {})[me]?.[inviter];

  // A Decline clicked on the card while the watcher waits to confirm its Accept.
  let visitNow: { declined(): void } | null = null;
  let declineHooked = false;
  const hookDecline = () => {
    if (declineHooked || typeof document.addEventListener !== 'function') return;
    declineHooked = true;
    document.addEventListener('click', (e: Event) => {
      const t = e.target as Element | null;
      if (t && typeof t.closest === 'function' && t.closest(SEL.inviteDecline)) visitNow?.declined();
    }, true);
  };

  // What one visit to an invite link saw. A video counts as accepted only once its card has
  // closed with no error toast and no Decline for a few polls, and is taken back if its card
  // shows again. "None left" is noted only for a reopen round of the same pair that gave up
  // without seeing an error box: a first visit or an errored page says nothing about what waits.
  function trackVisit(getMe: () => string | undefined, getInviter: () => string | undefined) {
    const reopen = sameRound(getValue<AcceptRound | null>(ACCEPT_ROUND_KEY, null), getMe(), getInviter());
    let sawError = false;
    let sawRequest = false;
    let pending = '';
    let pendingFor = 0;
    let declined = false;
    const say = (msg: string) => console.info('[ytup] invite: ' + msg);
    const confirm = () => {
      const v = pending;
      pending = '';
      const me = getMe();
      const inviter = getInviter();
      if (!v || !me || !inviter) return;
      if (declined || toastFailed()) return say(`not noting ${v} as accepted (${declined ? 'declined' : 'error shown'})`);
      editPair(me, inviter, (p) => { p.videos![v] = Date.now(); });
    };
    const visit = {
      giveUpAfter: () => (reopen ? 60 : 180),
      declined: () => { if (pending) declined = true; },
      clicked(v: string) {
        if (pending) confirm(); // the next card came up: the last one went through
        pending = v;
        pendingFor = 0;
        declined = false;
      },
      poll(vNow: string, card: boolean, request: boolean, dead: boolean) {
        if (dead || toastFailed()) sawError = true;
        const me = getMe();
        const inviter = getInviter();
        if (me && inviter && (card || request)) {
          const pair = readPair(me, inviter);
          // a request on the page: an earlier "none left" was wrong
          if (!sawRequest && pair?.clearedAt) editPair(me, inviter, (p) => { delete p.clearedAt; });
          // its card again: that accept did not go through
          if (card && vNow && vNow !== pending && pair?.videos?.[vNow]) editPair(me, inviter, (p) => { delete p.videos![vNow]; });
          sawRequest = true;
        }
        if (!pending) return;
        if (vNow === pending) { pendingFor = 0; return; }
        if (declined || toastFailed()) { confirm(); return; }
        if (++pendingFor >= CONFIRM_POLLS) confirm();
      },
      // the watcher stopped: the round record goes, so the next visit is not taken for a reopen
      gaveUp(done: number) {
        if (pending) confirm();
        setValue(ACCEPT_ROUND_KEY, null);
        const me = getMe();
        const inviter = getInviter();
        if (done || !reopen || sawError || sawRequest || oops() || !me || !inviter) return;
        editPair(me, inviter, (p) => { p.clearedAt = Date.now(); });
      },
      flushPending() {
        if (pending) confirm();
      },
      // YouTube explicitly showed "No new requests yet": clear the round and mark everything invited so far as cleared.
      markCleared() {
        if (pending) confirm();
        setValue(ACCEPT_ROUND_KEY, null);
        const me = getMe();
        const inviter = getInviter();
        if (!sawError && !oops() && me && inviter) editPair(me, inviter, (p) => { p.clearedAt = Date.now(); });
      },
    };
    visitNow = visit;
    hookDecline();
    return visit;
  }

  const inviteUrlNow = () => INVITE_URL.test(location.pathname + location.search + location.hash);
  const inviteNote = (text: string, ok = true) => {
    const note = document.createElement('div');
    note.textContent = `${ok ? '✅' : '⚠️'} ${text} (YouTube Upload Presets)`;
    note.style.cssText = `position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;background:${ok ? '#111' : '#7a3b00'};color:#fff;padding:10px 16px;border-radius:10px;font:600 13px system-ui;max-width:90vw;text-align:center`;
    document.body.append(note);
    setTimeout(() => note.remove(), 10000);
  };
  // ปุ่มอาจอยู่ใน shadow root ของ web component → ต้องไล่ลงไปด้วย
  function deepFind(root: ParentNode, sel: string, out: HTMLElement[] = []): HTMLElement[] {
    root.querySelectorAll<HTMLElement>(sel).forEach((e) => out.push(e));
    root.querySelectorAll('*').forEach((e) => { if (e.shadowRoot) deepFind(e.shadowRoot, sel, out); });
    return out;
  }
  let inviteWatching = false;
  let halted = false;
  let stopVisit = () => {};
  // Stop: nothing more is accepted on this page.
  const halt = () => { halted = true; stopVisit(); };
  function watchInvite() {
    if (inviteWatching || halted) return; // กันตั้งนาฬิกาซ้อนกันตอนหน้าเปลี่ยนรัว ๆ
    if ((getValue<{ autoAcceptInvite?: boolean } | undefined>('settings') || {}).autoAcceptInvite === false) return;
    // ใน Studio ทำเฉพาะหน้าคำเชิญ ไม่ไล่กดปุ่มทุกหน้า
    if (location.hostname === 'studio.youtube.com' && !inviteUrlNow()) return;
    // An accept round was stopped while this page of it was still loading (asked again on every poll:
    // the round's own driver starts later than this watcher).
    const stopped = () => {
      const s = getValue<AcceptStop | null>(INVITE_STOP_KEY, null);
      const channel = (location.pathname.match(/\/channel\/(UC[\w-]{10,})/) || [])[1];
      return !!s && Math.abs(Date.now() - s.at) < STOP_HOLDS && // (the clock may be set back)
        !!channel && s.channels.includes(channel);
    };
    if (stopped()) return;
    inviteWatching = true;
    // "ไม่ได้เฝ้า" กับ "เฝ้าแล้วแต่ไม่เจอปุ่ม" หน้าตาเหมือนกันหมดจากข้างนอก — log ไว้ให้แยกออก
    // "[ytup]" ส่งบรรทัดเหล่านี้เข้า debug log ด้วย (P5-invite-settle)
    const say = (msg: string, ...rest: unknown[]) => console.info('[ytup] invite: ' + msg, ...rest);
    say('watching ' + location.pathname + location.search);
    const visible = (el: Element | null | undefined): el is Element => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const live = (b: HTMLElement & { disabled?: boolean }) => visible(b) && !b.disabled && b.getAttribute('aria-disabled') !== 'true';
    // ปุ่มยอมรับที่กดได้จริง + มีหลักฐานว่าหน้านี้เป็นคำเชิญจริง ๆ
    // เดิมใช้ "ข้อความในกล่องพูดถึงคำเชิญ" เป็นตัวกัน แต่บนหน้า Studio ทุกหน้ามีแท็บชื่อ
    // "Collaborations" อยู่แล้ว เงื่อนไขนั้นจึงเป็นจริงเสมอและกันอะไรไม่ได้เลย
    // ใช้ลายเซ็นของบัตรคำเชิญแทน: ปุ่ม Accept จะมาคู่กับปุ่ม Decline (#deny-button) เสมอ
    const acceptBtn = () => deepFind(document, SEL.inviteClickable).find((b) => {
      if (!acceptLabelMatches(b.getAttribute('aria-label'), b.textContent) || !live(b)) return false;
      const box = b.closest(SEL.inviteContainer) || document.body;
      const declineNearby = deepFind(box, SEL.inviteDecline).some(visible);
      return declineNearby || inviteUrlNow();
    });
    // คำเชิญหลายคลิปจะขึ้นเป็น "รายการ" ก่อน (ไม่มีปุ่ม Accept ในรายการ) ต้องกดรูปย่อของแต่ละแถว
    // เพื่อเปิดหน้าต่างยอมรับทีละคลิป · ถ้ามีคลิปเดียว YouTube ข้ามรายการไปที่หน้าต่างยอมรับเลย
    // ค้นแถวเฉพาะในกล่องรายการที่แสดงอยู่จริงเท่านั้น — ytcp-video-row เป็น element เดียวกับตารางคลิปของหน้าหลัก
    // Live Studio (Dec 2026) renders Collaboration requests in either ytcp-video-collaborations-list-dialog
    // or ytcp-collaboration-acceptance-dialog.
    const visibleInviteHosts = () =>
      [...document.querySelectorAll<HTMLElement>(INVITE_DIALOG_HOSTS)].filter((h) => visible(h.querySelector(SEL.paperDialog)));
    const visibleListHost = () =>
      [...document.querySelectorAll<HTMLElement>(SEL.inviteListDialog)].find((h) => visible(h.querySelector(SEL.paperDialog))) || null;
    const hasAcceptCard = (root: Element) => deepFind(root, SEL.inviteDecline).some(visible);
    const requestRow = () => {
      for (const host of visibleInviteHosts()) {
        const r = [...host.querySelectorAll<HTMLElement>(SEL.inviteRequestRow)].find(visible);
        if (r) return r;
      }
      return null;
    };
    const rowTitle = (r: Element) => normText(r.querySelector(SEL.inviteRowTitle)?.textContent).slice(0, 60);
    // กล่อง "Collaboration requests" ที่แจ้งว่า "No new requests yet" / "ยังไม่มีคำขอใหม่" (หมดคำขอแล้วจริง ๆ)
    const emptyList = () => {
      for (const host of visibleInviteHosts()) {
        if (hasAcceptCard(host)) continue;
        if ([...host.querySelectorAll<HTMLElement>(SEL.inviteRequestRow)].some(visible)) continue;
        if (NO_REQUESTS.test(normText(host.textContent))) return host;
      }
      return null;
    };
    // กล่อง "Collaboration requests" ชอบค้างที่ "Oops, something went wrong." โดยไม่มีแถวเลย
    // แล้วลอยทับบัตรคำเชิญที่อยู่ข้างหลัง ทำให้ปุ่ม Accept กดไม่ได้ — กล่องแบบนี้ไม่มีประโยชน์
    // ปิดทิ้งก่อนแล้วค่อยทำงานกับบัตรที่อยู่ข้างใต้ (เช็กทั้ง ytcp-video-collaborations-list-dialog
    // และ tp-yt-paper-dialog ใด ๆ ที่ขึ้น Oops โดยไม่มีปุ่ม Decline/แถวคลิป)
    const deadList = (): { host: HTMLElement; explicit: boolean } | null => {
      for (const paper of document.querySelectorAll<HTMLElement>(SEL.paperDialog)) {
        if (!visible(paper) || hasAcceptCard(paper)) continue;
        if ([...paper.querySelectorAll<HTMLElement>(SEL.inviteRequestRow)].some(visible)) continue;
        const txt = normText(paper.textContent);
        if (NO_REQUESTS.test(txt)) continue;
        const hasErr = OOPS_DIALOG.test(txt) || [...paper.querySelectorAll('ytcp-error-section')].some(visible);
        if (hasErr) return { host: (paper.closest<HTMLElement>(INVITE_DIALOG_HOSTS) || paper), explicit: true };
      }
      const host = visibleListHost();
      if (!host) return null;
      if ([...host.querySelectorAll<HTMLElement>(SEL.inviteRequestRow)].some(visible)) return null;
      if (NO_REQUESTS.test(normText(host.textContent))) return null;
      return { host, explicit: false };
    };

    const MAX = 25; // กันวนไม่รู้จบถ้าแถวไม่หายไปหลังกดยอมรับ
    const ACCEPT_ROUNDS = 15; // เปิดลิงก์คำเชิญซ้ำได้สูงสุดกี่รอบ (กันวนไม่รู้จบ)
    const IDLE_BEFORE_DONE = 8; // รอบที่ว่างติดกันก่อนจะสรุปว่าหมดแล้ว
    let tries = 0;
    let done = 0;      // จำนวนคำเชิญที่กดยอมรับไปแล้ว
    let opened = 0;    // จำนวนแถวที่กดเปิด
    let idle = 0;      // รอบที่ไม่เจออะไรเลยติดต่อกัน
    let lastAction = 0;
    let lastAcceptAt = 0;
    let lastAcceptKey = '';
    // P5-invite-settle: พอบัตรปิด YouTube ลบ inviterChannelId ออกจาก URL — จำไว้ตั้งแต่ตอนเริ่มเฝ้า
    // (หรือจากลิงก์ /collaboration/<ผู้เชิญ> เดิม) ไม่งั้นเปิดลิงก์ซ้ำเพื่อรับคลิปถัดไปไม่ได้
    let meAtStart = (location.pathname.match(/\/channel\/(UC[\w-]{10,})/) || [])[1];
    let inviterAtStart = new URLSearchParams(location.search).get('inviterChannelId') || (location.pathname.match(/\/collaboration\/(UC[\w-]{10,})/) || [])[1];
    const syncIds = () => {
      const m = (location.pathname.match(/\/channel\/(UC[\w-]{10,})/) || [])[1];
      const inv = new URLSearchParams(location.search).get('inviterChannelId') || (location.pathname.match(/\/collaboration\/(UC[\w-]{10,})/) || [])[1];
      if (m && !meAtStart) meAtStart = m;
      if (inv && !inviterAtStart) inviterAtStart = inv;
    };
    // P5-invite-settle: บัตรคำเชิญและรายการขึ้นมาก่อนข้อมูลในนั้นจะโหลดเสร็จ กดทันทีที่เห็นแล้ว
    // YouTube ขึ้นข้อผิดพลาด — สิ่งเดียวกัน (บัตรที่ข้อความไม่เปลี่ยนแล้ว) ต้องเห็นติดกันหลายรอบก่อนค่อยกด/ปิด
    const SETTLE = 3;      // รอบ (วินาที) ที่แถวเดิมต้องนิ่งก่อนกดเปิด
    const SETTLE_CARD = 5; // รอบที่บัตร Accept ต้องนิ่ง (ข้อความไม่เปลี่ยน) ก่อนกด
    const SETTLE_DEAD = 8; // กล่องรายการที่ยังไม่มีแถวอาจแค่ยังโหลดอยู่ รอนานกว่าก่อนปิด
    // P5-invite-two-step: what this visit saw accepted; a reopened link that brings no request gives up sooner
    const visit = trackVisit(() => meAtStart, () => inviterAtStart);
    const GIVE_UP = visit.giveUpAfter();
    let seenKey = '';
    let seenFor = 0;
    // 180 วิ: ลิงก์คำเชิญมักเด้งผ่านหน้าเลือกบัญชี/ล็อกอินก่อน หน้าจริงจึงมาช้ากว่า 60 วิเดิม
    const stop = () => { clearInterval(timer); inviteWatching = false; };
    stopVisit = stop;
    const finish = () => {
      visit.flushPending();
      stop();
      say(`finished — accepted ${done}`);
      // YouTube เสนอคำเชิญให้ทีละคลิปต่อการเปิดหน้าหนึ่งครั้ง พอยอมรับไปแล้วกล่องรายการ
      // จะค้างที่ "Oops, something went wrong" และโหลดหน้าเดิมซ้ำก็ไม่มีคำเชิญถัดไปขึ้นมา
      // ต้องกลับไปที่ลิงก์คำเชิญเดิมเท่านั้น — ประกอบขึ้นใหม่ได้จาก id ช่องเราใน path
      // กับ inviterChannelId ใน query ของหน้าที่ YouTube เด้งมา
      if (done && nextInviteRound()) return;
      if (done) inviteNote(done > 1
        ? L(`ยอมรับคำเชิญให้แล้ว ${done} คลิป`, `Accepted ${done} collaboration requests`)
        : L('ยอมรับคำเชิญเรียบร้อย', 'Invitation accepted'));
      setValue(ACCEPT_ROUND_KEY, null);
      env.onVisitEnd?.();
    };
    // คืน true ถ้าสั่งไปรอบถัดไปแล้ว
    function nextInviteRound() {
      const me = (location.pathname.match(/\/channel\/(UC[\w-]{10,})/) || [])[1] || meAtStart;
      const inviter = new URLSearchParams(location.search).get('inviterChannelId') || inviterAtStart;
      if (!me || !inviter) return false;
      const prev = getValue<AcceptRound | null>(ACCEPT_ROUND_KEY, null);
      const n = (sameRound(prev, me, inviter) ? prev!.n : 0) + 1;
      // an accept round that invited more videos than that needs a visit for each
      const q = getValue<AcceptQueue | null>(INVITE_QUEUE_KEY, null);
      const videos = q?.active ? q.items.find((i) => i.channel === me && (i.inviter ?? q.from) === inviter)?.videoIds.length ?? 0 : 0;
      if (n > Math.max(ACCEPT_ROUNDS, videos + 5)) { setValue(ACCEPT_ROUND_KEY, null); say('reached the round limit — stopping'); return false; }
      setValue(ACCEPT_ROUND_KEY, { n, at: Date.now(), me, inviter });
      say(`accepted ${done}; reopening the invite link for the next request (round ${n})`);
      go(`${location.origin}/channel/${me}/collaboration/${inviter}`);
      return true;
    }
    const timer = steady(() => {
      if (stopped()) return stop();
      syncIds();
      if (++tries > GIVE_UP) {
        visit.gaveUp(done);
        stop();
        if (done) inviteNote(L(`ยอมรับไปแล้ว ${done} คลิป แต่ยังมีค้างอยู่ — ช่วยเช็กในหน้าอีกที`, `Accepted ${done}, but some may remain — please check the page`), false);
        // เงียบไป 3 นาทีโดยไม่มีอะไรเกิดขึ้น = หน้านี้ไม่มีคำเชิญให้ยอมรับ (เช่นยอมรับไปแล้ว
        // หรือเข้าผิดบัญชี) บอกไว้ใน console จะได้ไม่ต้องเดาว่าสคริปต์ทำงานไหม
        else say(`gave up — no collaboration request appeared in ${GIVE_UP}s (already accepted, or signed in as the wrong channel?)`);
        env.onVisitEnd?.();
        return;
      }
      const empty = emptyList();
      const dead = empty ? null : deadList();
      const b = acceptBtn();
      const row = b ? null : requestRow();
      // ข้อความในบัตรรวมอยู่ในคีย์ด้วย: ข้อมูลที่ยังทยอยโหลดเข้ามาจะเริ่มนับใหม่ทุกครั้ง
      const key = empty ? 'empty' : dead ? 'dead' : b ? 'accept:' + normText((b.closest(SEL.inviteContainer) || document.body).textContent) : row ? 'row:' + rowTitle(row) : '';
      if (key !== seenKey) { seenKey = key; seenFor = 0; }
      seenFor++;
      const vNow = new URLSearchParams(location.search).get('v') || '';
      visit.poll(vNow, !!b, !!row, !!dead);
      if (Date.now() - lastAction < 2500) return; // ให้หน้าต่างเปิด/ปิดให้เสร็จก่อนค่อยทำต่อ

      // 0a) กล่องรายการแจ้งชัดว่า "No new requests yet" → ไม่มีคำเชิญเหลือแล้ว ปิดและจบได้เลย
      if (empty && !b) {
        if (seenFor < SETTLE) return;
        const x = [...empty.querySelectorAll<HTMLElement>(CLOSE_BTN)].find(visible);
        if (x) (x.querySelector('button') || x).click();
        if (done) return finish();
        visit.markCleared();
        stop();
        say('no new collaboration requests — finished');
        env.onVisitEnd?.();
        return;
      }

      // 0b) ปิดกล่องรายการที่ค้าง/ว่างเปล่าก่อน ไม่งั้นมันจะบังบัตรคำเชิญที่อยู่ข้างหลัง
      if (dead) {
        // Explicit "Oops, something went wrong." is already failed (settle 3 s); a blank frame may still be loading rows (8 s).
        if (seenFor < (dead.explicit ? SETTLE : SETTLE_DEAD)) return;
        const x = [...dead.host.querySelectorAll<HTMLElement>(CLOSE_BTN)].find(visible);
        if (x) {
          lastAction = Date.now();
          seenFor = 0;
          say('closing the errored "Collaboration requests" box covering the invite');
          (x.querySelector('button') || x).click();
        }
        return;
      }

      // 1) หน้าต่างยอมรับเปิดอยู่ → กด Accept
      if (b) {
        if (seenFor < SETTLE_CARD) return;
        if (key === lastAcceptKey && Date.now() - lastAcceptAt < ACCEPT_RETRY_MS) return;
        if (done >= MAX) return finish();
        done++;
        idle = 0;
        lastAction = Date.now();
        lastAcceptAt = lastAction;
        lastAcceptKey = key;
        seenFor = 0;
        say(`accepting request ${done}`, b);
        visit.clicked(vNow);
        // ytcp-button เป็นเปลือก — กดปุ่มจริงข้างในเหมือนที่ clickIn ทำ
        (b.querySelector('button') || b).click();
        return;
      }
      // 2) ยังอยู่ที่รายการ → กดรูปย่อของแถวแรกที่เหลือเพื่อเปิดหน้าต่างยอมรับ
      if (row) {
        if (seenFor < SETTLE) return;
        if (opened >= MAX) return finish();
        opened++;
        idle = 0;
        lastAction = Date.now();
        seenFor = 0;
        say(`opening request ${opened}: ${rowTitle(row)}`);
        (row.querySelector<HTMLElement>(SEL.inviteRowOpen) || row).click();
        return;
      }
      // 3) ไม่เหลือทั้งหน้าต่างยอมรับและรายการ — แต่ YouTube ใช้เวลาสลับคำเชิญถัดไปเข้ามา
      // (และกล่องรายการขึ้น "Oops, something went wrong" อยู่พักหนึ่ง) จึงรอให้ว่างติดกัน
      // หลายรอบก่อนค่อยสรุป ไม่งั้นจะเลิกตั้งแต่คำเชิญแรก
      if (done && ++idle >= IDLE_BEFORE_DONE) finish();
    }, 1000);
  }
  // Studio is a SPA: the invite link often passes through other pages first.
  function armSpaPoll() {
    // Studio เปลี่ยนหน้าแบบ SPA — ลิงก์คำเชิญมักเด้งผ่านหน้าอื่นก่อน ถ้าเฝ้าแค่ตอนโหลดครั้งแรกจะพลาด
    let inviteUrl = location.href;
    setInterval(() => {
      if (location.href === inviteUrl) return;
      inviteUrl = location.href;
      if (inviteUrlNow()) watchInvite();
    }, 1000);
  }
  // P5-invite-two-step: an invite link as the switch's destination goes to the channel's page
  // first; openAfterSwitch() opens the link once that page has loaded on the new channel.
  function switchThenOpen(sw: { switchToChannel(t: { handle?: string; name?: string }, next: string): void }, t: { handle?: string; name?: string }, next: string) {
    const m = next.match(COLLAB_LINK);
    if (!m) return sw.switchToChannel(t, next);
    const token = Math.random().toString(36).slice(2);
    try { env.session?.setItem(NEXT_TAB, token); } catch { /* storage refused: any tab of the channel may open it */ }
    setValue(INVITE_NEXT_KEY, { at: Date.now(), channel: m[1]!, link: next, token } satisfies InviteNext);
    sw.switchToChannel(t, `https://studio.youtube.com/channel/${m[1]!}`);
  }
  function openAfterSwitch() {
    if (location.hostname !== 'studio.youtube.com') return;
    const want = () => {
      const p = getValue<InviteNext | null>(INVITE_NEXT_KEY, null);
      return p && Date.now() - (p.at || 0) < SWITCH_TTL ? p : null;
    };
    const first = want();
    if (!first) return;
    // Only the tab that asked for the switch (several Studio tabs reload onto the new channel)...
    let mine = true;
    try { mine = !env.session || !first.token || env.session.getItem(NEXT_TAB) === first.token; } catch { /* as above */ }
    if (!mine) return;
    // ...and only after the switcher picked the channel: a switch that never landed leaves the
    // link pending, and a later switch by hand must not open it.
    const picked = getValue<{ at?: number } | null>(SWITCHED_KEY, null);
    if (!picked || (picked.at || 0) < first.at) return;
    const done = () => {
      setValue(INVITE_NEXT_KEY, null);
      try { env.session?.removeItem(NEXT_TAB); } catch { /* as above */ }
    };
    let calm = 0;
    let elsewhere = 0;
    let tries = 0;
    const timer = steady(() => {
      const p = want();
      if (!p || p.at !== first.at || ++tries > 60) return void clearInterval(timer);
      // on the channel, past the post-switch Oops (lib/channel-switch.ts recovers that), for 3 s
      const here = (location.pathname.match(/^\/channel\/(UC[\w-]{10,})/) || [])[1];
      const settled = !/[?&]sttick=/.test(location.search) && !oops();
      calm = here === p.channel && settled ? calm + 1 : 0;
      elsewhere = here && here !== p.channel && settled ? elsewhere + 1 : 0;
      if (elsewhere >= 3) {
        clearInterval(timer);
        done();
        return void console.info('[ytup] invite: the switch landed on another channel — not opening the invite link');
      }
      if (calm < 3) return;
      clearInterval(timer);
      done();
      console.info('[ytup] invite: on the channel now — opening the invite link');
      go(p.link);
    }, 1000);
  }
  return { inviteUrlNow, watchInvite, armSpaPoll, switchThenOpen, openAfterSwitch, halt };
}

// The storage keys these watchers read and write synchronously.
export const INVITE_KEYS = ['settings', SWITCH_KEY, SWITCHED_KEY, ACCEPT_ROUND_KEY, INVITE_NEXT_KEY, INVITE_ACCEPTED_KEY, INVITE_QUEUE_KEY, INVITE_STOP_KEY, INVITE_TRIED_KEY];

// The real page as an InviteEnv: the globals the userscript used, and a chrome.storage
// mirror in place of GM_getValue / GM_setValue.
export interface Timers {
  setInterval: (fn: () => void, ms: number) => number | ReturnType<typeof setInterval>;
  clearInterval: (id: number | ReturnType<typeof setInterval>) => void;
  setTimeout: (fn: () => void, ms: number) => unknown;
}
// Content scripts pass ctx.setInterval / ctx.setTimeout, which stop by themselves once the
// extension is reloaded; the default is the page's own timers.
const pageTimers: Timers = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(id),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
};

// The getter throws where storage is blocked; then any tab of the channel may open the link.
const tabSession = () => {
  try {
    return typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
};
export const browserEnv = (kv: SyncStore, timers: Timers = pageTimers, extraFlush?: () => Promise<void>): InviteEnv => ({
  document,
  location,
  getComputedStyle: (el) => getComputedStyle(el),
  setInterval: (fn, ms) => timers.setInterval(fn, ms),
  clearInterval: (id) => {
    clearSteady(id);
    timers.clearInterval(id);
  },
  steadyInterval: (fn, ms) => steadyInterval(timers.setInterval, fn, ms) as number,
  setTimeout: (fn, ms) => timers.setTimeout(fn, ms),
  session: tabSession(),
  console,
  getValue: (key, fallback) => kv.get(key, fallback),
  setValue: (key, value) => kv.set(key, value),
  flush: () => (extraFlush ? Promise.all([kv.flush(), extraFlush()]).then(() => {}) : kv.flush()),
});
