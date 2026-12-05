/**
 * Modern web platform capability checks, progressive fallbacks, and ARIA bridges.
 */

let supportsDisplayTransitionCache: boolean | undefined;

/**
 * Probes actual discrete `display` transition support.
 * Firefox 129+ parses `transition-behavior: allow-discrete` without transitioning `display`.
 */
export function canTransitionDisplay(): boolean {
  if (supportsDisplayTransitionCache !== undefined) return supportsDisplayTransitionCache;
  if (typeof window === 'undefined' || !window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransitionCache = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransitionCache;
}

export function supportsTopLayerExit(): boolean {
  return typeof window !== 'undefined' && !!window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay();
}

export function supportsDialogClosedBy(): boolean {
  return typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
}

export function supportsPopoverApi(): boolean {
  return typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');
}

/**
 * Closes a native `<dialog>`, running the `data-closing` animation fallback when
 * `overlay` or discrete `display` transitions are unsupported (e.g. Firefox / Safari).
 */
export async function closeDialogWithTransition(dialog: HTMLDialogElement, returnValue?: string): Promise<void> {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    if (dialog.hasAttribute('data-closing')) return;
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  if (dialog.open) {
    dialog.close(returnValue);
  }
}

/**
 * Copies text via Async Clipboard API with a synchronous `execCommand('copy')`
 * fallback only if clipboard access is unavailable or rejected.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy fallback below.
  }
  return legacyCopy(text);
}

function legacyCopy(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

/**
 * Checks whether a keyboard Enter event is safe to submit (not confirming an IME composition).
 * Pairs `isComposing` with `keyCode === 229` to handle Safari's inverted compositionend/keydown ordering.
 */
export function isImeComposingEnter(event: { key: string; isComposing?: boolean; keyCode?: number }): boolean {
  return event.key === 'Enter' && (Boolean(event.isComposing) || event.keyCode === 229);
}

/**
 * Synchronizes `:user-invalid` visual validation state with `aria-invalid` and
 * dynamic `aria-describedby` linking on a `<form>`, plus fallback class toggling
 * where `:user-invalid` is unsupported.
 */
export function attachFormValidationSync(form: HTMLFormElement): () => void {
  const supportsUserInvalid = typeof CSS !== 'undefined' && CSS.supports?.('selector(:user-invalid)');
  const flagged = new WeakSet<Element>();
  const dirty = new WeakMap<Element, { interacted: boolean; blurred: boolean }>();

  const linkError = (el: HTMLElement, shown: boolean) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const syncControl = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement) || !target.matches('input, select, textarea')) return;
    const control = target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

    if (supportsUserInvalid) {
      const invalid = control.matches(':user-invalid');
      if (invalid) {
        control.setAttribute('aria-invalid', 'true');
        linkError(control, true);
        flagged.add(control);
      } else if (flagged.has(control) || control.getAttribute('aria-invalid') !== 'true') {
        control.setAttribute('aria-invalid', 'false');
        linkError(control, false);
        flagged.delete(control);
      }
      return;
    }

    const state = dirty.get(control);
    const invalid = Boolean(state?.interacted && state?.blurred && !control.validity.valid);
    control.classList.toggle('user-invalid-fallback', invalid);
    control.setAttribute('aria-invalid', invalid ? 'true' : 'false');
    linkError(control, invalid);
  };

  form.querySelectorAll('input, select, textarea').forEach((el) => {
    el.setAttribute('aria-invalid', 'false');
    linkError(el as HTMLElement, false);
  });

  const onBlur = (e: FocusEvent) => {
    if (!supportsUserInvalid && e.target instanceof HTMLElement && e.target.matches('input, select, textarea')) {
      const prev = dirty.get(e.target) ?? { interacted: false, blurred: false };
      dirty.set(e.target, { ...prev, blurred: true });
    }
    syncControl(e.target);
  };

  const onInput = (e: Event) => {
    if (!supportsUserInvalid && e.target instanceof HTMLElement && e.target.matches('input, select, textarea')) {
      const prev = dirty.get(e.target) ?? { interacted: false, blurred: false };
      dirty.set(e.target, { ...prev, interacted: true });
    }
    if (e.target instanceof HTMLElement && e.target.hasAttribute('aria-invalid')) {
      syncControl(e.target);
    }
  };

  const onChange = (e: Event) => {
    if (!supportsUserInvalid && e.target instanceof HTMLElement && e.target.matches('input, select, textarea')) {
      const prev = dirty.get(e.target) ?? { interacted: false, blurred: false };
      dirty.set(e.target, { ...prev, interacted: true });
    }
    syncControl(e.target);
  };

  const onInvalid = (e: Event) => {
    if (!supportsUserInvalid && e.target instanceof HTMLElement) {
      dirty.set(e.target, { interacted: true, blurred: true });
    }
    syncControl(e.target);
  };

  const onReset = () => {
    setTimeout(() => {
      form.querySelectorAll('input, select, textarea').forEach((el) => {
        dirty.delete(el);
        el.classList.remove('user-invalid-fallback');
        syncControl(el);
      });
    });
  };

  form.addEventListener('blur', onBlur, true);
  form.addEventListener('input', onInput);
  form.addEventListener('change', onChange, true);
  form.addEventListener('invalid', onInvalid, true);
  form.addEventListener('reset', onReset, true);

  return () => {
    form.removeEventListener('blur', onBlur, true);
    form.removeEventListener('input', onInput);
    form.removeEventListener('change', onChange, true);
    form.removeEventListener('invalid', onInvalid, true);
    form.removeEventListener('reset', onReset, true);
  };
}

