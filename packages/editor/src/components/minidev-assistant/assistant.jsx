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
import {AgentSession, buildPreview} from '@minidev/agent';
import {getPreset} from '@minidev/ai-providers';
import {getIsShowingProject} from '../../reducers/project-state';
import {setStageSize} from '../../reducers/stage-size';
import {STAGE_SIZE_MODES} from '../../lib/layout-constants';
import {createVmHost} from '../../lib/minidev/ai/vm-host';
import {createEditorRunner} from '../../lib/minidev/ai/editor-runner';
import {getAiServices, resetAiServices} from '../../lib/minidev/ai/ai-services';
import {loadSettings, getApiKey, hasPin, checkPin} from '../../lib/minidev/ai/settings';
import SettingsForm from './settings-form.jsx';
import RichText from './rich-text.jsx';
import {describeError, describeTool, describeChanges, firstChangedSprite} from './describe';
import messages from './messages';
import styles from './assistant.css';
import logo from '../../lib/minidev/logo.svg';

import {PANEL, clampPanelWidth, planLayout} from '../../lib/minidev/ai/panel-layout';

const OPEN_KEY = 'minidev:ai-panel-open';

const GHOST_CSS = `
/* MiniDev preview of Devi's changes in the blocks area (scratch-blocks SVG, so global names). */
.minidev-ghost-new { opacity: 0.55; }
.minidev-ghost-new .blocklyPath { stroke: #7c5cff !important; stroke-width: 2px !important; stroke-dasharray: 6 4; }
.minidev-ghost-old .blocklyPath { stroke: #e5484d !important; stroke-width: 3px !important; }
`;
const addGhostStyle = () => {
    if (document.getElementById('minidev-ghost-style')) return;
    const style = document.createElement('style');
    style.id = 'minidev-ghost-style';
    style.textContent = GHOST_CSS;
    document.head.appendChild(style);
};
const WIDTH_KEY = 'minidev:ai-panel-width';

