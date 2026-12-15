// Check every action file listed in public/actions/index.json against the Actions model.
// Usage: node scripts/validate-actions.mjs
// Fails (exit code 1) on: unreadable files, schema errors, unknown or non-muscle IDs,
// duplicate IDs within a phase, roles of 12 words or more, or a model that does not match its buffers.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {parseAction,parseIndex} from '../app/actions/data.ts';

const root = new URL('../', import.meta.url);
const read = path => JSON.parse(fs.readFileSync(new URL(path, root), 'utf8'));
const problems = [];

// The model the page loads, and the muscle list the data must use.
const model = read('public/models/actions/atlas.json');
const muscles = new Map(model.parts.filter(p => p.system === 'muscular').map(p => [p.id, p]));
const listed = new Set(read('muscle_ids.json').muscles.map(m => m.id));
for (const c of model.chunks) {
  const size = fs.statSync(new URL('public' + c.url, root)).size;
  if (size !== c.bytes) problems.push(`model chunk ${c.url}: ${size} bytes, manifest says ${c.bytes}`);
  if (c.gzip && !fs.existsSync(new URL('public' + c.gzip, root))) problems.push(`model chunk ${c.gzip} is missing`);
}
for (const p of model.parts) if (p.indices + p.indexCount * 4 > model.chunks[p.chunk].bytes) problems.push(`model part ${p.id} runs past its chunk`);
if (model.parts.some(p => /papillary/i.test(p.name))) problems.push('model contains heart muscles');

const index = parseIndex(read('public/actions/index.json'));
let ready = 0;
for (const entry of index.actions) {
  if (!entry.file) { console.log(`- ${entry.name}: coming soon (no file)`); continue; }
  ready++;
  let action;
  try { action = parseAction(read(`public/actions/${entry.file}`)); } catch (e) { problems.push(`${entry.file}: ${e.message}`); continue; }
  const ids = new Set();
  for (const phase of action.phases) {
    if (!phase.muscles.length && !phase.note) problems.push(`${entry.file} / ${phase.name}: no muscles listed, so add a "note" saying why`);
    const seen = new Set();
    for (const m of phase.muscles) {
      ids.add(m.id);
      if (seen.has(m.id)) problems.push(`${entry.file} / ${phase.name}: ${m.id} listed twice`);
      seen.add(m.id);
      if (!listed.has(m.id)) problems.push(`${entry.file} / ${phase.name}: ${m.id} is not in muscle_ids.json`);
      else if (!muscles.has(m.id)) problems.push(`${entry.file} / ${phase.name}: ${m.id} is not a muscle in the Actions model`);
      const words = m.role.trim().split(/\s+/).length;
      if (!m.role.trim() || words >= 12) problems.push(`${entry.file} / ${phase.name} / ${m.id}: role has ${words} words (must be 1-11)`);
    }
  }
  if (!action.sources.length) problems.push(`${entry.file}: no sources listed`);
  if (!action.assumptions.trim()) problems.push(`${entry.file}: assumptions are empty`);
  const entries = action.phases.reduce((n, p) => n + p.muscles.length, 0);
  console.log(`- ${entry.name}: ${action.phases.length} phases, ${entries} entries, ${ids.size} distinct muscles, all IDs checked against the model`);
}
assert.ok(ready > 0, 'No action has a data file.');
if (problems.length) { console.error(`\n${problems.length} problem(s):\n` + problems.map(p => '  ' + p).join('\n')); process.exit(1); }
console.log(`Actions model: ${model.parts.length} parts, ${muscles.size} muscles; chunk sizes match. All ${ready} action file(s) valid.`);
