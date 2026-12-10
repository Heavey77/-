/**
 * Multi-Backend Image Generation Providers (v1.3):
 * Supports injecting independent Character Reference + Standalone Outfit Reference
 * - NovelAI V4.5 / V5 (v4_prompt + char_captions + Precise Reference director_reference_*)
 * - Google Gemini Image (inlineData multi-image: character + standalone outfit)
 * - FLUX.1 Kontext
 * - OpenAI-Compatible Image API
 */

function stripDataUrlPrefix(dataUrl) {
    const idx = String(dataUrl || '').indexOf(',');
    return idx >= 0 ? dataUrl.slice(idx + 1) : String(dataUrl || '');
}

function getMimeFromDataUrl(dataUrl) {
    const m = String(dataUrl || '').match(/^data:([^;]+);base64,/i);
    return m ? m[1] : 'image/png';
}

function base64ToUint8Array(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
}

function uint8ArrayToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
}

async function extractFirstPngFromZip(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);

    if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) {
        return `data:image/png;base64,${uint8ArrayToBase64(bytes)}`;
    }
    if (view.byteLength < 30 || view.getUint32(0, true) !== 0x04034b50) {
        throw new Error('NovelAI 返回数据既不是有效 ZIP 也不是 PNG');
    }

    const compression = view.getUint16(8, true);
    let compSize = view.getUint32(18, true);
    const nameLen = view.getUint16(26, true);
    const extraLen = view.getUint16(28, true);
    const dataOffset = 30 + nameLen + extraLen;

    if (compSize === 0) {
        for (let i = bytes.length - 22; i >= 0; i--) {
            if (view.getUint32(i, true) === 0x06054b50) {
                const cdOffset = view.getUint32(i + 16, true);
                if (view.getUint32(cdOffset, true) === 0x02014b50) {
                    compSize = view.getUint32(cdOffset + 20, true);
                }
                break;
            }
        }
    }

    const slice = bytes.subarray(dataOffset, compSize > 0 ? dataOffset + compSize : undefined);
    let rawPng;
    if (compression === 0) {
        rawPng = slice;
    } else if (compression === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(slice);
        writer.close();
        rawPng = new Uint8Array(await new Response(ds.readable).arrayBuffer());
    } else {
        throw new Error(`不支持的 ZIP 压缩方式 (${compression})`);
    }

    return `data:image/png;base64,${uint8ArrayToBase64(rawPng)}`;
}

function normalizeImageForNovelAI(dataUrl) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onerror = () => reject(new Error('参考图加载失败'));
        img.onload = () => {
            const aspect = img.width / img.height;
            let targetW = 1472;
            let targetH = 1472;
            if (aspect < 0.85) {
                targetW = 1024;
                targetH = 1536;
            } else if (aspect > 1.18) {
                targetW = 1536;
                targetH = 1024;
            }

            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#000000';
            ctx.fillRect(0, 0, targetW, targetH);

            const scale = Math.min(targetW / img.width, targetH / img.height);
            const drawW = Math.round(img.width * scale);
            const drawH = Math.round(img.height * scale);
            const dx = Math.round((targetW - drawW) / 2);
            const dy = Math.round((targetH - drawH) / 2);
            ctx.drawImage(img, dx, dy, drawW, drawH);

            resolve(stripDataUrlPrefix(canvas.toDataURL('image/png')));
        };
        img.src = dataUrl;
    });
}

function snapTo64(val, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 64) return fallback;
    const clamped = Math.min(2048, Math.max(64, n));
    return Math.round(clamped / 64) * 64;
}

function getLocalProxyHeaders(endpoint) {
    if (String(endpoint || '').startsWith('/')) {
        try {
            const ctx = window.SillyTavern?.getContext?.();
            if (ctx && typeof ctx.getRequestHeaders === 'function') {
                return ctx.getRequestHeaders() || {};
            }
        } catch (_) {}
    }
    return {};
}

