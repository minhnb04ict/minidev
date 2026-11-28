/**
 * AI settings and API keys.
 *
 * Settings (provider, mode, help level, age) are kept in localStorage.
 * API keys:
 *  - desktop app: encrypted by the operating system (Electron safeStorage, through the preload bridge);
 *  - web: localStorage when "remember on this computer" is on, otherwise sessionStorage (gone when
 *    the tab closes, for shared school computers).
 * Keys never leave this device except in requests to the chosen AI provider.
 */
import {getPreset, looksLikeApiKey} from '@minidev/ai-providers';

const SETTINGS_KEY = 'minidev:ai-settings';
const KEY_PREFIX = 'minidev:ai-key:';
const PIN_KEY = 'minidev:ai-parent-pin';

export const DEFAULT_SETTINGS = {
    preset: 'gemini',
    baseUrl: '',
    model: '',
    mode: 'ask',
    helpLevel: 'full',
    childAge: '8-10',
    rememberKey: true,
    paidPictures: false
};

const safe = fn => {
    try {
        return fn();
    } catch (e) {
        return null;
    }
};

/** The desktop app's secure storage, when running in MiniDev desktop. */
const desktopSecrets = () => (typeof window !== 'undefined' && window.minidevDesktop && window.minidevDesktop.secrets) || null;

export const isDesktop = () => !!desktopSecrets();

export const loadSettings = () => {
    const stored = safe(() => JSON.parse(localStorage.getItem(SETTINGS_KEY)));
    const settings = {...DEFAULT_SETTINGS, ...(stored || {})};
    if (!getPreset(settings.preset)) settings.preset = DEFAULT_SETTINGS.preset;
    // An API key typed into the model box must not stay in plain settings (and is not a model).
    if (looksLikeApiKey(settings.model)) {
        settings.model = '';
        saveSettings(settings);
    }
    return settings;
};

export const saveSettings = settings => {
    safe(() => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)));
};

export const getApiKey = async preset => {
    const secrets = desktopSecrets();
    const stored = secrets ? await secrets.get(`ai-key:${preset}`) : '';
    return stored || safe(() => sessionStorage.getItem(KEY_PREFIX + preset)) ||
        safe(() => localStorage.getItem(KEY_PREFIX + preset)) || '';
};

export const setApiKey = async (preset, key, remember) => {
    const secrets = desktopSecrets();
    // Desktop: encrypted by the system. If the system cannot encrypt, keep it for this session only.
    if (secrets && await secrets.set(`ai-key:${preset}`, key)) return;
    safe(() => localStorage.removeItem(KEY_PREFIX + preset));
    safe(() => sessionStorage.removeItem(KEY_PREFIX + preset));
    if (key) safe(() => (remember && !secrets ? localStorage : sessionStorage).setItem(KEY_PREFIX + preset, key));
};

/** Shows only the end of a key, for the settings screen. */
export const maskKey = key => (key ? `••••${key.slice(-4)}` : '');

const sha256 = async text => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`minidev-pin:${text}`));
    return Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('');
};

/**
 * A parent PIN keeps children out of the AI settings (keys, provider, mode).
 * It is a speed bump on a shared computer, not strong security.
 */
export const hasPin = () => !!safe(() => localStorage.getItem(PIN_KEY));
export const setPin = async pin => {
    if (pin) {
        const hash = await sha256(pin);
        safe(() => localStorage.setItem(PIN_KEY, hash));
    } else {
        safe(() => localStorage.removeItem(PIN_KEY));
    }
};
export const checkPin = async pin => !hasPin() || (await sha256(pin)) === safe(() => localStorage.getItem(PIN_KEY));
