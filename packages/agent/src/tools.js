/**
 * The agent's tools. Each tool works on the turn's draft project; nothing reaches the child's
 * project until the turn is accepted (see session.js).
 *
 * A tool returns a plain object. Problems are returned as {ok: false, error} (not thrown), so the
 * model reads what went wrong and fixes it.
 */
import {
    projectMap, findReferences, readScripts, writeScripts, deleteScript
} from '@minidev/sb3-dsl';
import {addCostume, createSprite, readNotes, writeNotes} from './project-state.js';

const SVG_HELP = 'A complete <svg> with width and height (at most 480x360; sprites usually 40-150 px), ' +
    'flat cartoon shapes (rect, circle, ellipse, path, polygon) and solid fills. No text, images, links or scripts.';

const str = description => ({type: 'string', description});
const object = (properties, required = Object.keys(properties)) => ({type: 'object', properties, required});

/**
 * @typedef {object} ToolContext
 * @property {() => {json: object, assets: object}} getDraft
 * @property {(state: {json: object, assets: object}) => void} setDraft Marks the project as modified.
 * @property {(state: object, options: object) => Promise<object>} [run] Runs a project (createVmRunner).
 * @property {(event: object) => void} emit
 */

/** @type {Array<{name: string, description: string, parameters: object, modifies?: boolean, endsTurn?: boolean,
 *   run: (args: object, ctx: ToolContext) => object|Promise<object>}>} */
export const TOOLS = [
    {
        name: 'get_project_map',
        description: 'Overview of the current project: sprites, costumes, sounds, variables, messages and a one-line list of scripts with their ids. Also returns the project notes.',
        parameters: object({}),
        run: (args, ctx) => ({map: projectMap(ctx.getDraft().json), notes: readNotes(ctx.getDraft()) || '(none)'})
    },
    {
        name: 'read_scripts',
        description: 'All scripts of one sprite (or "Stage") as text, with their ids. Read a sprite\'s scripts before changing them.',
        parameters: object({sprite: str('Sprite name, or "Stage"')}),
        run: ({sprite}, ctx) => ({sprite, scripts: readScripts(ctx.getDraft().json, sprite)})
    },
    {
        name: 'find_references',
        description: 'Every place a variable, list, message (broadcast), sprite, costume, sound or backdrop name is used, and whether it is read/written or sent/received.',
        parameters: object({name: str('The exact name to look for')}),
        run: ({name}, ctx) => ({name, references: findReferences(ctx.getDraft().json, name)})
    },
    {
        name: 'add_scripts',
        description: 'Adds new scripts to a sprite (or "Stage"), written in the block language. Existing scripts are kept. Separate scripts with a blank line.',
        parameters: object({sprite: str('Sprite name, or "Stage"'), code: str('Scripts in the block language')}),
        modifies: true,
        run: ({sprite, code}, ctx) => {
            const result = writeScripts(ctx.getDraft().json, sprite, code, {mode: 'append'});
            if (!result.ok) return {ok: false, errors: result.errors, hint: 'Fix the lines listed and call add_scripts again.'};
            ctx.setDraft({...ctx.getDraft(), json: result.project});
            return {ok: true, scriptIds: result.topLevelIds, created: summarizeCreated(result.created), warnings: result.warnings};
        }
    },
    {
        name: 'replace_script',
        description: 'Replaces one existing script (by id) with new code. Use it to fix or change a script; the rest of the sprite is kept.',
        parameters: object({
            sprite: str('Sprite name, or "Stage"'),
            script_id: str('The id shown by read_scripts or get_project_map'),
            code: str('The new script in the block language')
        }),
        modifies: true,
        run: ({sprite, script_id: scriptId, code}, ctx) => {
            const result = writeScripts(ctx.getDraft().json, sprite, code, {mode: 'replace', scriptId});
            if (!result.ok) return {ok: false, errors: result.errors};
            ctx.setDraft({...ctx.getDraft(), json: result.project});
            return {ok: true, scriptIds: result.topLevelIds, created: summarizeCreated(result.created), warnings: result.warnings};
        }
    },
    {
        name: 'delete_script',
        description: 'Deletes one script by id. Only delete scripts you wrote, or when the child asked for it.',
        parameters: object({sprite: str('Sprite name, or "Stage"'), script_id: str('Script id')}),
        modifies: true,
        run: ({sprite, script_id: scriptId}, ctx) => {
            ctx.setDraft({...ctx.getDraft(), json: deleteScript(ctx.getDraft().json, sprite, scriptId)});
            return {ok: true};
        }
    },
    {
        name: 'create_sprite',
        description: `Creates a new sprite with one costume drawn as SVG. ${SVG_HELP}`,
        parameters: object({
            name: str('New sprite name (short, may be Vietnamese)'),
            svg: str('The costume as SVG'),
            x: {type: 'number', description: 'Start x (-240 to 240)'},
            y: {type: 'number', description: 'Start y (-180 to 180)'}
        }, ['name', 'svg']),
        modifies: true,
        run: ({name, svg, x, y}, ctx) => {
            ctx.setDraft(createSprite(ctx.getDraft(), {name, svg, x: Number(x) || 0, y: Number(y) || 0}));
            return {ok: true, sprite: name};
        }
    },
    {
        name: 'add_costume',
        description: `Adds an SVG costume to a sprite, or a backdrop when sprite is "Stage". ${SVG_HELP} Backdrops should be 480x360.`,
        parameters: object({sprite: str('Sprite name, or "Stage" for a backdrop'), name: str('Costume name'), svg: str('The costume as SVG')}),
        modifies: true,
        run: ({sprite, name, svg}, ctx) => {
            ctx.setDraft(addCostume(ctx.getDraft(), sprite, name, svg));
            return {ok: true, sprite, costume: name};
        }
    },
    {
        name: 'run_project',
        description: 'Runs the project (green flag) for some seconds and reports sprite positions, variables, lists, speech bubbles and a position timeline. Use it to check that your scripts work. You can press keys or click sprites during the run.',
        parameters: object({
            seconds: {type: 'number', description: 'How long to run, 1 to 10'},
            actions: {
                type: 'array',
                description: 'Optional inputs during the run',
                items: {
                    type: 'object',
                    properties: {
                        at: {type: 'number', description: 'Seconds after the green flag'},
                        key: str('Key to press, like "space", "left arrow", "a"'),
                        hold: {type: 'number', description: 'Seconds to hold the key'},
                        click: str('Sprite name to click (or "Stage")')
                    }
                }
            }
        }, ['seconds']),
        run: async ({seconds, actions}, ctx) => {
            if (!ctx.run) return {ok: false, error: 'running the project is not available here'};
            return {ok: true, report: await ctx.run(ctx.getDraft(), {seconds, actions})};
        }
    },
    {
        name: 'update_plan',
        description: 'Shows the child your plan as a checklist. Call it at the start of a task with several steps, and again as steps get done.',
        parameters: object({
            items: {
                type: 'array',
                items: {type: 'object', properties: {text: str('Step, in the child\'s language, short'), done: {type: 'boolean'}}, required: ['text', 'done']}
            }
        }),
        run: ({items}, ctx) => {
            ctx.emit({type: 'plan', items: normalizePlan(items)});
            return {ok: true};
        }
    },
    {
        name: 'save_project_notes',
        description: 'Replaces the project notes: short facts worth remembering for this project (game idea, rules, controls, the child\'s choices). They are saved inside the project file.',
        parameters: object({text: str('All notes (max 2000 characters)')}),
        modifies: true,
        run: ({text}, ctx) => {
            ctx.setDraft(writeNotes(ctx.getDraft(), String(text)));
            return {ok: true};
        }
    },
    {
        name: 'ask_user',
        description: 'Asks the child a question and ends your turn. Use it only when you cannot continue without an answer.',
        parameters: object({question: str('The question, in the child\'s language')}),
        endsTurn: true,
        run: ({question}, ctx) => {
            ctx.emit({type: 'question', question});
            return {ok: true, waitingForAnswer: true};
        }
    }
];

