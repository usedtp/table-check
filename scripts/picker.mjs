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

/**
 * Names for the list. entries: [{id, name, feet?}] in a steady order. A name used twice or more is numbered
 * ("Skeleton 1", "Skeleton 2") so identical creatures can be told apart; a known distance is added (", 15 ft").
 * Pure, tested in Node. Returns Map id -> label.
 */
export function labelTokens(entries) {
  const total = new Map();
  for (const e of entries) total.set(e.name, (total.get(e.name) ?? 0) + 1);
  const seen = new Map();
  const out = new Map();
  for (const e of entries) {
    let label = e.name;
    if (total.get(e.name) > 1) { const k = (seen.get(e.name) ?? 0) + 1; seen.set(e.name, k); label = `${e.name} ${k}`; }
    if (Number.isFinite(e.feet)) label += `, ${e.feet} ft`;
    out.set(e.id, label);
  }
  return out;
}

/** Whole feet for the list label; null when the distance is unknown (no "ft" shown). */
export const roundFeet = f => (Number.isFinite(f) ? Math.round(f) : null);

/** Show or hide the target icon on one token (the picker does this as boxes are ticked). */
export function setTargetIcon(doc, on) {
  doc?.object?.setTarget?.(!!on, { releaseOthers: false });
}

/** Put every listed token's target icon back to the starting set (uuids). Used when the picker is cancelled. */
export function restoreTargetIcons(docs, startUuids) {
  for (const d of docs) setTargetIcon(d, startUuids.has(d.uuid));
}

/** Highlight (or stop highlighting) a token on the map while the pointer is over its row. */
export function hoverToken(doc, on) {
  const o = doc?.object;
  if (!o) return;
  if (on) o._onHoverIn?.(new Event("pointerover"), { hoverOutOthers: false });
  else o._onHoverOut?.(new Event("pointerout"));
}

/*
 * Players see Secret as Hostile, so the list never tells them a creature's side is hidden (TC-16).
 * Pure, tested in Node.
 */
export const shownDisposition = (disposition, isGM) => (!isGM && disposition === -2 ? -1 : disposition ?? 0);

/**
 * Tokens a user may see in the list: creatures only (no HP = map pins, props). Ticked tokens always. Otherwise
 * the GM sees every token; a player only tokens that are not hidden and that their vision shows on the map now
 * (a token on a scene they are not viewing has no object and is left out). Pure, tested in Node.
 */
export function listable(t, ticked, isGM) {
  if (!t.actor || t.actor.system?.attributes?.hp === undefined) return false;
  if (ticked.has(t.uuid)) return true;
  if (t.hidden) return false;
  return isGM || t.object?.isVisible === true;
}

/** GM only: change a token's side right in the list. */
const dispSelect = t => `<select class="tchk-disp-pick" data-token="${t.id}" title="${esc(L("pick.dispHint"))}">${[1, 0, -1, -2].map(v => `<option value="${v}"${v === t.disposition ? " selected" : ""}>${esc(L(`disp.${v}`))}</option>`).join("")}</select>`;

/**
 * relevant(t) decides which tokens are listed up front (in combat, in range, visible to the caster).
 * The rest go under a closed "Others" section, so an unusual pick is still possible.
 */
