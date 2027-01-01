const fs = require("fs");
const path = require("path");

const Utils = require("../../../../API/utils.js");

// The layer types this file knows how to check field-by-field. Any other type
// is legitimate as long as a layer-type plugin provides it: what a plugin type
// requires is its own manifest's business (a `source`-backed type may have no
// url at all), so those layers are only checked structurally.
const CHECKED_LAYER_TYPES = [
  "header",
  "tile",
  "vectortile",
  "3dtiles",
  "data",
  "query",
  "vector",
  "velocity",
  "model",
  "image",
  "video",
];

const LAYER_TYPE_REGISTRY_PATH = path.join(
  __dirname,
  "../../../../configure/public/layerTypeConfigs.json"
);

let _registry = { mtimeMs: null, types: null };

// The generated layer-type registry, or null when it has not been generated
// yet (`npm run plugins -- activate` writes it). Cached against its mtime so a
// newly activated plugin is picked up without a restart.
const layerTypeRegistry = () => {
  let mtimeMs;
  try {
    mtimeMs = fs.statSync(LAYER_TYPE_REGISTRY_PATH).mtimeMs;
  } catch (err) {
    return null;
  }
  if (_registry.mtimeMs === mtimeMs) return _registry.types;
  try {
    _registry = {
      mtimeMs,
      types: JSON.parse(fs.readFileSync(LAYER_TYPE_REGISTRY_PATH, "utf8")),
    };
  } catch (err) {
    return null;
  }
  return _registry.types;
};

// Which set of per-type checks a layer should be held to:
//   a built-in type      -> its own
//   another plugin type  -> none (structural checks only)
//   an unregistered type -> null, i.e. unknown
const checkedTypeOf = (type, registry = layerTypeRegistry()) => {
  if (CHECKED_LAYER_TYPES.includes(type)) return type;
  return registry?.[type] == null ? null : "";
};

// Defaults, unlike checks, do follow the manifest's one-level `extends`: a type
// extending `vector` is drawn by vector's renderer and needs the same fields.
const defaultsTypeOf = (type, registry = layerTypeRegistry()) => {
  if (CHECKED_LAYER_TYPES.includes(type)) return type;
  const parent = registry?.[type]?.manifest?.extends;
  return CHECKED_LAYER_TYPES.includes(parent) ? parent : type;
};

const validate = (config) => {
  let errs = [];

  if (config) {
    errs = errs.concat(validateStructure(config));

    if (Array.isArray(config.layers)) {
      errs = errs.concat(validateLayers(config));
    }
  } else errs.push(err(`Configuration object is missing.`));

  if (errs.length === 0) return { valid: true };
  else
    return {
      valid: false,
      errors: errs,
    };
};

const validateStructure = (config) => {
  const errs = [];
  if (config == null) errs.push(err(`Configuration is missing.`));
  if (config.msv == null)
    errs.push(
      err(`Configuration is missing the 'msv' (mission-site-view) object.`, [
        "msv",
      ])
    );
  else if (!Array.isArray(config.msv.view))
    errs.push(err("Initial view is required.", ["msv.view"]));
  else {
    // Mirror Configure's required fields without rejecting zero or numeric strings.
    const view = config.msv.view;
    ["latitude", "longitude", "zoom level"].forEach((field, index) => {
      if (view[index] == null || view[index] === "")
        errs.push(err(`Initial ${field} is required.`, [`msv.view.${index}`]));
    });
  }

  if (config.layers == null)
    errs.push(err(`Configuration is missing the 'layers' object.`, ["layers"]));
  else if (!Array.isArray(config.layers))
    errs.push(err(`Configuration 'layers' must be an array.`, ["layers"]));
  if (config.tools == null)
    errs.push(err(`Configuration is missing the 'tools' object.`, ["tools"]));

  return errs;
};

