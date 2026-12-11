// usedtp Test Bench scenarios, and which self-test documents Table Check skips.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { isSelfTestActor, isSelfTest } = await import("../scripts/world.mjs");
const { scenarios } = await import("../scripts/scenarios.mjs");

test("self-test documents are skipped, except a Test Bench scenario made for Table Check", () => {
  const env = setup();
  delete UsedtpLogger.selfTest; // the folder-name check, as with a logger that has no sandbox check
  const folder = { name: "usedtp self-test" };
  const actor = module => {
    const a = env.actor({ name: "Test Goblin", type: "npc" });
    a.folder = folder;
    if (module) a.flags["usedtp-testbench"] = { module };
    return a;
  };
  const other = env.scene({ name: "Other", view: false });
  other.folder = folder;
  const bench = env.scene({ name: "Bench", view: false, flags: { "usedtp-testbench": { module: "table-check" } } });
  bench.folder = folder;

  assert.equal(isSelfTestActor(actor()), true, "self-test actors are skipped");
  assert.equal(isSelfTestActor(actor("light-cantrip")), true, "another module's scenario is skipped");
  assert.equal(isSelfTestActor(actor("table-check")), false, "our own scenario is checked");
  assert.equal(isSelfTest({ speaker: { scene: other.id } }), true, "a card on a self-test scene is skipped");
  assert.equal(isSelfTest({ speaker: { scene: bench.id }, getAssociatedActor: () => actor("table-check") }), false, "a card on our bench is checked");
});

test("every scenario has an id, a title, a setup and complete steps", () => {
  assert.equal(scenarios.length, 3);
  for (const s of scenarios) {
    assert.ok(s.id && s.title && typeof s.setup === "function", s.id);
    for (const step of s.steps) assert.ok(step.id && step.instruction && step.expected, `${s.id}/${step.id}`);
  }
});

test("the first scenario's roll step fails before the roll", () => {
  assert.equal(scenarios[0].steps[1].check({}, { cards: () => [] }).ok, false);
});
