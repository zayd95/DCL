import React from 'react';

// DEPOTEK pictograms share a 24-unit grid, rounded terminals and open counters.
// Each mark uses the foreground of its button, including the selected state.
type Props = { size?: number | string; className?: string };
export type HubIcon = React.ComponentType<Props>;

function mark(name: string, drawing: React.ReactNode) {
  function Mark({ size = 24, className }: Props) {
    return (
      <svg
        aria-hidden="true"
        focusable="false"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
        fillRule="evenodd"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
      >
        {drawing}
      </svg>
    );
  }
  Mark.displayName = name;
  return Mark;
}

export const HomeMark = mark(
  'HomeMark',
  <path d="M2.9 9.2 9.8 3a3.3 3.3 0 0 1 4.4 0l6.9 6.2c.6.5.9 1.3.8 2.1l-.8 7.4c-.2 1.8-1.3 2.9-3.1 2.9h-3.1v-6.1a2.9 2.9 0 0 0-5.8 0v6.1H6c-1.8 0-2.9-1.1-3.1-2.9l-.8-7.4c-.1-.8.2-1.6.8-2.1Z" />,
);

export const Parcel = mark(
  'Parcel',
  <>
    <path d="M3 6.3 10.8 2c.8-.4 1.6-.4 2.4 0L21 6.3 12 11Z" />
    <path d="m2 8 4 2.1v4.2l2.6 1.4v-4.2l2.5 1.3v9.6l-7.5-4A2.9 2.9 0 0 1 2 15.8Z" />
    <path opacity=".78" d="M22 8v7.8c0 1.1-.5 2-1.6 2.6l-7.5 4v-9.6Z" />
  </>,
);

export const Transfer = mark(
  'Transfer',
  <path d="M3.3 6H15V3.3c0-1.1 1.2-1.7 2-1l5 4.4c.5.5.5 1.2 0 1.7l-5 4.3c-.8.7-2 .1-2-1V9H3.3a1.5 1.5 0 0 1 0-3Zm17.4 12H9v2.7c0 1.1-1.2 1.7-2 1l-5-4.4c-.5-.5-.5-1.2 0-1.7l5-4.3c.8-.7 2-.1 2 1V15h11.7a1.5 1.5 0 0 1 0 3Z" />,
);

export const Ledger = mark(
  'Ledger',
  <>
    <path d="M2 6.8A3.6 3.6 0 0 1 5.2 3.2L16.6 2C18 1.9 19 2.7 19 4.2v.6L5.5 6.1c-.9.1-.9 1.4.1 1.4H19c1.8 0 2.9 1.2 2.9 2.9v.8h-5a3.6 3.6 0 0 0 0 7.2h5v.4a3 3 0 0 1-3 3H5.6A3.6 3.6 0 0 1 2 18.2Z" />
    <path d="M17 12.7h5.4v4.2H17a2.1 2.1 0 0 1 0-4.2Zm.3 1.2a.9.9 0 1 0 0 1.8.9.9 0 1 0 0-1.8" />
  </>,
);

export const Scan = mark(
  'Scan',
  <>
    <path
      d="M2.5 8V5.6Q2.5 2.5 5.6 2.5H8m8 0h2.4q3.1 0 3.1 3.1V8m0 8v2.4q0 3.1-3.1 3.1H16m-8 0H5.6q-3.1 0-3.1-3.1V16"
      stroke="currentColor"
      fill="none"
      strokeWidth="2.35"
    />
    <rect x="6.3" y="7.7" width="2.5" height="8.6" rx="1.1" />
    <rect x="10.7" y="7.7" width="1.65" height="8.6" rx=".8" />
    <rect x="14.3" y="7.7" width="3.4" height="8.6" rx="1.2" />
  </>,
);

export const Invoice = mark(
  'Invoice',
  <path d="M4 5.1C4 3.1 5.1 2 7.1 2h9.8C18.9 2 20 3.1 20 5.1v15.8c0 .9-.9 1.4-1.7.9l-2.4-1.6-3.2 1.9c-.4.3-1 .3-1.4 0l-3.2-1.9-2.4 1.6c-.8.5-1.7 0-1.7-.9ZM8 6a1 1 0 1 0 0 2h8a1 1 0 1 0 0-2Zm0 4a1 1 0 1 0 0 2h5a1 1 0 1 0 0-2Zm5 4.5a1 1 0 1 0 0 2h3a1 1 0 1 0 0-2Z" />,
);