async function compressImageToCompactBase64(urlOrDataUrl, maxSide = 1024) {
    if (!urlOrDataUrl) return null;
    if (typeof Image === 'undefined' || typeof document === 'undefined') {
        return { mimeType: getMimeFromDataUrl(urlOrDataUrl), data: stripDataUrlPrefix(urlOrDataUrl) };
    }
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onerror = () => resolve({ mimeType: getMimeFromDataUrl(urlOrDataUrl), data: stripDataUrlPrefix(urlOrDataUrl) });
        img.onload = () => {
            try {
                let { width, height } = img;
                if (width > maxSide || height > maxSide) {
                    const ratio = Math.min(maxSide / width, maxSide / height);
                    width = Math.max(64, Math.round(width * ratio));
                    height = Math.max(64, Math.round(height * ratio));
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, width, height);
                ctx.drawImage(img, 0, 0, width, height);
                const jpegUrl = canvas.toDataURL('image/jpeg', 0.86);
                resolve({ mimeType: 'image/jpeg', data: stripDataUrlPrefix(jpegUrl) });
            } catch (_) {
                resolve({ mimeType: getMimeFromDataUrl(urlOrDataUrl), data: stripDataUrlPrefix(urlOrDataUrl) });
            }
        };
        img.src = urlOrDataUrl;
    });
}

async function fetchWithNetworkRetry(url, options, { retries = 1, label = '生图接口' } = {}) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            return await fetch(url, options);
        } catch (err) {
            if (options?.signal?.aborted || err?.name === 'AbortError') throw err;
            lastErr = err;
            const isNetDrop = /load failed|failed to fetch|networkerror|network request failed/i.test(String(err?.message || err));
            if (attempt < retries && isNetDrop) {
                await new Promise(r => setTimeout(r, 900));
                continue;
            }
            let host = '';
            try { host = new URL(url, globalThis.location?.href || 'https://localhost').host; } catch (_) {}
            if (isNetDrop) {
                throw new Error(`${label}网络请求失败（${err?.message || 'Load failed'}）${host ? ` [${host}]` : ''}：可能是接口跨域(CORS)拦截、中转站生图超时断开或网络波动，请检查后端地址/代理设置后重试`);
            }
            throw err;
        }
    }
    throw lastErr;
}

function mergePrompts(parts) {
    return parts.map(p => String(p || '').trim()).filter(Boolean).join(', ');
}

