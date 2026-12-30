const I = ({ d, size = 22, fill = 'none', sw = 2, children, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    {d ? <path d={d} /> : children}
  </svg>
);
export const IconPlus = (p) => <I {...p} d="M12 5v14M5 12h14" />;
export const IconSearch = (p) => <I {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></I>;
export const IconGear = (p) => <I {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></I>;
export const IconBack = (p) => <I {...p} d="M15 18l-6-6 6-6" />;
export const IconClose = (p) => <I {...p} d="M18 6 6 18M6 6l12 12" />;
export const IconStar = ({ filled, ...p }) => <I {...p} fill={filled ? 'currentColor' : 'none'} d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" />;
export const IconMore = (p) => <I {...p}><circle cx="5" cy="12" r="1.4" fill="currentColor" /><circle cx="12" cy="12" r="1.4" fill="currentColor" /><circle cx="19" cy="12" r="1.4" fill="currentColor" /></I>;
export const IconBubble = (p) => <I {...p} d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.4 9.4 0 0 1-3.6-.7L3 21l1.6-4.6A8 8 0 0 1 3 11.5 8.6 8.6 0 0 1 12 3a8.6 8.6 0 0 1 9 8.5z" />;
export const IconSliders = (p) => <I {...p} d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />;
export const IconTrash = (p) => <I {...p} d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />;
export const IconEdit = (p) => <I {...p} d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />;
export const IconCheck = (p) => <I {...p} d="M20 6 9 17l-5-5" />;
export const IconDownload = (p) => <I {...p} d="M12 3v12m0 0-4-4m4 4 4-4M4 21h16" />;
export const IconRefresh = (p) => <I {...p} d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" />;
export const IconBook = (p) => <I {...p} d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />;
export const IconPanels = (p) => <I {...p}><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 11h18M12 11v10" /></I>;
export const IconHome = (p) => <I {...p} d="M3 11 12 4l9 7v9h-6v-6H9v6H3z" />;
export const IconHistory = (p) => <I {...p} d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3.5 2" />;
export const IconPeople = (p) => <I {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.5a6.5 6.5 0 0 1 3 5.5" /></I>;
export const IconList = (p) => <I {...p} d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />;
export const IconUp = (p) => <I {...p} d="m6 15 6-6 6 6" />;
export const IconDown = (p) => <I {...p} d="m6 9 6 6 6-6" />;
export const IconShare = (p) => <I {...p} d="M12 15V3m0 0L8 7m4-4 4 4M8 10H5v11h14V10h-3" />;
export const IconMenu = (p) => <I {...p} d="M4 7h16M4 12h16M4 17h16" />;
export const IconAddSquare = (p) => <I {...p}><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M12 8v8M8 12h8" /></I>;
export const IconMoreVertical = (p) => <I {...p}><circle cx="12" cy="5" r="1.4" fill="currentColor" /><circle cx="12" cy="12" r="1.4" fill="currentColor" /><circle cx="12" cy="19" r="1.4" fill="currentColor" /></I>;
export const IconInstall = (p) => <I {...p} d="M12 3v10m0 0-4-4m4 4 4-4M21 12v7H3V5h4" />;
export const IconDock = (p) => <I {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 16h10" /></I>;
