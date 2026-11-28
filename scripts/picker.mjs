import { L, esc } from "./world.mjs";
import { side, sameSide, opposite } from "./rules.mjs";

/*
 * Token picker shared by Retarget and the "Check your targets" prompt.
 * Lists the scene's tokens with their side; the ones the caller wants first are listed first and pre-ticked
 * ones come ticked. Returns the ticked token documents, or null if the dialog was cancelled.
 */

/** Order for the list: 0 first. Pure, tested in Node. */
export function rank(tokenSide, sourceSide, prefer) {
  if (!prefer || !sourceSide) return 1;
  const mine = sameSide(sourceSide, tokenSide);
  const theirs = opposite(sourceSide, tokenSide);
  if (prefer === "allies") return mine ? 0 : theirs ? 2 : 1;
  if (prefer === "enemies") return theirs ? 0 : mine ? 2 : 1;
  return 1;
}

export async function pickTokens({ scene = canvas?.scene, ticked = new Set(), prefer = null, sourceSide = null, limit = null, title, intro, okLabel, currentLabel = null } = {}) {
  if (!scene) return null;
  const visible = t => t.actor && (game.user.isGM || (!t.hidden && t.object?.visible !== false));
  const tokens = scene.tokens.filter(visible)
    .map(t => ({ t, r: rank(side(t.disposition ?? 0), sourceSide, prefer) }))
    .sort((a, b) => a.r - b.r || a.t.name.localeCompare(b.t.name))
    .map(x => x.t);
  if (!tokens.length) return null;
  const rows = tokens.map(t => `<label class="tchk-pick"><input type="checkbox" name="${t.id}"${ticked.has(t.uuid) ? " checked" : ""}>
      <img src="${esc(t.texture?.src ?? "")}" alt=""> ${esc(t.name)} <span class="tchk-dim">${esc(L(`disp.${t.disposition}`))}${currentLabel && ticked.has(t.uuid) ? `, ${esc(currentLabel)}` : ""}</span></label>`).join("");
  const limitLine = limit ? `<p class="tchk-dim">${esc(L("pick.limit", { count: limit }))}</p>` : "";
  const ids = await foundry.applications.api.DialogV2.wait({
    window: { title, icon: "fa-solid fa-crosshairs" },
    position: { width: 420 },
    content: `<p>${esc(intro)}</p>${limitLine}<div class="tchk-pick-list">${rows}</div>`,
    buttons: [
      { action: "ok", label: okLabel, icon: "fa-solid fa-check", default: true,
        callback: (event, button) => tokens.filter(t => button.form.elements[t.id]?.checked).map(t => t.id) },
      { action: "cancel", label: L("disp.cancel") }
    ],
    rejectClose: false
  });
  return Array.isArray(ids) ? ids.map(id => scene.tokens.get(id)).filter(Boolean) : null;
}

/** Make these tokens the user's targets, nothing else. */
export function setTargets(tokenDocs) {
  for (const t of [...game.user.targets]) t.setTarget(false, { releaseOthers: false });
  for (const d of tokenDocs) d.object?.setTarget(true, { releaseOthers: false });
}