async function generateWithNovelAI({ settings, scenePrompt, matchedChars, signal, fixedSeed }) {
    const model = settings.naiModel || 'nai-diffusion-4-5-full';
    const isV4OrV5 = model.includes('nai-diffusion-4') || model.includes('nai-diffusion-5');
    const isV5 = model.includes('nai-diffusion-5');

    const fullBasePrompt = mergePrompts([
        settings.positivePrefix,
        scenePrompt.base_prompt,
        settings.positiveSuffix,
    ]);
    const fullNegativePrompt = mergePrompts([
        settings.negativePrompt,
        scenePrompt.negative_prompt,
    ]);

    const width = snapTo64(settings.width, 832);
    const height = snapTo64(settings.height, 1216);
    const steps = Number(settings.naiSteps) || 28;
    const scale = Number(settings.naiScale) || (isV5 ? 4.0 : 5.0);
    const seed = (Number.isInteger(Number(fixedSeed)) && Number(fixedSeed) >= 0) ? Number(fixedSeed) : Math.floor(Math.random() * 2147483647);

    const parameters = {
        params_version: 3,
        width,
        height,
        scale,
        sampler: settings.naiSampler || 'k_euler_ancestral',
        steps,
        n_samples: 1,
        ucPreset: 0,
        qualityToggle: settings.naiQualityToggle !== false,
        sm: false,
        sm_dyn: false,
        dynamic_thresholding: false,
        controlnet_strength: 1,
        legacy: false,
        legacy_uc: false,
        add_original_image: true,
        cfg_rescale: Number(settings.naiCfgRescale) || 0,
        noise_schedule: settings.naiNoiseSchedule || 'karras',
        seed,
        negative_prompt: fullNegativePrompt,
    };

    if (isV4OrV5) {
        const charCaptions = [];
        const charNegCaptions = [];

        const llmChars = Array.isArray(scenePrompt.characters) ? scenePrompt.characters : [];
        for (const lc of llmChars) {
            const matched = matchedChars.find(mc =>
                mc.name && lc.name && (mc.name.includes(lc.name) || lc.name.includes(mc.name))
            );
            const captionText = mergePrompts([
                matched?.dnaTags,
                matched?.resolvedOutfit?.dnaTags || matched?.outfitDnaTags,
                lc.expression,
                lc.prompt,
            ]);
            if (!captionText) continue;
            const center = {
                x: Number.isFinite(Number(lc.x)) ? Math.min(1, Math.max(0, Number(lc.x))) : 0.5,
                y: Number.isFinite(Number(lc.y)) ? Math.min(1, Math.max(0, Number(lc.y))) : 0.5,
            };
            charCaptions.push({ char_caption: captionText, centers: [center] });
            charNegCaptions.push({ char_caption: mergePrompts([matched?.negativeTags, lc.negative]), centers: [center] });
        }

        if (charCaptions.length === 0 && matchedChars.length > 0) {
            matchedChars.forEach((mc, idx) => {
                const cap = mergePrompts([mc.dnaTags, mc.resolvedOutfit?.dnaTags || mc.outfitDnaTags]);
                if (!cap) return;
                const x = matchedChars.length === 1 ? 0.5 : (idx === 0 ? 0.3 : 0.7);
                charCaptions.push({ char_caption: cap, centers: [{ x, y: 0.5 }] });
                charNegCaptions.push({ char_caption: mc.negativeTags || '', centers: [{ x, y: 0.5 }] });
            });
        }

        parameters.use_coords = charCaptions.length > 1;
        parameters.v4_prompt = {
            caption: { base_caption: fullBasePrompt, char_captions: charCaptions },
            use_coords: charCaptions.length > 1,
            use_order: true,
        };
        parameters.v4_negative_prompt = {
            caption: { base_caption: fullNegativePrompt, char_captions: charNegCaptions },
            legacy_uc: false,
        };

        const refImages = [];
        const refDescs = [];
        const refInfoExtracted = [];
        const refStrengths = [];
        const refSecStrengths = [];
        const outfitRefIndices = [];

        for (const mc of matchedChars) {
            if (mc.imageDataUrl) {
                const paddedB64 = await normalizeImageForNovelAI(mc.imageDataUrl);
                refImages.push(paddedB64);
                refDescs.push({
                    caption: { base_caption: mc.refType || 'character&style', char_captions: [] },
                    legacy_uc: false,
                });
                refInfoExtracted.push(1.0);
                refStrengths.push(Number(mc.strength) || 1.0);
                const fidelity = Number.isFinite(Number(mc.fidelity)) ? Number(mc.fidelity) : 0.85;
                refSecStrengths.push(isV5 ? 0.0 : Number((1.0 - fidelity).toFixed(2)));
            }

            // Standalone Outfit Reference (from Wardrobe or character's bound outfit) — V5 native outfit channel
            const outfitImg = mc.resolvedOutfit?.imageDataUrl || mc.outfitImageDataUrl;
            if (isV5 && outfitImg) {
                const paddedOutfitB64 = await normalizeImageForNovelAI(outfitImg);
                outfitRefIndices.push(refImages.length);
                refImages.push(paddedOutfitB64);
                refDescs.push({
                    caption: { base_caption: 'outfit', char_captions: [] },
                    legacy_uc: false,
                });
                refInfoExtracted.push(1.0);
                refStrengths.push(Number(mc.strength) || 0.92);
                refSecStrengths.push(0.0);
            }
        }

        if (refImages.length > 0) {
            parameters.director_reference_images = refImages;
            parameters.director_reference_descriptions = refDescs;
            parameters.director_reference_information_extracted = refInfoExtracted;
            parameters.director_reference_strength_values = refStrengths;
            parameters.director_reference_secondary_strength_values = refSecStrengths;
            parameters.normalize_reference_strength_multiple = true;
        }
        parameters._outfitRefIndices = outfitRefIndices;
    }

    const outfitIndices = Array.isArray(parameters._outfitRefIndices) ? parameters._outfitRefIndices : [];
    delete parameters._outfitRefIndices;

    const payload = { input: fullBasePrompt, model, action: 'generate', parameters };
    const endpoint = (settings.naiEndpoint || 'https://image.novelai.net/ai/generate-image').trim();
    const headers = { ...getLocalProxyHeaders(endpoint), 'Content-Type': 'application/json' };
    if (settings.naiApiKey) headers['Authorization'] = `Bearer ${settings.naiApiKey.trim()}`;

    let resp = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(payload), signal });
    if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        // Some NovelAI relays still validate V4.5 base_caption enum and reject 'outfit' with 400
        if (resp.status === 400 && outfitIndices.length > 0 && /base_caption|director_reference_descriptions/i.test(errText)) {
            for (const idx of outfitIndices) {
                if (parameters.director_reference_descriptions?.[idx]?.caption) {
                    parameters.director_reference_descriptions[idx].caption.base_caption = 'character&style';
                }
            }
            resp = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(payload), signal });
            if (!resp.ok) {
                const retryErr = await resp.text().catch(() => '');
                throw new Error(`NovelAI 生图失败 (${resp.status}): ${retryErr || resp.statusText}`);
            }
        } else {
            throw new Error(`NovelAI 生图失败 (${resp.status}): ${errText || resp.statusText}`);
        }
    }

    const imageDataUrl = await extractFirstPngFromZip(await resp.arrayBuffer());
    return { imageDataUrl, usedPrompt: fullBasePrompt, seed };
}

