/**
 * Private, on-device IndexedDB storage for the user's local Fatman 2026 PDF.
 * NEVER uploads to GitHub or Supabase — streams lazily via Blob URL so even
 * 335 MB scanned PDFs open smoothly without blowing RAM or PWA cache limits.
 */

const DB_NAME = 'cgl_buddy_local_books';
const STORE_NAME = 'files';
const FATMAN_KEY = 'fatman_2026';

export interface StoredLocalPdfMeta {
  name: string;
  size: number;
  savedAt: number;
}

export interface StoredLocalPdf extends StoredLocalPdfMeta {
  blob: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB unavailable'));
  });
}

export async function saveFatmanPdf(file: File): Promise<StoredLocalPdfMeta> {
  const db = await openDb();
  const meta: StoredLocalPdfMeta = { name: file.name, size: file.size, savedAt: Date.now() };
  const record: StoredLocalPdf = { ...meta, blob: file };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record, FATMAN_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to store PDF locally'));
  });
  db.close();
  try {
    localStorage.setItem('cgl_fatman_meta_v1', JSON.stringify(meta));
  } catch {
    // ignore storage quota
  }
  return meta;
}

export function peekFatmanPdfMeta(): StoredLocalPdfMeta | null {
  try {
    const raw = localStorage.getItem('cgl_fatman_meta_v1');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLocalPdfMeta>;
    if (!parsed?.name || !Number.isFinite(Number(parsed.size))) return null;
    return { name: String(parsed.name), size: Number(parsed.size), savedAt: Number(parsed.savedAt) || 0 };
  } catch {
    return null;
  }
}

export async function loadFatmanPdf(): Promise<StoredLocalPdf | null> {
  try {
    const db = await openDb();
    const rec = await new Promise<StoredLocalPdf | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(FATMAN_KEY);
      req.onsuccess = () => resolve((req.result as StoredLocalPdf | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Failed to read local PDF'));
    });
    db.close();
    if (!rec?.blob) return null;
    return rec;
  } catch {
    return null;
  }
}

export async function clearFatmanPdf(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(FATMAN_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear local PDF'));
    });
    db.close();
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem('cgl_fatman_meta_v1');
  } catch {
    // ignore
  }
}