export async function pickTokens({ scene = canvas?.scene, ticked = new Set(), prefer = null, sourceSide = null, limit = null, title, intro, okLabel, currentLabel = null, relevant = null, distanceOf = null, live = false } = {}) {
  if (!scene) return null;
  const isGM = !!game.user.isGM;
  const allowed = t => listable(t, ticked, isGM);
  const sorted = scene.tokens.filter(allowed)
    .map(t => ({ t, r: rank(side(shownDisposition(t.disposition, isGM)), sourceSide, prefer) }))
    .sort((a, b) => a.r - b.r || a.t.name.localeCompare(b.t.name))
    .map(x => x.t);
  // Steady numbering: scene order, not the sorted list order.
  const labels = labelTokens(scene.tokens.filter(allowed).map(t => ({ id: t.id, name: t.name, feet: distanceOf ? distanceOf(t) : null })));
  const isMain = t => ticked.has(t.uuid) || !relevant || relevant(t);
  const tokens = sorted.filter(isMain);
  const others = sorted.filter(t => !isMain(t));
  if (!tokens.length && !others.length) return null;
  const row = t => `<label class="tchk-pick" data-token="${t.id}"><input type="checkbox" name="${t.id}"${ticked.has(t.uuid) ? " checked" : ""}>
      <img src="${esc(t.texture?.src ?? "")}" alt=""> ${esc(labels.get(t.id) ?? t.name)} <span class="tchk-dim">${isGM ? dispSelect(t) : esc(L(`disp.${shownDisposition(t.disposition, false)}`))}${currentLabel && ticked.has(t.uuid) ? `, ${esc(currentLabel)}` : ""}</span></label>`;
  const rows = tokens.map(row).join("") || `<p class="tchk-dim">${esc(L("pick.none"))}</p>`;
  const more = others.length ? `<details class="tchk-pick-more"><summary>${esc(L("pick.others", { count: others.length }))}</summary>${others.map(row).join("")}</details>` : "";
  const limitLine = limit ? `<p class="tchk-dim">${esc(L("pick.limit", { count: limit }))}</p>` : "";
  const startUuids = new Set(ticked);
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
      if (live && root?.querySelectorAll) {
        // Tick = target icon on the map at once; pointer over a row = that creature highlighted.
        root.querySelectorAll("label.tchk-pick").forEach(lab => {
          const doc = scene.tokens.get(lab.dataset.token);
          lab.addEventListener("pointerenter", () => hoverToken(doc, true));
          lab.addEventListener("pointerleave", () => hoverToken(doc, false));
          lab.querySelector("input[type=checkbox]")?.addEventListener("change", e => setTargetIcon(doc, e.target.checked));
        });
      }
      root?.querySelectorAll?.("select.tchk-disp-pick").forEach(sel => sel.addEventListener("change", async () => {
        const doc = scene.tokens.get(sel.dataset.token);
        if (doc) await doc.update({ disposition: Number(sel.value) });
      }));
    }
  });
  if (live) {
    sorted.forEach(t => hoverToken(t, false));
    if (!Array.isArray(ids)) restoreTargetIcons(sorted, startUuids);
  }
  return Array.isArray(ids) ? ids.map(id => scene.tokens.get(id)).filter(Boolean) : null;
}

/** Make these tokens the user's targets, nothing else. */
export function setTargets(tokenDocs) {
  for (const t of [...game.user.targets]) t.setTarget(false, { releaseOthers: false });
  for (const d of tokenDocs) d.object?.setTarget(true, { releaseOthers: false });
}

/**
 * Tokens that matter for an activity used from `source`: in the source's combat, within range, seen by the source.
 * distance(a, b) is world.mjs rangeDistance: feet, or null when unknown (then the token stays listed).
 */
export function relevantFor(source, activity, distance) {
  const scene = source?.parent;
  const combat = game.combats?.find(c => c.started && (c.scene?.id === scene?.id) && c.combatants.some(cb => cb.tokenId === source?.id));
  const inCombat = combat ? new Set(combat.combatants.map(cb => cb.tokenId)) : null;
  const r = activity?.range ?? {};
  const units = r.units ?? "";
  const reach = units === "touch" ? 5 : (units === "ft" && Number(r.value) > 0 ? Number(r.value) : null);
  return t => {
    if (t.id === source?.id) return activity?.target?.affects?.type !== "enemy";
    if (inCombat && !inCombat.has(t.id)) return false;
    const feet = reach !== null && source ? distance(source, t) : null;
    if (Number.isFinite(feet) && feet > reach) return false;
    // The GM sees through the caster's eyes when the caster's token is selected.
    if (t.object && t.object.isVisible === false) return false;
    return true;
  };
}
