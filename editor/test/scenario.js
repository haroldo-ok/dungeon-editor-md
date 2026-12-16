/* make a modified project: an empty 32x32 level with a new texture set colour,
   a new song (as level music), a synthesised sound on a step-on event, a
   picture title, a second palette; write it as JSON */
global.App = {};
const DCC = require("../src/compiler.js"); require("../src/snd.js");
const fs = require("fs");
const P = JSON.parse(fs.readFileSync(__dirname + "/../default.json"));
const th = P.themes[0];
const map = Array.from({ length: 32 }, (_, y) => Array.from({ length: 32 }, (_, x) => (x === 0 || y === 0 || x === 31 || y === 31 || (x === 16 && y > 4)) ? "#" : ".").join(""));
P.levels = [{ id: "TEST", name: "TEST HALL", theme: th.id, palette: "CRYPT", music: "NEWSONG", map, events: [
  { at: [1, 3], once: true, do: [["MSG", "A NEW SOUND PLAYS"], ["SOUND", "ZAP"], ["GOLD", 50]] }], objects: [["SKEL", 5, 10, 2], ["GUARD", 3, 6, 1]], decor: [["TREE", 6, 2]], shop: null }];
P.start = ["TEST", 1, 1, 2];
P.title = { mode: "picture", palette: "MINES", at: [2, 2], image: null, picture: Array.from({ length: 96 }, (_, y) => Array.from({ length: 128 }, (_, x) => "0123456789abcdef"[((x >> 3) + (y >> 3)) & 15]).join("")) };
P.songs.push({ id: "NEWSONG", tempo: 6, loop: true, melody: "C5:4 E5:4 G5:4 C6:4 | G5:4 E5:4 C5:8", bass: "C3:8 G3:8 | C3:16", drums: "k.h.s.h.", lead: "LEAD", bass_inst: "BASS", echo: false });
const rc = { length: 0.3, layers: [{ wave: "square", f0: 1400, f1: 200, decay: 0.1, lp: 3000 }] };
P.sounds.push({ id: "ZAP", channel: 2, priority: 9, synth: rc, pcm: DCC.b64.enc(Snd.toPCM(Snd.synth(rc))) });
P.palettes[1].colors[2] = [7, 0, 7];
fs.writeFileSync(process.argv[2], JSON.stringify(P));
