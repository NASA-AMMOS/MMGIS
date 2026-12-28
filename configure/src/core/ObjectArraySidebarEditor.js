import React, { useState, useEffect, useRef } from "react";
import { makeStyles } from "@mui/styles";

import Box from "@mui/material/Box";
import Grid from "@mui/material/Grid";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Chip from "@mui/material/Chip";

import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import UndoIcon from "@mui/icons-material/Undo";

import { safeHTML } from "./Sanitize";

// Note: Configure's light theme defines swatches.grey on an inverted scale:
// grey[100] = #1d1f20 (near-black text), grey[400] = #555 (secondary text),
// grey[800] = #dcdcdc (borders), grey[900] = #f4f5f5 / grey[950] = #f8f9fa / grey[1000] = #ffffff (light surfaces).
const useStyles = makeStyles((theme) => ({
  root: {
    display: "flex",
    gap: "18px",
    minHeight: "420px",
    width: "100%",
    marginTop: "6px",
    alignItems: "flex-start",
    [theme.breakpoints.down("md")]: {
      flexDirection: "column",
    },
  },
  sidebar: {
    width: "280px",
    flexShrink: 0,
    position: "sticky",
    top: "0px",
    maxHeight: "calc(100vh - 220px)",
    display: "flex",
    flexDirection: "column",
    borderRight: `1px solid ${theme.palette.swatches?.grey?.[800] || "#dcdcdc"}`,
    paddingRight: "14px",
    [theme.breakpoints.down("md")]: {
      width: "100%",
      position: "static",
      maxHeight: "none",
      borderRight: "none",
      borderBottom: `1px solid ${theme.palette.swatches?.grey?.[800] || "#dcdcdc"}`,
      paddingRight: 0,
      paddingBottom: "14px",
    },
  },
  sidebarHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    marginBottom: "8px",
  },
  sidebarTitle: {
    fontSize: "12px",
    fontWeight: 700,
    letterSpacing: "0.5px",
    textTransform: "uppercase",
    color: theme.palette.swatches?.grey?.[300] || "#3a3e40",
    whiteSpace: "nowrap",
  },
  addBtn: {
    minWidth: "auto !important",
    padding: "4px 10px !important",
    fontSize: "12px !important",
    textTransform: "none !important",
    whiteSpace: "nowrap !important",
    flexShrink: 0,
  },
  infoBlurb: {
    marginBottom: "10px",
    padding: "8px 10px",
    borderRadius: "4px",
    fontSize: "12px",
    lineHeight: 1.4,
    color: theme.palette.swatches?.grey?.[400] || "#555",
    background: theme.palette.swatches?.grey?.[900] || "#f4f5f5",
    border: `1px solid ${theme.palette.swatches?.grey?.[800] || "#dcdcdc"}`,
  },
  undoBanner: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    marginBottom: "8px",
    padding: "6px 10px",
    borderRadius: "4px",
    fontSize: "12px",
    color: theme.palette.swatches?.grey?.[200] || "#222",
    background: theme.palette.swatches?.grey?.[850] || "#efefef",
    border: `1px solid ${theme.palette.swatches?.grey?.[700] || "#ccc"}`,
  },
  list: {
    flex: 1,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    paddingRight: "2px",
  },
  listItem: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    padding: "8px 10px",
    borderRadius: "5px",
    border: `1px solid ${theme.palette.swatches?.grey?.[800] || "#dcdcdc"}`,
    background: theme.palette.swatches?.grey?.[950] || "#f8f9fa",
    color: theme.palette.swatches?.grey?.[100] || "#1d1f20",
    cursor: "pointer",
    transition: "background 0.12s ease, border-color 0.12s ease",
    "&:hover": {
      background: theme.palette.swatches?.grey?.[900] || "#f0f2f4",
    },
  },
  listItemDisabled: {
    opacity: 0.62,
  },
  listItemSelected: {
    borderColor: `${theme.palette.accent?.main || "#08aeea"} !important`,
    borderLeftWidth: "3px !important",
    background: `${theme.palette.swatches?.grey?.[1000] || "#ffffff"} !important`,
    boxShadow: "0 1px 4px rgba(0, 0, 0, 0.08)",
  },
  selectButton: {
    display: "flex",
    alignItems: "center",
    width: "100%",
    padding: 0,
    margin: 0,
    border: "none",
    background: "transparent",
    textAlign: "left",
    cursor: "pointer",
    color: "inherit",
    font: "inherit",
    borderRadius: "3px",
    "&:focus-visible": {
      outline: `2px solid ${theme.palette.accent?.main || "#08aeea"}`,
      outlineOffset: "2px",
    },
  },
  listItemTitle: {
    fontSize: "13px",
    fontWeight: 600,
    color: theme.palette.swatches?.grey?.[100] || "#1d1f20",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    flex: 1,
  },
  listItemIndex: {
    fontSize: "11px",
    color: theme.palette.swatches?.grey?.[400] || "#666",
    marginRight: "6px",
    fontFamily: "monospace",
  },
  listItemFooter: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
    flexWrap: "wrap",
  },
  listItemMeta: {
    display: "flex",
    flexWrap: "wrap",
    gap: "4px",
    flex: 1,
    minWidth: 0,
  },
  metaChip: {
    height: "18px !important",
    fontSize: "10px !important",
    color: `${theme.palette.swatches?.grey?.[300] || "#3a3e40"} !important`,
    borderColor: `${theme.palette.swatches?.grey?.[700] || "#c4c4c4"} !important`,
    background: `${theme.palette.swatches?.grey?.[1000] || "#ffffff"} !important`,
    "& .MuiChip-label": {
      padding: "0 6px !important",
    },
  },
  offChip: {
    height: "18px !important",
    fontSize: "10px !important",
    fontWeight: 600,
    color: `${theme.palette.swatches?.grey?.[400] || "#555"} !important`,
    borderColor: `${theme.palette.swatches?.grey?.[600] || "#aaa"} !important`,
    "& .MuiChip-label": {
      padding: "0 6px !important",
    },
  },
  listItemActions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: "1px",
    flexShrink: 0,
  },
  actionIcon: {
    padding: "3px !important",
    color: `${theme.palette.swatches?.grey?.[300] || "#3a3e40"} !important`,
    "&.Mui-disabled": {
      color: `${theme.palette.swatches?.grey?.[700] || "#bdbdbd"} !important`,
    },
  },
  detail: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
  },
  detailHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    paddingBottom: "10px",
    marginBottom: "12px",
  },
  detailTitle: {
    fontSize: "18px",
    fontWeight: 700,
    letterSpacing: "-0.01em",
    lineHeight: 1.3,
    color: theme.palette.swatches?.grey?.[100] || "#1d1f20",
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  detailIndexBadge: {
    fontSize: "12px",
    fontWeight: 700,
    fontFamily: "monospace",
    padding: "2px 7px",
    borderRadius: "4px",
    background: theme.palette.swatches?.grey?.[850] || "#ebebeb",
    color: theme.palette.swatches?.grey?.[300] || "#3a3e40",
    border: `1px solid ${theme.palette.swatches?.grey?.[750] || "#d4d4d4"}`,
  },
  detailCard: {
    background: theme.palette.swatches?.grey?.[950] || "#f8f9fa",
    border: `1px solid ${theme.palette.swatches?.grey?.[800] || "#dcdcdc"}`,
    borderRadius: "6px",
    padding: "16px 18px",
  },
  emptyState: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: "36px 20px",
    textAlign: "center",
    gap: "10px",
    color: theme.palette.swatches?.grey?.[400] || "#555",
    background: theme.palette.swatches?.grey?.[950] || "#f8f9fa",
    border: `1px dashed ${theme.palette.swatches?.grey?.[700] || "#ccc"}`,
    borderRadius: "6px",
  },
  accRoot: {
    width: "100%",
    border: `1px solid ${theme.palette.swatches?.grey?.[800] || "#dcdcdc"}`,
    borderRadius: "6px",
    padding: "12px 14px",
    background: theme.palette.swatches?.grey?.[900] || "#f4f5f5",
    color: theme.palette.swatches?.grey?.[100] || "#1d1f20",
  },
  accHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    marginBottom: "10px",
  },
  accTitle: {
    fontSize: "13px",
    fontWeight: 600,
    color: theme.palette.swatches?.grey?.[100] || "#1d1f20",
  },
  accDesc: {
    fontSize: "12px",
    color: theme.palette.swatches?.grey?.[400] || "#555",
    marginTop: "2px",
  },
  accRow: {
    border: `1px solid ${theme.palette.swatches?.grey?.[800] || "#dcdcdc"}`,
    borderRadius: "4px",
    marginBottom: "6px",
    background: theme.palette.swatches?.grey?.[1000] || "#ffffff",
    // Do NOT set overflow: hidden here — ColorButton ChromePicker overflows downward.
  },
  accRowOpen: {
    borderLeft: `3px solid ${theme.palette.accent?.main || "#08aeea"}`,
  },
  accSummary: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    padding: "4px 8px",
    borderRadius: "4px",
    "&:hover": {
      background: theme.palette.swatches?.grey?.[950] || "#f8f9fa",
    },
  },
  accSummaryLeft: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    minWidth: 0,
    flex: 1,
    padding: "3px 2px",
    margin: 0,
    border: "none",
    background: "transparent",
    textAlign: "left",
    cursor: "pointer",
    color: "inherit",
    font: "inherit",
    borderRadius: "3px",
    "&:focus-visible": {
      outline: `2px solid ${theme.palette.accent?.main || "#08aeea"}`,
      outlineOffset: "2px",
    },
  },
  accBody: {
    padding: "12px",
    borderTop: `1px solid ${theme.palette.swatches?.grey?.[800] || "#dcdcdc"}`,
    background: theme.palette.swatches?.grey?.[1000] || "#ffffff",
    borderBottomLeftRadius: "4px",
    borderBottomRightRadius: "4px",
  },
  accSwatch: {
    width: "13px",
    height: "13px",
    borderRadius: "3px",
    border: "1px solid rgba(0, 0, 0, 0.25)",
    flexShrink: 0,
  },
}));

