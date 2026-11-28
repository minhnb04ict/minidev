/**
 * Any API that speaks OpenAI's Chat Completions format:
 * OpenAI, Agnes AI, OpenRouter, Groq, DeepSeek, Mistral, Ollama, LM Studio...
 */
import {errorFromResponse, requestSignal, safeFetch} from '../errors.js';

const contentFor = content => {
    if (typeof content === 'string') return content;
    return content.map(part => (part.type === 'image' ?
        {type: 'image_url', image_url: {url: `data:${part.mimeType};base64,${part.data}`}} :
        {type: 'text', text: part.text}));
};

const stringify = content => (typeof content === 'string' ? content : JSON.stringify(content));

/** Our messages (plus the system prompt) -> OpenAI "messages". */
export const toOpenAIMessages = (system, messages) => {
    const out = [];
    if (system) out.push({role: 'system', content: system});
    for (const message of messages) {
        if (message.role === 'user') {
            out.push({role: 'user', content: contentFor(message.content)});
        } else if (message.role === 'assistant') {
            const msg = {role: 'assistant', content: message.text || null};
            if (message.toolCalls && message.toolCalls.length) {
                msg.tool_calls = message.toolCalls.map(c => ({
                    id: c.id, type: 'function', function: {name: c.name, arguments: JSON.stringify(c.args || {})}
                }));
            }
            out.push(msg);
        } else {
            for (const r of message.results) {
                out.push({
                    role: 'tool',
                    tool_call_id: r.toolCallId,
                    content: r.isError ? `Error: ${stringify(r.content)}` : stringify(r.content)
                });
            }
        }
    }
    return out;
};

const parseArgs = text => {
    if (!text) return {};
    try {
        const parsed = JSON.parse(text);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
        // The model wrote broken JSON; the agent reports it back as a tool error.
        return {__invalidJson: text};
    }
};

const FINISH = {stop: 'stop', tool_calls: 'tool_calls', length: 'length', content_filter: 'blocked'};

export const fromOpenAIResponse = json => {
    const choice = (json.choices && json.choices[0]) || {};
    const message = choice.message || {};
    const toolCalls = (message.tool_calls || []).map((c, i) => ({
        id: c.id || `call_${i}`,
        name: c.function && c.function.name,
        args: parseArgs(c.function && c.function.arguments)
    }));
    let text = message.content || '';
    if (Array.isArray(text)) text = text.map(p => p.text || '').join('');
    const usage = json.usage || {};
    return {
        text,
        toolCalls,
        finishReason: toolCalls.length ? 'tool_calls' : (FINISH[choice.finish_reason] || 'other'),
        usage: {inputTokens: usage.prompt_tokens || 0, outputTokens: usage.completion_tokens || 0}
    };
};

/**
 * @param {{apiKey?: string, baseUrl: string, fetch?: typeof fetch, headers?: object, name?: string}} options
 *   apiKey may be empty for local servers (Ollama, LM Studio).
 */
export const createOpenAICompatibleProvider = ({
    apiKey, baseUrl, fetch: fetchImpl = globalThis.fetch, headers: extraHeaders = {}, name = 'openai-compatible'
}) => {
    const base = baseUrl.replace(/\/$/, '');
    const headers = {'content-type': 'application/json', ...extraHeaders};
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;

    return {
        type: 'openai-compatible',

        /** @param {import('../types.js').ChatRequest} request */
        async chat (request) {
            const body = {
                model: request.model,
                messages: toOpenAIMessages(request.system, request.messages)
            };
            if (request.tools && request.tools.length) {
                body.tools = request.tools.map(t => ({
                    type: 'function', function: {name: t.name, description: t.description, parameters: t.parameters}
                }));
            }
            if (request.temperature !== undefined) body.temperature = request.temperature;
            if (request.maxOutputTokens) body.max_tokens = request.maxOutputTokens;
            if (request.reasoning) body.reasoning_effort = request.reasoning;
            const response = await safeFetch(fetchImpl, `${base}/chat/completions`, {
                method: 'POST', headers, body: JSON.stringify(body), signal: requestSignal(request.signal, request.timeoutMs)
            }, name, apiKey);
            if (!response.ok) throw await errorFromResponse(response, name, apiKey);
            return fromOpenAIResponse(await response.json());
        },

        async listModels ({signal} = {}) {
            const response = await safeFetch(fetchImpl, `${base}/models`, {headers, signal: requestSignal(signal, 30000)}, name, apiKey);
            if (!response.ok) throw await errorFromResponse(response, name, apiKey);
            const json = await response.json();
            return (json.data || []).map(m => {
                const params = m.supported_parameters;
                const pricing = m.pricing || {};
                return {
                    id: m.id,
                    name: m.name || m.id,
                    // Known only when the provider says (OpenRouter); undefined otherwise.
                    tools: Array.isArray(params) ? params.includes('tools') : undefined,
                    free: /:free$/.test(m.id) || (pricing.prompt === '0' && pricing.completion === '0') || undefined
                };
            });
        }
    };
};
