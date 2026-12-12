// The live self-test's outline, run with a runner that records each feature and does not run it: which features
// exist and in what order, the test settings during a run, and what is put back after it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { suite } = await import("../scripts/selftest.mjs");
const { cfg } = await import("../scripts/settings.mjs");
const { ownTest } = await import("../scripts/world.mjs");
const { timing } = await import("../scripts/todo.mjs");

function runner() {
  const doc = () => ({ id: "x", items: { get: () => ({ system: { activities: [] } }) }, update: async () => {} });
  const seen = { features: [], settings: null, skipped: null, ownTest: null };
  const t = {
    scene: async () => ({}), actor: async () => doc(), token: async () => doc(), items: async () => [doc()], fixDice() {},
    skip: reason => { seen.skipped = reason; },
    feature: async name => {
      seen.features.push(name);
      seen.settings ??= { warnMode: cfg.warnMode, advantageChange: cfg.advantageChange, outOfRange: cfg.outOfRange };
      seen.ownTest ??= ownTest.on;
    }
  };
  return { t, seen };
}

test("the self-test has its features in order, runs them on test settings, and puts everything back", async () => {
  const env = setup();
  env.packs(["dnd5e.equipment24"]);
  const before = { ...timing };
  const { t, seen } = runner();
  await suite(t);
  assert.deepEqual(seen.features, ["warnings", "retarget", "advantage", "reactions", "dispositions", "todo", "effects", "picker", "fixtures"]);
  assert.deepEqual(seen.settings, { warnMode: "gm", advantageChange: "adjust", outOfRange: true });
  assert.equal(seen.ownTest, true, "its own cards count while it runs");
  assert.equal(ownTest.on, false);
  assert.deepEqual({ ...timing }, before, "timings put back");
  assert.equal(seen.skipped, null);
});

test("with no dnd5e equipment compendium the self-test skips", async () => {
  const env = setup();
  env.packs([]);
  const { t, seen } = runner();
  await suite(t);
  assert.match(seen.skipped, /dnd5e\.equipment24/);
  assert.deepEqual(seen.features, []);
});
