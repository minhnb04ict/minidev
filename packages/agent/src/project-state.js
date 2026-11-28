/**
 * A project as the agent sees it: {json, assets}.
 *   json:   project.json (the .sb3 format)
 *   assets: md5ext -> file contents (string for SVG, Uint8Array for binary files)
 * All helpers return new states; the input is not changed.
 */
import JSZip from 'jszip';
import {checkSvg, md5, md5Bytes} from './assets.js';

const NOTES_ID = 'minidev-notes';
const NOTES_HEADER = 'MiniDev project notes (written by the AI assistant; you can edit them):\n';
export const MAX_NOTES_LENGTH = 2000;

export const cloneState = state => ({json: JSON.parse(JSON.stringify(state.json)), assets: {...state.assets}});

export const fromSb3 = async bytes => {
    const zip = await JSZip.loadAsync(bytes);
    const json = JSON.parse(await zip.file('project.json').async('string'));
    const assets = {};
    for (const name of Object.keys(zip.files)) {
        if (name === 'project.json' || zip.files[name].dir) continue;
        assets[name] = name.endsWith('.svg') ? await zip.file(name).async('string') : await zip.file(name).async('uint8array');
    }
    return {json, assets};
};

export const toSb3 = async state => {
    const zip = new JSZip();
    zip.file('project.json', JSON.stringify(state.json));
    for (const [name, data] of Object.entries(state.assets)) zip.file(name, data);
    return zip.generateAsync({type: 'uint8array', compression: 'DEFLATE'});
};

const findTarget = (json, name) => json.targets.find(t => (name === 'Stage' ? t.isStage : !t.isStage && t.name === name));

const costumeFromSvg = (name, svg) => {
    const checked = checkSvg(svg);
    if (!checked.ok) throw new Error(`SVG rejected: ${checked.error}`);
    const assetId = md5(checked.svg);
    return {
        costume: {
            name,
            dataFormat: 'svg',
            assetId,
            md5ext: `${assetId}.svg`,
            rotationCenterX: checked.width / 2,
            rotationCenterY: checked.height / 2
        },
        svg: checked.svg
    };
};

/**
 * A costume from a picture (PNG for sprites, JPG for backdrops), stored at double resolution like
 * Scratch 3 does: a 240 px wide picture shows 120 px wide on the stage.
 * @param {string} name
 * @param {{bytes: Uint8Array, format: 'png'|'jpg', width: number, height: number}} picture
 */
const costumeFromPicture = (name, picture) => {
    if (!picture || !(picture.bytes instanceof Uint8Array) || !['png', 'jpg'].includes(picture.format)) {
        throw new Error('the picture is not a PNG or JPG');
    }
    if (picture.bytes.length > 2 * 1024 * 1024) throw new Error('the picture file is too big (over 2 MB)');
    const assetId = md5Bytes(picture.bytes);
    return {
        costume: {
            name,
            bitmapResolution: 2,
            dataFormat: picture.format,
            assetId,
            md5ext: `${assetId}.${picture.format}`,
            // In bitmap pixels (Scratch divides by bitmapResolution). The picture maker sets the pivot
            // from the sprite sheet rules (bottom-centre for characters); centre otherwise.
            rotationCenterX: Number.isFinite(picture.rotationCenterX) ? picture.rotationCenterX : Math.round(picture.width / 2),
            rotationCenterY: Number.isFinite(picture.rotationCenterY) ? picture.rotationCenterY : Math.round(picture.height / 2)
        },
        bytes: picture.bytes
    };
};

/** Adds an SVG costume to a sprite (or a backdrop when spriteName is "Stage"). */
export const addCostume = (state, spriteName, name, svg) => {
    const next = cloneState(state);
    const target = findTarget(next.json, spriteName);
    if (!target) throw new Error(`no sprite named "${spriteName}"`);
    if (target.costumes.some(c => c.name === name)) throw new Error(`"${spriteName}" already has a costume named "${name}"`);
    const {costume, svg: cleanSvg} = costumeFromSvg(name, svg);
    target.costumes.push(costume);
    next.assets[costume.md5ext] = cleanSvg;
    return next;
};

