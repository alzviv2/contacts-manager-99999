export interface VisualViewportSnapshot {
  width: number;
  height: number;
  offsetTop: number;
  offsetLeft: number;
  innerWidth: number;
  innerHeight: number;
}

export interface ModalViewportLayoutStyle {
  useVisualViewportBox: boolean;
  overlayTop: number;
  overlayLeft: number;
  overlayWidth: number;
  overlayHeight: number;
  modalMaxHeight: number | null;
  controlsMaxHeight: number | null;
  keyboardLikelyOpen: boolean;
}

const INPUT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/**
 * Pure layout calculator for keeping any modal dialog completely above
 * mobile virtual keyboards (Arabic/English/predictive toolbars) across
 * both `resizes-visual` (iOS/Chrome) and `resizes-content` (Android adjustResize).
 */
export function computeModalViewportLayout(
  snap: VisualViewportSnapshot
): ModalViewportLayoutStyle {
  const vvWidth = Math.max(240, Math.round(snap.width > 0 ? snap.width : snap.innerWidth));
  const vvHeight = Math.max(140, Math.round(snap.height > 0 ? snap.height : snap.innerHeight));
  const offsetTop = Math.max(0, Math.round(snap.offsetTop || 0));
  const offsetLeft = Math.max(0, Math.round(snap.offsetLeft || 0));

  const heightDiff = Math.abs(snap.innerHeight - vvHeight);
  const widthDiff = Math.abs(snap.innerWidth - vvWidth);
  const useVisualViewportBox =
    offsetTop > 1 || offsetLeft > 1 || heightDiff > 4 || widthDiff > 4;

  const keyboardDelta = Math.max(0, snap.innerHeight - vvHeight - offsetTop);
  const keyboardLikelyOpen = keyboardDelta > 80 || vvHeight < 540;

  const verticalMargin = vvHeight < 260 ? 8 : vvWidth < 640 ? 16 : 32;
  const clampedAvailable = Math.max(132, vvHeight - verticalMargin);

  const modalMaxHeight = keyboardLikelyOpen
    ? clampedAvailable
    : useVisualViewportBox
    ? Math.min(clampedAvailable, Math.floor(vvHeight * 0.9))
    : null;

  const controlsMaxHeight =
    vvHeight < 540
      ? Math.max(96, Math.floor((modalMaxHeight ?? clampedAvailable) * 0.54))
      : null;

  return {
    useVisualViewportBox,
    overlayTop: offsetTop,
    overlayLeft: offsetLeft,
    overlayWidth: vvWidth,
    overlayHeight: vvHeight,
    modalMaxHeight,
    controlsMaxHeight,
    keyboardLikelyOpen,
  };
}

/**
 * Scrolls only ancestor scroll containers strictly inside `boundaryRoot`
 * (e.g. a modal overlay) so the focused input stays visible above the
 * keyboard without scrolling the outer document or losing focus/cursor.
 */
export function ensureElementVisibleInsideModal(
  target: HTMLElement,
  boundaryRoot: HTMLElement
): void {
  let parent: HTMLElement | null = target.parentElement;
  while (parent && parent !== boundaryRoot) {
    const style = window.getComputedStyle(parent);
    const canScrollY =
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      parent.scrollHeight > parent.clientHeight;
    if (canScrollY) {
      const parentRect = parent.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const padding = 10;
      if (targetRect.top < parentRect.top + padding) {
        parent.scrollTop -= parentRect.top + padding - targetRect.top;
      } else if (targetRect.bottom > parentRect.bottom - padding) {
        parent.scrollTop += targetRect.bottom - (parentRect.bottom - padding);
      }
    }
    parent = parent.parentElement;
  }
}

function getVisualViewportSnapshot(): VisualViewportSnapshot {
  const vv = window.visualViewport;
  return {
    width: vv ? vv.width : window.innerWidth,
    height: vv ? vv.height : window.innerHeight,
    offsetTop: vv ? vv.offsetTop : 0,
    offsetLeft: vv ? vv.offsetLeft : 0,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
  };
}

export function syncModalOverlayLayout(overlayEl: HTMLElement, layout: ModalViewportLayoutStyle): void {
  if (layout.useVisualViewportBox) {
    overlayEl.style.top = `${layout.overlayTop}px`;
    overlayEl.style.left = `${layout.overlayLeft}px`;
    overlayEl.style.width = `${layout.overlayWidth}px`;
    overlayEl.style.height = `${layout.overlayHeight}px`;
    overlayEl.style.right = 'auto';
    overlayEl.style.bottom = 'auto';
  } else {
    overlayEl.style.top = '';
    overlayEl.style.left = '';
    overlayEl.style.width = '';
    overlayEl.style.height = '';
    overlayEl.style.right = '';
    overlayEl.style.bottom = '';
  }

  const modalCard = overlayEl.firstElementChild;
  if (modalCard instanceof HTMLElement) {
    modalCard.style.maxHeight =
      layout.modalMaxHeight !== null ? `${layout.modalMaxHeight}px` : '';

    const controlBars = modalCard.querySelectorAll<HTMLElement>('[data-modal-controls="true"]');
    controlBars.forEach((controlsEl) => {
      controlsEl.style.maxHeight =
        layout.controlsMaxHeight !== null ? `${layout.controlsMaxHeight}px` : '';
    });
  }
}

