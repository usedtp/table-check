import { log } from "./diag.mjs";
import { warningsFor } from "./check.mjs";
import { entriesFor } from "./ledger.mjs";
import { retarget, plan } from "./retarget.mjs";
import { openDialog, scan } from "./disposition.mjs";
import { addItem, removeItem, listItems } from "./todo.mjs";

/** game.modules.get("table-check").api. No hooks here, so the self-test dry run can set it from a branch. */
export const api = {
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
  /** usedtp Logger adds this module's recent calls to the report itself. */
  report: (category = "error") => log().openReport(category)
};
