// Target warnings (check.mjs): the player prompt before a roll, warnings stored on cards, the GM's own recount,
// range and close combat, and the Fix targets list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { registerChecks, warningsFor, cardFlags, retargetedTargets } = await import("../scripts/check.mjs");
const { modesAgainst, rangeDistance } = await import("../scripts/world.mjs");
const { pickTokens, roundFeet } = await import("../scripts/picker.mjs");

let uses = 0;
const fresh = () => `Actor.x.Item.i.Activity.a${uses++}`; // the prompt remembers a Continue per activity

/** A world with the checks registered as a player: a fighter with a mace, an ally and a goblin. */
function world() {
  const env = setup();
  registerChecks();
  env.setUser("p1");
  const fighter = env.actor({ name: "Fighter", owners: ["p1"] });
  const ally = env.actor({ name: "Ally", owners: ["p2"] });
  const goblin = env.actor({ name: "Goblin", type: "npc", hp: { value: 7, max: 7 } });
  const w = {
    env, fighter,
    fighterTok: env.token(fighter, { disposition: 1 }),
    allyTok: env.token(ally, { disposition: 1 }),
    gobTok: env.token(goblin, { disposition: -1 }),
    used: [],
    target: (...tokens) => { game.user.targets = new Set(tokens.map(t => ({ document: t }))); }
  };
  w.mace = {
    uuid: fresh(), type: "attack", actor: fighter, item: { name: "Mace", type: "weapon", system: {} },
    target: { affects: { type: "creature", count: "1" } }, damage: { parts: [{ types: new Set(["bludgeoning"]) }] }, effects: [],
    use: async (...a) => { w.used.push(a); }
  };
  return w;
}

const codes = list => list.map(x => x.code).join();

test("an attack on an ally warns; on a goblin it does not", () => {
  const w = world();
  assert.equal(codes(warningsFor(w.mace, w.fighter, [w.allyTok])), "friendlyFire");
  assert.equal(warningsFor(w.mace, w.fighter, [w.gobTok]).length, 0);
});

test("the player prompt stops the use, and Continue runs it again once", async () => {
  const w = world();
  w.target(w.allyTok);
  w.env.dialogAnswers.push("go");
  assert.equal(Hooks.call("dnd5e.preUseActivity", w.mace, {}, { configure: false }, { create: true }), false, "use stopped while the prompt is open");
  await w.env.settle();
  assert.equal(w.env.dialogs.length, 1, "prompt shown");
  assert.equal(w.used.length, 1, "use run again after Continue");
  assert.equal(Hooks.call("dnd5e.preUseActivity", w.mace, {}, {}, {}), true, "the confirmed use passes");
});

test("Fix targets with no new pick runs nothing", async () => {
  const w = world();
  w.target(w.allyTok);
  w.env.dialogAnswers.push("fix", null);
  assert.equal(Hooks.call("dnd5e.preUseActivity", w.mace, {}, {}, {}), false);
  await w.env.settle();
  assert.equal(w.used.length, 0);
});

test("no prompt when the targets are fine, or when only the GM is warned", () => {
  const w = world();
  w.target(w.gobTok);
  assert.equal(Hooks.call("dnd5e.preUseActivity", w.mace, {}, {}, {}), true);
  w.env.store.set("table-check.warnMode", "gm");
  w.target(w.allyTok);
  assert.equal(Hooks.call("dnd5e.preUseActivity", { ...w.mace, uuid: fresh() }, {}, {}, {}), true);
  assert.equal(w.env.dialogs.length, 0);
});

test("a failure in the check reaches the logger and lets the use run", () => {
  const w = world();
  w.target(w.allyTok);
  const broken = { ...w.mace, uuid: fresh(), get target() { throw new Error("boom"); } };
  assert.equal(Hooks.call("dnd5e.preUseActivity", broken, {}, {}, {}), true);
  assert.ok(w.env.logged.some(l => l.level === "error" && l.msg === "target check failed"));
});

