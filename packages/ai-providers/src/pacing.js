/**
 * Keeping a classroom of 35-50 computers from flooding one AI server.
 *
 * Every computer runs this on its own (there is no shared server), so the spreading comes from
 * randomness and from backing off when the server says it is busy:
 * - start jitter: the first request after a quiet moment waits a random 0-2 s, so a class that
 *   presses "Send" together reaches the server spread over a couple of seconds;
 * - spacing: requests from one computer start at least ~1 s apart (random 0.75-1.25x), never more
 *   than 2 at a time;
 * - adaptive: each "busy" or "too many requests" answer doubles the spacing (up to 20 s); each
 *   success brings it back down slowly. A busy server therefore gets less traffic from every
 *   computer, and the traffic comes back gradually instead of all at once;
 * - backoff: waiting after an error grows exponentially with random "jitter" (see backoffDelay),
 *   so computers that failed together do not retry together.
 */

/**
 * Random exponential backoff ("equal jitter"): between half and all of min(cap, base * 2^attempt).
 * @param {number} attempt 0 for the first retry
 * @param {{baseMs: number, capMs: number, random?: () => number}} options
 * @returns {number} milliseconds
 */
export const backoffDelay = (attempt, {baseMs, capMs, random = Math.random}) => {
    const full = Math.min(capMs, baseMs * (2 ** Math.max(0, attempt)));
    return Math.round((full / 2) + (random() * full / 2));
};

/**
 * Waiting the server asked for (Retry-After), plus a random extra so computers do not come back
 * at the same second: up to half of it, at most 30 s.
 * @param {number} ms
 * @param {() => number} [random]
 */
export const spreadOut = (ms, random = Math.random) => Math.round(ms + (random() * Math.min(ms / 2, 30000)));

export const PACING_DEFAULTS = {
    minGapMs: 1000,
    maxGapMs: 20000,
    startJitterMs: 2000,
    idleMs: 15000,
    maxConcurrent: 2
};

export class Pacer {
    /** @param {Partial<typeof PACING_DEFAULTS>} [options] */
    constructor (options = {}) {
        Object.assign(this, PACING_DEFAULTS, options);
        this.gap = this.minGapMs;
        this.lastStart = -Infinity;
        this.active = 0;
        this.queue = [];
    }

    /**
     * Waits for this computer's turn to send a request. Call release() when the request is over.
     * @param {{now: () => number, sleep: (ms: number, signal?: AbortSignal) => Promise<void>,
     *   random: () => number, signal?: AbortSignal}} clock
     * @returns {Promise<number>} how long it waited (ms)
     */
    async acquire ({now, sleep, random, signal}) {
        if (this.active >= this.maxConcurrent) await new Promise(resolve => this.queue.push(resolve));
        this.active++;
        try {
            const t = now();
            const wait = t - this.lastStart > this.idleMs ?
                random() * this.startJitterMs :
                Math.max(0, this.lastStart + (this.gap * (0.75 + (random() * 0.5))) - t);
            // Book the start time before sleeping, so a second request waits after this one.
            this.lastStart = t + wait;
            if (wait > 0) await sleep(Math.round(wait), signal);
            return wait;
        } catch (e) {
            this.release();
            throw e;
        }
    }

    release () {
        this.active = Math.max(0, this.active - 1);
        const next = this.queue.shift();
        if (next) next();
    }

    /** The server is busy or limiting us: send less often. */
    busy () {
        this.gap = Math.min(this.maxGapMs, this.gap * 2);
    }

    /** A request went well: slowly back to normal. */
    ok () {
        this.gap = Math.max(this.minGapMs, this.gap * 0.8);
    }
}

/** One pacer per provider connection (all requests of this computer to that server share it). */
let pacers = new WeakMap();
const named = new Map();

/**
 * @param {object|string} owner a provider object, or a name (for example "image:agnes")
 * @param {Partial<typeof PACING_DEFAULTS>} [options] used when the pacer is first made
 * @returns {Pacer}
 */
export const pacerFor = (owner, options) => {
    if (typeof owner === 'string') {
        if (!named.has(owner)) named.set(owner, new Pacer(options));
        return named.get(owner);
    }
    if (!pacers.has(owner)) pacers.set(owner, new Pacer(options));
    return pacers.get(owner);
};

export const resetPacers = () => {
    pacers = new WeakMap();
    named.clear();
};
