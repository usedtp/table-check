// Reaction reminder (reactions.mjs, rules.mjs hitReactions): a hit on a player's creature with Shield, Defensive
// Duelist, Uncanny Dodge or Deflect Attacks ready whispers the player before damage (2024 PHB reactions).
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { remind, remindersFor, reactionInfo, registerReactions } = await import("../scripts/reactions.mjs");
const { hitReactions, attackHits } = await import("../scripts/rules.mjs");

const shield = (system = {}) => ({ name: "Shield", type: "spell", system: { identifier: "shield", level: 1, method: "spell", prepared: 1, ...system } });
const slots = n => ({ spells: { spell1: { value: n, max: 2 } } });

/** A goblin's scimitar attack card on the wizard. ac: the wizard's AC on the card. */
function world({ items = [shield()], system = slots(1), roll = { total: 14 }, ac = 12, whisper = [], statuses = [], damage = ["slashing"], ranged = false } = {}) {
  const env = setup();
  registerReactions();
  const wizard = env.actor({ name: "Wizard", owners: ["p1"], items, system, statuses });
  const goblin = env.actor({ name: "Goblin", type: "npc" });
  const wizTok = env.token(wizard, { disposition: 1 });
  env.token(goblin, { disposition: -1 });
  const activity = { type: "attack", attack: { type: { value: ranged ? "ranged" : "melee" } }, item: { name: "Scimitar", type: "npc" }, damage: { parts: [{ types: new Set(damage) }] } };
  const card = env.card({ type: "attack", author: "gm", activity, caster: goblin, targets: [wizTok], ac, roll, whisper });
  return { env, wizard, wizTok, card };
}

const sent = () => game.messages.contents.filter(m => m.getFlag?.("table-check", "reaction"));

test("PHB: an attack roll that meets the AC hits, a Critical Hit always hits, a natural 1 always misses", () => {
  assert.equal(attackHits({ total: 12 }, 12), true);
  assert.equal(attackHits({ total: 11 }, 12), false);
  assert.equal(attackHits({ total: 3, critical: true }, 12), true);
  assert.equal(attackHits({ total: 30, fumble: true }, 12), false);
  assert.equal(attackHits({ total: 12 }, null), null, "no AC: cannot tell");
});

test("Shield (+5 AC) says the hit would miss only when the total is below AC + 5", () => {
  const ready = { ready: ["shield"] };
  assert.deepEqual(hitReactions(ready, { total: 16, ac: 12 }), [{ key: "shield", ac: 5, miss: true }]);
  assert.equal(hitReactions(ready, { total: 17, ac: 12 })[0].miss, false);
  assert.equal(hitReactions(ready, { total: 14, ac: 12, critical: true })[0].miss, false, "a Critical Hit hits whatever the AC");
});

test("PHB: an Incapacitated creature takes no Reaction", () => {
  assert.deepEqual(hitReactions({ ready: ["shield", "uncanny-dodge"], statuses: new Set(["stunned"]) }, { total: 14, ac: 12 }), []);
});

test("Defensive Duelist needs a melee attack and a held Finesse weapon; Deflect Attacks needs B, P or S damage", () => {
  const duelist = { ready: ["defensive-duelist"], pb: 3, finesse: true };
  assert.deepEqual(hitReactions(duelist, { total: 14, ac: 12, melee: true }), [{ key: "defensive-duelist", ac: 3, miss: true }]);
  assert.deepEqual(hitReactions(duelist, { total: 14, ac: 12, melee: false }), [], "ranged attack");
  assert.deepEqual(hitReactions({ ...duelist, finesse: false }, { total: 14, ac: 12, melee: true }), [], "no Finesse weapon held");
  assert.deepEqual(hitReactions({ ready: ["deflect-attacks"] }, { damageTypes: ["fire"] }), []);
  assert.equal(hitReactions({ ready: ["deflect-attacks"] }, { damageTypes: ["fire", "piercing"] }).length, 1);
  assert.equal(hitReactions({ ready: ["deflect-attacks"] }, { damageTypes: [] }).length, 1, "unknown damage: still reminded");
});

test("a hit on a player's creature with Shield ready whispers that player once, through the chat hook", async () => {
  const w = world();
  Hooks.callAll("createChatMessage", w.card, {}, "gm");
  await w.env.settle();
  const out = sent();
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].whisper, ["p1"]);
  assert.deepEqual(out[0].getFlag("table-check", "reaction").keys, ["shield"]);
  assert.match(out[0].content, /reaction\.shieldMiss/, "14 against AC 12 + 5 would miss");
});

test("no reminder on a miss, with no slot left, for an unprepared Shield, or with the setting off", async () => {
  assert.equal(remindersFor(world({ roll: { total: 11 } }).card).length, 0, "miss");
  assert.equal(remindersFor(world({ system: slots(0) }).card).length, 0, "no slot");
  assert.equal(remindersFor(world({ items: [shield({ prepared: 0 })] }).card).length, 0, "not prepared");
  assert.equal(remindersFor(world({ items: [shield({ uses: { max: 1, value: 1 } })], system: slots(0) }).card).length, 1, "own use left");
  const w = world();
  w.env.store.set("table-check.reactionReminder", false);
  assert.equal((await remind(w.card)).length, 0);
  assert.equal(sent().length, 0);
});

test("a pact slot counts, a feature with its uses spent does not", () => {
  const info = reactionInfo(world({ items: [shield({ method: "pact" }), { name: "Uncanny Dodge", type: "feat", system: { uses: { max: 1, value: 0 } } }], system: { spells: { pact: { value: 1, level: 3 } } } }).wizard);
  assert.deepEqual(info.ready, ["shield"]);
});

test("a player who cannot see the attack card is not told; the GM is", async () => {
  const w = world({ whisper: ["gm"] });
  await remind(w.card);
  const out = sent();
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].whisper, ["gm"]);
  assert.match(out[0].content, /reaction\.askPlayer/);
});

test("only the active GM sends, and a creature with no player owner gets nothing", async () => {
  const w = world();
  w.env.setUser("p1");
  assert.equal((await remind(w.card)).length, 0, "a player's browser sends nothing");
  w.env.setUser("gm");
  await w.wizard.update({ "ownership.-=p1": null });
  assert.equal((await remind(w.card)).length, 0);
});

test("a failure in the reminder reaches the logger and stops nothing", async () => {
  const w = world();
  w.card.getAssociatedActivity = () => { throw new Error("boom"); };
  Hooks.callAll("createChatMessage", w.card, {}, "gm");
  await w.env.settle();
  assert.ok(w.env.logged.some(e => e.level === "error" && /reaction reminder/.test(e.message ?? e.msg ?? JSON.stringify(e))), "error logged");
});
