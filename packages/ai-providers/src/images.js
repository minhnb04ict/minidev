/**
 * Picture generation (sprites and backdrops) across providers, free models first.
 *
 * Each image model has an `api`:
 *   gemini      Gemini generateContent with an image answer
 *   agnes       Agnes /images/generations (size "1K", ratio "1:1" | "4:3", base64 answer)
 *   chat-image  OpenAI-style chat completions with image output (OpenRouter)
 *
 * The image service tries every usable model of every provider the user has a key for: free models
 * first, paid ones only when allowed. A failing model is skipped for a while and the next one is tried.
 * Checked on 2026-11-28: Agnes image models work on the free trial (~10-45 s); Gemini image models
 * have no free tier ("limit: 0"); OpenRouter has no free image model.
 */
import {AIError, errorFromResponse, requestSignal, safeFetch} from './errors.js';
import {backoffDelay, pacerFor} from './pacing.js';

const DEFAULT_TIMEOUT_MS = 120000;

const dataUrlParts = url => {
    const m = /^data:([^;,]+);base64,(.*)$/s.exec(url || '');
    return m ? {mimeType: m[1], data: m[2]} : null;
};

const fetchAsBase64 = async (fetchImpl, url, signal) => {
    const response = await safeFetch(fetchImpl, url, {signal}, 'image');
    if (!response.ok) throw new AIError('server', `could not download the picture (${response.status})`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return {mimeType: response.headers.get('content-type') || 'image/png', data: btoa(binary)};
};

/**
 * Makes one picture with one model.
 * @param {{baseUrl: string, apiKey: string, fetch?: typeof fetch, providerId?: string}} connection
 * @param {{model: string, api: string}} imageModel
 * @param {{prompt: string, aspect?: '1:1'|'4:3', images?: Array<{mimeType: string, data: string}>,
 *   signal?: AbortSignal, timeoutMs?: number}} request
 *   images: reference pictures (base64) to keep a character the same, or a picture to edit
 * @returns {Promise<{mimeType: string, data: string}>} base64 picture
 */
export const generateImage = async (connection, imageModel, request) => {
    const {baseUrl, apiKey, fetch: fetchImpl = globalThis.fetch, providerId = 'image'} = connection;
    const base = baseUrl.replace(/\/$/, '');
    const aspect = request.aspect || '1:1';
    const references = request.images || [];
    const dataUrl = img => `data:${img.mimeType};base64,${img.data}`;
    const signal = requestSignal(request.signal, request.timeoutMs || DEFAULT_TIMEOUT_MS);
    const post = async (url, headers, body) => {
        const response = await safeFetch(fetchImpl, url, {
            method: 'POST', headers: {'content-type': 'application/json', ...headers}, body: JSON.stringify(body), signal
        }, providerId, apiKey);
        if (!response.ok) throw await errorFromResponse(response, providerId, apiKey);
        return response.json();
    };

    if (imageModel.api === 'gemini') {
        const json = await post(`${base}/models/${encodeURIComponent(imageModel.model)}:generateContent`, {'x-goog-api-key': apiKey}, {
            contents: [{role: 'user', parts: [
                ...references.map(img => ({inlineData: {mimeType: img.mimeType, data: img.data}})),
                {text: request.prompt}
            ]}],
            generationConfig: {responseModalities: ['TEXT', 'IMAGE'], imageConfig: {aspectRatio: aspect}}
        });
        const parts = (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts) || [];
        const image = parts.find(p => p.inlineData);
        if (!image) throw new AIError('blocked', 'the model gave no picture', {provider: providerId});
        return {mimeType: image.inlineData.mimeType || 'image/png', data: image.inlineData.data};
    }

    if (imageModel.api === 'agnes') {
        const json = await post(`${base}/images/generations`, {authorization: `Bearer ${apiKey}`}, {
            model: imageModel.model,
            prompt: request.prompt,
            size: '1K',
            ratio: aspect,
            extra_body: {
                response_format: 'b64_json',
                ...(references.length ? {image: references.map(dataUrl)} : {})
            }
        });
        const item = (json.data || [])[0] || {};
        if (item.b64_json) return {mimeType: 'image/png', data: item.b64_json};
        if (item.url) return fetchAsBase64(fetchImpl, item.url, signal);
        throw new AIError('blocked', 'the model gave no picture', {provider: providerId});
    }

    if (imageModel.api === 'chat-image') {
        const json = await post(`${base}/chat/completions`, {authorization: `Bearer ${apiKey}`}, {
            model: imageModel.model,
            modalities: ['image', 'text'],
            messages: [{role: 'user', content: [
                {type: 'text', text: `${request.prompt} (aspect ratio ${aspect})`},
                ...references.map(img => ({type: 'image_url', image_url: {url: dataUrl(img)}}))
            ]}]
        });
        const message = (json.choices && json.choices[0] && json.choices[0].message) || {};
        const image = (message.images || [])[0];
        const url = image && image.image_url && image.image_url.url;
        const inline = dataUrlParts(url);
        if (inline) return inline;
        if (url) return fetchAsBase64(fetchImpl, url, signal);
        throw new AIError('blocked', 'the model gave no picture', {provider: providerId});
    }

    throw new AIError('bad_request', `unknown image api "${imageModel.api}"`);
};

const COOLDOWN_MS = {quota: 6 * 60 * 60 * 1000, default: 10 * 60 * 1000};
const BUSY = ['rate_limit', 'server', 'timeout', 'network'];
const sleep = (ms, signal) => new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
        signal.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new AIError('aborted', 'request cancelled'));
        }, {once: true});
    }
});

