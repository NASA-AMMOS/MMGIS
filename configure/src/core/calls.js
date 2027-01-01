let domain =
  window.mmgisglobal.NODE_ENV === "development"
    ? "http://localhost:8888/"
    : window.mmgisglobal.ROOT_PATH || "";
if (domain.length > 0 && !domain.endsWith("/")) domain += "/";

const c = {
  missionPath: "Missions/",
  logout: {
    type: "POST",
    url: "api/users/logout",
  },
  getToolConfig: {
    type: "GET",
    url: "configure/public/toolConfigs.json",
  },
  getComponentConfig: {
    type: "GET",
    url: "configure/public/componentConfigs.json",
  },
  getLayerTypeConfig: {
    type: "GET",
    url: "configure/public/layerTypeConfigs.json",
  },
  getLayerAttachmentConfig: {
    type: "GET",
    url: "configure/public/layerAttachmentConfigs.json",
  },
  getInteractionConfig: {
    type: "GET",
    url: "configure/public/interactionConfigs.json",
  },
  get: {
    type: "GET",
    url: "api/configure/get",
  },
  add: {
    type: "POST",
    url: "api/configure/add",
  },
  upsert: {
    type: "POST",
    url: "api/configure/upsert",
  },
  clone: {
    type: "POST",
    url: "api/configure/clone",
  },
  rename: {
    type: "POST",
    url: "api/configure/rename",
  },
  destroy: {
    type: "POST",
    url: "api/configure/destroy",
  },
  missions: {
    type: "GET",
    url: "api/configure/missions",
  },
  user_permissions: {
    type: "GET",
    url: "api/configure/user-permissions",
  },
  access_me: {
    type: "GET",
    url: "api/access/me",
  },
  connections_setup: {
    type: "GET",
    url: "api/connections/setup",
  },
  access_roles: {
    type: "GET",
    url: "api/access/roles",
  },
  access_missions: {
    type: "GET",
    url: "api/access/missions",
  },
  access_groups: {
    type: "GET",
    url: "api/access/groups",
  },
  access_groups_create: {
    type: "POST",
    url: "api/access/groups/create",
  },
  access_groups_update: {
    type: "POST",
    url: "api/access/groups/update",
  },
  access_groups_delete: {
    type: "POST",
    url: "api/access/groups/delete",
  },
  access_members_add: {
    type: "POST",
    url: "api/access/groups/members/add",
  },
  access_members_remove: {
    type: "POST",
    url: "api/access/groups/members/remove",
  },
  access_bindings: {
    type: "GET",
    url: "api/access/bindings",
  },
  access_bindings_add: {
    type: "POST",
    url: "api/access/bindings/add",
  },
  access_bindings_remove: {
    type: "POST",
    url: "api/access/bindings/remove",
  },
  access_effective: {
    type: "GET",
    url: "api/access/effective",
  },
  versions: {
    type: "GET",
    url: "api/configure/versions",
  },
  get_generaloptions: {
    type: "GET",
    url: "api/configure/getGeneralOptions",
  },
  update_generaloptions: {
    type: "POST",
    url: "api/configure/updateGeneralOptions",
  },
  geodatasets_recreate: {
    type: "POST",
    url: "api/geodatasets/recreate",
  },
  geodatasets_append: {
    type: "POST",
    url: "api/geodatasets/append/:name",
  },
  geodatasets_entries: {
    type: "POST",
    url: "api/geodatasets/entries",
  },
  geodatasets_get: {
    type: "GET",
    url: "api/geodatasets/get",
  },
  geodatasets_recompute_stats: {
    type: "POST",
    url: "api/geodatasets/recompute_stats/:name",
  },
  geodatasets_convert_properties: {
    type: "POST",
    url: "api/geodatasets/convert_properties/:name",
  },
  geodatasets_remove: {
    type: "DELETE",
    url: "api/geodatasets/remove/:name",
  },
  geodatasets_missions: {
    type: "POST",
    url: "api/geodatasets/missions/:name",
  },
  datasets_recreate: {
    type: "POST",
    url: "api/datasets/recreate",
  },
  datasets_missions: {
    type: "POST",
    url: "api/datasets/missions/:name",
  },
  datasets_entries: {
    type: "POST",
    url: "api/datasets/entries",
  },
  datasets_get: {
    type: "POST",
    url: "api/datasets/get",
  },
  datasets_download: {
    type: "GET",
    url: "api/datasets/download",
  },
  stac_collections: {
    type: "GET",
    url: "api/stac/collections",
  },
  stac_create_collection: {
    type: "POST",
    url: "stac/collections",
  },
  stac_delete_collection: {
    type: "DELETE",
    url: "stac/collections/:collection",
  },
  stac_collection_items: {
    type: "GET",
    url: "stac/collections/:collection/items",
  },
  stac_delete_item: {
    type: "DELETE",
    url: "stac/collections/:collection/items/:item",
  },
  stac_bulk_items: {
    type: "POST",
    url: "stac/collections/:collection/bulk_items",
  },
  stac_export_collection: {
    type: "GET",
    url: "api/stac/collections/:collection/export",
  },
  stac_update_collection: {
    type: "PUT",
    url: "stac/collections/:collection",
  },
  account_entries: {
    type: "GET",
    url: "api/accounts/entries",
  },
  account_delete_user: {
    type: "DELETE",
    url: "api/accounts/remove/:id",
  },
  account_update_user: {
    type: "POST",
    url: "api/accounts/update",
  },
  account_defaults: {
    type: "GET",
    url: "api/accounts/defaults",
  },
  account_update_defaults: {
    type: "POST",
    url: "api/accounts/updateDefaults",
  },
  account_allow_relink: {
    type: "POST",
    url: "api/accounts/allowRelink",
  },
  account_cancel_relink: {
    type: "POST",
    url: "api/accounts/cancelRelink",
  },
  account_recheck_linked: {
    type: "POST",
    url: "api/accounts/recheckLinked",
  },
  account_reset_password_link: {
    type: "POST",
    url: "api/accounts/generateResetPasswordLink",
  },
  user_signup: {
    type: "POST",
    url: "api/users/signup",
  },
  longtermtoken_get: {
    type: "GET",
    url: "api/longtermtoken/get",
  },
  longtermtoken_generate: {
    type: "POST",
    url: "api/longtermtoken/generate",
  },
  longtermtoken_clear: {
    type: "POST",
    url: "api/longtermtoken/clear",
  },
  webhooks_save: {
    type: "POST",
    url: "api/webhooks/save",
  },
  webhooks_entries: {
    type: "GET",
    url: "api/webhooks/entries",
  },
  webhooks_config: {
    type: "POST",
    url: "api/webhooks/config",
  },
  titiler_tileMatrixSets: {
    type: "GET",
    url: "titiler/tileMatrixSets",
  },
  titiler_tileMatrixSet: {
    type: "GET",
    url: "titiler/tileMatrixSets/:tileMatrixSetId",
  },
  titiler_colormapNames: {
    type: "GET",
    url: "titiler/colorMaps",
  },
  reference_mission_save_to_base: {
    type: "POST",
    url: "api/configure/reference-mission/save-to-base",
  },
};

