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
  modules: { get: () => null },
  users: []
};
globalThis.canvas = { tokens: { controlled: [] } };
// foundry.utils.deepClone: plain objects and arrays copied, anything else (activities, events) kept as is.
function deepClone(v) {
  if (Array.isArray(v)) return v.map(deepClone);
  if (v && typeof v === "object" && v.constructor === Object) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepClone(x)]));
  return v;
}
// usedtp Logger 1.9.0 adapter: scripts/diag.mjs asks UsedtpLogger.forModule for the logger.
const testLogger = {
  debug() {}, info() {}, warn() {}, unclear() {},
  error: (m, e, d) => loggerCalls.push([m, e, d]),
  async guard(label, fn) { try { return await fn(); } catch (err) { loggerCalls.push([label, err]); } },
  report: async () => "logged", openReport() {}, trace: () => []
};
globalThis.UsedtpLogger = { forModule: () => testLogger };
globalThis.ui = { notifications: { warn() {}, info() {} } };
globalThis.fromUuidSync = () => null;
globalThis.foundry = { applications: { api: { DialogV2: { wait: async () => { dialogs++; return dialogAnswer; } } } }, utils: { getProperty: (o, p) => p.split(".").reduce((a, k) => a?.[k], o), deepClone } };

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

// TC-12: Continue reruns the attack with the caller's configs; only what dnd5e builds again is dropped.
{
  let args = null;
  dialogAnswer = "go";
  game.user.targets = new Set([{ document: allyTok }]);
  const attackAct = { ...activity, uuid: "A.tc12", rollAttack: async (...a) => { args = a; } };
  const config = { subject: attackAct, hookNames: ["attack", "d20Test", ""], target: 12, rolls: [{ parts: ["1d4"], options: { advantage: true } }], event: new (class PointerEventLike { type = "click"; })() };
  const dialog = { configure: false, applicationClass: class {}, options: { position: {} } };
  const message = { rollMode: "blindroll", data: { flavor: "x", system: { origin: "O.1", targets: [{ token: "T.a" }] } } };
  const preAttack = hooks["dnd5e.preRollAttackV2"][0];
  ok(() => assert.equal(preAttack(config, dialog, message), false, "attack stopped while the prompt is open"));
  await new Promise(r => setTimeout(r, 10));
  const [c, d, m] = args;
  ok(() => assert.deepEqual(c.rolls, [{ parts: ["1d4"], options: { advantage: true } }], "situational part and advantage kept"));
  ok(() => assert.equal(c.event, config.event, "event kept"));
  ok(() => assert.ok(!("hookNames" in c) && !("subject" in c) && !("target" in c), "hook names, subject and target AC rebuilt"));
  ok(() => assert.deepEqual(d, { configure: false }, "dialog keeps configure"));
  ok(() => assert.equal(m.rollMode, "blindroll", "roll mode kept"));
  ok(() => assert.deepEqual(m.data, { flavor: "x", system: { origin: "O.1" } }, "targets dropped, origin kept"));
  ok(() => assert.notEqual(c.rolls, config.rolls, "a copy, not the hook's object"));

  let useArgs = null;
  const useAct = { ...activity, uuid: "A.tc12use", use: async (...a) => { useArgs = a; } };
  pre(useAct, { consume: false, spell: { slot: "spell2" } }, { configure: false, applicationClass: class {} }, { create: false, rollMode: "gmroll", hasConsumption: true, data: { system: { targets: [] } } });
  await new Promise(r => setTimeout(r, 10));
  ok(() => assert.deepEqual(useArgs, [{ consume: false, spell: { slot: "spell2" } }, { configure: false }, { create: false, rollMode: "gmroll", data: { system: {} } }], "use keeps slot, roll mode and create"));
}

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