export const Cash = mark(
  'Cash',
  <>
    <path d="M4.4 4h15.2a3 3 0 0 1 3 3v7.2a3 3 0 0 1-3 3H4.4a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3ZM12 7.1a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7Zm-6.5 2.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 1 0 0-2.2Zm13 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 1 0 0-2.2Z" />
    <rect x="4" y="18.9" width="16" height="2.1" rx="1.05" opacity=".75" />
  </>,
);

export const Voice = mark(
  'Voice',
  <>
    <rect x="1.5" y="9.2" width="2.8" height="6.4" rx="1.4" />
    <rect x="6.1" y="5" width="2.8" height="14.8" rx="1.4" />
    <rect x="10.7" y="1.6" width="2.8" height="20.8" rx="1.4" />
    <rect x="15.3" y="7.3" width="2.8" height="9.8" rx="1.4" />
    <rect x="19.9" y="9.9" width="2.8" height="4.5" rx="1.4" />
  </>,
);

export const Insights = mark(
  'Insights',
  <>
    <rect x="2.2" y="12" width="5" height="9.5" rx="2.2" />
    <rect x="9.5" y="2.5" width="5" height="19" rx="2.2" />
    <rect x="16.8" y="7" width="5" height="14.5" rx="2.2" />
  </>,
);

export const Receive = mark(
  'Receive',
  <>
    <path
      d="M12 2.5v11m-4.7-4.3 4.7 4.7 4.7-4.7"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.8"
    />
    <path d="M2 14a1.4 1.4 0 0 1 1.4-1.4h1.9L9.7 17h4.6l4.4-4.4h1.9A1.4 1.4 0 0 1 22 14v4c0 2.2-1.3 3.5-3.5 3.5h-13C3.3 21.5 2 20.2 2 18Z" />
  </>,
);

export const Expiry = mark(
  'Expiry',
  <path d="M12 1.8a10.2 10.2 0 1 0 0 20.4 10.2 10.2 0 1 0 0-20.4Zm-1 5a1.1 1.1 0 1 1 2.2 0v4.6l3.2 2a1.1 1.1 0 1 1-1.2 1.9l-3.7-2.4a1 1 0 0 1-.5-.9Z" />,
);

export const Document = mark(
  'Document',
  <>
    <path d="M4 5a3 3 0 0 1 3-3h6v5.6A2.4 2.4 0 0 0 15.4 10H21v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3Zm4 7.3a1 1 0 0 0 0 2h9a1 1 0 0 0 0-2Zm0 4.2a1 1 0 0 0 0 2h6a1 1 0 0 0 0-2Z" />
    <path d="M14.8 2.6 20.5 8.2h-5.7Z" opacity=".72" />
  </>,
);

export const Depot = mark(
  'Depot',
  <path d="M2 8c0-1 .5-1.7 1.5-2.2l7.2-3.5c.9-.4 1.7-.4 2.6 0l7.2 3.5C21.5 6.3 22 7 22 8v12a1.5 1.5 0 0 1-1.5 1.5H19V10.8c0-.7-.5-1.3-1.3-1.3H6.3c-.8 0-1.3.6-1.3 1.3v10.7H3.5A1.5 1.5 0 0 1 2 20ZM7 11.4h10v2H7Zm0 3.9h10v2H7Zm0 3.9h10v2.3H7Z" />,
);

export const Cold = mark(
  'Cold',
  <path
    d="M12 2v20M9 3.8l3 3 3-3M9 20.2l3-3 3 3M3.4 7l17.2 10M3.4 10.5l4.1-1-1.1-4.2m14.2 8.2-4.1 1 1.1 4.2M3.4 17 20.6 7M6.4 18.7l1.1-4.2-4.1-1m14.2-8.2-1.1 4.2 4.1 1"
    stroke="currentColor"
    strokeWidth="2.1"
    fill="none"
  />,
);

export const Clients = mark(
  'Clients',
  <>
    <circle cx="9" cy="7" r="4.25" />
    <path d="M1.1 18.3c0-3.2 3.9-5.3 7.9-5.3s7.9 2.1 7.9 5.3c0 1.6-.7 2.5-2.3 2.5H3.4c-1.6 0-2.3-.9-2.3-2.5Z" />
    <path
      d="M14 3.8a4.3 4.3 0 1 1 0 6.6 6.1 6.1 0 0 0 0-6.6ZM15.8 13c4.4.1 7.2 2.4 7.2 5 0 1.5-.9 2.3-2.2 2.3h-2.4c.9-2.8-.1-5.2-2.6-7.3Z"
      opacity=".74"
    />
  </>,
);

