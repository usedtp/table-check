import assert from "node:assert/strict";

const folder = { name: "usedtp self-test" };
globalThis.game = { actors: { get: () => null }, scenes: { get: id => scenes[id] } };
const scenes = { other: { folder }, bench: { folder, flags: { "usedtp-testbench": { module: "table-check" } } } };

const { isSelfTestActor, isSelfTest } = await import("../scripts/world.mjs");
const { scenarios } = await import("../scripts/scenarios.mjs");
const bench = await import("../scripts/scenarios.mjs");

const actor = module => ({ folder, flags: module ? { "usedtp-testbench": { module } } : {} });
assert.equal(isSelfTestActor(actor()), true, "self-test actors are skipped");
assert.equal(isSelfTestActor(actor("light-cantrip")), true, "another module's scenario is skipped");
assert.equal(isSelfTestActor(actor("table-check")), false, "our own scenario is checked");
assert.equal(isSelfTest({ speaker: { scene: "other" } }), true);
assert.equal(isSelfTest({ speaker: { scene: "bench" }, getAssociatedActor: () => actor("table-check") }), false);

assert.equal(scenarios.length, 3);
for (const s of bench.scenarios) {
  assert.ok(s.id && s.title && typeof s.setup === "function");
  for (const step of s.steps) assert.ok(step.id && step.instruction && step.expected, `${s.id}/${step.id}`);
}
const noCards = { cards: () => [] };
assert.equal(scenarios[0].steps[1].check({}, noCards).ok, false, "check fails before the roll");
console.log("scenarios: passed");
