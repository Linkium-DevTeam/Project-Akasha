import { Link, useViewTransitionState } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Check, MapPin } from 'lucide-react';
import type { Item } from '../types';
import { STATUS_LABEL, TYPE_LABEL } from '../types';
import { fmtMoney } from '../hooks';

interface ItemCardProps {
  item: Item;
  index?: number;
  compact?: boolean;
  showPrice?: boolean;
  readOnly?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: number) => void;
}

export default function ItemCard({
  item,
  index = 0,
  compact = false,
  showPrice = false,
  readOnly = false,
  selectable = false,
  selected = false,
  onToggleSelect,
}: ItemCardProps) {
  const img = item.images[0];
  const palette = img?.palette ?? [];
  const accent = palette[0] ?? 'var(--accent-primary)';
  const isLcpCandidate = index < 2;
  const isBelowFold = index >= 6;
  const to = `/items/${item.id}`;
  const isTransitioning = useViewTransitionState(to);
  const serial = `NO.${String(item.id).padStart(4, '0')}`;

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.25, delay: Math.min(index * 0.025, 0.25) }}
      className={`akasha-card akasha-specimen holo-foil ${
        isBelowFold ? 'deferred-card' : ''
      } ${selected ? 'ring-2 ring-[var(--accent-primary)]' : ''}`}
    >
      {/* Region 1: 原始标本影像（不覆盖商业角标，保持画面纯净） */}
      {img ? (
        <img
          src={img.thumbUrl}
          alt={item.name}
          width={img.width}
          height={img.height}
          loading={isLcpCandidate ? undefined : 'lazy'}
          fetchPriority={index === 0 ? 'high' : undefined}
          decoding="async"
          style={{
            aspectRatio: compact ? undefined : `${img.width} / ${img.height}`,
            viewTransitionName: isTransitioning && !selectable ? 'item-hero' : undefined,
          }}
        />
      ) : (
        <div
          aria-hidden="true"
          className="media flex items-center justify-center text-3xl text-[var(--ink-muted)]"
          style={{ aspectRatio: compact ? undefined : '3 / 4' }}
        >
          💠
        </div>
      )}

      {/* Region 2: 档案编目头 + 主链接 */}
      <header className="flex flex-col gap-1">
        <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-[var(--ink-muted)]">
          {selectable && (
            <span
              aria-hidden="true"
              className={`flex size-4 shrink-0 items-center justify-center rounded border transition ${
                selected
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                  : 'border-[var(--border-strong)] bg-[var(--surface-inset)] text-transparent'
              }`}
            >
              <Check size={10} strokeWidth={3} />
            </span>
          )}
          <span className="archive-serial font-bold">{serial}</span>
          {(item.quantity ?? 1) > 1 && (
            <span className="rounded bg-[var(--surface-inset)] px-1 font-bold text-[var(--accent-text)] tabular-nums">
              ×{item.quantity}
            </span>
          )}
          {item.status !== 'owned' && (
            <span className="text-[var(--accent-text)]">· {STATUS_LABEL[item.status]}</span>
          )}
          {item.images.length > 1 && (
            <span className="tabular-nums">· {item.images.length}P</span>
          )}
          {palette.length > 0 && (
            <span aria-hidden="true" className="ml-auto flex items-center gap-0.5">
              {palette.slice(0, 4).map((c, i) => (
                <span key={i} className="size-2 rounded-[2px] ring-1 ring-black/10" style={{ background: c }} />
              ))}
            </span>
          )}
        </div>

        <h2 className="akasha-card-title font-bold leading-snug text-[var(--ink-primary)]">
          {selectable ? (
            <button
              type="button"
              aria-pressed={selected}
              onClick={() => onToggleSelect?.(item.id)}
              className="card-select-hit block w-full truncate text-left"
            >
              {item.name}
            </button>
          ) : readOnly ? (
            <span className="block truncate">{item.name}</span>
          ) : (
            <Link to={to} viewTransition className="card-link block truncate">
              {item.name}
            </Link>
          )}
        </h2>
      </header>

      {/* Region 3: 所属作品 / 角色 */}
      <p className="truncate text-xs text-[var(--ink-secondary)]">
        {item.character || item.series || '独立归档藏品'}
      </p>

      {/* Region 4: 馆藏索引页脚（类别 + 物理盒位；非市集标价） */}
      <footer className="flex items-center justify-between gap-2 font-mono text-[10px]">
        <span
          className="shrink-0 rounded border px-1.5 py-0.5 font-sans text-[10px] font-semibold"
          style={{
            background: `color-mix(in oklab, ${accent} 10%, transparent)`,
            borderColor: `color-mix(in oklab, ${accent} 24%, transparent)`,
            color: 'var(--ink-primary)',
          }}
        >
          {TYPE_LABEL[item.type]}
        </span>

        {showPrice ? (
          <span className="truncate font-bold text-[var(--ink-secondary)] tabular-nums">
            {fmtMoney(item.price, item.currency)}
            {(item.quantity ?? 1) > 1 && item.price != null ? `×${item.quantity}` : ''}
          </span>
        ) : item.status === 'ordered' && item.balance != null && item.balance > 0 ? (
          <span className="truncate font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            补款 {fmtMoney(item.balance, item.currency)}
          </span>
        ) : item.box ? (
          <span className="flex min-w-0 items-center gap-1 text-[var(--ink-muted)]">
            <MapPin size={10} className="shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <span className="truncate font-semibold tracking-wider text-[var(--ink-primary)]">{item.box.code}</span>
          </span>
        ) : (
          <span className="tracking-wider text-[var(--ink-muted)]">UNFILED</span>
        )}
      </footer>
    </motion.article>
  );
}
