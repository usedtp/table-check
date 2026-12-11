// TC-16: the target list must not tell players a token's side is Secret, or list creatures they cannot see.
import { test } from "node:test";
import assert from "node:assert/strict";
import { shownDisposition, listable } from "../scripts/picker.mjs";

const tok = (o = {}) => ({ uuid: o.uuid ?? "T.x", hidden: false, actor: { system: { attributes: { hp: { value: 5 } } } }, object: { isVisible: true }, ...o });

test("players see Secret as Hostile; the GM sees Secret", () => {
  assert.equal(shownDisposition(-2, false), -1);
  assert.equal(shownDisposition(-2, true), -2);
  assert.equal(shownDisposition(1, false), 1);
  assert.equal(shownDisposition(undefined, false), 0);
});

test("players: only tokens their vision shows now", () => {
  const none = new Set();
  assert.equal(listable(tok(), none, false), true);
  assert.equal(listable(tok({ object: { isVisible: false } }), none, false), false);
  assert.equal(listable(tok({ object: null }), none, false), false, "token on a scene the player is not viewing");
  assert.equal(listable(tok({ hidden: true }), none, false), false);
  assert.equal(listable(tok({ object: null, uuid: "T.t" }), new Set(["T.t"]), false), true, "already targeted stays listed");
});

test("GM: every creature that is not hidden; never props without HP", () => {
  assert.equal(listable(tok({ object: null }), new Set(), true), true);
  assert.equal(listable(tok({ hidden: true }), new Set(), true), false);
  assert.equal(listable(tok({ actor: { system: { attributes: {} } } }), new Set(), true), false);
});
