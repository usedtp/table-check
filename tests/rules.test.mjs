import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, analyze, side, diffTargets, targetModes, newMode, adjustD20, suggestDisposition, undoHp, saveMultiplier, rangeSpec, rangeCode, ADV, DIS, NORMAL } from "../scripts/rules.mjs";

let n = 0;
let section = "rules";
const ok = (fn, name) => test(`${section} ${++n}${name ? `: ${name}` : ""}`, fn);

// Sides
section = "Sides";
ok(() => { assert.equal(side(1), "friendly"); assert.equal(side(-1), "hostile"); assert.equal(side(-2), "hostile"); assert.equal(side(0), "neutral"); });

// Classify
section = "Classify";
const atk = classify({ type: "attack", affects: "creature", count: 1, damageTypes: ["bludgeoning"] });
ok(() => { assert.ok(atk.harmful); assert.ok(!atk.beneficial); assert.ok(atk.needsTarget); });
const bless = classify({ type: "utility", affects: "creature", count: 3, effects: 1 });
ok(() => { assert.ok(bless.beneficial && !bless.harmful); assert.equal(bless.count, 3); });
const cure = classify({ type: "heal", affects: "creature", count: 1, damageTypes: ["healing"] });
ok(() => assert.ok(cure.beneficial));
const fireball = classify({ type: "save", affects: "creature", template: "sphere", damageTypes: ["fire"] });
ok(() => { assert.ok(fireball.harmful && fireball.area && !fireball.needsTarget); });
const shield = classify({ type: "utility", affects: "self", effects: 1 });
ok(() => { assert.ok(shield.self && !shield.harmful && !shield.beneficial); });

// Analyze
section = "Analyze";
const me = { name: "Fighter", side: "friendly", uuid: "t1" };
const ally = { name: "Ally", side: "friendly", uuid: "t2", hp: 10, npc: false };
const gob = { name: "Goblin", side: "hostile", uuid: "t3", hp: 7, npc: true };
const deadGob = { name: "Dead Goblin", side: "hostile", uuid: "t4", hp: 0, npc: true };
const codes = w => w.map(x => x.code).join(",");
ok(() => assert.equal(codes(analyze(atk, me, [ally])), "friendlyFire"));
ok(() => assert.equal(codes(analyze(atk, me, [gob])), ""));
ok(() => assert.equal(codes(analyze(atk, me, [me])), "selfTarget"));
ok(() => assert.equal(codes(analyze(atk, me, [deadGob])), "downTarget"));
ok(() => assert.equal(codes(analyze(atk, me, [])), "noTargetAttack"));
ok(() => assert.equal(codes(analyze(bless, me, [gob])), "enemyBuffed"));
ok(() => assert.equal(codes(analyze(bless, me, [ally, ally, ally, ally])), "tooMany"));
ok(() => assert.equal(codes(analyze(bless, me, [])), "noTargetBuff"));
ok(() => assert.equal(codes(analyze(fireball, me, [ally, gob])), "friendlyFire"));
ok(() => assert.equal(codes(analyze(fireball, me, [])), ""));
const toll = classify({ type: "save", affects: "creature", count: 1, damageTypes: ["necrotic"] });
ok(() => assert.equal(codes(analyze(toll, me, [])), "noTargetSave"));
ok(() => assert.equal(codes(analyze(atk, me, [ally], { friendlyFire: false })), ""));
ok(() => assert.equal(codes(analyze(atk, { ...me, side: "neutral" }, [ally])), ""));
ok(() => assert.equal(codes(analyze(shield, me, [gob])), ""));

// Diff
section = "Diff";
ok(() => assert.deepEqual(diffTargets(["a", "b"], ["b", "c"]), { removed: ["a"], added: ["c"], kept: ["b"] }));

