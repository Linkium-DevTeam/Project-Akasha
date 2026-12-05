import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Circle,
  CopyPlus,
  Download,
  FolderOpen,
  Grid,
  Image as ImageIcon,
  LayoutGrid,
  Orbit,
  Plus,
  RotateCw,
  Save,
  Search,
  Share2,
  Square,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import { useVerified } from '../hooks';
import type { AtelierLayout, AtelierPlacement, AtelierPreset, Item } from '../types';
import { TYPE_LABEL } from '../types';
import { ConfirmDialog, Modal, Spinner, inputCls, useToast } from '../components/ui';

interface PresetSpec {
  id: AtelierPreset;
  label: string;
  w: number;
  h: number;
  guide?: 'round' | 'bag';
}

const PRESETS: PresetSpec[] = [
  { id: 'a3-itabag', label: 'A3 横版痛包 (1200×800)', w: 1200, h: 800, guide: 'bag' },
  { id: 'tote-bag', label: '丝带托特包 (900×1000)', w: 900, h: 1000, guide: 'bag' },
  { id: 'round-acrylic', label: '圆形亚克力盘 (900×900)', w: 900, h: 900, guide: 'round' },
  { id: 'shrine-stage', label: '祭坛陈列台 (1280×720)', w: 1280, h: 720 },
];

const MAT_COLORS = [
  { hex: '#f6f5f0', label: '石膏白' },
  { hex: '#14161b', label: '曜石黑' },
  { hex: '#fce7f3', label: '樱粉绒' },
  { hex: '#e0e7ff', label: '群青丝' },
  { hex: '#ecfdf5', label: '青瓷布' },
  { hex: '#fef3c7', label: '亚麻金' },
];

