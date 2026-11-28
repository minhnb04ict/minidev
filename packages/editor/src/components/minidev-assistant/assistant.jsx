/**
 * MiniDev's AI buddy: a panel next to the stage where the child chats with the assistant.
 * The assistant (@minidev/agent) reads and changes the project through the editor's VM.
 */
import React from 'react';
import PropTypes from 'prop-types';
import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import {connect} from 'react-redux';
import {injectIntl, intlShape} from 'react-intl';
import {AgentSession} from '@minidev/agent';
import {createProvider, getPreset} from '@minidev/ai-providers';
import {getIsShowingProject} from '../../reducers/project-state';
import {setStageSize} from '../../reducers/stage-size';
import {STAGE_SIZE_MODES} from '../../lib/layout-constants';
import {createVmHost} from '../../lib/minidev/ai/vm-host';
import {createEditorRunner} from '../../lib/minidev/ai/editor-runner';
import {loadSettings, getApiKey, hasPin, checkPin} from '../../lib/minidev/ai/settings';
import SettingsForm from './settings-form.jsx';
import RichText from './rich-text.jsx';
import {describeError, describeTool, describeChanges, firstChangedSprite} from './describe';
import messages from './messages';
import styles from './assistant.css';
import logo from '../../lib/minidev/logo.svg';

const OPEN_KEY = 'minidev:ai-panel-open';
// Below this window width, blocks + normal stage + panel do not fit side by side.
const NARROW_WINDOW = 1500;
// Below this width even the small stage leaves no room: the panel floats over the editor instead.
const OVERLAY_WINDOW = 1280;
const isOverlay = () => typeof window !== 'undefined' && window.innerWidth < OVERLAY_WINDOW;

const readOpen = () => {
    try {
        return localStorage.getItem(OPEN_KEY) !== 'false';
    } catch (e) {
        return true;
    }
};

let nextId = 1;
const item = (type, data) => ({id: nextId++, type, ...data});

