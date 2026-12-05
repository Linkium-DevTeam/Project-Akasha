import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer } from 'lucide-react';
import type { Box } from '../types';
import { Modal } from './ui';

type Density = '2x4' | '3x5';

interface StickerItem {
  box: Box;
  qr: string;
}

export function StickerPrintPortal({ boxes, selectedIds, density }: { boxes: Box[]; selectedIds: Set<number>; density: Density }) {
  const [stickers, setStickers] = useState<StickerItem[]>([]);
  const chosen = boxes.filter((b) => selectedIds.has(b.id));

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      chosen.map(async (box) => {
        const url = `${location.origin}/b/${box.code}`;
        const qr = await QRCode.toDataURL(url, { margin: 1, width: 240, color: { dark: '#14161b', light: '#ffffff' } });
        return { box, qr };
      }),
    ).then((res) => {
      if (!cancelled) setStickers(res);
    });
    return () => { cancelled = true; };
  }, [boxes, selectedIds]);

  if (!stickers.length) return null;

  return (
    <div className="print-only certificate-paper">
      <div
        className={`grid gap-2 ${
          density === '3x5' ? 'grid-cols-3' : 'grid-cols-2'
        }`}
      >
        {stickers.map(({ box, qr }) => (
          <div
            key={box.id}
            className="flex break-inside-avoid items-center gap-3 rounded-lg border border-dashed border-slate-400 p-3"
          >
            <img src={qr} alt={box.code} width={density === '3x5' ? 68 : 88} height={density === '3x5' ? 68 : 88} className="shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[9px] font-bold tracking-widest text-slate-500">AKASHA VAULT</p>
              <p className="mt-0.5 font-mono text-sm font-black tracking-widest text-[#14161b]">{box.code}</p>
              <p className="mt-0.5 truncate text-xs font-bold text-[#14161b]">{box.name}</p>
              {box.location && <p className="truncate text-[10px] text-slate-600">{box.location}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function BoxStickerModal({
  open,
  onClose,
  boxes,
  selectedIds,
  setSelectedIds,
  density,
  setDensity,
}: {
  open: boolean;
  onClose: () => void;
  boxes: Box[];
  selectedIds: Set<number>;
  setSelectedIds: (next: Set<number>) => void;
  density: Density;
  setDensity: (d: Density) => void;
}) {
  const [previews, setPreviews] = useState<Record<number, string>>({});

  useEffect(() => {
    if (!open || !boxes.length) return;
    let cancelled = false;
    Promise.all(
      boxes.map(async (b) => {
        const qr = await QRCode.toDataURL(`${location.origin}/b/${b.code}`, {
          margin: 1,
          width: 180,
          color: { dark: '#14161b', light: '#ffffff' },
        });
        return [b.id, qr] as const;
      }),
    ).then((pairs) => {
      if (!cancelled) setPreviews(Object.fromEntries(pairs));
    });
    return () => { cancelled = true; };
  }, [open, boxes]);

  const selectedBoxes = boxes.filter((b) => selectedIds.has(b.id));

  return (
    <Modal open={open} onClose={onClose} title="A4 盒码贴纸批量排版工作台" wide>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedIds(new Set(boxes.map((b) => b.id)))}
              className="btn-interactive rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-primary)]"
            >
              全选
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="btn-interactive rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-muted)]"
            >
              清空
            </button>
            <span className="ml-2 font-mono text-xs text-[var(--ink-muted)] tabular-nums">
              已选 {selectedIds.size}/{boxes.length} 枚
            </span>
          </div>

          <div role="group" aria-label="A4 排版密度" className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5">
            <button
              type="button"
              aria-pressed={density === '2x4'}
              onClick={() => setDensity('2x4')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                density === '2x4' ? 'bg-[var(--surface-solid)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-muted)]'
              }`}
            >
              2 列标准贴纸
            </button>
            <button
              type="button"
              aria-pressed={density === '3x5'}
              onClick={() => setDensity('3x5')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                density === '3x5' ? 'bg-[var(--surface-solid)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-muted)]'
              }`}
            >
              3 列紧凑贴纸
            </button>
          </div>
        </div>

        {/* 盒子勾选列表 */}
        <div className="grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto sm:grid-cols-3">
          {boxes.map((b) => {
            const on = selectedIds.has(b.id);
            return (
              <label
                key={b.id}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                  on ? 'border-[var(--accent-primary)] bg-aether-500/8' : 'border-[var(--border-subtle)] bg-[var(--surface-inset)]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => {
                    const next = new Set(selectedIds);
                    if (on) next.delete(b.id);
                    else next.add(b.id);
                    setSelectedIds(next);
                  }}
                  className="size-3.5 accent-[var(--accent-primary)]"
                />
                <span className="truncate font-semibold text-[var(--ink-primary)]">{b.name}</span>
              </label>
            );
          })}
        </div>

        {/* 预览纸张 */}
        <div className="certificate-paper max-h-64 overflow-y-auto rounded-lg border border-[var(--border-strong)] p-3">
          {selectedBoxes.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">请先勾选至少一个收纳盒</p>
          ) : (
            <div className={`grid gap-2 ${density === '3x5' ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}`}>
              {selectedBoxes.map((b) => (
                <div key={b.id} className="flex items-center gap-2.5 rounded border border-dashed border-slate-300 p-2">
                  {previews[b.id] ? (
                    <img src={previews[b.id]} alt="" width={56} height={56} className="size-14 shrink-0" />
                  ) : (
                    <span className="size-14 shrink-0 bg-slate-100" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-[9px] font-bold tracking-widest text-slate-400">AKASHA</p>
                    <p className="font-mono text-xs font-black tracking-widest text-[#14161b]">{b.code}</p>
                    <p className="truncate text-[11px] font-bold text-[#14161b]">{b.name}</p>
                    {b.location && <p className="truncate text-[10px] text-slate-500">{b.location}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] text-[var(--ink-muted)]">打印对话框请选择「A4 纸张」，关闭页眉页脚即可直接打印不干胶裁切页。</p>
          <button
            type="button"
            disabled={selectedBoxes.length === 0}
            onClick={() => window.print()}
            className="btn-interactive flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
          >
            <Printer size={14} aria-hidden="true" /> 打印 A4 贴纸
          </button>
        </div>
      </div>
    </Modal>
  );
}
