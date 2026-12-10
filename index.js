/**
 * GalIllust (情景插画师) v1.7.2 - SillyTavern Extension
 * Complete Feature Suite:
 * - FIFO Task Queue (1~4 concurrency, 0~60s auto-gen delay, AbortController cancel)
 * - @char / @char:outfit / #outfit avoidance macros + NAI "global | char1 ~ neg" column protocol
 * - Inline Paragraph-Targeted Illustration Placement ("指定段落插图")
 * - Independent Named Artist Preset Library + Scoped Sanitized Export/Import
 * - History Gallery: per-character-card archiving, pagination, 1/3/7-day auto-cleanup, prompt inspector, batch save/delete, 1-click regenerate
 * - Draggable Floating Quick Ball (desktop/mobile position memory + queue badge + quick menu)
 * - Image-level Reference Injection (NovelAI V4.5/V5 Precise Reference, Gemini, FLUX Kontext, OpenAI-Compat)
 * - Built-in Character Sheet, Auto New-Char Portrait, Standalone Character-Free Outfit, & Sticker Pack Studio
 */

import {
    getAllCharacters,
    saveCharacter,
    deleteCharacter,
    dedupeCharactersByName,
    deleteFolderCharacters,
    matchCharactersForScene,
    readImageFileAsDataUrl,
} from './lib/characterStore.js';
import {
    getAllOutfits,
    saveOutfit,
    deleteOutfit,
    formatWardrobeCatalog,
    matchOutfitForCharacter,
} from './lib/wardrobeStore.js';
import {
    addGalleryItem,
    getAllGalleryItems,
    deleteGalleryItem,
    batchDeleteGalleryItems,
    cleanupExpiredGalleryItems,
} from './lib/galleryStore.js';
import { extractGalSceneState } from './lib/tableBridge.js';
import {
    DEFAULT_PRESET_ENTRIES,
    DIRECTOR_MODE_RULES,
    synthesizeScenePrompt,
    detectNewCharactersFromStory,
} from './lib/promptEngine.js';
import { expandPromptMacros, parseNaiColumns, extractImageTagsFromText, parseInlineImageTag } from './lib/promptSyntax.js?v=20261209-inline-image-fix';
import { generateImageByProvider, testProviderConnection, fetchModelsForProvider, parseOutfitImageToTags, parseAppearanceImageToTags } from './lib/providers.js';
import { persistImageToSillyTavern } from './lib/imageStorage.js';
import {
    COMMON_STICKER_EXPRESSIONS,
    generateCharacterSheet,
    generateStandaloneOutfit,
    generateCharacterStickers,
    sliceGridImage,
} from './lib/charStudio.js';
import { TaskQueue } from './lib/taskQueue.js';

const MODULE_NAME = 'gal_illust';
const EXTENSION_FOLDER = new URL('.', import.meta.url).pathname;
const GALLERY_PAGE_SIZE = 8;