async function generateWithGemini({ settings, scenePrompt, matchedChars, signal }) {
    const apiKey = (settings.geminiApiKey || '').trim();
    if (!apiKey) throw new Error('请先在设置中填写 Gemini API Key');

    const model = (settings.geminiModel || 'gemini-2.5-flash-image').trim();
    const baseUrl = (settings.geminiBaseUrl || 'https://generativelanguage.googleapis.com').trim().replace(/\/+$/, '').replace(/\/v1(?:beta)?$/i, '');
    const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const parts = [];
    const refNotes = [];
    let imgIdx = 0;

    for (const mc of matchedChars) {
        if (mc.imageDataUrl) {
            const compact = await compressImageToCompactBase64(mc.imageDataUrl, 1024);
            if (compact?.data) {
                imgIdx++;
                parts.push({ inlineData: { mimeType: compact.mimeType, data: compact.data } });
                const oDna = mc.resolvedOutfit?.dnaTags || mc.outfitDnaTags || '';
                refNotes.push(`Reference Image #${imgIdx} is character "${mc.name}"${mc.dnaTags ? ` (${mc.dnaTags})` : ''}${oDna ? `, wearing: ${oDna}` : ''}. Strictly preserve their face, hairstyle, eye color, and outfit details.`);
            }
        }
        const outfitImg = mc.resolvedOutfit?.imageDataUrl || mc.outfitImageDataUrl;
        if (outfitImg) {
            const compactOutfit = await compressImageToCompactBase64(outfitImg, 1024);
            if (compactOutfit?.data) {
                imgIdx++;
                parts.push({ inlineData: { mimeType: compactOutfit.mimeType, data: compactOutfit.data } });
                refNotes.push(`Reference Image #${imgIdx} is the standalone clothing design "${mc.resolvedOutfit?.name || 'outfit'}" for "${mc.name}". Dress "${mc.name}" strictly in this exact outfit.`);
            }
        }
    }

    const charDescriptions = (scenePrompt.characters || [])
        .map(c => `- ${c.name}: ${[c.expression, c.prompt].filter(Boolean).join(', ')}`)
        .join('\n');

    const promptText = [
        refNotes.length ? refNotes.join('\n') : '',
        'Generate a high-quality anime visual novel illustration based on the following scene:',
        mergePrompts([settings.positivePrefix, scenePrompt.base_prompt, settings.positiveSuffix]),
        charDescriptions ? `Characters in scene:\n${charDescriptions}` : '',
        settings.negativePrompt || scenePrompt.negative_prompt
            ? `Avoid: ${mergePrompts([settings.negativePrompt, scenePrompt.negative_prompt])}`
            : '',
    ].filter(Boolean).join('\n\n');

    parts.push({ text: promptText });

    const resp = await fetchWithNetworkRetry(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
                responseModalities: ['TEXT', 'IMAGE'],
                imageConfig: {
                    aspectRatio: (() => {
                        const w = Number(settings.width) || 832;
                        const h = Number(settings.height) || 1216;
                        const r = w / h;
                        if (Math.abs(r - 1) < 0.08) return '1:1';
                        if (r > 1.6) return '16:9';
                        if (r > 1.1) return '4:3';
                        if (r < 0.62) return '9:16';
                        return '3:4';
                    })(),
                },
            },
        }),
        signal,
    }, { retries: 1, label: 'Gemini 生图' });

    if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`Gemini 生图失败 (${resp.status}): ${errText || resp.statusText}`);
    }

    const data = await resp.json();
    for (const cand of (data?.candidates || [])) {
        for (const p of (cand?.content?.parts || [])) {
            if (p.inlineData?.data) {
                return {
                    imageDataUrl: `data:${p.inlineData.mimeType || 'image/png'};base64,${p.inlineData.data}`,
                    usedPrompt: promptText,
                };
            }
        }
    }
    throw new Error('Gemini 未返回图像数据（可能触发了安全过滤或模型名不支持生图）');
}

