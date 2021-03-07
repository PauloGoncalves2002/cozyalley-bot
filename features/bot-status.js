module.exports = (client) => {
    client.user.setPresence({
        status:'online',
        activity: {
            name: 'over the server!',
            type: 'WATCHING'
        }
    })
}