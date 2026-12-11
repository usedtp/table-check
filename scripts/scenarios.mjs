/*
 * Guided scenarios for usedtp Test Bench. They build a test fight; the GM does the clicks and judges each step.
 */
import { MODULE_ID } from "./settings.mjs";

const PACK = "dnd5e.equipment24";

const SETTINGS = [
  ["warnMode", "both"], ["friendlyFire", true], ["noTarget", true], ["retargetApplied", "undo"],
  ["advantageChange", "adjust"], ["dispositionOnScene", "off"]
].map(([key, value]) => ({ key, value }));

async function setup(t) {
  await t.scene();
  const make = (name, type, disposition, system) => t.actor({ name, type, system, prototypeToken: { actorLink: true, disposition } });
  const fighter = await make("Test Fighter", "character", 1, { abilities: { str: { value: 16 } }, attributes: { hp: { value: 30, max: 30 } } });
  const ally = await make("Test Ally", "character", 1, { attributes: { ac: { calc: "flat", flat: 5 }, hp: { value: 30, max: 30 } } });
  const goblin = await make("Test Goblin", "npc", -1, { attributes: { ac: { calc: "flat", flat: 5 }, hp: { value: 50, max: 50 } } });
  const [mace] = await t.items(fighter, PACK, ["Mace"]);
  await mace.update({ "system.proficient": 1, "system.equipped": true });
  const fighterTok = await t.token(fighter, { x: 300, y: 300 });
  const allyTok = await t.token(ally, { x: 400, y: 300 });
  const goblinTok = await t.token(goblin, { x: 300, y: 400 });
  return { fighter, ally, goblin, fighterTok, allyTok, goblinTok };
}

const names = card => (card?.system?.targets ?? []).map(d => d.name).join(", ");
const last = (h, type) => h.cards(type).at(-1);
const codes = card => (card?.getFlag(MODULE_ID, "warnings") ?? []).map(w => w.code);
const result = (ok, detail) => ({ ok: !!ok, detail });
const onAlly = (data, h) => { h.control(data.fighterTok); h.target(data.allyTok); };
const unTargeted = (data, h) => { h.control(data.fighterTok); h.target(); };

const USE = "Double-click the Test Fighter token. On its sheet, open Inventory and click the Mace picture.";

export const scenarios = [
  {
    id: "friendly-fire", title: "Friendly Fire prompt", settings: SETTINGS, setup,
    steps: [
      { id: "prompt", instruction: `Test Ally is already targeted. ${USE}`, expected: "A Check your targets window says Test Ally is on the same side. Leave it open and press Pass or Fail.", prepare: onAlly },
      {
        id: "confirmed", instruction: "Click Continue, then roll the attack.", expected: "The roll happens. The attack card says Friendly Fire (player confirmed).",
        check: (data, h) => {
          const card = last(h, "attack");
          return result(card && codes(card).includes("friendlyFire") && card.getFlag(MODULE_ID, "confirmed"), card ? `Attack card targets ${names(card)}.` : "No attack card yet.");
        }
      }
    ]
  },
  {
    id: "retarget-map", title: "Retarget from the map", settings: SETTINGS, setup,
    steps: [
      {
        id: "wrong-hit", instruction: `Test Ally is already targeted. ${USE} Click Continue, roll the attack, then roll damage. If the attack misses, press Reset step and repeat.`,
        expected: "An attack card and a damage card, both on Test Ally.", prepare: onAlly,
        check: (data, h) => result(last(h, "damage") && names(last(h, "damage")) === "Test Ally", last(h, "damage") ? `Damage card targets ${names(last(h, "damage"))}.` : "No damage card yet.")
      },
      {
        id: "apply", instruction: "Apply the damage to Test Ally from the damage card.", expected: "Test Ally loses hit points.",
        check: data => result(data.ally.system.attributes.hp.value < 30, `Test Ally has ${data.ally.system.attributes.hp.value} of 30 HP.`)
      },
      {
        id: "retarget", instruction: "Test Goblin is now targeted. On the attack card click Retarget, then confirm.",
        expected: "Test Ally is back to 30 HP. Test Goblin loses the damage. The cards show Test Goblin, with Hit or Miss against AC 5.",
        prepare: (data, h) => h.target(data.goblinTok),
        check: (data, h) => {
          const card = last(h, "attack");
          const ally = data.ally.system.attributes.hp.value;
          const goblin = data.goblin.system.attributes.hp.value;
          return result(ally === 30 && goblin < 50 && names(card) === "Test Goblin", `Ally ${ally}/30 HP, goblin ${goblin}/50 HP, attack card targets ${names(card) || "nothing"}.`);
        }
      }
    ]
  },
  {
    id: "retarget-picker", title: "Retarget from the list", settings: SETTINGS, setup,
    steps: [
      {
        id: "no-target", instruction: `Nothing is targeted. ${USE} Click Continue, then roll the attack.`,
        expected: "Check your targets says No target. The attack card shows the same warning.", prepare: unTargeted,
        check: (data, h) => result(codes(last(h, "attack")).includes("noTargetAttack"), last(h, "attack") ? "Attack card found." : "No attack card yet.")
      },
      {
        id: "pick", instruction: "On the attack card click Retarget. Tick Test Goblin, click Retarget, then confirm.",
        expected: "A list of tokens opens. Afterwards the attack card targets Test Goblin and shows Hit or Miss.", prepare: unTargeted,
        check: (data, h) => result(names(last(h, "attack")) === "Test Goblin", `Attack card targets ${names(last(h, "attack")) || "nothing"}.`)
      },
      {
        id: "damage-after", instruction: "Do not target anything. Click Damage on the Mace card and roll. Then apply the damage from the damage card. If the attack missed, press Skip.",
        expected: "The damage card targets Test Goblin. Only Test Goblin loses hit points.", prepare: unTargeted,
        check: (data, h) => {
          const card = last(h, "damage");
          const fighter = data.fighter.system.attributes.hp.value;
          const goblin = data.goblin.system.attributes.hp.value;
          return result(names(card) === "Test Goblin" && fighter === 30 && goblin < 50, `Damage card targets ${names(card) || "nothing"}. Fighter ${fighter}/30 HP, goblin ${goblin}/50 HP.`);
        }
      }
    ]
  }
];
