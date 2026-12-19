'use client';
import { useEffect, useState } from 'react';

/**
 * QR code for an authenticator set-up address (otpauth://…). The encoder is loaded only here, on the
 * operator screens, so the business app's bundle does not grow. Drawn as SVG squares (no injected HTML).
 */
export function QrCode({ value, size = 208, label }: { value: string; size?: number; label: string }) {
  const [cells, setCells] = useState<boolean[][] | null>(null);

  useEffect(() => {
    let alive = true;
    void import('qrcode-generator').then((m) => {
      const qrcode = m.default;
      const qr = qrcode(0, 'M');
      qr.addData(value);
      qr.make();
      const n = qr.getModuleCount();
      const grid = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
      if (alive) setCells(grid);
    });
    return () => { alive = false; };
  }, [value]);

  if (!cells) return <div className="animate-pulse rounded-xl bg-surface-sunk" style={{ width: size, height: size }} aria-label="Preparing QR code" />;
  const n = cells.length;
  const quiet = 4; // the white border scanners need
  const total = n + quiet * 2;
  return (
    <svg viewBox={`0 0 ${total} ${total}`} width={size} height={size} role="img" aria-label={label} shapeRendering="crispEdges" className="rounded-xl bg-white" data-testid="operator-qr">
      <rect width={total} height={total} fill="#fff" />
      {cells.flatMap((row, r) => row.map((dark, c) => (dark ? <rect key={`${r}-${c}`} x={c + quiet} y={r + quiet} width={1} height={1} fill="#000" /> : null)))}
    </svg>
  );
}
