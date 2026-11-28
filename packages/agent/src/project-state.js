/**
 * A project as the agent sees it: {json, assets}.
 *   json:   project.json (the .sb3 format)
 *   assets: md5ext -> file contents (string for SVG, Uint8Array for binary files)
 * All helpers return new states; the input is not changed.
 */
import JSZip from 'jszip';
import {checkSvg, md5} from './assets.js';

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

export const createSprite = (state, {name, svg, costumeName, x = 0, y = 0}) => {
    const next = cloneState(state);
    if (!name || name === 'Stage' || next.json.targets.some(t => t.name === name)) {
        throw new Error(`a sprite name must be new and not "Stage"; "${name}" cannot be used`);
    }
    const {costume, svg: cleanSvg} = costumeFromSvg(costumeName || name, svg);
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
