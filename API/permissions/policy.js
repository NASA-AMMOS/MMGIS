// Authorization policy: named capabilities, roles bound at a scope, and can().
// Pure functions only; no database access.
const siteAccess = require("./siteAccess");

const CAPABILITIES = {
  "site.view": "View the main site",
  "mission.view": "View a mission and its files",
  "mission.layer.edit": "Edit layers (a layer or folder and its children)",
  "mission.config.edit": "Edit a mission's whole configuration",
  "mission.files.list": "List files inside a mission directory",
  "mission.create": "Create or clone missions",
  "mission.manage": "Rename or delete missions",
  "accounts.manage": "Manage user accounts",
  "groups.manage": "Manage groups and role bindings",
  "options.manage": "Manage site-wide general options",
  "webhooks.manage": "Manage webhooks",
  "broadcast.send": "Broadcast messages to clients",
  "tokens.create": "Create long-term tokens (up to one's own access)",
  "tokens.manage": "View and revoke everyone's long-term tokens",
  "draw.use": "Use Draw files and features",
  "data.geodatasets.read": "Read geodatasets",
  "data.geodatasets.write": "Create, modify and delete geodatasets",
  "data.datasets.read": "Read datasets",
  "data.datasets.write": "Create, modify and delete datasets",
  "data.stac.read": "Read STAC catalogs",
  "data.stac.write": "Create, modify and delete STAC collections and items",
};
const ALL_CAPABILITIES = Object.keys(CAPABILITIES);

// Capabilities that only make sense against a specific mission
const MISSION_SCOPED = new Set([
  "mission.view",
  "mission.layer.edit",
  "mission.config.edit",
  "mission.files.list",
  "data.geodatasets.write",
  "data.datasets.write",
]);

const READ_CAPABILITIES = [
  "site.view",
  "mission.view",
  "data.geodatasets.read",
  "data.datasets.read",
  "data.stac.read",
];

const ROLES = {
  superadmin: {
    label: "SuperAdmin",
    scopes: ["global"],
    capabilities: ALL_CAPABILITIES,
  },
  data_admin: {
    label: "Data Admin",
    scopes: ["global", "mission"],
    capabilities: [
      "site.view",
      "data.geodatasets.read",
      "data.geodatasets.write",
      "data.datasets.read",
      "data.datasets.write",
      "data.stac.read",
      "data.stac.write",
    ],
  },
  mission_admin: {
    label: "Mission Admin",
    scopes: ["global", "mission"],
    capabilities: ["mission.view", "mission.layer.edit", "mission.config.edit"],
  },
  layer_editor: {
    label: "Layer Editor",
    scopes: ["global", "mission", "layer"],
    capabilities: ["mission.view", "mission.layer.edit"],
  },
  viewer: {
    label: "Viewer",
    scopes: ["global", "mission"],
    capabilities: ["mission.view"],
  },
};
const ROLE_CAPS = Object.fromEntries(
  Object.entries(ROLES).map(([k, r]) => [k, new Set(r.capabilities)])
);

// Granted to every principal of that kind, independent of bindings
const BASELINE = {
  anonymous: new Set([
    "site.view",
    "data.geodatasets.read",
    "data.datasets.read",
    "data.stac.read",
  ]),
  authenticated: new Set([
    "site.view",
    "draw.use",
    "tokens.create",
    "data.geodatasets.read",
    "data.datasets.read",
    "data.stac.read",
  ]),
};

const SUBJECT_TYPES = ["user", "group", "audience"];
const AUDIENCES = ["anonymous", "authenticated", "everyone"];

function scopeKey(scopeType, missionUUID, layerUUID) {
  if (scopeType === "global") return "global";
  if (scopeType === "mission") return `mission:${missionUUID}`;
  if (scopeType === "layer") return `layer:${missionUUID}:${layerUUID}`;
  return null;
}

// resource: { mission?: missionUUID, layers?: [ancestorUUID, ..., layerUUID] }
function scopeChain(resource) {
  const chain = ["global"];
  if (resource && resource.mission) {
    chain.push(`mission:${resource.mission}`);
    (resource.layers || []).forEach((l) =>
      chain.push(`layer:${resource.mission}:${l}`)
    );
  }
  return chain;
}

