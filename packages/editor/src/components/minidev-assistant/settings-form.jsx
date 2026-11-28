// AI settings, for parents and teachers: provider, key, model, how the assistant behaves, parent PIN.
import React from 'react';
import PropTypes from 'prop-types';
import bindAll from 'lodash.bindall';
import {injectIntl, intlShape} from 'react-intl';
import {PRESETS, getPreset, createProvider, chatWithFallback, looksLikeApiKey, modelsForAssistant} from '@minidev/ai-providers';
import {getApiKey, setApiKey, maskKey, isDesktop, hasPin, setPin, saveSettings} from '../../lib/minidev/ai/settings';
import messages from './messages';
import {describeError} from './describe';
import styles from './assistant.css';

const AGES = ['6-8', '8-10', '10-12', '12-15'];

class SettingsForm extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, ['handleChange', 'handleSave', 'handleTest', 'handleClearPin', 'handleLoadModels']);
        const preset = getPreset(props.settings.preset);
        this.state = {
            ...props.settings,
            // Pre-filled with the provider's recommended (free first) model; the child's grown-up may change it.
            model: props.settings.model || preset.models.agent[0] || '',
            paidPictures: !!props.settings.paidPictures,
            keyInput: '',
            savedKey: '',
            pinInput: '',
            pinIsSet: hasPin(),
            testing: false,
            testResult: null,
            models: [],
            loadingModels: false
        };
    }
    componentDidMount () {
        this.loadKey(this.state.preset);
    }
    async loadKey (preset) {
        const key = await getApiKey(preset);
        this.setState({savedKey: key});
    }
    handleChange (e) {
        const {name, type, checked, value} = e.target;
        this.setState({[name]: type === 'checkbox' ? checked : value, testResult: null});
        if (name === 'preset') {
            this.setState({model: getPreset(value).models.agent[0] || '', baseUrl: '', models: []});
            this.loadKey(value);
        }
    }
    currentKey () {
        return this.state.keyInput.trim() || this.state.savedKey;
    }
    provider () {
        const preset = getPreset(this.state.preset);
        return createProvider({preset: preset.id, apiKey: this.currentKey(), baseUrl: this.state.baseUrl || undefined, browser: true});
    }
    /** Loads the provider's models that can work with Devi (tool calling), free ones first. */
    async handleLoadModels () {
        this.setState({loadingModels: true, testResult: null});
        try {
            const models = modelsForAssistant(await this.provider().listModels());
            this.setState({
                models,
                testResult: {ok: true, text: this.props.intl.formatMessage(messages.modelsLoaded, {count: models.length})}
            });
        } catch (e) {
            this.setState({testResult: {ok: false, text: describeError(this.props.intl, e)}});
        } finally {
            this.setState({loadingModels: false});
        }
    }
    /** A provider without default models needs one chosen. */
    needsModel () {
        return !this.state.model.trim() && !getPreset(this.state.preset).models.agent.length;
    }
    /** The model box holds an API key (pasted there or filled in by the browser)? */
    modelIsKey () {
        return looksLikeApiKey(this.state.model, this.currentKey());
    }
    async handleTest () {
        const {intl} = this.props;
        if (this.modelIsKey()) {
            this.setState({testResult: {ok: false, text: intl.formatMessage(messages.modelIsKey)}});
            return;
        }
        if (this.needsModel()) {
            this.setState({testResult: {ok: false, text: intl.formatMessage(messages.chooseModel)}});
            return;
        }
        const preset = getPreset(this.state.preset);
        this.setState({testing: true, testResult: null});
        try {
            const provider = this.provider();
            // Test exactly what was typed: no fallback here, so a wrong model name shows up.
            const models = this.state.model ? [this.state.model] : preset.models.agent;
            const res = await chatWithFallback(provider, {
                messages: [{role: 'user', content: 'Reply with the word OK.'}],
                reasoning: preset.reasoning,
                timeoutMs: 30000
            }, models, {maxWaitMs: 5000});
            this.setState({testResult: {ok: true, text: intl.formatMessage(messages.testOk, {model: res.model})}});
        } catch (e) {
            this.setState({testResult: {ok: false, text: describeError(intl, e)}});
        } finally {
            this.setState({testing: false});
        }
    }
    async handleClearPin () {
        await setPin('');
        this.setState({pinIsSet: false, pinInput: ''});
    }
    async handleSave (e) {
        e.preventDefault();
        if (this.modelIsKey()) {
            this.setState({testResult: {ok: false, text: this.props.intl.formatMessage(messages.modelIsKey)}});
            return;
        }
        if (this.needsModel()) {
            this.setState({testResult: {ok: false, text: this.props.intl.formatMessage(messages.chooseModel)}});
            return;
        }
        const {preset, baseUrl, model, mode, helpLevel, childAge, rememberKey, keyInput, pinInput, paidPictures} = this.state;
        // The recommended model is stored as "default", so later updates of the recommendation apply.
        const chosen = model.trim() === getPreset(preset).models.agent[0] ? '' : model.trim();
        const settings = {preset, baseUrl, model: chosen, mode, helpLevel, childAge, rememberKey, paidPictures};
        saveSettings(settings);
        if (keyInput.trim()) await setApiKey(preset, keyInput.trim(), rememberKey);
        if (pinInput) await setPin(pinInput);
        this.props.onSaved(settings);
    }
    render () {
        const {intl} = this.props;
        const preset = getPreset(this.state.preset);
        const presets = PRESETS.filter(p => !p.desktopOnly || isDesktop());
        const t = (m, v) => intl.formatMessage(m, v);
        return (
            <form
                className={styles.settings}
                autoComplete="off"
                onSubmit={this.handleSave}
            >
                <p className={styles.settingsIntro}>{t(messages.settingsIntro)}</p>

                <label className={styles.field}>
                    <span>{t(messages.provider)}</span>
                    <select
                        name="preset"
                        value={this.state.preset}
                        onChange={this.handleChange}
                    >
                        {presets.map(p => (
                            <option
                                key={p.id}
                                value={p.id}
                            >{p.name}</option>
                        ))}
                    </select>
                </label>
                {preset.id === 'gemini' && <p className={styles.note}>{t(messages.geminiNote)}</p>}

                {(preset.id === 'custom' || !preset.baseUrl) && (
                    <label className={styles.field}>
                        <span>{t(messages.baseUrl)}</span>
                        <input
                            name="baseUrl"
                            type="url"
                            placeholder="https://example.com/v1"
                            value={this.state.baseUrl}
                            onChange={this.handleChange}
                        />
                    </label>
                )}

                {preset.needsKey && (
                    <label className={styles.field}>
                        <span>
                            {t(messages.apiKey)}
                            {preset.keyUrl && (
                                <a
                                    className={styles.link}
                                    href={preset.keyUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >{t(messages.getKey)}</a>
                            )}
                        </span>
                        <input
                            name="keyInput"
                            type="password"
                            autoComplete="off"
                            spellCheck={false}
                            value={this.state.keyInput}
                            onChange={this.handleChange}
                        />
                        {this.state.savedKey && <small>{t(messages.keySaved, {key: maskKey(this.state.savedKey)})}</small>}
                        <small className={styles.warning}>{t(messages.keyWarning)}</small>
                    </label>
                )}
                {preset.needsKey && (isDesktop() ? (
                    <p className={styles.note}>{t(messages.desktopKey)}</p>
                ) : (
                    <label className={styles.check}>
                        <input
                            name="rememberKey"
                            type="checkbox"
                            checked={this.state.rememberKey}
                            onChange={this.handleChange}
                        />
                        <span>{t(messages.remember)}</span>
                    </label>
                ))}

                <label className={styles.field}>
                    <span>
                        {preset.models.agent.length ? t(messages.modelPrefilled) : t(messages.modelRequired)}
                        <button
                            type="button"
                            className={styles.linkButton}
                            disabled={this.state.loadingModels || (preset.needsKey && !this.currentKey())}
                            onClick={this.handleLoadModels}
                            data-minidev="load-models"
                        >{this.state.loadingModels ? '...' : t(messages.loadModels)}</button>
                    </span>
                    <input
                        name="model"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        list="minidev-model-list"
                        value={this.state.model}
                        onChange={this.handleChange}
                    />
                    <datalist id="minidev-model-list">
                        {this.state.models.map(m => (
                            <option
                                key={m.id}
                                value={m.id}
                            >{m.free ? t(messages.freeModel) : ''}</option>
                        ))}
                    </datalist>
                </label>

                <p className={styles.note}>{t(messages.picturesNote)}</p>
                <label className={styles.check}>
                    <input
                        name="paidPictures"
                        type="checkbox"
                        checked={this.state.paidPictures}
                        onChange={this.handleChange}
                    />
                    <span>{t(messages.paidPictures)}</span>
                </label>

                <label className={styles.field}>
                    <span>{t(messages.mode)}</span>
                    <select
                        name="mode"
                        value={this.state.mode}
                        onChange={this.handleChange}
                    >
                        <option value="ask">{t(messages.modeAsk)}</option>
                        <option value="auto">{t(messages.modeAuto)}</option>
                    </select>
                </label>

                <label className={styles.field}>
                    <span>{t(messages.help)}</span>
                    <select
                        name="helpLevel"
                        value={this.state.helpLevel}
                        onChange={this.handleChange}
                    >
                        <option value="full">{t(messages.helpFull)}</option>
                        <option value="hint">{t(messages.helpHint)}</option>
                    </select>
                </label>

                <label className={styles.field}>
                    <span>{t(messages.age)}</span>
                    <select
                        name="childAge"
                        value={this.state.childAge}
                        onChange={this.handleChange}
                    >
                        {AGES.map(a => <option key={a} value={a}>{a}</option>)}
                    </select>
                </label>

                <label className={styles.field}>
                    <span>{t(messages.pin)}</span>
                    <input
                        name="pinInput"
                        type="password"
                        inputMode="numeric"
                        autoComplete="new-password"
                        value={this.state.pinInput}
                        onChange={this.handleChange}
                    />
                    {this.state.pinIsSet && (
                        <small>
                            {t(messages.pinSet)}
                            <button
                                type="button"
                                className={styles.linkButton}
                                onClick={this.handleClearPin}
                            >{t(messages.pinClear)}</button>
                        </small>
                    )}
                </label>

                {this.state.testResult && (
                    <p className={this.state.testResult.ok ? styles.ok : styles.error}>{this.state.testResult.text}</p>
                )}
                <div className={styles.buttons}>
                    <button
                        type="button"
                        className={styles.secondaryButton}
                        disabled={this.state.testing || (preset.needsKey && !this.currentKey())}
                        onClick={this.handleTest}
                    >{this.state.testing ? '...' : t(messages.test)}</button>
                    <button
                        type="submit"
                        className={styles.primaryButton}
                    >{t(messages.save)}</button>
                </div>
            </form>
        );
    }
}

SettingsForm.propTypes = {
    intl: intlShape.isRequired,
    settings: PropTypes.object.isRequired,
    onSaved: PropTypes.func.isRequired
};

export default injectIntl(SettingsForm);
