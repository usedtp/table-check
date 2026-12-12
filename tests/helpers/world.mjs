// Foundry globals for table-check Node tests: usedtp test kit v2 (installWorld: real-shaped documents, hooks,
// permissions, uuids, Roll, UsedtpLogger.forModule and the real GM request helper) plus the dnd5e bits Table Check
// reads (hit points, statuses, chat card activities). Every test file builds its world through setup().
import { installWorld } from "usedtp-logger/test-kit";
import { registerSettings } from "../../scripts/settings.mjs";

/**
 * A clean world: GM "gm" (active GM), players "p1" and "p2". game.user starts as the GM.
 * One scene, not on the canvas, holds every token. env.actor(), env.token(), env.card() add documents that
 * fromUuidSync and game.messages find.
 */
export function setup({ settings = {} } = {}) {
  const env = installWorld({
    users: [{ id: "gm", name: "GM", isGM: true }, { id: "p1", name: "Player 1" }, { id: "p2", name: "Player 2" }],
    modules: { "table-check": { id: "table-check", active: true, title: "Table Check" } }
  });
  for (const u of game.users.contents) u.targets = new Set();
  // KIT-GAP: no User#isActiveGM.
  for (const u of game.users.contents) Object.defineProperty(u, "isActiveGM", { get: () => game.users.activeGM === u, configurable: true });
  globalThis.document = fakeDocument();
  registerSettings();
  for (const [k, v] of Object.entries(settings)) env.store.set(`table-check.${k}`, v);

  // KIT-GAP: no DialogV2. Each wait() takes the next queued answer (a value, or a function of the dialog's options).
  env.dialogs = [];
  env.dialogAnswers = [];
  foundry.applications.api = { DialogV2: { wait: async opts => {
    env.dialogs.push(opts);
    const a = env.dialogAnswers.shift();
    return typeof a === "function" ? a(opts) : a ?? null;
  } } };

  // Which user created each effect: the GM request path must apply in the GM's browser.
  env.createdEffects = [];
  Hooks.on("createActiveEffect", (e, _options, userId) => env.createdEffects.push({ actor: e.parent?.uuid, name: e.name, by: userId }));

  const kit = { actor: env.actor, token: env.token, message: env.message };
  const scene = env.scene({ name: "Table", view: false });

  /** A dnd5e actor whose owners are the given user ids. hp: { value, max, temp, tempmax }. */
  env.actor = ({ name, owners = [], hp = { value: 10, max: 10 }, type = "character", statuses = [], items = [], system = {}, prof = 2 } = {}) => {
    const a = kit.actor({
      name, type, owners, items,
      system: { ...system, attributes: { prof, ...system.attributes, hp: { temp: 0, tempmax: 0, ...hp } }, _source: { attributes: { hp: { tempmax: hp.tempmax ?? 0 } } } }
    });
    // KIT-GAP: Foundry derives statuses from effects and hasPlayerOwner from ownership; the kit has neither,
    // and its game.users has no some().
    a.statuses = new Set(statuses);
    Object.defineProperty(a, "hasPlayerOwner", { get: () => game.users.contents.some(u => !u.isGM && a.testUserPermission(u, "OWNER")) });
    // KIT-GAP (dnd5e): Actor5e#classes, the actor's class items keyed by identifier.
    Object.defineProperty(a, "classes", { get: () => Object.fromEntries([...a.items].filter(i => i.type === "class").map(i => [i.system?.identifier, i])) });
    return a;
  };
  /** A token for an actor on the test scene; disposition 1 friendly, 0 neutral, -1 hostile, -2 secret. */
  env.token = (actor, { disposition = 1, name = actor.name } = {}) => kit.token(scene, actor, { disposition, name });
  /** A token for an actor on another scene (env.scene). */
  env.tokenOn = (onScene, actor, { disposition = 1, name = actor.name, ...data } = {}) => kit.token(onScene, actor, { ...data, disposition, name });
  /**
   * A dnd5e chat card. author: user id. activity: plain object (type, effects: [{ effect }], target, range).
   * targets: tokens. whisper: user ids. blind: only the GM and the author's own rules see it.
   */
  env.card = ({ type = "usage", author = "p1", activity = null, targets = [], whisper = [], blind = false, timestamp = Date.now(), caster = null, ac, roll, mode } = {}) => {
    const m = kit.message({
      type, author, timestamp, whisper, blind, speaker: { alias: caster?.name ?? "" },
      system: { mode, targets: targets.map(t => ({ token: t.uuid, actor: t.actor?.uuid, name: t.name, ...(ac === undefined ? {} : { ac }) })) }
    });
    // KIT-GAP (dnd5e): D20Roll is not modelled; an attack roll here is { total, isCritical, isFumble }.
    if (roll) m.rolls = [{ isCritical: false, isFumble: false, ...roll }];
    if (activity) activity.actor ??= caster;
    // KIT-GAP (dnd5e): chat cards know their activity, actor and item.
    m.getAssociatedActivity = () => activity;
    m.getAssociatedActor = () => caster;
    m.getAssociatedItem = () => activity?.item ?? null;
    return m;
  };
  /** An effect template on a card's activity. changes: [{ key, value, mode }]. */
  env.template = (name, changes = [{ key: "system.attributes.ac.bonus", value: "1", mode: 2 }]) => ({
    name, changes, uuid: `Item.i1.ActiveEffect.${name}`, id: name, duration: {},
    toObject: () => ({ name, changes: structuredClone(changes) }), constructor: {}
  });
  /**
   * KIT-GAP (dnd5e): D20RollModificationField.combineFields, as dnd5e reads an attacker's attack roll modes. Here it
   * reads only `.mode` (1 or -1) at each key path of the actor's system data.
   */
  /**
   * KIT-GAP: kit grids do not measure and kit tokens have no occupied grid spaces. On a square grid, give the scene's
   * tokens their spaces from x, y and width, and the grid a measure of 5 ft per square, diagonals included (2024 PHB).
   * Call after placing the tokens.
   */
  env.measureSquares = onScene => {
    const g = onScene.grid;
    g.measurePath = ([a, b]) => ({ distance: g.distance * Math.max(Math.abs(a.i - b.i), Math.abs(a.j - b.j)) });
    for (const tk of onScene.tokens) {
      tk.getOccupiedGridSpaceOffsets = (src = tk) => {
        const out = [];
        for (let i = 0; i < (src.height ?? 1); i++) for (let j = 0; j < (src.width ?? 1); j++) out.push({ i: src.y / g.size + i, j: src.x / g.size + j });
        return out;
      };
    }
  };
  /**
   * KIT-GAP: kit grids have no hex spaces. A row-oriented hex grid of the scene's size: each token stands on one hex,
   * the one whose middle is nearest the middle of its box; getVertices gives that hex's six corners.
   */
  env.hexSpaces = onScene => {
    const g = onScene.grid;
    const r = g.size / Math.sqrt(3);
    const middle = ({ i, j }) => ({ x: j * g.size + (i % 2 ? g.size : g.size / 2), y: i * 1.5 * r + r });
    g.getVertices = o => {
      const c = middle(o);
      return [-90, -30, 30, 90, 150, 210].map(d => ({ x: c.x + r * Math.cos(d * Math.PI / 180), y: c.y + r * Math.sin(d * Math.PI / 180) }));
    };
    for (const tk of onScene.tokens) {
      tk.getOccupiedGridSpaceOffsets = (src = tk) => {
        const i = Math.round((src.y + g.size / 2 - r) / (1.5 * r));
        return [{ i, j: Math.round((src.x - (i % 2 ? g.size / 2 : 0)) / g.size) }];
      };
    }
  };
  /** KIT-GAP: no foundry.grid.HexagonalGrid. Row-oriented hexes of the given size, as env.hexSpaces draws them. */
  env.HexGrid = class {
    constructor({ size }) { this.size = size; this.r = size / Math.sqrt(3); }
    getVertices({ i, j }) {
      const cx = j * this.size + (i % 2 ? this.size : this.size / 2), cy = i * 1.5 * this.r + this.r;
      return [-90, -30, 30, 90, 150, 210].map(d => ({ x: cx + this.r * Math.cos(d * Math.PI / 180), y: cy + this.r * Math.sin(d * Math.PI / 180) }));
    }
  };
  /** KIT-GAP: kit scenes have no levels (Foundry v14 scene levels, each with an elevation range). */
  env.level = (onScene, id, bottom, top) => {
    onScene.levels ??= new Map();
    onScene.levels.set(id, { id, elevation: { bottom, top } });
  };
  /** KIT-GAP: no compendium packs in the kit. Packs with these ids exist (empty). */
  env.packs = (ids = []) => { game.packs = { get: id => (ids.includes(id) ? { id } : undefined) }; };
  env.dnd5eRollFields = () => {
    const combineFields = (model, keys) => {
      const modes = keys.map(k => k.split(".").reduce((o, p) => o?.[p], model)?.mode ?? 0);
      return { advantage: modes.includes(1), disadvantage: modes.includes(-1) };
    };
    globalThis.dnd5e = { ...(globalThis.dnd5e ?? {}), dataModels: { shared: { D20RollModificationField: { combineFields } } } };
  };
  return env;
}

/**
 * KIT-GAP: the kit has no DOM. A bare document for code that draws the to-do bar or refreshes chat boxes:
 * the chat log is empty. A created element keeps its children and its innerHTML; querySelector on it gives one
 * stub per selector, whose click listeners a test can run with `el.click(selector)`.
 */
export function fakeDocument() {
  const el = () => {
    const found = new Map();
    return {
      children: [], dataset: {}, className: "", innerHTML: "",
      append(...c) { this.children.push(...c); }, replaceChildren() { this.children = []; },
      addEventListener() {}, remove() {}, replaceWith() {},
      querySelector(sel) {
        if (!found.has(sel)) {
          const listeners = [];
          found.set(sel, { listeners, addEventListener: (type, fn) => listeners.push({ type, fn }) });
        }
        return found.get(sel);
      },
      click(sel) {
        const ev = { preventDefault() {}, stopPropagation() {} };
        for (const l of found.get(sel)?.listeners ?? []) if (l.type === "click") l.fn(ev);
      }
    };
  };
  return { getElementById: () => null, createElement: el, body: el(), querySelector: () => null, querySelectorAll: () => [] };
}