function bindingGrants(binding, cap, chain) {
  const caps = ROLE_CAPS[binding.role];
  return caps != null && caps.has(cap) && chain.includes(binding.scope);
}

// principal: {
//   authenticated: bool,
//   bindings: [{ role, scope }],
//   token?: { scopes: string[]|null, missions: string[]|null }
// }
function can(principal, cap, resource) {
  if (!principal || !CAPABILITIES[cap]) return false;
  // Guests get nothing at all when the site requires login
  if (!principal.authenticated && principal.guestsAllowed === false) return false;
  const token = principal.token;
  if (token) {
    if (Array.isArray(token.scopes) && !token.scopes.includes(cap))
      return false;
    if (Array.isArray(token.missions)) {
      // A mission-limited token only reaches those missions, plus read-only site access
      if (resource && resource.mission) {
        if (!token.missions.includes(resource.mission)) return false;
      } else if (!READ_CAPABILITIES.includes(cap))
        return false;
    }
  }
  if (MISSION_SCOPED.has(cap) && !(resource && resource.mission)) {
    // Without a mission, only a global grant satisfies a mission capability
    return (principal.bindings || []).some((b) =>
      bindingGrants(b, cap, ["global"])
    );
  }
  // Unlinked external principals (no MMGIS User row) cannot own or create Long-Term Tokens
  if (cap === "tokens.create" && principal.kind === "external" && principal.userId == null) return false;
  // AUTH_TOKENS=admins: only administrators may create tokens (and keep using them)
  if (cap === "tokens.create" && siteAccess.tokensAdminsOnly() && !isAdministrator(principal)) return false;
  const baseline =
    BASELINE[principal.authenticated ? "authenticated" : "anonymous"];
  if (baseline.has(cap)) return true;
  const chain = scopeChain(resource);
  const bindings = principal.bindings || [];
  if (bindings.some((b) => bindingGrants(b, cap, chain))) return true;
  // Editing any layer in a mission implies viewing that mission
  if (cap === "mission.view" && resource && resource.mission)
    return bindings.some(
      (b) =>
        ROLE_CAPS[b.role] &&
        ROLE_CAPS[b.role].has(cap) &&
        b.scope.startsWith(`layer:${resource.mission}:`)
    );
  return false;
}

// Missions (UUIDs) where cap is granted. null = every mission.
function missionsWith(principal, cap) {
  if (!principal) return [];
  if (!principal.authenticated && principal.guestsAllowed === false) return [];
  let result = null;
  const bindings = principal.bindings || [];
  const global = bindings.some((b) => bindingGrants(b, cap, ["global"]));
  if (!global) {
    const set = new Set();
    bindings.forEach((b) => {
      const caps = ROLE_CAPS[b.role];
      if (!caps || !caps.has(cap) || b.scope === "global") return;
      set.add(b.scope.split(":")[1]);
    });
    result = Array.from(set);
  }
  const token = principal.token;
  if (token) {
    if (Array.isArray(token.scopes) && !token.scopes.includes(cap)) return [];
    if (Array.isArray(token.missions))
      result =
        result == null
          ? token.missions.slice()
          : result.filter((m) => token.missions.includes(m));
  }
  return result;
}

// Layer subtree roots (UUIDs) in a mission where cap is granted via layer scope only
function layerRootsWith(principal, cap, missionUUID) {
  return (principal.bindings || [])
    .filter(
      (b) =>
        ROLE_CAPS[b.role] &&
        ROLE_CAPS[b.role].has(cap) &&
        b.scope.startsWith(`layer:${missionUUID}:`)
    )
    .map((b) => b.scope.split(":")[2]);
}

// Every capability the principal holds anywhere (for UI gating)
function capabilitiesOf(principal) {
  const out = new Set();
  ALL_CAPABILITIES.forEach((cap) => {
    if (MISSION_SCOPED.has(cap)) {
      const m = missionsWith(principal, cap);
      if (m == null || m.length > 0 || layerRootsAny(principal, cap))
        out.add(cap);
    } else if (can(principal, cap, null)) out.add(cap);
  });
  // Tokens belong to an account, so provider users without one can't create them
  if (principal.kind === "external" && principal.userId == null) out.delete("tokens.create");
  return Array.from(out);
}
function layerRootsAny(principal, cap) {
  const token = principal.token;
  if (token && Array.isArray(token.scopes) && !token.scopes.includes(cap)) return false;
  const limited = token && Array.isArray(token.missions) ? token.missions : null;
  return (principal.bindings || []).some(
    (b) =>
      ROLE_CAPS[b.role] &&
      ROLE_CAPS[b.role].has(cap) &&
      b.scope.startsWith("layer:") &&
      (limited == null || limited.includes(b.scope.split(":")[1]))
  );
}

