import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, ImagePlus, Layers, Loader2, Sparkles, Wand2, X } from 'lucide-react';
import { api } from '../api';
import { attachFormValidationSync } from '../lib/platform';
import { findSimilarItems } from '../lib/vision';
import type { Item, ItemCondition, ItemImage, ItemStatus, ItemType } from '../types';
import { CONDITION_LABEL, STATUS_LABEL, TYPE_LABEL } from '../types';
import { Modal, Field, inputCls, selectCls, useToast } from './ui';

const FIELD_LABELS: Record<string, string> = {
  name: '名称', series: '系列 / 作品', character: '角色', type: '类型', tags: '标签', notes: '备注',
};

export interface ItemFormInitial {
  id?: number;
  name?: string; series?: string; character?: string; type?: ItemType; status?: ItemStatus;
  condition?: ItemCondition; quantity?: number; price?: number | string | null;
  deposit?: number | string | null; balance?: number | string | null; dueMonth?: string;
  currency?: string; purchasedAt?: string; notes?: string; barcode?: string;
  tags?: string[] | string; boxId?: number | null; images?: Item['images'];
}

interface DraftSlot {
  img: ItemImage;
  suggestion?: Record<string, any>;
}

const DEFAULT_FORM: ItemFormInitial = {
  type: 'badge', status: 'owned', condition: 'mint', quantity: 1,
};

