import { MODULE_ID, cfg } from "./settings.mjs";
import { log } from "./diag.mjs";
import { diffTargets, newMode, adjustD20, saveMultiplier, attackHits, combineModes, ADV, DIS, NORMAL } from "./rules.mjs";
import { L, esc, describe, resolveDescriptor, modesAgainst, ownModes, sourceToken, docOf } from "./world.mjs";
import { entriesFor, undoFor } from "./ledger.mjs";
import { pickTokens } from "./picker.mjs";
import { cardFlags } from "./check.mjs";

/*
 * GM tool: move a card (and every card from the same use) onto the GM's current targets.
 * - Saved targets on the usage, attack and damage cards are replaced, so Hit/Miss and the Apply buttons follow.
 * - Damage, healing and effects already applied to creatures that are no longer targets are undone (setting).
 * - In undo mode the same damage and effects are then applied to the new targets, using dnd5e's own math.
 * - Attack rolls: Advantage/Disadvantage from the target's conditions is checked again; the first d20 stays.
 */

const TARGETED_TYPES = new Set(["usage", "attack", "damage", "healing"]);
const modeName = m => L(m === ADV ? "mode.adv" : m === DIS ? "mode.dis" : "mode.normal");
const uuidOf = d => d.token ?? d.actor;

/** Every card from the same activity use, origin first. */
export function chainOf(message) {
  const origin = message.getOriginatingMessage?.() ?? message;
  const all = [origin, ...(origin.getAssociatedRolls?.() ?? [])];
  if (!all.includes(message)) all.push(message);
  return { origin, all: [...new Map(all.map(m => [m.id, m])).values()] };
}

function actorFor(uuid) {
  const doc = fromUuidSync(uuid, { strict: false });
  return doc?.actor ?? (doc?.documentName === "Actor" ? doc : null);
}

/** Effects dnd5e applied from this use: they carry the usage card's uuid in system.origin.message. */
function appliedEffects(actor, origin) {
  return actor?.effects?.filter(e => e.system?.origin?.message === origin.uuid) ?? [];
}

/** What the retarget will do, for the confirm dialog and the card note. */
export function plan(message, newTokens) {
  const { origin, all } = chainOf(message);
  const targeted = all.filter(m => TARGETED_TYPES.has(m.type));
  const oldUuids = [...new Set(targeted.flatMap(m => (m.system?.targets ?? []).map(uuidOf)))];
  const newUuids = newTokens.map(t => t.uuid);
  const diff = diffTargets(oldUuids, newUuids);
  const ids = all.map(m => m.id);
  const removed = diff.removed.map(uuid => {
    const actor = actorFor(uuid);
    return {
      uuid, actor,
      name: fromUuidSync(uuid, { strict: false })?.name ?? actor?.name ?? "?",
      hp: entriesFor(actor, ids),
      effects: appliedEffects(actor, origin)
    };
  });
  const saves = all.filter(m => m.type === "save" && diff.removed.includes(m.getAssociatedToken?.()?.uuid));
  return { origin, all, targeted, diff, removed, saves, newTokens };
}

