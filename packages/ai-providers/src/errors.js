/**
 * Errors with a code the UI can turn into a child-friendly message, and with API keys removed.
 */

/** @typedef {'auth'|'rate_limit'|'quota'|'bad_request'|'not_found'|'blocked'|'network'|'server'|'timeout'|'aborted'} AIErrorCode */

export class AIError extends Error {
    /**
     * @param {AIErrorCode} code
     * @param {string} message
     * @param {{status?: number, retryAfter?: number, provider?: string}} [details]
     */
    constructor (code, message, details = {}) {
        super(message);
        this.name = 'AIError';
        this.code = code;
        this.status = details.status;
        this.retryAfter = details.retryAfter;
        this.provider = details.provider;
    }

    get retryable () {
        return this.code === 'rate_limit' || this.code === 'server' || this.code === 'network' || this.code === 'timeout';
    }
}

/** Removes the key (and anything that looks like one) from text that may be shown or logged. */
export const redact = (text, apiKey) => {
    let out = String(text);
    if (apiKey && apiKey.length >= 8) out = out.split(apiKey).join('[key]');
    return out.replace(/\b(sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,})\b/g, '[key]');
};

const parseRetryAfter = (headers, body) => {
    const header = headers && headers.get && headers.get('retry-after');
    if (header && !Number.isNaN(Number(header))) return Number(header);
    // Gemini puts it in the error details: "retryDelay": "17s"
    const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body || '');
    return m ? Math.ceil(Number(m[1])) : undefined;
};

/**
 * Turns a failed HTTP response into an AIError.
 * @param {Response} response
 * @param {string} provider
 * @param {string} [apiKey]
 */
export const errorFromResponse = async (response, provider, apiKey) => {
    const body = await response.text().catch(() => '');
    let message = body;
    try {
        const json = JSON.parse(body);
        message = (json.error && (json.error.message || json.error.type)) || json.message || body;
    } catch (e) { /* not JSON */ }
    message = redact(String(message).slice(0, 500), apiKey);
    const status = response.status;
    const details = {status, provider, retryAfter: parseRetryAfter(response.headers, body)};
    // Gemini answers 400 for a wrong key; it is still a key problem.
    if (status === 400 && /api key not valid|API_KEY_INVALID|invalid api key/i.test(message)) {
        return new AIError('auth', message, details);
    }
    // A model this account may not use (Agnes: "not available for your current group"): another model may work.
    if ((status === 403 || status === 400) && /not available for|model_not_found|no access to model|does not have access to( the)? model|model .* (does not exist|not found)/i.test(message)) {
        return new AIError('not_found', message, details);
    }
    // Some providers (Agnes) answer 403 when the account has no balance; that is a quota problem, not a wrong key.
    if (status === 403 && /quota|insufficient|balance|credit/i.test(message)) return new AIError('quota', message, details);
    if (status === 401 || status === 403) return new AIError('auth', message, details);
    if (status === 404) return new AIError('not_found', message, details);
    if (status === 429) {
        // Out of money/credits is not worth retrying; a per-minute limit is.
        // A daily free-tier limit will not reset by waiting a minute.
        const daily = /per ?day|PerDay|daily/i.test(message);
        const quota = daily || (/quota|billing|credit|insufficient/i.test(message) && !details.retryAfter);
        return new AIError(quota ? 'quota' : 'rate_limit', message, details);
    }
    if (status === 402) return new AIError('quota', message, details);
    if (status >= 500) return new AIError('server', message, details);
    return new AIError('bad_request', message, details);
};

export const DEFAULT_TIMEOUT_MS = 90000;

/**
 * A signal that fires when the caller cancels or when the time runs out.
 * @param {AbortSignal} [signal]
 * @param {number} [timeoutMs]
 */
export const requestSignal = (signal, timeoutMs = DEFAULT_TIMEOUT_MS) => {
    if (typeof AbortSignal.timeout === 'function' && typeof AbortSignal.any === 'function') {
        const timeout = AbortSignal.timeout(timeoutMs);
        return signal ? AbortSignal.any([signal, timeout]) : timeout;
    }
    // Older browsers: the same with a controller.
    const controller = new AbortController();
    const timer = setTimeout(() => {
        const error = new Error('request timed out');
        error.name = 'TimeoutError';
        controller.abort(error);
    }, timeoutMs);
    if (signal) {
        if (signal.aborted) controller.abort(signal.reason);
        else signal.addEventListener('abort', () => controller.abort(signal.reason), {once: true});
    }
    controller.signal.addEventListener('abort', () => clearTimeout(timer), {once: true});
    return controller.signal;
};

/** Wraps fetch so network failures and aborts become AIErrors. */
export const safeFetch = async (fetchImpl, url, init, provider, apiKey) => {
    try {
        return await fetchImpl(url, init);
    } catch (e) {
        if (e && e.name === 'AbortError') throw new AIError('aborted', 'request cancelled', {provider});
        if (e && e.name === 'TimeoutError') throw new AIError('timeout', 'request timed out', {provider});
        throw new AIError('network', redact(e && e.message ? e.message : String(e), apiKey), {provider});
    }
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

/**
 * Retries rate limits, server errors and network errors with backoff.
 * @template T
 * @param {() => Promise<T>} fn
 * @param {{retries?: number, baseDelayMs?: number, maxDelayMs?: number, signal?: AbortSignal,
 *   shouldRetry?: (error: AIError) => boolean,
 *   onRetry?: (error: AIError, attempt: number, delayMs: number) => void}} [options]
 * @returns {Promise<T>}
 */
export const withRetry = async (fn, options = {}) => {
    const {retries = 2, baseDelayMs = 1000, maxDelayMs = 30000, signal, onRetry, shouldRetry = () => true, random = Math.random} = options;
    for (let attempt = 0; ; attempt++) {
        try {
            return await fn();
        } catch (e) {
            if (!(e instanceof AIError) || !e.retryable || attempt >= retries || !shouldRetry(e)) throw e;
            // Random "jitter": computers that failed together do not retry together.
            const full = Math.min(maxDelayMs, e.retryAfter ? e.retryAfter * 1000 : baseDelayMs * (2 ** attempt));
            const delay = e.retryAfter ? Math.min(maxDelayMs, Math.round(full * (1 + (random() * 0.5)))) : Math.round((full / 2) + (random() * full / 2));
            if (onRetry) onRetry(e, attempt + 1, delay);
            await sleep(delay, signal);
        }
    }
};
