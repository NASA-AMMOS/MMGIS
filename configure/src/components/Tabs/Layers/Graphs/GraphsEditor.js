import React, { useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { makeStyles } from "@mui/styles";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Button,
  Checkbox,
  Chip,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import CloseIcon from "@mui/icons-material/Close";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

import {
  GRAPH_TYPE_OPTIONS,
  GRAPH_TYPE_SCHEMAS,
  SCOPE_LABELS,
  SOURCE_LABELS,
  TEMPORAL_OPTIONS,
} from "./graphTypeSchemas";

const useStyles = makeStyles((theme) => ({
  root: {
    display: "grid",
    gridTemplateColumns: "290px 1fr",
    gap: "20px",
    alignItems: "start",
    [theme.breakpoints.down("md")]: {
      gridTemplateColumns: "1fr",
    },
  },
  sidebar: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  sectionLabel: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    color: theme.palette.swatches.p[12],
    fontSize: "12px !important",
    fontWeight: "bold !important",
    letterSpacing: "0.5px !important",
    textTransform: "uppercase",
    marginBottom: "4px",
  },
  addBtn: {
    background: `${theme.palette.swatches.p[0]} !important`,
    color: `${theme.palette.swatches.grey[150]} !important`,
    fontWeight: "bold !important",
  },
  listItem: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "8px 10px",
    background: theme.palette.swatches.grey[900],
    border: `1px solid ${theme.palette.swatches.grey[800]}`,
    borderLeft: `4px solid ${theme.palette.swatches.grey[800]}`,
    cursor: "pointer",
    "&:hover": {
      background: theme.palette.swatches.grey[850],
    },
  },
  listItemActive: {
    background: theme.palette.swatches.grey[1000],
    borderColor: theme.palette.swatches.grey[150],
    borderLeft: `4px solid ${theme.palette.swatches.p[0]}`,
  },
  listItemTitle: {
    fontSize: "13px !important",
    fontWeight: "bold !important",
    color: theme.palette.swatches.grey[0],
  },
  listItemMeta: {
    fontSize: "11px !important",
    color: theme.palette.swatches.grey[400],
    textTransform: "uppercase",
    letterSpacing: "0.4px",
  },
  itemActions: {
    display: "flex",
    alignItems: "center",
    flexShrink: 0,
  },
  editor: {
    border: `1px solid ${theme.palette.swatches.grey[800]}`,
    background: theme.palette.swatches.grey[950],
    padding: "16px 18px",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
  },
  grid2: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "12px",
    [theme.breakpoints.down("sm")]: {
      gridTemplateColumns: "1fr",
    },
  },
  grid3: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr 1fr",
    gap: "12px",
    [theme.breakpoints.down("sm")]: {
      gridTemplateColumns: "1fr",
    },
  },
  banner: {
    background: theme.palette.swatches.grey[850],
    borderLeft: `3px solid ${theme.palette.active.main}`,
    padding: "8px 12px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    flexWrap: "wrap",
  },
  badgeCompare: {
    background: theme.palette.swatches.p[11],
    color: "#ffffff",
    fontSize: "10px",
    fontWeight: "bold",
    padding: "2px 6px",
    letterSpacing: "0.5px",
    textTransform: "uppercase",
  },
  badgeSingle: {
    background: theme.palette.swatches.grey[400],
    color: "#ffffff",
    fontSize: "10px",
    fontWeight: "bold",
    padding: "2px 6px",
    letterSpacing: "0.5px",
    textTransform: "uppercase",
  },
  switchesRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "12px",
    borderTop: `1px solid ${theme.palette.swatches.grey[800]}`,
    paddingTop: "10px",
  },
  emptyState: {
    border: `1px dashed ${theme.palette.swatches.grey[700]}`,
    background: theme.palette.swatches.grey[950],
    padding: "24px",
    textAlign: "center",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "10px",
  },
}));

function makeDefaultGraph(index) {
  return {
    id: `graph-${Date.now()}-${index}`,
    title: `Graph ${index + 1}`,
    chartType: "scatter",
    source: "geojson",
    scope: "layer",
    temporalMode: "none",
    dimOthers: true,
    highlightOnHover: true,
    panOnClick: false,
    enableBrush: false,
  };
}

function formatCsvValue(val) {
  if (Array.isArray(val)) return val.join(", ");
  return val == null ? "" : String(val);
}

