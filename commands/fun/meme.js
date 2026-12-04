const { EmbedBuilder } = require('discord.js')
const { color, memeSubreddits } = require('../../config')

module.exports = {
    description: 'Sends a random meme from Reddit',
    run: async ({ message }) => {
        const subreddit = memeSubreddits[Math.floor(Math.random() * memeSubreddits.length)]

        const res = await fetch(`https://www.reddit.com/r/${subreddit}/hot.json?limit=50`, {
            headers: { 'User-Agent': 'cozyalley-bot/2.0' },
        })
        if (!res.ok) return message.reply(`Couldn't get a meme right now (Reddit answered ${res.status}).`)

        const posts = (await res.json()).data.children
            .map((p) => p.data)
            .filter((p) => !p.over_18 && !p.stickied && /\.(jpe?g|png|gif)$/i.test(p.url))
        if (!posts.length) return message.reply("Couldn't find a meme, try again.")

        const post = posts[Math.floor(Math.random() * posts.length)]
        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(post.title.slice(0, 256))
            .setURL(`https://reddit.com${post.permalink}`)
            .setImage(post.url)
            .setFooter({ text: `from r/${subreddit}` })

        return message.channel.send({ embeds: [embed] })
    },
}
