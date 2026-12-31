import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { fmt } from '@/lib/claims/core';
import type { ClaimsState } from '@/lib/claims/types';
import { parseHandles } from '@/lib/collab';
import { COLLAB_MAX, hasHandle, mergeHandles, typedHandles, withoutHandle } from '@/lib/collab-channels';
import { L, locale } from '@/lib/i18n';
import { lookupHandle, withChannel } from '@/lib/panel/channels';
import { claimsWrite, type ClaimsData } from '@/lib/panel/claims-data';
import { collabShown, collabWhere, type CollabPick } from '@/lib/panel/claims-runs';
import { inviteWaits, waitingByHandle } from '@/lib/panel/collab-pending';
import { TextField } from '../../fields';
import { usePanel } from '../../panel';
import { notConnected, saveFailed } from '../../save-failed';
import { ChannelChips } from './ChannelChips';
import { SubView } from './SubView';
import { useDropFinished } from './use-drop-finished';
import { VideoList, VideoRow, type RowNote } from './VideoList';
import { tick } from './video-picks';

// showCollab() (5486–5546), in three steps: the channels to invite, one card per video (D23) with
// search and pick chips, then the invite links to send; Reload list and "Invite (N videos)" below.
// The ticks are the view's own; the bound tab starts the run from its stored scan.
// The view's work in the order it is done: who to invite, which videos, then the link to send.
function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className="flex items-center gap-1.5 text-[13px] font-semibold">
        <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full border border-tint/15 text-xs font-medium text-fg2 tabular-nums">{n}</span>
        {title}
      </h4>
      {children}
    </section>
  );
}

