import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Check, Copy, X } from 'lucide-react';
import {
  closeDialogWithTransition,
  copyTextToClipboard,
  supportsDialogClosedBy,
  supportsPopoverApi,
  supportsTopLayerExit,
} from '../lib/platform';

/* ---------- Toast（原生 popover="manual" + ariaNotify / live region） ---------- */

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'err' | 'info';
}

const ToastCtx = createContext<(text: string, kind?: Toast['kind']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

let toastId = 0;

function announceToastText(text: string, fallback: (msg: string) => void) {
  const doc = document as Document & { ariaNotify?: (msg: string, opts?: { priority?: string }) => void };
  if (typeof doc.ariaNotify === 'function') {
    try {
      doc.ariaNotify(text);
      return;
    } catch {
      // Fallback to live region below.
    }
  }
  fallback(text);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [liveMsg, setLiveMsg] = useState('');
  const layerRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const pausedRef = useRef(new Set<number>());
  const pendingRef = useRef<Array<{ text: string; kind: Toast['kind'] }>>([]);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const popoverSupported = supportsPopoverApi();

  const removeToast = useCallback((id: number, restoreFocus = false) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    pausedRef.current.delete(id);

    setToasts((prev) => {
      const idx = prev.findIndex((x) => x.id === id);
      const next = prev.filter((x) => x.id !== id);
      if (restoreFocus) {
        requestAnimationFrame(() => {
          const buttons = layerRef.current?.querySelectorAll<HTMLButtonElement>('button[data-toast-close]');
          if (buttons && buttons.length > 0) {
            const target = buttons[Math.min(idx, buttons.length - 1)];
            target?.focus();
          } else {
            priorFocusRef.current?.focus?.();
            priorFocusRef.current = null;
          }
        });
      }
      return next;
    });
  }, []);

  const scheduleDismiss = useCallback((id: number) => {
    const existing = timersRef.current.get(id);
    if (existing) clearTimeout(existing);
    if (pausedRef.current.has(id)) return;
    timersRef.current.set(
      id,
      setTimeout(() => removeToast(id, false), 3200),
    );
  }, [removeToast]);

  const showNow = useCallback((text: string, kind: Toast['kind']) => {
    const id = ++toastId;
    setToasts((prev) => [...prev, { id, text, kind }]);
    scheduleDismiss(id);
    announceToastText(text, (msg) => {
      setLiveMsg('');
      requestAnimationFrame(() => setLiveMsg(msg));
    });
  }, [scheduleDismiss]);

  const push = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    // 模态弹窗打开且未处于关闭动画中时，暂存后台 Toast，待弹窗关闭后再呈现
    const activeModal = document.querySelector('dialog:modal:not([data-closing])');
    if (activeModal) {
      pendingRef.current.push({ text, kind });
      return;
    }
    showNow(text, kind);
  }, [showNow]);

  useEffect(() => {
    const flush = () => {
      if (pendingRef.current.length === 0) return;
      if (document.querySelector('dialog:modal:not([data-closing])')) return;
      const queued = pendingRef.current.splice(0);
      for (const item of queued) showNow(item.text, item.kind);
    };
    window.addEventListener('akasha:dialog-closed', flush);
    return () => window.removeEventListener('akasha:dialog-closed', flush);
  }, [showNow]);

  useEffect(() => {
    const el = layerRef.current;
    if (!el || !popoverSupported) return;
    if (toasts.length > 0) {
      if (!el.matches(':popover-open')) {
        try {
          el.showPopover();
        } catch {
          // Ignore if element is detached during transition.
        }
      }
    } else if (el.matches(':popover-open')) {
      try {
        el.hidePopover();
      } catch {
        // Ignore if already hidden.
      }
    }
  }, [toasts.length, popoverSupported]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  return (
    <ToastCtx.Provider value={push}>
      {children}

      {/* ariaNotify() 降级 live region（带上下文说明文本） */}
      <p className="visually-hidden">系统通知播报</p>
      <div aria-live="polite" aria-atomic="true" className="visually-hidden">
        {liveMsg}
      </div>

      <div
        ref={layerRef}
        role="region"
        aria-label="通知"
        className={`akasha-toast-layer no-print ${
          !popoverSupported ? (toasts.length > 0 ? 'flex flex-col items-center gap-2' : 'hidden') : ''
        }`}
        {...(popoverSupported ? ({ popover: 'manual' } as Record<string, string>) : {})}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            onMouseEnter={() => {
              pausedRef.current.add(t.id);
              const timer = timersRef.current.get(t.id);
              if (timer) clearTimeout(timer);
            }}
            onMouseLeave={() => {
              pausedRef.current.delete(t.id);
              scheduleDismiss(t.id);
            }}
            onFocus={() => {
              if (!priorFocusRef.current && document.activeElement instanceof HTMLElement) {
                priorFocusRef.current = document.activeElement;
              }
              pausedRef.current.add(t.id);
              const timer = timersRef.current.get(t.id);
              if (timer) clearTimeout(timer);
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                pausedRef.current.delete(t.id);
                scheduleDismiss(t.id);
              }
            }}
            className={`glass pointer-events-auto flex max-w-md items-center gap-2.5 rounded-2xl px-4 py-2.5 text-sm font-medium shadow-lg ${
              t.kind === 'ok'
                ? 'text-emerald-700 dark:text-emerald-300'
                : t.kind === 'err'
                  ? 'text-rose-600 dark:text-rose-300'
                  : 'text-[var(--accent-text)]'
            }`}
          >
            <span className="leading-snug">{t.text}</span>
            <button
              type="button"
              data-toast-close=""
              onClick={() => removeToast(t.id, true)}
              aria-label="关闭通知"
              className="btn-interactive flex min-h-7 min-w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--ink-primary)]"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- Modal（原生 <dialog> + closedby="any" + 顶层过渡与降级） ---------- */

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      dialog.removeAttribute('data-closing');
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      closeDialogWithTransition(dialog);
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.removeAttribute('data-closing');
      dialog.returnValue = '';
      onCloseRef.current();
      window.dispatchEvent(new Event('akasha:dialog-closed'));
    };

    const handleCancel = (event: Event) => {
      if (!supportsTopLayerExit()) {
        event.preventDefault();
        closeDialogWithTransition(dialog);
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);

    let cleanupBackdrop: (() => void) | undefined;
    if (!supportsDialogClosedBy()) {
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          pressedOutside = false;
          closeDialogWithTransition(dialog);
        }
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      cleanupBackdrop = () => {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
      cleanupBackdrop?.();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-wide={wide ? 'true' : undefined}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="akasha-dialog no-print"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
        <h1 id={titleId} className="text-base font-bold text-[var(--ink-primary)]">
          {title}
        </h1>
        <button
          type="button"
          onClick={() => dialogRef.current && closeDialogWithTransition(dialogRef.current)}
          className="btn-interactive flex min-h-8 min-w-8 items-center justify-center rounded-full p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--ink-primary)]"
          aria-label="关闭"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="hide-scrollbar overflow-y-auto px-5 py-4">{children}</div>
    </dialog>
  );
}

