import {
  type CapturedAnchor,
  type AnchoredModalLayout,
  applyAnchoredModalLayout,
  clearAnchoredModalLayout,
  computeAnchoredModalLayout,
  findTriggerElement,
  isElementInsideGearScope,
  isFreshNonGearAnchor,
  isOverlayExcludedFromAnchoring,
  measureModalNaturalHeight,
  toAnchorRect,
} from './modalAnchorController';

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
  if (modalCard instanceof HTMLElement && overlayEl.dataset.anchored !== 'true') {
    modalCard.style.maxHeight =
      layout.modalMaxHeight !== null ? `${layout.modalMaxHeight}px` : '';

    const controlBars = modalCard.querySelectorAll<HTMLElement>('[data-modal-controls="true"]');
    controlBars.forEach((controlsEl) => {
      controlsEl.style.maxHeight =
        layout.controlsMaxHeight !== null ? `${layout.controlsMaxHeight}px` : '';
    });
  } else if (modalCard instanceof HTMLElement) {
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
  clearAnchoredModalLayout(
    overlayEl,
    modalCard instanceof HTMLElement ? modalCard : null
  );
}

/**
 * Installs a single app-wide modal layout controller for every `.fixed.inset-0`
 * modal:
 * 1) Keeps dialogs above mobile virtual keyboards.
 * 2) Anchors contextual modals OUTSIDE the Gear drawer directly below their
 *    trigger element (flipping above when needed and clamping horizontally).
 * Gear drawer and all its sub-pages are strictly excluded.
 */
