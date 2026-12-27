import React from 'react';
import type { ThemeGroupId, ThemeId } from '../types/contact';

export type IconName =
  // Standard UI outline icons
  | 'alert-triangle'
  | 'arrow-down-up'
  | 'arrow-right'
  | 'bell'
  | 'check'
  | 'check-circle'
  | 'check-square'
  | 'chevron-down'
  | 'chevron-up'
  | 'clipboard-list'
  | 'clock'
  | 'contact'
  | 'copy'
  | 'database'
  | 'download'
  | 'edit'
  | 'external-link'
  | 'eye'
  | 'eye-off'
  | 'file-json'
  | 'file-spreadsheet'
  | 'file-text'
  | 'file-up'
  | 'filter'
  | 'globe'
  | 'hard-drive'
  | 'history'
  | 'key-round'
  | 'layers'
  | 'lock'
  | 'log-in'
  | 'log-out'
  | 'mail'
  | 'mail-check'
  | 'map-pin'
  | 'map-pin-edit'
  | 'map-pin-home'
  | 'map-pin-plus'
  | 'minus'
  | 'palette'
  | 'phone'
  | 'phone-plus'
  | 'plus'
  | 'refresh-cw'
  | 'replace'
  | 'rotate-ccw'
  | 'search'
  | 'settings'
  | 'shield'
  | 'shield-check'
  | 'sparkles'
  | 'square'
  | 'star'
  | 'trash'
  | 'user'
  | 'user-check'
  | 'user-edit'
  | 'user-eye'
  | 'user-plus'
  | 'users'
  | 'x'
  | 'x-circle'
  // Card, toolbar & channel outline icons
  | 'font-size'
  | 'card-size'
  | 'theme-brush'
  | 'whatsapp'
  | 'sms'
  | 'google'
  | 'card-compact'
  | 'card-comfortable'
  | 'card-spacious'
  | 'card-classic'
  // Theme group & style outline icons (23 styles)
  | 'theme-group-light'
  | 'theme-group-dark'
  | 'theme-forest'
  | 'theme-forest-summer'
  | 'theme-forest-royal-blue'
  | 'theme-ocean'
  | 'theme-light-stained-glass'
  | 'theme-light-paper'
  | 'theme-light'
  | 'theme-cherry-berry-red'
  | 'theme-cherry-sunset-pink'
  | 'theme-cherry-pastel'
  | 'theme-cherry-lavender'
  | 'theme-sunset-sunrise'
  | 'theme-sunset-autumn'
  | 'theme-sunset-gold'
  | 'theme-sunset-arabian'
  | 'theme-sunset-coffee'
  | 'theme-dark-volcanic'
  | 'theme-dark-desert-night'
  | 'theme-dark-lightning'
  | 'theme-dark-royal'
  | 'theme-dark'
  | 'theme-dark-neon'
  | 'theme-dark-moon';

interface IconProps extends React.SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
  ariaLabel?: string;
  rtlFlip?: boolean;
}

const DEFAULT_ICON_SIZE = 20;
const DEFAULT_STROKE_WIDTH = 1.75;

const RTL_FLIP_ICONS = new Set<IconName>(['arrow-right', 'log-in', 'log-out']);