/**
 * Models do not always follow the schema: accept plain strings and other common field names
 * ("step", "title", "task", "status": "done") so the child never sees "undefined".
 * @param {Array} items
 * @returns {Array<{text: string, done: boolean}>}
 */
export const normalizePlan = items => (Array.isArray(items) ? items : [])
    .map(i => {
        if (typeof i === 'string') return {text: i, done: false};
        if (!i || typeof i !== 'object') return null;
        const text = i.text || i.step || i.title || i.task || i.description || i.name || '';
        const done = i.done === true || /^(done|completed?|finished)$/i.test(String(i.status || ''));
        return text ? {text: String(text), done} : null;
    })
    .filter(Boolean);

const summarizeCreated = created => ({
    variables: (created.variables || []).map(v => v.name),
    lists: (created.lists || []).map(l => l.name),
    messages: (created.broadcasts || []).map(b => b.name)
});

export const READ_ONLY_TOOLS = new Set(['get_project_map', 'read_scripts', 'find_references', 'run_project', 'update_plan', 'ask_user']);

/** Tool definitions for the provider (without the run functions). */
export const toolDefinitions = ({readOnly = false, canRun = true} = {}) => TOOLS
    .filter(t => !readOnly || READ_ONLY_TOOLS.has(t.name))
    .filter(t => canRun || t.name !== 'run_project')
    .map(({name, description, parameters}) => ({name, description, parameters}));

export const getTool = name => TOOLS.find(t => t.name === name);
