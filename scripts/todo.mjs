import { cfg } from "./settings.mjs";
import { cardTodo } from "./effects.mjs";
import { log } from "./diag.mjs";
import { isSelfTest, docFrom, hpOf, L } from "./world.mjs";

/*
 * GM to-do list: an orange bar at the top of the GM's screen whenever something needs the GM to apply it.
 *  - Effects from spell and feature cards that never reached their creature (Rage, Mage Armor, Bless...).
 *  - Damage or healing rolled against a target whose hit points did not change.
 *  - Anything another module adds through the API (Roll Lessons: an effect turned off that a roll needed).
 * Each item says what is wrong and has the buttons that fix it. Shown to GMs only.
 * Moved from Roll Lessons 1.7.0 in Table Check 0.2.0. Items drop when their card or a target is deleted;
 * cards made by usedtp self-tests are ignored.
 */

const loc = key => L(`todo.${key}`);
const fmt = (key, data) => L(`todo.${key}`, data ?? {});
/** How long players get to click Apply before the GM is told. The self-test shortens these. */
export const timing = { card: 20000, damage: 45000 };
const items = new Map();
let open = false;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/** Add or replace an item. `check` returns false once the problem is gone. */
export function addItem(item) {
  if (!game.user?.isGM || !cfg.gmTodo) return;
  const isNew = !items.has(item.id);
  items.set(item.id, { t: Date.now(), ...item });
  if (isNew) ui.notifications?.warn(fmt("notice", { text: item.lines[0] }));
  draw();
}

export const listItems = () => [...items.values()];

export function removeItem(id) {
  items.delete(id);
  draw();
}

/** The item's card or one of its creatures no longer exists. */
function gone(item) {
  if (item.message && !game.messages.get(item.message)) return true;
  return (item.actors ?? []).some(uuid => !docFrom(uuid));
}

/** Drop items whose problem is gone. Runs when effects or actors change. */
let pending = null;
export function recheck() {
  // Runs on every actor and effect change in the world; nothing to drop when the list is empty (TC-11).
  if (!items.size) return;
  clearTimeout(pending);
  pending = setTimeout(() => {
    for (const [id, item] of items) {
      try {
        if (gone(item) || (item.check && item.check() === false)) items.delete(id);
      } catch (err) { /* keep it */ }
    }
    draw();
  }, 400);
}

function draw() {
  if (!game.user?.isGM) return;
  let bar = document.getElementById("tchk-gm-todo");
  if (!items.size) { bar?.remove(); return; }
  if (!bar) {
    bar = el("div");
    bar.id = "tchk-gm-todo";
    document.body.append(bar);
  }
  bar.replaceChildren();
  const head = el("button", "tchk-todo-head", fmt("head", { count: items.size }));
  head.type = "button";
  head.addEventListener("click", () => { open = !open; draw(); });
  bar.append(head);
  if (!open) return;
  const list = el("div", "tchk-todo-list");
  for (const [id, item] of [...items].sort((a, b) => a[1].t - b[1].t)) {
    const card = el("div", "tchk-todo-item");
    for (const line of item.lines) card.append(el("p", "", line));
    const buttons = el("div", "tchk-todo-buttons");
    for (const a of item.actions ?? []) {
      const b = el("button", "", a.label);
      b.type = "button";
      b.addEventListener("click", async () => {
        b.disabled = true;
        try {
          await a.run();
          if (a.done !== false) removeItem(id);
        } catch (err) {
          log().error("to-do action failed", err, { messageId: item.message });
          ui.notifications.error(loc("failed"));
          b.disabled = false;
        }
      });
      buttons.append(b);
    }
    if (item.message) {
      const show = el("button", "", loc("show"));
      show.type = "button";
      show.addEventListener("click", () => {
        if (!game.messages.get(item.message)) {
          ui.notifications.warn(loc("cardGone"));
          removeItem(id);
          return;
        }
        const node = document.querySelector(`.chat-log [data-message-id="${item.message}"]`);
        if (node) node.scrollIntoView({ block: "center", behavior: "smooth" });
        else ui.notifications.info(loc("cardNotShown"));
      });
      buttons.append(show);
    }
    const dismiss = el("button", "tchk-todo-dismiss", loc("dismiss"));
    dismiss.type = "button";
    dismiss.addEventListener("click", () => removeItem(id));
    buttons.append(dismiss);
    card.append(buttons);
    list.append(card);
  }
  bar.append(list);
}

