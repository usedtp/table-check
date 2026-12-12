// Character levels 1 to 20 (2024 PHB): every rule here that changes with level reads it from dnd5e data, checked at
// levels 1, 5, 11 and 20 (and where a rule turns on: Eldritch Blast 17, Deflect Energy 13).
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { activityKind } = await import("../scripts/world.mjs");
const { reactionInfo } = await import("../scripts/reactions.mjs");
const { hitReactions } = await import("../scripts/rules.mjs");

// dnd5e works out a cantrip's tier from the caster's level: floor((level + 1) / 6) levels above base.
const tier = level => Math.floor((level + 1) / 6);
const eldritchBlast = level => ({ type: "attack", target: { affects: { type: "creatureOrObject", count: "1" } }, damage: { parts: [{ types: new Set(["force"]) }] },
  item: { name: "Eldritch Blast", type: "spell", system: { identifier: "eldritch-blast", level: 0, scalingIncrease: tier(level) } } });

test("Eldritch Blast: one target per beam, 1 beam at level 1, 2 at 5, 3 at 11, 4 at 17 and 20", () => {
  setup();
  for (const [level, count] of [[1, 1], [4, 1], [5, 2], [10, 2], [11, 3], [16, 3], [17, 4], [20, 4]]) {
    assert.equal(activityKind(eldritchBlast(level)).count, count, `level ${level}`);
  }
});

test("other cantrips keep dnd5e's target count at every level", () => {
  setup();
  const fireBolt = { ...eldritchBlast(20), item: { name: "Fire Bolt", type: "spell", system: { identifier: "fire-bolt", level: 0, scalingIncrease: 3 } } };
  assert.equal(activityKind(fireBolt).count, 1);
});

test("a target count formula reads dnd5e's Scaling: @scaling.increase, and a card's own scaling wins", () => {
  setup();
  const scaling = n => ({ increase: n, value: n + 1, toString() { return String(n + 1); } });
  const animateDead = { type: "summon", target: { affects: { type: "creature", count: "1 + @scaling.increase * 2" } }, item: { name: "Animate Dead", type: "spell", system: { level: 3 } },
    getRollData: () => ({ scaling: scaling(0) }) };
  assert.equal(activityKind(animateDead).count, 1, "cast with a 3rd-level slot");
  assert.equal(activityKind(animateDead, { scaling: 2 }).count, 5, "cast with a 5th-level slot");
  const blessUp = { type: "utility", target: { affects: { type: "creature", count: "2 + @scaling" } }, item: { name: "Bless", type: "spell", system: { level: 1 } }, effects: [{}],
    getRollData: () => ({ scaling: scaling(1) }) };
  assert.equal(activityKind(blessUp).count, 4, "@scaling is the increase plus 1, as in dnd5e");
});

// Monk features (dnd5e 2024 class advancement): Deflect Attacks at Monk 3, Deflect Energy at Monk 13.
function monk(level) {
  const env = setup();
  const items = [{ name: "Monk", type: "class", system: { identifier: "monk", levels: level } }];
  if (level >= 3) items.push({ name: "Deflect Attacks", type: "feat", system: { identifier: "deflect-attacks" } });
  return env.actor({ name: "Monk", items });
}
const fire = { total: 15, ac: 12, melee: false, damageTypes: ["fire"] };
const slash = { total: 15, ac: 12, melee: true, damageTypes: ["slashing"] };

test("Deflect Attacks: none at Monk 1; Bludgeoning, Piercing or Slashing from Monk 3; any damage from Monk 13", () => {
  for (const [level, onSlash, onFire] of [[1, 0, 0], [3, 1, 0], [5, 1, 0], [11, 1, 0], [12, 1, 0], [13, 1, 1], [20, 1, 1]]) {
    const info = reactionInfo(monk(level));
    assert.equal(hitReactions(info, slash).length, onSlash, `Monk ${level}, slashing`);
    assert.equal(hitReactions(info, fire).length, onFire, `Monk ${level}, fire`);
  }
});

test("Deflect Energy also counts when the feature item is there without a Monk class item", () => {
  const env = setup();
  const actor = env.actor({ name: "Monk", items: [
    { name: "Deflect Attacks", type: "feat", system: { identifier: "deflect-attacks" } },
    { name: "Deflect Energy", type: "feat", system: { identifier: "deflect-energy" } }] });
  assert.equal(hitReactions(reactionInfo(actor), fire).length, 1);
});

test("Defensive Duelist adds the Proficiency Bonus dnd5e gives each level: +2 at 1, +3 at 5, +4 at 11, +6 at 20", () => {
  for (const [level, pb] of [[1, 2], [5, 3], [11, 4], [20, 6]]) {
    const env = setup();
    const actor = env.actor({ name: "Duelist", prof: pb, items: [
      { name: "Defensive Duelist", type: "feat", system: { identifier: "defensive-duelist" } },
      { name: "Rapier", type: "weapon", system: { equipped: true, properties: new Set(["fin"]) } }] });
    const [r] = hitReactions(reactionInfo(actor), { total: 12 + pb - 1, ac: 12, melee: true, damageTypes: ["slashing"] });
    assert.deepEqual([r.ac, r.miss], [pb, true], `level ${level}`);
    assert.equal(hitReactions(reactionInfo(actor), { total: 12 + pb, ac: 12, melee: true })[0].miss, false, `level ${level}: AC + PB is still a hit`);
  }
});

test("Shield needs a slot of level 1 or higher: a level 20 caster with only a 9th-level slot left can cast it", () => {
  for (const [level, spells, ready] of [
    [1, { spell1: { value: 0, max: 2 } }, false],
    [1, { spell1: { value: 1, max: 2 } }, true],
    [5, { spell1: { value: 0, max: 4 }, spell3: { value: 1, max: 2 } }, true],
    [11, { spell1: { value: 0, max: 4 }, spell6: { value: 1, max: 1 } }, true],
    [20, { spell1: { value: 0, max: 4 }, spell8: { value: 0, max: 1 }, spell9: { value: 1, max: 1 } }, true]]) {
    const env = setup();
    const actor = env.actor({ name: "Wizard", system: { spells }, items: [{ name: "Shield", type: "spell", system: { identifier: "shield", level: 1, method: "spell", prepared: 1 } }] });
    assert.equal(reactionInfo(actor).ready.includes("shield"), ready, `level ${level}`);
  }
});

test("Uncanny Dodge follows its feature item, which dnd5e grants at Rogue 5", () => {
  for (const [level, has] of [[1, false], [4, false], [5, true], [11, true], [20, true]]) {
    const env = setup();
    const items = [{ name: "Rogue", type: "class", system: { identifier: "rogue", levels: level } }];
    if (has) items.push({ name: "Uncanny Dodge", type: "feat", system: { identifier: "uncanny-dodge" } });
    assert.equal(hitReactions(reactionInfo(env.actor({ name: "Rogue", items })), slash).length, has ? 1 : 0, `Rogue ${level}`);
  }
});
