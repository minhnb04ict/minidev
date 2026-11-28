/**
 * Everything MiniDev changes on a fresh VM, in one place.
 * Used by the editor (reducers/vm.js) and by the compatibility tests,
 * so the tests check exactly what users get.
 */
import {applyCompatLock} from './compat-lock.js';

// Written to meta.platform in every saved .sb3. TurboWarp asks forks to change it.
// No url yet: the project has no public website.
export const MINIDEV_PLATFORM = Object.freeze({
    name: 'MiniDev'
});

/**
 * @param {VirtualMachine} vm A VM that has not loaded a project yet.
 * @returns {VirtualMachine} The same VM.
 */
export const setupMiniDevVM = vm => {
    vm.runtime.platform = {...MINIDEV_PLATFORM};
    applyCompatLock(vm);
    return vm;
};
