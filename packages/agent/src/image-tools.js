/**
 * Turning a generated picture into a Scratch costume. Pure pixel work on {width, height, data}
 * (RGBA bytes, like ImageData), so it runs in browsers and is tested in Node; drawing and encoding
 * live in the editor (canvas).
 */

/** Words added to the child's description so pictures look like one game. */
export const pictureStyle = (description, kind) => (kind === 'backdrop' ?
    `${description}. Wide background scene for a children's video game, bright cheerful colors, flat cartoon ` +
    'illustration, simple shapes, no characters, no text, no letters, no frame.' :
    `${description}. One cute character or object for a children's video game, flat cartoon illustration, ` +
    'full body, centered, thick dark outline, bright cheerful colors, plain solid pure white background, ' +
    'no shadow, no ground, no text, no letters, no frame.');

const colorDistance = (data, i, r, g, b) => {
    const dr = data[i] - r;
    const dg = data[i + 1] - g;
    const db = data[i + 2] - b;
    return Math.sqrt((dr * dr) + (dg * dg) + (db * db));
};

/** The most common colour along the picture's border (the background), as [r, g, b]. */
export const borderColor = ({width, height, data}) => {
    const counts = new Map();
    const add = (x, y) => {
        const i = ((y * width) + x) * 4;
        // Group similar colours (32 levels per channel).
        const keyOf = (data[i] >> 3 << 16) | (data[i + 1] >> 3 << 8) | (data[i + 2] >> 3);
        const entry = counts.get(keyOf) || {n: 0, r: 0, g: 0, b: 0};
        entry.n++;
        entry.r += data[i];
        entry.g += data[i + 1];
        entry.b += data[i + 2];
        counts.set(keyOf, entry);
    };
    for (let x = 0; x < width; x++) {
        add(x, 0);
        add(x, height - 1);
    }
    for (let y = 0; y < height; y++) {
        add(0, y);
        add(width - 1, y);
    }
    let best = null;
    for (const entry of counts.values()) if (!best || entry.n > best.n) best = entry;
    return [best.r / best.n, best.g / best.n, best.b / best.n];
};

/**
 * Makes the background transparent: flood fill from the border through pixels close to the
 * background colour, so white parts inside the character (eyes, teeth) stay. Edges are softened.
 * Changes the pixels in place.
 * @param {{width: number, height: number, data: Uint8ClampedArray}} image
 * @param {{tolerance?: number}} [options] colour distance still counted as background
 * @returns {{removed: number}} share of pixels removed (0-1)
 */
export const removeBackground = (image, {tolerance = 40} = {}) => {
    const {width, height, data} = image;
    const [r, g, b] = borderColor(image);
    const seen = new Uint8Array(width * height);
    const stack = [];
    const push = (x, y) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const p = (y * width) + x;
        if (seen[p]) return;
        seen[p] = 1;
        if (colorDistance(data, p * 4, r, g, b) <= tolerance) stack.push(p);
        else seen[p] = 2; // edge of the character
    };
    for (let x = 0; x < width; x++) {
        push(x, 0);
        push(x, height - 1);
    }
    for (let y = 0; y < height; y++) {
        push(0, y);
        push(width - 1, y);
    }
    let removed = 0;
    while (stack.length) {
        const p = stack.pop();
        data[(p * 4) + 3] = 0;
        removed++;
        const x = p % width;
        const y = (p - x) / width;
        push(x + 1, y);
        push(x - 1, y);
        push(x, y + 1);
        push(x, y - 1);
    }
    // Soften: character pixels touching the background become partly transparent when close to it.
    for (let p = 0; p < width * height; p++) {
        if (seen[p] !== 2) continue;
        const d = colorDistance(data, p * 4, r, g, b);
        if (d < tolerance * 2) data[(p * 4) + 3] = Math.round(255 * Math.min(1, (d - tolerance) / tolerance));
    }
    return {removed: removed / (width * height)};
};

/**
 * The smallest rectangle holding all visible pixels, with a little margin.
 * @returns {{x: number, y: number, width: number, height: number}|null} null when the image is empty
 */
export const visibleBounds = ({width, height, data}, {alpha = 16, margin = 2} = {}) => {
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[(((y * width) + x) * 4) + 3] > alpha) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < 0) return null;
    const x = Math.max(0, minX - margin);
    const y = Math.max(0, minY - margin);
    return {x, y, width: Math.min(width, maxX + margin + 1) - x, height: Math.min(height, maxY + margin + 1) - y};
};

/** Size that fits inside max x max, keeping the shape. */
export const fitInside = (width, height, max) => {
    const scale = Math.min(1, max / Math.max(width, height));
    return {width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale))};
};

/** Source rectangle that fills a target aspect (crop the sides or the top/bottom). */
export const coverCrop = (width, height, targetWidth, targetHeight) => {
    const target = targetWidth / targetHeight;
    if (width / height > target) {
        const w = Math.round(height * target);
        return {x: Math.round((width - w) / 2), y: 0, width: w, height};
    }
    const h = Math.round(width / target);
    return {x: 0, y: Math.round((height - h) / 2), width, height: h};
};
