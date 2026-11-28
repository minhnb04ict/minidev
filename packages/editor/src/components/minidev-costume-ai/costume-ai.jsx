/**
 * Devi in the Costumes tab: draw a new costume for the selected sprite (a new pose, to animate it) or
 * fix the selected costume with a comment ("make the shirt red"). The selected costume is sent to the
 * picture model as a reference, so the character stays the same. Results are shown first; the child
 * picks "Use it" or "No thanks", and a fix can be undone.
 */
import React from 'react';
import PropTypes from 'prop-types';
import bindAll from 'lodash.bindall';
import {injectIntl, intlShape, defineMessages} from 'react-intl';
import {nextFrame, parseFrameName} from '@minidev/agent';
import {getAiServices} from '../../lib/minidev/ai/ai-services';
import {describeError} from '../minidev-assistant/describe';
import styles from './costume-ai.css';

const messages = defineMessages({
    label: {id: 'minidev.costumeAi.label', defaultMessage: 'Devi draws', description: 'Label'},
    placeholder: {
        id: 'minidev.costumeAi.placeholder',
        defaultMessage: 'Describe a new pose (e.g. "jumping with arms up") or what to fix in this costume (e.g. "make the shirt red")',
        description: 'Input placeholder'
    },
    add: {id: 'minidev.costumeAi.add', defaultMessage: 'New costume', description: 'Button'},
    edit: {id: 'minidev.costumeAi.edit', defaultMessage: 'Fix this costume', description: 'Button'},
    addBackdrop: {id: 'minidev.costumeAi.addBackdrop', defaultMessage: 'New backdrop', description: 'Button'},
    editBackdrop: {id: 'minidev.costumeAi.editBackdrop', defaultMessage: 'Fix this backdrop', description: 'Button'},
    working: {id: 'minidev.costumeAi.working', defaultMessage: 'Drawing... {seconds} s', description: 'Progress'},
    stop: {id: 'minidev.costumeAi.stop', defaultMessage: 'Stop', description: 'Button'},
    use: {id: 'minidev.costumeAi.use', defaultMessage: 'Use it', description: 'Button'},
    discard: {id: 'minidev.costumeAi.discard', defaultMessage: 'No thanks', description: 'Button'},
    preview: {id: 'minidev.costumeAi.preview', defaultMessage: 'Drawn in {seconds} s. Use it?', description: 'Preview'},
    undo: {id: 'minidev.costumeAi.undo', defaultMessage: 'Undo the fix', description: 'Button'},
    noModel: {
        id: 'minidev.costumeAi.noModel',
        defaultMessage: 'No picture model is set up. Ask a grown-up to add a key for a provider that draws pictures (for example Agnes) in Devi\'s AI settings.',
        description: 'Error'
    }
});

/**
 * Moves the last costume of a sprite to `index`. Done on the sprite itself: TurboWarp addons replace
 * target.reorderCostume with folder-aware versions that do not move it.
 */
const moveLastCostume = (target, index) => {
    const costumes = target.sprite.costumes;
    const costume = costumes[costumes.length - 1];
    target.sprite.deleteCostumeAt(costumes.length - 1);
    target.sprite.addCostumeAt(costume, index);
};

