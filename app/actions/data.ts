/**
 * Action data: one JSON file per action, listed in an index file.
 * The viewer only reads these files, so actions can be added (or served from an API later)
 * without changing viewer code. Set VITE_ACTIONS_URL to load them from another base URL.
 */
/** Channels an action can animate (the rig in app/motion.ts reads them in this order). `breath` is 0-1; joints are degrees. */
export const MOTION_CHANNELS = ['breath', 'hipR', 'kneeR', 'ankleR', 'hipL', 'kneeL', 'ankleL', 'shoulderR', 'elbowR', 'shoulderL', 'elbowL'] as const;

export type Level = 1 | 2 | 3;
/**
 * Optional animation. `cycleSeconds`: length of one cycle. `phaseStarts`: where each phase starts, as a
 * fraction of the cycle (first is 0). `curves`: keyframes [fraction, value] per channel in app/motion.ts
 * (joint angles in degrees, `breath` 0 to 1), eased between keys and looping at 1.
 */
export interface ActionMotion {cycleSeconds: number; phaseStarts: number[]; curves: Record<string, [number, number][]>; note?: string}
export interface ActionMuscle {id: string; level: Level; role: string}
/** `note` is optional text shown with the phase, e.g. why no muscles are listed. */
export interface ActionPhase {name: string; muscles: ActionMuscle[]; note?: string}
/** `phaseLabel` is optional text after the phase counter, e.g. "right leg".
 * `activeOnly: true` starts with inactive muscles hidden, for actions whose muscles lie deep. */
export interface ActionData {action: string; assumptions: string; phaseLabel?: string; activeOnly?: boolean; motion?: ActionMotion; phases: ActionPhase[]; unmapped: string[]; sources: string[]}
/** An entry in index.json. An entry without `file` is shown as "Coming soon". */
export interface ActionIndexEntry {id: string; name: string; file?: string; description?: string}
export interface ActionIndex {actions: ActionIndexEntry[]}

export const ACTIONS_BASE = ((import.meta as ImportMeta & {env?: Record<string, string | undefined>}).env?.VITE_ACTIONS_URL ?? '/actions/').replace(/\/?$/, '/');

export const LEVELS: {level: Level; label: string; color: string}[] = [
  {level: 3, label: 'Primary mover', color: '#c0392b'},
  {level: 2, label: 'Assists', color: '#ec8a3a'},
  {level: 1, label: 'Stabilizes', color: '#f4d35e'},
];
export const INACTIVE_COLOR = '#9da3a8';
export const levelInfo = (level: number) => LEVELS.find(l => l.level === level);

function fail(message: string): never { throw new Error(`Invalid action data: ${message}`); }
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** Check an action file's shape. Returns the data, or throws with a readable message. */
export function parseAction(input: unknown): ActionData {
  if (!input || typeof input !== 'object') fail('expected an object');
  const d = input as Record<string, unknown>;
  if (!isText(d.action)) fail('"action" must be a non-empty string');
  if (typeof d.assumptions !== 'string') fail('"assumptions" must be a string');
  if (!Array.isArray(d.phases) || !d.phases.length) fail('"phases" must be a non-empty list');
  const phases = d.phases.map((p, i): ActionPhase => {
    if (!p || typeof p !== 'object' || !isText((p as ActionPhase).name)) fail(`phase ${i + 1} needs a name`);
    const muscles = (p as ActionPhase).muscles;
    if (!Array.isArray(muscles)) fail(`phase "${(p as ActionPhase).name}" needs a muscles list`);
    muscles.forEach((m, j) => {
      if (!m || !isText(m.id)) fail(`phase "${(p as ActionPhase).name}", muscle ${j + 1}: missing id`);
      if (![1, 2, 3].includes(m.level)) fail(`muscle ${m.id}: level must be 1, 2 or 3`);
      if (typeof m.role !== 'string') fail(`muscle ${m.id}: role must be a string`);
    });
    const note = (p as ActionPhase).note;
    if (note !== undefined && typeof note !== 'string') fail(`phase "${(p as ActionPhase).name}": "note" must be a string`);
    return {name: (p as ActionPhase).name, muscles, ...(isText(note) ? {note} : {})};
  });
  const list = (key: string) => {
    const v = d[key];
    if (v === undefined) return [];
    if (!Array.isArray(v) || !v.every(x => typeof x === 'string')) fail(`"${key}" must be a list of strings`);
    return v as string[];
  };
  if (d.phaseLabel !== undefined && typeof d.phaseLabel !== 'string') fail('"phaseLabel" must be a string');
  if (d.activeOnly !== undefined && typeof d.activeOnly !== 'boolean') fail('"activeOnly" must be true or false');
  const motion = d.motion === undefined ? undefined : parseMotion(d.motion, phases.length);
  return {action: d.action as string, assumptions: d.assumptions as string, ...(isText(d.phaseLabel) ? {phaseLabel: d.phaseLabel} : {}), ...(d.activeOnly ? {activeOnly: true} : {}), ...(motion ? {motion} : {}), phases, unmapped: list('unmapped'), sources: list('sources')};
}

