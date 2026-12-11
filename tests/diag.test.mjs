// scripts/diag.mjs is the usedtp Logger 1.9.0 template (TC-14): it asks UsedtpLogger.forModule at every call.
import assert from "node:assert/strict";

const calls = [];
const fake = {
  info: (m, d) => calls.push(["info", m, d]),
  error: (m, e, d) => calls.push(["error", m, e, d]),
  trace: () => [{ level: "info", msg: "ready" }]
};
let asked = null;
globalThis.UsedtpLogger = undefined;
const { log } = await import("../scripts/diag.mjs");

assert.equal(await log().report("error"), "not-saved", "no logger: report says it was not saved");
assert.deepEqual(log().trace(), [], "no logger: empty trace");
assert.equal(await log().guard("x", async () => { throw new Error("bad"); }, { fallback: 3 }), 3, "no logger: guard returns the fallback");

globalThis.UsedtpLogger = { forModule: (id, opts) => { asked = [id, opts]; return fake; } };
log().info("ready");
assert.deepEqual(asked, ["table-check", { title: "Table Check" }], "asks usedtp Logger for this module");
const err = new Error("boom");
log().error("fix failed", err, { card: "abc" });
assert.deepEqual(calls.at(-1), ["error", "fix failed", err, { card: "abc" }], "errors reach the logger");
assert.equal(log().trace()[0].msg, "ready", "trace comes from the logger");

const other = { info: () => calls.push(["other"]) };
globalThis.UsedtpLogger = { forModule: () => other };
log().info("again");
assert.deepEqual(calls.at(-1), ["other"], "no logger is kept from an earlier call");
console.log("diag: 8 checks passed");
