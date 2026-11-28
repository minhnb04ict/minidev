/**
 * Connects the AI assistant to the editor's VM: reads the project the child sees and writes the
 * assistant's accepted changes back. No browser-only APIs, so it is tested in Node.
 */
import {toSb3} from '@minidev/agent';

const decoder = new TextDecoder();

const editingTargetName = vm => {
    const target = vm.editingTarget;
    if (!target) return null;
    return target.isStage ? 'Stage' : target.getName();
};

const findTarget = (vm, name) => (
    name === 'Stage' ? vm.runtime.getTargetForStage() : vm.runtime.getSpriteTargetByName(name)
);

/**
 * @param {VirtualMachine} vm the editor's VM
 * @param {{onApplying?: (busy: boolean) => void}} [options] onApplying: told while a change is loaded,
 *   so the UI can tell this load apart from the child opening another project.
 */
export const createVmHost = (vm, {onApplying} = {}) => ({
    /** @returns {Promise<{json: object, assets: object}>} the project as it is now */
    async getProject () {
        const files = vm.saveProjectSb3DontZip();
        const assets = {};
        for (const [name, data] of Object.entries(files)) {
            if (name !== 'project.json') assets[name] = data;
        }
        return {json: JSON.parse(decoder.decode(files['project.json'])), assets};
    },

    /**
     * Replaces the project, keeping the sprite the child was editing selected.
     * @param {{json: object, assets: object}} state
     * @param {{select?: string}} [options] select: sprite to show afterwards (for example the one that changed)
     */
    async setProject (state, {select} = {}) {
        const previous = editingTargetName(vm);
        if (onApplying) onApplying(true);
        try {
            await vm.loadProject(await toSb3(state));
            const target = (select && findTarget(vm, select)) || (previous && findTarget(vm, previous));
            if (target) vm.setEditingTarget(target.id);
            vm.runtime.emitProjectChanged();
        } finally {
            if (onApplying) onApplying(false);
        }
    }
});
