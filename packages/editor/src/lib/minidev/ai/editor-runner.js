/**
 * run_project in the editor: a second, hidden VM with its own renderer, so touching, edge bouncing
 * and stage edges work like on the real stage. The child's stage is not disturbed.
 */
import VM from 'scratch-vm';
import Renderer from 'scratch-render';
import {BitmapAdapter as V2BitmapAdapter} from '@turbowarp/scratch-svg-renderer';
import {createVmRunner} from '@minidev/agent';
import storage from '../../storage';
import {setupMiniDevVM} from '../setup-vm';
import log from '../../log';

export const createEditorRunner = () => createVmRunner({
    VirtualMachine: VM,
    setupVM: vm => {
        vm.attachStorage(storage);
        // Bitmap costumes (PNG, like TeRa) need this to load, as on the real stage (containers/stage.jsx).
        vm.attachV2BitmapAdapter(new V2BitmapAdapter());
        setupMiniDevVM(vm);
        try {
            const canvas = document.createElement('canvas');
            canvas.width = 480;
            canvas.height = 360;
            const renderer = new Renderer(canvas, -240, 240, -180, 180);
            vm.attachRenderer(renderer);
            vm.minidevRenderer = renderer;
        } catch (e) {
            // No WebGL: the run still works, and the report says what cannot be checked.
            log.warn('MiniDev: test run without a renderer', e);
        }
    },
    teardownVM: vm => {
        const renderer = vm.minidevRenderer;
        // Browsers allow only a few WebGL contexts; give this one back right away.
        const gl = renderer && renderer._gl;
        const lose = gl && gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
    }
});
