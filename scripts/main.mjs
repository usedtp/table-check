import { MODULE_ID, TITLE, registerSettings, cfg } from "./settings.mjs";
import { log } from "./diag.mjs";
import { api } from "./api.mjs";
import { registerChecks } from "./check.mjs";
import { registerCards } from "./cards.mjs";
import { registerLedger } from "./ledger.mjs";
import { registerDisposition } from "./disposition.mjs";
import { registerApply, injectApplyCheck } from "./effects.mjs";
import { registerTodo } from "./todo.mjs";
import { registerReactions } from "./reactions.mjs";
import { suite } from "./selftest.mjs";
import { scenarios } from "./scenarios.mjs";

Hooks.once("init", () => {
  registerSettings();
  game.modules.get(MODULE_ID).api = api;
  registerChecks();
  registerCards();
  registerLedger();
  registerDisposition();
  registerReactions();
  // dnd5e's own render hook: fires after the card content is built, so the effect box stays.
  Hooks.on("dnd5e.renderChatMessage", (message, html) => injectApplyCheck(message, html));
});

Hooks.once("ready", () => {
  registerApply();
  registerTodo();
  log().info("ready", { gm: game.user.isGM, warnMode: cfg.warnMode, retargetApplied: cfg.retargetApplied, advantageChange: cfg.advantageChange });
  try {
    (game.modules.get("usedtp-logger")?.api ?? globalThis.UsedtpLogger)?.selfTest?.register(MODULE_ID, suite, { title: TITLE });
  } catch (err) {
    log().error("self-test register failed", err);
  }
  // Optional: only when usedtp Test Bench is on.
  try {
    globalThis.TestBench?.register(MODULE_ID, scenarios);
  } catch (err) {
    log().error("scenario register failed", err);
  }
});
