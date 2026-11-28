/**
 * Draws costumes for Devi with picture models (free first, any provider the family has a key for),
 * then turns the picture into a Scratch costume in the browser, following MiniDev's sprite sheet rules
 * (@minidev/agent sprite-rules.js):
 *  - a new character gets a 256 x 256 cell, drawn inside a 4 px margin, feet on the ground line
 *    (pivot bottom-centre); effects and projectiles are centred (pivot centre);
 *  - a new pose or a fix of an existing frame keeps that frame's cell size, framing and pivot: the frame is
 *    sent as the reference (padded to a square), and the same region is cut out of the answer;
 *  - PNG, 32-bit RGBA, clean alpha, double resolution (a 256 px cell shows 128 px on the stage);
 *  - backdrops: cropped to 4:3, 960 x 720 PNG.
 * A non-English description is translated first: picture models follow English best.
 */
import {PRESETS, createImageService} from '@minidev/ai-providers';
import {
    pictureStyle, removeBackground, visibleBounds, fitInside, coverCrop, SPRITE_RULES, placeInCell, pivotPixels, cleanAlpha
} from '@minidev/agent';
import {getApiKey} from './settings';

const BACKDROP = {width: 960, height: 720};
const REFERENCE_SIZE = 512;

/**
 * Picture service for every provider with picture models and a saved key.
 * @param {{allowPaid?: boolean}} options
 */
export const createPictureService = async ({allowPaid = false} = {}) => {
    const sources = [];
    for (const preset of PRESETS) {
        if (!preset.imageModels || !preset.imageModels.length) continue;
        const apiKey = await getApiKey(preset.id);
        if (apiKey) sources.push({id: preset.id, baseUrl: preset.baseUrl, apiKey, imageModels: preset.imageModels});
    }
    return createImageService({sources, allowPaid});
};

const base64ToBytes = data => {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
};

export const bytesToBase64 = bytes => {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(binary);
};

const canvasOf = (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
};

const encodePng = canvas => new Promise((resolve, reject) => {
    canvas.toBlob(async blob => {
        if (!blob) return reject(new Error('could not encode the picture'));
        resolve(new Uint8Array(await blob.arrayBuffer()));
    }, 'image/png');
});

/** Loads SVG text or PNG/JPG bytes as something drawable, with its size. */
const loadDrawable = async ({data, format}) => {
    if (format === 'svg') {
        const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
        const url = URL.createObjectURL(new Blob([text], {type: 'image/svg+xml'}));
        try {
            const img = await new Promise((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = () => reject(new Error('could not read the costume'));
                el.src = url;
            });
            return {image: img, width: img.width, height: img.height};
        } finally {
            URL.revokeObjectURL(url);
        }
    }
    const bytes = typeof data === 'string' ? base64ToBytes(data) : data;
    const image = await createImageBitmap(new Blob([bytes], {type: format === 'jpg' ? 'image/jpeg' : 'image/png'}));
    return {image, width: image.width, height: image.height};
};

/**
 * A frame as the reference picture: drawn at its cell size (bitmap pixels; vector costumes at double
 * resolution), on white, padded to a square (picture models answer squares). `crop` tells which part of the
 * answer is the frame, so the new frame gets the same cell and framing.
 * @param {{data: string|Uint8Array, format: string, rotationCenterX?: number, rotationCenterY?: number,
 *   bitmapResolution?: number}} costume
 * @returns {Promise<{image: {mimeType: string, data: string}, cell: {width: number, height: number},
 *   crop: {x: number, y: number, width: number, height: number}, pivot: {x: number, y: number}|null}>}
 */
export const prepareReference = async costume => {
    const loaded = await loadDrawable(costume);
    const vector = costume.format === 'svg';
    const scale = vector ? 2 : 1;
    const cell = {width: Math.round(loaded.width * scale), height: Math.round(loaded.height * scale)};
    const side = Math.max(cell.width, cell.height);
    const out = REFERENCE_SIZE / side;
    const canvas = canvasOf(REFERENCE_SIZE, REFERENCE_SIZE);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, REFERENCE_SIZE, REFERENCE_SIZE);
    const x = (side - cell.width) / 2;
    const y = (side - cell.height) / 2;
    ctx.drawImage(loaded.image, x * out, y * out, cell.width * out, cell.height * out);
    if (loaded.image.close) loaded.image.close();
    const pivot = Number.isFinite(costume.rotationCenterX) ? {
        // Vector rotation centers are in stage units; bitmap ones in bitmap pixels.
        x: Math.round(costume.rotationCenterX * (vector ? 2 : 1)),
        y: Math.round(costume.rotationCenterY * (vector ? 2 : 1))
    } : null;
    return {
        image: {mimeType: 'image/png', data: canvas.toDataURL('image/png').split(',')[1]},
        cell,
        crop: {x: x / side, y: y / side, width: cell.width / side, height: cell.height / side},
        pivot
    };
};

/** Background out, clean alpha. Keeps the picture if nothing (or everything) looked like background. */
const cutOut = (ctx, width, height) => {
    const pixels = ctx.getImageData(0, 0, width, height);
    const original = new Uint8ClampedArray(pixels.data);
    const {removed} = removeBackground(pixels);
    if (removed > 0.97) pixels.data.set(original);
    cleanAlpha(pixels);
    ctx.putImageData(pixels, 0, 0);
    return pixels;
};

const finishCell = async canvas => {
    const ctx = canvas.getContext('2d');
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    cleanAlpha(pixels);
    ctx.putImageData(pixels, 0, 0);
    return encodePng(canvas);
};

