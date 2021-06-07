const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Turns on/off an effect on the audio',
    aliases: [`efeito`],
    callback: ({message, args, text, client}) => {

        if (!args[0]) return message.reply(' you need to spicfy the effect! List of effects: ["3d", "bassboost", "echo", "karaoke", "nightcore", "vaporwave"]')
        
        let filter

        switch (args[0]) {
            case `3d`:
                filter = client.distube.setFilter(message, '3d');
                break;
            case `bassboost`:
                filter = client.distube.setFilter(message, 'bassboost');
                break;
            case `echo`:
                filter = client.distube.setFilter(message, 'echo');
                break;
            case `karaoke`:
                filter = client.distube.setFilter(message, 'karaoke');
                break;
            case `nightcore`:
                filter = client.distube.setFilter(message, 'nightcore');
                break;
            case `vaporwave`:
                filter = client.distube.setFilter(message, 'vaporwave');
                break;
            default:
                return message.reply(' thats not an effect! List of effects: ["3d", "bassboost", "echo", "karaoke", "nightcore", "vaporwave"]')
        }

        message.channel.send("Current queue filter: " + (filter || "Off"));

    }
}