// Target modes (2024 PHB)
section = "Target modes (2024 PHB)";
ok(() => assert.deepEqual(targetModes(["prone"], 5), { adv: ["prone"], dis: [], autoCrit: [] }));
ok(() => assert.deepEqual(targetModes(["prone"], 30), { adv: [], dis: ["prone"], autoCrit: [] }));
ok(() => assert.deepEqual(targetModes(["unconscious"], 5).autoCrit, ["unconscious"]));
ok(() => assert.deepEqual(targetModes(["paralyzed"], 10).autoCrit, []));
ok(() => assert.deepEqual(targetModes(["invisible", "restrained"], 5), { adv: ["restrained"], dis: ["invisible"], autoCrit: [] }));

const none = { adv: [], dis: [] };
const prone5 = targetModes(["prone"], 5);
const dodge = targetModes(["dodging"], 5);
ok(() => assert.deepEqual(newMode(NORMAL, none, prone5), { mode: ADV, sure: true }));
ok(() => assert.deepEqual(newMode(ADV, prone5, none), { mode: NORMAL, sure: true }));
ok(() => assert.deepEqual(newMode(ADV, prone5, dodge), { mode: DIS, sure: true }));
ok(() => assert.deepEqual(newMode(ADV, none, dodge), { mode: NORMAL, sure: true }), "other Advantage cancels with Dodging");
ok(() => assert.deepEqual(newMode(DIS, prone5, none), { mode: DIS, sure: false }), "rolled mode not explained by old target");
ok(() => assert.deepEqual(newMode(ADV, prone5, prone5), { mode: ADV, sure: true }));

// Adjust d20: first stays
section = "Adjust d20";
ok(() => assert.deepEqual(adjustD20([7], ADV), { needsExtra: true, results: [] }));
ok(() => assert.deepEqual(adjustD20([7], ADV, 15).results, [{ result: 7, active: false, discarded: true }, { result: 15, active: true }]));
ok(() => assert.deepEqual(adjustD20([7], DIS, 15).results, [{ result: 7, active: true }, { result: 15, active: false, discarded: true }]));
ok(() => assert.deepEqual(adjustD20([7, 15], DIS).results, [{ result: 7, active: true }, { result: 15, active: false, discarded: true }]));
ok(() => assert.deepEqual(adjustD20([7, 15], NORMAL).results, [{ result: 7, active: true }, { result: 15, active: false, discarded: true }]));
ok(() => assert.deepEqual(adjustD20([15, 7], NORMAL).results[0], { result: 15, active: true }));
ok(() => assert.deepEqual(adjustD20([11, 11], ADV).results.filter(r => r.active).length, 1));

// Disposition
section = "Disposition";
ok(() => assert.deepEqual(suggestDisposition({ disposition: -1, playerOwned: true, inCombat: false }), { to: 1, reason: "playerOwned" }));
ok(() => assert.equal(suggestDisposition({ disposition: 1, playerOwned: true }), null));
ok(() => assert.deepEqual(suggestDisposition({ disposition: 0, playerOwned: false, inCombat: true }), { to: -1, reason: "neutralInCombat" }));
ok(() => assert.equal(suggestDisposition({ disposition: 0, playerOwned: false, inCombat: false }), null));
ok(() => assert.equal(suggestDisposition({ disposition: 1, playerOwned: false, inCombat: true }), null));