async function confirm(p) {
  const name = uuid => esc(fromUuidSync(uuid, { strict: false })?.name ?? "?");
  const from = p.diff.removed.map(name).join(", ") || "-";
  const to = p.diff.added.map(name).join(", ") || "-";
  const undo = cfg.retargetApplied === "undo";
  const lines = [];
  for (const r of p.removed) {
    if (r.hp.length) lines.push(L(undo ? "retarget.willUndoHp" : "retarget.willKeepHp", { name: r.name }));
    if (r.effects.length) lines.push(L(undo ? "retarget.willUndoFx" : "retarget.willKeepFx", { name: r.name, effects: r.effects.map(e => e.name).join(", ") }));
  }
  if (undo && p.saves.length) lines.push(L("retarget.willDeleteSaves", { count: p.saves.length }));
  const content = `<p>${esc(L("retarget.from"))}: <b>${from}</b></p><p>${esc(L("retarget.to"))}: <b>${to}</b></p>
    ${lines.length ? `<ul class="tchk-list">${lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}`;
  return foundry.applications.api.DialogV2.confirm({ window: { title: L("retarget.title"), icon: "fa-solid fa-crosshairs" }, content, rejectClose: false });
}

/** Nothing targeted on the map: let the GM tick the new targets from the scene's tokens. */
async function pickFor(message) {
  const sceneId = message.speaker?.scene;
  const scene = (sceneId && game.scenes.get(sceneId)) || canvas?.scene;
  const ticked = new Set((message.system?.targets ?? []).map(uuidOf));
  const src = message.getAssociatedToken?.() ?? null;
  const combat = src && game.combats?.find(c => c.started && c.combatants.some(cb => cb.tokenId === src.id));
  const inCombat = combat ? new Set(combat.combatants.map(cb => cb.tokenId)) : null;
  const picked = await pickTokens({ scene, ticked, relevant: inCombat ? t => inCombat.has(t.id) : null, title: L("retarget.pickTitle"), intro: L("retarget.pickIntro"), okLabel: L("retarget.pickOk"), currentLabel: L("retarget.current") });
  return picked ?? [];
}

/** GM clicked Retarget on a card. Uses the GM's map targets, or a token list if nothing is targeted. */
export async function retarget(message, { tokens = [...game.user.targets].map(t => t.document), ask = true } = {}) {
  tokens = [...tokens];
  if (!game.user.isGM) return null;
  if (!tokens.length && ask) tokens = await pickFor(message);
  if (!tokens?.length) {
    if (ask) ui.notifications.warn(L("retarget.noTargets"));
    return null;
  }
  const p = plan(message, tokens);
  if (!p.diff.added.length && !p.diff.removed.length) {
    ui.notifications.info(L("retarget.same"));
    return null;
  }
  if (ask && !(await confirm(p))) return null;

  const notes = [];
  const undo = cfg.retargetApplied === "undo";
  const undone = { hp: [], effects: [] };
  let step = "cards";
  let failure = null;
  try {
    // 1. Move the saved targets. Every card update is worked out before anything is written, and cards are
    // written before HP is touched, so a refused card update changes no creature (TC-3).
    const descriptors = describe(tokens);
    const cardUpdates = [];
    for (const m of p.targeted) {
      const update = { "system.targets": descriptors };
      if (m.type === "attack") Object.assign(update, await attackUpdate(m, p, notes));
      cardUpdates.push([m, update]);
    }
    for (const [m, update] of cardUpdates) await m.update(update);

    // 2. Undo what reached creatures that are no longer targets.
    step = "undo";
    if (undo) {
      for (const r of p.removed) {
        if (r.hp.length && r.actor) {
          const res = await undoFor(r.actor, p.all.map(m => m.id));
          if (res) {
            undone.hp.push(...res.entries);
            notes.push(L("note.undoHp", { name: r.name, change: res.change > 0 ? `+${res.change}` : res.change }));
          }
        }
        if (r.effects.length) {
          await r.actor.deleteEmbeddedDocuments("ActiveEffect", r.effects.map(e => e.id));
          undone.effects.push(...r.effects.map(e => e.system?.origin?.profile ?? e.id));
          notes.push(L("note.undoFx", { name: r.name, effects: r.effects.map(e => e.name).join(", ") }));
        }
      }
      if (p.saves.length) await ChatMessage.implementation.deleteDocuments(p.saves.map(m => m.id));
    } else {
      for (const r of p.removed) {
        if (r.hp.length || r.effects.length) notes.push(L("note.keptApplied", { name: r.name }));
      }
    }

    // 3. Apply to the new targets what was undone from the old ones.
    step = "reapply";
    if (undo) {
      if (undone.hp.length) await reapplyDamage(p, undone.hp, notes);
      if (undone.effects.length) await reapplyEffects(p, undone.effects, notes);
    }
    if (p.origin.type === "usage" && p.origin.getAssociatedActivity?.()?.type === "save") {
      const unsaved = p.diff.added.filter(u => !p.origin.system?.outcomes?.has?.(u));
      if (unsaved.length) notes.push(L("note.needSave", { names: unsaved.map(u => fromUuidSync(u, { strict: false })?.name ?? "?").join(", ") }));
    }

    // 4. Fresh warnings on every card.
    step = "warnings";
    for (const m of p.targeted) {
      const fresh = game.messages.get(m.id);
      if (!fresh) continue;
      const flags = cardFlags(fresh);
      await fresh.update({ [`flags.${MODULE_ID}.warnings`]: flags?.warnings ?? [] });
    }
  } catch (err) {
    failure = err;
    notes.push(L("note.failed", { step: L(`note.step.${step}`), error: err?.message ?? String(err) }));
    log().error("retarget failed", err, { message: message.id, step, undoneHp: undone.hp, undoneEffects: undone.effects });
  }

  // A record on the card that was clicked, also after a failure, so the GM can see what was already done.
  const record = {
    at: Date.now(), by: game.user.id,
    from: p.diff.removed.map(u => fromUuidSync(u, { strict: false })?.name ?? "?"),
    to: p.diff.added.map(u => fromUuidSync(u, { strict: false })?.name ?? "?"),
    notes, ...(failure ? { failed: step } : {})
  };
  try {
    await game.messages.get(message.id)?.update({ [`flags.${MODULE_ID}.retarget`]: record });
  } catch (err) {
    log().error("retarget record failed", err, { message: message.id, record });
  }
  log().info("retarget", { message: message.id, chain: p.all.map(m => m.id), ...record });
  if (failure) throw failure;
  return record;
}

/* ---------------------------------------- */
/*  Attack roll                              */
/* ---------------------------------------- */

/** Roll update for an attack card when Advantage/Disadvantage from the target changes. */
async function attackUpdate(message, p, notes) {
  const roll = message.rolls?.[0];
  const d20 = roll?.d20;
  if (!d20) return {};
  const attacker = message.getAssociatedToken?.() ?? sourceToken(message.getAssociatedActor?.());
  const oldTokens = (message.system?.targets ?? []).map(d => resolveDescriptor(d).token).filter(Boolean);
  const none = { adv: [], dis: [], autoCrit: [] };
  // The attacker's own conditions and effects count for every target (list item 13), so the rolled mode is
  // explained by more than the old target's conditions.
  const own = ownModes(message, attacker);
  const oldM = combineModes(own, oldTokens[0] ? modesAgainst(attacker, oldTokens[0]) : none);
  const newMs = p.newTokens.map(t => ({ t, m: combineModes(own, modesAgainst(attacker, docOf(t))) }));

  for (const { t, m } of newMs) {
    if (m.autoCrit.length) notes.push(L("note.autoCrit", { name: t.name, conditions: m.autoCrit.join(", ") }));
  }
  const keyOf = m => `${m.adv.length > 0}|${m.dis.length > 0}`;
  if (new Set(newMs.map(x => keyOf(x.m))).size > 1) {
    notes.push(L("note.modesDiffer"));
    return {};
  }
  const newM = newMs[0]?.m ?? combineModes(own, none);
  const rolled = roll.options?.advantageMode ?? NORMAL;
  const res = newMode(rolled, oldM, newM);
  const why = [...newM.adv, ...newM.dis].join(", ") || L("mode.noCondition");
  if (!res.sure) {
    notes.push(L("note.modeUnsure", { from: modeName(rolled) }));
    return {};
  }
  if (res.mode === rolled) return {};
  const values = d20.results.map(r => r.result);
  if (cfg.advantageChange !== "adjust" || values.length > 2 || d20.options?.elvenAccuracy) {
    notes.push(L("note.modeFlag", { from: modeName(rolled), to: modeName(res.mode), why }));
    return {};
  }
  let adj = adjustD20(values, res.mode);
  if (adj.needsExtra) {
    const extra = await new Roll("1d20").evaluate();
    // Dice So Nice: show the die but do not wait for it; a hidden tab never finishes the animation.
    Promise.resolve(game.dice3d?.showForRoll?.(extra, game.user, true)).catch(() => {});
    adj = adjustD20(values, res.mode, extra.total);
  }
  const data = roll.toJSON();
  const i = roll.terms.indexOf(d20);
  const term = data.terms[i];
  term.results = adj.results;
  term.modifiers = (term.modifiers ?? []).filter(m => !/^(adv|dis)\d*$/i.test(m) && m !== "kh" && m !== "kl");
  if (res.mode !== NORMAL) term.modifiers.push(res.mode === ADV ? "adv" : "dis");
  term.number = 1;
  term.options = { ...(term.options ?? {}), advantageMode: res.mode };
  data.options = { ...(data.options ?? {}), advantageMode: res.mode };
  const fresh = Roll.fromData(data);
  fresh._total = fresh._evaluateTotal();
  data.total = fresh._total;
  notes.push(L("note.modeAdjusted", { from: modeName(rolled), to: modeName(res.mode), why, first: values[0], total: fresh._total }));
  return { rolls: [fresh.toJSON(), ...message.rolls.slice(1).map(r => r.toJSON())] };
}

/* ---------------------------------------- */
/*  Reapply                                  */
/* ---------------------------------------- */

function hits(attackMsg, descriptor) {
  const roll = attackMsg?.rolls?.[0];
  if (!roll) return true;
  return attackHits({ total: roll.total, critical: roll.isCritical, fumble: roll.isFumble }, descriptor?.ac) ?? true;
}

async function reapplyDamage(p, undoneEntries, notes) {
  const byMsg = new Map();
  for (const e of undoneEntries) if (!byMsg.has(e.msg)) byMsg.set(e.msg, e);
  const attack = p.all.filter(m => m.type === "attack").map(m => game.messages.get(m.id)).at(-1);
  for (const [msgId, entry] of byMsg) {
    const msg = game.messages.get(msgId);
    if (!msg?.rolls?.length) continue;
    const damages = dnd5e.dice.aggregateDamageRolls(msg.rolls, { respectProperties: true }).map(r => ({
      properties: new Set(r.options.properties ?? []), type: r.options.type, value: Math.max(0, r.total)
    }));
    for (const uuid of p.diff.added) {
      const token = fromUuidSync(uuid, { strict: false });
      const actor = token?.actor ?? actorFor(uuid);
      if (!actor) continue;
      const descriptor = (msg.system?.targets ?? []).find(d => uuidOf(d) === uuid);
      if (attack && !hits(attack, descriptor)) {
        notes.push(L("note.missNoDamage", { name: token?.name ?? actor.name }));
        continue;
      }
      // The old target's tray multiplier (half, double) was picked for that creature, not this one (TC-18).
      let multiplier = 1;
      if (!msg.system?.onSave && (entry.multiplier ?? 1) !== 1) notes.push(L("note.multiplierReset", { name: token?.name ?? actor.name, multiplier: entry.multiplier }));
      if (msg.system?.onSave) {
        const m = saveMultiplier(msg.system.onSave, p.origin.system?.outcomes?.get?.(uuid));
        if (m === null) {
          notes.push(L("note.waitSave", { name: token?.name ?? actor.name }));
          continue;
        }
        multiplier = m;
      }
      const options = msg.system.getDamageApplicationOptions?.({ multiplier, originatingMessage: msg }) ?? { multiplier };
      const before = actor.system.attributes.hp.value + (actor.system.attributes.hp.temp ?? 0);
      await actor.applyDamage(damages, { ...options, isDelta: true, origin: msg });
      const after = actor.system.attributes.hp.value + (actor.system.attributes.hp.temp ?? 0);
      notes.push(L("note.reapplied", { name: token?.name ?? actor.name, change: after - before > 0 ? `+${after - before}` : after - before }));
    }
  }
}

async function reapplyEffects(p, profiles, notes) {
  const origin = game.messages.get(p.origin.id);
  const el = document.querySelector(`[data-message-id="${origin.id}"] effect-application`);
  if (!el?._applyEffectToActor) {
    notes.push(L("note.fxManual"));
    return;
  }
  const effects = (await origin.system.getEffects()).filter(e => profiles.includes(e.id));
  for (const uuid of p.diff.added) {
    const actor = actorFor(uuid);
    if (!actor) continue;
    for (const effect of effects) {
      try {
        await el._applyEffectToActor(effect, actor);
      } catch (err) {
        log().warn("effect reapply failed", { effect: effect.uuid, actor: actor.uuid, error: err.message });
      }
    }
    if (effects.length) notes.push(L("note.reappliedFx", { name: actor.name, effects: effects.map(e => e.name).join(", ") }));
  }
}
