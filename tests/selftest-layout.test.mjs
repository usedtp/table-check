// The live self-test's token layout (scripts/selftest.mjs LAYOUT) against the module's own checks, so a new check
// cannot quietly break an older step. 0.14.1: the ally stood in the line to the far goblins and gave them Half Cover.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { LAYOUT, hexCover } = await import("../scripts/selftest.mjs");
const { coverFor, creaturesNear } = await import("../scripts/world.mjs");

function layout() {
  const env = setup();
  const scene = env.scene({ name: "Self-test", grid: { type: 1, size: 100 } });
  const put = (name, at, disposition) => env.tokenOn(scene, env.actor({ name, type: disposition < 0 ? "npc" : "character" }), { ...at, disposition });
  const tk = {
    fighter: put("Test Fighter", LAYOUT.fighter, 1),
    ally: put("Test Ally", LAYOUT.ally, 1),
    goblin: put("Test Goblin", LAYOUT.goblin, -1),
    hireling: put("Test Hireling", LAYOUT.hireling, -1),
    far: put("Test Far Goblin", LAYOUT.far, -1),
    hidden: put("Test Hidden Goblin", LAYOUT.hidden, -1)
  };
  env.measureSquares(scene);
  return tk;
}

test("self-test layout: the fighter sees every goblin it attacks in plain view", () => {
  const tk = layout();
  for (const name of ["ally", "goblin", "far", "hidden"]) assert.equal(coverFor(tk.fighter, tk[name]), "none", name);
});

test("self-test layout: only the Test Goblin is next to the fighter", () => {
  const tk = layout();
  assert.equal(creaturesNear(tk.fighter).find(c => c.name === "Test Far Goblin")?.feet, 40, "the far goblin is 40 ft away");
  const near = creaturesNear(tk.fighter).filter(c => c.feet <= 5 && c.side === "hostile").map(c => c.name);
  assert.deepEqual(near, ["Test Goblin"]);
});

test("the self-test's hex check: two hexes on a row see each other; a wall between them is Total Cover", () => {
  const env = setup();
  assert.deepEqual(hexCover(env.HexGrid), { corners: 6, plain: "none", walled: "total", wallX: 200 });
  assert.equal(hexCover(undefined).corners, 0, "no hex grid class: the step fails with a reason");
});
