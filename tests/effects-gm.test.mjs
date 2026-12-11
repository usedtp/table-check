// TC-1: a player's Apply on creatures they don't own goes to the GM through usedtp Logger's GM helper,
// which names the real sender. The GM applies only for the card's author, to creatures the card is for.
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const effects = await import("../scripts/effects.mjs");

let env, caster, ally, enemy, bless;
// Fake setTimeout: applying an effect starts a 300 ms refresh of the apply boxes; no test waits on a real clock.
afterEach(() => mock.timers.reset());

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  env = setup();
  caster = env.actor({ name: "Cleric", owners: ["p1"] });
  ally = env.actor({ name: "Fighter", owners: ["p2"] });
  enemy = env.actor({ name: "Ogre", type: "npc" });
  bless = env.template("Bless");
  effects.registerApply();
});

const activity = (affects = "ally", range = "30") => ({ type: "utility", effects: [{ effect: bless }], target: { affects: { type: affects } }, range: { units: range }, item: { name: "Bless" } });
const blessCard = (o = {}) => env.card({ author: "p1", caster, activity: activity(), targets: [env.token(ally)], ...o });
const on = a => a.effects.filter(e => e.name === "Bless").length;

test("the card's author gets a target they don't own buffed by the GM", async () => {
  const card = blessCard();
  env.setUser("p1");
  const n = await effects.apply(card, [ally]);
  assert.equal(n, 1);
  assert.equal(on(ally), 1);
  assert.equal(env.createdEffects[0].by, "gm", "applied in the GM's browser");
});

test("a request for a creature that is not on the card is refused", async () => {
  const card = blessCard();
  env.setUser("p1");
  assert.equal(await effects.apply(card, [enemy]), 0);
  assert.equal(on(enemy), 0);
  assert.ok(env.notes.some(n => n.message === "TCHK.effects.refused"));
});

test("another player cannot use someone else's card", async () => {
  const card = blessCard();
  env.setUser("p2");
  const r = await UsedtpLogger.gm.request("table-check", "applyEffects", { message: card.id, actors: [ally.uuid] });
  assert.deepEqual(r, { ok: false, reason: "invalid" });
  assert.equal(on(ally), 0);
});

test("forged payloads are refused: unknown keys, a card the sender cannot see, an old card", async () => {
  env.setUser("p1");
  const card = blessCard();
  const ask = data => UsedtpLogger.gm.request("table-check", "applyEffects", data);
  assert.equal((await ask({ message: card.id, actors: [ally.uuid], from: "gm" })).reason, "invalid");
  assert.equal((await ask({ message: card.id, actors: [] })).reason, "invalid");
  assert.equal((await ask({ message: "../x", actors: [ally.uuid] })).reason, "invalid");
  const blind = blessCard({ blind: true });
  assert.equal((await ask({ message: blind.id, actors: [ally.uuid] })).reason, "invalid");
  const old = blessCard({ timestamp: Date.now() - 2 * 3600000 });
  assert.equal((await ask({ message: old.id, actors: [ally.uuid] })).reason, "invalid");
  assert.equal(on(ally), 0);
});

test("a socket message no longer applies anything", async () => {
  const card = blessCard();
  env.deliver("module.table-check", { action: "applyEffects", message: card.id, actors: [ally.uuid], from: "p1" });
  await env.settle();
  assert.equal(on(ally), 0);
});

test("a card with no targets: only the sender's own current targets", async () => {
  const card = env.card({ author: "p1", caster, activity: activity() });
  game.users.get("p1").targets = new Set([{ document: env.token(ally), actor: ally }]);
  env.setUser("p1");
  assert.equal(await effects.apply(card, [ally]), 1);
  assert.equal(await effects.apply(card, [enemy]), 0);
  assert.equal(on(enemy), 0);
});

test("Apply to caster on a touch spell with no targets", async () => {
  const card = env.card({ author: "p2", caster, activity: activity("ally", "touch") });
  env.setUser("p2");
  assert.equal(await effects.apply(card, [caster]), 1);
});

test("effect check off: the GM refuses", async () => {
  env.store.set("table-check.effectCheck", false);
  const card = blessCard();
  env.setUser("p1");
  assert.equal(await effects.apply(card, [ally]), 0);
});
