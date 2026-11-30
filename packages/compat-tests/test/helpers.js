// Shared helpers: load both VMs, build fixture projects, run projects headless.
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '..', '..', '..');
const editorDir = path.join(repoRoot, 'packages', 'editor');

// MiniDev's VM: TurboWarp's scratch-vm as installed in the editor, set up the same way the editor does.
const MiniDevVM = require(path.join(editorDir, 'node_modules', 'scratch-vm'));
const MiniDevStorage = require(path.join(editorDir, 'node_modules', '@turbowarp', 'scratch-storage'));
const {setupMiniDevVM} = await import(
    new URL(`file:///${path.join(editorDir, 'src', 'lib', 'minidev', 'setup-vm.js').replace(/\\/g, '/')}`)
);

// Vanilla Scratch: the official scratch-vm. Its published Node bundle fails to start
// (missing jsdom stylesheet), so its source entry is loaded instead.
const VanillaVM = require(path.join(repoRoot, 'node_modules', '@scratch', 'scratch-vm', 'src', 'index.js'));
const {ScratchStorage: VanillaStorage} = require('@scratch/scratch-storage');

export const parseSb3 = buffer => new Promise((resolve, reject) => {
    require('scratch-parser')(buffer, false, (err, result) => {
        if (err) reject(err instanceof Error ? err : new Error(JSON.stringify(err)));
        else resolve(result);
    });
});

export const createMiniDevVM = () => {
    const vm = new MiniDevVM();
    vm.attachStorage(new MiniDevStorage());
    vm.setCompatibilityMode(true);
    setupMiniDevVM(vm);
    return vm;
};

export const createVanillaVM = () => {
    const vm = new VanillaVM();
    vm.attachStorage(new VanillaStorage());
    vm.setCompatibilityMode(true);
    return vm;
};

/** Runs the green flag and steps the VM for a number of frames without timers. */
export const runFrames = (vm, frames) => {
    // vm.start() normally sets the step time; vanilla scratch-vm runs no threads without it.
    if (!vm.runtime.currentStepTime) {
        vm.runtime.currentStepTime = 1000 / 30;
    }
    vm.greenFlag();
    for (let i = 0; i < frames; i++) {
        vm.runtime._step();
    }
};

export const getSprite = (vm, name) => vm.runtime.targets.find(t => t.isOriginal && t.getName() === name);

export const getStageVariable = (vm, name) => {
    const stage = vm.runtime.getTargetForStage();
    return Object.values(stage.variables).find(v => v.name === name);
};

const svg = (color, w, h) => Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<rect width="${w}" height="${h}" fill="${color}"/></svg>`
);

const asset = data => {
    const assetId = createHash('md5').update(data).digest('hex');
    return {assetId, md5ext: `${assetId}.svg`, data};
};

/**
 * A small project that touches the main block categories:
 * events, variables, control (repeat), motion, broadcast, looks.
 * Expected after the green flag: Mèo x = 50, "điểm" = 5, Mèo says "Thắng rồi!".
 * @param {{turboWarpConfig?: object}} options Add TurboWarp's settings comment to the stage.
 * @returns {Promise<Buffer>} The .sb3 file.
 */
export const buildFixtureSb3 = async ({turboWarpConfig} = {}) => {
    const backdrop = asset(svg('#ffffff', 480, 360));
    const costume = asset(svg('#ff8c1a', 40, 40));

    const stageComments = {};
    if (turboWarpConfig) {
        stageComments['tw-config'] = {
            blockId: null, x: 0, y: 0, width: 350, height: 170, minimized: false,
            text: 'Configuration for https://turbowarp.org/\nYou can move, resize, and minimize this comment, ' +
                'but don\'t edit it by hand. This comment can be deleted to remove the stored settings.\n' +
                `${JSON.stringify(turboWarpConfig)} // _twconfig_`
        };
    }

    const project = {
        targets: [
            {
                isStage: true, name: 'Stage',
                variables: {'var-score': ['điểm', 0]},
                lists: {},
                broadcasts: {'bc-win': 'thắng'},
                blocks: {},
                comments: stageComments,
                currentCostume: 0,
                costumes: [{name: 'nền', dataFormat: 'svg', assetId: backdrop.assetId,
                    md5ext: backdrop.md5ext, rotationCenterX: 240, rotationCenterY: 180}],
                sounds: [], volume: 100, layerOrder: 0,
                tempo: 60, videoTransparency: 50, videoState: 'on', textToSpeechLanguage: null
            },
            {
                isStage: false, name: 'Mèo',
                variables: {}, lists: {}, broadcasts: {},
                blocks: {
                    flag: {opcode: 'event_whenflagclicked', next: 'set', parent: null,
                        inputs: {}, fields: {}, shadow: false, topLevel: true, x: 0, y: 0},
                    set: {opcode: 'data_setvariableto', next: 'repeat', parent: 'flag',
                        inputs: {VALUE: [1, [10, '0']]}, fields: {VARIABLE: ['điểm', 'var-score']},
                        shadow: false, topLevel: false},
                    repeat: {opcode: 'control_repeat', next: 'bcast', parent: 'set',
                        inputs: {TIMES: [1, [6, '5']], SUBSTACK: [2, 'move']}, fields: {},
                        shadow: false, topLevel: false},
                    move: {opcode: 'motion_movesteps', next: 'change', parent: 'repeat',
                        inputs: {STEPS: [1, [4, '10']]}, fields: {}, shadow: false, topLevel: false},
                    change: {opcode: 'data_changevariableby', next: null, parent: 'move',
                        inputs: {VALUE: [1, [4, '1']]}, fields: {VARIABLE: ['điểm', 'var-score']},
                        shadow: false, topLevel: false},
                    bcast: {opcode: 'event_broadcast', next: null, parent: 'repeat',
                        inputs: {BROADCAST_INPUT: [1, [11, 'thắng', 'bc-win']]}, fields: {},
                        shadow: false, topLevel: false},
                    recv: {opcode: 'event_whenbroadcastreceived', next: 'say', parent: null,
                        inputs: {}, fields: {BROADCAST_OPTION: ['thắng', 'bc-win']},
                        shadow: false, topLevel: true, x: 0, y: 300},
                    say: {opcode: 'looks_say', next: null, parent: 'recv',
                        inputs: {MESSAGE: [1, [10, 'Thắng rồi!']]}, fields: {},
                        shadow: false, topLevel: false}
                },
                comments: {},
                currentCostume: 0,
                costumes: [{name: 'mèo', dataFormat: 'svg', assetId: costume.assetId,
                    md5ext: costume.md5ext, rotationCenterX: 20, rotationCenterY: 20}],
                sounds: [], volume: 100, layerOrder: 1,
                visible: true, x: 0, y: 0, size: 100, direction: 90,
                draggable: false, rotationStyle: 'all around'
            }
        ],
        monitors: [],
        extensions: [],
        meta: {semver: '3.0.0', vm: '0.2.0', agent: 'MiniDev compat-tests'}
    };

    const zip = new JSZip();
    zip.file('project.json', JSON.stringify(project));
    zip.file(backdrop.md5ext, backdrop.data);
    zip.file(costume.md5ext, costume.data);
    return zip.generateAsync({type: 'nodebuffer'});
};

