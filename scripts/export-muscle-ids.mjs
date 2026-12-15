// Export every muscle mesh in the atlas to muscle_ids.json, with side labels.
// Usage: node scripts/export-muscle-ids.mjs [output-path]
//
// A part counts as a muscle when the atlas files it under the "muscular" system, or
// when it belongs to an FMA "muscle organ" concept (some muscles, such as tibialis
// anterior, are filed under skeletal, connective or respiratory in the viewer data).
//
// Side comes from the BodyParts3D English name. Geometry is checked too: in this model the
// body's right side is at negative x (e.g. Right femur). Disagreements are reported in "note".
import fs from 'node:fs';

const atlas = JSON.parse(fs.readFileSync(new URL('../public/models/atlas.json', import.meta.url), 'utf8'));
const out = process.argv[2] ?? new URL('../muscle_ids.json', import.meta.url);

const MUSCLE_CONCEPTS = ['FMA5022', 'FMA85453', 'FMA10474']; // muscle organ, head of muscle organ, zone of muscle organ
const fromConcepts = new Set(atlas.concepts.filter(c => MUSCLE_CONCEPTS.includes(c.id)).flatMap(c => c.elements));
const muscles = atlas.parts.filter(p => p.system === 'muscular' || fromConcepts.has(p.id));

const chunks = atlas.chunks.map(c => fs.readFileSync(new URL(`../public/models/${c.url.split('/').pop()}`, import.meta.url)));
// Share of a mesh's vertices on the body's right (negative x). Vertices within 3 mm of the midline are ignored.
function rightShare(p) {
  const b = chunks[p.chunk], v = new Float32Array(b.buffer, b.byteOffset + p.positions, p.vertexCount * 3);
  let right = 0, left = 0;
  for (let i = 0; i < v.length; i += 3) { if (v[i] < -0.003) right++; else if (v[i] > 0.003) left++; }
  return right + left ? right / (right + left) : 0.5;
}
const rows = muscles.map(p => {
  const name = p.name.trim();
  const nameSide = /\bright\b/i.test(name) ? 'right' : /\bleft\b/i.test(name) ? 'left' : null;
  const share = rightShare(p), width = p.bounds[1][0] - p.bounds[0][0];
  // Over 85% of vertices on one side counts as that side. Small muscles hugging the midline
  // (larynx, tongue; under 4 cm wide) are not flagged for straddling it.
  const geoSide = share > 0.85 ? 'right' : share < 0.15 ? 'left' : 'both';
  const heart = /papillary muscle/i.test(name);
  const notes = [];
  let side = nameSide;
  if (!nameSide) {
    side = geoSide === 'both' ? 'midline' : geoSide;
    notes.push(geoSide === 'both' ? 'No side in name; mesh crosses the midline.' : `No side in name; side taken from geometry.`);
  } else if (heart) {
    // The heart sits left of the midline, so its "right" chambers are not on the body's right.
  } else if (geoSide === 'both' && width > 0.04) {
    notes.push(`Named ${nameSide}, but the mesh extends across the midline (${Math.round(share * 100)}% of it on the right).`);
  } else if (geoSide !== 'both' && geoSide !== nameSide) {
    notes.push(`Named ${nameSide}, but the mesh sits on the ${geoSide} side.`);
  }
  if (p.system !== 'muscular') notes.push(`Filed under "${p.system}" in the source viewer data.`);
  if (heart) notes.push('Heart muscle (inside the heart).');
  const dupes = atlas.parts.filter(q => q.id !== p.id && q.name.trim().toLowerCase() === name.toLowerCase());
  if (dupes.length) notes.push(`Same name as ${dupes.map(d => d.id).join(', ')}.`);
  return { id: p.id, name, side, conceptId: p.conceptId, sourceSystem: p.system, ...(notes.length ? { note: notes.join(' ') } : {}) };
});

const summary = {
  source: 'BodyParts3D 4.0 (CC BY 4.0), via public/models/atlas.json',
  sideConvention: 'Anatomical side of the body (the person\'s own left/right).',
  count: rows.length,
  bySide: Object.fromEntries(['right', 'left', 'midline'].map(s => [s, rows.filter(r => r.side === s).length])),
  muscles: rows,
};
fs.writeFileSync(out, JSON.stringify(summary, null, 2) + '\n');
console.log(`Wrote ${rows.length} muscles (${JSON.stringify(summary.bySide)}); ${rows.filter(r => r.note).length} with notes.`);
