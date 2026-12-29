import React from 'react';
import { Icon } from './Icon';

interface SettingsBackButtonProps {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}

export const SettingsBackButton: React.FC<SettingsBackButtonProps> = ({
  onClick,
  disabled = false,
  label = 'رجوع',
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    data-tooltip="العودة إلى الإعدادات السابقة"
    aria-label={label}
    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-[var(--app-primary-strong)] hover:opacity-90 disabled:opacity-50 shrink-0 transition-opacity"
  >
    <Icon name="arrow-right" size={16} className="h-4 w-4 shrink-0" />
    <span>{label}</span>
  </button>
);