/** A damage card from the mace on these targets, after an attack card on the ally. */
const damageCard = (w, targets) => {
  const attack = w.env.card({ type: "attack", activity: w.mace, caster: w.fighter, targets: [w.allyTok] });
  const card = w.env.card({ type: "damage", activity: w.mace, caster: w.fighter, targets });
  card.system.origin = { getAssociatedRolls: () => [attack] };
  return card;
};

test("damage on the attack's targets is not flagged twice; damage on other targets is", () => {
  const w = world();
  assert.equal(cardFlags(damageCard(w, [w.allyTok])), null);
  assert.equal(cardFlags(damageCard(w, [w.gobTok])).warnings[0].code, "damageDiffers");
});

test("an upcast card counts the scaled activity's targets", () => {
  const w = world();
  const bless = { uuid: fresh(), type: "utility", actor: w.fighter, item: { name: "Bless", type: "spell", system: { level: 1 } }, target: { affects: { type: "creature", count: 3 } }, effects: [{}] };
  const blessUp = { ...bless, target: { affects: { type: "creature", count: 4 } } };
  const four = [1, 2, 3, 4].map(i => w.env.token(w.env.actor({ name: `Ally ${i}`, owners: ["p2"] })));
  const usage = w.env.card({ type: "usage", caster: w.fighter, targets: four });
  usage.getAssociatedActivity = opts => (opts?.scaled ? blessUp : bless);
  assert.equal(cardFlags(usage), null, "4 targets are fine at level 2");
  usage.getAssociatedActivity = () => bless;
  assert.equal(cardFlags(usage).warnings[0].code, "tooMany", "4 targets are too many at level 1");
});

test("TC-12: Continue reruns the attack with the caller's configs; only what dnd5e builds again is dropped", async () => {
  const w = world();
  w.target(w.allyTok);
  w.env.dialogAnswers.push("go");
  let args = null;
  const attack = { ...w.mace, uuid: fresh(), rollAttack: async (...a) => { args = a; } };
  const config = { subject: attack, hookNames: ["attack", "d20Test", ""], target: 12, rolls: [{ parts: ["1d4"], options: { advantage: true } }], event: new (class PointerEventLike { type = "click"; })() };
  const dialog = { configure: false, applicationClass: class {}, options: { position: {} } };
  const message = { rollMode: "blindroll", data: { flavor: "x", system: { origin: "O.1", targets: [{ token: "T.a" }] } } };
  assert.equal(Hooks.call("dnd5e.preRollAttackV2", config, dialog, message), false, "attack stopped while the prompt is open");
  await w.env.settle();
  const [c, d, m] = args;
  assert.deepEqual(c.rolls, [{ parts: ["1d4"], options: { advantage: true } }], "situational part and advantage kept");
  assert.equal(c.event, config.event, "event kept");
  assert.ok(!("hookNames" in c) && !("subject" in c) && !("target" in c), "hook names, subject and target AC rebuilt");
  assert.deepEqual(d, { configure: false }, "dialog keeps configure");
  assert.equal(m.rollMode, "blindroll", "roll mode kept");
  assert.deepEqual(m.data, { flavor: "x", system: { origin: "O.1" } }, "targets dropped, origin kept");
  assert.notEqual(c.rolls, config.rolls, "a copy, not the hook's object");
});

test("TC-12: Continue reruns a use with its slot, roll mode and create", async () => {
  const w = world();
  w.target(w.allyTok);
  w.env.dialogAnswers.push("go");
  Hooks.call("dnd5e.preUseActivity", w.mace, { consume: false, spell: { slot: "spell2" } }, { configure: false, applicationClass: class {} }, { create: false, rollMode: "gmroll", hasConsumption: true, data: { system: { targets: [] } } });
  await w.env.settle();
  assert.deepEqual(w.used[0], [{ consume: false, spell: { slot: "spell2" } }, { configure: false }, { create: false, rollMode: "gmroll", data: { system: {} } }]);
});

