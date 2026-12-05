import { useEffect, useId, useRef, useState } from 'react';
import type React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  Gem,
  ImageDown,
  LayoutGrid,
  LockKeyhole,
  MapPin,
  Maximize2,
  Minus,
  Package,
  Pencil,
  Plus,
  Scissors,
  ScrollText,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { fmtDate, fmtMoney, fmtTime, shortHash, useVerified } from '../hooks';
import { attachScrollFadeFallback, copyTextToClipboard } from '../lib/platform';
import { buildItemUpdatePayload, downloadShowcaseCard, generateShowcaseCardPng } from '../lib/export';
import { ACTION_LABEL, CONDITION_LABEL, STATUS_LABEL, TYPE_LABEL, type ItemStatus } from '../types';
import ParallaxImage from '../components/ParallaxImage';
import ItemForm, { type ItemFormInitial } from '../components/ItemForm';
import { ConfirmDialog, CopyButton, EmptyState, Spinner, Tag, selectCls, useToast } from '../components/ui';
import { cutoutAndUpload } from '../lib/cutout';

export default function ItemDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [cardBusy, setCardBusy] = useState(false);
  const [active, setActive] = useState(0);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const thumbsRef = useRef<HTMLDivElement>(null);
  const lightboxRef = useRef<HTMLDialogElement>(null);
  const quickBoxId = useId();

  const query = useQuery({ queryKey: ['item', id], queryFn: () => api.items.get(id!) });
  const { verified } = useVerified();
  const boxesQuery = useQuery({ queryKey: ['boxes'], queryFn: api.boxes.list, enabled: verified });
  const thumbCount = query.data?.item?.images.length ?? 0;

  useEffect(() => {
    if (thumbCount <= 1 || !thumbsRef.current) return;
    return attachScrollFadeFallback(thumbsRef.current);
  }, [thumbCount]);

  useEffect(() => {
    const dlg = lightboxRef.current;
    if (!dlg) return;
    if (lightboxOpen) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [lightboxOpen]);

  useEffect(() => {
    if (!lightboxOpen || thumbCount <= 1) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setActive((a) => (a - 1 + thumbCount) % thumbCount);
      else if (e.key === 'ArrowRight') setActive((a) => (a + 1) % thumbCount);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen, thumbCount]);

  const remove = useMutation({
    mutationFn: () => api.items.remove(Number(id)),
    onSuccess: () => {
      qc.invalidateQueries();
      toast('藏品已注销 · RETIRE 区块已封存', 'ok');
      navigate('/');
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  const cutout = useMutation({
    mutationFn: async (idx: number) => {
      const item = query.data!.item;
      const img = item.images[idx];
      const blob = await (await fetch(img.url)).blob();
      const res = await cutoutAndUpload(blob, item.images.length);
      const ids = [...item.images.map((i) => i.id), ...res.images.map((i) => i.id)];
      return api.items.update(item.id, { ...item, tags: item.tags, imageIds: ids, price: item.price });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['item', id] });
      qc.invalidateQueries({ queryKey: ['items'] });
      toast('抠图完成，已作为新图加入（原图保留，可在编辑中删除）', 'ok');
      setActive((res.item.images?.length ?? 1) - 1);
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  const quickPatch = useMutation({
    mutationFn: (patch: Partial<{
      boxId: number | null;
      status: ItemStatus;
      quantity: number;
      price: number | null;
      deposit: number | null;
      balance: number | null;
      dueMonth: string;
    }>) => {
      const current = query.data!.item;
      return api.items.update(current.id, buildItemUpdatePayload(current, patch));
    },
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: ['item', id] });
      qc.invalidateQueries({ queryKey: ['items'] });
      qc.invalidateQueries({ queryKey: ['boxes'] });
      qc.invalidateQueries({ queryKey: ['stats'] });
      qc.invalidateQueries({ queryKey: ['chain'] });
      if (vars.boxId !== undefined) {
        toast(vars.boxId ? '已移入新收纳盒 · 链上 MOVE 区块已生成' : '已移出盒子 · 链上 MOVE 区块已生成', 'ok');
      } else if (vars.status === 'owned' && vars.balance === 0) {
        toast('已结清尾款转为拥有 · 估值与链上区块已更新 ✦', 'ok');
      } else if (vars.quantity !== undefined) {
        toast(`持有数量已更新为 ×${vars.quantity}`, 'ok');
      } else if (vars.status) {
        toast(`状态已更新为「${STATUS_LABEL[vars.status]}」`, 'ok');
      }
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  if (query.isLoading) return <div className="flex justify-center py-24"><Spinner className="size-8" /></div>;
  if (query.isError || !query.data?.item) {
    return <EmptyState icon={<Gem size={26} />} title="找不到这件藏品" hint={query.isError ? String(query.error) : '可能已被注销。'} />;
  }

  const item = query.data.item;
  const images = item.images;
  const activeIdx = Math.min(active, Math.max(0, images.length - 1));
  const img = images[activeIdx];
  const accent = img?.palette?.[0] ?? '#5f78f0';
  const formInitial: ItemFormInitial = { ...item, tags: item.tags };

  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  };

  const copySwatch = async (hex: string) => {
    const ok = await copyTextToClipboard(hex);
    if (ok) {
      setCopiedHex(hex);
      setTimeout(() => setCopiedHex((prev) => (prev === hex ? null : prev)), 1500);
    }
    toast(ok ? `已复制 ${hex}` : '复制失败，请检查剪贴板权限', ok ? 'ok' : 'err');
  };

  const handleDownloadCard = async () => {
    if (cardBusy) return;
    setCardBusy(true);
    try {
      const blob = await generateShowcaseCardPng(item, accent);
      downloadShowcaseCard(blob, item);
      toast('展示卡 PNG 已生成并下载 ✦', 'ok');
    } catch (e) {
      toast((e as Error).message || '生成展示卡失败', 'err');
    } finally {
      setCardBusy(false);
    }
  };

  return (
    <div className="space-y-5" style={{ '--accent': accent } as React.CSSProperties}>
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <button
          type="button"
          onClick={goBack}
          className="btn-interactive flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
        >
          ← 返回档案目录
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/atelier?add=${item.id}`}
            viewTransition
            className="btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
          >
            <LayoutGrid size={13} aria-hidden="true" /> 送去摆阵
          </Link>
          <button
            type="button"
            onClick={handleDownloadCard}
            disabled={cardBusy}
            className="btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] disabled:opacity-50"
          >
            {cardBusy ? <Spinner className="size-3.5" label="正在生成展示卡" /> : <ImageDown size={14} aria-hidden="true" />}
            展示卡
          </button>
          <Link
            to={`/cert/${item.id}`}
            viewTransition
            className="btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--accent-text)] hover:bg-[var(--surface-inset)]"
          >
            <BadgeCheck size={14} aria-hidden="true" /> 确权证书
          </Link>
          {verified ? (
            <>
              <button
                type="button"
                onClick={() => setFormOpen(true)}
                className="btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              >
                <Pencil size={13} aria-hidden="true" /> 编辑
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                aria-label={`注销藏品 ${item.name}`}
                className="btn-interactive flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-xs font-bold text-rose-500 hover:border-rose-500/40 hover:bg-rose-500/10"
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('akasha:access'))}
              className="btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--ink-muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              <LockKeyhole size={13} aria-hidden="true" /> 验证后可编辑
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* 左：粘性标本摄影舞台 */}
        <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] shadow-xs lg:sticky lg:top-20 lg:self-start">
          <div className="relative">
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setActive((a) => (a - 1 + images.length) % images.length)}
                  aria-label="上一张"
                  className="glass btn-interactive absolute left-3 top-1/2 z-10 flex min-h-9 min-w-9 -translate-y-1/2 items-center justify-center rounded-lg p-2 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                ><ChevronLeft size={16} aria-hidden="true" /></button>
                <button
                  type="button"
                  onClick={() => setActive((a) => (a + 1) % images.length)}
                  aria-label="下一张"
                  className="glass btn-interactive absolute right-3 top-1/2 z-10 flex min-h-9 min-w-9 -translate-y-1/2 items-center justify-center rounded-lg p-2 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                ><ChevronRight size={16} aria-hidden="true" /></button>
                <span className="glass-dark absolute right-3 top-3 z-10 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                  {activeIdx + 1} / {images.length}
                </span>
              </>
            )}
            {img ? (
              <ParallaxImage
                key={img.id}
                src={img.url}
                alt={item.name}
                width={img.width}
                height={img.height}
                accent={accent}
                badges={[TYPE_LABEL[item.type], STATUS_LABEL[item.status]]}
                viewTransitionName="item-hero"
              />
            ) : (
              <div aria-hidden="true" className="flex h-72 items-center justify-center text-6xl">💠</div>
            )}
            {img && (
              <div className="absolute bottom-3 right-3 z-10 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  aria-label="全屏查看大图"
                  className="glass btn-interactive flex min-h-8 min-w-8 items-center justify-center rounded-lg p-1.5 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                >
                  <Maximize2 size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => cutout.mutate(activeIdx)}
                  disabled={cutout.isPending}
                  className="glass btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                >
                  {cutout.isPending ? <Spinner className="size-3.5" label="正在抠图" /> : <Scissors size={13} aria-hidden="true" />}
                  {cutout.isPending ? '抠图中…' : 'AI 抠图'}
                </button>
              </div>
            )}
          </div>

          {/* 缩略图条 */}
          {images.length > 1 && (
            <div ref={thumbsRef} className="hide-scrollbar scroll-fade-x flex gap-2 overflow-x-auto border-t border-[var(--border-subtle)] px-4 py-3">
              {images.map((im, i) => (
                <button
                  key={im.id}
                  type="button"
                  onClick={() => setActive(i)}
                  aria-label={`查看第 ${i + 1} 张图片`}
                  aria-current={i === activeIdx ? 'true' : undefined}
                  className={`btn-interactive relative size-15 shrink-0 overflow-hidden rounded-lg ring-2 ${
                    i === activeIdx
                      ? 'ring-[var(--accent-primary)]'
                      : 'ring-[var(--border-subtle)] hover:ring-[var(--border-strong)]'
                  }`}
                >
                  <img src={im.thumbUrl} alt="" width={60} height={60} className="size-full object-cover" loading="lazy" decoding="async" />
                  {im.url.includes('cutout') && (
                    <span className="glass-dark absolute bottom-0.5 right-0.5 rounded px-1 font-mono text-[8px] font-bold text-white">抠图</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {img && img.palette.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] px-4 py-3">
              <span className="font-mono text-[10px] font-bold tracking-wider text-[var(--ink-muted)]">PIGMENT INDEX</span>
              <div className="flex gap-1.5">
                {img.palette.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`复制色值 ${c}`}
                    onClick={() => copySwatch(c)}
                    className="btn-interactive flex size-5 items-center justify-center rounded-sm ring-1 ring-black/15 hover:scale-110"
                    style={{ background: c }}
                  >
                    {copiedHex === c && <Check size={10} className="text-white drop-shadow" aria-hidden="true" />}
                  </button>
                ))}
              </div>
              <span className="ml-auto font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">{img.width}×{img.height} · WebP</span>
            </div>
          )}
        </div>

        {/* 右：规格档案卡 */}
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center gap-1.5">
              <Tag>{TYPE_LABEL[item.type]}</Tag>
              <Tag color={item.status === 'wished' ? '#c2255c' : item.status === 'sold' ? '#64748b' : '#087f5b'}>{STATUS_LABEL[item.status]}</Tag>
              <Tag color="#b45309">{CONDITION_LABEL[item.condition]}</Tag>
              {(item.quantity ?? 1) > 1 && <Tag>复数 ×{item.quantity}</Tag>}
              <span className="archive-serial ml-auto rounded border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-0.5 text-[10px] font-bold text-[var(--ink-muted)]">
                NO.{String(item.id).padStart(4, '0')}
              </span>
            </div>
            <h1 className="page-title mt-3 font-black text-[var(--ink-primary)]">{item.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--ink-secondary)]">
              {item.series && (
                <Link to={`/?q=${encodeURIComponent(item.series)}`} className="hover:text-[var(--accent-text)] hover:underline">
                  {item.series}
                </Link>
              )}
              {item.character && (
                <Link to={`/shrines/${encodeURIComponent(item.character)}`} className="text-[var(--ink-muted)] hover:text-[var(--accent-text)] hover:underline">
                  ◈ {item.character}（神龛）
                </Link>
              )}
            </p>

            {verified && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold text-[var(--ink-muted)]">状态：</span>
                  {(Object.keys(STATUS_LABEL) as ItemStatus[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={quickPatch.isPending}
                      aria-pressed={item.status === s}
                      onClick={() => {
                        if (item.status !== s) quickPatch.mutate({ status: s });
                      }}
                      className={`btn-interactive rounded-md border px-2 py-1 text-[11px] font-bold transition ${
                        item.status === s
                          ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--canvas)]'
                          : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {STATUS_LABEL[s]}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5">
                  <span className="px-1.5 text-[10px] font-bold text-[var(--ink-muted)]">数量</span>
                  <button
                    type="button"
                    aria-label="减少持有数量"
                    disabled={quickPatch.isPending || (item.quantity ?? 1) <= 1}
                    onClick={() => quickPatch.mutate({ quantity: Math.max(1, (item.quantity ?? 1) - 1) })}
                    className="flex size-6 items-center justify-center rounded bg-[var(--surface-solid)] text-[var(--ink-primary)] disabled:opacity-40"
                  >
                    <Minus size={11} aria-hidden="true" />
                  </button>
                  <span className="min-w-6 text-center font-mono text-xs font-black tabular-nums">{item.quantity ?? 1}</span>
                  <button
                    type="button"
                    aria-label="增加持有数量"
                    disabled={quickPatch.isPending}
                    onClick={() => quickPatch.mutate({ quantity: (item.quantity ?? 1) + 1 })}
                    className="flex size-6 items-center justify-center rounded bg-[var(--surface-solid)] text-[var(--ink-primary)] disabled:opacity-40"
                  >
                    <Plus size={11} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            <dl className="mt-4 grid grid-cols-3 divide-x divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-sm">
              <div className="px-3 py-2.5">
                <dt className="font-mono text-[10px] font-bold text-[var(--ink-muted)]">
                  {(item.quantity ?? 1) > 1 ? `VALUATION (×${item.quantity})` : 'VALUATION'}
                </dt>
                <dd className="mt-0.5 font-mono font-black text-[var(--ink-primary)] tabular-nums">
                  {item.price != null ? fmtMoney(item.price * (item.quantity ?? 1), item.currency) : '—'}
                </dd>
              </div>
              <div className="px-3 py-2.5">
                <dt className="font-mono text-[10px] font-bold text-[var(--ink-muted)]">ACQUIRED</dt>
                <dd className="mt-0.5 font-mono font-bold text-[var(--ink-primary)] tabular-nums">{fmtDate(item.purchasedAt)}</dd>
              </div>
              <div className="px-3 py-2.5">
                <dt className="font-mono text-[10px] font-bold text-[var(--ink-muted)]">CATALOGED</dt>
                <dd className="mt-0.5 font-mono font-bold text-[var(--ink-primary)] tabular-nums">{fmtDate(item.createdAt)}</dd>
              </div>
            </dl>

            {/* 预售定尾款台账卡 */}
            {item.status === 'ordered' && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs">
                <div className="space-y-0.5">
                  <p className="font-mono text-[10px] font-bold tracking-wider text-amber-700 dark:text-amber-300">
                    PREORDER LEDGER · 预售追踪
                  </p>
                  <p className="font-mono text-xs font-bold text-[var(--ink-primary)] tabular-nums">
                    定金 {fmtMoney(item.deposit ?? null, item.currency)} · 待补尾款 {fmtMoney(item.balance ?? null, item.currency)}
                    {item.dueMonth ? ` · 预计 ${item.dueMonth}` : ''}
                  </p>
                </div>
                {verified && (
                  <button
                    type="button"
                    disabled={quickPatch.isPending}
                    onClick={() => {
                      const dep = item.deposit ?? 0;
                      const bal = item.balance ?? 0;
                      const mergedPrice = dep + bal > 0 ? dep + bal : item.price;
                      quickPatch.mutate({ status: 'owned', price: mergedPrice, balance: 0 });
                    }}
                    className="btn-interactive rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
                  >
                    ✓ 补款到货 · 转为拥有
                  </button>
                )}
              </div>
            )}

            {item.barcode && (
              <div className="mt-3 flex items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                <span>条形码</span>
                <code className="rounded bg-[var(--surface-inset)] px-2 py-0.5 font-mono text-[var(--ink-primary)]">{item.barcode}</code>
                <CopyButton text={item.barcode} label={`复制条形码 ${item.barcode}`} className="text-[var(--ink-muted)] hover:text-[var(--accent-text)]" />
              </div>
            )}
            {item.tags.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {item.tags.map((t) => (
                  <Link
                    key={t}
                    to={`/?q=${encodeURIComponent(t)}`}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent-text)] hover:border-[var(--border-strong)]"
                  >
                    #{t}
                  </Link>
                ))}
              </div>
            )}
            {item.notes && (
              <p className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ink-secondary)]">
                {item.notes}
              </p>
            )}
          </div>

          {/* 所在盒子与快捷移盒 */}
          <div className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-4 shadow-xs">
            <Link
              to={item.box ? `/boxes/${item.box.id}` : '/boxes'}
              viewTransition
              className="btn-interactive flex items-center gap-3.5"
            >
              {item.box && (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-1"
                  style={{ background: item.box.color ?? '#3b5bdb' }}
                />
              )}
              <span
                aria-hidden="true"
                className="ml-1 flex size-11 shrink-0 items-center justify-center rounded-lg border border-black/10 text-white"
                style={{ background: item.box?.color ?? 'var(--accent-primary)' }}
              >
                {item.box ? <Boxes size={19} /> : <Package size={19} />}
              </span>
              {item.box ? (
                <div className="min-w-0">
                  <p className="font-mono text-[10px] font-bold text-[var(--ink-muted)]">SHRINE LOCATION</p>
                  <p className="truncate text-sm font-black text-[var(--ink-primary)]">{item.box.name}</p>
                  <p className="flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                    <MapPin size={10} aria-hidden="true" />
                    <span className="font-mono">{item.box.code}</span>
                    {item.box.location && <span>· {item.box.location}</span>}
                  </p>
                </div>
              ) : (
                <div>
                  <p className="font-mono text-[10px] font-bold text-[var(--ink-muted)]">UNFILED</p>
                  <p className="text-sm font-black text-[var(--ink-secondary)]">尚未归盒 · 去收纳盒管理 →</p>
                </div>
              )}
            </Link>

            {verified && (
              <div className="mt-3 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                <label htmlFor={quickBoxId} className="shrink-0 text-[11px] font-bold text-[var(--ink-muted)]">
                  快捷移盒
                </label>
                <select
                  id={quickBoxId}
                  disabled={quickPatch.isPending}
                  value={item.boxId ?? ''}
                  onChange={(e) => {
                    const nextBox = e.target.value ? Number(e.target.value) : null;
                    if (nextBox !== item.boxId) quickPatch.mutate({ boxId: nextBox });
                  }}
                  className={`${selectCls} !py-1.5 !text-xs`}
                >
                  <option value="">未入盒</option>
                  {boxesQuery.data?.boxes.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}（{b.code}）</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* 链上履历 */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs">
            <div className="mb-3 flex items-center gap-1.5 text-xs font-black text-[var(--ink-secondary)]">
              <ScrollText size={14} className="text-[var(--accent-primary)]" aria-hidden="true" /> 链上履历
              <Link to={`/cert/${item.id}`} viewTransition className="ml-auto text-[11px] font-bold text-[var(--accent-text)] hover:underline">查看证书 →</Link>
            </div>
            <ol className="relative space-y-2.5 pl-4 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-[var(--border-strong)]">
              {item.history?.length ? item.history.map((b) => (
                <li key={b.id} className="relative flex items-center gap-2 text-[11px]">
                  <span
                    aria-hidden="true"
                    className="absolute -left-4 size-2.5 rounded-full border-2 border-[var(--surface-solid)] bg-[var(--accent-primary)]"
                  />
                  <span className="w-7 shrink-0 font-mono text-[var(--ink-muted)] tabular-nums">#{b.id}</span>
                  <Tag color={b.action === 'REGISTER' ? '#087f5b' : b.action === 'MOVE' ? '#b45309' : '#3b5bdb'}>
                    {ACTION_LABEL[b.action as keyof typeof ACTION_LABEL] ?? b.action}
                  </Tag>
                  <span className="font-mono text-[var(--ink-muted)]">{shortHash(b.hash)}</span>
                  <span className="ml-auto shrink-0 font-mono text-[var(--ink-muted)] tabular-nums">{fmtTime(b.created_at)}</span>
                </li>
              )) : <li className="text-xs text-[var(--ink-muted)]">没有链上记录。</li>}
            </ol>
          </div>
        </div>
      </div>

      <ItemForm open={formOpen} onClose={() => setFormOpen(false)} initial={formInitial} />
      <ConfirmDialog
        open={confirmOpen}
        title="注销藏品"
        message={`确定注销「${item.name}」？此操作会写入链上 RETIRE 区块，无法撤销。`}
        confirmLabel="确认注销"
        destructive
        pending={remove.isPending}
        onConfirm={() => { setConfirmOpen(false); remove.mutate(); }}
        onCancel={() => setConfirmOpen(false)}
      />

      {/* 全屏高清灯箱 */}
      <dialog
        ref={lightboxRef}
        {...({ closedby: 'any' } as Record<string, string>)}
        onClose={() => setLightboxOpen(false)}
        aria-label={`${item.name} 原图预览`}
        className="lens-hud no-print m-auto max-h-[92dvh] max-w-[94vw] overflow-hidden rounded-3xl border border-white/15 p-0 shadow-2xl backdrop:bg-black/80 backdrop:backdrop-blur-md"
      >
        {img && (
          <div className="relative flex flex-col items-center justify-center bg-black/90 p-3 sm:p-5">
            <div className="mb-2 flex w-full items-center justify-between gap-4 text-xs text-white/80">
              <span className="truncate font-bold">{item.name}</span>
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px] tabular-nums">
                  {activeIdx + 1}/{images.length} · {img.width}×{img.height}
                </span>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="关闭原图预览"
                  className="flex size-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="relative flex max-h-[78dvh] max-w-[88vw] items-center justify-center">
              {images.length > 1 && (
                <button
                  type="button"
                  onClick={() => setActive((a) => (a - 1 + images.length) % images.length)}
                  aria-label="上一张原图"
                  className="absolute left-2 z-10 flex size-10 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80"
                >
                  <ChevronLeft size={20} aria-hidden="true" />
                </button>
              )}
              <img
                src={img.url}
                alt={item.name}
                width={img.width}
                height={img.height}
                className="max-h-[76dvh] max-w-full rounded-2xl object-contain"
              />
              {images.length > 1 && (
                <button
                  type="button"
                  onClick={() => setActive((a) => (a + 1) % images.length)}
                  aria-label="下一张原图"
                  className="absolute right-2 z-10 flex size-10 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80"
                >
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
