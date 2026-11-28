/**
 * Where Devi's chat panel goes, for any window width (responsive layout).
 *
 * The Scratch editor needs about 480 px for the blocks area plus the stage column
 * (498 px with the normal stage, 258 px with the small one; measured in MiniDev).
 * The panel is a column on the right when everything fits; otherwise it floats over the editor.
 * Its width is chosen by the child (drag) and is kept between PANEL.MIN and half the window.
 */

export const PANEL = {
    MIN: 280,
    DEFAULT: 340,
    MAX_SHARE: 0.5, // at most half of the app window
    MARGIN: 8, // space to the right of the panel
    COLLAPSED: 52, // the closed panel's bar, with its margin
    STEP: 24 // keyboard resize step
};

export const EDITOR = {
    BLOCKS_MIN: 480,
    STAGE_LARGE: 498,
    STAGE_SMALL: 258
};

/**
 * @param {number} width wanted width
 * @param {number} windowWidth
 * @returns {number} width between PANEL.MIN and half the window
 */
export const clampPanelWidth = (width, windowWidth) => {
    const max = Math.max(PANEL.MIN, Math.floor(windowWidth * PANEL.MAX_SHARE));
    const wanted = Number.isFinite(width) ? width : PANEL.DEFAULT;
    return Math.round(Math.min(max, Math.max(PANEL.MIN, wanted)));
};

/**
 * @param {object} options
 * @param {number} options.windowWidth
 * @param {boolean} options.open is the panel open
 * @param {number} options.panelWidth wanted panel width
 * @param {boolean} options.stageIsLarge is the normal (large) stage shown now
 * @param {boolean} options.mayChangeStage may the stage size be chosen to fit (true after the child opens or
 *   resizes the panel, or the window changes; false right after the child picked the stage size)
 * @returns {{mode: 'column'|'overlay'|'bar'|'button', width: number, stage: 'small'|'large'|null}}
 *   mode: column = panel beside the stage; overlay = panel floating over the editor;
 *         bar = closed, thin bar beside the stage; button = closed, round floating button.
 *   stage: the stage size to use, or null to leave it as it is.
 */
export const planLayout = ({windowWidth, open, panelWidth, stageIsLarge, mayChangeStage}) => {
    const width = clampPanelWidth(panelWidth, windowWidth);
    const fits = (used, stage) => windowWidth - used >= EDITOR.BLOCKS_MIN + stage;
    const used = open ? width + PANEL.MARGIN : PANEL.COLLAPSED;
    const columnMode = open ? 'column' : 'bar';
    const floatingMode = open ? 'overlay' : 'button';
    if (!mayChangeStage) {
        // Keep the child's stage size; only place the panel.
        const stage = stageIsLarge ? EDITOR.STAGE_LARGE : EDITOR.STAGE_SMALL;
        return {mode: fits(used, stage) ? columnMode : floatingMode, width, stage: null};
    }
    // Best fit: the large stage beside the panel, else the small one, else the panel floats.
    if (fits(used, EDITOR.STAGE_LARGE)) return {mode: columnMode, width, stage: 'large'};
    // A closed panel floats as a button rather than shrinking the stage.
    if (open && fits(used, EDITOR.STAGE_SMALL)) return {mode: columnMode, width, stage: 'small'};
    return {mode: floatingMode, width, stage: fits(0, EDITOR.STAGE_LARGE) ? 'large' : 'small'};
};