/* ---------- ConfirmDialog（替代 window.confirm 的无障碍原生确认框） ---------- */

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = '确认',
  cancelLabel = '取消',
  destructive = false,
  pending = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const onConfirmRef = useRef(onConfirm);
  const onCancelRef = useRef(onCancel);
  onConfirmRef.current = onConfirm;
  onCancelRef.current = onCancel;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      dialog.removeAttribute('data-closing');
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      closeDialogWithTransition(dialog);
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      const val = dialog.returnValue;
      dialog.returnValue = '';
      dialog.removeAttribute('data-closing');
      window.dispatchEvent(new Event('akasha:dialog-closed'));
      if (val === 'confirm') onConfirmRef.current();
      else onCancelRef.current();
    };

    const handleCancel = (event: Event) => {
      if (!supportsTopLayerExit()) {
        event.preventDefault();
        closeDialogWithTransition(dialog, 'cancel');
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="akasha-dialog no-print"
    >
      <div className="p-5">
        <h1 id={titleId} className="text-base font-bold text-[var(--ink-primary)]">
          {title}
        </h1>
        <p id={descId} className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
          {message}
        </p>
        <form
          method="dialog"
          className="mt-5 flex justify-end gap-2"
          onSubmit={(e) => {
            if (!supportsTopLayerExit()) {
              e.preventDefault();
              const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
              if (dialogRef.current) {
                closeDialogWithTransition(dialogRef.current, submitter?.value ?? 'cancel');
              }
            }
          }}
        >
          <button
            type="submit"
            value="cancel"
            autoFocus
            className="btn-interactive min-h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-4 py-2 text-xs font-bold text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
          >
            {cancelLabel}
          </button>
          <button
            type="submit"
            value="confirm"
            disabled={pending}
            className={`btn-interactive min-h-9 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-md hover:brightness-110 disabled:opacity-50 ${
              destructive
                ? 'bg-gradient-to-r from-rose-500 to-rose-600 shadow-rose-500/30'
                : 'bg-gradient-to-r from-aether-500 to-aether-600 shadow-aether-500/30'
            }`}
          >
            {confirmLabel}
          </button>
        </form>
      </div>
    </dialog>
  );
}

/* ---------- CopyButton（无障碍复制 + 状态气泡 + VoiceOver 去重） ---------- */

let lastCopyAnnouncement = '';

