// AI keys for the desktop app, encrypted with the operating system's key store (Electron safeStorage)
// and saved in the app's user data folder. Values are never written in plain text.
const fs = require('node:fs');
const path = require('node:path');

const NAME_PATTERN = /^[a-z0-9:_-]{1,64}$/i;

/**
 * @param {{file: string, safeStorage: {isEncryptionAvailable: Function, encryptString: Function, decryptString: Function}}} options
 */
const createSecretStore = ({file, safeStorage}) => {
    const read = () => {
        try {
            return JSON.parse(fs.readFileSync(file, 'utf8'));
        } catch (e) {
            return {};
        }
    };
    const write = data => {
        fs.mkdirSync(path.dirname(file), {recursive: true});
        fs.writeFileSync(file, JSON.stringify(data), {mode: 0o600});
    };
    return {
        get (name) {
            if (!NAME_PATTERN.test(name)) return '';
            const encrypted = read()[name];
            if (!encrypted || !safeStorage.isEncryptionAvailable()) return '';
            try {
                return safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
            } catch (e) {
                return '';
            }
        },
        /** @returns {boolean} false when the system cannot encrypt (nothing is stored then) */
        set (name, value) {
            if (!NAME_PATTERN.test(name)) return false;
            const data = read();
            if (!value) {
                delete data[name];
                write(data);
                return true;
            }
            if (!safeStorage.isEncryptionAvailable()) return false;
            data[name] = safeStorage.encryptString(value).toString('base64');
            write(data);
            return true;
        }
    };
};

module.exports = {createSecretStore};
