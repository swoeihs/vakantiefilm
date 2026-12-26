// Bestanden die via het deelmenu binnenkomen: sw.js zet ze in dit postvak (IndexedDB), de pagina haalt ze eruit.
function doe(modus, fn) {
  return new Promise((ok, nee) => {
    const r = indexedDB.open('vakantiefilm-postvak', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('bestanden', { autoIncrement: true });
    r.onerror = () => nee(r.error);
    r.onsuccess = () => {
      const db = r.result, tx = db.transaction('bestanden', modus), uit = fn(tx.objectStore('bestanden'));
      tx.oncomplete = () => { db.close(); ok(uit); };
      tx.onabort = tx.onerror = () => { db.close(); nee(tx.error); };
    };
  });
}

export async function leesPostvak() {
  const [sleutels, files] = await doe('readonly', (s) => [s.getAllKeys(), s.getAll()]);
  return { sleutels: sleutels.result, files: files.result };
}
export const wisPostvak = (sleutels) => doe('readwrite', (s) => { for (const k of sleutels) s.delete(k); });
