// The live self-test's outline, run with a runner that records each feature and does not run it: which features
// exist and in what order, which steps each has (recorded, not run), the test settings during a run, and what is
// put back after it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { suite } = await import("../scripts/selftest.mjs");
const { cfg } = await import("../scripts/settings.mjs");
const { ownTest } = await import("../scripts/world.mjs");
const { timing } = await import("../scripts/todo.mjs");

function runner() {
  const doc = () => ({ id: "x", items: { get: () => ({ system: { activities: [] } }) }, update: async () => {} });
  const seen = { features: [], steps: {}, settings: null, skipped: null, ownTest: null };
  let current = null;
  const t = {
    scene: async () => ({}), actor: async () => doc(), token: async () => doc(), items: async () => [doc()], fixDice() {},
    skip: reason => { seen.skipped = reason; },
    step: async name => { seen.steps[current].push(name); },
    feature: async (name, fn) => {
      seen.features.push(name);
      current = name;
      seen.steps[name] = [];
      await fn();
      seen.settings ??= { warnMode: cfg.warnMode, advantageChange: cfg.advantageChange, outOfRange: cfg.outOfRange };
      seen.ownTest ??= ownTest.on;
    }
  };
  return { t, seen };
}

test("the self-test has its features in order, runs them on test settings, and puts everything back", async () => {
  const env = setup();
  env.packs(["dnd5e.equipment24", "dnd5e.classes24", "dnd5e.spells24"]);
  const before = { ...timing };
  const { t, seen } = runner();
  await suite(t);
  assert.deepEqual(seen.features, ["warnings", "retarget", "advantage", "reactions", "levels", "dispositions", "todo", "effects", "picker", "fixtures"]);
  assert.deepEqual(seen.settings, { warnMode: "gm", advantageChange: "adjust", outOfRange: true });
  assert.equal(seen.ownTest, true, "its own cards count while it runs");
  assert.equal(ownTest.on, false);
  assert.deepEqual({ ...timing }, before, "timings put back");
  assert.equal(seen.skipped, null);
  for (const f of seen.features) assert.ok(seen.steps[f].length > 0, `${f} has steps`);
  assert.ok(seen.steps.warnings.some(n => /chosen mode is checked/.test(n)), "thrown mode step");
  assert.ok(seen.steps.warnings.some(n => /Total Cover/.test(n)), "cover step");
  assert.ok(seen.steps.warnings.some(n => /counts heights/.test(n)), "cover heights and hex step");
  assert.ok(seen.steps.advantage.some(n => /own Advantage/.test(n)), "attacker effect step");
});

test("with no dnd5e equipment compendium the self-test skips", async () => {
  const env = setup();
  env.packs([]);
  const { t, seen } = runner();
  await suite(t);
  assert.match(seen.skipped, /dnd5e\.equipment24/);
  assert.deepEqual(seen.features, []);
});
