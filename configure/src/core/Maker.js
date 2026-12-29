import React, { useState, useEffect } from "react";
import { useSelector, useDispatch } from "react-redux";
import { makeStyles } from "@mui/styles";

import "leaflet/dist/leaflet.css";

import clsx from "clsx";

import Box from "@mui/material/Box";
import Grid from "@mui/material/Grid";
import Tabs from "@mui/material/Tabs";
import Tab from "@mui/material/Tab";

import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import FormGroup from "@mui/material/FormGroup";
import FormControlLabel from "@mui/material/FormControlLabel";
import Checkbox from "@mui/material/Checkbox";
import Switch from "@mui/material/Switch";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import FormControl from "@mui/material/FormControl";
import Select from "@mui/material/Select";
import IconButton from "@mui/material/IconButton";
import Slider from "@mui/material/Slider";
import FormHelperText from "@mui/material/FormHelperText";

import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import PrecisionManufacturingIcon from "@mui/icons-material/PrecisionManufacturing";

import { setConfiguration, setSnackBarText } from "./ConfigureStore";
import { resolveOptions } from "./optionProviders";
import {
  getIn,
  setIn,
  traverseLayers,
  getToolFromConfiguration,
  updateToolInConfiguration,
  getComponentFromConfiguration,
  updateComponentInConfiguration,
  getLayerByUUID,
  isUrlAbsolute,
} from "./utils";
import { isFieldRequired } from "./validators";

import Map from "../components/Map/Map";
import VideoPreview from "../components/VideoPreview/VideoPreview";
import ColorButton from "../components/ColorButton/ColorButton";
import ThemePreview from "../components/ThemePreview/ThemePreview";
import InteractionEditor from "../components/Tabs/Layers/Interactions/InteractionEditor";
import ObjectArraySidebarEditor, {
  ObjectArrayAccordionEditor,
} from "./ObjectArraySidebarEditor";
import MDEditor from "@uiw/react-md-editor";
import CodeMirror from "@uiw/react-codemirror";
import { json } from "@codemirror/lang-json";
import { Button } from "@mui/material";

import { data as colormapData } from "../external/js-colormaps.js";

import { calls } from "./calls";
import { parseTileMatrixSetCRS } from "./crsUtils";
import { safeHTML } from "./Sanitize";
import Autocomplete from "@mui/material/Autocomplete";
import Chip from "@mui/material/Chip";

const useStyles = makeStyles((theme) => ({
  Maker: {
    width: "100%",
  },
  tabs: {
    background: theme.palette.secondary.main,
    "& button": {
      color: theme.palette.swatches.grey[700],
    },
    "& button.Mui-selected": {
      color: theme.palette.swatches.grey[1000],
      background: theme.palette.swatches.grey[200],
    },
    "& .MuiTabs-indicator": {
      backgroundColor: theme.palette.swatches.p[0],
      height: "3px",
    },
    "& .MuiTabScrollButton-root": {
      color: theme.palette.swatches.grey[1000],
    },
    // A disabled scroll button (e.g. the left one at the start) keeps its 40px
    // width at opacity 0 by default, leaving an empty gap before the first tab.
    "& .MuiTabScrollButton-root.Mui-disabled": {
      width: 0,
      overflow: "hidden",
    },
  },
  contentTabs: {
    height: "calc(100% - 48px)",
    overflowY: "auto",
    "& .rowTitle:first-child": {
      marginTop: "20px !important",
    },
  },
  shadowed: {
    boxShadow: `inset 10px 0px 10px -5px rgba(0,0,0,0.3)`,
  },
  row: {
    margin: "20px 60px",
  },
  rowBasic: {
    margin: "20px 20px",
  },
  rowTitle: {
    borderBottom: `1px solid ${theme.palette.swatches.grey[800]}`,
    margin: "40px 60px 0px 60px",
    paddingBottom: "5px",
    fontSize: "20px",
    letterSpacing: "1px",
    fontWeight: "bold",
  },
  rowDescription: {
    fontSize: "14px",
    fontStyle: "italic",
    width: "calc(100% - 120px)",
    color: theme.palette.swatches.grey[400],
    margin: "5px 20px 0px 20px",
  },
  rowSubTitle: {
    borderBottom: `1px solid ${theme.palette.swatches.grey[850]}`,
    margin: "40px 60px 0px 60px",
    paddingBottom: "5px",
    fontSize: "12px",
    letterSpacing: "1px",
    color: theme.palette.swatches.p[12],
    fontWeight: "bold",
    textTransform: "uppercase",
  },
  rowTitle2: {
    lineHeight: "48px",
    paddingLeft: "10px",
    color: theme.palette.swatches.p[11],
    letterSpacing: "1px",
  },
  rowTitle3: {
    paddingLeft: "24px",
    color: theme.palette.swatches.grey[200],
    marginBottom: "16px",
    fontStyle: "italic",
    fontSize: "14px",
  },
  rowTitleBasic: {
    margin: "40px 20px 0px 20px",
  },
  subtitle2: {
    fontSize: "13px !important",
    width: "100%",
    marginTop: "2px !important",
    marginBottom: "8px !important",
    color: theme.palette.swatches.grey[400],
    whiteSpace: "pre-wrap",
    lineHeight: 1.33,
    letterSpacing: "0.00938em",
  },
  subtitle3: {
    fontSize: "13px !important",
    width: "100%",
    marginTop: "2px !important",
    marginBottom: "8px !important",
    color: theme.palette.swatches.grey[400],
    whiteSpace: "pre-wrap",
    lineHeight: 1.33,
    letterSpacing: "0.00938em",
    textAlign: "center",
  },
  text: {
    width: "100%",
  },
  textareaInput: {
    fontFamily: "monospace",
    fontSize: "13px",
    lineHeight: 1.4,
  },
  textArrayHexes: {
    display: "flex",
  },
  textArrayHex: {
    width: "20px",
    height: "20px",
    margin: "4px",
    borderRadius: "4px",
  },
  colorDropdownArrayHex: {
    width: "20px",
    height: "20px",
    margin: "0px",
    borderRadius: "4px",
  },
  colorRampOption: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    gap: "12px",
  },
  colorRampBar: {
    height: "14px",
    // Fixed, so every ramp is drawn at the same width and they read as a
    // column rather than each one sized by the length of its name.
    width: "120px",
    flexShrink: 0,
    borderRadius: "2px",
  },
  dropdown: {
    width: "100%",
  },
  checkbox: {
    paddingTop: "4px",
  },
  switch: {
    paddingTop: "4px",
    marginRight: "8px",
    "& .MuiSwitch-switchBase": {
      color: theme.palette.swatches.grey[700],
    },
    "& .MuiSwitch-switchBase.Mui-checked": {
      color: theme.palette.accent.main,
    },
    "& .MuiSwitch-track": {
      backgroundColor: `${theme.palette.swatches.grey[700]} !important`,
    },
  },
  keyvalue: {
    display: "flex",
    justifyContent: "space-between",
    "& > div:first-child": { width: "25%", marginRight: "8px" },
    "& > div:last-child": { flex: 1 },
  },
  subheading: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    width: "100%",
    margin: "4px 0px 2px 0px",
    fontSize: "11px",
    textTransform: "uppercase",
    letterSpacing: "0.5px",
    color: theme.palette.swatches.grey[300],
    // The line runs on past the words to the end of the row, so the fields
    // beneath read as belonging to it.
    "&:after": {
      content: "''",
      flex: 1,
      height: "1px",
      background: theme.palette.swatches.grey[700],
    },
  },
  objectArrayBox: {
    display: "flex",
    margin: "0px 10px 10px 10px",
    background: theme.palette.swatches.grey[1000],
    padding: "10px 44px 10px 28px",
    boxShadow: "0px 2px 2px 0px rgba(0, 0, 0, 0.1)",
    position: "relative",
  },
  // Items look alike, so each is numbered to show where one ends and the
  // next begins.
  objectArrayIndex: {
    position: "absolute",
    left: 0,
    top: 0,
    minWidth: "20px",
    padding: "1px 4px",
    background: theme.palette.accent.main,
    color: theme.palette.swatches.grey[1000],
    fontSize: "11px",
    fontWeight: 600,
    lineHeight: "16px",
    textAlign: "center",
  },
  object: {
    border: `2px solid ${theme.palette.swatches.grey[900]}`,
    borderLeft: `2px solid ${theme.palette.swatches.grey[200]}`,
    background: theme.palette.swatches.grey[850],
  },
  autocomplete: {
    width: "100%",
    "& .MuiAutocomplete-inputRoot": {
      color: theme.palette.swatches.grey[200],
      "&:before": {
        borderBottomColor: theme.palette.swatches.grey[700],
      },
      "&:hover:before": {
        borderBottomColor: theme.palette.swatches.grey[500],
      },
      "&:after": {
        borderBottomColor: theme.palette.accent.main,
      },
    },
    "& .MuiAutocomplete-popupIndicator": {
      color: theme.palette.swatches.grey[500],
    },
    "& .MuiAutocomplete-clearIndicator": {
      color: theme.palette.swatches.grey[500],
    },
  },
  objectArrayRemove: {
    position: "absolute !important",
    right: "2px",
    top: "2px",
  },
  map: {},
  noMargin: {
    margin: 0,
  },
  objectAdd: {
    width: "40px",
    height: "40px",
    padding: "4px",
  },
  json: {
    border: `1px solid ${theme.palette.swatches.grey[850]}`,
    boxShadow: `0px 2px 4px 0px rgba(0, 0, 0, 0.2)`,
    "& > div:first-child": {
      margin: "4px 8px 0px 8px",
    },
  },
  slider: {
    flexFlow: "column !important",
  },
  sliderName: {
    margin: "0px !important",
    padding: "8px 0px 0px 8px",
    marginBottom: "-13px !important",
    fontSize: "14px !important",
  },
  noMarginHelperText: {
    marginLeft: "0px !important",
  },
}));