// Undo HP: reverses against current values, temp HP included
section = "Undo HP";
ok(() => assert.deepEqual(undoHp({ value: 20, temp: 0, tempmax: 0 }, { before: { value: 25, temp: 3, tempmax: 0 }, after: { value: 20, temp: 0, tempmax: 0 } }), { value: 25, temp: 3, tempmax: 0 }));
ok(() => assert.deepEqual(undoHp({ value: 18, temp: 0, tempmax: 0 }, { before: { value: 25, temp: 0, tempmax: 0 }, after: { value: 20, temp: 0, tempmax: 0 } }), { value: 23, temp: 0, tempmax: 0 }), "later changes kept");
ok(() => assert.deepEqual(undoHp({ value: 30, temp: 0, tempmax: 0 }, { before: { value: 22, temp: 0, tempmax: 0 }, after: { value: 30, temp: 0, tempmax: 0 } }).value, 22), "healing undone");
// TC-2: undone damage never lifts HP above the maximum (2024 PHB), counting tempmax.
ok(() => assert.equal(undoHp({ value: 30, temp: 0, tempmax: 0, max: 30 }, { before: { value: 30, temp: 0, tempmax: 0 }, after: { value: 20, temp: 0, tempmax: 0 } }).value, 30), "healed to full, then undo: capped at max");
ok(() => assert.equal(undoHp({ value: 34, temp: 0, tempmax: 5, max: 30 }, { before: { value: 30, temp: 0, tempmax: 0 }, after: { value: 20, temp: 0, tempmax: 0 } }).value, 35), "cap includes tempmax");
ok(() => assert.equal(undoHp({ value: 35, temp: 0, tempmax: 5, max: 30 }, { before: { value: 35, temp: 0, tempmax: 0 }, after: { value: 35, temp: 0, tempmax: 5 } }).value, 30), "undoing a tempmax gain lowers the cap");
ok(() => assert.equal(undoHp({ value: 25, temp: 0, tempmax: 0 }, { before: { value: 30, temp: 0, tempmax: 0 }, after: { value: 20, temp: 0, tempmax: 0 } }).value, 35), "no max known: no cap");

// Save multiplier
section = "Save multiplier";
ok(() => { assert.equal(saveMultiplier("half", "success"), 0.5); assert.equal(saveMultiplier("none", "success"), 0); assert.equal(saveMultiplier("half", "failure"), 1); assert.equal(saveMultiplier("half", undefined), null); assert.equal(saveMultiplier(null, undefined), 1); });

const { rank } = await import("../scripts/picker.mjs");
ok(() => { assert.equal(rank("friendly", "friendly", "allies"), 0); assert.equal(rank("hostile", "friendly", "allies"), 2); assert.equal(rank("neutral", "friendly", "allies"), 1); });
ok(() => { assert.equal(rank("hostile", "friendly", "enemies"), 0); assert.equal(rank("friendly", "friendly", "enemies"), 2); assert.equal(rank("hostile", null, "enemies"), 1); });

// B81: picker labels and live target icon
section = "B81";
const { roundFeet, labelTokens, setTargetIcon, restoreTargetIcons, hoverToken } = await import("../scripts/picker.mjs");
ok(() => assert.equal(labelTokens([{ id: "a", name: "Goblin" }]).get("a"), "Goblin"), "unique name stays plain");
ok(() => assert.equal(labelTokens([{ id: "a", name: "Goblin", feet: 15 }]).get("a"), "Goblin, 15 ft"), "distance added when known");
{
  const m = labelTokens(["s1", "s2", "s3", "s4"].map(id => ({ id, name: "Skeleton" })));
  ok(() => assert.deepEqual([...m.values()], ["Skeleton 1", "Skeleton 2", "Skeleton 3", "Skeleton 4"]), "same name numbered in the order given");
  const m2 = labelTokens([{ id: "s1", name: "Skeleton", feet: 5 }, { id: "g", name: "Goblin" }, { id: "s2", name: "Skeleton", feet: 30 }]);
  ok(() => assert.deepEqual([m2.get("s1"), m2.get("g"), m2.get("s2")], ["Skeleton 1, 5 ft", "Goblin", "Skeleton 2, 30 ft"]), "numbers only the repeated name, with distance");
}
const mkTok = (uuid, calls) => ({ uuid, object: { setTarget: (on, o) => calls.push([uuid, on, o]), _onHoverIn: (e, o) => calls.push([uuid, "in", o]), _onHoverOut: () => calls.push([uuid, "out"]) } });
{
  const calls = [];
  setTargetIcon(mkTok("T.1", calls), true);
  setTargetIcon(mkTok("T.2", calls), false);
  ok(() => assert.deepEqual(calls, [["T.1", true, { releaseOthers: false }], ["T.2", false, { releaseOthers: false }]]), "ticking sets only that token's target icon");
  const c2 = [];
  const docs = [mkTok("T.1", c2), mkTok("T.2", c2), mkTok("T.3", c2)];
  restoreTargetIcons(docs, new Set(["T.2"]));
  ok(() => assert.deepEqual(c2.map(c => [c[0], c[1]]), [["T.1", false], ["T.2", true], ["T.3", false]]), "cancel puts every target icon back to the starting set");
  const c3 = [];
  hoverToken(mkTok("T.1", c3), true); hoverToken(mkTok("T.1", c3), false); hoverToken({ uuid: "x" }, true);
  ok(() => assert.deepEqual(c3.map(c => c[1]), ["in", "out"]), "hover highlights on the map, no token object is a no-op");
  ok(() => assert.deepEqual(c3[0][2], { hoverOutOthers: false }), "hover keeps other highlights");
}

