import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Crown, ExternalLink, MapPin, Share2, Sparkles } from 'lucide-react';
import { api } from '../api';
import { fmtMoney, useVerified } from '../hooks';
import type { Item } from '../types';
import ItemCard from '../components/ItemCard';
import { EmptyState, Spinner, Tag, useToast } from '../components/ui';

interface ShrineGroup {
  key: string;
  seriesList: string[];
  items: Item[];
  totalQty: number;
  totalValue: number;
  boxes: Set<string>;
  palette: string[];
}

export default function Shrines() {
  const { name } = useParams();
  const decodedName = name ? decodeURIComponent(name) : null;
  const qc = useQueryClient();
  const toast = useToast();
  const { verified } = useVerified();
  const [showPriceShare, setShowPriceShare] = useState(false);

  const itemsQuery = useQuery({ queryKey: ['items', {}], queryFn: () => api.items.list({}) });

  const groups = useMemo<ShrineGroup[]>(() => {
    const map = new Map<string, ShrineGroup>();
    for (const it of itemsQuery.data?.items ?? []) {
      if (it.status === 'wished') continue;
      const key = (it.character || it.series || '独立档案').trim();
      const existing = map.get(key) ?? {
        key,
        seriesList: [],
        items: [],
        totalQty: 0,
        totalValue: 0,
        boxes: new Set<string>(),
        palette: [],
      };
      existing.items.push(it);
      const qty = Math.max(1, it.quantity ?? 1);
      existing.totalQty += qty;
      existing.totalValue += (it.price ?? 0) * qty;
      if (it.series && !existing.seriesList.includes(it.series)) existing.seriesList.push(it.series);
      if (it.box?.code) existing.boxes.add(it.box.code);
      for (const c of it.images[0]?.palette ?? []) {
        if (existing.palette.length < 5 && !existing.palette.includes(c)) existing.palette.push(c);
      }
      map.set(key, existing);
    }
    return [...map.values()].toSorted((a, b) => b.totalQty - a.totalQty || b.totalValue - a.totalValue);
  }, [itemsQuery.data]);

  const activeGroup = useMemo(
    () => (decodedName ? groups.find((g) => g.key === decodedName) ?? null : null),
    [decodedName, groups],
  );

  const shareShrine = useMutation({
    mutationFn: async (target: ShrineGroup) => {
      if (!verified) {
        window.dispatchEvent(new Event('akasha:access'));
        throw new Error('需要通过 Cloudflare Access 验证后生成分享');
      }
      return api.shares.create({
        title: `${target.key} · 角色特展神龛`,
        kind: 'shrine',
        targetRef: target.key,
        showPrice: showPriceShare,
      });
    },
    onSuccess: async (res) => {
      qc.invalidateQueries({ queryKey: ['shares'] });
      const url = `${location.origin}/s/${res.share.token}`;
      try {
        await navigator.clipboard.writeText(url);
        toast(`已复制角色神龛分享链接：/s/${res.share.token}`, 'ok');
      } catch {
        toast(`分享链接已生成：/s/${res.share.token}`, 'ok');
      }
    },
    onError: (e: Error) => toast(e.message, 'err'),
  });

  if (itemsQuery.isLoading) return <div className="flex justify-center py-24"><Spinner className="size-8" /></div>;

  if (decodedName) {
    if (!activeGroup) {
      return (
        <EmptyState
          icon={<Crown size={24} />}
          title={`未找到「${decodedName}」的神龛记录`}
          action={<Link to="/shrines" className="rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-bold text-white">返回角色墙</Link>}
        />
      );
    }

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
          <Link
            to="/shrines"
            className="btn-interactive rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
          >
            ← 全部角色墙
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
              <input
                type="checkbox"
                checked={showPriceShare}
                onChange={(e) => setShowPriceShare(e.target.checked)}
                className="size-3.5 accent-[var(--accent-primary)]"
              />
              分享页显示估值
            </label>
            <button
              type="button"
              disabled={shareShrine.isPending}
              onClick={() => shareShrine.mutate(activeGroup)}
              className="btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              <Share2 size={13} aria-hidden="true" /> 生成只读分享链接
            </button>
          </div>
        </div>

        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-mono text-[10px] font-bold tracking-[0.2em] text-[var(--accent-text)]">CHARACTER SHRINE</p>
              <h1 className="page-title mt-1 font-black text-[var(--ink-primary)]">{activeGroup.key}</h1>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                {activeGroup.seriesList.join(' / ') || '未归类作品'} · 共 {activeGroup.items.length} 款（含复数 {activeGroup.totalQty} 件）· 估值 {fmtMoney(activeGroup.totalValue)}
              </p>
            </div>

            {activeGroup.palette.length > 0 && (
              <div className="flex items-center gap-1.5">
                {activeGroup.palette.map((c, idx) => (
                  <span key={idx} className="size-5 rounded-sm ring-1 ring-black/15" style={{ background: c }} />
                ))}
              </div>
            )}
          </div>

          {activeGroup.boxes.size > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3 text-xs">
              <span className="font-mono text-[10px] font-bold text-[var(--ink-muted)]">DISTRIBUTED BOXES:</span>
              {[...activeGroup.boxes].map((code) => (
                <Link key={code} to={`/b/${code}`} className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--accent-text)] hover:border-[var(--border-strong)]">
                  <MapPin size={10} aria-hidden="true" /> {code}
                </Link>
              ))}
            </div>
          )}
        </section>

        <div className="akasha-specimen-grid">
          {activeGroup.items.map((item, i) => (
            <ItemCard key={item.id} item={item} index={i} compact />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono text-[10px] font-bold tracking-[0.22em] text-[var(--accent-text)]">
            03 / CHARACTER SHRINES
          </p>
          <h1 className="page-title mt-1 font-black tracking-tight text-[var(--ink-primary)]">
            角色神龛
            <span className="ml-2.5 align-baseline font-mono text-xs font-semibold tracking-wider text-[var(--ink-muted)]">
              CHARACTER WALL
            </span>
          </h1>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            按推/角色与 IP 作品自动聚合的专题神龛墙 · 一键生成脱敏只读特展链接发给同好。
          </p>
        </div>
        <Link
          to="/shares"
          className="btn-interactive flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)]"
        >
          <ExternalLink size={13} aria-hidden="true" /> 分享链接中心
        </Link>
      </div>

      {groups.length === 0 ? (
        <EmptyState icon={<Sparkles size={24} />} title="暂无已入库角色神龛" hint="登记藏品并填写角色名后，会自动聚合成角色神龛专题墙。" />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => {
            const thumbs = g.items.map((it) => it.images[0]?.thumbUrl).filter(Boolean).slice(0, 4);
            return (
              <article key={g.key} className="akasha-card flex flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] shadow-xs">
                <div className="grid aspect-[16/9] grid-cols-4 gap-0.5 border-b border-[var(--border-subtle)] bg-[var(--surface-inset)]">
                  {Array.from({ length: 4 }).map((_, idx) =>
                    thumbs[idx] ? (
                      <img key={idx} src={thumbs[idx]} alt="" className="size-full object-cover" loading="lazy" decoding="async" />
                    ) : (
                      <div key={idx} className="flex items-center justify-center bg-[var(--surface-inset)] text-lg opacity-40">💠</div>
                    ),
                  )}
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-black text-[var(--ink-primary)]">
                        <Link to={`/shrines/${encodeURIComponent(g.key)}`} viewTransition className="card-link">
                          {g.key}
                        </Link>
                      </h2>
                      <p className="truncate text-[11px] text-[var(--ink-muted)]">
                        {g.seriesList.slice(0, 2).join(' · ') || '独立角色档案'}
                      </p>
                    </div>
                    <Tag>{g.totalQty} 件</Tag>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-[11px]">
                    <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                      {g.items.length} 款 · {g.boxes.size} 个盒位
                    </span>
                    <div className="flex items-center gap-1">
                      {g.palette.slice(0, 4).map((c, i) => (
                        <span key={i} className="size-2.5 rounded-[2px] ring-1 ring-black/10" style={{ background: c }} />
                      ))}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
