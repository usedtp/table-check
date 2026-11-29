import { MODULE_ID, TITLE, registerSettings, cfg } from "./settings.mjs";
import { log, recentTrace } from "./diag.mjs";
import { registerChecks, warningsFor } from "./check.mjs";
import { registerCards } from "./cards.mjs";
import { registerLedger, entriesFor } from "./ledger.mjs";
import { retarget, plan } from "./retarget.mjs";
import { registerDisposition, openDialog, scan } from "./disposition.mjs";
import { registerApply, injectApplyCheck } from "./effects.mjs";
import { registerTodo, addItem, removeItem, listItems } from "./todo.mjs";
import { suite } from "./selftest.mjs";
import { scenarios } from "./scenarios.mjs";

const api = {
  /** GM: move a card's targets to the given tokens (default: the GM's current targets). */
  retarget: (message, opts) => retarget(message, opts),
  plan: (message, tokens) => plan(message, tokens),
  /** Warnings for an activity against tokens, without prompting. */
  warnings: (activity, tokens, opts) => warningsFor(activity, activity?.actor, tokens, opts),
  ledger: (actor, messageIds) => entriesFor(actor, messageIds),
  dispositions: scene => scan(scene),
  openDispositions: scene => openDialog(scene),
  /** GM to-do bar. Other modules add items: { id, lines: string[], actions: [{ label, run }], message, actors, check }. */
  todo: { add: item => addItem(item), remove: id => removeItem(id), list: () => listItems() },
  report: (category = "error") => log().openReport(category, { trace: recentTrace() })
};

Hooks.once("init", () => {
  registerSettings();
  game.modules.get(MODULE_ID).api = api;
  registerChecks();
  registerCards();
  registerLedger();
  registerDisposition();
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
