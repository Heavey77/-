/**
 * Prompt Syntax Parser & Tag Macro Expander (inspired by witch-paintbox)
 *
 * 1) Tag Macro & Outfit Avoidance Syntax:
 *    - @角色名           -> expands character's base DNA + default outfit DNA
 *    - @角色名:服装名    -> expands character's base DNA + specified outfit DNA (skips default outfit!)
 *    - #通用服装名       -> expands standalone wardrobe outfit DNA and signals avoidance of default outfit
 *
 * 2) NAI Column Protocol:
 *    "global positive | char1 positive ~ char1 negative | char2 positive ~ char2 negative"
 *    Cleanly splits into { base_prompt, characters: [{ prompt, negative, x, y }] }
 */

export function expandPromptMacros(rawPrompt, { characters = [], outfits = [] } = {}) {
    let text = String(rawPrompt || '');
    const mentionedCharIds = [];
    const explicitOutfitIds = {};

    // Check if any explicit #outfit macro exists in this segment
    const hasHashOutfit = /#([^\s,，|。~]+)/.test(text);

    // 1. Expand #通用服装
    text = text.replace(/#([^\s,，|。~]+)/g, (match, outfitKey) => {
        const key = outfitKey.trim().toLowerCase();
        const found = outfits.find(o =>
            o.enabled !== false && (
                o.name.toLowerCase() === key ||
                o.name.toLowerCase().includes(key) ||
                (o.keywords || []).some(k => k.toLowerCase() === key)
            )
        );
        if (!found) return match;
        explicitOutfitIds['__global__'] = found.id;
        return found.dnaTags || found.name;
    });

    // 2. Expand @角色:服装 or @角色
    text = text.replace(/@([^\s,，|。:~：]+)(?:[:：]([^\s,，|。~]+))?/g, (match, charKey, outfitKey) => {
        const ck = charKey.trim().toLowerCase();
        const foundChar = characters.find(c =>
            c.enabled !== false && (
                c.name.toLowerCase() === ck ||
                (c.aliases || []).some(a => a.toLowerCase() === ck) ||
                c.name.toLowerCase().includes(ck)
            )
        );
        if (!foundChar) return match;
        if (!mentionedCharIds.includes(foundChar.id)) mentionedCharIds.push(foundChar.id);

        const parts = [];
        if (foundChar.dnaTags) parts.push(foundChar.dnaTags);

        if (outfitKey) {
            const ok = outfitKey.trim().toLowerCase();
            const foundOutfit = outfits.find(o =>
                o.enabled !== false && (
                    o.name.toLowerCase() === ok ||
                    o.name.toLowerCase().includes(ok) ||
                    (o.keywords || []).some(k => k.toLowerCase() === ok)
                )
            );
            if (foundOutfit) {
                explicitOutfitIds[foundChar.id] = foundOutfit.id;
                if (foundOutfit.dnaTags) parts.push(foundOutfit.dnaTags);
            }
        } else if (!hasHashOutfit) {
            // Only append default outfit if no #outfit override was used (avoidance rule)
            const defOutfit = outfits.find(o =>
                o.enabled !== false && o.isDefault &&
                o.boundCharName && o.boundCharName.toLowerCase().includes(foundChar.name.toLowerCase())
            );
            if (defOutfit) {
                explicitOutfitIds[foundChar.id] = defOutfit.id;
                if (defOutfit.dnaTags) parts.push(defOutfit.dnaTags);
            }
        }

        return parts.filter(Boolean).join(', ') || foundChar.name;
    });

    return { text, mentionedCharIds, explicitOutfitIds };
}

/**
 * Parse NAI column syntax: "global | char1 pos ~ char1 neg | char2 pos ~ char2 neg"
 * If no "|" is present, returns null so normal JSON / single-prompt flow continues.
 */
export function parseNaiColumns(rawPrompt) {
    const str = String(rawPrompt || '').trim();
    if (!str.includes('|')) return null;

    const cols = str.split('|').map(s => s.trim()).filter(Boolean);
    if (cols.length < 2) return null;

    const base_prompt = cols[0];
    const charCols = cols.slice(1);
    const total = charCols.length;

    const characters = charCols.map((col, idx) => {
        const [posPart, negPart] = col.split('~').map(s => (s || '').trim());
        const x = total === 1 ? 0.5 : Number(((idx + 0.5) / total).toFixed(2));
        return {
            name: `Character_${idx + 1}`,
            prompt: posPart || '',
            negative: negPart || '',
            x,
            y: 0.5,
        };
    }).filter(c => c.prompt);

    return { base_prompt, characters };
}

