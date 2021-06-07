const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Stops the audio',
    callback: ({message, args, text, client}) => {

        client.distube.stop(message);
        
    }
}
