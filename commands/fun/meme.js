const { MessageEmbed } = require("discord.js");
const randomPuppy = require("random-puppy");

module.exports = {
    name: "meme",
    category: "fun",
    description: "Sends a randown meme",
    run: async({client, message, args}) => {
        // In this array, 
        // you can put the subreddits you want to grab memes from
        const subReddits = ["dankmemes", "meme", 'okbuddyretard', 'comedyheaven', 'hmmm', 'shitposting', 'chadposting'];
        // Grab a random property from the array
        const random = subReddits[Math.floor(Math.random() * subReddits.length)];

        // Get a random image from the subreddit page
        const img = await randomPuppy(random);
        const embed = new MessageEmbed()
            .setColor("0xffb3eb")
            .setImage(img)
            .setTitle(`from /r/${random}`)
            .setURL(`https://reddit.com/r/${random}`);

        message.channel.send(embed);
    }
}