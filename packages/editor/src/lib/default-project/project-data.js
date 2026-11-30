import {defineMessages} from 'react-intl';
import sharedMessages from '../shared-messages';

let messages = defineMessages({
    variable: {
        defaultMessage: 'my variable',
        description: 'Name for the default variable',
        id: 'gui.defaultProject.variable'
    }
});

messages = {...messages, ...sharedMessages};

// MiniDev: md5 of tera-a.png / tera-b.png (256x256 sprite-sheet cells, feet at the bottom centre).
// Update these if the files change
// (the compat tests check that they match).
export const TERA_A_MD5 = 'f7c653716c11cc3c02448e9f0919ec00';
export const TERA_B_MD5 = 'd0d100a5996602e556c195ba81f2e588';

// use the default message if a translation function is not passed
const defaultTranslator = msgObj => msgObj.defaultMessage;

/**
 * Generate a localized version of the default project
 * @param {function} translateFunction a function to use for translating the default names
 * @return {object} the project data json for the default project
 */
const projectData = translateFunction => {
    const translator = translateFunction || defaultTranslator;
    return ({
        targets: [
            {
                isStage: true,
                name: 'Stage',
                variables: {
                    '`jEk@4|i[#Fk?(8x)AV.-my variable': [
                        translator(messages.variable),
                        0
                    ]
                },
                lists: {},
                broadcasts: {},
                blocks: {},
                currentCostume: 0,
                costumes: [
                    {
                        assetId: 'cd21514d0531fdffb22204e0ec5ed84a',
                        name: translator(messages.backdrop, {index: 1}),
                        md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg',
                        dataFormat: 'svg',
                        rotationCenterX: 240,
                        rotationCenterY: 180
                    }
                ],
                sounds: [],
                volume: 100
            },
            {
                isStage: false,
                // MiniDev: the default sprite is TeRa, a chibi girl in a bunny hood with headphones.
                name: 'TeRa',
                variables: {},
                lists: {},
                broadcasts: {},
                blocks: {},
                comments: {},
                currentCostume: 0,
                costumes: [
                    {
                        assetId: TERA_A_MD5,
                        name: 'char_tera_idle_S_01',
                        bitmapResolution: 2,
                        md5ext: `${TERA_A_MD5}.png`,
                        dataFormat: 'png',
                        rotationCenterX: 128,
                        rotationCenterY: 256
                    },
                    {
                        assetId: TERA_B_MD5,
                        name: 'char_tera_wave_S_01',
                        bitmapResolution: 2,
                        md5ext: `${TERA_B_MD5}.png`,
                        dataFormat: 'png',
                        rotationCenterX: 128,
                        rotationCenterY: 256
                    }
                ],
                sounds: [],
                volume: 100,
                visible: true,
                x: 0,
                y: 0,
                size: 100,
                direction: 90,
                draggable: false,
                rotationStyle: 'all around'
            }
        ],
        meta: {
            semver: '3.0.0',
            vm: '0.1.0',
            agent: ''
        }
    });
};


export default projectData;
