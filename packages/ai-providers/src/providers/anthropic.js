/**
 * Anthropic Messages API (Claude).
 */
import {errorFromResponse, requestSignal, safeFetch} from '../errors.js';

const DEFAULT_BASE_URL = 'https://api.anthropic.com';

const userBlocks = content => {
    if (typeof content === 'string') return [{type: 'text', text: content}];
    return content.map(part => (part.type === 'image' ?
        {type: 'image', source: {type: 'base64', media_type: part.mimeType, data: part.data}} :
        {type: 'text', text: part.text}));
};

const stringify = content => (typeof content === 'string' ? content : JSON.stringify(content));

export const toAnthropicMessages = messages => messages.map(message => {
    if (message.role === 'user') return {role: 'user', content: userBlocks(message.content)};
    if (message.role === 'assistant') {
        // Keep the model's own blocks (thinking blocks must be sent back unchanged).
        if (message.providerData && message.providerData.anthropic) {
            return {role: 'assistant', content: message.providerData.anthropic.content};
        }
        const content = [];
        if (message.text) content.push({type: 'text', text: message.text});
        for (const c of message.toolCalls || []) content.push({type: 'tool_use', id: c.id, name: c.name, input: c.args || {}});
        return {role: 'assistant', content};
    }
    return {
        role: 'user',
        content: message.results.map(r => ({
            type: 'tool_result', tool_use_id: r.toolCallId, content: stringify(r.content), is_error: !!r.isError
        }))
    };
});

const FINISH = {end_turn: 'stop', tool_use: 'tool_calls', max_tokens: 'length', refusal: 'blocked', stop_sequence: 'stop'};

export const fromAnthropicResponse = json => {
    const content = json.content || [];
    const toolCalls = content.filter(b => b.type === 'tool_use').map(b => ({id: b.id, name: b.name, args: b.input || {}}));
    const text = content.filter(b => b.type === 'text').map(b => b.text).join('');
    const usage = json.usage || {};
    return {
        text,
        toolCalls,
        finishReason: toolCalls.length ? 'tool_calls' : (FINISH[json.stop_reason] || 'other'),
        usage: {inputTokens: usage.input_tokens || 0, outputTokens: usage.output_tokens || 0},
        providerData: {anthropic: {content}}
    };
};

/**
 * @param {{apiKey: string, baseUrl?: string, fetch?: typeof fetch, browser?: boolean}} options
 *   browser: set when calling straight from a web page (the user's own key, BYOK).
 */
export const createAnthropicProvider = ({apiKey, baseUrl = DEFAULT_BASE_URL, fetch: fetchImpl = globalThis.fetch, browser = false}) => {
    const base = baseUrl.replace(/\/$/, '');
    const headers = {'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01'};
    if (browser) headers['anthropic-dangerous-direct-browser-access'] = 'true';

    return {
        type: 'anthropic',

        /** @param {import('../types.js').ChatRequest} request */
        async chat (request) {
            const body = {
                model: request.model,
                max_tokens: request.maxOutputTokens || 4096,
                messages: toAnthropicMessages(request.messages)
            };
            if (request.system) body.system = request.system;
            if (request.tools && request.tools.length) {
                body.tools = request.tools.map(t => ({name: t.name, description: t.description, input_schema: t.parameters}));
            }
            if (request.temperature !== undefined) body.temperature = request.temperature;
            const response = await safeFetch(fetchImpl, `${base}/v1/messages`, {
                method: 'POST', headers, body: JSON.stringify(body), signal: requestSignal(request.signal, request.timeoutMs)
            }, 'anthropic', apiKey);
            if (!response.ok) throw await errorFromResponse(response, 'anthropic', apiKey);
            return fromAnthropicResponse(await response.json());
        },

        async listModels ({signal} = {}) {
            const response = await safeFetch(fetchImpl, `${base}/v1/models`, {headers, signal: requestSignal(signal, 30000)}, 'anthropic', apiKey);
            if (!response.ok) throw await errorFromResponse(response, 'anthropic', apiKey);
            const json = await response.json();
            return (json.data || []).map(m => ({id: m.id, name: m.display_name || m.id}));
        }
    };
};
