import { MODULE_ID, cfg, checksOn, promptPlayers, warnGM } from "./settings.mjs";
import { log } from "./diag.mjs";
import { analyze, targetKey, rangeCode, closeCombat } from "./rules.mjs";
import { pickTokens, setTargets, relevantFor, roundFeet } from "./picker.mjs";
import { L, esc, activityKind, sourceToken, tokenInfo, resolveDescriptor, docOf, isSelfTestActor, activityRange, rangeDistance, rangedAttack, creaturesNear } from "./world.mjs";

/*
 * Target warnings.
 * Before the roll: the person rolling gets a prompt (Continue / Fix targets).
 * On the card: warnings are stored on the message and shown to the GM, with a Retarget button.
 */

const CARD_TYPES = new Set(["usage", "attack", "damage", "healing"]);
const BYPASS_MS = 30000;
const bypass = new Map(); // activity uuid -> { key, until }

export const warningText = w => L(`warn.${w.code}`, { names: w.names.join(", "), count: w.count ?? "", have: w.have ?? "" });

/** Warnings for an activity used by an actor against target tokens. */
export function warningsFor(activity, actor, targetTokens, { from = null, scaling, countKnown = true, attackMode = null } = {}) {
  const kind = activityKind(activity, { scaling, countKnown });
  if (!kind) return [];
  const src = from ?? sourceToken(actor);
  const source = tokenInfo(src, actor);
  if (!src) source.side = actor?.hasPlayerOwner ? "friendly" : "hostile";
  const targets = targetTokens.map(t => tokenInfo(docOf(t)));
  const checks = checksOn();
  let close = [];
  if (src && checks.outOfRange) {
    // A failure here must not lose the other warnings.
    try {
      const spec = activityRange(activity, attackMode);
      if (spec) targetTokens.forEach((t, i) => { targets[i].range = rangeCode(spec, rangeDistance(src, docOf(t))); });
      // TC-17: a ranged attack with an enemy next to the attacker has Disadvantage.
      if (rangedAttack(activity, attackMode)) close = closeCombat(source.side, creaturesNear(src));
    } catch (err) {
      log().error("range check failed", err, { activity: activity.uuid });
    }
  }
  const out = analyze(kind, source, targets, checks);
  if (close.length) out.push({ code: "closeCombat", names: close });
  return out;
}

function confirmedRecently(activity, key) {
  const b = bypass.get(activity.uuid);
  return !!b && b.key === key && b.until > Date.now();
}

/** Returns "go", "fix" (picked new targets) or null (closed or cancelled). */
async function ask(activity, warnings) {
  const list = warnings.map(w => `<li>${esc(warningText(w))}</li>`).join("");
  const action = await foundry.applications.api.DialogV2.wait({
    window: { title: L("prompt.title"), icon: "fa-solid fa-crosshairs" },
    content: `<p>${esc(L("prompt.intro", { name: activity.item?.name ?? activity.name }))}</p><ul class="tchk-list">${list}</ul><p>${esc(L("prompt.how"))}</p>`,
    buttons: [
      { action: "fix", label: L("prompt.fix"), icon: "fa-solid fa-crosshairs", default: true },
      { action: "go", label: L("prompt.go"), icon: "fa-solid fa-check" }
    ],
    rejectClose: false
  });
  return action;
}

/** Fix targets: pick from the scene's tokens, allies first for buffs, enemies first for attacks. */
async function fixTargets(activity, kind) {
  const src = sourceToken(activity.actor);
  const picked = await pickTokens({
    scene: src?.parent ?? canvas?.scene,
    ticked: new Set([...game.user.targets].map(t => t.document.uuid)),
    prefer: kind?.beneficial ? "allies" : kind?.harmful ? "enemies" : null,
    sourceSide: src ? tokenInfo(src, activity.actor).side : (activity.actor?.hasPlayerOwner ? "friendly" : "hostile"),
    limit: kind?.count ?? null,
    live: true,
    distanceOf: src ? tk => roundFeet(rangeDistance(src, tk)) : null,
    relevant: src ? relevantFor(src, activity, rangeDistance) : null,
    title: L("pick.fixTitle", { name: activity.item?.name ?? activity.name }),
    intro: L("pick.fixIntro"),
    okLabel: L("pick.fixOk")
  });
  if (!picked) return false;
  setTargets(picked);
  return true;
}

