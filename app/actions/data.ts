/**
 * Action data: one JSON file per action, listed in an index file.
 * The viewer only reads these files, so actions can be added (or served from an API later)
 * without changing viewer code. Set VITE_ACTIONS_URL to load them from another base URL.
 */
export type Level = 1 | 2 | 3;
export interface ActionMuscle {id: string; level: Level; role: string}
/** `note` is optional text shown with the phase, e.g. why no muscles are listed. */
export interface ActionPhase {name: string; muscles: ActionMuscle[]; note?: string}
/** `phaseLabel` is optional text after the phase counter, e.g. "right leg".
 * `activeOnly: true` starts with inactive muscles hidden, for actions whose muscles lie deep. */
export interface ActionData {action: string; assumptions: string; phaseLabel?: string; activeOnly?: boolean; phases: ActionPhase[]; unmapped: string[]; sources: string[]}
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
  return {action: d.action as string, assumptions: d.assumptions as string, ...(isText(d.phaseLabel) ? {phaseLabel: d.phaseLabel} : {}), ...(d.activeOnly ? {activeOnly: true} : {}), phases, unmapped: list('unmapped'), sources: list('sources')};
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
