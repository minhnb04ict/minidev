/**
 * Shared shapes (JSDoc only). Every provider speaks this format; adapters translate it.
 *
 * @typedef {{type: 'text', text: string} | {type: 'image', mimeType: string, data: string}} Part
 *   data: base64 without the "data:" prefix.
 *
 * @typedef {object} ToolCall
 * @property {string} id
 * @property {string} name
 * @property {object} args
 *
 * @typedef {object} ToolResult
 * @property {string} toolCallId
 * @property {string} name
 * @property {string|object} content
 * @property {boolean} [isError]
 *
 * @typedef {{role: 'user', content: string | Part[]}
 *   | {role: 'assistant', text: string, toolCalls: ToolCall[], providerData?: object}
 *   | {role: 'tool', results: ToolResult[]}} Message
 *   providerData: the provider's own copy of the turn (for example Gemini thought signatures),
 *   sent back unchanged on the next request. Treat it as opaque.
 *
 * @typedef {object} Tool
 * @property {string} name
 * @property {string} description
 * @property {object} parameters JSON Schema (type, properties, required, enum, items, description only).
 *
 * @typedef {object} ChatRequest
 * @property {string} model
 * @property {string} [system]
 * @property {Message[]} messages
 * @property {Tool[]} [tools]
 * @property {number} [temperature]
 * @property {number} [maxOutputTokens]
 * @property {'low'|'medium'|'high'} [reasoning] How much the model may think (Gemini thinkingLevel,
 *   OpenAI reasoning_effort). Leave unset for models that do not think.
 * @property {number} [timeoutMs] Give up after this long (default 90 s).
 * @property {AbortSignal} [signal]
 *
 * @typedef {object} ChatResponse
 * @property {string} text
 * @property {ToolCall[]} toolCalls
 * @property {'stop'|'tool_calls'|'length'|'blocked'|'other'} finishReason
 * @property {{inputTokens: number, outputTokens: number}} usage
 * @property {object} [providerData]
 */
export {};
