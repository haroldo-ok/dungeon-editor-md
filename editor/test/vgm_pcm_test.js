/* put a VGM (with PCM samples) on the title screen: node vgm_pcm_test.js file.vgm out.json [nopcm] */
const fs = require("fs"), zlib = require("zlib"), DCC = require("../src/compiler.js");
const P = JSON.parse(fs.readFileSync(__dirname + "/../default.json"));
let u8 = fs.readFileSync(process.argv[2]); if (u8[0] === 0x1F) u8 = zlib.gunzipSync(u8);
const v = DCC.parseVGM(new Uint8Array(u8));
const s = P.songs.find(s => s.id === (process.env.SONG || "TITLE"));
Object.assign(s, { kind: "vgm", data: DCC.packFrames(v.frames), loopFrame: v.loopFrame, loop: v.loopFrame >= 0, samples: process.argv[4] ? [] : v.samples });
console.log(JSON.stringify(v.info), "samples", v.samples.length, "XGC", DCC.songXGC(s, {}, m => console.log(m)).length);
fs.writeFileSync(process.argv[3], JSON.stringify(P));
