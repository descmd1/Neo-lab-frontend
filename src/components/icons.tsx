/** Small inline icon set (no icon font download). 24px stroke icons. */
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const S = (props: Omit<P, 'd'> & { d: string | string[] }) => {
  const { d, ...rest } = props;
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...rest}>
      {(Array.isArray(d) ? d : [d]).map((x, i) => <path key={i} d={x} />)}
    </svg>
  );
};

export const IconHome = (p: P) => <S {...p} d={['M3 10.5 12 3l9 7.5', 'M5 9.5V21h14V9.5', 'M10 21v-6h4v6']} />;
export const IconSell = (p: P) => <S {...p} d={['M3 7h18l-1.5 12.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5Z', 'M8 7a4 4 0 0 1 8 0']} />;
export const IconCount = (p: P) => <S {...p} d={['M9 4h6v3H9z', 'M7 5.5H5.5v15h13v-15H17', 'm9 13 2 2 4-4']} />;
export const IconChart = (p: P) => <S {...p} d={['M4 20V10', 'M10 20V4', 'M16 20v-7', 'M22 20H2']} />;
export const IconMore = (p: P) => <S {...p} d={['M5 12h.01', 'M12 12h.01', 'M19 12h.01']} strokeWidth={3} />;
export const IconSync = (p: P) => <S {...p} d={['M20 11a8 8 0 0 0-14.9-3.5', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.9 3.5', 'M20 20v-4h-4']} />;
export const IconCloudOff = (p: P) => <S {...p} d={['m2 2 20 20', 'M7 18h10.5a3.5 3.5 0 0 0 1.2-6.8', 'M5.5 9.5A5 5 0 0 0 7 18', 'M10 6.2a6 6 0 0 1 7 3.3']} />;
export const IconCheck = (p: P) => <S {...p} d="m5 12 5 5L20 7" />;
export const IconAlert = (p: P) => <S {...p} d={['M12 9v4', 'M12 17h.01', 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z']} />;
export const IconSearch = (p: P) => <S {...p} d={['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z', 'm21 21-4.3-4.3']} />;
export const IconX = (p: P) => <S {...p} d={['M18 6 6 18', 'm6 6 12 12']} />;
export const IconPlus = (p: P) => <S {...p} d={['M12 5v14', 'M5 12h14']} />;
export const IconMinus = (p: P) => <S {...p} d="M5 12h14" />;
export const IconDownload = (p: P) => <S {...p} d={['M12 3v12', 'm7 10 5 5 5-5', 'M5 21h14']} />;
export const IconTruck = (p: P) => <S {...p} d={['M3 6h11v10H3z', 'M14 9h4l3 3v4h-7', 'M7.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z', 'M17.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z']} />;
export const IconTrash = (p: P) => <S {...p} d={['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3']} />;
export const IconBox = (p: P) => <S {...p} d={['M21 8 12 3 3 8v8l9 5 9-5Z', 'm3 8 9 5 9-5', 'M12 13v8']} />;
export const IconChevron = (p: P) => <S {...p} d="m9 6 6 6-6 6" />;
export const IconBack = (p: P) => <S {...p} d="m15 6-6 6 6 6" />;
export const IconClock = (p: P) => <S {...p} d={['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7v5l3 2']} />;
export const IconStar = (p: P) => <S {...p} d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9Z" />;
export const IconPhone = (p: P) => <S {...p} d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />;
export const IconUsers = (p: P) => <S {...p} d={['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M22 21v-2a4 4 0 0 0-3-3.9', 'M16 3.1a4 4 0 0 1 0 7.8']} />;
export const IconTag = (p: P) => <S {...p} d={['M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z', 'M7.5 7.5h.01']} />;
export const IconLogout = (p: P) => <S {...p} d={['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'm16 17 5-5-5-5', 'M21 12H9']} />;
export const IconSettings = (p: P) => <S {...p} d={['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z']} />;
export const IconUndo = (p: P) => <S {...p} d={['M9 14 4 9l5-5', 'M4 9h11a5 5 0 0 1 0 10h-3']} />;
export const IconBell = (p: P) => <S {...p} d={['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0']} />;
export const IconShield = (p: P) => <S {...p} d={['M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6Z', 'm9 12 2 2 4-4']} />;
