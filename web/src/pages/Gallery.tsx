import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckSquare,
  Download,
  Gem,
  LayoutGrid,
  List,
  MapPin,
  MoreVertical,
  PackageCheck,
  Palette,
  Plus,
  RotateCcw,
  Rows3,
  Search,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../api';
import { useDebounced, fmtDate, fmtMoney, useVerified } from '../hooks';
import {
  attachMenuPopoverBehavior,
  attachScrollFadeFallback,
  attachToolbarFocusgroupFallback,
} from '../lib/platform';
import { buildItemUpdatePayload, exportItemsCsv, exportItemsJson } from '../lib/export';
import { SPECTRUM_SWATCHES, minPaletteDistance } from '../lib/vision';
import type { Item, ItemType, ItemStatus } from '../types';
import { STATUS_LABEL, TYPE_LABEL } from '../types';
import ItemCard from '../components/ItemCard';
import Masonry from '../components/Masonry';
import ItemForm, { type ItemFormInitial } from '../components/ItemForm';
import { Chip, EmptyState, Spinner, Tag, selectCls, useToast } from '../components/ui';
import { seedDemoData } from '../lib/seed';

const TYPES: Array<ItemType | ''> = ['', 'badge', 'standee', 'acrylic', 'plush', 'card', 'other'];
const STATUSES: Array<{ v: ItemStatus | ''; label: string }> = [
  { v: '', label: '全部状态' },
  { v: 'owned', label: '拥有' },
  { v: 'ordered', label: '已预订' },
  { v: 'wished', label: '心愿单' },
];

type ViewMode = 'grid' | 'masonry' | 'table';
const VIEW_STORAGE_KEY = 'akasha-gallery-view-v2';

function readStoredView(): ViewMode {
  try {
    const v = localStorage.getItem(VIEW_STORAGE_KEY);
    if (v === 'grid' || v === 'masonry' || v === 'table') return v;
  } catch {
    // Ignore storage access errors.
  }
  return 'grid';
}

