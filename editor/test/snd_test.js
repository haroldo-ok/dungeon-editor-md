// render a song with the preview synth (node) and write a WAV to listen / check levels
global.App = { P: require("../default.json") };
require("../src/compiler.js"); require("../src/snd.js");
const fs = require("fs");
const s = App.P.songs.find(s => s.id === (process.argv[2] || "TITLE"));
const t = Date.now(), r = Snd.songBuffer(s, App.P);
let peak = 0, rms = 0; for (const v of r.data) { peak = Math.max(peak, Math.abs(v)); rms += v * v; }
console.log(s.id, r.seconds.toFixed(1) + "s", "render", Date.now() - t, "ms", "peak", peak.toFixed(3), "rms", Math.sqrt(rms / r.data.length).toFixed(3));
const b = Buffer.alloc(44 + r.data.length * 2), v = new DataView(b.buffer);
b.write("RIFF", 0); v.setUint32(4, 36 + r.data.length * 2, true); b.write("WAVEfmt ", 8); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); b.write("data", 36); v.setUint32(40, r.data.length * 2, true);
r.data.forEach((x, i) => v.setInt16(44 + 2 * i, Math.round(x * 32767), true));
fs.writeFileSync("/tmp/song.wav", b);