function resetModalOverlayLayout(overlayEl: HTMLElement): void {
  overlayEl.style.top = '';
  overlayEl.style.left = '';
  overlayEl.style.width = '';
  overlayEl.style.height = '';
  overlayEl.style.right = '';
  overlayEl.style.bottom = '';

  const modalCard = overlayEl.firstElementChild;
  if (modalCard instanceof HTMLElement) {
    modalCard.style.maxHeight = '';
    const controlBars = modalCard.querySelectorAll<HTMLElement>('[data-modal-controls="true"]');
    controlBars.forEach((controlsEl) => {
      controlsEl.style.maxHeight = '';
    });
  }
}

/**
 * Installs a single app-wide virtual-keyboard layout controller for every
 * `.fixed.inset-0` modal (present and future) without React re-renders or
 * input focus/cursor disruption.
 */
export function installGlobalModalKeyboardController(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let rafId: number | null = null;
  let focusTimerId: number | null = null;

  const getActiveOverlays = (): HTMLElement[] =>
    Array.from(document.querySelectorAll<HTMLElement>('.fixed.inset-0')).filter(
      (el) => el.dataset.modalIgnore !== 'true'
    );

  const ensureActiveInputVisible = () => {
    const activeEl = document.activeElement;
    if (!(activeEl instanceof HTMLElement) || !INPUT_TAGS.has(activeEl.tagName)) {
      return;
    }
    const overlayEl = activeEl.closest('.fixed.inset-0');
    if (overlayEl instanceof HTMLElement && overlayEl.dataset.modalIgnore !== 'true') {
      ensureElementVisibleInsideModal(activeEl, overlayEl);
    }
  };

  const syncAllOverlays = () => {
    const overlays = getActiveOverlays();
    if (overlays.length === 0) return;
    const layout = computeModalViewportLayout(getVisualViewportSnapshot());
    for (const overlayEl of overlays) {
      syncModalOverlayLayout(overlayEl, layout);
    }
  };

  const scheduleViewportSync = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
    }
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      syncAllOverlays();
      ensureActiveInputVisible();
    });
  };

  const handleFocusIn = (e: FocusEvent) => {
    const target = e.target;
    if (!(target instanceof HTMLElement) || !INPUT_TAGS.has(target.tagName)) {
      return;
    }
    const overlayEl = target.closest('.fixed.inset-0');
    if (!(overlayEl instanceof HTMLElement) || overlayEl.dataset.modalIgnore === 'true') {
      return;
    }

    syncAllOverlays();
    ensureElementVisibleInsideModal(target, overlayEl);

    if (focusTimerId !== null) {
      window.clearTimeout(focusTimerId);
    }
    focusTimerId = window.setTimeout(() => {
      focusTimerId = null;
      syncAllOverlays();
      if (document.activeElement === target && target.isConnected) {
        ensureElementVisibleInsideModal(target, overlayEl);
      }
    }, 180);
  };

  const containsOverlayElement = (node: Node): boolean => {
    if (!(node instanceof HTMLElement)) return false;
    return node.matches('.fixed.inset-0') || Boolean(node.querySelector('.fixed.inset-0'));
  };

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (containsOverlayElement(node)) {
          scheduleViewportSync();
          return;
        }
      }
      for (const node of m.removedNodes) {
        if (containsOverlayElement(node)) {
          scheduleViewportSync();
          return;
        }
      }
    }
  });

  syncAllOverlays();

  const vv = window.visualViewport;
  vv?.addEventListener('resize', scheduleViewportSync);
  vv?.addEventListener('scroll', scheduleViewportSync);
  window.addEventListener('resize', scheduleViewportSync);
  document.addEventListener('focusin', handleFocusIn, true);
  observer.observe(document.body, { childList: true, subtree: true });

  return () => {
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    if (focusTimerId !== null) window.clearTimeout(focusTimerId);
    vv?.removeEventListener('resize', scheduleViewportSync);
    vv?.removeEventListener('scroll', scheduleViewportSync);
    window.removeEventListener('resize', scheduleViewportSync);
    document.removeEventListener('focusin', handleFocusIn, true);
    observer.disconnect();
    for (const overlayEl of getActiveOverlays()) {
      resetModalOverlayLayout(overlayEl);
    }
  };
}
