// The live "levels" step run in Node: a stand-in runner whose class and spell items work out level and cantrip tier
// the way dnd5e does (character level = class levels; cantrip tier = floor((level + 1) / 6)).
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { levelRules } = await import("../scripts/selftest.mjs");

const DATA = {
  Warlock: { type: "class", system: { identifier: "warlock", levels: 1 } },
  Monk: { type: "class", system: { identifier: "monk", levels: 1 } },
  "Deflect Attacks": { type: "feat", system: { identifier: "deflect-attacks", uses: { max: "", spent: 0 } } },
  "Eldritch Blast": { type: "spell", system: { identifier: "eldritch-blast", level: 0 } }
};

function runner() {
  const results = [];
  const t = {
    skipped: null,
    skip(reason) { this.skipped = reason; },
    ok: (v, msg) => results.push([!!v, msg]),
    equal: (a, b, msg) => results.push([a === b, msg]),
    actor: async ({ name }) => {
      const list = [];
      const actor = { name, items: Object.assign(list, { get: id => list.find(i => i.id === id) }), statuses: new Set(), system: { attributes: { prof: 2 } } };
      Object.defineProperty(actor.system, "details", { get: () => ({ level: list.filter(i => i.type === "class").reduce((n, i) => n + i.system.levels, 0) }) });
      Object.defineProperty(actor, "classes", { get: () => Object.fromEntries(list.filter(i => i.type === "class").map(i => [i.system.identifier, i])) });
      return actor;
    },
    items: async (actor, pack, names) => names.map(name => {
      const src = structuredClone(DATA[name]);
      const item = { id: `${name}-${actor.items.length}`, name, ...src, actor, update: async ch => { item.system.levels = ch["system.levels"]; } };
      if (name === "Eldritch Blast") {
        Object.defineProperty(item.system, "scalingIncrease", { get: () => Math.floor((actor.system.details.level + 1) / 6) });
        item.system.activities = [{ type: "attack", item, target: { affects: { type: "creatureOrObject", count: "1" } } }];
      }
      actor.items.push(item);
      return item;
    })
  };
  return { t, results };
}

test("the levels step passes on dnd5e's level maths: 2 beams at Warlock 5, any damage at Monk 13", async () => {
  const env = setup();
  env.packs(["dnd5e.classes24", "dnd5e.spells24"]);
  const { t, results } = runner();
  await levelRules(t);
  assert.equal(t.skipped, null);
  assert.equal(results.length, 4);
  for (const [ok, msg] of results) assert.ok(ok, msg);
});

test("the levels step skips with no 2024 class or spell compendium", async () => {
  const env = setup();
  env.packs(["dnd5e.equipment24"]);
  const { t, results } = runner();
  await levelRules(t);
  assert.match(t.skipped, /compendium/);
  assert.equal(results.length, 0);
});
