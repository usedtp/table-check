// GM strip on usage, attack and damage cards (scripts/cards.mjs): warnings, the last retarget, report buttons.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { registerCards } = await import("../scripts/cards.mjs");

let env, card;
/** Card HTML as dnd5e hands it to renderChatMessageHTML; `inserted` is what Table Check put before the content. */
function html({ hasBar = false } = {}) {
  const h = { inserted: null };
  const content = { before: el => { h.inserted = el; } };
  h.querySelector = sel => (sel === ".message-content" ? content : sel === ".tchk-bar" && hasBar ? {} : null);
  return h;
}
function render(message = card, h = html()) {
  Hooks.callAll("renderChatMessageHTML", message, h);
  return h.inserted;
}

beforeEach(() => {
  env = setup();
  registerCards();
  const fighter = env.actor({ name: "Fighter", owners: ["p1"] });
  card = env.card({ type: "attack", author: "p1", caster: fighter, activity: { type: "attack" } });
});

test("the GM sees friendly fire warnings, marked player confirmed", async () => {
  await card.setFlag("table-check", "warnings", [{ code: "friendlyFire", names: ["Ally"] }]);
  await card.setFlag("table-check", "confirmed", true);
  const el = render();
  assert.match(el.className, /tchk-bar tchk-warn/);
  assert.match(el.innerHTML, /TCHK\.card\.friendlyFire/);
  assert.match(el.innerHTML, /TCHK\.card\.confirmed/);
  assert.match(el.innerHTML, /<li>TCHK\.warn\.friendlyFire<\/li>/);
});

test("warnings other than friendly fire get the plain heading", async () => {
  await card.setFlag("table-check", "warnings", [{ code: "tooMany", names: ["Goblin"], count: 1 }]);
  const el = render();
  assert.match(el.innerHTML, /TCHK\.card\.check/);
  assert.doesNotMatch(el.innerHTML, /TCHK\.card\.confirmed/);
});

test("with warnings for players only, the GM strip has buttons but no warnings", async () => {
  env.store.set("table-check.warnMode", "player");
  await card.setFlag("table-check", "warnings", [{ code: "friendlyFire", names: ["Ally"] }]);
  const el = render();
  assert.equal(el.className, "tchk-bar");
  assert.doesNotMatch(el.innerHTML, /tchk-list/);
  assert.match(el.innerHTML, /data-tchk="retarget"/);
});

test("the last retarget and its notes are shown, escaped", async () => {
  await card.setFlag("table-check", "retarget", { from: ["Ally"], to: [], notes: ["<b>moved</b>"] });
  const el = render();
  assert.match(el.innerHTML, /TCHK\.card\.retargeted/);
  assert.match(el.innerHTML, /<li>&lt;b&gt;moved&lt;\/b&gt;<\/li>/);
});

test("players get no strip", () => {
  env.setUser("p1");
  assert.equal(render(), null);
});

test("no strip on other card types, on cards with no activity, or twice", () => {
  const plain = env.card({ type: "base", author: "p1" });
  plain.getAssociatedActivity = () => ({ type: "attack" });
  assert.equal(render(plain), null);
  assert.equal(render(env.card({ type: "attack", author: "p1" })), null);
  assert.equal(render(card, html({ hasBar: true })), null);
});

test("Error and Unclear open a report about the card", () => {
  const el = render();
  el.click('[data-tchk="error"]');
  el.click('[data-tchk="unclear"]');
  const reports = env.logged.filter(l => l.module === "table-check" && l.level === "report");
  assert.deepEqual(reports.map(r => r.msg), ["error", "unclear"]);
  assert.equal(reports[0].data.messageId, card.id);
});

test("a render that throws is logged, not passed on", () => {
  Hooks.callAll("renderChatMessageHTML", card, { querySelector: () => { throw new Error("bad html"); } });
  assert.ok(env.logged.some(l => l.module === "table-check" && l.level === "error" && l.msg === "card render failed"));
});

test("Retarget with nothing targeted opens the token list for this card", async () => {
  const map = env.scene({ name: "Map" });
  env.view(map);
  env.tokenOn(map, env.actor({ name: "Goblin", type: "npc" }), { disposition: -1 });
  const el = render();
  el.click('[data-tchk="retarget"]');
  await env.settle();
  assert.equal(env.dialogs.length, 1, "token list opened");
  assert.ok(env.notes.some(n => n.type === "warning" && n.message === "TCHK.retarget.noTargets"), "closed list: nothing changed, the GM is told");
});
