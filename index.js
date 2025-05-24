const DiscordJS = require('discord.js');
const WOKCommands = require('wokcommands');
require('dotenv').config(); // Load .env

// Read settings.json
const fs = require('fs'); // fs and path are needed for settings.json
const path = require('path');
let settings = { testMode: false, logDays: 0 }; // Default settings
try {
    const settingsPath = path.join(__dirname, 'settings.json');
    if (fs.existsSync(settingsPath)) {
        const settingsData = fs.readFileSync(settingsPath, 'utf8');
        settings = JSON.parse(settingsData);
    } else {
        console.warn('settings.json not found, using default settings.');
        // Optionally, create settings.json with defaults here if desired
        // fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
    }
} catch (error) {
    console.error('Error reading settings.json, using default settings:', error);
}

// Setup Logging
const setupLogging = require('./features/logging-handler.js');
setupLogging(settings);

// Select Environment Variables
const IS_TEST_MODE = settings.testMode;

const TOKEN = IS_TEST_MODE ? process.env.DEV_TOKEN : process.env.MAIN_TOKEN;
const MONGO_URI = IS_TEST_MODE ? process.env.DEV_MONGO_URI : process.env.MAIN_MONGO_URI;
// PREFIX logic removed

// DYNAMIC_CALLS_ENABLED logic simplified
const DYNAMIC_CALLS_ENABLED = !IS_TEST_MODE; // Enabled if not in test mode (i.e., main mode)

// Important: Check if variables are loaded, log error if not
if (!TOKEN || !MONGO_URI) { // Removed !PREFIX from check
    console.error('CRITICAL ERROR: Essential environment variables (TOKEN, MONGO_URI) are not defined in your .env file for the current mode.');
    console.error(`Current Mode: ${IS_TEST_MODE ? 'Development (Test Mode)' : 'Production (Main Mode)'}`);
    console.error('Please ensure MAIN_TOKEN, MAIN_MONGO_URI and DEV_TOKEN, DEV_MONGO_URI are correctly set in your .env file.');
    process.exit(1); // Exit if essential variables are missing
}

// Discord Client Initialization
const client = new DiscordJS.Client({
    // Use recommended partials for the built-in help menu
    partials: ['MESSAGE', 'REACTION']
});
client.DYNAMIC_CALLS_ENABLED = DYNAMIC_CALLS_ENABLED; // Set the client property

client.on('ready', () => {
    // The client object is required as the first argument.
    // The second argument is the options object.
    // All properties of this object are optional.

    new WOKCommands(client, {
        // The name of the local folder for your command files
        commandsDir: 'commands',
        
        // The name of the local folder for your feature files
        featuresDir: 'features',
        
        // The name of the local file for your message text and translations
        // Omitting this will use the built-in message path
        messagesPath: '',
        
        // If WOKCommands warning should be shown or not, default true
        showWarns: true,
        
        // How many seconds to keep error messages before deleting them
        // -1 means do not delete, defaults to -1
        del: -1,
        
        // What language your bot should use
        // Must be supported in your messages.json file
        defaultLangauge: "english",
        
        // If your commands should not be ran by a bot, default false
        ignoreBots: false,
        
        // Various options for your MongoDB database connection
        dbOptions: {
            // These 4 are the default options
            keepAlive: true,
            useNewUrlParser: true,
            useUnifiedTopology: true,
            useFindAndModify: false,
        },
        
        // What server/guild IDs are used for testing only commands & features
        // Can be a single string if there is only 1 ID
        //testServers: ['ID1', 'ID2', 'ID3'],
        
        // What built-in commands should be disabled.
        // Note that you can overwrite a command as well by using
        // the same name as the command file name.
        disabledDefaultCommands: [
            // 'help',
            // 'command',
            // 'language',
            // 'prefix',
            // 'requiredrole'
        ]
    })
        // Here are some additional methods that you can chain
        // onto the contrustor call. These will eventually be
        // merged into the above object, but for now you can
        // use them:
        
        // .setDefaultPrefix(PREFIX) // PREFIX logic removed
        
        // Used for the color of embeds sent by WOKCommands
        .setColor(0xffb3eb)
        
        // When connecting to a Mongo database.
        // For more infomration view the "DATABASES" section
        // of this documentation.
        .setMongoPath(MONGO_URI) // Use selected MONGO_URI
    
    // Initialize Distube
    require('./features/distube/distube-handler')(client);
    // dynamic-calls.js will be handled in the next step
});

client.login(TOKEN); // Use selected TOKEN
