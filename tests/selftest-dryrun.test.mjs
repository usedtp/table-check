// TC-9: the shared dry run loads this commit's settings and api, then its suite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

test("dryRunSetup sets this commit's api and returns the suite", async () => {
  setup();
  const mod = { id: "table-check" };
  const get = game.modules.get;
  game.modules.get = id => (id === "table-check" ? mod : get(id));
  const { dryRunSetup, suite } = await import("../scripts/selftest.mjs");
  const { api } = await import("../scripts/api.mjs");
  const out = await dryRunSetup();
  assert.equal(out.suite, suite);
  assert.equal(out.title, "Table Check");
  assert.equal(mod.api, api);
  assert.equal(typeof game.settings.get("table-check", "warnMode"), "string", "settings registered");
});
