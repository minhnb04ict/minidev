/**
 * Google Gemini (Generative Language API, the API behind AI Studio keys).
 * https://ai.google.dev/api/generate-content
 */
import {AIError, errorFromResponse, requestSignal, safeFetch} from '../errors.js';

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

const toolResponse = content => (
    content && typeof content === 'object' && !Array.isArray(content) ? content : {result: content}
);

const userParts = content => {
    if (typeof content === 'string') return [{text: content}];
    return content.map(part => (part.type === 'image' ?
        {inlineData: {mimeType: part.mimeType, data: part.data}} :
        {text: part.text}));
};

/** Our messages -> Gemini "contents". */
export const toGeminiContents = messages => messages.map(message => {
    if (message.role === 'user') return {role: 'user', parts: userParts(message.content)};
    if (message.role === 'assistant') {
        // Gemini 3 needs its own parts back (they carry thought signatures for tool calls).
        if (message.providerData && message.providerData.gemini) {
            return {role: 'model', parts: message.providerData.gemini.parts};
        }
        const parts = [];
        if (message.text) parts.push({text: message.text});
        for (const call of message.toolCalls || []) {
            parts.push({functionCall: {name: call.name, args: call.args}});
        }
        return {role: 'model', parts};
    }
    // role: 'tool'
    return {
        role: 'user',
        parts: message.results.map(r => ({
            functionResponse: {
                name: r.name,
                response: r.isError ? {error: toolResponse(r.content)} : toolResponse(r.content)
            }
        }))
    };
});

const FINISH = {STOP: 'stop', MAX_TOKENS: 'length', SAFETY: 'blocked', PROHIBITED_CONTENT: 'blocked', BLOCKLIST: 'blocked'};

/** Gemini response -> ChatResponse. */
export const fromGeminiResponse = json => {
    if (!json.candidates || !json.candidates.length) {
        const reason = json.promptFeedback && json.promptFeedback.blockReason;
        throw new AIError('blocked', reason ? `request blocked: ${reason}` : 'no answer from the model', {provider: 'gemini'});
    }
    const candidate = json.candidates[0];
    const parts = (candidate.content && candidate.content.parts) || [];
    const toolCalls = [];
    let text = '';
    parts.forEach((part, i) => {
        if (part.functionCall) {
            toolCalls.push({
                id: part.functionCall.id || `call_${i}`,
                name: part.functionCall.name,
                args: part.functionCall.args || {}
            });
        } else if (part.text && !part.thought) {
            text += part.text;
        }
    });
    const usage = json.usageMetadata || {};
    let finishReason = FINISH[candidate.finishReason] || (candidate.finishReason ? 'other' : 'stop');
    if (toolCalls.length) finishReason = 'tool_calls';
    return {
        text,
        toolCalls,
        finishReason,
        usage: {
            inputTokens: usage.promptTokenCount || 0,
            outputTokens: (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0)
        },
        providerData: {gemini: {parts}}
    };
};

/**
 * @param {{apiKey: string, baseUrl?: string, fetch?: typeof fetch}} options
 */
export const createGeminiProvider = ({apiKey, baseUrl = DEFAULT_BASE_URL, fetch: fetchImpl = globalThis.fetch}) => {
    const headers = {'content-type': 'application/json', 'x-goog-api-key': apiKey};
    const base = baseUrl.replace(/\/$/, '');

    return {
        type: 'gemini',

        /** @param {import('../types.js').ChatRequest} request */
        async chat (request) {
            const body = {
                contents: toGeminiContents(request.messages),
                generationConfig: {}
            };
            if (request.system) body.systemInstruction = {parts: [{text: request.system}]};
            if (request.tools && request.tools.length) {
                body.tools = [{functionDeclarations: request.tools.map(t => {
                    const declaration = {name: t.name, description: t.description};
                    // Gemini rejects an object schema without properties; a tool without arguments has none.
                    const props = t.parameters && t.parameters.properties;
                    if (props && Object.keys(props).length) declaration.parameters = t.parameters;
                    return declaration;
                })}];
            }
            if (request.temperature !== undefined) body.generationConfig.temperature = request.temperature;
            if (request.maxOutputTokens) body.generationConfig.maxOutputTokens = request.maxOutputTokens;
            // Gemini 3 models think a lot by default, which can take minutes; "low" is enough for MiniDev.
            if (request.reasoning) body.generationConfig.thinkingConfig = {thinkingLevel: request.reasoning};

            const url = `${base}/models/${encodeURIComponent(request.model)}:generateContent`;
            const response = await safeFetch(fetchImpl, url, {
                method: 'POST', headers, body: JSON.stringify(body), signal: requestSignal(request.signal, request.timeoutMs)
            }, 'gemini', apiKey);
            if (!response.ok) throw await errorFromResponse(response, 'gemini', apiKey);
            return fromGeminiResponse(await response.json());
        },

        /** @returns {Promise<Array<{id: string, name: string}>>} models that can chat */
        async listModels ({signal} = {}) {
            const response = await safeFetch(fetchImpl, `${base}/models?pageSize=200`, {headers, signal: requestSignal(signal, 30000)}, 'gemini', apiKey);
            if (!response.ok) throw await errorFromResponse(response, 'gemini', apiKey);
            const json = await response.json();
            return (json.models || [])
                .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
                .map(m => ({id: m.name.replace(/^models\//, ''), name: m.displayName || m.name}));
        }
    };
};
