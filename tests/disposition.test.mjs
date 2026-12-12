// Disposition fixer (scripts/disposition.mjs): which tokens look wrong, the dialog, applying the fix, and the hooks
// that open it. Includes the 0.4.1 fix: the "also set each actor's default token" label is a real language key.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setup } from "./helpers/world.mjs";

const disp = await import("../scripts/disposition.mjs");
const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
const hasKey = key => key.split(".").reduce((o, k) => o?.[k], lang.TCHK) !== undefined;

// The module remembers scenes it showed (once per session), and the kit's ids repeat from one setup to the next:
// every scene here gets an id no other test uses.
let sceneN = 0;
const newScene = name => env.scene({ name, _id: `TestScene${String(++sceneN).padStart(7, "0")}` });

let env, scene, hero, heroTok, ogre, ogreTok, goblin, gobTok;
beforeEach(() => {
  env = setup();
  scene = newScene("Cave");
  env.view(scene);
  hero = env.actor({ name: "Hero", owners: ["p1"] });
  ogre = env.actor({ name: "Ogre", type: "npc" });
  goblin = env.actor({ name: "Goblin", type: "npc" });
  heroTok = env.tokenOn(scene, hero, { disposition: -1 });
  ogreTok = env.tokenOn(scene, ogre, { disposition: 0 });
  gobTok = env.tokenOn(scene, goblin, { disposition: -1 });
});

async function fight(...tokens) {
  const c = await Combat.create({ active: true });
  await c.createEmbeddedDocuments("Combatant", tokens.map(t => ({ tokenId: t.id, sceneId: scene.id, actorId: t.actorId })));
  return c;
}
const row = (rows, tok) => rows.find(r => r.token.id === tok.id);
/** The dialog's Apply button with a form whose selects hold values (token id → disposition). */
const pressApply = (values, prototype = false) => opts => {
  const elements = { prototype: { checked: prototype } };
  for (const [id, v] of Object.entries(values)) elements[`d-${id}`] = { value: String(v) };
  return opts.buttons.find(b => b.action === "apply").callback(null, { form: { elements } });
};

test("a player-owned token that is not Friendly gets a Friendly suggestion", () => {
  const r = row(disp.scan(scene), heroTok);
  assert.deepEqual(r.suggestion, { to: 1, reason: "playerOwned" });
  assert.equal(r.playerOwned, true);
});

test("a Neutral monster out of combat is left alone", () => {
  assert.equal(row(disp.scan(scene), ogreTok).suggestion, null);
});

test("a Neutral monster in a combat on the scene gets a Hostile suggestion", async () => {
  await fight(ogreTok);
  const r = row(disp.scan(scene), ogreTok);
  assert.equal(r.inCombat, true);
  assert.deepEqual(r.suggestion, { to: -1, reason: "neutralInCombat" });
});

test("no scene: nothing to scan", () => {
  canvas.scene = null;
  assert.deepEqual(disp.scan(), []);
});

test("apply changes only the tokens whose value differs, and says how many", async () => {
  const rows = disp.scan(scene);
  const n = await disp.apply(scene, rows, { values: { [heroTok.id]: 1, [ogreTok.id]: 0, [gobTok.id]: -1 }, prototype: false });
  assert.equal(n, 1);
  assert.equal(heroTok.disposition, 1);
  assert.equal(ogreTok.disposition, 0);
  assert.ok(env.notes.some(x => x.message === "TCHK.disp.done"));
});

test("apply with the default-token box ticked sets each changed actor's prototype token", async () => {
  await disp.apply(scene, disp.scan(scene), { values: { [heroTok.id]: 1, [ogreTok.id]: -1 }, prototype: true });
  assert.equal(hero.prototypeToken.disposition, 1);
  assert.equal(ogre.prototypeToken.disposition, -1);
  assert.equal(goblin.prototypeToken?.disposition, undefined, "unchanged token: actor untouched");
});

test("apply with nothing changed writes nothing", async () => {
  const before = env.updates.length;
  assert.equal(await disp.apply(scene, disp.scan(scene), { values: { [heroTok.id]: -1 }, prototype: true }), 0);
  assert.equal(env.updates.length, before);
});

test("an empty scene: the dialog says so and does not open", async () => {
  const empty = newScene("Empty");
  assert.equal(await disp.openDialog(empty), null);
  assert.equal(env.dialogs.length, 0);
  assert.ok(env.notes.some(x => x.message === "TCHK.disp.none"));
});

test("every text in the dialog is a real language key, the default-token label included (fixed in 0.4.1)", async () => {
  env.dialogAnswers.push(null);
  await disp.openDialog(scene);
  const [{ options: opts }] = env.dialogs;
  const keys = [...new Set([...opts.content.matchAll(/TCHK\.[\w.-]+/g)].map(m => m[0].slice(5)))];
  assert.ok(keys.includes("disp.alsoDefault"), keys.join(","));
  for (const k of [...keys, "disp.title", "disp.apply", "disp.cancel"]) assert.ok(hasKey(k), `missing TCHK.${k}`);
  assert.match(opts.content, /<input type="checkbox" name="prototype" checked>/);
});

test("rows that look wrong come first, with their suggestion selected", async () => {
  env.dialogAnswers.push(null);
  await disp.openDialog(scene);
  const html = env.dialogs[0].options.content;
  assert.ok(html.indexOf("Hero") < html.indexOf("Goblin") && html.indexOf("Hero") < html.indexOf("Ogre"), "Hero row first");
  assert.match(html, new RegExp(`name="d-${heroTok.id}">[^]*?<option value="1" selected>`));
});

