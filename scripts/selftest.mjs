import { MODULE_ID, TITLE, cfg, withTestSettings, registerSettings } from "./settings.mjs";
import { api } from "./api.mjs";
import { warningsFor, modeWarnings, coverWarnings } from "./check.mjs";
import { retarget } from "./retarget.mjs";
import { entriesFor } from "./ledger.mjs";
import { scan, apply } from "./disposition.mjs";
import { ownTest, rangeDistance, effectModes, ownModes, coverFor, activityKind } from "./world.mjs";
import { pickTokens, roundFeet } from "./picker.mjs";
import { timing, listItems } from "./todo.mjs";
import { checkCard, apply as applyEffects } from "./effects.mjs";
import { fixtureData, saveFixtures, FIXTURE_DIR } from "./fixtures.mjs";
import { coverLevel } from "./rules.mjs";
import { remindersFor, reactionInfo } from "./reactions.mjs";

/*
 * Live self-test, run by usedtp Logger in the GM's browser once per module version.
 * A test fighter (Friendly) attacks a test ally (Friendly) by mistake, then the GM retargets the cards to a
 * test goblin (Hostile, AC 5): Friendly Fire is flagged, the damage on the ally is undone and applied to the
 * goblin, and a Prone goblin next to the fighter turns a normal attack into Advantage with the first d20 kept.
 */

const PACK = "dnd5e.equipment24";

/*
 * Where the run puts its tokens on a square grid of 100 px. Nothing stands between the fighter and the far or
 * hidden goblins (a creature in the line gives Half Cover), and only the Test Goblin is next to the fighter (a
 * thrown weapon then has Disadvantage). tests/selftest-layout.test.mjs checks both.
 */
/** Two hexes on a row of a real hex grid class, with and without a wall between them. */
export function hexCover(Hex) {
  if (!Hex) return { corners: 0, plain: "no hex grid class", walled: "no hex grid class", wallX: null };
  const grid = new Hex({ size: 100, columns: false, even: false });
  const a = { corners: grid.getVertices({ i: 0, j: 0 }) }, b = { corners: grid.getVertices({ i: 0, j: 3 }) };
  const wallX = Math.round((Math.max(...a.corners.map(p => p.x)) + Math.min(...b.corners.map(p => p.x))) / 2);
  return { corners: a.corners.length, plain: coverLevel([a], [b]), walled: coverLevel([a], [b], [[wallX, -1000, wallX, 1000]]), wallX };
}

export const LAYOUT = {
  fighter: { x: 200, y: 200 }, ally: { x: 200, y: 100 }, goblin: { x: 200, y: 300 }, hireling: { x: 900, y: 800 },
  far: { x: 1000, y: 500 }, hidden: { x: 500, y: 200 }, goblin2: { x: 400, y: 300 }, blocker: { x: 400, y: 200 }
};

export async function suite(t) {
  if (!game.packs.get(PACK)) return t.skip(`${PACK} compendium not found`);
  // The player prompt would wait for a click; the GM card warning is what the run checks.
  // These values live in this browser only; no world setting is written (TC-19).
  const values = { warnMode: "gm", retargetApplied: "undo", advantageChange: "adjust", outOfRange: true };
  const waits = { ...timing };
  ownTest.on = true;
  timing.card = 500;
  timing.damage = 1000;
  try {
    await withTestSettings(values, () => run(t));
  } finally {
    ownTest.on = false;
    Object.assign(timing, waits);
  }
}

