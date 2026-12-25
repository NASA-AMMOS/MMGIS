const logger = require("../../../../../API/logger");
const fetch = require("node-fetch");

const filesutils = require("../../Draw/routes/filesutils.js");
const getfile = filesutils.getfile;

const webhookutils = require("../../Webhooks/routes/webhookutils.js");
const webhookEntries = webhookutils.entries;

const INJECT_REGEX = /{(.*?)}/;

// Save the webhook config to local memory
var webhooksConfig;

function getWebhooks() {
  var res = {};
  res.send = function (payload) {
    if (payload.status == "success") {
      if (payload?.body?.entries && payload.body.entries.length > 0) {
        var config = JSON.parse(payload.body.entries[0].config);
        webhooksConfig = config.webhooks;
      }
    } else {
      logger(
        "error",
        "Unable to get webhook entries",
        "TriggerWebhooks",
        null,
        "Unable to get webhook entries"
      );
    }
  };

  webhookEntries({}, res);
}

function triggerWebhooks(action, payload) {
  if (action === "getConfiguration") {
    getWebhooks();
  }

  if (!webhooksConfig) {
    return;
  }

  webhooksConfig.forEach((wh) => {
    switch (wh.action) {
      case "DrawFileChange":
        if (action === "drawFileChange") {
          drawFileUpdate(wh, payload);
        }
        break;
      case "DrawFileAdd":
        if (action === "drawFileAdd") {
          drawFileUpdate(wh, payload);
        }
        break;
      case "DrawFileDelete":
        if (action === "drawFileDelete") {
          drawFileDelete(wh, payload);
        }
        break;
      default:
        break;
    }
  });
}

function drawFileUpdate(webhook, payload) {
  var file_id = payload.id;
  var data = {
    body: {
      id: payload.id,
      quick_published: false,
      published: false,
    },
    user: payload.res.req.user,
    session: {
      user: payload.res.req.user,
    },
  };

  const response = {};
  response.send = function (res) {
    const webhookHeader = JSON.parse(webhook.header);
    const webhookBody = JSON.parse(webhook.body);

    const file = res.body?.file?.[0] || {};
    const injectableVariables = getInjectableVariables("draw", file, res);

    // Build the body
    buildBody(webhookBody, injectableVariables);

    // Build the url
    const url = buildUrl(webhook.url, injectableVariables);

    // Push to the remote webhook
    pushToRemote(url, webhook.type, webhookHeader, webhookBody);
  };

  getfile(data, response);
}

function drawFileDelete(webhook, payload) {
  const file_id = payload.id;
  const data = {
    body: {
      id: payload.id,
      quick_published: false,
      published: false,
    },
    user: payload.res.req.user,
    session: {
      user: payload.res.req.user,
    },
  };

  const response = {};
  response.send = function (res) {
    const webhookHeader = JSON.parse(webhook.header);
    const webhookBody = JSON.parse(webhook.body);

    const file = res.body?.file?.[0] || {};
    const injectableVariables = getInjectableVariables("draw", file, res);

    // Build the body
    buildBody(webhookBody, injectableVariables);

    // Build the url
    const url = buildUrl(webhook.url, injectableVariables);

    // Push to the remote webhook
    pushToRemote(url, webhook.type, webhookHeader, webhookBody);
  };

  getfile(data, response);
}

