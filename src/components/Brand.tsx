/* eslint-disable @next/next/no-img-element -- static export: plain images from /public */
import { cx } from './ui';

export const APP_NAME = 'Neo Inventory';

/** The Neo Inventory app icon (white mark on a dark rounded square). Reads on light and dark backgrounds. */
export function BrandMark({ size = 40, className }: { size?: number; className?: string }) {
  return <img src="/neo-inventory-app-icon.svg" alt="" width={size} height={size} className={cx('shrink-0', className)} style={{ width: size, height: size }} />;
}

/** The full Neo Inventory logo (mark and name). `onDark` uses the white version. */
export function BrandLogo({ onDark = false, height = 40, className }: { onDark?: boolean; height?: number; className?: string }) {
  // the logo's artwork is 404.4 × 112
  const width = Math.round((height * 404.4) / 112);
  return (
    <img
      src={onDark ? '/neo-inventory-logo-white.svg' : '/neo-inventory-logo.svg'}
      alt={APP_NAME}
      width={width}
      height={height}
      className={cx('shrink-0', className)}
      style={{ width, height }}
    />
  );
}
