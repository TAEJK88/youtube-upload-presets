import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { TITLE_MAX } from '@/lib/constants';
import { L } from '@/lib/i18n';
import type { RunItem } from '@/lib/claims/types';
import { claimsWrite, type ClaimsData } from '@/lib/panel/claims-data';
import { downloadCsv } from '@/lib/panel/download';
import { fmtWhen } from '@/lib/panel/format';
import { patternProblems, proposeTitles, type RenameEnv, type RenameRow, type RenameSet } from '@/lib/rename-titles';
import { useAsk } from '../../ask';
import { IconButton } from '../../fields';
import { usePanel } from '../../panel';
import { notConnected } from '../../save-failed';
import { SubView } from './SubView';
import { VideoList, VideoRow, type RowNote } from './VideoList';
import { tick } from './video-picks';

// Rename: new titles for the channel's uploads, from the person's own patterns (one per line;
// `{a|b}` draws one option per video). The bound Studio tab reads the channel (rename:list); this
// view draws the titles (lib/rename-titles.ts, fixed per video until the patterns change or the
// video is drawn again), and a title can be typed by hand. Nothing is ticked when the list comes;
// Rename asks first, then the tab renames each ticked video on its edit page, one at a time
// (rename:apply, followed through renameRun). Every rename is recorded (renameHistory), so
// Restore can put the old titles back, and the record downloads as CSV.
const SEC_PER_VIDEO = 20; // a video's page, the typing, Save and the check, as Reschedule takes it
const PAGE = 200;
const okTitle = (t: string) => !!t.trim() && t.length <= TITLE_MAX && !/[<>{}]/.test(t);
const est = (n: number) => {
  const min = Math.ceil((n * SEC_PER_VIDEO) / 60);
  return min < 60 ? L(`ประมาณ ${min} นาที`, `about ${min} min`) : L(`ประมาณ ${(min / 60).toFixed(1)} ชั่วโมง`, `about ${(min / 60).toFixed(1)} h`);
};
const runNote = (it: RunItem, active: boolean): RowNote | null => {
  if (it.state === 'renamed') return { text: L('✅ เปลี่ยนแล้ว', '✅ Renamed'), detail: it.msg || undefined, tone: 'text-ok', icon: '✅' };
  if (it.state === 'skipped') return { text: L(`⏭ ข้าม: ${it.msg}`, `⏭ Skipped: ${it.msg}`), icon: '⏭', keep: true };
  if (it.state === 'failed') return { text: `❌ ${it.msg}`, tone: 'text-err', icon: '❌', keep: true };
  return active ? { text: L('⏳ รอ', '⏳ Waiting'), icon: '⏳' } : null;
};
const parseLines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);

