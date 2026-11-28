/**
 * Providers MiniDev offers in its AI settings. This is data, not code: model names change often,
 * so update this file (not the adapters) when a provider renames or retires a model.
 *
 * models.agent:  models that drive the assistant (need tool calling), best first. The next one is
 *                used when the first is busy, too slow or retired (see chatWithFallback).
 * models.helper: cheaper models for small jobs (moderation, naming...), best first.
 * Empty list = the user picks a model from the provider's model list.
 * reasoning:     default thinking level sent to the provider ('low' keeps Gemini 3 fast).
 *
 * Checked 2026-11-28 with a real Gemini key: gemini-flash-latest (3.8) answered 503 "high demand",
 * gemini-3.5-flash with thinkingLevel low answered in ~4 s, gemini-flash-lite-latest in ~1 s;
 * gemini-2.5-* are "no longer available to new users".
 *
 * status: 'tested' (MiniDev's tests passed with it), 'untested', or 'not-recommended'.
 *
 * Free first: models with a free tier or free trial come before paid ones, so a family without a
 * paid plan still gets an assistant. The first agent model is shown pre-filled in the settings.
 * discoverFreeModels: when the assistant starts, also add the provider's current free models that can
 *                call tools (the free list changes often; OpenRouter).
 * imageModels:   models that draw pictures, {model, api, free}; see images.js.
 */
export const PRESETS = [
    {
        id: 'gemini',
        name: 'Google Gemini',
        type: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        keyUrl: 'https://aistudio.google.com/apikey',
        needsKey: true,
        free: true,
        // Best quality first; Flash-Lite next (fast, its own free quota); the newest "latest" alias last
        // (often overloaded, but it keeps MiniDev working when pinned models retire).
        // Free tier seen on 2026-11-28: gemini-3.5-flash 5 requests/minute and 20/day.
        models: {
            agent: ['gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-flash-latest'],
            helper: ['gemini-flash-lite-latest']
        },
        reasoning: 'low',
        // No free tier for pictures ("limit: 0" on 2026-11-28): only with a paid Google plan.
        imageModels: [
            {model: 'gemini-2.5-flash-image', api: 'gemini', free: false},
            {model: 'gemini-3.1-flash-image', api: 'gemini', free: false}
        ],
        capabilities: {tools: true, vision: true},
        status: 'tested',
        notes: 'Free tier available. On the free tier Google may use requests to improve its products.'
    },
    {
        id: 'agnes',
        name: 'Agnes AI',
        type: 'openai-compatible',
        baseUrl: 'https://apihub.agnes-ai.com/v1',
        keyUrl: 'https://www.agnes-ai.com/',
        needsKey: true,
        free: false,
        // Free trial models first (2026-11-28: agnes-3.0-flash and agnes-2.5-flash work and call tools);
        // agnes-3.0-pro needs a paid balance ("Insufficient user quota").
        models: {agent: ['agnes-3.0-flash', 'agnes-2.5-flash', 'agnes-3.0-pro'], helper: ['agnes-3.0-flash']},
        // All three draw pictures on the free trial (2.5 Flash fastest, ~10 s).
        imageModels: [
            {model: 'agnes-image-2.5-flash', api: 'agnes', free: true},
            {model: 'agnes-image-2.1-flash', api: 'agnes', free: true},
            {model: 'agnes-image-2.0-flash', api: 'agnes', free: true}
        ],
        capabilities: {tools: true, vision: true},
        status: 'tested',
        notes: 'Tool calling works on agnes-3.0-flash (tested). Pro models need a balance.'
    },
    {
        id: 'openai',
        name: 'OpenAI',
        type: 'openai-compatible',
        baseUrl: 'https://api.openai.com/v1',
        keyUrl: 'https://platform.openai.com/api-keys',
        needsKey: true,
        free: false,
        models: {agent: [], helper: []},
        capabilities: {tools: true, vision: true},
        status: 'untested'
    },
    {
        id: 'anthropic',
        name: 'Anthropic Claude',
        type: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        keyUrl: 'https://console.anthropic.com/settings/keys',
        needsKey: true,
        free: false,
        models: {agent: ['claude-sonnet-5-5'], helper: ['claude-haiku-5-5']},
        capabilities: {tools: true, vision: true},
        status: 'untested'
    },
    {
        id: 'openrouter',
        name: 'OpenRouter',
        type: 'openai-compatible',
        baseUrl: 'https://openrouter.ai/api/v1',
        keyUrl: 'https://openrouter.ai/keys',
        needsKey: true,
        free: true,
        // "openrouter/free" picks a free model for each request (supports tools).
        models: {agent: ['openrouter/free'], helper: ['openrouter/free']},
        discoverFreeModels: true,
        // No free picture model on OpenRouter (2026-11-28).
        imageModels: [
            {model: 'google/gemini-2.5-flash-image', api: 'chat-image', free: false},
            {model: 'openai/gpt-5-image-mini', api: 'chat-image', free: false}
        ],
        capabilities: {tools: true, vision: true},
        status: 'untested',
        notes: 'Many models, some free (with low rate limits). Pick one that supports tools.'
    },
    {
        id: 'custom',
        name: 'Other (OpenAI-compatible)',
        type: 'openai-compatible',
        baseUrl: '',
        needsKey: true,
        free: false,
        models: {agent: [], helper: []},
        capabilities: {tools: true, vision: false},
        status: 'untested'
    }
];

export const getPreset = id => PRESETS.find(p => p.id === id);