/** Shared by the use and attack hooks. Returns false to stop the roll while the prompt is open. */
function gate(activity, rerun) {
  // Other modules' self-tests roll as the GM; a prompt would stall them.
  if (!promptPlayers() || !activity || isSelfTestActor(activity.actor)) return;
  const tokens = [...game.user.targets].map(t => t.document);
  const key = targetKey(tokens.map(t => t.uuid));
  if (confirmedRecently(activity, key)) return;
  let warnings;
  try {
    warnings = warningsFor(activity, activity.actor, tokens, { countKnown: !(activity.item?.type === "spell" && activity.item.system.level > 0) });
  } catch (err) {
    log().error("target check failed", err, { activity: activity.uuid });
    return;
  }
  if (!warnings.length) return;
  log().debug("prompt", { activity: activity.uuid, warnings });
  log().guard("target prompt", async () => {
    const action = await ask(activity, warnings);
    if (action === "go") {
      bypass.set(activity.uuid, { key, until: Date.now() + BYPASS_MS, confirmed: true });
      await rerun();
    } else if (action === "fix") {
      // New targets are checked again when it runs; a wrong pick prompts again.
      if (await fixTargets(activity, activityKind(activity))) await rerun();
    }
  });
  return false;
}

/*
 * Copies of a use's or attack's configs for running it again after the prompt (TC-12). Kept: everything the caller
 * set (rollMode, advantage, situational parts, data). Dropped: what dnd5e builds again on the rerun, so the new
 * targets count and no hook runs twice: targets, the dialog class and options, hook names, subject, target AC.
 */
export function rerunConfigs(kind, config, dialog, message) {
  const clone = v => foundry.utils.deepClone(v ?? {});
  const c = clone(config);
  const d = clone(dialog);
  const m = clone(message);
  delete d.applicationClass;
  delete d.sheet;
  if (m.data?.system) delete m.data.system.targets;
  if (kind === "use") {
    delete m.hasConsumption;
  } else {
    delete c.hookNames;
    delete c.subject;
    delete c.target;
    delete d.options;
  }
  d.configure ??= true;
  m.create ??= true;
  return [c, d, m];
}

/** The real activity on the actor's item (hooks get a clone). */
const realActivity = activity => fromUuidSync(activity.uuid, { strict: false }) ?? activity;

/*
 * dnd5e gives a damage or healing roll the roller's current map targets, not the card's. Once the GM has retargeted
 * a use, later rolls from it must follow the card instead. Returns the targets to use, or null to leave them.
 */
export function retargetedTargets(message) {
  if (message.type !== "damage" && message.type !== "healing") return null;
  const origin = message.system?.origin;
  if (!origin?.getAssociatedRolls) return null;
  const rolls = [...origin.getAssociatedRolls()].filter(m => m.id !== message.id);
  if (![origin, ...rolls].some(m => m.getFlag?.(MODULE_ID, "retarget"))) return null;
  const source = rolls.filter(m => m.type === "attack").at(-1) ?? origin;
  const targets = source.system?.targets ?? [];
  return targets.length ? targets.map(d => d.toObject?.() ?? { ...d }) : null;
}