/** Shows a costume (or backdrop for "Stage") now: it becomes the current one. */
export const selectCostume = (state, spriteName, name) => {
    const next = cloneState(state);
    const target = findTarget(next.json, spriteName);
    const index = target ? target.costumes.findIndex(c => c.name === name) : -1;
    if (index < 0) throw new Error(`"${spriteName}" has no costume named "${name}"`);
    target.currentCostume = index;
    return next;
};

/**
 * Adds a picture costume (or backdrop for "Stage"); see costumeFromPicture.
 * @param {{index?: number}} [options] where to insert it (frames of one action stay together); default: at the end
 */
export const addPictureCostume = (state, spriteName, name, picture, {index} = {}) => {
    const next = cloneState(state);
    const target = findTarget(next.json, spriteName);
    if (!target) throw new Error(`no sprite named "${spriteName}"`);
    if (target.costumes.some(c => c.name === name)) throw new Error(`"${spriteName}" already has a costume named "${name}"`);
    const {costume, bytes} = costumeFromPicture(name, picture);
    const at = Number.isInteger(index) ? Math.max(0, Math.min(index, target.costumes.length)) : target.costumes.length;
    const shown = target.costumes[target.currentCostume || 0];
    target.costumes.splice(at, 0, costume);
    // Keep showing the same costume after the insert.
    if (shown) target.currentCostume = target.costumes.indexOf(shown);
    next.assets[costume.md5ext] = bytes;
    return next;
};

/**
 * @param {object} state
 * @param {{name: string, svg?: string, picture?: object, costumeName?: string, x?: number, y?: number}} sprite
 *   one of svg (drawn by the model) or picture (from an image model, see costumeFromPicture)
 */
export const createSprite = (state, {name, svg, picture, costumeName, x = 0, y = 0}) => {
    const next = cloneState(state);
    if (!name || name === 'Stage' || next.json.targets.some(t => t.name === name)) {
        throw new Error(`a sprite name must be new and not "Stage"; "${name}" cannot be used`);
    }
    const made = picture ? costumeFromPicture(costumeName || name, picture) : costumeFromSvg(costumeName || name, svg);
    const costume = made.costume;
    const cleanSvg = picture ? made.bytes : made.svg;
    const layerOrder = Math.max(0, ...next.json.targets.map(t => t.layerOrder || 0)) + 1;
    next.json.targets.push({
        isStage: false,
        name,
        variables: {},
        lists: {},
        broadcasts: {},
        blocks: {},
        comments: {},
        currentCostume: 0,
        costumes: [costume],
        sounds: [],
        volume: 100,
        layerOrder,
        visible: true,
        x,
        y,
        size: 100,
        direction: 90,
        draggable: false,
        rotationStyle: 'all around'
    });
    next.assets[costume.md5ext] = cleanSvg;
    return next;
};

export const readNotes = state => {
    const stage = state.json.targets.find(t => t.isStage);
    const comment = stage.comments && stage.comments[NOTES_ID];
    return comment ? comment.text.replace(NOTES_HEADER, '') : '';
};

/** Stores the notes as a minimized comment on the Stage, so they travel inside the .sb3. */
export const writeNotes = (state, text) => {
    if (text.length > MAX_NOTES_LENGTH) throw new Error(`notes are limited to ${MAX_NOTES_LENGTH} characters; keep only what matters`);
    const next = cloneState(state);
    const stage = next.json.targets.find(t => t.isStage);
    stage.comments = stage.comments || {};
    stage.comments[NOTES_ID] = {
        blockId: null, x: 520, y: 0, width: 400, height: 240, minimized: true,
        text: NOTES_HEADER + text
    };
    return next;
};
