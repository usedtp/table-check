import { MODULE_ID, warnGM } from "./settings.mjs";
import { log, recentTrace } from "./diag.mjs";
import { L, esc } from "./world.mjs";
import { warningText, CARD_TYPES } from "./check.mjs";
import { retarget } from "./retarget.mjs";

/* GM-only strip at the top of usage, attack and damage cards: warnings, last retarget, Retarget button. */

export function registerCards() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    try {
      if (!game.user.isGM || !CARD_TYPES.has(message.type)) return;
      if (!message.getAssociatedActivity?.()) return;
      const content = html.querySelector(".message-content");
      // dnd5e fills .message-content again after this hook, so the strip goes just before it.
      if (!content || html.querySelector(".tchk-bar")) return;
      content.before(bar(message));
    } catch (err) {
      log().error("card render failed", err, { messageId: message?.id });
    }
  });
}

function bar(message) {
  const warnings = warnGM() ? message.getFlag(MODULE_ID, "warnings") ?? [] : [];
  const confirmed = message.getFlag(MODULE_ID, "confirmed");
  const record = message.getFlag(MODULE_ID, "retarget");
  const el = document.createElement("div");
  el.className = `tchk-bar${warnings.length ? " tchk-warn" : ""}`;
  const parts = [];
  if (warnings.length) {
    parts.push(`<div class="tchk-head"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(L(warnings.some(w => w.code === "friendlyFire" || w.code === "selfTarget") ? "card.friendlyFire" : "card.check"))}${confirmed ? ` <span class="tchk-confirmed">${esc(L("card.confirmed"))}</span>` : ""}</div>`);
    parts.push(`<ul class="tchk-list">${warnings.map(w => `<li>${esc(warningText(w))}</li>`).join("")}</ul>`);
  }
  if (record) {
    parts.push(`<div class="tchk-record"><i class="fa-solid fa-crosshairs"></i> ${esc(L("card.retargeted", { from: record.from.join(", ") || "-", to: record.to.join(", ") || "-" }))}</div>`);
    if (record.notes?.length) parts.push(`<ul class="tchk-list tchk-notes">${record.notes.map(n => `<li>${esc(n)}</li>`).join("")}</ul>`);
  }
  parts.push(`<div class="tchk-buttons">
    <button type="button" data-tchk="retarget" title="${esc(L("card.retargetHint"))}"><i class="fa-solid fa-crosshairs"></i> ${esc(L("card.retarget"))}</button>
    <button type="button" data-tchk="error" title="${esc(L("card.reportHint"))}">${esc(L("card.error"))}</button>
    <button type="button" data-tchk="unclear" title="${esc(L("card.reportHint"))}">${esc(L("card.unclear"))}</button>
  </div>`);
  el.innerHTML = parts.join("");
  el.querySelector('[data-tchk="retarget"]').addEventListener("click", ev => {
    ev.preventDefault();
    ev.stopPropagation();
    log().guard("retarget", () => retarget(game.messages.get(message.id)));
  });
  for (const category of ["error", "unclear"]) {
    el.querySelector(`[data-tchk="${category}"]`).addEventListener("click", ev => {
      ev.preventDefault();
      ev.stopPropagation();
      log().openReport(category, {
        messageId: message.id, type: message.type,
        targets: (message.system?.targets ?? []).map(d => d.name),
        warnings, retarget: record ?? null, trace: recentTrace()
      });
    });
  }
  return el;
}