class CostumeAI extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, ['handleText', 'handleAdd', 'handleEdit', 'handleStop', 'handleUse', 'handleDiscard', 'handleUndo']);
        this.state = {text: '', busy: null, since: 0, now: 0, preview: null, error: null, undo: null};
    }
    componentWillUnmount () {
        clearInterval(this.clock);
        if (this.abort) this.abort.abort();
        this.dropPreview();
    }
    handleText (e) {
        this.setState({text: e.target.value, error: null});
    }
    dropPreview () {
        if (this.state.preview) URL.revokeObjectURL(this.state.preview.url);
    }
    /** The costume shown in the editor, as a reference picture: {data, format}. */
    selectedCostume () {
        const target = this.props.vm.editingTarget;
        const costume = target && target.getCostumes()[this.props.costumeIndex];
        if (!costume || !costume.asset) return null;
        // The frame's cell, framing and pivot are kept for the new frame (sprite sheet rules).
        return {costume, reference: {
            data: costume.asset.data,
            format: costume.dataFormat,
            rotationCenterX: costume.rotationCenterX,
            rotationCenterY: costume.rotationCenterY,
            bitmapResolution: costume.bitmapResolution || 1,
            name: costume.name
        }};
    }
    async draw (action) {
        const text = this.state.text.trim();
        const selected = this.selectedCostume();
        if (!text || !selected || this.state.busy) return;
        this.dropPreview();
        this.setState({busy: action, since: Date.now(), now: Date.now(), preview: null, error: null});
        this.clock = setInterval(() => this.setState({now: Date.now()}), 1000);
        this.abort = new AbortController();
        try {
            const services = await getAiServices();
            const makePicture = services.makePictureWith();
            if (!makePicture) throw new Error(this.props.intl.formatMessage(messages.noModel));
            const target = this.props.vm.editingTarget;
            const kind = target.isStage ? 'backdrop' : 'sprite';
            // A new frame gets a rule name ({category}_{entity}_{action}_{direction}_{frame}), so the pose is
            // named too; a fix keeps the frame's name.
            const pose = action === 'add' && !target.isStage ?
                await services.describePose(text, {signal: this.abort.signal}) :
                {english: text, action: null};
            const picture = await makePicture(pose.english, kind, {
                signal: this.abort.signal,
                reference: selected.reference,
                mode: action === 'edit' ? 'edit' : 'new'
            });
            let frame = {name: selected.costume.name, index: null};
            if (action === 'add' && !target.isStage) {
                const shown = parseFrameName(selected.costume.name);
                frame = nextFrame(target.getCostumes().map(c => c.name), {
                    entity: target.getName(),
                    action: pose.action,
                    // The new pose faces the same way as the frame it came from (front: S when not named).
                    direction: shown ? shown.direction : 'S'
                });
            }
            const url = URL.createObjectURL(new Blob([picture.bytes], {type: picture.format === 'jpg' ? 'image/jpeg' : 'image/png'}));
            this.setState({preview: {
                action, picture, url, targetId: target.id, index: this.props.costumeIndex, name: selected.costume.name,
                frame,
                seconds: Math.round((Date.now() - this.state.since) / 1000)
            }});
        } catch (e) {
            if (!(e && e.code === 'aborted')) {
                this.setState({error: e && e.code ? describeError(this.props.intl, e) : String((e && e.message) || e)});
            }
        } finally {
            clearInterval(this.clock);
            this.abort = null;
            this.setState({busy: null});
        }
    }
    handleAdd () {
        this.draw('add');
    }
    handleEdit () {
        this.draw('edit');
    }
    handleStop () {
        if (this.abort) this.abort.abort();
    }
    /** Adds the picture as a new costume at the end of the sprite's costumes (it becomes the current one). */
    async addPicture (picture, name, targetId) {
        const {vm} = this.props;
        const storage = vm.runtime.storage;
        const format = picture.format === 'jpg' ? storage.DataFormat.JPG : storage.DataFormat.PNG;
        const asset = storage.createAsset(storage.AssetType.ImageBitmap, format, picture.bytes, null, true);
        const md5 = `${asset.assetId}.${format}`;
        await vm.addCostume(md5, {
            name,
            dataFormat: format,
            asset,
            md5,
            assetId: asset.assetId,
            bitmapResolution: 2,
            // Pivot from the sprite sheet rules (same as the reference frame).
            rotationCenterX: picture.rotationCenterX,
            rotationCenterY: picture.rotationCenterY,
            skinId: null
        }, targetId);
    }
    async handleUse () {
        const {preview} = this.state;
        const {vm} = this.props;
        if (!preview) return;
        try {
            if (preview.action === 'add') {
                await this.addPicture(preview.picture, preview.frame.name, preview.targetId);
                // Frames of one action stay together, in order.
                const target = vm.runtime.getTargetById(preview.targetId);
                if (target && Number.isInteger(preview.frame.index) && preview.frame.index < target.getCostumes().length - 1) {
                    moveLastCostume(target, preview.frame.index);
                    target.setCostume(preview.frame.index);
                    vm.emitTargetsUpdate();
                }
                this.setState({undo: null});
            } else {
                // A fixed costume replaces the old one at the same place, with the same name. It is a new costume
                // (not an in-place update) so the paint editor shows it; the old one is kept to undo the fix.
                const target = vm.editingTarget;
                if (!target || target.id !== preview.targetId) throw new Error('select the same sprite again');
                await this.addPicture(preview.picture, `${preview.name}-new`, target.id);
                moveLastCostume(target, preview.index);
                const restoreOld = vm.deleteCostume(preview.index + 1);
                vm.renameCostume(preview.index, preview.name);
                target.setCostume(preview.index);
                vm.emitTargetsUpdate();
                this.setState({undo: {targetId: target.id, index: preview.index, restoreOld}});
            }
            vm.runtime.emitProjectChanged();
        } catch (e) {
            this.setState({error: String((e && e.message) || e)});
        }
        this.dropPreview();
        this.setState({preview: null, text: ''});
    }
    handleDiscard () {
        this.dropPreview();
        this.setState({preview: null});
    }
    async handleUndo () {
        const {undo} = this.state;
        const {vm} = this.props;
        const target = vm.editingTarget;
        if (!undo || !undo.restoreOld || !target || target.id !== undo.targetId) return;
        // The old costume comes back at the end; move it to its place and remove the fixed one.
        await undo.restoreOld();
        moveLastCostume(target, undo.index);
        vm.deleteCostume(undo.index + 1);
        target.setCostume(undo.index);
        vm.emitTargetsUpdate();
        vm.runtime.emitProjectChanged();
        this.setState({undo: null});
    }
    render () {
        const {intl, vm} = this.props;
        const {text, busy, preview, error, undo} = this.state;
        const isStage = vm.editingTarget && vm.editingTarget.isStage;
        const t = (m, v) => intl.formatMessage(m, v);
        return (
            <div
                className={styles.bar}
                data-minidev="costume-ai"
            >
                <div className={styles.row}>
                    <span className={styles.label}>{`✨ ${t(messages.label)}`}</span>
                    <input
                        className={styles.input}
                        type="text"
                        value={text}
                        disabled={!!busy}
                        placeholder={t(messages.placeholder)}
                        onChange={this.handleText}
                    />
                    {busy ? (
                        <React.Fragment>
                            <span className={styles.working}>
                                <span className={styles.spinner} />
                                {t(messages.working, {seconds: Math.max(0, Math.floor((this.state.now - this.state.since) / 1000))})}
                            </span>
                            <button
                                className={styles.secondary}
                                onClick={this.handleStop}
                            >{t(messages.stop)}</button>
                        </React.Fragment>
                    ) : (
                        <React.Fragment>
                            <button
                                className={styles.primary}
                                disabled={!text.trim()}
                                onClick={this.handleAdd}
                                data-minidev="costume-ai-add"
                            >{t(isStage ? messages.addBackdrop : messages.add)}</button>
                            <button
                                className={styles.secondary}
                                disabled={!text.trim()}
                                onClick={this.handleEdit}
                                data-minidev="costume-ai-edit"
                            >{t(isStage ? messages.editBackdrop : messages.edit)}</button>
                        </React.Fragment>
                    )}
                    {undo && !busy && (
                        <button
                            className={styles.link}
                            onClick={this.handleUndo}
                        >{`↶ ${t(messages.undo)}`}</button>
                    )}
                </div>
                {error && <div className={styles.error}>{error}</div>}
                {preview && (
                    <div
                        className={styles.preview}
                        data-minidev="costume-ai-preview"
                    >
                        <img
                            src={preview.url}
                            alt=""
                            draggable={false}
                        />
                        <span>{t(messages.preview, {seconds: preview.seconds})}</span>
                        <button
                            className={styles.primary}
                            onClick={this.handleUse}
                            data-minidev="costume-ai-use"
                        >{t(messages.use)}</button>
                        <button
                            className={styles.secondary}
                            onClick={this.handleDiscard}
                        >{t(messages.discard)}</button>
                    </div>
                )}
            </div>
        );
    }
}

CostumeAI.propTypes = {
    costumeIndex: PropTypes.number.isRequired,
    intl: intlShape.isRequired,
    vm: PropTypes.object.isRequired
};

export default injectIntl(CostumeAI);
