/**
 * Ends the start-up phase of the load-failure recovery (src/lib/recovery/chunk-recovery.ts): call once the current
 * screen has rendered. The phase ends when the chunks webpack is still loading for it have arrived (webpack removes
 * each `<script data-webpack>` when it loads or fails). Kept apart from the inline script so client bundles don't
 * carry the script's text.
 */
export function markAppReady(): void {
  const r = (globalThis as unknown as { __afroinvChunkRecovery?: { ready(): void } }).__afroinvChunkRecovery;
  r?.ready();
}
