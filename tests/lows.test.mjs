// Item 24 lows: TC-11 (cheap checks, one flag writer, idle to-do recheck) and TC-13 (one helper set, logger sandbox).
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const effects = await import("../scripts/effects.mjs");
const todo = await import("../scripts/todo.mjs");
const world = await import("../scripts/world.mjs");

let env, caster, ally, card;
// Fake setTimeout: the apply box marks cards and the effect hooks refresh boxes on timers.
beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  env = setup();
  caster = env.actor({ name: "Cleric", owners: ["p1"] });
  ally = env.actor({ name: "Fighter", owners: ["p2"] });
  const bless = env.template("Bless");
  effects.registerApply();
  const activity = { type: "utility", effects: [{ effect: bless }], target: { affects: { type: "ally" } }, range: { units: "30" }, item: { name: "Bless" } };
  card = env.card({ author: "p1", caster, activity, targets: [env.token(ally)] });
  await effects.apply(card, [ally]);
  await env.settle();
  mock.timers.runAll(); // the box refresh the new effect started
});
afterEach(() => mock.timers.reset());

test("TC-11: only the active GM marks a card whose effects all landed, after the render", async () => {
  env.setUser("p1");
  assert.equal(effects.applyBox(card), null);
  mock.timers.tick(1);
  await env.settle();
  assert.equal(card.getFlag("table-check", "effectsApplied"), undefined, "the author does not write it");
  env.setUser("gm");
  assert.equal(effects.applyBox(card), null);
  assert.equal(card.getFlag("table-check", "effectsApplied"), undefined, "not written inside the render");
  mock.timers.tick(1);
  await env.settle();
  assert.equal(card.getFlag("table-check", "effectsApplied"), true, "written once the render returned");
});

test("TC-11: the to-do recheck does nothing while the list is empty", async () => {
  globalThis.document = undefined; // a redraw would throw here
  todo.recheck();
  mock.timers.tick(450);
  assert.deepEqual(todo.listItems(), []);
});

test("TC-13: self-test actors and scenes are found by usedtp Logger's sandbox check", () => {
  const actor = env.actor({ name: "Test Goblin", type: "npc" });
  assert.equal(world.isSelfTestActor(actor), false);
  actor.folder = { name: "usedtp self-test" };
  delete UsedtpLogger.selfTest; // a logger without the sandbox check
  assert.equal(world.isSelfTestActor(actor), true, "folder name when the logger has no check");
  const seen = [];
  UsedtpLogger.selfTest = { isSandbox: doc => { seen.push(doc); return doc === actor; } };
  actor.folder = null;
  assert.equal(world.isSelfTestActor(actor), true, "the logger's answer counts");
  assert.equal(world.inSandbox({ name: "usedtp self-test: other" }), false, "a scene name alone is not a sandbox");
  world.ownTest.on = true;
  assert.equal(world.isSelfTestActor(actor), false, "Table Check's own test runs its checks");
  world.ownTest.on = false;
  assert.ok(seen.includes(actor));
});

test("TC-13: one docFrom and hpOf", () => {
  assert.equal(world.docFrom(ally.uuid), ally);
  assert.equal(world.docFrom("Actor.nope"), null);
  assert.equal(world.docFrom(null), null);
  assert.deepEqual(world.hpOf(null), { value: 0, temp: 0, tempmax: 0, max: undefined });
});