const ColormapHelper = ({ colormapName }) => {
  const c = useStyles();

  let colormap_html = null;
  let colormap = colormapName;

  // js-colormaps data object only contains the non reversed color so we need to track if the color is reversed
  let reverse = false;

  // TiTiler colormap variables are all lower case so we need to format them correctly for js-colormaps
  if (colormap.toLowerCase().endsWith("_r")) {
    colormap = colormap.substring(0, colormap.length - 2);
    reverse = true;
  }

  let index = Object.keys(colormapData).findIndex((v) => {
    return v.toLowerCase() === colormap.toLowerCase();
  });

  if (index > -1) {
    colormap = Object.keys(colormapData)[index];
  } else {
    console.warn(`The colormap '${colormap}' does not exist`);
  }

  if (colormap in colormapData) {
    colormap_html = colormapData[colormap].colors.map((hex) => {
      return (
        <div
          className={c.colorDropdownArrayHex}
          style={{
            background: `rgb(${hex
              .map((v) => {
                return Math.floor(v * 255);
              })
              .join(",")})`,
          }}
        ></div>
      );
    });

    if (reverse === true) {
      colormap_html.reverse();
    }
  } else if (colormap === "DEFAULT") {
    // Default color for velocity layer
    const defaultColors = [
      "rgb(36,104, 180)",
      "rgb(60,157, 194)",
      "rgb(128,205,193 )",
      "rgb(151,218,168 )",
      "rgb(198,231,181)",
      "rgb(238,247,217)",
      "rgb(255,238,159)",
      "rgb(252,217,125)",
      "rgb(255,182,100)",
      "rgb(252,150,75)",
      "rgb(250,112,52)",
      "rgb(245,64,32)",
      "rgb(237,45,28)",
      "rgb(220,24,32)",
      "rgb(180,0,35)",
    ];

    colormap_html = defaultColors.map((hex) => {
      return (
        <div
          className={c.colorDropdownArrayHex}
          style={{ background: `${hex}` }}
        ></div>
      );
    });
  }
  return colormap_html;
}

/**
 * A colormap as a CSS gradient, so a ramp can be recognised by its colours
 * rather than by its name. A name ending '_r' is the reversed map.
 */
const rampGradient = (name) => {
  // A converted legend brings its own colours rather than a colormap's name,
  // and those are the exact colours the layer was drawn with.
  if (Array.isArray(name)) {
    if (name.length < 2) return null;
    // A stop may say where it sits, which is how a converted legend keeps its
    // colours at the values they were drawn at rather than evenly spread.
    const stops = name.map((stop, i) => {
      const placed =
        stop != null && typeof stop === "object" && isFinite(stop.position);
      const at = placed ? stop.position * 100 : (i / (name.length - 1)) * 100;
      const color = stop != null && typeof stop === "object" ? stop.color : stop;
      return `${color} ${at.toFixed(1)}%`;
    });
    return `linear-gradient(to right, ${stops.join(", ")})`;
  }
  if (typeof name !== "string") return null;
  const reverse = name.toLowerCase().endsWith("_r");
  const base = reverse ? name.substring(0, name.length - 2) : name;
  const match = Object.keys(colormapData).find(
    (v) => v.toLowerCase() === base.toLowerCase()
  );
  if (match == null) return null;

  const colors = colormapData[match].colors;
  const step = Math.max(1, Math.floor(colors.length / 32));
  const sampled = colors.filter(
    (_, i) => i % step === 0 || i === colors.length - 1
  );
  if (reverse) sampled.reverse();

  const css = (rgb) => `rgb(${rgb.map((v) => Math.floor(v * 255)).join(",")})`;
  // A qualitative map's colours don't blend into each other, so it is drawn
  // as the bands it actually is.
  const stops = colormapData[match].interpolate
    ? sampled.map(
        (rgb, i) =>
          `${css(rgb)} ${((i / (sampled.length - 1)) * 100).toFixed(1)}%`
      )
    : sampled.flatMap((rgb, i) => [
        `${css(rgb)} ${((i / sampled.length) * 100).toFixed(1)}%`,
        `${css(rgb)} ${(((i + 1) / sampled.length) * 100).toFixed(1)}%`,
      ]);
  return `linear-gradient(to right, ${stops.join(", ")})`;
};

/** A ramp's name with its colours beside it. */
const ColorRampOption = ({ name, c }) => {
  const gradient = rampGradient(name);
  const label = Array.isArray(name) ? `Custom (${name.length} colors)` : name;
  return (
    <div className={c.colorRampOption}>
      <div>{label}</div>
      {gradient && (
        <div className={c.colorRampBar} style={{ background: gradient }} />
      )}
    </div>
  );
};

const DrawColormap = ({ src, colormapName }) => {
  const [error, setError] = useState(false);

  const handleError = () => {
    setError(true);
  };

  return (
    <>
      {error
        ? <ColormapHelper colormapName={colormapName} />
        : <div style={{ width: "100%" }}>
            <img
              id="titlerCogColormapImage"
              alt=""
              style={{ height: "20px", width: "100%" }}
              src={src}
              onError={handleError}
            />
          </div>
      }
    </>
  );
};

/**
 * Renders a component whose dropdown options come from a provider rather than
 * the manifest (`"optionsFrom": "layerProperties"`). The provider is async and
 * cached, so this shows the component's declared `options` — usually none —
 * until it answers.
 */
