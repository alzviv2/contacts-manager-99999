import React from 'react';

interface SmsIconProps extends React.SVGProps<SVGSVGElement> {
  className?: string;
  size?: number | string;
}

export const SmsIcon: React.FC<SmsIconProps> = ({
  className = 'text-[#0891b2]',
  style,
  ...props
}) => {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={{ strokeWidth: 1.5, ...style }}
      aria-hidden="true"
      {...props}
    >
      {/* Single linear speech bubble with tail */}
      <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-4 4v-4a2 2 0 0 1-1-1.7V6z" />

      {/* 3 inner message dots */}
      <circle
        cx="8.5"
        cy="10.5"
        r="1"
        fill="currentColor"
        stroke="none"
        style={{ fill: 'currentColor', stroke: 'none' }}
      />
      <circle
        cx="12"
        cy="10.5"
        r="1"
        fill="currentColor"
        stroke="none"
        style={{ fill: 'currentColor', stroke: 'none' }}
      />
      <circle
        cx="15.5"
        cy="10.5"
        r="1"
        fill="currentColor"
        stroke="none"
        style={{ fill: 'currentColor', stroke: 'none' }}
      />
    </svg>
  );
};
