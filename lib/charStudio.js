/**
 * Character Reference Sheet, Standalone Outfit (No Humans), & Sticker/Expression Pack Studio
 */

import { generateImageByProvider } from './providers.js';

export const SHEET_TEMPLATES = {
    turnaround: {
        label: '标准人设三视图（正/侧/背）',
        naiPrompt: 'reference sheet, character sheet, multiple views, turnaround, full body, standing, front view, side view, back view, three views side by side, neutral expression, arms at sides, straight posture, plain white background, simple background, flat lighting, even lighting, clean anime lineart, full length head to feet, concept art',
        nlPrompt: 'Clean anime character design turnaround sheet with three evenly spaced full-body standing views side by side (front view, side view, back view) from head to shoes on a pure solid white background, neutral standing pose, flat even studio lighting, zero background scenery or wind effects, no text',
        width: 1216,
        height: 832,
        fluxRatio: '4:3',
    },
    portrait: {
        label: '高清全身立绘人设图',
        naiPrompt: 'character reference, solo, full body, standing, front view, looking at viewer, simple white background, clear facial features, detailed hair and outfit, clean anime illustration',
        nlPrompt: 'Clean full-body anime character reference portrait standing front-facing on a plain white background, clear facial features, hairstyle, and complete outfit details, even lighting, no text',
        width: 832,
        height: 1216,
        fluxRatio: '3:4',
    },
};

export const OUTFIT_TEMPLATES = {
    flat_lay: {
        label: '纯服装平铺设定图（无人物）',
        naiPrompt: 'no humans, clothes only, outfit reference sheet, flat lay clothing, neatly arranged complete outfit, white background, front view, clean anime illustration, detailed fabric texture, shoes and accessories arranged neatly beside clothes, no mannequin, no body, no text',
        nlPrompt: 'Clean anime outfit reference sheet showing only the complete clothing set neatly laid flat on a pure white background, no person, no human, no mannequin, front view with clear fabric details, folds, and matching accessories, crisp lineart, no text',
        width: 1024,
        height: 1024,
        fluxRatio: '1:1',
    },
    hanger_display: {
        label: '纯服装悬空正面展示图（无人物）',
        naiPrompt: 'no humans, clothes only, invisible mannequin clothing display, complete outfit floating neatly, front view, pure white background, clean anime style, clear silhouette and collar details, no body parts, no head, no hands, no text',
        nlPrompt: 'Clean anime clothing design sheet displaying the complete outfit in a neat front-facing 3D floating silhouette on a pure white background, strictly no humans, no mannequin, no head or limbs, clear garment layers and details, no text',
        width: 832,
        height: 1216,
        fluxRatio: '3:4',
    },
};

export const COMMON_STICKER_EXPRESSIONS = [
    { id: 'happy', emoji: '😊', label: '开心大笑', tags: 'happy laughing, bright smile, sparkling eyes' },
    { id: 'shy', emoji: '😳', label: '害羞脸红', tags: 'blushing shy, looking away, embarrassed' },
    { id: 'angry', emoji: '😠', label: '生气鼓嘴', tags: 'angry pouting, puffed cheeks, furrowed brows' },
    { id: 'teary', emoji: '🥺', label: '委屈泪目', tags: 'teary eyes, sad pout, puppy eyes' },
    { id: 'shocked', emoji: '😱', label: '震惊呆住', tags: 'shocked surprised, wide eyes, open mouth' },
    { id: 'smug', emoji: '😏', label: '得意坏笑', tags: 'smug grin, confident smirk, raised eyebrow' },
    { id: 'tsundere', emoji: '😤', label: '傲娇哼气', tags: 'tsundere hmph, arms crossed, turning head away, slight blush' },
    { id: 'sleepy', emoji: '😴', label: '困倦哈欠', tags: 'sleepy yawning, half-closed eyes, rubbing eyes' },
    { id: 'confused', emoji: '❓', label: '疑惑歪头', tags: 'confused head tilt, blinking, curious expression' },
    { id: 'heart', emoji: '💕', label: '比心卖萌', tags: 'heart hands, cute wink, floating hearts' },
    { id: 'eyeroll', emoji: '🙄', label: '无语白眼', tags: 'unimpressed, eye roll, deadpan stare' },
    { id: 'stoic', emoji: '😶', label: '冷漠面瘫', tags: 'expressionless, cold stare, stoic neutral face' },
    { id: 'crying', emoji: '😭', label: '崩溃大哭', tags: 'crying waterfalls, dramatic tears, sobbing' },
    { id: 'giggle', emoji: '🤭', label: '偷笑捂嘴', tags: 'giggling, covering mouth with hand, mischievous smile' },
    { id: 'panic', emoji: '😰', label: '慌张社死', tags: 'panicking, frantic sweat, holding head' },
    { id: 'starry', emoji: '✨', label: '星星眼', tags: 'starry eyes, excited, clasping hands' },
    { id: 'gentle', emoji: '🫶', label: '温柔微笑', tags: 'gentle warm smile, soft eyes, serene expression' },
    { id: 'peek', emoji: '👀', label: '暗中观察', tags: 'peeking secretly, curious wide eyes, hiding behind hand' },
    { id: 'cheer', emoji: '💪', label: '加油打气', tags: 'cheering, fist pump, energetic determined smile' },
    { id: 'popcorn', emoji: '🍉', label: '吃瓜看戏', tags: 'eating popcorn, amused expression, watching drama' },
];

