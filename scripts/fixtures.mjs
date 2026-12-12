import { log } from "./diag.mjs";

/*
 * Real-data fixtures (testing review fix 8). The live self-test saves what Foundry v14 and dnd5e really make
 * (actor, weapon, spell, token, attack and damage cards, their rolls) as JSON under Data/usedtp-fixtures/table-check,
 * so Node tests can build their documents from real shapes instead of guessed ones. Nothing here runs in play.
 */

export const FIXTURE_DIR = "usedtp-fixtures/table-check";

const plain = doc => (typeof doc?.toObject === "function" ? doc.toObject() : doc?.toJSON?.() ?? null);

/**
 * The fixtures for the given documents, as name → plain data. A document that is missing is left out.
 * @returns {Record<string, object>}
 */
export function fixtureData({ actor, weapon, spell, token, attackCard, damageCard, version = {} } = {}) {
  const out = {
    actor: plain(actor), weapon: plain(weapon), spell: plain(spell), token: plain(token),
    "attack-card": plain(attackCard), "damage-card": plain(damageCard),
    "attack-roll": attackCard?.rolls?.[0]?.toJSON?.() ?? null,
    "damage-roll": damageCard?.rolls?.[0]?.toJSON?.() ?? null
  };
  for (const [k, v] of Object.entries(out)) if (v == null) delete out[k];
  out.versions = { foundry: version.foundry ?? null, dnd5e: version.dnd5e ?? null, module: version.module ?? null, saved: new Date().toISOString() };
  return out;
}

const picker = () => foundry.applications.apps.FilePicker.implementation ?? foundry.applications.apps.FilePicker;

async function ensureDir(path) {
  const parts = path.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const p = parts.slice(0, i).join("/");
    let exists = true;
    try { await picker().browse("data", p); } catch { exists = false; }
    if (!exists) {
      try { await picker().createDirectory("data", p, {}); } catch (err) { log().debug("fixture folder not made", { path: p, err: err?.message }); }
    }
  }
}

/**
 * Upload each fixture as Data/<dir>/<name>.json. GM only (Foundry refuses uploads from players without the right).
 * @returns {Promise<string[]>} the saved paths
 */
export async function saveFixtures(data, { dir = FIXTURE_DIR } = {}) {
  await ensureDir(dir);
  const saved = [];
  for (const [name, value] of Object.entries(data)) {
    const file = new File([JSON.stringify(value, null, 1)], `${name}.json`, { type: "application/json" });
    const res = await picker().upload("data", dir, file, {}, { notify: false });
    if (res === false) throw new Error(`upload refused: ${name}.json`);
    saved.push(`${dir}/${name}.json`);
  }
  log().info("fixtures saved", { dir, count: saved.length });
  return saved;
}
