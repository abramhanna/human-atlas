/**
 * A small motion rig for the 3D body. The model has no skeleton, so each part is given a body region
 * and the vertex shader moves it: the chest expands for breathing, and the legs and arms rotate in the
 * side (sagittal) plane at the hip, knee, ankle, shoulder and elbow. Action files only supply channel
 * values over time (see `motion` in app/actions/data.ts); this file is the only place that knows the body.
 */
import type * as T from 'three';

import {MOTION_CHANNELS} from './actions/data';
export {MOTION_CHANNELS};

// Body regions, stored per part in a texture.
const NONE = 0, THORAX = 1, DIAPHRAGM = 2, ABDOMEN = 3, LEG = 4, ARM = 5;
// Bones that must stay rigid with the trunk even though they sit near the hips.
const TRUNK_BONE = /hip bone|sacrum|coccyx|vertebra|intervertebral|pubic|sternum|manubrium|xiphoid|rib|costal/i;

/** Pick the region of a part from its id and resting bounds (body's right is at negative x, front at +z). */
export function motionRegion(id: string, box: T.Box3, name = ''): number {
  if (id === 'FJ3131') return DIAPHRAGM;
  const cx = (box.min.x + box.max.x) / 2, cy = (box.min.y + box.max.y) / 2, cz = (box.min.z + box.max.z) / 2, ax = Math.abs(cx);
  if (ax > 0.165 && cy < 1.43) return ARM;
  if (cy > 1.0 && cy < 1.46 && ax < 0.165) return THORAX;
  if (cy > 0.86 && cy <= 1.0 && cz > 0.02 && ax < 0.15 && !TRUNK_BONE.test(name)) return ABDOMEN;
  if (cy < 1.0 && ax > 0.02 && !TRUNK_BONE.test(name)) return LEG;
  return NONE;
}

// Joint centres measured from the model's bones (right side; the left mirrors x).
const J = {hip: [0.078, 0.890, -0.022], knee: [0.073, 0.452, -0.022], ankle: [0.071, 0.062, -0.022], shoulder: [0.159, 1.388, -0.015], elbow: [0.210, 1.125, -0.031]};
const v3 = (p: number[]) => `vec3(side*${p[0].toFixed(3)}, ${p[1].toFixed(3)}, ${p[2].toFixed(3)})`;

/** GLSL prepended to the vertex shader. `motionValues` follows MOTION_CHANNELS. */
export const MOTION_SHADER = `
uniform float motionValues[${MOTION_CHANNELS.length}];
uniform sampler2D regionState;
vec3 rotX(vec3 p, vec3 pivot, float deg) { float a = radians(deg); float c = cos(a), s = sin(a); vec3 d = p - pivot; return pivot + vec3(d.x, d.y*c - d.z*s, d.y*s + d.z*c); }
// Rotate (point) or turn (normal, isNormal = 1) along the limb chain, weighted by height so muscles bend across joints.
vec3 limb(vec3 v, vec3 rest, float region, float isNormal) {
  float right = rest.x < 0.0 ? 1.0 : 0.0; float side = rest.x < 0.0 ? -1.0 : 1.0;
  if (region > 3.5 && region < 4.5) {
    float hip = right > 0.5 ? motionValues[1] : motionValues[4], knee = right > 0.5 ? motionValues[2] : motionValues[5], ankle = right > 0.5 ? motionValues[3] : motionValues[6];
    float wA = 1.0 - smoothstep(${(J.ankle[1] - 0.02).toFixed(3)}, ${(J.ankle[1] + 0.03).toFixed(3)}, rest.y);
    float wK = 1.0 - smoothstep(${(J.knee[1] - 0.04).toFixed(3)}, ${(J.knee[1] + 0.04).toFixed(3)}, rest.y);
    float wH = 1.0 - smoothstep(${(J.hip[1] - 0.07).toFixed(3)}, ${(J.hip[1] + 0.03).toFixed(3)}, rest.y);
    v = rotX(v, ${v3(J.ankle)} * (1.0 - isNormal), -ankle * wA);
    v = rotX(v, ${v3(J.knee)} * (1.0 - isNormal), knee * wK);
    v = rotX(v, ${v3(J.hip)} * (1.0 - isNormal), -hip * wH);
  } else if (region > 4.5) {
    float sh = right > 0.5 ? motionValues[7] : motionValues[9], el = right > 0.5 ? motionValues[8] : motionValues[10];
    float wE = 1.0 - smoothstep(${(J.elbow[1] - 0.03).toFixed(3)}, ${(J.elbow[1] + 0.03).toFixed(3)}, rest.y);
    float wS = 1.0 - smoothstep(${(J.shoulder[1] - 0.08).toFixed(3)}, ${(J.shoulder[1]).toFixed(3)}, rest.y);
    v = rotX(v, ${v3(J.elbow)} * (1.0 - isNormal), -el * wE);
    v = rotX(v, ${v3(J.shoulder)} * (1.0 - isNormal), -sh * wS);
  }
  return v;
}
vec3 applyMotion(vec3 p, float region) {
  vec3 rest = p; float b = motionValues[0];
  if (region > 0.5 && region < 2.5) { // chest wall and diaphragm widen and move forward, more at the lower ribs
    float w = clamp((1.46 - rest.y) / 0.3, 0.0, 1.0) * smoothstep(1.0, 1.08, rest.y);
    p.x += rest.x * 0.10 * b * w; p.z += max(rest.z + 0.03, 0.0) * 0.16 * b * w; p.y += 0.004 * b * w;
    if (region > 1.5) p.y -= 0.024 * b * (1.0 - clamp(length(rest.xz - vec2(0.0, 0.015)) / 0.13, 0.0, 1.0)); // dome moves down
  } else if (region > 2.5 && region < 3.5) { // belly moves out as the diaphragm pushes down
    float w = smoothstep(0.86, 0.95, rest.y) * (1.0 - smoothstep(1.0, 1.08, rest.y));
    p.z += (max(rest.z, 0.0) * 0.14 + 0.004) * b * w;
  } else if (region > 3.5) p = limb(p, rest, region, 0.0);
  return p;
}
vec3 applyMotionNormal(vec3 n, vec3 rest, float region) { return region > 3.5 ? normalize(limb(n, rest, region, 1.0)) : n; }
`;