/**
 * A sprite frame from a generated picture.
 * @param {ImageBitmap} image the model's answer
 * @param {{role?: string, reference?: object}} options reference: from prepareReference (same cell and framing)
 * @returns {Promise<{bytes: Uint8Array, format: 'png', width: number, height: number, rotationCenterX: number,
 *   rotationCenterY: number}>}
 */
export const spriteFromImage = async (image, {role = 'character', reference} = {}) => {
    const work = fitInside(image.width, image.height, 768);
    const canvas = canvasOf(work.width, work.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, work.width, work.height);
    const pixels = cutOut(ctx, work.width, work.height);

    if (reference) {
        // Same cell, same framing, same pivot as the reference frame.
        const {cell, crop} = reference;
        const out = canvasOf(cell.width, cell.height);
        out.getContext('2d').drawImage(canvas,
            crop.x * work.width, crop.y * work.height, crop.width * work.width, crop.height * work.height,
            0, 0, cell.width, cell.height);
        const pivot = reference.pivot || pivotPixels(cell.width, cell.height, role);
        return {
            bytes: await finishCell(out), format: 'png', width: cell.width, height: cell.height,
            rotationCenterX: pivot.x, rotationCenterY: pivot.y
        };
    }

    // A new character: power-of-two cell, margin, feet on the ground line (or centred for effects).
    const size = SPRITE_RULES.defaultCell;
    const bounds = visibleBounds(pixels, {margin: 0}) || {x: 0, y: 0, width: work.width, height: work.height};
    const place = placeInCell({contentWidth: bounds.width, contentHeight: bounds.height, cellWidth: size, cellHeight: size, role});
    const out = canvasOf(size, size);
    out.getContext('2d').drawImage(canvas, bounds.x, bounds.y, bounds.width, bounds.height, place.x, place.y, place.width, place.height);
    const pivot = pivotPixels(size, size, role);
    return {
        bytes: await finishCell(out), format: 'png', width: size, height: size,
        rotationCenterX: pivot.x, rotationCenterY: pivot.y
    };
};

export const backdropFromImage = async (image, {reference} = {}) => {
    const out = canvasOf(BACKDROP.width, BACKDROP.height);
    if (reference) {
        // A fixed backdrop keeps the framing of the one it came from.
        const {crop} = reference;
        out.getContext('2d').drawImage(image, crop.x * image.width, crop.y * image.height,
            crop.width * image.width, crop.height * image.height, 0, 0, BACKDROP.width, BACKDROP.height);
    } else {
        const crop = coverCrop(image.width, image.height, 4, 3);
        out.getContext('2d').drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, BACKDROP.width, BACKDROP.height);
    }
    return {
        bytes: await encodePng(out), format: 'png', width: BACKDROP.width, height: BACKDROP.height,
        rotationCenterX: BACKDROP.width / 2, rotationCenterY: BACKDROP.height / 2
    };
};

/** What the picture model is asked for. */
export const picturePrompt = (description, kind, {reference, mode}) => {
    if (mode === 'edit') {
        return `Edit the reference picture: ${description}. Keep everything else exactly the same ` +
            '(same character, design, colours, outfit, pose, size, position in the picture and art style). ' +
            (kind === 'backdrop' ? 'No text.' : 'Plain solid pure white background, no text.');
    }
    if (reference) {
        return pictureStyle('The same character as in the reference picture, with exactly the same design, face, ' +
            'colours, outfit and proportions, drawn at the same size and position in the picture (feet on the same ' +
            `ground line), ${description}`, kind);
    }
    return pictureStyle(description, kind);
};

/**
 * @param {{generate: Function}} service from createPictureService
 * @param {(event: object) => void} [onEvent] told when a picture model is busy and another is tried
 * @param {(text: string, options: object) => Promise<string>} [translate] to English, for non-English descriptions
 * @returns {(description: string, kind: 'sprite'|'backdrop', options?: {signal?: AbortSignal,
 *   reference?: object, mode?: 'new'|'edit', role?: string}) => Promise<object>}
 *   reference: the frame to match ({data, format, rotationCenterX, rotationCenterY, bitmapResolution})
 */
export const createPictureMaker = (service, onEvent, translate) => async (description, kind, {signal, reference, mode, role} = {}) => {
    const english = translate ? await translate(description, {signal}) : description;
    const prepared = reference ? await prepareReference(reference) : null;
    const picture = await service.generate({
        prompt: picturePrompt(english, kind, {reference, mode}),
        // With a reference the answer is a square (the reference was padded to one).
        aspect: kind === 'backdrop' && !prepared ? '4:3' : '1:1',
        images: prepared ? [prepared.image] : [],
        signal,
        onFallback: (from, error, to) => onEvent && onEvent({type: 'picture_fallback', from, to, code: error.code})
    });
    const image = await createImageBitmap(new Blob([base64ToBytes(picture.data)], {type: picture.mimeType}));
    try {
        return kind === 'backdrop' ?
            await backdropFromImage(image, {reference: prepared}) :
            await spriteFromImage(image, {role, reference: prepared});
    } finally {
        if (image.close) image.close();
    }
};

/** PNG/JPG bytes as ImageData. */
export const bytesToImageData = async (bytes, format) => {
    const image = await createImageBitmap(new Blob([bytes], {type: format === 'jpg' ? 'image/jpeg' : 'image/png'}));
    // Read the size first: a closed ImageBitmap reports 0 x 0.
    const {width, height} = image;
    const canvas = canvasOf(width, height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    if (image.close) image.close();
    return ctx.getImageData(0, 0, width, height);
};