// TC-17: Ranged Attacks in Close Combat. A visible enemy within 5 ft that is not Incapacitated gives a note.
{
  const near = (name, col, { disposition = -1, statuses = [], hp = 7, hidden = false } = {}) => {
    const t = placed(name, `T.${name}`, col);
    return { ...t, id: name, disposition, hidden, actor: { ...t.actor, statuses: new Set(statuses), system: { attributes: { hp: { value: hp } } } } };
  };
  const target = placed("Far", "T.2", 4);
  scene.tokens = [archer, near("Orc", 2)];
  ok(() => assert.deepEqual(warningsFor(longbow, shooter, [target], { countKnown: false }).map(w => [w.code, w.names.join()]), [["longRange", "Far"], ["closeCombat", "Orc"]]));
  for (const [why, other] of [["ally", near("Pal", 2, { disposition: 1 })], ["stunned", near("Orc", 2, { statuses: ["stunned"] })],
    ["unconscious", near("Orc", 2, { statuses: ["unconscious"] })], ["0 HP", near("Orc", 2, { hp: 0 })], ["hidden", near("Orc", 2, { hidden: true })], ["10 ft", near("Orc", 3)]]) {
    scene.tokens = [archer, other];
    ok(() => assert.ok(!warningsFor(longbow, shooter, [target], { countKnown: false }).some(w => w.code === "closeCombat"), `no note: ${why}`));
  }
  scene.tokens = [archer, near("Orc", 2)];
  const javelin = { ...longbow, uuid: "A.jav", item: { name: "Javelin", type: "weapon", system: { attackType: "melee", properties: new Set(["thr"]), range: { value: 30, long: 120, units: "ft" } } }, validAttackTypes: new Set(["melee"]) };
  ok(() => assert.ok(!warningsFor(javelin, shooter, [target], { countKnown: false }).some(w => w.code === "closeCombat"), "thrown weapon, mode not chosen: melee"));
  ok(() => assert.ok(warningsFor(javelin, shooter, [target], { countKnown: false, attackMode: "thrown" }).some(w => w.code === "closeCombat"), "thrown: note"));
  settings.outOfRange = false;
  ok(() => assert.ok(!warningsFor(longbow, shooter, [target]).some(w => w.code === "closeCombat"), "range check off: no note"));
  settings.outOfRange = true;
  delete scene.tokens;
}

// TC-5: one distance for range, Prone and auto-crit: rangeDistance (grid rule, elevation, saved position).
{
  const { modesAgainst, rangeDistance } = await import("../scripts/world.mjs");
  // 3D grid: k is elevation in squares, as Foundry v14 counts it.
  const at = (col, k = 0, statuses = []) => ({ parent: scene, _source: { col, size: 1, k }, actor: { statuses: new Set(statuses) },
    getOccupiedGridSpaceOffsets: s => [{ i: 0, j: s.col, k: s.k }] });
  const me = at(0);
  ok(() => assert.deepEqual(modesAgainst(me, at(1, 0, ["prone"])).adv, ["prone"], "adjacent prone: Advantage"));
  ok(() => assert.deepEqual(modesAgainst(me, at(1, 6, ["prone"])).dis, ["prone"], "prone 30 ft overhead: Disadvantage, not Advantage"));
  ok(() => assert.deepEqual(modesAgainst(me, at(1, 6, ["paralyzed"])).autoCrit, [], "no auto-crit 30 ft up"));
  ok(() => assert.deepEqual(modesAgainst(me, { ...at(1, 0, ["prone"]), parent: {} }).dis, ["prone"], "unknown distance never grants Advantage"));
  // Foundry v14: a moving token's x and y follow the animation; distance uses where it ends up (_source).
  const sliding = { ...at(1), x: 300, _source: { col: 1, size: 1, k: 0 } };
  ok(() => assert.equal(rangeDistance(me, sliding), 5, "adjacent at the end of the move"));
}

