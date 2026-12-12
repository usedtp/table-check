# Table Check

Catches targeting mistakes in dnd5e and lets the GM fix them after the roll.

## What it does
- **Warns before the roll.** The player gets "Check your targets" when one of the checks below fails. **Fix targets** opens a list of the scene's tokens (allies first for buffs, enemies first for attacks) to tick, then uses it with them. **Continue** rolls as targeted. Checks:
  - **Friendly Fire:** an attack or harmful spell is aimed at a creature on the same side, or at itself.
  - **Enemy buffed:** a heal or buff is aimed at a creature on the other side.
  - **No target:** an attack, or a spell that needs targets, with nothing targeted. Area spells are skipped.
  - **Too many targets:** more than the spell or feature allows.
  - **Target at 0 HP:** a monster that is already down.
  - **Target out of range:** beyond reach or range, measured token edge to token edge. Beyond a weapon's normal range is a Disadvantage note only.
  - **Thrown or swung:** a weapon that can be thrown (Javelin, Dagger, Handaxe) has no mode until the attack dialog. After the dialog, the chosen mode is checked: a melee swing at a target beyond reach, or a throw with an enemy next to the thrower, stops the roll with the same prompt. Continue rolls with everything chosen in the dialog, without showing it again.
- **Warns the GM on the card.** The same warnings show at the top of the card, GM only, marked "player confirmed" when the player chose Continue.
- **Cover on attack cards (GM only).** "Half Cover (+2 AC)", "Three-Quarters Cover (+5 AC)" or "Total Cover, can't be targeted directly", worked out from the scene's walls: lines from the attacker's best corner to the corners of one of the target's spaces; on a square grid 1 or 2 of 4 blocked is Half, 3 Three-Quarters, 4 Total; on a hex grid 1 to 4 of 6 is Half, 5 Three-Quarters, 6 Total; on a gridless scene a space is the token's box. A visible creature in the way gives Half Cover. Heights count: each line runs from the middle of the attacker's height to the middle of the target's, a creature blocks only where the line passes within its height, and a wall on a scene level only within that level's heights. Open doors do not block. The player is not prompted, and the card's Hit or Miss is not changed: add the AC bonus yourself.
- **Retarget.** Click **Retarget** on any usage, attack or damage card. It uses the tokens you have targeted on the map (hover, press T); with nothing targeted it opens a list of the scene's tokens to tick. Every card from that use moves:
  - Hit/Miss is redone against the new AC. The d20 stays.
  - Damage is applied with the new target's resistances and immunities (dnd5e works these out when Apply is clicked).
  - Saving throws: old targets' save cards are deleted; the card says which new targets must roll.
  - Advantage or Disadvantage from the target's conditions (Prone, Restrained, Invisible, Dodging and so on) is checked again, together with what the attacker brings to every target: its own conditions (Blinded, Frightened, Poisoned, Prone, Restrained give Disadvantage; Invisible gives Advantage) and its own effects as dnd5e reads them (for example Reckless Attack). The first d20 stays; a second d20 is rolled if needed and the higher or lower is kept.
  - Damage, healing and effects already applied to the wrong creature are undone and applied to the new targets.
- **Disposition fixer.** Friendly Fire depends on token disposition. The token controls button (people icon) lists tokens that look wrong (player-owned but not Friendly, Neutral in combat) and fixes them in one go. It also opens when combat starts if anything looks wrong.

- **GM to-do bar.** An orange bar at the top of the GM's screen when something was never applied: effects from spell and feature cards, or damage and healing whose target's hit points did not change. Each item has the button that fixes it. Items go away when fixed, dismissed, or when their card or creature is deleted.
- **Reaction reminder on a hit.** When an attack hits a player's creature that has a Reaction ready for it, the player gets a whisper before damage is rolled: Shield (+5 AC, and whether the attack would then miss), Defensive Duelist (melee attack, Finesse weapon held), Uncanny Dodge (halve the damage) and Deflect Attacks (Bludgeoning, Piercing or Slashing damage). Ready means Shield is prepared with a spell slot or use left, and a feature has a use left. If the player cannot see the attack card, the GM gets the whisper instead, so a hidden roll stays hidden. The active GM's browser sends it.
- **Effect check.** Under spell and feature cards that create effects (Bless, Rage, Mage Armor), says when an effect never reached its creature or nothing was targeted, and applies it in one click.

Deliberate ally targets (hitting a raging ally, a buff by reaction) are fine: Continue, and the GM sees it was confirmed.

## Settings (world)
| Setting | Default |
|---|---|
| Target warnings | Player prompt and GM warning (or Player only, GM only, Off) |
| Check: Friendly Fire | on |
| Check: Enemy buffed | on |
| Check: No target | on |
| Check: Too many targets | on |
| Check: Target at 0 HP | on |
| Check: Target out of range | on |
| Check: Cover | on |
| Retarget after damage or effects were applied | Undo and reapply (or Warn only) |
| Retarget changes Advantage or Disadvantage | Adjust the roll (or Flag only) |
| Check dispositions when combat starts | on |
| Open the disposition list when a scene opens | When something looks wrong (or Always, Never) |
| GM to-do bar | on |
| Effect check on spell and feature cards | on |
| Reaction reminder on a hit | on |

## Limits
- Reaction reminder: whether the creature already used its Reaction this round is not tracked, and Uncanny Dodge's "an attacker you can see" is not checked. Reactions are found by the item's dnd5e identifier or name: Shield, Defensive Duelist, Uncanny Dodge, Deflect Attacks.
- Range is not checked for area uses (the range is to the point of origin) or Self.
- A thrown weapon: before the dialog only the throw range is checked; the chosen mode is checked after the dialog (above). A roll made with the dialog skipped uses the mode dnd5e picks (last used, else the first).
- Features that extend range or remove long-range Disadvantage (for example Sharpshooter, Spell Sniper) are not read.
- Advantage is read from the target's conditions, the attacker's conditions and the attacker's own effects. Spells and features that sit on the target without a condition (for example Faerie Fire, Guiding Bolt) carry no data dnd5e can read, so a roll with only those behind it is flagged, not changed. Frightened is counted without checking the source is in sight.
- Cover: tiles and terrain walls are not read; a wall on no scene level stands at every height; a wall that only blocks sight (a curtain) counts as an obstacle; a target with a dnd5e cover status set by the GM is skipped.
- Too many targets is not checked before the roll for upcast spells; it is checked on the card.
- Effects are reapplied through the card's effects tray; if the card is not in the chat log, the card says to apply them by hand.

## Requirements
- Foundry VTT v14, dnd5e 6.x.
- usedtp Logger 1.9.0 or later.

## Errors and reports
Errors go to usedtp Logger. Every Table Check strip on a card has Error and Unclear buttons. A live self-test runs once per version in the GM's browser. Its last part saves the test data it made to Data/usedtp-fixtures/table-check as JSON, for the Node tests.

## API
`game.modules.get("table-check").api`: `retarget(message, { tokens, ask })`, `plan(message, tokens)`, `warnings(activity, tokens)`, `ledger(actor, messageIds)`, `dispositions(scene)`, `openDispositions(scene)`, `todo.add(item)`, `todo.remove(id)`, `todo.list()`, `report(category)`.

## Release
Bump `version` in module.json, add a CHANGELOG entry, push to main. The workflow tests, tags and attaches module.json and module.zip.

Manifest: `https://github.com/usedtp/table-check/releases/latest/download/module.json`
