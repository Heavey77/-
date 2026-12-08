/**
 * SillyTavern Local Image Disk Storage Helper
 * Uploads generated PNGs via SillyTavern's native /api/images/upload endpoint
 * so chat .jsonl files store lightweight relative URLs instead of multi-MB Base64 strings.
 * Gracefully falls back to the original Data URL if upload is unavailable.
 */

function stripBase64Prefix(dataUrl) {
    const idx = String(dataUrl || '').indexOf(',');
    return idx >= 0 ? dataUrl.slice(idx + 1) : '';
}

export async function persistImageToSillyTavern(dataUrl, { charName = 'galillust', prefix = 'scene' } = {}) {
    if (!String(dataUrl || '').startsWith('data:image/')) {
        return dataUrl; // Already a URL or relative path
    }
    try {
        const ctx = window.SillyTavern?.getContext?.();
        const headers = typeof ctx?.getRequestHeaders === 'function'
            ? { ...ctx.getRequestHeaders(), 'Content-Type': 'application/json' }
            : { 'Content-Type': 'application/json' };

        const safeChar = String(charName || 'galillust').replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]/g, '_').slice(0, 32) || 'galillust';
        const filename = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

        const resp = await fetch('/api/images/upload', {
            method: 'POST',
            headers,
            body: JSON.stringify({
                image: stripBase64Prefix(dataUrl),
                format: 'png',
                ch_name: safeChar,
                filename,
            }),
        });

        if (resp.ok) {
            const data = await resp.json().catch(() => null);
            if (data?.path) {
                return data.path;
            }
        }
    } catch (err) {
        console.warn('[GalIllust] /api/images/upload fallback to DataURL:', err?.message || err);
    }
    return dataUrl;
}
