/**
 * One conversation between a child and the assistant about one project.
 *
 * A turn:
 *  1. reads the project now, and what the child changed by hand since the last turn,
 *  2. lets the model call tools on a DRAFT copy of the project (up to maxSteps model calls),
 *  3. ends with the model's answer (or a question for the child).
 * Then, in "ask" mode, the draft waits for accept()/reject(); in "auto" mode it is applied at once.
 * Every applied change keeps a checkpoint, so undo() can bring the previous project back.
 */
import {chatWithFallback, AIError} from '@minidev/ai-providers';
import {normalizeArgs} from './tools.js';

// "Done / I added / I made...": the model says it changed something.
const CLAIMS_DONE = /(^\s*(xong|đã xong|done)\b|mình (đã |vừa )?(thêm|tạo|làm|viết|sửa|đổi|cho)|\bi('ve| have)? (added|made|created|changed))/iu;
import {diffProjects, validateProject} from '@minidev/sb3-dsl';
import {buildSystemPrompt} from './prompt.js';
import {buildTurnMessage, estimateTokens, shrinkOldTurns, summarizeOldTurns, transcript} from './context.js';
import {getTool, toolDefinitions, pictureRequest} from './tools.js';
import {cloneState, readNotes} from './project-state.js';

const MAX_RESULT_CHARS = 12000;

const truncateResult = result => {
    const text = JSON.stringify(result);
    if (text.length <= MAX_RESULT_CHARS) return result;
    return {truncated: true, partial: text.slice(0, MAX_RESULT_CHARS)};
};

/**
 * @typedef {object} ProjectHost Where the child's project lives (the editor, or a test).
 * @property {() => Promise<{json: object, assets: object}>} getProject
 * @property {(state: {json: object, assets: object}) => Promise<void>} setProject
 */

export class AgentSession {
    /**
     * @param {object} options
     * @param {{chat: Function}} options.provider from @minidev/ai-providers
     * @param {string[]} options.models agent models, best first
     * @param {string[]} [options.helperModels] cheap models for summaries
     * @param {ProjectHost} options.host
     * @param {Function} [options.run] project runner (createVmRunner); without it run_project is not offered
     * @param {(description: string, kind: 'sprite'|'backdrop', options: {signal?: AbortSignal}) => Promise<object>} [options.makePicture]
     *   draws a costume with a picture model and returns {bytes, format, width, height}; without it, SVG only
     * @param {'ask'|'auto'} [options.mode] ask: changes wait for accept(); auto: applied at once
     * @param {'full'|'hint'} [options.helpLevel] hint: read-only tools, the child builds it
     * @param {string} [options.language] 'vi' or 'en'
     * @param {string} [options.childAge] for example '8-10'; the assistant adapts its words
     * @param {boolean} [options.pacing] false turns off the classroom request pacing (tests with fake providers)
     * @param {number} [options.maxSteps] model calls per turn
     * @param {number} [options.contextBudget] tokens before old turns are shrunk/summarized
     * @param {'low'|'medium'|'high'} [options.reasoning]
     * @param {(event: object) => void} [options.onEvent] progress events for the UI
     */
    constructor (options) {
        this.provider = options.provider;
        this.models = options.models;
        this.helperModels = options.helperModels || [];
        this.host = options.host;
        this.run = options.run;
        this.makePicture = options.makePicture;
        this.mode = options.mode || 'ask';
        this.helpLevel = options.helpLevel || 'full';
        this.language = options.language || 'vi';
        this.childAge = options.childAge || '8-12';
        this.pacing = options.pacing !== false;
        // Low temperature: steadier code, fewer slips to fix (nanobot uses 0.1 too).
        this.temperature = options.temperature === undefined ? 0.2 : options.temperature;
        this.maxSteps = options.maxSteps || 15;
        this.contextBudget = options.contextBudget || 60000;
        this.reasoning = options.reasoning;
        this.onEvent = options.onEvent || (() => {});

        this.messages = [];
        this.lastSnapshot = null; // project json as the assistant last left it
        this.pending = null; // {before, draft} waiting for accept/reject
        this.checkpoints = []; // [{label, state}]
        this.usage = {inputTokens: 0, outputTokens: 0, calls: 0};
    }

    emit (event) {
        try {
            this.onEvent(event);
        } catch (e) { /* the UI must not break the agent */ }
    }

    systemPrompt () {
        return buildSystemPrompt({
            language: this.language, helpLevel: this.helpLevel, canRun: !!this.run, canDraw: !!this.makePicture,
            childAge: this.childAge
        });
    }

    tools () {
        return toolDefinitions({readOnly: this.helpLevel === 'hint', canRun: !!this.run, canDraw: !!this.makePicture});
    }

    async compact (signal) {
        if (estimateTokens(this.messages) <= this.contextBudget) return;
        this.messages = shrinkOldTurns(this.messages);
        if (estimateTokens(this.messages) <= this.contextBudget) return;
        const summarize = async old => {
            if (!this.helperModels.length) throw new Error('no helper model');
            const res = await chatWithFallback(this.provider, {
                system: 'Summarize this conversation between a child and a coding assistant in at most 12 short lines: ' +
                    'what the child wants, what was built, decisions and open questions. Write in English.',
                messages: [{role: 'user', content: transcript(old)}],
                signal,
                timeoutMs: 30000
            }, this.helperModels, {pacing: this.pacing});
            return res.text;
        };
        try {
            this.messages = await summarizeOldTurns(this.messages, summarize);
            this.emit({type: 'compacted', method: 'summary'});
        } catch (e) {
            // No helper model (or it failed): drop the oldest turns instead.
            const starts = this.messages.map((m, i) => (m.meta && m.meta.turn ? i : -1)).filter(i => i >= 0);
            if (starts.length > 2) this.messages = this.messages.slice(starts[starts.length - 2]);
            this.emit({type: 'compacted', method: 'dropped'});
        }
    }

    /**
     * Runs one turn.
     * @param {string} request what the child typed
     * @param {{signal?: AbortSignal}} [options]
     * @returns {Promise<{text: string, question?: string, modified: boolean, changes: object|null,
     *   issues: Array, model: string|null, steps: number, stopped?: string}>}
     */
    async send (request, {signal} = {}) {
        if (this.pending) this.reject('The child started a new request without accepting your last changes.');

        const current = await this.host.getProject();
        const childDiff = this.lastSnapshot ? diffProjects(this.lastSnapshot, current.json) : null;
        const turnStart = this.messages.length;
        this.messages.push({
            role: 'user',
            content: buildTurnMessage(current, childDiff, readNotes(current), request, this.language),
            meta: {turn: true, request}
        });
        await this.compact(signal);

        let draft = cloneState(current);
        let modified = false;
        // What happened to scripts this turn (added / replaced which / removed), for the preview.
        const scriptLog = [];
        const ctx = {
            log: entry => scriptLog.push(entry),
            getDraft: () => draft,
            setDraft: next => {
                draft = next;
                modified = true;
            },
            run: this.run,
            makePicture: this.makePicture && (async (description, kind, {reference, role} = {}) => {
                this.emit({type: 'drawing', description, kind});
                return this.makePicture(description, kind, {signal, reference, role});
            }),
            emit: event => {
                if (event.type === 'plan') this.plan = event.items;
                this.emit(event);
            }
        };
        this.plan = null;

        let model = null;
        let nudged = false;
        let failedWrite = false; // a write this turn was refused (errors in the code)
        let text = '';
        let question;
        let steps = 0;
        let stopped;
        for (; steps < this.maxSteps; steps++) {
            if (signal && signal.aborted) {
                stopped = 'cancelled';
                break;
            }
            this.emit({type: 'thinking', step: steps + 1});
            let response;
            try {
                response = await chatWithFallback(this.provider, {
                    system: this.systemPrompt(),
                    messages: this.messages,
                    tools: this.tools(),
                    reasoning: this.reasoning,
                    temperature: this.temperature,
                    signal
                }, model ? [model] : this.models, {
                    pacing: this.pacing,
                    onRetry: (e, attempt, delayMs) => this.emit({type: 'retry', code: e.code, attempt, delayMs}),
                    onFallback: (from, e, to) => this.emit({type: 'fallback', from, to, code: e.code}),
                    // Free tiers allow few requests per minute: tell the child we are waiting, not stuck.
                    onWait: (seconds, reason) => this.emit({type: 'waiting', seconds, reason})
                });
            } catch (e) {
                if (e instanceof AIError && e.code === 'aborted') {
                    stopped = 'cancelled';
                    break;
                }
                // Remove the unfinished turn so the child can simply send the request again.
                this.messages = this.messages.slice(0, Math.min(turnStart, this.messages.length));
                this.emit({type: 'error', code: e.code || 'unknown', message: e.message});
                throw e;
            }
            model = response.model;
            this.usage.inputTokens += response.usage.inputTokens;
            this.usage.outputTokens += response.usage.outputTokens;
            this.usage.calls++;
            this.emit({type: 'usage', usage: {...this.usage}, model});

            this.messages.push({
                role: 'assistant',
                text: response.text,
                toolCalls: response.toolCalls,
                providerData: response.providerData
            });
            if (response.text) this.emit({type: 'message', text: response.text});
            if (!response.toolCalls.length) {
                // A model sometimes says "Done!" without having changed anything: remind it once to really do it.
                if (!modified && !nudged && (failedWrite || CLAIMS_DONE.test(response.text || ''))) {
                    nudged = true;
                    this.messages.push({role: 'user', content: failedWrite ?
                        '(Your code had errors, so NOTHING was added to the project. Fix the lines listed and call the tool again.)' :
                        '(You have not changed the project yet: nothing was added. ' +
                        'If the child asked for a change, make it now with the tools; otherwise just answer.)'});
                    continue;
                }
                text = response.text;
                break;
            }

            const results = [];
            let endTurn = false;
            // A reply given with the work ends the turn when everything went well: no extra step just to say "done".
            let reply = '';
            let clean = true;
            // Pictures take ~10 s each: start all the pictures of this response at once, then apply in order.
            ctx.prefetched = new Map();
            if (ctx.makePicture) {
                for (const call of response.toolCalls) {
                    const want = pictureRequest(call, draft);
                    if (want) {
                        ctx.prefetched.set(call.id, ctx.makePicture(want.description, want.kind, {reference: want.reference, role: want.role})
                            .catch(e => e));
                    }
                }
            }
            for (const call of response.toolCalls) {
                ctx.callId = call.id;
                call.args = normalizeArgs(call.name, call.args);
                const tool = getTool(call.name);
                this.emit({type: 'tool_start', name: call.name, args: call.args});
                let content;
                let isError = false;
                if (!tool || !this.tools().some(t => t.name === call.name)) {
                    content = {ok: false, error: `there is no tool "${call.name}" here`};
                    isError = true;
                } else if (call.args && call.args.__invalidJson) {
                    content = {ok: false, error: 'the arguments were not valid JSON; call the tool again'};
                    isError = true;
                } else {
                    try {
                        content = await tool.run(call.args || {}, ctx);
                        isError = content && content.ok === false;
                    } catch (e) {
                        content = {ok: false, error: e.message};
                        isError = true;
                    }
                }
                if (tool && tool.endsTurn) {
                    endTurn = true;
                    question = call.args && call.args.question;
                }
                if (isError || (content && content.warnings && content.warnings.length) || call.name === 'run_project') clean = false;
                // Only code the model may write here (not a tool hint mode does not offer).
                if (isError && tool && tool.modifies && this.tools().some(t => t.name === call.name)) failedWrite = true;
                if (call.args && typeof call.args.reply === 'string' && call.args.reply.trim()) reply = call.args.reply.trim();
                this.emit({type: 'tool_end', name: call.name, ok: !isError, result: content});
                results.push({toolCallId: call.id, name: call.name, content: truncateResult(content), isError});
            }
            this.messages.push({role: 'tool', results});
            if (endTurn) {
                text = question || '';
                break;
            }
            if (reply && clean) {
                text = reply;
                this.messages.push({role: 'assistant', text: reply, toolCalls: []});
                this.emit({type: 'message', text: reply});
                if (this.plan) this.emit({type: 'plan', items: this.plan.map(i => ({...i, done: true}))});
                break;
            }
        }
        if (steps >= this.maxSteps) {
            stopped = 'max_steps';
            text = text || (this.language === 'vi' ?
                'Mình đã làm nhiều bước rồi nên tạm dừng ở đây. Bạn bấm cờ xanh thử xem, rồi nói mình biết cần làm gì tiếp nhé!' :
                'I did a lot of steps, so I stopped here. Try the green flag and tell me what to do next!');
            // Close the turn so the next request starts cleanly.
            this.messages.push({role: 'assistant', text, toolCalls: []});
        }

        const changes = modified ? diffProjects(current.json, draft.json) : null;
        const issues = modified ? validateProject(draft.json).issues : [];
        if (modified && !changes.empty) {
            this.pending = {before: current, draft, scriptLog};
            if (this.mode === 'auto') await this.accept();
        } else {
            this.lastSnapshot = current.json;
        }
        const result = {
            text, question, modified: !!(modified && changes && !changes.empty), changes, issues, model,
            steps: steps + (stopped ? 0 : 1), stopped, scriptLog
        };
        this.emit({type: 'done', result});
        return result;
    }

    /** The draft waiting for the child's decision (ask mode), or null. */
    get pendingDraft () {
        return this.pending ? this.pending.draft : null;
    }

    /** The project as it was before the waiting draft (to restore after a preview), or null. */
    get pendingBefore () {
        return this.pending ? this.pending.before : null;
    }

    /** What the waiting draft does to scripts: [{type: 'added'|'replaced'|'removed', sprite, ids?, oldId?}]. */
    get pendingScriptLog () {
        return this.pending ? this.pending.scriptLog : [];
    }

    /** Applies the waiting draft to the child's project, keeping a checkpoint to undo. */
    async accept () {
        if (!this.pending) return false;
        const {before, draft} = this.pending;
        this.pending = null;
        this.checkpoints.push({label: `before turn ${this.usage.calls}`, state: before});
        await this.host.setProject(draft);
        this.lastSnapshot = draft.json;
        this.emit({type: 'applied'});
        return true;
    }

    /** Drops the waiting draft and tells the model next turn that it was not applied. */
    reject (reason = 'The child did not accept your last changes; they were NOT applied.') {
        if (!this.pending) return false;
        this.lastSnapshot = this.pending.before.json;
        this.pending = null;
        this.messages.push({role: 'user', content: `(${reason})`});
        this.messages.push({role: 'assistant', text: 'OK.', toolCalls: []});
        this.emit({type: 'rejected'});
        return true;
    }

    /** Puts back the project from before the last applied change. */
    async undo () {
        const checkpoint = this.checkpoints.pop();
        if (!checkpoint) return false;
        await this.host.setProject(checkpoint.state);
        this.lastSnapshot = checkpoint.state.json;
        this.messages.push({role: 'user', content: '(The child pressed Undo: your last changes were removed from the project.)'});
        this.messages.push({role: 'assistant', text: 'OK.', toolCalls: []});
        this.emit({type: 'undone'});
        return true;
    }
}