/** Every opcode used by the project's blocks (shadows included). */
export const collectOpcodes = projectJson => {
    const opcodes = new Set();
    for (const target of projectJson.targets) {
        for (const block of Object.values(target.blocks)) {
            // Top-level variable/list reporters are stored as arrays, not objects.
            if (block && !Array.isArray(block) && block.opcode) opcodes.add(block.opcode);
        }
    }
    return opcodes;
};

export const readProjectJson = async sb3 => {
    const zip = await JSZip.loadAsync(sb3);
    return JSON.parse(await zip.file('project.json').async('string'));
};

// ---- Agent helpers ----
export {VanillaVM, VanillaStorage};

const defaultProjectDir = path.join(editorDir, 'src', 'lib', 'default-project');

/**
 * MiniDev's default project as an agent state ({json, assets}): a white backdrop and TeRa (two PNG frames).
 * @returns {{json: object, assets: object}}
 */
export const defaultProjectState = () => {
    const fs = require('node:fs');
    const asset = file => {
        const svg = file.endsWith('.svg');
        const data = svg ? fs.readFileSync(path.join(defaultProjectDir, file), 'utf8') : new Uint8Array(fs.readFileSync(path.join(defaultProjectDir, file)));
        const assetId = createHash('md5').update(data).digest('hex');
        return {assetId, md5ext: `${assetId}.${svg ? 'svg' : 'png'}`, data, svg};
    };
    const backdrop = asset('cd21514d0531fdffb22204e0ec5ed84a.svg');
    const teraA = asset('tera-a.png');
    const teraB = asset('tera-b.png');
    const costume = (a, name, cx, cy) => ({
        name, dataFormat: a.svg ? 'svg' : 'png', assetId: a.assetId, md5ext: a.md5ext, rotationCenterX: cx, rotationCenterY: cy,
        ...(a.svg ? {} : {bitmapResolution: 2})
    });
    return {
        json: {
            targets: [
                {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                    currentCostume: 0, costumes: [costume(backdrop, 'backdrop1', 240, 180)], sounds: [], volume: 100, layerOrder: 0,
                    tempo: 60, videoTransparency: 50, videoState: 'on', textToSpeechLanguage: null},
                {isStage: false, name: 'TeRa', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                    currentCostume: 0, costumes: [costume(teraA, 'char_tera_idle_S_01', 128, 256), costume(teraB, 'char_tera_wave_S_01', 128, 256)],
                    sounds: [], volume: 100, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90,
                    draggable: false, rotationStyle: 'all around'}
            ],
            monitors: [],
            extensions: [],
            meta: {semver: '3.0.0', vm: '0.2.0', agent: 'MiniDev'}
        },
        assets: {[backdrop.md5ext]: backdrop.data, [teraA.md5ext]: teraA.data, [teraB.md5ext]: teraB.data}
    };
};
