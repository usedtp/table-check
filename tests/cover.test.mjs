// Cover warning (list item 19): the corner method on a square grid, walls and creatures, shown to the GM on attack cards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { coverLevel, crosses } = await import("../scripts/rules.mjs");
const { coverFor, obstacle } = await import("../scripts/world.mjs");
const { coverWarnings, cardFlags } = await import("../scripts/check.mjs");

const sq = (col, row = 0) => ({ x: col * 100, y: row * 100, s: 100 });
const A = [sq(0)];
const T = [sq(3)];

test("crosses: a real crossing counts; touching an end or running alongside does not", () => {
  assert.equal(crosses([0, 50], [100, 50], [50, 0], [50, 100]), true);
  assert.equal(crosses([0, 50], [100, 50], [50, 50], [50, 100]), false, "ends on the line");
  assert.equal(crosses([0, 0], [100, 0], [0, 0], [200, 0]), false, "collinear");
});

test("no walls, no cover; a wall across the whole line is Total Cover", () => {
  assert.equal(coverLevel(A, T, []), "none");
  assert.equal(coverLevel(A, T, [[200, -100, 200, 200]]), "total");
});

test("a wall hiding the top half of the target is Half Cover; an arrow slit is Three-Quarters", () => {
  assert.equal(coverLevel(A, T, [[250, -100, 250, 50]]), "half");
  assert.equal(coverLevel(A, T, [[250, -100, 250, 45], [250, 55, 250, 200]]), "threeQuarters");
});

test("a wall drawn on the grid line beside both creatures gives no cover", () => {
  assert.equal(coverLevel(A, T, [[0, 0, 400, 0], [0, 100, 400, 100]]), "none");
});

test("the attacker's best corner counts: a wall only some corners see past is no cover", () => {
  // A short wall in front of the attacker's lower half: its top corners see the whole target.
  assert.equal(coverLevel(A, T, [[150, 60, 150, 100]]), "none");
});

test("a creature in the way gives Half Cover at most; walls still win", () => {
  const between = [{ x: 150, y: 0, w: 100, h: 100 }];
  assert.equal(coverLevel(A, T, [], between), "half");
  assert.equal(coverLevel(A, T, [[250, -100, 250, 45], [250, 55, 250, 200]], between), "threeQuarters");
  assert.equal(coverLevel(A, T, [], [{ x: 150, y: 300, w: 100, h: 100 }]), "none", "off to the side");
});

test("a Large target counts its best square", () => {
  const large = [sq(3), sq(4), sq(3, 1), sq(4, 1)];
  assert.equal(coverLevel(A, large, [[250, -100, 250, 100]]), "none", "its lower squares are in plain view");
});

test("which walls are obstacles: walls and windows yes, open doors and walls that block nothing no", () => {
  setup();
  assert.equal(obstacle({ move: 20, sight: 20, door: 0 }), true);
  assert.equal(obstacle({ move: 20, sight: 0, door: 0 }), true, "window");
  assert.equal(obstacle({ move: 0, sight: 20, door: 0 }), true, "walls switched to let movement through still stand");
  assert.equal(obstacle({ move: 20, sight: 20, door: 1, ds: 1 }), false, "open door");
  assert.equal(obstacle({ move: 20, sight: 20, door: 1, ds: 0 }), true, "closed door");
  assert.equal(obstacle({ move: 0, sight: 0, door: 0 }), false);
});

function arena(grid = {}) {
  const env = setup();
  const scene = env.scene({ name: "Arena", grid });
  const archer = env.actor({ name: "Archer", owners: ["p1"] });
  const orc = env.actor({ name: "Orc", type: "npc" });
  const a = env.tokenOn(scene, archer, { x: 0, y: 0 });
  const t = env.tokenOn(scene, orc, { x: 300, y: 0, disposition: -1 });
  return { env, scene, a, t, orc };
}

test("coverFor reads the scene's walls and other tokens; hidden tokens and open doors do not count", () => {
  const { env, scene, a, t } = arena();
  assert.equal(coverFor(a, t), "none");
  const ghost = env.tokenOn(scene, env.actor({ name: "Ghost", type: "npc" }), { x: 150, y: 0, hidden: true });
  assert.equal(coverFor(a, t), "none", "hidden token");
  ghost.hidden = false;
  assert.equal(coverFor(a, t), "half", "visible token between");
  env.placeable(scene, "Wall", { c: [250, -100, 250, 200], move: 20, sight: 20, door: 1, ds: 1 });
  assert.equal(coverFor(a, t), "half", "open door adds nothing");
  env.placeable(scene, "Wall", { c: [200, -100, 200, 200], move: 20, sight: 20, door: 0 });
  assert.equal(coverFor(a, t), "total");
});

const hexAt = (cx, cy = 57.735, r = 57.735) => ({ corners: [-90, -30, 30, 90, 150, 210].map(d => [cx + r * Math.cos(d * Math.PI / 180), cy + r * Math.sin(d * Math.PI / 180)]) });

