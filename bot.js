require("dotenv").config();

const {
Client,
GatewayIntentBits,
ActionRowBuilder,
StringSelectMenuBuilder,
EmbedBuilder
} = require("discord.js");

const { Shoukaku, Connectors } = require("shoukaku");
const { getPreview } = require("spotify-url-info")(fetch);
const { spawn } = require("child_process");

const client = new Client({
intents: [
GatewayIntentBits.Guilds,
GatewayIntentBits.GuildMessages,
GatewayIntentBits.GuildVoiceStates,
GatewayIntentBits.MessageContent
]
});

const nodes = [
{
name: "local",
url: "localhost:2333",
auth: "youshallnotpass"
}
];

const shoukaku = new Shoukaku(
new Connectors.DiscordJS(client),
nodes
);

client.on("raw", d => shoukaku.connector.raw(d));

const queues = new Map();

client.once("clientReady", () => {
console.log(`🎵 Music bot ready as ${client.user.tag}`);
});

shoukaku.on("ready", name => {
console.log(`✅ Lavalink node "${name}" connected`);
});

client.on("messageCreate", async message => {

if (message.author.bot || !message.guild) return;

const args = message.content.trim().split(/\s+/);
const cmd = args.shift()?.toLowerCase();
const guildId = message.guild.id;

const node = [...shoukaku.nodes.values()][0];
if (!node) return;

let queue = queues.get(guildId);

if (cmd === "!help") {

message.channel.send(`
🎵 Bragi Commands

!play <song>
!skip
!pause
!resume
!stop
!queue
!nowplaying
!volume <1-200>
`);

}

if (cmd === "!nowplaying") {

if (!queue || !queue.current)
return message.reply("Nothing playing.");

const t = queue.current;

const embed = new EmbedBuilder()
.setColor(0x00ffae)
.setTitle("Now Playing")
.setDescription(`**${t.info.title}**`)
.setThumbnail(`https://img.youtube.com/vi/${t.info.identifier}/hqdefault.jpg`);

message.channel.send({ embeds: [embed] });

}

if (cmd === "!play") {

let query = args.join(" ");
if (!query) return message.reply("Provide a song.");

const vc = message.member.voice.channel;
if (!vc) return message.reply("Join a voice channel.");

if (query.includes("spotify.com")) {

try {
const data = await getPreview(query);
query = `${data.artist} ${data.title}`;
} catch {
return message.reply("Spotify error.");
}

}

const res = await node.rest.resolve(`ytsearch:${query}`);

if (!res.data.length)
return message.reply("No results.");

const results = res.data.slice(0,5);

const menu = new StringSelectMenuBuilder()
.setCustomId("song")
.setPlaceholder("Choose song")
.addOptions(results.map((t,i)=>({
label:t.info.title.substring(0,100),
value:i.toString()
})));

const row = new ActionRowBuilder().addComponents(menu);

const m = await message.channel.send({
content:"Choose track:",
components:[row]
});

const collector = m.createMessageComponentCollector({
filter:i=>i.user.id===message.author.id,
time:15000,
max:1
});

collector.on("collect", async i => {

const track = results[i.values[0]];

await i.deferUpdate();

if (!queue) {

let player = shoukaku.players.get(guildId);

if (!player) {

player = await shoukaku.joinVoiceChannel({
guildId,
channelId: vc.id,
shardId: 0
});

}

queue = {
player,
tracks:[],
playing:false,
current:null
};

queues.set(guildId,queue);

player.on("trackEnd",()=>playNext(guildId));

}

queue.tracks.push(track);

await m.edit({
content:`Added **${track.info.title}**`,
components:[]
});

if (!queue.playing) playNext(guildId);

});

}

if (cmd === "!skip") {
if (queue) queue.player.stopTrack();
}

if (cmd === "!pause") {
if (queue) queue.player.setPaused(true);
}

if (cmd === "!resume") {
if (queue) queue.player.setPaused(false);
}

if (cmd === "!queue") {

if (!queue || !queue.tracks.length)
return message.reply("Queue empty.");

message.channel.send(
queue.tracks.map((t,i)=>`${i+1}. ${t.info.title}`).join("\n")
);

}

if (cmd === "!volume") {

if (!queue) return;

const v = parseInt(args[0]);

if (!v || v < 1 || v > 200)
return message.reply("Volume 1-200");

queue.player.setGlobalVolume(v);

}

if (cmd === "!stop") {

message.channel.send("Stopping bot and resetting...");

try {

const player = shoukaku.players.get(guildId);

if (player) {
await player.destroy();
}

} catch {}

queues.clear();

setTimeout(()=>{

spawn(process.argv[0], [process.argv[1]], {
stdio: "inherit"
});

process.exit();

},1000);

}

});

async function playNext(guildId){

const queue = queues.get(guildId);

if (!queue || !queue.tracks.length) {

queue.playing = false;
queue.current = null;

console.log("Queue finished, leaving in 60 seconds...");

setTimeout(async () => {

const player = shoukaku.players.get(guildId);

if (player && (!queue.tracks.length)) {

try {
await player.destroy();
} catch {}

queues.delete(guildId);

console.log("Left voice channel due to inactivity");

}

}, 60000); // 60 seconds

return;

}

const track = queue.tracks.shift();

queue.current = track;
queue.playing = true;

console.log("▶ Playing:",track.info.title);

await queue.player.playTrack({
track:{encoded:track.encoded}
});

}

client.login(process.env.DISCORD_TOKEN);
