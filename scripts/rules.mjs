/*
 * Pure logic, no Foundry calls. Tested in Node.
 *
 * Sides come from token disposition: 1 Friendly, 0 Neutral, -1 Hostile, -2 Secret (treated as Hostile).
 * Advantage modes match dnd5e: 1 Advantage, 0 Normal, -1 Disadvantage.
 */

export const ADV = 1;
export const NORMAL = 0;
export const DIS = -1;

export function side(disposition) {
  if (disposition === 1) return "friendly";
  if (disposition === -1 || disposition === -2) return "hostile";
  return "neutral";
}

export const sameSide = (a, b) => a !== "neutral" && a === b;
export const opposite = (a, b) => a !== "neutral" && b !== "neutral" && a !== b;

const HEALING = new Set(["healing", "temphp"]);

/**
 * What an activity does to its targets.
 * @param {object} a  { type, affects, count, template, damageTypes: string[], effects: number }
 * @returns {{ harmful: boolean, beneficial: boolean, self: boolean, area: boolean, needsTarget: boolean, count: number|null }}
 */
export function classify(a) {
  const affects = a.affects ?? "";
  const self = affects === "self";
  const area = !!a.template;
  const types = a.damageTypes ?? [];
  const dealsDamage = types.some(t => !HEALING.has(t));
  const harmful = !self && (a.type === "attack" || a.type === "save" || (a.type === "damage" && dealsDamage) || affects === "enemy");
  const beneficial = !self && !harmful && (
    a.type === "heal" || affects === "ally" || affects === "willing"
    || (["utility", "damage"].includes(a.type) && (a.effects ?? 0) > 0 && ["creature", "any", ""].includes(affects))
  );
  const count = Number.isFinite(a.count) && a.count > 0 ? a.count : null;
  const needsTarget = !area && (harmful ? a.type === "attack" || affects !== "" : beneficial && affects !== "");
  return { harmful, beneficial, self, area, needsTarget, count, save: a.type === "save" };
}

/**
 * Warnings for one use of an activity.
 * @param {object} kind     Result of classify().
 * @param {object} source   { name, side, uuid }
 * @param {object[]} targets  { name, side, uuid, hp, npc }
 * @param {object} checks   Which checks are on: { friendlyFire, enemyBuffed, noTarget, tooMany, downTarget, outOfRange }
 * @returns {{ code: string, names: string[] }[]}
 */
export function analyze(kind, source, targets, checks = {}) {
  const on = key => checks[key] !== false;
  const out = [];
  const add = (code, list) => { if (list.length) out.push({ code, names: list.map(t => t.name) }); };
  // Range does not depend on whether the use is harmful: one warning per target that is too far.
  if (on("outOfRange")) {
    for (const t of targets) if (t.range && !(t.uuid && t.uuid === source.uuid)) add(t.range, [t]);
  }
  if (kind.self) return out;

  if (kind.harmful) {
    if (on("friendlyFire")) {
      add("selfTarget", targets.filter(t => t.uuid && t.uuid === source.uuid));
      add("friendlyFire", targets.filter(t => t.uuid !== source.uuid && sameSide(source.side, t.side)));
    }
    if (on("downTarget")) add("downTarget", targets.filter(t => t.npc && Number.isFinite(t.hp) && t.hp <= 0));
  }
  if (kind.beneficial && on("enemyBuffed")) add("enemyBuffed", targets.filter(t => opposite(source.side, t.side)));
  if (on("noTarget") && kind.needsTarget && !targets.length) out.push({ code: kind.harmful ? (kind.save ? "noTargetSave" : "noTargetAttack") : "noTargetBuff", names: [] });
  if (on("tooMany") && !kind.area && kind.count && targets.length > kind.count) out.push({ code: "tooMany", names: [], count: kind.count, have: targets.length });
  return out;
}

/* ---------------------------------------- */
/*  Range (2024 PHB)                         */
/* ---------------------------------------- */

const FEET = { ft: 1, mi: 5280, m: 10 / 3, km: 10000 / 3 };
export const toFeet = (value, units) => Number(value) * (FEET[units] ?? 1);

const positive = (value, units) => (Number(value) > 0 ? toFeet(value, units) : null);
const ranged = (value, long) => {
  const max = long ?? value;
  return max ? { max, normal: value && max > value ? value : null } : null;
};

