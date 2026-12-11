# Learnings for agents working on table-check

One line each: what happens, what to do, date, how checked. Shared usedtp facts (CI, test kit, logger API, v14 sockets and queries) are in usedtp-logger docs/LEARNINGS.md; read that first.

## CI and tests
- CI is the shared usedtp workflow, pinned by SHA in .github/workflows/check.yml (both the `uses` SHA and `ci-ref`); the required status check is named "check / check". release.yml runs it before publishing. `npm install` once before `npm test`. (2026-12-11)
- `npm test` runs every tests/*.test.mjs with `node --test`, each file in its own process, so a new test file needs no package.json edit. The four older files (rules, diag, check, scenarios) are plain scripts with their own mocks; they count as one test each. (2026-12-11)
- New tests use tests/helpers/world.mjs: the shared kit plus actors (HP, effects, owners), tokens, chat cards (author, whisper, blind, visible), fromUuidSync and the real usedtp Logger GM helper from node_modules. (2026-12-11)
- The committed module.json `download` pointed at release 0.1.0; release.yml rewrites it at publish, so only the repo copy was stale. Fixed to the current version in the CI change. (2026-12-11, TC-10)
- Run lint locally: install eslint@9.39.1 and @eslint/js@9.39.1 in a scratch folder, copy node_modules/usedtp-logger/ci/eslint.config.mjs next to it, run its eslint with `-c` on scripts and tests. (2026-12-11)