const readWidth = () => {
    try {
        return Number(localStorage.getItem(WIDTH_KEY)) || PANEL.DEFAULT;
    } catch (e) {
        return PANEL.DEFAULT;
    }
};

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
            'handlePinInput', 'handleUnlock', 'setListRef', 'handleResize', 'handleResizeStart', 'handleResizeMove',
            'handleResizeEnd', 'handleResizeKey', 'handleResizeReset', 'handleWorkspaceUpdate', 'handleTestRun',
            'handleTestStop', 'handleViewSprite'
        ]);
        // The preview of Devi's waiting changes ({state, marks, sprites}), shown in the blocks area.
        this.preview = null;
        this.applying = false;
        this.host = createVmHost(props.vm, {onApplying: busy => {
            this.applying = busy;
        }});
        this.runner = createEditorRunner();
        this.session = null;
        this.state = {
            open: readOpen(),
            width: readWidth(),
            layout: {mode: 'bar', width: PANEL.DEFAULT, stage: null},
            view: 'chat', // 'chat' | 'settings' | 'pin'
            settings: loadSettings(),
            hasKey: false,
            input: '',
            busy: false,
            items: [item('ai', {text: props.intl.formatMessage(messages.welcome)})],
            plan: null,
            activity: null,
            activitySince: 0, // when the current step started (for the seconds counter)
            turnSince: 0, // when the request was sent
            now: 0,
            waiting: 0,
            pending: null,
            canUndo: false,
            pinInput: '',
            pinError: false
        };
    }
    componentDidMount () {
        addGhostStyle();
        this.props.vm.on('workspaceUpdate', this.handleWorkspaceUpdate);
        this.refreshKey();
        const first = this.plan({mayChangeStage: true});
        // On small screens the panel would cover the blocks: start closed there.
        if (this.state.open && first.mode === 'overlay') this.setState({open: false}, () => this.applyLayout(true));
        else this.applyLayout(true);
        window.addEventListener('resize', this.handleResize);
    }
    plan ({open = this.state.open, width = this.state.width, mayChangeStage}) {
        return planLayout({
            windowWidth: window.innerWidth,
            open,
            panelWidth: width,
            stageIsLarge: this.props.stageSizeMode !== STAGE_SIZE_MODES.small,
            mayChangeStage
        });
    }
    /**
     * Picks column/overlay/bar/button for the current window, and (when allowed) the stage size that fits.
     * @param {boolean} mayChangeStage false right after the child picked the stage size
     */
    applyLayout (mayChangeStage) {
        const layout = this.plan({mayChangeStage});
        const isSmall = this.props.stageSizeMode === STAGE_SIZE_MODES.small;
        if (layout.stage === 'small' && !isSmall) this.props.onSetStageSmall();
        if (layout.stage === 'large' && isSmall) this.props.onSetStageLarge();
        const changed = layout.mode !== this.state.layout.mode || layout.width !== this.state.layout.width;
        if (changed) this.setState({layout}, () => this.relayoutEditor());
    }
    /** The blocks workspace measures itself on window resize; tell it the columns changed. */
    relayoutEditor () {
        cancelAnimationFrame(this.relayoutFrame);
        this.relayoutFrame = requestAnimationFrame(() => {
            this.fakeResize = true;
            window.dispatchEvent(new Event('resize'));
            this.fakeResize = false;
        });
    }
    handleResize () {
        if (this.fakeResize) return;
        this.applyLayout(true);
    }
    // ---- Resizing the panel by dragging its left edge (mouse, pen or touch) or with arrow keys ----
    handleResizeStart (e) {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        this.drag = {x: e.clientX, width: this.state.layout.width};
        this.setState({resizing: true});
    }
    handleResizeMove (e) {
        if (!this.drag) return;
        // The panel is on the right: moving left makes it wider.
        const width = clampPanelWidth(this.drag.width + (this.drag.x - e.clientX), window.innerWidth);
        if (width !== this.state.width) this.setState({width}, () => this.applyLayout(true));
    }
    handleResizeEnd () {
        if (!this.drag) return;
        this.drag = null;
        this.setState({resizing: false});
        this.saveWidth();
        this.relayoutEditor();
    }
    handleResizeKey (e) {
        const step = e.key === 'ArrowLeft' ? PANEL.STEP : e.key === 'ArrowRight' ? -PANEL.STEP : 0;
        if (!step) return;
        e.preventDefault();
        const width = clampPanelWidth(this.state.layout.width + step, window.innerWidth);
        this.setState({width}, () => {
            this.applyLayout(true);
            this.saveWidth();
        });
    }
    handleResizeReset () {
        this.setState({width: PANEL.DEFAULT}, () => {
            this.applyLayout(true);
            this.saveWidth();
        });
    }
    saveWidth () {
        try {
            localStorage.setItem(WIDTH_KEY, String(this.state.width));
        } catch (e) { /* ignore */ }
    }
    componentDidUpdate (prevProps, prevState) {
        // The stage size changed (the child's choice, or ours): keep it, and place the panel to fit.
        if (prevProps.stageSizeMode !== this.props.stageSizeMode) {
            const layout = this.plan({mayChangeStage: false});
            if (layout.mode !== this.state.layout.mode) this.setState({layout}, () => this.relayoutEditor());
        }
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
        this.props.vm.off('workspaceUpdate', this.handleWorkspaceUpdate);
        clearTimeout(this.ghostTimer);
        cancelAnimationFrame(this.relayoutFrame);
        clearInterval(this.clock);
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
        const services = await getAiServices();
        const {settings, preset} = services;
        this.session = new AgentSession({
            provider: services.provider,
            models: services.models,
            makePicture: services.makePictureWith(this.handleEvent) || undefined,
            helperModels: services.helperModels,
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
    /** Shows a step the assistant is doing, and restarts its seconds counter. */
    setActivity (text) {
        this.setState({activity: text, activitySince: Date.now()});
    }
    startClock () {
        clearInterval(this.clock);
        this.setState({now: Date.now(), turnSince: Date.now(), activitySince: Date.now()});
        this.clock = setInterval(() => this.setState({now: Date.now()}), 1000);
    }
    stopClock () {
        clearInterval(this.clock);
    }
    addItem (type, data) {
        this.setState(state => ({items: [...state.items, item(type, data)]}));
    }
    handleEvent (event) {
        const {intl} = this.props;
        switch (event.type) {
        case 'thinking':
            this.setActivity(intl.formatMessage(messages.thinking));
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
                this.setActivity(text);
                this.addItem('activity', {text});
            }
            break;
        }
        case 'tool_end':
            if (!event.ok && event.name !== 'ask_user') {
                this.addItem('activity', {text: intl.formatMessage(messages.toolFailed)});
                // For developers (DevTools / E2E logs): what Devi got wrong. The child sees the friendly line above.
                // eslint-disable-next-line no-console
                console.warn('[Devi] tool failed', event.name, JSON.stringify(event.result).slice(0, 600));
            }
            break;
        case 'fallback':
            this.addItem('activity', {text: intl.formatMessage(messages.fallback)});
            break;
        case 'drawing': {
            const text = intl.formatMessage(messages.drawing);
            this.setActivity(text);
            this.addItem('activity', {text});
            break;
        }
        case 'picture_fallback':
            this.addItem('activity', {text: intl.formatMessage(messages.pictureFallback)});
            break;
        case 'waiting':
            this.startCountdown(event.seconds, event.reason);
            break;
        default:
        }
    }
    startCountdown (seconds, reason) {
        clearInterval(this.waitTimer);
        this.setState({waiting: seconds, waitReason: reason});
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
        this.startClock();
        this.abort = new AbortController();
        try {
            // A new request drops the waiting changes: put the project back as it was.
            await this.leavePreview(true);
            const session = await this.getSession();
            const result = await session.send(text, {signal: this.abort.signal});
            if (result.stopped === 'max_steps') this.addItem('ai', {text: result.text});
            if (result.stopped === 'cancelled') this.addItem('notice', {text: intl.formatMessage(messages.stopped)});
            if (result.question) this.addItem('ai', {text: result.question});
            if (result.modified) {
                const lines = describeChanges(intl, result.changes, result.scriptLog);
                const select = firstChangedSprite(result.changes);
                if (session.mode === 'auto') {
                    this.selectSprite(select);
                    this.addItem('changes', {lines, applied: true, issues: result.issues.length > 0});
                    this.setState({canUndo: true});
                } else {
                    this.setState({pending: {lines, select, issues: result.issues.length > 0, testing: false}});
                    await this.showPreview(select);
                }
            }
        } catch (e) {
            this.addItem('error', {text: describeError(intl, e)});
        } finally {
            clearInterval(this.waitTimer);
            this.stopClock();
            const seconds = Math.round((Date.now() - this.state.turnSince) / 1000);
            this.addItem('notice', {text: intl.formatMessage(messages.tookSeconds, {seconds})});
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
            if (pending.testing) this.props.vm.stopAll();
            this.preview = null;
            this.restoreZoom();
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
    async handleReject () {
        await this.leavePreview(true);
        if (this.session) this.session.reject();
        this.setState(state => ({
            pending: null,
            items: [...state.items, item('notice', {text: this.props.intl.formatMessage(messages.rejected)})]
        }));
    }
    /** Texts of the labels shown next to scripts in the preview. */
    previewTexts () {
        const {intl} = this.props;
        return {
            newScript: intl.formatMessage(messages.previewNew),
            replacing: intl.formatMessage(messages.previewReplacing),
            replaced: intl.formatMessage(messages.previewReplaced),
            removed: intl.formatMessage(messages.previewRemoved)
        };
    }
    /** Shows Devi's waiting changes in the blocks area: new scripts faded, replaced/removed ones outlined. */
    async showPreview (select) {
        const session = this.session;
        if (!session || !session.pendingDraft) return;
        this.preview = buildPreview({
            before: session.pendingBefore,
            draft: session.pendingDraft,
            scriptLog: session.pendingScriptLog,
            texts: this.previewTexts()
        });
        this.setState(state => ({pending: {...state.pending, sprites: this.preview.sprites}}));
        await this.host.setProject(this.preview.state, {select: this.preview.sprites[0] || select});
        this.scheduleGhosts();
    }
    /** Puts the project back as it was before the preview (restore) or just forgets the preview. */
    /** Gives the child's zoom back after a preview. */
    restoreZoom () {
        const blocks = window.ScratchBlocks;
        const workspace = blocks && blocks.getMainWorkspace && blocks.getMainWorkspace();
        if (workspace && this.savedScale !== undefined && workspace.setScale) workspace.setScale(this.savedScale);
        this.savedScale = undefined;
        this.zoomedSprites = null;
    }
    async leavePreview (restore) {
        const before = this.session && this.session.pendingBefore;
        const wasShowing = !!this.preview;
        this.preview = null;
        this.restoreZoom();
        if (this.state.pending && this.state.pending.testing) this.props.vm.stopAll();
        if (restore && wasShowing && before) await this.host.setProject(before);
    }
    handleWorkspaceUpdate () {
        if (this.preview) this.scheduleGhosts();
    }
    scheduleGhosts () {
        clearTimeout(this.ghostTimer);
        // After the editor has drawn the blocks of the sprite.
        this.ghostTimer = setTimeout(() => this.applyGhosts(), 80);
    }
    applyGhosts () {
        const blocks = window.ScratchBlocks;
        const workspace = blocks && blocks.getMainWorkspace && blocks.getMainWorkspace();
        const target = this.props.vm.editingTarget;
        // While trying Devi's version, the blocks look normal.
        if (!workspace || !target || !this.preview || (this.state.pending && this.state.pending.testing)) return;
        const name = target.isStage ? 'Stage' : target.getName();
        const marks = this.preview.marks[name];
        if (!marks) return;
        // Show old and new scripts together: zoom to fit once per sprite (the child's zoom comes back after).
        this.zoomedSprites = this.zoomedSprites || new Set();
        if (!this.zoomedSprites.has(name) && workspace.zoomToFit) {
            if (this.savedScale === undefined) this.savedScale = workspace.scale;
            this.zoomedSprites.add(name);
            workspace.zoomToFit();
        }
        for (const [ids, className] of [[marks.added, 'minidev-ghost-new'], [marks.old, 'minidev-ghost-old']]) {
            for (const id of ids) {
                const block = workspace.getBlockById(id);
                const svg = block && block.getSvgRoot && block.getSvgRoot();
                if (svg) svg.classList.add(className);
            }
        }
    }
    /** Runs Devi's version (without the old scripts and labels) on the stage, to try it before deciding. */
    async handleTestRun () {
        const session = this.session;
        if (!session || !session.pendingDraft) return;
        const target = this.props.vm.editingTarget;
        this.setState(state => ({pending: {...state.pending, testing: true}}));
        await this.host.setProject(session.pendingDraft, {select: target && (target.isStage ? 'Stage' : target.getName())});
        this.props.vm.greenFlag();
    }
    async handleTestStop () {
        this.props.vm.stopAll();
        const target = this.props.vm.editingTarget;
        this.setState(state => ({pending: {...state.pending, testing: false}}));
        if (this.preview) {
            await this.host.setProject(this.preview.state, {select: target && (target.isStage ? 'Stage' : target.getName())});
            this.scheduleGhosts();
        }
    }
    handleViewSprite (e) {
        this.selectSprite(e.currentTarget.dataset.sprite);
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
        this.setState({open}, () => this.applyLayout(true));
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
        resetAiServices();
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
                            {waiting > 0 ? intl.formatMessage(this.state.waitReason === 'rate_limit' ? messages.waiting : messages.waitingBusy, {seconds: waiting}) : activity}
                            <span className={styles.elapsed}>
                                {intl.formatMessage(messages.elapsed, {
                                    seconds: Math.max(0, Math.floor((this.state.now - this.state.activitySince) / 1000)),
                                    total: Math.max(0, Math.floor((this.state.now - this.state.turnSince) / 1000))
                                })}
                            </span>
                        </div>
                    )}
                </div>
                {pending && (
                    <div
                        className={styles.pending}
                        data-minidev="assistant-pending"
                    >
                        <strong>{intl.formatMessage(messages.changesTitle)}</strong>
                        <ul>{pending.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>
                        {pending.issues && <p className={styles.warning}>{intl.formatMessage(messages.issues)}</p>}
                        <p className={styles.legend}>
                            <span className={styles.legendNew}>{intl.formatMessage(messages.legendNew)}</span>
                            <span className={styles.legendOld}>{intl.formatMessage(messages.legendOld)}</span>
                        </p>
                        <p className={styles.note}>{intl.formatMessage(pending.testing ? messages.previewTesting : messages.previewBanner)}</p>
                        {pending.sprites && pending.sprites.length > 1 && (
                            <div className={styles.spriteButtons}>
                                {pending.sprites.map(sprite => (
                                    <button
                                        key={sprite}
                                        className={styles.linkButton}
                                        data-sprite={sprite}
                                        onClick={this.handleViewSprite}
                                    >{intl.formatMessage(messages.viewSprite, {sprite})}</button>
                                ))}
                            </div>
                        )}
                        <div className={styles.buttons}>
                            {pending.testing ? (
                                <button
                                    className={styles.secondaryButton}
                                    onClick={this.handleTestStop}
                                    data-minidev="assistant-test-stop"
                                >{intl.formatMessage(messages.testStop)}</button>
                            ) : (
                                <button
                                    className={styles.secondaryButton}
                                    onClick={this.handleTestRun}
                                    data-minidev="assistant-test-run"
                                >{intl.formatMessage(messages.testRun)}</button>
                            )}
                        </div>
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
        const {open, view, layout, resizing} = this.state;
        if (!open) {
            return (
                <button
                    className={layout.mode === 'button' ? styles.floatingButton : styles.collapsed}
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
                className={classNames(styles.panel, {
                    [styles.overlay]: layout.mode === 'overlay',
                    [styles.resizing]: resizing
                })}
                style={{width: `${layout.width}px`, flexBasis: `${layout.width}px`}}
                data-minidev="assistant"
            >
                <div
                    className={styles.resizeHandle}
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={intl.formatMessage(messages.resize)}
                    aria-valuenow={layout.width}
                    tabIndex={0}
                    title={intl.formatMessage(messages.resize)}
                    onPointerDown={this.handleResizeStart}
                    onPointerMove={this.handleResizeMove}
                    onPointerUp={this.handleResizeEnd}
                    onPointerCancel={this.handleResizeEnd}
                    onKeyDown={this.handleResizeKey}
                    onDoubleClick={this.handleResizeReset}
                    data-minidev="assistant-resize"
                />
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
    onSetStageLarge: PropTypes.func.isRequired,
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
    onSetStageSmall: () => dispatch(setStageSize(STAGE_SIZE_MODES.small)),
    onSetStageLarge: () => dispatch(setStageSize(STAGE_SIZE_MODES.large))
});

export default injectIntl(connect(mapStateToProps, mapDispatchToProps)(MiniDevAssistant));
