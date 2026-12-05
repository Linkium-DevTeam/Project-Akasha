import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Archive,
  Boxes,
  ChartPie,
  Crown,
  Download,
  Gem,
  LayoutGrid,
  Palette,
  Plus,
  ScanLine,
  Search,
  Share2,
  Shuffle,
  SunMoon,
} from 'lucide-react';
import { api } from '../api';
import { ACCENT_MOODS, useAccentMood, useColorScheme } from '../lib/theme';
import { exportItemsCsv, exportItemsJson } from '../lib/export';
import { isImeComposingEnter } from '../lib/platform';
import { TYPE_LABEL } from '../types';
import { Modal, useToast } from './ui';

interface PaletteEntry {
  id: string;
  group: '动作' | '藏品' | '收纳盒';
  title: string;
  subtitle?: string;
  keywords: string;
  badge?: string;
  thumb?: string;
  swatch?: string;
  icon: React.ReactNode;
  run: () => void;
}

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchId = useId();
  const navigate = useNavigate();
  const toast = useToast();
  const { scheme, toggle: toggleScheme } = useColorScheme();
  const { accent, setAccent } = useAccentMood();

  const itemsQuery = useQuery({
    queryKey: ['items', {}],
    queryFn: () => api.items.list({}),
    enabled: open,
  });
  const boxesQuery = useQuery({
    queryKey: ['boxes'],
    queryFn: api.boxes.list,
    enabled: open,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    const onOpenCmd = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('akasha:cmdk', onOpenCmd);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('akasha:cmdk', onOpenCmd);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setQ('');
      setActiveIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const list: PaletteEntry[] = [];
    const items = itemsQuery.data?.items ?? [];
    const boxes = boxesQuery.data?.boxes ?? [];

    list.push(
      {
        id: 'act-new-item',
        group: '动作',
        title: '收录新藏品',
        subtitle: '打开藏品登记表单（支持拖拽/粘贴图片）',
        keywords: 'new item add create 登记 添加 藏品 谷子',
        icon: <Plus size={15} aria-hidden="true" />,
        run: () => { setOpen(false); navigate('/?new=1'); },
      },
      {
        id: 'act-new-box',
        group: '动作',
        title: '新建收纳盒',
        subtitle: '生成专属盒码与贴纸二维码',
        keywords: 'new box shrine create 新建 盒子 收纳盒',
        icon: <Archive size={15} aria-hidden="true" />,
        run: () => { setOpen(false); navigate('/boxes?new=1'); },
      },
      {
        id: 'act-spotlight',
        group: '动作',
        title: '随机抽取一件藏品展示',
        subtitle: items.length ? `从 ${items.length} 件档案中随机挑选` : '等待加载档案…',
        keywords: 'random spotlight gacha luck 随机 展示 抽选',
        icon: <Shuffle size={15} aria-hidden="true" />,
        run: () => {
          if (!items.length) {
            toast('虚无档案里还没有藏品', 'info');
            return;
          }
          const picked = items[Math.floor(Math.random() * items.length)];
          setOpen(false);
          navigate(`/items/${picked.id}`);
          toast(`✦ 今日展示：${picked.name}`, 'ok');
        },
      },
      {
        id: 'act-lens',
        group: '动作',
        title: '打开透镜扫码 (Aether Lens)',
        subtitle: '扫描盒码 / 条形码或拍照防吃重查库',
        keywords: 'lens qr barcode scan duplicate 透镜 扫码 二维码 查重',
        icon: <ScanLine size={15} aria-hidden="true" />,
        run: () => { setOpen(false); navigate('/lens'); },
      },
      {
        id: 'act-atelier',
        group: '动作',
        title: '进入痛包 / 谷美摆阵画布 (Atelier)',
        subtitle: '包型模板、复数一键排阵、自由拖拽与导图',
        keywords: 'atelier itabag layout canvas 摆阵 痛包 谷美 画布',
        icon: <LayoutGrid size={15} aria-hidden="true" />,
        run: () => { setOpen(false); navigate('/atelier'); },
      },
      {
        id: 'act-shrines',
        group: '动作',
        title: '浏览角色神龛墙 (Character Wall)',
        subtitle: '按角色与 IP 聚合浏览馆藏分布与色板',
        keywords: 'shrine character wall 角色 专题墙 神龛',
        icon: <Crown size={15} aria-hidden="true" />,
        run: () => { setOpen(false); navigate('/shrines'); },
      },
      {
        id: 'act-shares',
        group: '动作',
        title: '分享令牌与完整备份恢复',
        subtitle: '管理 /s/:token 脱敏展示页及 JSON 增量导入',
        keywords: 'share token backup restore import 分享 备份 恢复',
        icon: <Share2 size={15} aria-hidden="true" />,
        run: () => { setOpen(false); navigate('/shares'); },
      },
      {
        id: 'act-insights',
        group: '动作',
        title: '查看数据洞察',
        subtitle: '收藏价值、分布与个人收藏称号',
        keywords: 'insights stats chart 统计 洞察 图表',
        icon: <ChartPie size={15} aria-hidden="true" />,
        run: () => { setOpen(false); navigate('/insights'); },
      },
      {
        id: 'act-theme',
        group: '动作',
        title: scheme === 'dark' ? '切换到浅色瓷白模式' : '切换到深空观星模式',
        subtitle: '明暗外观切换',
        keywords: 'theme light dark mode 浅色 深色 夜间',
        icon: <SunMoon size={15} aria-hidden="true" />,
        run: () => { toggleScheme(); setOpen(false); },
      },
    );

    for (const m of ACCENT_MOODS) {
      list.push({
        id: `act-mood-${m.id}`,
        group: '动作',
        title: `切换氛围：${m.label} (${m.en})`,
        subtitle: accent === m.id ? '当前正在使用' : '切换全局强调色与星云底色',
        keywords: `mood accent color theme ${m.label} ${m.en} 氛围 主题色`,
        swatch: m.swatch,
        badge: accent === m.id ? '当前' : undefined,
        icon: <Palette size={15} aria-hidden="true" />,
        run: () => {
          setAccent(m.id);
          toast(`档案氛围已切换为「${m.label}」`, 'ok');
          setOpen(false);
        },
      });
    }

    if (items.length > 0) {
      list.push(
        {
          id: 'act-csv',
          group: '动作',
          title: '导出全部藏品为 CSV 表格',
          subtitle: `包含 ${items.length} 件档案（Excel 兼容 UTF-8 BOM）`,
          keywords: 'export csv excel 导出 表格',
          icon: <Download size={15} aria-hidden="true" />,
          run: () => { exportItemsCsv(items); toast(`已导出 ${items.length} 条 CSV`, 'ok'); setOpen(false); },
        },
        {
          id: 'act-json',
          group: '动作',
          title: '导出全部藏品为 JSON 备份',
          subtitle: `完整结构化数据 (${items.length} 件)`,
          keywords: 'export json backup 导出 备份',
          icon: <Download size={15} aria-hidden="true" />,
          run: () => { exportItemsJson(items); toast(`已导出 ${items.length} 条 JSON`, 'ok'); setOpen(false); },
        },
      );
    }

    const needle = q.trim().toLowerCase();
    const matchText = (hay: string) => {
      if (!needle) return true;
      return needle.split(/\s+/).every((part) => hay.toLowerCase().includes(part));
    };

    const matchedActions = list.filter((e) => matchText(`${e.title} ${e.subtitle ?? ''} ${e.keywords}`));
    const matchedItems = items
      .filter((it) =>
        matchText(
          `${it.name} ${it.series} ${it.character} ${it.barcode} ${it.tags.join(' ')} ${it.box?.code ?? ''} ${it.box?.name ?? ''} no.${String(it.id).padStart(4, '0')}`,
        ),
      )
      .slice(0, needle ? 8 : 5)
      .map<PaletteEntry>((it) => ({
        id: `item-${it.id}`,
        group: '藏品',
        title: it.name,
        subtitle: [it.character || it.series, TYPE_LABEL[it.type], it.box ? `盒 ${it.box.code}` : '未入盒']
          .filter(Boolean)
          .join(' · '),
        keywords: '',
        badge: `NO.${String(it.id).padStart(4, '0')}`,
        thumb: it.images[0]?.thumbUrl,
        icon: <Gem size={15} aria-hidden="true" />,
        run: () => { setOpen(false); navigate(`/items/${it.id}`); },
      }));

    const matchedBoxes = boxes
      .filter((b) => matchText(`${b.code} ${b.name} ${b.location}`))
      .slice(0, needle ? 5 : 3)
      .map<PaletteEntry>((b) => ({
        id: `box-${b.id}`,
        group: '收纳盒',
        title: b.name,
        subtitle: `${b.code}${b.location ? ` · ${b.location}` : ''} · ${b.count} 件`,
        keywords: '',
        swatch: b.color,
        icon: <Boxes size={15} aria-hidden="true" />,
        run: () => { setOpen(false); navigate(`/boxes/${b.id}`); },
      }));

    return needle
      ? [...matchedItems, ...matchedBoxes, ...matchedActions]
      : [...matchedActions.slice(0, 6), ...matchedItems, ...matchedBoxes, ...matchedActions.slice(6)];
  }, [itemsQuery.data, boxesQuery.data, q, scheme, accent, navigate, toast, toggleScheme, setAccent]);

  const clampedIdx = entries.length ? Math.min(activeIdx, entries.length - 1) : 0;

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-idx="${clampedIdx}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [clampedIdx]);

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposingEnter(e.nativeEvent)) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (entries.length) setActiveIdx((i) => (i + 1) % entries.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (entries.length) setActiveIdx((i) => (i - 1 + entries.length) % entries.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      entries[clampedIdx]?.run();
    }
  };

  return (
    <Modal open={open} onClose={() => setOpen(false)} title="快速检索与指令面板" wide>
      <div className="space-y-3">
        <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-inset)] px-3.5 py-2.5">
          <Search size={16} className="shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
          <label htmlFor={searchId} className="visually-hidden">搜索藏品、收纳盒或命令</label>
          <input
            ref={inputRef}
            id={searchId}
            type="search"
            value={q}
            onChange={(e) => { setQ(e.target.value); setActiveIdx(0); }}
            onKeyDown={onInputKeyDown}
            placeholder="输入藏品名 / 角色 / 盒码，或检索快捷动作…"
            className="w-full min-w-0 bg-transparent text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus-visible:outline-none"
          />
          <kbd className="hidden shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--ink-muted)] sm:inline">
            ESC
          </kbd>
        </div>

        <div ref={listRef} className="max-h-[52dvh] space-y-1 overflow-y-auto pr-0.5">
          {entries.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--ink-muted)]">没有匹配的藏品、盒子或动作。</p>
          ) : (
            entries.map((entry, idx) => {
              const selected = idx === clampedIdx;
              const prevGroup = idx > 0 ? entries[idx - 1].group : null;
              return (
                <div key={entry.id}>
                  {entry.group !== prevGroup && (
                    <p className="px-2 pb-1 pt-2 text-[10px] font-extrabold tracking-wider text-[var(--ink-muted)]">
                      {entry.group}
                    </p>
                  )}
                  <button
                    type="button"
                    data-idx={idx}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={entry.run}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${
                      selected
                        ? 'bg-[var(--surface-inset)] text-[var(--accent-text)] ring-1 ring-[var(--border-strong)]'
                        : 'text-[var(--ink-primary)] hover:bg-[var(--surface-inset)]'
                    }`}
                  >
                    {entry.thumb ? (
                      <img
                        src={entry.thumb}
                        alt=""
                        width={32}
                        height={32}
                        className="size-8 shrink-0 rounded-lg object-cover ring-1 ring-[var(--border-subtle)]"
                      />
                    ) : (
                      <span
                        className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--accent-primary)]"
                        style={entry.swatch ? { color: entry.swatch } : undefined}
                      >
                        {entry.swatch ? (
                          <span className="size-3.5 rounded-full" style={{ background: entry.swatch }} />
                        ) : (
                          entry.icon
                        )}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold">{entry.title}</p>
                      {entry.subtitle && (
                        <p className="truncate text-[11px] text-[var(--ink-muted)]">{entry.subtitle}</p>
                      )}
                    </div>
                    {entry.badge && (
                      <span className="archive-serial shrink-0 rounded-md bg-[var(--surface-solid)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--ink-muted)] ring-1 ring-[var(--border-subtle)]">
                        {entry.badge}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <p className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-[10px] text-[var(--ink-muted)]">
          <span>↑↓ 选择 · Enter 执行 · Esc 关闭</span>
          <span className="font-mono">⌘K / Ctrl+K 随时呼出</span>
        </p>
      </div>
    </Modal>
  );
}
