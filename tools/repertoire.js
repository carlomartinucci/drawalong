#!/usr/bin/env node
// node tools/repertoire.js [--variants 2] [--general 6] [--only <section-slug|cast|general>] [--dry]
// Generates the ready-made elements for the talk from talk/outline.md: for each section, full scenes for its "- draw:" lines,
// plus general props, plus the recurring cast if talk/config.json describes one. Raw output in talk/gen/raw/; then run
// node tools/finalize.js (validate, drop rejected ids) and node tools/gallery.js (look at them).
const fs = require('fs'), path = require('path'), C = require('../app/lib/config'), { gen } = require('./gen');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const V = +arg('variants', 2), G = +arg('general', 6), ONLY = arg('only'), DRY = process.argv.includes('--dry'), cfg = C.load();
const src = path.join(C.TALK, 'outline.md'); if (!fs.existsSync(src)) { console.error('no ' + src + ': write the outline first (see SETUP.md)'); process.exit(1); }
const S = []; for (const l of fs.readFileSync(src, 'utf8').replace(/^---[\s\S]*?\n---\n/, '').split('\n')) {
  const h = l.match(/^#{1,3}\s+(.*)$/); if (h) { S.push({ title: h[1].trim(), slug: C.slug(h[1]), points: [], draws: [] }); continue; }
  const b = l.match(/^\s*[-*]\s+(.*)$/); if (!b || !S.length) continue; const d = b[1].match(/^draw:\s*(.*)$/i); (d ? S.at(-1).draws : S.at(-1).points).push((d ? d[1] : b[1]).trim());
}
const STYLE = 'Characters drawn in black only; standing figures fill most of the box height. Make each element genuinely good: clear, witty, readable from far away; vary poses and compositions. Full scenes use the whole 400x300 box with big figures (main figure 180-260 tall).';
const castRaw = path.join(C.TALK, 'gen/raw/cast.jsonl'), starter = path.join(C.ROOT, 'assets/starter');
const jobs = [];
if (cfg.cast) jobs.push({ name: 'cast', ref: null, req: `The recurring cast of a talk: ${cfg.cast}. For each character make 3 elements, each alone in a 140x240 box (animals may be 160x200): standing neutral (id <character>-stand), pointing to the right (id <character>-point), surprised with arms up (id <character>-surprised). Keep every character's design identical across its poses. ${STYLE}` });
const ref = () => cfg.cast ? castRaw : (cfg.starter === false ? null : starter);
S.forEach((s, i) => { if (!s.draws.length) return; const imgs = s.draws.map((d, k) => `${k + 1}) "${d}"`).join('; ');
  jobs.push({ name: s.slug, req: `Section "${s.title}" of a talk${s.points.length ? ` (points: ${s.points.join('; ')})` : ''}. Make ${s.draws.length * V + 1} elements: for each planned image, ${V} full scenes 400x300 that vary the composition: ${imgs}; plus 1 reusable object or character pose taken from these images, alone in its own box. Ids s${i + 1}-... ${STYLE}` }); });
if (G > 0) jobs.push({ name: 'general', req: `General props for a talk with this outline: ${S.map(s => s.title + (s.points.length ? ' (' + s.points.join('; ') + ')' : '')).join(' / ')}. Make ${G} objects or simple figures a cartoonist would reach for again and again in this talk (not full scenes), each alone in its own box. Ids gen-... ${STYLE}` });
const todo = jobs.filter(j => !ONLY || j.name === ONLY);
if (DRY || !todo.length) { for (const j of todo) console.log(`[${j.name}] ${j.req}\n`); if (!todo.length) console.log('nothing to generate (no "- draw:" lines in the outline?)'); process.exit(0); }
(async () => {
  const cast = todo.find(j => j.name === 'cast'); if (cast) await gen('cast', cast.req, null); // the cast first: everything else copies its designs
  const rest = todo.filter(j => j !== cast); let failed = 0;
  for (let i = 0; i < rest.length; i += 3) await Promise.all(rest.slice(i, i + 3).map(j => gen(j.name, j.req, ref()).catch(e => { failed++; console.error(e.message); })));
  console.log(`done${failed ? `, ${failed} failed (rerun with --only <name>)` : ''}. Next: node tools/finalize.js && node tools/gallery.js talk/gallery.png`);
})();
