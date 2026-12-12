# Changelog

## 0.15.1
- Fixes for rules that change with character level (checked at levels 1 to 20 against the 2024 PHB).
- Eldritch Blast no longer warns "too many targets" from level 5. It fires 2 beams at level 5, 3 at 11 and 4 at 17, each at the same or a different target, and the target limit now counts one per beam from dnd5e's cantrip tier.
- The Deflect Attacks reminder now also shows for non-physical damage once the Monk has Deflect Energy (Monk 13).
- Spells whose target count grows when cast with a higher slot (such as Animate Dead) now count the extra targets. The count read the spell's base level instead of dnd5e's scaling.
- Live self-test: new step "levels" checks Eldritch Blast at Warlock 5 and Deflect Energy at Monk 12 and 13 with the real 2024 class and spell items.

## 0.15.0
- Cover now works on hex and gridless scenes. On a hex grid the lines go to the six corners of the target's hex: all six blocked is Total, five Three-Quarters, one to four Half. On a gridless scene a creature's space is its token's box.
- Cover now counts heights. Each line runs from the middle of the attacker's height to the middle of the target's. A creature in the way blocks only where the line passes within its height, so a creature flying over another is not covered by it. A wall on a Foundry scene level blocks only within that level's heights; a wall on no level stands at every height.

## 0.14.1
- Live self-test only, no change in play. Three steps failed on 0.14.0 because of where the test tokens stood: the test ally was in the line to the far goblins, so they rightly had Half Cover, and the test goblin next to the fighter rightly gives a thrown Javelin Disadvantage. The ally now stands on the other side of the fighter, the far goblin is off that row, and the throw step expects the close-combat note.

## 0.14.0
- New check: Cover. On attack cards the GM sees which targets have Half Cover (+2 AC), Three-Quarters Cover (+5 AC) or Total Cover, worked out from the scene's walls with lines from the attacker's best corner to the corners of the target's square. A visible creature in the way gives Half Cover. Open doors do not block. Square grids only. The player is not prompted and the card's Hit or Miss is not changed. New world setting "Check: Cover", on by default.

## 0.13.0
- New check after the attack dialog for weapons that can be thrown (Javelin, Dagger, Handaxe and the like). Before the dialog the player has not chosen to swing or throw, so only the throw range could be checked. Now the chosen mode is checked too: a swing at a target beyond reach, or a throw with an enemy within 5 ft, shows the "Check your targets" prompt before the d20 is rolled. Continue rolls with the mode, ability, mastery, Advantage and situational bonus chosen in the dialog, without showing it again.

## 0.12.0
- Retarget now counts what the attacker brings to every target: its own conditions (Blinded, Frightened, Poisoned, Prone and Restrained give Disadvantage, Invisible gives Advantage) and its own effects as dnd5e reads them, such as Reckless Attack. More retargeted attacks now keep or change Advantage and Disadvantage correctly on their own, where before they were only flagged for the GM.

## 0.11.0
- New: Reaction reminder on a hit. When an attack hits a player's creature that has Shield, Defensive Duelist, Uncanny Dodge or Deflect Attacks ready, the player gets a whisper before damage, naming each Reaction and, for Shield and Defensive Duelist, whether the attack would then miss. If the player cannot see the attack card, the GM gets the whisper instead. New world setting "Reaction reminder on a hit", on by default.

## 0.10.1
- The live self-test has a new last part, "fixtures": it saves the real Foundry and dnd5e data it makes (a test actor, weapon, spell, token, attack and damage cards and their rolls) as JSON files in the Data folder under usedtp-fixtures/table-check. Node tests can then be built from real data. No change in play.

## 0.10.0
- New warning, under the range check: a ranged attack with an enemy within 5 ft that is not Incapacitated gets the note "Disadvantage: ranged attack with an enemy within 5 ft" (2024 rules, Ranged Attacks in Close Combat). The roll is not changed. Hidden tokens are not counted, so the note never gives one away.
- When a player clicks Continue on the target prompt, the attack or use now runs again with everything it started with: Roll Mode, Advantage or Disadvantage set by a macro or another module, and extra bonuses. Before, some of these were dropped.
- Faster chat: cards are checked for the effect box only on the GM's and the author's screens, and the "all effects applied" mark is written once, by the GM, instead of by two browsers that redrew the card each time.
- Self-test cards and scenes are now recognised by usedtp Logger's own check, not by a folder or scene name. No change in play.

## 0.9.0
- Table Check now uses usedtp Logger's shared module logger. Error and Unclear reports carry the module's recent steps from usedtp Logger itself. No change in play.
- The live self-test is split into parts (warnings, retarget, advantage, dispositions, todo, effects, picker), so a failed part can be run again on its own, and it can be tried from a branch before a release.
- Needs usedtp Logger 1.9.0 or later.

## 0.8.1
- The live self-test no longer changes Table Check's world settings while it runs. Before, players lost the target prompt during the run, and a reload partway left the settings changed. The test's values now stay in the GM's browser only.

## 0.8.0
- Retarget no longer pushes hit points above the maximum. Before, damage undone from a creature that had since been healed left it over its maximum.
- Retarget moves the targets on the cards first, then undoes and applies damage and effects. If something fails partway, the card still shows what was already done and which step stopped, so you can finish by hand.
- Damage or healing applied from the GM to-do bar (Apply full, Apply half, Apply healing) is now recorded, so Retarget can undo it.
- One distance rule everywhere: Prone Advantage, Paralyzed and Unconscious Critical Hits and the distances in the Fix targets list now use the scene's grid rule and elevation, like the range check. A Prone creature 30 ft overhead no longer counts as within 5 ft.
- Retarget applies damage to a new target at full value on attack cards. Before, it reused the half or double the GM had picked for the old target; the card now notes it instead.