async function run(t) {
  const scene = await t.scene();
  const proto = { actorLink: true };
  const fighter = await t.actor({ name: "Test Fighter", type: "character", prototypeToken: { ...proto, disposition: 1 },
    system: { abilities: { str: { value: 16 } }, attributes: { hp: { value: 30, max: 30 } } } });
  const ally = await t.actor({ name: "Test Ally", type: "character", prototypeToken: { ...proto, disposition: 1 },
    system: { attributes: { ac: { calc: "flat", flat: 5 }, hp: { value: 30, max: 30 } } } });
  const goblin = await t.actor({ name: "Test Goblin", type: "npc", prototypeToken: { ...proto, disposition: -1 },
    system: { attributes: { ac: { calc: "flat", flat: 5 }, hp: { value: 50, max: 50 } } } });
  const hireling = await t.actor({ name: "Test Hireling", type: "npc", ownership: { default: 3 }, prototypeToken: { ...proto, disposition: -1 } });
  const [mace] = await t.items(fighter, PACK, ["Mace"]);
  await mace.update({ "system.proficient": 1 });
  const fighterTok = await t.token(fighter, LAYOUT.fighter);
  const allyTok = await t.token(ally, LAYOUT.ally);
  const goblinTok = await t.token(goblin, LAYOUT.goblin);
  const hirelingTok = await t.token(hireling, LAYOUT.hireling);
  t.fixDice(0.53);
  const activity = () => fighter.items.get(mace.id).system.activities.find(a => a.type === "attack");
  const latest = (type, after) => game.messages.contents.findLast(m => m.type === type && m.getAssociatedItem?.()?.id === mace.id && m.timestamp >= after);

  let attackCard;
  let damageCard;
  // An attack card with the Mace on the given token. Each feature makes its own, so a feature can run alone.
  const attackOn = async (token, message) => {
    const start = Date.now();
    t.target(token);
    const used = await activity().use({ subsequentActions: false, consume: false }, { configure: false }, {});
    await activity().rollAttack({}, { configure: false }, { data: { system: { origin: used?.message?.id } } });
    return t.waitFor(() => latest("attack", start), { message });
  };

  await t.feature("warnings", async () => {
    await t.step("Friendly Fire is found for an attack on an ally, not on an enemy", async () => {
      const onAlly = warningsFor(activity(), fighter, [allyTok]);
      t.ok(onAlly.some(w => w.code === "friendlyFire"), `Friendly Fire on the ally (got ${onAlly.map(w => w.code).join(",") || "none"})`);
      const onGoblin = warningsFor(activity(), fighter, [goblinTok]);
      t.equal(onGoblin.map(w => w.code).join(","), "", "no warning on the goblin");
      const none = warningsFor(activity(), fighter, []);
      t.ok(none.some(w => w.code === "noTargetAttack"), "No target warning with nothing targeted");
    });

    await t.step("the attack card on the ally carries the Friendly Fire warning", async () => {
      attackCard = await attackOn(allyTok, "attack card");
      t.equal(attackCard.system.targets.map(d => d.name).join(","), "Test Ally", "card targets the ally");
      t.ok((attackCard.getFlag(MODULE_ID, "warnings") ?? []).some(w => w.code === "friendlyFire"), "warning stored on the card");
      const html = await attackCard.renderHTML();
      Hooks.callAll("renderChatMessageHTML", attackCard, html, {});
      t.ok(html.querySelector('.tchk-bar [data-tchk="retarget"]'), "GM sees the Retarget button");
      if (ui.chat?.element?.isConnected) {
        await t.waitFor(() => document.querySelector(`[data-message-id="${attackCard.id}"] .tchk-bar`), { message: "strip shown in the chat log" });
      }
    });

    await t.step("a target out of range is flagged: Mace beyond reach, Javelin beyond normal range", async () => {
      const far = await t.actor({ name: "Test Far Goblin", type: "npc", prototypeToken: { ...proto, disposition: -1 },
        system: { attributes: { hp: { value: 50, max: 50 } } } });
      // 8 squares right and 3 down from the fighter: 40 ft (45 ft if diagonals alternate 5 and 10).
      const farTok = await t.token(far, LAYOUT.far);
      const codes = (act, token, opts) => warningsFor(act, fighter, [token], opts).map(w => w.code).join(",");
      t.equal(codes(activity(), goblinTok), "", "adjacent target is in reach");
      t.equal(codes(activity(), farTok), "outOfRange", "Mace at 40 ft");
      const [javelin] = await t.items(fighter, PACK, ["Javelin"]);
      const throwing = javelin.system.activities.find(a => a.type === "attack");
      t.equal(codes(throwing, farTok), "longRange", "Javelin (30/120) at 40 ft");
      t.equal(codes(throwing, farTok, { attackMode: "oneHanded" }), "outOfRange", "Javelin swung in melee at 40 ft");

      const card = await attackOn(farTok, "attack card on the far goblin");
      t.equal((card.getFlag(MODULE_ID, "warnings") ?? []).map(w => w.code).join(","), "outOfRange", "warning stored on the card");
      await card.delete();
    });

    await t.step("after the attack dialog the chosen mode is checked: a Javelin swung at a goblin 40 ft away is out of reach", async () => {
      const far = await t.actor({ name: "Test Far Goblin 2", type: "npc", prototypeToken: { ...proto, disposition: -1 },
        system: { attributes: { hp: { value: 50, max: 50 } } } });
      const farTok = await t.token(far, LAYOUT.far);
      const [javelin] = await t.items(fighter, PACK, ["Javelin"]);
      const throwing = javelin.system.activities.find(a => a.type === "attack");
      t.ok(["oneHanded", "thrown"].every(m => javelin.system.attackModes.some(o => o.value === m)), `Javelin modes: ${javelin.system.attackModes.map(o => o.value).join(",")}`);
      let seen = null;
      const id = Hooks.on("dnd5e.postAttackRollConfiguration", rolls => { seen ??= rolls?.[0]?.options?.attackMode ?? "none"; });
      try {
        t.target(farTok);
        await throwing.rollAttack({ attackMode: "oneHanded" }, { configure: false }, { create: false });
      } finally {
        Hooks.off("dnd5e.postAttackRollConfiguration", id);
      }
      t.equal(seen, "oneHanded", "dnd5e passes the chosen mode to the hook after the dialog");
      t.equal(modeWarnings(throwing, fighter, [farTok], seen).map(w => w.code).join(","), "outOfRange", "the swing is flagged");
      // Thrown is a ranged attack, and the Test Goblin stands next to the fighter: Disadvantage, no range warning.
      const thrown = modeWarnings(throwing, fighter, [farTok], "thrown");
      t.equal(thrown.map(w => `${w.code}:${w.names.join("+")}`).join(","), "closeCombat:Test Goblin", "the throw adds only the goblin next to the fighter");
    });

    await t.step("a goblin behind a wall has Total Cover, behind half a wall Half Cover; an open door gives none", async () => {
      const hid = await t.actor({ name: "Test Hidden Goblin", type: "npc", prototypeToken: { ...proto, disposition: -1 } });
      // Three squares right of the fighter, on the same row.
      const hidTok = await t.token(hid, LAYOUT.hidden);
      t.equal(String(coverFor(fighterTok, hidTok)), "none", `in plain view (grid type ${scene.grid?.type}, size ${scene.grid?.size})`);
      const [door] = await scene.createEmbeddedDocuments("Wall", [{ c: [450, 100, 450, 400], door: 1, ds: 1 }]);
      t.equal(String(coverFor(fighterTok, hidTok)), "none", `open door (move ${door.move}, sight ${door.sight}, ds ${door.ds})`);
      await door.update({ ds: 0 });
      t.equal(String(coverFor(fighterTok, hidTok)), "total", "the door closed");
      await door.update({ c: [450, 100, 450, 250], door: 0 });
      t.equal(String(coverFor(fighterTok, hidTok)), "half", "a wall in front of the top half");
      t.equal(coverWarnings(fighterTok, [hidTok]).map(w => w.code).join(","), "halfCover", "noted for the GM");
      await door.delete();
    });

    await t.step("cover counts heights, and reads hex spaces from Foundry's own grid", async () => {
      const hidTok = scene.tokens.find(d => d.name === "Test Hidden Goblin");
      const blocker = await t.actor({ name: "Test Blocker", type: "npc", prototypeToken: { ...proto, disposition: -1 } });
      const blockTok = await t.token(blocker, LAYOUT.blocker);
      try {
        t.equal(String(coverFor(fighterTok, hidTok)), "half", "a creature between them on the ground");
        await fighterTok.update({ elevation: 30 });
        await hidTok.update({ elevation: 30 });
        t.equal(String(coverFor(fighterTok, hidTok)), "none", `both 30 ft up, over it (elevations ${fighterTok._source.elevation}, ${hidTok._source.elevation}, depth ${blockTok._source.depth})`);
        await blockTok.delete();
        const [wall] = await scene.createEmbeddedDocuments("Wall", [{ c: [450, 100, 450, 400] }]);
        const levels = [...(wall.levels ?? [])].map(id => JSON.stringify(scene.levels?.get(id)?.elevation ?? null)).join(";") || "none";
        t.equal(String(coverFor(fighterTok, hidTok)), "total", `a wall on the scene's own level stands at every height (wall levels: ${levels})`);
        await wall.delete();
      } finally {
        await fighterTok.update({ elevation: 0 });
        await hidTok?.update({ elevation: 0 });
      }
      t.ok(typeof fighterTok.getOccupiedGridSpaceOffsets === "function", "tokens give their grid spaces");
      const hex = hexCover(foundry.grid?.HexagonalGrid);
      t.equal(hex.corners, 6, "a hex from Foundry's own grid has six corners");
      t.equal(hex.plain, "none", "two hexes on a row see each other");
      t.equal(hex.walled, "total", `a wall between them (x ${hex.wallX})`);
    });
  });

  await t.feature("retarget", async () => {
    await t.step("damage applied to the ally is recorded", async () => {
      attackCard ??= await attackOn(allyTok, "attack card");
      const start = Date.now();
      await activity().rollDamage({}, { configure: false }, { data: { system: { origin: attackCard._source.system.origin } } });
      damageCard = await t.waitFor(() => latest("damage", start), { message: "damage card" });
      const damages = damageCard.rolls.map(r => ({ value: r.total, type: r.options.type, properties: new Set(r.options.properties ?? []) }));
      await ally.applyDamage(damages, { isDelta: true, origin: damageCard });
      await t.waitFor(() => entriesFor(ally, [damageCard.id]).length === 1, { message: "ledger entry on the ally" });
      t.ok(ally.system.attributes.hp.value < 30, `ally took damage (HP ${ally.system.attributes.hp.value})`);
    });

    await t.step("Retarget moves every card to the goblin, undoes the ally's damage and applies it to the goblin", async () => {
      const dealt = 30 - ally.system.attributes.hp.value;
      const record = await retarget(attackCard, { tokens: [goblinTok], ask: false });
      t.ok(record, "retarget ran");
      await t.waitFor(() => ally.system.attributes.hp.value === 30, { message: "ally back to 30 HP" });
      await t.waitFor(() => goblin.system.attributes.hp.value === 50 - dealt, { message: `goblin down ${dealt} HP` });
      for (const m of [attackCard, damageCard, attackCard.getOriginatingMessage()]) {
        const fresh = game.messages.get(m.id);
        t.equal(fresh.system.targets.map(d => d.name).join(","), "Test Goblin", `${fresh.type} card targets the goblin`);
      }
      t.equal(game.messages.get(attackCard.id).system.targets[0].ac, 5, "goblin AC on the attack card");
      t.equal((game.messages.get(attackCard.id).getFlag(MODULE_ID, "warnings") ?? []).length, 0, "warning cleared");
      t.equal(entriesFor(ally, [damageCard.id]).length, 0, "ally ledger cleared");

      // Damage rolled after the retarget, with nothing targeted, still goes to the goblin.
      for (const tk of [...game.user.targets]) tk.setTarget(false, { releaseOthers: false });
      const later = Date.now();
      await activity().rollDamage({}, { configure: false }, { data: { system: { origin: attackCard._source.system.origin } } });
      const again = await t.waitFor(() => latest("damage", later), { message: "damage card after retarget" });
      t.equal(again.system.targets.map(d => d.name).join(","), "Test Goblin", "later damage follows the retarget");
      await again.delete();
    });
  });

  await t.feature("advantage", async () => {
    await t.step("a Prone goblin next to the attacker turns a normal attack into Advantage, first d20 kept", async () => {
      const card = await attackOn(allyTok, "second attack card");
      const first = card.rolls[0].d20.results[0].result;
      t.equal(card.rolls[0].options.advantageMode ?? 0, 0, "rolled normally");
      await goblin.toggleStatusEffect("prone", { active: true });
      await t.waitFor(() => goblin.statuses.has("prone"), { message: "goblin prone" });
      await retarget(card, { tokens: [goblinTok], ask: false });
      const fresh = await t.waitFor(() => (game.messages.get(card.id).rolls[0].d20.results.length === 2 ? game.messages.get(card.id) : null), { message: "second d20 added" });
      const roll = fresh.rolls[0];
      t.equal(roll.options.advantageMode, 1, "now Advantage");
      t.equal(roll.d20.results[0].result, first, "first d20 kept");
      const kept = Math.max(...roll.d20.results.map(r => r.result));
      t.equal(roll.d20.total, kept, "higher d20 counts");
      t.ok(Number.isFinite(roll.total) && roll.total >= kept, `total recomputed (${roll.total})`);
      await goblin.toggleStatusEffect("prone", { active: false });
    });

    await t.step("an attacker's own Advantage on Strength attacks is read as dnd5e rolled it", async () => {
      await fighter.update({ "system.abilities.str.attack.roll.mode": 1 });
      try {
        const card = await attackOn(goblinTok, "attack card with the fighter's own Advantage");
        t.equal(card.rolls[0].options.advantageMode, 1, "dnd5e rolled with Advantage");
        t.equal(JSON.stringify(effectModes(card)), JSON.stringify({ adv: true, dis: false }), `effect read (ability ${card.system.ability}, mode ${card.system.mode})`);
        t.ok(ownModes(card, fighterTok).adv.includes("attacker effect"), "counted for every target");
        await card.delete();
      } finally {
        await fighter.update({ "system.abilities.str.attack.roll.mode": 0 });
      }
    });
  });

  await t.feature("reactions", async () => {
    await t.step("a hit on a creature with Shield prepared and a slot left lists Shield before damage", async () => {
      if (!game.packs.get("dnd5e.spells24")) return;
      const [shield] = await t.items(ally, "dnd5e.spells24", ["Shield"]);
      await shield.update({ "system.method": "spell", "system.prepared": 1 });
      await ally.update({ "system.spells.spell1.override": 2, "system.spells.spell1.value": 1 });
      const card = await attackOn(allyTok, "attack card on the ally with Shield");
      const roll = card.rolls[0];
      const ac = card.system.targets[0]?.ac;
      t.ok(Number.isFinite(ac) && roll.total >= ac, `the attack hits (total ${roll.total}, AC ${ac})`);
      const found = remindersFor(card);
      t.equal(found.map(r => r.reactions.map(x => x.key).join("+")).join(","), "shield", `Shield found (identifier ${shield.system.identifier}, method ${shield.system.method}, prepared ${shield.system.prepared})`);
      t.equal(found[0]?.players.length ?? 0, 0, "a test actor has no player, so no whisper is sent");
      await shield.delete();
      await card.delete();
    });
  });

  await t.feature("levels", async () => {
    await t.step("level rules read dnd5e: Eldritch Blast has 2 beams at Warlock 5, Deflect Energy turns on at Monk 13", () => levelRules(t));
  });

  await t.feature("dispositions", async () => {
    await t.step("disposition check finds a player-owned Hostile token and fixes it", async () => {
      const row = scan(hirelingTok.parent).find(r => r.token.id === hirelingTok.id);
      t.equal(row?.suggestion?.to, 1, "suggests Friendly");
      await apply(hirelingTok.parent, [row], { values: { [hirelingTok.id]: 1 }, prototype: true });
      t.equal(hirelingTok.disposition, 1, "token now Friendly");
      t.equal(hireling.prototypeToken.disposition, 1, "actor default token now Friendly");
    });
  });

  await t.feature("todo", async () => {
    await t.step("damage nobody applied goes on the GM to-do bar and drops when its card is deleted", async () => {
      if (!cfg.gmTodo) return;
      const start = Date.now();
      t.target(allyTok);
      const used = await activity().use({ subsequentActions: false, consume: false }, { configure: false }, {});
      await activity().rollDamage({}, { configure: false }, { data: { system: { origin: used?.message?.id } } });
      const card = await t.waitFor(() => latest("damage", start), { message: "damage card" });
      await t.waitFor(() => listItems().some(i => i.id === `dmg-${card.id}`), { timeout: 8000, message: "to-do item for the damage" });
      t.ok(document.getElementById("tchk-gm-todo"), "orange bar shown");
      await card.delete();
      await t.waitFor(() => !listItems().some(i => i.id === `dmg-${card.id}`), { message: "item gone with its card" });
    });
  });

  await t.feature("effects", async () => {
    await t.step("Bless with no target: the effect check says so and applies it to the ally", async () => {
      if (!cfg.effectCheck) return;
      const pack = game.packs.get("dnd5e.spells24");
      if (!pack) return;
      const [bless] = await t.items(fighter, "dnd5e.spells24", ["Bless"]);
      for (const tk of [...game.user.targets]) tk.setTarget(false, { releaseOthers: false });
      const used = await bless.system.activities.contents[0].use({ consume: false }, { configure: false }, {});
      const card = used?.message;
      t.ok(card, "Bless card");
      const c = checkCard(card);
      t.ok(c?.noTargets, "no target found");
      await applyEffects(card, [ally]);
      await t.waitFor(() => ally.effects.some(e => /bless/i.test(e.name)), { message: "Bless on the ally" });
    });
  });

  await t.feature("picker", async () => {
    await t.step("Fix targets list: same names numbered with distance, tick shows the target icon, hover highlights, cancel restores", async () => {
      // asserts: scripts/picker.mjs:25 (labelTokens), :43 (setTargetIcon), :48 (restoreTargetIcons), :53 (hoverToken)
      const goblin2Tok = await t.token(goblin, LAYOUT.goblin2);
      for (const tk of [...game.user.targets]) tk.setTarget(false, { releaseOthers: false });
      t.target(allyTok);
      const startIds = [...game.user.targets].map(x => x.id).sort();
      const pending = pickTokens({ scene: goblinTok.parent, ticked: new Set([allyTok.uuid]), live: true, title: "B81", intro: "B81", okLabel: "OK",
        distanceOf: tk => roundFeet(rangeDistance(fighterTok, tk)) });
      const list = await t.waitFor(() => document.querySelector(".tchk-pick-list"), { message: "Fix targets list open" });
      const row = tk => list.querySelector(`label.tchk-pick[data-token="${tk.id}"]`);
      const rowA = row(goblinTok)?.textContent.replace(/\s+/g, " ") ?? "";
      const rowB = row(goblin2Tok)?.textContent.replace(/\s+/g, " ") ?? "";
      t.ok(/Test Goblin [12], \d+ ft/.test(rowA) && /Test Goblin [12], \d+ ft/.test(rowB) && rowA.match(/Test Goblin \d/)[0] !== rowB.match(/Test Goblin \d/)[0], `two goblins numbered apart with distance (got "${rowA}" and "${rowB}")`);
      const box = row(goblinTok).querySelector("input[type=checkbox]");
      t.ok(box.offsetParent, "tick box is visible");
      box.click();
      await t.waitFor(() => game.user.targets.has(goblinTok.object), { message: "target icon on the ticked goblin" });
      t.ok(game.user.targets.has(allyTok.object), "the starting target keeps its icon");
      row(goblin2Tok).dispatchEvent(new PointerEvent("pointerenter"));
      t.equal(!!goblin2Tok.object.hover, true, "hovered row highlights its token");
      row(goblin2Tok).dispatchEvent(new PointerEvent("pointerleave"));
      t.equal(!!goblin2Tok.object.hover, false, "highlight gone when the pointer leaves");
      const cancelBtn = list.closest(".application, dialog")?.querySelector('[data-action="cancel"]');
      t.ok(cancelBtn?.offsetParent, "Cancel button is visible");
      cancelBtn?.click();
      const res = await pending;
      t.equal(res, null, "cancel returns null");
      t.equal([...game.user.targets].map(x => x.id).sort().join(), startIds.join(), "cancel puts the target icons back to the starting set");
      for (const tk of [...game.user.targets]) tk.setTarget(false, { releaseOthers: false });
    });
  });

  // Testing review fix 8: save real v14 and dnd5e data for the Node tests. Runs last; it changes nothing in play.
  await t.feature("fixtures", async () => {
    await t.step("real actor, weapon, spell, token, cards and rolls are saved as test fixtures", async () => {
      const start = Date.now();
      const card = await attackOn(goblinTok, "attack card for fixtures");
      await activity().rollDamage({}, { configure: false }, { data: { system: { origin: card._source.system.origin } } });
      const dmg = await t.waitFor(() => latest("damage", start), { message: "damage card for fixtures" });
      const spell = game.packs.get("dnd5e.spells24") ? (await t.items(fighter, "dnd5e.spells24", ["Bless"]))[0] : null;
      const data = fixtureData({
        actor: fighter, weapon: fighter.items.get(mace.id), spell, token: fighterTok, attackCard: card, damageCard: dmg,
        version: { foundry: game.version, dnd5e: game.system.version, module: game.modules.get(MODULE_ID)?.version }
      });
      for (const name of ["actor", "weapon", "token", "attack-card", "damage-card", "attack-roll", "damage-roll"]) t.ok(data[name], `${name} captured`);
      const saved = await saveFixtures(data);
      const listed = (await (foundry.applications.apps.FilePicker.implementation ?? foundry.applications.apps.FilePicker).browse("data", FIXTURE_DIR)).files ?? [];
      const missing = saved.filter(p => !listed.some(f => decodeURIComponent(f).endsWith(p)));
      t.equal(missing.join(", "), "", `every fixture is in Data/${FIXTURE_DIR} (${saved.length} saved)`);
      for (const tk of [...game.user.targets]) tk.setTarget(false, { releaseOthers: false });
      await dmg.delete();
      await card.delete();
    });
  });
}

