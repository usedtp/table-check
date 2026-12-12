import { classify, side, targetModes, rangeSpec, toFeet, attackerModes, coverLevel } from "./rules.mjs";

/* Reads Foundry and dnd5e data into the plain shapes rules.mjs works on. */

export const L = (key, data) => (data ? game.i18n.format(`TCHK.${key}`, data) : game.i18n.localize(`TCHK.${key}`));
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));

export const docOf = t => t?.document ?? t ?? null;

/** A document by uuid, or null; never throws. */
export function docFrom(uuid) {
  if (!uuid) return null;
  try { return fromUuidSync(uuid, { strict: false }) ?? null; } catch { return null; }
}

/** Hit points as the ledger stores them; tempmax from the source, without effects. */
export function hpOf(actor) {
  const hp = actor?.system?.attributes?.hp ?? {};
  const src = actor?.system?._source?.attributes?.hp ?? {};
  return { value: hp.value ?? 0, temp: hp.temp ?? 0, tempmax: src.tempmax ?? 0, max: Number.isFinite(hp.max) ? hp.max : undefined };
}

/** The token the actor acts from: a controlled one of theirs, else the first on the viewed scene. */
export function sourceToken(actor) {
  if (!actor) return null;
  if (actor.token) return actor.token;
  const controlled = canvas?.tokens?.controlled?.find(t => t.actor === actor);
  if (controlled) return controlled.document;
  return actor.getActiveTokens?.(true, true)?.[0] ?? null;
}

export function tokenInfo(tokenDoc, actor = tokenDoc?.actor) {
  const hp = actor?.system?.attributes?.hp?.value;
  return {
    name: tokenDoc?.name ?? actor?.name ?? "?",
    side: side(tokenDoc?.disposition ?? 0),
    uuid: tokenDoc?.uuid ?? null,
    hp: Number.isFinite(hp) ? hp : null,
    npc: actor?.type === "npc"
  };
}

/** Number of targets the activity allows, if it is a plain number or a formula that resolves. */
/** dnd5e's Scaling in roll data: @scaling is the increase + 1, @scaling.increase the levels above base. */
function scalingData(increase) {
  const n = Math.max(0, Number(increase) || 0);
  return { increase: n, value: n + 1, toString() { return String(n + 1); } };
}

/**
 * Eldritch Blast makes one attack per beam, each at the same or another creature: 2 beams at level 5, 3 at 11, 4
 * at 17 (2024 PHB, Cantrip Upgrade). dnd5e keeps the target count at 1 and works out the cantrip's tier from the
 * caster's level as the item's scalingIncrease.
 */