const DEFAULT_SETTINGS = {
    enabled: true,
    fabEnabled: false,
    autoGenerate: true,
    onlyOnImageTag: true,
    autoInjectImagePrompt: true,
    autoNewCharPortrait: false,
    charFolders: [],
    portraitProvider: 'same',
    portraitModel: '',
    portraitTemplate: 'portrait',
    portraitArtistPreset: '__none__',
    portraitPositivePrompt: 'masterpiece, best quality, character reference sheet, anime visual novel standing sprite, clean lineart, solid pure white background, simple background, flat even studio lighting, full body head to toe, clear facial features',
    portraitNegativePrompt: 'scenery, landscape, complex background, outdoors, indoors, room, furniture, trees, foliage, sky, clouds, backlighting, lens flare, dramatic lighting, shadow, motion blur, wind, cropped, cut off, multiple people, crowd, text, watermark, signature, lowres, bad anatomy, bad hands',
    autoDelaySec: 1,
    maxConcurrency: 1,
    maxRetries: 1,
    diskUpload: true,
    uiTheme: 'theme-parchment',
    customGold: '#a97c3a',
    frameTheme: 'frame-parchment',
    previewBeforeGen: false,
    insertMode: 'smart_paragraph',
    directorMode: 'normal',
    settingsVersion: 4,
    galleryAutoCleanDays: 0,
    provider: 'novelai',
    naiApiKey: '',
    naiEndpoint: 'https://image.novelai.net/ai/generate-image',
    naiModel: 'nai-diffusion-5-full',
    naiSampler: 'k_euler_ancestral',
    naiNoiseSchedule: 'karras',
    naiSteps: 28,
    naiScale: 4.0,
    naiCfgRescale: 0,
    naiQualityToggle: true,
    width: 832,
    height: 1216,
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-flash-image',
    geminiBaseUrl: 'https://generativelanguage.googleapis.com',
    fluxApiKey: '',
    fluxEndpoint: 'https://api.bfl.ai/v1/flux-kontext-pro',
    fluxAspectRatio: '3:4',
    openaiImgBaseUrl: 'https://api.openai.com/v1',
    openaiImgApiKey: '',
    openaiImgModel: 'gpt-image-1',
    openaiImgSize: '1024x1536',
    openaiImgUseEdits: true,
    activeArtistName: '默认日系轻小说',
    artistPresets: {
        '默认日系轻小说': {
            prefix: 'best quality, very aesthetic, masterpiece, absurdres',
            suffix: 'cinematic lighting, detailed background',
            negative: 'lowres, bad anatomy, bad hands, blurry, worst quality, text, watermark, signature',
        },
        '柔光厚涂电影感': {
            prefix: 'masterpiece, painterly anime style, soft volumetric lighting, rich color depth',
            suffix: 'film grain, depth of field, atmospheric',
            negative: 'flat color, lowres, bad anatomy, extra fingers, text, watermark',
        },
        '复古萌': {
            prefix: '2::artist liyuliyuzhou::, 1.5::artist jadetilaurant::, 0.5::artist poro (apom6n)::, year 2025, year 2026, best quality, masterpiece, absurdres, very aesthetic, highres',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '厚涂萌': {
            prefix: '0.9::artist himetsuki_luna::, 2::artist tacfigure::, 0.8::artist qin_ningshui_buleng::, 0.5::artist yanyannonoz::, year 2025, year 2026, masterpiece, best quality, absurdres, very aesthetic, highres',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '张力萌': {
            prefix: '1.5::artist kaneni::, 0.8::artist mgong520::, 0.6::artist anzekeye::, year 2025, year 2026, masterpiece, best quality, absurdres, very aesthetic, highres',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '动感萌': {
            prefix: '1.2::artist soreeyu_(sore-yu)::, 0.8::artist renzhi00334233::, 1.6::artist chizunyanko::, 0.3::artist wolrero::, year 2025, year 2026, masterpiece, best quality, absurdres, very aesthetic, highres, detailed background',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '萌': {
            prefix: '1.6::artist reyuchan0::, 1.2::artist nailiu mashu::, 0.3::artist wolrero::, year 2025, year 2026, masterpiece, best quality, absurdres, very aesthetic, highres',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '汞风男女通用（光污染）': {
            prefix: '4::masterpiece, best quality::, year 2026, year 2025, year 2024, newest, 1.4::artist:mgong520_::, 1.5::artist liyuliyuzhou::, 1.1::artist:japtangtang2_::, 1.1::artist:zero_q_0q::, 0.5::artist:crossota::, 0.7::artist:ang_yiqian_(self_cultivation)_::, 0.6::artist:deadprince::, 0.9::artist:iuew::, 1::artist:kiki_(re_6xxx)_::, 0.9::artist:muyihui::, 0.7::artist:chuzenji::, 0.5::artist:hekouziran::, 0.1::artist:ie_(raarami)::, -2::artist collaboration::, no text',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '偏女性向': {
            prefix: '4::masterpiece, best quality::, year 2026, year 2025, year 2024, newest, 2::artist tacfigure::, 1.3::artist himetsuki_luna::, 1.4::artist qin_ningshui_buleng::, 0.5::artist:mgong520_::, 0.8::artist liyuliyuzhou::, 0.8::artist:japtangtang2_::, 0.5::artist:crossota::, 0.7::artist:ang_yiqian_(self_cultivation)_::, 0.6::artist:deadprince::, 0.9::artist:iuew::, 1::artist:kiki_(re_6xxx)_::, 0.9::artist:muyihui::, 0.7::artist:chuzenji::, 0.5::artist:hekouziran::, 0.7::artist:ie_(raarami)::, -2::artist collaboration::, no text',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '古风': {
            prefix: '4::masterpiece, best quality::, year 2026, year 2025, year 2024, newest, 2::artist yi_zhi_er_ding_xin_wu::, 1.5::artist Uminonew::, 1.1::artist liyuliyuzhou::, 1.2::zero_q_0q::, 1.3::artist Haemooowo::, 1.1::artist Bloodybeni::, 1.2::artist xiaoyia134_::, 1.4::artist sudong_tangyuan::, 0.8::artist qin_ningshui_buleng::, 0.7::artist liyuliyuzhou::, 0.2::artist mgong520_::, 0.3::artist ibuki_satsuki::, 0.9::artist:ie_(raarami)::, {{No text}}, Hanfu, {{Chinese style}}',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '清透画风': {
            prefix: '4::masterpiece, best quality::, year 2026, year 2025, year 2024, newest, 2::artist liyuliyuzhou::, 0.2::artist:bunchi::, 1.1::artist:ie_(raarami)::, 1.2::artist:sos_adult::, 1.2::artist:shiroi_yoru::, 0.9::artist:channel_(caststation)::, 0.2::artist:mochirong::, 0.7::artist:ningen_mame::, 0.5::artist:ndgd::, 0.8::artist qin_ningshui_buleng::, 0.7::kiki_(re_6xxx)_::, 0.7::artist mgong520_::, -2::artist collaboration::, No text',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '复古华丽（男向）': {
            prefix: 'masterpiece, best quality, ultra-detailed, soft warm indoor lighting, rich deep colors, japanese anime illustration, elegant retro aesthetic, mysterious atmospheric vibe, deep depth of field',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '清新治愈（女向）': {
            prefix: 'masterpiece, best quality, ultra-detailed, soft warm sunlight, vibrant pastel colors, japanese anime illustration, fresh healing aesthetic, classic lolita art, warm bright spring atmosphere, dreamy gentle vibe, deep depth of field',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '西幻暗黑手绘': {
            prefix: 'masterpiece, best quality, ultra-detailed, absurdres, dark european fantasy illustration, vintage comic sketch style, light wash coloring, cold tone painting, solemn epic atmosphere, lonely sacred vibe',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '2.5次元清冷': {
            prefix: 'year2025, year2026, detailed, 0.8::ink::, 0.8::translucent colors::, 2.2::pale color::, 0.8::soft color::, 0.3::low contrast::, 2::low saturation::, 0.2::artist flamma_(immortalemignis)::, 1.2::artist seapall::, 0.6::artist mgong520::, 0.8::chongzhen_085::, 0.2::artist aiwo o lite::, 0.5::artist kirochy::, 0.7::artist ask(askzy)::',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '水彩厚涂': {
            prefix: '(artist:zero_q0q:0.9), (artist:zhibuji_loom:1.0), (artist:yeej_chan:0.7), (artist:rei_(sanbonzakura):1.0), year:2024, year:2025, year:2026, masterpiece, very aesthetic, no text, watercolor style, loose brushstrokes, painterly style, sketchy, expressive strokes, gentle color blending, soft muted colors, pastel tones, 1.2::cinematic angle::, 1.3::depth of field::, 1.1::dynamic composition::, 1.2::layered composition::, 1.2::atmospheric perspective::, 1.1::dramatic lighting::, soft shadows, rim lighting, natural lighting, airy, poetic, gentle mood, 1.0::natural proportions::, 1.0::soft shading::',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '标准白底立绘': {
            prefix: 'masterpiece, best quality, flat illustration, 2D character standing sprite, full body character art, clean lineart, soft cel shading, simple flat color, no complex shadow, solid white background, isolated character, sharp outline, clean aesthetic, graphic style, high contrast, no background clutter, full body',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
        '唯美逆光电影感': {
            prefix: 'masterpiece, best quality, ultra-detailed, highres, 8k, anime style, official art, vintage film aesthetic, cinematic lighting, dreamy atmosphere, strong backlighting, warm golden sunlight, light rays and lens flare, soft glowing skin, bokeh',
            suffix: '',
            negative: 'text, logo, 2::signature, watermark::, too many watermarks, 1990s (style), bad anatomy, distorted anatomy, disfigured, bad hands, missing finger, 1.5::too many fingers::, mutated hands, extra fingers, interlocked fingers, badly drawn hands and fingers, anatomically incorrect hands, extra digits, fewer digits, mutation, extra arms, extra legs, long neck, bad feet, very displeasing, undetailed eyes, multiple views, negative space, blank page, variant set, large variant set, halftone, screentone, artistic error, film grain, scan artifacts, jpeg artifacts, chromatic aberration, dithering, disorganized colors, lowres, worst quality, bad quality, cheesy, sloppiness, unfinished, Incomplete, colored inner hair',
        },
    },
    positivePrefix: 'best quality, very aesthetic, masterpiece, absurdres',
    positiveSuffix: 'cinematic lighting, detailed background',
    negativePrompt: 'lowres, bad anatomy, bad hands, blurry, worst quality, text, watermark, signature',
    enableTableBridge: true,
    contextTurns: 6,
    llmMode: 'st_default',
    customLlmUrl: '',
    customLlmKey: '',
    customLlmModel: 'gpt-4o-mini',
    outfitAiProvider: 'openai_compat',
    outfitAiBaseUrl: '',
    outfitAiApiKey: '',
    outfitAiModel: '',
    outfitAiSavedModels: [],
    activePresetName: '默认插画导演',
    presetGroups: {
        '默认插画导演': {
            entries: structuredClone(DEFAULT_PRESET_ENTRIES),
        },
    },
    fabPosDesktop: null,
    fabPosMobile: null,
};

let tempCharImages = [];

function renderTempCharPreview() {
    const box = document.getElementById('gi_char_preview');
    if (!box) return;
    if (!tempCharImages.length) {
        box.innerHTML = '';
        return;
    }
    box.innerHTML = `<div class="gi-ref-grid">${tempCharImages.map((src, idx) => `
        <div class="gi-ref-item ${idx === 0 ? 'is-primary' : ''}" data-ref-idx="${idx}">
            <img src="${escapeHtml(sanitizeImageSrc(src))}" alt="ref-${idx + 1}" />
            <button type="button" class="gi-ref-del" title="删除这张">✕</button>
            <button type="button" class="gi-ref-primary" title="${idx === 0 ? '当前主参考图' : '设为主参考图'}">${idx === 0 ? '★ 主图' : '设为主图'}</button>
        </div>
    `).join('')}</div>`;

    box.querySelectorAll('.gi-ref-item').forEach((itemEl) => {
        const idx = Number(itemEl.dataset.refIdx);
        itemEl.querySelector('img')?.addEventListener('click', () => {
            openSafeImageViewer(tempCharImages.map((u, i) => ({ url: u, caption: `人设参考图 #${i + 1}` })), idx);
        });
        itemEl.querySelector('.gi-ref-del')?.addEventListener('click', (e) => {
            e.stopPropagation();
            tempCharImages.splice(idx, 1);
            renderTempCharPreview();
        });
        itemEl.querySelector('.gi-ref-primary')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (idx <= 0 || idx >= tempCharImages.length) return;
            const [picked] = tempCharImages.splice(idx, 1);
            tempCharImages.unshift(picked);
            renderTempCharPreview();
            notify('已设为第 1 主参考图（记得点「保存角色人设」）', 'info');
        });
    });
}
let tempOutfitImage = '';
let tempWardrobeImage = '';
let tempStickers = [];
let pinnedCharIds = [];
let pinnedOutfitId = '';
let lastWornOutfitByChar = {};
let lastGeneratedSticker = null;
let selectedGalleryIds = new Set();
let galleryPage = 1;

const taskQueue = new TaskQueue({
    maxConcurrency: 1,
    onStatusChange: (st) => updateQueueBadges(st),
});

function getCtx() {
    return SillyTavern.getContext();
}

function getCurrentCharCardName() {
    const ctx = getCtx();
    const byCharId = (ctx?.characterId !== undefined && ctx?.characterId !== null)
        ? (ctx?.characters?.[ctx.characterId]?.name || ctx?.characters?.[Number(ctx.characterId)]?.name)
        : '';
    if (byCharId && String(byCharId).trim()) return String(byCharId).trim();
    if (ctx?.groupId && Array.isArray(ctx?.groups)) {
        const grp = ctx.groups.find(g => String(g.id) === String(ctx.groupId));
        if (grp?.name && String(grp.name).trim()) return String(grp.name).trim();
    }
    const n2 = String(ctx?.name2 || '').trim();
    if (n2 && n2 !== 'SillyTavern System' && n2 !== 'System') return n2;
    const firstAi = (ctx?.chat || []).find(m => m && !m.is_user && !m.is_system && m.name && m.name !== 'SillyTavern System');
    if (firstAi?.name) return String(firstAi.name).trim();
    return '未分组';
}

function getAllCharFolderNames(chars = []) {
    const s = getSettings();
    const curCard = getCurrentCharCardName();
    const set = new Set();
    if (curCard && curCard !== '未分组') set.add(curCard);
    if (Array.isArray(s.charFolders)) {
        s.charFolders.map(x => String(x || '').trim()).filter(Boolean).forEach(x => set.add(x));
    }
    chars.forEach(c => {
        const f = String(c.charCard || '').trim() || '未分组';
        set.add(f);
    });
    const list = Array.from(set);
    list.sort((a, b) => {
        if (a === curCard) return -1;
        if (b === curCard) return 1;
        if (a === '通用') return -1;
        if (b === '通用') return 1;
        if (a === '未分组') return 1;
        if (b === '未分组') return -1;
        return a.localeCompare(b, 'zh-CN');
    });
    return list;
}

function getSettings() {
    const ctx = getCtx();
    if (!ctx.extensionSettings[MODULE_NAME]) {
        ctx.extensionSettings[MODULE_NAME] = structuredClone(DEFAULT_SETTINGS);
    }
    const s = ctx.extensionSettings[MODULE_NAME];
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
        if (s[k] === undefined) {
            s[k] = typeof v === 'object' && v !== null ? structuredClone(v) : v;
        }
    }
    if (!s.presetGroups || Object.keys(s.presetGroups).length === 0) {
        s.presetGroups = { '默认插画导演': { entries: structuredClone(DEFAULT_PRESET_ENTRIES) } };
    }
    if (!s.presetGroups[s.activePresetName]) {
        s.activePresetName = Object.keys(s.presetGroups)[0];
    }
    if (!s.artistPresets || Object.keys(s.artistPresets).length === 0) {
        s.artistPresets = structuredClone(DEFAULT_SETTINGS.artistPresets);
    }
    if (!s.artistPresets[s.activeArtistName]) {
        s.activeArtistName = Object.keys(s.artistPresets)[0];
    }
    if ((Number(s.settingsVersion) || 1) < 3) {
        s.autoGenerate = true;
        s.previewBeforeGen = false;
        s.onlyOnImageTag = true;
        if (!s.insertMode) s.insertMode = 'smart_paragraph';
        s.settingsVersion = 3;
        try { ctx.saveSettingsDebounced?.(); } catch (_) {}
    }
    if ((Number(s.settingsVersion) || 1) < 4) {
        for (const [k, v] of Object.entries(DEFAULT_SETTINGS.artistPresets)) {
            if (!s.artistPresets[k]) s.artistPresets[k] = structuredClone(v);
        }
        s.settingsVersion = 4;
        try { ctx.saveSettingsDebounced?.(); } catch (_) {}
    }
    return s;
}

function getActiveEntries(settings) {
    const group = settings.presetGroups?.[settings.activePresetName];
    return Array.isArray(group?.entries) ? group.entries : DEFAULT_PRESET_ENTRIES;
}

function buildPortraitSettings(baseSettings) {
    const s = baseSettings || getSettings();
    const targetProvider = (s.portraitProvider && s.portraitProvider !== 'same') ? s.portraitProvider : (s.provider || 'novelai');
    const customModel = String(s.portraitModel || '').trim();
    const presetChoice = s.portraitArtistPreset || '__none__';
    let presetPrefix = '';
    let presetNeg = '';
    if (presetChoice === '__follow__') {
        presetPrefix = String(s.positivePrefix || '').trim();
        presetNeg = String(s.negativePrompt || '').trim();
    } else if (presetChoice !== '__none__' && s.artistPresets?.[presetChoice]) {
        presetPrefix = String(s.artistPresets[presetChoice].prefix || '').trim();
        presetNeg = String(s.artistPresets[presetChoice].negative || '').trim();
    }
    const cleanPresetPrefix = presetPrefix
        .replace(/\b(detailed background|cinematic lighting|backlighting|sunset|dramatic lighting|cherry blossom background|blurred vintage interior background)\b\s*,?/gi, '')
        .trim();
    const basePortraitPos = String(s.portraitPositivePrompt || DEFAULT_SETTINGS.portraitPositivePrompt).trim();
    const basePortraitNeg = String(s.portraitNegativePrompt || DEFAULT_SETTINGS.portraitNegativePrompt).trim();
    const out = {
        ...s,
        provider: targetProvider,
        positivePrefix: [cleanPresetPrefix, basePortraitPos].filter(Boolean).join(', '),
        positiveSuffix: '',
        negativePrompt: [basePortraitNeg, presetNeg].filter(Boolean).join(', '),
        _portraitIsolated: true,
    };
    if (customModel) {
        if (targetProvider === 'novelai') out.naiModel = customModel;
        else if (targetProvider === 'gemini') out.geminiModel = customModel;
        else if (targetProvider === 'openai_compat') out.openaiImgModel = customModel;
        else if (targetProvider === 'flux') out.fluxEndpoint = customModel;
    }
    return out;
}

const INLINE_PROMPT_KEY = 'gal_illust_inline_tag';

function buildInlineTagInstruction(settings) {
    const ctx = getCtx();
    const userName = (ctx?.name1 || '{{user}}').trim() || '{{user}}';
    const mode = settings.directorMode || 'normal';
    const isNai = (settings.provider || 'novelai') === 'novelai';
    const modeLine = mode === 'solo_user'
        ? `【主体规则】画面仅绘制 ${userName} 单人，聚焦其神态、动作与服饰细节，性别与外貌严格按当前人设。`
        : (mode === 'focus_user'
            ? `【主体规则】画面以 ${userName} 为第一主体与视觉中心（性别与外貌严格按当前人设），其他在场角色作为互动对象或陪衬。`
            : '【主体规则】选取本轮剧情最具画面感的一个瞬时定格，合理安排在场关键角色。');

    const fmtLine = isNai
        ? '格式：<image>image###Scene Composition:人数,环境,时间光线,镜头(英文Danbooru标签);Character 1 Prompt:外貌,姿势,表情,交互标签|centers:c3;Character 1 UC:单人防串扰负面词;###</image>（单行紧凑输出，不要换行；多人可顺延 Character 2 Prompt / UC）。'
        : '格式：<image>用简洁清晰的英文自然语言描述该瞬间的场景、人物外貌、穿搭、动作表情与光影镜头</image>（单行输出）。';

    return `[GalIllust 插画输出规范]
在每轮正文最适合配图的段落末尾插入恰好 1 个 <image>...</image> 标签（禁止输出多个），只描绘该瞬间的静态画面（不要堆叠连续动作）。
${modeLine}
${fmtLine}`;
}

function syncExtensionImagePrompt() {
    try {
        const ctx = getCtx();
        if (typeof ctx?.setExtensionPrompt !== 'function') return;
        const s = getSettings();
        if (s.enabled && s.autoGenerate && s.onlyOnImageTag && s.autoInjectImagePrompt) {
            const text = buildInlineTagInstruction(s);
            const pos = ctx.extension_prompt_types?.IN_CHAT ?? 1;
            const role = ctx.extension_prompt_roles?.SYSTEM ?? 0;
            ctx.setExtensionPrompt(INLINE_PROMPT_KEY, text, pos, 1, false, role);
        } else {
            ctx.setExtensionPrompt(INLINE_PROMPT_KEY, '', 1, 0);
        }
    } catch (err) {
        console.warn('[GalIllust] setExtensionPrompt skipped:', err?.message || err);
    }
}

function saveSettings() {
    getCtx().saveSettingsDebounced();
    syncExtensionImagePrompt();
}

function notify(msg, type = 'info') {
    if (window.toastr && typeof window.toastr[type] === 'function') {
        window.toastr[type](msg, 'GalIllust');
    } else {
        console.log(`[GalIllust:${type}]`, msg);
    }
}

function downloadJsonFile(filename, dataObj) {
    const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}


const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_TAURITAVERN = Boolean(window.__TAURITAVERN_HOST__ || window.__TAURI__ || window.__TAURI_INTERNALS__);

async function promptTextInput(title, defaultValue = '') {
    const ctx = getCtx();
    if (typeof ctx.callGenericPopup === 'function') {
        const val = await ctx.callGenericPopup(title, ctx.POPUP_TYPE?.INPUT ?? 3, defaultValue);
        return typeof val === 'string' ? val.trim() : '';
    }
    return '';
}

async function dataUrlToBlob(src) {
    const resp = await fetch(src);
    return resp.blob();
}

async function downloadDataUrl(filename, dataUrl, { allowShare = true } = {}) {
    const safe = sanitizeImageSrc(dataUrl);
    if (!safe) { notify('图片地址无效，无法保存', 'warning'); return; }
    try {
        const blob = await dataUrlToBlob(safe);
        // On iOS WKWebView / TauriTavern, prefer native Share Sheet (Save to Photos)
        if (IS_IOS && allowShare && typeof navigator.share === 'function') {
            const file = new File([blob], filename, { type: blob.type || 'image/png' });
            if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file], title: filename });
                return;
            }
        }
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
        if (IS_IOS) {
            notify('若 iOS 未自动弹出下载，请点击大图后长按图片「存储到照片」', 'info');
        }
    } catch (err) {
        if (err?.name !== 'AbortError') {
            notify('保存受系统限制：请点击图片打开全屏灯箱后长按「存储到照片」', 'info');
        }
    }
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

const SAFE_DATA_IMG_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const SAFE_HTTPS_URL_RE = /^(https?:\/\/|tauri:\/\/|asset:\/\/|\/?user\/images\/|\/?assets\/)[^"'<>]+$/i;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeImageSrc(url) {
    const str = String(url || '').trim();
    if (!str) return '';
    if (SAFE_DATA_IMG_RE.test(str) || SAFE_HTTPS_URL_RE.test(str)) {
        return str;
    }
    return '';
}

let lightboxItems = [];
let lightboxIdx = 0;

function ensureLightbox() {
    let el = document.getElementById('gi_lightbox');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'gi_lightbox';
    el.className = 'gal-lightbox-overlay';
    el.innerHTML = `
        <button type="button" class="gal-lightbox-nav prev" id="gi_lb_prev">◀</button>
        <div class="gal-lightbox-stage"><img id="gi_lb_img" alt="预览大图" /></div>
        <button type="button" class="gal-lightbox-nav next" id="gi_lb_next">▶</button>
        <div class="gal-lightbox-bar">
            <div id="gi_lb_title" style="font-weight:600;"></div>
            <div id="gi_lb_prompt" style="max-height:60px;overflow:auto;opacity:0.8;font-size:11.5px;"></div>
            <div class="gal-lightbox-actions">
                <button type="button" id="gi_lb_copy">📋 复制提示词</button>
                <button type="button" id="gi_lb_save">💾 保存/存相册</button>
                <button type="button" id="gi_lb_seed">🔒 锁 Seed 微调</button>
                <button type="button" id="gi_lb_close" style="margin-left:auto;">✕ 关闭</button>
            </div>
        </div>
    `;
    document.body.appendChild(el);
    const close = () => el.classList.remove('open');
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    el.querySelector('#gi_lb_close').addEventListener('click', close);
    el.querySelector('#gi_lb_prev').addEventListener('click', () => { if (lightboxItems.length > 1) { lightboxIdx = (lightboxIdx - 1 + lightboxItems.length) % lightboxItems.length; renderLightboxCurrent(); } });
    el.querySelector('#gi_lb_next').addEventListener('click', () => { if (lightboxItems.length > 1) { lightboxIdx = (lightboxIdx + 1) % lightboxItems.length; renderLightboxCurrent(); } });
    el.querySelector('#gi_lb_copy').addEventListener('click', () => {
        const cur = lightboxItems[lightboxIdx];
        if (cur?.prompt && navigator.clipboard) navigator.clipboard.writeText(cur.prompt).then(() => notify('已复制提示词', 'success'));
    });
    el.querySelector('#gi_lb_save').addEventListener('click', () => {
        const cur = lightboxItems[lightboxIdx];
        if (cur?.imageDataUrl) downloadDataUrl(`galillust_${Date.now()}.png`, cur.imageDataUrl);
    });
    el.querySelector('#gi_lb_seed').addEventListener('click', () => {
        const cur = lightboxItems[lightboxIdx];
        close();
        if (cur && Number.isInteger(cur.mesId)) {
            illustrateMessage(cur.mesId, '', { fixedSeed: cur.seed, overridePrompt: cur.prompt });
        } else if (cur?.onLockSeed) {
            cur.onLockSeed();
        } else {
            notify('当前图片暂无关联楼层 Seed，可在图库中点击重绘', 'info');
        }
    });
    document.addEventListener('keydown', (e) => {
        if (!el.classList.contains('open')) return;
        if (e.key === 'Escape') close();
        if (e.key === 'ArrowLeft') el.querySelector('#gi_lb_prev').click();
        if (e.key === 'ArrowRight') el.querySelector('#gi_lb_next').click();
    });
    return el;
}

function renderLightboxCurrent() {
    const el = ensureLightbox();
    const cur = lightboxItems[lightboxIdx];
    if (!cur) return;
    el.querySelector('#gi_lb_img').src = sanitizeImageSrc(cur.imageDataUrl);
    const seedTxt = cur.seed !== undefined && cur.seed !== null ? ` · Seed: ${cur.seed}` : '';
    el.querySelector('#gi_lb_title').textContent = `${cur.title || '剧情插画'} (${lightboxIdx + 1}/${lightboxItems.length})${seedTxt}`;
    el.querySelector('#gi_lb_prompt').textContent = cur.prompt || '';
    el.querySelector('#gi_lb_prev').style.display = lightboxItems.length > 1 ? 'block' : 'none';
    el.querySelector('#gi_lb_next').style.display = lightboxItems.length > 1 ? 'block' : 'none';
}

function openSafeImageViewer(urlOrItems, startIndex = 0) {
    if (Array.isArray(urlOrItems)) {
        lightboxItems = urlOrItems.filter(it => sanitizeImageSrc(it?.imageDataUrl));
        lightboxIdx = Math.min(Math.max(0, startIndex), Math.max(0, lightboxItems.length - 1));
    } else {
        const safe = sanitizeImageSrc(urlOrItems);
        if (!safe) { notify('图片地址无效或不符合安全策略', 'warning'); return; }
        lightboxItems = [{ imageDataUrl: safe, title: '图片预览', prompt: '' }];
        lightboxIdx = 0;
    }
    if (!lightboxItems.length) return;
    ensureLightbox().classList.add('open');
    renderLightboxCurrent();
}

function safeCopyPlainObject(obj) {
    const out = {};
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
    for (const [k, v] of Object.entries(obj)) {
        if (DANGEROUS_KEYS.has(k)) continue;
        out[k] = v;
    }
    return out;
}


function updateQueueBadges(st) {
    const statusEl = document.getElementById('gi_queue_status_text');
    if (statusEl) {
        statusEl.textContent = st.total > 0
            ? `生图进行中（运行 ${st.running} / 排队 ${st.pending}）`
            : '队列空闲（运行 0 / 排队 0）';
    }
    const fabBtn = document.getElementById('gi_fab_btn');
    const fabBadge = document.getElementById('gi_fab_badge');
    if (fabBtn) fabBtn.classList.toggle('busy', st.running > 0);
    if (fabBadge) {
        fabBadge.style.display = st.total > 0 ? 'flex' : 'none';
        fabBadge.textContent = String(st.total);
    }
}

async function confirmPromptPopup(scenePrompt, matchedChars, targetMsgText = '', fixedSeed = null) {
    const ctx = getCtx();
    const charNames = matchedChars.length
        ? matchedChars.map(c => {
            const parts = [c.name];
            if (c.imageDataUrl) parts.push('人设图');
            if (c.resolvedOutfit) parts.push(`服装:${c.resolvedOutfit.name}`);
            return parts.join(' + ');
        }).join(' | ')
        : '无（纯文生图）';

    const paragraphs = String(targetMsgText || '')
        .split(/\n+/)
        .map(p => p.trim())
        .filter(Boolean);

    const paraOptions = [`<option value="-1">楼层末尾（默认）</option>`]
        .concat(paragraphs.map((p, idx) => `<option value="${idx}">第 ${idx + 1} 段后：${escapeHtml(p.slice(0, 22))}...</option>`))
        .join('');

    const container = document.createElement('div');
    container.innerHTML = `
        <div style="text-align:left;display:flex;flex-direction:column;gap:8px;">
            <div><b>场景概括：</b>${escapeHtml(scenePrompt.scene_summary || '无')}</div>
            <div><b>已自动注入参考：</b>${escapeHtml(charNames)}</div>
            ${(() => {
                const s = getSettings();
                const isNai = s.provider === 'novelai';
                const isV5 = String(s.naiModel || '').includes('nai-diffusion-5');
                let refCount = 0;
                let hasOutfitImg = false;
                matchedChars.forEach(c => { if (c.imageDataUrl) refCount++; if (c.resolvedOutfit?.imageDataUrl || c.outfitImageDataUrl) { hasOutfitImg = true; if (isV5 || !isNai) refCount++; } });
                const warn = (isNai && !isV5 && hasOutfitImg) ? '<div style="color:#fbbf24;font-size:12px;">⚠️ 当前为 NovelAI V4.5：独立服装图将自动降级为英文 DNA 标签注入（切换 V5 可启用原生 Outfit 图像通道）。</div>' : '';
                const cost = isNai && refCount > 0 ? ` · 本次挂载 ${refCount} 张参考图` : '';
                return `<div style="font-size:12px;opacity:0.85;">后端：${escapeHtml(s.provider)}${cost}${fixedSeed !== null && fixedSeed !== undefined ? ` · 🔒 锁定 Seed: ${fixedSeed}` : ''}</div>${warn}`;
            })()}
            <label><b>指定插图嵌入位置（像轻小说插页）：</b></label>
            <select id="gi_popup_para" class="text_pole">${paraOptions}</select>
            <label><b>主提示词（支持 @角色 / @角色:服装 / #服装 与 NAI 分栏 | ~）：</b></label>
            <textarea id="gi_popup_base" class="text_pole" rows="4">${escapeHtml(scenePrompt.base_prompt || '')}</textarea>
            <label><b>负向提示词：</b></label>
            <textarea id="gi_popup_neg" class="text_pole" rows="2">${escapeHtml(scenePrompt.negative_prompt || '')}</textarea>
        </div>
    `;

    if (typeof ctx.callGenericPopup === 'function') {
        const res = await ctx.callGenericPopup(container, ctx.POPUP_TYPE?.CONFIRM ?? 2, '', {
            okButton: '加入队列生图',
            cancelButton: '取消',
        });
        if (!res) return null;
        return {
            ...scenePrompt,
            base_prompt: container.querySelector('#gi_popup_base').value.trim(),
            negative_prompt: container.querySelector('#gi_popup_neg').value.trim(),
            insertAfterParagraph: Number(container.querySelector('#gi_popup_para').value),
        };
    }
    return { ...scenePrompt, insertAfterParagraph: -1 };
}

function normalizeFloorIllust(raw) {
    if (!raw) return null;
    if (Array.isArray(raw.versions) && raw.versions.length > 0) return raw;
    if (raw.imageDataUrl) {
        return { versions: [raw], activeIndex: 0, insertAfterParagraph: raw.insertAfterParagraph ?? -1 };
    }
    return null;
}

function showSkeletonInMessage(mesId, label = '正在绘制剧情插画...') {
    const mesEl = document.querySelector(`.mes[mesid="${mesId}"]`);
    if (!mesEl) return;
    mesEl.querySelector('.gal-skeleton-card')?.remove();
    const sk = document.createElement('div');
    sk.className = 'gal-skeleton-card';
    sk.innerHTML = `<div class="gal-skeleton-shimmer">✨ ${escapeHtml(label)}</div>`;
    const mesText = mesEl.querySelector('.mes_text');
    if (mesText) mesText.insertAdjacentElement('afterend', sk);
}

function removeSkeletonInMessage(mesId) {
    document.querySelector(`.mes[mesid="${mesId}"] .gal-skeleton-card`)?.remove();
}

function getStoryParagraphNodes(mesText) {
    if (!mesText) return [];
    const isIgnored = (el) => Boolean(el.closest('.gal-illust-card, .gal-skeleton-card, details, style, script, table, .custom-status, .status-bar'));
    const pNodes = Array.from(mesText.querySelectorAll('p')).filter(p => !isIgnored(p) && (p.innerText || '').trim().length >= 4);
    if (pNodes.length >= 2) return pNodes;

    // Fallback for regex/HTML cards that use <div>/<blockquote>/<li> blocks instead of <p>
    const blockNodes = Array.from(mesText.querySelectorAll('p, div, blockquote, li')).filter((el) => {
        if (isIgnored(el)) return false;
        const txt = (el.innerText || '').trim();
        if (txt.length < 8) return false;
        // Prefer leaf-ish paragraph containers (no nested p/div/blockquote with substantial text)
        const hasChildBlock = Array.from(el.children).some(ch => ['P', 'DIV', 'BLOCKQUOTE', 'LI', 'SECTION', 'ARTICLE'].includes(ch.tagName) && (ch.innerText || '').trim().length >= 8);
        return !hasChildBlock;
    });
    if (blockNodes.length > 0) return blockNodes;
    return pNodes;
}

function findBestParagraphIndex(mesEl, { anchorQuote = '', sceneSummary = '', matchedChars = [] } = {}) {
    const mesText = mesEl?.querySelector?.('.mes_text');
    if (!mesText) return -1;
    const pNodes = getStoryParagraphNodes(mesText);
    if (pNodes.length === 0) return -1;
    if (pNodes.length === 1) return 0;

    const clean = (t) => String(t || '').replace(/[\s\p{P}“”‘’「」『』（）()【】\[\]《》<>—…·，。！？；：、,.!?;:'"-]+/gu, '').toLowerCase();
    const pTexts = pNodes.map(p => (p.innerText || '').trim());
    const pClean = pTexts.map(clean);

    // 1. Exact or substring match from LLM anchor_quote
    const qClean = clean(anchorQuote);
    if (qClean.length >= 4) {
        const exactIdx = pClean.findIndex(t => t.includes(qClean));
        if (exactIdx >= 0) return exactIdx;
        let bestIdx = -1;
        let bestScore = 0;
        const gramSize = Math.min(4, qClean.length);
        const grams = new Set();
        for (let i = 0; i <= qClean.length - gramSize; i++) grams.add(qClean.slice(i, i + gramSize));
        pClean.forEach((t, idx) => {
            let hits = 0;
            grams.forEach(g => { if (t.includes(g)) hits++; });
            const score = hits / Math.max(1, grams.size);
            if (score > bestScore) { bestScore = score; bestIdx = idx; }
        });
        if (bestIdx >= 0 && bestScore >= 0.25) return bestIdx;
    }

    // 2. Fallback: score paragraphs by scene_summary + matched character names
    const summaryClean = clean(sceneSummary);
    const charNames = matchedChars.map(c => clean(c.name)).filter(Boolean);
    let bestIdx = -1;
    let bestScore = 0;
    const summaryGrams = new Set();
    for (let i = 0; i <= summaryClean.length - 2; i++) summaryGrams.add(summaryClean.slice(i, i + 2));

    pClean.forEach((t, idx) => {
        let score = 0;
        charNames.forEach(cn => { if (cn.length >= 2 && t.includes(cn)) score += 3; });
        summaryGrams.forEach(g => { if (t.includes(g)) score += 1; });
        if (score > bestScore) { bestScore = score; bestIdx = idx; }
    });
    if (bestIdx >= 0 && bestScore > 0) return bestIdx;

    return Math.min(pNodes.length - 1, Math.max(0, Math.floor(pNodes.length * 0.6)));
}

function ensureInlineImageSlot(mesText, tagInfo) {
    if (!mesText) return null;
    const existingSlot = mesText.querySelector('.gal-inline-slot');
    if (existingSlot) return existingSlot;

    const rawSnippet = String(tagInfo?.inner || '').trim();
    const shortKey = rawSnippet.slice(0, 28);

    // 1. Hide/replace DOM elements that directly contain the raw <image> tag or image### block
    if (shortKey.length >= 6) {
        const candidates = Array.from(mesText.querySelectorAll('p, div, span, code, pre, blockquote')).filter(el => {
            if (el.closest('.gal-illust-card, .gal-skeleton-card')) return false;
            const txt = el.textContent || '';
            return txt.includes(shortKey) || /<image>|image###/i.test(txt);
        });
        // Pick the deepest matching node
        const deepest = candidates.reverse().find(el => !Array.from(el.children).some(ch => (ch.textContent || '').includes(shortKey)));
        if (deepest) {
            const slot = document.createElement('div');
            slot.className = 'gal-inline-slot';
            const fullText = deepest.textContent || '';
            const stripped = fullText
                .replace(/(?:<image>|&lt;image&gt;)[\s\S]*?(?:<\/image>|&lt;\/image&gt;)/gi, '')
                .replace(/image###[\s\S]*?###/gi, '')
                .replace(rawSnippet, '')
                .trim();
            if (!stripped) {
                deepest.replaceWith(slot);
            } else {
                // Remove raw tag text from element while keeping surrounding story text
                const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                deepest.innerHTML = deepest.innerHTML
                    .replace(/(?:<image>|&lt;image&gt;)[\s\S]*?(?:<\/image>|&lt;\/image&gt;)/gi, '')
                    .replace(/<img(?:\s[^>]*)?>\s*(?:image###[\s\S]*?###)?/gi, (m) => m.includes('src=') ? m : '')
                    .replace(/image###[\s\S]*?###/gi, '')
                    .replace(new RegExp(escRe(escapeHtml(rawSnippet)), 'g'), '')
                    .replace(new RegExp(escRe(rawSnippet), 'g'), '');
                deepest.insertAdjacentElement('afterend', slot);
            }
            return slot;
        }
    }

    // 2. Fallback: remove any broken empty <img> created by HTML5 parsing of <image>
    Array.from(mesText.querySelectorAll('img')).forEach(img => {
        if (!img.getAttribute('src') && !img.closest('.gal-illust-card')) img.remove();
    });

    // 3. Direct-text fallback (e.g. user-sent pure <image>...</image> not wrapped in <p>)
    if (shortKey.length >= 6) {
        const directText = mesText.textContent || '';
        if (directText.includes(shortKey) || /<image>|image###/i.test(directText)) {
            const slot = document.createElement('div');
            slot.className = 'gal-inline-slot';
            const stripped = directText
                .replace(/(?:<image>|&lt;image&gt;)[\s\S]*?(?:<\/image>|&lt;\/image&gt;)/gi, '')
                .replace(/image###[\s\S]*?###/gi, '')
                .replace(rawSnippet, '')
                .trim();
            if (!stripped) {
                mesText.innerHTML = '';
                mesText.appendChild(slot);
            } else {
                const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                mesText.innerHTML = mesText.innerHTML
                    .replace(/(?:<image>|&lt;image&gt;)[\s\S]*?(?:<\/image>|&lt;\/image&gt;)/gi, '')
                    .replace(/<img(?:\s[^>]*)?>\s*(?:image###[\s\S]*?###)?/gi, (m) => m.includes('src=') ? m : '')
                    .replace(/image###[\s\S]*?###/gi, '')
                    .replace(new RegExp(escRe(escapeHtml(rawSnippet)), 'g'), '')
                    .replace(new RegExp(escRe(rawSnippet), 'g'), '');
                mesText.appendChild(slot);
            }
            return slot;
        }
    }

    return null;
}

function renderIllustrationInMessage(mesId) {
    const ctx = getCtx();
    const msg = ctx.chat?.[mesId];
    if (!msg) return;
    const bundle = normalizeFloorIllust(msg.extra?.gal_illust);
    const mesEl = document.querySelector(`.mes[mesid="${mesId}"]`);
    if (!mesEl) return;

    mesEl.querySelector('.gal-illust-card')?.remove();
    if (!bundle) return;

    const idx = Math.min(Math.max(0, bundle.activeIndex || 0), bundle.versions.length - 1);
    const illust = bundle.versions[idx];
    if (!illust?.imageDataUrl) return;

    const theme = getSettings().frameTheme || 'frame-novel';
    const card = document.createElement('div');
    card.className = `gal-illust-card ${theme}`;
    const swipeHtml = bundle.versions.length > 1
        ? `<button type="button" class="gi-btn-prev" title="上一版">◀</button><span style="font-size:0.85em;opacity:0.85;">${idx + 1}/${bundle.versions.length}</span><button type="button" class="gi-btn-next" title="下一版">▶</button>`
        : '';

    card.innerHTML = `
        <img src="${escapeHtml(sanitizeImageSrc(illust.imageDataUrl))}" alt="${escapeHtml(illust.summary || '剧情插画')}" />
        <div class="gal-illust-card-bar">
            <span class="gal-illust-card-summary" title="${escapeHtml(illust.usedPrompt || '')}">
                🎨 ${escapeHtml(illust.summary || '剧情插画')} (${escapeHtml(illust.provider || '')})
            </span>
            <div class="gal-illust-card-btns">
                ${swipeHtml}
                <button type="button" class="gi-btn-pos" title="切换插画在文中的段落位置">📍位置</button>
                <button type="button" class="gi-btn-seed" title="锁定 Seed 改词微调">🔒微调</button>
                <button type="button" class="gi-btn-regen" title="新随机种子重绘">重绘</button>
                <button type="button" class="gi-btn-dl" title="保存图片">保存</button>
                <button type="button" class="gi-btn-del" title="移除当前版本">删</button>
            </div>
        </div>
    `;

    card.querySelector('img').addEventListener('click', () => {
        openSafeImageViewer(bundle.versions.map(v => ({ imageDataUrl: v.imageDataUrl, title: v.summary, prompt: v.usedPrompt, seed: v.seed, mesId })), idx);
    });
    card.querySelector('.gi-btn-prev')?.addEventListener('click', async () => {
        bundle.activeIndex = (idx - 1 + bundle.versions.length) % bundle.versions.length;
        msg.extra.gal_illust = bundle;
        await ctx.saveChat();
        renderIllustrationInMessage(mesId);
    });
    card.querySelector('.gi-btn-next')?.addEventListener('click', async () => {
        bundle.activeIndex = (idx + 1) % bundle.versions.length;
        msg.extra.gal_illust = bundle;
        await ctx.saveChat();
        renderIllustrationInMessage(mesId);
    });
    card.querySelector('.gi-btn-pos')?.addEventListener('click', async () => {
        const mesTextEl = mesEl.querySelector('.mes_text');
        const pNodes = getStoryParagraphNodes(mesTextEl);
        const curPos = bundle.insertPosition || (Number.isInteger(bundle.insertAfterParagraph) && bundle.insertAfterParagraph >= 0 ? `p:${bundle.insertAfterParagraph}` : 'bottom');
        const optionsHtml = [
            `<option value="top" ${curPos === 'top' ? 'selected' : ''}>⬆️ 楼层顶部</option>`,
            ...pNodes.map((p, i) => {
                const txt = (p.innerText || '').trim();
                const preview = txt.length > 28 ? `${txt.slice(0, 28)}...` : txt;
                return `<option value="p:${i}" ${curPos === `p:${i}` ? 'selected' : ''}>插入第 ${i + 1} 段后：${escapeHtml(preview)}</option>`;
            }),
            `<option value="bottom" ${curPos === 'bottom' ? 'selected' : ''}>⬇️ 楼层底部</option>`,
        ].join('');
        const pop = document.createElement('div');
        pop.style.cssText = 'text-align:left;padding:6px 0;';
        pop.innerHTML = `<label style="display:block;margin-bottom:6px;font-weight:600;">选择插画嵌入位置：</label><select id="gi_move_pos_sel" class="text_pole" style="width:100%;">${optionsHtml}</select>`;
        const ok = ctx.callGenericPopup ? await ctx.callGenericPopup(pop, ctx.POPUP_TYPE?.CONFIRM ?? 2, '调整插画位置', { okButton: '应用位置', cancelButton: '取消' }) : false;
        if (!ok) return;
        const chosen = pop.querySelector('#gi_move_pos_sel')?.value || 'bottom';
        bundle.insertPosition = chosen;
        bundle.insertAfterParagraph = chosen.startsWith('p:') ? Number(chosen.slice(2)) : -1;
        bundle.manualPosition = true;
        msg.extra.gal_illust = bundle;
        await ctx.saveChat();
        renderIllustrationInMessage(mesId);
    });
    card.querySelector('.gi-btn-seed').addEventListener('click', () => {
        illustrateMessage(mesId, '', { fixedSeed: illust.seed, overridePrompt: illust.usedPrompt });
    });
    card.querySelector('.gi-btn-regen').addEventListener('click', () => illustrateMessage(mesId));
    card.querySelector('.gi-btn-dl').addEventListener('click', () => {
        downloadDataUrl(`galillust_floor_${mesId}_v${idx + 1}.png`, illust.imageDataUrl);
    });
    card.querySelector('.gi-btn-del').addEventListener('click', async () => {
        bundle.versions.splice(idx, 1);
        if (bundle.versions.length === 0) delete msg.extra.gal_illust;
        else { bundle.activeIndex = Math.max(0, idx - 1); msg.extra.gal_illust = bundle; }
        await ctx.saveChat();
        renderIllustrationInMessage(mesId);
    });

    const mesText = mesEl.querySelector('.mes_text');
    if (!mesText) return;

    // If message contains <image>...</image>, clean raw tag text and render in-place (unless user manually moved it)
    const msgTags = extractImageTagsFromText(msg.mes || '');
    if (msgTags.length > 0) {
        const inlineSlot = ensureInlineImageSlot(mesText, msgTags[0]);
        if (inlineSlot && !bundle.manualPosition) {
            inlineSlot.innerHTML = '';
            inlineSlot.appendChild(card);
            return;
        }
    }

    // Targeted insertion: top / specific paragraph in story / bottom
    const posMode = bundle.insertPosition || (Number.isInteger(bundle.insertAfterParagraph) && bundle.insertAfterParagraph >= 0 ? `p:${bundle.insertAfterParagraph}` : (getSettings().insertMode === 'top' ? 'top' : 'bottom'));
    const pNodes = getStoryParagraphNodes(mesText);
    if (posMode === 'top') {
        mesText.insertAdjacentElement('beforebegin', card);
    } else if (posMode.startsWith('p:')) {
        const pIdx = Number(posMode.slice(2));
        if (Number.isInteger(pIdx) && pIdx >= 0 && pNodes[pIdx]) {
            pNodes[pIdx].insertAdjacentElement('afterend', card);
        } else if (pNodes.length > 0) {
            pNodes[pNodes.length - 1].insertAdjacentElement('afterend', card);
        } else {
            mesText.insertAdjacentElement('afterend', card);
        }
    } else {
        mesText.insertAdjacentElement('afterend', card);
    }
}

export async function scanAndGenerateNewCharacters(mesId, { silent = false } = {}) {
    const ctx = getCtx();
    const settings = getSettings();
    const chat = ctx.chat || [];
    if (chat.length === 0) { notify('当前没有聊天正文可扫描', 'warning'); return []; }

    const targetId = (mesId === undefined || mesId === null || mesId < 0) ? chat.length - 1 : mesId;
    const recentText = chat.slice(Math.max(0, targetId - 2), targetId + 1).map(m => `${m.name}: ${m.mes}`).join('\n\n');
    const galState = extractGalSceneState(ctx, { enabled: settings.enableTableBridge });
    const existingChars = await getAllCharacters();
    const existingNames = [];
    existingChars.forEach(c => {
        if (c.name) existingNames.push(c.name);
        (c.aliases || []).forEach(a => existingNames.push(a));
    });

    if (!silent) notify('正在扫描正文识别新出场角色...', 'info');
    const newChars = await detectNewCharactersFromStory(ctx, settings, {
        storyText: recentText,
        tableText: galState.presentCharactersText,
        existingNames,
    });

    if (!newChars.length) { if (!silent) notify('未检测到尚未建档的新出场角色', 'info'); return []; }

    const created = [];
    for (const nc of newChars.slice(0, 2)) {
        try {
            const portraitSettings = buildPortraitSettings(settings);
            const portraitTpl = settings.portraitTemplate || 'portrait';
            const res = await taskQueue.enqueue(`新角色立绘:${nc.name}`, async (signal) => {
                if (!silent) notify(`发现新角色「${nc.name}」，正在使用独立立绘模型 (${portraitSettings.provider}) 生成规范白底立绘...`, 'info');
                return generateCharacterSheet({ settings: portraitSettings, charName: nc.name, dnaTags: nc.dnaTags, templateKey: portraitTpl, signal });
            });
            const savedChar = await saveCharacter({
                charCard: getCurrentCharCardName(),
                name: nc.name,
                aliases: nc.aliases || [],
                dnaTags: nc.dnaTags || '',
                refType: 'character&style',
                strength: 1.0,
                fidelity: 0.85,
                imageDataUrl: res.imageDataUrl,
            });
            await addGalleryItem({
                type: 'character',
                title: `新出场角色立绘：${nc.name}`,
                charCard: getCurrentCharCardName(),
                imageDataUrl: res.imageDataUrl,
                provider: portraitSettings.provider,
                prompt: res.usedPrompt,
                matchedChars: [nc.name],
                mesId: targetId,
                regenPayload: { kind: 'character_sheet', charId: savedChar.id, charName: nc.name, dnaTags: nc.dnaTags, templateKey: portraitTpl, useDedicatedPortrait: true },
            });
            created.push(savedChar);
            notify(`新角色「${nc.name}」立绘已生成并入库！`, 'success');
        } catch (err) {
            notify(`为新角色「${nc.name}」生成立绘失败: ${err.message}`, 'error');
        }
    }

    await renderCharacterList();
    await renderGalleryList();
    return created;
}

export async function illustrateMessage(mesId, extraInstruction = '', options = {}) {
    const ctx = getCtx();
    const settings = getSettings();
    const chat = ctx.chat || [];
    if (chat.length === 0) { notify('当前没有聊天记录可供生图', 'warning'); return; }

    const targetId = (mesId === undefined || mesId === null || mesId < 0) ? chat.length - 1 : mesId;
    const targetMsg = chat[targetId];
    if (!targetMsg) return;

    const btnEl = document.querySelector(`.mes[mesid="${targetId}"] .gal-illust-mes-btn`);
    if (btnEl) btnEl.classList.add('loading');

    try {
        if (!options.silent) notify('正在读取上下文、GaL 表格与独立衣橱...', 'info');

        const turns = Math.max(1, Number(settings.contextTurns) || 6);
        const startIdx = Math.max(0, targetId - turns);
        const contextText = chat.slice(startIdx, targetId).map(m => `${m.name}: ${m.mes}`).join('\n\n');
        const currentText = `${targetMsg.name}: ${targetMsg.mes}`;

        const galState = extractGalSceneState(ctx, { enabled: settings.enableTableBridge });
        const presentNames = galState.presentCharacters.map(c => c.name);
        if (galState.protagonist?.name) presentNames.push(galState.protagonist.name);

        const [allChars, allOutfits] = await Promise.all([getAllCharacters(), getAllOutfits()]);
        const directorMode = settings.directorMode || 'normal';
        const userName = (galState.protagonist?.name || ctx?.name1 || '').trim();
        let matchedChars = await matchCharactersForScene({
            presentNames: directorMode === 'solo_user' && userName ? [userName] : presentNames,
            storyText: directorMode === 'solo_user' ? userName : `${currentText}\n${contextText}`,
            pinnedIds: pinnedCharIds,
            maxRefs: directorMode === 'solo_user' ? 1 : 2,
        });
        if ((directorMode === 'focus_user' || directorMode === 'solo_user') && userName) {
            const uIdx = matchedChars.findIndex(c => c.name && (c.name.includes(userName) || userName.includes(c.name) || (c.aliases || []).some(a => a === userName)));
            if (uIdx > 0) {
                const [uChar] = matchedChars.splice(uIdx, 1);
                matchedChars.unshift(uChar);
            }
            if (directorMode === 'solo_user' && matchedChars.length > 1) {
                matchedChars = matchedChars.slice(0, 1);
            }
        }

        const charDnaText = matchedChars.length
            ? matchedChars.map(c => {
                const parts = [c.dnaTags || '（以参考图为准）'];
                if (c.outfitDnaTags) parts.push(`默认服装: ${c.outfitDnaTags}`);
                return `- ${c.name}: ${parts.join(' | ')}`;
            }).join('\n')
            : '';

        const providerLabelMap = {
            novelai: 'NovelAI Diffusion（请输出精准英文 Danbooru 标签）',
            gemini: 'Google Gemini 图像生成（请输出生动清晰的英文自然语言描述）',
            flux: 'FLUX.1 Kontext（请输出清晰英文自然语言场景与动作指令）',
            openai_compat: '通用自然语言生图模型（请输出清晰英文画面描述）',
        };

        const inlineTags = options.imageTag ? [options.imageTag] : extractImageTagsFromText(targetMsg.mes || '');
        const activeTag = inlineTags[0] || null;
        const parsedInline = activeTag ? parseInlineImageTag(activeTag.inner) : null;

        let scenePrompt;
        if (parsedInline?.directReady && parsedInline.scenePrompt) {
            scenePrompt = {
                ...parsedInline.scenePrompt,
                anchor_quote: activeTag?.beforeAnchor || '',
            };
        } else {
            const inlineExtra = parsedInline?.chineseDesc
                ? `请严格以正文 <image> 标签中指定的画面描述为核心生成生图提示词：${parsedInline.chineseDesc}`
                : '';
            scenePrompt = await synthesizeScenePrompt(
                ctx,
                { ...settings, presetEntries: getActiveEntries(settings) },
                {
                    '上下文': contextText,
                    '正文': currentText,
                    '场景状态': galState.summaryText,
                    '主角信息': galState.protagonistText,
                    '在场角色': galState.presentCharactersText,
                    '角色人设': charDnaText,
                    '可用衣橱清单': formatWardrobeCatalog(allOutfits),
                    '导演模式': (DIRECTOR_MODE_RULES[directorMode] || DIRECTOR_MODE_RULES.normal).replace(/\{\{user\}\}/g, userName || '主角'),
                    '目标后端': providerLabelMap[settings.provider] || settings.provider,
                    '自定义画风': settings.positivePrefix,
                    '用户补充': [
                        inlineExtra,
                        extraInstruction,
                        directorMode !== 'normal' ? (DIRECTOR_MODE_RULES[directorMode] || '').replace(/\{\{user\}\}/g, userName || '主角') : '',
                    ].filter(Boolean).join('\n'),
                },
            );
            if (activeTag?.beforeAnchor && !scenePrompt.anchor_quote) {
                scenePrompt.anchor_quote = activeTag.beforeAnchor;
            }
        }

        for (const mc of matchedChars) {
            const tableChar = galState.presentCharacters.find(tc => tc.name && mc.name && (tc.name.includes(mc.name) || mc.name.includes(tc.name)));
            const llmChar = (scenePrompt.characters || []).find(lc => lc.name && mc.name && (lc.name.includes(mc.name) || mc.name.includes(lc.name)));
            const matchRes = matchOutfitForCharacter({
                charName: mc.name,
                tableOutfitText: tableChar?.outfit || '',
                llmOutfitId: llmChar?.outfit_id || '',
                storyText: currentText,
                outfits: allOutfits,
                pinnedOutfitId,
                lastWornOutfitId: lastWornOutfitByChar[mc.name] || '',
            });
            if (matchRes?.outfit) {
                mc.resolvedOutfit = matchRes.outfit;
                mc.resolvedOutfitReason = matchRes.reason;
                lastWornOutfitByChar[mc.name] = matchRes.outfit.id;
            }
        }

        if (options.overridePrompt) scenePrompt.base_prompt = options.overridePrompt;
        if (settings.previewBeforeGen || options.fixedSeed !== undefined) {
            scenePrompt = await confirmPromptPopup(scenePrompt, matchedChars, targetMsg.mes, options.fixedSeed);
            if (!scenePrompt) { notify('已取消生图', 'info'); return; }
        }

        // Apply @char / @char:outfit / #outfit macros + NAI column protocol ("global | char1 ~ neg")
        const expanded = expandPromptMacros(scenePrompt.base_prompt, { characters: allChars, outfits: allOutfits });
        scenePrompt.base_prompt = expanded.text;

        // If user explicitly referenced @char or #outfit in prompt, bind those references too
        if (expanded.mentionedCharIds.length > 0) {
            expanded.mentionedCharIds.forEach(cid => {
                if (!matchedChars.some(m => m.id === cid)) {
                    const found = allChars.find(c => c.id === cid);
                    if (found) matchedChars.push({ ...found });
                }
            });
        }
        matchedChars.forEach(mc => {
            const explicitOid = expanded.explicitOutfitIds[mc.id] || expanded.explicitOutfitIds['__global__'];
            if (explicitOid) {
                const foundO = allOutfits.find(o => o.id === explicitOid);
                if (foundO) mc.resolvedOutfit = foundO;
            }
        });

        const parsedCols = parseNaiColumns(scenePrompt.base_prompt);
        if (parsedCols) {
            scenePrompt.base_prompt = parsedCols.base_prompt;
            scenePrompt.characters = parsedCols.characters;
        }

        showSkeletonInMessage(targetId, `正在使用 ${settings.provider.toUpperCase()} 绘制插画...`);
        const result = await taskQueue.enqueue(`楼层 #${targetId} 插画`, async (signal) => {
            if (!options.silent) notify(`正在调用 ${settings.provider.toUpperCase()} 绘制插画...`, 'info');
            return generateImageByProvider({ settings, scenePrompt, matchedChars, signal, fixedSeed: options.fixedSeed });
        });
        const finalImgSrc = settings.diskUpload ? await persistImageToSillyTavern(result.imageDataUrl, { charName: getCurrentCharCardName(), prefix: `floor_${targetId}` }) : result.imageDataUrl;

        if (!targetMsg.extra) targetMsg.extra = {};
        const prevBundle = normalizeFloorIllust(targetMsg.extra.gal_illust) || { versions: [], activeIndex: 0, insertAfterParagraph: -1 };
        const newVer = {
            imageDataUrl: finalImgSrc,
            summary: scenePrompt.scene_summary || '剧情插画',
            usedPrompt: result.usedPrompt,
            provider: settings.provider,
            seed: result.seed ?? null,
            matchedChars: matchedChars.map(c => c.name),
            createdAt: Date.now(),
        };
        prevBundle.versions.push(newVer);
        prevBundle.activeIndex = prevBundle.versions.length - 1;
        let resolvedPos = prevBundle.insertPosition || '';
        let resolvedPIdx = -1;
        if (Number.isInteger(options.insertAfterParagraph) && options.insertAfterParagraph >= 0) {
            resolvedPIdx = options.insertAfterParagraph;
            resolvedPos = `p:${resolvedPIdx}`;
        } else if (Number.isInteger(scenePrompt.insertAfterParagraph) && scenePrompt.insertAfterParagraph >= 0) {
            resolvedPIdx = scenePrompt.insertAfterParagraph;
            resolvedPos = `p:${resolvedPIdx}`;
        } else {
            const mode = settings.insertMode || 'smart_paragraph';
            if (mode === 'top') {
                resolvedPos = 'top';
            } else if (mode === 'bottom') {
                resolvedPos = 'bottom';
            } else {
                const mesDom = document.querySelector(`.mes[mesid="${targetId}"]`);
                const autoIdx = findBestParagraphIndex(mesDom, {
                    anchorQuote: scenePrompt.anchor_quote || '',
                    sceneSummary: scenePrompt.scene_summary || '',
                    matchedChars,
                });
                if (autoIdx >= 0) {
                    resolvedPIdx = autoIdx;
                    resolvedPos = `p:${autoIdx}`;
                } else {
                    resolvedPos = 'bottom';
                }
            }
        }
        prevBundle.insertPosition = resolvedPos;
        prevBundle.insertAfterParagraph = resolvedPIdx;
        targetMsg.extra.gal_illust = prevBundle;
        await ctx.saveChat();
        renderIllustrationInMessage(targetId);
        setTimeout(() => {
            const mEl = document.querySelector(`.mes[mesid="${targetId}"]`);
            if (mEl && !mEl.querySelector('.gal-illust-card')) renderIllustrationInMessage(targetId);
        }, 600);
        setTimeout(() => {
            const mEl = document.querySelector(`.mes[mesid="${targetId}"]`);
            if (mEl && !mEl.querySelector('.gal-illust-card')) renderIllustrationInMessage(targetId);
        }, 1800);

        await addGalleryItem({
            type: 'scene',
            title: scenePrompt.scene_summary || `楼层 #${targetId} 插画`,
            charCard: getCurrentCharCardName(),
            imageDataUrl: finalImgSrc,
            provider: settings.provider,
            prompt: result.usedPrompt,
            negativePrompt: scenePrompt.negative_prompt || settings.negativePrompt || '',
            matchedChars: matchedChars.map(c => c.name),
            mesId: targetId,
            regenPayload: {
                kind: 'scene',
                mesId: targetId,
                scenePrompt,
                matchedCharIds: matchedChars.map(c => c.id),
                resolvedOutfitMap: Object.fromEntries(matchedChars.filter(c => c.resolvedOutfit).map(c => [c.id, c.resolvedOutfit.id])),
            },
        });
        await renderGalleryList();
        if (!options.silent) notify('插画生成完成并已归档至历史图库！', 'success');
    } catch (err) {
        console.error('[GalIllust] Generation error:', err);
        notify(err.message || '生图过程出错', 'error');
    } finally {
        removeSkeletonInMessage(targetId);
        if (btnEl) btnEl.classList.remove('loading');
    }
}

async function regenerateGalleryItem(item) {
    const settings = getSettings();
    const p = item.regenPayload || {};

    try {
        await taskQueue.enqueue(`重绘:${item.title}`, async (signal) => {
            notify(`正在重新生成「${item.title}」...`, 'info');
            if (p.kind === 'character_sheet') {
                const sheetSettings = p.useDedicatedPortrait ? buildPortraitSettings(settings) : settings;
                const res = await generateCharacterSheet({ settings: sheetSettings, charName: p.charName || item.title, dnaTags: p.dnaTags || '', templateKey: p.templateKey || 'portrait', signal });
                if (p.charId) {
                    const chars = await getAllCharacters();
                    const found = chars.find(c => c.id === p.charId);
                    if (found) { found.imageDataUrl = res.imageDataUrl; await saveCharacter(found); await renderCharacterList(); }
                }
                await addGalleryItem({ ...item, id: undefined, imageDataUrl: res.imageDataUrl, provider: settings.provider, createdAt: Date.now() });
            } else if (p.kind === 'outfit') {
                const res = await generateStandaloneOutfit({ settings, outfitName: p.outfitName || item.title, outfitDnaTags: p.outfitDnaTags || '', templateKey: p.templateKey || 'flat_lay', signal });
                await addGalleryItem({ ...item, id: undefined, imageDataUrl: res.imageDataUrl, provider: settings.provider, createdAt: Date.now() });
            } else if (p.kind === 'sticker') {
                const chars = await getAllCharacters();
                const charObj = chars.find(c => c.id === p.charId);
                const res = await generateCharacterStickers({ settings, charObj: charObj || { name: p.charName || '角色', dnaTags: p.dnaTags || '' }, templateKey: p.templateKey || 'chibi_3x3', customEmotion: p.customEmotion || '', signal });
                await addGalleryItem({ ...item, id: undefined, imageDataUrl: res.imageDataUrl, provider: settings.provider, createdAt: Date.now() });
            } else {
                const [allChars, allOutfits] = await Promise.all([getAllCharacters(), getAllOutfits()]);
                const matchedChars = (p.matchedCharIds || []).map(id => allChars.find(c => c.id === id)).filter(Boolean).map(c => {
                    const oid = p.resolvedOutfitMap?.[c.id];
                    const outfit = oid ? allOutfits.find(o => o.id === oid) : null;
                    return outfit ? { ...c, resolvedOutfit: outfit } : c;
                });
                const scenePrompt = p.scenePrompt || { scene_summary: item.title, base_prompt: item.prompt, negative_prompt: item.negativePrompt || '', characters: [] };
                const res = await generateImageByProvider({ settings, scenePrompt, matchedChars, signal });
                await addGalleryItem({ ...item, id: undefined, imageDataUrl: res.imageDataUrl, provider: settings.provider, createdAt: Date.now() });
                const ctx = getCtx();
                if (Number.isInteger(item.mesId) && ctx.chat?.[item.mesId]) {
                    if (!ctx.chat[item.mesId].extra) ctx.chat[item.mesId].extra = {};
                    ctx.chat[item.mesId].extra.gal_illust = {
                        ...(ctx.chat[item.mesId].extra.gal_illust || {}),
                        imageDataUrl: res.imageDataUrl,
                        summary: scenePrompt.scene_summary || item.title,
                        usedPrompt: res.usedPrompt,
                        provider: settings.provider,
                        createdAt: Date.now(),
                    };
                    await ctx.saveChat();
                    renderIllustrationInMessage(item.mesId);
                }
            }
        });
        await renderGalleryList();
        notify(`「${item.title}」重新生成完成！`, 'success');
    } catch (err) {
        notify(`重新生成失败: ${err.message}`, 'error');
    }
}

function showPromptDetailPopup(item) {
    const ctx = getCtx();
    const box = document.createElement('div');
    box.innerHTML = `
        <div style="text-align:left;font-size:13px;display:flex;flex-direction:column;gap:8px;">
            <div><b>作品：</b>${escapeHtml(item.title)} · <b>角色卡：</b>${escapeHtml(item.charCard || '未分组')} · <b>后端：</b>${escapeHtml(item.provider)}</div>
            <img src="${escapeHtml(sanitizeImageSrc(item.imageDataUrl))}" style="max-height:280px;object-fit:contain;border-radius:8px;background:#111;" />
            <div><b>正向提示词：</b><pre style="white-space:pre-wrap;max-height:110px;overflow:auto;background:rgba(0,0,0,0.3);padding:6px;border-radius:6px;">${escapeHtml(item.prompt || '无')}</pre></div>
            <div><b>负向提示词：</b><pre style="white-space:pre-wrap;max-height:70px;overflow:auto;background:rgba(0,0,0,0.3);padding:6px;border-radius:6px;">${escapeHtml(item.negativePrompt || '无')}</pre></div>
        </div>
    `;
    if (typeof ctx.callGenericPopup === 'function') {
        ctx.callGenericPopup(box, ctx.POPUP_TYPE?.TEXT ?? 1, '', { okButton: '关闭' });
    }
}

function decorateAllMessages() {
    const settings = getSettings();
    const ctx = getCtx();
    const chat = ctx.chat || [];
    document.querySelectorAll('.mes').forEach(mesEl => {
        const mesId = Number(mesEl.getAttribute('mesid'));
        if (!Number.isInteger(mesId) || !chat[mesId]) return;
        if (normalizeFloorIllust(chat[mesId]?.extra?.gal_illust) && !mesEl.querySelector('.gal-illust-card')) renderIllustrationInMessage(mesId);
        if (!settings.enabled) return;

        const btnBar = mesEl.querySelector('.mes_buttons .extraMesButtons') || mesEl.querySelector('.mes_buttons');
        if (!btnBar || btnBar.querySelector('.gal-illust-mes-btn')) return;

        const btn = document.createElement('div');
        btn.className = 'mes_button fa-solid fa-palette gal-illust-mes-btn';
        btn.title = 'GalIllust：为此楼层生成剧情插画';
        btn.addEventListener('click', (e) => { e.stopPropagation(); illustrateMessage(mesId); });
        btnBar.prepend(btn);
    });
}

async function renderGalleryList() {
    const gridEl = document.getElementById('gi_gallery_grid');
    const countEl = document.getElementById('gi_gallery_count');
    const filterEl = document.getElementById('gi_gallery_filter');
    const cardFilterEl = document.getElementById('gi_gallery_card_filter');
    const pageInfoEl = document.getElementById('gi_gallery_page_info');
    if (!gridEl) return;

    const allItems = await getAllGalleryItems();
    const curCard = getCurrentCharCardName();

    // Populate character card dropdown dynamically
    if (cardFilterEl) {
        const prev = cardFilterEl.value || '__current__';
        const uniqueCards = Array.from(new Set(allItems.map(i => i.charCard || '未分组')));
        cardFilterEl.innerHTML = `<option value="__current__">当前角色卡（${escapeHtml(curCard)}）</option><option value="__all__">全部角色卡</option>` +
            uniqueCards.filter(c => c !== curCard).map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
        cardFilterEl.value = Array.from(cardFilterEl.options).some(o => o.value === prev) ? prev : '__current__';
    }

    const typeFilter = filterEl ? filterEl.value : 'all';
    const cardFilter = cardFilterEl ? cardFilterEl.value : '__current__';

    let items = allItems;
    if (cardFilter === '__current__') items = items.filter(i => (i.charCard || '未分组') === curCard);
    else if (cardFilter !== '__all__') items = items.filter(i => (i.charCard || '未分组') === cardFilter);
    if (typeFilter !== 'all') items = items.filter(i => i.type === typeFilter);

    const totalPages = Math.max(1, Math.ceil(items.length / GALLERY_PAGE_SIZE));
    galleryPage = Math.min(totalPages, Math.max(1, galleryPage));
    const pageItems = items.slice((galleryPage - 1) * GALLERY_PAGE_SIZE, galleryPage * GALLERY_PAGE_SIZE);

    const typeLabel = { scene: '插画', character: '立绘', outfit: '服装', sticker: '表情' };
    if (countEl) countEl.textContent = `共 ${items.length} 张作品（已选 ${selectedGalleryIds.size} 张）`;
    if (pageInfoEl) pageInfoEl.textContent = `${galleryPage} / ${totalPages}`;

    const saChk = document.getElementById('gi_gallery_select_all');
    if (saChk) saChk.checked = pageItems.length > 0 && pageItems.every(it => selectedGalleryIds.has(it.id));
    gridEl.innerHTML = '';
    if (pageItems.length === 0) {
        gridEl.innerHTML = '<div class="gal-hint" style="grid-column:1/-1;">当前筛选下暂无历史记录。</div>';
        return;
    }

    pageItems.forEach(item => {
        const card = document.createElement('div');
        card.className = 'gal-gallery-item';
        card.innerHTML = `
            <div class="gal-gallery-thumb-wrap">
                <img loading="lazy" decoding="async" src="${escapeHtml(sanitizeImageSrc(item.imageDataUrl))}" alt="${escapeHtml(item.title)}" />
                <input type="checkbox" class="gal-gallery-check" ${selectedGalleryIds.has(item.id) ? 'checked' : ''} />
                <span class="gal-gallery-badge">${typeLabel[item.type] || item.type}</span>
            </div>
            <div class="gal-gallery-info">
                <div class="gal-gallery-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
                <div class="gal-gallery-btns">
                    <button type="button" class="menu_button gi-g-info" title="查看完整提示词">词</button>
                    <button type="button" class="menu_button gi-g-regen" title="重新生成">重绘</button>
                    <button type="button" class="menu_button gi-g-save" title="保存 PNG">存</button>
                    <button type="button" class="menu_button gi-g-del" title="删除">删</button>
                </div>
            </div>
        `;
        card.querySelector('img').addEventListener('click', () => showPromptDetailPopup(item));
        card.querySelector('.gi-g-info').addEventListener('click', () => showPromptDetailPopup(item));
        card.querySelector('.gal-gallery-check').addEventListener('change', (e) => {
            if (e.target.checked) selectedGalleryIds.add(item.id);
            else selectedGalleryIds.delete(item.id);
            if (countEl) countEl.textContent = `共 ${items.length} 张作品（已选 ${selectedGalleryIds.size} 张）`;
        });
        card.querySelector('.gi-g-regen').addEventListener('click', () => regenerateGalleryItem(item));
        card.querySelector('.gi-g-save').addEventListener('click', () => {
            downloadDataUrl(`galillust_${item.type}_${item.id}.png`, item.imageDataUrl);
            notify('已保存 PNG', 'success');
        });
        card.querySelector('.gi-g-del').addEventListener('click', async () => {
            await deleteGalleryItem(item.id);
            selectedGalleryIds.delete(item.id);
            await renderGalleryList();
        });
        gridEl.appendChild(card);
    });
}

function renderArtistSelector() {
    const s = getSettings();
    const sel = document.getElementById('gi_artist_select');
    if (sel) {
        sel.innerHTML = '';
        Object.keys(s.artistPresets).forEach(name => {
            const opt = document.createElement('option');
            opt.value = name;
            opt.textContent = name;
            opt.selected = name === s.activeArtistName;
            sel.appendChild(opt);
        });
    }
    const sheetSel = document.getElementById('gi_sheet_artist_preset');
    if (sheetSel) {
        const prev = sheetSel.value || '__follow__';
        sheetSel.innerHTML = '<option value="__follow__">跟随当前全局画风</option><option value="__none__">无额外画风（纯白底默认）</option>';
        Object.keys(s.artistPresets).forEach(name => {
            const opt = document.createElement('option');
            opt.value = name;
            opt.textContent = `🎨 ${name}`;
            sheetSel.appendChild(opt);
        });
        if (Array.from(sheetSel.options).some(o => o.value === prev)) sheetSel.value = prev;
    }
    const portraitSel = document.getElementById('gi_portrait_artist_preset');
    if (portraitSel) {
        const savedChoice = s.portraitArtistPreset || '__none__';
        portraitSel.innerHTML = '<option value="__none__">不叠加预制画风（仅用下方专属规范词）</option><option value="__follow__">跟随当前全局画风</option>';
        Object.keys(s.artistPresets).forEach(name => {
            const opt = document.createElement('option');
            opt.value = name;
            opt.textContent = `🎨 ${name}`;
            portraitSel.appendChild(opt);
        });
        portraitSel.value = Array.from(portraitSel.options).some(o => o.value === savedChoice) ? savedChoice : '__none__';
    }
}

const microThumbCache = new Map();
const EMPTY_AVATAR_SVG = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="40" height="50" viewBox="0 0 40 50"><rect width="40" height="50" fill="%23d8ccb8" fill-opacity="0.25"/><circle cx="20" cy="18" r="7" fill="%23a97c3a" fill-opacity="0.45"/><path d="M8 42c2-8 22-8 24 0" fill="%23a97c3a" fill-opacity="0.35"/></svg>';
function applyMicroThumb(imgEl, fullSrc, maxSide = 96) {
    if (!imgEl) return;
    if (!fullSrc) { imgEl.src = EMPTY_AVATAR_SVG; return; }
    const clean = sanitizeImageSrc(fullSrc);
    if (!clean) return;
    if (!clean.startsWith('data:image/') || clean.length < 40000) {
        imgEl.src = clean;
        return;
    }
    const cacheKey = `${clean.length}_${clean.slice(0, 64)}_${clean.slice(-32)}`;
    if (microThumbCache.has(cacheKey)) {
        imgEl.src = microThumbCache.get(cacheKey);
        return;
    }
    const probe = new Image();
    probe.onload = () => {
        try {
            const scale = Math.min(1, maxSide / Math.max(probe.width || 1, probe.height || 1));
            const w = Math.max(24, Math.round(probe.width * scale));
            const h = Math.max(24, Math.round(probe.height * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(probe, 0, 0, w, h);
            const thumb = canvas.toDataURL('image/jpeg', 0.8);
            if (microThumbCache.size > 120) microThumbCache.clear();
            microThumbCache.set(cacheKey, thumb);
            imgEl.src = thumb;
        } catch (_) {
            imgEl.src = clean;
        }
    };
    probe.onerror = () => { imgEl.src = clean; };
    probe.src = clean;
}

let didAutoDedupeChars = false;
const collapsedFolders = new Set();
const selectedStickerPresetIds = new Set();

function renderStickerPresetChips() {
    const box = document.getElementById('gi_sticker_presets_box');
    const countEl = document.getElementById('gi_sticker_preset_count');
    if (!box) return;
    box.innerHTML = '';
    COMMON_STICKER_EXPRESSIONS.forEach((item) => {
        const active = selectedStickerPresetIds.has(item.id);
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `gi-sticker-chip${active ? ' is-selected' : ''}`;
        chip.title = item.tags;
        chip.textContent = `${item.emoji} ${item.label}`;
        chip.addEventListener('click', () => {
            if (selectedStickerPresetIds.has(item.id)) selectedStickerPresetIds.delete(item.id);
            else selectedStickerPresetIds.add(item.id);
            syncStickerEmotionFromPresets();
            renderStickerPresetChips();
        });
        box.appendChild(chip);
    });
    if (countEl) countEl.textContent = `已选 ${selectedStickerPresetIds.size}`;
}

function syncStickerEmotionFromPresets() {
    const input = document.getElementById('gi_sticker_emotion');
    if (!input) return;
    const tags = COMMON_STICKER_EXPRESSIONS
        .filter(item => selectedStickerPresetIds.has(item.id))
        .map(item => item.tags);
    input.value = tags.join(', ');
}

async function renderCharacterList() {
    if (!didAutoDedupeChars) {
        didAutoDedupeChars = true;
        try {
            const res = await dedupeCharactersByName();
            if (res.removedCount > 0) {
                console.log(`[GalIllust] Auto-merged ${res.mergedGroups} duplicate character names (${res.removedCount} duplicates removed).`);
            }
        } catch (err) {
            console.warn('[GalIllust] Auto-dedupe skipped:', err);
        }
    }

    const listEl = document.getElementById('gi_char_list');
    const stickerSel = document.getElementById('gi_sticker_char');
    const folderFilterEl = document.getElementById('gi_char_folder_filter');
    const editorFolderSel = document.getElementById('gi_char_card_select');
    const chars = await getAllCharacters();
    const curCard = getCurrentCharCardName();
    const folderNames = getAllCharFolderNames(chars);

    if (stickerSel) {
        const prevVal = stickerSel.value;
        stickerSel.innerHTML = '<option value="">-- 选择已保存的角色 --</option>';
        chars.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.id;
            const folderLabel = c.charCard && c.charCard !== '未分组' ? `[${c.charCard}] ` : '';
            opt.textContent = `${folderLabel}${c.name}${c.imageDataUrl ? ' (含人设图)' : ''}`;
            stickerSel.appendChild(opt);
        });
        if (prevVal && chars.some(c => c.id === prevVal)) stickerSel.value = prevVal;
    }

    if (editorFolderSel) {
        const curInputVal = document.getElementById('gi_char_card')?.value?.trim() || '';
        editorFolderSel.innerHTML = '<option value="">选择已有分组...</option>' +
            folderNames.map(fn => `<option value="${escapeHtml(fn)}">${escapeHtml(fn)}${fn === curCard ? ' ★' : ''}</option>`).join('');
        if (curInputVal && folderNames.includes(curInputVal)) editorFolderSel.value = curInputVal;
    }

    let activeFolder = 'all';
    if (folderFilterEl) {
        const prevFolder = folderFilterEl.value || 'all';
        folderFilterEl.innerHTML = `<option value="all">全部分组（共 ${chars.length} 位人设）</option>` +
            folderNames.map(fn => {
                const cnt = chars.filter(c => ((c.charCard || '未分组').trim() || '未分组') === fn).length;
                const tag = fn === curCard ? ' ★当前卡' : '';
                return `<option value="${escapeHtml(fn)}">📁 ${escapeHtml(fn)}${tag} (${cnt})</option>`;
            }).join('');
        if (prevFolder === 'all' || folderNames.includes(prevFolder)) {
            folderFilterEl.value = prevFolder;
            activeFolder = prevFolder;
        }
    }

    if (!listEl) return;
    if (folderNames.length === 0 && chars.length === 0) {
        listEl.innerHTML = '<div class="gal-hint">还没有保存任何角色人设，点击上方「➕ 新建分组」或保存第一个角色开始使用。</div>';
        return;
    }
    listEl.innerHTML = '';

    const visibleFolders = activeFolder === 'all' ? folderNames : folderNames.filter(fn => fn === activeFolder);
    visibleFolders.forEach((folderName) => {
        const groupChars = chars.filter(c => ((c.charCard || '未分组').trim() || '未分组') === folderName);
        const isCurrent = folderName === curCard && folderName !== '未分组';
        const isCollapsed = collapsedFolders.has(folderName);

        const cardFolder = document.createElement('div');
        cardFolder.className = `gi-card-folder${isCollapsed ? ' is-collapsed' : ''}`;
        cardFolder.innerHTML = `
            <div class="gi-card-folder-header">
                <div class="gi-card-folder-title">
                    <span class="gi-card-folder-chevron">▾</span>
                    <span>📁</span>
                    <span class="gi-card-folder-name" title="${escapeHtml(folderName)}">${escapeHtml(folderName)}</span>
                    ${isCurrent ? '<span class="gi-folder-badge is-cur">当前卡</span>' : ''}
                    <span class="gi-folder-badge">${groupChars.length} 人</span>
                </div>
                <div class="gi-card-folder-btns">
                    <button type="button" class="menu_button gi-f-add" title="在此分组下新增人设">➕ 添人设</button>
                    ${folderName !== '未分组' ? '<button type="button" class="menu_button gi-btn-danger gi-f-del" title="删除此分组">删分组</button>' : ''}
                </div>
            </div>
            <div class="gi-card-folder-body"></div>
        `;

        const headerEl = cardFolder.querySelector('.gi-card-folder-header');
        headerEl.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            if (collapsedFolders.has(folderName)) collapsedFolders.delete(folderName);
            else collapsedFolders.add(folderName);
            cardFolder.classList.toggle('is-collapsed', collapsedFolders.has(folderName));
        });

        cardFolder.querySelector('.gi-f-add').addEventListener('click', (e) => {
            e.stopPropagation();
            const cardInput = document.getElementById('gi_char_card');
            if (cardInput) cardInput.value = folderName;
            if (editorFolderSel) editorFolderSel.value = folderName;
            document.getElementById('gi_char_name')?.focus();
            document.querySelector('.gal-char-editor')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            notify(`已选中分组「${folderName}」，可在上方填写或生成人设并保存`, 'info');
        });

        cardFolder.querySelector('.gi-f-del')?.addEventListener('click', async (e) => {
            e.stopPropagation();
            const msg = groupChars.length > 0
                ? `确定删除分组「${folderName}」吗？

点击「确定」将删除此分组，并将里面的 ${groupChars.length} 位人设安全移至「未分组」（不会丢失立绘）。`
                : `确定删除空分组「${folderName}」吗？`;
            if (!window.confirm(msg)) return;
            const s = getSettings();
            s.charFolders = (s.charFolders || []).filter(f => f !== folderName);
            saveSettings();
            if (groupChars.length > 0) {
                await deleteFolderCharacters(folderName, { deleteChars: false });
            }
            if (folderFilterEl && folderFilterEl.value === folderName) folderFilterEl.value = 'all';
            await renderCharacterList();
            notify(`已删除分组「${folderName}」`, 'info');
        });

        const bodyEl = cardFolder.querySelector('.gi-card-folder-body');
        if (groupChars.length === 0) {
            bodyEl.innerHTML = '<div class="gal-hint" style="margin:0;font-size:0.78em;">此分组暂无人设，可点右上角「➕ 添人设」或从其他分组把角色移入这里。</div>';
        }

        groupChars.forEach((c) => {
            const isPinned = pinnedCharIds.includes(c.id);
            const refs = Array.isArray(c.refImages) && c.refImages.length ? c.refImages : (c.imageDataUrl ? [c.imageDataUrl] : []);
            const charFolder = document.createElement('div');
            charFolder.className = 'gi-char-folder is-collapsed';

            const moveOptions = folderNames
                .map(fn => `<option value="${escapeHtml(fn)}" ${fn === folderName ? 'selected' : ''}>📁 ${escapeHtml(fn)}${fn === curCard ? ' ★' : ''}</option>`)
                .join('');

            charFolder.innerHTML = `
                <div class="gi-char-row">
                    <img class="gi-char-folder-avatar" loading="lazy" decoding="async" alt="${escapeHtml(c.name)}" />
                    <div class="gal-char-meta">
                        <div class="gal-char-title">${escapeHtml(c.name)} ${isPinned ? '📌' : ''} ${c.outfitImageDataUrl ? '👗' : ''}</div>
                        <div class="gal-char-sub">${refs.length} 张参考图 · ${escapeHtml(c.refType || 'character&style')} · 强度 ${c.strength}</div>
                    </div>
                    <div class="gi-char-row-actions">
                        <button type="button" class="menu_button gi-c-edit" title="编辑人设">✏️</button>
                        <button type="button" class="menu_button gi-btn-danger gi-c-del" title="删除人设">🗑️</button>
                    </div>
                </div>
                <div class="gi-char-folder-body"></div>
            `;
            applyMicroThumb(charFolder.querySelector('.gi-char-folder-avatar'), refs[0] || '', 96);

            let bodyHydrated = false;
            const hydrateCharBody = () => {
                if (bodyHydrated) return;
                bodyHydrated = true;
                const charBodyEl = charFolder.querySelector('.gi-char-folder-body');
                charBodyEl.innerHTML = `
                    <div class="gal-char-sub" style="white-space:normal;">${escapeHtml(c.dnaTags || '无外貌 DNA 标签')}${c.outfitDnaTags ? `<br/>👗 ${escapeHtml(c.outfitDnaTags)}` : ''}</div>
                    <div class="gi-ref-grid gi-folder-refs">
                        ${refs.map((src, rIdx) => `
                            <div class="gi-ref-item ${rIdx === 0 ? 'is-primary' : ''}" data-ridx="${rIdx}">
                                <img loading="lazy" decoding="async" alt="${escapeHtml(c.name)}-${rIdx + 1}" />
                                <button type="button" class="gi-ref-del" title="删除这张">✕</button>
                                <button type="button" class="gi-ref-primary" title="${rIdx === 0 ? '主参考图' : '设为主图'}">${rIdx === 0 ? '★ 主图' : '设为主图'}</button>
                            </div>
                        `).join('')}
                        ${c.outfitImageDataUrl ? `
                            <div class="gi-ref-item" data-is-outfit="1">
                                <img loading="lazy" decoding="async" alt="默认服装" />
                                <div class="gi-ref-primary" style="cursor:default;">👗 绑定服装</div>
                            </div>
                        ` : ''}
                    </div>
                    <div class="gi-folder-actions">
                        <button type="button" class="menu_button gi-c-pin">${isPinned ? '取消固定' : '📌 固定'}</button>
                        <select class="text_pole gi-char-move-select" title="移动到其他分组">
                            ${moveOptions}
                            <option value="__new__">➕ 移至新分组...</option>
                        </select>
                        ${(curCard !== '未分组' && folderName !== curCard) ? `<button type="button" class="menu_button gi-c-move-cur">📌 归入当前卡</button>` : ''}
                    </div>
                `;
                charBodyEl.querySelectorAll('.gi-folder-refs .gi-ref-item').forEach((itemEl) => {
                    if (itemEl.dataset.isOutfit === '1') {
                        const oImg = itemEl.querySelector('img');
                        applyMicroThumb(oImg, c.outfitImageDataUrl, 180);
                        oImg?.addEventListener('click', () => {
                            openSafeImageViewer([{ url: c.outfitImageDataUrl, caption: `${c.name} · 默认绑定服装` }], 0);
                        });
                        return;
                    }
                    const rIdx = Number(itemEl.dataset.ridx);
                    const rImg = itemEl.querySelector('img');
                    applyMicroThumb(rImg, refs[rIdx], 180);
                    rImg?.addEventListener('click', () => {
                        openSafeImageViewer(refs.map((u, i) => ({ url: u, caption: `${c.name} · 人设图 #${i + 1}` })), rIdx);
                    });
                    itemEl.querySelector('.gi-ref-del')?.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        const nextRefs = refs.filter((_, i) => i !== rIdx);
                        await saveCharacter({ ...c, refImages: nextRefs, imageDataUrl: nextRefs[0] || '', _replaceRefs: true, _explicitFolder: true });
                        await renderCharacterList();
                        notify(`已从「${c.name}」删除 1 张参考图`, 'info');
                    });
                    itemEl.querySelector('.gi-ref-primary')?.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        if (rIdx <= 0 || rIdx >= refs.length) return;
                        const nextRefs = [...refs];
                        const [picked] = nextRefs.splice(rIdx, 1);
                        nextRefs.unshift(picked);
                        await saveCharacter({ ...c, refImages: nextRefs, imageDataUrl: nextRefs[0] || '', _replaceRefs: true, _explicitFolder: true });
                        await renderCharacterList();
                        notify(`已将「${c.name}」的第 ${rIdx + 1} 张图设为主参考图`, 'success');
                    });
                });
                charBodyEl.querySelector('.gi-c-pin').addEventListener('click', () => {
                    pinnedCharIds = isPinned ? pinnedCharIds.filter(id => id !== c.id) : [...pinnedCharIds, c.id];
                    renderCharacterList();
                });
                charBodyEl.querySelector('.gi-char-move-select').addEventListener('change', async (e) => {
                    let targetFolder = e.target.value;
                    if (targetFolder === '__new__') {
                        const created = await promptTextInput('请输入新分组名称：', curCard !== '未分组' ? curCard : '');
                        if (!created || !created.trim()) {
                            e.target.value = folderName;
                            return;
                        }
                        targetFolder = created.trim();
                        const s = getSettings();
                        if (!Array.isArray(s.charFolders)) s.charFolders = [];
                        if (!s.charFolders.includes(targetFolder)) { s.charFolders.push(targetFolder); saveSettings(); }
                    }
                    if (targetFolder === folderName) return;
                    await saveCharacter({ ...c, charCard: targetFolder, _replaceRefs: true, _explicitFolder: true });
                    await renderCharacterList();
                    notify(`已将「${c.name}」移至「${targetFolder}」`, 'success');
                });
                charBodyEl.querySelector('.gi-c-move-cur')?.addEventListener('click', async () => {
                    await saveCharacter({ ...c, charCard: curCard, _replaceRefs: true, _explicitFolder: true });
                    await renderCharacterList();
                    notify(`已将「${c.name}」归入当前角色卡「${curCard}」`, 'success');
                });
            };

            charFolder.querySelector('.gi-char-row').addEventListener('click', (e) => {
                if (e.target.closest('button')) return;
                const willExpand = charFolder.classList.contains('is-collapsed');
                if (willExpand) hydrateCharBody();
                charFolder.classList.toggle('is-collapsed');
            });

            charFolder.querySelector('.gi-c-edit').addEventListener('click', (e) => {
                e.stopPropagation();
                document.getElementById('gi_char_id').value = c.id;
                document.getElementById('gi_char_card').value = c.charCard || curCard;
                if (editorFolderSel && folderNames.includes(c.charCard || curCard)) editorFolderSel.value = c.charCard || curCard;
                document.getElementById('gi_char_name').value = c.name;
                document.getElementById('gi_char_aliases').value = (c.aliases || []).join(', ');
                document.getElementById('gi_char_dna').value = c.dnaTags || '';
                const oDnaEl = document.getElementById('gi_char_outfit_dna'); if (oDnaEl) oDnaEl.value = c.outfitDnaTags || '';
                document.getElementById('gi_char_reftype').value = c.refType || 'character&style';
                document.getElementById('gi_char_strength').value = c.strength;
                document.getElementById('gi_char_fidelity').value = c.fidelity;
                tempCharImages = [...refs];
                tempOutfitImage = c.outfitImageDataUrl || '';
                tempStickers = Array.isArray(c.stickers) ? [...c.stickers] : [];
                renderTempCharPreview();
                document.getElementById('gi_char_outfit_preview').innerHTML = tempOutfitImage ? `<img src="${escapeHtml(sanitizeImageSrc(tempOutfitImage))}" />` : '';
                document.querySelector('.gal-char-editor')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                notify(`已载入「${c.name}」到上方编辑区`, 'info');
            });

            charFolder.querySelector('.gi-c-del').addEventListener('click', async (e) => {
                e.stopPropagation();
                if (!window.confirm(`确定彻底删除人设「${c.name}」（含 ${refs.length} 张参考图）吗？`)) return;
                await deleteCharacter(c.id);
                pinnedCharIds = pinnedCharIds.filter(id => id !== c.id);
                await renderCharacterList();
                notify(`已删除人设「${c.name}」`, 'info');
            });

            bodyEl.appendChild(charFolder);
        });

        listEl.appendChild(cardFolder);
    });
}

async function renderWardrobeList() {
    const listEl = document.getElementById('gi_wardrobe_list');
    if (!listEl) return;
    const outfits = await getAllOutfits();
    if (outfits.length === 0) { listEl.innerHTML = '<div class="gal-hint">独立衣橱为空。</div>'; return; }
    listEl.innerHTML = '';
    outfits.forEach(o => {
        const isLocked = pinnedOutfitId === o.id;
        const card = document.createElement('div');
        card.className = 'gal-char-card';
        card.innerHTML = `
            <img class="gal-char-thumb" loading="lazy" decoding="async" src="${escapeHtml(sanitizeImageSrc(o.imageDataUrl))}" alt="${escapeHtml(o.name)}" />
            <div class="gal-char-meta">
                <div class="gal-char-title">👗 ${escapeHtml(o.name)} ${o.isDefault ? '⭐默认' : ''} ${isLocked ? '🔒' : ''}</div>
                <div class="gal-char-sub">归属: ${escapeHtml(o.boundCharName || '通用')} | 触发词: ${escapeHtml((o.keywords || []).join(', ') || '无')}</div>
            </div>
            <div style="display:flex;flex-direction:column;gap:4px;">
                <button type="button" class="menu_button gi-o-lock">${isLocked ? '解锁' : '锁定'}</button>
                <button type="button" class="menu_button gi-o-edit">编辑</button>
                <button type="button" class="menu_button gi-o-del">删除</button>
            </div>
        `;
        card.querySelector('.gi-o-lock').addEventListener('click', () => { pinnedOutfitId = isLocked ? '' : o.id; renderWardrobeList(); });
        card.querySelector('.gi-o-edit').addEventListener('click', () => {
            document.getElementById('gi_outfit_id').value = o.id;
            document.getElementById('gi_outfit_name').value = o.name;
            document.getElementById('gi_outfit_char').value = o.boundCharName || '';
            document.getElementById('gi_outfit_keywords').value = (o.keywords || []).join(', ');
            document.getElementById('gi_outfit_dna').value = o.dnaTags || '';
            document.getElementById('gi_outfit_default').checked = Boolean(o.isDefault);
            tempWardrobeImage = o.imageDataUrl || '';
            document.getElementById('gi_outfit_preview').innerHTML = tempWardrobeImage ? `<img src="${escapeHtml(sanitizeImageSrc(tempWardrobeImage))}" />` : '';
        });
        card.querySelector('.gi-o-del').addEventListener('click', async () => {
            await deleteOutfit(o.id);
            if (pinnedOutfitId === o.id) pinnedOutfitId = '';
            renderWardrobeList();
        });
        listEl.appendChild(card);
    });
}

function renderPresetSelector() {
    const s = getSettings();
    const sel = document.getElementById('gi_preset_select');
    if (!sel) return;
    sel.innerHTML = '';
    Object.keys(s.presetGroups).forEach(name => {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        opt.selected = name === s.activePresetName;
        sel.appendChild(opt);
    });
}

function renderPresetEntries() {
    const s = getSettings();
    const entries = getActiveEntries(s);
    const listEl = document.getElementById('gi_preset_entries_list');
    if (!listEl) return;
    listEl.innerHTML = '';
    entries.forEach((entry, idx) => {
        const div = document.createElement('div');
        div.className = 'gal-entry-item';
        div.innerHTML = `
            <div class="gal-entry-head">
                <input type="checkbox" class="gi-e-enabled" ${entry.enabled !== false ? 'checked' : ''} />
                <input type="text" class="text_pole gi-e-name" value="${escapeHtml(entry.name || '')}" style="flex:1;" />
                <select class="text_pole gi-e-role" style="width:90px;">
                    <option value="system" ${entry.role === 'system' ? 'selected' : ''}>system</option>
                    <option value="user" ${entry.role === 'user' ? 'selected' : ''}>user</option>
                    <option value="assistant" ${entry.role === 'assistant' ? 'selected' : ''}>assistant</option>
                </select>
                <button type="button" class="menu_button gi-e-del">删</button>
            </div>
            <textarea class="text_pole gi-e-content" rows="3">${escapeHtml(entry.content || '')}</textarea>
        `;
        div.querySelector('.gi-e-enabled').addEventListener('change', e => { entry.enabled = e.target.checked; saveSettings(); });
        div.querySelector('.gi-e-name').addEventListener('input', e => { entry.name = e.target.value; saveSettings(); });
        div.querySelector('.gi-e-role').addEventListener('change', e => { entry.role = e.target.value; saveSettings(); });
        div.querySelector('.gi-e-content').addEventListener('input', e => { entry.content = e.target.value; saveSettings(); });
        div.querySelector('.gi-e-del').addEventListener('click', () => { entries.splice(idx, 1); saveSettings(); renderPresetEntries(); });
        listEl.appendChild(div);
    });
}

/**
 * Draggable Floating Quick Ball with desktop/mobile position memory
 */
function initFloatingBall() {
    const existing = document.getElementById('gi_fab_wrap');
    if (existing) existing.remove();
    const s = getSettings();

    const wrap = document.createElement('div');
    wrap.id = 'gi_fab_wrap';
    wrap.className = 'gal-fab-wrap';
    wrap.style.display = s.fabEnabled ? 'block' : 'none';
    wrap.innerHTML = `
        <div id="gi_fab_menu" class="gal-fab-menu">
            <button type="button" id="gi_fab_gen">✨ 立即生成插画</button>
            <button type="button" id="gi_fab_scan">🕵️ 扫描新角色立绘</button>
            <button type="button" id="gi_fab_gallery">🖼️ 打开历史图库</button>
            <button type="button" id="gi_fab_cancel">⏹ 取消排队任务</button>
        </div>
        <button type="button" id="gi_fab_btn" class="gal-fab-btn" title="GalIllust 快捷入口（可拖动）">
            🎨<span id="gi_fab_badge" class="gal-fab-badge">0</span>
        </button>
    `;
    document.body.appendChild(wrap);

    const isMobile = window.innerWidth <= 768;
    const savedPos = isMobile ? s.fabPosMobile : s.fabPosDesktop;
    if (savedPos && Number.isFinite(savedPos.left) && Number.isFinite(savedPos.top)) {
        wrap.style.left = `${savedPos.left}px`;
        wrap.style.top = `${savedPos.top}px`;
        wrap.style.right = 'auto';
        wrap.style.bottom = 'auto';
    }

    const btn = wrap.querySelector('#gi_fab_btn');
    const menu = wrap.querySelector('#gi_fab_menu');
    let dragging = false;
    let moved = false;
    let startX = 0, startY = 0, origLeft = 0, origTop = 0;

    btn.addEventListener('pointerdown', (e) => {
        dragging = true;
        moved = false;
        const rect = wrap.getBoundingClientRect();
        startX = e.clientX;
        startY = e.clientY;
        origLeft = rect.left;
        origTop = rect.top;
        btn.setPointerCapture(e.pointerId);
    });
    btn.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
        if (!moved) return;
        const nx = Math.min(window.innerWidth - 54, Math.max(6, origLeft + dx));
        const ny = Math.min(window.innerHeight - 54, Math.max(6, origTop + dy));
        wrap.style.left = `${nx}px`;
        wrap.style.top = `${ny}px`;
        wrap.style.right = 'auto';
        wrap.style.bottom = 'auto';
    });
    btn.addEventListener('pointerup', () => {
        if (!dragging) return;
        dragging = false;
        if (moved) {
            const rect = wrap.getBoundingClientRect();
            const pos = { left: Math.round(rect.left), top: Math.round(rect.top) };
            if (window.innerWidth <= 768) s.fabPosMobile = pos;
            else s.fabPosDesktop = pos;
            saveSettings();
        } else {
            menu.classList.toggle('open');
        }
    });

    wrap.querySelector('#gi_fab_gen').addEventListener('click', () => { menu.classList.remove('open'); illustrateMessage(); });
    wrap.querySelector('#gi_fab_scan').addEventListener('click', () => { menu.classList.remove('open'); scanAndGenerateNewCharacters(); });
    wrap.querySelector('#gi_fab_gallery').addEventListener('click', () => {
        menu.classList.remove('open');
        document.querySelector('#gal_illust_settings .gal-tab-btn[data-tab="gallery"]')?.click();
        document.getElementById('gal_illust_settings')?.scrollIntoView({ behavior: 'smooth' });
    });
    wrap.querySelector('#gi_fab_cancel').addEventListener('click', () => {
        menu.classList.remove('open');
        taskQueue.cancelAll();
        notify('已取消全部排队与进行中的生图任务', 'info');
    });
}

function syncProviderVisibility(provider) {
    document.querySelectorAll('[data-provider-box]').forEach(el => {
        el.style.display = el.getAttribute('data-provider-box') === provider ? 'block' : 'none';
    });
}

function bindSettingsUI() {
    const s = getSettings();
    taskQueue.setConcurrency(s.maxConcurrency);

    document.querySelectorAll('#gal_illust_settings .gal-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.getAttribute('data-tab');
            document.querySelectorAll('#gal_illust_settings .gal-tab-btn').forEach(b => b.classList.toggle('active', b === btn));
            document.querySelectorAll('#gal_illust_settings .gal-tab-panel').forEach(p => p.classList.toggle('active', p.getAttribute('data-panel') === tab));
            if (tab === 'gallery') renderGalleryList();
        });
    });

    const bindVal = (id, key, isNum = false) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.value = s[key] ?? '';
        const handler = () => { s[key] = isNum ? Number(el.value) : el.value; saveSettings(); };
        el.addEventListener('input', handler);
        el.addEventListener('change', handler);
    };
    const bindCheck = (id, key) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.checked = Boolean(s[key]);
        el.addEventListener('change', () => { s[key] = el.checked; saveSettings(); });
    };

    bindCheck('gi_enabled', 'enabled');
    bindCheck('gi_fab_enabled', 'fabEnabled');
    bindCheck('gi_auto_gen', 'autoGenerate');
    bindCheck('gi_only_on_image_tag', 'onlyOnImageTag');
    bindCheck('gi_auto_inject_tag_prompt', 'autoInjectImagePrompt');
    bindCheck('gi_auto_new_char', 'autoNewCharPortrait');
    bindVal('gi_portrait_provider', 'portraitProvider');
    bindVal('gi_portrait_tpl', 'portraitTemplate');
    bindVal('gi_portrait_artist_preset', 'portraitArtistPreset');
    bindVal('gi_portrait_model', 'portraitModel');
    bindVal('gi_portrait_pos', 'portraitPositivePrompt');
    bindVal('gi_portrait_neg', 'portraitNegativePrompt');
    bindCheck('gi_preview_before_gen', 'previewBeforeGen');
    bindVal('gi_insert_mode', 'insertMode');
    bindVal('gi_director_mode', 'directorMode');
    bindCheck('gi_table_bridge', 'enableTableBridge');
    bindCheck('gi_oai_edits', 'openaiImgUseEdits');

    bindVal('gi_max_concurrency', 'maxConcurrency', true);
    bindVal('gi_auto_delay', 'autoDelaySec', true);
    bindVal('gi_gallery_auto_clean', 'galleryAutoCleanDays', true);
    bindVal('gi_provider', 'provider');
    bindVal('gi_nai_key', 'naiApiKey');
    bindVal('gi_nai_endpoint', 'naiEndpoint');
    bindVal('gi_nai_model', 'naiModel');
    bindVal('gi_nai_sampler', 'naiSampler');
    bindVal('gi_width', 'width', true);
    bindVal('gi_height', 'height', true);
    bindVal('gi_nai_steps', 'naiSteps', true);
    bindVal('gi_nai_scale', 'naiScale', true);
    bindVal('gi_gemini_key', 'geminiApiKey');
    bindVal('gi_gemini_model', 'geminiModel');
    bindVal('gi_gemini_url', 'geminiBaseUrl');
    bindVal('gi_flux_key', 'fluxApiKey');
    bindVal('gi_flux_endpoint', 'fluxEndpoint');
    bindVal('gi_flux_ratio', 'fluxAspectRatio');
    bindVal('gi_oai_url', 'openaiImgBaseUrl');
    bindVal('gi_oai_key', 'openaiImgApiKey');
    bindVal('gi_oai_model', 'openaiImgModel');
    bindVal('gi_oai_size', 'openaiImgSize');
    bindVal('gi_pos_prefix', 'positivePrefix');
    bindVal('gi_pos_suffix', 'positiveSuffix');
    bindVal('gi_neg_prompt', 'negativePrompt');
    bindVal('gi_context_turns', 'contextTurns', true);
    bindVal('gi_llm_mode', 'llmMode');
    bindVal('gi_custom_llm_url', 'customLlmUrl');
    bindVal('gi_custom_llm_key', 'customLlmKey');
    bindVal('gi_custom_llm_model', 'customLlmModel');
    bindVal('gi_outfit_ai_provider', 'outfitAiProvider');
    bindVal('gi_outfit_ai_url', 'outfitAiBaseUrl');
    bindVal('gi_outfit_ai_key', 'outfitAiApiKey');
    bindVal('gi_outfit_ai_model', 'outfitAiModel');

    document.getElementById('gi_max_concurrency')?.addEventListener('change', (e) => taskQueue.setConcurrency(e.target.value));
    document.getElementById('gi_queue_cancel_btn')?.addEventListener('click', () => { taskQueue.cancelAll(); notify('已取消全部排队任务', 'info'); });
    document.getElementById('gi_fab_enabled')?.addEventListener('change', (e) => {
        const w = document.getElementById('gi_fab_wrap');
        if (w) w.style.display = e.target.checked ? 'block' : 'none';
    });

    // Named Artist Preset Library
    const syncArtistFields = () => {
        const cur = s.artistPresets[s.activeArtistName];
        if (!cur) return;
        s.positivePrefix = cur.prefix || '';
        s.positiveSuffix = cur.suffix || '';
        s.negativePrompt = cur.negative || '';
        ['gi_pos_prefix', 'gi_pos_suffix', 'gi_neg_prompt'].forEach((id, i) => {
            const el = document.getElementById(id);
            if (el) el.value = [cur.prefix, cur.suffix, cur.negative][i] || '';
        });
        saveSettings();
    };
    document.getElementById('gi_artist_select')?.addEventListener('change', (e) => {
        s.activeArtistName = e.target.value;
        syncArtistFields();
    });
    ['gi_pos_prefix', 'gi_pos_suffix', 'gi_neg_prompt'].forEach((id, idx) => {
        document.getElementById(id)?.addEventListener('input', (e) => {
            const cur = s.artistPresets[s.activeArtistName];
            if (!cur) return;
            const field = ['prefix', 'suffix', 'negative'][idx];
            cur[field] = e.target.value;
            saveSettings();
        });
    });
    document.getElementById('gi_artist_new_btn')?.addEventListener('click', async () => {
        const name = await promptTextInput('请输入新画师串名称：', `画师串_${Object.keys(s.artistPresets).length + 1}`);
        if (!name || !name.trim()) return;
        s.artistPresets[name.trim()] = { prefix: s.positivePrefix, suffix: s.positiveSuffix, negative: s.negativePrompt };
        s.activeArtistName = name.trim();
        saveSettings();
        renderArtistSelector();
    });
    document.getElementById('gi_artist_del_btn')?.addEventListener('click', () => {
        const keys = Object.keys(s.artistPresets);
        if (keys.length <= 1) { notify('至少保留一个画师串预设', 'warning'); return; }
        delete s.artistPresets[s.activeArtistName];
        s.activeArtistName = Object.keys(s.artistPresets)[0];
        renderArtistSelector();
        syncArtistFields();
    });

    document.getElementById('gi_nai_use_proxy_btn')?.addEventListener('click', () => {
        if (IS_TAURITAVERN || IS_IOS) {
            notify('检测到 TauriTavern / iOS 环境：不支持桌面 Node.js 服务端代理，请保持 NovelAI 官方直连地址或填自定义反代地址。', 'warning');
            return;
        }
        const proxyUrl = '/api/plugins/gal-illust-proxy/novelai';
        s.naiEndpoint = proxyUrl;
        const el = document.getElementById('gi_nai_endpoint');
        if (el) el.value = proxyUrl;
        saveSettings();
        notify('已切换为本地酒馆代理地址', 'info');
    });

    syncProviderVisibility(s.provider);
    document.getElementById('gi_provider')?.addEventListener('change', e => syncProviderVisibility(e.target.value));

    const toggleCustomLlm = () => {
        const box = document.getElementById('gi_custom_llm_box');
        if (box) box.style.display = s.llmMode === 'custom' ? 'block' : 'none';
    };
    toggleCustomLlm();
    document.getElementById('gi_llm_mode')?.addEventListener('change', toggleCustomLlm);

    document.getElementById('gi_scan_new_chars_btn')?.addEventListener('click', () => scanAndGenerateNewCharacters());

    // Gallery controls
    document.getElementById('gi_gallery_filter')?.addEventListener('change', () => { galleryPage = 1; selectedGalleryIds.clear(); renderGalleryList(); });
    document.getElementById('gi_gallery_card_filter')?.addEventListener('change', () => { galleryPage = 1; selectedGalleryIds.clear(); renderGalleryList(); });
    document.getElementById('gi_gallery_prev_btn')?.addEventListener('click', () => { if (galleryPage > 1) { galleryPage--; renderGalleryList(); } });
    document.getElementById('gi_gallery_next_btn')?.addEventListener('click', () => { galleryPage++; renderGalleryList(); });
    document.getElementById('gi_gallery_auto_clean')?.addEventListener('change', async (e) => {
        const cleaned = await cleanupExpiredGalleryItems(Number(e.target.value));
        if (cleaned > 0) { notify(`已自动清理 ${cleaned} 张过期历史图`, 'info'); renderGalleryList(); }
    });

    document.getElementById('gi_gallery_select_all')?.addEventListener('change', async (e) => {
        document.querySelectorAll('#gi_gallery_grid .gal-gallery-check').forEach(chk => {
            if (chk.checked !== e.target.checked) chk.click();
        });
    });
    document.getElementById('gi_gallery_batch_save_btn')?.addEventListener('click', async () => {
        if (selectedGalleryIds.size === 0) { notify('请先勾选要保存的作品', 'warning'); return; }
        const chosen = (await getAllGalleryItems()).filter(i => selectedGalleryIds.has(i.id));
        if (IS_IOS && chosen.length > 1) { notify('iOS 限制连续多文件下载，已为你打开第一张并可在灯箱内左右翻页长按存相册', 'info'); openSafeImageViewer(chosen, 0); return; }
        chosen.forEach((item, idx) => setTimeout(() => downloadDataUrl(`galillust_${item.type}_${idx + 1}_${item.id}.png`, item.imageDataUrl, { allowShare: chosen.length === 1 }), idx * 200));
        notify(`正在批量保存 ${chosen.length} 张图片...`, 'success');
    });
    document.getElementById('gi_gallery_batch_del_btn')?.addEventListener('click', async () => {
        if (selectedGalleryIds.size === 0) { notify('请先勾选要删除的作品', 'warning'); return; }
        const count = await batchDeleteGalleryItems(Array.from(selectedGalleryIds));
        selectedGalleryIds.clear();
        const sa = document.getElementById('gi_gallery_select_all');
        if (sa) sa.checked = false;
        await renderGalleryList();
        notify(`已批量删除 ${count} 张历史作品`, 'info');
    });

    // Scoped Safe Export & Import
    document.getElementById('gi_scoped_export_btn')?.addEventListener('click', () => {
        const scope = document.getElementById('gi_export_scope')?.value || 'all';
        const sanitize = Boolean(document.getElementById('gi_export_sanitize')?.checked);
        let payload = { type: 'galillust_config', version: '1.5.0', scope };
        if (scope === 'artists') {
            payload.artistPresets = structuredClone(s.artistPresets);
        } else if (scope === 'presets') {
            payload.presetGroups = structuredClone(s.presetGroups);
        } else {
            const copy = structuredClone(s);
            if (sanitize) {
                ['naiApiKey', 'geminiApiKey', 'fluxApiKey', 'openaiImgApiKey', 'customLlmKey'].forEach(k => { copy[k] = ''; });
            }
            payload.settings = copy;
        }
        downloadJsonFile(`galillust_${scope}_${Date.now()}.json`, payload);
        notify(`已导出 ${scope} 配置${sanitize ? '（已脱敏去除 API Key）' : ''}`, 'success');
    });

    document.getElementById('gi_scoped_import_btn')?.addEventListener('click', () => document.getElementById('gi_scoped_import_file')?.click());
    document.getElementById('gi_scoped_import_file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const parsed = JSON.parse(await file.text());
            if (parsed?.artistPresets) {
                Object.assign(s.artistPresets, safeCopyPlainObject(parsed.artistPresets));
                renderArtistSelector();
                notify('已导入画师串库', 'success');
            } else if (parsed?.presetGroups) {
                Object.assign(s.presetGroups, safeCopyPlainObject(parsed.presetGroups));
                renderPresetSelector();
                renderPresetEntries();
                notify('已导入提示词预设组', 'success');
            } else if (parsed?.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings)) {
                const imp = safeCopyPlainObject(parsed.settings);
                const allowedKeys = new Set(Object.keys(DEFAULT_SETTINGS));
                const secretKeys = new Set(['naiApiKey', 'geminiApiKey', 'fluxApiKey', 'openaiImgApiKey', 'customLlmKey', 'outfitAiApiKey']);
                for (const [k, v] of Object.entries(imp)) {
                    if (!allowedKeys.has(k) || DANGEROUS_KEYS.has(k)) continue;
                    if (secretKeys.has(k) && !v && s[k]) continue;
                    s[k] = v;
                }
                renderArtistSelector();
                renderPresetSelector();
                renderPresetEntries();
                notify('已校验并导入全部配置（保留本地 API Key）', 'success');
            } else if (parsed && typeof parsed === 'object') {
                // Direct 智绘姬 contexts.json compatibility
                let imported = 0;
                for (const [gn, gv] of Object.entries(parsed)) {
                    if (gv && Array.isArray(gv.entries)) {
                        s.presetGroups[gn] = { entries: gv.entries };
                        s.activePresetName = gn;
                        imported++;
                    }
                }
                if (imported === 0) throw new Error('无法识别的 JSON 配置结构');
                renderPresetSelector();
                renderPresetEntries();
                notify(`已兼容导入 ${imported} 个预设组`, 'success');
            }
            saveSettings();
        } catch (err) {
            notify(`导入校验失败: ${err.message}`, 'error');
        } finally { e.target.value = ''; }
    });

    // Character, Wardrobe, Studio, and Preset buttons
    document.getElementById('gi_pull_table_char_btn')?.addEventListener('click', () => {
        const name = document.getElementById('gi_char_name').value.trim();
        const state = extractGalSceneState(getCtx(), { enabled: true });
        if (!state.found) { notify('当前对话未检测到 GaL 记忆表格', 'warning'); return; }
        const matched = state.allCharacters.find(c => name && (c.name.includes(name) || name.includes(c.name))) || state.presentCharacters[0] || state.allCharacters[0];
        if (!matched) { notify('表格中暂未找到角色', 'warning'); return; }
        document.getElementById('gi_char_name').value = matched.name;
        document.getElementById('gi_char_dna').value = [matched.gender, matched.appearance, matched.outfit].filter(Boolean).join(', ');
        notify(`已导入「${matched.name}」外貌与穿搭`, 'success');
    });

    document.getElementById('gi_gen_sheet_btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        if (btn.disabled) return;
        const name = document.getElementById('gi_char_name').value.trim() || '新角色';
        const dna = document.getElementById('gi_char_dna').value.trim();
        const outfitDna = (document.getElementById('gi_char_outfit_dna')?.value || '').trim();
        const combinedSheetDna = [dna, outfitDna].filter(Boolean).join(', ');
        const tpl = document.getElementById('gi_sheet_tpl').value;
        const presetChoice = document.getElementById('gi_sheet_artist_preset')?.value || '__follow__';
        if (!dna) { notify('请先填写外貌 DNA 描述', 'warning'); return; }

        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ 加载中，正在生成人设图...';
        const previewBox = document.getElementById('gi_char_preview');
        const loadingTip = document.createElement('div');
        loadingTip.className = 'gal-hint gi-inline-loading';
        loadingTip.style.margin = '6px 0 0';
        loadingTip.textContent = `⏳ 加载中：正在为「${name}」生成人设图，请稍候...`;
        if (previewBox) previewBox.prepend(loadingTip);
        notify(`⏳ 已开始生成「${name}」人设图，加载中...`, 'info');

        try {
            const baseSettings = getSettings();
            let sheetSettings = baseSettings;
            if (presetChoice === '__none__') {
                sheetSettings = { ...baseSettings, positivePrefix: '', positiveSuffix: '', _portraitIsolated: true };
            } else if (presetChoice !== '__follow__' && baseSettings.artistPresets?.[presetChoice]) {
                const chosen = baseSettings.artistPresets[presetChoice];
                sheetSettings = {
                    ...baseSettings,
                    positivePrefix: chosen.prefix || '',
                    positiveSuffix: '',
                    negativePrompt: chosen.negative || baseSettings.negativePrompt,
                    _portraitIsolated: true,
                };
            }
            const primaryRef = tempCharImages[0] || '';
            const res = await taskQueue.enqueue(`人设图:${name}`, (signal) =>
                generateCharacterSheet({ settings: sheetSettings, charName: name, dnaTags: combinedSheetDna, templateKey: tpl, existingCharRef: (primaryRef || tempOutfitImage) ? { name, imageDataUrl: primaryRef, outfitImageDataUrl: tempOutfitImage || '', refType: 'character&style', strength: 0.9, fidelity: 0.85 } : null, signal })
            );
            tempCharImages.push(res.imageDataUrl);
            renderTempCharPreview();
            await addGalleryItem({ type: 'character', title: `人设图：${name}`, charCard: getCurrentCharCardName(), imageDataUrl: res.imageDataUrl, provider: getSettings().provider, prompt: res.usedPrompt, matchedChars: [name], regenPayload: { kind: 'character_sheet', charId: document.getElementById('gi_char_id').value || '', charName: name, dnaTags: dna, templateKey: tpl } });
            await renderGalleryList();
            notify(`「${name}」人设图已生成！`, 'success');
        } catch (err) {
            notify(err.message || '生成人设图失败', 'error');
        } finally {
            loadingTip.remove();
            btn.disabled = false;
            btn.textContent = origText;
        }
    });

    document.getElementById('gi_gen_outfit_btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        if (btn.disabled) return;
        const name = document.getElementById('gi_outfit_name').value.trim() || '新服装';
        const dna = document.getElementById('gi_outfit_dna').value.trim();
        const tpl = document.getElementById('gi_outfit_tpl').value;
        if (!dna) { notify('请先填写服装英文 DNA 标签', 'warning'); return; }
        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ 加载中...';
        notify(`⏳ 已开始生成纯服装「${name}」，加载中...`, 'info');
        try {
            const res = await taskQueue.enqueue(`纯服装:${name}`, (signal) =>
                generateStandaloneOutfit({ settings: getSettings(), outfitName: name, outfitDnaTags: dna, templateKey: tpl, signal })
            );
            tempWardrobeImage = res.imageDataUrl;
            document.getElementById('gi_outfit_preview').innerHTML = `<img src="${escapeHtml(sanitizeImageSrc(tempWardrobeImage))}" />`;
            await addGalleryItem({ type: 'outfit', title: `独立服装：${name}`, charCard: getCurrentCharCardName(), imageDataUrl: res.imageDataUrl, provider: getSettings().provider, prompt: res.usedPrompt, regenPayload: { kind: 'outfit', outfitName: name, outfitDnaTags: dna, templateKey: tpl } });
            await renderGalleryList();
            notify(`纯服装图「${name}」已生成！`, 'success');
        } catch (err) { notify(err.message || '生成纯服装图失败', 'error'); }
        finally { btn.disabled = false; btn.textContent = origText; }
    });

    document.getElementById('gi_gen_sticker_btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        if (btn.disabled) return;
        const charId = document.getElementById('gi_sticker_char').value;
        const tpl = document.getElementById('gi_sticker_tpl').value;
        const customEmotion = document.getElementById('gi_sticker_emotion').value.trim();
        const charObj = (await getAllCharacters()).find(c => c.id === charId);
        if (!charObj) { notify('请先保存至少一个角色人设', 'warning'); return; }
        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ 加载中，正在生成表情包...';
        notify(`⏳ 已开始为「${charObj.name}」生成表情包，加载中...`, 'info');
        try {
            const res = await taskQueue.enqueue(`表情包:${charObj.name}`, (signal) =>
                generateCharacterStickers({ settings: getSettings(), charObj, templateKey: tpl, customEmotion, signal })
            );
            lastGeneratedSticker = { charId: charObj.id, charName: charObj.name, imageDataUrl: res.imageDataUrl, cols: res.cols, rows: res.rows };
            document.getElementById('gi_sticker_result_box').innerHTML = `<img src="${escapeHtml(sanitizeImageSrc(res.imageDataUrl))}" alt="${escapeHtml(res.label)}" />`;
            const sliceBtn = document.getElementById('gi_slice_sticker_btn');
            if (sliceBtn) sliceBtn.style.display = 'inline-block';
            await addGalleryItem({ type: 'sticker', title: `表情包：${charObj.name}`, charCard: getCurrentCharCardName(), imageDataUrl: res.imageDataUrl, provider: getSettings().provider, prompt: res.usedPrompt, matchedChars: [charObj.name], regenPayload: { kind: 'sticker', charId: charObj.id, charName: charObj.name, dnaTags: charObj.dnaTags, templateKey: tpl, customEmotion } });
            await renderGalleryList();
            notify(`「${charObj.name}」表情包已生成！`, 'success');
        } catch (err) { notify(err.message || '生成表情包失败', 'error'); }
        finally { btn.disabled = false; btn.textContent = origText; }
    });

    document.getElementById('gi_slice_sticker_btn')?.addEventListener('click', async () => {
        if (!lastGeneratedSticker) return;
        try {
        const { charId, charName, imageDataUrl, cols, rows } = lastGeneratedSticker;
        const slices = await sliceGridImage(imageDataUrl, cols, rows);
        const chars = await getAllCharacters();
        const target = chars.find(c => c.id === charId);
        if (target) { target.stickers = [...(target.stickers || []), ...slices]; await saveCharacter(target); await renderCharacterList(); }
        const box = document.getElementById('gi_sticker_result_box');
        const grid = document.createElement('div');
        grid.className = 'gal-sticker-grid';
        slices.forEach((url, idx) => {
            const cell = document.createElement('div');
            cell.className = 'gal-sticker-cell';
            cell.innerHTML = `<img src="${url}" /><button type="button" class="menu_button" style="font-size:0.75em;padding:2px 6px;">下载 #${idx + 1}</button>`;
            cell.querySelector('button').addEventListener('click', () => downloadDataUrl(`${charName}_sticker_${idx + 1}.png`, url));
            grid.appendChild(cell);
        });
        box.innerHTML = '';
        box.appendChild(grid);
        notify(`已切分并保存 ${slices.length} 张单张表情包！`, 'success');
        } catch (err) {
            console.error('[GalIllust] Slice sticker error:', err);
            notify(err.message || '切分表情包失败', 'error');
        }
    });

    // Uploads & CRUD
    document.getElementById('gi_char_file')?.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;
        for (const f of files) {
            const url = await readImageFileAsDataUrl(f);
            if (url) tempCharImages.push(url);
        }
        renderTempCharPreview();
        e.target.value = '';
    });
    document.getElementById('gi_char_outfit_file')?.addEventListener('change', async (e) => { const f = e.target.files?.[0]; if (!f) return; tempOutfitImage = await readImageFileAsDataUrl(f); document.getElementById('gi_char_outfit_preview').innerHTML = `<img src="${escapeHtml(sanitizeImageSrc(tempOutfitImage))}" />`; });
    document.getElementById('gi_outfit_file')?.addEventListener('change', async (e) => { const f = e.target.files?.[0]; if (!f) return; tempWardrobeImage = await readImageFileAsDataUrl(f); document.getElementById('gi_outfit_preview').innerHTML = `<img src="${escapeHtml(sanitizeImageSrc(tempWardrobeImage))}" />`; });

    document.getElementById('gi_char_save_btn')?.addEventListener('click', async () => {
        const name = document.getElementById('gi_char_name').value.trim();
        if (!name) { notify('请填写角色名', 'warning'); return; }
        const cardFolderVal = (document.getElementById('gi_char_card')?.value || '').trim() || getCurrentCharCardName();
        const editingId = document.getElementById('gi_char_id').value || undefined;
        await saveCharacter({
            id: editingId,
            charCard: cardFolderVal,
            name,
            aliases: document.getElementById('gi_char_aliases').value,
            dnaTags: document.getElementById('gi_char_dna').value,
            outfitDnaTags: document.getElementById('gi_char_outfit_dna')?.value || '',
            refType: document.getElementById('gi_char_reftype').value,
            strength: Number(document.getElementById('gi_char_strength').value),
            fidelity: Number(document.getElementById('gi_char_fidelity').value),
            refImages: [...tempCharImages],
            imageDataUrl: tempCharImages[0] || '',
            outfitImageDataUrl: tempOutfitImage,
            stickers: tempStickers,
            _replaceRefs: Boolean(editingId),
            _explicitFolder: true,
        });
        if (cardFolderVal && cardFolderVal !== '未分组') {
            if (!Array.isArray(s.charFolders)) s.charFolders = [];
            if (!s.charFolders.includes(cardFolderVal)) { s.charFolders.push(cardFolderVal); saveSettings(); }
        }
        await renderCharacterList();
        notify(`角色「${name}」已保存至「${cardFolderVal}」`, 'success');
    });
    document.getElementById('gi_char_use_cur_card_btn')?.addEventListener('click', () => {
        const cur = getCurrentCharCardName();
        const el = document.getElementById('gi_char_card');
        if (el) el.value = cur;
        const sel = document.getElementById('gi_char_card_select');
        if (sel && Array.from(sel.options).some(o => o.value === cur)) sel.value = cur;
    });
    document.getElementById('gi_char_card_select')?.addEventListener('change', (e) => {
        const val = e.target.value;
        if (val) {
            const el = document.getElementById('gi_char_card');
            if (el) el.value = val;
        }
    });
    document.getElementById('gi_char_new_folder_btn')?.addEventListener('click', async () => {
        const name = await promptTextInput('请输入新分组名称（例如角色卡名或「通用」）：', '');
        if (!name || !name.trim()) return;
        const clean = name.trim();
        if (!Array.isArray(s.charFolders)) s.charFolders = [];
        if (!s.charFolders.includes(clean)) { s.charFolders.push(clean); saveSettings(); }
        collapsedFolders.delete(clean);
        await renderCharacterList();
        notify(`已新建分组「${clean}」`, 'success');
    });
    document.getElementById('gi_char_bind_cur_card_btn')?.addEventListener('click', async () => {
        const cur = getCurrentCharCardName();
        if (!cur || cur === '未分组') { notify('当前未打开具体角色卡，请先进入某个角色聊天', 'warning'); return; }
        if (!Array.isArray(s.charFolders)) s.charFolders = [];
        if (!s.charFolders.includes(cur)) { s.charFolders.push(cur); saveSettings(); }
        collapsedFolders.delete(cur);
        const filterEl = document.getElementById('gi_char_folder_filter');
        if (filterEl) filterEl.value = 'all';
        await renderCharacterList();
        notify(`已绑定并置顶当前角色卡分组「${cur}」`, 'success');
    });
    document.getElementById('gi_char_dedupe_btn')?.addEventListener('click', async () => {
        const res = await dedupeCharactersByName();
        await renderCharacterList();
        if (res.removedCount > 0) notify(`已合并 ${res.mergedGroups} 组同名角色（清理 ${res.removedCount} 个重复条目，所有参考图已保留）`, 'success');
        else notify('当前没有同名重复人设', 'info');
    });
    document.getElementById('gi_char_folder_filter')?.addEventListener('change', () => renderCharacterList());

    // 20 Universal Sticker Expression Preset Controls
    const pickRandomStickerPresets = (count) => {
        selectedStickerPresetIds.clear();
        const pool = [...COMMON_STICKER_EXPRESSIONS].sort(() => Math.random() - 0.5);
        pool.slice(0, count).forEach(it => selectedStickerPresetIds.add(it.id));
        syncStickerEmotionFromPresets();
        renderStickerPresetChips();
    };
    document.getElementById('gi_sticker_rand9_btn')?.addEventListener('click', () => pickRandomStickerPresets(9));
    document.getElementById('gi_sticker_rand4_btn')?.addEventListener('click', () => pickRandomStickerPresets(4));
    document.getElementById('gi_sticker_clear_btn')?.addEventListener('click', () => {
        selectedStickerPresetIds.clear();
        syncStickerEmotionFromPresets();
        renderStickerPresetChips();
    });
    document.getElementById('gi_char_reset_btn')?.addEventListener('click', () => { ['gi_char_id', 'gi_char_card', 'gi_char_name', 'gi_char_aliases', 'gi_char_dna', 'gi_char_outfit_dna', 'gi_char_file', 'gi_char_outfit_file'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; }); tempCharImages = []; tempOutfitImage = ''; renderTempCharPreview(); document.getElementById('gi_char_outfit_preview').innerHTML = ''; });

    // AI Vision parse character reference image -> NovelAI appearance DNA tags
    document.getElementById('gi_parse_char_dna_btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        if (btn.disabled) return;
        const imgSrc = tempCharImages[0] || '';
        if (!imgSrc) { notify('请先在下方「人设参考图」上传或生成一张角色图片再解析', 'warning'); return; }
        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ 解析中...';
        notify('⏳ 正在用 AI 识图解析外貌特征并生成 NovelAI 英文标签...', 'info');
        try {
            const tags = await parseAppearanceImageToTags({ settings: getSettings(), imageDataUrl: imgSrc });
            const el = document.getElementById('gi_char_dna');
            if (el) el.value = tags;
            notify('✅ 已解析外貌图并一键填入 NovelAI 英文外貌 DNA！', 'success');
        } catch (err) {
            notify(err.message || 'AI 解析外貌图失败', 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = origText;
        }
    });

    // AI Vision parse outfit image -> outfit DNA tags (Character Editor)
    document.getElementById('gi_parse_char_outfit_btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        if (btn.disabled) return;
        const imgSrc = tempOutfitImage || tempCharImages[0] || '';
        if (!imgSrc) { notify('请先上传或生成「默认绑定服装图」（或先有人设参考图）再解析', 'warning'); return; }
        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ 解析中...';
        notify('⏳ 正在用 AI 解析服装图片并提取英文标签...', 'info');
        try {
            const tags = await parseOutfitImageToTags({ settings: getSettings(), imageDataUrl: imgSrc });
            const el = document.getElementById('gi_char_outfit_dna');
            if (el) el.value = tags;
            notify('✅ 已解析服装图并一键导入服装 DNA 标签！', 'success');
        } catch (err) {
            notify(err.message || 'AI 解析服装图失败', 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = origText;
        }
    });

    // Pull matching outfit (image + DNA tags) from Independent Wardrobe into Character Editor
    document.getElementById('gi_pull_wardrobe_outfit_btn')?.addEventListener('click', async () => {
        const outfits = await getAllOutfits();
        if (!outfits.length) { notify('独立衣橱为空，请先在「衣橱」页生成或保存服装', 'warning'); return; }
        const charName = (document.getElementById('gi_char_name')?.value || '').trim();
        let picked = outfits.find(o => charName && o.boundCharName && (o.boundCharName.includes(charName) || charName.includes(o.boundCharName)));
        if (!picked && outfits.length === 1) picked = outfits[0];
        if (!picked) {
            const names = outfits.map((o, i) => `${i + 1}. ${o.name}${o.boundCharName ? ` (${o.boundCharName})` : ''}`).join('\n');
            const ans = await promptTextInput(`请选择要导入的衣橱服装编号：\n${names}`, '1');
            const idx = Number(ans) - 1;
            if (!Number.isInteger(idx) || idx < 0 || idx >= outfits.length) return;
            picked = outfits[idx];
        }
        const oDnaEl = document.getElementById('gi_char_outfit_dna');
        if (oDnaEl && picked.dnaTags) oDnaEl.value = picked.dnaTags;
        if (picked.imageDataUrl) {
            tempOutfitImage = picked.imageDataUrl;
            const prevEl = document.getElementById('gi_char_outfit_preview');
            if (prevEl) prevEl.innerHTML = `<img src="${escapeHtml(sanitizeImageSrc(tempOutfitImage))}" />`;
        }
        notify(`已从衣橱导入服装「${picked.name}」的参考图与服装 DNA 标签`, 'success');
    });

    // AI Vision parse outfit image -> outfit DNA tags (Independent Wardrobe Tab)
    document.getElementById('gi_parse_wardrobe_outfit_btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        if (btn.disabled) return;
        if (!tempWardrobeImage) { notify('请先在上方生成或上传一张纯服装参考图', 'warning'); return; }
        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ 解析中...';
        notify('⏳ 正在用 AI 解析衣服图片提取英文标签...', 'info');
        try {
            const tags = await parseOutfitImageToTags({ settings: getSettings(), imageDataUrl: tempWardrobeImage });
            const el = document.getElementById('gi_outfit_dna');
            if (el) el.value = tags;
            notify('✅ 已自动解析并填入服装英文 DNA 标签！', 'success');
        } catch (err) {
            notify(err.message || 'AI 解析衣服图失败', 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = origText;
        }
    });

    // Sync artist presets into auto-portrait dropdown
    document.getElementById('gi_portrait_sync_presets_btn')?.addEventListener('click', () => {
        renderArtistSelector();
        const cnt = Object.keys(getSettings().artistPresets || {}).length;
        notify(`已同步 ${cnt} 组预制画风到立绘画风下拉框`, 'success');
    });

    document.getElementById('gi_char_export_btn')?.addEventListener('click', async () => downloadJsonFile(`galillust_chars_${Date.now()}.json`, { characters: await getAllCharacters() }));
    document.getElementById('gi_char_import_btn')?.addEventListener('click', () => document.getElementById('gi_char_import_file')?.click());
    document.getElementById('gi_char_import_file')?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
            const p = JSON.parse(await f.text());
            const list = Array.isArray(p) ? p : (Array.isArray(p?.characters) ? p.characters : []);
            let count = 0;
            for (const c of list) {
                if (c && typeof c === 'object' && c.name) {
                    await saveCharacter({ ...safeCopyPlainObject(c), refImages: Array.isArray(c.refImages) ? c.refImages.map(sanitizeImageSrc).filter(Boolean) : undefined, imageDataUrl: sanitizeImageSrc(c.imageDataUrl), outfitImageDataUrl: sanitizeImageSrc(c.outfitImageDataUrl) });
                    count++;
                }
            }
            await renderCharacterList();
            notify(`安全导入 ${count} 个角色人设`, 'success');
        } catch (err) {
            notify(`角色库导入失败: ${err.message}`, 'error');
        } finally { e.target.value = ''; }
    });

    document.getElementById('gi_outfit_save_btn')?.addEventListener('click', async () => {
        const name = document.getElementById('gi_outfit_name').value.trim();
        if (!name) { notify('请填写服装名称', 'warning'); return; }
        await saveOutfit({ id: document.getElementById('gi_outfit_id').value || undefined, name, boundCharName: document.getElementById('gi_outfit_char').value, keywords: document.getElementById('gi_outfit_keywords').value, dnaTags: document.getElementById('gi_outfit_dna').value, isDefault: document.getElementById('gi_outfit_default').checked, imageDataUrl: tempWardrobeImage });
        await renderWardrobeList();
        notify(`服装「${name}」已保存`, 'success');
    });
    document.getElementById('gi_outfit_reset_btn')?.addEventListener('click', () => { ['gi_outfit_id', 'gi_outfit_name', 'gi_outfit_char', 'gi_outfit_keywords', 'gi_outfit_dna', 'gi_outfit_file'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; }); tempWardrobeImage = ''; document.getElementById('gi_outfit_preview').innerHTML = ''; });
    document.getElementById('gi_outfit_export_btn')?.addEventListener('click', async () => downloadJsonFile(`galillust_wardrobe_${Date.now()}.json`, { outfits: await getAllOutfits() }));
    document.getElementById('gi_outfit_import_btn')?.addEventListener('click', () => document.getElementById('gi_outfit_import_file')?.click());
    document.getElementById('gi_outfit_import_file')?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
            const p = JSON.parse(await f.text());
            const list = Array.isArray(p) ? p : (Array.isArray(p?.outfits) ? p.outfits : []);
            let count = 0;
            for (const o of list) {
                if (o && typeof o === 'object' && o.name) {
                    await saveOutfit({ ...safeCopyPlainObject(o), imageDataUrl: sanitizeImageSrc(o.imageDataUrl) });
                    count++;
                }
            }
            await renderWardrobeList();
            notify(`安全导入 ${count} 套独立服装`, 'success');
        } catch (err) {
            notify(`衣橱导入失败: ${err.message}`, 'error');
        } finally { e.target.value = ''; }
    });

    document.getElementById('gi_test_table_btn')?.addEventListener('click', () => {
        const st = extractGalSceneState(getCtx(), { enabled: true });
        document.getElementById('gi_table_status_box').textContent = st.found ? ['✅ 已检测到 GaL 记忆表格：', st.summaryText, st.protagonistText, st.presentCharactersText].filter(Boolean).join('\n') : '未检测到 GaL 记忆表格。';
    });
    document.getElementById('gi_preset_select')?.addEventListener('change', (e) => { s.activePresetName = e.target.value; saveSettings(); renderPresetEntries(); });
    document.getElementById('gi_preset_new_btn')?.addEventListener('click', async () => { const n = await promptTextInput('请输入新预设组名称：', `自定义预设_${Object.keys(s.presetGroups).length + 1}`); if (!n?.trim()) return; s.presetGroups[n.trim()] = { entries: structuredClone(DEFAULT_PRESET_ENTRIES) }; s.activePresetName = n.trim(); saveSettings(); renderPresetSelector(); renderPresetEntries(); });
    document.getElementById('gi_add_entry_btn')?.addEventListener('click', () => { getActiveEntries(s).push({ id: `e_${Date.now()}`, name: '自定义条目', role: 'system', enabled: true, content: '' }); saveSettings(); renderPresetEntries(); });
    document.getElementById('gi_reset_entries_btn')?.addEventListener('click', () => { s.presetGroups[s.activePresetName] = { entries: structuredClone(DEFAULT_PRESET_ENTRIES) }; saveSettings(); renderPresetEntries(); });
    document.getElementById('gi_generate_latest_btn')?.addEventListener('click', () => illustrateMessage());

    renderArtistSelector();
    renderStickerPresetChips();
    renderCharacterList();
    renderWardrobeList();
    renderGalleryList();
    renderPresetSelector();
    renderPresetEntries();


    const applyUiTheme = () => {
        const root = document.getElementById('gal_illust_settings');
        if (!root) return;
        root.classList.remove('theme-parchment', 'theme-midnight', 'theme-sepia-dark');
        root.classList.add(s.uiTheme || 'theme-parchment');
        if (s.customGold) root.style.setProperty('--gi-gold', s.customGold);
        root.querySelectorAll('.gal-swatch-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-uitheme') === (s.uiTheme || 'theme-parchment')));
    };
    applyUiTheme();
    document.querySelectorAll('#gal_illust_settings .gal-swatch-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            s.uiTheme = btn.getAttribute('data-uitheme');
            s.customGold = s.uiTheme === 'theme-midnight' ? '#d6b168' : (s.uiTheme === 'theme-sepia-dark' ? '#c99b52' : '#a97c3a');
            const cp = document.getElementById('gi_custom_gold');
            if (cp) cp.value = s.customGold;
            saveSettings();
            applyUiTheme();
        });
    });
    const goldPicker = document.getElementById('gi_custom_gold');
    if (goldPicker) {
        goldPicker.value = s.customGold || '#a97c3a';
        goldPicker.addEventListener('input', (e) => {
            s.customGold = e.target.value;
            saveSettings();
            applyUiTheme();
        });
    }

    bindCheck('gi_disk_upload', 'diskUpload');
    bindVal('gi_max_retries', 'maxRetries', true);
    bindVal('gi_frame_theme', 'frameTheme');
    taskQueue.setConfig({ maxConcurrency: s.maxConcurrency, maxRetries: s.maxRetries });

    document.getElementById('gi_max_retries')?.addEventListener('change', (e) => taskQueue.setConfig({ maxRetries: e.target.value }));
    document.getElementById('gi_frame_theme')?.addEventListener('change', () => decorateAllMessages());

    const bindModelFetcher = ({ btnId, selectId, inputId, type, getBaseUrl, getApiKey }) => {
        const btn = document.getElementById(btnId);
        const sel = document.getElementById(selectId);
        const inp = document.getElementById(inputId);
        if (!btn || !sel || !inp) return;
        btn.addEventListener('click', async () => {
            const prevText = btn.textContent;
            btn.disabled = true;
            btn.textContent = '拉取中...';
            try {
                const models = await fetchModelsForProvider({
                    type,
                    baseUrl: getBaseUrl(),
                    apiKey: getApiKey(),
                });
                const currentVal = inp.value.trim();
                sel.innerHTML = '';
                const placeholder = document.createElement('option');
                placeholder.value = '';
                placeholder.textContent = `-- 请选择模型（共 ${models.length} 个）--`;
                sel.appendChild(placeholder);
                models.forEach((m) => {
                    const opt = document.createElement('option');
                    opt.value = m;
                    opt.textContent = m;
                    if (m === currentVal) opt.selected = true;
                    sel.appendChild(opt);
                });
                sel.style.display = 'block';
                notify(`已拉取 ${models.length} 个模型，请在下方下拉框选择`, 'success');
            } catch (err) {
                notify(err.message || '拉取模型失败', 'error');
            } finally {
                btn.disabled = false;
                btn.textContent = prevText;
            }
        });
        sel.addEventListener('change', () => {
            if (!sel.value) return;
            inp.value = sel.value;
            inp.dispatchEvent(new Event('change', { bubbles: true }));
            notify(`已切换模型：${sel.value}`, 'info');
        });
    };

    bindModelFetcher({
        btnId: 'gi_gemini_fetch_models_btn',
        selectId: 'gi_gemini_model_select',
        inputId: 'gi_gemini_model',
        type: 'gemini',
        getBaseUrl: () => document.getElementById('gi_gemini_url')?.value || '',
        getApiKey: () => document.getElementById('gi_gemini_key')?.value || '',
    });
    bindModelFetcher({
        btnId: 'gi_oai_fetch_models_btn',
        selectId: 'gi_oai_model_select',
        inputId: 'gi_oai_model',
        type: 'openai',
        getBaseUrl: () => document.getElementById('gi_oai_url')?.value || '',
        getApiKey: () => document.getElementById('gi_oai_key')?.value || '',
    });
    bindModelFetcher({
        btnId: 'gi_llm_fetch_models_btn',
        selectId: 'gi_custom_llm_model_select',
        inputId: 'gi_custom_llm_model',
        type: 'openai',
        getBaseUrl: () => document.getElementById('gi_custom_llm_url')?.value || '',
        getApiKey: () => document.getElementById('gi_custom_llm_key')?.value || '',
    });

    // Dedicated Outfit Vision AI: visibility toggle + persistent fetched model list + fetch & save buttons
    const syncOutfitAiFieldsVisibility = () => {
        const prov = document.getElementById('gi_outfit_ai_provider')?.value || s.outfitAiProvider || 'openai_compat';
        const box = document.getElementById('gi_outfit_ai_fields');
        if (box) box.style.display = prov === 'auto' ? 'none' : 'block';
    };
    syncOutfitAiFieldsVisibility();
    document.getElementById('gi_outfit_ai_provider')?.addEventListener('change', syncOutfitAiFieldsVisibility);

    const renderOutfitAiSavedModels = (models = []) => {
        const sel = document.getElementById('gi_outfit_ai_model_select');
        const inp = document.getElementById('gi_outfit_ai_model');
        if (!sel || !Array.isArray(models) || models.length === 0) return;
        const curModel = (inp?.value || s.outfitAiModel || '').trim();
        sel.innerHTML = '<option value="">-- 选择已拉取的识图模型 --</option>' +
            models.map(m => `<option value="${escapeHtml(m)}"${m === curModel ? ' selected' : ''}>${escapeHtml(m)}</option>`).join('');
        sel.style.display = 'block';
    };
    if (Array.isArray(s.outfitAiSavedModels) && s.outfitAiSavedModels.length > 0) {
        renderOutfitAiSavedModels(s.outfitAiSavedModels);
    }
    document.getElementById('gi_outfit_ai_model_select')?.addEventListener('change', (e) => {
        const val = e.target.value;
        if (!val) return;
        const inp = document.getElementById('gi_outfit_ai_model');
        if (inp) {
            inp.value = val;
            inp.dispatchEvent(new Event('change'));
        }
        s.outfitAiModel = val;
        saveSettings();
        notify(`已选择并保存识图模型：${val}`, 'success');
    });
    document.getElementById('gi_outfit_ai_fetch_models_btn')?.addEventListener('click', async () => {
        const btn = document.getElementById('gi_outfit_ai_fetch_models_btn');
        if (!btn || btn.disabled) return;
        const prov = document.getElementById('gi_outfit_ai_provider')?.value || 'openai_compat';
        const baseUrl = document.getElementById('gi_outfit_ai_url')?.value || '';
        const apiKey = document.getElementById('gi_outfit_ai_key')?.value || '';
        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳...';
        try {
            const models = await fetchModelsForProvider({
                type: prov === 'gemini' ? 'gemini' : 'openai',
                baseUrl,
                apiKey,
            });
            s.outfitAiSavedModels = models;
            saveSettings();
            renderOutfitAiSavedModels(models);
            notify(`成功拉取并保存 ${models.length} 个识图模型`, 'success');
        } catch (err) {
            notify(err.message || '拉取服装解析模型失败', 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = origText;
        }
    });
    document.getElementById('gi_outfit_ai_save_btn')?.addEventListener('click', () => {
        s.outfitAiProvider = document.getElementById('gi_outfit_ai_provider')?.value || 'openai_compat';
        s.outfitAiBaseUrl = (document.getElementById('gi_outfit_ai_url')?.value || '').trim();
        s.outfitAiApiKey = (document.getElementById('gi_outfit_ai_key')?.value || '').trim();
        s.outfitAiModel = (document.getElementById('gi_outfit_ai_model')?.value || '').trim();
        saveSettings();
        notify(`✅ 已保存服装解析 AI 配置${s.outfitAiModel ? `（模型：${s.outfitAiModel}）` : ''}`, 'success');
    });
    document.getElementById('gi_portrait_fetch_models_btn')?.addEventListener('click', async () => {
        const btn = document.getElementById('gi_portrait_fetch_models_btn');
        const sel = document.getElementById('gi_portrait_model_select');
        const inp = document.getElementById('gi_portrait_model');
        if (!btn || !sel || !inp) return;
        const curS = getSettings();
        const pType = (curS.portraitProvider && curS.portraitProvider !== 'same') ? curS.portraitProvider : (curS.provider || 'novelai');
        if (pType === 'novelai') {
            const naiModels = ['nai-diffusion-5-full', 'nai-diffusion-5-curated', 'nai-diffusion-4-5-full', 'nai-diffusion-4-5-curated', 'nai-diffusion-4-full'];
            sel.innerHTML = '<option value="">-- 选择 NovelAI 模型 --</option>' + naiModels.map(m => `<option value="${m}">${m}</option>`).join('');
            sel.style.display = 'block';
            notify('已列出 NovelAI 可选模型', 'info');
            return;
        }
        if (pType !== 'gemini' && pType !== 'openai_compat') {
            notify('当前立绘后端不支持拉取模型列表，请直接填写模型或接口地址', 'info');
            return;
        }
        const prevText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '拉取中...';
        try {
            const models = await fetchModelsForProvider({
                type: pType === 'gemini' ? 'gemini' : 'openai',
                baseUrl: pType === 'gemini' ? (document.getElementById('gi_gemini_url')?.value || curS.geminiBaseUrl) : (document.getElementById('gi_oai_url')?.value || curS.openaiImgBaseUrl),
                apiKey: pType === 'gemini' ? (document.getElementById('gi_gemini_key')?.value || curS.geminiApiKey) : (document.getElementById('gi_oai_key')?.value || curS.openaiImgApiKey),
            });
            const currentVal = inp.value.trim();
            sel.innerHTML = '';
            const ph = document.createElement('option');
            ph.value = '';
            ph.textContent = `-- 请选择立绘模型（共 ${models.length} 个）--`;
            sel.appendChild(ph);
            models.forEach((m) => {
                const opt = document.createElement('option');
                opt.value = m;
                opt.textContent = m;
                if (m === currentVal) opt.selected = true;
                sel.appendChild(opt);
            });
            sel.style.display = 'block';
            notify(`已拉取 ${models.length} 个立绘模型`, 'success');
        } catch (err) {
            notify(err.message || '拉取立绘模型失败', 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = prevText;
        }
    });
    document.getElementById('gi_portrait_model_select')?.addEventListener('change', (e) => {
        const val = e.target.value;
        if (!val) return;
        const inp = document.getElementById('gi_portrait_model');
        if (inp) {
            inp.value = val;
            inp.dispatchEvent(new Event('change', { bubbles: true }));
            notify(`已设置立绘模型：${val}`, 'info');
        }
    });

    document.getElementById('gi_test_conn_btn')?.addEventListener('click', async () => {
        try {
            notify('正在测试接口连通性...', 'info');
            const msg = await testProviderConnection(getSettings());
            notify(msg, 'success');
        } catch (err) {
            notify(err.message || '连通测试失败', 'error');
        }
    });

    const renderArtistCover = () => {
        const box = document.getElementById('gi_artist_cover_box');
        if (!box) return;
        const cov = sanitizeImageSrc(s.artistPresets[s.activeArtistName]?.coverDataUrl);
        box.innerHTML = cov ? `<img class="gal-artist-cover" src="${escapeHtml(cov)}" alt="画师串示例封面" />` : '';
    };
    renderArtistCover();
    document.getElementById('gi_artist_select')?.addEventListener('change', renderArtistCover);
    document.getElementById('gi_artist_cover_file')?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const url = await readImageFileAsDataUrl(f, 640);
        if (s.artistPresets[s.activeArtistName]) {
            s.artistPresets[s.activeArtistName].coverDataUrl = url;
            saveSettings();
            renderArtistCover();
            notify('已更新画师串视觉封面', 'success');
        }
    });

    // Floating Selection Pill ("划词/选段即生图")
    if (!document.getElementById('gi_select_pill')) {
        const pill = document.createElement('button');
        pill.id = 'gi_select_pill';
        pill.type = 'button';
        pill.className = 'gal-select-pill';
        pill.textContent = '🎨 画这段';
        document.body.appendChild(pill);

        let pendingSelection = null;
        let selTimer = null;
        const updateSelectionPill = () => {
            const sel = window.getSelection();
            const txt = sel ? sel.toString().trim() : '';
            if (!txt || txt.length < 6 || !sel.rangeCount) { pill.style.display = 'none'; return; }
            const range = sel.getRangeAt(0);
            const mesEl = range.commonAncestorContainer?.nodeType === 1
                ? range.commonAncestorContainer.closest?.('.mes')
                : range.commonAncestorContainer?.parentElement?.closest?.('.mes');
            if (!mesEl) { pill.style.display = 'none'; return; }
            const mesId = Number(mesEl.getAttribute('mesid'));
            if (!Number.isInteger(mesId)) { pill.style.display = 'none'; return; }

            const pEl = range.endContainer?.nodeType === 1 ? range.endContainer.closest?.('p') : range.endContainer?.parentElement?.closest?.('p');
            const pNodes = Array.from(mesEl.querySelectorAll('.mes_text p'));
            const pIdx = pEl ? pNodes.indexOf(pEl) : -1;

            const rect = range.getBoundingClientRect();
            pill.style.left = `${Math.min(window.innerWidth - 96, Math.max(8, rect.left + rect.width / 2 - 42))}px`;
            // On iOS, place pill BELOW selection so it never collides with iOS native Copy/Look Up menu
            const topPos = IS_IOS ? Math.min(window.innerHeight - 54, rect.bottom + 10) : Math.max(8, rect.top - 36);
            pill.style.top = `${topPos}px`;
            pill.style.display = 'block';
            pendingSelection = { mesId, txt, pIdx };
        };
        document.addEventListener('mouseup', updateSelectionPill);
        document.addEventListener('touchend', () => { clearTimeout(selTimer); selTimer = setTimeout(updateSelectionPill, 220); });
        document.addEventListener('selectionchange', () => { clearTimeout(selTimer); selTimer = setTimeout(updateSelectionPill, 260); });

        pill.addEventListener('click', (e) => {
            e.stopPropagation();
            pill.style.display = 'none';
            if (pendingSelection) {
                illustrateMessage(pendingSelection.mesId, `重点绘制以下选定剧情段落：${pendingSelection.txt}`, { insertAfterParagraph: pendingSelection.pIdx });
                pendingSelection = null;
            }
        });
    }

    initFloatingBall();
}


