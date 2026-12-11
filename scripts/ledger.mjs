import { MODULE_ID } from "./settings.mjs";
import { log } from "./diag.mjs";
import { undoHp } from "./rules.mjs";

/*
 * Records every HP change dnd5e makes from a chat card (Apply in the damage tray), on the actor that took it:
 * flags.table-check.ledger = [{ msg, before, after, multiplier, amount, at, user }]  (an array, replaced whole on each write)
 * Retarget reads this to undo damage or healing that went to the wrong creature.
 */

const KEEP_DAYS = 7;
const pending = new Map();

const hpOf = actor => {
  const hp = actor.system?.attributes?.hp ?? {};
  const src = actor.system?._source?.attributes?.hp ?? {};
  return { value: hp.value ?? 0, temp: hp.temp ?? 0, tempmax: src.tempmax ?? 0, max: Number.isFinite(hp.max) ? hp.max : undefined };
};

export function registerLedger() {
  // Synchronous hook: only remember values here.
  Hooks.on("dnd5e.preApplyDamage", (actor, amount, updates, options) => {
    try {
      const msg = options?.origin;
      if (!msg?.id || msg.documentName !== "ChatMessage") return;
      const before = hpOf(actor);
      const after = {
        value: updates["system.attributes.hp.value"] ?? before.value,
        temp: updates["system.attributes.hp.temp"] ?? before.temp,
        tempmax: updates["system.attributes.hp.tempmax"] ?? before.tempmax
      };
      pending.set(actor.uuid, { msg: msg.id, before, after, multiplier: options.multiplier ?? 1, amount });
    } catch (err) {
      log().error("ledger pre-apply failed", err);
    }
  });

  Hooks.on("dnd5e.applyDamage", (actor, amount, options) => log().guard("ledger write", async () => {
    const p = pending.get(actor.uuid);
    pending.delete(actor.uuid);
    if (!p || p.msg !== options?.origin?.id) return;
    const cutoff = Date.now() - KEEP_DAYS * 86400000;
    const list = readLedger(actor).filter(e => e.at > cutoff);
    list.push({ msg: p.msg, before: p.before, after: p.after, multiplier: p.multiplier, amount: p.amount, at: Date.now(), user: game.user.id });
    await actor.update({ [`flags.${MODULE_ID}.ledger`]: list });
  }));
}

/** Ledger entries on an actor for the given message ids. */
const readLedger = actor => {
  const l = actor?.getFlag(MODULE_ID, "ledger");
  return Array.isArray(l) ? foundry.utils.deepClone(l) : [];
};

export function entriesFor(actor, messageIds) {
  const ids = new Set(messageIds);
  return readLedger(actor).filter(e => ids.has(e.msg));
}

/** Reverse every recorded change on the actor for these messages, newest first. Returns the HP total reversed. */
export async function undoFor(actor, messageIds) {
  const entries = entriesFor(actor, messageIds).sort((a, b) => b.at - a.at);
  if (!entries.length) return null;
  let hp = hpOf(actor);
  const start = hp.value + hp.temp;
  for (const e of entries) hp = { ...undoHp(hp, e), max: hp.max };
  const update = {
    "system.attributes.hp.value": hp.value,
    "system.attributes.hp.temp": hp.temp,
    "system.attributes.hp.tempmax": hp.tempmax
  };
  const ids = new Set(messageIds);
  update[`flags.${MODULE_ID}.ledger`] = readLedger(actor).filter(e => !ids.has(e.msg));
  await actor.update(update);
  return { change: hp.value + hp.temp - start, entries };
}