export function installGlobalModalKeyboardController(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let rafId: number | null = null;
  let focusTimerId: number | null = null;
  let lastTrigger: CapturedAnchor | null = null;

  const overlayAnchors = new WeakMap<HTMLElement, CapturedAnchor>();
  const lastAppliedLayouts = new WeakMap<HTMLElement, AnchoredModalLayout>();
  const observedCards = new Map<HTMLElement, HTMLElement>();

  const getPreferredMaxWidth = (cardEl: HTMLElement): number => {
    const raw = cardEl.dataset.anchorMaxWidth;
    if (raw) {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed) && parsed >= 240) return parsed;
    }
    return 440;
  };

  const isLayoutDifferent = (
    prev: AnchoredModalLayout | undefined,
    next: AnchoredModalLayout
  ): boolean => {
    if (!prev) return true;
    return (
      prev.placement !== next.placement ||
      Math.abs(prev.top - next.top) > 1 ||
      Math.abs(prev.left - next.left) > 1 ||
      Math.abs(prev.maxHeight - next.maxHeight) > 1 ||
      Math.abs(prev.cardWidth - next.cardWidth) > 1
    );
  };

  const syncAnchoredOverlay = (overlayEl: HTMLElement, layout: ModalViewportLayoutStyle) => {
    if (isOverlayExcludedFromAnchoring(overlayEl)) return;
    const anchor = overlayAnchors.get(overlayEl);
    if (!anchor || anchor.isFromGear) return;

    const cardEl = overlayEl.firstElementChild;
    if (!(cardEl instanceof HTMLElement)) return;

    // Track live trigger position if the button is still mounted in the DOM
    const rect =
      anchor.element && anchor.element.isConnected
        ? toAnchorRect(anchor.element.getBoundingClientRect())
        : anchor.rect;
    anchor.rect = rect;

    const desiredHeight = measureModalNaturalHeight(cardEl);
    const preferredMaxWidth = getPreferredMaxWidth(cardEl);
    const dir = overlayEl.getAttribute('dir') || document.documentElement.dir || 'rtl';

    const anchoredLayout = computeAnchoredModalLayout({
      triggerRect: rect,
      viewport: {
        width: layout.overlayWidth,
        height: layout.overlayHeight,
        offsetTop: layout.overlayTop,
        offsetLeft: layout.overlayLeft,
      },
      desiredHeight,
      preferredMaxWidth,
      isRtl: dir !== 'ltr',
    });

    const prev = lastAppliedLayouts.get(overlayEl);
    if (isLayoutDifferent(prev, anchoredLayout)) {
      lastAppliedLayouts.set(overlayEl, anchoredLayout);
      applyAnchoredModalLayout(overlayEl, cardEl, anchoredLayout);
    }
  };

  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver((entries) => {
          for (const entry of entries) {
            const cardEl = entry.target;
            if (!(cardEl instanceof HTMLElement)) continue;
            const overlayEl = observedCards.get(cardEl);
            if (!overlayEl || !overlayEl.isConnected) continue;
            scheduleViewportSync();
          }
        })
      : null;

  const getActiveOverlays = (): HTMLElement[] =>
    Array.from(document.querySelectorAll<HTMLElement>('.fixed.inset-0')).filter(
      (el) => el.dataset.modalIgnore !== 'true'
    );

  const assignAnchorIfNew = (overlayEl: HTMLElement) => {
    if (overlayAnchors.has(overlayEl)) return;
    if (isOverlayExcludedFromAnchoring(overlayEl)) return;

    // Only anchor when opened by a fresh, non-Gear user click/activation
    if (!isFreshNonGearAnchor(lastTrigger)) return;

    const claimed: CapturedAnchor = {
      element: lastTrigger.element,
      rect: { ...lastTrigger.rect },
      isFromGear: false,
      capturedAt: lastTrigger.capturedAt,
    };
    overlayAnchors.set(overlayEl, claimed);
    // Clear so subsequent modals without a new trigger don't reuse an unrelated button
    lastTrigger = null;

    const cardEl = overlayEl.firstElementChild;
    if (cardEl instanceof HTMLElement && resizeObserver && !observedCards.has(cardEl)) {
      observedCards.set(cardEl, overlayEl);
      resizeObserver.observe(cardEl);
    }
  };

  const cleanupDisconnectedCards = () => {
    if (!resizeObserver) return;
    for (const [cardEl, overlayEl] of observedCards.entries()) {
      if (!cardEl.isConnected || !overlayEl.isConnected) {
        resizeObserver.unobserve(cardEl);
        observedCards.delete(cardEl);
      }
    }
  };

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
    cleanupDisconnectedCards();
    const overlays = getActiveOverlays();
    if (overlays.length === 0) return;
    const layout = computeModalViewportLayout(getVisualViewportSnapshot());
    for (const overlayEl of overlays) {
      assignAnchorIfNew(overlayEl);
      syncModalOverlayLayout(overlayEl, layout);
      syncAnchoredOverlay(overlayEl, layout);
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

  const capturePointerTrigger = (e: Event) => {
    const triggerEl = findTriggerElement(e.target);
    if (!triggerEl) return;

    const inGear = isElementInsideGearScope(triggerEl);
    const rect = toAnchorRect(triggerEl.getBoundingClientRect());
    lastTrigger = {
      element: inGear ? null : triggerEl,
      rect,
      isFromGear: inGear,
      capturedAt: Date.now(),
    };
  };

  const captureKeyboardTrigger = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.target instanceof HTMLElement && INPUT_TAGS.has(e.target.tagName)) return;
    capturePointerTrigger(e);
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
    let sawOverlay = false;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (containsOverlayElement(node)) {
          sawOverlay = true;
          break;
        }
      }
      if (sawOverlay) break;
      for (const node of m.removedNodes) {
        if (containsOverlayElement(node)) {
          sawOverlay = true;
          break;
        }
      }
      if (sawOverlay) break;
    }
    if (sawOverlay) {
      // Run immediately so the anchored modal paints right below/above its trigger without flash
      syncAllOverlays();
      scheduleViewportSync();
    }
  });

  syncAllOverlays();

  const vv = window.visualViewport;
  vv?.addEventListener('resize', scheduleViewportSync);
  vv?.addEventListener('scroll', scheduleViewportSync);
  window.addEventListener('resize', scheduleViewportSync);
  window.addEventListener('scroll', scheduleViewportSync, true);
  document.addEventListener('click', capturePointerTrigger, true);
  document.addEventListener('keydown', captureKeyboardTrigger, true);
  document.addEventListener('focusin', handleFocusIn, true);
  observer.observe(document.body, { childList: true, subtree: true });

  return () => {
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    if (focusTimerId !== null) window.clearTimeout(focusTimerId);
    vv?.removeEventListener('resize', scheduleViewportSync);
    vv?.removeEventListener('scroll', scheduleViewportSync);
    window.removeEventListener('resize', scheduleViewportSync);
    window.removeEventListener('scroll', scheduleViewportSync, true);
    document.removeEventListener('click', capturePointerTrigger, true);
    document.removeEventListener('keydown', captureKeyboardTrigger, true);
    document.removeEventListener('focusin', handleFocusIn, true);
    observer.disconnect();
    resizeObserver?.disconnect();
    observedCards.clear();
    for (const overlayEl of getActiveOverlays()) {
      resetModalOverlayLayout(overlayEl);
    }
  };
}
