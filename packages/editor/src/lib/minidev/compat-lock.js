/**
 * MiniDev compatibility lock.
 *
 * MiniDev projects must open and run the same way in vanilla Scratch 3.
 * TurboWarp adds options that change how projects run (60 FPS, interpolation,
 * custom stage size, removed limits) and extensions that Scratch cannot load.
 * While the lock is on, those options are forced back to Scratch's values and
 * the incompatible extensions are hidden.
 *
 * This is the only switch: set MINIDEV_COMPAT_LOCK to false to get TurboWarp's
 * behaviour back.
 */

export const MINIDEV_COMPAT_LOCK = true;

export const SCRATCH_FRAMERATE = 30;
export const SCRATCH_STAGE_WIDTH = 480;
export const SCRATCH_STAGE_HEIGHT = 360;
export const SCRATCH_MAX_CLONES = 300;

/**
 * Extension ids in the extension library that vanilla Scratch 3 cannot load.
 * - tw: "TurboWarp Blocks"
 * - procedures_enable_return: custom blocks that return values
 * - custom_extension: load an extension from a URL, file or source code
 * - gallery: entries from extensions.turbowarp.org
 */
export const INCOMPATIBLE_LIBRARY_EXTENSIONS = new Set([
    'tw',
    'procedures_enable_return',
    'custom_extension',
    'gallery'
]);

export const isLibraryExtensionAllowed = item => (
    !MINIDEV_COMPAT_LOCK || (
        !INCOMPATIBLE_LIBRARY_EXTENSIONS.has(item.extensionId) &&
        !item.incompatibleWithScratch
    )
);

const LOCKED_RUNTIME_OPTIONS = {
    maxClones: SCRATCH_MAX_CLONES,
    miscLimits: true,
    fencing: true
};

/**
 * Force the VM's runtime to Scratch's settings and keep it there.
 * The runtime setters are wrapped (not only the VM ones) because loading a
 * project calls them directly when it reads TurboWarp's settings comment.
 * @param {VirtualMachine} vm The VM to lock.
 */
export const applyCompatLock = vm => {
    if (!MINIDEV_COMPAT_LOCK || !vm || !vm.runtime) return;
    const runtime = vm.runtime;
    if (runtime.minidevCompatLocked) return;
    runtime.minidevCompatLocked = true;

    const setFramerate = runtime.setFramerate.bind(runtime);
    runtime.setFramerate = () => setFramerate(SCRATCH_FRAMERATE);

    const setInterpolation = runtime.setInterpolation.bind(runtime);
    runtime.setInterpolation = () => setInterpolation(false);

    const setStageSize = runtime.setStageSize.bind(runtime);
    runtime.setStageSize = () => setStageSize(SCRATCH_STAGE_WIDTH, SCRATCH_STAGE_HEIGHT);

    const setRuntimeOptions = runtime.setRuntimeOptions.bind(runtime);
    runtime.setRuntimeOptions = options => setRuntimeOptions({
        ...options,
        ...LOCKED_RUNTIME_OPTIONS
    });

    // Custom extensions in projects are refused in containers/tw-security-manager.jsx.

    runtime.setFramerate();
    runtime.setInterpolation();
    runtime.setStageSize();
    runtime.setRuntimeOptions({});
};
