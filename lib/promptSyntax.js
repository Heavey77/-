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