## 0.7.1
- Fix targets list, for players: a token whose side is Secret now shows as Hostile, so the list no longer tells players its side is hidden. Only creatures the player can see on the map right now are listed. Before, every creature on a scene the player was not viewing was listed. The GM's list is unchanged.

## 0.7.0
- Security: when a player clicks Apply on a spell or feature card for a creature they don't own, the GM's browser now checks who asked. It applies the effect only if that player made the card and can see it, the card is still within its check time, and each creature is one the card is for (its targets, the caster for Apply to caster, or the player's own targets on a card with no targets). Before, any player could make the GM's browser apply any card's effect to any creature. The request goes through usedtp Logger's GM helper, which knows the real sender.
- Security: the GM's browser works out the warnings on a player's card again from the card's targets and corrects them if the player's browser left any out. Only the player's "confirmed" (they chose Continue) is kept.
- If the GM's browser refuses an Apply, the player sees why.
- Needs usedtp Logger 1.8.0 or later.

## 0.6.3
- The Fix targets list (shown when you attack or cast with the wrong or no target) now tells creatures with the same name apart: "Skeleton 1", "Skeleton 2", and so on, each with its distance in feet. Ticking a box puts the target icon on that creature on the map at once, and moving the pointer over a row highlights it. Cancel puts your original targets back.

## 0.6.2
- Fix: the target list and the Prone check on Retarget measured from where a token was drawn, not where it ends up. On Foundry v14 a token's position follows its move animation for a moment, so an attack right after a move could list creatures by the wrong distance and give Prone the wrong Advantage or Disadvantage. Both now use the saved position, as the range check already did.

## 0.6.1
- Self-test fix: the far test goblin now has hit points, so it no longer also counts as at 0 HP. No change in play.

## 0.6.0
- New check: Target out of range (on by default), in the player prompt and the GM card warnings. One warning per target.
- Ranged and thrown attacks beyond normal range get "Disadvantage: beyond normal range". The roll is not changed.
- Distance is token edge to token edge, using the scene grid and elevation.
- Area and Self uses are not checked.

## 0.5.1
- Damage or healing rolled after a Retarget now goes to the retargeted creatures. Before, dnd5e used the roller's map targets, so it could land on the selected token.
- Test Bench: "Retarget from the list" has a step for this.

## 0.5.0
- Three guided scenarios for usedtp Test Bench (optional): Friendly Fire prompt, Retarget from the map, Retarget from the list.
- Creatures made by a Table Check scenario are checked like real ones.

## 0.4.1
- Token dispositions window: the "Also set each actor's default token" checkbox showed its raw text key. Foundry v14 will not look up a language key named "prototype"; renamed.

## 0.4.0
- Token dispositions window: tick rows (or Tick all) and set them all to one side with **Set ticked rows to**. Rows show the token picture, hidden and in combat.
- New setting: open the window when a scene opens (When something looks wrong, Always, Never). GM only, once per scene per session.

## 0.3.2
- GM: each row in the target list has a side dropdown (Friendly, Neutral, Hostile, Secret). Changing it updates the token at once.

## 0.3.1
- Fix targets list: only creatures in the caster's combat, within the spell or weapon's range, and in the caster's sight are listed up front. Everyone else is under a closed "Others" section. Hidden tokens and map pins (no hit points) are no longer listed.
- Retarget list: combatants up front when the card's creature is in a combat, the rest under "Others".
- The target limit shows the base number (Bless: 3) with a note that upcasting allows more.

## 0.3.0
- Check your targets: **Fix targets** opens a list of the scene's tokens. Allies are listed first for buffs and heals, enemies first for attacks and harmful spells. Current targets come ticked; the spell's target limit is shown. OK makes the ticked creatures your targets and uses the spell or attack again. Hidden tokens are not listed for players.
- Retarget's token list now uses the same picker, with the card's current targets ticked.
- Save spells with no target (Toll the Dead) say no one is asked to save, instead of mentioning Hit or Miss.

## 0.2.0
- GM to-do bar and effect check on spell and feature cards moved here from Roll Lessons. Settings: GM to-do bar, Effect check (both on).
- To-do items drop when their card or a creature they name is deleted. Show message says when the card is gone.
- Cards and creatures made by usedtp self-tests are ignored by the to-do bar, the effect check and the player prompt.
- Retarget with nothing targeted on the map opens a list of the scene's tokens to tick.
- API: `api.todo.add/remove/list` for other modules (Roll Lessons uses it for effects turned off).
- Dice So Nice animation is no longer awaited when a retarget adds a d20.

## 0.1.0
- First release.
- Target warnings: Friendly Fire, Enemy buffed, No target, Too many targets, Target at 0 HP.
- Player prompt before the roll (Continue or Fix targets) and GM warning on the card. Setting picks either or both.
- GM Retarget button on usage, attack and damage cards. Moves every card from the same use to the GM's targets. Hit/Miss follows the new AC; resistances follow the new target when damage is applied.
- Undo and reapply (default): damage, healing and effects that reached the wrong creature are undone and applied to the new targets. Save cards by the old targets are deleted; new targets get a save note.
- Advantage from the target's conditions (2024 PHB) is checked on retarget. The first d20 stays; a second d20 is rolled if needed. Setting: adjust or flag only.
- Disposition fixer: token controls button and a check when combat starts. Bulk fix, optionally on each actor's default token.
- Live self-test for usedtp Logger.