export const STICKER_TEMPLATES = {
    chibi_3x3: {
        label: 'Q版九宫格表情包（3×3）',
        cols: 3,
        rows: 3,
        naiPrompt: 'chibi, sticker sheet, 3x3 grid, 9 different expressions, (happy smiling, blushing shy, angry pouting, shocked surprised, crying teary eyes, smug wink, sleepy yawning, sparkling starry eyes, heart hands), die-cut white border, solid white background, cute anime line sticker style, no text',
        nlPrompt: 'A clean 3x3 grid anime chibi sticker pack sheet featuring 9 distinct expressions of the exact same character (happy smile, shy blush, angry pout, surprised, teary-eyed, smug wink, sleepy, starry-eyed, heart pose), cute die-cut white sticker borders on a solid white background, consistent hairstyle and outfit, no text',
        width: 1024,
        height: 1024,
        fluxRatio: '1:1',
    },
    chibi_2x2: {
        label: 'Q版四宫格表情包（2×2）',
        cols: 2,
        rows: 2,
        naiPrompt: 'chibi, sticker sheet, 2x2 grid, 4 different expressions, (happy cheerful, shy blushing, angry pouting, teary sad), die-cut white border, solid white background, cute anime line sticker style, no text',
        nlPrompt: 'A clean 2x2 grid anime chibi sticker sheet featuring 4 distinct expressions of the exact same character (happy, shy blush, angry pout, teary sad), cute die-cut white sticker borders on a solid white background, consistent design, no text',
        width: 1024,
        height: 1024,
        fluxRatio: '1:1',
    },
    bust_2x2: {
        label: '正常比例差分表情包（2×2）',
        cols: 2,
        rows: 2,
        naiPrompt: 'expression sheet, 2x2 grid, upper body, 4 facial expressions (gentle smile, blushing embarrassed, annoyed frown, surprised), solid white background, anime visual novel sprite style, consistent face and hair',
        nlPrompt: 'A clean 2x2 grid anime visual novel expression sheet (bust-up portraits) showing 4 emotions of the exact same character (gentle smile, blushing embarrassed, annoyed frown, surprised), plain white background, consistent face and hair',
        width: 1024,
        height: 1024,
        fluxRatio: '1:1',
    },
    single_chibi: {
        label: '单张 Q 版表情包',
        cols: 1,
        rows: 1,
        naiPrompt: 'chibi, solo, cute anime line sticker, thick white die-cut border, solid white background, expressive pose, no text',
        nlPrompt: 'A single adorable anime chibi chat sticker of the exact same character with a thick white die-cut border on a plain white background, expressive pose and emotion, no text',
        width: 1024,
        height: 1024,
        fluxRatio: '1:1',
    },
};

export async function generateCharacterSheet({
    settings,
    charName,
    dnaTags,
    extraDesc = '',
    templateKey = 'turnaround',
    existingCharRef = null,
    signal,
}) {
    const tpl = SHEET_TEMPLATES[templateKey] || SHEET_TEMPLATES.turnaround;
    const isNai = (settings.provider || 'novelai') === 'novelai';
    const isTurnaround = templateKey === 'turnaround';

    // Remove `solo` on turnaround sheets so NovelAI doesn't collapse 3 views into 1 collage
    const cleanDna = isTurnaround
        ? String(dnaTags || '').replace(/\bsolo\b\s*,?/gi, '').trim()
        : String(dnaTags || '').trim();

    const basePrompt = [isNai ? tpl.naiPrompt : tpl.nlPrompt, cleanDna, extraDesc].filter(Boolean).join(', ');

    // If dedicated portrait settings are passed (_portraitIsolated), use ONLY those clean prompts without inheriting story artist/scenic prompts
    const isIsolated = Boolean(settings._portraitIsolated);
    const cleanPrefix = isIsolated
        ? String(settings.positivePrefix || '').trim()
        : String(settings.positivePrefix || '')
            .replace(/\b(detailed background|cinematic lighting|backlighting|sunset|dramatic lighting)\b\s*,?/gi, '')
            .trim();

    const studioSettings = {
        ...settings,
        positivePrefix: cleanPrefix,
        positiveSuffix: '',
        negativePrompt: isIsolated ? String(settings.negativePrompt || '').trim() : settings.negativePrompt,
        width: tpl.width,
        height: tpl.height,
        fluxAspectRatio: tpl.fluxRatio,
        openaiImgSize: tpl.width > tpl.height ? '1536x1024' : '1024x1536',
    };

    const neg = isTurnaround
        ? 'cropped, cut off, close-up, portrait, upper body, scenery, background, foliage, leaves, wind, backlighting, lens flare, dramatic lighting, dynamic pose, overlapping figures, crowd, text, watermark, signature, blurry'
        : 'cropped, cut off, multiple girls, crowd, scenery, complex background, wind, backlighting, text, watermark, signature, blurry';

    const scenePrompt = {
        scene_summary: `${charName || '角色'} - ${tpl.label}`,
        base_prompt: basePrompt,
        negative_prompt: neg,
        // Do NOT force a single centered char_caption on turnaround sheets
        characters: (!isTurnaround && cleanDna) ? [{ name: charName || 'Character', prompt: cleanDna, x: 0.5, y: 0.5 }] : [],
    };

    return generateImageByProvider({
        settings: studioSettings,
        scenePrompt,
        matchedChars: (existingCharRef?.imageDataUrl || existingCharRef?.outfitImageDataUrl) ? [existingCharRef] : [],
        signal,
    });
}

