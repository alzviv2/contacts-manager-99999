import React from 'react';
import { Icon } from './Icon';

interface SettingsGearButtonProps {
  onClick: () => void;
  ariaLabel: string;
  title?: string;
  badgeCount?: number;
  variant?: 'default' | 'header';
}

export const SettingsGearButton: React.FC<SettingsGearButtonProps> = ({
  onClick,
  ariaLabel,
  title,
  badgeCount = 0,
  variant = 'default',
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    data-tooltip={title || ariaLabel}
    className={
      variant === 'header'
        ? 'group relative inline-flex h-[2.5em] w-[2.5em] min-h-[2.5em] min-w-[2.5em] items-center justify-center rounded-xl border-0 theme-surface hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all shrink-0 text-[#004D46]'
        : 'group relative inline-flex h-[2.5em] w-[2.5em] min-h-[2.5em] min-w-[2.5em] items-center justify-center rounded-full border border-[#E5DFD3] dark:border-slate-700 bg-[#FDFBF7] dark:bg-slate-800/90 text-[#004D46] dark:text-slate-100 hover:bg-[#F3EFE6] dark:hover:bg-slate-700 active:scale-95 transition-all duration-200 shrink-0'
    }
  >
    <Icon
      name="settings"
      size={24}
      className="transition-transform duration-200 group-hover:rotate-45"
    />
    {badgeCount > 0 && (
      <span className="absolute -top-0.5 -left-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#009B72] px-1 text-[10px] font-bold text-white tabular-nums">
        {badgeCount}
      </span>
    )}
  </button>
);
