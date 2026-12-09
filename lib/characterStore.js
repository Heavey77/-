/**
 * Character Reference Sheet Store (IndexedDB-backed)
 * Stores character reference images (character / outfit / style), aliases, DNA tags,
 * and generated sticker/expression packs without hitting localStorage's 5MB limit.
 */

const DB_NAME = 'GalIllustCharDB';
const DB_VERSION = 1;
const STORE_NAME = 'characters';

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

export async function getAllCharacters() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

export async function saveCharacter(charObj) {
    const db = await openDB();
    const record = {
        id: charObj.id || `char_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        charCard: String(charObj.charCard || '').trim() || '未分组',
        name: (charObj.name || '').trim(),
        aliases: Array.isArray(charObj.aliases)
            ? charObj.aliases.map(s => s.trim()).filter(Boolean)
            : String(charObj.aliases || '').split(/[,，、;；]/).map(s => s.trim()).filter(Boolean),
        dnaTags: (charObj.dnaTags || '').trim(),
        negativeTags: (charObj.negativeTags || '').trim(),
        refType: charObj.refType || 'character&style',
        strength: Number.isFinite(Number(charObj.strength)) ? Number(charObj.strength) : 1.0,
        fidelity: Number.isFinite(Number(charObj.fidelity)) ? Number(charObj.fidelity) : 0.85,
        preferSameOutfit: Boolean(charObj.preferSameOutfit),
        enabled: charObj.enabled !== false,
        refImages: (() => {
            const list = Array.isArray(charObj.refImages) ? charObj.refImages.filter(Boolean) : [];
            if (list.length > 0) return Array.from(new Set(list));
            return charObj.imageDataUrl ? [charObj.imageDataUrl] : [];
        })(),
        imageDataUrl: (() => {
            const list = Array.isArray(charObj.refImages) ? charObj.refImages.filter(Boolean) : [];
            return list[0] || charObj.imageDataUrl || '';
        })(),
        outfitImageDataUrl: charObj.outfitImageDataUrl || '',
        stickers: Array.isArray(charObj.stickers) ? charObj.stickers : [],
        updatedAt: Date.now(),
    };
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve(record);
        tx.onerror = () => reject(tx.error);
    });
}

export async function deleteCharacter(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
    });
}

export async function matchCharactersForScene({
    presentNames = [],
    storyText = '',
    pinnedIds = [],
    maxRefs = 3,
} = {}) {
    const all = (await getAllCharacters()).filter(c => c.enabled);
    const matched = [];
    const seen = new Set();

    const addIfMatch = (c, reason) => {
        if (seen.has(c.id)) return;
        seen.add(c.id);
        matched.push({ ...c, matchReason: reason });
    };

    for (const pid of pinnedIds) {
        const found = all.find(c => c.id === pid);
        if (found) addIfMatch(found, 'manual_pin');
    }

    const normalizedPresent = presentNames.map(n => String(n || '').trim().toLowerCase()).filter(Boolean);
    for (const c of all) {
        const keys = [c.name, ...(c.aliases || [])].map(k => k.toLowerCase()).filter(Boolean);
        const hit = keys.some(k => normalizedPresent.some(p => p.includes(k) || k.includes(p)));
        if (hit) addIfMatch(c, 'table_present');
    }

    const lowerText = String(storyText || '').toLowerCase();
    if (lowerText) {
        for (const c of all) {
            if (matched.length >= maxRefs) break;
            const keys = [c.name, ...(c.aliases || [])].map(k => k.toLowerCase()).filter(Boolean);
            if (keys.some(k => k.length >= 2 && lowerText.includes(k))) {
                addIfMatch(c, 'context_mention');
            }
        }
    }

    return matched.slice(0, maxRefs);
}

export function readImageFileAsDataUrl(file, maxSide = 1536) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('解析图片失败'));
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
                resolve(canvas.toDataURL('image/png'));
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}