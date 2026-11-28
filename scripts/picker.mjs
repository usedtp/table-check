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

/** GM only: change a token's side right in the list. */
const dispSelect = t => `<select class="tchk-disp-pick" data-token="${t.id}" title="${esc(L("pick.dispHint"))}">${[1, 0, -1, -2].map(v => `<option value="${v}"${v === t.disposition ? " selected" : ""}>${esc(L(`disp.${v}`))}</option>`).join("")}</select>`;

/**
 * relevant(t) decides which tokens are listed up front (in combat, in range, visible to the caster).
 * The rest go under a closed "Others" section, so an unusual pick is still possible.
 */
export async function pickTokens({ scene = canvas?.scene, ticked = new Set(), prefer = null, sourceSide = null, limit = null, title, intro, okLabel, currentLabel = null, relevant = null } = {}) {
  if (!scene) return null;
  // Creatures only (no HP = map pins, props). Hidden tokens only if already targeted.
  const creature = t => t.actor && t.actor.system?.attributes?.hp !== undefined;
  const allowed = t => creature(t) && (ticked.has(t.uuid) || (!t.hidden && (game.user.isGM || t.object?.isVisible !== false)));
  const sorted = scene.tokens.filter(allowed)
    .map(t => ({ t, r: rank(side(t.disposition ?? 0), sourceSide, prefer) }))
    .sort((a, b) => a.r - b.r || a.t.name.localeCompare(b.t.name))
    .map(x => x.t);
  const isMain = t => ticked.has(t.uuid) || !relevant || relevant(t);
  const tokens = sorted.filter(isMain);
  const others = sorted.filter(t => !isMain(t));
  if (!tokens.length && !others.length) return null;
  const row = t => `<label class="tchk-pick"><input type="checkbox" name="${t.id}"${ticked.has(t.uuid) ? " checked" : ""}>
      <img src="${esc(t.texture?.src ?? "")}" alt=""> ${esc(t.name)} <span class="tchk-dim">${game.user.isGM ? dispSelect(t) : esc(L(`disp.${t.disposition}`))}${currentLabel && ticked.has(t.uuid) ? `, ${esc(currentLabel)}` : ""}</span></label>`;
  const rows = tokens.map(row).join("") || `<p class="tchk-dim">${esc(L("pick.none"))}</p>`;
  const more = others.length ? `<details class="tchk-pick-more"><summary>${esc(L("pick.others", { count: others.length }))}</summary>${others.map(row).join("")}</details>` : "";
  const limitLine = limit ? `<p class="tchk-dim">${esc(L("pick.limit", { count: limit }))}</p>` : "";
  const ids = await foundry.applications.api.DialogV2.wait({
    window: { title, icon: "fa-solid fa-crosshairs" },
    position: { width: 420 },
    content: `<p>${esc(intro)}</p>${limitLine}<div class="tchk-pick-list">${rows}${more}</div>`,
    buttons: [
      { action: "ok", label: okLabel, icon: "fa-solid fa-check", default: true,
        callback: (event, button) => sorted.filter(t => button.form.elements[t.id]?.checked).map(t => t.id) },
      { action: "cancel", label: L("disp.cancel") }
    ],
    rejectClose: false,
    render: (event, dialog) => {
      const root = dialog?.element ?? event?.target?.element;
      root?.querySelectorAll?.("select.tchk-disp-pick").forEach(sel => sel.addEventListener("change", async () => {
        const doc = scene.tokens.get(sel.dataset.token);
        if (doc) await doc.update({ disposition: Number(sel.value) });
      }));
    }
  });
  return Array.isArray(ids) ? ids.map(id => scene.tokens.get(id)).filter(Boolean) : null;
}

/** Make these tokens the user's targets, nothing else. */
export function setTargets(tokenDocs) {
  for (const t of [...game.user.targets]) t.setTarget(false, { releaseOthers: false });
  for (const d of tokenDocs) d.object?.setTarget(true, { releaseOthers: false });
}

/** Tokens that matter for an activity used from `source`: in the source's combat, within range, seen by the source. */
export function relevantFor(source, activity, feetBetween) {
  const scene = source?.parent;
  const combat = game.combats?.find(c => c.started && (c.scene?.id === scene?.id) && c.combatants.some(cb => cb.tokenId === source?.id));
  const inCombat = combat ? new Set(combat.combatants.map(cb => cb.tokenId)) : null;
  const r = activity?.range ?? {};
  const units = r.units ?? "";
  const reach = units === "touch" ? 5 : (units === "ft" && Number(r.value) > 0 ? Number(r.value) : null);
  return t => {
    if (t.id === source?.id) return activity?.target?.affects?.type !== "enemy";
    if (inCombat && !inCombat.has(t.id)) return false;
    if (reach !== null && source && feetBetween(source, t) > reach) return false;
    // The GM sees through the caster's eyes when the caster's token is selected.
    if (t.object && t.object.isVisible === false) return false;
    return true;
  };
}
