/* import VGMs into the sample project (TITLE as is; KEEP with its loop point
   moved 300 frames in) and build a ROM: node vgm_test.js out.json */
const fs = require("fs"), DCC = require("../src/compiler.js");
const P = JSON.parse(fs.readFileSync(__dirname + "/../default.json"));
const M = "/home/claude/src/dungeon-crawler-md/res/music/";
function imp(id, file, moveLoop) {
  const u8 = new Uint8Array(fs.readFileSync(M + file));
  if (moveLoop) {               // loop at the 300th frame wait
    let p = 0x100, n = 0;
    while (n < moveLoop) { const c = u8[p]; if (c === 0x62) { n++; p++; } else if (c === 0x52 || c === 0x53) p += 3; else if (c === 0x50) p += 2; else throw c; }
    new DataView(u8.buffer).setUint32(0x1C, p - 0x1C, true);
  }
  const v = DCC.parseVGM(u8);
  const s = P.songs.find(s => s.id === id);
  Object.assign(s, { kind: "vgm", data: DCC.packFrames(v.frames), loopFrame: v.loopFrame, loop: v.loopFrame >= 0, source: file });
  console.log(id, v.frames.length, "frames, loop", v.loopFrame, JSON.stringify(v.info), "XGC", DCC.songXGC(s, {}, m => console.log(m)).length);
}
imp("TITLE", "title.vgm"); imp("KEEP", "keep.vgm", 300); imp("VICTORY", "victory.vgm");
if (process.argv[3]) imp("TITLE", "victory.vgm", 190);
fs.writeFileSync(process.argv[2], JSON.stringify(P));
