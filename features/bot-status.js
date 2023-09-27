module.exports = (client) => {
    client.user.setPresence({
        status:'online',
        activity: {
            name: 'cozyalley.net',
            type: 'WATCHING'
        }
    })
}