/**
 * Yields control back to the browser main thread so pending input and rendering
 * can proceed between chunks of long-running work (`scheduler.yield()` with fallback).
 */
export function yieldToMain(): Promise<void> {
  if (typeof window !== 'undefined') {
    const win = window as unknown as { scheduler?: { yield?: () => Promise<void> } };
    if ('scheduler' in window && typeof win.scheduler?.yield === 'function') {
      return win.scheduler.yield();
    }
  }
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * Fallback for horizontal scroll fade hints when CSS `animation-timeline: scroll()`
 * is unsupported. Observes the first and last children to toggle `.more-start`/`.more-end`.
 */
export function attachScrollFadeFallback(scroller: HTMLElement): () => void {
  if (typeof CSS !== 'undefined' && CSS.supports?.('animation-timeline', 'scroll()')) {
    return () => {};
  }
  const first = scroller.firstElementChild;
  const last = scroller.lastElementChild;
  if (!first || !last || typeof IntersectionObserver === 'undefined') {
    return () => {};
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.target === first) {
          scroller.classList.toggle('more-start', entry.intersectionRatio < 1);
        }
        if (entry.target === last) {
          scroller.classList.toggle('more-end', entry.intersectionRatio < 1);
        }
      }
    },
    { root: scroller, threshold: 1, rootMargin: '1px' },
  );

  observer.observe(first);
  if (last !== first) observer.observe(last);

  return () => {
    observer.disconnect();
    scroller.classList.remove('more-start', 'more-end');
  };
}

/**
 * Roving-tabindex fallback for horizontal `role="toolbar"` containers when
 * native `focusgroup="toolbar wrap"` is unsupported.
 */
export function attachToolbarFocusgroupFallback(toolbarEl: HTMLElement): () => void {
  if (typeof HTMLElement === 'undefined' || 'focusGroup' in HTMLElement.prototype) {
    return () => {};
  }

  const getItems = () =>
    Array.from(toolbarEl.querySelectorAll<HTMLElement>('button, [href], select, input')).filter(
      (el) => !el.hasAttribute('hidden') && el.offsetParent !== null,
    );

  const items = getItems();
  items.forEach((b, i) => {
    b.tabIndex = i === 0 ? 0 : -1;
  });

  const onFocusIn = (e: FocusEvent) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const currentItems = getItems();
    if (currentItems.includes(target)) {
      currentItems.forEach((b) => {
        b.tabIndex = b === target ? 0 : -1;
      });
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const vertical = toolbarEl.getAttribute('aria-orientation') === 'vertical';
    const rtl = getComputedStyle(toolbarEl).direction === 'rtl';
    const steps: Record<string, number> = vertical
      ? { ArrowDown: 1, ArrowUp: -1 }
      : { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 };

    if (!(e.key in steps) && e.key !== 'Home' && e.key !== 'End') return;
    const currentItems = getItems();
    if (!currentItems.length) return;
    const active = document.activeElement as HTMLElement | null;
    const idx = active ? currentItems.indexOf(active) : -1;
    if (idx < 0) return;

    e.preventDefault();
    let nextIdx = idx;
    if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = currentItems.length - 1;
    else nextIdx = (idx + steps[e.key] + currentItems.length) % currentItems.length;

    currentItems.forEach((b, i) => {
      b.tabIndex = i === nextIdx ? 0 : -1;
    });
    currentItems[nextIdx]?.focus({ preventScroll: true });
  };

  toolbarEl.addEventListener('focusin', onFocusIn);
  toolbarEl.addEventListener('keydown', onKeyDown);

  return () => {
    toolbarEl.removeEventListener('focusin', onFocusIn);
    toolbarEl.removeEventListener('keydown', onKeyDown);
  };
}

/**
 * Progressive enhancement & ARIA/keyboard fallback for popup menu triggers using
 * `commandfor` + `command="toggle-popover"` and `[focusgroup="menu nomemory"]`.
 */