const ICON_PATHS: Record<IconName, React.ReactNode> = {
  'alert-triangle': (
    <>
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </>
  ),
  'arrow-down-up': (
    <>
      <path d="m3 16 4 4 4-4" />
      <path d="M7 20V4" />
      <path d="m21 8-4-4-4 4" />
      <path d="M17 4v16" />
    </>
  ),
  'arrow-right': (
    <>
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </>
  ),
  bell: (
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </>
  ),
  check: <polyline points="20 6 9 17 4 12" />,
  'check-circle': (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  'check-square': (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>
  ),
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  'chevron-up': <path d="m18 15-6-6-6 6" />,
  'clipboard-list': (
    <>
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <path d="M12 11h4" />
      <path d="M12 16h4" />
      <path d="M8 11h.01" />
      <path d="M8 16h.01" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <polyline points="12 7 12 12 15.5 14" />
    </>
  ),
  contact: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <circle cx="12" cy="10" r="2.75" />
      <path d="M8 17.5a4.5 4.5 0 0 1 8 0" />
      <path d="M8 2v2" />
      <path d="M16 2v2" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="5" rx="8.5" ry="3" />
      <path d="M3.5 5v14c0 1.66 3.8 3 8.5 3s8.5-1.34 8.5-3V5" />
      <path d="M3.5 12c0 1.66 3.8 3 8.5 3s8.5-1.34 8.5-3" />
    </>
  ),
  download: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </>
  ),
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </>
  ),
  'external-link': (
    <>
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  'eye-off': (
    <>
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </>
  ),
  'file-json': (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M10 12.5c-.8 0-1 .5-1 1v1c0 .5-.5 1-1 1 .5 0 1 .5 1 1v1c0 .5.2 1 1 1" />
      <path d="M14 12.5c.8 0 1 .5 1 1v1c0 .5.5 1 1 1-.5 0-1 .5-1 1v1c0 .5-.2 1-1 1" />
    </>
  ),
  'file-spreadsheet': (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M8 13h8" />
      <path d="M8 17h8" />
      <path d="M12 11v8" />
    </>
  ),
  'file-text': (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="8" y1="13" x2="16" y2="13" />
      <line x1="8" y1="17" x2="13" y2="17" />
    </>
  ),
  'file-up': (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M12 18v-6" />
      <path d="m9 15 3-3 3 3" />
    </>
  ),
  filter: <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M2.5 12h19" />
      <path d="M12 2.5a14.5 14.5 0 0 1 0 19 14.5 14.5 0 0 1 0-19Z" />
    </>
  ),
  'hard-drive': (
    <>
      <line x1="22" y1="12" x2="2" y2="12" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
      <line x1="6" y1="16" x2="6.01" y2="16" />
      <line x1="10" y1="16" x2="10.01" y2="16" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  'key-round': (
    <>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m21 2-9.6 9.6" />
      <path d="m15.5 7.5 3 3L22 7l-3-3" />
    </>
  ),
  layers: (
    <>
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 12 12 17 22 12" />
      <polyline points="2 17 12 22 22 17" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </>
  ),
  'log-in': (
    <>
      <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
      <polyline points="10 17 15 12 10 7" />
      <line x1="15" y1="12" x2="3" y2="12" />
    </>
  ),
  'log-out': (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </>
  ),
  'mail-check': (
    <>
      <path d="M21 12.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7" />
      <path d="m3 7 9 6 9-6" />
      <path d="m15.5 18 2 2 4-4" />
    </>
  ),
  'map-pin': (
    <>
      <path d="M20 10c0 5-8 11.5-8 11.5S4 15 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.75" />
    </>
  ),
  'map-pin-edit': (
    <>
      <path d="M12 21.5S5 15.2 5 10a7 7 0 1 1 14 0" />
      <circle cx="12" cy="10" r="2.2" />
      <path d="m14.5 20.5 4.8-4.8a1.4 1.4 0 0 1 2 2l-4.8 4.8-2.4.4Z" />
    </>
  ),
  'map-pin-home': (
    <>
      <path d="M20 10c0 5-8 11.5-8 11.5S4 15 4 10a8 8 0 1 1 16 0Z" />
      <path d="M9 12.5V9.2l3-2.2 3 2.2v3.3" />
    </>
  ),
  'map-pin-plus': (
    <>
      <path d="M18.5 10.5c0 4.8-6.5 10.5-6.5 10.5S5.5 15.3 5.5 10.5a6.5 6.5 0 0 1 10-5.47" />
      <circle cx="12" cy="10.5" r="2.2" />
      <path d="M18.5 3.5v5" />
      <path d="M16 6h5" />
    </>
  ),
  minus: <line x1="5" y1="12" x2="19" y2="12" />,
  palette: (
    <>
      <circle cx="13.5" cy="6.5" r=".75" />
      <circle cx="17.5" cy="10.5" r=".75" />
      <circle cx="8.5" cy="7.5" r=".75" />
      <circle cx="6.5" cy="12.5" r=".75" />
      <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.85-.44-1.13-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.55-2.5 5.55-5.55C21.97 6.01 17.46 2 12 2Z" />
    </>
  ),
  phone: (
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
  ),
  'phone-plus': (
    <>
      <path d="M15.5 2v6" />
      <path d="M12.5 5h6" />
      <path d="M21 16.5v2.8a1.9 1.9 0 0 1-2.08 1.9 18.7 18.7 0 0 1-8.15-2.9 18.4 18.4 0 0 1-5.67-5.67A18.7 18.7 0 0 1 2.2 4.48 1.9 1.9 0 0 1 4.1 2.4h2.8a1.9 1.9 0 0 1 1.9 1.63 12 12 0 0 0 .66 2.66 1.9 1.9 0 0 1-.43 2l-1.2 1.2a15.1 15.1 0 0 0 5.67 5.67l1.2-1.2a1.9 1.9 0 0 1 2-.43 12 12 0 0 0 2.66.66 1.9 1.9 0 0 1 1.64 1.91Z" />
    </>
  ),
  plus: (
    <>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </>
  ),
  'refresh-cw': (
    <>
      <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
      <path d="M8 16H3v5" />
    </>
  ),
  replace: (
    <>
      <path d="M14 4c0-1.1.9-2 2-2" />
      <path d="M20 2c1.1 0 2 .9 2 2" />
      <path d="M22 8c0 1.1-.9 2-2 2" />
      <path d="M16 10c-1.1 0-2-.9-2-2" />
      <path d="m3 7 3 3 3-3" />
      <path d="M6 10V5a2 2 0 0 1 2-2h3" />
      <rect x="2" y="14" width="8" height="8" rx="2" />
      <path d="M14 14h6a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-6" />
    </>
  ),
  'rotate-ccw': (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7.5" />
      <line x1="21" y1="21" x2="16.35" y2="16.35" />
    </>
  ),
  settings: (
    <>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  shield: <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />,
  'shield-check': (
    <>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  sparkles: (
    <>
      <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" />
      <path d="M5 3v4" />
      <path d="M7 5H3" />
    </>
  ),
  square: <rect x="3" y="3" width="18" height="18" rx="3" />,
  star: (
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  ),
  trash: (
    <>
      <path d="M3 6h18" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <line x1="10" y1="11" x2="10" y2="17" />
      <line x1="14" y1="11" x2="14" y2="17" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="7.5" r="3.75" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  'user-check': (
    <>
      <circle cx="9" cy="7.5" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="m16 11 2 2 4-4" />
    </>
  ),
  'user-edit': (
    <>
      <circle cx="9.5" cy="7.5" r="3.2" />
      <path d="M3.5 19c0-3.1 2.7-5.5 6-5.5 1.05 0 2.05.24 2.9.66" />
      <path d="M13.5 20.2 13.95 17.65l5.2-5.2a1.45 1.45 0 0 1 2.05 2.05l-5.2 5.2-2.5.5Z" />
    </>
  ),
  'user-eye': (
    <>
      <circle cx="9.5" cy="7.5" r="3.2" />
      <path d="M3.5 19c0-3.1 2.7-5.5 6-5.5 1.1 0 2.1.25 3 .7" />
      <path d="M12.5 17.2c1.1-1.9 2.9-3 4.8-3s3.7 1.1 4.8 3c-1.1 1.9-2.9 3-4.8 3s-3.7-1.1-4.8-3Z" />
      <circle cx="17.3" cy="17.2" r="1.25" />
    </>
  ),
  'user-plus': (
    <>
      <circle cx="9" cy="7.5" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <line x1="19" y1="8" x2="19" y2="14" />
      <line x1="16" y1="11" x2="22" y2="11" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="7.5" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.2a3.5 3.5 0 0 1 0 6.6" />
      <path d="M21.5 20a6.5 6.5 0 0 0-4.2-6" />
    </>
  ),
  x: (
    <>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </>
  ),
  'x-circle': (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <line x1="15" y1="9" x2="9" y2="15" />
      <line x1="9" y1="9" x2="15" y2="15" />
    </>
  ),
  'font-size': (
    <>
      <path d="M2 19 6.5 6h1.5L12.5 19" />
      <path d="M3.8 14.5h7.4" />
      <circle cx="17.5" cy="15.5" r="2.5" />
      <path d="M20 12v7" />
    </>
  ),
  'card-size': (
    <>
      <path d="M6 14.5V5.5A2.5 2.5 0 0 1 8.5 3h10A2.5 2.5 0 0 1 21 5.5v10a2.5 2.5 0 0 1-2.5 2.5H9.5" />
      <path d="m10.5 13.5 6-6" />
      <path d="M13.5 7.5h3v3" />
      <path d="M13.5 13.5h-3v-3" />
      <rect x="2.5" y="14.5" width="7" height="7" rx="1.5" />
    </>
  ),
  'theme-brush': (
    <>
      <path d="M12 2.5 6.3 8.2a8 8 0 1 0 11.4 0Z" />
      <path d="M12 2.5V21" />
    </>
  ),
  whatsapp: (
    <>
      <path d="M3 20.5 4.3 16a8.5 8.5 0 1 1 3.7 3.7L3 20.5Z" />
      <path d="M9.4 9.2c.25-.45.55-.45.85-.45.25 0 .5.05.65.4l.45 1.1c.1.25.05.45-.1.65l-.35.45a5.5 5.5 0 0 0 2.6 2.6l.45-.35c.2-.15.4-.2.65-.1l1.1.45c.35.15.4.4.4.65 0 .45-.3.9-.75 1.15-.55.3-1.45.25-2.55-.25a9.3 9.3 0 0 1-4.1-4.1c-.5-1.1-.55-2-.25-2.55Z" />
    </>
  ),
  sms: (
    <>
      <path d="M21 14.5a2 2 0 0 1-2 2H7.5L3 20.5V5.5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" />
      <line x1="8" y1="10" x2="9.5" y2="10" />
      <line x1="12" y1="10" x2="13.5" y2="10" />
      <line x1="16" y1="10" x2="17" y2="10" />
    </>
  ),
  google: (
    <>
      <path d="M20.5 12.2A8.5 8.5 0 1 1 18 6" />
      <path d="M12 12h8.5" />
    </>
  ),
  'card-compact': (
    <>
      <rect x="3" y="3" width="18" height="7" rx="2" />
      <circle cx="7.5" cy="6.5" r="1.25" />
      <line x1="11" y1="6.5" x2="18" y2="6.5" />
      <rect x="3" y="14" width="18" height="7" rx="2" />
      <circle cx="7.5" cy="17.5" r="1.25" />
      <line x1="11" y1="17.5" x2="18" y2="17.5" />
    </>
  ),
  'card-comfortable': (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="8.5" cy="10" r="2.2" />
      <line x1="13" y1="9" x2="18" y2="9" />
      <line x1="13" y1="11.5" x2="16.5" y2="11.5" />
      <line x1="7" y1="16" x2="17" y2="16" />
    </>
  ),
  'card-spacious': (
    <>
      <rect x="2.5" y="3" width="19" height="18" rx="3.5" />
      <circle cx="8" cy="8.5" r="2.2" />
      <line x1="12.5" y1="7.8" x2="18.5" y2="7.8" />
      <line x1="12.5" y1="10.2" x2="16.5" y2="10.2" />
      <rect x="5.5" y="13.5" width="13" height="4.5" rx="1.5" />
    </>
  ),
  'card-classic': (
    <>
      <rect x="4" y="4" width="4" height="4" rx="1" />
      <line x1="11" y1="6" x2="20" y2="6" />
      <rect x="4" y="10" width="4" height="4" rx="1" />
      <line x1="11" y1="12" x2="20" y2="12" />
      <rect x="4" y="16" width="4" height="4" rx="1" />
      <line x1="11" y1="18" x2="20" y2="18" />
    </>
  ),
  'theme-group-light': (
    <>
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1l2.1-2.1M17 7l2.1-2.1" />
      <path d="M9 12a3 3 0 0 1 6 0" />
    </>
  ),
  'theme-group-dark': (
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  ),
  'theme-forest': (
    <>
      <path d="M12 22v-6" />
      <path d="M8 16h8l-2-4h3l-3-5h2L12 2 8 7h2l-3 5h3z" />
    </>
  ),
  'theme-forest-summer': (
    <>
      <path d="M12 2v3M4.9 4.9l2.1 2.1M2 12h3" />
      <path d="M7 16a5 5 0 0 1 10 0" />
      <path d="M2 19c2 0 3-1 5-1s3 1 5 1 3-1 5-1 3 1 5 1" />
    </>
  ),
  'theme-forest-royal-blue': (
    <path d="M3 18h18l-2-10-4 4-3-7-3 7-4-4z" />
  ),
  'theme-ocean': (
    <>
      <path d="M2 12c2 0 3-2 5-2s3 2 5 2 3-2 5-2 3 2 5 2" />
      <path d="M2 17c2 0 3-2 5-2s3 2 5 2 3-2 5-2 3 2 5 2" />
      <path d="M2 7c2 0 3-2 5-2s3 2 5 2 3-2 5-2 3 2 5 2" />
    </>
  ),
  'theme-light-stained-glass': (
    <>
      <path d="M5 20V11a7 7 0 0 1 14 0v9Z" />
      <path d="M12 4v16M5 12h14M7.5 7.5l9 8.5M16.5 7.5l-9 8.5" />
    </>
  ),
  'theme-light-paper': (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </>
  ),
  'theme-light': (
    <>
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1l2.1-2.1M17 7l2.1-2.1" />
      <path d="M9 12a3 3 0 0 1 6 0" />
    </>
  ),
  'theme-cherry-berry-red': (
    <>
      <path d="M7 15c0-3 2-6 4-7" />
      <path d="M17 15c0-3-2-6-4-7" />
      <path d="M11 8c1-2 3-3 5-3" />
      <circle cx="7" cy="18" r="3" />
      <circle cx="17" cy="18" r="3" />
    </>
  ),
  'theme-cherry-sunset-pink': (
    <>
      <path d="M12 3v3M5.6 10.6l2.1 2.1M18.4 10.6l-2.1 2.1" />
      <path d="M3 17h18" />
      <path d="M7 17a5 5 0 0 1 10 0" />
      <path d="M19 5l.8.8" />
    </>
  ),
  'theme-cherry-pastel': (
    <>
      <path d="M4 18l2-10 4 3 2-5 2 5 4-3 2 10z" />
      <path d="M8 8v3M12 6v5M16 8v3" />
    </>
  ),
  'theme-cherry-lavender': (
    <>
      <path d="M12 21v-6" />
      <path d="M9 15l3-3 3 3" />
      <path d="M8 11l4-4 4 4" />
      <path d="M10 7l2-2 2 2" />
    </>
  ),
  'theme-sunset-sunrise': (
    <path d="M12 2v6M5 9l2 2M19 9l-2 2M2 18h20M7 18a5 5 0 0 1 10 0" />
  ),
  'theme-sunset-autumn': (
    <>
      <path d="M12 3v10" />
      <path d="M12 13c-4 0-7-3-7-7 4 0 7 3 7 7z" />
      <path d="M12 13c4 0 7-3 7-7-4 0-7 3-7 7z" />
      <path d="M9 19h6" />
    </>
  ),
  'theme-sunset-gold': (
    <>
      <path d="M7 3l5 7 5-7" />
      <path d="M12 10l2 4-2 7-2-7z" />
      <path d="M12 15l4-4M12 15l-4-4" />
    </>
  ),
  'theme-sunset-arabian': (
    <>
      <path d="M12 2v3" />
      <path d="M7 5h10l-1 3H8z" />
      <path d="M8 8l-1 11h10l-1-11" />
      <path d="M12 19v3" />
      <path d="M10 11h4M10 14h4" />
    </>
  ),
  'theme-sunset-coffee': (
    <>
      <path d="M4 8h13v7a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" />
      <path d="M17 10h2a3 3 0 0 1 0 6h-2" />
      <path d="M8 3v2M11 3v2M14 3v2" />
    </>
  ),
  'theme-dark-volcanic': (
    <>
      <path d="M3 20h18L14 8h-4L3 20z" />
      <path d="M10 8c0-2 1-3 2-4 1 1 2 2 2 4" />
      <path d="M11 12l1-1 1 1" />
      <path d="M12 14v2" />
    </>
  ),
  'theme-dark-desert-night': (
    <>
      <path d="M3 20c3-4 6-4 9-2s6 2 9-2" />
      <path d="M3 20h18" />
      <path d="M17 5a4 4 0 1 1-3 6.5" />
    </>
  ),
  'theme-dark-lightning': <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  'theme-dark-royal': <path d="M3 18h18l-2-10-4 4-3-7-3 7-4-4z" />,
  'theme-dark': (
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  ),
  'theme-dark-neon': (
    <>
      <path d="M13 2L4 14h7l-1 8 9-12h-7z" />
      <path d="M19 4v3M22 5.5h-3M5 4v3M6.5 5.5h-3" />
    </>
  ),
  'theme-dark-moon': (
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  ),
};

const THEME_ICON_MAP: Record<ThemeId, IconName> = {
  forest: 'theme-forest',
  forest_summer: 'theme-forest-summer',
  forest_royal_blue: 'theme-forest-royal-blue',
  ocean: 'theme-ocean',
  light_stained_glass: 'theme-light-stained-glass',
  light_paper: 'theme-light-paper',
  light: 'theme-light',
  cherry_berry_red: 'theme-cherry-berry-red',
  cherry_sunset_pink: 'theme-cherry-sunset-pink',
  cherry_pastel: 'theme-cherry-pastel',
  cherry_lavender: 'theme-cherry-lavender',
  sunset_sunrise: 'theme-sunset-sunrise',
  sunset_autumn: 'theme-sunset-autumn',
  sunset_gold: 'theme-sunset-gold',
  sunset_arabian: 'theme-sunset-arabian',
  sunset_coffee: 'theme-sunset-coffee',
  dark_volcanic: 'theme-dark-volcanic',
  dark_desert_night: 'theme-dark-desert-night',
  dark_lightning: 'theme-dark-lightning',
  dark_royal: 'theme-dark-royal',
  dark: 'theme-dark',
  dark_neon: 'theme-dark-neon',
  dark_moon: 'theme-dark-moon',
};

export function getThemeIconName(themeId: ThemeId): IconName {
  return THEME_ICON_MAP[themeId] || 'theme-light';
}

export function getThemeGroupIconName(groupId: ThemeGroupId): IconName {
  return groupId === 'dark' ? 'theme-group-dark' : 'theme-group-light';
}

export const Icon: React.FC<IconProps> = ({
  name,
  size = DEFAULT_ICON_SIZE,
  ariaLabel,
  rtlFlip,
  className = '',
  strokeWidth = DEFAULT_STROKE_WIDTH,
  ...rest
}) => {
  const shouldFlip = rtlFlip ?? RTL_FLIP_ICONS.has(name);
  const combinedClassName = [
    'shrink-0',
    shouldFlip ? 'rtl:-scale-x-100' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
      className={combinedClassName}
      {...rest}
    >
      {ICON_PATHS[name]}
    </svg>
  );
};