test("after a retarget, later damage takes the card's targets, not the roller's map targets", () => {
  world();
  const goblin = [{ token: "Scene.s.Token.g", name: "Goblin" }];
  const card = (type, flagged) => ({ id: type, type, system: { targets: goblin }, getFlag: () => (flagged ? { at: 1 } : undefined) });
  const rolled = (retargeted, targets = []) => {
    const attack = card("attack", retargeted);
    return { id: "new", type: "damage", system: { targets, origin: { getFlag: () => undefined, system: { targets: [] }, getAssociatedRolls: () => [attack] } } };
  };
  assert.deepEqual(retargetedTargets(rolled(true)), goblin);
  assert.equal(retargetedTargets(rolled(false)), null);
  assert.equal(retargetedTargets({ type: "attack", system: {} }), null);
  // KIT-GAP: the kit's documents have no updateSource, so the hook gets a plain message.
  const msg = rolled(true);
  msg.updateSource = change => { msg.system.targets = change["system.targets"] ?? msg.system.targets; };
  Hooks.call("preCreateChatMessage", msg);
  assert.deepEqual(msg.system.targets, goblin, "the hook rewrites the targets");
});

/*
 * KIT-GAP: the kit has no grid geometry. A 5 ft square grid where a diagonal costs 1, columns along j.
 * Tokens are placed with _source { col, size, k } (k = elevation in squares, as Foundry v14 counts it).
 */
const grid = { size: 100, distance: 5, units: "ft", isGridless: false, measurePath: ([a, b]) => ({ distance: 5 * Math.max(Math.abs(a.i - b.i), Math.abs(a.j - b.j), Math.abs(a.k - b.k)) }) };
const placed = (scene, name, col, { size = 1, k = 0, disposition = -1, statuses = [], hp = 7, hidden = false } = {}) => ({
  id: name, name, uuid: `Scene.grid.Token.${name}`, disposition, hidden, parent: scene, _source: { col, size, k },
  actor: { type: "npc", statuses: new Set(statuses), system: { attributes: { hp: { value: hp } } } },
  getOccupiedGridSpaceOffsets: s => Array.from({ length: s.size * s.size }, (_, n) => ({ i: Math.floor(n / s.size), j: s.col + (n % s.size), k: s.k }))
});
function archery() {
  const w = world();
  const scene = { grid };
  const archer = placed(scene, "Archer", 0, { size: 2, disposition: 1 });
  const shooter = { token: archer, hasPlayerOwner: true };
  const longbow = { uuid: fresh(), type: "attack", actor: shooter, attack: { type: { value: "ranged" } }, range: {}, target: { affects: { type: "creature" } },
    item: { name: "Longbow", type: "weapon", system: { attackType: "ranged", properties: new Set(), range: { value: 10, long: 20, reach: null, units: "ft" } } }, validAttackTypes: new Set(["ranged"]) };
  return { ...w, scene, archer, shooter, longbow };
}

test("range is counted edge to edge: long range and out of range, and the setting turns it off", () => {
  const { env, scene, shooter, longbow } = archery();
  // The 2x2 archer covers columns 0 and 1, so column 3 is 10 ft away, 4 is 15 ft, 6 is 25 ft.
  const got = warningsFor(longbow, shooter, [placed(scene, "Near", 3), placed(scene, "Far", 4), placed(scene, "Gone", 6)], { countKnown: false });
  assert.deepEqual(got.map(w => [w.code, w.names.join()]), [["longRange", "Far"], ["outOfRange", "Gone"]]);
  env.store.set("table-check.outOfRange", false);
  assert.equal(warningsFor(longbow, shooter, [placed(scene, "Gone", 6)]).length, 0);
});

