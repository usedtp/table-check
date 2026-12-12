// Module start (scripts/main.mjs): init registers settings, the api and the hooks; ready registers the self-test
// and, when usedtp Test Bench is on, the scenarios. main.mjs hooks in on import, so each test imports a fresh copy.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

let env, n = 0;
const start = async () => {
  await import(`../scripts/main.mjs?copy=${++n}`);
  Hooks.callAll("init");
  Hooks.callAll("ready");
  await env.settle();
};
const errors = () => env.logged.filter(l => l.module === "table-check" && l.level === "error").map(l => l.msg);

beforeEach(() => {
  env = setup();
  delete globalThis.TestBench;
});

test("init puts the api on the module and the card hooks in place", async () => {
  await start();
  const api = game.modules.get("table-check").api;
  assert.equal(typeof api, "object");
  assert.ok(Object.keys(api).length > 0);
  const card = env.card({ type: "attack", author: "p1", caster: env.actor({ name: "Fighter", owners: ["p1"] }), activity: { type: "attack" } });
  let inserted = null;
  const content = { before: el => { inserted = el; } };
  Hooks.callAll("renderChatMessageHTML", card, { querySelector: sel => (sel === ".message-content" ? content : null) });
  assert.ok(inserted, "GM strip drawn: registerCards ran at init");
});

test("ready logs ready and registers the live self-test", async () => {
  await start();
  assert.ok(env.logged.some(l => l.module === "table-check" && l.level === "info" && l.msg === "ready"));
  const suite = env.selfTests.find(s => s.moduleId === "table-check");
  assert.ok(suite, "self-test registered");
  assert.equal(typeof suite.fn, "function");
  assert.equal(suite.options.title, "Table Check");
  assert.deepEqual(errors(), []);
});

test("ready gives usedtp Test Bench the scenarios when it is on", async () => {
  const got = [];
  globalThis.TestBench = { register: (id, s) => got.push([id, s]) };
  await start();
  assert.equal(got.length, 1);
  assert.equal(got[0][0], "table-check");
  assert.ok(got[0][1], "scenarios handed over");
});

test("a failing Test Bench or self-test register is logged and the module still starts", async () => {
  globalThis.TestBench = { register: () => { throw new Error("bench down"); } };
  UsedtpLogger.selfTest.register = () => { throw new Error("runner down"); };
  await start();
  assert.deepEqual(errors().sort(), ["scenario register failed", "self-test register failed"]);
  assert.ok(env.logged.some(l => l.module === "table-check" && l.msg === "ready"));
});
