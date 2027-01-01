// Mission-scoped authorization helpers for hosted datasets and geodatasets.
//
// `missions` column semantics on `datasets` and `geodatasets`:
//   - null        : accessible to all missions (legacy default; guarded by canReadSharedFolder)
//   - []          : admin-only (global data.*.write / superadmin)
//   - [uuid, ...] : accessible to viewers/writers of at least one listed auth_missions.uuid
const policy = require("./policy");
const missions = require("./missions");
const logger = require("../logger");

function normalizeMissionUUIDs(raw) {
  if (raw === null || raw === undefined) return null;
  // Fail closed on malformed non-array JSONB values (admin-only)
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function effectiveMissionsWith(principal, cap) {
  const base = policy.missionsWith(principal, cap);
  if (!principal || !Array.isArray(principal.mcpAllowedMissionUUIDs)) return base;
  const ceiling = principal.mcpAllowedMissionUUIDs;
  if (base === null) return ceiling.slice();
  return base.filter((u) => ceiling.includes(u));
}

function canReadData(principal, rowMissions, writeCap) {
  if (!principal) return false;
  if (!principal.authenticated && principal.guestsAllowed === false) return false;

  const list = normalizeMissionUUIDs(rowMissions);
  if (list === null) {
    if (
      Array.isArray(principal.mcpAllowedMissionUUIDs) &&
      principal.mcpAllowedMissionUUIDs.length === 0
    ) {
      return false;
    }
    return policy.canReadSharedFolder(principal);
  }

  const writable = effectiveMissionsWith(principal, writeCap);
  if (writable === null) return true;
  if (writable.length > 0 && list.some((u) => writable.includes(u))) return true;

  const viewable = effectiveMissionsWith(principal, "mission.view");
  if (viewable === null) return list.length > 0;
  return list.some((u) => viewable.includes(u));
}

function canWriteExistingData(principal, rowMissions, writeCap) {
  if (!principal) return false;
  if (!principal.authenticated && principal.guestsAllowed === false) return false;

  const writable = effectiveMissionsWith(principal, writeCap);
  if (writable === null) return true;
  if (writable.length === 0) return false;

  const list = normalizeMissionUUIDs(rowMissions);
  if (list === null || list.length === 0) return false;
  return list.every((u) => writable.includes(u));
}

function canEditDataMissions(principal, rowMissions, writeCap) {
  if (!principal) return false;
  if (!principal.authenticated && principal.guestsAllowed === false) return false;

  const writable = effectiveMissionsWith(principal, writeCap);
  if (writable === null) return true;
  if (writable.length === 0) return false;

  const list = normalizeMissionUUIDs(rowMissions);
  if (list === null) return false;
  return list.some((u) => writable.includes(u));
}

// Resolves user-supplied mission identifiers (names or UUIDs) to canonical auth_missions UUIDs.
// When { principal, writeCap } is provided for a mission-scoped caller, resolution is restricted
// to their writable missions and returns a uniform 403 for any out-of-scope or unknown mission
// (preventing private mission existence enumeration).
// Returns:
//   { ok: true, specified: false, uuids: undefined } when raw === undefined
//   { ok: true, specified: true, uuids: null }       when raw === null, "null", or "*"
//   { ok: true, specified: true, uuids: string[] }   when valid list
//   { ok: false, status?: number, message: string }  when invalid input
async function resolveMissionInputToUUIDs(raw, opts = {}) {
  if (raw === undefined) return { ok: true, specified: false, uuids: undefined };
  if (raw === null || raw === "null" || raw === "*") {
    return { ok: true, specified: true, uuids: null };
  }

  let parsed = raw;
  if (typeof parsed === "string") {
    const trimmed = parsed.trim();
    if (trimmed === "") {
      return { ok: false, status: 400, message: "'missions' must be null or an array of mission names or UUIDs." };
    }
    if (trimmed === "null") {
      return { ok: true, specified: true, uuids: null };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch (_err) {
      parsed = trimmed.split(",").map((s) => s.trim()).filter(Boolean);
    }
  }
  if (parsed === null) return { ok: true, specified: true, uuids: null };
  if (!Array.isArray(parsed)) {
    return { ok: false, status: 400, message: "'missions' must be null or an array of mission names or UUIDs." };
  }

  const writable =
    opts.principal && opts.writeCap
      ? effectiveMissionsWith(opts.principal, opts.writeCap)
      : null;
  const scopedSet = Array.isArray(writable) ? new Set(writable) : null;

  const allMissions = await missions.all();
  const visibleMissions = scopedSet
    ? allMissions.filter((m) => scopedSet.has(m.uuid))
    : allMissions;
  const byName = new Map(visibleMissions.map((m) => [m.name, m.uuid]));
  const validUUIDs = new Set(visibleMissions.map((m) => m.uuid));

  const uuids = [];
  const seen = new Set();
  for (const entry of parsed) {
    if (typeof entry !== "string" || !entry.trim()) {
      return { ok: false, status: 400, message: "Each mission entry must be a non-empty string." };
    }
    const token = entry.trim();
    const uuid = validUUIDs.has(token) ? token : byName.get(token);
    if (!uuid) {
      if (scopedSet) {
        return {
          ok: false,
          status: 403,
          message: "Cannot assign missions you do not administer.",
        };
      }
      return { ok: false, status: 400, message: `Unknown mission: '${token}'.` };
    }
    if (!seen.has(uuid)) {
      seen.add(uuid);
      uuids.push(uuid);
    }
  }
  return { ok: true, specified: true, uuids };
}

function resolveCreateMissions(principal, requestedMissions, writeCap) {
  const writable = effectiveMissionsWith(principal, writeCap);
  if (writable === null) {
    if (requestedMissions === undefined || requestedMissions === null) {
      return { ok: true, missions: null };
    }
    return { ok: true, missions: normalizeMissionUUIDs(requestedMissions) };
  }
  if (writable.length === 0) {
    return { ok: false, status: 403, message: "Unauthorized" };
  }
  if (requestedMissions === undefined) {
    return { ok: true, missions: writable.slice() };
  }
  if (requestedMissions === null) {
    return {
      ok: false,
      status: 403,
      message: "Mission-scoped Data Admins cannot grant access to all missions.",
    };
  }
  const normalized = normalizeMissionUUIDs(requestedMissions);
  if (!normalized || normalized.length === 0) {
    return {
      ok: false,
      status: 400,
      message: "Select at least one mission you administer.",
    };
  }
  if (normalized.some((u) => !writable.includes(u))) {
    return {
      ok: false,
      status: 403,
      message: "Cannot assign missions you do not administer.",
    };
  }
  return { ok: true, missions: normalized };
}

function resolveUpdateMissions(principal, currentMissions, requestedMissions, writeCap) {
  const writable = effectiveMissionsWith(principal, writeCap);
  if (writable === null) {
    if (requestedMissions === null) return { ok: true, missions: null };
    if (!Array.isArray(requestedMissions)) {
      return { ok: false, status: 400, message: "'missions' must be null or an array." };
    }
    return { ok: true, missions: normalizeMissionUUIDs(requestedMissions) };
  }
  if (writable.length === 0) {
    return { ok: false, status: 403, message: "Unauthorized" };
  }

  const current = normalizeMissionUUIDs(currentMissions);
  if (current === null) {
    return {
      ok: false,
      status: 403,
      message: "Only a global administrator can change mission access on an all-missions dataset.",
    };
  }
  if (!current.some((u) => writable.includes(u))) {
    return { ok: false, status: 403, message: "Unauthorized" };
  }
  if (requestedMissions === null) {
    return {
      ok: false,
      status: 403,
      message: "Mission-scoped Data Admins cannot grant access to all missions.",
    };
  }
  if (!Array.isArray(requestedMissions)) {
    return { ok: false, status: 400, message: "'missions' must be an array." };
  }

  const requested = normalizeMissionUUIDs(requestedMissions);
  const locked = current.filter((u) => !writable.includes(u));

  // Reject any mission outside the caller's writable scope (including locked missions, which
  // are preserved server-side; not exempting lockedSet prevents hidden-membership probing).
  for (const u of requested) {
    if (!writable.includes(u)) {
      return {
        ok: false,
        status: 403,
        message: "Cannot assign missions you do not administer.",
      };
    }
  }

  const inScopeRequested = requested.filter((u) => writable.includes(u));
  const next = Array.from(new Set([...locked, ...inScopeRequested]));

  if (next.length === 0) {
    return {
      ok: false,
      status: 400,
      message: "Cannot remove the last mission; delete the entry or ask a global administrator.",
    };
  }
  return { ok: true, missions: next };
}

// Formats mission metadata for /entries without leaking names of missions the caller cannot view/write.
async function formatEntryMissions(principal, rowMissions, writeCap, allMissionsList) {
  const allList = allMissionsList || (await missions.all());
  const nameByUUID = new Map(allList.map((m) => [m.uuid, m.name]));

  const list = normalizeMissionUUIDs(rowMissions);
  const canWrite = canWriteExistingData(principal, list, writeCap);
  const canEdit = canEditDataMissions(principal, list, writeCap);

  if (list === null) {
    return {
      missions: null,
      other_missions_count: 0,
      can_write: canWrite,
      can_edit_missions: canEdit,
    };
  }

  const viewable = effectiveMissionsWith(principal, "mission.view");
  const writable = effectiveMissionsWith(principal, writeCap);
  const seesAll = viewable === null || writable === null;
  const visibleUUIDs = seesAll ? null : new Set([...(viewable || []), ...(writable || [])]);

  const visibleNames = [];
  let otherCount = 0;
  for (const uuid of list) {
    const name = nameByUUID.get(uuid);
    if (!name) continue;
    if (seesAll || visibleUUIDs.has(uuid)) {
      visibleNames.push(name);
    } else {
      otherCount++;
    }
  }

  return {
    missions: visibleNames,
    other_missions_count: otherCount,
    can_write: canWrite,
    can_edit_missions: canEdit,
  };
}

// Removes a deleted mission UUID from datasets.missions and geodatasets.missions.
async function pruneDeletedMission(uuid) {
  if (!uuid) return;
  const { sequelize } = require("../connection");
  for (const table of ["geodatasets", "datasets"]) {
    try {
      await sequelize.query(
        `UPDATE "${table}"
         SET missions = (
           SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
           FROM jsonb_array_elements_text(missions) AS elem
           WHERE elem <> :uuid
         )
         WHERE missions IS NOT NULL AND jsonb_typeof(missions) = 'array' AND missions ? :uuid;`,
        { replacements: { uuid: String(uuid) } }
      );
    } catch (err) {
      logger("warn", `Failed to prune deleted mission ${uuid} from ${table}.`, "permissions", null, err);
    }
  }
}

module.exports = {
  normalizeMissionUUIDs,
  canReadData,
  canWriteExistingData,
  canEditDataMissions,
  resolveMissionInputToUUIDs,
  resolveCreateMissions,
  resolveUpdateMissions,
  formatEntryMissions,
  pruneDeletedMission,
};