test("a range failure keeps the other warnings and is logged", () => {
  const { env, scene, shooter, longbow } = archery();
  const failing = { ...placed(scene, "Bad", 6), getOccupiedGridSpaceOffsets: () => { throw new Error("grid"); } };
  assert.equal(warningsFor(longbow, shooter, [failing]).length, 0);
  assert.ok(env.logged.some(l => l.level === "error" && l.msg === "range check failed"));
});

// TC-17, PHB 2024 Ranged Attacks in Close Combat: a visible enemy within 5 ft that is not Incapacitated.
test("TC-17: a ranged attack with an enemy next to the attacker gets a close-combat note", () => {
  const { scene, archer, shooter, longbow } = archery();
  const target = placed(scene, "Far", 4);
  scene.tokens = [archer, placed(scene, "Orc", 2)];
  assert.deepEqual(warningsFor(longbow, shooter, [target], { countKnown: false }).map(w => [w.code, w.names.join()]), [["longRange", "Far"], ["closeCombat", "Orc"]]);
});

test("TC-17: no note for an ally, an Incapacitated, unconscious, downed or hidden enemy, or one 10 ft away", () => {
  const { scene, archer, shooter, longbow } = archery();
  const target = placed(scene, "Far", 4);
  for (const [why, other] of [["ally", placed(scene, "Pal", 2, { disposition: 1 })], ["stunned", placed(scene, "Orc", 2, { statuses: ["stunned"] })],
    ["unconscious", placed(scene, "Orc", 2, { statuses: ["unconscious"] })], ["0 HP", placed(scene, "Orc", 2, { hp: 0 })],
    ["hidden", placed(scene, "Orc", 2, { hidden: true })], ["10 ft", placed(scene, "Orc", 3)]]) {
    scene.tokens = [archer, other];
    assert.ok(!warningsFor(longbow, shooter, [target], { countKnown: false }).some(w => w.code === "closeCombat"), why);
  }
});

test("TC-17: a thrown weapon is melee until the roll says thrown; range check off gives no note", () => {
  const { env, scene, archer, shooter, longbow } = archery();
  const target = placed(scene, "Far", 4);
  scene.tokens = [archer, placed(scene, "Orc", 2)];
  const javelin = { ...longbow, uuid: fresh(), item: { name: "Javelin", type: "weapon", system: { attackType: "melee", properties: new Set(["thr"]), range: { value: 30, long: 120, units: "ft" } } }, validAttackTypes: new Set(["melee"]) };
  assert.ok(!warningsFor(javelin, shooter, [target], { countKnown: false }).some(w => w.code === "closeCombat"), "mode not chosen: melee");
  assert.ok(warningsFor(javelin, shooter, [target], { countKnown: false, attackMode: "thrown" }).some(w => w.code === "closeCombat"), "thrown: note");
  env.store.set("table-check.outOfRange", false);
  assert.ok(!warningsFor(longbow, shooter, [target]).some(w => w.code === "closeCombat"));
});

// TC-5: one distance for range, Prone and auto-crit: rangeDistance (grid rule, elevation, saved position).
test("TC-5: Prone and auto-crit use the 3D distance; unknown distance never grants Advantage", () => {
  world();
  const scene = { grid };
  const at = (col, k = 0, statuses = []) => placed(scene, `T${col}-${k}`, col, { k, statuses });
  const me = at(0);
  assert.deepEqual(modesAgainst(me, at(1, 0, ["prone"])).adv, ["prone"], "adjacent prone: Advantage");
  assert.deepEqual(modesAgainst(me, at(1, 6, ["prone"])).dis, ["prone"], "prone 30 ft overhead: Disadvantage");
  assert.deepEqual(modesAgainst(me, at(1, 6, ["paralyzed"])).autoCrit, [], "no auto-crit 30 ft up");
  assert.deepEqual(modesAgainst(me, { ...at(1, 0, ["prone"]), parent: {} }).dis, ["prone"]);
  // Foundry v14: a moving token's x and y follow the animation; distance uses where it ends up (_source).
  assert.equal(rangeDistance(me, { ...at(1), x: 300 }), 5, "adjacent at the end of the move");
});

