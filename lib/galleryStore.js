/**
 * History Gallery Store (IndexedDB-backed) v1.5
 * - Records character card name (`charCard`) for per-card filtering
 * - Supports 1/3/7-day automatic expiration cleanup (never touches Character or Wardrobe DBs)
 * - Full metadata for prompt inspection, saving, batch deletion, and 1-click regeneration
 */

const DB_NAME = 'GalIllustGalleryDB';
const DB_VERSION = 1;
const STORE_NAME = 'gallery';

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}


/**
 * Compress large raw PNG DataURLs to WebP/JPEG before storing in IndexedDB
 * (critical for iOS WKWebView / TauriTavern storage quota).
 * Disk paths (/user/images/...) and HTTPS URLs are kept untouched.
 */
async function compressDataUrlForGallery(src, maxSide = 1280, quality = 0.86) {
    if (!String(src || '').startsWith('data:image/png;base64,')) return src;
    if (typeof document === 'undefined') return src;
    return new Promise((resolve) => {
        const img = new Image();
        img.onerror = () => resolve(src);
        img.onload = () => {
            let { width, height } = img;
            if (width > maxSide || height > maxSide) {
                const ratio = Math.min(maxSide / width, maxSide / height);
                width = Math.round(width * ratio);
                height = Math.round(height * ratio);
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            const webp = canvas.toDataURL('image/webp', quality);
            if (webp.startsWith('data:image/webp') && webp.length < src.length) {
                return resolve(webp);
            }
            const jpeg = canvas.toDataURL('image/jpeg', quality);
            resolve(jpeg.length < src.length ? jpeg : src);
        };
        img.src = src;
    });
}

export async function addGalleryItem(item) {
    const db = await openDB();
    const optimizedImg = await compressDataUrlForGallery(item.imageDataUrl || '');
    const record = {
        id: item.id || `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: item.type || 'scene',
        title: (item.title || '未命名作品').trim(),
        charCard: (item.charCard || '未分组').trim(),
        imageDataUrl: optimizedImg,
        provider: item.provider || '',
        prompt: item.prompt || '',
        negativePrompt: item.negativePrompt || '',
        matchedChars: Array.isArray(item.matchedChars) ? item.matchedChars : [],
        mesId: Number.isInteger(item.mesId) ? item.mesId : null,
        regenPayload: item.regenPayload || null,
        createdAt: item.createdAt || Date.now(),
    };
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve(record);
        tx.onerror = () => reject(tx.error);
    });
}

export async function getAllGalleryItems() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
            const items = req.result || [];
            items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            resolve(items);
        };
        req.onerror = () => reject(req.error);
    });
}

export async function deleteGalleryItem(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
    });
}

export async function batchDeleteGalleryItems(ids = []) {
    if (!ids.length) return 0;
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        ids.forEach(id => store.delete(id));
        tx.oncomplete = () => resolve(ids.length);
        tx.onerror = () => reject(tx.error);
    });
}

/**
 * Auto-cleanup expired history items older than `days` (0 = disabled).
 * Note: Character Reference Sheets & Wardrobe Outfits live in separate DBs and are NEVER deleted.
 */
export async function cleanupExpiredGalleryItems(days = 0) {
    const d = Number(days) || 0;
    if (d <= 0) return 0;
    const cutoff = Date.now() - d * 24 * 60 * 60 * 1000;
    const all = await getAllGalleryItems();
    const expiredIds = all.filter(it => (it.createdAt || 0) < cutoff).map(it => it.id);
    if (expiredIds.length === 0) return 0;
    return batchDeleteGalleryItems(expiredIds);
}
