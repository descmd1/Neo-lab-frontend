/**
 * Tells the service worker who is signed in (FE-15). The worker can't read localStorage, so the identity
 * (ids only, no names, no tokens) is kept in a tiny IndexedDB store. The worker shows a notification's
 * details only when its userId AND businessId match; otherwise a generic "open the app" notice.
 */
const DB = 'afroinv-sw';
const STORE = 'kv';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function writeSwIdentity(identity: { userId: string; businessId: string } | null): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    if (identity) tx.objectStore(STORE).put(identity, 'identity');
    else tx.objectStore(STORE).delete('identity');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