/**
 * How far an activity reaches, in feet. null = nothing to check.
 * @param {object} a
 *   area: has a template (the range is to the point of origin, not to the creatures)
 *   range: the activity's range { value, long, reach, units, override }
 *   weapon: null, or { range: { value, long, reach, units }, melee, ranged }
 *   attack: null, or "melee" / "ranged"
 *   mode: attack mode of the roll, when known (oneHanded, twoHanded, offhand, thrown, thrown-offhand, ranged)
 * @returns {{ max: number, normal: number|null }|null}  Beyond max: out of range. Beyond normal: Disadvantage.
 */
export function rangeSpec({ area = false, range = {}, weapon = null, attack = null, mode = null } = {}) {
  if (area) return null;
  const units = range.units ?? "";
  if (weapon && attack) {
    const own = weapon.range ?? {};
    const data = range.override ? range : own;
    const u = data.units || own.units || "ft";
    const reach = (range.override ? positive(range.reach, u) ?? (weapon.ranged ? null : positive(range.value, u)) : null)
      ?? positive(own.reach, own.units) ?? 5;
    const far = ranged(positive(data.value, u), positive(data.long, u));
    const asRanged = !!mode && (mode.startsWith("thrown") || mode === "ranged");
    if (!weapon.ranged) return { max: reach, normal: null };
    if (asRanged || !weapon.melee) return far;
    if (mode || !far) return { max: reach, normal: null };
    // Mode not chosen yet: within reach is a melee swing, beyond it a throw.
    return { max: Math.max(reach, far.max), normal: far.normal ? Math.max(reach, far.normal) : null };
  }
  if (units === "self") return null;
  if (units === "touch") return { max: 5, normal: null };
  if (!(units in FEET)) return null;
  const far = ranged(positive(range.value, units), positive(range.long, units));
  if (attack === "melee") {
    const reach = positive(range.reach, units) ?? far?.max;
    return reach ? { max: reach, normal: null } : null;
  }
  return far;
}

/* Conditions that include Incapacitated (2024 PHB), and dead: such a creature imposes no close-combat Disadvantage. */
export const INCAPACITATED = ["incapacitated", "paralyzed", "petrified", "stunned", "unconscious", "dead"];

/**
 * Ranged Attacks in Close Combat (2024 PHB): Disadvantage when an enemy within 5 ft is not Incapacitated.
 * @param {string} sourceSide
 * @param {Array<{name, side, hp, statuses, feet}>} others  creatures on the scene, not the attacker
 * @returns {string[]}  names of the enemies that impose it
 */
export function closeCombat(sourceSide, others) {
  return others.filter(o => opposite(sourceSide, o.side)
    && !(Number.isFinite(o.hp) && o.hp <= 0)
    && !INCAPACITATED.some(s => o.statuses?.has?.(s))
    && Number.isFinite(o.feet) && o.feet <= 5.01).map(o => o.name);
}

/** Warning code for a target `feet` away, or null. */
export function rangeCode(spec, feet) {
  if (!spec || !Number.isFinite(feet)) return null;
  if (feet > spec.max + 0.01) return "outOfRange";
  if (spec.normal && feet > spec.normal + 0.01) return "longRange";
  return null;
}

/** A stable key for a set of target uuids. */
export const targetKey = uuids => [...uuids].sort().join("|");

/** Which uuids left and which are new. */
export function diffTargets(oldUuids, newUuids) {
  const o = new Set(oldUuids);
  const n = new Set(newUuids);
  return { removed: [...o].filter(u => !n.has(u)), added: [...n].filter(u => !o.has(u)), kept: [...n].filter(u => o.has(u)) };
}

/* ---------------------------------------- */
/*  Advantage from the target (2024 PHB)    */
/* ---------------------------------------- */

const ADV_STATUSES = ["blinded", "paralyzed", "petrified", "restrained", "stunned", "unconscious"];
const AUTO_CRIT = ["paralyzed", "unconscious"];

/**
 * Advantage and Disadvantage an attack gets from the target's conditions alone.
 * @param {Set<string>|string[]} statuses  Target status ids.
 * @param {number} distance  Feet between the creatures.
 * @returns {{ adv: string[], dis: string[], autoCrit: string[] }}  Each list names the conditions behind it.
 */
export function targetModes(statuses, distance) {
  const s = new Set(statuses ?? []);
  const adv = ADV_STATUSES.filter(x => s.has(x));
  const dis = [];
  if (s.has("prone")) (distance <= 5 ? adv : dis).push("prone");
  if (s.has("invisible")) dis.push("invisible");
  if (s.has("dodging")) dis.push("dodging");
  const autoCrit = distance <= 5 ? AUTO_CRIT.filter(x => s.has(x)) : [];
  return { adv, dis, autoCrit };
}

