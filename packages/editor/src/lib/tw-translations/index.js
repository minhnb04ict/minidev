import twTranslations from './generated-translations.json';
import minidevTranslations from '../minidev/translations.js';

const addAdditionalTranslations = editorMessages => {
    for (const locale of Object.keys(editorMessages)) {
        const toMixIn = twTranslations[locale.toLowerCase()];
        if (toMixIn) {
            Object.assign(editorMessages[locale], toMixIn);
        }
    }

    // We reuse our `es` translations for `es-419` instead of maintaining separate translations.
    Object.assign(editorMessages['es-419'], twTranslations.es);

    // MiniDev: our own strings win over TurboWarp's.
    for (const locale of Object.keys(minidevTranslations)) {
        if (editorMessages[locale]) {
            Object.assign(editorMessages[locale], minidevTranslations[locale]);
        }
    }
};

export default addAdditionalTranslations;
