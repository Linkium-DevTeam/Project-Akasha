import { useEffect, useId, useMemo, useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Lock, MapPin, Plus, Printer, Search } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { api } from '../api';
import { useVerified } from '../hooks';
import type { Box } from '../types';
import BoxForm from '../components/BoxForm';
import { BoxStickerModal, StickerPrintPortal } from '../components/BoxStickerPrint';
import { ConfirmDialog, EmptyState, Spinner, useToast } from '../components/ui';

type BoxSort = 'default' | 'count' | 'fill';

export default function Boxes() {
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Box | undefined>();
  const [deleting, setDeleting] = useState<Box | null>(null);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<BoxSort>('default');
  const [printOpen, setPrintOpen] = useState(false);
  const [printIds, setPrintIds] = useState<Set<number>>(new Set());
  const [printDensity, setPrintDensity] = useState<'2x4' | '3x5'>('2x4');
  const searchId = useId();
  const { verified } = useVerified();

  useEffect(() => {
    if (params.get('new') === '1') {
      setEditing(undefined);
      setFormOpen(true);
      const next = new URLSearchParams(params);
      next.delete('new');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const query = useQuery({ queryKey: ['boxes'], queryFn: api.boxes.list });

  const filteredBoxes = useMemo(() => {
    const list = query.data?.boxes ?? [];
    const needle = q.trim().toLowerCase();
    const matched = needle
      ? list.filter((b) => `${b.code} ${b.name} ${b.location}`.toLowerCase().includes(needle))
      : list;
    if (sort === 'count') return matched.toSorted((a, b) => b.count - a.count);
    if (sort === 'fill') {
      return matched.toSorted((a, b) => {
        const ra = a.capacity > 0 ? a.count / a.capacity : 0;
        const rb = b.capacity > 0 ? b.count / b.capacity : 0;
        return rb - ra;
      });
    }
    return matched;
  }, [query.data, q, sort]);

  const remove = useMutation({
    mutationFn: (id: number) => api.boxes.remove(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['boxes'] }); toast('收纳盒已删除（藏品自动脱钩）', 'ok'); },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  return (
    <>
      <StickerPrintPortal
        boxes={query.data?.boxes ?? []}
        selectedIds={printIds}
        density={printDensity}
      />
      <div className={`space-y-5 ${printOpen ? 'no-print' : ''}`}>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono text-[10px] font-bold tracking-[0.22em] text-[var(--accent-text)]">
            02 / SHRINE VAULT
          </p>
          <h1 className="page-title mt-1 font-black tracking-tight text-[var(--ink-primary)]">
            收纳盒
            <span className="ml-2.5 align-baseline font-mono text-xs font-semibold tracking-wider text-[var(--ink-muted)]">
              THE SHRINES
            </span>
          </h1>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">每只物理收纳盒配发专属盒码 —— 打印贴纸或写入 NFC，透镜一扫直达。</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {Boolean(query.data?.boxes.length) && (
            <button
              type="button"
              onClick={() => {
                setPrintIds(new Set((query.data?.boxes ?? []).map((b) => b.id)));
                setPrintOpen(true);
              }}
              className="btn-interactive flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3.5 py-2 text-xs font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              <Printer size={14} aria-hidden="true" /> A4 贴纸排版
            </button>
          )}
          <button
            type="button"
            onClick={() => { setEditing(undefined); setFormOpen(true); }}
            className="btn-interactive flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-bold text-white shadow-xs hover:brightness-110"
          >
            <Plus size={14} aria-hidden="true" /> 新建盒子
          </button>
        </div>
      </div>

      {Boolean(query.data?.boxes.length) && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3.5 py-2">
          <div className="flex min-w-40 flex-1 items-center gap-2">
            <Search size={15} className="shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
            <label htmlFor={searchId} className="visually-hidden">搜索收纳盒名称、盒码或位置</label>
            <input
              id={searchId}
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索盒名 / 盒码 / 存放位置…"
              className="w-full min-w-0 bg-transparent text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus-visible:outline-none"
            />
          </div>
          <div role="group" aria-label="收纳盒排序" className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5">
            {([
              ['default', '默认'],
              ['count', '藏品最多'],
              ['fill', '填充率'],
            ] as const).map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={sort === v}
                onClick={() => setSort(v)}
                className={`btn-interactive min-h-7 rounded-md px-2.5 py-1 text-xs font-semibold ${
                  sort === v
                    ? 'bg-[var(--surface-solid)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {query.isLoading ? (
        <div className="flex justify-center py-20"><Spinner className="size-8" /></div>
      ) : filteredBoxes.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filteredBoxes.map((box, i) => (
            <motion.article
              key={box.id}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }}
              className="akasha-card rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs"
            >
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-1"
                style={{ background: box.color }}
              />

              <div className="flex items-start justify-between gap-3 pt-1">
                <div className="min-w-0 flex-1">
                  <span
                    className="inline-block rounded border px-2 py-0.5 font-mono text-[11px] font-bold tracking-widest"
                    style={{
                      background: `color-mix(in oklab, ${box.color} 10%, transparent)`,
                      borderColor: `color-mix(in oklab, ${box.color} 28%, transparent)`,
                      color: box.color,
                    }}
                  >
                    {box.code}
                  </span>
                  <h2 className="mt-2 truncate text-base font-black text-[var(--ink-primary)]">
                    <Link to={`/boxes/${box.id}`} viewTransition className="card-link">
                      {box.name}
                    </Link>
                  </h2>
                  {box.location && (
                    <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                      <MapPin size={10} aria-hidden="true" />
                      <span className="truncate">{box.location}</span>
                    </p>
                  )}
                </div>

                <span
                  aria-label={`${box.count} 件藏品`}
                  className="flex min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2 font-mono text-sm font-black text-[var(--ink-primary)] tabular-nums"
                >
                  {box.count}
                </span>
              </div>

              <div className="mt-4">
                <progress
                  className="akasha-progress block h-1.5 w-full"
                  value={box.capacity > 0 ? Math.min(box.count, box.capacity) : Math.min(100, box.count * 4)}
                  max={box.capacity > 0 ? box.capacity : 100}
                  aria-label={`${box.name} 容量使用率`}
                  style={{ '--progress-bar-fill': `linear-gradient(90deg, ${box.color}, ${box.color}bb)` } as CSSProperties}
                />
                <p className="mt-1.5 flex items-center justify-between text-[11px] font-semibold text-[var(--ink-muted)] tabular-nums">
                  <span>{box.capacity > 0 ? `容量 ${box.count}/${box.capacity}` : `已容纳 ${box.count} 件`}</span>
                  {box.hasSecret && (
                    <span className="inline-flex items-center gap-1 text-violet-500">
                      <Lock size={10} aria-hidden="true" /> 隐藏内容
                    </span>
                  )}
                </p>
              </div>

              {verified && (
                <footer className="mt-3 flex justify-end gap-1.5 border-t border-[var(--border-subtle)] pt-3">
                  <button
                    type="button"
                    aria-label={`编辑 ${box.name}`}
                    onClick={() => { setEditing(box); setFormOpen(true); }}
                    className="btn-interactive min-h-8 rounded-lg px-2.5 py-1 text-[11px] font-bold text-[var(--ink-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--accent-text)]"
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    aria-label={`删除 ${box.name}`}
                    onClick={() => setDeleting(box)}
                    className="btn-interactive min-h-8 rounded-lg px-2.5 py-1 text-[11px] font-bold text-[var(--ink-muted)] hover:bg-rose-500/12 hover:text-rose-500"
                  >
                    删除
                  </button>
                </footer>
              )}
            </motion.article>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Archive size={26} />}
          title="还没有收纳盒"
          hint="创建第一只 JLC 盒子，生成专属盒码与二维码。"
          action={
            <button
              type="button"
              onClick={() => { setEditing(undefined); setFormOpen(true); }}
              className="btn-interactive rounded-xl bg-gradient-to-r from-aether-500 to-aether-600 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-aether-500/30"
            >
              新建盒子
            </button>
          }
        />
      )}

      <BoxForm open={formOpen} onClose={() => setFormOpen(false)} initial={editing} />
      <BoxStickerModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        boxes={query.data?.boxes ?? []}
        selectedIds={printIds}
        setSelectedIds={setPrintIds}
        density={printDensity}
        setDensity={setPrintDensity}
      />
      <ConfirmDialog
        open={deleting !== null}
        title="删除收纳盒"
        message={deleting ? `确定删除「${deleting.name}」？盒内藏品将变为未入盒状态，不会被删除。` : ''}
        confirmLabel="确认删除"
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting.id);
          setDeleting(null);
        }}
        onCancel={() => setDeleting(null)}
      />
      </div>
    </>
  );
}