export default function Gallery() {
  const [params, setParams] = useSearchParams();
  const [formOpen, setFormOpen] = useState(false);
  const [formInitial, setFormInitial] = useState<ItemFormInitial | undefined>();
  const [viewMode, setViewMode] = useState<ViewMode>(() => readStoredView());
  const [spotlight, setSpotlight] = useState<Item | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [targetBoxId, setTargetBoxId] = useState<string>('');
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  const chipsRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const searchId = useId();
  const tableCaptionId = useId();
  const batchBoxId = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const { verified } = useVerified();

  useEffect(() => {
    if (!chipsRef.current) return;
    return attachScrollFadeFallback(chipsRef.current);
  }, []);

  useEffect(() => {
    if (!toolbarRef.current) return;
    return attachToolbarFocusgroupFallback(toolbarRef.current);
  }, []);

  useEffect(() => {
    if (!moreBtnRef.current || !moreMenuRef.current) return;
    return attachMenuPopoverBehavior(moreBtnRef.current, moreMenuRef.current);
  }, []);

  useEffect(() => {
    if (params.get('new') === '1') {
      setFormInitial(undefined);
      setFormOpen(true);
      const next = new URLSearchParams(params);
      next.delete('new');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const q = params.get('q') ?? '';
  const type = params.get('type') ?? '';
  const status = params.get('status') ?? '';
  const sort = params.get('sort') ?? 'new';
  const colorFilter = params.get('color') ?? '';
  const unboxedOnly = params.get('box') === 'unboxed';

  const search = useDebounced(q, 280);

  const query = useMemo(() => {
    const p: Record<string, string> = {};
    if (search) p.q = search;
    if (type) p.type = type;
    if (status) p.status = status;
    if (sort === 'price') {
      p.sort = 'price';
      p.order = 'desc';
    }
    return p;
  }, [search, type, status, sort]);

  const items = useQuery({ queryKey: ['items', query], queryFn: () => api.items.list(query) });
  const stats = useQuery({ queryKey: ['stats'], queryFn: api.stats });
  const boxes = useQuery({ queryKey: ['boxes'], queryFn: api.boxes.list });

  const visibleItems = useMemo(() => {
    let list = items.data?.items ?? [];
    if (unboxedOnly) list = list.filter((it) => !it.box);
    if (colorFilter) {
      list = list
        .map((it) => ({
          item: it,
          dist: minPaletteDistance(it.images[0]?.palette ?? [], colorFilter),
        }))
        .filter((x) => x.dist <= 155)
        .toSorted((a, b) => a.dist - b.dist)
        .map((x) => x.item);
    }
    return list;
  }, [items.data, unboxedOnly, colorFilter]);

  const hasFilters = Boolean(q || type || status || unboxedOnly || colorFilter);

  const seed = useMutation({
    mutationFn: seedDemoData,
    onSuccess: ({ boxes, items }) => {
      qc.invalidateQueries();
      toast(`已灌入 ${boxes} 个盒子 + ${items} 件示例藏品（链上 ${items + 1} 个区块）`, 'ok');
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const resetFilters = () => {
    setParams(new URLSearchParams(), { replace: true });
  };

  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, mode);
    } catch {
      // Ignore storage failures.
    }
  };

  const pickSpotlight = () => {
    if (!visibleItems.length) {
      toast('当前筛选结果中没有可展示的藏品', 'info');
      return;
    }
    const candidates = visibleItems.length > 1 && spotlight
      ? visibleItems.filter((it) => it.id !== spotlight.id)
      : visibleItems;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    setSpotlight(chosen);
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleBatchMode = () => {
    setBatchMode((prev) => {
      if (prev) setSelectedIds(new Set());
      return !prev;
    });
  };

  const runBatchMove = async () => {
    if (!verified) {
      window.dispatchEvent(new Event('akasha:access'));
      return;
    }
    const chosen = visibleItems.filter((it) => selectedIds.has(it.id));
    if (!chosen.length) return;
    const nextBoxId = targetBoxId ? Number(targetBoxId) : null;

    setBatchProgress({ done: 0, total: chosen.length });
    let okCount = 0;
    try {
      for (const it of chosen) {
        await api.items.update(it.id, buildItemUpdatePayload(it, { boxId: nextBoxId }));
        okCount++;
        setBatchProgress({ done: okCount, total: chosen.length });
      }
      qc.invalidateQueries({ queryKey: ['items'] });
      qc.invalidateQueries({ queryKey: ['boxes'] });
      qc.invalidateQueries({ queryKey: ['stats'] });
      qc.invalidateQueries({ queryKey: ['chain'] });
      toast(`已整理 ${okCount} 件藏品 · 链上区块已更新`, 'ok');
      setSelectedIds(new Set());
      setBatchMode(false);
    } catch (e) {
      toast(`批量整理中断（已完成 ${okCount}/${chosen.length}）：${(e as Error).message}`, 'err');
    } finally {
      setBatchProgress(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* 策展卷首标头 + 馆藏台账计数 + 收录主动作 */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-mono text-[10px] font-bold tracking-[0.22em] text-[var(--accent-text)]">
            01 / SPECIMEN CATALOG
          </p>
          <h1 className="page-title mt-1 font-black tracking-tight text-[var(--ink-primary)]">
            藏品馆
            <span className="ml-2.5 align-baseline font-mono text-xs font-semibold tracking-wider text-[var(--ink-muted)]">
              THE GALLERY
            </span>
          </h1>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            个人物理收藏索引与数字陈列目录 · 从盒码到图像色彩的可追溯档案。
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 md:justify-end">
          <dl className="grid grid-cols-3 divide-x divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)]">
            <LedgerStat
              label="SPECIMENS"
              value={stats.data
                ? stats.data.totalQty && stats.data.totalQty > stats.data.items
                  ? `${stats.data.items} 款 (${stats.data.totalQty})`
                  : `${stats.data.items} 件`
                : '—'}
            />
            <LedgerStat label="SHRINES" value={`${stats.data?.boxes ?? '—'} 盒`} />
            <LedgerStat label="VALUATION" value={stats.data ? fmtMoney(stats.data.value) : '—'} />
          </dl>

          <button
            type="button"
            onClick={() => { setFormInitial(undefined); setFormOpen(true); }}
            className="btn-interactive flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-bold text-white shadow-xs hover:brightness-110"
          >
            <Plus size={15} strokeWidth={2.5} aria-hidden="true" /> 收录藏品
          </button>
        </div>
      </div>

      {/* 检索控制条 + 分类索引与工具栏 */}
      <search className="block space-y-2.5">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3.5 py-2">
          <div className="flex min-w-44 flex-1 items-center gap-2">
            <Search size={15} className="shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
            <label htmlFor={searchId} className="visually-hidden">搜索藏品名称、系列、角色或标签</label>
            <input
              id={searchId}
              type="search"
              value={q}
              onChange={(e) => set('q', e.target.value)}
              placeholder="检索藏品名称、系列作品、角色名或标签…"
              className="w-full min-w-0 bg-transparent text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus-visible:outline-none"
            />
            {q && (
              <button
                type="button"
                onClick={() => set('q', '')}
                className="btn-interactive shrink-0 rounded-md px-2 py-1 font-mono text-[11px] font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--ink-primary)]"
              >
                清除
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="排序方式"
            className="flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={sort === 'new'}
              onClick={() => set('sort', 'new')}
              className={`btn-interactive min-h-7 rounded-md px-2.5 py-1 text-xs font-semibold ${
                sort === 'new'
                  ? 'bg-[var(--surface-solid)] text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              最新入册
            </button>
            <button
              type="button"
              aria-pressed={sort === 'price'}
              onClick={() => set('sort', 'price')}
              className={`btn-interactive min-h-7 rounded-md px-2.5 py-1 text-xs font-semibold ${
                sort === 'price'
                  ? 'bg-[var(--surface-solid)] text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              估值优先
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div ref={chipsRef} className="hide-scrollbar scroll-fade-x flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-1">
            {TYPES.map((t) => (
              <Chip key={t} active={type === t} onClick={() => set('type', t)}>
                {t === '' ? '全部品类' : TYPE_LABEL[t]}
              </Chip>
            ))}
            <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-[var(--border-strong)]" />
            {STATUSES.map((s) => (
              <Chip key={s.v} active={status === s.v} onClick={() => set('status', s.v)}>{s.label}</Chip>
            ))}
            <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-[var(--border-strong)]" />
            <Chip active={unboxedOnly} onClick={() => set('box', unboxedOnly ? '' : 'unboxed')}>
              未入盒
            </Chip>
          </div>

          {/* 视图与操作工具栏 (toolbar) */}
          <div
            ref={toolbarRef}
            role="toolbar"
            aria-label="视图与收藏工具"
            {...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
            className="akasha-toolbar shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-1.5 py-1"
          >
            <div role="group" aria-label="视图切换">
              <button
                type="button"
                aria-label="标本矩阵视图"
                title="标本矩阵视图"
                aria-pressed={viewMode === 'grid'}
                onClick={() => changeViewMode('grid')}
                className="btn-interactive flex items-center justify-center rounded-lg px-2 py-1 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                <LayoutGrid size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="画廊瀑布流视图"
                title="画廊瀑布流视图"
                aria-pressed={viewMode === 'masonry'}
                onClick={() => changeViewMode('masonry')}
                className="btn-interactive flex items-center justify-center rounded-lg px-2 py-1 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                <Rows3 size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="台账列表视图"
                title="台账列表视图"
                aria-pressed={viewMode === 'table'}
                onClick={() => changeViewMode('table')}
                className="btn-interactive flex items-center justify-center rounded-lg px-2 py-1 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                <List size={14} aria-hidden="true" />
              </button>
            </div>

            <span role="separator" aria-orientation="vertical" />

            <div role="group" aria-label="藏品操作">
              <button
                type="button"
                onClick={pickSpotlight}
                title="随机策展一件展品"
                aria-label="随机策展一件展品"
                className="btn-interactive flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--accent-text)]"
              >
                <Shuffle size={13} aria-hidden="true" />
                <span className="hidden sm:inline">随机策展</span>
              </button>
              <button
                type="button"
                aria-pressed={batchMode}
                onClick={toggleBatchMode}
                title="批量归盒整理"
                className="btn-interactive flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--accent-text)]"
              >
                <CheckSquare size={13} aria-hidden="true" />
                <span className="hidden sm:inline">批量归盒</span>
              </button>
            </div>

            <span role="separator" aria-orientation="vertical" />

            <div className="relative">
              <button
                ref={moreBtnRef}
                id="gallery-more-trigger"
                type="button"
                aria-label="更多导出与数据操作"
                aria-haspopup="menu"
                aria-expanded="false"
                {...({ commandfor: 'gallery-more-menu', command: 'toggle-popover' } as Record<string, string>)}
                className="btn-interactive flex items-center justify-center rounded-lg px-2 py-1 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                <MoreVertical size={14} aria-hidden="true" />
              </button>
              <div
                ref={moreMenuRef}
                id="gallery-more-menu"
                {...({ popover: 'auto' } as Record<string, string>)}
                className="akasha-menu-popover"
              >
                <div
                  {...({ focusgroup: 'menu nomemory' } as Record<string, string>)}
                  aria-labelledby="gallery-more-trigger"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (!visibleItems.length) {
                        toast('当前没有可导出的藏品', 'info');
                        return;
                      }
                      exportItemsCsv(visibleItems);
                      toast(`已导出 ${visibleItems.length} 条 CSV 表格`, 'ok');
                    }}
                  >
                    <Download size={13} aria-hidden="true" />
                    <span>导出当前 CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!visibleItems.length) {
                        toast('当前没有可导出的藏品', 'info');
                        return;
                      }
                      exportItemsJson(visibleItems, undefined, boxes.data?.boxes);
                      toast(`已导出 ${visibleItems.length} 条 JSON 完整备份`, 'ok');
                    }}
                  >
                    <Download size={13} aria-hidden="true" />
                    <span>导出完整 JSON</span>
                  </button>
                  <hr />
                  <button
                    type="button"
                    disabled={seed.isPending}
                    onClick={() => seed.mutate()}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>{seed.isPending ? '正在生成示例…' : '灌入示例数据'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 主色系吸色选谷条 */}
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5">
          <span className="flex items-center gap-1 font-mono text-[10px] font-bold tracking-wider text-[var(--ink-muted)]">
            <Palette size={12} aria-hidden="true" /> PIGMENT
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {SPECTRUM_SWATCHES.map((sw) => {
              const active = colorFilter.toLowerCase() === sw.hex.toLowerCase();
              return (
                <button
                  key={sw.id}
                  type="button"
                  aria-pressed={active}
                  aria-label={`按${sw.label}色系筛选`}
                  title={`${sw.label}色系`}
                  onClick={() => set('color', active ? '' : sw.hex)}
                  className={`btn-interactive flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                    active
                      ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--canvas)]'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span aria-hidden="true" className="size-2.5 rounded-[2px] ring-1 ring-black/15" style={{ background: sw.hex }} />
                  <span>{sw.label}</span>
                </button>
              );
            })}
            {colorFilter && (
              <button
                type="button"
                onClick={() => set('color', '')}
                className="text-[11px] font-semibold text-[var(--accent-text)] hover:underline"
              >
                清除色系
              </button>
            )}
          </div>
        </div>
      </search>

      {/* 筛选状态条 */}
      {hasFilters && !items.isLoading && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3.5 py-2 text-xs">
          <span className="font-mono font-semibold text-[var(--ink-secondary)] tabular-nums">
            FILTERED RESULTS · 命中 <b className="text-[var(--accent-text)]">{visibleItems.length}</b> 件档案
          </span>
          <button
            type="button"
            onClick={resetFilters}
            className="btn-interactive inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold text-[var(--accent-text)] hover:bg-[var(--surface-inset)]"
          >
            <RotateCcw size={12} aria-hidden="true" /> 重置条件
          </button>
        </div>
      )}

      {/* 今日策展展品 Featured Exhibition */}
      {spotlight && (
        <section className="relative overflow-hidden rounded-xl border border-[var(--border-strong)] border-l-4 border-l-[var(--accent-primary)] bg-[var(--surface-solid)] p-4 shadow-xs">
          <div className="flex flex-wrap items-center gap-4">
            {spotlight.images[0] ? (
              <img
                src={spotlight.images[0].thumbUrl}
                alt={spotlight.name}
                width={72}
                height={72}
                className="size-18 shrink-0 rounded-lg border border-[var(--border-subtle)] object-cover"
              />
            ) : (
              <div className="flex size-18 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-2xl">
                💠
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Tag>FEATURED EXHIBIT · 今日策展</Tag>
                <span className="archive-serial text-[10px] font-bold text-[var(--ink-muted)]">
                  NO.{String(spotlight.id).padStart(4, '0')}
                </span>
              </div>
              <h2 className="mt-1 truncate text-base font-black text-[var(--ink-primary)]">{spotlight.name}</h2>
              <p className="truncate text-xs text-[var(--ink-muted)]">
                {[spotlight.series, spotlight.character, spotlight.box ? `馆藏盒 ${spotlight.box.code}` : 'UNFILED']
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={pickSpotlight}
                className="btn-interactive flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                <Shuffle size={12} aria-hidden="true" /> 换一件
              </button>
              <Link
                to={`/items/${spotlight.id}`}
                viewTransition
                className="btn-interactive flex min-h-8 items-center rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-bold text-white"
              >
                进入档案 →
              </Link>
              <button
                type="button"
                aria-label="关闭今日策展"
                onClick={() => setSpotlight(null)}
                className="btn-interactive flex min-h-8 min-w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--ink-primary)]"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 内容视图：标本矩阵 (subgrid) / 画廊瀑布流 / 台账列表 */}
      {items.isLoading ? (
        <div className="flex justify-center py-20"><Spinner className="size-8" /></div>
      ) : visibleItems.length ? (
        viewMode === 'grid' ? (
          <div className="akasha-specimen-grid">
            {visibleItems.map((item, i) => (
              <ItemCard
                key={item.id}
                item={item}
                index={i}
                compact
                showPrice={sort === 'price'}
                selectable={batchMode}
                selected={selectedIds.has(item.id)}
                onToggleSelect={toggleSelect}
              />
            ))}
          </div>
        ) : viewMode === 'masonry' ? (
          <Masonry>
            {visibleItems.map((item, i) => (
              <ItemCard
                key={item.id}
                item={item}
                index={i}
                showPrice={sort === 'price'}
                selectable={batchMode}
                selected={selectedIds.has(item.id)}
                onToggleSelect={toggleSelect}
              />
            ))}
          </Masonry>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={tableCaptionId}
            className="akasha-table-wrap rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] shadow-xs"
          >
            <table className="akasha-table">
              <caption id={tableCaptionId} className="visually-hidden">
                藏品馆台账列表，共 {visibleItems.length} 件藏品
              </caption>
              <thead>
                <tr>
                  {batchMode && <th scope="col">选择</th>}
                  <th scope="col">藏品</th>
                  <th scope="col">系列 / 角色</th>
                  <th scope="col">品类</th>
                  <th scope="col">状态</th>
                  <th scope="col">收纳盒</th>
                  <th scope="col">估值</th>
                  <th scope="col">购入日期</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((item) => {
                  const checked = selectedIds.has(item.id);
                  const thumb = item.images[0]?.thumbUrl;
                  return (
                    <tr key={item.id} className="hover:bg-[var(--surface-inset)]">
                      {batchMode && (
                        <td data-label="选择">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelect(item.id)}
                            aria-label={`选择 ${item.name}`}
                            className="size-4 accent-[var(--accent-primary)]"
                          />
                        </td>
                      )}
                      <th scope="row">
                        <Link to={`/items/${item.id}`} viewTransition className="flex items-center gap-2.5 hover:text-[var(--accent-text)]">
                          {thumb ? (
                            <img src={thumb} alt="" width={36} height={36} className="size-9 shrink-0 rounded-md object-cover ring-1 ring-[var(--border-subtle)]" />
                          ) : (
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-[var(--surface-inset)] text-base">💠</span>
                          )}
                          <span className="min-w-0">
                            <span className="block max-w-48 truncate font-bold">{item.name}</span>
                            <span className="archive-serial block text-[10px] text-[var(--ink-muted)]">
                              NO.{String(item.id).padStart(4, '0')}
                            </span>
                          </span>
                        </Link>
                      </th>
                      <td data-label="系列 / 角色" className="text-[var(--ink-secondary)]">
                        {[item.series, item.character].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td data-label="品类">
                        <Tag>{TYPE_LABEL[item.type]}</Tag>
                      </td>
                      <td data-label="状态">
                        <Tag color={item.status === 'wished' ? '#c2255c' : item.status === 'sold' ? '#64748b' : '#087f5b'}>
                          {STATUS_LABEL[item.status]}
                        </Tag>
                      </td>
                      <td data-label="收纳盒">
                        {item.box ? (
                          <Link
                            to={`/boxes/${item.box.id}`}
                            viewTransition
                            className="inline-flex items-center gap-1 font-mono font-bold text-[var(--accent-text)] hover:underline"
                          >
                            <MapPin size={11} aria-hidden="true" />
                            {item.box.code}
                          </Link>
                        ) : (
                          <span className="font-mono text-[var(--ink-muted)]">UNFILED</span>
                        )}
                      </td>
                      <td data-label="估值" className="font-mono font-bold text-[var(--ink-primary)] tabular-nums">
                        {fmtMoney(item.price, item.currency)}
                      </td>
                      <td data-label="购入日期" className="font-mono text-[var(--ink-muted)] tabular-nums">
                        {fmtDate(item.purchasedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <EmptyState
          icon={<Gem size={24} />}
          title={hasFilters ? '没有符合条件的新建/筛选档案' : '档案库尚为空白'}
          hint={hasFilters ? '试试调整检索词或重置筛选条件。' : '点击右上角「收录藏品」登记第一件收藏，或先灌入一组示例档案。'}
          action={
            hasFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="btn-interactive flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-bold text-white"
              >
                <RotateCcw size={14} aria-hidden="true" /> 重置筛选
              </button>
            ) : (
              <button
                type="button"
                onClick={() => seed.mutate()}
                disabled={seed.isPending}
                className="btn-interactive flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {seed.isPending ? <Spinner inverted className="size-3.5" label="正在生成示例" /> : <Sparkles size={14} aria-hidden="true" />}
                {seed.isPending ? '正在生成示例…' : '灌入示例数据'}
              </button>
            )
          }
        />
      )}

      {/* 批量整理浮动控制条 */}
      {batchMode && (
        <div className="no-print fixed inset-x-4 bottom-18 z-40 mx-auto max-w-2xl md:bottom-6">
          <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-solid)] p-3 shadow-2xl">
            <span className="flex items-center gap-1.5 text-xs font-black text-[var(--ink-primary)] tabular-nums">
              <PackageCheck size={15} className="text-[var(--accent-primary)]" aria-hidden="true" />
              已选 {selectedIds.size} 件
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedIds.size === visibleItems.length
                    ? new Set()
                    : new Set(visibleItems.map((it) => it.id)),
                )
              }
              className="btn-interactive rounded-md bg-[var(--surface-inset)] px-2 py-1 text-[11px] font-bold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              {selectedIds.size === visibleItems.length ? '全不选' : '全选当前'}
            </button>

            <div className="min-w-40 flex-1">
              <label htmlFor={batchBoxId} className="visually-hidden">选择目标收纳盒</label>
              <select
                id={batchBoxId}
                value={targetBoxId}
                onChange={(e) => setTargetBoxId(e.target.value)}
                className={`${selectCls} !py-1.5 !text-xs`}
              >
                <option value="">移出盒子（设为未入盒）</option>
                {boxes.data?.boxes.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}（{b.code}）</option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={selectedIds.size === 0 || batchProgress !== null}
              onClick={runBatchMove}
              className="btn-interactive rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              {batchProgress ? `移盒中 ${batchProgress.done}/${batchProgress.total}` : '执行移盒'}
            </button>
            <button
              type="button"
              onClick={toggleBatchMode}
              aria-label="退出批量整理"
              className="btn-interactive rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--ink-primary)]"
            >
              <X size={15} aria-hidden="true" />
            </button>

            {batchProgress && (
              <progress
                className="akasha-progress h-1.5 w-full"
                value={batchProgress.done}
                max={batchProgress.total}
                aria-label="批量移盒进度"
              />
            )}
          </div>
        </div>
      )}

      <ItemForm open={formOpen} onClose={() => setFormOpen(false)} initial={formInitial} />
    </div>
  );
}

function LedgerStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-3 py-1.5">
      <dt className="font-mono text-[9px] font-bold tracking-wider text-[var(--ink-muted)]">{label}</dt>
      <dd className="mt-0.5 text-xs font-black text-[var(--ink-primary)] tabular-nums sm:text-sm">{value}</dd>
    </div>
  );
}
