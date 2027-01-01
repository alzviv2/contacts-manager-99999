export interface AnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

export interface AnchoredModalViewport {
  width: number;
  height: number;
  offsetTop: number;
  offsetLeft: number;
}

export interface AnchoredModalLayout {
  placement: 'below' | 'above';
  top: number;
  left: number;
  maxWidth: number;
  maxHeight: number;
  cardWidth: number;
}

export interface CapturedAnchor {
  element: HTMLElement | null;
  rect: AnchorRect;
  isFromGear: boolean;
  capturedAt: number;
}

export const GEAR_SCOPE_SELECTOR =
  '.settings-drawer-backdrop, .settings-drawer-panel, .settings-subpage-dock';

const DEFAULT_FALLBACK_MAX_WIDTH = 440;
const TRIGGER_MAX_AGE_MS = 2000;

/**
 * Computes trigger-anchored position and dimensions for contextual modals outside
 * the Gear drawer. Prefers directly below the trigger; flips above automatically
 * when space below is insufficient; keeps a moderate width with comfortable side
 * margins and clamps horizontally inside viewport bounds.
 */
export function computeAnchoredModalLayout(params: {
  triggerRect: AnchorRect;
  viewport: AnchoredModalViewport;
  desiredHeight: number;
  preferredMaxWidth?: number;
  isRtl?: boolean;
}): AnchoredModalLayout {
  const {
    triggerRect,
    viewport,
    desiredHeight,
    preferredMaxWidth = DEFAULT_FALLBACK_MAX_WIDTH,
    isRtl = true,
  } = params;

  const vw = Math.max(240, Math.round(viewport.width));
  const vh = Math.max(160, Math.round(viewport.height));
  const edgeX = vw < 640 ? Math.max(16, Math.round(vw * 0.06)) : 24;
  const edgeY = vw < 640 ? 12 : 16;
  const gap = 8;

  const maxWidth = Math.max(220, vw - edgeX * 2);
  const viewportCap =
    vw < 640
      ? Math.round(vw * 0.86)
      : vw < 1024
      ? Math.round(vw * 0.78)
      : Math.round(vw * 0.72);
  const cardWidth = Math.max(
    220,
    Math.min(maxWidth, viewportCap, preferredMaxWidth)
  );

  // Trigger coordinates relative to the overlay box (which may be shifted by visualViewport)
  const rawTop = triggerRect.top - viewport.offsetTop;
  const rawBottom = triggerRect.bottom - viewport.offsetTop;
  const rawLeft = triggerRect.left - viewport.offsetLeft;
  const rawRight = triggerRect.right - viewport.offsetLeft;

  const clampedTop = Math.max(edgeY, Math.min(vh - edgeY, rawTop));
  const clampedBottom = Math.max(edgeY, Math.min(vh - edgeY, rawBottom));

  const spaceBelow = Math.max(0, vh - edgeY - clampedBottom - gap);
  const spaceAbove = Math.max(0, clampedTop - edgeY - gap);

  const safeDesiredHeight = Math.max(120, Math.ceil(desiredHeight));
  const minComfortableHeight = Math.min(220, vh - edgeY * 2);

  let placement: 'below' | 'above';
  if (safeDesiredHeight <= spaceBelow) {
    placement = 'below';
  } else if (spaceBelow >= minComfortableHeight && spaceBelow >= spaceAbove) {
    placement = 'below';
  } else if (spaceAbove > spaceBelow) {
    placement = 'above';
  } else {
    placement = 'below';
  }

  let maxHeight: number;
  let top: number;

  if (placement === 'below') {
    maxHeight = Math.max(120, Math.min(spaceBelow, vh - edgeY * 2));
    // If trigger was so close to bottom that spaceBelow < 120, shift upward cleanly inside viewport
    if (spaceBelow < 120) {
      maxHeight = Math.max(120, vh - edgeY * 2);
      const effectiveHeight = Math.min(safeDesiredHeight, maxHeight);
      top = Math.max(edgeY, vh - edgeY - effectiveHeight);
    } else {
      top = Math.round(clampedBottom + gap);
      const maxTopAllowed = Math.max(edgeY, vh - edgeY - Math.min(safeDesiredHeight, maxHeight));
      top = Math.max(edgeY, Math.min(top, maxTopAllowed));
    }
  } else {
    maxHeight = Math.max(120, Math.min(spaceAbove, vh - edgeY * 2));
    const effectiveHeight = Math.min(safeDesiredHeight, maxHeight);
    if (spaceAbove < 120) {
      maxHeight = Math.max(120, vh - edgeY * 2);
      top = edgeY;
    } else {
      top = Math.round(Math.max(edgeY, clampedTop - gap - effectiveHeight));
    }
  }

  // Horizontal alignment: align right edge in RTL, left edge in LTR, then clamp inside viewport
  const idealLeft = isRtl ? rawRight - cardWidth : rawLeft;
  const maxLeft = Math.max(edgeX, vw - edgeX - cardWidth);
  const left = Math.round(Math.max(edgeX, Math.min(maxLeft, idealLeft)));

  return {
    placement,
    top: Math.round(top),
    left,
    maxWidth: Math.round(maxWidth),
    maxHeight: Math.round(maxHeight),
    cardWidth: Math.round(cardWidth),
  };
}

