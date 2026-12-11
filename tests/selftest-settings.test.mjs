// TC-19: the self-test's setting values stay in this browser's memory; no world setting is written.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";
import { cfg, withTestSettings, promptPlayers } from "../scripts/settings.mjs";

test("test values win while set, nothing is written, and they go away after a throw", async () => {
  setup();
  const writes = [];
  game.settings.set = async (...a) => { writes.push(a); };
  assert.equal(cfg.warnMode, "both");
  await withTestSettings({ warnMode: "gm", outOfRange: true }, async () => {
    assert.equal(cfg.warnMode, "gm");
    assert.equal(promptPlayers(), false);
  });
  assert.equal(cfg.warnMode, "both");
  await assert.rejects(withTestSettings({ warnMode: "off" }, async () => { throw new Error("step failed"); }));
  assert.equal(cfg.warnMode, "both");
  assert.deepEqual(writes, []);
});
