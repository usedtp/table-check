import assert from "node:assert/strict";

// Minimal Foundry mocks.
const hooks = {};
const settings = { warnMode: "both", friendlyFire: true, enemyBuffed: true, noTarget: true, tooMany: true, downTarget: true, outOfRange: true };
const loggerCalls = [];
let dialogAnswer = "go";
let dialogs = 0;
globalThis.Hooks = { on: (name, fn) => { (hooks[name] ??= []).push(fn); } };
globalThis.game = {
  settings: { get: (m, k) => settings[k], register() {} },
  i18n: { localize: k => k, format: (k, d) => `${k} ${JSON.stringify(d)}` },
  user: { isGM: false, targets: new Set() },
  modules: { get: id => (id === "usedtp-logger" ? { api: { register: () => ({
    debug() {}, info() {}, warn() {}, unclear() {},
    error: (m, e, d) => loggerCalls.push([m, e, d]),
    async guard(label, fn) { try { return await fn(); } catch (err) { loggerCalls.push([label, err]); } },
    report: async () => "logged", openReport() {}
  }) } } : null) },
  users: []
};
globalThis.canvas = { tokens: { controlled: [] } };
globalThis.ui = { notifications: { warn() {}, info() {} } };
globalThis.fromUuidSync = () => null;
globalThis.foundry = { applications: { api: { DialogV2: { wait: async () => { dialogs++; return dialogAnswer; } } } }, utils: { getProperty: (o, p) => p.split(".").reduce((a, k) => a?.[k], o) } };

const { registerChecks, warningsFor, cardFlags, retargetedTargets } = await import("../scripts/check.mjs");
registerChecks();

const tok = (name, disposition, uuid, hp = 10, type = "character") => ({ name, disposition, uuid, actor: { type, system: { attributes: { hp: { value: hp } } } } });
const fighterTok = tok("Fighter", 1, "T.f");
const allyTok = tok("Ally", 1, "T.a");
const gobTok = tok("Goblin", -1, "T.g", 7, "npc");
const actor = { token: fighterTok, hasPlayerOwner: true };
let used = 0;
const activity = { uuid: "A.mace", type: "attack", actor, item: { name: "Mace", type: "weapon", system: {} }, target: { affects: { type: "creature", count: "1" } }, damage: { parts: [{ types: new Set(["bludgeoning"]) }] }, effects: [], use: async () => { used++; } };

let n = 0;
const ok = fn => { fn(); n++; };

ok(() => assert.equal(warningsFor(activity, actor, [allyTok]).map(w => w.code).join(), "friendlyFire"));
ok(() => assert.equal(warningsFor(activity, actor, [gobTok]).length, 0));

// Player prompt: stops the use, asks, then runs it again once confirmed.
const pre = hooks["dnd5e.preUseActivity"][0];
game.user.targets = new Set([{ document: allyTok }]);
const res = pre(activity, {}, { configure: false }, { create: true });
ok(() => assert.equal(res, false, "use stopped while the prompt is open"));
await new Promise(r => setTimeout(r, 10));
ok(() => assert.equal(dialogs, 1, "prompt shown"));
ok(() => assert.equal(used, 1, "use run again after Continue"));
ok(() => assert.equal(pre(activity, {}, {}, {}), undefined, "confirmed use passes"));

// Fix targets: nothing runs.
dialogAnswer = "fix";
const other = { ...activity, uuid: "A.other" };
pre(other, {}, {}, {});
await new Promise(r => setTimeout(r, 10));
ok(() => assert.equal(used, 1, "not run after Fix targets"));

// No prompt when targets are fine, or when prompts are off.
game.user.targets = new Set([{ document: gobTok }]);
ok(() => assert.equal(pre({ ...activity, uuid: "A.3" }, {}, {}, {}), undefined));
settings.warnMode = "gm";
game.user.targets = new Set([{ document: allyTok }]);
ok(() => assert.equal(pre({ ...activity, uuid: "A.4" }, {}, {}, {}), undefined, "GM-only mode: no prompt"));

// Card warnings: damage with the same targets as the attack is not flagged twice; different targets are.
globalThis.fromUuidSync = uuid => ({ "T.a": allyTok, "T.g": gobTok, "T.f": fighterTok })[uuid] ?? null;
const attackMsg = { system: { targets: [{ token: "T.a", name: "Ally" }] } };
const dmg = targets => ({ type: "damage", speaker: {}, getAssociatedActivity: () => activity, getAssociatedActor: () => actor, system: { targets, origin: { getAssociatedRolls: () => [attackMsg] } } });
ok(() => assert.equal(cardFlags(dmg([{ token: "T.a", name: "Ally" }])), null));
ok(() => assert.equal(cardFlags(dmg([{ token: "T.g", name: "Goblin" }])).warnings[0].code, "damageDiffers"));