export function isElementInsideGearScope(el: Element | null): boolean {
  if (!el) return false;
  return Boolean(el.closest(GEAR_SCOPE_SELECTOR));
}

export function isOverlayExcludedFromAnchoring(overlayEl: HTMLElement): boolean {
  if (overlayEl.dataset.modalIgnore === 'true') return true;
  if (overlayEl.dataset.modalAnchorIgnore === 'true') return true;
  if (overlayEl.classList.contains('settings-drawer-backdrop')) return true;
  if (overlayEl.querySelector('.settings-drawer-panel')) return true;
  if (isElementInsideGearScope(overlayEl)) return true;
  return false;
}

export function toAnchorRect(rect: DOMRect): AnchorRect {
  return {
    top: rect.top,
    bottom: rect.bottom,
    left: rect.left,
    right: rect.right,
    width: rect.width,
    height: rect.height,
  };
}

export function findTriggerElement(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const interactive = target.closest(
    'button, a, [role="button"], [role="menuitem"], [data-contact-card="true"], [tabindex="0"]'
  );
  if (interactive instanceof HTMLElement) return interactive;
  return target instanceof HTMLElement ? target : null;
}

export function isFreshNonGearAnchor(
  anchor: CapturedAnchor | null,
  now: number = Date.now()
): anchor is CapturedAnchor {
  if (!anchor) return false;
  if (anchor.isFromGear) return false;
  if (now - anchor.capturedAt > TRIGGER_MAX_AGE_MS) return false;
  if (anchor.rect.width <= 0 && anchor.rect.height <= 0) return false;
  return true;
}

/**
 * Estimates the card's true natural height without flickering inline max-height,
 * accounting for inner scrollable regions inside flex-col modal shells.
 */
export function measureModalNaturalHeight(cardEl: HTMLElement): number {
  const rect = cardEl.getBoundingClientRect();
  let extraScroll = 0;

  if (cardEl.scrollHeight > cardEl.clientHeight + 1) {
    extraScroll = Math.max(extraScroll, cardEl.scrollHeight - cardEl.clientHeight);
  }

  const scrollChildren = cardEl.querySelectorAll<HTMLElement>('.overflow-y-auto');
  scrollChildren.forEach((child) => {
    // Only count direct modal body scroll containers to avoid inflating from nested mini-lists
    if (child.parentElement === cardEl || child.parentElement?.parentElement === cardEl) {
      if (child.scrollHeight > child.clientHeight + 1) {
        extraScroll += child.scrollHeight - child.clientHeight;
      }
    }
  });

  return Math.max(120, Math.ceil(rect.height + extraScroll));
}

export function applyAnchoredModalLayout(
  overlayEl: HTMLElement,
  cardEl: HTMLElement,
  layout: AnchoredModalLayout
): void {
  overlayEl.dataset.anchored = 'true';
  overlayEl.dataset.anchorPlacement = layout.placement;

  cardEl.style.top = `${layout.top}px`;
  cardEl.style.left = `${layout.left}px`;
  cardEl.style.right = 'auto';
  cardEl.style.bottom = 'auto';
  cardEl.style.width = `${layout.cardWidth}px`;
  cardEl.style.maxWidth = `${layout.maxWidth}px`;
  cardEl.style.maxHeight = `${layout.maxHeight}px`;
}

export function clearAnchoredModalLayout(
  overlayEl: HTMLElement,
  cardEl: HTMLElement | null
): void {
  delete overlayEl.dataset.anchored;
  delete overlayEl.dataset.anchorPlacement;
  if (cardEl) {
    cardEl.style.top = '';
    cardEl.style.left = '';
    cardEl.style.right = '';
    cardEl.style.bottom = '';
    cardEl.style.width = '';
    cardEl.style.maxWidth = '';
    cardEl.style.maxHeight = '';
  }
}
