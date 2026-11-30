import {createGeminiProvider} from './providers/gemini.js';
import {createOpenAICompatibleProvider} from './providers/openai-compatible.js';
import {createAnthropicProvider} from './providers/anthropic.js';
import {getPreset} from './presets.js';
import {AIError} from './errors.js';

export {AIError, redact, withRetry} from './errors.js';

/**
 * True when a "model name" is really an API key (pasted into the wrong box, or filled in by the browser).
 * @param {string} value
 * @param {string} [apiKey]
 * @returns {boolean}
 */
export const looksLikeApiKey = (value, apiKey) => {
    const v = String(value || '').trim();
    if (!v) return false;
    if (apiKey && v === apiKey.trim()) return true;
    return /^(sk-|sk_|AIza|key-|xai-|gsk_)/.test(v) || (v.length >= 40 && !/[\s/:]/.test(v) && !/^[a-z]/.test(v));
};
export {PRESETS, getPreset} from './presets.js';
export {chatWithFallback, resetCooldowns} from './fallback.js';
export {generateImage, createImageService} from './images.js';
export {Pacer, pacerFor, backoffDelay, spreadOut, PACING_DEFAULTS} from './pacing.js';
export {createGeminiProvider, createOpenAICompatibleProvider, createAnthropicProvider};

/**
 * Creates a provider from user settings.
 * @param {{preset?: string, type?: string, baseUrl?: string, apiKey?: string, fetch?: typeof fetch, browser?: boolean}} settings
 *   preset: an id from PRESETS (fills in type and baseUrl); type/baseUrl override it.
 * @returns {{type: string, chat: Function, listModels: Function}}
 */
export const createProvider = settings => {
    const preset = settings.preset ? getPreset(settings.preset) : null;
    if (settings.preset && !preset) throw new AIError('bad_request', `unknown provider "${settings.preset}"`);
    const type = settings.type || (preset && preset.type);
    const baseUrl = settings.baseUrl || (preset && preset.baseUrl);
    const needsKey = preset ? preset.needsKey : type !== 'openai-compatible';
    if (needsKey && !settings.apiKey) throw new AIError('auth', 'an API key is needed for this provider');
    const common = {apiKey: settings.apiKey, fetch: settings.fetch};
    if (type === 'gemini') return createGeminiProvider({...common, baseUrl});
    if (type === 'anthropic') return createAnthropicProvider({...common, baseUrl, browser: settings.browser});
    if (type === 'openai-compatible') {
        if (!baseUrl) throw new AIError('bad_request', 'a base URL is needed for this provider');
        return createOpenAICompatibleProvider({...common, baseUrl, name: (preset && preset.id) || 'openai-compatible'});
    }
    throw new AIError('bad_request', `unknown provider type "${type}"`);
};

/**
 * Models worth offering for Devi: those that can call tools (when the provider tells), free ones first.
 * @param {Array<{id: string, tools?: boolean, free?: boolean}>} models from listModels()
 * @returns {Array<{id: string, tools?: boolean, free?: boolean}>}
 */
export const modelsForAssistant = models => models
    .filter(m => m.tools !== false)
    .filter(m => !/(embed|tts|whisper|image|video|audio|transcribe|moderation|dall-e|lyria|robotics|computer-use)/i.test(m.id))
    .sort((a, b) => (Number(!!b.free) - Number(!!a.free)) || a.id.localeCompare(b.id));