export function parseIndex(input: unknown): ActionIndex {
  const list = (input as ActionIndex | null)?.actions;
  if (!Array.isArray(list)) fail('index needs an "actions" list');
  list.forEach((a, i) => { if (!a || !isText(a.id) || !isText(a.name)) fail(`index entry ${i + 1} needs an id and a name`); });
  return {actions: list};
}

/** Colour for every muscle in one phase: its level colour if active, muted grey otherwise. */
export function phaseColors(phase: ActionPhase | undefined, muscleIds: Iterable<string>): Record<string, string> {
  const colors: Record<string, string> = {};
  for (const id of muscleIds) colors[id] = INACTIVE_COLOR;
  for (const m of phase?.muscles ?? []) if (m.id in colors) colors[m.id] = levelInfo(m.level)!.color;
  return colors;
}

function parseMotion(input: unknown, phaseCount: number): ActionMotion {
  const m = input as ActionMotion;
  if (!m || typeof m !== 'object') fail('"motion" must be an object');
  if (!(m.cycleSeconds > 0)) fail('"motion.cycleSeconds" must be a positive number');
  const starts = m.phaseStarts;
  if (!Array.isArray(starts) || starts.length !== phaseCount || starts[0] !== 0 || starts.some((s, i) => typeof s !== 'number' || s >= 1 || (i > 0 && s <= starts[i - 1])))
    fail('"motion.phaseStarts" needs one rising fraction per phase, starting at 0 and below 1');
  if (!m.curves || typeof m.curves !== 'object') fail('"motion.curves" must be an object');
  for (const [name, keys] of Object.entries(m.curves)) {
    if (!(MOTION_CHANNELS as readonly string[]).includes(name)) fail(`"motion.curves.${name}" is not a known channel (${MOTION_CHANNELS.join(', ')})`);
    if (!Array.isArray(keys) || !keys.length || keys.some((k, i) => !Array.isArray(k) || k.length !== 2 || !k.every(Number.isFinite) || k[0] < 0 || k[0] > 1 || (i > 0 && k[0] <= keys[i - 1][0])))
      fail(`"motion.curves.${name}" needs [fraction, value] keys with rising fractions from 0 to 1`);
  }
  return {cycleSeconds: m.cycleSeconds, phaseStarts: starts, curves: m.curves, ...(typeof m.note === 'string' ? {note: m.note} : {})};
}

/** Channel values at cycle fraction t (0-1), eased between keyframes and wrapping around the loop. */
export function motionValues(motion: ActionMotion, t: number, out: Float32Array) {
  out.fill(0);
  MOTION_CHANNELS.forEach((name, c) => {
    const keys = motion.curves[name]; if (!keys) return;
    let i = keys.findIndex(k => k[0] > t); if (i < 0) i = keys.length; // next key index
    const a = keys[(i - 1 + keys.length) % keys.length], b = keys[i % keys.length];
    const ta = i === 0 ? a[0] - 1 : a[0], tb = i === keys.length ? b[0] + 1 : b[0];
    const u = tb > ta ? (t - ta) / (tb - ta) : 0;
    out[c] = a[1] + (b[1] - a[1]) * (1 - Math.cos(Math.PI * u)) / 2;
  });
}
/** Which phase a cycle fraction falls in, and the pose shown for a phase when stepping while paused (85% through it). */
export const phaseAt = (motion: ActionMotion, t: number) => { let i = 0; motion.phaseStarts.forEach((s, j) => { if (t >= s) i = j; }); return i; };
export const phaseMiddle = (motion: ActionMotion, i: number) => { const s = motion.phaseStarts, end = i + 1 < s.length ? s[i + 1] : 1; return s[i] + (end - s[i]) * 0.85; };