/*
 * The attacker's own conditions (2024 PHB): Blinded, Frightened (source in line of sight: not checked), Poisoned,
 * Prone and Restrained give Disadvantage on its attack rolls; Invisible gives Advantage.
 */
const ATTACKER_DIS = ["blinded", "frightened", "poisoned", "prone", "restrained"];

/**
 * Advantage and Disadvantage the attacker brings to every target: its conditions and, from dnd5e, its own effects.
 * @param {Set<string>|string[]} statuses  Attacker status ids.
 * @param {{ adv?: boolean, dis?: boolean }} effects  dnd5e's attack roll modes from the attacker's effects.
 * @returns {{ adv: string[], dis: string[], autoCrit: string[] }}  Names are prefixed "attacker ".
 */
export function attackerModes(statuses, effects = {}) {
  const s = new Set(statuses ?? []);
  const adv = s.has("invisible") ? ["invisible"] : [];
  const dis = ATTACKER_DIS.filter(x => s.has(x));
  if (effects.adv) adv.push("effect");
  if (effects.dis) dis.push("effect");
  const tag = x => `attacker ${x}`;
  return { adv: adv.map(tag), dis: dis.map(tag), autoCrit: [] };
}

/** One set of modes from the attacker's and the target's. */
export const combineModes = (a, t) => ({ adv: [...(a?.adv ?? []), ...(t?.adv ?? [])], dis: [...(a?.dis ?? []), ...(t?.dis ?? [])], autoCrit: [...(t?.autoCrit ?? [])] });

export const modeOf = ({ adv, dis }) => (adv && !dis ? ADV : dis && !adv ? DIS : NORMAL);
const has = m => ({ adv: m.adv.length > 0, dis: m.dis.length > 0 });

/**
 * The advantage mode the attack should have against the new target.
 * Assumes the rolled mode came from the old target when it matches; otherwise the rolled mode is treated as
 * coming from other sources and is combined with the new target.
 * @param {number} rolled  Mode the attack was rolled with.
 * @param {object} oldM    targetModes() for the old target.
 * @param {object} newM    targetModes() for the new target.
 * @returns {{ mode: number, sure: boolean }}  sure=false means the module cannot tell; flag only.
 */
export function newMode(rolled, oldM, newM) {
  const o = has(oldM);
  const n = has(newM);
  const oldMode = modeOf(o);
  if (o.adv === n.adv && o.dis === n.dis) return { mode: rolled, sure: true };
  if (!o.adv && !o.dis) return { mode: modeOf({ adv: rolled === ADV || n.adv, dis: rolled === DIS || n.dis }), sure: true };
  if (rolled === oldMode) {
    // The rolled mode is what the old target alone gives. If it was Normal because Advantage and
    // Disadvantage cancelled out, other sources cannot be ruled out, but the old target explains it.
    return { mode: modeOf(n), sure: true };
  }
  return { mode: rolled, sure: false };
}

/**
 * New d20 results. The first d20 rolled always stays.
 * @param {number[]} results  d20 values in roll order (1 or 2).
 * @param {number} mode       New mode.
 * @param {number|null} extra A freshly rolled d20, used only when one more die is needed.
 * @returns {{ results: {result:number, active:boolean, discarded?:boolean}[], needsExtra: boolean }}
 */
export function adjustD20(results, mode, extra = null) {
  const first = results[0];
  if (mode === NORMAL) {
    return { needsExtra: false, results: results.map((r, i) => (i === 0 ? { result: r, active: true } : { result: r, active: false, discarded: true })) };
  }
  let pair = results.slice(0, 2);
  if (pair.length < 2) {
    if (!Number.isFinite(extra)) return { needsExtra: true, results: [] };
    pair = [first, extra];
  }
  const keep = mode === ADV ? Math.max(...pair) : Math.min(...pair);
  const keepIndex = pair[0] === keep ? 0 : 1;
  return { needsExtra: false, results: pair.map((r, i) => (i === keepIndex ? { result: r, active: true } : { result: r, active: false, discarded: true })) };
}

/* ---------------------------------------- */
/*  Disposition check                        */
/* ---------------------------------------- */

/**
 * Suggested disposition for a token, or null if it looks right.
 * Player-owned tokens should be Friendly. Neutral tokens in a combat are asked about (Hostile suggested).
 */
export function suggestDisposition({ disposition, playerOwned, inCombat }) {
  if (playerOwned && disposition !== 1) return { to: 1, reason: "playerOwned" };
  if (!playerOwned && inCombat && disposition === 0) return { to: -1, reason: "neutralInCombat" };
  return null;
}

