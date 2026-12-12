# Learnings for agents working on table-check

One line each: what happens, what to do, date, how checked. Shared usedtp facts (CI, test kit, logger API, v14 sockets and queries) are in usedtp-logger docs/LEARNINGS.md; read that first.

## CI and tests
- CI is the shared usedtp workflow, pinned by SHA in .github/workflows/check.yml (both the `uses` SHA and `ci-ref`); the required status check is named "check / check". release.yml runs it before publishing. `npm install` once before `npm test`. (2026-12-11)
- `npm test` runs every tests/*.test.mjs with `node --test`, each file in its own process, so a new test file needs no package.json edit. `npm run check` runs what CI runs (syntax, lint with no-undef, tests, module.json, coverage), lint tools included; no scratch eslint setup needed. (2026-12-11, logger bd31fd3)
- Every test builds its world with tests/helpers/world.mjs `setup()`: kit v2 `installWorld` (real-shaped documents, hooks fire on create/update/delete, permissions, fromUuidSync, UsedtpLogger.forModule, the real GM helper) plus dnd5e bits: HP, statuses, hasPlayerOwner, card activities, a bare `document` and a DialogV2 that takes queued answers (`env.dialogAnswers`). Lines marked `KIT-GAP:` are what the kit lacks. No test file mocks game, ui, Hooks, foundry or CONFIG. (2026-12-11)
- Kit v2 fires document hooks, so applying an effect now runs effects.mjs `refreshApplyBoxes` (a 300 ms timer that reads `document`). A test that blanks `document` or ends quickly must fake setTimeout and run or reset the timers. (2026-12-11, tests/lows.test.mjs, failed until fixed)
- Kit v2 `update()` diffs like Foundry: a flag set to the value it already has is not in the update's changes. Assert on the document's flags after the write, not on the changes. (2026-12-11, tests/check.test.mjs TC-15, failed until fixed)
- Kit v2 gives `UsedtpLogger.selfTest.isSandbox` (always false). To test the folder-name fallback, `delete UsedtpLogger.selfTest` first. (2026-12-11, tests/lows.test.mjs)
- The committed module.json `download` pointed at release 0.1.0; release.yml rewrites it at publish, so only the repo copy was stale. Fixed to the current version in the CI change. (2026-12-11, TC-10)

## GM requests (0.7.0)
- Player to GM: the effect Apply uses `UsedtpLogger.gm` request "applyEffects" (effects.mjs). `validateApply` rejects unknown keys, and accepts only the card's author, a card the sender can see, inside its check window, for creatures in `allowedFor` (card targets, caster for Apply to caster, the sender's own `user.targets` on a card with no targets). No socket listener is left. (2026-12-11, tests/effects-gm.test.mjs)
- `message.visible` answers for this browser's user only; the GM checks the sender with `visibleTo` in effects.mjs. (2026-12-11)
- Inferred, not checked live: the GM's copy of another user's `User#targets` follows that player's targeting (Foundry broadcasts target changes for the target pips). The no-targets Apply relies on it; confirm in a live world. (2026-12-11)
- Card warnings: every GM recomputes them with `cardFlags` in createChatMessage; the active GM writes them when they differ (warnings [] and confirmed false when none, not a `-=` delete). (2026-12-11, tests/check.test.mjs)
- `ci/check-module.mjs` matches `.gm.register(`; code that calls `gm.register(` on a local variable is not caught, so set the logger minimum by hand. (2026-12-11)

## Target list (0.7.1)
- Players' Fix targets list goes through `listable` and `shownDisposition` in picker.mjs: Secret shows as Hostile, and a player lists only tokens with `object.isVisible === true` (a token on an unviewed scene has no object). `side()` in rules.mjs already counts Secret as hostile, so warnings and sorting need no change. (2026-12-11, tests/picker.test.mjs)
- table-check shows no AC or DC to players itself; the AC in target descriptors is dnd5e's own shape and dnd5e decides what its card shows. (2026-12-11, grep)

## Retarget (0.8.0)
- Order in `retarget()`: work out every card update, write cards, then undo HP and effects, then reapply, then warnings. Any throw is caught, a "failed" note and `record.failed = step` go on the card, then the error is rethrown for `log().guard`. Keep new write steps inside that try. (2026-12-11, tests/retarget.test.mjs)
- `undoHp` caps HP at `max + tempmax` only when `current.max` is given; ledger.mjs passes dnd5e `hp.max` (without tempmax). (2026-12-11)
- `targetModes(statuses, null)` treats null as within 5 ft (`null <= 5` is true). `modesAgainst` passes `rangeDistance(...) ?? Infinity`; never hand it a raw rangeDistance result. (2026-12-11, bug found while removing feetBetween)
- `feetBetween` and `gapFeet` are gone; use `rangeDistance` (world.mjs). picker `relevantFor` takes the distance function and keeps tokens whose distance is null. (2026-12-11)

## Self-test settings (0.8.1)
- The self-test sets its values with `withTestSettings` (settings.mjs): `cfg` reads them first, in this browser only, and they are dropped in `finally`. Never `game.settings.set` a Table Check setting from the suite. Code that needs a setting reads `cfg`, not `game.settings.get`, or the test values are missed. (2026-12-11, tests/selftest-settings.test.mjs)
- Bug caught while editing: removing an import that is still used passes CI lint, because no-undef is off. Check with eslint no-undef on and Foundry globals declared (see usedtp-logger learnings) after changing imports. (2026-12-11, selftest.mjs lost MODULE_ID)

## Logger adapter and dry run (0.9.0)
- scripts/diag.mjs is usedtp-logger templates/diag.mjs with only MODULE_ID and TITLE changed; CI fails if anything else differs once the logger minimum is 1.9.0. Never edit it; the old ring trace is gone. Reports carry the logger's own trace (time, level, message, no data), so put what a report needs in its context. (2026-12-11, TC-14)
- The adapter asks `UsedtpLogger.forModule` at every call, so Node tests set `globalThis.UsedtpLogger`; a mock under `game.modules.get("usedtp-logger").api.register` is no longer read. Fixed the env.logged problem from 0.8.0. (2026-12-11, tests/check.test.mjs, tests/retarget.test.mjs)
- The api object lives in scripts/api.mjs with no hooks, so `dryRunSetup` can set this commit's api without registering hooks twice. (2026-12-11)
- Design issue found while splitting the suite into features: the retarget steps used the attack card made in the warnings steps, so retarget could not run alone. Each feature now makes its own card with `attackOn`. Keep features independent: only actors and tokens made before the first feature are shared. (2026-12-11, scripts/selftest.mjs)

## Lows (0.10.0)
- Rerun after the target prompt: dnd5e 6.0.6 builds `message.data.system.targets` (use and attack) and `config.hookNames` (attack) before the pre hooks fire. A rerun with those copied would roll against the old targets and fire every preRoll hook twice. `rerunConfigs` (check.mjs) deep-copies the configs and drops targets, hookNames, subject, target AC, the dialog class and options, and hasConsumption. Found reading dnd5e 6.0.6 `activity/mixin.mjs` use() and `activity/attack.mjs` rollAttack(). (2026-12-11, TC-12, tests/check.test.mjs)
- `foundry.utils.deepClone` copies plain objects and arrays only; events and activities stay the same object. Test mocks must do the same, or an event looks copied. (2026-12-11)
- `effectsApplied` is written only by the active GM, in a setTimeout after the render hook (`markApplied`, effects.mjs). With no GM online the flag is not written; the check just runs again on the next render. (2026-12-11, TC-11)
- One helper set in world.mjs: `docFrom`, `hpOf` (ledger shape; todo builds its `hpKey` from it), `L` for every string, `inSandbox` (usedtp Logger `selfTest.isSandbox`, folder name only without the logger). Do not add local copies. (2026-12-11, TC-13)
- Close combat (TC-17): `rangedAttack` treats a melee-and-thrown weapon as melee until the roll's mode says thrown, so the player prompt warns only for ranged-only weapons and ranged spell attacks; the attack card, which knows the mode, warns for a thrown weapon too. Hidden tokens are skipped so a player prompt never reveals one. "That can see you" is not checked. (2026-12-11, tests/check.test.mjs)
- Coverage floor is on (coverage-baseline.json): CI fails when a scripts/ file drops below its figure or a new file is never loaded. After tests that raise a figure, run `node node_modules/usedtp-logger/ci/coverage.mjs --write` and commit the baseline. (2026-12-11)
- All test files run on node:test and no test waits on a real clock: effects-gm, retarget and lows fake setTimeout (`mock.timers`) and call `mock.timers.reset()` after each test. Do not use `env.fakeTimers(t)` where a test compares card timestamps with Date.now(): it fakes Date at 0. (2026-12-11)
- The kit's ids repeat from one setup() to the next (id0001, id0002...). Module state keyed by id (disposition.mjs `shownScenes`) leaks between tests: give such documents an `_id` no other test uses. (2026-12-12, tests/disposition.test.mjs, failed until fixed)
- main.mjs hooks in on import, so tests/main.test.mjs imports `../scripts/main.mjs?copy=N` once per test; coverage still counts it as scripts/main.mjs. (2026-12-12)
- Kit gaps the helper fills: User#isActiveGM, an element whose querySelector gives clickable stubs (`el.click(selector)`), and a `table-check` entry in game.modules so main.mjs can set its api. (2026-12-12)
- Real-data fixtures: the self-test's last part ("fixtures", 0.10.1) saves actor, weapon, spell, token, attack and damage cards and their rolls as JSON to Data/usedtp-fixtures/table-check. Copy them into tests/fixtures (check for user ids and names first) before writing Node tests on them. Not run live yet. (2026-12-12)

## Reaction reminder (0.11.0)
- dnd5e 6.1.2 spells: `system.method` ("spell", "pact", "innate", "atwill", "ritual") and `system.prepared` (0 unprepared, 1 prepared, 2 always); `CONFIG.DND5E.spellcasting[method]` says whether it `prepares` and uses `slots`. Slots are `system.spells.spell1..9` and `pact` (with its own `level`). reactions.mjs falls back to method names when CONFIG is missing (Node tests). (2026-12-12, read dnd5e module/data/item/spell.mjs and config.mjs)
- SRD 2024 items carry `system.identifier` (shield, uncanny-dodge, deflect-attacks); reactions are matched by identifier, then by slugged name. The live step "reactions" checks the real Shield from dnd5e.spells24. (2026-12-12)
- Foundry i18n reads nested keys: a key with a dot inside one JSON key ("shield.miss") is not found. Use flat names (shieldMiss). (2026-12-12, caught in review before commit)
- A world reminder must not leak a hidden roll: reactions.mjs whispers the player only when `visibleTo(card, player)` (now in world.mjs, shared with effects.mjs), else the GM. (2026-12-12, tests/reactions.test.mjs)
- Kit: `update({ ownership: { default: 0 } })` merges deeply and keeps a player's OWNER; remove it with `"ownership.-=p1": null`. (2026-12-12, tests/reactions.test.mjs, failed until fixed)
- module.json `download` still pointed at 0.8.1 although an earlier line said it was fixed; set to the release version with each bump. (2026-12-12)

## Attacker modes (0.12.0)
- dnd5e 6.1.2 works out an attack's Advantage in activity/attack.mjs: `D20RollModificationField.combineFields(actor.system, ["abilities.<abl>.attack.roll", "rolls.attack", "rolls.attack.<actionType>"], { rules: { category: "attack", actor, item, rollData } })`. Its source counts a stored `mode` of 1 or -1 too. world.mjs `effectModes` calls the same thing from `dnd5e.dataModels.shared`, so an attacker's effects (Reckless Attack) count for Retarget. (2026-12-12, read dnd5e source; live step "advantage" checks dnd5e and the module agree)
- Only Poisoned is automated by dnd5e as attacker Disadvantage (`conditionEffects.attackDisadvantage`); the other 2024 attacker conditions are added by rules.mjs `attackerModes`. Faerie Fire and Guiding Bolt effects have no changes, so they stay unread. (2026-12-12, read dnd5e config.mjs and the spells24 pack)
- Kit: no dnd5e global. tests/helpers/world.mjs `env.dnd5eRollFields()` stands in for combineFields, reading only `.mode`. (2026-12-12)

## Thrown mode check (0.13.0)
- dnd5e 6.1.2 rollAttack sets `rollConfig.attackMode` (last used flag, else the first of `item.system.attackModes`) before `dnd5e.preRollAttackV2`, but the player can change it in the dialog. The chosen mode is first known in `dnd5e.postAttackRollConfiguration(rolls, config, dialog, message)` as `rolls[0].options.attackMode`; returning false stops the roll. (2026-12-12, read dnd5e module/documents/activity/attack.mjs and dice/basic-roll.mjs; live step under "warnings" checks the hook gets the mode)
- The roll dialog works on a deep clone of the process config, so `config.rolls` in the post hook is the caller's, not the built roll. A rerun with `configure: false` runs `applyKeybindings` again, which resets `advantageMode` from the advantage booleans: check.mjs carries the dialog's choice in a roll option and puts it back in `dnd5e.postBuildAttackRollConfig`. (2026-12-12, read dnd5e source; tests/check.test.mjs "17:")
- A stale `options.attackMode` in `config.rolls[0]` wins over the new one, because rollAttack merges the caller's first roll config over its own. The rerun sets it to the chosen mode. (2026-12-12, read attack.mjs mergeConfigs call)

## Cover (0.14.0)
- SRD 5.2 Cover: Half +2 AC and Dexterity saves, Three-Quarters +5, Total can't be targeted directly; only the most protective degree counts. The corner method (1-2 lines blocked Half, 3 Three-Quarters) and "a creature gives cover" are from memory of the DMG and PHB, not checked against the 2024 text. (2026-12-12, SRD 5.2 cover text read on a third-party SRD page)
- Walls are usually drawn on grid lines, so a corner-to-corner line can run along one. rules.mjs moves every corner 2% inside its square and counts only proper crossings; tests/cover.test.mjs "grid line" checks it. (2026-12-12)
- An obstacle is a wall that blocks movement or sight and is not an open door. Both are read because wall_toggle sets walls' movement to none while a mode is on, and the walls still stand. (2026-12-12, read wall_toggle core.mjs)
- dnd5e 6.1.2 has statuses coverHalf, coverThreeQuarters, coverTotal; a target with one is skipped so the GM's own call wins. (2026-12-12, read dnd5e config.mjs)
- Kit: no compendium packs; tests/helpers/world.mjs `env.packs(ids)` adds them, and tests/selftest-suite.test.mjs runs the live suite's outline with a recording runner. (2026-12-12)
- A new check can break an older live self-test step that the Node tests never run: 0.14.0's cover check put "halfCover" on the range step's card (the Test Ally stood on the line to the far goblin) and a step that expected no cover got Half; the 0.13.0 throw step expected no new warning but Test Goblin stands next to the fighter, so a throw rightly adds close-combat Disadvantage. Token spots live in selftest.mjs `LAYOUT`; tests/selftest-layout.test.mjs checks the fighter sees every goblin it attacks in plain view and only Test Goblin is next to it. Place new self-test tokens through LAYOUT. (2026-12-12, Mick's live run on 0.14.0, fixed in 0.14.1)
- Kit tokens have no occupied grid spaces and kit grids do not measure, so rangeDistance is null in Node; `env.measureSquares(scene)` adds both on a square grid. (2026-12-12)