export const AddClient = mark(
  'AddClient',
  <>
    <circle cx="8.5" cy="7" r="4.2" />
    <path d="M1 18.3C1 15 4.7 13 8.5 13s7.5 2 7.5 5.3q0 2.4-2.2 2.4H3.2Q1 20.7 1 18.3Z" />
    <path
      d="M18.9 6.5v7.2M15.3 10.1h7.2"
      stroke="currentColor"
      strokeWidth="2.4"
    />
  </>,
);

export const Alerts = mark(
  'Alerts',
  <path d="M4.6 9.1a7.4 7.4 0 1 1 14.8 0c0 3.9 1.7 4.9 2 6.6.3 1.4-.4 2.3-1.9 2.3h-15c-1.5 0-2.2-.9-1.9-2.3.3-1.7 2-2.7 2-6.6ZM8.7 19.8h6.6a3.5 3.5 0 0 1-6.6 0Z" />,
);

export const Inventory = mark(
  'Inventory',
  <>
    <rect x="8" y="1.5" width="8" height="4.2" rx="1.7" />
    <path d="M6.4 3.5v1.1c0 1.6 1.1 2.7 2.7 2.7h5.8c1.6 0 2.7-1.1 2.7-2.7V3.5c1.8 0 3.2 1.4 3.2 3.2v12.2c0 2.1-1.2 3.3-3.3 3.3h-11c-2.1 0-3.3-1.2-3.3-3.3V6.7c0-1.8 1.4-3.2 3.2-3.2ZM7 14.6l3.1 3.1a1.1 1.1 0 0 0 1.6 0l5.6-5.6a1.1 1.1 0 0 0-1.6-1.6l-4.8 4.8L8.6 13A1.1 1.1 0 0 0 7 14.6Z" />
  </>,
);

export const Rental = mark(
  'Rental',
  <path d="M9 11.4a6.8 6.8 0 1 1 3.6 3.6l-2.3 2.3h-2v2h-2v2.4H2.1v-4.2Zm7.8-5.9a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 1 0 0-3.6Z" />,
);

export const Relocate = mark(
  'Relocate',
  <>
    <rect x="1.5" y="4.5" width="9.7" height="15" rx="2.5" />
    <path
      d="M13.9 12H22m-4.2-4.2L22 12l-4.2 4.2"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.35"
    />
  </>,
);

export const RoomExit = mark(
  'RoomExit',
  <>
    <path d="M4 21.5v-16c0-1.5 1.1-2.6 2.6-2.6H16V21.5Zm8.7-10.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 1 0 0-2.4Z" />
    <path d="M18 3h.5Q21 3 21 5.5v16h-3Z" opacity=".62" />
  </>,
);

export const Access = mark(
  'Access',
  <path d="M11.1 1.7Q12 1.4 12.9 1.7l7.3 2.7q1 .4 1 1.6v3.5c0 6.1-3.9 10.6-8.6 12.7q-.6.3-1.2 0C6.7 20.1 2.8 15.6 2.8 9.5V6q0-1.2 1-1.6ZM7 12.3l3 3a1.2 1.2 0 0 0 1.7 0l5.6-5.9a1.2 1.2 0 1 0-1.7-1.7l-4.8 5-2.1-2.1a1.2 1.2 0 0 0-1.7 1.7Z" />,
);

export const Office = mark(
  'Office',
  <>
    <path d="M2.5 21.5V4.4q0-2.3 2.3-2.3h7.4q2.3 0 2.3 2.3v17.1h-4V17h-4v4.5Zm3-15.9v2.2h6V5.6Zm0 5v2.2h6v-2.2Z" />
    <path d="M16.5 7H19q2.5 0 2.5 2.5v12h-5Z" opacity=".72" />
  </>,
);

export const Preview = mark(
  'Preview',
  <path d="M12 1.6a10.4 10.4 0 1 0 0 20.8 10.4 10.4 0 1 0 0-20.8Zm-2.8 6.6c0-.9.8-1.3 1.5-.9l6.1 3.9c.6.4.6 1.2 0 1.6l-6.1 3.9c-.7.4-1.5 0-1.5-.9Z" />,
);

export const EditMark = mark(
  'EditMark',
  <path d="m3.2 15.4 11-11 5.4 5.4-11 11-5.4 1.1q-1.4.3-1.1-1.1ZM15.6 3l1.1-1.1q1.3-1.3 2.6 0l2.8 2.8q1.3 1.3 0 2.6L21 8.4Z" />,
);

export const Sales = mark(
  'Sales',
  <>
    <path
      d="M3 17 9.3 10.7 13.5 14.9 21 7.4"
      stroke="currentColor"
      fill="none"
      strokeWidth="2.7"
    />
    <path
      d="M14.5 6H21v6.5"
      stroke="currentColor"
      fill="none"
      strokeWidth="2.7"
    />
  </>,
);
