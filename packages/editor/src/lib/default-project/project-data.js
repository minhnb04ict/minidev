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

// MiniDev: md5 of robot-a.svg / robot-b.svg. Update these if the files change
// (the compat tests check that they match).
export const ROBOT_A_MD5 = '383b769f0fd9e190543376958fae6abe';
export const ROBOT_B_MD5 = 'a5125bfba6623b0bdf2e8ad564331005';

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
                // MiniDev: the default sprite is an astronaut robot.
                name: 'Robot',
                variables: {},
                lists: {},
                broadcasts: {},
                blocks: {},
                comments: {},
                currentCostume: 0,
                costumes: [
                    {
                        assetId: ROBOT_A_MD5,
                        name: 'robot-a',
                        bitmapResolution: 1,
                        md5ext: `${ROBOT_A_MD5}.svg`,
                        dataFormat: 'svg',
                        rotationCenterX: 48,
                        rotationCenterY: 62
                    },
                    {
                        assetId: ROBOT_B_MD5,
                        name: 'robot-b',
                        bitmapResolution: 1,
                        md5ext: `${ROBOT_B_MD5}.svg`,
                        dataFormat: 'svg',
                        rotationCenterX: 48,
                        rotationCenterY: 62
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