const uid = () => `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

function preferredImageUrl(item: Item): string {
  const cutout = item.images.find((im) => im.url.includes('cutout'));
  return cutout?.url ?? item.images[0]?.url ?? '';
}

function defaultShapeForItem(item: Item): AtelierPlacement['shape'] {
  if (item.type === 'badge') return 'circle';
  if (item.images.some((im) => im.url.includes('cutout'))) return 'raw';
  return 'rounded';
}

export default function Atelier() {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { verified } = useVerified();

  const stageRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{ uid: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const sizeSliderRef = useRef<HTMLInputElement>(null);
  const rotSliderRef = useRef<HTMLInputElement>(null);

  const nameId = useId();
  const searchId = useId();
  const sizeId = useId();
  const rotId = useId();

  const [activeId, setActiveId] = useState<number | null>(null);
  const [layoutName, setLayoutName] = useState('未命名痛包方案');
  const [preset, setPreset] = useState<AtelierPreset>('a3-itabag');
  const [bgColor, setBgColor] = useState('#f6f5f0');
  const [placements, setPlacements] = useState<AtelierPlacement[]>([]);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [draggingUid, setDraggingUid] = useState<string | null>(null);
  const [liveMoveMsg, setLiveMoveMsg] = useState('');

  const [itemSearch, setItemSearch] = useState('');
  const [arrayModalItem, setArrayModalItem] = useState<Item | null>(null);
  const [arrayCount, setArrayCount] = useState(6);
  const [arrayPattern, setArrayPattern] = useState<'grid' | 'ring'>('grid');
  const [arraySize, setArraySize] = useState(145);
  const [loadOpen, setLoadOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AtelierLayout | null>(null);
  const [exporting, setExporting] = useState(false);

  const itemsQuery = useQuery({ queryKey: ['items', {}], queryFn: () => api.items.list({}) });
  const layoutsQuery = useQuery({ queryKey: ['atelier'], queryFn: api.atelier.list });

  const spec = PRESETS.find((p) => p.id === preset) ?? PRESETS[0];

  const selected = useMemo(
    () => placements.find((p) => p.uid === selectedUid) ?? null,
    [placements, selectedUid],
  );

  // Sync slider CSS vars for cross-browser fill tracks (including Safari without attr()/progress())
  useEffect(() => {
    if (sizeSliderRef.current && selected) {
      sizeSliderRef.current.style.setProperty('--attr-min', '60');
      sizeSliderRef.current.style.setProperty('--attr-max', '420');
      sizeSliderRef.current.style.setProperty('--control-value', String(selected.size));
    }
    if (rotSliderRef.current && selected) {
      rotSliderRef.current.style.setProperty('--attr-min', '-180');
      rotSliderRef.current.style.setProperty('--attr-max', '180');
      rotSliderRef.current.style.setProperty('--control-value', String(selected.rotation));
    }
  }, [selected]);

  // Handle `?add=<itemId>` or `?layout=<id>` navigation entries
  useEffect(() => {
    const addId = Number(params.get('add'));
    const layoutId = Number(params.get('layout'));
    if (addId && itemsQuery.data?.items) {
      const target = itemsQuery.data.items.find((i) => i.id === addId);
      if (target) {
        addSingleItem(target);
        const next = new URLSearchParams(params);
        next.delete('add');
        setParams(next, { replace: true });
      }
    } else if (layoutId && layoutsQuery.data?.layouts) {
      const target = layoutsQuery.data.layouts.find((l) => l.id === layoutId);
      if (target) {
        loadLayout(target);
        const next = new URLSearchParams(params);
        next.delete('layout');
        setParams(next, { replace: true });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, itemsQuery.data, layoutsQuery.data]);

  const filteredItems = useMemo(() => {
    const list = (itemsQuery.data?.items ?? []).filter((it) => it.images.length > 0);
    const needle = itemSearch.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((it) =>
      `${it.name} ${it.series} ${it.character} ${it.tags.join(' ')}`.toLowerCase().includes(needle),
    );
  }, [itemsQuery.data, itemSearch]);

  const maxZ = useMemo(
    () => placements.reduce((m, p) => Math.max(m, p.zIndex), 0),
    [placements],
  );

  const addSingleItem = (item: Item) => {
    const imgUrl = preferredImageUrl(item);
    if (!imgUrl) {
      toast('该藏品暂无图片，请先上传图片', 'err');
      return;
    }
    const nextUid = uid();
    const jitter = ((placements.length % 5) - 2) * 3.5;
    const entry: AtelierPlacement = {
      uid: nextUid,
      itemId: item.id,
      imgUrl,
      label: item.name,
      x: Math.max(10, Math.min(90, 50 + jitter)),
      y: Math.max(10, Math.min(90, 50 + jitter)),
      size: item.type === 'badge' ? 140 : 190,
      rotation: 0,
      shape: defaultShapeForItem(item),
      zIndex: maxZ + 1,
    };
    setPlacements((prev) => [...prev, entry]);
    setSelectedUid(nextUid);
  };

  const insertAutoArray = () => {
    if (!arrayModalItem) return;
    const imgUrl = preferredImageUrl(arrayModalItem);
    if (!imgUrl) return;
    const count = Math.max(2, Math.min(36, arrayCount));
    const added: AtelierPlacement[] = [];
    const baseZ = maxZ;

    if (arrayPattern === 'grid') {
      const cols = Math.ceil(Math.sqrt(count * (spec.w / spec.h)));
      const rows = Math.ceil(count / cols);
      const startX = 22;
      const endX = 78;
      const startY = 24;
      const endY = 76;
      const stepX = cols > 1 ? (endX - startX) / (cols - 1) : 0;
      const stepY = rows > 1 ? (endY - startY) / (rows - 1) : 0;

      for (let i = 0; i < count; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        added.push({
          uid: uid(),
          itemId: arrayModalItem.id,
          imgUrl,
          label: arrayModalItem.name,
          x: cols === 1 ? 50 : startX + col * stepX,
          y: rows === 1 ? 50 : startY + row * stepY,
          size: arraySize,
          rotation: 0,
          shape: defaultShapeForItem(arrayModalItem),
          zIndex: baseZ + i + 1,
        });
      }
    } else {
      const rx = 30;
      const ry = (30 * spec.w) / spec.h;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
        const deg = Math.round(((angle + Math.PI / 2) * 180) / Math.PI);
        added.push({
          uid: uid(),
          itemId: arrayModalItem.id,
          imgUrl,
          label: arrayModalItem.name,
          x: Math.max(8, Math.min(92, 50 + Math.cos(angle) * rx)),
          y: Math.max(8, Math.min(92, 50 + Math.sin(angle) * Math.min(36, ry))),
          size: arraySize,
          rotation: deg > 180 ? deg - 360 : deg,
          shape: defaultShapeForItem(arrayModalItem),
          zIndex: baseZ + i + 1,
        });
      }
    }

    setPlacements((prev) => [...prev, ...added]);
    setSelectedUid(added[0]?.uid ?? null);
    setArrayModalItem(null);
    toast(`已一键排入 ${added.length} 枚「${arrayModalItem.name}」`, 'ok');
  };

  const loadLayout = (l: AtelierLayout) => {
    setActiveId(l.id);
    setLayoutName(l.name);
    setPreset(l.preset);
    setBgColor(l.bgColor);
    setPlacements(l.placements ?? []);
    setSelectedUid(l.placements?.[0]?.uid ?? null);
    setLoadOpen(false);
    toast(`已载入方案「${l.name}」`, 'ok');
  };

  const updateSelected = (patch: Partial<AtelierPlacement>) => {
    if (!selectedUid) return;
    setPlacements((prev) => prev.map((p) => (p.uid === selectedUid ? { ...p, ...patch } : p)));
  };

  const moveSelectedBy = (dx: number, dy: number, desc?: string) => {
    if (!selectedUid) return;
    setPlacements((prev) =>
      prev.map((p) =>
        p.uid === selectedUid
          ? {
              ...p,
              x: Math.max(4, Math.min(96, Number((p.x + dx).toFixed(2)))),
              y: Math.max(4, Math.min(96, Number((p.y + dy).toFixed(2)))),
            }
          : p,
      ),
    );
    if (desc) {
      setLiveMoveMsg('');
      requestAnimationFrame(() => setLiveMoveMsg(desc));
    }
  };

  const saveLayout = useMutation({
    mutationFn: async () => {
      if (!verified) {
        window.dispatchEvent(new Event('akasha:access'));
        throw new Error('需要通过 Cloudflare Access 验证写入');
      }
      const payload = {
        name: layoutName.trim() || '未命名摆阵方案',
        preset,
        canvasW: spec.w,
        canvasH: spec.h,
        bgColor,
        placements,
      };
      return activeId ? api.atelier.update(activeId, payload) : api.atelier.create(payload);
    },
    onSuccess: (res) => {
      setActiveId(res.layout.id);
      qc.invalidateQueries({ queryKey: ['atelier'] });
      toast(`方案「${res.layout.name}」已保存至云端 ✦`, 'ok');
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  const shareLayout = useMutation({
    mutationFn: async () => {
      if (!verified) {
        window.dispatchEvent(new Event('akasha:access'));
        throw new Error('需要通过 Cloudflare Access 验证后生成分享链接');
      }
      const saved = activeId
        ? await api.atelier.update(activeId, { name: layoutName, preset, canvasW: spec.w, canvasH: spec.h, bgColor, placements })
        : await api.atelier.create({ name: layoutName.trim() || '未命名摆阵方案', preset, canvasW: spec.w, canvasH: spec.h, bgColor, placements });
      setActiveId(saved.layout.id);
      qc.invalidateQueries({ queryKey: ['atelier'] });
      return api.shares.create({
        title: saved.layout.name,
        kind: 'atelier',
        targetRef: String(saved.layout.id),
        showPrice: false,
      });
    },
    onSuccess: async (res) => {
      qc.invalidateQueries({ queryKey: ['shares'] });
      const url = `${location.origin}/s/${res.share.token}`;
      try {
        await navigator.clipboard.writeText(url);
        toast(`只读分享链接已复制：/s/${res.share.token}`, 'ok');
      } catch {
        toast(`只读分享已创建：/s/${res.share.token}`, 'ok');
      }
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  const deleteLayout = useMutation({
    mutationFn: (id: number) => api.atelier.remove(id),
    onSuccess: (_res, id) => {
      if (activeId === id) setActiveId(null);
      qc.invalidateQueries({ queryKey: ['atelier'] });
      toast('摆阵方案已删除', 'ok');
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  const exportPng = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = spec.w;
      canvas.height = spec.h;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, spec.w, spec.h);

      // Subtle guide rim
      ctx.strokeStyle = 'rgba(20, 22, 27, 0.14)';
      ctx.lineWidth = 4;
      if (spec.guide === 'round') {
        ctx.beginPath();
        ctx.arc(spec.w / 2, spec.h / 2, Math.min(spec.w, spec.h) * 0.44, 0, Math.PI * 2);
        ctx.stroke();
      } else if (spec.guide === 'bag') {
        ctx.beginPath();
        ctx.roundRect(48, 48, spec.w - 96, spec.h - 96, 36);
        ctx.stroke();
      }

      const ordered = placements.toSorted((a, b) => a.zIndex - b.zIndex);
      for (const p of ordered) {
        const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
          const im = new Image();
          im.crossOrigin = 'anonymous';
          im.onload = () => resolve(im);
          im.onerror = () => resolve(null);
          im.src = p.imgUrl;
        });
        if (!loaded) continue;
        const cx = (p.x / 100) * spec.w;
        const cy = (p.y / 100) * spec.h;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((p.rotation * Math.PI) / 180);
        const s = p.size;

        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, s / 2, 0, Math.PI * 2);
          ctx.clip();
          const scale = Math.max(s / loaded.width, s / loaded.height);
          ctx.drawImage(loaded, (-loaded.width * scale) / 2, (-loaded.height * scale) / 2, loaded.width * scale, loaded.height * scale);
        } else if (p.shape === 'rounded') {
          ctx.beginPath();
          ctx.roundRect(-s / 2, -s / 2, s, s, 18);
          ctx.clip();
          const scale = Math.max(s / loaded.width, s / loaded.height);
          ctx.drawImage(loaded, (-loaded.width * scale) / 2, (-loaded.height * scale) / 2, loaded.width * scale, loaded.height * scale);
        } else {
          const scale = Math.min(s / loaded.width, s / loaded.height);
          const dw = loaded.width * scale;
          const dh = loaded.height * scale;
          ctx.drawImage(loaded, -dw / 2, -dh / 2, dw, dh);
        }
        ctx.restore();
      }

      ctx.font = '700 18px ui-monospace, Consolas, monospace';
      ctx.fillStyle = 'rgba(120, 125, 140, 0.72)';
      ctx.fillText(`AKASHA ATELIER · ${layoutName}`, 36, spec.h - 26);

      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('导出失败'))), 'image/png'),
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `akasha-atelier-${Date.now()}.png`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('高清摆阵方案图 PNG 已导出 ✦', 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="visually-hidden" aria-live="polite">{liveMoveMsg}</div>

      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono text-[10px] font-bold tracking-[0.22em] text-[var(--accent-text)]">
            04 / CURATION ATELIER
          </p>
          <h1 className="page-title mt-1 font-black tracking-tight text-[var(--ink-primary)]">
            摆阵画布
            <span className="ml-2.5 align-baseline font-mono text-xs font-semibold tracking-wider text-[var(--ink-muted)]">
              ATELIER STUDIO
            </span>
          </h1>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            痛包排版与谷美祭坛预演 · 支持复数一键阵列、圆形吧唧裁切、方向键精调与分享。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLoadOpen(true)}
            className="btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
          >
            <FolderOpen size={13} aria-hidden="true" /> 已存方案 ({layoutsQuery.data?.layouts.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => saveLayout.mutate()}
            disabled={saveLayout.isPending}
            className="btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--ink-primary)] hover:bg-[var(--surface-inset)] disabled:opacity-50"
          >
            <Save size={13} aria-hidden="true" /> {saveLayout.isPending ? '保存中…' : activeId ? '更新方案' : '保存方案'}
          </button>
          <button
            type="button"
            onClick={() => shareLayout.mutate()}
            disabled={shareLayout.isPending || placements.length === 0}
            className="btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--accent-text)] hover:border-[var(--border-strong)] disabled:opacity-40"
          >
            <Share2 size={13} aria-hidden="true" /> 生成分享页
          </button>
          <button
            type="button"
            onClick={exportPng}
            disabled={exporting || placements.length === 0}
            className="btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-40"
          >
            <Download size={13} aria-hidden="true" /> 导出 PNG
          </button>
        </div>
      </div>

      {/* 画幅与底板配置栏 */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-3">
        <div className="min-w-44 flex-1">
          <label htmlFor={nameId} className="visually-hidden">摆阵方案名称</label>
          <input
            id={nameId}
            value={layoutName}
            onChange={(e) => setLayoutName(e.target.value)}
            placeholder="方案名称（如：白子 A3 丝带痛包）"
            className={`${inputCls} !py-1.5 !text-xs`}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={preset === p.id}
              onClick={() => setPreset(p.id)}
              className={`btn-interactive rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                preset === p.id
                  ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--canvas)]'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-secondary)]'
              }`}
            >
              {p.label.split(' ')[0]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {MAT_COLORS.map((m) => (
            <button
              key={m.hex}
              type="button"
              aria-label={`底布色：${m.label}`}
              aria-pressed={bgColor.toLowerCase() === m.hex}
              onClick={() => setBgColor(m.hex)}
              className={`size-6 rounded-md ring-1 ring-black/15 ${
                bgColor.toLowerCase() === m.hex ? 'ring-2 ring-[var(--accent-primary)] ring-offset-2 ring-offset-[var(--surface-solid)]' : ''
              }`}
              style={{ background: m.hex }}
            />
          ))}
          <input
            type="color"
            aria-label="自定义底布颜色"
            value={bgColor}
            onChange={(e) => setBgColor(e.target.value)}
            className="h-6 w-8 cursor-pointer rounded border border-[var(--border-subtle)] bg-transparent p-0"
          />
        </div>
      </div>

      {/* 主工作区：左侧素材拾取 + 中央痛包画布 + 属性调节栏 */}
      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* 藏品素材挑选库 */}
        <aside className="flex max-h-[640px] flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-3">
          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1.5">
            <Search size={13} className="shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
            <label htmlFor={searchId} className="visually-hidden">搜索要放入摆阵的藏品</label>
            <input
              id={searchId}
              type="search"
              value={itemSearch}
              onChange={(e) => setItemSearch(e.target.value)}
              placeholder="搜藏品 / 角色放入画布…"
              className="w-full min-w-0 bg-transparent text-xs text-[var(--ink-primary)] focus-visible:outline-none"
            />
          </div>

          <div className="mt-2.5 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
            {itemsQuery.isLoading ? (
              <div className="flex justify-center py-8"><Spinner /></div>
            ) : filteredItems.length ? (
              filteredItems.map((it) => (
                <div key={it.id} className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-1.5 text-xs">
                  <img src={it.images[0].thumbUrl} alt="" width={36} height={36} className="size-9 shrink-0 rounded object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-bold text-[var(--ink-primary)]">{it.name}</p>
                    <p className="truncate text-[10px] text-[var(--ink-muted)]">
                      {TYPE_LABEL[it.type]}
                      {it.quantity > 1 ? ` · ×${it.quantity}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      title="单枚放入"
                      aria-label={`单枚放入 ${it.name}`}
                      onClick={() => addSingleItem(it)}
                      className="flex size-7 items-center justify-center rounded bg-[var(--surface-solid)] text-[var(--ink-primary)] hover:text-[var(--accent-text)]"
                    >
                      <Plus size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      title="一键复数阵列排布"
                      aria-label={`为 ${it.name} 一键阵列排布`}
                      onClick={() => {
                        setArrayModalItem(it);
                        setArrayCount(Math.max(4, it.quantity > 1 ? Math.min(24, it.quantity) : 6));
                        setArraySize(it.type === 'badge' ? 140 : 160);
                      }}
                      className="flex size-7 items-center justify-center rounded bg-[var(--accent-primary)] text-white"
                    >
                      <Grid size={12} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <p className="py-10 text-center text-xs text-[var(--ink-muted)]">没有含图片的藏品匹配</p>
            )}
          </div>
        </aside>

        {/* 中央画布 + 选中件检视条 */}
        <div className="space-y-3">
          <div className="flex items-center justify-center overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface-inset)] p-3 sm:p-5">
            <div
              ref={stageRef}
              onClick={(e) => {
                if (e.target === e.currentTarget) setSelectedUid(null);
              }}
              className="relative w-full max-w-3xl overflow-hidden rounded-lg border border-black/15 shadow-md"
              style={{
                aspectRatio: `${spec.w} / ${spec.h}`,
                backgroundColor: bgColor,
              }}
            >
              {/* 包型视觉辅助轮廓 */}
              {spec.guide === 'bag' && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-4 rounded-2xl border-2 border-dashed border-black/15" />
              )}
              {spec.guide === 'round' && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-[6%] rounded-full border-2 border-dashed border-black/15" />
              )}

              {placements.length === 0 && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-center text-xs text-slate-500">
                  <LayoutGrid size={28} aria-hidden="true" />
                  <p className="font-bold">点击左侧藏品「+」单放，或「⊞」一键复数阵列排布</p>
                  <p className="text-[11px] opacity-80">画布内的物品可直接拖拽、方向键微调，并支持导出高清 PNG</p>
                </div>
              )}

              {placements.map((p) => {
                const isSel = p.uid === selectedUid;
                const widthPct = (p.size / spec.w) * 100;
                return (
                  <button
                    key={p.uid}
                    type="button"
                    data-dragging={draggingUid === p.uid ? 'true' : undefined}
                    aria-label={`${p.label}。按方向键微调位置`}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      setSelectedUid(p.uid);
                      dragStateRef.current = {
                        uid: p.uid,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: p.x,
                        origY: p.y,
                      };
                      setDraggingUid(p.uid);
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }}
                    onPointerMove={(e) => {
                      const d = dragStateRef.current;
                      if (!d || d.uid !== p.uid || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                      const rect = stageRef.current?.getBoundingClientRect();
                      if (!rect) return;
                      const nextX = Math.max(4, Math.min(96, d.origX + ((e.clientX - d.startX) / rect.width) * 100));
                      const nextY = Math.max(4, Math.min(96, d.origY + ((e.clientY - d.startY) / rect.height) * 100));
                      setPlacements((prev) => prev.map((it) => (it.uid === p.uid ? { ...it, x: nextX, y: nextY } : it)));
                    }}
                    onPointerUp={() => {
                      dragStateRef.current = null;
                      setDraggingUid(null);
                    }}
                    onLostPointerCapture={() => {
                      dragStateRef.current = null;
                      setDraggingUid(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowLeft') { e.preventDefault(); moveSelectedBy(-1.2, 0, `${p.label} 向左移动`); }
                      else if (e.key === 'ArrowRight') { e.preventDefault(); moveSelectedBy(1.2, 0, `${p.label} 向右移动`); }
                      else if (e.key === 'ArrowUp') { e.preventDefault(); moveSelectedBy(0, -1.2, `${p.label} 向上移动`); }
                      else if (e.key === 'ArrowDown') { e.preventDefault(); moveSelectedBy(0, 1.2, `${p.label} 向下移动`); }
                      else if (e.key === 'Delete' || e.key === 'Backspace') {
                        e.preventDefault();
                        setPlacements((prev) => prev.filter((it) => it.uid !== p.uid));
                        setSelectedUid(null);
                      }
                    }}
                    className={`akasha-drag-handle absolute -translate-x-1/2 -translate-y-1/2 p-0 ${
                      isSel ? 'outline-2 outline-offset-2 outline-[var(--accent-primary)]' : ''
                    }`}
                    style={{
                      left: `${p.x}%`,
                      top: `${p.y}%`,
                      width: `${widthPct}%`,
                      aspectRatio: p.shape === 'raw' ? undefined : '1 / 1',
                      zIndex: p.zIndex,
                      transform: `rotate(${p.rotation}deg)`,
                      borderRadius: p.shape === 'circle' ? '9999px' : p.shape === 'rounded' ? '12px' : '0px',
                      overflow: p.shape === 'raw' ? 'visible' : 'hidden',
                    }}
                  >
                    <img
                      src={p.imgUrl}
                      alt={p.label}
                      draggable={false}
                      className={`pointer-events-none block w-full select-none ${
                        p.shape === 'raw' ? 'h-auto object-contain drop-shadow-md' : 'h-full object-cover'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* 选中项属性调节条（单指/滑块/按钮无障碍操作） */}
          {selected ? (
            <div className="grid gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-3.5 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <label htmlFor={sizeId} className="text-[var(--ink-secondary)]">尺寸大小</label>
                  <span className="font-mono text-[var(--accent-text)] tabular-nums">{selected.size}px</span>
                </div>
                <input
                  ref={sizeSliderRef}
                  id={sizeId}
                  type="range"
                  min={60}
                  max={420}
                  step={5}
                  value={selected.size}
                  onChange={(e) => updateSelected({ size: Number(e.target.value) })}
                  className="akasha-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <label htmlFor={rotId} className="flex items-center gap-1 text-[var(--ink-secondary)]">
                    <RotateCw size={11} aria-hidden="true" /> 旋转角度
                  </label>
                  <span className="font-mono text-[var(--accent-text)] tabular-nums">{selected.rotation}°</span>
                </div>
                <input
                  ref={rotSliderRef}
                  id={rotId}
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={selected.rotation}
                  onChange={(e) => updateSelected({ rotation: Number(e.target.value) })}
                  className="akasha-slider"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2 lg:col-span-1">
                <button
                  type="button"
                  title="圆形吧唧裁切"
                  aria-pressed={selected.shape === 'circle'}
                  onClick={() => updateSelected({ shape: 'circle' })}
                  className={`rounded-md border p-1.5 ${selected.shape === 'circle' ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--canvas)]' : 'border-[var(--border-subtle)] bg-[var(--surface-inset)]'}`}
                >
                  <Circle size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  title="圆角方卡裁切"
                  aria-pressed={selected.shape === 'rounded'}
                  onClick={() => updateSelected({ shape: 'rounded' })}
                  className={`rounded-md border p-1.5 ${selected.shape === 'rounded' ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--canvas)]' : 'border-[var(--border-subtle)] bg-[var(--surface-inset)]'}`}
                >
                  <Square size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  title="原始/抠图轮廓"
                  aria-pressed={selected.shape === 'raw'}
                  onClick={() => updateSelected({ shape: 'raw' })}
                  className={`rounded-md border p-1.5 ${selected.shape === 'raw' ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--canvas)]' : 'border-[var(--border-subtle)] bg-[var(--surface-inset)]'}`}
                >
                  <ImageIcon size={13} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  title="上移图层"
                  onClick={() => updateSelected({ zIndex: maxZ + 1 })}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-1.5 hover:text-[var(--accent-text)]"
                >
                  <ArrowUp size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  title="下移图层"
                  onClick={() => updateSelected({ zIndex: Math.max(1, selected.zIndex - 2) })}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-1.5 hover:text-[var(--accent-text)]"
                >
                  <ArrowDown size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  title="复制一枚"
                  onClick={() => {
                    const nextUid = uid();
                    setPlacements((prev) => [
                      ...prev,
                      { ...selected, uid: nextUid, x: Math.min(92, selected.x + 4), y: Math.min(92, selected.y + 4), zIndex: maxZ + 1 },
                    ]);
                    setSelectedUid(nextUid);
                  }}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-1.5 hover:text-[var(--accent-text)]"
                >
                  <CopyPlus size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  title="移除该贴片"
                  onClick={() => {
                    setPlacements((prev) => prev.filter((it) => it.uid !== selected.uid));
                    setSelectedUid(null);
                  }}
                  className="ml-auto rounded-md border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-500"
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <p className="text-center text-[11px] text-[var(--ink-muted)]">
              提示：点击画布上任意吧唧/立牌，即可调节大小、旋转角度、圆形裁切或图层顺序。
            </p>
          )}
        </div>
      </div>

      {/* 一键复数排阵 Modal */}
      <Modal open={!!arrayModalItem} onClose={() => setArrayModalItem(null)} title="复数一键智能排阵">
        {arrayModalItem && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5">
              <img src={arrayModalItem.images[0]?.thumbUrl} alt="" width={44} height={44} className="size-11 rounded object-cover" />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[var(--ink-primary)]">{arrayModalItem.name}</p>
                <p className="text-[11px] text-[var(--ink-muted)]">库内持有 ×{arrayModalItem.quantity ?? 1}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-semibold text-[var(--ink-secondary)]">
                排入数量 (2–36)
                <input
                  type="number"
                  min={2}
                  max={36}
                  value={arrayCount}
                  onChange={(e) => setArrayCount(Math.max(2, Math.min(36, Number(e.target.value) || 2)))}
                  className={`${inputCls} mt-1`}
                />
              </label>
              <label className="block text-xs font-semibold text-[var(--ink-secondary)]">
                单枚直径/宽度 (px)
                <input
                  type="number"
                  min={60}
                  max={320}
                  step={10}
                  value={arraySize}
                  onChange={(e) => setArraySize(Math.max(60, Math.min(320, Number(e.target.value) || 120)))}
                  className={`${inputCls} mt-1`}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={arrayPattern === 'grid'}
                onClick={() => setArrayPattern('grid')}
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2.5 text-xs font-bold ${
                  arrayPattern === 'grid'
                    ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--canvas)]'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-secondary)]'
                }`}
              >
                <Grid size={14} aria-hidden="true" /> 等距方阵
              </button>
              <button
                type="button"
                aria-pressed={arrayPattern === 'ring'}
                onClick={() => setArrayPattern('ring')}
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2.5 text-xs font-bold ${
                  arrayPattern === 'ring'
                    ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--canvas)]'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-secondary)]'
                }`}
              >
                <Orbit size={14} aria-hidden="true" /> 圆环神龛阵
              </button>
            </div>

            <button
              type="button"
              onClick={insertAutoArray}
              className="btn-interactive w-full rounded-lg bg-[var(--accent-primary)] py-2.5 text-xs font-bold text-white"
            >
              排入画布 ({arrayCount} 枚)
            </button>
          </div>
        )}
      </Modal>

      {/* 已存方案列表 Modal */}
      <Modal open={loadOpen} onClose={() => setLoadOpen(false)} title="已保存的摆阵方案">
        <div className="space-y-2">
          {layoutsQuery.data?.layouts.length ? (
            layoutsQuery.data.layouts.map((l) => (
              <div key={l.id} className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
                <button
                  type="button"
                  onClick={() => loadLayout(l)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-xs font-bold text-[var(--ink-primary)]">{l.name}</p>
                  <p className="font-mono text-[10px] text-[var(--ink-muted)]">
                    {l.preset} · {(l.placements ?? []).length} 件 · {l.canvasW}×{l.canvasH}
                  </p>
                </button>
                {verified && (
                  <button
                    type="button"
                    aria-label={`删除方案 ${l.name}`}
                    onClick={() => setDeleteTarget(l)}
                    className="rounded p-1.5 text-rose-500 hover:bg-rose-500/10"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
            ))
          ) : (
            <p className="py-8 text-center text-xs text-[var(--ink-muted)]">还没有保存过摆阵方案。</p>
          )}
          <div className="border-t border-[var(--border-subtle)] pt-2 text-right">
            <Link to="/shares" onClick={() => setLoadOpen(false)} className="text-[11px] font-bold text-[var(--accent-text)] hover:underline">
              去管理已分享链接 →
            </Link>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="删除摆阵方案"
        message={deleteTarget ? `确定删除「${deleteTarget.name}」？不会影响库中的原始藏品。` : ''}
        confirmLabel="确认删除"
        destructive
        pending={deleteLayout.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteLayout.mutate(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