/**
 * Undo one ledger entry: the HP values to write so the change is reversed against the current values.
 * current.max is the hit point maximum without tempmax (dnd5e hp.max). HP never ends above max + tempmax
 * (2024 PHB: current HP can't exceed the Hit Point Maximum), e.g. damage undone after the creature was healed.
 */
export function undoHp(current, entry) {
  const back = k => (entry.before[k] ?? 0) - (entry.after[k] ?? 0);
  const tempmax = (current.tempmax ?? 0) + back("tempmax");
  let value = Math.max(0, (current.value ?? 0) + back("value"));
  if (Number.isFinite(current.max)) value = Math.min(value, Math.max(0, current.max + tempmax));
  return { value, temp: Math.max(0, (current.temp ?? 0) + back("temp")), tempmax };
}

/* ---------------------------------------- */
/*  Reactions when hit (2024 PHB, SRD 5.2)   */
/* ---------------------------------------- */

/**
 * Hit or miss of an attack roll against an AC. A Critical Hit always hits, a natural 1 always misses.
 * null = cannot tell (no AC known, or no total).
 */
export function attackHits({ total, critical = false, fumble = false } = {}, ac) {
  if (critical) return true;
  if (fumble) return false;
  if (!Number.isFinite(total) || !Number.isFinite(ac)) return null;
  return total >= ac;
}

const PHYSICAL = ["bludgeoning", "piercing", "slashing"];

/**
 * Reactions a creature can take when an attack roll hits it, before damage (2024 PHB):
 *  shield            Shield spell: +5 AC, also against the triggering attack.
 *  defensive-duelist feat: holding a Finesse weapon, hit by a melee attack: + Proficiency Bonus to AC.
 *  uncanny-dodge     Rogue: halve the attack's damage (an attacker the creature can see; not checked).
 *  deflect-attacks   Monk: reduce the damage when it includes Bludgeoning, Piercing or Slashing; any damage type
 *                    with Deflect Energy (Monk 13), given as target.anyDamage.
 * An Incapacitated creature takes no Reactions.
 * @param {object} target  { statuses, ready: string[] (keys above whose item is ready), pb, finesse, anyDamage }
 * @param {object} attack  { total, critical, ac, melee, damageTypes: string[] (empty = unknown) }
 * @returns {{ key: string, ac?: number, miss?: boolean }[]}  miss: the AC bonus turns this hit into a miss.
 */
export function hitReactions(target, attack) {
  const statuses = new Set(target?.statuses ?? []);
  if (INCAPACITATED.some(s => statuses.has(s))) return [];
  const ready = new Set(target?.ready ?? []);
  const types = attack?.damageTypes ?? [];
  const missWith = bonus => !attack?.critical && Number.isFinite(attack?.total) && Number.isFinite(attack?.ac) && attack.total < attack.ac + bonus;
  const out = [];
  if (ready.has("shield")) out.push({ key: "shield", ac: 5, miss: missWith(5) });
  const pb = Number(target?.pb) || 0;
  if (ready.has("defensive-duelist") && attack?.melee && target?.finesse && pb > 0) out.push({ key: "defensive-duelist", ac: pb, miss: missWith(pb) });
  if (ready.has("uncanny-dodge")) out.push({ key: "uncanny-dodge" });
  if (ready.has("deflect-attacks") && (target?.anyDamage || !types.length || types.some(t => PHYSICAL.includes(t)))) out.push({ key: "deflect-attacks" });
  return out;
}

/** Damage multiplier for a save-based damage card, as dnd5e's damage tray does. null = save not rolled yet. */
export function saveMultiplier(onSave, outcome) {
  if (!onSave) return 1;
  if (!outcome) return null;
  if (outcome === "failure") return 1;
  return onSave === "half" ? 0.5 : onSave === "full" ? 1 : 0;
}

/*
 * Cover (list item 19). Degrees (SRD 5.2, Cover): Half +2 AC and Dexterity saves, Three-Quarters +5, Total: can't be
 * targeted directly; only the most protective degree counts. Grid reading, the DMG's corner method: from the attacker
 * corner that sees best, trace lines to the corners of one target space; 1 or 2 of 4 blocked is Half, 3 Three-Quarters,
 * all Total. A hex space has 6 corners: all 6 is Total, 5 (three quarters or more) Three-Quarters, 1 to 4 Half. On a
 * gridless scene a creature's space is its token's box. A creature in the way gives Half at most. Corners are moved a
 * little inside their space so a line along a wall or grid line does not count as crossing it.
 *
 * Height: each line runs from the middle of the attacker's height to the middle of the target's. A creature blocks a
 * line only where the line passes within its height; a wall with a height (its scene levels) the same.
 */