function getInjectableVariables(type, file, res) {
  const injectableVariables = {};
  switch (type) {
    case "draw":
      const injectableNames = [
        "id",
        "file_owner",
        "file_owner_group",
        "file_name",
        "file_description",
        "is_master",
        "intent",
        "public",
        "hidden",
        "template",
        "publicity_type",
        "public_editors",
        "created_on",
        "updated_on",
      ];
      injectableNames.forEach((name) => {
        injectableVariables[name] = file[name];
      });

      const geojson = res.body.geojson;

      injectableVariables.geojson = geojson;
      injectableVariables.file_id = injectableVariables.id;

      if (typeof injectableVariables.file_description === "string") {
        injectableVariables.raw_file_description =
          injectableVariables.file_description;
        const tags =
          injectableVariables.file_description.match(/~#([^\s])+/g) || [];
        const uniqueTags = [...tags];
        // remove '#'s
        injectableVariables.tags = uniqueTags.map((t) => t.substring(2)) || [];

        const folders =
          injectableVariables.file_description.match(/~@([^\s])+/g) || [];
        const uniqueFolders = [...folders];
        // remove '@'s
        injectableVariables.folders =
          uniqueFolders.map((t) => t.substring(2)) || [];

        const efolders =
          injectableVariables.file_description.match(/~\^([^\s])+/g) || [];
        const uniqueEFolders = [...efolders];
        // remove '^'s
        injectableVariables.efolders =
          uniqueEFolders.map((t) => t.substring(2)) || [];

        injectableVariables.file_description =
          injectableVariables.file_description
            .replaceAll(/~#\w+/g, "")
            .replaceAll(/~@\w+/g, "")
            .replaceAll(/~\^\w+/g, "")
            .trimStart()
            .trimEnd();
      }
      break;
    default:
      break;
  }
  return injectableVariables;
}

function buildBody(webhookBody, injectableVariables) {
  // Fill in the body
  for (var i in webhookBody) {
    var match = INJECT_REGEX.exec(webhookBody[i]);
    // Match for curly braces. If the value contains no curly braces, assume the value is hardcoded so leave the value as is
    if (match) {
      var variable = match[1];
      if (!injectableVariables.hasOwnProperty(variable)) {
        logger(
          "error",
          "The variable '" + variable + "' is not an injectable variable",
          "Webhooks",
          null,
          "The variable '" + variable + "' is not an injectable variable"
        );
      }
      webhookBody[i] = injectableVariables[variable];
    }
  }
}

const dns = require("dns");
const net = require("net");

function isBlockedIp(ip) {
  if (!ip || typeof ip !== "string") return true;
  const cleaned = ip.toLowerCase().replace(/^::ffff:/, "");
  if (net.isIPv4(cleaned)) {
    const parts = cleaned.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(cleaned)) {
    if (cleaned === "::" || cleaned === "::1") return true;
    if (cleaned.startsWith("fc") || cleaned.startsWith("fd")) return true;
    if (/^fe[89ab]/.test(cleaned)) return true;
    return false;
  }
  return true;
}

async function isSafeWebhookUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = (parsed.hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost")) return false;
  if (net.isIP(host)) return !isBlockedIp(host);
  try {
    const addrs = await dns.promises.lookup(host, { all: true });
    if (!addrs || addrs.length === 0) return false;
    return addrs.every((a) => !isBlockedIp(a.address));
  } catch {
    return false;
  }
}

function buildUrl(url, injectableVariables) {
  // Single-pass replacement + URI-encoding prevents infinite loops (e.g. file named "{file_name}")
  // and URL path/authority injection from user-controlled fields.
  return String(url).replace(/\{([^}]*)\}/g, (full, variable) => {
    if (!Object.prototype.hasOwnProperty.call(injectableVariables, variable)) {
      logger(
        "error",
        "The variable '" + variable + "' is not an injectable variable",
        "Webhooks",
        null,
        "The variable '" + variable + "' is not an injectable variable"
      );
      return encodeURIComponent(String(injectableVariables[variable]));
    }

    var newVariable = injectableVariables[variable];
    if (typeof newVariable === "object" && newVariable !== null) {
      newVariable = JSON.stringify(newVariable);
    }

    return encodeURIComponent(String(newVariable));
  });
}

async function pushToRemote(url, type, header, body) {
  if (!(await isSafeWebhookUrl(url))) {
    logger(
      "warn",
      "Blocked webhook request to disallowed/internal URL: " + url,
      "Webhooks",
      null,
      "Disallowed webhook URL"
    );
    return;
  }
  fetch(url, {
    method: type,
    headers: header,
    body: JSON.stringify(body),
    redirect: "manual",
  })
    .then((res) => {
      if (!res.ok) {
        return res.text().then((text) => {
          throw new Error(text);
        });
      } else {
        return res.json();
      }
    })
    .then((json) => {
      if (json.status == "success") {
        logger("info", "Successful webhook call to " + url, "TriggerWebhooks");
      }
    })
    .catch(function (err) {
      logger(
        "error",
        "Failed webhook call to " + url,
        "TriggerWebhooks",
        null,
        err
      );
      return null;
    });
}

module.exports = triggerWebhooks;