function beams(activity) {
  const item = activity?.item;
  if (item?.type !== "spell" || Number(item.system?.level) !== 0) return 1;
  const id = item.system?.identifier || String(item.name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  if (id !== "eldritch-blast") return 1;
  return 1 + Math.max(0, Number(item.system?.scalingIncrease ?? item.scalingIncrease) || 0);
}

function affectCount(activity, scaling) {
  const raw = activity?.target?.affects?.count;
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  if (Number.isFinite(n)) return n * beams(activity);
  try {
    // dnd5e's roll data already carries the item's Scaling; a card's own scaling (levels above base) wins.
    const data = { ...(activity.getRollData?.() ?? {}) };
    if (scaling !== undefined && scaling !== null) data.scaling = scalingData(scaling);
    else data.scaling ??= scalingData(0);
    const v = new Roll(String(raw), data).evaluateSync({ strict: false }).total;
    return Number.isFinite(v) ? v : null;
  } catch (err) {
    return null;
  }
}

export function activityKind(activity, { scaling, countKnown = true } = {}) {
  if (!activity) return null;
  const parts = [...(activity.damage?.parts ?? []), ...(activity.healing ? [activity.healing] : [])];
  const damageTypes = parts.flatMap(p => [...(p?.types ?? [])]);
  return classify({
    type: activity.type,
    affects: activity.target?.affects?.type ?? "",
    count: countKnown ? affectCount(activity, scaling) : null,
    template: activity.target?.template?.type || "",
    damageTypes,
    effects: activity.effects?.length ?? 0
  });
}

/** The activity's range in feet (see rangeSpec). `mode` is the attack mode, when known. */
export function activityRange(activity, mode = null) {
  const item = activity?.item;
  const isAttack = activity?.type === "attack";
  let weapon = null;
  if (isAttack && item?.type === "weapon") {
    const types = activity.validAttackTypes ?? item.system.validAttackTypes ?? new Set();
    const thrown = !!item.system.properties?.has("thr");
    const rangedOnly = item.system.attackType === "ranged";
    weapon = { range: item.system.range, melee: !rangedOnly && (types.has("melee") || thrown), ranged: rangedOnly || thrown || types.has("ranged") };
  }
  return rangeSpec({
    area: !!activity?.target?.template?.type,
    range: activity?.range ?? {},
    weapon,
    attack: isAttack ? (activity.attack?.type?.value || "melee") : null,
    mode
  });
}

/**
 * True when this roll is a ranged attack: a ranged spell or feature attack, a ranged-only weapon, or a weapon thrown
 * or shot (the mode says so). A melee-and-thrown weapon whose mode is not known yet counts as melee.
 */
export function rangedAttack(activity, mode = null) {
  if (activity?.type !== "attack") return false;
  const item = activity.item;
  if (item?.type !== "weapon") return activity.attack?.type?.value === "ranged";
  if (mode) return mode.startsWith("thrown") || mode === "ranged";
  return item.system?.attackType === "ranged";
}

/** Visible creatures on the source's scene with their distance from it, for the close-combat check. */
export function creaturesNear(src) {
  const out = [];
  for (const t of src?.parent?.tokens ?? []) {
    if (t === src || t.id === src.id || t.hidden || !t.actor) continue;
    const hp = t.actor.system?.attributes?.hp?.value;
    out.push({ name: t.name, side: side(t.disposition ?? 0), hp: Number.isFinite(hp) ? hp : null, statuses: t.actor.statuses ?? new Set(), feet: rangeDistance(src, t) });
  }
  return out;
}

/**
 * Feet from one token's edge to another's, measured by the scene's grid (its diagonal rule and elevation count).
 * Counts from a space next to one creature into the space of the other, so adjacent is 5 ft. null = cannot tell.
 */
export function rangeDistance(a, b) {
  const scene = a?.parent;
  const grid = scene?.grid;
  if (!grid || !b || b.parent !== scene) return null;
  let distance;
  if (grid.isGridless) {
    // No spaces to count: the straight gap between the two token boxes.
    const perUnit = grid.distance / grid.size;
    const box = t => {
      const s = t._source ?? t;
      const w = (s.width ?? 1) * grid.size, h = (s.height ?? 1) * grid.size;
      const z = s.elevation ?? 0;
      return [[s.x, s.x + w], [s.y, s.y + h], [z, z + (s.depth ?? s.width ?? 1) * grid.distance]];
    };
    const [ax, ay, az] = box(a), [bx, by, bz] = box(b);
    const gap = (p, q) => Math.max(0, q[0] - p[1], p[0] - q[1]);
    distance = Math.hypot(gap(ax, bx) * perUnit, gap(ay, by) * perUnit, gap(az, bz));
  } else {
    // The saved position, not where an animating token is drawn.
    const from = a.getOccupiedGridSpaceOffsets?.(a._source) ?? [];
    const to = b.getOccupiedGridSpaceOffsets?.(b._source) ?? [];
    if (!from.length || !to.length) return null;
    distance = Infinity;
    for (const p of from) for (const q of to) distance = Math.min(distance, grid.measurePath([p, q]).distance);
  }
  return toFeet(distance, grid.units);
}

/** Descriptors in the shape dnd5e stores in message.system.targets. */
export function describe(tokens) {
  const out = new Map();
  for (const t of tokens ?? []) {
    const token = docOf(t);
    const actor = token?.actor;
    if (!actor) continue;
    const ac = actor.statuses?.has("coverTotal") ? null : actor.system?.attributes?.ac?.value;
    out.set(token.uuid, { actor: actor.uuid, ac: ac ?? null, img: token.texture?.src, name: token.name, token: token.uuid });
  }
  return [...out.values()];
}

/** Token document for a stored descriptor. */
export function resolveDescriptor(d) {
  const token = d?.token ? fromUuidSync(d.token, { strict: false }) : null;
  if (token) return { token, actor: token.actor };
  const actor = d?.actor ? fromUuidSync(d.actor, { strict: false }) : null;
  return { token: actor?.getActiveTokens?.(true, true)?.[0] ?? null, actor };
}

/**
 * Advantage and auto-crit modes the attacker gets against the target. Distance is rangeDistance (grid rule and
 * elevation); unknown counts as farther than 5 ft, so a guess never grants Advantage or a Critical Hit.
 */
export function modesAgainst(attackerToken, targetToken) {
  const statuses = targetToken?.actor?.statuses ?? new Set();
  return targetModes(statuses, rangeDistance(attackerToken, targetToken) ?? Infinity);
}

/** Who can see the card, worked out for any user (message.visible answers for this browser's user only). */
export function visibleTo(message, user) {
  if (user?.isGM) return true;
  if (message.author?.id === user?.id) return !message.blind;
  if (message.blind) return false;
  const whisper = message.whisper ?? [];
  return !whisper.length || whisper.includes(user?.id);
}

/**
 * dnd5e's own Advantage and Disadvantage for this attack from the attacker's effects (for example Reckless), worked
 * out as dnd5e does when it builds the roll (activity/attack.mjs rollAttack). Both false when dnd5e cannot tell.
 */
export function effectModes(message) {
  const field = globalThis.dnd5e?.dataModels?.shared?.D20RollModificationField;
  const activity = message?.getAssociatedActivity?.();
  const actor = activity?.actor ?? message?.getAssociatedActor?.();
  if (!field?.combineFields || !actor?.system || typeof activity?.getActionType !== "function") return { adv: false, dis: false };
  const ability = message.system?.ability ?? activity.ability;
  const attackMode = message.system?.mode;
  const rollData = activity.getRollData?.({ roll: { ability, attackMode } }) ?? {};
  const r = field.combineFields(actor.system, [`abilities.${ability}.attack.roll`, "rolls.attack", `rolls.attack.${activity.getActionType(attackMode)}`],
    { rules: { category: "attack", actor, item: activity.item, rollData } });
  return { adv: !!r?.advantage, dis: !!r?.disadvantage };
}

/** What the attacker of an attack card brings to every target: its conditions and its own effects. */
export function ownModes(message, attackerToken) {
  const actor = attackerToken?.actor ?? message?.getAssociatedActor?.();
  let effects = { adv: false, dis: false };
  try { effects = effectModes(message); } catch (err) { effects = { adv: false, dis: false }; }
  return attackerModes(actor?.statuses ?? new Set(), effects);
}

export const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);

