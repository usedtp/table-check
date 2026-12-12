export const MODULE_ID = "table-check";
export const TITLE = "Table Check";
export const CHANNEL = `module.${MODULE_ID}`;

const S = key => `TCHK.settings.${key}`;

export const CHECKS = ["friendlyFire", "enemyBuffed", "noTarget", "tooMany", "downTarget", "outOfRange", "cover"];

export function registerSettings() {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, {
    name: `${S(key)}.name`, hint: `${S(key)}.hint`, scope: "world", config: true, ...data
  });
  const choices = (key, values) => Object.fromEntries(values.map(v => [v, `${S(key)}.${v}`]));

  reg("warnMode", { type: String, default: "both", choices: choices("warnMode", ["both", "player", "gm", "off"]) });
  for (const key of CHECKS) reg(key, { type: Boolean, default: true });
  reg("retargetApplied", { type: String, default: "undo", choices: choices("retargetApplied", ["undo", "warn"]) });
  reg("advantageChange", { type: String, default: "adjust", choices: choices("advantageChange", ["adjust", "flag"]) });
  reg("dispositionOnCombat", { type: Boolean, default: true });
  reg("dispositionOnScene", { type: String, default: "problems", choices: choices("dispositionOnScene", ["problems", "always", "off"]) });
  reg("gmTodo", { type: Boolean, default: true });
  reg("effectCheck", { type: Boolean, default: true });
  reg("reactionReminder", { type: Boolean, default: true });
}

/*
 * Values the live self-test uses, in this browser's memory only. They win over the world settings while set, so the
 * run never writes a world setting: players keep their prompts and a reload mid-run leaves nothing changed (TC-19).
 */
const testValues = new Map();

/** Run fn with these setting values in this browser only, then drop them, also when fn throws. */
export async function withTestSettings(values, fn) {
  for (const [k, v] of Object.entries(values)) testValues.set(k, v);
  try { return await fn(); } finally { testValues.clear(); }
}

export const cfg = new Proxy({}, {
  get(target, key) {
    if (testValues.has(key)) return testValues.get(key);
    try { return game.settings.get(MODULE_ID, key); } catch (err) { return undefined; }
  }
});

export const checksOn = () => Object.fromEntries(CHECKS.map(k => [k, cfg[k] !== false]));
export const promptPlayers = () => ["both", "player"].includes(cfg.warnMode);
export const warnGM = () => ["both", "gm"].includes(cfg.warnMode);