// Upcast: the card uses the scaled activity's count.
const bless = { uuid: "A.bless", type: "utility", actor, item: { name: "Bless", type: "spell", system: { level: 1 } }, target: { affects: { type: "creature", count: 3 } }, effects: [{}] };
const blessUp = { ...bless, target: { affects: { type: "creature", count: 4 } } };
const four = [1, 2, 3, 4].map(i => ({ token: `T.a${i}`, name: `Ally ${i}` }));
globalThis.fromUuidSync = uuid => (uuid.startsWith("T.a") ? { ...allyTok, uuid } : null);
const usage = { type: "usage", speaker: {}, getAssociatedActivity: opts => (opts?.scaled ? blessUp : bless), getAssociatedActor: () => actor, system: { targets: four } };
ok(() => assert.equal(cardFlags(usage), null, "4 targets fine at level 2"));
ok(() => assert.equal(cardFlags({ ...usage, getAssociatedActivity: () => bless }).warnings[0].code, "tooMany", "4 targets too many at level 1"));

// A failure in the check reaches the logger.
const broken = { ...activity, uuid: "A.bad", get target() { throw new Error("boom"); } };
settings.warnMode = "both";
pre(broken, {}, {}, {});
ok(() => assert.ok(loggerCalls.some(([m]) => m === "target check failed"), "error logged"));

// After a retarget, later damage takes the card's targets, not the roller's map targets.
const goblinT = [{ token: "T.g", name: "Goblin" }];
const card = (type, flagged) => ({ id: type, type, system: { targets: goblinT }, getFlag: () => (flagged ? { at: 1 } : undefined) });
const rolled = (retargeted, targets = []) => {
  const attack = card("attack", retargeted);
  return { id: "new", type: "damage", system: { targets, origin: { getFlag: () => undefined, system: { targets: [] }, getAssociatedRolls: () => [attack] } } };
};
ok(() => assert.deepEqual(retargetedTargets(rolled(true)), goblinT));
ok(() => assert.equal(retargetedTargets(rolled(false)), null));
ok(() => assert.equal(retargetedTargets({ type: "attack", system: {} }), null));
const msg = rolled(true);
msg.updateSource = change => { msg.system.targets = change["system.targets"] ?? msg.system.targets; };
hooks.preCreateChatMessage[0](msg);
ok(() => assert.deepEqual(msg.system.targets, goblinT, "hook rewrites the targets"));

// Range, edge to edge on a square grid: a 5 ft grid where diagonals cost 1.
const scene = { grid: { size: 100, distance: 5, units: "ft", isGridless: false, measurePath: ([a, b]) => ({ distance: 5 * Math.max(Math.abs(a.i - b.i), Math.abs(a.j - b.j), Math.abs(a.k - b.k)) }) } };
const placed = (name, uuid, col, size = 1) => ({ ...tok(name, -1, uuid), parent: scene, _source: { col, size },
  getOccupiedGridSpaceOffsets: s => Array.from({ length: s.size * s.size }, (_, n) => ({ i: Math.floor(n / s.size), j: s.col + (n % s.size), k: 0 })) });
const archer = { ...placed("Archer", "T.me", 0, 2), disposition: 1 };
const shooter = { token: archer, hasPlayerOwner: true };
const longbow = { uuid: "A.bow", type: "attack", actor: shooter, attack: { type: { value: "ranged" } }, range: {}, target: { affects: { type: "creature" } },
  item: { name: "Longbow", type: "weapon", system: { attackType: "ranged", properties: new Set(), range: { value: 10, long: 20, reach: null, units: "ft" } } }, validAttackTypes: new Set(["ranged"]) };
// The 2x2 archer covers columns 0 and 1, so column 3 is 10 ft away, 4 is 15 ft, 6 is 25 ft.
const got = warningsFor(longbow, shooter, [placed("Near", "T.1", 3), placed("Far", "T.2", 4), placed("Gone", "T.3", 6)], { countKnown: false });
ok(() => assert.deepEqual(got.map(w => [w.code, w.names.join()]), [["longRange", "Far"], ["outOfRange", "Gone"]]));
settings.outOfRange = false;
ok(() => assert.equal(warningsFor(longbow, shooter, [placed("Gone", "T.3", 6)]).length, 0, "setting off"));
settings.outOfRange = true;
const failing = { ...placed("Bad", "T.4", 6), getOccupiedGridSpaceOffsets: () => { throw new Error("grid"); } };
ok(() => assert.equal(warningsFor(longbow, shooter, [failing]).length, 0));
ok(() => assert.ok(loggerCalls.some(([m]) => m === "range check failed"), "range error logged"));

// Foundry v14: a moving token's x and y follow the animation; distance uses where it ends up (_source).
const { feetBetween } = await import("../scripts/world.mjs");
const sc = { grid: { size: 100, distance: 5 } };
const still = { parent: sc, x: 0, y: 0, width: 1, height: 1 };
const sliding = { parent: sc, x: 300, y: 0, width: 1, height: 1, _source: { x: 100, y: 0, width: 1, height: 1 } };
ok(() => assert.equal(feetBetween(still, sliding), 5, "adjacent at the end of the move, not 15 ft partway"));
ok(() => assert.equal(feetBetween(still, { parent: sc, x: 300, y: 0, width: 1, height: 1 }), 15, "plain token without _source"));

console.log(`check: ${n} checks passed`);
