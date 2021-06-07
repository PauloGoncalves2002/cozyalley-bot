const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Sets the volume of the audio (0 to 100)',
    callback: ({message, args, text, client}) => {

        //todo: needs to be in 0 -- 100

        client.distube.volume(message, args[0]);

    }
}