test("only problems: the dialog lists only rows with a suggestion", async () => {
  env.dialogAnswers.push(null);
  await disp.openDialog(scene, { onlyProblems: true });
  const html = env.dialogs[0].options.content;
  assert.ok(html.includes("Hero") && !html.includes("Ogre") && !html.includes("Goblin"));
});

test("Apply in the dialog fixes the tokens from the form", async () => {
  env.dialogAnswers.push(pressApply({ [heroTok.id]: 1, [ogreTok.id]: 0, [gobTok.id]: -1 }, true));
  assert.equal(await disp.openDialog(scene), 1);
  assert.equal(heroTok.disposition, 1);
  assert.equal(hero.prototypeToken.disposition, 1);
});

test("closing the dialog changes nothing", async () => {
  env.dialogAnswers.push(null);
  assert.equal(await disp.openDialog(scene), null);
  assert.equal(heroTok.disposition, -1);
});

test("Tick all and Set ticked rows change every ticked select", async () => {
  // KIT-GAP: no DOM. A root with the dialog's controls, enough for the render callback.
  const listeners = {};
  const ticks = [heroTok, ogreTok].map(t => ({ checked: false, dataset: { token: t.id } }));
  const selects = { [heroTok.id]: { value: "-1" }, [ogreTok.id]: { value: "0" } };
  const root = {
    querySelectorAll: sel => (sel === "input.tchk-tick" ? ticks : []),
    querySelector: sel => {
      if (sel === "input.tchk-tick-all") return { addEventListener: (_t, fn) => { listeners.all = fn; } };
      if (sel === "button.tchk-bulk-set") return { addEventListener: (_t, fn) => { listeners.set = fn; } };
      if (sel === "select.tchk-bulk-value") return { value: "-2" };
      const m = sel.match(/select\[name="d-(.+)"\]/);
      return m ? selects[m[1]] : null;
    }
  };
  env.dialogAnswers.push(opts => { opts.render(null, { element: root }); return null; });
  await disp.openDialog(scene);
  listeners.all({ target: { checked: true } });
  assert.deepEqual(ticks.map(t => t.checked), [true, true]);
  ticks[1].checked = false;
  listeners.set({ preventDefault() {} });
  assert.deepEqual([selects[heroTok.id].value, selects[ogreTok.id].value], ["-2", "0"]);
});

test("opening a scene with a problem shows the fixer to the GM once per session", async () => {
  disp.registerDisposition();
  const s = newScene("Keep");
  env.tokenOn(s, hero, { disposition: -1 });
  env.dialogAnswers.push(null);
  Hooks.callAll("canvasReady", { scene: s });
  await env.settle();
  Hooks.callAll("canvasReady", { scene: s });
  await env.settle();
  assert.equal(env.dialogs.length, 1);
});

test("opening a scene: players, the off setting, a clean scene and a self-test scene get no fixer", async () => {
  disp.registerDisposition();
  const fresh = () => { const s = newScene("S"); env.tokenOn(s, hero, { disposition: -1 }); return s; };
  env.setUser("p1");
  Hooks.callAll("canvasReady", { scene: fresh() });
  env.setUser("gm");
  const clean = newScene("Clean");
  env.tokenOn(clean, ogre, { disposition: 0 });
  Hooks.callAll("canvasReady", { scene: clean });
  const sandbox = fresh();
  UsedtpLogger.selfTest.isSandbox = doc => doc === sandbox;
  Hooks.callAll("canvasReady", { scene: sandbox });
  env.store.set("table-check.dispositionOnScene", "off");
  Hooks.callAll("canvasReady", { scene: fresh() });
  await env.settle();
  assert.equal(env.dialogs.length, 0);
});

test("opening a scene with Always: the fixer opens on a clean scene too", async () => {
  disp.registerDisposition();
  env.store.set("table-check.dispositionOnScene", "always");
  const clean = newScene("Clean");
  env.tokenOn(clean, ogre, { disposition: 0 });
  env.dialogAnswers.push(null);
  Hooks.callAll("canvasReady", { scene: clean });
  await env.settle();
  assert.equal(env.dialogs.length, 1);
});

test("combat start with a wrong token in the fight warns the GM and lists only the problems", async () => {
  disp.registerDisposition();
  const c = await fight(ogreTok);
  env.dialogAnswers.push(null);
  Hooks.callAll("combatStart", c);
  await env.settle();
  assert.ok(env.notes.some(x => x.type === "warning" && x.message === "TCHK.disp.combatWarn"));
  const html = env.dialogs[0].options.content;
  assert.ok(html.includes("Ogre") && !html.includes("Goblin"));
});

test("combat start: no warning when the fight looks right or the setting is off", async () => {
  disp.registerDisposition();
  const c = await fight(gobTok);
  Hooks.callAll("combatStart", c);
  env.store.set("table-check.dispositionOnCombat", false);
  const c2 = await fight(ogreTok);
  Hooks.callAll("combatStart", c2);
  await env.settle();
  assert.equal(env.dialogs.length, 0);
});

test("the token controls get a disposition button for the GM only, and it opens the fixer", async () => {
  disp.registerDisposition();
  const controls = { tokens: { tools: { select: {} } } };
  env.setUser("p1");
  Hooks.callAll("getSceneControlButtons", controls);
  assert.equal(controls.tokens.tools.tchkDisposition, undefined);
  env.setUser("gm");
  Hooks.callAll("getSceneControlButtons", controls);
  const tool = controls.tokens.tools.tchkDisposition;
  assert.equal(tool.title, "TCHK.disp.title");
  assert.ok(hasKey("disp.title"));
  env.dialogAnswers.push(null);
  await tool.onChange();
  assert.equal(env.dialogs.length, 1);
});
