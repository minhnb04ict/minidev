/**
 * Draws costumes for Devi with picture models (free first, any provider the family has a key for),
 * then turns the picture into a Scratch costume in the browser:
 *  - sprites: background removed, trimmed, at most 280 px (shown at 140 px: double resolution), PNG;
 *  - backdrops: cropped to 4:3, 960x720 (shown at 480x360), JPEG.
 */
import {PRESETS, createImageService} from '@minidev/ai-providers';
import {pictureStyle, removeBackground, visibleBounds, fitInside, coverCrop} from '@minidev/agent';
import {getApiKey} from './settings';

const SPRITE_MAX = 280;
const BACKDROP = {width: 960, height: 720};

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

const loadImage = async ({mimeType, data}) => createImageBitmap(new Blob([base64ToBytes(data)], {type: mimeType}));

const canvasOf = (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
};

const encode = (canvas, type, quality) => new Promise((resolve, reject) => {
    canvas.toBlob(async blob => {
        if (!blob) return reject(new Error('could not encode the picture'));
        resolve(new Uint8Array(await blob.arrayBuffer()));
    }, type, quality);
});

export const spriteFromImage = async image => {
    // Work at a moderate size: fast background removal, enough detail for the final 280 px.
    const work = fitInside(image.width, image.height, 640);
    const canvas = canvasOf(work.width, work.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, work.width, work.height);
    const pixels = ctx.getImageData(0, 0, work.width, work.height);
    const original = new Uint8ClampedArray(pixels.data);
    const {removed} = removeBackground(pixels);
    // Nothing (or everything) looked like background: keep the picture as it was.
    if (removed > 0.97) pixels.data.set(original);
    ctx.putImageData(pixels, 0, 0);
    const bounds = visibleBounds(pixels) || {x: 0, y: 0, width: work.width, height: work.height};
    const size = fitInside(bounds.width, bounds.height, SPRITE_MAX);
    const out = canvasOf(size.width, size.height);
    out.getContext('2d').drawImage(canvas, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, size.width, size.height);
    return {bytes: await encode(out, 'image/png'), format: 'png', width: size.width, height: size.height};
};

export const backdropFromImage = async image => {
    const crop = coverCrop(image.width, image.height, 4, 3);
    const out = canvasOf(BACKDROP.width, BACKDROP.height);
    out.getContext('2d').drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, BACKDROP.width, BACKDROP.height);
    return {bytes: await encode(out, 'image/jpeg', 0.88), format: 'jpg', width: BACKDROP.width, height: BACKDROP.height};
};

/**
 * @param {{generate: Function}} service from createPictureService
 * @param {(event: object) => void} [onEvent] told when a picture model is busy and another is tried
 * @returns {(description: string, kind: 'sprite'|'backdrop', options?: {signal?: AbortSignal}) => Promise<object>}
 */
export const createPictureMaker = (service, onEvent) => async (description, kind, {signal} = {}) => {
    const picture = await service.generate({
        prompt: pictureStyle(description, kind),
        aspect: kind === 'backdrop' ? '4:3' : '1:1',
        signal,
        onFallback: (from, error, to) => onEvent && onEvent({type: 'picture_fallback', from, to, code: error.code})
    });
    const image = await loadImage(picture);
    try {
        return kind === 'backdrop' ? await backdropFromImage(image) : await spriteFromImage(image);
    } finally {
        if (image.close) image.close();
    }
};
