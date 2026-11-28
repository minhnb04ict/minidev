/**
 * Checks SVG costumes written by the AI before they go into a project.
 * The SVG is rejected (not "cleaned") when it contains anything active or external:
 * the model is told why and writes a new one.
 */
import SparkMD5 from 'spark-md5';

export const MAX_SVG_LENGTH = 100000;

const FORBIDDEN = [
    [/<script/i, 'scripts are not allowed'],
    [/<foreignObject/i, 'foreignObject is not allowed'],
    [/<(iframe|embed|object|audio|video|image)\b/i, 'embedded images or media are not allowed; draw with shapes'],
    [/\son[a-z]+\s*=/i, 'event attributes (onclick...) are not allowed'],
    [/javascript:/i, 'javascript: links are not allowed'],
    [/(?:xlink:)?href\s*=\s*["'](?!#)/i, 'links to other files are not allowed (only #id references)'],
    [/@import/i, '@import is not allowed'],
    [/url\(\s*["']?(?!#)/i, 'url() may only point to #id inside the SVG'],
    [/<!ENTITY/i, 'entities are not allowed'],
    [/<text\b/i, 'text elements are not allowed; draw shapes instead (fonts differ between computers)']
];

const num = s => {
    const m = /^\s*([\d.]+)\s*(px)?\s*$/.exec(s || '');
    return m ? Number(m[1]) : NaN;
};

/**
 * @param {string} svg
 * @returns {{ok: true, svg: string, width: number, height: number} | {ok: false, error: string}}
 */
export const checkSvg = input => {
    if (typeof input !== 'string') return {ok: false, error: 'the SVG must be text'};
    let svg = input.trim().replace(/^<\?xml[^>]*\?>\s*/i, '').replace(/^<!DOCTYPE[^>]*>\s*/i, '');
    if (svg.length > MAX_SVG_LENGTH) return {ok: false, error: `the SVG is too long (max ${MAX_SVG_LENGTH} characters); use fewer shapes`};
    if (!/^<svg[\s>]/i.test(svg) || !/<\/svg>\s*$/i.test(svg)) return {ok: false, error: 'the text must be one <svg>...</svg> element'};
    for (const [pattern, error] of FORBIDDEN) {
        if (pattern.test(svg)) return {ok: false, error};
    }
    const open = /^<svg[^>]*>/i.exec(svg)[0];
    const attr = name => {
        const m = new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(open);
        return m ? m[1] : null;
    };
    let width = num(attr('width'));
    let height = num(attr('height'));
    const viewBox = (attr('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if ((!width || !height) && viewBox.length === 4 && viewBox[2] > 0 && viewBox[3] > 0) {
        width = viewBox[2];
        height = viewBox[3];
    }
    if (!(width > 0 && height > 0)) return {ok: false, error: 'give the <svg> a width and height (or a viewBox)'};
    if (width > 960 || height > 720) return {ok: false, error: 'the SVG is larger than 960x720; the stage is 480x360'};

    // Make the root element complete so every renderer reads it the same way.
    let fixed = open;
    if (!/\sxmlns\s*=/.test(fixed)) fixed = fixed.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    if (!attr('width')) fixed = fixed.replace(/^<svg/i, `<svg width="${width}"`);
    if (!attr('height')) fixed = fixed.replace(/^<svg/i, `<svg height="${height}"`);
    svg = fixed + svg.slice(open.length);
    return {ok: true, svg, width, height};
};

/** md5 of the UTF-8 bytes, as Scratch names assets. */
export const md5 = text => SparkMD5.hash(text);

/** md5 of binary data (PNG/JPG costumes). */
export const md5Bytes = bytes => SparkMD5.ArrayBuffer.hash(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
);