test("hex spaces: six corners; all blocked is Total, five Three-Quarters, fewer Half; a creature Half", () => {
  const A = [hexAt(50)], T = [hexAt(350)];
  assert.equal(coverLevel(A, T), "none");
  assert.equal(coverLevel(A, T, [[200, -100, 200, 300]]), "total");
  assert.equal(coverLevel(A, T, [[300, -100, 300, 40]]), "half");
  assert.equal(coverLevel(A, T, [[300, -100, 300, 100]]), "threeQuarters");
  assert.equal(coverLevel(A, T, [], [hexAt(200)]), "half");
});

test("coverFor on a hex scene reads the hexes the tokens stand on", () => {
  const { env, scene, a, t } = arena({ type: 2 });
  env.hexSpaces(scene);
  assert.equal(coverFor(a, t), "none");
  env.placeable(scene, "Wall", { c: [200, -100, 200, 300], move: 20, sight: 20, door: 0 });
  assert.equal(coverFor(a, t), "total");
});

test("coverFor on a gridless scene uses the token boxes", () => {
  const { env, scene, a, t } = arena({ type: 0 });
  assert.equal(coverFor(a, t), "none");
  env.tokenOn(scene, env.actor({ name: "Pal", type: "npc" }), { x: 150, y: 0 });
  assert.equal(coverFor(a, t), "half");
  env.placeable(scene, "Wall", { c: [250, -100, 250, 200], move: 20, sight: 20, door: 0 });
  assert.equal(coverFor(a, t), "total");
});

test("height: a creature below the line gives no cover; one at the line's height does", () => {
  const { env, scene, a, t } = arena();
  const pal = env.tokenOn(scene, env.actor({ name: "Pal", type: "npc" }), { x: 150, y: 0 });
  assert.equal(coverFor(a, t), "half", "all on the ground");
  a.elevation = 30; t.elevation = 30;
  assert.equal(coverFor(a, t), "none", "both flying 30 ft over it");
  pal.elevation = 30;
  assert.equal(coverFor(a, t), "half", "it flies at their height");
  pal.elevation = 0; t.elevation = 0; a.elevation = 60;
  assert.equal(coverFor(a, t), "none", "shooting down from 60 ft over a creature between them");
});

test("height: a wall on a scene level blocks only within the level's heights; a wall with no level always blocks", () => {
  const { env, scene, a, t } = arena();
  env.level(scene, "low", 0, 10);
  env.level(scene, "all", null, null);
  const wall = env.placeable(scene, "Wall", { c: [200, -100, 200, 200], move: 20, sight: 20, door: 0, levels: new Set(["low"]) });
  assert.equal(coverFor(a, t), "total", "on the ground");
  a.elevation = 30; t.elevation = 30;
  assert.equal(coverFor(a, t), "none", "both flying over the low wall");
  wall.levels = new Set(["all"]);
  assert.equal(coverFor(a, t), "total", "a level with no limits");
  wall.levels = new Set();
  assert.equal(coverFor(a, t), "total", "no level");
});

test("coverFor: no answer on a hex grid it cannot read, across scenes, or when the GM set a cover status", () => {
  const hex = arena({ type: 2 });
  assert.equal(coverFor(hex.a, hex.t), null);
  const { env, a, t, orc } = arena();
  const elsewhere = env.tokenOn(env.scene({ name: "Other" }), orc, { x: 300 });
  assert.equal(coverFor(a, elsewhere), null);
  orc.statuses.add("coverHalf");
  assert.equal(coverFor(a, t), null);
});

test("cover warnings group targets by degree; the setting turns them off; a failure is logged", () => {
  const { env, scene, a, t } = arena();
  const t2 = env.tokenOn(scene, env.actor({ name: "Orc Two", type: "npc" }), { x: 300, y: 300, disposition: -1 });
  env.placeable(scene, "Wall", { c: [250, -100, 250, 50], move: 20, sight: 20, door: 0 });
  assert.deepEqual(coverWarnings(a, [t, t2]), [{ code: "halfCover", names: ["Orc"] }]);
  env.store.set("table-check.cover", false);
  assert.deepEqual(coverWarnings(a, [t]), []);
  env.store.set("table-check.cover", true);
  assert.deepEqual(coverWarnings(a, [{ get document() { throw new Error("gone"); } }]), []);
  assert.ok(env.logged.some(l => l.level === "error" && l.msg === "cover check failed"));
});

test("an attack card carries the cover note for the GM; a usage card does not", () => {
  const { env, scene, a, t } = arena();
  env.placeable(scene, "Wall", { c: [200, -100, 200, 200], move: 20, sight: 20, door: 0 });
  const activity = { uuid: "Actor.a.Item.i.Activity.x", type: "attack", item: { name: "Longbow", type: "weapon", system: {} }, target: { affects: { type: "creature", count: "1" } }, effects: [], damage: { parts: [] } };
  const card = env.card({ type: "attack", activity, caster: a.actor, targets: [t] });
  card.speaker = { scene: scene.id, token: a.id };
  assert.deepEqual(cardFlags(card).warnings.filter(w => /Cover/.test(w.code)), [{ code: "totalCover", names: ["Orc"] }]);
});