export function attachMenuPopoverBehavior(triggerEl: HTMLElement, popoverEl: HTMLElement): () => void {
  const supportsCommandInvoker =
    typeof HTMLButtonElement !== 'undefined' && 'commandForElement' in HTMLButtonElement.prototype;
  const supportsFocusGroup =
    typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;
  const supportsAnchorPos =
    typeof CSS !== 'undefined' && Boolean(CSS.supports?.('position-area', 'block-end'));
  const hasNativePopover = supportsPopoverApi();
  const isOpen = () => (hasNativePopover ? popoverEl.matches(':popover-open') : popoverEl.classList.contains(':popover-open'));
  const closeMenu = () => {
    if (hasNativePopover) {
      (popoverEl as HTMLElement & { hidePopover?: () => void }).hidePopover?.();
    } else if (popoverEl.classList.contains(':popover-open')) {
      popoverEl.classList.remove(':popover-open');
      triggerEl.setAttribute('aria-expanded', 'false');
    }
  };

  const menuContainer = popoverEl.querySelector<HTMLElement>('[focusgroup~="menu"]');
  let enterOnOpen = false;
  let pointerPressed = false;

  const getMenuButtons = () =>
    menuContainer
      ? Array.from(menuContainer.querySelectorAll<HTMLButtonElement>('button')).filter(
          (b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true',
        )
      : [];

  if (!supportsFocusGroup && menuContainer) {
    menuContainer.setAttribute('role', 'menu');
    menuContainer.querySelectorAll<HTMLButtonElement>('button:not([role])').forEach((b) => {
      b.setAttribute('role', 'menuitem');
    });
  }

  const positionFallback = () => {
    if (supportsAnchorPos) return;
    const t = triggerEl.getBoundingClientRect();
    const m = popoverEl.getBoundingClientRect();
    const below = t.bottom + 6 + m.height <= window.innerHeight;
    const top = below ? t.bottom + 6 : Math.max(8, t.top - m.height - 6);
    const left = Math.max(8, Math.min(t.right - m.width, window.innerWidth - m.width - 8));
    popoverEl.style.top = `${top}px`;
    popoverEl.style.left = `${left}px`;
  };

  const onPointerDown = () => {
    pointerPressed = true;
    setTimeout(() => {
      pointerPressed = false;
    }, 0);
  };

  const onTriggerClick = (e: MouseEvent) => {
    // Keyboard activation (Enter / Space / trigger.click()) produces detail === 0.
    enterOnOpen = !pointerPressed && e.detail === 0;
    if (!supportsCommandInvoker) {
      if (hasNativePopover) {
        (popoverEl as HTMLElement & { togglePopover?: () => void }).togglePopover?.();
      } else {
        const nextOpen = !isOpen();
        popoverEl.classList.toggle(':popover-open', nextOpen);
        triggerEl.setAttribute('aria-expanded', String(nextOpen));
        if (nextOpen) {
          positionFallback();
          if (enterOnOpen) getMenuButtons()[0]?.focus({ preventScroll: true });
          enterOnOpen = false;
        }
      }
    }
  };

  const onTriggerKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      enterOnOpen = true;
      if (!isOpen()) {
        triggerEl.click();
      } else {
        getMenuButtons()[0]?.focus({ preventScroll: true });
      }
    }
  };

  const onToggle = (e: Event) => {
    const newState = (e as Event & { newState?: string }).newState;
    const opened = newState ? newState === 'open' : isOpen();
    triggerEl.setAttribute('aria-expanded', String(opened));
    if (opened) {
      positionFallback();
      const items = getMenuButtons();
      if (!supportsFocusGroup) {
        items.forEach((b) => {
          b.tabIndex = -1;
        });
      }
      if (enterOnOpen) {
        items[0]?.focus({ preventScroll: true });
      }
      enterOnOpen = false;
    }
  };

  const onMenuKeyDown = (e: KeyboardEvent) => {
    if (!menuContainer) return;
    if (e.key === 'Tab') {
      closeMenu();
      return;
    }
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeMenu();
      triggerEl.focus({ preventScroll: true });
      return;
    }
    if (!supportsFocusGroup && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      const items = getMenuButtons();
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : (idx + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
      e.preventDefault();
      e.stopImmediatePropagation();
      items[next]?.focus({ preventScroll: true });
    }
  };

  const onMenuClick = (e: MouseEvent) => {
    const btn = (e.target as HTMLElement | null)?.closest('button');
    if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;
    const role = btn.getAttribute('role');
    const delay = role === 'menuitemcheckbox' || role === 'menuitemradio' ? 180 : 0;
    setTimeout(() => {
      closeMenu();
      if (!pointerPressed) {
        triggerEl.focus({ preventScroll: true });
      }
    }, delay);
  };

  triggerEl.addEventListener('pointerdown', onPointerDown);
  triggerEl.addEventListener('click', onTriggerClick);
  triggerEl.addEventListener('keydown', onTriggerKeyDown);
  popoverEl.addEventListener('toggle', onToggle);
  popoverEl.addEventListener('keydown', onMenuKeyDown);
  popoverEl.addEventListener('click', onMenuClick);

  return () => {
    triggerEl.removeEventListener('pointerdown', onPointerDown);
    triggerEl.removeEventListener('click', onTriggerClick);
    triggerEl.removeEventListener('keydown', onTriggerKeyDown);
    popoverEl.removeEventListener('toggle', onToggle);
    popoverEl.removeEventListener('keydown', onMenuKeyDown);
    popoverEl.removeEventListener('click', onMenuClick);
  };
}