export function registerChecks() {
  // Must return false synchronously to stop the use, so no guard here.
  // The rerun gets the caller's configs whole (TC-12), less what dnd5e builds again for the new targets.
  Hooks.on("dnd5e.preUseActivity", (activity, usageConfig, dialogConfig, messageConfig) => {
    try {
      const again = rerunConfigs("use", usageConfig, dialogConfig, messageConfig);
      return gate(activity, () => realActivity(activity).use(...again));
    } catch (err) {
      log().error("preUseActivity check failed", err);
    }
  });

  Hooks.on("dnd5e.preRollAttackV2", (config, dialog, message) => {
    try {
      const activity = config?.subject;
      if (activity?.type !== "attack") return;
      const again = rerunConfigs("attack", config, dialog, message);
      return gate(activity, () => realActivity(activity).rollAttack(...again));
    } catch (err) {
      log().error("preRollAttack check failed", err);
    }
  });

  // Store warnings on the card as it is made, in the browser that makes it.
  Hooks.on("preCreateChatMessage", (message) => {
    // First, so the warnings below are worked out against the corrected targets.
    try {
      const targets = retargetedTargets(message);
      if (targets) message.updateSource({ "system.targets": targets });
    } catch (err) {
      log().error("keeping retargeted targets failed", err, { type: message?.type });
    }
    try {
      if (!warnGM() || !CARD_TYPES.has(message.type)) return;
      const flags = cardFlags(message);
      if (flags) message.updateSource({ [`flags.${MODULE_ID}`]: flags });
    } catch (err) {
      log().error("card check failed", err, { type: message?.type });
    }
  });

  Hooks.on("createChatMessage", message => {
    try {
      if (!game.user.isGM || message.author?.isGM || !CARD_TYPES.has(message.type) || !warnGM()) return;
      const warnings = gmWarnings(message);
      if (!warnings.length) return;
      ui.notifications.warn(`${L("title")}: ${warnings.map(warningText).join(" ")}`);
    } catch (err) {
      log().error("GM notice failed", err);
    }
  });
}

/*
 * A player's browser stores the card's warnings, so its code could leave them out. Every GM works them out again
 * from the card's targets; the active GM writes them to the card when they differ. Only the player's
 * "confirmed" (they saw the prompt and chose Continue) is kept from the player's browser.
 */
function gmWarnings(message) {
  const flags = cardFlags(message);
  const warnings = flags?.warnings ?? [];
  const stored = message.getFlag(MODULE_ID, "warnings") ?? [];
  if (game.users?.activeGM?.id === game.user.id && JSON.stringify(stored) !== JSON.stringify(warnings)) {
    const confirmed = warnings.length > 0 && !!message.getFlag(MODULE_ID, "confirmed");
    const update = { [`flags.${MODULE_ID}.warnings`]: warnings, [`flags.${MODULE_ID}.confirmed`]: confirmed };
    log().info("card warnings corrected on the GM", { messageId: message.id, stored: stored.map(w => w.code), now: warnings.map(w => w.code) });
    message.update(update).catch(err => log().error("card warnings write failed", err, { messageId: message.id }));
  }
  return warnings;
}

/** Warnings for a dnd5e card, from the targets stored on it. */
export function cardFlags(message) {
  // The scaled activity has the upcast target count (Bless at level 2 allows 4).
  const activity = message.getAssociatedActivity?.({ scaled: true }) ?? message.getAssociatedActivity?.();
  if (!activity) return null;
  // Attack activities warn on the attack card, not the usage card.
  if (message.type === "usage" && activity.type === "attack") return null;
  const descriptors = message.system?.targets ?? [];
  const uuids = descriptors.map(d => d.token ?? d.actor);
  const tokens = descriptors.map(d => resolveDescriptor(d).token).filter(Boolean);
  const speaker = message.speaker?.scene && message.speaker?.token ? game.scenes.get(message.speaker.scene)?.tokens.get(message.speaker.token) : null;
  const actor = message.getAssociatedActor?.() ?? activity.actor;

  let warnings;
  if (message.type === "damage" || message.type === "healing") {
    const attack = message.system?.origin?.getAssociatedRolls?.("attack")?.at(-1);
    if (attack) {
      const attackUuids = (attack.system?.targets ?? []).map(d => d.token ?? d.actor);
      if (targetKey(attackUuids) === targetKey(uuids)) return null;
      warnings = [{ code: "damageDiffers", names: tokens.map(t => t.name) }];
    }
  }
  warnings ??= warningsFor(activity, actor, tokens, { from: speaker, scaling: message.system?.scaling, attackMode: message.type === "attack" ? message.system?.mode : null });
  if (!warnings.length) return null;
  const b = bypass.get(activity.uuid);
  const confirmed = !!b?.confirmed && b.key === targetKey(uuids) && b.until > Date.now();
  return { warnings, confirmed };
}

export { CARD_TYPES };