async function generateWithFluxKontext({ settings, scenePrompt, matchedChars, signal }) {
    const apiKey = (settings.fluxApiKey || '').trim();
    if (!apiKey) throw new Error('请先在设置中填写 FLUX Kontext API Key');

    const endpoint = (settings.fluxEndpoint || 'https://api.bfl.ai/v1/flux-kontext-pro').trim();
    const charDescriptions = (scenePrompt.characters || []).map(c => `${c.name}: ${[c.expression, c.prompt].filter(Boolean).join(', ')}`).join('; ');
    const outfitTags = matchedChars.map(mc => mc.resolvedOutfit?.dnaTags || mc.outfitDnaTags).filter(Boolean).join(', ');
    const promptText = mergePrompts([settings.positivePrefix, scenePrompt.base_prompt, charDescriptions, outfitTags, settings.positiveSuffix]);

    const firstRef = matchedChars.find(mc => mc.imageDataUrl);
    const body = { prompt: promptText, aspect_ratio: settings.fluxAspectRatio || '3:4', output_format: 'png' };
    if (firstRef) {
        if (endpoint.includes('fal.run') || endpoint.includes('fal.ai')) {
            body.image_url = firstRef.imageDataUrl;
        } else {
            body.input_image = stripDataUrlPrefix(firstRef.imageDataUrl);
        }
    }

    const headers = { ...getLocalProxyHeaders(endpoint), 'Content-Type': 'application/json' };
    if (endpoint.includes('bfl.ai')) headers['x-key'] = apiKey;
    else if (endpoint.includes('fal.run') || endpoint.includes('fal.ai')) headers['Authorization'] = `Key ${apiKey}`;
    else headers['Authorization'] = `Bearer ${apiKey}`;

    const resp = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal });
    if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`FLUX Kontext 请求失败 (${resp.status}): ${errText || resp.statusText}`);
    }

    const data = await resp.json();
    const directUrl = data?.images?.[0]?.url || data?.data?.[0]?.url || data?.result?.sample;
    if (directUrl) return { imageDataUrl: directUrl, usedPrompt: promptText };
    if (data?.data?.[0]?.b64_json) return { imageDataUrl: `data:image/png;base64,${data.data[0].b64_json}`, usedPrompt: promptText };

    if (data?.polling_url) {
        for (let i = 0; i < 45; i++) {
            if (signal?.aborted) throw new Error('FLUX Kontext 任务已取消');
            await new Promise((resolve, reject) => {
                const t = setTimeout(resolve, 2000);
                if (signal) {
                    signal.addEventListener('abort', () => { clearTimeout(t); reject(new Error('FLUX Kontext 任务已取消')); }, { once: true });
                }
            });
            const pollResp = await fetch(data.polling_url, { headers: { 'x-key': apiKey }, signal });
            if (!pollResp.ok) {
                if (pollResp.status >= 500 && i < 44) continue;
                throw new Error(`FLUX 轮询接口异常 (${pollResp.status})`);
            }
            const pollData = await pollResp.json();
            if (pollData.status === 'Ready' && pollData.result?.sample) {
                return { imageDataUrl: pollData.result.sample, usedPrompt: promptText };
            }
            if (pollData.status === 'Error' || pollData.status === 'Failed') {
                throw new Error(`FLUX Kontext 生成失败: ${JSON.stringify(pollData)}`);
            }
        }
        throw new Error('FLUX Kontext 轮询超时');
    }
    throw new Error('FLUX Kontext 返回格式无法识别');
}