/* usedtp Logger self-tests make actors and scenes in this folder. Their cards are not real play. */
export const SELF_TEST_FOLDER = "usedtp self-test";

/** usedtp Logger's own sandbox check (TC-13); the folder name only when the logger is not loaded. */
export function inSandbox(doc) {
  const check = globalThis.UsedtpLogger?.selfTest?.isSandbox;
  return typeof check === "function" ? !!check(doc) : doc?.folder?.name === SELF_TEST_FOLDER;
}
/** Set by Table Check's own self-test, which needs its checks to run on test cards. */
export const ownTest = { on: false };

/* Made by a usedtp Test Bench scenario for Table Check: the checks must treat it as real. */
const onBench = doc => doc?.flags?.["usedtp-testbench"]?.module === "table-check";

export function isSelfTestActor(actor) {
  if (ownTest.on || !actor) return false;
  const base = actor.isToken ? game.actors?.get(actor.token?.actorId) : actor;
  if (onBench(base ?? actor)) return false;
  return inSandbox(base ?? actor);
}

export function isSelfTest(message) {
  if (ownTest.on || !message) return false;
  const scene = message.speaker?.scene ? game.scenes?.get(message.speaker.scene) : null;
  if (onBench(scene)) return false;
  if (scene && inSandbox(scene)) return true;
  let actor = null;
  try { actor = message.getAssociatedActor?.() ?? null; } catch (err) { actor = null; }
  actor ??= message.speaker?.actor ? game.actors?.get(message.speaker.actor) : null;
  return isSelfTestActor(actor);
}

/* Cover (list item 19): square, hex and gridless scenes, from the tokens' saved positions, heights and the scene's walls. */
const COVER_STATUSES = ["coverHalf", "coverThreeQuarters", "coverTotal"];

function squaresOf(doc, s) {
  const src = doc._source ?? doc;
  const w = Math.max(1, Math.round(src.width ?? 1));
  const h = Math.max(1, Math.round(src.height ?? 1));
  // A Tiny creature fills less than a square: use its own size.
  if ((src.width ?? 1) < 1) return [{ x: src.x, y: src.y, s: s * (src.width ?? 1) }];
  const out = [];
  for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) out.push({ x: src.x + i * s, y: src.y + j * s, s });
  return out;
}