/* B81: the Fix targets list. Scene order a, b, c; name order puts Goblin first. Starting target: b. */
function pickWorld() {
  const env = setup();
  const calls = [];
  const mk = (id, name) => ({ id, uuid: `Scene.s.Token.${id}`, name, disposition: -1, hidden: false, actor: { system: { attributes: { hp: { value: 5 } } } }, texture: { src: "" },
    object: { isVisible: true, setTarget: on => calls.push(["icon", id, on]), _onHoverIn: () => calls.push(["in", id]), _onHoverOut: () => calls.push(["out", id]) } });
  const toks = [mk("a", "Skeleton"), mk("b", "Skeleton"), mk("c", "Goblin")];
  const scene = { tokens: Object.assign([...toks], { get: id => toks.find(t => t.id === id) }) };
  const state = { html: "" };
  /** Opens the list, plays the ticks ([token id, checked]) in the dialog, then answers. */
  const run = (answer, live, ticks) => {
    calls.length = 0;
    env.dialogAnswers.push(opts => {
      state.html = opts.content;
      const handlers = {};
      const labels = toks.map(t => ({ dataset: { token: t.id }, addEventListener: (ev, fn) => { handlers[`${t.id}:${ev}`] = fn; }, querySelector: () => ({ addEventListener: (ev, fn) => { handlers[`${t.id}:box`] = fn; } }) }));
      opts.render?.({}, { element: { querySelectorAll: sel => (sel === "label.tchk-pick" ? labels : []) } });
      for (const [id, checked] of ticks) { handlers[`${id}:pointerenter`]?.(); handlers[`${id}:box`]?.({ target: { checked } }); handlers[`${id}:pointerleave`]?.(); }
      return answer;
    });
    return pickTokens({ scene, ticked: new Set(["Scene.s.Token.b"]), title: "t", intro: "i", okLabel: "ok", live, distanceOf: t => roundFeet(t.id === "a" ? 5 : t.id === "b" ? 30.4 : NaN) });
  };
  const row = id => (state.html.match(new RegExp(`data-token="${id}">[\\s\\S]*?</label>`)) ?? [""])[0];
  return { calls, run, row, state };
}

test("B81: rows are numbered in scene order with their distance, and sorted by name", async () => {
  const p = pickWorld();
  await p.run(null, true, []);
  assert.ok(p.row("a").includes("Skeleton 1, 5 ft") && p.row("b").includes("Skeleton 2, 30 ft") && p.row("c").includes("Goblin") && !p.row("c").includes(" ft"), p.state.html);
  assert.ok(p.state.html.indexOf('data-token="c"') < p.state.html.indexOf('data-token="a"'));
});

test("B81: Cancel puts the target icons back as they started and clears every hover", async () => {
  const p = pickWorld();
  await p.run(null, true, [["a", true], ["b", false]]);
  assert.deepEqual(p.calls.filter(c => c[0] === "icon"), [["icon", "a", true], ["icon", "b", false], ["icon", "c", false], ["icon", "a", false], ["icon", "b", true]], JSON.stringify(p.calls));
  assert.equal(p.calls.filter(c => c[0] === "out").length, 5, "2 pointerleave + 3 on close");
});

test("B81: OK keeps the ticked icons and returns the picked tokens", async () => {
  const p = pickWorld();
  const res = await p.run(["a"], true, [["a", true]]);
  assert.deepEqual(p.calls.filter(c => c[0] === "icon"), [["icon", "a", true]], JSON.stringify(p.calls));
  assert.deepEqual(res.map(t => t.id), ["a"]);
  assert.deepEqual(p.calls.filter(c => c[0] === "out").map(c => c[1]).sort(), ["a", "a", "b", "c"]);
});

