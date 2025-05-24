const { REST, Routes } = require('discord.js');
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config(); // To load .env variables like TOKEN and CLIENT_ID

const commands = [];
// Grab all the command files from the commands directory you created earlier
const commandsPath = path.join(__dirname, 'commands');
const commandFolders = fs.readdirSync(commandsPath).filter(folder => fs.statSync(path.join(commandsPath, folder)).isDirectory());

for (const folder of commandFolders) {
    const folderPath = path.join(commandsPath, folder);
    const commandFiles = fs.readdirSync(folderPath).filter(file => file.endsWith('.js'));
    for (const file of commandFiles) {
        const filePath = path.join(folderPath, file);
        try {
            const command = require(filePath);
            if (command.data && command.data.name) {
                commands.push(command.data.toJSON()); // Use .toJSON() for REST registration
                console.log(`Added command ${command.data.name} to registration list.`);
            } else {
                console.log(`[WARNING] The command at ${filePath} is missing a required "data" property or "data.name" for registration.`);
            }
        } catch (error) {
            console.error(`Error loading command for registration at ${filePath}:`, error)
        }
    }
}

// Construct and prepare an instance of the REST module
const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);

// And deploy your commands!
(async () => {
    try {
        console.log(`Started refreshing ${commands.length} application (/) commands.`);

        // The put method is used to fully refresh all commands in the guild with the current set
        // For global commands, use Routes.applicationCommands(CLIENT_ID)
        // For guild-specific commands, use Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID)
        // We'll use global for now.
        const data = await rest.put(
            Routes.applicationCommands(process.env.CLIENT_ID),
            { body: commands },
        );

        console.log(`Successfully reloaded ${data.length} application (/) commands globally.`);
    } catch (error) {
        // And of course, make sure you catch and log any errors!
        console.error(error);
    }
})();
