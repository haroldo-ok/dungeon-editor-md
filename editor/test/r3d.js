/* render a view with Render3D and write it as PGM-of-indices: node r3d.js project ENGINE li cx cy f pose out.json */
const fs = require("fs"), path = require("path");
const DCC = require("../src/compiler.js");
require("../src/render3d.js");
const { loadEngine } = require("../tools/mkrom.js");
const [proj, E, li, cx, cy, f, pose, out] = process.argv.slice(2);
const LAY = JSON.parse(fs.readFileSync(path.join(E, "gen/layout.json")));
const eng = loadEngine(E);
const r = DCC.compile(JSON.parse(fs.readFileSync(proj)), LAY, eng);
const sym = {}; for (const ln of fs.readFileSync(path.join(E, "out/release/symbol.txt"), "utf8").split("\n")) { const p = ln.trim().split(/\s+/); if (p.length >= 3) sym[p[2]] = parseInt(p[0], 16); }
const poses = eng.rom.subarray(sym.banks_bin, sym.banks_bin + 22 * 0x8000);
const objs = Render3D.levelObjects(r, LAY, +li);
const img = Render3D.render(r, LAY, poses, +cx, +cy, +f, +pose, +li, { objects: objs });
fs.writeFileSync(out, JSON.stringify(Array.from(img)));
