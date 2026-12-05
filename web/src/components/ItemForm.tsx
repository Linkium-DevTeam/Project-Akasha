import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ImagePlus, Loader2, Sparkles, Wand2, X } from 'lucide-react';
import { api } from '../api';
import { attachFormValidationSync } from '../lib/platform';
import type { Item, ItemCondition, ItemStatus, ItemType } from '../types';
import { CONDITION_LABEL, STATUS_LABEL, TYPE_LABEL } from '../types';
import { Modal, Field, inputCls, selectCls, useToast } from './ui';

const FIELD_LABELS: Record<string, string> = {
  name: '名称', series: '系列 / 作品', character: '角色', type: '类型', tags: '标签', notes: '备注',
};

export interface ItemFormInitial {
  id?: number;
  name?: string; series?: string; character?: string; type?: ItemType; status?: ItemStatus;
  condition?: ItemCondition; price?: number | string | null; currency?: string; purchasedAt?: string;
  notes?: string; barcode?: string; tags?: string[] | string; boxId?: number | null;
  images?: Item['images'];
}

export default function ItemForm({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: ItemFormInitial }) {
  const editing = !!initial?.id;
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const idPrefix = useId();
  const nameId = `${idPrefix}-name`;
  const nameErrId = `${idPrefix}-name-err`;

  const [form, setForm] = useState<ItemFormInitial>({});
  const [uploaded, setUploaded] = useState<Item['images']>([]);
  const [uploading, setUploading] = useState(false);
  const [aiBusy, setAiBusy] = useState<'identify' | 'enrich' | null>(null);
  const [aiResult, setAiResult] = useState<{ suggestion: Record<string, any>; sources?: Array<{ name: string; nameCn: string; date: string; summary: string }> } | null>(null);
  const [aiChecks, setAiChecks] = useState<Record<string, boolean>>({});
  const [needAccess, setNeedAccess] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<{ kind: 'err' | 'ok'; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    api.access.check().then((ok) => setNeedAccess(!ok));
  }, [open]);

  useEffect(() => {
    if (open) {
      setForm({ ...(initial ?? { type: 'badge', status: 'owned', condition: 'mint' }) });
      setUploaded(initial?.images ?? []);
      setAiResult(null);
      setInlineNotice(null);
    } else {
      formRef.current?.reset();
    }
  }, [open, initial]);

  useEffect(() => {
    if (!open || !formRef.current) return;
    return attachFormValidationSync(formRef.current);
  }, [open]);

  const boxes = useQuery({ queryKey: ['boxes'], queryFn: api.boxes.list, enabled: open });

  const upload = useMutation({
    mutationFn: (files: File[]) => api.upload(files),
    onSuccess: (res) => { setUploaded((prev) => [...prev, ...res.images]); setUploading(false); setInlineNotice(null); },
    onError: (e: Error) => { setInlineNotice({ kind: 'err', text: e.message }); setUploading(false); },
  });

  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items ?? []);
      const files = items
        .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
        .map((it) => it.getAsFile())
        .filter((f): f is File => f !== null);
      if (!files.length) return;
      e.preventDefault();
      setUploading(true);
      setInlineNotice({ kind: 'ok', text: `已从剪贴板读取 ${files.length} 张图片，正在上传…` });
      upload.mutate(files.slice(0, 9));
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, upload]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...form,
        price: form.price === '' || form.price == null ? null : Number(form.price),
        tags: typeof form.tags === 'string'
          ? (form.tags as string).split(/[,，]/).map((s) => s.trim()).filter(Boolean)
          : (form.tags ?? []),
        imageIds: uploaded.map((i) => i.id),
      };
      return editing ? api.items.update(initial!.id!, body) : api.items.create(body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['items'] });
      qc.invalidateQueries({ queryKey: ['item'] });
      qc.invalidateQueries({ queryKey: ['boxes'] });
      qc.invalidateQueries({ queryKey: ['stats'] });
      qc.invalidateQueries({ queryKey: ['chain'] });
      onClose();
      toast(editing ? '藏品已更新 · 链上已记录' : '藏品已登记 · 确权区块已生成', 'ok');
    },
    onError: (e: Error) => setInlineNotice({ kind: 'err', text: e.message }),
  });

  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const onFiles = (list: FileList | null) => {
    if (!list?.length) return;
    setUploading(true);
    setInlineNotice(null);
    upload.mutate(Array.from(list).slice(0, 9));
  };

  /* ---------- AI 助手：识别 / 联网补全（结果一律先审核再应用） ---------- */

  const applySuggestion = (s: Record<string, any>, picks: Record<string, boolean>) => {
    for (const [key, on] of Object.entries(picks)) {
      if (!on) continue;
      const v = s[key];
      if (v === undefined || v === null || v === '') continue;
      if (key === 'type') { if (TYPE_LABEL[v as ItemType]) set('type', v); continue; }
      if (key === 'tags') { set('tags', Array.isArray(v) ? v.join(',') : String(v)); continue; }
      set(key, String(v));
    }
    setAiResult(null);
    setInlineNotice({ kind: 'ok', text: '建议已填入表单（尚未保存，可继续修改）' });
  };

  const runIdentify = async () => {
    const first = uploaded[0];
    if (!first) { setInlineNotice({ kind: 'err', text: '先添加一张图片再识别' }); return; }
    setAiBusy('identify');
    setInlineNotice(null);
    try {
      const blob = await (await fetch(first.url)).blob();
      const small = await shrinkForAI(blob);
      const dataUrl = await blobToDataUrl(small);
      const res = await api.ai.identify(dataUrl);
      const s = res.suggestion ?? {};
      const checks: Record<string, boolean> = {};
      for (const k of Object.keys(FIELD_LABELS)) checks[k] = !String((form as any)[k] ?? '').trim();
      setAiChecks(checks);
      setAiResult({ suggestion: s });
    } catch (e) { setInlineNotice({ kind: 'err', text: (e as Error).message }); } finally { setAiBusy(null); }
  };

  const runEnrich = async () => {
    if (!String(form.name ?? '').trim() && !String(form.series ?? '').trim()) {
      setInlineNotice({ kind: 'err', text: '至少填写名称或系列再联网补全' });
      return;
    }
    setAiBusy('enrich');
    setInlineNotice(null);
    try {
      const res = await api.ai.enrich({
        name: String(form.name ?? ''), series: String(form.series ?? ''),
        character: String(form.character ?? ''), barcode: String(form.barcode ?? ''),
      });
      const s = res.suggestion ?? {};
      const checks: Record<string, boolean> = {};
      for (const k of Object.keys(FIELD_LABELS)) checks[k] = !String((form as any)[k] ?? '').trim();
      setAiChecks(checks);
      setAiResult({ suggestion: s, sources: res.sources });
    } catch (e) { setInlineNotice({ kind: 'err', text: (e as Error).message }); } finally { setAiBusy(null); }
  };

  const previewValue = (key: string) => {
    const v = aiResult?.suggestion?.[key];
    if (v === undefined || v === null || v === '') return null;
    if (key === 'type') return TYPE_LABEL[v as ItemType] ?? String(v);
    if (key === 'tags') return '#' + (Array.isArray(v) ? v.join(' #') : String(v));
    return String(v);
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? '编辑藏品' : '收录新藏品'} wide>
      <form
        ref={formRef}
        className="space-y-4"
        onSubmit={(e) => { e.preventDefault(); save.mutate(); }}
      >
        <p className="text-[11px] text-[var(--ink-muted)]">带 <span aria-hidden="true" className="text-rose-500">*</span> 为必填项。</p>

        {inlineNotice && (
          <div
            role={inlineNotice.kind === 'err' ? 'alert' : 'status'}
            className={`rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${
              inlineNotice.kind === 'err'
                ? 'border-rose-500/30 bg-rose-500/12 text-rose-600 dark:text-rose-300'
                : 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {inlineNotice.text}
          </div>
        )}

        {needAccess && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/12 p-3.5">
            <p className="text-xs font-bold text-amber-700 dark:text-amber-300">🔒 写入需要先通过 Cloudflare Access 验证</p>
            <p className="mt-1 text-[11px] leading-relaxed text-amber-700/80 dark:text-amber-300/80">
              验证一次后这台设备 7 天内免验证。点击下方按钮完成验证后自动返回（表单内容不会自动保留，建议验证后再填写）。
            </p>
            <button
              type="button"
              onClick={() => api.access.start()}
              className="btn-interactive mt-2 w-full rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 py-2 text-xs font-bold text-white shadow-md"
            >
              通过 Cloudflare Access 验证
            </button>
          </div>
        )}

        {/* AI 助手 */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-black text-[var(--accent-text)]">
            <Sparkles size={13} className="text-[var(--accent-primary)]" aria-hidden="true" /> AI 助手
            <span className="ml-auto text-[10px] font-medium text-[var(--ink-muted)]">建议仅供参考，应用前由你勾选审核</span>
          </div>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button" onClick={runIdentify} disabled={aiBusy !== null}
              className="btn-interactive flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-2 text-[11px] font-bold text-[var(--accent-text)] shadow-sm hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              {aiBusy === 'identify' ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Wand2 size={13} aria-hidden="true" />}
              从图片识别
            </button>
            <button
              type="button" onClick={runEnrich} disabled={aiBusy !== null}
              className="btn-interactive flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-2 text-[11px] font-bold text-[var(--accent-text)] shadow-sm hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              {aiBusy === 'enrich' ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Sparkles size={13} aria-hidden="true" />}
              联网补全（Bangumi + AI）
            </button>
          </div>

          {aiResult && (
            <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-3">
              <p className="text-[10px] font-bold text-[var(--ink-muted)]">补全建议 · 勾选后应用到表单</p>
              <div className="mt-2 space-y-1.5">
                {Object.keys(FIELD_LABELS).map((key) => {
                  const preview = previewValue(key);
                  if (!preview) return null;
                  const checked = !!aiChecks[key];
                  const current = String((form as any)[key] ?? '').trim();
                  return (
                    <label key={key} className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 transition hover:bg-[var(--surface-inset)]">
                      <input
                        type="checkbox" checked={checked}
                        onChange={(e) => setAiChecks((c) => ({ ...c, [key]: e.target.checked }))}
                        className="size-3.5 accent-[var(--accent-primary)]"
                      />
                      <span className="w-14 shrink-0 text-[11px] font-bold text-[var(--ink-secondary)]">{FIELD_LABELS[key]}</span>
                      <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--ink-muted)]">
                        {current ? `保留「${current}」` : '（空）'}
                        <span className="mx-1" aria-hidden="true">→</span>
                        <b className="text-[var(--accent-text)]">{preview}</b>
                      </span>
                    </label>
                  );
                })}
              </div>
              {aiResult.sources && aiResult.sources.length > 0 && (
                <p className="mt-2 border-t border-[var(--border-subtle)] pt-2 text-[10px] leading-relaxed text-[var(--ink-muted)]">
                  来源：Bangumi「{(aiResult.sources[0].nameCn || aiResult.sources[0].name).slice(0, 24)}」等 {aiResult.sources.length} 条结果
                </p>
              )}
              <button
                type="button"
                onClick={() => applySuggestion(aiResult.suggestion, aiChecks)}
                className="btn-interactive mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-aether-500 to-aether-600 py-2 text-[11px] font-bold text-white shadow-md shadow-aether-500/25"
              >
                <Check size={13} aria-hidden="true" /> 应用所选项
              </button>
            </div>
          )}
        </div>

        {/* 图片（支持点击、拖拽与 Ctrl+V 粘贴） */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!dragOver) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
            if (!files.length) return;
            setUploading(true);
            setInlineNotice(null);
            upload.mutate(files.slice(0, 9));
          }}
          className={`rounded-2xl border p-2.5 transition ${
            dragOver
              ? 'border-[var(--accent-primary)] bg-aether-500/10'
              : 'border-transparent'
          }`}
        >
          <span className="mb-1.5 block text-xs font-semibold text-[var(--ink-secondary)]">
            图片 <span className="text-[10px] font-normal text-[var(--ink-muted)]">支持拖拽或 Ctrl+V 粘贴 · 自动转 WebP 并提取色板</span>
          </span>
          <div className="flex flex-wrap gap-2">
            {uploaded.map((img, idx) => (
              <div key={img.id} className="group relative size-20 overflow-hidden rounded-xl ring-1 ring-[var(--border-subtle)]">
                <img src={img.thumbUrl} width={80} height={80} className="size-full object-cover" alt={`已上传藏品图 ${idx + 1}`} />
                <button
                  type="button" aria-label={`移除第 ${idx + 1} 张图片`}
                  onClick={() => setUploaded((u) => u.filter((x) => x.id !== img.id))}
                  className="thumb-remove-btn absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/65 text-white"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="btn-interactive flex size-20 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[var(--border-strong)] bg-[var(--surface-inset)] text-[var(--accent-text)] hover:border-[var(--accent-primary)]"
            >
              {uploading ? <Loader2 size={20} className="animate-spin" aria-hidden="true" /> : <ImagePlus size={20} aria-hidden="true" />}
              <span className="text-[10px] font-semibold">{uploading ? '上传中' : '添加图片'}</span>
            </button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
        </div>

        <Field label="名称" htmlFor={nameId} required>
          <input
            id={nameId}
            required
            data-error={nameErrId}
            className={inputCls}
            value={form.name ?? ''}
            onChange={(e) => set('name', e.target.value)}
            placeholder="例：星海纪念吧唧"
          />
          <div id={nameErrId} className="akasha-field-error">
            <span role="img" aria-label="错误">⚠</span> 请填写藏品名称
          </div>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="系列 / 作品">
            <input className={inputCls} value={form.series ?? ''} onChange={(e) => set('series', e.target.value)} placeholder="碧蓝档案" />
          </Field>
          <Field label="角色">
            <input className={inputCls} value={form.character ?? ''} onChange={(e) => set('character', e.target.value)} placeholder="砂狼白子" />
          </Field>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <Field label="类型">
            <select className={selectCls} value={form.type ?? 'badge'} onChange={(e) => set('type', e.target.value)}>
              {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          <Field label="状态">
            <select className={selectCls} value={form.status ?? 'owned'} onChange={(e) => set('status', e.target.value)}>
              {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          <Field label="成色">
            <select className={selectCls} value={form.condition ?? 'mint'} onChange={(e) => set('condition', e.target.value)}>
              {Object.entries(CONDITION_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <Field label="价格" hint="可留空">
            <input type="number" inputMode="decimal" step="0.01" min="0" className={inputCls} value={form.price ?? ''} onChange={(e) => set('price', e.target.value)} placeholder="0.00" />
          </Field>
          <Field label="购入日期">
            <input type="date" className={inputCls} value={(form.purchasedAt ?? '').slice(0, 10)} onChange={(e) => set('purchasedAt', e.target.value)} />
          </Field>
          <Field label="条形码" hint="扫码可检索">
            <input className={`${inputCls} font-mono`} value={form.barcode ?? ''} onChange={(e) => set('barcode', e.target.value)} placeholder="EAN/UPC" />
          </Field>
        </div>

        <Field label="所属收纳盒">
          <select className={selectCls} value={form.boxId ?? ''} onChange={(e) => set('boxId', e.target.value ? Number(e.target.value) : null)}>
            <option value="">未入盒</option>
            {boxes.data?.boxes.map((b) => (
              <option key={b.id} value={b.id}>{b.name}（{b.code}）</option>
            ))}
          </select>
        </Field>

        <Field label="标签" hint="逗号分隔">
          <input className={inputCls} value={Array.isArray(form.tags) ? form.tags.join(',') : form.tags ?? ''} onChange={(e) => set('tags', e.target.value)} placeholder="限定, 周年" />
        </Field>

        <Field label="备注">
          <textarea rows={2} className={`${inputCls} akasha-autogrow resize-none`} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} placeholder="瑕疵、购买渠道…" />
        </Field>

        <button
          type="submit" disabled={save.isPending || uploading || needAccess}
          className="btn-interactive w-full rounded-lg bg-[var(--accent-primary)] py-2.5 text-sm font-bold text-white shadow-xs hover:brightness-110 disabled:opacity-50"
        >
          {save.isPending ? '保存中…' : needAccess ? '（先完成上方验证）' : editing ? '保存修改' : '登记入册'}
        </button>
      </form>
    </Modal>
  );
}

/** 识别前压缩图片到 768px 以内的 dataURL，控制 AI 请求体积 */
async function shrinkForAI(blob: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 768 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('压缩失败'))), 'image/webp', 0.82),
    );
  } finally {
    bmp.close?.();
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('读取图片失败'));
    r.readAsDataURL(blob);
  });
}
