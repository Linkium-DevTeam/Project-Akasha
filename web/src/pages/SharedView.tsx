import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Eye, Gem, MapPin, Moon, ShieldCheck, Sun } from 'lucide-react';
import { api } from '../api';
import { fmtDate, fmtMoney } from '../hooks';
import { useColorScheme } from '../lib/theme';
import ItemCard from '../components/ItemCard';
import { EmptyState, Spinner, Tag } from '../components/ui';

export default function SharedView() {
  const { token } = useParams();
  const { scheme, toggle } = useColorScheme();
  const query = useQuery({
    queryKey: ['shared-showcase', token],
    queryFn: () => api.shares.getPublic(token!),
    enabled: !!token,
    retry: false,
  });

  if (query.isLoading) {
    return <div className="flex min-h-dvh items-center justify-center"><Spinner className="size-8" /></div>;
  }

  if (query.isError || !query.data) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState
          icon={<Eye size={24} />}
          title="展示页不可访问"
          hint={query.isError ? (query.error as Error).message : '该分享链接已过期或被撤回。'}
        />
      </div>
    );
  }

  const { share, box, layout, items } = query.data;
  const totalQty = items.reduce((s, it) => s + Math.max(1, it.quantity ?? 1), 0);
  const totalVal = items.reduce((s, it) => s + (it.price ?? 0) * Math.max(1, it.quantity ?? 1), 0);

  return (
    <div className="min-h-dvh pb-16">
      <div className="akasha-bg" aria-hidden="true" />

      <header className="border-b border-[var(--border-subtle)] bg-[var(--surface-1-stuck)] backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 md:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-solid)] text-[var(--accent-primary)]">
              <Gem size={15} aria-hidden="true" />
            </span>
            <div>
              <p className="font-mono text-xs font-black tracking-[0.2em] text-[var(--ink-primary)]">AKASHA SHOWCASE</p>
              <p className="font-mono text-[9px] text-[var(--ink-muted)]">PUBLIC READ-ONLY EXHIBITION</p>
            </div>
          </div>

          <button
            type="button"
            onClick={toggle}
            aria-label={scheme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
            className="btn-interactive flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)]"
          >
            {scheme === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pt-6 md:px-6">
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Tag>只读特展</Tag>
                <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                  签发于 {fmtDate(share.createdAt)}
                </span>
              </div>
              <h1 className="page-title mt-2 font-black text-[var(--ink-primary)]">{share.title}</h1>
              {box && (
                <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                  <MapPin size={12} aria-hidden="true" />
                  <span className="font-mono font-bold text-[var(--ink-primary)]">{box.code}</span>
                  <span>· {box.name}</span>
                  {box.location && <span>· {box.location}</span>}
                </p>
              )}
            </div>

            <div className="flex gap-4 font-mono text-xs">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
                <p className="text-[9px] font-bold text-[var(--ink-muted)]">EXHIBITS</p>
                <p className="font-black text-[var(--ink-primary)] tabular-nums">{items.length} 款 / {totalQty} 件</p>
              </div>
              {share.showPrice && (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
                  <p className="text-[9px] font-bold text-[var(--ink-muted)]">VALUATION</p>
                  <p className="font-black text-[var(--accent-text)] tabular-nums">{fmtMoney(totalVal)}</p>
                </div>
              )}
            </div>
          </div>

          <p className="mt-3 flex items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--ink-muted)]">
            <ShieldCheck size={13} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            隐私脱敏模式已开启：私人备注、购买渠道、定金/尾款与盒内隐私内容已由服务端过滤，不对外可见。
          </p>
        </section>

        {/* 如果是痛包/摆阵方案，渲染还原画布 */}
        {layout && (
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-4 shadow-xs">
            <div
              className="relative mx-auto w-full max-w-3xl overflow-hidden rounded-lg border border-black/15"
              style={{
                aspectRatio: `${layout.canvasW} / ${layout.canvasH}`,
                backgroundColor: layout.bgColor,
              }}
            >
              {layout.placements.map((p) => (
                <div
                  key={p.uid}
                  className="absolute -translate-x-1/2 -translate-y-1/2 overflow-hidden"
                  style={{
                    left: `${p.x}%`,
                    top: `${p.y}%`,
                    width: `${(p.size / layout.canvasW) * 100}%`,
                    aspectRatio: p.shape === 'raw' ? undefined : '1 / 1',
                    zIndex: p.zIndex,
                    transform: `rotate(${p.rotation}deg)`,
                    borderRadius: p.shape === 'circle' ? '9999px' : p.shape === 'rounded' ? '12px' : '0px',
                  }}
                >
                  <img
                    src={p.imgUrl}
                    alt={p.label}
                    className={`block w-full ${p.shape === 'raw' ? 'h-auto object-contain' : 'h-full object-cover'}`}
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        <section>
          <h2 className="mb-3 font-mono text-xs font-bold tracking-wider text-[var(--ink-secondary)]">
            SPECIMEN INDEX · 展品清单
          </h2>
          <div className="akasha-specimen-grid">
            {items.map((it, i) => (
              <ItemCard key={it.id} item={it} index={i} compact readOnly showPrice={share.showPrice} />
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