// B81: pickTokens wiring (fake dialog, fake scene). Starting targets: only T.b.
{
  const { pickTokens, roundFeet } = await import("../scripts/picker.mjs");
  const calls = [];
  const mk = (id, name, hp = 5) => ({ id, uuid: `T.${id}`, name, disposition: -1, hidden: false, actor: { system: { attributes: { hp: { value: hp } } } }, texture: { src: "" },
    object: { isVisible: true, setTarget: on => calls.push(["icon", id, on]), _onHoverIn: () => calls.push(["in", id]), _onHoverOut: () => calls.push(["out", id]) } });
  // Scene order a, b, c; name order puts Goblin first.
  const toks = [mk("a", "Skeleton"), mk("b", "Skeleton"), mk("c", "Goblin")];
  const scene = { tokens: Object.assign([...toks], { get: id => toks.find(t => t.id === id) }) };
  const realWait = globalThis.foundry.applications.api.DialogV2.wait;
  let html = "";
  const run = async (answer, live, ticks) => {
    calls.length = 0;
    globalThis.foundry.applications.api.DialogV2.wait = async opts => {
      html = opts.content;
      const handlers = {};
      const labels = toks.map(t => ({ dataset: { token: t.id }, addEventListener: (ev, fn) => { handlers[`${t.id}:${ev}`] = fn; }, querySelector: () => ({ addEventListener: (ev, fn) => { handlers[`${t.id}:box`] = fn; } }) }));
      opts.render?.({}, { element: { querySelectorAll: sel => (sel === "label.tchk-pick" ? labels : []) } });
      for (const [id, checked] of ticks) { handlers[`${id}:pointerenter`]?.(); handlers[`${id}:box`]?.({ target: { checked } }); handlers[`${id}:pointerleave`]?.(); }
      return answer;
    };
    const res = await pickTokens({ scene, ticked: new Set(["T.b"]), title: "t", intro: "i", okLabel: "ok", live, distanceOf: t => roundFeet(t.id === "a" ? 5 : t.id === "b" ? 30.4 : NaN) });
    globalThis.foundry.applications.api.DialogV2.wait = realWait;
    return res;
  };
  const rowText = id => (html.match(new RegExp(`data-token="${id}">[\\s\\S]*?</label>`)) ?? [""])[0];
  await run(null, true, [["a", true], ["b", false]]);
  ok(() => assert.ok(rowText("a").includes("Skeleton 1, 5 ft") && rowText("b").includes("Skeleton 2, 30 ft") && rowText("c").includes("Goblin") && !rowText("c").includes(" ft"), `labels per token: ${html}`));
  ok(() => assert.ok(html.indexOf('data-token="c"') < html.indexOf('data-token="a"'), "list is name sorted (Goblin first) while numbers follow scene order"));
  ok(() => assert.deepEqual(calls.filter(c => c[0] === "icon"), [["icon", "a", true], ["icon", "b", false], ["icon", "c", false], ["icon", "a", false], ["icon", "b", true]], `cancel: ticks, then restore in list order (c, a, b), back to the start set (only b): ${JSON.stringify(calls)}`));
  ok(() => assert.equal(calls.filter(c => c[0] === "out").length, 5, "cancel: hover cleared on every token (2 pointerleave + 3 close)"));
  const res = await run(["a"], true, [["a", true]]);
  ok(() => assert.deepEqual(calls.filter(c => c[0] === "icon"), [["icon", "a", true]], `OK keeps the ticked icon, no restore: ${JSON.stringify(calls)}`));
  ok(() => assert.deepEqual(res.map(t => t.id), ["a"]));
  ok(() => assert.deepEqual(calls.filter(c => c[0] === "out").map(c => c[1]).sort(), ["a", "a", "b", "c"], "OK: hover cleared on every token"));
  await run(null, false, [["a", true]]);
  ok(() => assert.deepEqual(calls, [], `live false: no icon or hover call: ${JSON.stringify(calls)}`));
}

// TC-15: the GM works card warnings out again; a player's browser could leave them out or claim they confirmed.
{
  globalThis.fromUuidSync = uuid => ({ "T.a": allyTok, "T.g": gobTok, "T.f": fighterTok })[uuid] ?? null;
  const gm = { id: "gm", isGM: true };
  const realUser = game.user, realUsers = game.users;
  game.user = gm;
  game.users = Object.assign([], { activeGM: gm });
  const notices = [];
  ui.notifications.warn = m => notices.push(m);
  const writes = [];
  const forged = (stored, confirmed) => ({ ...dmg([{ token: "T.g", name: "Goblin" }]), id: "c1", author: { isGM: false },
    getFlag: (m, k) => ({ warnings: stored, confirmed })[k], update: async u => { writes.push(u); } });
  hooks.createChatMessage[0](forged([], true));
  ok(() => assert.equal(writes.length, 1, "GM writes the warnings the player left out"));
  ok(() => assert.deepEqual(writes[0]["flags.table-check.warnings"].map(w => w.code), ["damageDiffers"]));
  ok(() => assert.equal(writes[0]["flags.table-check.confirmed"], true, "player's Continue is kept"));
  ok(() => assert.equal(notices.length, 1, "GM notice uses the GM's warnings"));
  writes.length = 0;
  hooks.createChatMessage[0](forged([{ code: "damageDiffers", names: ["Goblin"] }], false));
  ok(() => assert.equal(writes.length, 0, "no write when they match"));
  const clean = { ...dmg([{ token: "T.a", name: "Ally" }]), id: "c2", author: { isGM: false }, getFlag: (m, k) => ({ warnings: [{ code: "friendlyFire", names: ["X"] }], confirmed: true })[k], update: async u => { writes.push(u); } };
  hooks.createChatMessage[0](clean);
  ok(() => assert.deepEqual(writes[0], { "flags.table-check.warnings": [], "flags.table-check.confirmed": false }, "made-up warnings are cleared"));
  game.users = Object.assign([], { activeGM: { id: "other" } });
  writes.length = 0;
  hooks.createChatMessage[0](forged([], true));
  ok(() => assert.equal(writes.length, 0, "only the active GM writes"));
  game.user = realUser;
  game.users = realUsers;
}

console.log(`check: ${n} checks passed`);
