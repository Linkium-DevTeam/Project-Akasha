import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { BadgeCheck, ChartPie, Crown, ScrollText } from 'lucide-react';
import { api } from '../api';
import { fmtMoney } from '../hooks';
import { STATUS_LABEL, TYPE_LABEL, type Item, type ItemType } from '../types';
import { Spinner } from '../components/ui';

const TYPE_COLORS: Record<string, string> = {
  badge: '#5f78f0', standee: '#e860a8', acrylic: '#0ea5b7',
  plush: '#f59e0b', card: '#8b5cf6', other: '#64748b',
};

const STATUS_BAR_COLORS: Record<string, string> = {
  owned: 'linear-gradient(90deg,#5f78f0,#819af8)',
  wished: '#f178b8',
  ordered: '#f59e0b',
  sold: '#94a3b8',
};

const STATUS_DOT_COLORS: Record<string, string> = {
  owned: '#5f78f0',
  wished: '#f178b8',
  ordered: '#f59e0b',
  sold: '#94a3b8',
};

export default function Insights() {
  const items = useQuery({ queryKey: ['items', 'insights'], queryFn: () => api.items.list({}) });
  const chain = useQuery({ queryKey: ['chainVerify'], queryFn: api.chain.verify });

  const data = useMemo(() => {
    const list: Item[] = items.data?.items ?? [];
    const owned = list.filter((i) => i.status !== 'wished');
    const byType = new Map<ItemType, { count: number; qty: number; value: number }>();
    const byStatus = new Map<string, number>();
    const byMonth = new Map<string, number>();
    const bySeries = new Map<string, { count: number; qty: number; value: number }>();
    const preorders = list.filter((i) => i.status === 'ordered');

    for (const it of list) {
      const qty = Math.max(1, it.quantity ?? 1);
      const unit = it.price ?? 0;
      const subtotal = unit * qty;
      const t = byType.get(it.type) ?? { count: 0, qty: 0, value: 0 };
      t.count++;
      t.qty += qty;
      t.value += subtotal;
      byType.set(it.type, t);
      byStatus.set(it.status, (byStatus.get(it.status) ?? 0) + 1);

      const month = (it.purchasedAt || it.createdAt).slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(month)) byMonth.set(month, (byMonth.get(month) ?? 0) + 1);

      const key = it.series || '未填写系列';
      const s = bySeries.get(key) ?? { count: 0, qty: 0, value: 0 };
      s.count++;
      s.qty += qty;
      s.value += subtotal;
      bySeries.set(key, s);
    }

    const months: Array<{ month: string; count: number }> = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({ month: m, count: byMonth.get(m) ?? 0 });
    }

    const totalValue = owned.reduce((s, i) => s + (i.price ?? 0) * (i.quantity ?? 1), 0);
    const totalQty = list.reduce((s, i) => s + (i.quantity ?? 1), 0);
    const ownedQty = owned.reduce((s, i) => s + (i.quantity ?? 1), 0);
    const pendingBalance = preorders.reduce((s, i) => s + (i.balance ?? 0) * (i.quantity ?? 1), 0);
    const boxedCount = list.filter((i) => !!i.box).length;
    const sortedTypes = [...byType.entries()].sort((a, b) => b[1].count - a[1].count);
    const topSeries = [...bySeries.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, 6);

    const rank =
      totalQty >= 60
        ? '阿卡夏大图书馆长'
        : totalQty >= 25
          ? '虚实秘境守护者'
          : totalQty >= 8
            ? '星海策展人'
            : '虚无初见旅人';

    return {
      total: list.length,
      totalQty,
      totalValue,
      pendingBalance,
      preorders: preorders.toSorted((a, b) => (a.dueMonth || '9999').localeCompare(b.dueMonth || '9999')),
      avg: ownedQty ? totalValue / ownedQty : 0,
      boxedCount,
      boxedPct: list.length > 0 ? Math.round((boxedCount / list.length) * 100) : 0,
      rank,
      topType: sortedTypes[0]?.[0],
      favSeries: topSeries.find(([name]) => name !== '未填写系列')?.[0],
      types: sortedTypes,
      statuses: [...byStatus.entries()],
      months,
      series: topSeries,
      images: list.reduce((s, i) => s + i.images.length, 0),
    };
  }, [items.data]);

  if (items.isLoading) return <div className="flex justify-center py-24"><Spinner className="size-8" /></div>;

  const maxMonth = Math.max(1, ...data.months.map((m) => m.count));
  const maxType = Math.max(1, ...(data.types.map(([, v]) => v.count) ?? [1]));

  return (
    <div className="space-y-5">
      <div className="border-b border-[var(--border-subtle)] pb-4">
        <p className="font-mono text-[10px] font-bold tracking-[0.22em] text-[var(--accent-text)]">
          04 / ARCHIVE ANALYTICS
        </p>
        <h1 className="page-title mt-1 font-black tracking-tight text-[var(--ink-primary)]">
          数据洞察
          <span className="ml-2.5 align-baseline font-mono text-xs font-semibold tracking-wider text-[var(--ink-muted)]">
            INSIGHTS
          </span>
        </h1>
        <p className="mt-1 text-xs text-[var(--ink-muted)]">本机实时聚合分析 · 点击品类或系列可直接下钻检索档案。</p>
      </div>

      {/* 虚实档案称号 */}
      <section className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-inset)] text-[var(--accent-primary)]">
              <Crown size={20} aria-hidden="true" />
            </span>
            <div>
              <p className="font-mono text-[10px] font-bold tracking-wider text-[var(--ink-muted)]">COLLECTOR PERSONA · 馆藏头衔</p>
              <h2 className="text-lg font-black text-[var(--ink-primary)]">{data.rank}</h2>
              <p className="text-xs text-[var(--ink-secondary)]">
                {data.topType ? `主攻「${TYPE_LABEL[data.topType] ?? data.topType}」` : '尚未确立主攻品类'}
                {data.favSeries ? ` · 核心系列「${data.favSeries}」` : ''}
              </p>
            </div>
          </div>

          <div className="min-w-48 flex-1 sm:max-w-xs">
            <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
              <span className="text-[var(--ink-muted)]">实体入盒率</span>
              <span className="font-mono text-[var(--accent-text)] tabular-nums">
                {data.boxedCount}/{data.total} ({data.boxedPct}%)
              </span>
            </div>
            <progress
              className="akasha-progress block h-2 w-full"
              value={data.boxedCount}
              max={Math.max(1, data.total)}
              aria-label="实体藏品入盒率"
            />
          </div>
        </div>
      </section>

      {/* 总览 */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Overview
          label="藏品总量"
          value={`${data.total} 款`}
          sub={`含复数 ${data.totalQty} 件 · 照片 ${data.images} 张`}
        />
        <Overview
          label="馆藏总估值"
          value={fmtMoney(data.totalValue)}
          sub={data.pendingBalance > 0 ? `另有待补尾款 ${fmtMoney(data.pendingBalance)}` : '按单价 × 数量'}
          accent
        />
        <Overview label="单件均价" value={fmtMoney(Math.round(data.avg * 100) / 100)} sub="按已拥有件数" />
        <Overview
          label="链上区块"
          value={`${chain.data?.count ?? '—'} 块`}
          sub={chain.data?.valid ? '校验有效' : '校验异常'}
          action={
            <Link to="/chain" viewTransition className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-bold text-[var(--accent-text)] hover:underline">
              <ScrollText size={10} aria-hidden="true" /> 查看账本
            </Link>
          }
        />
      </div>

      {/* 待补款预售清单 */}
      {data.preorders.length > 0 && (
        <section className="rounded-xl border border-amber-500/35 bg-[var(--surface-solid)] p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-black text-[var(--ink-primary)]">
              预售尾款待办 ({data.preorders.length} 笔)
            </h2>
            <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400 tabular-nums">
              待补总额 {fmtMoney(data.pendingBalance)}
            </span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.preorders.map((p) => (
              <Link
                key={p.id}
                to={`/items/${p.id}`}
                viewTransition
                className="flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs hover:border-[var(--border-strong)]"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold text-[var(--ink-primary)]">{p.name}</p>
                  <p className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                    {p.dueMonth || '待定'} · 尾款 {fmtMoney(p.balance ?? null, p.currency)}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* 类型分布 */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs">
          <h2 className="flex items-center gap-1.5 text-sm font-black text-[var(--ink-secondary)]">
            <ChartPie size={14} className="text-[var(--accent-primary)]" aria-hidden="true" /> 类型分布
          </h2>
          <div className="mt-4 space-y-3">
            {data.types.map(([type, v], i) => {
              const share = data.total > 0 ? Math.round((v.count / data.total) * 100) : 0;
              return (
                <Link
                  key={type}
                  to={`/?type=${encodeURIComponent(type)}`}
                  viewTransition
                  className="group block rounded-xl p-1.5 -mx-1.5 transition hover:bg-[var(--surface-inset)]"
                >
                  <div className="mb-1 flex items-baseline justify-between text-[11px]">
                    <span className="font-bold text-[var(--ink-primary)] group-hover:text-[var(--accent-text)]">
                      {TYPE_LABEL[type] ?? type}
                    </span>
                    <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                      {v.count} 件（{share}%）· {fmtMoney(v.value)}
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-[var(--surface-inset)]">
                    <motion.div
                      className="h-full rounded-full"
                      initial={{ width: 0 }}
                      animate={{ width: `${(v.count / maxType) * 100}%` }}
                      transition={{ delay: i * 0.06, duration: 0.6, ease: 'easeOut' }}
                      style={{ background: `linear-gradient(90deg, ${TYPE_COLORS[type] ?? '#5f78f0'}, ${TYPE_COLORS[type] ?? '#5f78f0'}99)` }}
                    />
                  </div>
                </Link>
              );
            })}
            {data.types.length === 0 && <p className="text-xs text-[var(--ink-muted)]">还没有数据。</p>}
          </div>
        </section>

        {/* 月度趋势 */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs">
          <h2 className="text-sm font-black text-[var(--ink-secondary)]">近 12 个月收录趋势</h2>
          <div className="mt-4 flex h-40 items-end gap-1.5">
            {data.months.map((m, i) => (
              <div key={m.month} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                <span
                  className={`text-[9px] font-bold text-[var(--accent-text)] tabular-nums transition ${
                    m.count > 0 ? 'opacity-80 group-hover:opacity-100' : 'opacity-0'
                  }`}
                >
                  {m.count}
                </span>
                <motion.div
                  className="w-full rounded-t bg-[var(--accent-primary)] opacity-80"
                  initial={{ height: 0 }}
                  animate={{ height: `${Math.max(4, (m.count / maxMonth) * 78)}%` }}
                  transition={{ delay: i * 0.03, duration: 0.5, ease: 'easeOut' }}
                  aria-label={`${m.month} 收录 ${m.count} 件`}
                />
                <span className="w-full truncate text-center font-mono text-[9px] text-[var(--ink-muted)] tabular-nums">
                  {m.month.slice(5)}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* 系列 Top */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs">
          <h2 className="text-sm font-black text-[var(--ink-secondary)]">系列价值 Top 6</h2>
          <ol className="mt-4 space-y-2.5">
            {data.series.map(([name, v], i) => {
              const content = (
                <>
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-lg text-[10px] font-black tabular-nums ${
                      i === 0
                        ? 'bg-gradient-to-br from-amber-400 to-orange-500 text-white'
                        : 'bg-[var(--surface-solid)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-bold text-[var(--ink-primary)]">{name}</span>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">{v.count} 件</span>
                  <span className="w-20 shrink-0 text-right font-black text-[var(--accent-text)] tabular-nums">{fmtMoney(v.value)}</span>
                </>
              );
              return (
                <li key={name}>
                  {name === '未填写系列' ? (
                    <div className="flex items-center gap-2.5 rounded-xl bg-[var(--surface-inset)] px-2.5 py-2 text-xs">
                      {content}
                    </div>
                  ) : (
                    <Link
                      to={`/?q=${encodeURIComponent(name)}`}
                      viewTransition
                      className="flex items-center gap-2.5 rounded-xl bg-[var(--surface-inset)] px-2.5 py-2 text-xs transition hover:ring-1 hover:ring-[var(--border-strong)]"
                    >
                      {content}
                    </Link>
                  )}
                </li>
              );
            })}
            {data.series.length === 0 && <li className="text-xs text-[var(--ink-muted)]">还没有数据。</li>}
          </ol>
        </section>

        {/* 状态分布 */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-5 shadow-xs">
          <h2 className="text-sm font-black text-[var(--ink-secondary)]">状态构成</h2>
          <div className="mt-4 flex h-4 overflow-hidden rounded-full bg-[var(--surface-inset)]">
            {data.statuses.map(([status, count]) => (
              <motion.div
                key={status}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                style={{
                  originX: 0,
                  flexGrow: count,
                  background: STATUS_BAR_COLORS[status] ?? '#5f78f0',
                }}
                className="h-full"
                aria-label={`${STATUS_LABEL[status as keyof typeof STATUS_LABEL] ?? status} ${count} 件`}
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
            {data.statuses.map(([status, count]) => {
              const pct = data.total > 0 ? Math.round((count / data.total) * 100) : 0;
              return (
                <span key={status} className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full"
                    style={{ background: STATUS_DOT_COLORS[status] ?? '#5f78f0' }}
                  />
                  {STATUS_LABEL[status as keyof typeof STATUS_LABEL] ?? status}
                  <b className="font-mono text-[var(--ink-primary)] tabular-nums">{count}</b>
                  <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">({pct}%)</span>
                </span>
              );
            })}
          </div>
          <p className="mt-4 flex items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--ink-muted)]">
            <BadgeCheck size={12} className="shrink-0 text-emerald-500" aria-hidden="true" />
            所有数据由哈希链背书，分析基于本机实时聚合，不上传任何统计服务。
          </p>
        </section>
      </div>
    </div>
  );
}

function Overview({ label, value, sub, accent, action }: {
  label: string; value: string; sub?: string; accent?: boolean; action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-4 shadow-xs">
      <p className="text-[10px] font-bold text-[var(--ink-muted)]">{label}</p>
      <p className={`mt-1 font-mono text-xl font-black tabular-nums ${accent ? 'text-[var(--accent-text)]' : 'text-[var(--ink-primary)]'}`}>{value}</p>
      {sub && <p className="text-[10px] text-[var(--ink-muted)]">{sub}</p>}
      {action}
    </div>
  );
}