test("B81: a list that is not live touches no icon or hover", async () => {
  const p = pickWorld();
  await p.run(null, false, [["a", true]]);
  assert.deepEqual(p.calls, []);
});

/* TC-15: the GM works card warnings out again; a player's browser could leave them out or claim they confirmed. */
function gmWorld() {
  const w = world();
  w.env.setUser("gm");
  const card = (targets, warnings, confirmed) => {
    const c = damageCard(w, targets);
    c.flags["table-check"] = { warnings, confirmed };
    return c;
  };
  const written = () => w.env.updates.filter(u => u.name === "ChatMessage").map(u => u.changes.flags["table-check"]);
  return { ...w, card, written };
}

test("TC-15: the GM writes the warnings a player left out and keeps the player's Continue", async () => {
  const g = gmWorld();
  const card = g.card([g.gobTok], [], true);
  Hooks.callAll("createChatMessage", card);
  await g.env.settle();
  assert.equal(g.written().length, 1);
  assert.deepEqual(card.getFlag("table-check", "warnings").map(w => w.code), ["damageDiffers"]);
  assert.equal(card.getFlag("table-check", "confirmed"), true);
  assert.equal(g.env.notes.filter(n => n.type === "warning").length, 1, "the GM notice uses the GM's warnings");
});

test("TC-15: no write when the stored warnings match; made-up warnings are cleared", async () => {
  const g = gmWorld();
  Hooks.callAll("createChatMessage", g.card([g.gobTok], [{ code: "damageDiffers", names: ["Goblin"] }], false));
  await g.env.settle();
  assert.equal(g.written().length, 0);
  Hooks.callAll("createChatMessage", g.card([g.allyTok], [{ code: "friendlyFire", names: ["X"] }], true));
  await g.env.settle();
  assert.deepEqual(g.written()[0], { warnings: [], confirmed: false });
});

test("TC-15: only the active GM writes", async () => {
  const g = gmWorld();
  game.users.get("gm").active = false; // game.user is still a GM, but not the active one
  Hooks.callAll("createChatMessage", g.card([g.gobTok], [], true));
  await g.env.settle();
  assert.equal(g.written().length, 0);
});

// List item 17: a melee-and-thrown weapon has no mode before the roll; the dialog's choice is checked after it.
const { modeWarnings, modeRerunConfigs } = await import("../scripts/check.mjs");
function javelinWorld() {
  const a = archery();
  const rolled = [];
  a.javelin = { ...a.longbow, uuid: fresh(), attack: { type: { value: "melee" } }, validAttackTypes: new Set(["melee"]),
    item: { name: "Javelin", type: "weapon", system: { attackType: "melee", properties: new Set(["thr"]), range: { value: 30, long: 120, units: "ft" } } },
    rollAttack: async (...args) => { rolled.push(args); } };
  a.rolled = rolled;
  return a;
}
const after = (attackMode, extra = {}) => [{ options: { attackMode, ability: "str", advantageMode: 0, ...extra.options }, data: extra.data ?? {} }];

test("17: a javelin swung at a goblin 25 ft away is out of reach; thrown it is not", () => {
  const { scene, shooter, javelin } = javelinWorld();
  const gone = placed(scene, "Gone", 6);
  assert.equal(warningsFor(javelin, shooter, [gone]).length, 0, "before the roll: in throw range");
  assert.deepEqual(modeWarnings(javelin, shooter, [gone], "oneHanded").map(w => [w.code, w.names.join()]), [["outOfRange", "Gone"]]);
  assert.equal(modeWarnings(javelin, shooter, [gone], "thrown").length, 0);
  assert.equal(modeWarnings(javelin, shooter, [gone], null).length, 0, "no mode, nothing new");
});

