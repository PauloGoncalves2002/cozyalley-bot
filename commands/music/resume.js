const distube = require('distube')

module.exports = {
    category: 'Music',
    description: 'Resumes the audio',
    callback: ({message, args, text, client}) => {

        client.distube.resume(message);

    }
}