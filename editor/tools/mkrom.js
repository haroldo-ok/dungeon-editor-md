#!/usr/bin/env node
/* Build a ROM from a project, like the editor's Export ROM.
   usage: node mkrom.js project.json ENGINE_DIR out.bin
   ENGINE_DIR: the built engine (out/rom.bin, out/release/symbol.txt, gen/layout.json) */
const fs = require("fs"), path = require("path");
const DCC = require("../src/compiler.js");
const [proj, E, out] = process.argv.slice(2);
if (require.main === module) main();
function main() {
const LAY = JSON.parse(fs.readFileSync(path.join(E, "gen/layout.json")));
const engine = loadEngine(E);
const P = JSON.parse(fs.readFileSync(proj));
const t0 = Date.now();
const r = DCC.compile(P, LAY, engine);
if (r.errors.length) { for (const e of r.errors) console.error("ERROR:", e.message); process.exit(1); }
fs.writeFileSync(out, r.rom);
console.log(`${out}: ${r.rom.length / 1024} KiB, content ${r.stats.contentKiB} KiB at 0x${r.base.toString(16)} (${Date.now() - t0} ms)`, JSON.stringify(r.stats));
// meta for the engine's tests (quest flag ids)
if (process.env.META) fs.writeFileSync(process.env.META, JSON.stringify({ flags: Object.fromEntries(r.info.FLAGS.map((f, i) => [f, i])) }));
}

function loadEngine(E) {
  const rom = fs.readFileSync(path.join(E, "out/rom.bin"));
  const sym = {};
  for (const ln of fs.readFileSync(path.join(E, "out/release/symbol.txt"), "utf8").split("\n")) {
    const p = ln.trim().split(/\s+/);
    if (p.length >= 3) sym[p[2]] = parseInt(p[0], 16);
  }
  const end = Math.ceil((sym._stext + sym._sdata) / 256) * 256;
  return { rom: new Uint8Array(rom), end };
}
module.exports = { loadEngine };
