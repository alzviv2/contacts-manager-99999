import React from 'react';

interface LocationIconProps {
  className?: string;
  size?: number;
  title?: string;
}

/**
 * Approved Add Location Icon (Shape 1):
 * - Filled blue location pin
 * - White circular hole in the center of the pin
 * - Small overlapping circle with a white (+) sign at top-right
 * - No outer square or frame, 100% local offline SVG
 */
export const AddLocationIcon: React.FC<LocationIconProps> = ({
  className = 'h-6 w-6 shrink-0',
  size,
  title,
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    width={size ?? 24}
    height={size ?? 24}
    fill="none"
    className={className}
    aria-hidden={title ? undefined : true}
    role={title ? 'img' : undefined}
  >
    {title ? <title>{title}</title> : null}
    {/* Filled blue location pin */}
    <path
      d="M10.5 3.2C6.634 3.2 3.5 6.334 3.5 10.2C3.5 15.25 10.5 21.5 10.5 21.5C10.5 21.5 17.5 15.25 17.5 10.2C17.5 6.334 14.366 3.2 10.5 3.2Z"
      fill="#2563EB"
      stroke="none"
    />
    {/* White circular cutout hole in center */}
    <circle cx="10.5" cy="10" r="2.65" fill="#FFFFFF" stroke="none" />
    {/* Small overlapping circle with white (+) at top-right */}
    <circle
      cx="17.6"
      cy="6.1"
      r="4.5"
      fill="#2563EB"
      stroke="#FFFFFF"
      strokeWidth="1.25"
    />
    <path
      d="M17.6 3.9V8.3M15.4 6.1H19.8"
      stroke="#FFFFFF"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Official Google Material Symbols Outlined "edit_location_alt" vector icon.
 * Path data sourced verbatim from google/material-design-icons
 * symbols/web/edit_location_alt/materialsymbolsoutlined/edit_location_alt_24px.svg
 * Embedded 100% locally for offline rendering (no runtime Google Fonts request).
 * - Location pin with edit pencil
 * - No (+) sign, no square or outer frame
 * - Default 24x24, adapts to currentColor
 */
export const EditLocationAltIcon: React.FC<LocationIconProps> = ({
  className = 'h-6 w-6 shrink-0',
  size,
  title,
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 -960 960 960"
    width={size ?? 24}
    height={size ?? 24}
    fill="currentColor"
    className={className}
    aria-hidden={title ? undefined : true}
    role={title ? 'img' : undefined}
  >
    {title ? <title>{title}</title> : null}
    <path d="M480-80Q319-217 239.5-334.5T160-552q0-150 96.5-239T480-880q27 0 53.5 4.5T585-863l-65 66q-10-2-19.5-2.5T480-800q-101 0-170.5 69.5T240-552q0 71 59 162.5T480-186q122-112 181-203.5T720-552q0-12-1-24t-3-23l66-66q9 26 13.5 54t4.5 59q0 100-79.5 217.5T480-80Zm0-472Zm254-254-46-46-248 248v84h84l248-248-38-38Zm66 10 28-28q11-11 11-28t-11-28l-28-28q-11-11-28-11t-28 11l-28 28 84 84Z" />
  </svg>
);