const INSET = 0.02;
const SHRINK = 0.2;

/** A space's corners in order around it: { corners: [[x, y], ...] }, a square { x, y, s } or a box { x, y, w, h }. */
function outline(space) {
  if (space.corners) return space.corners.map(p => (Array.isArray(p) ? p : [p.x, p.y]));
  const w = space.w ?? space.s, h = space.h ?? space.s;
  const { x, y } = space;
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

/** The outline moved toward its middle by a share of its size. */
function shrink(points, by) {
  const cx = points.reduce((a, p) => a + p[0], 0) / points.length;
  const cy = points.reduce((a, p) => a + p[1], 0) / points.length;
  return points.map(([x, y]) => [x + (cx - x) * by, y + (cy - y) * by]);
}

const orient = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));

/** True when segment pq crosses segment ab (touching an end does not count). */
export function crosses(p, q, a, b) {
  return orient(p, q, a) * orient(p, q, b) < 0 && orient(a, b, p) * orient(a, b, q) < 0;
}

/** How far along pq (0 to 1) it meets the line through ab. */
function along(p, q, a, b) {
  const rx = q[0] - p[0], ry = q[1] - p[1], sx = b[0] - a[0], sy = b[1] - a[1];
  const d = rx * sy - ry * sx;
  return d ? ((a[0] - p[0]) * sy - (a[1] - p[1]) * sx) / d : 0;
}

/** Obstacle edges: { a, b, bottom, top } with no height limit when bottom and top are missing. */
function wallEdges(walls) {
  return walls.map(w => {
    const c = Array.isArray(w) ? w : w.c;
    return { a: [c[0], c[1]], b: [c[2], c[3]], spans: Array.isArray(w) ? null : (w.spans ?? null) };
  });
}

function creatureEdges(creatures) {
  return creatures.flatMap(cr => {
    const pts = shrink(outline(cr), SHRINK);
    const spans = cr.bottom === undefined && cr.top === undefined ? null : [[cr.bottom ?? -Infinity, cr.top ?? Infinity]];
    return pts.map((p, i) => ({ a: p, b: pts[(i + 1) % pts.length], spans }));
  });
}

function blocks(from, to, edge, za, zt) {
  if (!crosses(from, to, edge.a, edge.b)) return false;
  if (!edge.spans) return true;
  const z = za + (zt - za) * along(from, to, edge.a, edge.b);
  return edge.spans.some(([lo, hi]) => z >= lo && z <= hi);
}

/** Fewest blocked lines from the best attacker corner to the best target space, as [blocked, corners]. */
function fewestBlocked(attacker, target, edges, za, zt) {
  let best = null;
  for (const sp of attacker) {
    for (const from of shrink(outline(sp), INSET * 2)) {
      for (const tsp of target) {
        const ends = shrink(outline(tsp), INSET * 2);
        const n = ends.filter(to => edges.some(e => blocks(from, to, e, za, zt))).length;
        if (!best || n / ends.length < best[0] / best[1]) best = [n, ends.length];
        if (!n) return best;
      }
    }
  }
  return best;
}

/**
 * @param {object[]} attacker  The attacker's spaces, in pixels: { corners }, a square { x, y, s } or a box { x, y, w, h }.
 * @param {object[]} target    The target's spaces.
 * @param {(number[]|{c:number[],spans?:number[][]})[]} walls  Walls that block, as [x0, y0, x1, y1] or with heights.
 * @param {object[]} creatures  Other creatures' spaces or boxes, with bottom and top when heights are known.
 * @param {{ za?: number, zt?: number }} heights  Height of the attacker's and the target's middle.
 * @returns {"none"|"half"|"threeQuarters"|"total"}
 */
export function coverLevel(attacker, target, walls = [], creatures = [], { za = 0, zt = 0 } = {}) {
  if (!attacker?.length || !target?.length) return "none";
  const w = wallEdges(walls);
  const [n, all] = fewestBlocked(attacker, target, w, za, zt);
  if (n >= all) return "total";
  if (n >= all * 0.75) return "threeQuarters";
  if (n > 0) return "half";
  if (creatures.length && fewestBlocked(attacker, target, [...w, ...creatureEdges(creatures)], za, zt)[0] > 0) return "half";
  return "none";
}
