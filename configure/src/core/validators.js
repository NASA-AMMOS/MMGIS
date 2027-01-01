// Validation functions that mirror backend validation rules

// The layer types these functions know how to check field-by-field. Any other
// type is legitimate as long as a layer-type plugin provides it — what such a
// type requires is its own manifest's business — so those layers are checked
// for a name and nothing else.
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

// Which set of per-type checks a layer is held to. `null` means the type is
// provided by nothing — genuinely unknown — and `""` means a plugin type with
// no built-in checks of its own.
const checkedTypeOf = (type, layerTypeConfiguration) => {
  if (CHECKED_LAYER_TYPES.includes(type)) return type;
  return layerTypeConfiguration?.[type] == null ? null : "";
};

// A custom projection the map cannot build leaves the mission stuck on its
// loading screen, so catch unusable values before they are saved.
export const validateProjection = (projection) => {
  const errors = [];
  if (!projection || projection.custom !== true) return errors;

  const proj = typeof projection.proj === "string" ? projection.proj.trim() : "";
  if (proj === "") {
    errors.push({
      field: "projection.proj",
      message: "Proj4 String is required when Custom Projection is enabled",
    });
  } else if (proj.startsWith("+") && !/(^|\s)\+proj=\S+/.test(proj)) {
    errors.push({
      field: "projection.proj",
      message: "Proj4 String must include a +proj= parameter",
    });
  }

  const isNumber = (v) => v != null && v !== "" && Number.isFinite(Number(v));
  const numeric = [
    ["projection.bounds.0", projection.bounds?.[0], "Bounds Min X"],
    ["projection.bounds.1", projection.bounds?.[1], "Bounds Min Y"],
    ["projection.bounds.2", projection.bounds?.[2], "Bounds Max X"],
    ["projection.bounds.3", projection.bounds?.[3], "Bounds Max Y"],
    ["projection.origin.0", projection.origin?.[0], "Origin X"],
    ["projection.origin.1", projection.origin?.[1], "Origin Y"],
    ["projection.resunitsperpixel", projection.resunitsperpixel, "Units per pixel"],
  ];
  numeric.forEach(([field, value, label]) => {
    if (!isNumber(value)) {
      errors.push({
        field,
        message: `${label} must be a number when Custom Projection is enabled`,
      });
    }
  });

  return errors;
};

export const validateConfiguration = (configuration) => {
  const errors = [];
  
  if (!configuration) {
    errors.push({ field: null, message: "Configuration is missing" });
    return errors;
  }
  
  // Check top-level required fields
  if (!configuration.msv) {
    errors.push({ field: "msv", message: "Mission-Site-View (msv) is required" });
  } else {
    // Check msv.view array
    if (!configuration.msv.view || !Array.isArray(configuration.msv.view)) {
      errors.push({ field: "msv.view", message: "Initial view is required" });
    } else {
      if (configuration.msv.view[0] == null || configuration.msv.view[0] === "") {
        errors.push({ field: "msv.view.0", message: "Initial Latitude is required" });
      }
      if (configuration.msv.view[1] == null || configuration.msv.view[1] === "") {
        errors.push({ field: "msv.view.1", message: "Initial Longitude is required" });
      }
      if (configuration.msv.view[2] == null || configuration.msv.view[2] === "") {
        errors.push({ field: "msv.view.2", message: "Initial Zoom Level is required" });
      }
    }
  }
  
  errors.push(...validateProjection(configuration.projection));

  if (!configuration.layers) {
    errors.push({ field: "layers", message: "Layers array is required" });
  }
  
  if (!configuration.tools) {
    errors.push({ field: "tools", message: "Tools object is required" });
  }
  
  return errors;
};