/**
 * Register default entry inside SillyTavern / TauriTavern Magic Wand menu (#extensionsMenu)
 */
function registerWandMenu() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu || document.getElementById('gal_illust_wand_item')) return;

    const item = document.createElement('div');
    item.id = 'gal_illust_wand_item';
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.tabIndex = 0;
    item.innerHTML = `<div class="fa-solid fa-palette extensionsMenuExtensionButton"></div><span>GalIllust 情景插画师</span>`;

    item.addEventListener('click', async () => {
        const ctx = getCtx();
        const box = document.createElement('div');
        box.style.cssText = 'display:flex;flex-direction:column;gap:8px;text-align:left;';
        box.innerHTML = `
            <div style="font-size:13px;opacity:0.85;margin-bottom:2px;">选择要执行的插画操作：</div>
            <button type="button" class="menu_button" id="gi_wm_gen">✨ 为最新楼层生成剧情插画</button>
            <button type="button" class="menu_button" id="gi_wm_scan">🕵️ 扫描正文新角色并生成立绘</button>
            <button type="button" class="menu_button" id="gi_wm_gallery">🖼️ 打开历史图库（管理/重绘/保存）</button>
            <button type="button" class="menu_button" id="gi_wm_settings">⚙️ 打开插件完整设置面板</button>
            <button type="button" class="menu_button" id="gi_wm_cancel">⏹ 取消全部排队生图任务</button>
        `;

        const closePopup = () => {
            const ok = document.querySelector('.popup-button-ok, .popup .menu_button[data-result="1"]');
            if (ok) ok.click();
        };

        box.querySelector('#gi_wm_gen').addEventListener('click', () => { closePopup(); illustrateMessage(); });
        box.querySelector('#gi_wm_scan').addEventListener('click', () => { closePopup(); scanAndGenerateNewCharacters(); });
        box.querySelector('#gi_wm_gallery').addEventListener('click', () => {
            closePopup();
            const drawer = document.querySelector('#gal_illust_settings .inline-drawer-content');
            if (drawer && drawer.style.display === 'none') document.querySelector('#gal_illust_settings .inline-drawer-toggle')?.click();
            document.querySelector('#gal_illust_settings .gal-tab-btn[data-tab="gallery"]')?.click();
            document.getElementById('gal_illust_settings')?.scrollIntoView({ behavior: 'smooth' });
        });
        box.querySelector('#gi_wm_settings').addEventListener('click', () => {
            closePopup();
            const drawer = document.querySelector('#gal_illust_settings .inline-drawer-content');
            if (drawer && drawer.style.display === 'none') document.querySelector('#gal_illust_settings .inline-drawer-toggle')?.click();
            document.getElementById('gal_illust_settings')?.scrollIntoView({ behavior: 'smooth' });
        });
        box.querySelector('#gi_wm_cancel').addEventListener('click', () => {
            closePopup();
            taskQueue.cancelAll();
            notify('已取消全部排队任务', 'info');
        });

        if (typeof ctx.callGenericPopup === 'function') {
            await ctx.callGenericPopup(box, ctx.POPUP_TYPE?.TEXT ?? 1, '', { okButton: '关闭' });
        } else {
            illustrateMessage();
        }
    });

    menu.appendChild(item);
}

