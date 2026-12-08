/**
 * GalIllust Optional SillyTavern Server Plugin (CORS Proxy v1.6)
 *
 * Installation:
 * 1. Copy this `server-plugin` folder to `SillyTavern/plugins/gal-illust-proxy/`
 * 2. Set `enableServerPlugins: true` in `SillyTavern/config.yaml`
 * 3. Restart SillyTavern
 *
 * Endpoints provided:
 * - POST /api/plugins/gal-illust-proxy/novelai   -> proxies to https://image.novelai.net/ai/generate-image
 * - POST /api/plugins/gal-illust-proxy/flux      -> proxies to allowlisted BFL / fal.run FLUX Kontext endpoints
 * - GET  /api/plugins/gal-illust-proxy/ping      -> health check
 */

const express = require('express');

const info = {
    id: 'gal-illust-proxy',
    name: 'GalIllust Image CORS Proxy',
    description: 'Proxies NovelAI V4.5/V5 and FLUX Kontext requests from GalIllust to avoid browser CORS errors.',
};

const ALLOWED_FLUX_HOSTS = new Set(['api.bfl.ai', 'api.us1.bfl.ai', 'fal.run', 'queue.fal.run']);

async function fetchWithTimeout(url, options, timeoutMs = 120000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

async function init(router) {
    // Allow large multi-reference payloads (up to 50MB)
    router.use(express.json({ limit: '50mb' }));

    // 1. NovelAI V4.5 / V5 image generation proxy
    router.post('/novelai', async (req, res) => {
        try {
            const auth = req.headers['authorization'];
            if (!auth) return res.status(401).json({ error: 'Missing Authorization header' });
            if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
                return res.status(400).json({ error: 'Invalid JSON request body' });
            }

            const upstream = await fetchWithTimeout('https://image.novelai.net/ai/generate-image', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': auth },
                body: JSON.stringify(req.body),
            });

            const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
            res.status(upstream.status);
            res.setHeader('Content-Type', contentType);
            res.send(Buffer.from(await upstream.arrayBuffer()));
        } catch (err) {
            console.error('[gal-illust-proxy] NovelAI proxy error:', err);
            if (!res.headersSent) res.status(502).json({ error: err.message || 'Upstream proxy failed' });
        }
    });

    // 2. FLUX Kontext proxy (strict host allowlist to prevent SSRF)
    router.post('/flux', async (req, res) => {
        try {
            const { targetUrl, method = 'POST', payload } = req.body || {};
            if (!targetUrl || typeof targetUrl !== 'string') {
                return res.status(400).json({ error: 'Missing targetUrl' });
            }
            const parsed = new URL(targetUrl);
            if (parsed.protocol !== 'https:' || !ALLOWED_FLUX_HOSTS.has(parsed.hostname)) {
                return res.status(403).json({ error: `Host not allowed: ${parsed.hostname}` });
            }

            const headers = { 'Content-Type': 'application/json' };
            if (req.headers['x-key']) headers['x-key'] = req.headers['x-key'];
            if (req.headers['authorization']) headers['Authorization'] = req.headers['authorization'];

            const upstream = await fetchWithTimeout(targetUrl, {
                method: method === 'GET' ? 'GET' : 'POST',
                headers,
                body: method === 'GET' ? undefined : JSON.stringify(payload || {}),
            });

            res.status(upstream.status);
            res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
            res.send(Buffer.from(await upstream.arrayBuffer()));
        } catch (err) {
            console.error('[gal-illust-proxy] FLUX proxy error:', err);
            if (!res.headersSent) res.status(502).json({ error: err.message || 'FLUX proxy failed' });
        }
    });

    router.get('/ping', (_req, res) => res.json({ ok: true, plugin: info.id, version: '1.6.0' }));
    console.log('[gal-illust-proxy] v1.6.0 initialized.');
}

async function exit() {
    console.log('[gal-illust-proxy] unloaded.');
}

module.exports = { init, exit, info };
