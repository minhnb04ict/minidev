/**
 * MiniDev's 2D sprite sheet rules (based on "2D Game Sprite Sheet & Asset Design Rules" v1.0.0), applied
 * every time a costume is drawn or fixed for a character. In Scratch each frame is a costume, and the
 * costumes of one sprite are that character's sheet:
 *  - every frame of a character has exactly the same cell size (pixels);
 *  - the pivot (Scratch rotation center) is the same point in every frame: bottom-centre (0.5, 1.0) for
 *    characters, centre (0.5, 0.5) for projectiles and effects;
 *  - a 2-4 px margin is kept around the drawing; frames are not trimmed (so no trim metadata is needed);
 *  - PNG, 32-bit RGBA with clean alpha (fully transparent pixels carry no colour);
 *  - new characters use a power-of-two cell (256 x 256);
 *  - side view faces East (right) and is mirrored by code (Scratch's left-right rotation style), unless the
 *    character is asymmetric;
 *  - names: {category}_{entity_name}_{action}_{direction}_{frame_index} in snake_case
 *    (char_tera_jump_S_01), and frames of the same action and direction stay together, in order.
 */

export const SPRITE_RULES = Object.freeze({
    defaultCell: 256,
    recommendedCells: [16, 32, 64, 128, 256],
    marginPx: 4,
    paddingPx: 4,
    maxSheet: 4096,
    pivots: {character: {x: 0.5, y: 1.0}, object: {x: 0.5, y: 1.0}, effect: {x: 0.5, y: 0.5}, projectile: {x: 0.5, y: 0.5}},
    directions: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
    defaultDirection: 'E',
    categories: {character: 'char', object: 'obj', effect: 'fx', projectile: 'proj', backdrop: 'bg'}
});

export const isPowerOfTwo = n => Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;

/** ASCII snake_case: "Rồng con" -> "rong_con". */
export const snakeCase = text => String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'item';

export const normalizeDirection = direction => {
    const d = String(direction || '').toUpperCase();
    return SPRITE_RULES.directions.includes(d) ? d : SPRITE_RULES.defaultDirection;
};

/** The role's category code ("char", "fx"...). */
export const categoryFor = role => SPRITE_RULES.categories[role] || SPRITE_RULES.categories.character;

/** Pivot in normalized coordinates for a role. */
export const pivotFor = role => SPRITE_RULES.pivots[role] || SPRITE_RULES.pivots.character;

/** {category}_{entity}_{action}_{direction} (without the frame number). */
export const framePrefix = ({role = 'character', entity, action = 'idle', direction}) =>
    `${categoryFor(role)}_${snakeCase(entity)}_${snakeCase(action)}_${normalizeDirection(direction)}`;

const FRAME_NAME = /^([a-z]+)_([a-z0-9_]+)_([a-z0-9_]+)_(N|NE|E|SE|S|SW|W|NW)_(\d{2,})$/;

/** Parses a rule-following costume name, or null. */
export const parseFrameName = name => {
    const m = FRAME_NAME.exec(name || '');
    if (!m) return null;
    // entity and action are both snake_case: the action is the last word before the direction.
    const words = `${m[2]}_${m[3]}`.split('_');
    return {category: m[1], entity: words.slice(0, -1).join('_'), action: words[words.length - 1], direction: m[4], frame: Number(m[5])};
};

/**
 * The name for the next frame, and where it goes so that frames of the same action and direction stay
 * together in time order (columns of the sheet row).
 * @param {string[]} existingNames costume names of the sprite, in order
 * @param {{role?: string, entity: string, action?: string, direction?: string}} frame
 * @returns {{name: string, index: number}}
 */
export const nextFrame = (existingNames, frame) => {
    const prefix = framePrefix(frame);
    let last = -1;
    let highest = 0;
    existingNames.forEach((name, i) => {
        if (name.startsWith(`${prefix}_`)) {
            const n = Number(name.slice(prefix.length + 1));
            if (Number.isFinite(n)) {
                last = i;
                highest = Math.max(highest, n);
            }
        }
    });
    return {
        name: `${prefix}_${String(highest + 1).padStart(2, '0')}`,
        index: last >= 0 ? last + 1 : existingNames.length
    };
};

/**
 * Where a drawing goes inside its cell: scaled to fit inside the margin, bottom-centred for characters
 * (feet on the ground line) or centred for effects.
 * @returns {{x: number, y: number, width: number, height: number}} rectangle in the cell
 */
export const placeInCell = ({contentWidth, contentHeight, cellWidth, cellHeight, role = 'character', margin = SPRITE_RULES.marginPx}) => {
    const room = {width: cellWidth - (2 * margin), height: cellHeight - (2 * margin)};
    const scale = Math.min(room.width / contentWidth, room.height / contentHeight);
    const width = Math.max(1, Math.round(contentWidth * scale));
    const height = Math.max(1, Math.round(contentHeight * scale));
    const pivot = pivotFor(role);
    const x = Math.round((cellWidth - width) / 2);
    const y = pivot.y === 1 ? cellHeight - margin - height : Math.round((cellHeight - height) / 2);
    return {x, y, width, height};
};

/** Scratch rotation center (in bitmap pixels) for a cell and role. */
export const pivotPixels = (cellWidth, cellHeight, role = 'character') => {
    const p = pivotFor(role);
    return {x: Math.round(cellWidth * p.x), y: Math.round(cellHeight * p.y)};
};

/** Clean alpha: fully transparent pixels get no colour (avoids coloured fringes when scaled). In place. */
export const cleanAlpha = ({data}) => {
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) {
            data[i] = 0;
            data[i + 1] = 0;
            data[i + 2] = 0;
        }
    }
};

/**
 * Checks a character's frames against the rules (for a report or a test).
 * @param {Array<{name: string, width: number, height: number, rotationCenterX: number, rotationCenterY: number}>} frames
 * @returns {string[]} problems found (empty = follows the rules)
 */
export const checkFrames = frames => {
    const problems = [];
    if (!frames.length) return problems;
    const [first] = frames;
    for (const f of frames.slice(1)) {
        if (f.width !== first.width || f.height !== first.height) {
            problems.push(`${f.name}: cell ${f.width}x${f.height} differs from ${first.width}x${first.height}`);
        }
        if (f.rotationCenterX !== first.rotationCenterX || f.rotationCenterY !== first.rotationCenterY) {
            problems.push(`${f.name}: pivot (${f.rotationCenterX}, ${f.rotationCenterY}) differs from (${first.rotationCenterX}, ${first.rotationCenterY})`);
        }
    }
    for (const f of frames) if (!parseFrameName(f.name)) problems.push(`${f.name}: name does not follow {category}_{entity}_{action}_{direction}_{frame}`);
    return problems;
};
