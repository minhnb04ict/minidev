/**
 * Calling a list of models in order, and coping with busy or limited providers:
 * - a busy (503), slow (timeout), missing (404) or offline model hands over to the next model and is
 *   skipped for a while (cooldown);
 * - a model out of its daily quota is skipped until the quota resets (other models have their own);
 * - a rate-limited model (429) is skipped until its retry time; when every model is limited, we wait
 *   (and say so through onWait) instead of failing, up to maxWaitMs;
 * - free tiers allow few requests per minute ("limit: 5"); that limit is learned from the error and
 *   later requests are spaced out so the limit is not hit again.
 *
 * Use the returned `model` for the rest of a conversation: thought signatures and similar provider
 * data belong to the model that produced them.
 */
import {AIError} from './errors.js';

export const COOLDOWN_MS = 10 * 60 * 1000;
const MINUTE = 60 * 1000;

/** model -> {until, reason} */
const cooldowns = new Map();
/** model -> learned requests per minute */
const learnedLimits = new Map();
/** model -> timestamps of recent requests */
const recent = new Map();

export const resetCooldowns = () => {
    cooldowns.clear();
    learnedLimits.clear();
    recent.clear();
};

const sleep = (ms, signal) => new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
        signal.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new AIError('aborted', 'request cancelled'));
        }, {once: true});
    }
});

/** How long until the model may be called again (0 = now). */
const waitFor = (model, now) => {
    let wait = 0;
    const cd = cooldowns.get(model);
    if (cd && cd.until > now) wait = cd.until - now;
    const limit = learnedLimits.get(model);
    if (limit) {
        const times = (recent.get(model) || []).filter(t => t > now - MINUTE);
        recent.set(model, times);
        if (times.length >= limit) wait = Math.max(wait, times[times.length - limit] + MINUTE - now + 250);
    }
    return wait;
};

/** "limit: 5 ... per minute" in a rate-limit message. */
const parsePerMinuteLimit = message => {
    if (!/minute/i.test(message)) return null;
    const m = /limit:\s*(\d+)/i.exec(message);
    return m ? Number(m[1]) : null;
};

/**
 * @param {{chat: Function}} provider
 * @param {import('./types.js').ChatRequest} request Its `model` is ignored; `models` is used instead.
 * @param {string[]} models Models to try, best first.
 * @param {{maxWaitMs?: number, cooldownMs?: number, now?: () => number, sleep?: Function,
 *   onFallback?: (fromModel: string, error: AIError, toModel: string) => void,
 *   onWait?: (seconds: number, reason: string) => void,
 *   onRetry?: Function, retriesPerModel?: number}} [options]
 * @returns {Promise<import('./types.js').ChatResponse & {model: string}>}
 */
export const chatWithFallback = async (provider, request, models, options = {}) => {
    const {
        onFallback, onWait, onRetry,
        maxWaitMs = 75000,
        cooldownMs = COOLDOWN_MS,
        now = Date.now,
        sleep: sleepImpl = sleep,
        retriesPerModel = 1
    } = options;
    const list = models.filter(Boolean);
    if (!list.length) throw new AIError('bad_request', 'no model chosen for this provider');

    let lastError = null;
    let lastModel = null;
    const serverRetries = new Map();
    for (let attempt = 0; attempt < list.length * 3 + 3; attempt++) {
        // The first model that is free now; otherwise the one free soonest.
        const waits = list.map(m => waitFor(m, now()));
        let index = waits.findIndex(w => w === 0);
        if (index === -1) {
            const soonest = Math.min(...waits);
            if (soonest > maxWaitMs) break;
            index = waits.indexOf(soonest);
            if (onWait) onWait(Math.ceil(soonest / 1000), lastError ? lastError.code : 'rate_limit');
            await sleepImpl(soonest, request.signal);
        }
        const model = list[index];
        if (lastError && lastModel !== model && onFallback) onFallback(lastModel, lastError, model);
        lastModel = model;
        recent.set(model, [...(recent.get(model) || []), now()]);
        try {
            const response = await provider.chat({...request, model});
            cooldowns.delete(model);
            return {...response, model};
        } catch (e) {
            if (!(e instanceof AIError)) throw e;
            // Say which model failed, so the settings screen can show it.
            e.model = model;
            lastError = e;
            if (e.code === 'rate_limit') {
                const limit = parsePerMinuteLimit(e.message);
                if (limit) learnedLimits.set(model, limit);
                cooldowns.set(model, {until: now() + (e.retryAfter ? e.retryAfter * 1000 : MINUTE), reason: e.code});
            } else if (e.code === 'server' && (serverRetries.get(model) || 0) < retriesPerModel) {
                // One quick retry on the same model for a passing server hiccup.
                serverRetries.set(model, (serverRetries.get(model) || 0) + 1);
                if (onRetry) onRetry(e, serverRetries.get(model), 1000);
                await sleepImpl(1000, request.signal);
            } else if (e.code === 'quota') {
                // Free tiers count requests per day and per model: another model may still have some left.
                const until = now() + (e.retryAfter ? e.retryAfter * 1000 : 24 * 60 * MINUTE);
                cooldowns.set(model, {until, reason: e.code});
            } else if (['server', 'timeout', 'not_found', 'network'].includes(e.code)) {
                cooldowns.set(model, {until: now() + cooldownMs, reason: e.code});
            } else {
                throw e; // auth, bad_request, blocked, aborted: another model will not help
            }
        }
    }
    if (lastError) throw lastError;
    // Every model is resting from an earlier failure: report why, so the UI can explain it.
    const reasons = list.map(m => cooldowns.get(m)).filter(Boolean);
    if (reasons.length && reasons.every(r => r.reason === 'quota')) {
        throw new AIError('quota', 'every model has used up its quota for now (free tiers reset daily)');
    }
    const waitSeconds = Math.ceil(Math.min(...list.map(m => waitFor(m, now()))) / 1000);
    throw new AIError(reasons.some(r => r.reason === 'rate_limit') ? 'rate_limit' : 'server',
        `no model is available right now; try again in about ${waitSeconds} s`, {retryAfter: waitSeconds});
};