async function generateWithOpenAICompat({ settings, scenePrompt, matchedChars, signal }) {
    const apiKey = (settings.openaiImgApiKey || '').trim();
    const baseUrl = (settings.openaiImgBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const model = (settings.openaiImgModel || 'gpt-image-1').trim();
    if (!apiKey) throw new Error('请先在设置中填写兼容生图 API Key');

    const charDescriptions = (scenePrompt.characters || []).map(c => `${c.name}: ${[c.expression, c.prompt].filter(Boolean).join(', ')}`).join('; ');
    const outfitTags = matchedChars.map(mc => mc.resolvedOutfit?.dnaTags || mc.outfitDnaTags).filter(Boolean).join(', ');
    const promptText = mergePrompts([settings.positivePrefix, scenePrompt.base_prompt, charDescriptions, outfitTags, settings.positiveSuffix]);

    const refDataUrls = [];
    matchedChars.forEach(mc => {
        if (mc.imageDataUrl) refDataUrls.push(mc.imageDataUrl);
        const oImg = mc.resolvedOutfit?.imageDataUrl || mc.outfitImageDataUrl;
        if (oImg) refDataUrls.push(oImg);
    });

    let resp;
    if (refDataUrls.length > 0 && settings.openaiImgUseEdits !== false) {
        const form = new FormData();
        form.append('model', model);
        form.append('prompt', promptText);
        form.append('size', settings.openaiImgSize || '1024x1536');
        refDataUrls.forEach((dUrl, idx) => {
            const blob = new Blob([base64ToUint8Array(stripDataUrlPrefix(dUrl))], { type: 'image/png' });
            form.append(refDataUrls.length > 1 ? 'image[]' : 'image', blob, `ref_${idx}.png`);
        });
        resp = await fetch(`${baseUrl}/images/edits`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${apiKey}` },
            body: form,
            signal,
        });
    } else {
        const body = { model, prompt: promptText, size: settings.openaiImgSize || '1024x1536', n: 1 };
        if (refDataUrls.length > 0) body.image_urls = refDataUrls;
        resp = await fetch(`${baseUrl}/images/generations`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
            body: JSON.stringify(body),
        });
    }

    if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`OpenAI 兼容生图失败 (${resp.status}): ${errText || resp.statusText}`);
    }

    const data = await resp.json();
    const item = data?.data?.[0];
    if (item?.b64_json) return { imageDataUrl: `data:image/png;base64,${item.b64_json}`, usedPrompt: promptText };
    if (item?.url) return { imageDataUrl: item.url, usedPrompt: promptText };
    throw new Error('接口未返回有效的图片数据');
}

export async function generateImageByProvider({ settings, scenePrompt, matchedChars, signal, fixedSeed }) {
    const provider = settings.provider || 'novelai';
    switch (provider) {
        case 'novelai': return generateWithNovelAI({ settings, scenePrompt, matchedChars, signal, fixedSeed });
        case 'gemini': return generateWithGemini({ settings, scenePrompt, matchedChars, signal });
        case 'flux': return generateWithFluxKontext({ settings, scenePrompt, matchedChars, signal });
        case 'openai_compat': return generateWithOpenAICompat({ settings, scenePrompt, matchedChars, signal });
        default: throw new Error(`未知生图后端: ${provider}`);
    }
}

/**
 * 1-click Connectivity Test for the currently selected backend / proxy
 */
export async function testProviderConnection(settings) {
    const provider = settings.provider || 'novelai';
    if (provider === 'novelai') {
        const endpoint = (settings.naiEndpoint || '').trim();
        if (endpoint.startsWith('/api/plugins/gal-illust-proxy')) {
            const ping = await fetch('/api/plugins/gal-illust-proxy/ping', { headers: getLocalProxyHeaders('/api/plugins/') });
            if (!ping.ok) throw new Error(`酒馆代理插件未响应 (${ping.status})，请确认已复制到 plugins/ 并开启 enableServerPlugins`);
            if (!settings.naiApiKey?.trim()) throw new Error('酒馆代理已连通！但尚未填写 NovelAI Token');
            return '✅ 酒馆服务端代理已连通，且已检测到 NovelAI Token';
        }
        if (!settings.naiApiKey?.trim()) throw new Error('尚未填写 NovelAI Persistent API Token');
        return '✅ NovelAI Token 已填写（直连模式如遇浏览器跨域，建议启用酒馆服务端代理）';
    }
    if (provider === 'gemini') {
        const key = (settings.geminiApiKey || '').trim();
        if (!key) throw new Error('尚未填写 Gemini API Key');
        const baseUrl = (settings.geminiBaseUrl || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
        const resp = await fetch(`${baseUrl}/v1beta/models?key=${encodeURIComponent(key)}`);
        if (!resp.ok) throw new Error(`Gemini 连通测试失败 (${resp.status})`);
        return '✅ Gemini API 连通正常';
    }
    if (provider === 'flux') {
        if (!settings.fluxApiKey?.trim()) throw new Error('尚未填写 FLUX API Key');
        return '✅ FLUX Kontext Key 与 Endpoint 已就绪';
    }
    if (provider === 'openai_compat') {
        const key = (settings.openaiImgApiKey || '').trim();
        const baseUrl = (settings.openaiImgBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
        if (!key) throw new Error('尚未填写兼容生图 API Key');
        const resp = await fetch(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${key}` } });
        if (!resp.ok) throw new Error(`兼容接口连通失败 (${resp.status})`);
        return '✅ OpenAI 兼容生图接口连通正常';
    }
    return '✅ 配置检查通过';
}

/**
 * Fetch available model IDs from Gemini or OpenAI-compatible endpoints
 */
