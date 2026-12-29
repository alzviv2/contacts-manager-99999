import React, { useRef, useState } from 'react';
import { buildWhatsAppAppUrl } from '../services/exportEngine';
import { getDisplayCountryName } from '../data/yemenData';
import type { Contact, ContactViewMode, DisplayPreferences } from '../types/contact';
import { Icon } from './Icon';
import { SmsIcon } from './SmsIcon';
import { WhatsAppIcon } from './WhatsAppIcon';
import { copyTextToClipboard } from '../utils/browserHelpers';

interface ContactCardProps {
  contact: Contact;
  fontSize: DisplayPreferences['fontSize'];
  cardDensity: DisplayPreferences['cardDensity'];
  viewMode?: ContactViewMode;
  selectionMode: boolean;
  isSelected: boolean;
  isFavorite?: boolean;
  onToggleSelect: (id: string) => void;
  onLongPressSelect: (id: string) => void;
  onOpenMenu?: (contact: Contact) => void;
  onToggleFavorite?: (contact: Contact) => void;
  onCopiedToast?: (msg: string) => void;
}

const ContactCardComponent: React.FC<ContactCardProps> = ({
  contact,
  fontSize,
  cardDensity,
  viewMode = 'detailed',
  selectionMode,
  isSelected,
  isFavorite = false,
  onToggleSelect,
  onLongPressSelect,
  onOpenMenu,
  onToggleFavorite,
  onCopiedToast,
}) => {
  const [copiedPhoneIdx, setCopiedPhoneIdx] = useState<number | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggered = useRef(false);

  const startLongPress = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a, input, [data-phone-text="true"]')) return;
    longPressTriggered.current = false;
    pointerStart.current = { x: e.clientX, y: e.clientY };
    longPressTimer.current = setTimeout(() => {
      longPressTriggered.current = true;
      onLongPressSelect(contact.id);
    }, 450);
  };

  const moveLongPress = (e: React.PointerEvent) => {
    if (!pointerStart.current || !longPressTimer.current) return;
    const dist = Math.hypot(
      e.clientX - pointerStart.current.x,
      e.clientY - pointerStart.current.y
    );
    if (dist > 10) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const cancelLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleCopy = async (idx: number, phone: string) => {
    const copied = await copyTextToClipboard(phone);
    if (copied) {
      setCopiedPhoneIdx(idx);
      onCopiedToast?.('تم نسخه إلى الحافظة');
      setTimeout(() => setCopiedPhoneIdx(null), 1500);
    }
  };

  const displayCountry = getDisplayCountryName(contact.country, contact.governorate);
  const addressParts = [
    displayCountry,
    contact.governorate,
    contact.district,
    contact.subDistrict || '',
    contact.street || '',
    contact.village,
  ]
    .map((part) => part.trim())
    .filter((part, idx, arr) => part.length > 0 && (idx === 0 || part !== arr[idx - 1]));

  const addressText = addressParts.join(' - ');

  const isCompactMode = cardDensity === 'compact';

  const paddingClass = isCompactMode
    ? 'p-2'
    : cardDensity === 'spacious'
    ? 'p-4 sm:p-5'
    : 'p-3 sm:p-3.5';

  const metaBarClass = isCompactMode
    ? 'mt-1 px-2 py-0.5 gap-x-2 gap-y-0.5'
    : cardDensity === 'spacious'
    ? 'mt-2 px-3 py-1.5 gap-x-3 gap-y-1'
    : 'mt-1.5 px-2.5 py-1 gap-x-2 gap-y-0.5';

  const phoneListSpacingClass = isCompactMode
    ? 'mt-1 space-y-1'
    : cardDensity === 'spacious'
    ? 'mt-2.5 space-y-1.5'
    : 'mt-1.5 space-y-1';

  const phoneRowPaddingClass = isCompactMode
    ? 'px-2 py-0.5'
    : cardDensity === 'spacious'
    ? 'px-3 py-1.5'
    : 'px-2.5 py-1';

  const titleSizeClass = isCompactMode
    ? 'text-[0.875em] font-bold'
    : 'text-[1em] sm:text-[1.125em] font-bold';

  const bodySizeClass = isCompactMode
    ? 'text-[0.85em]'
    : 'text-[0.9em] sm:text-[1em]';

  const metaSizeClass = isCompactMode ? 'text-[0.78em]' : 'text-[0.85em]';

  const badgeSizeClass = isCompactMode ? 'text-[0.72em]' : 'text-[0.78em]';

  const batchNum = contact.batchNumber.trim();
  const batchBadgeClass = 'theme-surface';

  const hasMetaBar = Boolean(batchNum || addressText);

  const handleCardActivate = () => {
    if (longPressTriggered.current) return;
    if (selectionMode) {
      onToggleSelect(contact.id);
    } else {
      onOpenMenu?.(contact);
    }
  };

  return (
    <article
      role="button"
      tabIndex={0}
      data-font-size={fontSize}
      data-card-density={cardDensity}
      data-view-mode={viewMode}
      onPointerDown={startLongPress}
      onPointerMove={moveLongPress}
      onPointerUp={cancelLongPress}
      onPointerCancel={cancelLongPress}
      onClick={handleCardActivate}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCardActivate();
        }
      }}
      className={`contact-card-shell theme-surface rounded-xl border shadow-sm hover:-translate-y-0.5 hover:shadow-md hover:border-[var(--app-accent)]/45 active:scale-[0.985] transition-all duration-150 cursor-pointer select-none sm:select-text focus:outline-none focus:ring-2 focus:ring-[var(--app-accent)]/30 ${paddingClass} ${
        isSelected ? 'border-[var(--app-accent)] ring-2 ring-[var(--app-accent)]/30 theme-accent-soft' : ''
      }`}
    >
      <div>
        {/* Top row: Contact Name + Eye Button */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {selectionMode && (
              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => onToggleSelect(contact.id)}
                onClick={(e) => e.stopPropagation()}
                className="h-3.5 w-3.5 accent-[#004D46] shrink-0 cursor-pointer"
                aria-label={`تحديد ${contact.name}`}
              />
            )}

            <h3 className={`contact-card-name truncate ${titleSizeClass}`}>{contact.name}</h3>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite?.(contact);
              }}
              style={{ color: isFavorite ? '#FFC107' : 'var(--accent)' }}
              className={`card-action-icon-btn favorite-btn ${isFavorite ? 'is-favorite' : ''}`}
              data-tooltip={isFavorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
              aria-label={isFavorite ? `إزالة ${contact.name} من المفضلة` : `إضافة ${contact.name} إلى المفضلة`}
              aria-pressed={isFavorite}
            >
              <Icon
                name="star"
                size={20}
                fill={isFavorite ? 'currentColor' : 'none'}
                className={`transition-transform duration-150 ${isFavorite ? 'scale-95 origin-center text-[#FFC107]' : 'text-slate-400 dark:text-slate-500'}`}
              />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onOpenMenu) onOpenMenu(contact);
              }}
              style={{ color: 'var(--accent)' }}
              className="card-action-icon-btn person-eye-btn"
              data-tooltip="عرض جهات الاتصال"
              aria-label="عرض جهات الاتصال"
            >
              <Icon name="eye" size={20} />
            </button>
          </div>
        </div>

        {/* Meta Bar: Address + Batch */}
        {hasMetaBar && (
          <div
            className={`flex flex-wrap items-center rounded-lg border theme-elevated ${metaBarClass}`}
          >
            {addressText && (
              <div
                className={`flex items-center gap-1 min-w-0 flex-1 basis-[160px] h-auto overflow-visible theme-muted-text ${metaSizeClass}`}
                title={addressText}
              >
                <span className="home-pin-icon-wrap" aria-hidden="true">
                  <Icon name="map-pin-home" size={20} />
                </span>
                <span className="h-auto overflow-visible leading-tight">
                  {addressText}
                </span>
              </div>
            )}

            {batchNum && (
              <span
                className={`inline-flex items-center rounded border px-1.5 py-0.2 font-bold tabular-nums shrink-0 ${badgeSizeClass} ${batchBadgeClass}`}
              >
                الدفعة {batchNum}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Phone Rows: Phone text + grouped [Call, WhatsApp, Copy] buttons side-by-side */}
      {contact.phones.length > 0 && (
        <div className={phoneListSpacingClass}>
          {contact.phones.map((phone, idx) => {
            const waUrl = buildWhatsAppAppUrl(
              phone,
              contact.country,
              contact.governorate,
              contact.district
            );
            return (
              <div
                key={`${contact.id}_p_${idx}`}
                className={`flex items-center justify-between gap-2 rounded-lg border theme-elevated ${phoneRowPaddingClass}`}
                onClick={(e) => e.stopPropagation()}
              >
                <span
                  dir="ltr"
                  data-phone-text="true"
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleCopy(idx, phone);
                  }}
                  style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
                  className={`font-mono-tabular font-semibold select-none cursor-pointer min-w-0 flex-1 text-right truncate ${bodySizeClass}`}
                >
                  {phone}
                </span>

                <div className="phone-actions-group flex items-center gap-[0.25em] shrink-0 m-0 p-0">
                  <a
                    href={`tel:${phone}`}
                    className="phone-row-btn inline-flex items-center justify-center rounded-[0.4em] hover:bg-teal-50 dark:hover:bg-teal-950/40 active:scale-90 transition-all duration-150 shrink-0"
                    data-tooltip="اتصال"
                    aria-label={`اتصال بـ ${phone}`}
                  >
                    <Icon name="phone" size={20} className="text-[#20B2A6]" />
                  </a>

                  {waUrl && (
                    <a
                      href={waUrl}
                      data-whatsapp-preserved="true"
                      onClick={(e) => e.stopPropagation()}
                      className="phone-row-btn inline-flex items-center justify-center rounded-[0.4em] hover:bg-emerald-50 dark:hover:bg-emerald-950/40 active:scale-90 transition-all duration-150 shrink-0"
                      data-tooltip="محادثة واتساب"
                      aria-label={`محادثة واتساب مع ${phone}`}
                    >
                      <WhatsAppIcon className="text-[#25D366]" />
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleCopy(idx, phone)}
                    className="phone-row-btn inline-flex items-center justify-center rounded-[0.4em] hover:bg-slate-200/70 dark:hover:bg-slate-700/60 active:scale-90 transition-all duration-150 shrink-0"
                    data-tooltip="نسخ الرقم"
                    aria-label={`نسخ ${phone}`}
                  >
                    {copiedPhoneIdx === idx ? (
                      <Icon name="check" size={20} className="text-[#009B72]" />
                    ) : (
                      <Icon name="copy" size={20} className="text-[#004D46]" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      window.location.href = `sms:${phone}`;
                    }}
                    className="phone-row-btn inline-flex items-center justify-center rounded-[0.4em] hover:bg-teal-50 dark:hover:bg-teal-950/40 active:scale-90 transition-all duration-150 shrink-0"
                    data-tooltip="رسالة نصية"
                    aria-label={`رسالة نصية إلى ${phone}`}
                  >
                    <SmsIcon className="text-[#0891b2]" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
};

export const ContactCard = React.memo(ContactCardComponent);
ContactCard.displayName = 'ContactCard';