/**
 * Generate a standalone character-free outfit reference sheet (no humans)
 */
export async function generateStandaloneOutfit({
    settings,
    outfitName,
    outfitDnaTags,
    templateKey = 'flat_lay',
    signal,
}) {
    const tpl = OUTFIT_TEMPLATES[templateKey] || OUTFIT_TEMPLATES.flat_lay;
    const isNai = (settings.provider || 'novelai') === 'novelai';
    const basePrompt = [isNai ? tpl.naiPrompt : tpl.nlPrompt, outfitDnaTags].filter(Boolean).join(', ');

    const studioSettings = {
        ...settings,
        positiveSuffix: '',
        width: tpl.width,
        height: tpl.height,
        fluxAspectRatio: tpl.fluxRatio,
        openaiImgSize: tpl.width === tpl.height ? '1024x1024' : '1024x1536',
    };

    const scenePrompt = {
        scene_summary: `${outfitName || '独立服装'} - ${tpl.label}`,
        base_prompt: basePrompt,
        negative_prompt: '1girl, 1boy, human, person, face, head, hair, skin, hands, arms, legs, body, mannequin, model wearing clothes, complex background, text, watermark',
        characters: [],
    };

    return generateImageByProvider({
        settings: studioSettings,
        scenePrompt,
        matchedChars: [],
        signal,
    });
}

export async function generateCharacterStickers({
    settings,
    charObj,
    templateKey = 'chibi_3x3',
    customEmotion = '',
    signal,
}) {
    const tpl = STICKER_TEMPLATES[templateKey] || STICKER_TEMPLATES.chibi_3x3;
    const isNai = (settings.provider || 'novelai') === 'novelai';
    let tplPrompt = isNai ? tpl.naiPrompt : tpl.nlPrompt;
    const cleanEmotion = String(customEmotion || '').trim();
    if (cleanEmotion && tplPrompt.includes('(') && tplPrompt.includes(')')) {
        // Replace default parenthesized expression list with user's selected/custom expressions
        tplPrompt = tplPrompt.replace(/\([^)]*\)/, `(${cleanEmotion})`);
    }
    const basePrompt = [tplPrompt, charObj?.dnaTags, (!tplPrompt.includes(cleanEmotion) ? cleanEmotion : '')].filter(Boolean).join(', ');

    const studioSettings = {
        ...settings,
        positiveSuffix: '',
        width: tpl.width,
        height: tpl.height,
        fluxAspectRatio: tpl.fluxRatio,
        openaiImgSize: '1024x1024',
    };

    const stickerRef = charObj?.imageDataUrl
        ? [{
            ...charObj,
            refType: templateKey.startsWith('chibi') ? 'character' : (charObj.refType || 'character&style'),
        }]
        : [];

    const scenePrompt = {
        scene_summary: `${charObj?.name || '角色'} - ${tpl.label}`,
        base_prompt: basePrompt,
        negative_prompt: 'realistic, photo, complex background, text, speech bubble, watermark, signature, messy grid',
        characters: charObj?.dnaTags ? [{ name: charObj.name, prompt: charObj.dnaTags, x: 0.5, y: 0.5 }] : [],
    };

    const res = await generateImageByProvider({
        settings: studioSettings,
        scenePrompt,
        matchedChars: stickerRef,
        signal,
    });

    return { ...res, cols: tpl.cols, rows: tpl.rows, label: tpl.label };
}

export function sliceGridImage(dataUrl, cols = 3, rows = 3) {
    return new Promise((resolve, reject) => {
        if (cols <= 1 && rows <= 1) return resolve([dataUrl]);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onerror = () => reject(new Error('切分表情包失败：图片加载出错'));
        img.onload = () => {
            const cellW = Math.floor(img.width / cols);
            const cellH = Math.floor(img.height / rows);
            const results = [];
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    const canvas = document.createElement('canvas');
                    canvas.width = cellW;
                    canvas.height = cellH;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, c * cellW, r * cellH, cellW, cellH, 0, 0, cellW, cellH);
                    try {
                        results.push(canvas.toDataURL('image/png'));
                    } catch (secErr) {
                        return reject(new Error('该图片来自不支持跨域导出的远程链接，无法直接切分（建议先下载原图或使用返回 Base64 的 NovelAI/Gemini 后端）'));
                    }
                }
            }
            resolve(results);
        };
        img.src = dataUrl;
    });
}