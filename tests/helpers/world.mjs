// Foundry globals for table-check Node tests: the shared usedtp test kit plus the documents table-check reads
// (actors with effects and HP, tokens, chat cards, fromUuidSync) and the real usedtp Logger GM helper.
// New tests build on this; the older test files keep their own small mocks until an item changes them.
import { installFoundry } from "usedtp-logger/test-kit";
import { registerGMRequest, requestGM, _reset as resetGMRequests } from "../../node_modules/usedtp-logger/scripts/gm-request.mjs";
import { registerSettings } from "../../scripts/settings.mjs";

/**
 * A clean world: GM "gm" (active GM), players "p1" and "p2". game.user starts as the GM.
 * env.actor(), env.token(), env.card() add documents that fromUuidSync and game.messages find.
 */
export function setup({ settings = {} } = {}) {
  resetGMRequests();
  const env = installFoundry({
    users: [{ id: "gm", name: "GM", isGM: true }, { id: "p1", name: "Player 1" }, { id: "p2", name: "Player 2" }]
  });
  const docs = new Map();
  const messages = new Map();
  env.docs = docs;
  env.messages = messages;
  env.createdEffects = [];

  for (const u of game.users.contents) u.targets = new Set();
  registerSettings();
  for (const [k, v] of Object.entries(settings)) env.store.set(`table-check.${k}`, v);

  const logger = game.modules.get("usedtp-logger").api;
  logger.register = id => logger.get(id);
  globalThis.UsedtpLogger = { forModule: id => logger.get(id), gm: { register: registerGMRequest, request: requestGM } };

  globalThis.fromUuidSync = uuid => docs.get(uuid) ?? null;
  globalThis.fromUuid = async uuid => docs.get(uuid) ?? null;
  game.messages = {
    get: id => messages.get(id) ?? null,
    get contents() { return [...messages.values()]; }
  };
  game.actors = { get: id => [...docs.values()].find(d => d.documentName === "Actor" && d.id === id) ?? null };
  game.scenes = { get: () => null, viewed: null };
  globalThis.canvas = { tokens: { controlled: [] }, scene: null };
  globalThis.ActiveEffect = { implementation: {
    create: async (data, { parent }) => {
      const e = effect(env, data, parent);
      parent.effects.push(e);
      env.createdEffects.push({ actor: parent.uuid, name: data.name, by: game.user.id });
      return e;
    }
  } };
  foundry.utils.mergeObject = (a, b) => deepMerge(a, b);

  /** An actor whose owners are the given user ids. hp: { value, max, temp, tempmax }. */
  env.actor = ({ name, owners = [], hp = { value: 10, max: 10 }, type = "character", statuses = [] } = {}) => {
    const ownership = { default: 0, ...Object.fromEntries(owners.map(u => [u, 3])) };
    const a = env.doc({ name, type, system: { attributes: { hp: { temp: 0, tempmax: 0, ...hp } }, _source: { attributes: { hp: { tempmax: hp.tempmax ?? 0 } } } } }, { ownership });
    a.documentName = "Actor";
    a.uuid = `Actor.${a.id}`;
    a.statuses = new Set(statuses);
    a.effects = effectList();
    a.hasPlayerOwner = owners.length > 0;
    a.deleteEmbeddedDocuments = async (kind, ids) => { for (const id of ids) a.effects.get(id)?.delete(); };
    docs.set(a.uuid, a);
    return a;
  };
  /** A token on no scene for an actor; disposition 1 friendly, 0 neutral, -1 hostile, -2 secret. */
  env.token = (actor, { disposition = 1, name = actor.name } = {}) => {
    const t = env.doc({ name, disposition });
    t.documentName = "Token";
    t.uuid = `Scene.s1.Token.${t.id}`;
    t.actor = actor;
    docs.set(t.uuid, t);
    return t;
  };
  /**
   * A dnd5e chat card. author: user id. activity: plain object (type, effects: [{ effect }], target, range).
   * targets: tokens. whisper: user ids. Visible to the GM, the author and the whisper list.
   */
  env.card = ({ type = "usage", author = "p1", activity = null, targets = [], whisper = [], blind = false, timestamp = Date.now(), caster = null } = {}) => {
    const m = env.doc({ type, timestamp, whisper, blind, speaker: { alias: caster?.name ?? "" }, system: { targets: targets.map(t => ({ token: t.uuid, actor: t.actor?.uuid, name: t.name })) } }, { author: game.users.get(author) });
    m.documentName = "ChatMessage";
    m.uuid = `ChatMessage.${m.id}`;
    if (activity) activity.actor ??= caster;
    m.getAssociatedActivity = () => activity;
    m.getAssociatedActor = () => caster;
    m.getAssociatedItem = () => activity?.item ?? null;
    m.isAuthor = false;
    Object.defineProperty(m, "isAuthor", { get() { return m.author?.id === game.user.id; } });
    Object.defineProperty(m, "visible", { get() { return canSee(m, game.user); } });
    m.canUserSee = user => canSee(m, user);
    docs.set(m.uuid, m);
    messages.set(m.id, m);
    return m;
  };
  /** An effect template on a card's activity. changes: [{ key, value, mode }]. */
  env.template = (name, changes = [{ key: "system.attributes.ac.bonus", value: "1", mode: 2 }]) => {
    const t = { name, changes, uuid: `Item.i1.ActiveEffect.${name}`, id: name, duration: {}, toObject: () => ({ name, changes: structuredClone(changes) }), constructor: {} };
    return t;
  };
  return env;
}

function canSee(m, user) {
  if (!user) return false;
  if (user.isGM || m.author?.id === user.id) return true;
  if (m.blind) return false;
  return !m.whisper?.length || m.whisper.includes(user.id);
}

function effectList() {
  const list = [];
  list.get = id => list.find(e => e.id === id && !e.deleted);
  return list;
}

let effectId = 0;
function effect(env, data, parent) {
  const e = { id: `fx${effectId++}`, ...structuredClone(data), parent, deleted: false };
  e.update = async changes => Object.assign(e, changes);
  e.delete = async () => {
    e.deleted = true;
    const i = parent.effects.indexOf(e);
    if (i >= 0) parent.effects.splice(i, 1);
    return e;
  };
  return e;
}

function deepMerge(a, b) {
  for (const [k, v] of Object.entries(b ?? {})) {
    if (v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object") deepMerge(a[k], v);
    else a[k] = v;
  }
  return a;
}
