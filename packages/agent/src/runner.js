/**
 * Runs a project for a few seconds and reports what happened, so the agent can check its work.
 * The VM is passed in: tests use the official scratch-vm; the editor uses its own VM, off screen.
 */
import {toSb3} from './project-state.js';

export const MAX_RUN_SECONDS = 10;

const KEY_NAMES = {
    'space': ' ',
    'left arrow': 'ArrowLeft',
    'right arrow': 'ArrowRight',
    'up arrow': 'ArrowUp',
    'down arrow': 'ArrowDown',
    'enter': 'Enter'
};

// Blocks that need the renderer (sprite sizes and pixels) to work.
const RENDERER_OPCODES = new Set([
    'sensing_touchingobject', 'sensing_touchingcolor', 'sensing_coloristouchingcolor', 'motion_ifonedgebounce'
]);

const keyEventName = key => KEY_NAMES[String(key).toLowerCase()] || String(key).toLowerCase();
const round = n => Math.round(n * 10) / 10;

const spriteState = (runtime, target) => {
    const clones = runtime.targets.filter(t => !t.isOriginal && t.sprite === target.sprite).length;
    const costume = target.getCostumes()[target.currentCostume];
    const bubble = target.getCustomState && target.getCustomState('Scratch.looks');
    return {
        name: target.getName(),
        x: round(target.x),
        y: round(target.y),
        direction: round(target.direction),
        costume: costume ? costume.name : null,
        size: round(target.size),
        visible: target.visible,
        saying: bubble && bubble.text ? bubble.text : null,
        clones
    };
};

const variablesOf = runtime => {
    const vars = {};
    const lists = {};
    for (const target of runtime.targets.filter(t => t.isOriginal)) {
        for (const v of Object.values(target.variables)) {
            const key = target.isStage ? v.name : `${target.getName()}.${v.name}`;
            if (v.type === 'list') lists[key] = v.value.slice(0, 10).concat(v.value.length > 10 ? [`... (${v.value.length} items)`] : []);
            else if (v.type === '') vars[key] = v.value;
        }
    }
    return {vars, lists};
};

const takeSnapshot = runtime => {
    const stage = runtime.getTargetForStage();
    const backdrop = stage.getCostumes()[stage.currentCostume];
    const {vars, lists} = variablesOf(runtime);
    return {
        sprites: runtime.targets.filter(t => t.isOriginal && !t.isStage).map(t => spriteState(runtime, t)),
        backdrop: backdrop ? backdrop.name : null,
        variables: vars,
        lists
    };
};

/**
 * Without a renderer (Node), touching, edge bouncing and stage fencing do not work; the report says so.
 * In the editor, pass setupVM that attaches a renderer to get the same results as on screen.
 * @param {{VirtualMachine: Function, Storage?: Function, setupVM?: (vm: object) => void,
 *   teardownVM?: (vm: object) => void}} deps teardownVM: free what setupVM made (for example a WebGL context).
 * @returns {(state: {json: object, assets: object}, options?: {seconds?: number,
 *   actions?: Array<{at?: number, key?: string, hold?: number, click?: string}>}) => Promise<object>}
 */
export const createVmRunner = ({VirtualMachine, Storage, setupVM, teardownVM}) => async (state, options = {}) => {
    const seconds = Math.min(MAX_RUN_SECONDS, Math.max(0.5, Number(options.seconds) || 3));
    const actions = Array.isArray(options.actions) ? options.actions.slice(0, 20) : [];
    const vm = new VirtualMachine();
    if (Storage) vm.attachStorage(new Storage());
    vm.setCompatibilityMode(true);
    if (setupVM) setupVM(vm);

    const started = Date.now();
    const now = () => round((Date.now() - started) / 1000);
    const said = [];
    const warnings = [];
    vm.runtime.on('SAY', (target, type, text) => {
        if (text !== '' && said.length < 30) said.push({t: now(), sprite: target.getName(), [type]: String(text)});
    });

    await vm.loadProject(await toSb3(state));
    const timers = [];
    const timeline = [];
    let stillRunning = false;
    let snapshot = null;
    try {
        vm.start();
        vm.greenFlag();
        const opcodes = new Set();
        for (const t of vm.runtime.targets) for (const b of Object.values(t.blocks._blocks)) opcodes.add(b.opcode);
        if (!opcodes.has('event_whenflagclicked')) warnings.push('no "when flag clicked" script: nothing starts on the green flag');
        if (!vm.renderer) {
            const needsRenderer = [...opcodes].filter(op => RENDERER_OPCODES.has(op));
            warnings.push('this test run has no screen: sprites are not kept inside the stage edges' +
                (needsRenderer.length ? `, and ${needsRenderer.join(', ')} cannot be checked here (they never become true). ` +
                    'Do not change these scripts because of that; they work in the editor.' : '.'));
        }

        for (const action of actions) {
            const at = Math.max(0, Number(action.at) || 0) * 1000;
            if (action.key) {
                const key = keyEventName(action.key);
                const hold = Math.max(0.05, Number(action.hold) || 0.2) * 1000;
                timers.push(setTimeout(() => vm.postIOData('keyboard', {key, isDown: true}), at));
                timers.push(setTimeout(() => vm.postIOData('keyboard', {key, isDown: false}), at + hold));
            } else if (action.click) {
                timers.push(setTimeout(() => {
                    const target = action.click === 'Stage' ? vm.runtime.getTargetForStage() : vm.runtime.getSpriteTargetByName(action.click);
                    if (!target) {
                        warnings.push(`cannot click "${action.click}": no such sprite`);
                        return;
                    }
                    vm.runtime.startHats(target.isStage ? 'event_whenstageclicked' : 'event_whenthisspriteclicked', null, target);
                }, at));
            }
        }

        const originals = () => vm.runtime.targets.filter(t => t.isOriginal && !t.isStage).slice(0, 8);
        for (let s = 1; s <= Math.floor(seconds); s++) {
            timers.push(setTimeout(() => {
                const positions = {};
                for (const t of originals()) positions[t.getName()] = [Math.round(t.x), Math.round(t.y)];
                timeline.push({t: s, positions});
            }, s * 1000 - 20));
        }
        await new Promise(resolve => timers.push(setTimeout(resolve, seconds * 1000)));
        // Scripts still running at the end (for example a "forever" loop): normal for games.
        stillRunning = vm.runtime.threads.length > 0;
        // Read the state before stopping: "stop all" removes clones and speech bubbles.
        snapshot = takeSnapshot(vm.runtime);
    } finally {
        timers.forEach(clearTimeout);
        vm.stopAll();
        if (vm.quit) vm.quit();
        else vm.stop();
        if (teardownVM) {
            try {
                teardownVM(vm);
            } catch (e) { /* cleanup must not hide the result */ }
        }
    }

    return {
        seconds,
        ...snapshot,
        said,
        timeline,
        stillRunning,
        warnings
    };
};
