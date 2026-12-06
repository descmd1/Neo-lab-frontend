
const R = 'C:/project/personal/Neo-lab-frontend';
export default ({
  root: R,
  resolve: { alias: [
    { find: /^@\//, replacement: R + '/src/' },
    { find: /^fake-indexeddb\/auto$/, replacement: R + '/node_modules/fake-indexeddb/auto/index.mjs' },
    { find: /^dexie$/, replacement: R + '/node_modules/dexie/import-wrapper.mjs' },
  ] },
  server: { fs: { allow: [R, 'C:/Users/joelo/AppData/Local/Temp/claude/s/029801771217/scratchpad'] } },
  test: { environment: 'node', globals: true, include: ['C:/Users/joelo/AppData/Local/Temp/claude/s/029801771217/scratchpad/audit-tests/**/*.audit.ts'] },
});
