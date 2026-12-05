import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Boxes,
  ChartPie,
  Crown,
  Gem,
  LayoutGrid,
  LockKeyhole,
  Moon,
  Palette,
  ScanLine,
  ScrollText,
  Search,
  Share2,
  Sun,
} from 'lucide-react';
import { Modal, useToast } from './ui';
import { api } from '../api';
import { attachMenuPopoverBehavior, attachScrollFadeFallback } from '../lib/platform';
import { ACCENT_MOODS, useAccentMood, useColorScheme } from '../lib/theme';
import CommandPalette from './CommandPalette';

const NAV = [
  { to: '/', label: '藏品馆', icon: Gem, end: true },
  { to: '/boxes', label: '收纳盒', icon: Boxes },
  { to: '/shrines', label: '角色墙', icon: Crown },
  { to: '/atelier', label: '摆阵', icon: LayoutGrid },
  { to: '/lens', label: '透镜', icon: ScanLine },
  { to: '/insights', label: '洞察', icon: ChartPie },
  { to: '/chain', label: '链账本', icon: ScrollText },
  { to: '/shares', label: '分享', icon: Share2 },
];

const ROUTE_TITLES: Array<[RegExp, string]> = [
  [/^\/$/, '藏品馆 | Project Akasha'],
  [/^\/items\//, '藏品详情 | Project Akasha'],
  [/^\/boxes\/.+/, '收纳盒详情 | Project Akasha'],
  [/^\/boxes$/, '收纳盒 | Project Akasha'],
  [/^\/shrines/, '角色神龛 | Project Akasha'],
  [/^\/atelier$/, '摆阵画布 | Project Akasha'],
  [/^\/shares$/, '分享与备份 | Project Akasha'],
  [/^\/b\//, '盒码解析 | Project Akasha'],
  [/^\/lens$/, '透镜扫码 | Project Akasha'],
  [/^\/cert\//, '数字确权证书 | Project Akasha'],
  [/^\/chain$/, '链账本 | Project Akasha'],
  [/^\/insights$/, '数据洞察 | Project Akasha'],
];

/** Access 写入验证：跳到受保护路径，边缘 Access 完成验证后回程页会弹回应用 */
function AccessModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="需要写入验证">
      <div className="space-y-3 text-sm leading-relaxed text-[var(--ink-secondary)]">
        <p>
          查看不受影响；但<strong className="text-[var(--ink-primary)]">写入</strong>需要先通过 <b className="text-[var(--ink-primary)]">Cloudflare Access</b> 验证。
          验证一次后，这台设备 <b className="text-[var(--ink-primary)]">7 天内</b>免验证写入。
        </p>
        <button
          type="button"
          autoFocus
          onClick={() => api.access.start()}
          className="btn-interactive flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-aether-500 to-aether-600 py-2.5 text-sm font-bold text-white shadow-lg shadow-aether-500/30 hover:brightness-110"
        >
          <LockKeyhole size={15} aria-hidden="true" /> 通过 Cloudflare Access 验证
        </button>
        <p className="text-[11px] text-[var(--ink-muted)]">验证页面由 Cloudflare 托管，完成后会自动返回当前页面。</p>
      </div>
    </Modal>
  );
}

export default function Layout() {
  const [accessOpen, setAccessOpen] = useState(false);
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const hasNavigatedRef = useRef(false);
  const moodBtnRef = useRef<HTMLButtonElement>(null);
  const moodMenuRef = useRef<HTMLDivElement>(null);
  const mobileNavRef = useRef<HTMLDivElement>(null);
  const { scheme, toggle } = useColorScheme();
  const { accent, setAccent } = useAccentMood();
  const toast = useToast();

  useEffect(() => {
    if (!moodBtnRef.current || !moodMenuRef.current) return;
    return attachMenuPopoverBehavior(moodBtnRef.current, moodMenuRef.current);
  }, []);

  useEffect(() => {
    if (!mobileNavRef.current) return;
    return attachScrollFadeFallback(mobileNavRef.current);
  }, []);

  useEffect(() => {
    const h = () => setAccessOpen(true);
    window.addEventListener('akasha:access', h);
    return () => window.removeEventListener('akasha:access', h);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    const match = ROUTE_TITLES.find(([re]) => re.test(location.pathname));
    document.title = match ? match[1] : 'Project Akasha · 虚实收纳';
    if (hasNavigatedRef.current) {
      requestAnimationFrame(() => mainRef.current?.focus({ preventScroll: true }));
    } else {
      hasNavigatedRef.current = true;
    }
  }, [location.pathname]);

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main-content" className="visually-hidden skip-link no-print">
        跳到主要内容
      </a>

      <div className="akasha-bg" aria-hidden="true" />

      {/* 顶栏（建筑式全宽标尺条） */}
      <header className="no-print site-header-sticky sticky top-0 z-50 border-b border-[var(--border-subtle)] bg-[var(--surface-1-stuck)] backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 md:px-6">
          <NavLink to="/" viewTransition className="mr-auto flex items-center gap-2.5 md:mr-3">
            <span className="flex size-8 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-solid)] text-[var(--accent-primary)] shadow-xs">
              <Gem size={16} aria-hidden="true" />
            </span>
            <span className="flex flex-col leading-none">
              <span className="font-mono text-xs font-black tracking-[0.22em] text-[var(--ink-primary)]">AKASHA</span>
              <span className="mt-0.5 hidden font-mono text-[9px] tracking-[0.14em] text-[var(--ink-muted)] sm:block">VOID ARCHIVE · 虚实收纳</span>
            </span>
          </NavLink>

          <nav aria-label="主菜单" className="ml-auto hidden items-center gap-0.5 lg:flex">
            {NAV.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to} to={to} end={end} viewTransition
                className={({ isActive }) =>
                  `btn-interactive relative flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    isActive
                      ? 'border border-[var(--border-strong)] bg-[var(--surface-solid)] text-[var(--ink-primary)] shadow-xs'
                      : 'border border-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--ink-primary)]'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon size={13} className={isActive ? 'text-[var(--accent-primary)]' : undefined} aria-hidden="true" />
                    <span>{label}</span>
                  </>
                )}
              </NavLink>
            ))}
          </nav>

          <div className="ml-1 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('akasha:cmdk'))}
              aria-label="打开快速检索与指令面板 (Ctrl+K)"
              className="btn-interactive flex min-h-8 min-w-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              <Search size={13} aria-hidden="true" />
              <span className="hidden sm:inline">检索</span>
              <kbd className="hidden rounded border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-1 font-mono text-[10px] text-[var(--ink-muted)] lg:inline">
                ⌘K
              </kbd>
            </button>

            <div className="relative">
              <button
                ref={moodBtnRef}
                id="accent-mood-trigger"
                type="button"
                aria-label="切换档案氛围色"
                aria-haspopup="menu"
                aria-expanded="false"
                {...({ commandfor: 'accent-mood-menu', command: 'toggle-popover' } as Record<string, string>)}
                className="btn-interactive flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--accent-primary)] hover:border-[var(--border-strong)]"
              >
                <Palette size={15} aria-hidden="true" />
              </button>
              <div
                ref={moodMenuRef}
                id="accent-mood-menu"
                {...({ popover: 'auto' } as Record<string, string>)}
                className="akasha-menu-popover"
              >
                <div
                  {...({ focusgroup: 'menu nomemory' } as Record<string, string>)}
                  aria-labelledby="accent-mood-trigger"
                >
                  {ACCENT_MOODS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={accent === m.id}
                      onClick={() => {
                        setAccent(m.id);
                        toast(`档案氛围已切换为「${m.label}」`, 'ok');
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="size-3 shrink-0 rounded-sm ring-1 ring-black/15"
                        style={{ background: m.swatch }}
                      />
                      <span className="flex-1">{m.label}</span>
                      <span className="font-mono text-[10px] text-[var(--ink-muted)]">{m.en}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={toggle}
              aria-label={scheme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
              className="btn-interactive flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              {scheme === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>

      <main ref={mainRef} id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 outline-none md:px-6 md:pb-16">
        <Outlet />
      </main>

      {/* 底部导航（移动端横向可滚动建筑式底栏，直接容纳全站入口） */}
      <nav
        aria-label="移动快捷栏"
        className="no-print fixed inset-x-0 bottom-0 z-50 border-t border-[var(--border-subtle)] bg-[var(--surface-1-stuck)] pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-md lg:hidden"
      >
        <div
          ref={mobileNavRef}
          className="hide-scrollbar scroll-fade-x mx-auto flex max-w-2xl items-stretch overflow-x-auto px-2"
        >
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to} to={to} end={end} viewTransition
              className={({ isActive }) =>
                `relative flex min-h-13 min-w-15 shrink-0 flex-1 flex-col items-center justify-center gap-0.5 border-t-2 px-2 text-[10px] font-semibold transition ${
                  isActive
                    ? 'border-[var(--accent-primary)] text-[var(--ink-primary)]'
                    : 'border-transparent text-[var(--ink-muted)]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon size={17} className={isActive ? 'text-[var(--accent-primary)]' : undefined} aria-hidden="true" />
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      <AccessModal open={accessOpen} onClose={() => setAccessOpen(false)} />
      <CommandPalette />
    </div>
  );
}