/** A wall that is a physical obstacle: blocks movement or sight, and is not an open door. */
export function obstacle(wall) {
  const NONE = CONST?.WALL_MOVEMENT_TYPES?.NONE ?? 0;
  const SNONE = CONST?.WALL_SENSE_TYPES?.NONE ?? 0;
  const OPEN = CONST?.WALL_DOOR_STATES?.OPEN ?? 1;
  if (wall.door && wall.ds === OPEN) return false;
  return wall.move !== NONE || wall.sight !== SNONE;
}

/** The grid's kind: "square", "hex" or "gridless". */
function gridKind(grid) {
  const T = CONST?.GRID_TYPES ?? { GRIDLESS: 0, SQUARE: 1 };
  if (grid.isGridless ?? grid.type === T.GRIDLESS) return "gridless";
  if (grid.isHexagonal ?? (grid.type ?? T.SQUARE) > T.SQUARE) return "hex";
  return "square";
}

/** A token's spaces for the cover lines, or null when the grid cannot say. */
function spacesOf(doc, grid, kind) {
  const src = doc._source ?? doc;
  const s = grid.size;
  if (kind === "square") return squaresOf(doc, s);
  if (kind === "gridless") return [{ x: src.x, y: src.y, w: (src.width ?? 1) * s, h: (src.height ?? 1) * s }];
  if (typeof doc.getOccupiedGridSpaceOffsets !== "function" || typeof grid.getVertices !== "function") return null;
  const spaces = doc.getOccupiedGridSpaceOffsets(src).map(o => ({ corners: grid.getVertices({ i: o.i, j: o.j }) })).filter(sp => sp.corners?.length >= 3);
  return spaces.length ? spaces : null;
}

/** A token's height range in the scene's units: from its elevation up by its depth (or width) in grid spaces. */
function heightOf(doc, grid) {
  const src = doc._source ?? doc;
  const bottom = Number(src.elevation) || 0;
  return [bottom, bottom + (src.depth ?? src.width ?? 1) * (grid.distance ?? 5)];
}

/** The heights a wall stands at, from the scene levels it is part of; null when it has no limit. */
function wallSpans(wall, scene) {
  const ids = [...(wall.levels ?? [])];
  if (!ids.length) return null;
  const spans = ids.map(id => scene.levels?.get?.(id)?.elevation).filter(Boolean)
    .map(e => [Number.isFinite(e.bottom) ? e.bottom : -Infinity, Number.isFinite(e.top) ? e.top : Infinity]);
  if (!spans.length || spans.some(([lo, hi]) => lo === -Infinity && hi === Infinity)) return null;
  return spans;
}

/**
 * Cover the target has against the attacker: "none", "half", "threeQuarters" or "total". null when it cannot be
 * worked out (no grid, a hex grid whose spaces cannot be read, tokens on different scenes) or the GM set a cover
 * status on the target. Square, hex and gridless scenes; elevations and wall heights (scene levels) count.
 */
export function coverFor(attackerToken, targetToken) {
  const a = docOf(attackerToken);
  const t = docOf(targetToken);
  const scene = t?.parent;
  if (!a || !t || !scene || a.parent !== scene) return null;
  const grid = scene.grid;
  if (!grid?.size) return null;
  if (COVER_STATUSES.some(c => t.actor?.statuses?.has(c))) return null;
  const kind = gridKind(grid);
  const from = spacesOf(a, grid, kind);
  const to = spacesOf(t, grid, kind);
  if (!from || !to) return null;
  const walls = [...(scene.walls ?? [])].filter(obstacle).map(w => ({ c: w.c, spans: wallSpans(w, scene) }));
  const creatures = [];
  for (const o of scene.tokens ?? []) {
    if (o === a || o === t || o.id === a.id || o.id === t.id || o.hidden) continue;
    const [bottom, top] = heightOf(o, grid);
    for (const sp of spacesOf(o, grid, kind === "square" ? "gridless" : kind) ?? []) creatures.push({ ...sp, bottom, top });
  }
  const mid = d => { const [lo, hi] = heightOf(d, grid); return (lo + hi) / 2; };
  return coverLevel(from, to, walls, creatures, { za: mid(a), zt: mid(t) });
}
