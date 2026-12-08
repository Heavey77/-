/**
 * Independent Wardrobe Store (IndexedDB-backed)
 * Stores standalone, character-free outfit reference sheets (flat lay / mannequin-free)
 * with trigger keywords, English DNA tags, and 3-tier automatic matching:
 *   Tier 1: Manual lock (pinnedOutfitByChar)
 *   Tier 2: GaL / Gal_IGS table `穿着打扮` keyword match
 *   Tier 3: LLM-selected `outfit_id` from catalog or last-worn / default outfit
 */

const DB_NAME = 'GalIllustWardrobeDB';
const DB_VERSION = 1;
const STORE_NAME = 'outfits';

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

export async function getAllOutfits() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

export async function saveOutfit(outfitObj) {
    const db = await openDB();
    const record = {
        id: outfitObj.id || `outfit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: (outfitObj.name || '').trim(),
        keywords: Array.isArray(outfitObj.keywords)
            ? outfitObj.keywords.map(s => s.trim()).filter(Boolean)
            : String(outfitObj.keywords || '').split(/[,，、;；]/).map(s => s.trim()).filter(Boolean),
        dnaTags: (outfitObj.dnaTags || '').trim(),
        boundCharName: (outfitObj.boundCharName || '').trim(), // empty = universal
        isDefault: Boolean(outfitObj.isDefault),
        enabled: outfitObj.enabled !== false,
        imageDataUrl: outfitObj.imageDataUrl || '',
        updatedAt: Date.now(),
    };
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve(record);
        tx.onerror = () => reject(tx.error);
    });
}

export async function deleteOutfit(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
    });
}

/**
 * Format wardrobe catalog for LLM prompt injection so the LLM can pick outfit_id directly.
 */
export function formatWardrobeCatalog(outfits) {
    const active = (outfits || []).filter(o => o.enabled);
    if (active.length === 0) return '（衣橱暂无已保存服装）';
    return active.map(o => {
        const owner = o.boundCharName ? `专属:${o.boundCharName}` : '通用';
        const kw = (o.keywords || []).join('/');
        return `- [${o.id}] ${o.name}（${owner}${kw ? `；关键词:${kw}` : ''}）`;
    }).join('\n');
}

/**
 * 3-tier automatic outfit matcher for a specific character in the current scene.
 */
export function matchOutfitForCharacter({
    charName,
    tableOutfitText = '',
    llmOutfitId = '',
    storyText = '',
    outfits = [],
    pinnedOutfitId = '',
    lastWornOutfitId = '',
} = {}) {
    const active = (outfits || []).filter(o => o.enabled);
    if (active.length === 0) return null;

    // Prefer outfits bound to this character or universal outfits
    const eligible = active.filter(o =>
        !o.boundCharName ||
        (charName && (o.boundCharName.includes(charName) || charName.includes(o.boundCharName)))
    );
    const pool = eligible.length ? eligible : active;

    // Tier 0: Manual lock
    if (pinnedOutfitId) {
        const pinned = active.find(o => o.id === pinnedOutfitId);
        if (pinned) return { outfit: pinned, reason: 'manual_lock' };
    }

    // Tier 1: Direct keyword match against GaL table `穿着打扮` column (highest auto-reliability)
    const lowerTable = String(tableOutfitText || '').toLowerCase();
    if (lowerTable) {
        for (const o of pool) {
            const keys = [o.name, ...(o.keywords || [])].map(k => k.toLowerCase()).filter(Boolean);
            if (keys.some(k => k.length >= 2 && lowerTable.includes(k))) {
                return { outfit: o, reason: 'table_outfit_match' };
            }
        }
    }

    // Tier 2: LLM explicitly selected outfit_id based on story context
    if (llmOutfitId) {
        const byLlm = active.find(o => o.id === llmOutfitId || o.name === llmOutfitId);
        if (byLlm) return { outfit: byLlm, reason: 'llm_selected' };
    }

    // Tier 2.5: Story text keyword scan
    const lowerStory = String(storyText || '').toLowerCase();
    if (lowerStory) {
        for (const o of pool) {
            const keys = [o.name, ...(o.keywords || [])].map(k => k.toLowerCase()).filter(Boolean);
            if (keys.some(k => k.length >= 2 && lowerStory.includes(k))) {
                return { outfit: o, reason: 'story_keyword' };
            }
        }
    }

    // Tier 3: Continuity (last worn) or character default outfit
    if (lastWornOutfitId) {
        const last = pool.find(o => o.id === lastWornOutfitId);
        if (last) return { outfit: last, reason: 'last_worn' };
    }
    const def = pool.find(o => o.isDefault && o.boundCharName && charName && o.boundCharName.includes(charName))
        || pool.find(o => o.isDefault);
    if (def) return { outfit: def, reason: 'default_outfit' };

    return null;
}
