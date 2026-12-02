import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { VISIBILITIES, type Visibility } from '@/lib/constants';
import { L } from '@/lib/i18n';
import { visLabels } from '@/lib/presets';
import type { SettingsPatch } from '@/lib/settings';
import { singleCfg, templateOf, TEMPLATE_LABEL_MAX, TITLE_END_MAX, type SingleTemplate } from '@/lib/single-track';
import { useAsk } from '../ask';
import { AreaField, Hint, IconButton, Kv, NumberField, Section, TextField } from '../fields';
import { Icon } from '../Icon';
import { usePanel } from '../panel';
import { saveFailed } from '../save-failed';

const splitTags = (v: string) => v.split(',').map((t) => t.trim()).filter(Boolean);

// Settings → Single track (lib/single-track.ts): when a video counts as one song, and what it
// uploads with instead of a preset. The template picked here is the default one and the one
// being edited; a queue card can pick another for its video.
export function SingleTrackSection() {
  const { data, write } = usePanel();
  const ask = useAsk();
  if (!data) return null;
  const sc = singleCfg(data.settings);
  const set = (patch: SettingsPatch) => void write.settings(patch).catch(saveFailed);
  const tpl = templateOf(sc, sc.templateId);
  const vis = visLabels();

  const editTemplate = (change: Partial<SingleTemplate>) =>
    set({ singleTemplates: sc.templates.map((t) => (t.id === tpl.id ? { ...t, ...change } : t)) });
  const addTemplate = () => {
    const t: SingleTemplate = { id: crypto.randomUUID(), label: L('เทมเพลตใหม่', 'New template'), description: '{name}' };
    set({ singleTemplates: [...sc.templates, t], singleTemplateId: t.id });
  };
  const deleteTemplate = async () => {
    const go = await ask({
      title: L(`ลบเทมเพลต "${tpl.label}"?`, `Delete template "${tpl.label}"?`),
      body: L('คลิปในคิวที่ใช้เทมเพลตนี้จะเปลี่ยนไปใช้เทมเพลตหลัก', 'Queued videos using this template will use the default template'),
      ok: L('ลบ', 'Delete'), danger: true, icon: 'clear',
    });
    if (!go) return;
    const rest = sc.templates.filter((t) => t.id !== tpl.id);
    set({ singleTemplates: rest, singleTemplateId: rest[0]!.id });
  };

  return (
    <Section title={L('ซิงเกิล (คลิปละเพลง)', 'Single track (one song per video)')} icon="music">
      <label className="flex cursor-pointer items-start gap-3 py-2">
        <Switch aria-label={L('คลิปสั้นเป็นซิงเกิล', 'Short videos are single tracks')} checked={sc.auto} onCheckedChange={(v) => set({ singleAuto: v })} className="mt-0.5" />
        <span className="min-w-0">
          <b className="block text-[13px] font-medium">{L('คลิปสั้นเป็นซิงเกิล', 'Short videos are single tracks')}</b>
          <small className="block text-xs text-fg3">
            {L('ไม่ใช้พรีเซ็ต: ชื่อคลิปมาจากชื่อไฟล์ (ตัวพิมพ์แบบ Title Case) ต่อด้วยท้ายชื่อด้านล่าง คำอธิบายจากเทมเพลตด้านล่าง ไม่ใช้ .txt จึงไม่ตรวจ tracklist และ Chapters — ทั้งในคิวและหน้าต่างอัปโหลดทีละไฟล์ของ YouTube เปลี่ยนได้ในการ์ดแต่ละคลิป', 'No preset: the title is the file name in Title Case plus the ending below, the description comes from the template below, and no .txt is used, so no tracklist or chapter checks — in the queue and in YouTube\'s single-file dialog. Each queue card can switch it.')}
          </small>
        </span>
      </label>
      <Kv title={L('ท้ายชื่อคลิป', 'Title ending')} note={L('ต่อท้ายชื่อเพลงในชื่อคลิป · เว้นว่าง = ไม่ใส่', 'Added after the song name in the title · blank = none')}>
        <TextField className="w-40" aria-label={L('ท้ายชื่อคลิป', 'Title ending')} maxLength={TITLE_END_MAX}
          value={sc.titleEnd} onValue={(v) => set({ singleTitleEnd: v })} />
      </Kv>
      <Kv title={L('สั้นกว่า (นาที)', 'Shorter than (minutes)')} note={L('คลิปที่สั้นกว่านี้เป็นซิงเกิลเอง', 'Videos shorter than this are single tracks')}>
        <NumberField aria-label={L('สั้นกว่า (นาที)', 'Shorter than (minutes)')} min={1} max={600} value={String(sc.maxMin)} onValue={(v) => set({ singleMaxMin: Number(v) })} />
      </Kv>
      <Kv title={L('การเปิดเผย', 'Visibility')}>
        <Select value={sc.visibility} onValueChange={(v) => set({ singleVisibility: v as Visibility })}>
          <SelectTrigger aria-label={L('การเปิดเผยของซิงเกิล', 'Single track visibility')}><SelectValue /></SelectTrigger>
          <SelectContent>{VISIBILITIES.map((v) => <SelectItem key={v} value={v}>{vis[v]}</SelectItem>)}</SelectContent>
        </Select>
      </Kv>
      <div className="py-2">
        <b className="mb-1 block text-[13px] font-medium">{L('แท็ก', 'Tags')}</b>
        <TextField aria-label={L('แท็กของซิงเกิล', 'Single track tags')} placeholder={L('คั่นด้วยเครื่องหมายจุลภาค ,', 'Separate with commas ,')}
          value={sc.tags.join(', ')} onValue={(v) => set({ singleTags: splitTags(v) })} />
      </div>
      <div className="py-2">
        <b className="mb-1 block text-[13px] font-medium">{L('เทมเพลตคำอธิบาย', 'Description template')}</b>
        <div className="flex items-center gap-1.5">
          <Select value={tpl.id} onValueChange={(v) => set({ singleTemplateId: v })}>
            <SelectTrigger aria-label={L('เทมเพลตหลัก', 'Default template')} className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
            <SelectContent>{sc.templates.map((t, i) => <SelectItem key={t.id} value={t.id}>{`${i + 1}. ${t.label || L('ไม่มีชื่อ', 'Untitled')}`}</SelectItem>)}</SelectContent>
          </Select>
          <Button size="sm" onClick={addTemplate}><Icon name="plus" size={14} />{L('เทมเพลตใหม่', 'New template')}</Button>
          <IconButton icon="clear" title={L('ลบเทมเพลต', 'Delete template')} className="border border-line hover:text-err"
            disabled={sc.templates.length < 2} onClick={() => void deleteTemplate()} />
        </div>
        <TextField className="mt-2" aria-label={L('ชื่อเทมเพลต', 'Template name')} maxLength={TEMPLATE_LABEL_MAX}
          value={tpl.label} onValue={(v) => editTemplate({ label: v })} />
        <AreaField className="mt-2" aria-label={L('ข้อความเทมเพลต', 'Template text')} value={tpl.description} onValue={(v) => editTemplate({ description: v })} />
        <Hint icon="info" className="mt-1.5">
          {L('{name} = ชื่อเพลง (ชื่อคลิปที่ไม่มีท้ายชื่อ) · {bpm} {producer} {year} {date} {filename} ใช้ได้ · [[ ... ]] = ส่วนที่หายไปถ้าตัวแปรข้างในว่าง', '{name} = the song name (the title without its ending) · {bpm} {producer} {year} {date} {filename} work too · [[ ... ]] = a part dropped when a variable inside is empty')}
        </Hint>
      </div>
    </Section>
  );
}
