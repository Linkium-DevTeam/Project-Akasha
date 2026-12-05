import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { attachFormValidationSync } from '../lib/platform';
import type { Box } from '../types';
import { Field, inputCls, Modal, useToast } from './ui';

const COLORS: Array<{ hex: string; name: string }> = [
  { hex: '#5f78f0', name: '以太蓝' },
  { hex: '#0ea5b7', name: '海青' },
  { hex: '#e860a8', name: '樱粉' },
  { hex: '#f59e0b', name: '琥珀金' },
  { hex: '#8b5cf6', name: '星紫' },
  { hex: '#10b981', name: '翡翠绿' },
  { hex: '#ef4444', name: '朱红' },
  { hex: '#64748b', name: '岩灰' },
];

export default function BoxForm({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: Box }) {
  const editing = !!initial?.id;
  const qc = useQueryClient();
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const idPrefix = useId();
  const nameId = `${idPrefix}-name`;
  const nameErrId = `${idPrefix}-name-err`;
  const codeId = `${idPrefix}-code`;
  const codeHintId = `${idPrefix}-code-hint`;

  const [needAccess, setNeedAccess] = useState(false);
  const [inlineErr, setInlineErr] = useState<string | null>(null);
  const [form, setForm] = useState({ code: '', name: '', location: '', capacity: 24, color: COLORS[0].hex, secret: '' });

  useEffect(() => {
    if (open) {
      api.access.check().then((ok) => setNeedAccess(!ok));
      setInlineErr(null);
      setForm(initial
        ? { code: initial.code, name: initial.name, location: initial.location, capacity: initial.capacity, color: initial.color || COLORS[0].hex, secret: initial.secret ?? '' }
        : { code: '', name: '', location: '', capacity: 24, color: COLORS[Math.floor(Math.random() * COLORS.length)].hex, secret: '' });
    } else {
      formRef.current?.reset();
    }
  }, [open, initial]);

  useEffect(() => {
    if (!open || !formRef.current) return;
    return attachFormValidationSync(formRef.current);
  }, [open]);

  const save = useMutation({
    mutationFn: () => {
      // 编辑时不提交盒码（服务端也会忽略）：改动盒码会让已贴的二维码 / NFC 标签失效
      const body = editing ? { ...form, code: undefined } : form;
      return editing ? api.boxes.update(initial!.id, body) : api.boxes.create(body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['boxes'] });
      qc.invalidateQueries({ queryKey: ['box'] });
      onClose();
      toast(editing ? '收纳盒已更新' : '收纳盒已创建 · 可用透镜扫描盒码', 'ok');
    },
    onError: (e: Error) => setInlineErr(e.message),
  });

  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <Modal open={open} onClose={onClose} title={editing ? '编辑收纳盒' : '新的收纳盒'}>
      <form ref={formRef} className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p className="text-[11px] text-[var(--ink-muted)]">带 <span aria-hidden="true" className="text-rose-500">*</span> 为必填项。</p>

        {inlineErr && (
          <div role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-500/12 px-3.5 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-300">
            {inlineErr}
          </div>
        )}

        {needAccess && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/12 p-3.5">
            <p className="text-xs font-bold text-amber-700 dark:text-amber-300">🔒 写入需要先通过 Cloudflare Access 验证</p>
            <p className="mt-1 text-[11px] leading-relaxed text-amber-700/80 dark:text-amber-300/80">验证一次，7 天内免验证。完成后自动返回。</p>
            <button
              type="button"
              onClick={() => api.access.start()}
              className="btn-interactive mt-2 w-full rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 py-2 text-xs font-bold text-white shadow-md"
            >
              通过 Cloudflare Access 验证
            </button>
          </div>
        )}

        <Field label="名称" htmlFor={nameId} required>
          <input
            id={nameId}
            required
            autoFocus
            data-error={nameErrId}
            className={inputCls}
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="例：吧唧专列一号"
          />
          <div id={nameErrId} className="akasha-field-error">
            <span role="img" aria-label="错误">⚠</span> 请填写收纳盒名称
          </div>
        </Field>

        <Field label="盒码" htmlFor={codeId} hint={editing ? '创建后不可修改' : '可选 · 留空自动生成'} hintId={codeHintId}>
          <input
            id={codeId}
            aria-describedby={codeHintId}
            className={`${inputCls} font-mono uppercase tracking-widest`}
            value={form.code}
            onChange={(e) => set('code', e.target.value.toUpperCase())}
            placeholder={editing ? initial!.code : '已有 JLC 盒？直接录入，如 JLC-0001'}
            maxLength={16}
            disabled={editing}
          />
          <p className="mt-1 text-[10px] leading-relaxed text-[var(--ink-muted)]">
            {editing
              ? '盒码锁定中：修改会让已贴的二维码贴纸和 NFC 标签全部失效。'
              : '2-16 位字母 / 数字 / 连字符；留空则自动生成 AKS-XXXX。'}
          </p>
        </Field>

        <Field label="存放位置">
          <input className={inputCls} value={form.location} onChange={(e) => set('location', e.target.value)} placeholder="书架 A · 第 2 层" />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="容量" hint="0 = 不限">
            <input type="number" inputMode="numeric" min={0} className={inputCls} value={form.capacity} onChange={(e) => set('capacity', Number(e.target.value))} />
          </Field>
          <fieldset className="min-w-0">
            <legend className="mb-1.5 text-xs font-semibold text-[var(--ink-secondary)]">主题色</legend>
            <div className="flex flex-wrap gap-1.5 pt-1.5" role="radiogroup" aria-label="选择主题色">
              {COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  role="radio"
                  aria-checked={form.color === c.hex}
                  aria-label={c.name}
                  onClick={() => set('color', c.hex)}
                  className={`btn-interactive size-6 rounded-full ${
                    form.color === c.hex ? 'scale-110 ring-2 ring-[var(--ink-primary)] ring-offset-2 ring-offset-[var(--surface-solid)]' : ''
                  }`}
                  style={{ background: c.hex }}
                />
              ))}
            </div>
          </fieldset>
        </div>

        <Field label="隐藏内容" hint="NFC / 扫码抵达时才会揭晓">
          <input className={inputCls} value={form.secret} onChange={(e) => set('secret', e.target.value)} placeholder="写一句给未来自己的话…" />
        </Field>

        <button
          type="submit" disabled={save.isPending || needAccess}
          className="btn-interactive w-full rounded-lg bg-[var(--accent-primary)] py-2.5 text-sm font-bold text-white shadow-xs hover:brightness-110 disabled:opacity-50"
        >
          {save.isPending ? '保存中…' : needAccess ? '（先完成上方验证）' : editing ? '保存修改' : '创建盒子'}
        </button>
      </form>
    </Modal>
  );
}
