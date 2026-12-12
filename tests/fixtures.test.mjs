// Real-data fixtures (scripts/fixtures.mjs, testing review fix 8): what the self-test saves and where.
// Two tests replace one FilePicker method on the kit for that test only (setup() makes a fresh one each test).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/world.mjs";

const { fixtureData, saveFixtures, FIXTURE_DIR } = await import("../scripts/fixtures.mjs");

let env, fighter, mace, tok, attack, damage;
beforeEach(() => {
  env = setup();
  fighter = env.actor({ name: "Test Fighter", owners: ["p1"] });
  mace = env.item(fighter, { name: "Mace", type: "weapon" });
  tok = env.token(fighter);
  attack = env.card({ type: "attack", author: "p1", caster: fighter });
  attack.rolls = [{ toJSON: () => ({ class: "D20Roll", formula: "1d20 + 5", total: 16 }) }];
  damage = env.card({ type: "damage", author: "p1", caster: fighter });
  damage.rolls = [{ toJSON: () => ({ class: "DamageRoll", formula: "1d6 + 3", total: 7 }) }];
});

test("fixtureData keeps each document's own data and its first roll", () => {
  const data = fixtureData({ actor: fighter, weapon: mace, token: tok, attackCard: attack, damageCard: damage, version: { foundry: "14.370", dnd5e: "6.1.2", module: "0.10.1" } });
  assert.equal(data.actor.name, "Test Fighter");
  assert.equal(data.weapon.name, "Mace");
  assert.equal(data.token.actorId, fighter.id);
  assert.equal(data["attack-card"].type, "attack");
  assert.equal(data["attack-roll"].formula, "1d20 + 5");
  assert.equal(data["damage-roll"].total, 7);
  assert.deepEqual([data.versions.foundry, data.versions.dnd5e, data.versions.module], ["14.370", "6.1.2", "0.10.1"]);
});

test("fixtureData leaves out what was not captured", () => {
  const data = fixtureData({ actor: fighter });
  assert.deepEqual(Object.keys(data).sort(), ["actor", "versions"]);
});

test("saveFixtures uploads one JSON file per fixture to the fixtures folder", async () => {
  const data = fixtureData({ actor: fighter, weapon: mace });
  const saved = await saveFixtures(data);
  assert.deepEqual(saved, [`${FIXTURE_DIR}/actor.json`, `${FIXTURE_DIR}/weapon.json`, `${FIXTURE_DIR}/versions.json`]);
  assert.deepEqual(env.uploads.map(u => [u.dir, u.name]), saved.map(p => [FIXTURE_DIR, p.split("/").pop()]));
  assert.equal(env.uploads[0].body.name, "Test Fighter");
});

test("a refused upload throws, so the self-test step fails", async () => {
  foundry.applications.apps.FilePicker.implementation.upload = async () => false;
  await assert.rejects(saveFixtures({ actor: { name: "x" } }), /upload refused: actor\.json/);
});

test("missing folders are made, level by level", async () => {
  const made = [];
  const fp = foundry.applications.apps.FilePicker.implementation;
  fp.browse = async () => { throw new Error("no such folder"); };
  fp.createDirectory = async (_src, p) => { made.push(p); };
  await saveFixtures({ actor: { name: "x" } });
  assert.deepEqual(made, ["usedtp-fixtures", "usedtp-fixtures/table-check"]);
});
