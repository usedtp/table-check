import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { entriesFor, undoFor } = await import("../scripts/ledger.mjs");

test("undoFor reverses recorded damage for the given cards and drops those entries", async () => {
  const env = setup();
  const a = env.actor({ name: "Goblin", hp: { value: 3, max: 10 } });
  a.flags = { "table-check": { ledger: [
    { msg: "m1", before: { value: 10, temp: 0, tempmax: 0 }, after: { value: 3, temp: 0, tempmax: 0 }, multiplier: 1, amount: 7, at: 1 },
    { msg: "m2", before: { value: 3, temp: 0, tempmax: 0 }, after: { value: 3, temp: 0, tempmax: 0 }, multiplier: 1, amount: 0, at: 2 }
  ] } };
  assert.equal(entriesFor(a, ["m1"]).length, 1);
  const res = await undoFor(a, ["m1"]);
  assert.equal(res.change, 7);
  assert.equal(a.system.attributes.hp.value, 10);
  assert.deepEqual(a.flags["table-check"].ledger.map(e => e.msg), ["m2"]);
});

test("undoFor returns null when nothing was recorded", async () => {
  const env = setup();
  const a = env.actor({ name: "Goblin" });
  assert.equal(await undoFor(a, ["m1"]), null);
});