test("17: thrown with an enemy next to the thrower adds the close-combat note; a warning seen before the roll is not repeated", () => {
  const { scene, archer, shooter, javelin } = javelinWorld();
  scene.tokens = [archer, placed(scene, "Orc", 2)];
  const far = placed(scene, "Far", 9); // 40 ft: beyond the 30 ft normal range before and after
  assert.deepEqual(modeWarnings(javelin, shooter, [far], "thrown").map(w => w.code), ["closeCombat"]);
});

test("17: after the dialog, a melee swing out of reach stops the roll; Continue reruns it once with the dialog's choices", async () => {
  const { env, scene, shooter, javelin, rolled, target } = javelinWorld();
  target(placed(scene, "Gone", 6));
  env.dialogAnswers.push("go");
  const config = { subject: javelin, hookNames: ["attack", "d20Test", ""], rolls: [{ parts: ["1d4"], options: { advantage: true, attackMode: "thrown" } }] };
  const rolls = after("oneHanded", { options: { advantageMode: -1, mastery: "slow" }, data: { situational: "2" } });
  assert.equal(Hooks.call("dnd5e.postAttackRollConfiguration", rolls, config, { configure: true, options: {} }, { create: true }), false, "roll stopped");
  await env.settle();
  assert.equal(env.dialogs.length, 1, "one prompt");
  assert.equal(rolled.length, 1, "rerun once");
  const [c, d] = rolled[0];
  assert.equal(c.attackMode, "oneHanded");
  assert.equal(c.mastery, "slow");
  assert.deepEqual(c.rolls[0].parts, ["1d4", "@situational"], "caller's part and the dialog's situational bonus");
  assert.equal(c.rolls[0].data.situational, "2");
  assert.equal(c.rolls[0].options.attackMode, "oneHanded", "the stale default mode is replaced");
  assert.equal(c.rolls[0].options["table-check-advantageMode"], -1);
  assert.equal(d.configure, false, "the dialog is not shown again");
  assert.notEqual(Hooks.call("dnd5e.postAttackRollConfiguration", rolls, config, {}, {}), false, "the confirmed roll passes");
  void shooter;
});

test("17: the rerun keeps the dialog's Advantage choice over what dnd5e works out again", () => {
  javelinWorld();
  const built = { options: { advantageMode: 1, "table-check-advantageMode": 0 } };
  Hooks.callAll("dnd5e.postBuildAttackRollConfig", {}, built, 0);
  assert.deepEqual(built.options, { advantageMode: 0 });
  const plain = { options: { advantageMode: 1 } };
  Hooks.callAll("dnd5e.postBuildAttackRollConfig", {}, plain, 0);
  assert.equal(plain.options.advantageMode, 1, "other rolls untouched");
});

test("17: no prompt when the mode adds nothing; a check failure is logged and the roll goes on", async () => {
  const { env, scene, javelin, target } = javelinWorld();
  target(placed(scene, "Near", 2));
  const config = { subject: javelin, rolls: [{ options: {} }] };
  assert.notEqual(Hooks.call("dnd5e.postAttackRollConfiguration", after("oneHanded"), config, {}, {}), false);
  assert.equal(env.dialogs.length, 0);
  const broken = { subject: { ...javelin, uuid: fresh(), get actor() { throw new Error("gone"); } } };
  assert.notEqual(Hooks.call("dnd5e.postAttackRollConfiguration", after("oneHanded"), broken, {}, {}), false);
  assert.ok(env.logged.some(l => l.level === "error" && l.msg === "attack mode check failed"));
});

test("17: modeRerunConfigs with no situational bonus drops a stale one", () => {
  javelinWorld();
  const [c] = modeRerunConfigs({ options: { attackMode: "thrown" }, data: {} }, { rolls: [{ parts: ["@situational"], data: { situational: "1" }, options: {} }] }, {}, {});
  assert.deepEqual(c.rolls[0].parts, []);
  assert.equal(c.rolls[0].options["table-check-advantageMode"], undefined);
});
