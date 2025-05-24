const { Client, GatewayIntentBits, Partials, Collection } = require('discord.js');
const fs = require('node:fs');
const path = require('node:path');
// const WOKCommands = require('wokcommands') // Removed WOKCommands
const { DisTube } = require('distube') // DisTube is a class, so import it as such

require('dotenv').config()

// Function to load commands
function loadCommands(client) {
    const commandsPath = path.join(__dirname, 'commands');
    // Get all subdirectory names (e.g., 'mod', 'fun')
    // Check if commandsPath exists and is a directory
    if (!fs.existsSync(commandsPath) || !fs.statSync(commandsPath).isDirectory()) {
        console.log(`[WARNING] Commands directory not found at ${commandsPath}. Skipping command loading.`);
        return;
    }
    
    const commandFolders = fs.readdirSync(commandsPath).filter(folder => {
        const folderPath = path.join(commandsPath, folder);
        return fs.statSync(folderPath).isDirectory();
    });

    for (const folder of commandFolders) {
        const folderPath = path.join(commandsPath, folder);
        const commandFiles = fs.readdirSync(folderPath).filter(file => file.endsWith('.js'));

        for (const file of commandFiles) {
            const filePath = path.join(folderPath, file);
            try {
                const command = require(filePath);
                // Set a new item in the Collection with the key as the command name and the value as the exported module
                if (command.data && command.data.name && command.execute) {
                    client.commands.set(command.data.name, command);
                    console.log(`Loaded command: ${command.data.name} from ${filePath}`);
                } else {
                    console.log(`[WARNING] The command at ${filePath} is missing a required "data" or "execute" property.`);
                }
            } catch (error) {
                console.error(`Error loading command at ${filePath}:`, error);
            }
        }
    }
}

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildPresences,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.DirectMessages,
    ],
    partials: [Partials.Message, Partials.Reaction]
})

// Corrected DisTube options
client.distube = new DisTube(client, { emitNewSongOnly: true }) 

client.on('ready', () => {
    // WOKCommands initialization block has been removed.
    
    // A console log to confirm ready event fires
    console.log('Discord client is ready.'); // Modified log message
})

// Updated DisTube event listeners
client.distube
    .on("playSong", (queue, song) => {
        if (queue.textChannel) {
            queue.textChannel.send(
                `Playing \`${song.name}\` - \`${song.formattedDuration}\`\nRequested by: ${song.user}`
            );
        }
    })
    .on("addSong", (queue, song) => {
        if (queue.textChannel) {
            queue.textChannel.send(
                `Added ${song.name} - \`${song.formattedDuration}\` to the queue by ${song.user}`
            );
        }
    })
    .on("playList", (queue, playlist, song) => {
        if (queue.textChannel) {
            queue.textChannel.send(
                `Play \`${playlist.name}\` playlist (${playlist.songs.length} songs).\nRequested by: ${song.user}\nNow playing \`${song.name}\` - \`${song.formattedDuration}\``
            );
        }
    })
    .on("addList", (queue, playlist) => {
        if (queue.textChannel) {
            queue.textChannel.send(
                `Added \`${playlist.name}\` playlist (${playlist.songs.length} songs) to queue`
            );
        }
    })
    .on("error", (channel, error) => {
        if (channel) {
            channel.send(`An error encountered: ${error.toString().slice(0, 1900)}`);
        } else {
            console.error(error);
        }
    });

client.commands = new Collection();

// Load commands before login
loadCommands(client);

// InteractionCreate event listener
client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand()) return;

    const command = interaction.client.commands.get(interaction.commandName);

    if (!command) {
        console.error(`No command matching ${interaction.commandName} was found.`);
        await interaction.reply({ content: 'Error: Command not found.', ephemeral: true });
        return;
    }

    try {
        // For now, just log. Actual execution will be enabled later.
        console.log(`Attempting to execute command: ${interaction.commandName}`);
        await command.execute(interaction); // This will be uncommented later
        // await interaction.reply({ content: `Command ${interaction.commandName} received but execution is not yet enabled.`, ephemeral: true });
    } catch (error) {
        console.error(`Error executing ${interaction.commandName}:`, error);
        await interaction.reply({ content: 'There was an error while trying to execute this command!', ephemeral: true });
    }
});

client.login(process.env.TOKEN)
