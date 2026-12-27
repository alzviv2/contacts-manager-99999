import React, { useEffect, useRef, useState } from 'react';
import type { ContactViewMode, DisplayPreferences } from '../types/contact';
import { Icon } from './Icon';

interface CardDensitySwitcherProps {
  viewMode: ContactViewMode;
  onViewModeChange: (mode: ContactViewMode) => void;
  cardDensity: DisplayPreferences['cardDensity'];
  onCardDensityChange: (density: DisplayPreferences['cardDensity']) => void;
}

interface DensityOption {
  id: string;
  label: string;
  type: 'view' | 'density';
  viewMode?: ContactViewMode;
  density?: DisplayPreferences['cardDensity'];
  icon: React.ReactNode;
}

const OPTIONS: DensityOption[] = [
  {
    id: 'compact',
    label: 'صغير (مضغوط)',
    type: 'density',
    density: 'compact',
    icon: <Icon name="card-compact" size={20} />,
  },
  {
    id: 'comfortable',
    label: 'متوسط (مريح)',
    type: 'density',
    density: 'comfortable',
    icon: <Icon name="card-comfortable" size={20} />,
  },
  {
    id: 'spacious',
    label: 'كبير (واسع)',
    type: 'density',
    density: 'spacious',
    icon: <Icon name="card-spacious" size={20} />,
  },
  {
    id: 'classic',
    label: 'كلاسيكي (قائمة)',
    type: 'view',
    viewMode: 'classic',
    icon: <Icon name="card-classic" size={20} />,
  },
];

interface FixedTooltipState {
  id: string;
  label: string;
  x: number;
  y: number;
  placeBelow: boolean;
}

export const CardDensitySwitcher: React.FC<CardDensitySwitcherProps> = ({
  viewMode,
  onViewModeChange,
  cardDensity,
  onCardDensityChange,
}) => {
  const [tooltip, setTooltip] = useState<FixedTooltipState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownAtRef = useRef<number>(0);

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    const handleScroll = () => {
      if (Date.now() - shownAtRef.current < 220) return;
      clearTimer();
      setTooltip(null);
    };
    const handleOutsideOrEsc = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      if (
        e.type === 'pointerdown' &&
        (e.target as HTMLElement | null)?.closest('[data-own-tooltip="true"]')
      ) {
        return;
      }
      clearTimer();
      setTooltip(null);
    };
    window.addEventListener('scroll', handleScroll, true);
    document.addEventListener('pointerdown', handleOutsideOrEsc, true);
    document.addEventListener('keydown', handleOutsideOrEsc, true);
    return () => {
      clearTimer();
      window.removeEventListener('scroll', handleScroll, true);
      document.removeEventListener('pointerdown', handleOutsideOrEsc, true);
      document.removeEventListener('keydown', handleOutsideOrEsc, true);
    };
  }, []);

  const showTooltipForButton = (
    el: HTMLElement,
    id: string,
    label: string,
    autoHideMs?: number
  ) => {
    const rect = el.getBoundingClientRect();
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const estHalfWidth = Math.min(100, Math.max(36, label.length * 4 + 16));
    const margin = 12;
    const clampedX = Math.max(
      margin + estHalfWidth,
      Math.min(vw - margin - estHalfWidth, rect.left + rect.width / 2)
    );
    const placeBelow = rect.top < 46;

    clearTimer();
    shownAtRef.current = Date.now();
    setTooltip({
      id,
      label,
      x: clampedX,
      y: placeBelow ? rect.bottom + 8 : rect.top - 8,
      placeBelow,
    });

    if (autoHideMs) {
      timerRef.current = setTimeout(() => {
        setTooltip(null);
      }, autoHideMs);
    }
  };

  const handleSelect = (el: HTMLElement, opt: DensityOption) => {
    if (opt.type === 'view' && opt.viewMode) {
      onViewModeChange(opt.viewMode);
    } else if (opt.type === 'density' && opt.density) {
      if (viewMode === 'classic') onViewModeChange('detailed');
      onCardDensityChange(opt.density);
    }
    showTooltipForButton(el, opt.id, opt.label, 2000);
  };

  return (
    <div
      role="radiogroup"
      aria-label="خيارات حجم البطاقات والعرض"
      className="inline-grid grid-cols-4 items-center gap-[0.2em] rounded-[0.75em] border theme-surface p-[0.2em] shadow-xs shrink-0 h-[2.5em] min-h-[2.5em] box-border"
    >
      {tooltip && (
        <div
          role="tooltip"
          dir="rtl"
          style={{
            left: `${tooltip.x}px`,
            top: `${tooltip.y}px`,
            transform: tooltip.placeBelow ? 'translate(-50%, 0%)' : 'translate(-50%, -100%)',
          }}
          className="pointer-events-none fixed z-[100] whitespace-nowrap rounded-[0.5em] border border-[var(--app-border)] bg-[var(--app-elevated)] px-[0.7em] py-[0.3em] text-[0.8rem] font-semibold text-[var(--app-text)] shadow-lg"
        >
          {tooltip.label}
        </div>
      )}

      {OPTIONS.map((opt) => {
        const isActive =
          opt.type === 'view'
            ? viewMode === opt.viewMode
            : viewMode !== 'classic' && cardDensity === opt.density;

        return (
          <div key={opt.id} className="relative flex items-center justify-center h-full">
            <button
              type="button"
              role="radio"
              aria-checked={isActive}
              aria-label={opt.label}
              data-own-tooltip="true"
              onMouseEnter={(e) => showTooltipForButton(e.currentTarget, opt.id, opt.label)}
              onMouseLeave={() => {
                clearTimer();
                setTooltip((curr) => (curr?.id === opt.id ? null : curr));
              }}
              onFocus={(e) => showTooltipForButton(e.currentTarget, opt.id, opt.label)}
              onBlur={() => {
                clearTimer();
                setTooltip((curr) => (curr?.id === opt.id ? null : curr));
              }}
              onClick={(e) => handleSelect(e.currentTarget, opt)}
              className={`inline-flex h-full min-w-[2.2em] w-auto px-[0.45em] items-center justify-center rounded-[0.55em] border transition-all duration-150 active:scale-95 ${
                isActive
                  ? 'active border-[var(--accent)] bg-[#004D46] text-white shadow-xs'
                  : 'border-transparent theme-muted-text hover:bg-black/5 dark:hover:bg-white/10 hover:text-[#004D46]'
              }`}
            >
              {opt.icon}
            </button>
          </div>
        );
      })}
    </div>
  );
};
