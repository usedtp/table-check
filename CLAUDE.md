# Table Check: guide for agents

Foundry VTT v14 module for dnd5e 6.x: warns a player before a roll aimed at the wrong targets (friendly fire, enemy buffed, no target, too many, target at 0 HP, out of range), shows the same warnings to the GM on the card, retargets a finished use (hit/miss, damage, saves, effects move to the new targets) and fixes token dispositions. Entry point: scripts/main.mjs. Read the test lines of docs/LEARNINGS.md before changing anything (`grep -n -i -A1 "test\|mock\|kit" docs/LEARNINGS.md`); add a line there for every bug you find or rule you learn.

## Files
- `rules.mjs` pure rules (no Foundry calls); `world.mjs` reads Foundry and dnd5e data into the shapes rules.mjs takes.
- `check.mjs` the pre-roll check and its prompt; `cards.mjs` GM warnings on cards; `retarget.mjs` Retarget; `effects.mjs` and `ledger.mjs` apply and undo HP and effects; `todo.mjs` card to-do lines; `picker.mjs` the token list; `disposition.mjs` the disposition fixer.
- `settings.mjs` MODULE_ID and settings; `api.mjs` the module api; `scenarios.mjs` usedtp Test Bench scenarios; `selftest.mjs` the live self-test; `diag.mjs` the logger template (change only MODULE_ID and TITLE).

## Tests
- How to write and run tests: the usedtp testing guide, foundry-testing/TESTING-GUIDE.md in the project's shared folder (/mnt/project-files). Follow it.
- `npm install` once. `npm test` runs tests/*.test.mjs on node:test and prints only failures.
- One file while working: `node --test --test-reporter=spec tests/check.test.mjs`; one test: add `--test-name-pattern "<part of the name>"`.
- Before each commit: `npm run check` runs what CI runs (syntax, lint, tests, module.json and CHANGELOG, coverage floor).
- Setup: tests/helpers/world.mjs `setup()` on the shared kit v2 (`installWorld` from `usedtp-logger/test-kit`), with `env.actor`, `env.token`, `env.card`, `env.dialogAnswers`. Never mock `game`, `ui`, `Hooks`, `foundry` or `CONFIG` in a test file; add what the kit lacks to the helper with a `KIT-GAP:` comment.
- Hooks fire for real: `await env.settle()` after a create, update or delete. Applying an effect starts a 300 ms refresh timer: use fake timers (`mock.timers`) and run or reset them before the test ends.
- Live self-test steps: write new ones with `t.check` (the list form: place, do, expect, never; usedtp-logger README, "Live steps: the list form"), copied from the closest passing step (`node node_modules/usedtp-logger/ci/live-steps.mjs --like "<words>"`). CI step livesteps refuses fixed waits (setTimeout, pause, sleep) in live step files and any rise above live-steps-baseline.json. A new kind of live fault is fixed in the kit, not with a note here.

## Rules for changes
- CI also breaks your changed lines in scripts/ on purpose (9 in 10 must make a test fail, inside the check's usual time), and a CHANGELOG fix line needs a test that fails on the code before the fix and must end with `(why: <cause>)`, one of the causes in usedtp-logger ci/breakcheck.mjs `WHY`. Test fault counts in test-quality-baseline.json only go down (`node node_modules/usedtp-logger/ci/test-quality.mjs --write` after lowering one). The issue "Breaks no test caught (nightly)" lists breaks you must catch when you change those files.
- New code that reads a token's position, picks the active GM, checks what a player can see, saves a file, whispers the GMs or looks up 2024 content uses `UsedtpLogger.doors` (usedtp-logger README, "Doors"). CI counts the raw uses left in scripts/ (test-quality-baseline.json, raw* kinds); they only go down.
- Branch and PR; merge only after the "check / check" CI job passes.
- Test-only changes merge without a release. A change under scripts/, lang/ or styles/ bumps module.json version and adds a CHANGELOG `## x.y.z` entry in the same PR; the release workflow builds the tag, zip and manifest. Never delete, overwrite or re-tag a release.
- The usedtp-logger pin is the same SHA in package.json and .github/workflows/check.yml (`uses` and `ci-ref`).
- No player character names anywhere (code, tests, docs, commits).
