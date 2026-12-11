// Retarget and the to-do bar against the ledger (TC-2, TC-3, TC-4, TC-18).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { retarget } = await import("../scripts/retarget.mjs");
const { undoFor } = await import("../scripts/ledger.mjs");
const todo = await import("../scripts/todo.mjs");

let env, ally, goblin, allyTok, gobTok, card, applied;
const entry = (msg, before, after, multiplier = 1) => ({ msg, before: { value: before, temp: 0, tempmax: 0 }, after: { value: after, temp: 0, tempmax: 0 }, multiplier, amount: before - after, at: 1 });

beforeEach(() => {
  env = setup();
  applied = [];
  ally = env.actor({ name: "Ally", owners: ["p1"], hp: { value: 23, max: 30 } });
  goblin = env.actor({ name: "Goblin", type: "npc", hp: { value: 20, max: 20 } });
  allyTok = env.token(ally, { disposition: 1 });
  gobTok = env.token(goblin, { disposition: -1 });
  goblin.applyDamage = async (damages, options) => {
    applied.push({ damages, options });
    goblin.system.attributes.hp.value -= Math.floor(damages.reduce((a, d) => a + d.value, 0) * (options.multiplier ?? 1));
  };
  globalThis.dnd5e = { dice: { aggregateDamageRolls: rolls => rolls } };
  card = env.card({ type: "damage", author: "gm", targets: [allyTok] });
  card.rolls = [{ total: 7, options: { type: "slashing", properties: [] } }];
});

test("undo after healing stops at hit point maximum (TC-2)", async () => {
  ally.system.attributes.hp.value = 30;
  ally.flags = { "table-check": { ledger: [entry(card.id, 30, 23)] } };
  await undoFor(ally, [card.id]);
  assert.equal(ally.system.attributes.hp.value, 30, "not 37");
});

test("retarget undoes the ally and applies to the goblin at full multiplier, with a note (TC-18)", async () => {
  ally.flags = { "table-check": { ledger: [entry(card.id, 30, 26, 0.5)] } };
  ally.system.attributes.hp.value = 26;
  const record = await retarget(card, { tokens: [gobTok], ask: false });
  assert.equal(ally.system.attributes.hp.value, 30);
  assert.equal(applied.length, 1);
  assert.equal(applied[0].options.multiplier, 1);
  assert.equal(applied[0].options.origin, card);
  assert.ok(record.notes.includes("TCHK.note.multiplierReset"), JSON.stringify(record.notes));
  assert.deepEqual(card.system.targets.map(d => d.token), [gobTok.uuid]);
  assert.equal(record.failed, undefined);
});

test("a failure halfway still writes what was done on the card, then reports it (TC-3)", async () => {
  ally.flags = { "table-check": { ledger: [entry(card.id, 30, 23)] } };
  ally.update = async () => { throw new Error("refused"); };
  await assert.rejects(retarget(card, { tokens: [gobTok], ask: false }), /refused/);
  const record = card.flags["table-check"].retarget;
  assert.equal(record.failed, "undo");
  assert.ok(record.notes.includes("TCHK.note.failed"));
  assert.deepEqual(card.system.targets.map(d => d.token), [gobTok.uuid], "cards were moved before HP was touched");
  assert.equal(applied.length, 0, "nothing applied to the new target");
  assert.ok(env.logged.some(l => l.module === "table-check" && l.level === "error" && l.msg === "retarget failed"), "failure logged with its step");
});

test("to-do bar Apply passes the card as origin, so the ledger can record it (TC-4)", async () => {
  globalThis.document = fakeDocument();
  todo.timing.damage = 0;
  class DamageRoll { constructor() { this.total = 6; this.options = { type: "fire" }; } }
  const dmg = env.card({ type: "damage", author: "p1", targets: [gobTok] });
  dmg.isRoll = true;
  dmg.rolls = [new DamageRoll()];
  todo.onCreateMessage(dmg);
  await new Promise(r => setTimeout(r, 5));
  const item = todo.listItems().find(i => i.id === `dmg-${dmg.id}`);
  assert.ok(item, "to-do item made");
  await item.actions[1].run();
  assert.equal(applied[0].options.origin, dmg);
  assert.equal(applied[0].options.multiplier, 0.5);
  todo.removeItem(item.id);
});

function fakeDocument() {
  const el = () => ({ children: [], append(...c) { this.children.push(...c); }, replaceChildren() { this.children = []; }, addEventListener() {}, remove() {} });
  return { getElementById: () => null, createElement: el, body: el(), querySelector: () => null, querySelectorAll: () => [] };
}
