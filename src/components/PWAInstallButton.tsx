import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Icon } from './Icon';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        data-tooltip="تثبيت التطبيق"
        aria-label="تثبيت التطبيق"
        className="inline-flex items-center gap-1.5 rounded-xl border-0 theme-surface px-3 py-2 text-xs font-medium hover:opacity-90 active:scale-95 transition-all whitespace-nowrap shrink-0"
      >
        <Icon name="download" size={20} className="h-3.5 w-3.5 text-[#004D46]" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          data-tooltip="تثبيت التطبيق على الجهاز"
          aria-label="تثبيت التطبيق"
          className="inline-flex items-center gap-1.5 rounded-xl border-0 theme-surface px-3 py-2 text-xs font-medium hover:opacity-90 active:scale-95 transition-all whitespace-nowrap shrink-0"
        >
          <Icon name="download" size={20} className="h-3.5 w-3.5 text-[#004D46]" />
          <span>تثبيت</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" dir="rtl">
            <div
              data-anchor-max-width="360"
              className="w-[90vw] max-w-full h-auto rounded-xl border theme-surface p-6 shadow-lg max-h-[90dvh] overflow-y-auto"
            >
              <h3 className="text-base font-bold">تثبيت التطبيق على الهاتف أو الجهاز اللوحي</h3>
              <p className="mt-2 text-sm theme-muted-text leading-relaxed">
                1. اضغط على زر <strong>المشاركة</strong> في شريط المتصفح.
                <br />
                2. مرر للأسفل واضغط على <strong>إضافة إلى الشاشة الرئيسية</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                data-tooltip="إغلاق"
                aria-label="إغلاق"
                className="mt-4 w-full rounded-lg bg-[#004D46] py-2 text-sm font-medium hover:opacity-90 transition-colors"
              >
                إغلاق
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