/* ---------- Sources ---------- */

/** A spell or feature card: give players time to click Apply, then check. */
function watchCard(message) {
  setTimeout(() => {
    const todo = cardTodo(message);
    if (!todo) return;
    addItem({ id: `card-${message.id}`, message: message.id, ...todo, check: () => !!cardTodo(message) });
  }, timing.card);
}

/** Current HP and temp HP as one value, to see whether damage was applied. */
const hpKey = actor => {
  if (!actor?.system?.attributes?.hp) return null;
  const hp = hpOf(actor);
  return `${hp.value}|${hp.temp}`;
};

/** Damage or healing against targets: if a target's hit points have not changed after a while, say so. */
function watchDamage(message) {
  const rolls = (message.rolls ?? []).filter(r => r.constructor?.name === "DamageRoll" || r.options?.rollLessons?.k === "damage");
  if (!rolls.length) return;
  const targets = (message.system?.targets ?? []).map(t => {
    const actor = docFrom(t.actor) ?? docFrom(t.token)?.actor;
    return { name: t.name, actor, uuid: actor?.uuid };
  }).filter(t => t.actor);
  if (!targets.length) return;
  const before = targets.map(t => hpKey(t.actor));
  const damages = rolls.map(r => ({ value: r.total ?? 0, type: r.options?.type, properties: new Set(r.options?.properties ?? []) }));
  const total = damages.reduce((a, d) => a + d.value, 0);
  const healing = damages.every(d => ["healing", "temphp"].includes(d.type));
  const types = [...new Set(damages.map(d => CONFIG.DND5E?.damageTypes?.[d.type]?.label ?? CONFIG.DND5E?.healingTypes?.[d.type]?.label ?? d.type).filter(Boolean))].join(", ");
  setTimeout(() => {
    if (!game.messages.get(message.id)) return;
    const live = t => docFrom(t.uuid);
    const unchanged = targets.filter((t, i) => live(t) && hpKey(live(t)) === before[i]);
    if (!unchanged.length || !total) return;
    const names = unchanged.map(t => t.name).join(", ");
    // With the card as origin, Table Check's ledger records it, so a later Retarget can undo it (TC-4).
    const applyAll = multiplier => Promise.all(unchanged.map(t => live(t)?.applyDamage(damages, { multiplier, isDelta: true, origin: game.messages.get(message.id) })));
    const actions = [{ label: loc(healing ? "applyHealing" : "applyFull"), run: () => applyAll(1) }];
    if (!healing) actions.push({ label: loc("applyHalf"), run: () => applyAll(0.5) });
    addItem({
      id: `dmg-${message.id}`,
      message: message.id,
      lines: [fmt(healing ? "healingNotApplied" : "damageNotApplied", { total, types, names, who: message.speaker?.alias ?? "" }), loc(healing ? "healingWhy" : "damageWhy")],
      actions,
      actors: unchanged.map(t => t.uuid),
      check: () => unchanged.some(t => live(t) && hpKey(live(t)) === before[targets.indexOf(t)])
    });
  }, timing.damage);
}

export function onCreateMessage(message) {
  if (!game.user?.isGM || !cfg.gmTodo || isSelfTest(message)) return;
  if ((game.users?.activeGM?.id ?? game.user.id) !== game.user.id) return;
  try {
    if (message.type === "usage") watchCard(message);
    if (message.isRoll) watchDamage(message);
  } catch (err) {
    log().error("to-do check failed", err, { messageId: message?.id });
  }
}

export function registerTodo() {
  if (!game.user?.isGM) return;
  Hooks.on("createChatMessage", onCreateMessage);
  for (const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect", "updateActor", "deleteActor", "deleteToken", "deleteChatMessage"]) Hooks.on(hook, recheck);
  // Cards from the last hour that still need applying, after a reload.
  const since = Date.now() - 3600000;
  for (const m of game.messages?.contents ?? []) {
    if (m.type !== "usage" || (m.timestamp ?? 0) < since || isSelfTest(m)) continue;
    const todo = cardTodo(m);
    if (todo) items.set(`card-${m.id}`, { t: m.timestamp, id: `card-${m.id}`, message: m.id, ...todo, check: () => !!cardTodo(m) });
  }
  draw();
}