const validateLayers = (config) => {
  let errs = [];

  let existingUUIDs = [];
  Utils.traverseLayers(config.layers, (layer) => {
    if (!layer || typeof layer !== "object" || Array.isArray(layer)) {
      errs.push(err(`Each layer entry must be an object.`, ["layers"]));
      return;
    }

    // Check layer name
    const validNameErrs = isValidLayerName(layer.name);
    if (validNameErrs.length > 0) {
      errs = errs.concat(validNameErrs);
      return;
    }

    fillInMissingFieldsWithDefaults(layer);

    const checkedType = checkedTypeOf(layer.type);
    if (checkedType === null) {
      errs = errs.concat(
        err(`Unknown layer type: '${layer.type}'`, ["layers[layer].type"])
      );
      return;
    }

    switch (checkedType) {
      case "header":
        break;
      case "tile":
        // Check url
        errs = errs.concat(isValidUrl(layer));
        // Check zooms
        errs = errs.concat(isValidZooms(layer));
        break;
      case "vectortile":
        // Check url
        errs = errs.concat(isValidUrl(layer));
        // Check zooms
        errs = errs.concat(isValidZooms(layer));
        break;
      case "3dtiles":
        // Check url
        errs = errs.concat(isValidUrl(layer));
        break;
      case "data":
        // Check url
        errs = errs.concat(isValidDemUrl(layer));
        // Check zooms
        errs = errs.concat(isValidZooms(layer));
        break;
      case "query":
        // Check url
        errs = errs.concat(isValidEndpoint(layer));
        break;
      case "vector":
        // Check url
        if (layer.controlled !== true) errs = errs.concat(isValidUrl(layer));
        break;
      case "velocity":
        // Check url
        if (layer.controlled !== true) errs = errs.concat(isValidUrl(layer));
        break;
      case "model":
        // Check url
        errs = errs.concat(isValidUrl(layer));
        // Check model params (pos, rot, scale)
        errs = errs.concat(isValidModelParams(layer));
        break;
      case "image":
        // Check url
        errs = errs.concat(isValidUrl(layer));
        // Check zooms
        errs = errs.concat(isValidZooms(layer));
        break;
      case "video":
        // Check url
        errs = errs.concat(isValidUrl(layer));
        // Check bounding box
        errs = errs.concat(isValidBoundingBox(layer));
        break;
      default:
        // A plugin-provided type with no built-in ancestor: its own manifest
        // and modules are what validate it, not this file.
        break;
    }

    if (layer.uuid != null) {
      if (existingUUIDs.includes(layer.uuid)) {
        errs = errs.concat([
          err(
            `Found a layer with duplicate uuid: ${layer.name} - ${layer.uuid}`
          ),
        ]);
      } else existingUUIDs.push(layer.uuid);
    }
  });

  return errs;
};

const isValidLayerName = (name) => {
  const errs = [];
  if (name == null)
    errs.push(err("Found a layer with name: null.", ["layers[layer].name"]));
  if (name === "")
    errs.push(err("Found a layer with name: ''", ["layers[layer].name"]));
  if (name === "undefined")
    errs.push(
      err("Found a layer with name: undefined", ["layers[layer].name"])
    );

  return errs;
};

const isValidUrl = (layer) => {
  const errs = [];
  if (layer.url == null)
    errs.push(
      err(`Layer '${layer.name}' has URL: null.`, ["layers[layer].url"])
    );
  if (layer.url === "")
    errs.push(err(`Layer '${layer.name}' has URL: ''`, ["layers[layer].url"]));
  if (layer.url === "undefined")
    errs.push(
      err(`Layer '${layer.name}' has URL: undefined`, ["layers[layer].url"])
    );
  return errs;
};
const isValidDemUrl = (layer) => {
  const errs = [];
  if (layer.demtileurl == null)
    errs.push(
      err(`Layer '${layer.name}' has DEM tile URL: null.`, [
        "layers[layer].demtileurl",
      ])
    );
  if (layer.demtileurl === "")
    errs.push(
      err(`Layer '${layer.name}' has DEM tile URL: ''`, [
        "layers[layer].demtileurl",
      ])
    );
  if (layer.demtileurl === "undefined")
    errs.push(
      err(`Layer '${layer.name}' has DEM tile URL: undefined`, [
        "layers[layer].demtileurl",
      ])
    );
  return errs;
};