function parseCsvValue(str) {
  const parts = String(str || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : undefined;
}

function collectOtherFeatureLayers(layers, currentUuid, currentName, out = []) {
  if (!Array.isArray(layers)) return out;
  for (const l of layers) {
    if (!l || typeof l !== "object") continue;
    if (
      ["vector", "vectortile", "query"].includes(l.type) &&
      l.uuid !== currentUuid &&
      l.name !== currentName
    ) {
      out.push({
        name: l.name,
        displayName: l.display_name || l.name,
      });
    }
    if (Array.isArray(l.sublayers) && l.sublayers.length > 0) {
      collectOtherFeatureLayers(l.sublayers, currentUuid, currentName, out);
    }
  }
  return out;
}

export default function GraphsEditor({ layer, updateConfiguration }) {
  const c = useStyles();
  const configuration = useSelector((state) => state.core.configuration);

  const otherFeatureLayers = useMemo(
    () =>
      collectOtherFeatureLayers(
        configuration?.layers,
        layer?.uuid,
        layer?.name
      ),
    [configuration?.layers, layer?.uuid, layer?.name]
  );

  const graphs = useMemo(() => {
    const raw = layer?.variables?.graphs;
    return Array.isArray(raw) ? raw : [];
  }, [layer]);

  const legacyInteractionGraph = layer?.variables?.interactions?.viewerGraph;
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [jsonError, setJsonError] = useState(null);
  const [csvDrafts, setCsvDrafts] = useState({});

  const safeIndex =
    graphs.length === 0 ? -1 : Math.min(selectedIndex, graphs.length - 1);
  const selected = safeIndex >= 0 ? graphs[safeIndex] : null;
  const schema = selected
    ? GRAPH_TYPE_SCHEMAS[selected.chartType] || GRAPH_TYPE_SCHEMAS.scatter
    : null;

  const commitGraphs = (nextGraphs) => {
    updateConfiguration(
      "variables.graphs",
      nextGraphs.length > 0 ? nextGraphs : [],
      layer
    );
  };

  const handleAddGraph = () => {
    const next = [...graphs, makeDefaultGraph(graphs.length)];
    commitGraphs(next);
    setSelectedIndex(next.length - 1);
  };

  const handleMigrateLegacy = () => {
    if (!legacyInteractionGraph || typeof legacyInteractionGraph !== "object") {
      return;
    }
    const migrated = {
      id: `graph-${Date.now()}`,
      title: legacyInteractionGraph.title || "Migrated Graph",
      chartType: legacyInteractionGraph.chartType || "scatter",
      source: legacyInteractionGraph.source || "geojson",
      scope: legacyInteractionGraph.scope || "layer",
      temporalMode: legacyInteractionGraph.temporalMode || "none",
      ...legacyInteractionGraph,
    };
    const next = [...graphs, migrated];
    commitGraphs(next);
    setSelectedIndex(next.length - 1);
  };

  const handleDuplicate = (idx, e) => {
    e.stopPropagation();
    const orig = graphs[idx];
    if (!orig) return;
    const copy = {
      ...JSON.parse(JSON.stringify(orig)),
      id: `graph-${Date.now()}`,
      title: `${orig.title || "Graph"} (Copy)`,
    };
    const next = [...graphs];
    next.splice(idx + 1, 0, copy);
    commitGraphs(next);
    setSelectedIndex(idx + 1);
  };

  const handleMove = (idx, delta, e) => {
    e.stopPropagation();
    const target = idx + delta;
    if (target < 0 || target >= graphs.length) return;
    const next = [...graphs];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    commitGraphs(next);
    setSelectedIndex(target);
  };

  const handleDelete = (idx, e) => {
    e.stopPropagation();
    const next = graphs.filter((_, i) => i !== idx);
    commitGraphs(next);
    setSelectedIndex(Math.max(0, Math.min(safeIndex, next.length - 1)));
  };

  const patchSelected = (patch) => {
    if (safeIndex < 0) return;
    const next = graphs.map((g, i) =>
      i === safeIndex ? { ...g, ...patch } : g
    );
    commitGraphs(next);
  };

  const handleChartTypeChange = (nextType) => {
    const nextSchema =
      GRAPH_TYPE_SCHEMAS[nextType] || GRAPH_TYPE_SCHEMAS.scatter;
    const patch = { chartType: nextType };
    if (!nextSchema.supportedSources.includes(selected.source)) {
      patch.source = nextSchema.supportedSources[0];
    }
    if (!nextSchema.supportedScopes.includes(selected.scope)) {
      patch.scope = nextSchema.defaultScope || nextSchema.supportedScopes[0];
    }
    patchSelected(patch);
  };

  const handleJsonField = (key, rawText) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setJsonError(null);
      patchSelected({ [key]: undefined });
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      setJsonError(null);
      patchSelected({ [key]: parsed });
    } catch (err) {
      setJsonError(`${key}: ${err.message}`);
    }
  };

  return (
    <div className={c.root}>
      {/* Left: Configured Graphs List */}
      <div className={c.sidebar}>
        <div className={c.sectionLabel}>
          <span>Configured Graphs ({graphs.length})</span>
          <Button
            size="small"
            variant="contained"
            className={c.addBtn}
            startIcon={<AddIcon fontSize="small" />}
            onClick={handleAddGraph}
          >
            Add Graph
          </Button>
        </div>

        {graphs.map((g, idx) => {
          const itemSchema = GRAPH_TYPE_SCHEMAS[g.chartType];
          return (
            <div
              key={g.id || idx}
              className={`${c.listItem} ${
                idx === safeIndex ? c.listItemActive : ""
              }`}
              onClick={() => setSelectedIndex(idx)}
            >
              <div style={{ minWidth: 0 }}>
                <Typography className={c.listItemTitle} noWrap>
                  {g.title || `Graph ${idx + 1}`}
                </Typography>
                <Typography className={c.listItemMeta} noWrap>
                  {(itemSchema && itemSchema.label) || g.chartType || "scatter"}{" "}
                  · {g.scope || "layer"}
                </Typography>
              </div>
              <div className={c.itemActions}>
                <Tooltip title="Move Up">
                  <span>
                    <IconButton
                      size="small"
                      disabled={idx === 0}
                      onClick={(e) => handleMove(idx, -1, e)}
                    >
                      <ArrowUpwardIcon fontSize="inherit" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title="Move Down">
                  <span>
                    <IconButton
                      size="small"
                      disabled={idx === graphs.length - 1}
                      onClick={(e) => handleMove(idx, 1, e)}
                    >
                      <ArrowDownwardIcon fontSize="inherit" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title="Duplicate">
                  <IconButton
                    size="small"
                    onClick={(e) => handleDuplicate(idx, e)}
                  >
                    <ContentCopyIcon fontSize="inherit" />
                  </IconButton>
                </Tooltip>
                <Tooltip title="Remove">
                  <IconButton
                    size="small"
                    onClick={(e) => handleDelete(idx, e)}
                  >
                    <CloseIcon fontSize="inherit" />
                  </IconButton>
                </Tooltip>
              </div>
            </div>
          );
        })}

        {graphs.length === 0 && legacyInteractionGraph && (
          <Alert
            severity="info"
            action={
              <Button size="small" onClick={handleMigrateLegacy}>
                Import
              </Button>
            }
          >
            Found a legacy <code>viewerGraph</code> interaction config.
          </Alert>
        )}

        <Alert severity="info" variant="outlined" style={{ fontSize: "11.5px" }}>
          List order sets the default Viewer tab order (and default 2-Pane
          split pair); users can also drag-reorder tabs in the Viewer. Graphs
          auto-load for <strong>Layer</strong> / <strong>Viewport</strong>{" "}
          scopes without manual Interactions wiring.
        </Alert>
      </div>

      {/* Right: Schema-Driven Graph Form */}
      {!selected || !schema ? (
        <div className={c.emptyState}>
          <Typography variant="body2">
            No graphs configured on this layer yet.
          </Typography>
          <Button
            variant="contained"
            className={c.addBtn}
            startIcon={<AddIcon />}
            onClick={handleAddGraph}
          >
            Add First Graph
          </Button>
        </div>
      ) : (
        <div className={c.editor}>
          <div className={c.sectionLabel}>
            <span>Graph Definition</span>
            <span style={{ fontFamily: "monospace", textTransform: "none" }}>
              types/{schema.id}/{schema.id}.json
            </span>
          </div>

          <div className={c.grid2}>
            <TextField
              label="Graph Title"
              size="small"
              variant="filled"
              value={selected.title || ""}
              onChange={(e) => patchSelected({ title: e.target.value })}
            />
            <FormControl size="small" variant="filled">
              <InputLabel>Chart Type</InputLabel>
              <Select
                value={selected.chartType || "scatter"}
                onChange={(e) => handleChartTypeChange(e.target.value)}
              >
                {GRAPH_TYPE_OPTIONS.map((opt) => (
                  <MenuItem key={opt.id} value={opt.id}>
                    {opt.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </div>

          <div className={c.banner}>
            <Typography variant="caption" style={{ color: "#1d1f20" }}>
              {schema.description}
            </Typography>
            <span
              className={
                schema.supportsComparison ? c.badgeCompare : c.badgeSingle
              }
            >
              {schema.supportsComparison ? "Supports + Pin Compare" : "Single View"}
            </span>
          </div>

          <div className={c.grid3}>
            <FormControl size="small" variant="filled">
              <InputLabel>Data Source</InputLabel>
              <Select
                value={selected.source || schema.supportedSources[0]}
                onChange={(e) => patchSelected({ source: e.target.value })}
              >
                {schema.supportedSources.map((src) => (
                  <MenuItem key={src} value={src}>
                    {SOURCE_LABELS[src] || src}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl size="small" variant="filled">
              <InputLabel>Selection Scope</InputLabel>
              <Select
                value={selected.scope || schema.defaultScope || "layer"}
                onChange={(e) => patchSelected({ scope: e.target.value })}
              >
                {schema.supportedScopes.map((sc) => (
                  <MenuItem key={sc} value={sc}>
                    {SCOPE_LABELS[sc] || sc}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl size="small" variant="filled">
              <InputLabel>Temporal Mode</InputLabel>
              <Select
                value={selected.temporalMode || "none"}
                onChange={(e) =>
                  patchSelected({ temporalMode: e.target.value })
                }
              >
                {TEMPORAL_OPTIONS.map((t) => (
                  <MenuItem key={t.value} value={t.value}>
                    {t.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </div>

          {(selected.source === "dataset" ||
            selected.source === "geodataset") && (
            <div className={c.grid2}>
              <TextField
                label={
                  selected.source === "dataset"
                    ? "Dataset Name"
                    : "Geodataset Name"
                }
                size="small"
                variant="filled"
                value={
                  selected.source === "dataset"
                    ? selected.dataset || selected.datasetName || ""
                    : selected.geodataset || selected.geodatasetName || ""
                }
                onChange={(e) =>
                  patchSelected(
                    selected.source === "dataset"
                      ? { dataset: e.target.value, datasetName: undefined }
                      : {
                          geodataset: e.target.value,
                          geodatasetName: undefined,
                        }
                  )
                }
              />
              <TextField
                label="Join Key Field (optional)"
                size="small"
                variant="filled"
                placeholder="e.g. station_id"
                value={selected.joinKey || ""}
                onChange={(e) => patchSelected({ joinKey: e.target.value })}
              />
            </div>
          )}

          <div className={c.sectionLabel}>
            <span>{schema.label} Fields</span>
          </div>

          <div className={c.grid2}>
            {schema.fields.map((field) => {
              const val = selected[field.key];
              if (field.type === "checkbox") {
                return (
                  <FormControlLabel
                    key={field.key}
                    control={
                      <Checkbox
                        size="small"
                        checked={Boolean(val)}
                        onChange={(e) =>
                          patchSelected({ [field.key]: e.target.checked })
                        }
                      />
                    }
                    label={field.label}
                  />
                );
              }
              if (field.type === "select") {
                return (
                  <FormControl key={field.key} size="small" variant="filled">
                    <InputLabel>{field.label}</InputLabel>
                    <Select
                      value={val || ""}
                      onChange={(e) =>
                        patchSelected({
                          [field.key]: e.target.value || undefined,
                        })
                      }
                    >
                      {(field.options || []).map((opt) => (
                        <MenuItem key={opt || "__empty"} value={opt}>
                          {opt || "(default)"}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                );
              }
              if (field.type === "csv") {
                const draftKey = `${safeIndex}:${field.key}`;
                const displayVal =
                  Object.prototype.hasOwnProperty.call(csvDrafts, draftKey)
                    ? csvDrafts[draftKey]
                    : formatCsvValue(val);
                return (
                  <TextField
                    key={field.key}
                    label={field.label}
                    size="small"
                    variant="filled"
                    placeholder={field.placeholder || ""}
                    value={displayVal}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCsvDrafts((prev) => ({ ...prev, [draftKey]: raw }));
                    }}
                    onBlur={(e) => {
                      const raw = e.target.value;
                      patchSelected({
                        [field.key]: parseCsvValue(raw),
                      });
                      setCsvDrafts((prev) => {
                        const next = { ...prev };
                        delete next[draftKey];
                        return next;
                      });
                    }}
                  />
                );
              }
              if (field.type === "number") {
                return (
                  <TextField
                    key={field.key}
                    label={field.label}
                    type="number"
                    size="small"
                    variant="filled"
                    placeholder={field.placeholder || ""}
                    value={val == null ? "" : val}
                    onChange={(e) => {
                      const raw = e.target.value;
                      patchSelected({
                        [field.key]: raw === "" ? undefined : Number(raw),
                      });
                    }}
                  />
                );
              }
              return (
                <TextField
                  key={field.key}
                  label={field.label}
                  size="small"
                  variant="filled"
                  placeholder={field.placeholder || ""}
                  value={val || ""}
                  onChange={(e) =>
                    patchSelected({ [field.key]: e.target.value })
                  }
                />
              );
            })}
          </div>

          {schema.supportsComparison && (
            <>
              <div className={c.sectionLabel}>
                <span>Overlay Datasets / Multi-Layer Comparison</span>
                <span style={{ textTransform: "none", fontWeight: 400 }}>
                  Plotted in distinct colors on the same chart
                </span>
              </div>
              <FormControl size="small" variant="filled" fullWidth>
                <InputLabel>Overlay Layers (optional)</InputLabel>
                <Select
                  multiple
                  value={
                    Array.isArray(selected.overlayLayers)
                      ? selected.overlayLayers
                      : []
                  }
                  onChange={(e) => {
                    const next = Array.isArray(e.target.value)
                      ? e.target.value.filter(Boolean)
                      : [];
                    patchSelected({
                      overlayLayers: next.length > 0 ? next : undefined,
                    });
                  }}
                  renderValue={(vals) => (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {vals.map((v) => {
                        const match = otherFeatureLayers.find(
                          (l) => l.name === v
                        );
                        return (
                          <Chip
                            key={v}
                            size="small"
                            label={match ? match.displayName : v}
                          />
                        );
                      })}
                    </div>
                  )}
                >
                  {otherFeatureLayers.length === 0 ? (
                    <MenuItem disabled value="">
                      No other vector/query layers in this mission
                    </MenuItem>
                  ) : (
                    otherFeatureLayers.map((l) => {
                      const checked = Array.isArray(selected.overlayLayers)
                        ? selected.overlayLayers.includes(l.name)
                        : false;
                      return (
                        <MenuItem key={l.name} value={l.name}>
                          <Checkbox size="small" checked={checked} />
                          <ListItemText primary={l.displayName} />
                        </MenuItem>
                      );
                    })
                  )}
                </Select>
              </FormControl>
            </>
          )}

          <div className={c.switchesRow}>
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={selected.dimOthers !== false}
                  onChange={(e) =>
                    patchSelected({ dimOthers: e.target.checked })
                  }
                />
              }
              label="Dim unmatched on map"
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={Boolean(selected.panOnClick)}
                  onChange={(e) =>
                    patchSelected({ panOnClick: e.target.checked })
                  }
                />
              }
              label="Pan map on click"
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={selected.highlightOnHover !== false}
                  onChange={(e) =>
                    patchSelected({ highlightOnHover: e.target.checked })
                  }
                />
              }
              label="Highlight on hover"
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={Boolean(selected.enableBrush)}
                  onChange={(e) =>
                    patchSelected({ enableBrush: e.target.checked })
                  }
                />
              }
              label="Enable brush selection"
            />
          </div>

          <Accordion variant="outlined" disableGutters>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="caption" style={{ fontWeight: "bold" }}>
                ADVANCED: FIELD UNITS &amp; ECHARTS OVERRIDES (JSON)
              </Typography>
            </AccordionSummary>
            <AccordionDetails
              style={{ display: "flex", flexDirection: "column", gap: "10px" }}
            >
              {jsonError && <Alert severity="error">{jsonError}</Alert>}
              <TextField
                label='Field Units JSON (e.g. {"depth_m":"m","temp_c":"°C"})'
                size="small"
                variant="filled"
                multiline
                minRows={2}
                defaultValue={
                  selected.units ? JSON.stringify(selected.units, null, 2) : ""
                }
                key={`units-${selected.id || safeIndex}`}
                onBlur={(e) => handleJsonField("units", e.target.value)}
              />
              <TextField
                label="ECharts Option Overrides JSON (merged into option)"
                size="small"
                variant="filled"
                multiline
                minRows={3}
                defaultValue={
                  selected.echartsOverrides
                    ? JSON.stringify(selected.echartsOverrides, null, 2)
                    : ""
                }
                key={`ovr-${selected.id || safeIndex}`}
                onBlur={(e) =>
                  handleJsonField("echartsOverrides", e.target.value)
                }
              />
            </AccordionDetails>
          </Accordion>
        </div>
      )}
    </div>
  );
}
