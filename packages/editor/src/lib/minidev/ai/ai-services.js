/**
 * AI services shared by Devi's chat and the costume tab: the chat provider and models, a translator
 * to English (picture models follow English best), and the picture maker. Built from the saved settings
 * and keys; call resetAiServices() after the settings change.
 */
import {createProvider, getPreset, chatWithFallback, modelsForAssistant} from '@minidev/ai-providers';
import {loadSettings, getApiKey} from './settings';
import {createPictureService, createPictureMaker} from './picture-maker';

let cached = null;

export const resetAiServices = () => {
    cached = null;
};

/** Plain ASCII text is taken as English already. */
const looksEnglish = text => !/[^\x00-\x7F]/.test(text);

/** The provider's current free models that can call tools, as extra fallbacks (OpenRouter's list changes often). */
const freeModels = async (provider, already) => {
    try {
        const free = modelsForAssistant(await provider.listModels()).filter(m => m.free && m.tools);
        return free.map(m => m.id).filter(id => !already.includes(id)).slice(0, 5);
    } catch (e) {
        return [];
    }
};

const build = async () => {
    const settings = loadSettings();
    const preset = getPreset(settings.preset);
    const apiKey = preset.needsKey ? await getApiKey(preset.id) : '';
    const provider = apiKey || !preset.needsKey ?
        createProvider({preset: preset.id, apiKey, baseUrl: settings.baseUrl || undefined, browser: true}) :
        null;
    let models = settings.model ? [settings.model, ...preset.models.agent.filter(m => m !== settings.model)] : preset.models.agent;
    if (provider && preset.discoverFreeModels) models = [...models, ...(await freeModels(provider, models))];
    const helperModels = preset.models.helper.length ? preset.models.helper : models;

    /**
     * The child's words in English for a picture model (the message shown to the child stays as typed).
     * Falls back to the original text if the translation fails.
     */
    const translate = async (text, {signal} = {}) => {
        if (!provider || looksEnglish(text)) return text;
        try {
            const res = await chatWithFallback(provider, {
                system: 'Translate the text into short, clear English for a picture-drawing model. ' +
                    'Keep every detail (colours, pose, objects). Answer with the English text only.',
                messages: [{role: 'user', content: text}],
                reasoning: preset.reasoning,
                timeoutMs: 20000,
                signal
            }, helperModels, {maxWaitMs: 5000});
            return res.text.trim() || text;
        } catch (e) {
            return text;
        }
    };

    /**
     * For a new frame: the description in English and a snake_case action name (jump, wave, run...).
     * @returns {Promise<{english: string, action: string}>}
     */
    const describePose = async (text, {signal} = {}) => {
        const fallback = async () => ({english: await translate(text, {signal}), action: 'pose'});
        if (!provider) return fallback();
        try {
            const res = await chatWithFallback(provider, {
                system: 'The text describes a pose or action for a game character costume. Answer only JSON: ' +
                    '{"english": "<the text in short clear English, every detail kept>", ' +
                    '"action": "<one or two English words in snake_case naming the action, like idle, walk, run, jump, wave, attack>"}',
                messages: [{role: 'user', content: text}],
                reasoning: preset.reasoning,
                timeoutMs: 20000,
                signal
            }, helperModels, {maxWaitMs: 5000});
            const json = JSON.parse(/\{[\s\S]*\}/.exec(res.text)[0]);
            if (!json.english) return fallback();
            return {english: String(json.english), action: String(json.action || 'pose')};
        } catch (e) {
            return fallback();
        }
    };

    const pictureService = await createPictureService({allowPaid: settings.paidPictures});
    return {
        settings,
        preset,
        provider,
        models,
        helperModels,
        translate,
        describePose,
        pictureService,
        canDraw: pictureService.available,
        makePictureWith: onEvent => (pictureService.available ? createPictureMaker(pictureService, onEvent, translate) : null)
    };
};

/** @returns {Promise<object>} the services for the current settings (built once, until reset) */
export const getAiServices = () => {
    if (!cached) {
        cached = build().catch(e => {
            cached = null;
            throw e;
        });
    }
    return cached;
};