const isValidEndpoint = (layer) => {
  const errs = [];
  if (layer.query?.endpoint == null)
    errs.push(
      err(`Layer '${layer.name}' has Endpoint: null.`, [
        "layers[layer].query.endpoint",
      ])
    );
  if (layer.query?.endpoint === "")
    errs.push(
      err(`Layer '${layer.name}' has Endpoint: ''`, [
        "layers[layer].query.endpoint",
      ])
    );
  if (layer.query?.endpoint === "undefined")
    errs.push(
      err(`Layer '${layer.name}' has Endpoint: undefined`, [
        "layers[layer].query.endpoint",
      ])
    );
  return errs;
};

const isValidZooms = (layer) => {
  const errs = [];

  if (isNaN(layer.minZoom))
    errs.push(
      err(`Layer '${layer.name}' has Minimum Zoom: undefined`, [
        "layers[layer].minZoom",
      ])
    );
  else if (layer.minZoom < 0)
    errs.push(
      err(`Layer '${layer.name}' has Minimum Zoom: < 0`, [
        "layers[layer].minZoom",
      ])
    );
  if (isNaN(layer.maxNativeZoom))
    errs.push(
      err(`Layer '${layer.name}' has Maximum Native Zoom: undefined`, [
        "layers[layer].maxNativeZoom",
      ])
    );
  if (isNaN(layer.maxZoom))
    errs.push(
      err(`Layer '${layer.name}' has Maximum Zoom: undefined`, [
        "layers[layer].maxZoom",
      ])
    );
  if (
    !isNaN(layer.minZoom) &&
    !isNaN(layer.maxNativeZoom) &&
    !isNaN(layer.maxZoom) &&
    layer.minZoom > layer.maxNativeZoom
  )
    errs.push(
      err(`Layer '${layer.name}' has Minimum Zoom > Maximum Native Zoom`, [
        "layers[layer].minZoom",
        "layers[layer].maxNativeZoom",
      ])
    );

  return errs;
};

const isValidModelParams = (layer) => {
  const errs = [];

  if (
    isNaN(layer.position?.longitude) ||
    isNaN(layer.position?.latitude) ||
    isNaN(layer.position?.elevation)
  )
    errs.push(
      err(
        `Layer '${layer.name}' has invalid Longitude, Latitude or Elevation. Defaulting to 0.`,
        [
          "layers[layer].position.longitude",
          "layers[layer].position.latitude",
          "layers[layer].position.elevation",
        ],
        true
      )
    );
  if (
    isNaN(layer.rotation?.x) ||
    isNaN(layer.rotation?.y) ||
    isNaN(layer.rotation?.z)
  )
    errs.push(
      err(
        `Layer '${layer.name}' has invalid Rotation X, Y or Z. Defaulting to 0.`,
        [
          "layers[layer].rotation.x",
          "layers[layer].rotation.y",
          "layers[layer].rotation.z",
        ],
        true
      )
    );
  if (isNaN(layer.scale))
    errs.push(
      err(
        `Layer '${layer.name}' has invalid Scale. Defaulting to 0.`,
        ["layers[layer].scale"],
        true
      )
    );

  return errs;
};