ok(() => assert.deepEqual([roundFeet(14.6), roundFeet(NaN), roundFeet(Infinity), roundFeet(undefined)], [15, null, null, null]), "feet rounded, unknown gives null");

// Range
section = "Range";
const w = (r, melee, rngd) => ({ range: { units: "ft", ...r }, melee, ranged: rngd });
const mace = { attack: "melee", weapon: w({ reach: 5 }, true, false) };
const bow = { attack: "ranged", weapon: w({ value: 80, long: 320 }, false, true) };
const dagger = { attack: "melee", weapon: w({ value: 20, long: 60, reach: 5 }, true, true) };
const at = (a, feet) => rangeCode(rangeSpec(a), feet);
ok(() => assert.deepEqual([at(mace, 5), at(mace, 10)], [null, "outOfRange"]));
ok(() => assert.equal(at({ attack: "melee", weapon: w({ reach: 10 }, true, false) }, 10), null, "Reach weapon"));
ok(() => assert.deepEqual([80, 85, 320, 325].map(f => at(bow, f)), [null, "longRange", "longRange", "outOfRange"]));
ok(() => assert.deepEqual([5, 20, 25, 65].map(f => at(dagger, f)), [null, null, "longRange", "outOfRange"]), "thrown, mode unknown");
ok(() => assert.equal(at({ ...dagger, mode: "oneHanded" }, 15), "outOfRange", "swung"));
ok(() => assert.equal(at({ ...dagger, mode: "thrown" }, 25), "longRange"));
ok(() => assert.equal(at({ ...mace, range: { override: true, value: 15, units: "ft" } }, 15), null, "activity reach"));
ok(() => assert.equal(at({ attack: "melee", weapon: w({ reach: 1.5, units: "m" }, true, false) }, 10), "outOfRange", "metres"));
const spell = (value, units = "ft") => ({ range: { value, units } });
ok(() => assert.deepEqual([at(spell(60), 60), at(spell(60), 65)], [null, "outOfRange"]));
ok(() => assert.deepEqual([at(spell(null, "touch"), 5), at(spell(null, "touch"), 10)], [null, "outOfRange"]));
ok(() => assert.equal(at({ attack: "melee", range: { units: "touch" } }, 10), "outOfRange", "melee spell attack"));
for (const none of [spell(null, "self"), spell(null, "spec"), spell(null, "any"), spell(null, ""), spell(null), { ...spell(150), area: true }]) ok(() => assert.equal(rangeSpec(none), null));
ok(() => assert.equal(codes(analyze(atk, me, [{ ...gob, range: "outOfRange" }, { ...gob, name: "G2", uuid: "t9", range: "outOfRange" }], { tooMany: false })), "outOfRange,outOfRange", "one per target"));
ok(() => assert.equal(codes(analyze(atk, me, [{ ...gob, range: "longRange" }], { outOfRange: false })), ""));