export const validateLayer = (layer, layerTypeConfiguration) => {
  const errors = [];
  
  if (!layer) {
    errors.push({ field: null, message: "Layer is missing" });
    return errors;
  }
  
  // Check layer name
  if (layer.name == null || layer.name === "" || layer.name === "undefined") {
    errors.push({ field: "name", message: "Layer name is required" });
  }
  
  const checkedType = checkedTypeOf(layer.type, layerTypeConfiguration);
  if (checkedType === null && layer.type) {
    errors.push({ field: "type", message: `Unknown layer type: ${layer.type}` });
    return errors;
  }
  
  // Check by layer type
  switch (checkedType) {
    case "tile":
    case "image":
      if (!layer.url || layer.url === "" || layer.url === "undefined") {
        errors.push({ field: "url", message: "URL is required" });
      }
      if (layer.minZoom == null || isNaN(layer.minZoom)) {
        errors.push({ field: "minZoom", message: "Minimum Zoom is required" });
      } else if (layer.minZoom < 0) {
        errors.push({ field: "minZoom", message: "Minimum Zoom must be >= 0" });
      }
      if (layer.maxNativeZoom == null || isNaN(layer.maxNativeZoom)) {
        errors.push({ field: "maxNativeZoom", message: "Maximum Native Zoom is required" });
      }
      if (layer.maxZoom == null || isNaN(layer.maxZoom)) {
        errors.push({ field: "maxZoom", message: "Maximum Zoom is required" });
      }
      if (!isNaN(layer.minZoom) && !isNaN(layer.maxNativeZoom) && layer.minZoom > layer.maxNativeZoom) {
        errors.push({ field: "minZoom", message: "Minimum Zoom cannot be greater than Maximum Native Zoom" });
      }
      break;
      
    case "vectortile":
      if (!layer.url || layer.url === "" || layer.url === "undefined") {
        errors.push({ field: "url", message: "URL is required" });
      }
      if (layer.minZoom == null || isNaN(layer.minZoom)) {
        errors.push({ field: "minZoom", message: "Minimum Zoom is required" });
      }
      if (layer.maxNativeZoom == null || isNaN(layer.maxNativeZoom)) {
        errors.push({ field: "maxNativeZoom", message: "Maximum Native Zoom is required" });
      }
      if (layer.maxZoom == null || isNaN(layer.maxZoom)) {
        errors.push({ field: "maxZoom", message: "Maximum Zoom is required" });
      }
      break;
      
    case "data":
      if (!layer.demtileurl || layer.demtileurl === "" || layer.demtileurl === "undefined") {
        errors.push({ field: "demtileurl", message: "DEM Tile URL is required" });
      }
      if (layer.minZoom == null || isNaN(layer.minZoom)) {
        errors.push({ field: "minZoom", message: "Minimum Zoom is required" });
      }
      if (layer.maxNativeZoom == null || isNaN(layer.maxNativeZoom)) {
        errors.push({ field: "maxNativeZoom", message: "Maximum Native Zoom is required" });
      }
      if (layer.maxZoom == null || isNaN(layer.maxZoom)) {
        errors.push({ field: "maxZoom", message: "Maximum Zoom is required" });
      }
      break;
      
    case "query":
      if (!layer.query?.endpoint || layer.query.endpoint === "" || layer.query.endpoint === "undefined") {
        errors.push({ field: "query.endpoint", message: "Query Endpoint is required" });
      }
      break;
      
    case "vector":
    case "velocity":
      if (layer.controlled !== true) {
        if (!layer.url || layer.url === "" || layer.url === "undefined") {
          errors.push({ field: "url", message: "URL is required (unless layer is controlled)" });
        }
      }
      break;
      
    case "model":
      if (!layer.url || layer.url === "" || layer.url === "undefined") {
        errors.push({ field: "url", message: "URL is required" });
      }
      if (layer.position?.longitude == null || isNaN(layer.position?.longitude)) {
        errors.push({ field: "position.longitude", message: "Longitude is required" });
      }
      if (layer.position?.latitude == null || isNaN(layer.position?.latitude)) {
        errors.push({ field: "position.latitude", message: "Latitude is required" });
      }
      if (layer.position?.elevation == null || isNaN(layer.position?.elevation)) {
        errors.push({ field: "position.elevation", message: "Elevation is required" });
      }
      if (layer.rotation?.x == null || isNaN(layer.rotation?.x)) {
        errors.push({ field: "rotation.x", message: "Rotation X is required" });
      }
      if (layer.rotation?.y == null || isNaN(layer.rotation?.y)) {
        errors.push({ field: "rotation.y", message: "Rotation Y is required" });
      }
      if (layer.rotation?.z == null || isNaN(layer.rotation?.z)) {
        errors.push({ field: "rotation.z", message: "Rotation Z is required" });
      }
      if (layer.scale == null || isNaN(layer.scale)) {
        errors.push({ field: "scale", message: "Scale is required" });
      }
      break;
      
    case "video":
      if (!layer.url || layer.url === "" || layer.url === "undefined") {
        errors.push({ field: "url", message: "URL is required" });
      }
      if (!layer.boundingBox || !Array.isArray(layer.boundingBox) || layer.boundingBox.length !== 4) {
        errors.push({ field: "boundingBox", message: "Bounding Box is required (minx,miny,maxx,maxy)" });
      } else {
        // Validate bounding box coordinates are numbers
        if (isNaN(parseFloat(layer.boundingBox[0]))) {
          errors.push({ field: "boundingBox", message: "Bounding Box minx must be a number" });
        }
        if (isNaN(parseFloat(layer.boundingBox[1]))) {
          errors.push({ field: "boundingBox", message: "Bounding Box miny must be a number" });
        }
        if (isNaN(parseFloat(layer.boundingBox[2]))) {
          errors.push({ field: "boundingBox", message: "Bounding Box maxx must be a number" });
        }
        if (isNaN(parseFloat(layer.boundingBox[3]))) {
          errors.push({ field: "boundingBox", message: "Bounding Box maxy must be a number" });
        }
      }
      break;

    case "header":
      // No additional required fields for header
      break;

    default:
      // A plugin-provided type: its own manifest is what validates it.
      break;
  }
  
  return errors;
};

// Check if a field should be required based on conditional logic
export const isFieldRequired = (component, layer, configuration) => {
  if (!component.required) return false;
  
  // Check conditional requirements
  if (component.conditionalRequired) {
    const condition = component.conditionalRequired;
    const fieldValue = layer?.[condition.field];
    
    // If the condition field equals the condition value, field is NOT required
    if (fieldValue === condition.value) {
      return false;
    }
  }
  
  return true;
};

// Get all validation errors for current configuration
export const getAllValidationErrors = (configuration, layerTypeConfiguration) => {
  const errors = [];
  
  // Validate top-level configuration
  const configErrors = validateConfiguration(configuration);
  errors.push(...configErrors);
  
  // Validate each layer
  if (configuration?.layers && Array.isArray(configuration.layers)) {
    const traverseLayers = (layers, path = []) => {
      layers.forEach((layer, index) => {
        const layerPath = [...path, index];
        const layerErrors = validateLayer(layer, layerTypeConfiguration);
        
        // Add layer path to errors
        layerErrors.forEach(error => {
          errors.push({
            ...error,
            layerPath,
            layerName: layer.name || `Layer ${layerPath.join('.')}`
          });
        });
        
        // Traverse sublayers
        if (layer.sublayers && Array.isArray(layer.sublayers)) {
          traverseLayers(layer.sublayers, layerPath);
        }
      });
    };
    
    traverseLayers(configuration.layers);
  }
  
  return errors;
};