function registerSlashCommands() {
    const ctx = getCtx();
    if (ctx.SlashCommandParser && ctx.SlashCommand) {
        ctx.SlashCommandParser.addCommandObject(ctx.SlashCommand.fromProps({
            name: 'galillust',
            callback: async (_args, value) => { await illustrateMessage(undefined, String(value || '').trim()); return ''; },
            helpString: '为最新楼层生成剧情插画（支持 @角色 / #服装 与 NAI 分栏协议）',
        }));
    }
}

jQuery(async () => {
    try {
        const resp = await fetch(`${EXTENSION_FOLDER}settings.html`);
        const html = await resp.text();
        const target = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
        if (target) {
            target.insertAdjacentHTML('beforeend', html);
            bindSettingsUI();
        }

        const s = getSettings();
        if (s.galleryAutoCleanDays > 0) {
            await cleanupExpiredGalleryItems(s.galleryAutoCleanDays);
        }

        const ctx = getCtx();
        const { eventSource, event_types } = ctx;
        if (eventSource && event_types) {
            const autoTriggeredKeys = new Set();
            eventSource.on(event_types.CHAT_CHANGED, () => {
                autoTriggeredKeys.clear();
                syncExtensionImagePrompt();
                setTimeout(decorateAllMessages, 300);
                renderCharacterList();
                renderGalleryList();
            });
            // CHARACTER_MESSAGE_RENDERED fires on every historical message load/scroll/edit: ONLY restore UI & existing cards, NEVER auto-generate
            eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, () => {
                setTimeout(() => decorateAllMessages(), 120);
            });
            // MESSAGE_RECEIVED fires ONLY when the AI finishes generating a brand-new reply
            const onNewAiReply = (receivedMesId) => {
                const cur = getSettings();
                if (!cur.enabled || (!cur.autoGenerate && !cur.autoNewCharPortrait)) return;
                const delayMs = Math.max(300, (Number(cur.autoDelaySec) || 0) * 1000);
                setTimeout(async () => {
                    const liveCtx = getCtx();
                    const chat = liveCtx.chat || [];
                    if (chat.length === 0) return;
                    const targetId = (Number.isInteger(receivedMesId) && receivedMesId >= 0 && receivedMesId < chat.length)
                        ? receivedMesId
                        : chat.length - 1;
                    // Strictly only auto-generate for the newest AI message, never historical messages
                    if (targetId !== chat.length - 1) return;
                    const msg = chat[targetId];
                    if (!msg || msg.is_user || msg.is_system || !String(msg.mes || '').trim()) return;
                    if (normalizeFloorIllust(msg.extra?.gal_illust)) return;
                    const dedupKey = `${liveCtx.chatId || ''}_${targetId}_${msg.send_date || ''}_${String(msg.mes).length}`;
                    if (autoTriggeredKeys.has(dedupKey)) return;
                    autoTriggeredKeys.add(dedupKey);
                    if (cur.autoNewCharPortrait) await scanAndGenerateNewCharacters(targetId, { silent: true });
                    if (cur.autoGenerate) {
                        const foundTags = extractImageTagsFromText(msg.mes || '');
                        if (cur.onlyOnImageTag && foundTags.length === 0) return;
                        await illustrateMessage(targetId, '', { silent: true, imageTag: foundTags[0] || null });
                    }
                }, delayMs);
            };
            if (event_types.MESSAGE_RECEIVED) {
                eventSource.on(event_types.MESSAGE_RECEIVED, onNewAiReply);
            }
            // MESSAGE_SENT fires when user (or a card button like Xiaohongshu) sends a message containing <image>...</image>
            const onUserMessageSent = (sentMesId) => {
                const cur = getSettings();
                if (!cur.enabled || !cur.autoGenerate) return;
                const delayMs = Math.max(300, (Number(cur.autoDelaySec) || 0) * 1000);
                setTimeout(async () => {
                    const liveCtx = getCtx();
                    const chat = liveCtx.chat || [];
                    if (chat.length === 0) return;
                    const targetId = (Number.isInteger(sentMesId) && sentMesId >= 0 && sentMesId < chat.length)
                        ? sentMesId
                        : chat.length - 1;
                    // Strictly only auto-generate for the newest user message containing explicit <image>...</image>
                    if (targetId !== chat.length - 1) return;
                    const msg = chat[targetId];
                    if (!msg || !msg.is_user || msg.is_system || !String(msg.mes || '').trim()) return;
                    if (normalizeFloorIllust(msg.extra?.gal_illust)) return;
                    const foundTags = extractImageTagsFromText(msg.mes || '');
                    if (foundTags.length === 0) return;
                    const dedupKey = `${liveCtx.chatId || ''}_${targetId}_${msg.send_date || ''}_${String(msg.mes).length}`;
                    if (autoTriggeredKeys.has(dedupKey)) return;
                    autoTriggeredKeys.add(dedupKey);
                    await illustrateMessage(targetId, '', { silent: true, imageTag: foundTags[0] });
                }, delayMs);
            };
            if (event_types.MESSAGE_SENT) {
                eventSource.on(event_types.MESSAGE_SENT, onUserMessageSent);
            }
            eventSource.on(event_types.USER_MESSAGE_RENDERED, () => setTimeout(decorateAllMessages, 120));
            if (event_types.MESSAGE_UPDATED) eventSource.on(event_types.MESSAGE_UPDATED, () => setTimeout(decorateAllMessages, 150));
            if (event_types.MESSAGE_SWIPED) eventSource.on(event_types.MESSAGE_SWIPED, () => setTimeout(decorateAllMessages, 150));
        }

        syncExtensionImagePrompt();
        registerWandMenu();
        registerSlashCommands();
        setTimeout(decorateAllMessages, 600);
        console.log('[GalIllust] Extension v1.7.2 loaded successfully.');
    } catch (err) {
        console.error('[GalIllust] Failed to initialize:', err);
    }
});