const WithDynamicOptions = ({ com, layer, children }) => {
  const configuration = useSelector((state) => state.core.configuration);
  const layerTypeConfiguration = useSelector(
    (state) => state.core.layerTypeConfiguration
  );
  const [options, setOptions] = useState(null);

  const missionPath = configuration?.msv?.mission
    ? `Missions/${configuration.msv.mission}/`
    : "";

  useEffect(() => {
    let alive = true;
    resolveOptions(com.optionsFrom, {
      layer,
      configuration,
      layerTypeConfiguration,
      missionPath,
    }).then((o) => {
      if (alive) setOptions(o);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [com.optionsFrom, layer?.uuid, layer?.url, layer?.sourceType]);

  const staticOpts = Array.isArray(com.options) ? com.options : [];
  const mergedOptions =
    options == null || options.length === 0
      ? staticOpts
      : staticOpts.length === 0
      ? options
      : Array.from(new Set([...staticOpts, ...options]));
  return children(mergedOptions);
};

/**
 * A component may declare `showIf` to be drawn only when another field says it
 * is relevant - a sigma is meaningless unless the domain is measured in them.
 * `field` is read beside the component: a sibling of the same objectarray item,
 * or a path into the configuration for an ordinary row.
 *
 * `{field, equals}`, `{field, in: []}`, `{field, not}`, `{field, notIn: []}` and
 * `{field, truthy}` are the tests; an array of them must all pass. A field that
 * is unset reads as null, so `in: [null, "fillColor"]` covers a default.
 */
const passesShowIf = (com, read) => {
  if (com.showIf == null) return true;
  const tests = Array.isArray(com.showIf) ? com.showIf : [com.showIf];
  return tests.every((test) => {
    if (test == null || typeof test.field !== "string") return true;
    const value = read(test.field);
    const at = value === undefined || value === "" ? null : value;
    if (test.in !== undefined) return (test.in || []).indexOf(at) !== -1;
    if (test.notIn !== undefined) return (test.notIn || []).indexOf(at) === -1;
    if (test.not !== undefined) return at !== test.not;
    if (test.truthy !== undefined) return test.truthy ? !!at : !at;
    if (test.equals !== undefined) return at === test.equals;
    return true;
  });
};

const getComponent = (
  com,
  configuration,
  layer,
  tool,
  component,
  updateConfiguration,
  c,
  inlineHelp,
  value,
  forceField,
  dispatch,
  fieldDefaults,
  dynamicOptions
) => {
  const directConf =
    layer == null ? (tool == null ? (component == null ? configuration : component) : tool) : layer;
  // A component can opt into inline help text instead of the tab-wide tooltip default
  inlineHelp = inlineHelp || com.inlineHelp === true;

  // An objectarray item's field is relative to its item, so a like-named key
  // of what's being configured must not stand in for an unset one.
  const configured = (fallback) =>
    forceField != null ? fallback : getIn(directConf, com.field, fallback);
  
  // Check if this is a planetary projection component and if TiTiler is available
  const isPlanetaryProjectionComponent = 
    com.field === "projection.tilematrixset" || 
    com.action === "coordinates-populate-from-tmset";
  const isTitilerDisabled = window.mmgisglobal.WITH_TITILER !== "true";
  const isDisabled = isPlanetaryProjectionComponent && isTitilerDisabled;
  
  // Get the configurable disabled message or use a default
  const disabledMessage = com.disabledMessage || "This feature is disabled.";

  let inner;
  let disabled = com.disabled || false;
  if (com.disableSwitch) {
    let switchVal = getIn(configuration, com.disableSwitch, null);
    if (switchVal == null) {
      // fall back to defaultChecked of the referenced switch if available
      const def = fieldDefaults?.[com.disableSwitch];
      if (def != null && typeof def.defaultChecked === "boolean") {
        switchVal = def.defaultChecked;
      } else {
        switchVal = false;
      }
    }
    disabled = disabled || !switchVal;
  }
  if (com.enableWhenField) {
    const ewfVal = getIn(configuration, com.enableWhenField.field, com.enableWhenField.default || "");
    disabled = disabled || ewfVal !== com.enableWhenField.value;
  }
  if (com.disableWhen) {
    // Disables the component when ALL conditions match. Each condition
    // references a sibling field: {field, notEmpty: true} or {field, equals: <value>}
    const conditions = Array.isArray(com.disableWhen)
      ? com.disableWhen
      : [com.disableWhen];
    const allMet = conditions.every((cond) => {
      const condVal = getIn(directConf, cond.field, null);
      if (cond.notEmpty === true)
        return condVal != null && String(condVal).trim() !== "";
      if (Object.prototype.hasOwnProperty.call(cond, "equals"))
        return condVal === cond.equals;
      return false;
    });
    disabled = disabled || allMet;
  }
  const isRequired = isFieldRequired(com, layer, configuration);
  const fieldValue = value != null ? value : configured("");
  const hasError = isRequired && (fieldValue === "" || fieldValue == null);
  
  switch (com.type) {
    case "subheading":
      return (
        <div className={c.subheading} title={com.description || ""}>
          {com.name || ""}
        </div>
      );
    case "gap":
      return (
        <div>
          <Typography className={c.subtitle3}>
            {com.description || ""}
          </Typography>
        </div>
      );
    case "text":
      inner = (
        <TextField
          className={c.text}
          label={com.name}
          variant="filled"
          size="small"
          disabled={disabled || isDisabled}
          required={isRequired}
          error={hasError}
          helperText={hasError ? "This field is required" : ""}
          FormHelperTextProps={{
            className: c.noMarginHelperText
          }}
          inputProps={{
            autoComplete: "off",
          }}
          value={fieldValue}
          onChange={(e) => {
            if (!isDisabled) {
              updateConfiguration(forceField || com.field, e.target.value, layer);
            }
          }}
          onBlur={(e) => {
            if (!isDisabled) {
              let v = e.target.value;
              // remove surrounding whitespace, " hi " -> "hi"
              if (typeof v === "string") v = v.trim();
              updateConfiguration(forceField || com.field, v, layer);
            }
          }}
        />
      );
      return (
        <div style={isDisabled ? { opacity: 0.5 } : {}}>
          {inlineHelp ? (
            <>
              {inner}
              <div
                className={c.subtitle2}
                dangerouslySetInnerHTML={{ 
                  __html: isDisabled 
                    ? `${safeHTML(com.description || "")}<br/><strong>Note:</strong> ${safeHTML(disabledMessage)}`
                    : safeHTML(com.description || "")
                }}
              ></div>
            </>
          ) : (
            <Tooltip 
              title={
                isDisabled 
                  ? `${com.description || ""}\n\nNote: ${disabledMessage}`
                  : com.description || ""
              } 
              placement="top" 
              arrow
            >
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "textnotrim":
      inner = (
        <TextField
          className={c.text}
          label={com.name}
          variant="filled"
          size="small"
          disabled={disabled}
          required={isRequired}
          error={hasError}
          helperText={hasError ? "This field is required" : ""}
          FormHelperTextProps={{
            className: c.noMarginHelperText
          }}
          inputProps={{
            autoComplete: "off",
          }}
          value={fieldValue}
          onChange={(e) => {
            updateConfiguration(forceField || com.field, e.target.value, layer);
          }}
        />
      );
      return (
        <div>
          {inlineHelp ? (
            <>
              {inner}
              <div
                className={c.subtitle2}
                dangerouslySetInnerHTML={{ __html: safeHTML(com.description || "") }}
              ></div>
            </>
          ) : (
            <Tooltip title={com.description || ""} placement="top" arrow>
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "textarea":
      inner = (
        <TextField
          className={c.text}
          label={com.name}
          variant="filled"
          size="small"
          multiline
          minRows={com.rows || 4}
          disabled={disabled || isDisabled}
          required={isRequired}
          error={hasError}
          helperText={hasError ? "This field is required" : ""}
          FormHelperTextProps={{
            className: c.noMarginHelperText,
          }}
          inputProps={{
            autoComplete: "off",
            // A multiline value is usually something written in another
            // language (a query, a template, a shader snippet), where
            // alignment is part of the meaning.
            className: c.textareaInput,
            spellCheck: false,
          }}
          value={fieldValue}
          onChange={(e) => {
            if (!isDisabled) {
              updateConfiguration(forceField || com.field, e.target.value, layer);
            }
          }}
        />
      );
      return (
        <div style={isDisabled ? { opacity: 0.5 } : {}}>
          {inlineHelp ? (
            <>
              {inner}
              <div
                className={c.subtitle2}
                dangerouslySetInnerHTML={{ __html: safeHTML(com.description || "") }}
              ></div>
            </>
          ) : (
            <Tooltip title={com.description || ""} placement="top" arrow>
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "button":
      inner = (
        <Button
          className={c.button}
          variant="outlined"
          disabled={isDisabled}
          startIcon={<PrecisionManufacturingIcon />}
          disabled={disabled}
          onClick={() => {
            if (isDisabled) return;
            if (com.action === "tile-populate-from-x") {
              tilePopulateFromX(
                layer.type,
                layer.url,
                layer.demtileurl,
                `Missions/${configuration.msv.mission}/`,
                layer.throughTileServer === true,
                (minZoom, maxNativeZoom, boundingBox) => {
                  let conf = updateConfiguration(
                    "minZoom",
                    minZoom,
                    layer,
                    true
                  );
                  conf = updateConfiguration(
                    "maxNativeZoom",
                    maxNativeZoom,
                    layer,
                    true,
                    conf
                  );

                  conf = updateConfiguration(
                    "maxZoom",
                    maxNativeZoom,
                    layer,
                    true,
                    conf
                  );
                  updateConfiguration(
                    "boundingBox",
                    boundingBox,
                    layer,
                    false,
                    conf
                  );

                  dispatch(
                    setSnackBarText({
                      text: "Successfully populated fields from XML or from cog/info.",
                      severity: "success",
                    })
                  );
                },
                (err) => {
                  dispatch(
                    setSnackBarText({
                      text: "Could not find an XML or cog/info alongside that URL.",
                      severity: "error",
                    })
                  );
                }
              );
            } else if (com.action === "projection-populate-from-x") {
              const inputPath = getIn(configuration, "projection.xmlpath", "");
              if (inputPath == null || inputPath === "") {
                dispatch(
                  setSnackBarText({
                    text: "Please provide a path or URL to tilemapresource.xml or an ArcGIS MapServer (?f=pjson).",
                    severity: "error",
                  })
                );
                return;
              }

              const missionPath = `Missions/${configuration.msv.mission}/`;
              projectionPopulateFromX(inputPath, missionPath)
                .then((vals) => {
                  const { bounds, origin, reszoomlevel, resunitsperpixel } = vals;

                  let conf = updateConfiguration(
                    "projection.bounds",
                    bounds || getIn(configuration, "projection.bounds", null),
                    null,
                    true
                  );
                  if (origin != null) {
                    conf = updateConfiguration(
                      "projection.origin",
                      origin,
                      null,
                      true,
                      conf
                    );
                  }
                  if (reszoomlevel != null) {
                    conf = updateConfiguration(
                      "projection.reszoomlevel",
                      reszoomlevel,
                      null,
                      true,
                      conf
                    );
                  }
                  if (resunitsperpixel != null) {
                    conf = updateConfiguration(
                      "projection.resunitsperpixel",
                      resunitsperpixel,
                      null,
                      true,
                      conf
                    );
                  }

                  // Final dispatch
                  updateConfiguration("projection.bounds", bounds, null, false, conf);

                  dispatch(
                    setSnackBarText({
                      text: "Projection fields populated.",
                      severity: "success",
                    })
                  );
                })
                .catch((err) => {
                  dispatch(
                    setSnackBarText({
                      text: `Failed to populate projection fields: ${err?.message || err}`,
                      severity: "error",
                    })
                  );
                });
            } else if (com.action === "coordinates-populate-from-tmset") {
              const selectedTileMatrixSet = getIn(configuration, ["projection", "tilematrixset"]);
              
              if (!selectedTileMatrixSet) {
                dispatch(setSnackBarText({
                  text: "Please select a TileMatrixSet first.",
                  severity: "warning"
                }));
                return;
              }

              // Fetch the detailed TileMatrixSet information
              calls.api(
                "titiler_tileMatrixSet",
                { urlReplacements: { tileMatrixSetId: selectedTileMatrixSet } },
                (res) => {
                  const projectionConfig = parseTileMatrixSetCRS(res);
                  
                  if (projectionConfig) {
                    // Update projection configuration
                    let conf = updateConfiguration("projection.custom", true, null, true);
                    conf = updateConfiguration("projection.epsg", projectionConfig.epsg, null, true, conf);
                    conf = updateConfiguration("projection.proj", projectionConfig.proj, null, true, conf);
                    conf = updateConfiguration("projection.bounds.0", projectionConfig.bounds[0], null, true, conf);
                    conf = updateConfiguration("projection.bounds.1", projectionConfig.bounds[1], null, true, conf);
                    conf = updateConfiguration("projection.bounds.2", projectionConfig.bounds[2], null, true, conf);
                    conf = updateConfiguration("projection.bounds.3", projectionConfig.bounds[3], null, true, conf);
                    conf = updateConfiguration("projection.origin.0", projectionConfig.origin[0], null, true, conf);
                    conf = updateConfiguration("projection.origin.1", projectionConfig.origin[1], null, true, conf);
                    conf = updateConfiguration("projection.reszoomlevel", projectionConfig.reszoomlevel, null, true, conf);
                    conf = updateConfiguration("projection.resunitsperpixel", projectionConfig.resunitsperpixel, null, true, conf);
                    
                    // Update planet radius
                    if (projectionConfig.planetRadius) {
                      conf = updateConfiguration("msv.radius.major", projectionConfig.planetRadius, null, true, conf);
                      conf = updateConfiguration("msv.radius.minor", projectionConfig.planetRadius, null, true, conf);
                    }
                    
                    // Apply all changes at once
                    dispatch(setConfiguration(conf));

                    dispatch(setSnackBarText({
                      text: `Projection settings loaded from ${selectedTileMatrixSet}`,
                      severity: "success"
                    }));
                  } else {
                    dispatch(setSnackBarText({
                      text: "Failed to parse TileMatrixSet CRS information.",
                      severity: "error"
                    }));
                  }
                },
                (err) => {
                  dispatch(setSnackBarText({
                    text: "Failed to fetch TileMatrixSet details: " + (err.message || "Unknown error"),
                    severity: "error"
                  }));
                }
              );
            } else if (com.action === "coordinates-apply-to-titiler-layers") {
              const selectedTileMatrixSet = getIn(configuration, ["projection", "tilematrixset"]);
              
              if (!selectedTileMatrixSet) {
                dispatch(setSnackBarText({
                  text: "Please select a TileMatrixSet first.",
                  severity: "warning"
                }));
                return;
              }

              // Find all layers that use TiTiler and update their tileMatrixSet
              let updatedLayers = 0;
              let conf = JSON.parse(JSON.stringify(configuration));
              
              traverseLayers(conf.layers, (layer, path, index) => {
                // Check if this layer uses TiTiler
                if (layer.type === "tile" && (layer.throughTileServer === true || layer.sourceType === "COG" || 
                    (layer.url && layer.url.startsWith("stac-collection:")))) {
                  // Update the tileMatrixSet for this layer
                  layer.tileMatrixSet = selectedTileMatrixSet;
                  updatedLayers++;
                }
              });

              if (updatedLayers > 0) {
                dispatch(setConfiguration(conf));
                dispatch(setSnackBarText({
                  text: `Applied ${selectedTileMatrixSet} to ${updatedLayers} TiTiler-enabled layer(s)`,
                  severity: "success"
                }));
              } else {
                dispatch(setSnackBarText({
                  text: "No TiTiler-enabled layers found to update",
                  severity: "info"
                }));
              }
            }
          }}
        >
          {com.name}
        </Button>
      );
      return (
        <div style={isDisabled ? { opacity: 0.5 } : {}}>
          {inlineHelp ? (
            <>
              {inner}
              <div
                className={c.subtitle2}
                dangerouslySetInnerHTML={{ __html: isDisabled 
                  ? `${safeHTML(com.description || "")}<br/><strong>Note:</strong> ${safeHTML(disabledMessage)}`
                  : safeHTML(com.description || "") }}
              ></div>
            </>
          ) : (
            <Tooltip 
              title={
                isDisabled 
                  ? `${com.description || ""}\n\nNote: ${disabledMessage}`
                  : com.description || ""
              } 
              placement="top" 
              arrow
            >
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "textarray":
      const rawTextArray = Array.isArray(value) ? value : null;
      const textArrayObjects = Object.create(null);
      let hasTextArrayObjects = false;
      if (rawTextArray) {
        rawTextArray.forEach((entry) => {
          if (entry && typeof entry === "object" && !Array.isArray(entry)) {
            const key = entry.field || entry.name || entry.id;
            if (key != null) {
              textArrayObjects[String(key)] = entry;
              hasTextArrayObjects = true;
            }
          }
        });
      }
      let text_array_f = value != null ? value : configured([]);
      if (Array.isArray(text_array_f)) {
        text_array_f = text_array_f
          .map((entry) => {
            if (entry && typeof entry === "object" && !Array.isArray(entry)) {
              const key = entry.field || entry.name || entry.id;
              return key != null ? String(key) : "";
            }
            return entry != null ? String(entry) : "";
          })
          .join(",");
      } else if (text_array_f != null && typeof text_array_f.join === "function") {
        text_array_f = text_array_f.join(",");
      }

      // Check if field is required and has validation error
      const textArrayHasError = isRequired && (text_array_f === "" || text_array_f == null || (Array.isArray(text_array_f) && text_array_f.length === 0));

      inner = (
        <TextField
          className={c.text}
          label={com.name}
          variant="filled"
          size="small"
          disabled={disabled}
          required={isRequired}
          error={textArrayHasError}
          helperText={textArrayHasError ? "This field is required" : ""}
          FormHelperTextProps={{
            className: c.noMarginHelperText
          }}
          inputProps={{
            autoComplete: "off",
          }}
          value={text_array_f}
          onChange={(e) => {
            let newValue = null;
            if (e.target.value == null || e.target.value == "") {
              newValue = null;
            } else {
              const parts = e.target.value.split(",");
              newValue = hasTextArrayObjects
                ? parts.map((p) => {
                    const trimmed = p.trim();
                    return trimmed in textArrayObjects
                      ? textArrayObjects[trimmed]
                      : p;
                  })
                : parts;
            }

            updateConfiguration(forceField || com.field, newValue, layer);
          }}
        />
      );
      return (
        <div>
          {inlineHelp ? (
            <>
              {inner}
              <div className={c.textArrayHexes}>
                {typeof text_array_f === "string"
                  ? (text_array_f.match(/(#(?:[0-9a-f]{3}){1,2})/gi) || []).map(
                      (hex) => {
                        return (
                          <div
                            className={c.textArrayHex}
                            style={{ background: hex }}
                          ></div>
                        );
                      }
                    )
                  : null}
              </div>
              <Typography className={c.subtitle2}>
                {com.description || ""}
              </Typography>
            </>
          ) : (
            <Tooltip title={com.description || ""} placement="top" arrow>
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "markdown":
      let markdown_f = value || configured("");
      return (
        <div className="container">
          <MDEditor
            value={markdown_f}
            onChange={(val) => {
              updateConfiguration(forceField || com.field, val, layer);
            }}
            height={500}
          />
        </div>
      );
    case "json":
      let json_f = value || configured({});
      try {
        if (typeof json_f === "string") json_f = JSON.parse(json_f);
      } catch (err) {}
      return (
        <div className={c.json}>
          <div>
            <Typography className={c.subtitle}>{com.name || ""}</Typography>
            <Typography className={c.subtitle2}>
              {com.description || ""}
            </Typography>
          </div>
          <CodeMirror
            value={JSON.stringify(json_f, null, 2)}
            height={com.height || "300px"}
            extensions={[json()]}
            onChange={(val) => {
              try {
                const v = JSON.parse(val);
                updateConfiguration(forceField || com.field, v, layer);
              } catch (e) {}
            }}
          />
        </div>
      );
    case "number":
      const numberValue = value != null ? value : configured("");
      const numberHasError = isRequired && (numberValue === "" || numberValue == null || isNaN(numberValue));
      inner = (
        <TextField
          className={c.text}
          label={com.name}
          variant="filled"
          size="small"
          disabled={disabled}
          required={isRequired}
          error={numberHasError}
          helperText={numberHasError ? "This field is required" : ""}
          FormHelperTextProps={{
            className: c.noMarginHelperText
          }}
          inputProps={{
            autoComplete: "off",
            min: com.min != null ? com.min : undefined,
            max: com.max != null ? com.max : undefined,
            step: com.step != null ? com.step : 1,
          }}
          value={numberValue}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "") {
              updateConfiguration(forceField || com.field, "", layer);
              return;
            }
            const parsed = Number(raw);
            if (Number.isNaN(parsed)) return;
            const max = com.max != null ? com.max : Infinity;
            const v = parsed > max ? max : parsed;
            updateConfiguration(forceField || com.field, v, layer);
          }}
          onBlur={() => {
            if (numberValue === "" || numberValue == null) return;
            const parsed = Number(numberValue);
            if (Number.isNaN(parsed)) return;
            const min = com.min != null ? com.min : -Infinity;
            const max = com.max != null ? com.max : Infinity;
            const clamped = Math.min(max, Math.max(min, parsed));
            if (clamped !== parsed) {
              updateConfiguration(forceField || com.field, clamped, layer);
            }
          }}
          type="number"
        />
      );
      return (
        <div>
          {inlineHelp ? (
            <>
              {inner}
              <Typography className={c.subtitle2}>
                {com.description || ""}
              </Typography>
            </>
          ) : (
            <Tooltip title={com.description || ""} placement="top" arrow>
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "checkbox":
      inner = (
        <FormGroup className={c.checkbox}>
          <FormControlLabel
            control={
              <Checkbox
                disabled={disabled}
                checked={
                  value != null
                    ? value
                    : configured(
                        com.defaultChecked !== undefined
                          ? com.defaultChecked
                          : com.default
                      )
                }
                onChange={(e) => {
                  updateConfiguration(
                    forceField || com.field,
                    e.target.checked,
                    layer
                  );
                }}
              />
            }
            label={com.name}
          />
        </FormGroup>
      );
      return (
        <div>
          {inlineHelp ? (
            <>
              {inner}
              <Typography className={c.subtitle2}>
                {com.description || ""}
              </Typography>
            </>
          ) : (
            <Tooltip title={com.description || ""} placement="top" arrow>
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "slider":
      inner = (
        <Box>
          <Grid container spacing={2} className={c.slider}>
            <Typography className={c.sliderName} id="input-slider" gutterBottom>
              {`${com.name} (${
                value != null
                  ? value
                  : configured(com.default || "")
              })`}
            </Typography>
            <Grid item xs style={{ margin: "0px 10px" }}>
              <Slider
                disabled={disabled}
                value={
                  value != null
                    ? value
                    : configured(com.default || "")
                }
                onChange={(e) => {
                  let v = e.target.value;
                  const min = com.min != null ? com.min : -Infinity;
                  const max = com.max != null ? com.max : Infinity;
                  v = Math.max(v, min);
                  v = Math.min(v, max);
                  updateConfiguration(forceField || com.field, v, layer);
                }}
                min={com.min != null ? com.min : -Infinity}
                step={com.step != null ? com.step : 1}
                max={com.max != null ? com.max : Infinity}
                valueLabelDisplay="auto"
              />
            </Grid>
          </Grid>
        </Box>
      );
      return (
        <div>
          {inlineHelp ? (
            <>
              {inner}
              <Typography className={c.subtitle2}>
                {com.description || ""}
              </Typography>
            </>
          ) : (
            <Tooltip title={com.description || ""} placement="top" arrow>
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "switch":
      inner = (
        <FormGroup className={c.switch}>
          <FormControlLabel
            control={
              <Switch
                disabled={disabled}
                checked={value != null ? value : configured(com.defaultChecked)}
                onChange={(e) => {
                  updateConfiguration(
                    forceField || com.field,
                    e.target.checked,
                    layer
                  );
                }}
              />
            }
            label={com.name}
          />
        </FormGroup>
      );
      return (
        <div>
          {inlineHelp ? (
            <>
              {inner}
              <Typography className={c.subtitle2}>
                {com.description || ""}
              </Typography>
            </>
          ) : (
            <Tooltip title={com.description || ""} placement="top" arrow>
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "dropdown": {
      // A component may name a provider for options it can't know when it was
      // written ("a property of this layer's data"); until the provider
      // answers, whatever it declared literally is what shows.
      if (com.optionsFrom != null && dynamicOptions == null)
        return (
          <WithDynamicOptions com={com} layer={layer}>
            {(options) =>
              getComponent(
                { ...com, options },
                configuration,
                layer,
                tool,
                component,
                updateConfiguration,
                c,
                inlineHelp,
                value,
                forceField,
                dispatch,
                fieldDefaults,
                options
              )
            }
          </WithDynamicOptions>
        );
      const isOptionObject = (o) => typeof o === "object" && o !== null;
      const optionValue = (o) => (isOptionObject(o) ? o.value : o);
      const optionLabel = (o) =>
        isOptionObject(o) ? o.label ?? o.value : o;
      const firstOptionValue = optionValue(com.options?.[0]);
      inner = (
        <FormControl className={c.dropdown} variant="filled" size="small">
          <InputLabel>{com.name}</InputLabel>
          <Select
            disabled={disabled || isDisabled}
            value={value || configured(firstOptionValue)}
            onChange={(e) => {
              if (!isDisabled) {
                updateConfiguration(
                  forceField || com.field,
                  e.target.value,
                  layer
                );
              }
            }}
          >
            {com.options.map((o) => {
              const v = optionValue(o);
              const l = optionLabel(o);
              return (
                <MenuItem value={v} key={v}>
                  {typeof l === "string" ? l.toUpperCase() : l}
                </MenuItem>
              );
            })}
          </Select>
        </FormControl>
      );
      return (
        <div style={isDisabled ? { opacity: 0.5 } : {}}>
          {inlineHelp ? (
            <>
              {inner}
              <div
                className={c.subtitle2}
                dangerouslySetInnerHTML={{ __html: isDisabled 
                  ? `${safeHTML(com.description || "")}<br/><strong>Note:</strong> ${safeHTML(disabledMessage)}`
                  : safeHTML(com.description || "") }}
              ></div>
            </>
          ) : (
            <Tooltip 
              title={
                isDisabled 
                  ? `${com.description || ""}\n\nNote: ${disabledMessage}`
                  : com.description || ""
              } 
              placement="top" 
              arrow
            >
              {inner}
            </Tooltip>
          )}
        </div>
      );
    }
    case "searchdropdown":
      if (com.optionsFrom != null && dynamicOptions == null)
        return (
          <WithDynamicOptions com={com} layer={layer}>
            {(options) =>
              getComponent(
                { ...com, options },
                configuration,
                layer,
                tool,
                component,
                updateConfiguration,
                c,
                inlineHelp,
                value,
                forceField,
                dispatch,
                fieldDefaults,
                options
              )
            }
          </WithDynamicOptions>
        );
      let searchOptions = com.options;

      // Support for dynamic injection through mustache
      // Note: This follows the same pattern as the regular dropdown - 
      // the options come pre-processed from the config system
      if (typeof searchOptions === "string") {
        try {
          searchOptions = JSON.parse(searchOptions);
        } catch {
          searchOptions = [searchOptions];
        }
      }
      
      if (!Array.isArray(searchOptions)) {
        searchOptions = com.options || [];
      }

      // An empty ordinary searchdropdown shows its first option; an empty
      // freeSolo one shows nothing, since it has no answer yet.
      const currentValue =
        value ||
        configured((com.freeSolo === true ? "" : com.options?.[0]) || "");

      // `freeSolo` lets a field suggest what it knows without refusing what it
      // doesn't — a property list can only offer top-level names, but a nested
      // one ("meta.reading.value") is just as valid.
      inner = (
        <Autocomplete
          className={c.autocomplete}
          disabled={isDisabled}
          freeSolo={com.freeSolo === true}
          options={searchOptions}
          value={currentValue}
          onChange={(event, newValue) => {
            if (!isDisabled && newValue !== null) {
              updateConfiguration(forceField || com.field, newValue, layer);
            }
          }}
          onInputChange={(event, newInput, reason) => {
            if (com.freeSolo !== true || isDisabled) return;
            if (reason === "reset") return;
            updateConfiguration(forceField || com.field, newInput, layer);
          }}
          renderInput={(params) => (
            <TextField
              {...params}
              label={com.name}
              variant="filled"
              size="small"
              disabled={isDisabled}
            />
          )}
          renderOption={(props, option) => (
            <li {...props}>
              {typeof option === "string" ? option : option}
            </li>
          )}
          filterOptions={(options, { inputValue }) => {
            return options.filter((option) =>
              option.toLowerCase().includes(inputValue.toLowerCase())
            );
          }}
          noOptionsText={com.noOptionsText || "No matching tilematrixsets"}
          clearOnBlur={false}
          selectOnFocus
          handleHomeEndKeys
        />
      );
      return (
        <div style={isDisabled ? { opacity: 0.5 } : {}}>
          {inlineHelp ? (
            <>
              {inner}
              <div
                className={c.subtitle2}
                dangerouslySetInnerHTML={{ __html: isDisabled 
                  ? `${safeHTML(com.description || "")}<br/><strong>Note:</strong> ${safeHTML(disabledMessage)}`
                  : safeHTML(com.description || "") }}
              ></div>
            </>
          ) : (
            <Tooltip 
              title={
                isDisabled 
                  ? `${com.description || ""}\n\nNote: ${disabledMessage}`
                  : com.description || ""
              } 
              placement="top" 
              arrow
            >
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "colorramp": {
      // Like a dropdown, but each option wears its own colours - a ramp is
      // hard to recognise by name alone.
      const ramp_value = value || configured(com.options?.[0]);
      const ramp_options = com.options?.includes(ramp_value)
        ? com.options
        : [ramp_value, ...(com.options || [])];
      inner = (
        <FormControl className={c.dropdown} variant="filled" size="small">
          <InputLabel>{com.name}</InputLabel>
          <Select
            disabled={disabled}
            value={ramp_value}
            renderValue={(v) => <ColorRampOption name={v} c={c} />}
            onChange={(e) => {
              updateConfiguration(
                forceField || com.field,
                e.target.value,
                layer
              );
            }}
          >
            {ramp_options.map((o) => (
              <MenuItem value={o} key={Array.isArray(o) ? "custom" : o}>
                <ColorRampOption name={o} c={c} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      );
      return (
        <div>
          {inlineHelp ? (
            <>
              {inner}
              <Typography className={c.subtitle2}>
                {com.description || ""}
              </Typography>
            </>
          ) : (
            <Tooltip title={com.description || ""} placement="top" arrow>
              {inner}
            </Tooltip>
          )}
        </div>
      );
    }
    case "colordropdown":
      let dropdown_value = value || configured(com.options?.[0]);
      inner = (
        <FormControl className={c.dropdown} variant="filled" size="small">
          <InputLabel>{com.name}</InputLabel>
          <Select
            disabled={disabled}
            value={dropdown_value}
            onChange={(e) => {
              updateConfiguration(
                forceField || com.field,
                e.target.value,
                layer
              );
            }}
          >
            {com.options?.map((o) => {
              return <MenuItem value={o}>{o.toUpperCase()}</MenuItem>;
            })}
          </Select>
        </FormControl>
      );

      let domain =
        window.mmgisglobal.NODE_ENV === "development"
          ? "http://localhost:8888/"
          : window.mmgisglobal.ROOT_PATH || "";
      if (domain.length > 0 && !domain.endsWith("/")) domain += "/";

      let source = "";
      if (window.mmgisglobal.WITH_TITILER === "true") {
        // Get colors from TiTiler if it is available
        source = `${domain}titiler/colorMaps/${dropdown_value.toLowerCase()}?f=png`
      }

      return (
        <div>
          {inlineHelp ? (
            <>
              {inner}
              <div className={c.textArrayHexes}>
                <DrawColormap src={source} colormapName={dropdown_value} />
              </div>
              <Typography className={c.subtitle2}>
                {com.description || ""}
              </Typography>
            </>
          ) : (
            <Tooltip
              title={
                disabled
                  ? `${com.description || ""}\n\nNote: ${disabledMessage}`.trim()
                  : com.description || ""
              }
              placement="top"
              arrow
            >
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "colorpicker":
      let color;
      const colorDefault = { hex: com.default || "#FFFFFF" };
      if (forceField != null) color = colorDefault;
      else if (tool) color = getIn(tool, com.field.split("."), colorDefault);
      else if (layer) color = getIn(layer, com.field.split("."), colorDefault);
      else color = configured(colorDefault);

      inner = (
        <ColorButton
          label={com.name}
          color={value || color}
          disabled={disabled}
          onChange={(color) => {
            if (color) {
              let colorStr = color.hex;
              if (color.rgb?.a !== 1) {
                colorStr = `rgba(${color.rgb.r}, ${color.rgb.g}, ${color.rgb.b}, ${color.rgb.a})`;
              }
              updateConfiguration(forceField || com.field, colorStr, layer);
            } else {
              updateConfiguration(forceField || com.field, null, layer);
            }
          }}
        />
      );
      return (
        <div>
          {inlineHelp ? (
            <>
              {inner}
              <Typography className={c.subtitle2}>
                {com.description || ""}
              </Typography>
            </>
          ) : (
            <Tooltip title={com.description || ""} placement="top" arrow>
              {inner}
            </Tooltip>
          )}
        </div>
      );
    case "layerMultiSelect": {
      const allowedTypes = Array.isArray(com.layerTypes) ? com.layerTypes : null;
      const allLayers = [];
      if (configuration && configuration.layers) {
        traverseLayers(configuration.layers, (l) => {
          if (l.type && l.type !== "header") {
            if (allowedTypes && !allowedTypes.includes(l.type)) return;
            allLayers.push({
              uuid: l.uuid || l.name,
              displayName: l.display_name || l.name,
            });
          }
        });
      }
      const layerOptions = allLayers.map((l) => l.displayName);
      const validNames = new Set(allLayers.map((l) => l.displayName));
      const validUuids = new Set(allLayers.map((l) => l.uuid));

      let selectedLayers = value != null ? value : fieldValue;
      if (!Array.isArray(selectedLayers)) selectedLayers = [];

      inner = (
        <Autocomplete
          className={c.autocomplete}
          multiple
          options={layerOptions}
          value={selectedLayers}
          onChange={(event, newValue) => {
            updateConfiguration(forceField || com.field, newValue, layer);
          }}
          renderInput={(params) => (
            <TextField
              {...params}
              label={com.name}
              variant="filled"
              size="small"
            />
          )}
          renderTags={(tagValue, getTagProps) =>
            tagValue.map((option, index) => {
              const isValid = validNames.has(option) || validUuids.has(option);
              return (
                <Chip
                  label={option}
                  size="small"
                  {...getTagProps({ index })}
                  key={option}
                  sx={
                    isValid
                      ? {}
                      : {
                          backgroundColor: "rgba(211, 47, 47, 0.2)",
                          color: "#f44336",
                          "& .MuiChip-deleteIcon": {
                            color: "#f44336",
                          },
                        }
                  }
                />
              );
            })
          }
          filterOptions={(options, { inputValue }) => {
            return options.filter(
              (option) =>
                option.toLowerCase().includes(inputValue.toLowerCase()) &&
                !selectedLayers.includes(option)
            );
          }}
          noOptionsText="No matching layers"
          clearOnBlur={false}
          selectOnFocus
          handleHomeEndKeys
          freeSolo
        />
      );
      return (
        <div>
          {inlineHelp ? (
            <>
              {inner}
              <div
                className={c.subtitle2}
                dangerouslySetInnerHTML={{ __html: safeHTML(com.description || "") }}
              ></div>
            </>
          ) : (
            <Tooltip title={com.description || ""} placement="top" arrow>
              {inner}
            </Tooltip>
          )}
        </div>
      );
    }
    case "objectarray":
      const section = [];
      // An objectarray nested inside another one is reached by the path its
      // parent handed down, not by the field it declares (which is relative to
      // its item), so the outer path wins when there is one.
      const arrayField = forceField || com.field;
      let items;
      if (tool) items = getIn(tool, arrayField.split("."), []);
      else if (component) items = getIn(component, arrayField.split("."), []);
      else if (layer) items = getIn(layer, arrayField.split("."), []);
      else items = getIn(configuration, arrayField.split("."), []);
      if (typeof items.push !== "function") items = [];

      // Items whose fields are themselves paths ("domain.source") are read the
      // same way they're written.
      const itemValue = (item, field) => {
        // A subheading and the like edit nothing, so they have no field to read.
        if (typeof field !== "string") return undefined;
        if (field.startsWith("$layer.")) {
          const readLayer = getIn(layer, field.slice(7).split("."), undefined);
          return readLayer === null ? undefined : readLayer;
        }
        const read = getIn(item, field.split("."), undefined);
        return read === null ? undefined : read;
      };
      const newItem = () => {
        const next = {};
        com.object.forEach((obj) => {
          if (typeof obj.field !== "string" || obj.showIf != null) return;
          if (obj.field.indexOf(".") === -1) {
            if (obj.default !== undefined) next[obj.field] = obj.default;
            else if (obj.defaultChecked !== undefined)
              next[obj.field] = obj.defaultChecked;
          }
        });
        com.object.forEach((obj) => {
          if (typeof obj.field !== "string" || obj.showIf == null) return;
          if (!passesShowIf(obj, (f) => itemValue(next, f))) return;
          if (obj.field.indexOf(".") === -1) {
            if (obj.default !== undefined) next[obj.field] = obj.default;
            else if (obj.defaultChecked !== undefined)
              next[obj.field] = obj.defaultChecked;
          }
        });
        if (com.idField && !next[com.idField]) {
          const prefix = com.idPrefix || "item";
          next[com.idField] = `${prefix}_${Date.now().toString(36)}_${Math.random()
            .toString(36)
            .slice(2, 6)}`;
        }
        return next;
      };

      const commitArray = (mutate) => {
        let target;
        if (tool) target = getToolFromConfiguration(tool.name, configuration);
        else if (component)
          target = getComponentFromConfiguration(component.name, configuration);
        else if (layer) target = getLayerByUUID(configuration.layers, layer.uuid);
        else target = configuration;

        let next = getIn(target, arrayField.split("."), []);
        next = JSON.parse(JSON.stringify(next));
        if (typeof next.push !== "function") next = [];
        const mutated = mutate(next);
        const finalNext = Array.isArray(mutated) ? mutated : next;

        if (tool) updateConfiguration(arrayField, finalNext, configuration);
        else if (component) updateConfiguration(arrayField, finalNext);
        else updateConfiguration(arrayField, finalNext, layer);
      };

      // Depth-aware layout:
      // - Depth 0 (top-level) with layout === "sidebar" renders the left
      //   master-detail sidebar editor.
      // - Nested objectarrays (forceField set, depth >= 1) or layout === "accordion"
      //   render compact collapsible accordion rows with reorder/clone/delete
      //   so nesting never spawns a second sidebar.
      const isNestedObjectArray = Boolean(forceField);
      const useSidebarLayout = com.layout === "sidebar" && !isNestedObjectArray;
      const useAccordionLayout =
        com.layout === "accordion" ||
        (isNestedObjectArray && com.layout !== "inline");

      if (useSidebarLayout || useAccordionLayout) {
        const EditorComp = useSidebarLayout
          ? ObjectArraySidebarEditor
          : ObjectArrayAccordionEditor;
        return (
          <EditorComp
            com={com}
            items={items}
            itemValue={itemValue}
            passesShowIf={passesShowIf}
            renderField={(icom, _idx2, selectedItem, selectedIdx) => {
              let fieldVal = itemValue(selectedItem, icom.field);
              if (
                fieldVal == null &&
                icom.field === "id" &&
                selectedItem?.graphId != null
              ) {
                fieldVal = selectedItem.graphId;
              } else if (
                fieldVal == null &&
                icom.field === "title" &&
                selectedItem?.name != null
              ) {
                fieldVal = selectedItem.name;
              }
              const fieldUpdate =
                (icom.field === "id" &&
                  selectedItem &&
                  "graphId" in selectedItem) ||
                (icom.field === "title" &&
                  selectedItem &&
                  "name" in selectedItem)
                  ? (_fieldPath, val) => {
                      commitArray((next) => {
                        if (selectedIdx < 0 || selectedIdx >= next.length) {
                          return;
                        }
                        const updated = {
                          ...next[selectedIdx],
                          [icom.field]: val,
                        };
                        if (icom.field === "id") delete updated.graphId;
                        if (icom.field === "title") delete updated.name;
                        next[selectedIdx] = updated;
                      });
                    }
                  : updateConfiguration;
              return getComponent(
                icom,
                configuration,
                layer,
                tool,
                component,
                fieldUpdate,
                c,
                inlineHelp,
                fieldVal,
                `${arrayField}.${selectedIdx}.${icom.field}`,
                dispatch,
                fieldDefaults
              );
            }}
            onAdd={() => {
              commitArray((next) => {
                next.push(newItem());
              });
            }}
            onRemove={(idx) => {
              commitArray((next) => {
                next.splice(idx, 1);
              });
            }}
            onRestore={(item, idx) => {
              commitArray((next) => {
                const pos = Math.max(0, Math.min(idx, next.length));
                next.splice(pos, 0, item);
              });
            }}
            onClone={(idx) => {
              commitArray((next) => {
                if (idx < 0 || idx >= next.length) return;
                const cloned = JSON.parse(JSON.stringify(next[idx]));
                if (com.idField) {
                  const prefix = com.idPrefix || "item";
                  cloned[com.idField] = `${prefix}_${Date.now().toString(
                    36
                  )}_${Math.random().toString(36).slice(2, 6)}`;
                  if (com.idField === "id" && "graphId" in cloned) {
                    delete cloned.graphId;
                  }
                }
                const labelKey =
                  com.itemLabelField ||
                  (cloned.title != null
                    ? "title"
                    : cloned.name != null
                    ? "name"
                    : cloned.label != null
                    ? "label"
                    : null);
                const baseLabel =
                  (labelKey && typeof cloned[labelKey] === "string"
                    ? cloned[labelKey]
                    : null) ||
                  (typeof cloned.name === "string" ? cloned.name : null) ||
                  (typeof cloned.title === "string" ? cloned.title : null);
                if (labelKey && baseLabel) {
                  cloned[labelKey] = `${baseLabel} (copy)`;
                  if (labelKey === "title" && "name" in cloned) {
                    delete cloned.name;
                  }
                }
                next.splice(idx + 1, 0, cloned);
              });
            }}
            onMove={(fromIdx, toIdx) => {
              commitArray((next) => {
                if (
                  fromIdx < 0 ||
                  fromIdx >= next.length ||
                  toIdx < 0 ||
                  toIdx >= next.length
                ) {
                  return;
                }
                const [moved] = next.splice(fromIdx, 1);
                next.splice(toIdx, 0, moved);
              });
            }}
          />
        );
      }

      items.forEach((item, idx) => {
        section.push(
          <Box
            sx={{ flexGrow: 1 }}
            className={clsx(c.row, c.objectArrayBox)}
            key={idx}
          >
            <div className={c.objectArrayIndex}>{idx + 1}</div>
            <Grid
              container
              spacing={4}
              direction="row"
              justifyContent="left"
              alignItems="left"
            >
              {com.object
                .map((icom, idx2) => [icom, idx2])
                .filter(([icom]) =>
                  passesShowIf(icom, (field) => itemValue(item, field))
                )
                // Keyed by where a component is declared, not where it ended
                // up, so showing one doesn't hand another's half-typed text to
                // the field after it.
                .map(([icom, idx2]) => {
                return (
                  <Grid
                    item
                    xs={icom.width || 4}
                    md={icom.width || 4}
                    lg={icom.width || 4}
                    xl={icom.width || 4}
                    key={`${idx}-${idx2}`}
                  >
                    {tool != null
                      ? getComponent(
                          icom,
                          configuration,
                          layer,
                          tool,
                          component,
                          updateConfiguration,
                          c,
                          inlineHelp,
                          itemValue(item, icom.field),
                          `${arrayField}.${idx}.${icom.field}`
                        )
                      : getComponent(
                          icom,
                          configuration,
                          layer,
                          tool,
                          component,
                          updateConfiguration,
                          c,
                          inlineHelp,
                          itemValue(item, icom.field),
                          `${arrayField}.${idx}.${icom.field}`
                        )}
                  </Grid>
                );
              })}
              <IconButton
                className={c.objectArrayRemove}
                aria-label="remove"
                onClick={() => {
                  if (tool) {
                    const t = getToolFromConfiguration(
                      tool.name,
                      configuration
                    );
                    let next = getIn(t, arrayField.split("."), []);
                    next = JSON.parse(JSON.stringify(next));
                    if (typeof next.push !== "function") next = [];

                    next.splice(idx, 1);

                    updateConfiguration(arrayField, next, configuration);
                  } else if (component) {
                    const comp = getComponentFromConfiguration(component.name, configuration);
                    let next = getIn(comp, arrayField.split("."), []);
                    next = JSON.parse(JSON.stringify(next));
                    if (typeof next.push !== "function") next = [];

                    next.splice(idx, 1);

                    updateConfiguration(arrayField, next);
                  } else if (layer) {
                    const l = getLayerByUUID(configuration.layers, layer.uuid);
                    let next = getIn(l, arrayField.split("."), []);
                    next = JSON.parse(JSON.stringify(next));
                    if (typeof next.push !== "function") next = [];

                    next.splice(idx, 1);

                    updateConfiguration(arrayField, next, layer);
                  } else {
                    let next = getIn(configuration, arrayField.split("."), []);
                    next = JSON.parse(JSON.stringify(next));
                    if (typeof next.push !== "function") next = [];

                    next.splice(idx, 1);

                    updateConfiguration(arrayField, next, layer);
                  }
                }}
              >
                <CloseIcon />
              </IconButton>
            </Grid>
          </Box>
        );
      });
      return (
        <div className={clsx(c.object)}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <div>
              <div className={c.rowTitle2}>{com.name}</div>
              <div className={c.rowTitle3}>{com.description}</div>
            </div>
            <div className={c.objectAdd}>
              <IconButton
                aria-label="add"
                onClick={() => {
                  if (tool) {
                    const t = getToolFromConfiguration(
                      tool.name,
                      configuration
                    );
                    let next = getIn(t, arrayField.split("."), []);
                    next = JSON.parse(JSON.stringify(next));
                    if (typeof next.push !== "function") next = [];
                    next.push(newItem());

                    updateConfiguration(arrayField, next, configuration);
                  } else if (component) {
                    const comp = getComponentFromConfiguration(component.name, configuration);
                    let next = getIn(comp, arrayField.split("."), []);
                    next = JSON.parse(JSON.stringify(next));
                    if (typeof next.push !== "function") next = [];
                    next.push(newItem());

                    updateConfiguration(arrayField, next);
                  } else if (layer) {
                    const l = getLayerByUUID(configuration.layers, layer.uuid);
                    let next = getIn(l, arrayField.split("."), []);
                    next = JSON.parse(JSON.stringify(next));
                    if (typeof next.push !== "function") next = [];
                    next.push(newItem());

                    updateConfiguration(arrayField, next, layer);
                  } else {
                    let next = getIn(configuration, arrayField.split("."), []);
                    next = JSON.parse(JSON.stringify(next));
                    if (typeof next.push !== "function") next = [];
                    next.push(newItem());

                    updateConfiguration(arrayField, next, layer);
                  }
                }}
              >
                <AddIcon />
              </IconButton>
            </div>
          </div>
          {section}
        </div>
      );
    case "interactions":
      return (
        <InteractionEditor
          layer={layer}
          renderSettings={(rows) =>
            makeConfig(
              updateConfiguration,
              { rows },
              configuration,
              layer,
              tool,
              component,
              c,
              false,
              inlineHelp,
              dispatch
            )
          }
          updateConfiguration={updateConfiguration}
        />
      );
    case "map":
      return (
        <div className={c.map} style={{ height: com.height || "200px" }}>
          <Map layer={layer} configuration={configuration} />
        </div>
      );
    case "videopreview":
      return (
        <div className={c.map} style={{ height: com.height || "200px" }}>
          <VideoPreview layer={layer} configuration={configuration} />
        </div>
      );
    case "themepreview":
      return <ThemePreview configuration={configuration} />;
    case "defaulttooldropdown":
      let tools = configuration?.tools || null;
      tools = tools
        .filter((tool) => {
          return (
            tool?.separatedTool !== true &&
            tool?.separatedTool !== "custom" &&
            tool?.on !== false
          );
        })
        .map((tool) => tool.name);

      tools.unshift("None");

      inner = (
        <FormControl className={c.dropdown} variant="filled" size="small">
          <InputLabel>{com.name}</InputLabel>
          <Select
            disabled={disabled || isDisabled}
            value={value || configured(tools[0])}
            onChange={(e) => {
              if (!isDisabled) {
                updateConfiguration(
                  forceField || com.field,
                  e.target.value,
                  layer
                );
              }
            }}
          >
            {tools.map((o) => {
              return (
                <MenuItem key={o} value={o}>
                  {typeof o === "string" ? o.toUpperCase() : o}
                </MenuItem>
              );
            })}
          </Select>
        </FormControl>
      );
      return (
        <div style={isDisabled ? { opacity: 0.5 } : {}}>
          {inlineHelp ? (
            <>
              {inner}
              <div
                className={c.subtitle2}
                dangerouslySetInnerHTML={{
                  __html: isDisabled
                    ? `${safeHTML(com.description || "")}<br/><strong>Note:</strong> ${safeHTML(disabledMessage)}`
                    : safeHTML(com.description || ""),
                }}
              ></div>
            </>
          ) : (
            <Tooltip
              title={
                isDisabled
                  ? `${com.description || ""}\n\nNote: ${disabledMessage}`
                  : com.description || ""
              }
              placement="top"
              arrow
            >
              {inner}
            </Tooltip>
          )}
        </div>
      );
    default:
      return null;
  }
};

const makeConfigTabs = (tabs, value, onChange, c) => {
  if (tabs) {
    return (
      <Tabs
        className={c.tabs}
        value={value}
        onChange={(e, v) => {
          onChange(v);
        }}
        variant="scrollable"
        scrollButtons="auto"
        aria-label="scrollable auto tabs example"
      >
        {tabs.map((tab) => (
          <Tab label={tab.name} />
        ))}
      </Tabs>
    );
  }
};

const makeConfig = (
  updateConfiguration,
  config,
  configuration,
  layer,
  tool,
  component,
  c,
  shadowed,
  inlineHelp,
  dispatch
) => {
  const made = [];

  if (config == null || config.rows == null) return made;

  config.rows.forEach((row, idx) => {
    if (row.name) {
      made.push(
        <div
          className={clsx(c.rowTitle, "rowTitle", {
            [c.rowTitleBasic]: !shadowed,
          })}
          key={`${idx}_title`}
        >
          {row.name}
        </div>
      );
      if (row.description) {
        made.push(
          <div
            className={clsx(c.rowDescription)}
            key={`${idx}_desc`}
            dangerouslySetInnerHTML={{ __html: safeHTML(row.description || "") }}
          ></div>
        );
      }
    }
    if (row.subname) {
      made.push(
        <div
          className={clsx(c.rowSubTitle, { [c.rowTitleBasic]: !shadowed })}
          key={`${idx}_title`}
        >
          {row.subname}
        </div>
      );
      if (row.subdescription) {
        made.push(
          <div
            className={clsx(c.rowDescription)}
            key={`${idx}_desc`}
            dangerouslySetInnerHTML={{ __html: safeHTML(row.subdescription || "") }}
          ></div>
        );
      }
    }
    if (row.components) {
      made.push(
        (() => {
          // Build a lookup of defaultChecked for switches to support disableSwitch fallbacks
          const fieldDefaults = {};
          row.components.forEach((com) => {
            if (com.type === "switch" && typeof com.field === "string") {
              fieldDefaults[com.field] = {
                defaultChecked: com.defaultChecked,
              };
            }
          });

          return (
            <Box
              sx={{ flexGrow: 1 }}
              className={clsx(c.row, { [c.rowBasic]: !shadowed })}
              key={idx}
            >
              <Grid
                container
                spacing={4}
                direction="row"
                justifyContent="left"
                alignItems="left"
                style={row.forceHeight ? { height: row.forceHeight } : null}
              >
                {row.components
                  .map((com, idx2) => [com, idx2])
                  .filter(([com]) =>
                    passesShowIf(com, (field) =>
                      getIn(
                        layer == null
                          ? tool == null
                            ? component == null
                              ? configuration
                              : component
                            : tool
                          : layer,
                        field.split("."),
                        undefined
                      )
                    )
                  )
                  // Keyed by where a component is declared, as in an
                  // objectarray's items.
                  .map(([com, idx2]) => {
              return (
                <Grid
                  item
                  xs={com.width || 4}
                  md={com.width || 4}
                  lg={com.width || 4}
                  xl={com.width || 4}
                  key={`${idx}-${idx2}`}
                >
                  {getComponent(
                    com,
                    configuration,
                    layer,
                    tool,
                    component,
                    updateConfiguration,
                    c,
                    inlineHelp,
                    null,
                    null,
                    dispatch,
                    fieldDefaults
                  )}
                </Grid>
              );
                })}
              </Grid>
            </Box>
          );
        })()
      );
    }
  });

  return made;
};

export default function Maker(props) {
  const { config, layer, toolName, componentName, shadowed, inlineHelp } = props;
  const c = useStyles();

  const dispatch = useDispatch();

  const [tabValue, setTabValue] = useState(0);

  const configuration = useSelector((state) => state.core.configuration);

  let tool = null;
  if (toolName) tool = getToolFromConfiguration(toolName, configuration);

  let component = null;
  if (componentName) component = getComponentFromConfiguration(componentName, configuration) || {};

  const updateConfiguration = (
    keyPath,
    value,
    layer,
    returnInstead,
    forceConfig
  ) => {
    const nextConfiguration = JSON.parse(
      JSON.stringify(forceConfig || configuration)
    );

    if (tool != null) {
      updateToolInConfiguration(
        tool.name,
        nextConfiguration,
        keyPath.split("."),
        value
      );
    } else if (componentName != null) {
      updateComponentInConfiguration(
        componentName,
        nextConfiguration,
        keyPath.split("."),
        value
      );
    } else if (layer != null) {
      traverseLayers(nextConfiguration.layers, (l, path, index) => {
        if (layer.uuid === l.uuid) {
          setIn(l, keyPath.split("."), value, true);
        }
      });
    } else {
      setIn(nextConfiguration, keyPath.split("."), value, true);
    }
    if (returnInstead) return nextConfiguration;
    else dispatch(setConfiguration(nextConfiguration));
  };



  return (
    <div
      className={clsx(c.Maker, { [c.shadowed]: shadowed })}
      style={{ height: config.tabs ? "100%" : "unset" }}
    >
      {config.tabs
        ? makeConfigTabs(config.tabs, tabValue, setTabValue, c)
        : null}
      <div className={clsx({ [c.contentTabs]: config.tabs })}>
        {makeConfig(
          updateConfiguration,
          config.tabs ? config.tabs[tabValue] : config,
          configuration,
          layer,
          tool,
          component,
          c,
          shadowed,
          inlineHelp,
          dispatch
        )}
      </div>
    </div>
  );
}

// Helper funcs
function tilePopulateFromX(
  layerType,
  url,
  demTileUrl,
  missionPath,
  throughTileServer,
  cb,
  errorCallback
) {
  // Tile or Data layer
  // input url or demtileurl
  // input mission path
  // sets, minZoom, maxNativeZoom and boundingBox

  if (throughTileServer) {
    if (layerType === "tile") {
      let fullUrl = url;
      if (!isUrlAbsolute(url)) {
        fullUrl = missionPath.replace("config.json", "") + fullUrl;

        if (window.mmgisglobal.IS_DOCKER !== "true") {
          fullUrl = `../../${fullUrl}`;
        }
      }

      fullUrl = `${window.location.origin}/titiler/cog/info?url=${fullUrl}`;

      fetch(fullUrl)
        .then((response) => response.json())
        .then((json) => {
          try {
            const minZoom = json.minzoom;
            const maxNativeZoom = json.maxzoom;

            let boundingBox = ``;
            if (json.bounds != null)
              boundingBox = `${json.bounds[0]},${json.bounds[1]},${json.bounds[2]},${json.bounds[3]}`;
            cb(minZoom, maxNativeZoom, boundingBox);
          } catch (err) {
            errorCallback(err);
          }
        })
        .catch((err) => {
          errorCallback(err);
        });
    }
  } else {
    let xmlPath = false;
    if (layerType === "tile") xmlPath = url;
    else if (layerType === "data") xmlPath = demTileUrl;

    if (xmlPath == false) {
      ///////////////////////////////////////////////////////////////////////////////
      return;
    }

    xmlPath = xmlPath.replace("{z}/{x}/{y}.png", "tilemapresource.xml");
    xmlPath = missionPath.replace("config.json", "") + xmlPath;
    fetch(xmlPath)
      .then((response) => response.text())
      .then((str) => new window.DOMParser().parseFromString(str, "text/xml"))
      .then((xml) => {
        try {
          const tLen = xml.getElementsByTagName("TileSet").length;
          const minZoom =
            xml.getElementsByTagName("TileSet")[0].attributes["order"].value;
          const maxNativeZoom =
            xml.getElementsByTagName("TileSet")[tLen - 1].attributes["order"]
              .value;
          const boundingBox =
            xml.getElementsByTagName("BoundingBox")[0].attributes["minx"]
              .value +
            "," +
            xml.getElementsByTagName("BoundingBox")[0].attributes["miny"]
              .value +
            "," +
            xml.getElementsByTagName("BoundingBox")[0].attributes["maxx"]
              .value +
            "," +
            xml.getElementsByTagName("BoundingBox")[0].attributes["maxy"].value;

          cb(
            parseInt(minZoom),
            parseInt(maxNativeZoom),
            boundingBox.split(",")
          );
        } catch (err) {
          errorCallback(err);
        }
      })
      .catch((err) => {
        errorCallback(err);
      });
  }
}

function projectionPopulateFromX(pathOrUrl, missionPath) {
  return new Promise((resolve, reject) => {
    const isAbsolute = isUrlAbsolute(pathOrUrl);
    const isXmlLike = /tilemapresource\.xml$/i.test(pathOrUrl) || /\.xml$/i.test(pathOrUrl);
    const isEsri = /mapserver/i.test(pathOrUrl);

    let fullUrl = pathOrUrl;
    if (!isAbsolute && !isEsri) {
      fullUrl = missionPath.replace("config.json", "") + fullUrl;
      if (window.mmgisglobal.IS_DOCKER !== "true") {
        fullUrl = `../../${fullUrl}`;
      }
    }

    if (isXmlLike && !isEsri) {
      fetch(fullUrl)
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.text();
        })
        .then((str) => new window.DOMParser().parseFromString(str, "text/xml"))
        .then((xml) => {
          try {
            const bboxEl = xml.getElementsByTagName("BoundingBox")[0];
            const bounds = bboxEl
              ? [
                  parseFloat(bboxEl.getAttribute("minx")),
                  parseFloat(bboxEl.getAttribute("miny")),
                  parseFloat(bboxEl.getAttribute("maxx")),
                  parseFloat(bboxEl.getAttribute("maxy")),
                ]
              : null;

            let origin = null;
            const originEl = xml.getElementsByTagName("Origin")[0];
            if (originEl) {
              origin = [
                parseFloat(originEl.getAttribute("x")),
                parseFloat(originEl.getAttribute("y")),
              ];
            }

            const tileSets = xml.getElementsByTagName("TileSet");
            let reszoomlevel = null;
            let resunitsperpixel = null;
            if (tileSets && tileSets.length > 0) {
              // Prefer order 0 if present; otherwise first
              let chosen = tileSets[0];
              for (let i = 0; i < tileSets.length; i++) {
                const o = parseInt(tileSets[i].getAttribute("order"));
                if (!isNaN(o) && o === 0) {
                  chosen = tileSets[i];
                  break;
                }
              }
              const o = chosen.getAttribute("order");
              const upp = chosen.getAttribute("units-per-pixel");
              if (o != null) reszoomlevel = parseInt(o);
              if (upp != null) resunitsperpixel = parseFloat(upp);
            }

            resolve({ bounds, origin, reszoomlevel, resunitsperpixel });
          } catch (err) {
            reject(err);
          }
        })
        .catch((err) => reject(err));
    } else {
      // Treat as ArcGIS MapServer JSON
      try {
        let url = fullUrl;
        if (!/\?/.test(url)) url += "?f=pjson";
        else if (!/[?&]f=pjson/i.test(url)) url += "&f=pjson";

        fetch(url)
          .then((response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
          })
          .then((json) => {
            try {
              const extent = json.fullExtent || json.initialExtent;
              const bounds = extent
                ? [
                    parseFloat(extent.xmin),
                    parseFloat(extent.ymin),
                    parseFloat(extent.xmax),
                    parseFloat(extent.ymax),
                  ]
                : null;

              let origin = null;
              if (json.tileInfo && json.tileInfo.origin) {
                origin = [
                  parseFloat(json.tileInfo.origin.x),
                  parseFloat(json.tileInfo.origin.y),
                ];
              }

              let reszoomlevel = null;
              let resunitsperpixel = null;
              const lods = json.tileInfo && json.tileInfo.lods;
              if (lods && lods.length > 0) {
                let chosen = lods.find((l) => l.level === 0);
                if (!chosen) {
                  chosen = lods.slice().sort((a, b) => a.level - b.level)[0];
                }
                reszoomlevel = chosen.level;
                resunitsperpixel = chosen.resolution;
              }

              resolve({ bounds, origin, reszoomlevel, resunitsperpixel });
            } catch (err) {
              reject(err);
            }
          })
          .catch((err) => reject(err));
      } catch (err) {
        reject(err);
      }
    }
  });
}