export function CopyButton({
  text,
  targetId,
  label,
  className = '',
  iconSize = 12,
}: {
  text?: string;
  targetId?: string;
  label: string;
  className?: string;
  iconSize?: number;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [tipText, setTipText] = useState('');
  const btnRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const supportsCommandEvent = typeof window !== 'undefined' && 'CommandEvent' in window;
  const useInvoker = Boolean(targetId && supportsCommandEvent);

  const runCopy = useCallback(async (targetEl?: Element | null) => {
    let value = text ?? '';
    if (!value) {
      const target = targetEl ?? (targetId ? document.getElementById(targetId) : null);
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
        value = target.value;
      } else if (target instanceof HTMLElement) {
        value = target.innerText.trim();
      }
    }
    if (!value) return;

    const ok = await copyTextToClipboard(value);
    clearTimeout(timerRef.current);
    setState('idle');
    setTipText('');

    let message = ok ? '已复制' : '复制失败';
    if (message === lastCopyAnnouncement) message += '\u00A0';
    lastCopyAnnouncement = message;

    requestAnimationFrame(() => {
      setState(ok ? 'copied' : 'failed');
      setTipText(message);
    });

    timerRef.current = setTimeout(() => {
      setState('idle');
      setTipText('');
    }, 2000);
  }, [text, targetId]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  useEffect(() => {
    if (!useInvoker) return;
    const onCommand = (event: Event) => {
      const cmdEvent = event as Event & { command?: string; source?: Element | null };
      if (cmdEvent.command === '--copy' && cmdEvent.source === btnRef.current) {
        void runCopy(event.target instanceof Element ? event.target : null);
      }
    };
    document.addEventListener('command', onCommand, true);
    return () => document.removeEventListener('command', onCommand, true);
  }, [useInvoker, runCopy]);

  return (
    <span className="copy-wrap">
      <button
        ref={btnRef}
        type="button"
        {...(targetId ? ({ command: '--copy', commandfor: targetId } as Record<string, string>) : {})}
        onClick={useInvoker ? undefined : () => void runCopy()}
        aria-label={label}
        data-copied={state === 'copied' ? '' : undefined}
        data-failed={state === 'failed' ? '' : undefined}
        className={`copy-btn btn-interactive inline-flex items-center justify-center rounded-md p-1 ${className}`}
      >
        {state === 'copied' ? (
          <Check size={iconSize} aria-hidden="true" className="text-emerald-500" />
        ) : (
          <Copy size={iconSize} aria-hidden="true" />
        )}
      </button>
      <span className="copy-tip" role="status">
        {tipText}
      </span>
    </span>
  );
}

/* ---------- 表单原子 ---------- */

export function Field({
  label,
  htmlFor,
  children,
  hint,
  hintId,
  required,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
  hint?: string;
  hintId?: string;
  required?: boolean;
}) {
  if (htmlFor) {
    return (
      <div className="block">
        <div className="mb-1.5 flex items-baseline gap-2">
          <label htmlFor={htmlFor} className="text-xs font-semibold text-[var(--ink-secondary)]">
            {label}
            {required && (
              <span aria-hidden="true" className="ml-0.5 text-rose-500">
                *
              </span>
            )}
          </label>
          {hint && (
            <span id={hintId} className="text-[10px] font-normal text-[var(--ink-muted)]">
              {hint}
            </span>
          )}
        </div>
        {children}
      </div>
    );
  }

  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline gap-2 text-xs font-semibold text-[var(--ink-secondary)]">
        {label}
        {required && (
          <span aria-hidden="true" className="text-rose-500">
            *
          </span>
        )}
        {hint && <span className="text-[10px] font-normal text-[var(--ink-muted)]">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

export const inputCls =
  'akasha-field-control w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-sm text-[var(--ink-primary)] transition placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:bg-[var(--surface-solid)] focus:ring-3 focus:ring-aether-500/15';

export const selectCls = `${inputCls} akasha-select cursor-pointer`;

export function Chip({
  active,
  onClick,
  children,
}: {
  active?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={Boolean(active)}
      onClick={onClick}
      className={`btn-interactive min-h-8 shrink-0 rounded-lg border px-3 py-1 text-xs font-semibold ${
        active
          ? 'border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--canvas)] shadow-xs'
          : 'border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]'
      }`}
    >
      {children}
    </button>
  );
}

export function Tag({ color, children }: { color?: string; children: ReactNode }) {
  const accent = color ?? 'var(--accent-primary)';
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold"
      style={{
        background: `color-mix(in oklab, ${accent} 10%, transparent)`,
        borderColor: `color-mix(in oklab, ${accent} 26%, transparent)`,
        color: color ?? 'var(--accent-text)',
      }}
    >
      {children}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon: ReactNode;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="glass mx-auto flex max-w-sm flex-col items-center gap-3 rounded-xl px-8 py-12 text-center">
      <div
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--accent-primary)]"
      >
        {icon}
      </div>
      <p className="font-bold text-[var(--ink-primary)]">{title}</p>
      {hint && <p className="text-sm leading-relaxed text-[var(--ink-muted)]">{hint}</p>}
      {action}
    </div>
  );
}

export function Spinner({
  className = '',
  label = '加载中',
  inverted = false,
}: {
  className?: string;
  label?: string;
  inverted?: boolean;
}) {
  return (
    <progress
      aria-label={label}
      className={`loading-spinner ${
        inverted ? '[--spinner-color:#ffffff] [--track-color:rgb(255_255_255/0.3)]' : ''
      } ${className}`}
    />
  );
}