const META_LABELS = {
  geojson: "GeoJSON",
  dataset: "Dataset",
  geodataset: "Geodataset",
  imageOverlay: "Image Overlay",
  boxplot: "Box Plot",
  layer: "Layer",
  viewport: "Viewport",
  feature: "Feature",
};

function formatMetaValue(val) {
  const s = String(val);
  return META_LABELS[s] || s;
}

function getSwatchColor(item) {
  if (!item || typeof item !== "object") return null;
  for (const key of ["color", "fillColor", "strokeColor", "strokecolor"]) {
    const raw = item[key];
    if (typeof raw !== "string") continue;
    const v = raw.trim();
    if (
      /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) ||
      /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)$/i.test(
        v
      )
    ) {
      return v;
    }
  }
  return null;
}

/**
 * Generic master-detail sidebar editor for `objectarray` metaconfig entries
 * that declare `"layout": "sidebar"`.
 */
export default function ObjectArraySidebarEditor({
  com,
  items,
  itemValue,
  passesShowIf,
  renderField,
  onAdd,
  onRemove,
  onRestore,
  onClone,
  onMove,
}) {
  const c = useStyles();
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [lastDeleted, setLastDeleted] = useState(null);
  const detailRef = useRef(null);

  useEffect(() => {
    if (items.length === 0) {
      if (selectedIdx !== 0) setSelectedIdx(0);
    } else if (selectedIdx >= items.length) {
      setSelectedIdx(items.length - 1);
    }
  }, [items.length, selectedIdx]);

  const itemNoun = com.itemNoun || "Item";
  const listTitle = com.listTitle || com.name || "Items";
  const addLabel = com.addLabel || `Add ${itemNoun}`;
  const infoText = com.infoBlurb || "";
  const metaFields = Array.isArray(com.itemMetaFields)
    ? com.itemMetaFields
    : [];

  const getItemLabel = (item, idx) => {
    if (item && typeof item === "object") {
      if (com.itemLabelField) {
        const v = itemValue(item, com.itemLabelField);
        if (v != null && String(v).trim() !== "") return String(v);
      }
      for (const fallback of ["title", "name", "label", "id"]) {
        const v = item[fallback];
        if (v != null && String(v).trim() !== "") return String(v);
      }
    }
    return `${itemNoun} ${idx + 1}`;
  };

  const scrollDetailIntoView = () => {
    if (detailRef.current && typeof detailRef.current.scrollIntoView === "function") {
      detailRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  const handleSelect = (idx) => {
    setSelectedIdx(idx);
    scrollDetailIntoView();
  };

  const handleAdd = () => {
    const nextIdx = items.length;
    setLastDeleted(null);
    onAdd();
    setSelectedIdx(nextIdx);
    scrollDetailIntoView();
  };

  const handleClone = (e, idx) => {
    e.stopPropagation();
    setLastDeleted(null);
    onClone(idx);
    setSelectedIdx(idx + 1);
    scrollDetailIntoView();
  };

  const handleMove = (e, idx, delta) => {
    e.stopPropagation();
    const target = idx + delta;
    if (target < 0 || target >= items.length) return;
    onMove(idx, target);
    if (selectedIdx === idx) {
      setSelectedIdx(target);
    } else if (selectedIdx === target) {
      setSelectedIdx(idx);
    }
  };

  const handleRemove = (e, idx) => {
    if (e) e.stopPropagation();
    const removed = items[idx];
    const label = getItemLabel(removed, idx);
    if (removed && typeof onRestore === "function") {
      setLastDeleted({
        item: JSON.parse(JSON.stringify(removed)),
        idx,
        label,
      });
    }
    onRemove(idx);
    if (selectedIdx >= items.length - 1) {
      setSelectedIdx(Math.max(0, items.length - 2));
    } else if (idx < selectedIdx) {
      setSelectedIdx(Math.max(0, selectedIdx - 1));
    }
  };

  const handleUndo = () => {
    if (!lastDeleted || typeof onRestore !== "function") return;
    onRestore(lastDeleted.item, lastDeleted.idx);
    setSelectedIdx(Math.min(lastDeleted.idx, items.length));
    setLastDeleted(null);
  };

  const safeIdx =
    items.length > 0 ? Math.min(selectedIdx, items.length - 1) : -1;
  const selectedItem = safeIdx >= 0 ? items[safeIdx] : null;

  return (
    <Box className={c.root}>
      <Box className={c.sidebar}>
        <Box className={c.sidebarHeader}>
          <Typography className={c.sidebarTitle}>
            {listTitle} ({items.length})
          </Typography>
          <Button
            variant="contained"
            size="small"
            startIcon={<AddIcon fontSize="small" />}
            className={c.addBtn}
            onClick={handleAdd}
          >
            {addLabel}
          </Button>
        </Box>

        {infoText && (
          <Box
            className={c.infoBlurb}
            dangerouslySetInnerHTML={{ __html: safeHTML(infoText) }}
          />
        )}

        {lastDeleted && (
          <Box className={c.undoBanner} role="status">
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              Deleted "{lastDeleted.label}"
            </span>
            <Button
              size="small"
              startIcon={<UndoIcon sx={{ fontSize: 14 }} />}
              onClick={handleUndo}
              sx={{ minWidth: "auto", padding: "1px 6px", fontSize: "11px", textTransform: "none" }}
            >
              Undo
            </Button>
          </Box>
        )}

        <Box className={c.list}>
          {items.map((item, idx) => {
            const isSelected = idx === safeIdx;
            const label = getItemLabel(item, idx);
            const isOff = item && item.enabled === false;
            const swatch = getSwatchColor(item);
            return (
              <Box
                key={idx}
                onClick={() => handleSelect(idx)}
                className={`${c.listItem} ${
                  isSelected ? c.listItemSelected : ""
                } ${isOff ? c.listItemDisabled : ""}`}
              >
                <button
                  type="button"
                  className={c.selectButton}
                  aria-current={isSelected ? "true" : undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSelect(idx);
                  }}
                >
                  {swatch && (
                    <span
                      className={c.accSwatch}
                      style={{ background: swatch, marginRight: "6px" }}
                    />
                  )}
                  <Typography className={c.listItemTitle} title={label}>
                    <span className={c.listItemIndex}>{idx + 1}.</span>
                    {label}
                  </Typography>
                </button>

                <Box className={c.listItemFooter}>
                  <Box className={c.listItemMeta}>
                    {isOff && (
                      <Chip
                        label="Off"
                        size="small"
                        variant="outlined"
                        className={c.offChip}
                      />
                    )}
                    {metaFields.map((mf) => {
                      const val = itemValue(item, mf);
                      if (val == null || String(val).trim() === "") return null;
                      return (
                        <Chip
                          key={mf}
                          label={formatMetaValue(val)}
                          size="small"
                          variant="outlined"
                          className={c.metaChip}
                        />
                      );
                    })}
                  </Box>

                  <Box
                    className={c.listItemActions}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Tooltip title="Move up" placement="top">
                      <span>
                        <IconButton
                          size="small"
                          className={c.actionIcon}
                          disabled={idx === 0}
                          aria-label={`Move ${label} up`}
                          onClick={(e) => handleMove(e, idx, -1)}
                        >
                          <ArrowUpwardIcon sx={{ fontSize: 15 }} />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Move down" placement="top">
                      <span>
                        <IconButton
                          size="small"
                          className={c.actionIcon}
                          disabled={idx === items.length - 1}
                          aria-label={`Move ${label} down`}
                          onClick={(e) => handleMove(e, idx, 1)}
                        >
                          <ArrowDownwardIcon sx={{ fontSize: 15 }} />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Duplicate" placement="top">
                      <IconButton
                        size="small"
                        className={c.actionIcon}
                        aria-label={`Duplicate ${label}`}
                        onClick={(e) => handleClone(e, idx)}
                      >
                        <ContentCopyIcon sx={{ fontSize: 14 }} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Delete" placement="top">
                      <IconButton
                        size="small"
                        className={c.actionIcon}
                        aria-label={`Delete ${label}`}
                        onClick={(e) => handleRemove(e, idx)}
                      >
                        <DeleteOutlineIcon sx={{ fontSize: 15 }} />
                      </IconButton>
                    </Tooltip>
                  </Box>
                </Box>
              </Box>
            );
          })}
        </Box>
      </Box>

      <Box className={c.detail} ref={detailRef}>
        {selectedItem ? (
          <>
            <Box className={c.detailHeader}>
              <Typography component="h3" className={c.detailTitle}>
                <span className={c.detailIndexBadge}>#{safeIdx + 1}</span>
                <span>{getItemLabel(selectedItem, safeIdx)}</span>
              </Typography>
              <Button
                size="small"
                color="error"
                startIcon={<DeleteOutlineIcon fontSize="small" />}
                onClick={(e) => handleRemove(e, safeIdx)}
              >
                Delete
              </Button>
            </Box>
            <Box className={c.detailCard}>
              <Grid
                container
                spacing={3}
                direction="row"
                justifyContent="left"
                alignItems="flex-start"
              >
                {com.object
                  .map((icom, idx2) => [icom, idx2])
                  .filter(([icom]) =>
                    passesShowIf(icom, (field) => itemValue(selectedItem, field))
                  )
                  .map(([icom, idx2]) => (
                    <Grid
                      item
                      xs={12}
                      sm={icom.width >= 12 ? 12 : 6}
                      md={icom.width || 4}
                      lg={icom.width || 4}
                      xl={icom.width || 4}
                      key={`${safeIdx}-${idx2}`}
                    >
                      {renderField(icom, idx2, selectedItem, safeIdx)}
                    </Grid>
                  ))}
              </Grid>
            </Box>
          </>
        ) : (
          <Box className={c.emptyState}>
            <Typography variant="body2">
              {com.emptyText ||
                `No ${itemNoun.toLowerCase()}s configured yet. Click "${addLabel}" in the sidebar to add one.`}
            </Typography>
          </Box>
        )}
      </Box>
    </Box>
  );
}

/**
 * Compact collapsible accordion editor used automatically for nested
 * `objectarray`s (depth >= 1) or any `objectarray` declaring
 * `"layout": "accordion"`. Supports reorder, clone, delete, undo, and inline
 * expand without spawning a second nested sidebar.
 */
export function ObjectArrayAccordionEditor({
  com,
  items,
  itemValue,
  passesShowIf,
  renderField,
  onAdd,
  onRemove,
  onRestore,
  onClone,
  onMove,
}) {
  const c = useStyles();
  const [expandedIdx, setExpandedIdx] = useState(0);
  const [lastDeleted, setLastDeleted] = useState(null);

  useEffect(() => {
    if (items.length === 0) {
      if (expandedIdx !== -1) setExpandedIdx(-1);
    } else if (expandedIdx >= items.length) {
      setExpandedIdx(items.length - 1);
    }
  }, [items.length, expandedIdx]);

  const itemNoun = com.itemNoun || "Item";
  const addLabel = com.addLabel || `Add ${itemNoun}`;
  const metaFields = Array.isArray(com.itemMetaFields)
    ? com.itemMetaFields
    : [];

  const getItemLabel = (item, idx) => {
    if (item && typeof item === "object") {
      if (com.itemLabelField) {
        const v = itemValue(item, com.itemLabelField);
        if (v != null && String(v).trim() !== "") return String(v);
      }
      for (const fallback of ["title", "name", "label", "value", "id"]) {
        const v = item[fallback];
        if (v != null && String(v).trim() !== "") return String(v);
      }
    }
    return `${itemNoun} ${idx + 1}`;
  };

  const handleAdd = () => {
    const nextIdx = items.length;
    setLastDeleted(null);
    onAdd();
    setExpandedIdx(nextIdx);
  };

  const handleClone = (e, idx) => {
    e.stopPropagation();
    setLastDeleted(null);
    onClone(idx);
    setExpandedIdx(idx + 1);
  };

  const handleMove = (e, idx, delta) => {
    e.stopPropagation();
    const target = idx + delta;
    if (target < 0 || target >= items.length) return;
    onMove(idx, target);
    if (expandedIdx === idx) setExpandedIdx(target);
    else if (expandedIdx === target) setExpandedIdx(idx);
  };

  const handleRemove = (e, idx) => {
    e.stopPropagation();
    const removed = items[idx];
    const label = getItemLabel(removed, idx);
    if (removed && typeof onRestore === "function") {
      setLastDeleted({
        item: JSON.parse(JSON.stringify(removed)),
        idx,
        label,
      });
    }
    onRemove(idx);
    if (expandedIdx === idx) setExpandedIdx(-1);
    else if (idx < expandedIdx) setExpandedIdx(expandedIdx - 1);
  };

  const handleUndo = () => {
    if (!lastDeleted || typeof onRestore !== "function") return;
    onRestore(lastDeleted.item, lastDeleted.idx);
    setExpandedIdx(Math.min(lastDeleted.idx, items.length));
    setLastDeleted(null);
  };

  return (
    <Box className={c.accRoot}>
      <Box className={c.accHeader}>
        <Box>
          <Typography className={c.accTitle}>
            {com.listTitle || com.name || "Items"} ({items.length})
          </Typography>
          {com.description && (
            <Typography className={c.accDesc}>{com.description}</Typography>
          )}
        </Box>
        <Button
          variant="contained"
          size="small"
          startIcon={<AddIcon fontSize="small" />}
          className={c.addBtn}
          onClick={handleAdd}
        >
          {addLabel}
        </Button>
      </Box>

      {lastDeleted && (
        <Box className={c.undoBanner} role="status">
          <span>Deleted "{lastDeleted.label}"</span>
          <Button
            size="small"
            startIcon={<UndoIcon sx={{ fontSize: 14 }} />}
            onClick={handleUndo}
            sx={{ minWidth: "auto", padding: "1px 6px", fontSize: "11px", textTransform: "none" }}
          >
            Undo
          </Button>
        </Box>
      )}

      {items.length === 0 ? (
        <Typography variant="body2" className={c.accDesc}>
          {com.emptyText ||
            `No ${itemNoun.toLowerCase()}s yet. Click "${addLabel}" to add one.`}
        </Typography>
      ) : (
        items.map((item, idx) => {
          const isOpen = expandedIdx === idx;
          const label = getItemLabel(item, idx);
          const swatch = getSwatchColor(item);
          return (
            <Box
              key={idx}
              className={`${c.accRow} ${isOpen ? c.accRowOpen : ""}`}
            >
              <Box className={c.accSummary}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  className={c.accSummaryLeft}
                  onClick={() => setExpandedIdx(isOpen ? -1 : idx)}
                >
                  {isOpen ? (
                    <ExpandMoreIcon sx={{ fontSize: 16, color: "inherit", opacity: 0.75 }} />
                  ) : (
                    <ChevronRightIcon sx={{ fontSize: 16, color: "inherit", opacity: 0.75 }} />
                  )}
                  {swatch && (
                    <span
                      className={c.accSwatch}
                      style={{ background: swatch }}
                    />
                  )}
                  <Typography className={c.listItemTitle} title={label}>
                    <span className={c.listItemIndex}>{idx + 1}.</span>
                    {label}
                  </Typography>
                  {metaFields.map((mf) => {
                    const val = itemValue(item, mf);
                    if (val == null || String(val).trim() === "") return null;
                    return (
                      <Chip
                        key={mf}
                        label={formatMetaValue(val)}
                        size="small"
                        variant="outlined"
                        className={c.metaChip}
                      />
                    );
                  })}
                </button>
                <Box className={c.listItemActions}>
                  <Tooltip title="Move up" placement="top">
                    <span>
                      <IconButton
                        size="small"
                        className={c.actionIcon}
                        disabled={idx === 0}
                        aria-label={`Move ${label} up`}
                        onClick={(e) => handleMove(e, idx, -1)}
                      >
                        <ArrowUpwardIcon sx={{ fontSize: 15 }} />
                      </IconButton>
                    </span>
                  </Tooltip>
                  <Tooltip title="Move down" placement="top">
                    <span>
                      <IconButton
                        size="small"
                        className={c.actionIcon}
                        disabled={idx === items.length - 1}
                        aria-label={`Move ${label} down`}
                        onClick={(e) => handleMove(e, idx, 1)}
                      >
                        <ArrowDownwardIcon sx={{ fontSize: 15 }} />
                      </IconButton>
                    </span>
                  </Tooltip>
                  <Tooltip title="Duplicate" placement="top">
                    <IconButton
                      size="small"
                      className={c.actionIcon}
                      aria-label={`Duplicate ${label}`}
                      onClick={(e) => handleClone(e, idx)}
                    >
                      <ContentCopyIcon sx={{ fontSize: 14 }} />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Delete" placement="top">
                    <IconButton
                      size="small"
                      className={c.actionIcon}
                      aria-label={`Delete ${label}`}
                      onClick={(e) => handleRemove(e, idx)}
                    >
                      <DeleteOutlineIcon sx={{ fontSize: 15 }} />
                    </IconButton>
                  </Tooltip>
                </Box>
              </Box>
              {isOpen && (
                <Box className={c.accBody}>
                  <Grid
                    container
                    spacing={3}
                    direction="row"
                    justifyContent="left"
                    alignItems="flex-start"
                  >
                    {com.object
                      .map((icom, idx2) => [icom, idx2])
                      .filter(([icom]) =>
                        passesShowIf(icom, (field) => itemValue(item, field))
                      )
                      .map(([icom, idx2]) => (
                        <Grid
                          item
                          xs={12}
                          sm={icom.width >= 12 ? 12 : 6}
                          md={icom.width || 4}
                          lg={icom.width || 4}
                          xl={icom.width || 4}
                          key={`${idx}-${idx2}`}
                        >
                          {renderField(icom, idx2, item, idx)}
                        </Grid>
                      ))}
                  </Grid>
                </Box>
              )}
            </Box>
          );
        })
      )}
    </Box>
  );
}