export function RenameView({ channelName, data, busy, open }: { channelName: string; data: ClaimsData; busy: boolean; open: boolean }) {
  const { send } = usePanel();
  const ask = useAsk();
  const areaId = useId();
  const set: RenameSet = data.renameSet;
  const run = data.renameRun;
  const history = data.renameHistory;
  const [rows, setRows] = useState<RenameRow[] | null>(null);
  const [env, setEnv] = useState<RenameEnv>({ year: '', producer: '' });
  const [failed, setFailed] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [text, setText] = useState(set.lines.join('\n'));
  const [shown, setShown] = useState(PAGE);
  const [summary, setSummary] = useState('');
  const [sending, setSending] = useState(false);

  const load = async () => {
    try {
      const r = await send('rename:list', undefined);
      if ('error' in r) return void setFailed(r.error);
      setFailed('');
      setRows(r.rows);
      setEnv(r.env);
      setPicked(new Set()); // a new list: nothing ticked from the old one
    } catch (e) {
      notConnected(e);
    }
  };
  useEffect(() => { void load(); }, []);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) void load();
    wasOpen.current = open;
  }, [open]);
  // A run that ends changed the titles: read them again.
  const wasActive = useRef(!!run?.active);
  useEffect(() => {
    if (wasActive.current && !run?.active) void load();
    wasActive.current = !!run?.active;
  }, [run?.active]);
  // New patterns (here or from another panel): new titles, so the ticks go.
  const rev = useRef(set.rev);
  useEffect(() => {
    if (rev.current === set.rev) return;
    rev.current = set.rev;
    setPicked(new Set());
    if (document.activeElement?.id !== areaId) setText(set.lines.join('\n'));
  }, [set.rev]);

  const problems = useMemo(() => patternProblems(set.lines), [set.lines]);
  const proposals = useMemo(() => (rows ? proposeTitles(rows, set, env) : []), [rows, set, env]);
  const byId = new Map(proposals.map((p) => [p.videoId, p]));
  const to = (id: string) => edits[id] ?? byId.get(id)?.to ?? '';
  const why = (id: string): string => {
    const p = byId.get(id);
    if (!p) return L('ยังไม่มีแบบชื่อ', 'No title pattern yet');
    const t = to(id);
    if (id in edits) return !okTitle(t) ? L('ชื่อนี้ใช้ไม่ได้ (ว่าง ยาวเกิน 100 หรือมี < > { })', 'This title can\'t be used (empty, over 100, or has < > { })') : t === p.from ? L('ชื่อเหมือนเดิม', 'Title stays the same') : '';
    if (p.broken) return L('แบบชื่อพิมพ์ผิด', 'The pattern has a typo');
    if (p.same) return L('ชื่อเหมือนเดิม', 'Title stays the same');
    return '';
  };
  const locked = busy || !!run?.active || sending;
  const eligible = (id: string) => !why(id);
  const ticked = (rows ?? []).filter((r) => picked.has(r.videoId) && eligible(r.videoId));

  const savePatterns = () => {
    const lines = parseLines(text);
    if (JSON.stringify(lines) === JSON.stringify(set.lines)) return;
    void claimsWrite({ op: 'set', key: `renameSet:${data.ch}`, value: { lines, rev: set.rev + 1, rolls: {} } }).catch(notConnected);
  };
  const drawAgain = (id: string) => {
    setEdits(({ [id]: _, ...rest }) => rest);
    void claimsWrite({ op: 'set', key: `renameSet:${data.ch}`, value: { ...set, rolls: { ...set.rolls, [id]: (set.rolls[id] ?? 0) + 1 } } }).catch(notConnected);
  };
  const start = async (items: { videoId: string; from: string; to: string }[], restore: boolean) => {
    setSending(true);
    try {
      const r = await send('rename:apply', restore ? { items, restore } : { items });
      if ('error' in r) return void toast(r.error);
      setSummary(L(`เริ่มแล้ว: ${r.started} คลิป`, `Started: ${r.started} videos`));
      setPicked(new Set());
    } catch (e) {
      notConnected(e);
    } finally {
      setSending(false);
    }
  };
  const apply = async () => {
    if (!ticked.length || locked) return;
    const items = ticked.map((r) => ({ videoId: r.videoId, from: r.title, to: to(r.videoId) }));
    const n = items.length;
    const sure = (await ask({
      title: L(`เปลี่ยนชื่อ ${n} คลิป?`, `Rename ${n} videos?`),
      body: L(`Studio จะเปิดหน้าของแต่ละคลิปแล้วบันทึกชื่อใหม่ทีละคลิป (${est(n)}) ชื่อเดิมถูกเก็บไว้ให้คืนได้ กดหยุดได้ที่การ์ดสถานะด้านบน`,
        `Studio opens each video's page and saves its new title, one video at a time (${est(n)}). The old titles are kept so you can restore them. Stop is on the status card above.`),
      icon: 'note', danger: true, focus: 'cancel', ok: L('เปลี่ยนชื่อเลย', 'Rename now'),
    })) === true;
    if (sure) await start(items, false);
  };
  const recorded = Object.entries(history);
  const restore = async () => {
    if (locked) return;
    const now = new Map((rows ?? []).map((r) => [r.videoId, r.title]));
    const items = recorded.filter(([id, h]) => now.get(id) === h.to).map(([videoId, h]) => ({ videoId, from: h.to, to: h.from }));
    if (!items.length) return void toast(L('ไม่มีคลิปที่ยังใช้ชื่อที่เราตั้งให้', 'No video still has the title we gave it'));
    const n = items.length;
    const sure = (await ask({
      title: L(`คืนชื่อเดิมให้ ${n} คลิป?`, `Restore the old titles of ${n} videos?`),
      body: L('คลิปที่ชื่อถูกแก้หลังจากเราเปลี่ยนจะถูกข้าม', 'Videos whose title changed after we renamed them are skipped.'),
      icon: 'history', danger: true, focus: 'cancel', ok: L(`คืนชื่อ ${n} คลิป`, `Restore ${n} videos`),
    })) === true;
    if (sure) await start(items, true);
  };
  const csv = () => downloadCsv([[L('รหัสคลิป', 'Video id'), L('ชื่อเดิม', 'Old title'), L('ชื่อใหม่', 'New title'), L('เวลา', 'Time')],
    ...recorded.map(([id, h]) => [id, h.from, h.to, h.at])], `rename-history-${data.ch}.csv`);
  const clearHistory = async () => {
    const sure = (await ask({ title: L('ลบประวัติการเปลี่ยนชื่อ?', 'Clear the rename history?'), body: L('หลังจากลบ จะคืนชื่อเดิมไม่ได้อีก ดาวน์โหลด CSV เก็บไว้ก่อนได้', "Once it's cleared the old titles can't be restored. Download the CSV first to keep a copy."),
      icon: 'clear', danger: true, focus: 'cancel', ok: L('ลบประวัติ', 'Clear history') })) === true;
    if (sure) void claimsWrite({ op: 'set', key: `renameHistory:${data.ch}`, value: undefined }).catch(notConnected);
  };

  const count = (st: string) => run ? run.items.filter((i) => i.state === st).length : 0;
  const progress = run && run.items.length ? [L(`เปลี่ยนแล้ว ${count('renamed')}`, `Renamed ${count('renamed')}`), count('skipped') ? L(`ข้าม ${count('skipped')}`, `Skipped ${count('skipped')}`) : '',
    count('failed') ? L(`ไม่สำเร็จ ${count('failed')}`, `Failed ${count('failed')}`) : '',
    count('pending') ? (run.active ? L(`เหลือ ${count('pending')}`, `Left ${count('pending')}`) : L(`ยังไม่ได้ทำ ${count('pending')}`, `Not done ${count('pending')}`)) : ''].filter(Boolean).join(' · ') : '';
  const visible = (rows ?? []).slice(0, shown);
  return (
    <SubView
      title={L(`เปลี่ยนชื่อ — ${channelName}`, `Rename — ${channelName}`)}
      sub={L('ตั้งแบบชื่อเอง ระบบสุ่มให้คลิปละแบบ ตรวจทุกชื่อก่อนกดเปลี่ยน', 'Write your own title patterns; each video draws one. Check every title before you rename')}
      footer={<>
        <Button size="sm" disabled={locked} onClick={() => void load()}>{L('↻ อ่านรายการใหม่', '↻ Reload list')}</Button>
        <span className="flex-1" />
        <Button variant="go" size="sm" disabled={!ticked.length || locked} onClick={() => void apply()}>
          {L(`เปลี่ยนชื่อ ${ticked.length} คลิป`, `Rename ${ticked.length} videos`)}
        </Button>
      </>}
    >
      <div className="grid gap-1.5">
        <label htmlFor={areaId} className="text-xs text-fg2">{L('แบบชื่อ บรรทัดละแบบ', 'Title patterns, one per line')}</label>
        <Textarea id={areaId} value={text} disabled={locked} onChange={(e) => setText(e.target.value)} onBlur={savePatterns}
          placeholder={'{title} | {Chill|Smooth|Dark} R&B Playlist {year}'} />
        <div className="text-xs text-fg3">{L('{a|b|c} สุ่มหนึ่งคำต่อคลิป · ตัวแปร {title} {artists} {track1} {trackcount} {year} {producer} · [[ ]] หายไปเมื่อตัวแปรข้างในว่าง · ใส่บรรทัดซ้ำ = สุ่มได้บ่อยขึ้น',
          '{a|b|c} draws one per video · variables {title} {artists} {track1} {trackcount} {year} {producer} · [[ ]] drops out when a variable in it is empty · a line written twice is drawn twice as often')}</div>
        {problems.map((p) => <div key={p} role="alert" className="text-xs text-err">{p}</div>)}
      </div>
      {failed && <div className="flex flex-wrap items-center gap-2"><div role="alert" className="text-[13px] text-err">{failed}</div><Button size="sm" onClick={() => void load()}>{L('ลองใหม่', 'Retry')}</Button></div>}
      {summary && <div role="status" className="text-[13px]">{summary}</div>}
      {progress && <div className="text-[13px]">{progress}</div>}
      {rows && (rows.length ? <>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" disabled={locked} onClick={() => setPicked(new Set(rows.filter((r) => eligible(r.videoId)).map((r) => r.videoId)))}>{L('เลือกทั้งหมด', 'Select all')}</Button>
          <Button size="sm" onClick={() => setPicked(new Set())}>{L('ล้าง', 'Clear')}</Button>
          {ticked.length ? <span className="text-xs text-fg2">{est(ticked.length)}</span> : null}
        </div>
        <VideoList total={rows.length} count={visible.length} picked={ticked.length}>
          {(compact) => visible.map((r) => {
            const it = run?.items.find((i) => i.videoId === r.videoId);
            const n = it && runNote(it, !!run?.active);
            const p = byId.get(r.videoId);
            const reason = why(r.videoId);
            const notes: RowNote[] = [n, reason && { text: reason, icon: '⚠️', keep: true }, p?.dup && !(r.videoId in edits) && { text: L('ซ้ำกับชื่ออื่น', 'Same as another title'), icon: '⚠️', tone: 'text-err' }]
              .filter((x): x is RowNote => !!x);
            const field = (
              <div className="flex items-center gap-1">
                <Input aria-label={L(`ชื่อใหม่: ${r.title}`, `New title: ${r.title}`)} value={to(r.videoId)} disabled={locked} maxLength={TITLE_MAX}
                  onChange={(e) => setEdits((x) => ({ ...x, [r.videoId]: e.target.value }))} />
                {r.videoId in edits && <span className="shrink-0 text-xs text-fg3">{L('แก้เอง', 'edited')}</span>}
              </div>
            );
            return (
              <VideoRow key={r.videoId} compact={compact} title={r.title || r.videoId} url={`https://studio.youtube.com/video/${r.videoId}/edit`}
                meta={`${L(`${r.views} วิว`, `${r.views} views`)}${r.at ? ` · ${fmtWhen(r.at)}` : ''}`} notes={notes}
                checked={picked.has(r.videoId) && !reason} box={{ disabled: !!reason || locked }} onCheck={(on) => setPicked(tick(r.videoId, on))}
                action={<IconButton icon="refresh" title={L(`สุ่มใหม่: ${r.title}`, `Draw again: ${r.title}`)} disabled={locked || !p} onClick={() => drawAgain(r.videoId)} />}
                sub={compact ? field : undefined}>
                {field}
              </VideoRow>
            );
          })}
        </VideoList>
        {rows.length > shown && <Button size="sm" onClick={() => setShown((s) => s + PAGE)}>{L(`แสดงอีก ${PAGE}`, `Show ${PAGE} more`)}</Button>}
      </> : <div className="text-[13px] text-fg3">{L('ช่องนี้ไม่มีคลิป', 'No videos on this channel')}</div>)}
      <div className="grid gap-1.5 rounded-[12px] border border-line p-3">
        <div className="text-xs text-fg2">{L(`บันทึกการเปลี่ยนชื่อไว้ ${recorded.length} คลิป`, `${recorded.length} renamed videos recorded`)}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" disabled={!recorded.length || !rows || locked} onClick={() => void restore()}>{L('คืนชื่อเดิม', 'Restore old titles')}</Button>
          <Button size="sm" disabled={!recorded.length} onClick={csv}>⬇ CSV</Button>
          <Button size="sm" variant="ghost" disabled={!recorded.length || locked} onClick={() => void clearHistory()}>{L('ลบประวัติ', 'Clear history')}</Button>
        </div>
      </div>
    </SubView>
  );
}