// `busy`: a scan or run is on (here, or another tab's run): no run starts from this list until it ends.
// `idle`: the bound tab itself is free: a rescan takes no lock (D26), so only that gates it.
export function CollabView({ data, state, busy, idle }: { data: ClaimsData; state: ClaimsState; busy: boolean; idle: boolean }) {
  const { send, write, data: panel } = usePanel();
  const scan = data.collabScan!; // the route opens this view only with a scan
  const [handles, setHandles] = useState(() => mergeHandles(parseHandles(data.collabHandles))); // picked for the next invite
  const [draft, setDraft] = useState(''); // typed, not a chip yet
  const [added, setAdded] = useState<string[]>([]);
  const [gone, setGone] = useState<string[]>([]);
  const [q, setQ] = useState('');
  // Videos picked from Studio's Content bar come pre-ticked in scan.picked (skipping any already finished since).
  const initialPicked = () => {
    const at = Date.parse(scan.date) || 0;
    return new Set((scan.picked ?? []).filter((id) => {
      const r = data.collabResults[id];
      return !(r?.state === 'done' && (Date.parse(r.date) || 0) >= at);
    }));
  };
  const [picked, setPicked] = useState<Set<string>>(initialPicked);
  // A newer scan can land under the open view (Reload list or a fresh Studio selection): the ticks start again.
  const [of, setOf] = useState(scan.date);
  if (of !== scan.date) {
    setOf(scan.date);
    setPicked(initialPicked());
  }
  useDropFinished(data.collabResults, 'done', picked, setPicked);
  // Saved channels are shared by every channel, so the open one can be among them: never offered,
  // and never invited to its own video. What was just added or forgotten shows before storage answers.
  const self = panel?.channels.find((c) => c.id === data.ch)?.handle ?? '';
  const chips = withoutHandle(mergeHandles(data.collabChannels, added, handles), self).filter((h) => !hasHandle(gone, h));
  const chosen = chips.filter((h) => hasHandle(handles, h));
  const savePicked = (list: string[]) => {
    setHandles(list);
    void claimsWrite({ op: 'set', key: 'collabHandles', value: list.join(', ') }).catch(saveFailed);
  };
  const tooMany = () => toast(L(`เชิญได้สูงสุด ${COLLAB_MAX} ช่องต่อรอบ`, `At most ${COLLAB_MAX} channels per run`));
  // Saves what is typed as chips and picks them; null: something in it is not a handle (it stays in the box).
  const add = (text: string): string[] | null => {
    const { handles: typed, bad } = typedHandles(text);
    if (bad.length) {
      setDraft(text.replace(/[,\n]+/g, ' '));
      toast(L(`ไม่ใช่ @handle: ${bad.map((b) => b.slice(1)).join(', ')}`, `Not an @handle: ${bad.map((b) => b.slice(1)).join(', ')}`));
      return null;
    }
    setDraft('');
    const names = withoutHandle(typed, self);
    if (names.length < typed.length) toast(L(`${self} คือช่องนี้เอง`, `${self} is this channel`));
    if (!names.length) return chosen;
    const fresh = names.filter((h) => hasHandle(gone, h) || !hasHandle(data.collabChannels, h));
    setAdded((v) => mergeHandles(v, fresh));
    setGone((v) => v.filter((h) => !hasHandle(names, h)));
    if (fresh.length) void claimsWrite({ op: 'list', key: 'collabChannels', add: fresh }).catch(saveFailed);
    const all = mergeHandles(chosen, names);
    if (all.length > COLLAB_MAX) tooMany();
    const next = all.slice(0, COLLAB_MAX);
    savePicked(next);
    return next;
  };
  const toggle = (h: string) => {
    if (hasHandle(chosen, h)) return savePicked(withoutHandle(chosen, h));
    if (chosen.length >= COLLAB_MAX) return void tooMany();
    savePicked([...chosen, h]);
  };
  const forget = (h: string) => {
    setGone((v) => mergeHandles(v, [h]));
    setAdded((v) => withoutHandle(v, h));
    void claimsWrite({ op: 'list', key: 'collabChannels', del: data.collabChannels.filter((x) => hasHandle([h], x)).concat(h) }).catch(saveFailed);
    if (hasHandle(handles, h)) savePicked(withoutHandle(chosen, h));
  };
  const chip = (kind: CollabPick, label: string) => (
    <Button size="sm" className="h-auto min-h-8 py-1 whitespace-normal" onClick={() => {
      const d = collabWhere(kind, scan.rows, data.collabResults, q);
      setPicked((p) => { const n = new Set(p); d.add.forEach((x) => n.add(x)); d.del.forEach((x) => n.delete(x)); return n; });
    }}>{label}</Button>
  );
  // The way back after accepting needs this channel's @handle (the switcher picks by it), and Studio
  // does not always show one. Looked up while the invites run; the round reads it when it starts.
  const learnHandle = async () => {
    const handle = await lookupHandle(data.ch);
    if (handle) await write.channels((l) => withChannel(l, data.ch).map((c) => (c.id === data.ch ? { ...c, handle } : c))).catch(saveFailed);
  };
  const go = () => {
    // a handle typed but not entered counts too
    const list = draft.trim() ? add(draft) : chosen;
    if (!list) return;
    if (!list.length) return void toast(L('ใส่ @handle ของช่องที่จะเชิญก่อน', 'Enter the @handle of the channel to invite first'));
    const ids = scan.rows.filter((r) => picked.has(r.videoId)).map((r) => r.videoId);
    if (!ids.length || busy) return;
    if (!self) void learnHandle();
    void send('claims:collab', { videoIds: ids, handles: list }).catch(notConnected);
  };
  const copy = async (hd: string, link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      toast(L(`คัดลอกลิงก์ของ ${hd} แล้ว`, `Copied ${hd}'s link`));
    } catch (e) {
      console.error('[ytup] copy invite link', e);
      toast(L('คัดลอกไม่สำเร็จ', "Couldn't copy"));
    }
  };
  const shown = collabShown(scan.rows, q);
  const links = Object.entries(data.collabLinks);
  const waiting = waitingByHandle(data.ch, data.collabResults, data.collabLinks, data.inviteAccepted);
  // by lowercase handle, on the first link row of that handle only (two runs may have spelled it differently)
  const waitingOn = (hd: string, i: number) =>
    links.findIndex(([h]) => h.toLowerCase() === hd.toLowerCase()) === i ? waiting[hd.toLowerCase()] ?? 0 : 0;
  const accept = (hd: string) => void send('claims:acceptInvites', hd).catch(notConnected);
  const invite = L('ช่องที่จะเชิญ', 'Channels to invite');
  const search = L('ค้นหาชื่อคลิป…', 'Search video titles…');
  return (
    <SubView
      title={L(`Collab — ${state.channelName}`, `Collab — ${state.channelName}`)}
      sub={L(`เชิญช่องอื่นเป็นผู้ร่วมสร้าง · ${scan.total} คลิป · อ่านเมื่อ ${new Date(scan.date).toLocaleString(locale())}`, `Invite other channels as collaborators · ${scan.total} videos · read ${new Date(scan.date).toLocaleString(locale())}`)}
      footer={<>
        <Button size="sm" disabled={!idle} onClick={() => void send('claims:scan', 'collab').catch(notConnected)}>{L('↻ อ่านรายการใหม่', '↻ Reload list')}</Button>
        <span className="flex-1" />
        <Button variant="go" size="sm" disabled={!picked.size || busy} onClick={go}>{L(`🤝 เชิญ (${picked.size} คลิป)`, `🤝 Invite (${picked.size} videos)`)}</Button>
      </>}
    >
      <Step n={1} title={invite}>
        <div className="text-xs text-fg3">{L(`แตะเพื่อเลือก · เลือกแล้ว ${chosen.length} จากสูงสุด ${COLLAB_MAX} ช่อง`, `Tap to include · ${chosen.length} of ${COLLAB_MAX} picked`)}</div>
        <ChannelChips channels={chips} picked={new Set(chosen.map((h) => h.toLowerCase()))} text={draft} label={invite}
          onText={setDraft} onAdd={add} onToggle={toggle} onForget={forget} />
      </Step>
      <Step n={2} title={L(`เลือกคลิป (${picked.size})`, `Pick videos (${picked.size})`)}>
        <div className="flex flex-wrap items-center gap-1.5">
          <TextField className="min-w-40 flex-1" value={q} onValue={setQ} placeholder={search} aria-label={search} />
          {chip('shown', L('ทั้งหมดที่แสดง', 'All shown'))}
          {chip('public', L('เฉพาะสาธารณะ', 'Public only'))}
          {chip('never', L('ยังไม่เคยเชิญ', 'Not invited yet'))}
          {chip('failed', L('เฉพาะที่ไม่สำเร็จ', 'Failed only'))}
          {chip('none', L('ไม่เลือก', 'None'))}
        </div>
        {scan.rows.length ? (
          <VideoList key={scan.date} total={scan.rows.length} count={shown.length} picked={picked.size} query={q}>
            {(compact) => shown.map((r) => {
              const res = data.collabResults[r.videoId];
              const done = res?.state === 'done';
              const waits = inviteWaits(data.ch, r.videoId, res, data.collabLinks, data.inviteAccepted);
              const notes: RowNote[] = [
                ...(res ? [{ text: (done ? '✅ ' : '❌ ') + res.msg, tone: done ? 'text-ok' : 'text-err', icon: done ? '✅' : '❌', keep: !done }] : []),
                ...waits.map((w) => ({
                  text: w.accepted ? L(`🤝 ${w.handle} ยอมรับแล้ว`, `🤝 ${w.handle} accepted`) : L(`⏳ รอ ${w.handle} กดยอมรับ`, `⏳ Waiting for ${w.handle} to accept`),
                  tone: w.accepted ? 'text-ok' : 'text-warn',
                  icon: w.accepted ? '🤝' : '⏳',
                })),
              ];
              return (
                <VideoRow key={r.videoId} compact={compact} title={r.video} url={`https://studio.youtube.com/video/${r.videoId}/edit`} meta={`${r.privacy} · ${fmt(r.length)}`}
                  notes={notes}
                  checked={picked.has(r.videoId)} onCheck={(on) => setPicked(tick(r.videoId, on))} />
              );
            })}
          </VideoList>
        ) : <div className="text-[13px] text-ok">{L('ช่องนี้ยังไม่มีคลิป', 'This channel has no videos yet')}</div>}
      </Step>
      <Step n={3} title={L('ส่งลิงก์คำเชิญให้อีกฝ่าย', 'Send the invite link')}>
        {panel?.settings.autoAcceptInvite !== false && <div className="text-xs text-fg3">{L('ช่องของคุณเอง: ระบบสลับไปกดยอมรับให้ทีละช่องหลังเชิญเสร็จ แล้วกลับมาที่ช่องนี้', 'Your own channels: accepted for you one by one after inviting, then back to this channel')}</div>}
        <div className="text-xs break-words text-fg3">{L('YouTube ไม่ส่งคำเชิญให้เอง หลังเชิญเสร็จต้องส่งลิงก์คำเชิญให้อีกฝ่ายเปิดแล้วกดยอมรับ (ช่องละลิงก์เดียว ใช้ได้กับทุกคลิป)', "YouTube doesn't send the invite itself: after inviting, send the invite link to the other channel to open and accept (one link per channel, covers every video)")}</div>
        {links.length > 0 ? (
          <div className="rounded-[12px] bg-tint/5 p-2.5 text-[13px]">
            <b className="font-medium">{L('ลิงก์คำเชิญ (ส่งให้อีกฝ่าย)', 'Invite links (send to the other channel)')}</b>
            {links.map(([hd, link], i) => (
              <div key={hd} className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate">{`${hd}: ${link}`}</span>
                <Button size="sm" onClick={() => void copy(hd, link)}>{L('คัดลอก', 'Copy')}</Button>
                {waitingOn(hd, i) ? (
                  <div className="flex w-full items-center gap-1.5 text-xs">
                    <span className="flex-1 text-fg3">{L(`⏳ รอ ${hd} กดยอมรับ ${waitingOn(hd, i)} คลิป`, `⏳ ${waitingOn(hd, i)} video(s) waiting for ${hd} to accept`)}</span>
                    <Button size="sm" disabled={busy} onClick={() => accept(hd)}>{L('ไปกดยอมรับ', 'Accept now')}</Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : <div className="text-xs text-fg3">{L('ลิงก์จะขึ้นตรงนี้หลังกดเชิญ', 'The links show here after you invite')}</div>}
      </Step>
    </SubView>
  );
}