export async function fetchModelsForProvider({ type, baseUrl, apiKey }) {
    const key = String(apiKey || '').trim();
    if (!key) throw new Error('请先填写 API Key 再拉取模型');

    if (type === 'gemini') {
        const rawBase = String(baseUrl || 'https://generativelanguage.googleapis.com').trim().replace(/\/+$/, '').replace(/\/v1beta$/i, '');
        let models = [];
        const resp = await fetch(`${rawBase}/v1beta/models?key=${encodeURIComponent(key)}`);
        if (resp.ok) {
            const data = await resp.json();
            const list = Array.isArray(data?.models) ? data.models : (Array.isArray(data?.data) ? data.data : []);
            models = list
                .map(m => String(m?.name || m?.id || '').replace(/^models\//, '').trim())
                .filter(Boolean);
        } else {
            // Fallback for OpenAI-style Gemini relays (e.g., NewAPI/OneAPI)
            const oaiBase = rawBase.endsWith('/v1') ? rawBase : `${rawBase}/v1`;
            const resp2 = await fetch(`${oaiBase}/models`, { headers: { Authorization: `Bearer ${key}` } });
            if (!resp2.ok) {
                const errText = await resp.text().catch(() => '');
                throw new Error(`拉取 Gemini 模型失败 (${resp.status}): ${errText || resp.statusText}`);
            }
            const data2 = await resp2.json();
            const list2 = Array.isArray(data2?.data) ? data2.data : (Array.isArray(data2?.models) ? data2.models : []);
            models = list2.map(m => String(m?.id || m?.name || '').replace(/^models\//, '').trim()).filter(Boolean);
        }
        const unique = Array.from(new Set(models));
        unique.sort((a, b) => {
            const aImg = /image|imagen|nano|banana/i.test(a) ? 0 : 1;
            const bImg = /image|imagen|nano|banana/i.test(b) ? 0 : 1;
            if (aImg !== bImg) return aImg - bImg;
            return a.localeCompare(b);
        });
        if (unique.length === 0) throw new Error('接口未返回任何可用模型');
        return unique;
    }

    // OpenAI-compatible (image or LLM)
    const rawBase = String(baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
    const primaryUrl = /\/v1(?:beta)?$/i.test(rawBase) ? `${rawBase}/models` : `${rawBase}/v1/models`;
    let resp = await fetch(primaryUrl, { headers: { Authorization: `Bearer ${key}` } });
    if (!resp.ok && primaryUrl !== `${rawBase}/models`) {
        const respFallback = await fetch(`${rawBase}/models`, { headers: { Authorization: `Bearer ${key}` } });
        if (respFallback.ok) resp = respFallback;
    }
    if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`拉取模型失败 (${resp.status}): ${errText || resp.statusText}`);
    }
    const data = await resp.json();
    const list = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
    const unique = Array.from(new Set(list.map(m => String(m?.id || m?.name || '').trim()).filter(Boolean)));
    unique.sort((a, b) => a.localeCompare(b));
    if (unique.length === 0) throw new Error('接口未返回任何可用模型');
    return unique;
}

/**
 * Use Vision LLM (Gemini or OpenAI-compatible) to reverse-parse an outfit image
 * into clean comma-separated English Danbooru clothing DNA tags.
 */
async function callVisionLlmForTags({ settings, imageDataUrl, instruction, labelPrefix = 'AI 识图解析' }) {
    if (!imageDataUrl) throw new Error('请先上传或生成一张参考图片');
    const compact = await compressImageToCompactBase64(imageDataUrl, 768);
    if (!compact?.data) throw new Error('读取图片数据失败');

    const callGeminiVision = async ({ baseUrl, apiKey, model, label, isDedicated = false }) => {
        const cleanBase = String(baseUrl || 'https://generativelanguage.googleapis.com').trim().replace(/\/+$/, '').replace(/\/v1(?:beta)?$/i, '');
        const rawModel = String(model || '').trim().replace(/^models\//i, '');
        const shouldFallback = !rawModel || /imagen/i.test(rawModel) || (!isDedicated && /image/i.test(rawModel));
        const visionModel = shouldFallback ? 'gemini-2.5-flash' : rawModel;
        const endpoint = `${cleanBase}/v1beta/models/${encodeURIComponent(visionModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const resp = await fetchWithNetworkRetry(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{
                    role: 'user',
                    parts: [
                        { inlineData: { mimeType: compact.mimeType, data: compact.data } },
                        { text: instruction },
                    ],
                }],
            }),
        }, { retries: 1, label });
        if (!resp.ok) {
            const errText = await resp.text().catch(() => '');
            throw new Error(`${label}失败 (${resp.status}): ${errText || resp.statusText}`);
        }
        const data = await resp.json();
        const text = (data?.candidates?.[0]?.content?.parts || [])
            .map(p => p.text || '')
            .join(' ')
            .replace(/```[a-z]*|```/gi, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (!text) throw new Error(`${label}未返回有效标签`);
        return text;
    };

    const callOpenAiVision = async ({ baseUrl, apiKey, model, label }) => {
        const cleanBase = String(baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
        const endpoint = cleanBase.endsWith('/chat/completions')
            ? cleanBase
            : (/\/v1$/i.test(cleanBase) ? `${cleanBase}/chat/completions` : `${cleanBase}/v1/chat/completions`);
        const resp = await fetchWithNetworkRetry(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({
                model: String(model || '').trim() || 'gpt-4o-mini',
                messages: [{
                    role: 'user',
                    content: [
                        { type: 'text', text: instruction },
                        { type: 'image_url', image_url: { url: `data:${compact.mimeType};base64,${compact.data}` } },
                    ],
                }],
                max_tokens: 350,
            }),
        }, { retries: 1, label });
        if (!resp.ok) {
            const errText = await resp.text().catch(() => '');
            throw new Error(`${label}失败 (${resp.status}): ${errText || resp.statusText}`);
        }
        const data = await resp.json();
        const text = String(data?.choices?.[0]?.message?.content || '')
            .replace(/```[a-z]*|```/gi, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (!text) throw new Error(`${label}未返回有效标签`);
        return text;
    };

    // 1. Dedicated Vision AI config (highest priority when configured)
    const outfitProvider = settings.outfitAiProvider || 'openai_compat';
    const outfitKey = String(settings.outfitAiApiKey || '').trim();
    const outfitUrl = String(settings.outfitAiBaseUrl || '').trim();
    const outfitModel = String(settings.outfitAiModel || '').trim();

    if (outfitProvider === 'gemini' && outfitKey) {
        return callGeminiVision({ baseUrl: outfitUrl, apiKey: outfitKey, model: outfitModel || 'gemini-2.5-flash', label: `${labelPrefix} (识图专用 Gemini)`, isDedicated: true });
    }
    if (outfitProvider === 'openai_compat' && outfitKey) {
        return callOpenAiVision({ baseUrl: outfitUrl || 'https://api.openai.com/v1', apiKey: outfitKey, model: outfitModel || 'gpt-4o-mini', label: `${labelPrefix} (识图专用 AI)` });
    }

    // 2. Fallback to existing Gemini or Custom LLM
    const geminiKey = String(settings.geminiApiKey || '').trim();
    if (geminiKey) {
        return callGeminiVision({ baseUrl: settings.geminiBaseUrl, apiKey: geminiKey, model: settings.geminiModel, label: `${labelPrefix} (Gemini)` });
    }
    const customUrl = String(settings.customLlmUrl || '').trim();
    const customKey = String(settings.customLlmKey || '').trim();
    if (customUrl && customKey) {
        return callOpenAiVision({ baseUrl: customUrl, apiKey: customKey, model: settings.customLlmModel, label: `${labelPrefix} (自定义LLM)` });
    }

    throw new Error('请先在「联动 / 预设 → 👁️ 图片解析专用 AI 接口」填写识图接口地址、API Key 并拉取/选择模型');
}

export async function parseOutfitImageToTags({ settings, imageDataUrl }) {
    const instruction = [
        'Analyze ONLY the clothing, outfit, fabrics, colors, accessories, and shoes in this image.',
        'Output ONLY clean, comma-separated English Danbooru / NovelAI V4.5 tags (e.g., "cream off-shoulder knit top, pearl buttons, high-waisted champagne pleated midi skirt, beige slingback heels, gold drop earrings").',
        'Strictly exclude any person, gender, face, hair, skin, pose, or background tags.',
        'Do not add explanations, bullet points, or markdown.',
    ].join(' ');
    return callVisionLlmForTags({ settings, imageDataUrl, instruction, labelPrefix: 'AI 服装解析' });
}

export async function parseAppearanceImageToTags({ settings, imageDataUrl }) {
    const instruction = [
        'Analyze ONLY the character physical appearance in this image for NovelAI Diffusion V4.5 / V5 character DNA.',
        'Output ONLY clean, comma-separated English Danbooru / NovelAI tags describing: gender/count (1girl or 1boy, solo), hair color, hair length, hairstyle, bangs, eye color, eye shape (e.g., tareme, tsurime, round eyes), eyelashes, skin tone, distinctive facial marks (mole, glasses, earrings if permanent), and general adult build/silhouette.',
        'Strictly exclude clothing, outfit, background, scenery, lighting, camera angle, and temporary pose tags.',
        'Do not add explanations, bullet points, or markdown.',
    ].join(' ');
    return callVisionLlmForTags({ settings, imageDataUrl, instruction, labelPrefix: 'AI 外貌 DNA 解析' });
}
