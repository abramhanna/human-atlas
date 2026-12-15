// Build the smaller model used by the Actions page: muscles and bones only.
// Usage: node scripts/build-actions-model.mjs
//
// Reads public/models/atlas.json and its binary chunks, keeps:
//  - every muscle in muscle_ids.json except heart (papillary) muscles, filed as "muscular"
//    (this fixes muscles that the source data files under skeletal/connective/respiratory),
//  - every remaining "skeletal" part (bones, cartilage, teeth),
//  - the calcaneal (Achilles) tendons, so the calf does not look detached from the heel.
// Writes public/models/actions/atlas.json plus binary chunks (raw and .gz).
// Geometry bytes are copied unchanged; only the packing into chunks differs.
import fs from 'node:fs';
import {gzipSync} from 'node:zlib';

const root = new URL('../', import.meta.url);
const source = new URL('public/models/', root), outDir = new URL('public/models/actions/', root);
const atlas = JSON.parse(fs.readFileSync(new URL('atlas.json', source), 'utf8'));
const muscleList = JSON.parse(fs.readFileSync(new URL('muscle_ids.json', root), 'utf8')).muscles;

const muscles = new Set(muscleList.filter(m => !/papillary muscle/i.test(m.name)).map(m => m.id));
const TENDONS = new Set(['FJ1405', 'FJ1405M']); // right and left calcaneal tendon
const keep = atlas.parts.filter(p => muscles.has(p.id) || (p.system === 'skeletal' && !muscleList.some(m => m.id === p.id)) || TENDONS.has(p.id));

const buffers = atlas.chunks.map(c => fs.readFileSync(new URL(c.url.split('/').pop(), source)));
fs.mkdirSync(outDir, {recursive: true});
for (const name of fs.readdirSync(outDir)) if (/^actions-\d+\.bin(\.gz)?$/.test(name)) fs.unlinkSync(new URL(name, outDir));

const CHUNK_BYTES = 4_000_000;
const chunks = [], parts = [];
let segments = [], bytes = 0;
const flush = () => {
  if (!bytes) return;
  const name = `actions-${chunks.length}.bin`, data = Buffer.concat(segments), gz = gzipSync(data, {level: 9});
  fs.writeFileSync(new URL(name, outDir), data);
  fs.writeFileSync(new URL(name + '.gz', outDir), gz);
  chunks.push({url: `/models/actions/${name}`, bytes: data.length, gzip: `/models/actions/${name}.gz`, gzipBytes: gz.length});
  segments = []; bytes = 0;
};
const append = (buffer, offset, length) => {
  const padding = (4 - bytes % 4) % 4;
  if (padding) { segments.push(Buffer.alloc(padding)); bytes += padding; }
  const at = bytes; segments.push(buffer.subarray(offset, offset + length)); bytes += length; return at;
};
for (const p of keep) {
  if (bytes > CHUNK_BYTES) flush();
  const b = buffers[p.chunk];
  const positions = append(b, p.positions, p.vertexCount * 12);
  const normals = append(b, p.normals, p.vertexCount * 6);
  const indices = append(b, p.indices, p.indexCount * 4);
  const system = muscles.has(p.id) ? 'muscular' : TENDONS.has(p.id) ? 'connective' : 'skeletal';
  parts.push({...p, system, chunk: chunks.length, positions, normals, indices});
}
flush();

const ids = new Set(parts.map(p => p.id));
const concepts = atlas.concepts.filter(c => c.elements.every(e => ids.has(e)));
const triangles = parts.reduce((n, p) => n + p.indexCount / 3, 0);
const manifest = {
  version: atlas.version, sex: atlas.sex, source: atlas.source,
  scope: `Muscles and bones subset of ${atlas.source ?? 'BodyParts3D'} for the Actions page`,
  parts, concepts, chunks, triangles,
};
fs.writeFileSync(new URL('atlas.json', outDir), JSON.stringify(manifest));
const count = s => parts.filter(p => p.system === s).length;
const mb = n => (n / 1e6).toFixed(1);
console.log(`Actions model: ${parts.length} parts (${count('muscular')} muscles, ${count('skeletal')} bones/cartilage, ${count('connective')} tendons), ` +
  `${concepts.length} concepts, ${triangles.toLocaleString()} triangles, ${chunks.length} chunks, ` +
  `${mb(chunks.reduce((n, c) => n + c.gzipBytes, 0))} MB compressed (full atlas: ${mb(atlas.chunks.reduce((n, c) => n + (c.gzipBytes ?? c.bytes), 0))} MB).`);