class MiniDevAssistant extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleToggle', 'handleOpenSettings', 'handleBack', 'handleSaved', 'handleInput', 'handleKeyDown',
            'handleSend', 'handleStop', 'handleAccept', 'handleReject', 'handleUndo', 'handleEvent',
            'handlePinInput', 'handleUnlock', 'setListRef', 'handleResize'
        ]);
        this.applying = false;
        this.host = createVmHost(props.vm, {onApplying: busy => {
            this.applying = busy;
        }});
        this.runner = createEditorRunner();
        this.session = null;
        this.state = {
            // On small screens the panel floats; start closed there so it does not cover the blocks.
            open: isOverlay() ? false : readOpen(),
            overlay: isOverlay(),
            view: 'chat', // 'chat' | 'settings' | 'pin'
            settings: loadSettings(),
            hasKey: false,
            input: '',
            busy: false,
            items: [item('ai', {text: props.intl.formatMessage(messages.welcome)})],
            plan: null,
            activity: null,
            waiting: 0,
            pending: null,
            canUndo: false,
            pinInput: '',
            pinError: false
        };
    }
    componentDidMount () {
        this.refreshKey();
        if (this.state.open) this.makeRoom();
        window.addEventListener('resize', this.handleResize);
    }
    handleResize () {
        const overlay = isOverlay();
        if (overlay !== this.state.overlay) this.setState({overlay});
    }
    /** Uses the small stage on narrow windows so the panel fits (the child can switch back). */
    makeRoom () {
        if (isOverlay()) return; // the panel floats; the stage keeps its size
        if (window.innerWidth < NARROW_WINDOW && this.props.stageSizeMode !== STAGE_SIZE_MODES.small) {
            this.props.onSetStageSmall();
        }
    }
    componentDidUpdate (prevProps, prevState) {
        // The child opened or created another project: start a fresh conversation.
        if (!this.applying && !getIsShowingProject(prevProps.loadingState) && getIsShowingProject(this.props.loadingState)) {
            // Say so only if there was a conversation to leave behind.
            this.resetConversation(this.state.items.some(it => it.type === 'user'));
        }
        if (prevState.items.length !== this.state.items.length || prevState.activity !== this.state.activity) {
            this.scrollToEnd();
        }
    }
    componentWillUnmount () {
        window.removeEventListener('resize', this.handleResize);
        clearInterval(this.waitTimer);
        if (this.abort) this.abort.abort();
    }
    async refreshKey () {
        const preset = getPreset(this.state.settings.preset);
        const key = preset.needsKey ? await getApiKey(preset.id) : 'none';
        this.setState({hasKey: !!key});
        return key;
    }
    resetConversation (announce) {
        if (this.abort) this.abort.abort();
        this.session = null;
        this.setState(state => ({
            items: announce ? [...state.items, item('notice', {text: this.props.intl.formatMessage(messages.newProject)})] : state.items,
            plan: null,
            pending: null,
            canUndo: false
        }));
    }
    async getSession () {
        if (this.session) return this.session;
        const {settings} = this.state;
        const preset = getPreset(settings.preset);
        const apiKey = preset.needsKey ? await getApiKey(preset.id) : '';
        const provider = createProvider({preset: preset.id, apiKey, baseUrl: settings.baseUrl || undefined, browser: true});
        this.session = new AgentSession({
            provider,
            // A model chosen in settings goes first; the defaults stay as a fallback if it cannot be used.
            models: settings.model ? [settings.model, ...preset.models.agent.filter(m => m !== settings.model)] : preset.models.agent,
            helperModels: preset.models.helper,
            reasoning: preset.reasoning,
            host: this.host,
            run: this.runner,
            mode: settings.mode,
            helpLevel: settings.helpLevel,
            childAge: settings.childAge,
            language: this.props.locale.startsWith('vi') ? 'vi' : 'en',
            onEvent: this.handleEvent
        });
        return this.session;
    }
    addItem (type, data) {
        this.setState(state => ({items: [...state.items, item(type, data)]}));
    }
    handleEvent (event) {
        const {intl} = this.props;
        switch (event.type) {
        case 'thinking':
            this.setState({activity: intl.formatMessage(messages.thinking)});
            break;
        case 'message':
            this.addItem('ai', {text: event.text});
            break;
        case 'plan':
            this.setState({plan: event.items});
            break;
        case 'tool_start': {
            const text = describeTool(intl, event.name, event.args || {});
            if (text) {
                this.setState({activity: text});
                this.addItem('activity', {text});
            }
            break;
        }
        case 'tool_end':
            if (!event.ok && event.name !== 'ask_user') this.addItem('activity', {text: intl.formatMessage(messages.toolFailed)});
            break;
        case 'fallback':
            this.addItem('activity', {text: intl.formatMessage(messages.fallback)});
            break;
        case 'waiting':
            this.startCountdown(event.seconds);
            break;
        default:
        }
    }
    startCountdown (seconds) {
        clearInterval(this.waitTimer);
        this.setState({waiting: seconds});
        this.waitTimer = setInterval(() => {
            this.setState(state => {
                if (state.waiting <= 1) clearInterval(this.waitTimer);
                return {waiting: Math.max(0, state.waiting - 1)};
            });
        }, 1000);
    }
    async handleSend () {
        const text = this.state.input.trim();
        if (!text || this.state.busy || !getIsShowingProject(this.props.loadingState)) return;
        const {intl} = this.props;
        this.setState(state => ({
            input: '',
            busy: true,
            pending: null,
            items: [...state.items, item('user', {text})],
            activity: intl.formatMessage(messages.thinking)
        }));
        this.abort = new AbortController();
        try {
            const session = await this.getSession();
            const result = await session.send(text, {signal: this.abort.signal});
            if (result.stopped === 'max_steps') this.addItem('ai', {text: result.text});
            if (result.stopped === 'cancelled') this.addItem('notice', {text: intl.formatMessage(messages.stopped)});
            if (result.question) this.addItem('ai', {text: result.question});
            if (result.modified) {
                const lines = describeChanges(intl, result.changes);
                const select = firstChangedSprite(result.changes);
                if (session.mode === 'auto') {
                    this.selectSprite(select);
                    this.addItem('changes', {lines, applied: true, issues: result.issues.length > 0});
                    this.setState({canUndo: true});
                } else {
                    this.setState({pending: {lines, select, issues: result.issues.length > 0}});
                }
            }
        } catch (e) {
            this.addItem('error', {text: describeError(intl, e)});
        } finally {
            clearInterval(this.waitTimer);
            this.setState({busy: false, activity: null, waiting: 0});
            this.abort = null;
        }
    }
    handleStop () {
        if (this.abort) this.abort.abort();
    }
    selectSprite (name) {
        const {vm} = this.props;
        if (!name) return;
        const target = name === 'Stage' ? vm.runtime.getTargetForStage() : vm.runtime.getSpriteTargetByName(name);
        if (target) vm.setEditingTarget(target.id);
    }
    async handleAccept () {
        const {pending} = this.state;
        if (!this.session || !pending) return;
        try {
            await this.session.accept();
            this.selectSprite(pending.select);
            this.setState(state => ({
                pending: null,
                canUndo: true,
                items: [...state.items, item('changes', {lines: pending.lines, applied: true, issues: pending.issues})]
            }));
        } catch (e) {
            this.addItem('error', {text: describeError(this.props.intl, e)});
        }
    }
    handleReject () {
        if (this.session) this.session.reject();
        this.setState(state => ({
            pending: null,
            items: [...state.items, item('notice', {text: this.props.intl.formatMessage(messages.rejected)})]
        }));
    }
    async handleUndo () {
        if (!this.session) return;
        await this.session.undo();
        this.setState(state => ({
            canUndo: this.session.checkpoints.length > 0,
            items: [...state.items, item('notice', {text: this.props.intl.formatMessage(messages.undone)})]
        }));
    }
    handleToggle () {
        const open = !this.state.open;
        try {
            localStorage.setItem(OPEN_KEY, String(open));
        } catch (e) { /* ignore */ }
        this.setState({open});
        if (open) this.makeRoom();
        // The blocks workspace must re-measure itself after the panel changes width.
        setTimeout(() => window.dispatchEvent(new Event('resize')), 0);
    }
    handleOpenSettings () {
        this.setState({view: hasPin() ? 'pin' : 'settings', pinInput: '', pinError: false});
    }
    handlePinInput (e) {
        this.setState({pinInput: e.target.value, pinError: false});
    }
    async handleUnlock (e) {
        e.preventDefault();
        if (await checkPin(this.state.pinInput)) this.setState({view: 'settings', pinInput: ''});
        else this.setState({pinError: true});
    }
    handleBack () {
        this.setState({view: 'chat'});
    }
    async handleSaved (settings) {
        this.session = null; // new settings, new session
        this.setState({settings, view: 'chat', plan: null, pending: null, canUndo: false});
        await this.refreshKey();
    }
    handleInput (e) {
        this.setState({input: e.target.value});
    }
    handleKeyDown (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            this.handleSend();
        }
    }
    setListRef (el) {
        this.list = el;
    }
    scrollToEnd () {
        if (this.list) this.list.scrollTop = this.list.scrollHeight;
    }
    renderItem (it) {
        const {intl} = this.props;
        switch (it.type) {
        case 'user': return <div key={it.id} className={styles.userBubble}>{it.text}</div>;
        case 'ai': return <div key={it.id} className={styles.aiBubble}><RichText text={it.text} /></div>;
        case 'activity': return <div key={it.id} className={styles.activity}>{it.text}</div>;
        case 'notice': return <div key={it.id} className={styles.notice}>{it.text}</div>;
        case 'error': return <div key={it.id} className={styles.errorBubble}>{it.text}</div>;
        case 'changes': return (
            <div key={it.id} className={styles.changesDone}>
                <strong>{intl.formatMessage(messages.changesApplied)}</strong>
                <ul>{it.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>
                {it.issues && <p className={styles.warning}>{intl.formatMessage(messages.issues)}</p>}
            </div>
        );
        default: return null;
        }
    }
    renderChat () {
        const {intl} = this.props;
        const {items, busy, plan, activity, waiting, pending, canUndo, hasKey, input} = this.state;
        // While a project is loading, a request would act on the wrong project.
        const ready = hasKey && getIsShowingProject(this.props.loadingState);
        return (
            <React.Fragment>
                {plan && plan.length > 0 && (
                    <div className={styles.plan}>
                        <strong>{intl.formatMessage(messages.plan)}</strong>
                        <ul>
                            {plan.map((p, i) => (
                                <li
                                    key={i}
                                    className={p.done ? styles.done : null}
                                >{p.done ? '✔' : '○'} {p.text}</li>
                            ))}
                        </ul>
                    </div>
                )}
                <div
                    className={styles.list}
                    ref={this.setListRef}
                >
                    {items.map(it => this.renderItem(it))}
                    {!hasKey && (
                        <div className={styles.notice}>
                            {intl.formatMessage(messages.needsSetup)}
                            <button
                                className={styles.secondaryButton}
                                onClick={this.handleOpenSettings}
                            >{intl.formatMessage(messages.setUpNow)}</button>
                        </div>
                    )}
                    {busy && (
                        <div className={styles.working}>
                            <span className={styles.spinner} />
                            {waiting > 0 ? intl.formatMessage(messages.waiting, {seconds: waiting}) : activity}
                        </div>
                    )}
                </div>
                {pending && (
                    <div className={styles.pending}>
                        <strong>{intl.formatMessage(messages.changesTitle)}</strong>
                        <ul>{pending.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>
                        {pending.issues && <p className={styles.warning}>{intl.formatMessage(messages.issues)}</p>}
                        <div className={styles.buttons}>
                            <button
                                className={styles.secondaryButton}
                                onClick={this.handleReject}
                            >{intl.formatMessage(messages.reject)}</button>
                            <button
                                className={styles.primaryButton}
                                onClick={this.handleAccept}
                            >{intl.formatMessage(messages.accept)}</button>
                        </div>
                    </div>
                )}
                <div className={styles.composer}>
                    {canUndo && !busy && (
                        <button
                            className={styles.linkButton}
                            onClick={this.handleUndo}
                        >{`↶ ${intl.formatMessage(messages.undo)}`}</button>
                    )}
                    <textarea
                        className={styles.input}
                        rows={3}
                        value={input}
                        disabled={!ready}
                        placeholder={intl.formatMessage(messages.placeholder)}
                        onChange={this.handleInput}
                        onKeyDown={this.handleKeyDown}
                    />
                    {busy ? (
                        <button
                            className={styles.secondaryButton}
                            onClick={this.handleStop}
                        >{intl.formatMessage(messages.stop)}</button>
                    ) : (
                        <button
                            className={styles.primaryButton}
                            disabled={!ready || !input.trim()}
                            onClick={this.handleSend}
                        >{intl.formatMessage(messages.send)}</button>
                    )}
                </div>
            </React.Fragment>
        );
    }
    renderPin () {
        const {intl} = this.props;
        return (
            <form
                className={styles.settings}
                onSubmit={this.handleUnlock}
            >
                <label className={styles.field}>
                    <span>{intl.formatMessage(messages.pinAsk)}</span>
                    <input
                        autoFocus
                        type="password"
                        inputMode="numeric"
                        value={this.state.pinInput}
                        onChange={this.handlePinInput}
                    />
                </label>
                {this.state.pinError && <p className={styles.error}>{intl.formatMessage(messages.pinWrong)}</p>}
                <div className={styles.buttons}>
                    <button
                        type="submit"
                        className={styles.primaryButton}
                    >{intl.formatMessage(messages.unlock)}</button>
                </div>
            </form>
        );
    }
    render () {
        const {intl} = this.props;
        const {open, view, overlay} = this.state;
        if (!open) {
            return (
                <button
                    className={overlay ? styles.floatingButton : styles.collapsed}
                    title={intl.formatMessage(messages.open)}
                    onClick={this.handleToggle}
                    data-minidev="assistant-open"
                >
                    <img
                        src={logo}
                        alt=""
                        draggable={false}
                    />
                    <span>{intl.formatMessage(messages.title)}</span>
                </button>
            );
        }
        return (
            <section
                className={classNames(styles.panel, {[styles.overlay]: overlay})}
                data-minidev="assistant"
            >
                <div className={styles.panelInner}>
                <header className={styles.header}>
                    <img
                        className={styles.headerLogo}
                        src={logo}
                        alt=""
                        draggable={false}
                    />
                    <h2>{intl.formatMessage(view === 'chat' ? messages.title : messages.settings)}</h2>
                    {view === 'chat' ? (
                        <button
                            className={styles.iconButton}
                            title={intl.formatMessage(messages.settings)}
                            onClick={this.handleOpenSettings}
                            data-minidev="assistant-settings"
                        >⚙</button>
                    ) : (
                        <button
                            className={styles.iconButton}
                            title={intl.formatMessage(messages.back)}
                            onClick={this.handleBack}
                        >←</button>
                    )}
                    <button
                        className={styles.iconButton}
                        title={intl.formatMessage(messages.close)}
                        onClick={this.handleToggle}
                    >✕</button>
                </header>
                <div className={classNames(styles.body, {[styles.scroll]: view !== 'chat'})}>
                    {view === 'chat' && this.renderChat()}
                    {view === 'pin' && this.renderPin()}
                    {view === 'settings' && (
                        <SettingsForm
                            settings={this.state.settings}
                            onSaved={this.handleSaved}
                        />
                    )}
                </div>
                </div>
            </section>
        );
    }
}

MiniDevAssistant.propTypes = {
    intl: intlShape.isRequired,
    loadingState: PropTypes.string,
    locale: PropTypes.string.isRequired,
    onSetStageSmall: PropTypes.func.isRequired,
    stageSizeMode: PropTypes.string,
    vm: PropTypes.object.isRequired
};

const mapStateToProps = state => ({
    loadingState: state.scratchGui.projectState.loadingState,
    locale: state.locales.locale,
    stageSizeMode: state.scratchGui.stageSize.stageSize
});

const mapDispatchToProps = dispatch => ({
    onSetStageSmall: () => dispatch(setStageSize(STAGE_SIZE_MODES.small))
});

export default injectIntl(connect(mapStateToProps, mapDispatchToProps)(MiniDevAssistant));