/**
 * Extract inline <image>...</image> blocks while preserving nearby story text
 * as an anchor for placing the generated illustration in the rendered message.
 */
export function extractImageTagsFromText(rawText) {
    const text = String(rawText || '');
    const tags = [];
    const tagRe = /<image>([\s\S]*?)<\/image>/gi;
    let match;

    while ((match = tagRe.exec(text)) !== null) {
        const before = text
            .slice(0, match.index)
            .replace(/<image>[\s\S]*?<\/image>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        tags.push({
            raw: match[0],
            inner: String(match[1] || '').trim(),
            beforeAnchor: before.slice(-120),
            start: match.index,
            end: match.index + match[0].length,
        });
    }

    return tags;
}

function centerTokenToPoint(token) {
    const match = String(token || '').trim().toLowerCase().match(/^c([1-9])$/);
    if (!match) return null;

    const index = Number(match[1]);
    if (index <= 5) {
        return {
            x: [0.1, 0.3, 0.5, 0.7, 0.9][index - 1],
            y: 0.5,
        };
    }

    return {
        x: [0.15, 0.5, 0.85][(index - 1) % 3],
        y: [0.15, 0.5, 0.85][Math.floor((index - 1) / 3)],
    };
}

/**
 * Parse the compact NAI image###...### protocol. Plain natural-language tags
 * are returned as chineseDesc so the normal prompt synthesis path can use them.
 */
export function parseInlineImageTag(rawInner) {
    const raw = String(rawInner || '').trim();
    const packed = raw.match(/^image###([\s\S]*?)###$/i);
    if (!packed) {
        return {
            directReady: false,
            chineseDesc: raw,
        };
    }

    const body = packed[1].trim();
    const segments = body.split(';').map(part => part.trim()).filter(Boolean);
    const charactersByIndex = new Map();
    const negativeParts = [];
    let basePrompt = '';

    for (const segment of segments) {
        const scene = segment.match(/^Scene\s+Composition\s*:\s*([\s\S]*)$/i);
        if (scene) {
            basePrompt = scene[1].trim();
            continue;
        }

        const prompt = segment.match(/^Character\s+(\d+)\s+Prompt\s*:\s*([\s\S]*)$/i);
        if (prompt) {
            const index = Number(prompt[1]);
            const center = prompt[2].match(/\|centers?\s*:\s*([^|]+)/i);
            const promptText = prompt[2].replace(/\|centers?\s*:\s*[^|]+/i, '').trim();
            charactersByIndex.set(index, {
                name: `Character ${index}`,
                prompt: promptText,
                negative: '',
                centerToken: center?.[1]?.split(',')[0]?.trim() || '',
            });
            continue;
        }

        const negative = segment.match(/^Character\s+(\d+)\s+UC\s*:\s*([\s\S]*)$/i);
        if (negative) {
            const index = Number(negative[1]);
            const entry = charactersByIndex.get(index) || {
                name: `Character ${index}`,
                prompt: '',
                negative: '',
                centerToken: '',
            };
            entry.negative = negative[2].trim();
            charactersByIndex.set(index, entry);
            continue;
        }

        if (!basePrompt) basePrompt = segment;
    }

    const characters = Array.from(charactersByIndex.entries())
        .sort(([a], [b]) => a - b)
        .map(([, entry], index, list) => {
            const point = centerTokenToPoint(entry.centerToken) || {
                x: list.length === 1 ? 0.5 : (index === 0 ? 0.3 : 0.7),
                y: 0.5,
            };
            if (entry.negative) negativeParts.push(entry.negative);
            return {
                name: entry.name,
                prompt: entry.prompt,
                negative: entry.negative,
                x: point.x,
                y: point.y,
            };
        });

    const directReady = Boolean(basePrompt || characters.length);
    return {
        directReady,
        chineseDesc: directReady ? '' : raw,
        scenePrompt: directReady ? {
            scene_summary: characters.length > 0 ? `正文内嵌画面（${characters.length}人）` : '正文内嵌画面',
            base_prompt: basePrompt,
            negative_prompt: negativeParts.join(', '),
            characters,
        } : null,
    };
}
