// Advantage from the attacker (list item 13): the attacker's own conditions and dnd5e effects count for every target,
// so Retarget can tell where the rolled Advantage or Disadvantage came from in more cases.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { attackerModes, combineModes, targetModes, newMode, ADV, DIS, NORMAL } = await import("../scripts/rules.mjs");
const { ownModes, effectModes } = await import("../scripts/world.mjs");

test("PHB: a Blinded, Poisoned, Prone, Restrained or Frightened attacker has Disadvantage; an Invisible one Advantage", () => {
  for (const s of ["blinded", "poisoned", "prone", "restrained", "frightened"]) assert.deepEqual(attackerModes([s]).dis, [`attacker ${s}`]);
  assert.deepEqual(attackerModes(["invisible"]).adv, ["attacker invisible"]);
  assert.deepEqual(attackerModes(["grappled", "deafened"]), { adv: [], dis: [], autoCrit: [] });
});

test("an attacker's effect from dnd5e adds Advantage or Disadvantage", () => {
  assert.deepEqual(attackerModes([], { adv: true }).adv, ["attacker effect"]);
  assert.deepEqual(attackerModes([], { dis: true }).dis, ["attacker effect"]);
});

test("Reckless attacker, old target Prone at range: rolled Normal is explained, and a new target gives Advantage", () => {
  const own = attackerModes([], { adv: true });
  const old = combineModes(own, targetModes(["prone"], 30));
  const fresh = combineModes(own, targetModes([], 30));
  assert.deepEqual(newMode(NORMAL, old, fresh), { mode: ADV, sure: true });
  // Without the attacker's effect the Normal roll could not be explained: flag only.
  assert.equal(newMode(NORMAL, targetModes(["prone"], 30), targetModes([], 30)).sure, false);
});

test("a Poisoned attacker who rolled with Disadvantage keeps it on a plain new target", () => {
  const own = attackerModes(["poisoned"]);
  assert.deepEqual(newMode(DIS, combineModes(own, targetModes([], 5)), combineModes(own, targetModes([], 5))), { mode: DIS, sure: true });
  assert.deepEqual(newMode(DIS, combineModes(own, targetModes(["restrained"], 5)), combineModes(own, targetModes([], 5))), { mode: DIS, sure: false },
    "rolled Disadvantage against a Restrained target is not what the rules give: flag only");
});

test("ownModes reads the attacker's statuses and dnd5e's attack roll modes for the card's ability and mode", () => {
  const env = setup();
  env.dnd5eRollFields();
  const fighter = env.actor({ name: "Fighter", owners: ["p1"], statuses: ["prone"], system: { abilities: { str: { attack: { roll: { mode: 1 } } } } } });
  const tok = env.token(fighter);
  const activity = { type: "attack", actor: fighter, item: {}, getActionType: () => "mwak", getRollData: () => ({}) };
  const card = env.card({ type: "attack", activity, caster: fighter, targets: [] });
  card.system.ability = "str";
  assert.deepEqual(effectModes(card), { adv: true, dis: false });
  assert.deepEqual(ownModes(card, tok), { adv: ["attacker effect"], dis: ["attacker prone"], autoCrit: [] });
  card.system.ability = "dex";
  assert.deepEqual(effectModes(card), { adv: false, dis: false }, "a Strength-only effect does not count for a Dexterity attack");
});

test("without dnd5e's roll fields, or when they throw, only the attacker's statuses count", () => {
  const env = setup();
  delete globalThis.dnd5e;
  const fighter = env.actor({ name: "Fighter", statuses: ["invisible"] });
  const card = env.card({ type: "attack", activity: { type: "attack", actor: fighter, getActionType: () => "mwak" }, caster: fighter });
  assert.deepEqual(ownModes(card, env.token(fighter)).adv, ["attacker invisible"]);
  globalThis.dnd5e = { dataModels: { shared: { D20RollModificationField: { combineFields() { throw new Error("boom"); } } } } };
  assert.deepEqual(ownModes(card, null).adv, ["attacker invisible"]);
  delete globalThis.dnd5e;
});

// Retarget of an attack card: the attacker's own modes decide whether the rolled mode can be explained.
const { retarget } = await import("../scripts/retarget.mjs");
const { withTestSettings } = await import("../scripts/settings.mjs");

function attackScene({ statuses = [], system = {}, rolled = 0, oldStatuses = [] }) {
  const env = setup();
  env.dnd5eRollFields();
  const fighter = env.actor({ name: "Fighter", statuses, system });
  const tok = env.token(fighter);
  const old = env.actor({ name: "Old", type: "npc", statuses: oldStatuses });
  const goblin = env.actor({ name: "Goblin", type: "npc" });
  const oldTok = env.token(old, { disposition: -1 });
  const gobTok = env.token(goblin, { disposition: -1 });
  const activity = { type: "attack", actor: fighter, item: {}, getActionType: () => "mwak", getRollData: () => ({}) };
  const card = env.card({ type: "attack", author: "gm", activity, caster: fighter, targets: [oldTok] });
  card.system.ability = "str";
  card.getAssociatedToken = () => tok;
  // KIT-GAP (dnd5e): only the d20 result and the rolled mode matter to Retarget's mode check.
  card.rolls = [{ total: 15, options: { advantageMode: rolled }, d20: { results: [{ result: 11 }], options: {} }, toJSON() { return this; } }];
  return { env, card, gobTok };
}

test("Retarget: a Poisoned attacker who rolled Normal against a Restrained target gets Disadvantage on a plain new target", async () => {
  const { card, gobTok } = attackScene({ statuses: ["poisoned"], oldStatuses: ["restrained"] });
  const record = await withTestSettings({ advantageChange: "flag" }, () => retarget(card, { tokens: [gobTok], ask: false }));
  assert.ok(record.notes.includes("TCHK.note.modeFlag"), JSON.stringify(record.notes));
  assert.ok(!record.notes.includes("TCHK.note.modeUnsure"), "the Normal roll is explained by the attacker");
});

test("Retarget: an attacker's own Disadvantage effect explains a Normal roll against a Restrained target", async () => {
  const { card, gobTok } = attackScene({ oldStatuses: ["restrained"], system: { abilities: { str: { attack: { roll: { mode: -1 } } } } } });
  const record = await withTestSettings({ advantageChange: "flag" }, () => retarget(card, { tokens: [gobTok], ask: false }));
  assert.ok(record.notes.includes("TCHK.note.modeFlag"), JSON.stringify(record.notes));
});

test("Retarget without the attacker's effect cannot explain that Normal roll: flag only", async () => {
  const { card, gobTok } = attackScene({ oldStatuses: ["restrained"] });
  const record = await retarget(card, { tokens: [gobTok], ask: false });
  assert.ok(record.notes.includes("TCHK.note.modeUnsure"), JSON.stringify(record.notes));
});
