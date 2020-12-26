module.exports = (client) => {
    client.user.setPresence({
        status:'online',
        activity: {
            name: 'everything that is going on',
            type: 'WATCHING'
        }
    })
}