const isValidBoundingBox = (layer) => {
  const errs = [];

  if (!layer.boundingBox) {
    errs.push(
      err(`Layer '${layer.name}' is missing Bounding Box.`, [
        "layers[layer].boundingBox",
      ])
    );
  } else if (!Array.isArray(layer.boundingBox)) {
    errs.push(
      err(`Layer '${layer.name}' has invalid Bounding Box format.`, [
        "layers[layer].boundingBox",
      ])
    );
  } else if (layer.boundingBox.length !== 4) {
    errs.push(
      err(`Layer '${layer.name}' has invalid Bounding Box length. Expected 4 values (minx,miny,maxx,maxy).`, [
        "layers[layer].boundingBox",
      ])
    );
  } else {
    // Validate each coordinate
    if (isNaN(parseFloat(layer.boundingBox[0]))) {
      errs.push(
        err(`Layer '${layer.name}' has invalid Bounding Box minx value.`, [
          "layers[layer].boundingBox",
        ])
      );
    }
    if (isNaN(parseFloat(layer.boundingBox[1]))) {
      errs.push(
        err(`Layer '${layer.name}' has invalid Bounding Box miny value.`, [
          "layers[layer].boundingBox",
        ])
      );
    }
    if (isNaN(parseFloat(layer.boundingBox[2]))) {
      errs.push(
        err(`Layer '${layer.name}' has invalid Bounding Box maxx value.`, [
          "layers[layer].boundingBox",
        ])
      );
    }
    if (isNaN(parseFloat(layer.boundingBox[3]))) {
      errs.push(
        err(`Layer '${layer.name}' has invalid Bounding Box maxy value.`, [
          "layers[layer].boundingBox",
        ])
      );
    }
  }

  return errs;
};

const hasNonHeaderWithSublayers = (config) => {
  const errs = [];
  Utils.traverseLayers(config.layers, (layer) => {
    if (layer.type !== "header" && layer.sublayers != null)
      errs.push(
        err(`Non-header layer '${layer.name}' has sublayers.`, [
          "layers[non-header-layer].!sublayer",
        ])
      );
  });
  return errs;
};

const fillInMissingFieldsWithDefaults = (layer) => {
  const type = defaultsTypeOf(layer.type);
  if (type != "header") {
    layer.initialOpacity =
      layer.initialOpacity == null ? 1 : layer.initialOpacity;
    layer.visibility = layer.visibility == null ? true : layer.visibility;
  }
  switch (type) {
    case "header":
      // Without it, layers can't be added under the header later (#442)
      layer.sublayers = layer.sublayers == null ? [] : layer.sublayers;
      break;
    case "tile":
      layer.tileformat = layer.tileformat == null ? "tms" : layer.tileformat;
      break;
    case "vectortile":
      layer.style = layer.style || {};
      layer.style.className = layer.name.replace(/ /g, "").toLowerCase();
      break;
    case "3dtiles":
      break;
    case "data":
      layer.style = layer.style || {};
      layer.style.className = layer.name.replace(/ /g, "").toLowerCase();

      layer.tileformat = layer.tileformat == null ? "tms" : layer.tileformat;
      break;
    case "query":
      layer.style = layer.style || {};
      layer.style.className = layer.name.replace(/ /g, "").toLowerCase();
      break;
    case "vector":
      layer.style = layer.style || {};
      layer.style.className = layer.name.replace(/ /g, "").toLowerCase();
      break;
    case "image":
      layer.style = layer.style || {};
      layer.style.className = layer.name.replace(/ /g, "").toLowerCase();
      break;
    case "model":
      break;
    case "video":
      layer.style = layer.style || {};
      layer.style.className = layer.name.replace(/ /g, "").toLowerCase();
      break;
    default:
  }
};

const err = (reason, invalidFields, onlyAWarning) => {
  return {
    type: onlyAWarning ? "warning" : "error",
    reason: reason,
    invalidFields: invalidFields || [],
  };
};
module.exports = validate;
// Which checks a type is held to is the part worth testing without a generated
// registry on disk, so both resolvers take one.
module.exports.checkedTypeOf = checkedTypeOf;
module.exports.defaultsTypeOf = defaultsTypeOf;

// Match the map's defaults when reusing a saved view for a layer edit or rollback.
// Direct configuration submissions must still supply all three coordinates.
module.exports.normalizeStoredView = function (config) {
  if (!Array.isArray(config?.msv?.view)) return config;
  const view = config.msv.view.slice();
  for (let i = 0; i < 3; i++) {
    if (view[i] == null || view[i] === "") view[i] = 0;
  }
  return { ...config, msv: { ...config.msv, view } };
};
