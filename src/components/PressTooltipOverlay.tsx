import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface AnchorRect {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

interface TooltipState {
  id: number;
  text: string;
  anchor: AnchorRect;
  left: number;
  top: number;
  ready: boolean;
}

const INTERACTIVE_SELECTOR =
  'button, a, [data-tooltip], [title], [aria-label], [role="button"], [role="radio"], summary';
const VIEWPORT_MARGIN = 10;
const AUTO_HIDE_MS = 2000;

function extractTooltipText(el: HTMLElement): string {
  const candidates = [
    el.getAttribute('data-tooltip'),
    el.getAttribute('title'),
    el.getAttribute('aria-label'),
  ];
  for (const c of candidates) {
    const clean = (c || '').trim();
    if (clean) return clean;
  }
  if (el.tagName === 'ARTICLE') return '';
  const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (text.length <= 42) return text;
  const primaryLabel = (
    el.querySelector('.font-bold, .font-semibold, .font-medium, span')?.textContent || ''
  )
    .replace(/\s+/g, ' ')
    .trim();
  if (primaryLabel && primaryLabel.length <= 42) return primaryLabel;
  return `${text.slice(0, 40).trimEnd()}…`;
}

function getAnchorRect(el: HTMLElement): AnchorRect {
  const rect = el.getBoundingClientRect();
  return {
    top: rect.top,
    bottom: rect.bottom,
    left: rect.left,
    width: rect.width,
  };
}

export const PressTooltipOverlay: React.FC = () => {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastShownAtRef = useRef<number>(0);
  const nextIdRef = useRef<number>(1);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const hideTooltip = () => {
      clearTimer();
      setTooltip(null);
    };

    const showForTarget = (el: HTMLElement, durationMs = AUTO_HIDE_MS) => {
      if (el.getAttribute('data-own-tooltip') === 'true') {
        hideTooltip();
        return;
      }
      if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') {
        return;
      }
      const text = extractTooltipText(el);
      if (!text) return;

      const anchor = getAnchorRect(el);
      if (anchor.width === 0 && anchor.top === 0 && anchor.bottom === 0) return;

      clearTimer();
      lastShownAtRef.current = Date.now();
      const id = nextIdRef.current++;
      setTooltip({
        id,
        text,
        anchor,
        left: Math.max(VIEWPORT_MARGIN, anchor.left + anchor.width / 2),
        top: Math.max(VIEWPORT_MARGIN, anchor.top - 8),
        ready: false,
      });

      timerRef.current = setTimeout(() => {
        setTooltip(null);
      }, durationMs);
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest(
        INTERACTIVE_SELECTOR
      ) as HTMLElement | null;
      if (!target) {
        hideTooltip();
        return;
      }
      showForTarget(target, AUTO_HIDE_MS);
    };

    const handlePointerOver = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const target = (e.target as HTMLElement | null)?.closest(
        INTERACTIVE_SELECTOR
      ) as HTMLElement | null;
      if (!target) return;
      showForTarget(target, AUTO_HIDE_MS);
    };

    const handlePointerOut = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const related = e.relatedTarget as HTMLElement | null;
      const nextTarget = related?.closest(INTERACTIVE_SELECTOR) as HTMLElement | null;
      if (!nextTarget) {
        hideTooltip();
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = (e.target as HTMLElement | null)?.closest(
        INTERACTIVE_SELECTOR
      ) as HTMLElement | null;
      if (!target) return;
      showForTarget(target, AUTO_HIDE_MS);
    };

    const handleFocusOut = (e: FocusEvent) => {
      const related = e.relatedTarget as HTMLElement | null;
      const nextTarget = related?.closest(INTERACTIVE_SELECTOR) as HTMLElement | null;
      if (!nextTarget) {
        hideTooltip();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        hideTooltip();
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const active = document.activeElement as HTMLElement | null;
      if (!active) return;
      if (active.matches(INTERACTIVE_SELECTOR)) {
        showForTarget(active, AUTO_HIDE_MS);
      }
    };

    const hideTooltipOnScroll = () => {
      if (Date.now() - lastShownAtRef.current < 220) return;
      hideTooltip();
    };

    document.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
    document.addEventListener('pointerover', handlePointerOver, { capture: true, passive: true });
    document.addEventListener('pointerout', handlePointerOut, { capture: true, passive: true });
    document.addEventListener('focusin', handleFocusIn, { capture: true, passive: true });
    document.addEventListener('focusout', handleFocusOut, { capture: true, passive: true });
    document.addEventListener('keydown', handleKeyDown, { capture: true, passive: true });
    window.addEventListener('scroll', hideTooltipOnScroll, { capture: true, passive: true });
    window.addEventListener('resize', hideTooltip, { passive: true });

    return () => {
      clearTimer();
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('pointerover', handlePointerOver, true);
      document.removeEventListener('pointerout', handlePointerOut, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', hideTooltipOnScroll, true);
      window.removeEventListener('resize', hideTooltip);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tooltip || !tooltipRef.current) return;
    const tipRect = tooltipRef.current.getBoundingClientRect();
    const vw = window.innerWidth || 390;
    const vh = window.innerHeight || 844;
    const tipW = tipRect.width || 80;
    const tipH = tipRect.height || 28;
    const gap = 8;

    const anchorCenterX = tooltip.anchor.left + tooltip.anchor.width / 2;
    const maxLeft = Math.max(VIEWPORT_MARGIN, vw - VIEWPORT_MARGIN - tipW);
    const clampedLeft = Math.max(VIEWPORT_MARGIN, Math.min(maxLeft, anchorCenterX - tipW / 2));

    const topCandidate = tooltip.anchor.top - gap - tipH;
    const bottomCandidate = tooltip.anchor.bottom + gap;
    const fitsTop = topCandidate >= VIEWPORT_MARGIN;
    const fitsBottom = bottomCandidate + tipH <= vh - VIEWPORT_MARGIN;

    let finalTop: number;
    if (fitsTop) {
      finalTop = topCandidate;
    } else if (fitsBottom) {
      finalTop = bottomCandidate;
    } else {
      const maxTop = Math.max(VIEWPORT_MARGIN, vh - VIEWPORT_MARGIN - tipH);
      const preferred =
        tooltip.anchor.top > vh - tooltip.anchor.bottom ? topCandidate : bottomCandidate;
      finalTop = Math.max(VIEWPORT_MARGIN, Math.min(maxTop, preferred));
    }

    if (
      !tooltip.ready ||
      Math.abs(tooltip.left - clampedLeft) > 0.5 ||
      Math.abs(tooltip.top - finalTop) > 0.5
    ) {
      setTooltip((prev) =>
        prev && prev.id === tooltip.id
          ? { ...prev, left: clampedLeft, top: finalTop, ready: true }
          : prev
      );
    }
  }, [tooltip]);

  if (!tooltip) return null;

  return (
    <div
      ref={tooltipRef}
      role="tooltip"
      dir="rtl"
      style={{
        left: `${tooltip.left}px`,
        top: `${tooltip.top}px`,
        opacity: tooltip.ready ? 1 : 0,
      }}
      className="pointer-events-none fixed z-[120] max-w-[min(260px,calc(100vw-20px))] truncate rounded-lg border border-[var(--app-border)] bg-[var(--app-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--app-text)] shadow-lg transition-opacity duration-100"
    >
      {tooltip.text}
    </div>
  );
};
