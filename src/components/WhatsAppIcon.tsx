import React from 'react';

export const WhatsAppIcon: React.FC<{ className?: string }> = ({
  className = 'text-[#25D366]',
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="#25D366"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ color: '#25D366' }}
    className={className}
    aria-hidden="true"
  >
    <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z" />
    <path
      fill="#25D366"
      stroke="none"
      transform="translate(-1 1)"
      d="M9 8.5c0 3.6 2.9 6.5 6.5 6.5l1.5-1.5-2.3-1.3-1.1.9c-.9-.4-2.1-1.6-2.5-2.5l.9-1.1L10.5 7z"
    />
  </svg>
);
