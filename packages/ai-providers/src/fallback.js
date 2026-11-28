/**
 * Try a list of models in order: busy (503), slow (timeout), rate-limited or retired (404) models
 * hand over to the next one. A model that failed that way is skipped for a while (cooldown), so the
 * next request does not wait for it again.
 *
 * Use the returned `model` for the rest of the conversation: thought signatures and similar
 * provider data belong to the model that produced them.
 */
import {AIError, withRetry} from './errors.js';

const HAND_OVER = new Set(['server', 'timeout', 'rate_limit', 'not_found', 'network']);
export const COOLDOWN_MS = 10 * 60 * 1000;

/** model -> time (ms) until which it is skipped. Shared by all providers in this page/process. */
const cooldowns = new Map();

export const resetCooldowns = () => cooldowns.clear();

const coolingDown = (model, now) => (cooldowns.get(model) || 0) > now;

/**
 * @param {{chat: Function}} provider
 * @param {import('./types.js').ChatRequest} request Its `model` is ignored; `models` is used instead.
 * @param {string[]} models Models to try, best first.
 * @param {{retriesPerModel?: number, cooldownMs?: number, now?: () => number,
 *   onFallback?: (fromModel: string, error: AIError, toModel: string) => void,
 *   onRetry?: Function}} [options]
 * @returns {Promise<import('./types.js').ChatResponse & {model: string}>}
 */
export const chatWithFallback = async (provider, request, models, options = {}) => {
    const {retriesPerModel = 1, onFallback, onRetry, cooldownMs = COOLDOWN_MS, now = Date.now} = options;
    const all = models.filter(Boolean);
    if (!all.length) throw new AIError('bad_request', 'no model chosen for this provider');
    // Models in cooldown go last, so they are still tried if nothing else works.
    const list = [...all.filter(m => !coolingDown(m, now())), ...all.filter(m => coolingDown(m, now()))];
    let lastError;
    for (let i = 0; i < list.length; i++) {
        const model = list[i];
        try {
            const response = await withRetry(() => provider.chat({...request, model}), {
                retries: retriesPerModel,
                signal: request.signal,
                maxDelayMs: 10000,
                // A model that timed out once will most likely time out again: move on instead.
                shouldRetry: e => e.code !== 'timeout',
                onRetry
            });
            cooldowns.delete(model);
            return {...response, model};
        } catch (e) {
            lastError = e;
            const handOver = e instanceof AIError && HAND_OVER.has(e.code);
            if (handOver) cooldowns.set(model, now() + cooldownMs);
            if (!handOver || i === list.length - 1) throw e;
            if (onFallback) onFallback(model, e, list[i + 1]);
        }
    }
    throw lastError;
};