/**
 * @param {object} options
 * @param {Array<{id: string, baseUrl: string, apiKey: string, imageModels: Array<{model: string, api: string, free?: boolean}>}>} options.sources
 *   providers the user has a key for, in order of preference
 * @param {boolean} [options.allowPaid] also use models that cost money (off by default)
 * @param {typeof fetch} [options.fetch]
 * @param {() => number} [options.now]
 * @param {() => number} [options.random]
 * @param {Function} [options.sleep]
 * @param {boolean} [options.pacing] false turns pacing off (tests)
 * @returns {{available: boolean, candidates: Array, generate: Function}}
 */
export const createImageService = ({sources, allowPaid = false, fetch: fetchImpl, now = Date.now, random = Math.random, sleep: sleepImpl = sleep, pacing = true}) => {
    const candidates = [];
    for (const free of [true, false]) {
        if (!free && !allowPaid) continue;
        for (const source of sources) {
            for (const m of source.imageModels || []) {
                if (!!m.free === free) candidates.push({source, model: m});
            }
        }
    }
    const cooldowns = new Map();
    const strikes = new Map();
    const key = c => `${c.source.id}/${c.model.model}`;
    // Pictures are slow and heavy: at most 2 at a time per computer and server, spaced ~2 s apart.
    const pacer = c => (pacing ? pacerFor(`image:${c.source.id}`, {minGapMs: 2000, maxGapMs: 30000, maxConcurrent: 2}) : null);
    return {
        available: candidates.length > 0,
        candidates: candidates.map(c => ({provider: c.source.id, model: c.model.model, free: !!c.model.free})),
        /**
         * @param {{prompt: string, aspect?: '1:1'|'4:3', signal?: AbortSignal,
         *   onFallback?: (from: string, error: AIError, to: string) => void}} request
         * @returns {Promise<{mimeType: string, data: string, provider: string, model: string}>}
         */
        async generate (request) {
            const ready = candidates.filter(c => (cooldowns.get(key(c)) || 0) <= now());
            const list = ready.length ? ready : candidates; // all resting: try anyway
            if (!list.length) throw new AIError('not_found', 'no picture model is available (no key for a provider that draws pictures)');
            let lastError;
            for (let i = 0; i < list.length; i++) {
                const c = list[i];
                const p = pacer(c);
                if (p) await p.acquire({now, sleep: sleepImpl, random, signal: request.signal});
                try {
                    const image = await generateImage({
                        baseUrl: c.source.baseUrl, apiKey: c.source.apiKey, fetch: fetchImpl, providerId: c.source.id
                    }, c.model, request);
                    cooldowns.delete(key(c));
                    strikes.delete(key(c));
                    if (p) p.ok();
                    return {...image, provider: c.source.id, model: c.model.model};
                } catch (e) {
                    if (!(e instanceof AIError) || e.code === 'aborted') throw e;
                    e.model = c.model.model;
                    lastError = e;
                    if (BUSY.includes(e.code)) {
                        // Busy: rest a random 15 s - 2 min, longer each time in a row; other computers do the same.
                        const strike = (strikes.get(key(c)) || 0) + 1;
                        strikes.set(key(c), strike);
                        if (p) p.busy();
                        cooldowns.set(key(c), now() + backoffDelay(strike - 1, {baseMs: 30000, capMs: 120000, random}));
                    } else {
                        cooldowns.set(key(c), now() + (COOLDOWN_MS[e.code] || COOLDOWN_MS.default));
                    }
                    if (i < list.length - 1 && request.onFallback) request.onFallback(key(c), e, key(list[i + 1]));
                } finally {
                    if (p) p.release();
                }
            }
            throw lastError;
        }
    };
};
