import { classify, side, gapFeet, targetModes, rangeSpec, toFeet } from "./rules.mjs";

/* Reads Foundry and dnd5e data into the plain shapes rules.mjs works on. */

export const L = (key, data) => (data ? game.i18n.format(`TCHK.${key}`, data) : game.i18n.localize(`TCHK.${key}`));
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));

export const docOf = t => t?.document ?? t ?? null;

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
function affectCount(activity, scaling) {
  const raw = activity?.target?.affects?.count;
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  if (Number.isFinite(n)) return n;
  try {
    const data = { ...(activity.getRollData?.() ?? {}), scaling: scaling ?? activity.item?.system?.level ?? 0 };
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

export function feetBetween(a, b) {
  if (!a || !b || a.parent !== b.parent) return Infinity;
  const size = a.parent?.grid?.size ?? canvas?.grid?.size ?? 100;
  const dist = a.parent?.grid?.distance ?? canvas?.grid?.distance ?? 5;
  // The saved position: on Foundry v14 x and y follow the move animation for a moment.
  const box = t => { const s = t._source ?? t; return { x: s.x / size, y: s.y / size, w: s.width ?? 1, h: s.height ?? 1 }; };
  return gapFeet(box(a), box(b), dist);
}

export function modesAgainst(attackerToken, targetToken) {
  const statuses = targetToken?.actor?.statuses ?? new Set();
  return targetModes(statuses, feetBetween(attackerToken, targetToken));
}

export const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);

/* usedtp Logger self-tests make actors and scenes in this folder. Their cards are not real play. */
export const SELF_TEST_FOLDER = "usedtp self-test";
/** Set by Table Check's own self-test, which needs its checks to run on test cards. */
export const ownTest = { on: false };

/* Made by a usedtp Test Bench scenario for Table Check: the checks must treat it as real. */
const onBench = doc => doc?.flags?.["usedtp-testbench"]?.module === "table-check";

export function isSelfTestActor(actor) {
  if (ownTest.on || !actor) return false;
  const base = actor.isToken ? game.actors?.get(actor.token?.actorId) : actor;
  if (onBench(base ?? actor)) return false;
  return (base ?? actor)?.folder?.name === SELF_TEST_FOLDER;
}

export function isSelfTest(message) {
  if (ownTest.on || !message) return false;
  const scene = message.speaker?.scene ? game.scenes?.get(message.speaker.scene) : null;
  if (onBench(scene)) return false;
  if (scene?.folder?.name === SELF_TEST_FOLDER) return true;
  let actor = null;
  try { actor = message.getAssociatedActor?.() ?? null; } catch (err) { actor = null; }
  actor ??= message.speaker?.actor ? game.actors?.get(message.speaker.actor) : null;
  return isSelfTestActor(actor);
}