// After a 401/403, reload if the session ended or lost admin access so the
// server shows the sign-in page instead of a stale Configure
let recheckingSession = false;
function recheckSession() {
  if (recheckingSession) return;
  recheckingSession = true;
  fetch(`${domain}api/access/me`, { credentials: "include" })
    .then((res) => res.json())
    .then((json) => {
      const me = json && json.body;
      const admin =
        me && me.authenticated && (me.capabilities || []).some((cap) => ADMIN_CAPS.has(cap));
      if (!admin) window.location.reload();
    })
    .catch(() => {})
    .finally(() => setTimeout(() => (recheckingSession = false), 5000));
}
const ADMIN_CAPS = new Set([
  "mission.layer.edit", "mission.config.edit", "mission.create", "mission.manage",
  "accounts.manage", "groups.manage", "options.manage", "webhooks.manage",
  "broadcast.send", "tokens.manage", "data.geodatasets.write", "data.datasets.write", "data.stac.write",
]);

function api(call, data, success, error) {
  if (c[call] == null) {
    console.warn("Unknown api call: " + call);
    if (typeof error === "function") error({ message: "Unknown API call." });
    return;
  }

  const options = {
    method: c[call].type,
    credentials: "include",
    headers: new Headers({ "content-type": "application/json" }),
  };

  let url = c[call].url;
  if (data?.urlReplacements != null) {
    Object.keys(data.urlReplacements).forEach((r) => {
      url = url.replace(`/:${r}`, `/${data.urlReplacements[r]}`);
    });
    delete data.urlReplacements;
  }
  if ((c[call].type === "POST" || c[call].type === "DELETE") && data?.forceParams != null) {
    url += `?${new URLSearchParams(data.forceParams)}`;
    delete data.forceParams;
  }

  if (
    c[call].type === "POST" ||
    c[call].type === "PUT" ||
    c[call].type === "PATCH"
  )
    options.body = JSON.stringify(data);
  else if (c[call].type === "GET") options.data = JSON.stringify(data);

  fetch(
    `${domain}${url}${
      c[call].type === "GET"
        ? data != null
          ? `?${new URLSearchParams(data)}`
          : ""
        : ""
    }`,
    options,
  )
    .then((res) => {
      if (res.status === 401 || res.status === 403) recheckSession();
      return res.json();
    })
    .then((json) => {
      if (json && /^Unauthorized/.test(json.message || "")) recheckSession();
      if (
        !json.hasOwnProperty("status") ||
        (json.hasOwnProperty("status") && json.status === "success")
      ) {
        if (typeof success === "function") success(json);
      } else if (typeof error === "function") {
        error(json);
      }
    })
    .catch((err) => {
      console.warn("error", err);
      if (typeof error === "function") error();
    });
}

export const calls = {
  ...c,
  api: api,
};
