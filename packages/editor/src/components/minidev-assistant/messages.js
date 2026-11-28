// Texts of the AI assistant panel. Vietnamese translations are in lib/minidev/translations.js.
import {defineMessages} from 'react-intl';

export default defineMessages({
    title: {id: 'minidev.ai.title', defaultMessage: 'AI buddy', description: 'Title of the AI assistant panel'},
    open: {id: 'minidev.ai.open', defaultMessage: 'Open AI buddy', description: 'Button to open the AI panel'},
    close: {id: 'minidev.ai.close', defaultMessage: 'Close', description: 'Close the AI panel'},
    settings: {id: 'minidev.ai.settings', defaultMessage: 'AI settings', description: 'AI settings button'},
    back: {id: 'minidev.ai.back', defaultMessage: 'Back', description: 'Back to chat'},
    placeholder: {id: 'minidev.ai.placeholder', defaultMessage: 'Tell me what to make... (Enter to send)', description: 'Chat input placeholder'},
    send: {id: 'minidev.ai.send', defaultMessage: 'Send', description: 'Send button'},
    stop: {id: 'minidev.ai.stop', defaultMessage: 'Stop', description: 'Stop the AI'},
    welcome: {
        id: 'minidev.ai.welcome',
        defaultMessage: 'Hi! I am your coding buddy. Tell me what you want to make, for example: "Make the robot walk back and forth" or "Add an apple that falls from the sky".',
        description: 'First message in the chat'
    },
    needsSetup: {
        id: 'minidev.ai.needsSetup',
        defaultMessage: 'The AI buddy is not set up yet. Ask a parent or teacher to open AI settings and add an AI key.',
        description: 'Shown when no API key is set'
    },
    setUpNow: {id: 'minidev.ai.setUpNow', defaultMessage: 'Open AI settings', description: 'Button to open settings'},
    thinking: {id: 'minidev.ai.thinking', defaultMessage: 'Thinking...', description: 'AI is working'},
    waiting: {
        id: 'minidev.ai.waiting',
        defaultMessage: 'The free AI needs a short rest. Continuing in {seconds} s...',
        description: 'Waiting because of a free-tier rate limit'
    },
    fallback: {id: 'minidev.ai.fallback', defaultMessage: 'That AI model is busy, trying another one...', description: 'Switching model'},
    toolMap: {id: 'minidev.ai.tool.map', defaultMessage: 'Looking at the project', description: 'Activity'},
    toolRead: {id: 'minidev.ai.tool.read', defaultMessage: 'Reading the blocks of {sprite}', description: 'Activity'},
    toolFind: {id: 'minidev.ai.tool.find', defaultMessage: 'Looking for where "{name}" is used', description: 'Activity'},
    toolAdd: {id: 'minidev.ai.tool.add', defaultMessage: 'Writing blocks for {sprite}', description: 'Activity'},
    toolReplace: {id: 'minidev.ai.tool.replace', defaultMessage: 'Changing blocks of {sprite}', description: 'Activity'},
    toolDelete: {id: 'minidev.ai.tool.delete', defaultMessage: 'Removing blocks from {sprite}', description: 'Activity'},
    toolSprite: {id: 'minidev.ai.tool.sprite', defaultMessage: 'Drawing a new sprite: {name}', description: 'Activity'},
    toolCostume: {id: 'minidev.ai.tool.costume', defaultMessage: 'Drawing a costume: {name}', description: 'Activity'},
    toolRun: {id: 'minidev.ai.tool.run', defaultMessage: 'Testing the project', description: 'Activity'},
    toolNotes: {id: 'minidev.ai.tool.notes', defaultMessage: 'Writing down notes about the project', description: 'Activity'},
    toolFailed: {id: 'minidev.ai.tool.failed', defaultMessage: 'Not quite right, fixing it...', description: 'A tool failed'},
    plan: {id: 'minidev.ai.plan', defaultMessage: 'Plan', description: 'Checklist title'},
    changesTitle: {id: 'minidev.ai.changes.title', defaultMessage: 'Changes ready', description: 'Pending changes card'},
    changesApplied: {id: 'minidev.ai.changes.applied', defaultMessage: 'The project was updated.', description: 'Changes applied'},
    changeSprite: {id: 'minidev.ai.change.sprite', defaultMessage: 'New sprite: {name}', description: 'Change item'},
    changeRemovedSprite: {id: 'minidev.ai.change.removedSprite', defaultMessage: 'Sprite removed: {name}', description: 'Change item'},
    changeAdded: {id: 'minidev.ai.change.added', defaultMessage: '{count, plural, one {1 new script} other {# new scripts}} for {sprite}', description: 'Change item'},
    changeChanged: {id: 'minidev.ai.change.changed', defaultMessage: '{count, plural, one {1 script changed} other {# scripts changed}} in {sprite}', description: 'Change item'},
    changeRemoved: {id: 'minidev.ai.change.removed', defaultMessage: '{count, plural, one {1 script removed} other {# scripts removed}} from {sprite}', description: 'Change item'},
    changeOther: {id: 'minidev.ai.change.other', defaultMessage: 'New costumes or notes', description: 'Change item'},
    accept: {id: 'minidev.ai.accept', defaultMessage: 'Use these changes', description: 'Accept button'},
    reject: {id: 'minidev.ai.reject', defaultMessage: 'No thanks', description: 'Reject button'},
    rejected: {id: 'minidev.ai.rejected', defaultMessage: 'OK, the project was not changed.', description: 'After reject'},
    undo: {id: 'minidev.ai.undo', defaultMessage: 'Undo', description: 'Undo button'},
    undone: {id: 'minidev.ai.undone', defaultMessage: 'Undone: the project is back as it was.', description: 'After undo'},
    issues: {id: 'minidev.ai.issues', defaultMessage: 'Note: some blocks may not work in Scratch.', description: 'Validation issues'},
    newProject: {id: 'minidev.ai.newProject', defaultMessage: 'New project opened. Let\'s make something!', description: 'Chat reset'},
    stopped: {id: 'minidev.ai.stopped', defaultMessage: 'Stopped.', description: 'User pressed stop'},
    errorAuth: {id: 'minidev.ai.error.auth', defaultMessage: 'The AI key does not work. Ask a parent or teacher to check AI settings.', description: 'Error'},
    errorQuota: {id: 'minidev.ai.error.quota', defaultMessage: 'The AI has run out (the free plan is used up for today, or the AI account has no money left). Try again tomorrow, or ask a grown-up to check AI settings.', description: 'Error'},
    errorRateLimit: {id: 'minidev.ai.error.rateLimit', defaultMessage: 'The AI is very busy. Please try again in a minute.', description: 'Error'},
    errorNetwork: {id: 'minidev.ai.error.network', defaultMessage: 'Cannot reach the AI. Is the Internet connected?', description: 'Error'},
    errorTimeout: {id: 'minidev.ai.error.timeout', defaultMessage: 'The AI took too long to answer. Please try again.', description: 'Error'},
    errorBlocked: {id: 'minidev.ai.error.blocked', defaultMessage: 'I can\'t help with that. Let\'s try another idea!', description: 'Error'},
    errorServer: {id: 'minidev.ai.error.server', defaultMessage: 'The AI service has a problem right now. Please try again later.', description: 'Error'},
    errorModel: {
        id: 'minidev.ai.error.model',
        defaultMessage: 'The model "{model}" cannot be used with this AI account. Ask a grown-up to clear the Model box in AI settings (the default will be used).',
        description: 'Error'
    },
    modelIsKey: {
        id: 'minidev.ai.settings.modelIsKey',
        defaultMessage: 'The Model box contains an API key. Put the key only in the "API key" box and leave Model empty.',
        description: 'Error'
    },
    errorOther: {id: 'minidev.ai.error.other', defaultMessage: 'Something went wrong: {message}', description: 'Error'},

    // Settings (for parents and teachers)
    settingsIntro: {
        id: 'minidev.ai.settings.intro',
        defaultMessage: 'For parents and teachers. MiniDev is free; the AI is provided by a company you choose, using your own key. Requests go straight from this computer to that company.',
        description: 'Settings intro'
    },
    provider: {id: 'minidev.ai.settings.provider', defaultMessage: 'AI provider', description: 'Label'},
    baseUrl: {id: 'minidev.ai.settings.baseUrl', defaultMessage: 'API address (base URL)', description: 'Label'},
    apiKey: {id: 'minidev.ai.settings.apiKey', defaultMessage: 'API key', description: 'Label'},
    getKey: {id: 'minidev.ai.settings.getKey', defaultMessage: 'Get a key', description: 'Link'},
    keySaved: {id: 'minidev.ai.settings.keySaved', defaultMessage: 'Saved key: {key}. Type a new one to replace it.', description: 'Hint'},
    remember: {id: 'minidev.ai.settings.remember', defaultMessage: 'Remember the key on this computer (turn off on shared computers)', description: 'Checkbox'},
    desktopKey: {id: 'minidev.ai.settings.desktopKey', defaultMessage: 'The key is encrypted by this computer\'s system.', description: 'Hint'},
    model: {id: 'minidev.ai.settings.model', defaultMessage: 'Model (leave empty for the default: {models})', description: 'Label'},
    mode: {id: 'minidev.ai.settings.mode', defaultMessage: 'When the AI changes the project', description: 'Label'},
    modeAsk: {id: 'minidev.ai.settings.modeAsk', defaultMessage: 'Ask first (recommended)', description: 'Option'},
    modeAuto: {id: 'minidev.ai.settings.modeAuto', defaultMessage: 'Apply right away', description: 'Option'},
    help: {id: 'minidev.ai.settings.help', defaultMessage: 'How much the AI helps', description: 'Label'},
    helpFull: {id: 'minidev.ai.settings.helpFull', defaultMessage: 'Builds with the child and explains', description: 'Option'},
    helpHint: {id: 'minidev.ai.settings.helpHint', defaultMessage: 'Hints only: the child builds it', description: 'Option'},
    age: {id: 'minidev.ai.settings.age', defaultMessage: 'Child\'s age', description: 'Label'},
    pin: {id: 'minidev.ai.settings.pin', defaultMessage: 'Parent PIN for these settings (optional)', description: 'Label'},
    pinSet: {id: 'minidev.ai.settings.pinSet', defaultMessage: 'A PIN is set. Type a new one to change it, or clear it below.', description: 'Hint'},
    pinClear: {id: 'minidev.ai.settings.pinClear', defaultMessage: 'Remove PIN', description: 'Button'},
    pinAsk: {id: 'minidev.ai.settings.pinAsk', defaultMessage: 'Enter the parent PIN to open AI settings', description: 'Prompt'},
    pinWrong: {id: 'minidev.ai.settings.pinWrong', defaultMessage: 'Wrong PIN', description: 'Error'},
    unlock: {id: 'minidev.ai.settings.unlock', defaultMessage: 'Open', description: 'Button'},
    test: {id: 'minidev.ai.settings.test', defaultMessage: 'Test connection', description: 'Button'},
    testOk: {id: 'minidev.ai.settings.testOk', defaultMessage: 'Works! Model: {model}', description: 'Result'},
    save: {id: 'minidev.ai.settings.save', defaultMessage: 'Save', description: 'Button'},
    geminiNote: {
        id: 'minidev.ai.settings.geminiNote',
        defaultMessage: 'Google gives free keys with limits (a few requests per minute and per day). On the free tier Google may use requests to improve its products.',
        description: 'Gemini note'
    },
    keyWarning: {id: 'minidev.ai.settings.keyWarning', defaultMessage: 'Never share the key or paste it into chats.', description: 'Warning'}
});