/** Shared dry run (usedtp Logger): this commit's settings and api, then its suite. */
export async function dryRunSetup() {
  registerSettings();
  // The branch's api, so the run tests this commit and not the installed copy.
  const mod = game.modules.get(MODULE_ID);
  if (mod) mod.api = api;
  return { suite, title: TITLE };
}

/** The levels step: real 2024 class and spell items, levels set the way a player levels up. Exported for its Node test. */
export async function levelRules(t) {
  if (!game.packs.get("dnd5e.classes24") || !game.packs.get("dnd5e.spells24")) return t.skip("dnd5e 2024 class or spell compendium not found");
  const warlock = await t.actor({ name: "Test Warlock", type: "character" });
  const [cls] = await t.items(warlock, "dnd5e.classes24", ["Warlock"]);
  await cls.update({ "system.levels": 5 });
  const [blast] = await t.items(warlock, "dnd5e.spells24", ["Eldritch Blast"]);
  const eb = warlock.items.get(blast.id);
  const act = eb.system.activities.find(a => a.type === "attack");
  t.equal(activityKind(act)?.count, 2, `two beams (character level ${warlock.system.details?.level}, dnd5e tier ${eb.system.scalingIncrease}, identifier ${eb.system.identifier}, count ${act?.target?.affects?.count})`);
  const monk = await t.actor({ name: "Test Monk", type: "character" });
  const [mcls] = await t.items(monk, "dnd5e.classes24", ["Monk"]);
  await t.items(monk, "dnd5e.classes24", ["Deflect Attacks"]);
  const atLevel = async n => { await mcls.update({ "system.levels": n }); return reactionInfo(monk); };
  t.equal((await atLevel(12)).anyDamage, false, "Monk 12: Bludgeoning, Piercing or Slashing only");
  t.equal((await atLevel(13)).anyDamage, true, `Monk 13: any damage type (class identifier ${mcls.system.identifier}, levels ${monk.classes?.monk?.system?.levels})`);
  t.ok(reactionInfo(monk).ready.includes("deflect-attacks"), "Deflect Attacks found by its dnd5e identifier");
}
