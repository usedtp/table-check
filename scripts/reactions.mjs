import { MODULE_ID, TITLE, cfg } from "./settings.mjs";
import { log } from "./diag.mjs";
import { attackHits, hitReactions } from "./rules.mjs";
import { L, esc, resolveDescriptor, rangedAttack, isSelfTest, visibleTo } from "./world.mjs";

/*
 * Reaction reminder (list item 9): when an attack card hits a player's creature that has Shield, Defensive Duelist,
 * Uncanny Dodge or Deflect Attacks ready, the active GM whispers the player before damage is rolled.
 * A player who cannot see the attack card is not told the roll: the reminder goes to the GM instead.
 */

const KEYS = ["shield", "defensive-duelist", "uncanny-dodge", "deflect-attacks"];
const slug = s => String(s ?? "").toLowerCase().trim().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const keyOf = item => {
  const id = item?.system?.identifier || slug(item?.name);
  return KEYS.includes(id) ? id : null;
};

function usesLeft(item) {
  const u = item?.system?.uses ?? {};
  const max = Number(u.max) || 0;
  if (max <= 0) return null;
  const value = Number.isFinite(u.value) ? u.value : max - (Number(u.spent) || 0);
  return value > 0;
}

/** A spell slot of this level or higher left (dnd5e spell1..spell9 and pact). */
function slotLeft(actor, level) {
  for (const [k, s] of Object.entries(actor?.system?.spells ?? {})) {
    const lvl = k === "pact" ? Number(s?.level) : Number(k.match(/^spell(\d)$/)?.[1]);
    if (Number.isFinite(lvl) && lvl >= level && (Number(s?.value) || 0) > 0) return true;
  }
  return false;
}

/** Shield is ready when it is prepared (where its method prepares) and a slot or a use of its own is left. */
function spellReady(item, actor) {
  const sys = item.system ?? {};
  const how = globalThis.CONFIG?.DND5E?.spellcasting?.[sys.method];
  const prepares = how ? !!how.prepares : sys.method === "spell";
  const slots = how ? !!how.slots : ["spell", "pact"].includes(sys.method);
  if (prepares && !(Number(sys.prepared) >= 1)) return false;
  const own = usesLeft(item);
  if (own) return true;
  if (slots) return slotLeft(actor, Math.max(1, Number(sys.level) || 1));
  return own !== false;
}

/** What rules.hitReactions needs to know about a creature. */
export function reactionInfo(actor) {
  const ready = new Set();
  const names = {};
  for (const item of actor?.items ?? []) {
    const key = keyOf(item);
    if (!key || ready.has(key)) continue;
    const ok = key === "shield" ? item.type === "spell" && spellReady(item, actor) : usesLeft(item) !== false;
    if (ok) { ready.add(key); names[key] = item.name; }
  }
  const finesse = (actor?.items ?? []).some(i => i.type === "weapon" && i.system?.equipped && i.system?.properties?.has?.("fin"));
  // Deflect Energy (Monk 13): Deflect Attacks works against any damage type.
  const anyDamage = (actor?.items ?? []).some(i => (i?.system?.identifier || slug(i?.name)) === "deflect-energy")
    || (Number(actor?.classes?.monk?.system?.levels) || 0) >= 13;
  return { statuses: actor?.statuses ?? new Set(), ready: [...ready], names, pb: actor?.system?.attributes?.prof ?? 0, finesse, anyDamage };
}

/** Damage types the attack's activity deals; empty when they cannot be read. */
function damageTypes(activity) {
  const parts = [...(activity?.damage?.parts ?? [])];
  if (activity?.damage?.includeBase) parts.push(activity.item?.system?.damage?.base);
  return [...new Set(parts.flatMap(p => [...(p?.types ?? [])]))];
}

const playerOwners = actor => (game.users?.contents ?? []).filter(u => !u.isGM && actor?.testUserPermission?.(u, "OWNER"));

/**
 * The reminders an attack card calls for: one per hit target with a reaction ready.
 * @returns {{ token, actor, reactions, names, players: User[] }[]}
 */
export function remindersFor(message) {
  if (message?.type !== "attack") return [];
  const roll = message.rolls?.[0];
  if (!roll) return [];
  const activity = message.getAssociatedActivity?.();
  const melee = !rangedAttack(activity, message.system?.mode ?? null);
  const types = damageTypes(activity);
  const out = [];
  for (const d of message.system?.targets ?? []) {
    const { token, actor } = resolveDescriptor(d);
    if (!actor) continue;
    if (attackHits({ total: roll.total, critical: roll.isCritical, fumble: roll.isFumble }, d.ac) !== true) continue;
    const info = reactionInfo(actor);
    if (!info.ready.length) continue;
    const reactions = hitReactions(info, { total: roll.total, critical: roll.isCritical, ac: d.ac, melee, damageTypes: types });
    if (reactions.length) out.push({ token, actor, reactions, names: info.names, players: playerOwners(actor), name: token?.name ?? d.name ?? actor.name });
  }
  return out;
}

/** One line per reaction. Only people who can see the roll get it, so "would miss" gives nothing away. */
const lines = r => r.reactions.map(x => L(`reaction.${x.key}${x.miss ? "Miss" : ""}`, { name: r.names[x.key] ?? x.key, ac: x.ac ?? "" }));

async function post(message, r) {
  const attacker = message.speaker?.alias || message.getAssociatedActor?.()?.name || "?";
  const item = message.getAssociatedItem?.()?.name ?? "";
  const seen = r.players.filter(u => visibleTo(message, u));
  const toGM = !seen.length;
  const whisper = toGM ? game.users.filter(u => u.isGM).map(u => u.id) : seen.map(u => u.id);
  const intro = L("reaction.hit", { attacker, target: r.name, item });
  const tail = toGM ? L("reaction.askPlayer", { target: r.name }) : L("reaction.free");
  const content = `<div class="tchk-reaction"><p><strong>${esc(L("reaction.title"))}</strong></p><p>${esc(intro)}</p>`
    + `<ul class="tchk-list">${lines(r).map(t => `<li>${esc(t)}</li>`).join("")}</ul><p>${esc(tail)}</p></div>`;
  await ChatMessage.create({
    content, whisper, speaker: { alias: TITLE },
    flags: { [MODULE_ID]: { reaction: { attack: message.id, target: r.token?.uuid ?? r.actor.uuid, keys: r.reactions.map(x => x.key) } } }
  });
  log().info("reaction reminder", { messageId: message.id, target: r.name, keys: r.reactions.map(x => x.key), toGM });
}

/** Active GM only, once per new attack card. Creatures with no player owner are left to the GM. */
export async function remind(message) {
  if (!cfg.reactionReminder || game.users?.activeGM?.id !== game.user.id || isSelfTest(message)) return [];
  const list = remindersFor(message).filter(r => r.players.length);
  for (const r of list) await post(message, r);
  return list;
}

export function registerReactions() {
  Hooks.on("createChatMessage", message => {
    if (message?.type !== "attack") return;
    log().guard("reaction reminder", () => remind(message));
  });
}
