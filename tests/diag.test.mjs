// scripts/diag.mjs is the usedtp Logger template (TC-14): it asks UsedtpLogger.forModule at every call.
// These tests set UsedtpLogger themselves: they test the adapter, not the module, so they do not use the world helper.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.UsedtpLogger = undefined;
const { log } = await import("../scripts/diag.mjs");

function fakeLogger() {
  const calls = [];
  const fake = {
    info: (m, d) => calls.push(["info", m, d]),
    error: (m, e, d) => calls.push(["error", m, e, d]),
    trace: () => [{ level: "info", msg: "ready" }]
  };
  return { calls, fake };
}

test("no logger: report says it was not saved", async () => {
  globalThis.UsedtpLogger = undefined;
  assert.equal(await log().report("error"), "not-saved");
});

test("no logger: empty trace", () => {
  globalThis.UsedtpLogger = undefined;
  assert.deepEqual(log().trace(), []);
});

test("no logger: guard returns the fallback", async () => {
  globalThis.UsedtpLogger = undefined;
  assert.equal(await log().guard("x", async () => { throw new Error("bad"); }, { fallback: 3 }), 3);
});

test("asks usedtp Logger for this module", () => {
  let asked = null;
  const { fake } = fakeLogger();
  globalThis.UsedtpLogger = { forModule: (id, opts) => { asked = [id, opts]; return fake; } };
  log().info("ready");
  assert.deepEqual(asked, ["table-check", { title: "Table Check" }]);
});

test("errors reach the logger", () => {
  const { calls, fake } = fakeLogger();
  globalThis.UsedtpLogger = { forModule: () => fake };
  const err = new Error("boom");
  log().error("fix failed", err, { card: "abc" });
  assert.deepEqual(calls.at(-1), ["error", "fix failed", err, { card: "abc" }]);
});

test("trace comes from the logger", () => {
  const { fake } = fakeLogger();
  globalThis.UsedtpLogger = { forModule: () => fake };
  assert.equal(log().trace()[0].msg, "ready");
});

test("no logger is kept from an earlier call", () => {
  const { fake } = fakeLogger();
  globalThis.UsedtpLogger = { forModule: () => fake };
  log().info("first");
  const calls = [];
  globalThis.UsedtpLogger = { forModule: () => ({ info: () => calls.push("other") }) };
  log().info("again");
  assert.deepEqual(calls, ["other"]);
});
