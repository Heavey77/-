/**
 * Character Reference Sheet Store (IndexedDB-backed)
 * Stores character reference images (character / outfit / style), aliases, DNA tags,
 * and generated sticker/expression packs without hitting localStorage's 5MB limit.
 * Enforces strict 1-record-per-character-name deduplication and folder/group management.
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

export function normalizeCharName(name) {
    return String(name || '').trim().toLowerCase().replace(/\s+/g, '');
}

function getCharRefList(c) {
    if (!c) return [];
    const list = Array.isArray(c.refImages) ? c.refImages.filter(Boolean) : [];
    if (list.length > 0) return Array.from(new Set(list));
    return c.imageDataUrl ? [c.imageDataUrl] : [];
}

function parseAliases(raw) {
    if (Array.isArray(raw)) return raw.map(s => String(s || '').trim()).filter(Boolean);
    return String(raw || '').split(/[,，、;；]/).map(s => s.trim()).filter(Boolean);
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

/**
 * Save or merge a character record.
 * Strictly enforces ONE record per normalized character name:
 * if another record with the same name already exists, merges refImages/aliases/metadata into it.
 * Pass `charObj._replaceRefs = true` when explicitly deleting/reordering refs in editor or folder view.
 */
export async function saveCharacter(charObj) {
    const db = await openDB();
    const all = await getAllCharacters();
    const cleanName = String(charObj.name || '').trim();
    const nameKey = normalizeCharName(cleanName);

    const byId = charObj.id ? all.find(c => c.id === charObj.id) : null;
    const byName = nameKey ? all.find(c => normalizeCharName(c.name) === nameKey) : null;

    // Determine canonical existing target (prefer matching name so same name never creates duplicates)
    const target = byName || byId || null;
    const duplicateOldId = (byId && byName && byId.id !== byName.id) ? byId.id : null;

    const incomingRefs = getCharRefList(charObj);
    const existingRefs = getCharRefList(target);
    const mergedRefs = charObj._replaceRefs
        ? incomingRefs
        : Array.from(new Set([...existingRefs, ...incomingRefs]));

    const incomingAliases = parseAliases(charObj.aliases);
    const mergedAliases = charObj._replaceRefs
        ? incomingAliases
        : Array.from(new Set([...(target?.aliases || []), ...incomingAliases]));

    const incomingFolder = String(charObj.charCard || '').trim();
    const existingFolder = String(target?.charCard || '').trim();
    let finalFolder = incomingFolder || existingFolder || '未分组';
    if (!charObj._explicitFolder && incomingFolder === '未分组' && existingFolder && existingFolder !== '未分组') {
        finalFolder = existingFolder;
    }

    const record = {
        id: target?.id || charObj.id || `char_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        charCard: finalFolder,
        name: cleanName || target?.name || '',
        aliases: mergedAliases,
        dnaTags: String(charObj.dnaTags ?? target?.dnaTags ?? '').trim(),
        outfitDnaTags: String(charObj.outfitDnaTags ?? target?.outfitDnaTags ?? '').trim(),
        negativeTags: String(charObj.negativeTags ?? target?.negativeTags ?? '').trim(),
        refType: charObj.refType || target?.refType || 'character&style',
        strength: Number.isFinite(Number(charObj.strength)) ? Number(charObj.strength) : (target?.strength ?? 1.0),
        fidelity: Number.isFinite(Number(charObj.fidelity)) ? Number(charObj.fidelity) : (target?.fidelity ?? 0.85),
        preferSameOutfit: charObj.preferSameOutfit !== undefined ? Boolean(charObj.preferSameOutfit) : Boolean(target?.preferSameOutfit),
        enabled: charObj.enabled !== undefined ? charObj.enabled !== false : (target?.enabled !== false),
        refImages: mergedRefs,
        imageDataUrl: mergedRefs[0] || '',
        outfitImageDataUrl: charObj.outfitImageDataUrl !== undefined ? (charObj.outfitImageDataUrl || '') : (target?.outfitImageDataUrl || ''),
        stickers: Array.isArray(charObj.stickers)
            ? charObj.stickers
            : (Array.isArray(target?.stickers) ? target.stickers : []),
        updatedAt: Date.now(),
    };

    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(record);
        if (duplicateOldId) store.delete(duplicateOldId);
        tx.oncomplete = () => resolve(record);
        tx.onerror = () => reject(tx.error);
    });
}

/**
 * Automatically merge any existing duplicate characters with the same normalized name.
 * Preserves all reference images, aliases, DNA tags, outfits, and stickers.
 */
export async function dedupeCharactersByName() {
    const all = await getAllCharacters();
    const groups = new Map();
    for (const c of all) {
        const key = normalizeCharName(c.name) || `__unnamed_${c.id}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }

    let mergedGroups = 0;
    let removedCount = 0;
    const db = await openDB();

    for (const [, list] of groups.entries()) {
        if (list.length <= 1) continue;
        mergedGroups++;
        // Sort newest or most complete first, preferring non-"未分组" folder
        list.sort((a, b) => {
            const aNamed = a.charCard && a.charCard !== '未分组' ? 1 : 0;
            const bNamed = b.charCard && b.charCard !== '未分组' ? 1 : 0;
            if (bNamed !== aNamed) return bNamed - aNamed;
            return (b.updatedAt || 0) - (a.updatedAt || 0);
        });
        const primary = list[0];
        const allRefs = [];
        const allAliases = [];
        const allStickers = [];
        let bestDna = primary.dnaTags || '';
        let bestOutfitDna = primary.outfitDnaTags || '';
        let bestNeg = primary.negativeTags || '';
        let bestOutfit = primary.outfitImageDataUrl || '';
        let bestFolder = (primary.charCard && primary.charCard !== '未分组') ? primary.charCard : '未分组';

        for (const item of list) {
            getCharRefList(item).forEach(u => { if (!allRefs.includes(u)) allRefs.push(u); });
            (item.aliases || []).forEach(a => { if (a && !allAliases.includes(a)) allAliases.push(a); });
            (item.stickers || []).forEach(s => { if (s && !allStickers.includes(s)) allStickers.push(s); });
            if (!bestDna && item.dnaTags) bestDna = item.dnaTags;
            if (!bestOutfitDna && item.outfitDnaTags) bestOutfitDna = item.outfitDnaTags;
            if (!bestNeg && item.negativeTags) bestNeg = item.negativeTags;
            if (!bestOutfit && item.outfitImageDataUrl) bestOutfit = item.outfitImageDataUrl;
            if (bestFolder === '未分组' && item.charCard && item.charCard !== '未分组') bestFolder = item.charCard;
        }

        const merged = {
            ...primary,
            charCard: bestFolder,
            aliases: allAliases,
            dnaTags: bestDna,
            outfitDnaTags: bestOutfitDna,
            negativeTags: bestNeg,
            refImages: allRefs,
            imageDataUrl: allRefs[0] || '',
            outfitImageDataUrl: bestOutfit,
            stickers: allStickers,
            updatedAt: Date.now(),
        };

        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            store.put(merged);
            for (let i = 1; i < list.length; i++) {
                store.delete(list[i].id);
                removedCount++;
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    }

    return { mergedGroups, removedCount };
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

export async function deleteFolderCharacters(folderName, { deleteChars = false } = {}) {
    const target = String(folderName || '').trim();
    if (!target || target === '未分组') return 0;
    const all = await getAllCharacters();
    const affected = all.filter(c => (String(c.charCard || '').trim() || '未分组') === target);
    if (affected.length === 0) return 0;
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const c of affected) {
            if (deleteChars) {
                store.delete(c.id);
            } else {
                store.put({ ...c, charCard: '未分组', updatedAt: Date.now() });
            }
        }
        tx.oncomplete = () => resolve(affected.length);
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
