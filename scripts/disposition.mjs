import { cfg } from "./settings.mjs";
import { log } from "./diag.mjs";
import { suggestDisposition } from "./rules.mjs";
import { L, esc } from "./world.mjs";

/*
 * Friendly Fire and Enemy buffed depend on token disposition. This finds tokens that look wrong
 * (player-owned but not Friendly, Neutral in a combat) and fixes them in one go, on the scene and,
 * if ticked, on each actor's default token so new tokens come out right.
 */

const VALUES = [1, 0, -1, -2];
const dispName = v => L(`disp.${v}`);

export function scan(scene = canvas?.scene) {
  if (!scene) return [];
  const inCombat = new Set(game.combats.filter(c => c.scene?.id === scene.id || !c.scene).flatMap(c => c.combatants.filter(cb => cb.sceneId === scene.id).map(cb => cb.tokenId)));
  return scene.tokens.filter(t => t.actor).map(t => {
    const row = { token: t, disposition: t.disposition, playerOwned: !!t.actor.hasPlayerOwner, inCombat: inCombat.has(t.id) };
    return { ...row, suggestion: suggestDisposition(row) };
  });
}

export async function openDialog(scene = canvas?.scene, { onlyProblems = false } = {}) {
  const rows = scan(scene).filter(r => !onlyProblems || r.suggestion)
    .sort((a, b) => (!!b.suggestion - !!a.suggestion) || a.token.name.localeCompare(b.token.name));
  if (!rows.length) {
    ui.notifications.info(L("disp.none"));
    return null;
  }
  const select = r => {
    const pick = r.suggestion?.to ?? r.disposition;
    return `<select name="d-${r.token.id}">${VALUES.map(v => `<option value="${v}"${v === pick ? " selected" : ""}>${esc(dispName(v))}</option>`).join("")}</select>`;
  };
  const body = rows.map(r => `<tr class="${r.suggestion ? "tchk-suggest" : ""}">
      <td><input type="checkbox" class="tchk-tick" data-token="${r.token.id}"></td>
      <td><img class="tchk-disp-img" src="${esc(r.token.texture?.src ?? "")}" alt=""> ${esc(r.token.name)}${r.token.hidden ? ` <span class="tchk-dim">(${esc(L("disp.hidden"))})</span>` : ""}${r.inCombat ? ` <span class="tchk-dim">(${esc(L("disp.inCombat"))})</span>` : ""}</td>
      <td>${esc(dispName(r.disposition))}</td><td>${select(r)}</td>
      <td>${r.suggestion ? esc(L(`disp.why.${r.suggestion.reason}`)) : ""}</td></tr>`).join("");
  const bulk = `<div class="tchk-bulk">${esc(L("disp.bulk"))}
      <select class="tchk-bulk-value">${VALUES.map(v => `<option value="${v}">${esc(dispName(v))}</option>`).join("")}</select>
      <button type="button" class="tchk-bulk-set">${esc(L("disp.bulkSet"))}</button></div>`;
  const content = `<p>${esc(L("disp.intro"))}</p>${bulk}
    <div class="tchk-disp-wrap"><table class="tchk-disp"><thead><tr><th><input type="checkbox" class="tchk-tick-all" title="${esc(L("disp.tickAll"))}"></th><th>${esc(L("disp.token"))}</th><th>${esc(L("disp.now"))}</th><th>${esc(L("disp.set"))}</th><th></th></tr></thead><tbody>${body}</tbody></table></div>
    <label class="tchk-check"><input type="checkbox" name="prototype" checked> ${esc(L("disp.alsoDefault"))}</label>`;

  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: L("disp.title"), icon: "fa-solid fa-people-arrows" },
    position: { width: 640 },
    content,
    buttons: [
      { action: "apply", label: L("disp.apply"), icon: "fa-solid fa-check", default: true,
        callback: (event, button) => {
          const form = button.form;
          return {
            prototype: form.elements.prototype.checked,
            values: Object.fromEntries(rows.map(r => [r.token.id, Number(form.elements[`d-${r.token.id}`].value)]))
          };
        } },
      { action: "cancel", label: L("disp.cancel") }
    ],
    rejectClose: false,
    render: (event, dialog) => {
      const root = dialog?.element ?? event?.target?.element;
      if (!root?.querySelector) return;
      const ticks = () => [...root.querySelectorAll("input.tchk-tick")];
      root.querySelector("input.tchk-tick-all")?.addEventListener("change", ev => { for (const t of ticks()) t.checked = ev.target.checked; });
      root.querySelector("button.tchk-bulk-set")?.addEventListener("click", ev => {
        ev.preventDefault();
        const v = root.querySelector("select.tchk-bulk-value").value;
        for (const t of ticks().filter(x => x.checked)) {
          const sel = root.querySelector(`select[name="d-${t.dataset.token}"]`);
          if (sel) sel.value = v;
        }
      });
    }
  });
  if (!result?.values) return null;
  return apply(scene, rows, result);
}

export async function apply(scene, rows, { values, prototype }) {
  const changed = rows.filter(r => values[r.token.id] !== undefined && values[r.token.id] !== r.disposition);
  if (!changed.length) return 0;
  await scene.updateEmbeddedDocuments("Token", changed.map(r => ({ _id: r.token.id, disposition: values[r.token.id] })));
  if (prototype) {
    const actors = new Map();
    for (const r of changed) {
      const base = r.token.actorLink ? r.token.actor : game.actors.get(r.token.actorId);
      if (base) actors.set(base.id, { base, value: values[r.token.id] });
    }
    for (const { base, value } of actors.values()) await base.update({ "prototypeToken.disposition": value });
  }
  log().info("dispositions fixed", { scene: scene.id, count: changed.length, prototype });
  ui.notifications.info(L("disp.done", { count: changed.length }));
  return changed.length;
}

const shownScenes = new Set();

export function registerDisposition() {
  // A scene is opened: offer the fixer once per scene per session (setting).
  Hooks.on("canvasReady", canvas => log().guard("disposition check on scene", async () => {
    const mode = cfg.dispositionOnScene ?? "problems";
    const scene = canvas?.scene;
    if (!game.user.isGM || mode === "off" || !scene || shownScenes.has(scene.id)) return;
    if (/usedtp self-test/.test(scene.name ?? "")) return;
    shownScenes.add(scene.id);
    const rows = scan(scene);
    if (!rows.length) return;
    if (mode === "problems" && !rows.some(r => r.suggestion)) return;
    await openDialog(scene);
  }));

  Hooks.on("combatStart", combat => log().guard("disposition check on combat start", async () => {
    if (!game.user.isActiveGM || !cfg.dispositionOnCombat) return;
    const scene = combat.scene ?? canvas?.scene;
    if (!scan(scene).some(r => r.suggestion && r.inCombat)) return;
    ui.notifications.warn(L("disp.combatWarn"));
    await openDialog(scene, { onlyProblems: true });
  }));

  Hooks.on("getSceneControlButtons", controls => {
    try {
      const tools = controls?.tokens?.tools;
      if (!tools || !game.user.isGM) return;
      tools.tchkDisposition = {
        name: "tchkDisposition", title: "TCHK.disp.title", icon: "fa-solid fa-people-arrows",
        order: Object.keys(tools).length, button: true, visible: true,
        onChange: () => log().guard("disposition dialog", () => openDialog())
      };
    } catch (err) {
      log().error("scene control failed", err);
    }
  });
}
