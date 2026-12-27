import React from 'react';
import { DEFAULT_FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE } from '../utils/displayPrefs';
import { Icon } from './Icon';

interface FontSizeStepperProps {
  fontSize: number;
  min?: number;
  max?: number;
  defaultSize?: number;
  onChange: (nextSize: number) => void;
  onReset: () => void;
}

export const FontSizeStepper: React.FC<FontSizeStepperProps> = ({
  fontSize,
  min = MIN_FONT_SIZE,
  max = MAX_FONT_SIZE,
  defaultSize = DEFAULT_FONT_SIZE,
  onChange,
  onReset,
}) => {
  const safeSize = Math.min(max, Math.max(min, Math.round(Number(fontSize) || defaultSize)));
  const canIncrease = safeSize < max;
  const canDecrease = safeSize > min;
  const isDefault = safeSize === defaultSize;

  return (
    <div
      role="group"
      aria-label="التحكم بحجم الخط"
      className="font-size-stepper inline-flex h-[2.5em] min-h-[2.5em] w-auto shrink-0 items-center justify-center gap-[0.25em] rounded-full border theme-surface px-[0.28em] shadow-xs box-border"
    >
      {/* 1. First circle: (+) Increase font size */}
      <button
        type="button"
        onClick={() => onChange(Math.min(max, safeSize + 1))}
        disabled={!canIncrease}
        aria-label="تكبير حجم الخط"
        title={`تكبير حجم الخط (${Math.min(max, safeSize + 1)} بكسل)`}
        data-tooltip={`تكبير الخط (${max} بكسل كحد أقصى)`}
        className="font-size-stepper-circle inline-flex h-[1.9em] w-[1.9em] min-h-[1.9em] min-w-[1.9em] shrink-0 items-center justify-center rounded-full border border-[var(--app-border)] theme-elevated p-0 leading-none transition-all duration-150 hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:border-[var(--app-border)] disabled:hover:text-current"
      >
        <Icon name="plus" width="1.15em" height="1.15em" size={20} className="font-size-stepper-icon" />
      </button>

      {/* 2. Middle circle: Current font size number (click resets to default 14px) */}
      <button
        type="button"
        onClick={onReset}
        aria-label={`حجم الخط الحالي ${safeSize} بكسل، اضغط لإعادة الضبط إلى ${defaultSize} بكسل`}
        title={`إعادة ضبط حجم الخط إلى ${defaultSize} بكسل`}
        data-tooltip={`إعادة الضبط إلى ${defaultSize} بكسل`}
        className={`font-size-stepper-circle font-size-stepper-value inline-flex h-[1.9em] w-[1.9em] min-h-[1.9em] min-w-[1.9em] shrink-0 items-center justify-center rounded-full border p-0 font-bold tabular-nums leading-none transition-all duration-150 active:scale-95 ${
          isDefault
            ? 'border-[var(--app-border)] theme-elevated'
            : 'border-[var(--accent)] theme-accent-soft text-[var(--accent)]'
        }`}
      >
        {safeSize}
      </button>

      {/* 3. Third circle: (−) Decrease font size */}
      <button
        type="button"
        onClick={() => onChange(Math.max(min, safeSize - 1))}
        disabled={!canDecrease}
        aria-label="تصغير حجم الخط"
        title={`تصغير حجم الخط (${Math.max(min, safeSize - 1)} بكسل)`}
        data-tooltip={`تصغير الخط (${min} بكسل كحد أدنى)`}
        className="font-size-stepper-circle inline-flex h-[1.9em] w-[1.9em] min-h-[1.9em] min-w-[1.9em] shrink-0 items-center justify-center rounded-full border border-[var(--app-border)] theme-elevated p-0 leading-none transition-all duration-150 hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:border-[var(--app-border)] disabled:hover:text-current"
      >
        <Icon name="minus" width="1.15em" height="1.15em" size={20} className="font-size-stepper-icon" />
      </button>
    </div>
  );
};