export default function ItemForm({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: ItemFormInitial }) {
  const editing = !!initial?.id;
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const idPrefix = useId();
  const nameId = `${idPrefix}-name`;
  const nameErrId = `${idPrefix}-name-err`;

  const [form, setForm] = useState<ItemFormInitial>(DEFAULT_FORM);
  const [uploaded, setUploaded] = useState<Item['images']>([]);
  const [uploading, setUploading] = useState(false);
  const [keepAdding, setKeepAdding] = useState(false);
  const [draftQueue, setDraftQueue] = useState<DraftSlot[]>([]);
  const [batchAiBusy, setBatchAiBusy] = useState(false);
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
      setForm({ ...DEFAULT_FORM, ...(initial ?? {}) });
      setUploaded(initial?.images ?? []);
      setDraftQueue([]);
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
  const catalogQuery = useQuery({ queryKey: ['items', {}], queryFn: () => api.items.list({}), enabled: open });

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

  const duplicateHits = useMemo(() => {
    const catalog = catalogQuery.data?.items ?? [];
    if (!catalog.length) return [];
    return findSimilarItems(catalog, {
      excludeId: initial?.id,
      barcode: String(form.barcode ?? ''),
      name: String(form.name ?? ''),
      character: String(form.character ?? ''),
      type: form.type,
      dhashes: uploaded.map((im) => im.dhash ?? '').filter(Boolean),
    });
  }, [catalogQuery.data, initial?.id, form.barcode, form.name, form.character, form.type, uploaded]);

  const applyDraftSuggestion = (base: ItemFormInitial, slot: DraftSlot): ItemFormInitial => {
    const s = slot.suggestion ?? {};
    return {
      ...base,
      name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : '',
      character: typeof s.character === 'string' ? s.character.trim() : '',
      series: (typeof s.series === 'string' && s.series.trim()) || base.series || '',
      type: (typeof s.type === 'string' && TYPE_LABEL[s.type as ItemType]) ? (s.type as ItemType) : base.type,
      tags: Array.isArray(s.tags) ? s.tags.join(',') : base.tags,
      notes: typeof s.notes === 'string' ? s.notes : '',
      barcode: '',
    };
  };

  const save = useMutation({
    mutationFn: () => {
      const parseNum = (v: unknown) => (v === '' || v == null ? null : Number(v));
      const body = {
        ...form,
        quantity: Math.max(1, Math.floor(Number(form.quantity ?? 1) || 1)),
        price: parseNum(form.price),
        deposit: form.status === 'ordered' ? parseNum(form.deposit) : null,
        balance: form.status === 'ordered' ? parseNum(form.balance) : null,
        dueMonth: form.status === 'ordered' ? String(form.dueMonth ?? '') : '',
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

      if (!editing && draftQueue.length > 0) {
        const [nextDraft, ...rest] = draftQueue;
        setDraftQueue(rest);
        setUploaded([nextDraft.img]);
        setForm((prev) => applyDraftSuggestion(prev, nextDraft));
        setAiResult(null);
        setInlineNotice({ kind: 'ok', text: `已入册！已切到下一张草稿（队列还剩 ${rest.length} 张）` });
        requestAnimationFrame(() => nameInputRef.current?.focus());
        return;
      }

      if (!editing && keepAdding) {
        setUploaded([]);
        setAiResult(null);
        setForm((prev) => ({
          ...prev,
          name: '',
          character: '',
          barcode: '',
          notes: '',
        }));
        setInlineNotice({ kind: 'ok', text: '已登记入册！已保留系列/盒子/价目，请继续录入下一件' });
        requestAnimationFrame(() => nameInputRef.current?.focus());
        return;
      }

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

  /* ---------- 多图拆分为批量草稿队列 ---------- */
  const splitIntoDraftQueue = () => {
    if (uploaded.length <= 1) return;
    const [first, ...rest] = uploaded;
    setUploaded([first]);
    setDraftQueue(rest.map((img) => ({ img })));
    setInlineNotice({ kind: 'ok', text: `已将 ${uploaded.length} 张图片拆分为独立建档队列，保存当前件后自动进入下一件` });
  };

  const batchIdentifyDrafts = async () => {
    if (batchAiBusy || (!uploaded.length && !draftQueue.length)) return;
    setBatchAiBusy(true);
    setInlineNotice({ kind: 'ok', text: '正在逐张呼叫 AI 预填草稿信息…' });
    try {
      if (uploaded[0] && !String(form.name ?? '').trim()) {
        const res = await identifyImageUrl(uploaded[0].url);
        if (res) {
          setForm((prev) => applyDraftSuggestion(prev, { img: uploaded[0], suggestion: res }));
        }
      }
      const nextQueue = [...draftQueue];
      for (let i = 0; i < nextQueue.length; i++) {
        if (nextQueue[i].suggestion) continue;
        const s = await identifyImageUrl(nextQueue[i].img.url);
        if (s) nextQueue[i] = { ...nextQueue[i], suggestion: s };
        setDraftQueue([...nextQueue]);
      }
      setInlineNotice({ kind: 'ok', text: '批量 AI 识图预填完成，请逐张确认并登记入册' });
    } catch (e) {
      setInlineNotice({ kind: 'err', text: (e as Error).message });
    } finally {
      setBatchAiBusy(false);
    }
  };

  /* ---------- AI 助手：识别 / 联网补全 ---------- */
  const runIdentify = async () => {
    const first = uploaded[0];
    if (!first) { setInlineNotice({ kind: 'err', text: '先添加一张图片再识别' }); return; }
    setAiBusy('identify');
    setInlineNotice(null);
    try {
      const s = await identifyImageUrl(first.url);
      if (!s) throw new Error('未能识别出有效字段');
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

  const previewValue = (key: string) => {
    const v = aiResult?.suggestion?.[key];
    if (v === undefined || v === null || v === '') return null;
    if (key === 'type') return TYPE_LABEL[v as ItemType] ?? String(v);
    if (key === 'tags') return '#' + (Array.isArray(v) ? v.join(' #') : String(v));
    return String(v);
  };

  const qty = Math.max(1, Math.floor(Number(form.quantity ?? 1) || 1));
  const unitPrice = form.price !== '' && form.price != null ? Number(form.price) : null;

  return (
    <Modal open={open} onClose={onClose} title={editing ? '编辑藏品' : '收录新藏品'} wide>
      <form
        ref={formRef}
        className="space-y-4"
        onSubmit={(e) => { e.preventDefault(); save.mutate(); }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
          <span>带 <span aria-hidden="true" className="text-rose-500">*</span> 为必填项。</span>
          {!editing && (
            <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-[var(--ink-secondary)]">
              <input
                type="checkbox"
                checked={keepAdding}
                onChange={(e) => setKeepAdding(e.target.checked)}
                className="size-3.5 accent-[var(--accent-primary)]"
              />
              保存后继续连录下一件（保留系列与盒子）
            </label>
          )}
        </div>

        {inlineNotice && (
          <div
            role={inlineNotice.kind === 'err' ? 'alert' : 'status'}
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
              inlineNotice.kind === 'err'
                ? 'border-rose-500/30 bg-rose-500/12 text-rose-600 dark:text-rose-300'
                : 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {inlineNotice.text}
          </div>
        )}

        {/* 实时防吃重警告 */}
        {duplicateHits.length > 0 && (
          <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
            <p className="flex items-center gap-1.5 text-xs font-black text-amber-700 dark:text-amber-300">
              <AlertTriangle size={14} aria-hidden="true" />
              防吃重提示 · 库中发现 {duplicateHits.length} 件相似藏品
            </p>
            <div className="mt-2 space-y-1.5">
              {duplicateHits.map(({ item: hit, reason }) => (
                <div key={hit.id} className="flex items-center gap-2 rounded-lg bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11px]">
                  {hit.images[0] ? (
                    <img src={hit.images[0].thumbUrl} alt="" width={28} height={28} className="size-7 shrink-0 rounded object-cover" />
                  ) : (
                    <span className="flex size-7 shrink-0 items-center justify-center rounded bg-[var(--surface-inset)]">💠</span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-[var(--ink-primary)]">
                      {hit.name}
                      {hit.quantity > 1 && <span className="ml-1 font-mono text-[var(--accent-text)]">×{hit.quantity}</span>}
                    </p>
                    <p className="truncate text-[10px] text-[var(--ink-muted)]">{reason}</p>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] font-bold text-[var(--accent-text)]">
                    {hit.box ? hit.box.code : '未入盒'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {needAccess && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/12 p-3.5">
            <p className="text-xs font-bold text-amber-700 dark:text-amber-300">🔒 写入需要先通过 Cloudflare Access 验证</p>
            <p className="mt-1 text-[11px] leading-relaxed text-amber-700/80 dark:text-amber-300/80">
              验证一次后这台设备 7 天内免验证。点击下方按钮完成验证后自动返回（表单内容不会自动保留，建议验证后再填写）。
            </p>
            <button
              type="button"
              onClick={() => api.access.start()}
              className="btn-interactive mt-2 w-full rounded-lg bg-amber-500 py-2 text-xs font-bold text-white shadow-xs"
            >
              通过 Cloudflare Access 验证
            </button>
          </div>
        )}

        {/* 多图拆分草稿队列面板 */}
        {draftQueue.length > 0 && (
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-inset)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-black text-[var(--ink-primary)]">
                <Layers size={14} className="text-[var(--accent-primary)]" aria-hidden="true" />
                批量待入册队列（后续还有 {draftQueue.length} 件）
              </span>
              <button
                type="button"
                disabled={batchAiBusy}
                onClick={batchIdentifyDrafts}
                className="btn-interactive inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 py-1 text-[11px] font-bold text-[var(--accent-text)] hover:border-[var(--border-strong)] disabled:opacity-50"
              >
                {batchAiBusy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Sparkles size={12} aria-hidden="true" />}
                {batchAiBusy ? 'AI 预填中…' : 'AI 预填剩余草稿'}
              </button>
            </div>
            <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
              {draftQueue.map((slot, idx) => (
                <div key={slot.img.id} className="flex w-20 shrink-0 flex-col gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-1">
                  <img src={slot.img.thumbUrl} alt="" width={72} height={72} className="aspect-square w-full rounded object-cover" />
                  <span className="truncate text-center text-[9px] font-bold text-[var(--ink-muted)]">
                    {slot.suggestion?.name || `草稿 #${idx + 1}`}
                  </span>
                </div>
              ))}
            </div>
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
              className="btn-interactive flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-2 text-[11px] font-bold text-[var(--accent-text)] shadow-xs hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              {aiBusy === 'identify' ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Wand2 size={13} aria-hidden="true" />}
              从图片识别
            </button>
            <button
              type="button" onClick={runEnrich} disabled={aiBusy !== null}
              className="btn-interactive flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-2 text-[11px] font-bold text-[var(--accent-text)] shadow-xs hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              {aiBusy === 'enrich' ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Sparkles size={13} aria-hidden="true" />}
              联网补全（Bangumi + AI）
            </button>
          </div>

          {aiResult && (
            <div className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-3">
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
                className="btn-interactive mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] py-2 text-[11px] font-bold text-white"
              >
                <Check size={13} aria-hidden="true" /> 应用所选项
              </button>
            </div>
          )}
        </div>

        {/* 图片（支持点击、拖拽与 Ctrl+V 粘贴 + 多图拆单） */}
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
          className={`rounded-xl border p-2.5 transition ${
            dragOver
              ? 'border-[var(--accent-primary)] bg-aether-500/10'
              : 'border-transparent'
          }`}
        >
          <span className="mb-1.5 block text-xs font-semibold text-[var(--ink-secondary)]">
            图片 <span className="text-[10px] font-normal text-[var(--ink-muted)]">支持拖拽或 Ctrl+V 粘贴 · 自动提取色板与 dHash 防重指纹</span>
          </span>
          <div className="flex flex-wrap gap-2">
            {uploaded.map((img, idx) => (
              <div key={img.id} className="group relative size-20 overflow-hidden rounded-lg ring-1 ring-[var(--border-subtle)]">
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
              className="btn-interactive flex size-20 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-[var(--border-strong)] bg-[var(--surface-inset)] text-[var(--accent-text)] hover:border-[var(--accent-primary)]"
            >
              {uploading ? <Loader2 size={20} className="animate-spin" aria-hidden="true" /> : <ImagePlus size={20} aria-hidden="true" />}
              <span className="text-[10px] font-semibold">{uploading ? '上传中' : '添加图片'}</span>
            </button>
          </div>
          {!editing && uploaded.length > 1 && draftQueue.length === 0 && (
            <button
              type="button"
              onClick={splitIntoDraftQueue}
              className="btn-interactive mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-solid)] px-3 py-1.5 text-[11px] font-bold text-[var(--accent-text)] hover:bg-[var(--surface-inset)]"
            >
              <Layers size={12} aria-hidden="true" />
              这 {uploaded.length} 张图分别属于不同藏品？拆分为 {uploaded.length} 条草稿逐一登记 →
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
        </div>

        <Field label="名称" htmlFor={nameId} required>
          <input
            ref={nameInputRef}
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

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
          <Field label="数量" hint="复数 ×N">
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={999}
              className={inputCls}
              value={form.quantity ?? 1}
              onChange={(e) => set('quantity', Math.max(1, Number(e.target.value) || 1))}
            />
          </Field>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <Field
            label="单价"
            hint={unitPrice != null && qty > 1 ? `小计 ¥${(unitPrice * qty).toFixed(2)}` : '可留空'}
          >
            <input type="number" inputMode="decimal" step="0.01" min="0" className={inputCls} value={form.price ?? ''} onChange={(e) => set('price', e.target.value)} placeholder="0.00" />
          </Field>
          <Field label="购入日期">
            <input type="date" className={inputCls} value={(form.purchasedAt ?? '').slice(0, 10)} onChange={(e) => set('purchasedAt', e.target.value)} />
          </Field>
          <Field label="条形码" hint="扫码可检索">
            <input className={`${inputCls} font-mono`} value={form.barcode ?? ''} onChange={(e) => set('barcode', e.target.value)} placeholder="EAN/UPC" />
          </Field>
        </div>

        {/* 预售定金与尾款追踪 */}
        {form.status === 'ordered' && (
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-amber-500/30 bg-amber-500/8 p-3">
            <Field label="已付定金">
              <input type="number" inputMode="decimal" step="0.01" min="0" className={inputCls} value={form.deposit ?? ''} onChange={(e) => set('deposit', e.target.value)} placeholder="0.00" />
            </Field>
            <Field label="待补尾款">
              <input type="number" inputMode="decimal" step="0.01" min="0" className={inputCls} value={form.balance ?? ''} onChange={(e) => set('balance', e.target.value)} placeholder="0.00" />
            </Field>
            <Field label="预计补款月">
              <input type="month" className={inputCls} value={(form.dueMonth ?? '').slice(0, 7)} onChange={(e) => set('dueMonth', e.target.value)} />
            </Field>
          </div>
        )}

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
          {save.isPending
            ? '保存中…'
            : needAccess
              ? '（先完成上方验证）'
              : editing
                ? '保存修改'
                : draftQueue.length > 0
                  ? `保存并跳至下一草稿（余 ${draftQueue.length} 件）`
                  : '登记入册'}
        </button>
      </form>
    </Modal>
  );
}

async function identifyImageUrl(url: string): Promise<Record<string, any> | null> {
  const blob = await (await fetch(url)).blob();
  const small = await shrinkForAI(blob);
  const dataUrl = await blobToDataUrl(small);
  const res = await api.ai.identify(dataUrl);
  return res.suggestion ?? null;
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