function isSuperAdmin(principal) {
  return (principal.bindings || []).some(
    (b) => b.role === "superadmin" && b.scope === "global"
  ) && !(principal.token && (Array.isArray(principal.token.scopes) || Array.isArray(principal.token.missions)));
}

// Coarse account role for display: superadmin | mission_admin | user
function accountRole(bindings) {
  if (bindings.some((b) => b.role === "superadmin" && b.scope === "global"))
    return "superadmin";
  if (bindings.some((b) => b.role === "data_admin"))
    return "data_admin";
  if (bindings.some((b) => b.role === "mission_admin")) return "mission_admin";
  if (bindings.some((b) => b.role === "layer_editor")) return "layer_editor";
  return "user";
}

// Capabilities that make someone an administrator (may use /configure)
const ADMIN_CAPABILITIES = [
  "mission.layer.edit",
  "mission.config.edit",
  "mission.create",
  "accounts.manage",
  "groups.manage",
  "data.geodatasets.write",
  "data.datasets.write",
  "data.stac.write",
];
// Computed per capability, not through capabilitiesOf, since can("tokens.create") asks this
const isAdministrator = (principal) =>
  ADMIN_CAPABILITIES.some((cap) => {
    if (!MISSION_SCOPED.has(cap)) return can(principal, cap, null);
    const m = missionsWith(principal, cap);
    return m == null || m.length > 0 || layerRootsAny(principal, cap);
  });

// Missions/shared: signed-in users, and guests who can view at least one mission
function canReadSharedFolder(principal) {
  if (!principal) return false;
  // A token explicitly pinned to an empty mission list cannot read shared/all-missions data
  if (principal.token && Array.isArray(principal.token.missions) && principal.token.missions.length === 0) {
    return false;
  }
  if (principal.authenticated) return true;
  const viewable = missionsWith(principal, "mission.view");
  return viewable == null || viewable.length > 0;
}

// Data capability family behind each adjacent server
const ADJACENT_SERVER_DATA = {
  stac: "data.stac",
  "titiler-pgstac": "data.stac",
  tipg: "data.geodatasets",
};

// Adjacent servers. Sessions: reads follow the site gate; writes to a server with a data
// capability need its write capability. Tokens: the server's data capability where it
// has one; servers without one (TiTiler, Veloserver, custom) take reads from site.view
// and writes only from unrestricted tokens.
// POST endpoints that only read: STAC item search and TiTiler-pgSTAC search registration
const ADJACENT_READ_POSTS = {
  stac: /^\/search\/?$/,
  "titiler-pgstac": /^\/(searches|mosaic)\/(register|list)\/?$/,
};

function canUseAdjacentServer(principal, method, server, path = "") {
  if (!principal) return true;
  const read =
    method === "GET" ||
    method === "HEAD" ||
    (method === "POST" && ADJACENT_READ_POSTS[server] != null && ADJACENT_READ_POSTS[server].test(String(path)));
  const family = ADJACENT_SERVER_DATA[server];
  if (principal.kind !== "token") return read || !family || can(principal, `${family}.write`);
  if (family) return can(principal, `${family}.${read ? "read" : "write"}`);
  if (read) return can(principal, "site.view");
  const token = principal.token || {};
  return token.scopes == null && token.missions == null;
}

module.exports = {
  CAPABILITIES,
  ALL_CAPABILITIES,
  MISSION_SCOPED,
  READ_CAPABILITIES,
  ROLES,
  BASELINE,
  SUBJECT_TYPES,
  AUDIENCES,
  scopeKey,
  scopeChain,
  can,
  missionsWith,
  canReadSharedFolder,
  ADMIN_CAPABILITIES,
  isAdministrator,
  canUseAdjacentServer,
  layerRootsWith,
  capabilitiesOf,
  isSuperAdmin,
  accountRole,
};
