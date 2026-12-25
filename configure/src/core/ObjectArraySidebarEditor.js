import React, { useState, useEffect } from "react";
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

import { safeHTML } from "./Sanitize";

const useStyles = makeStyles((theme) => ({
  root: {
    display: "flex",
    gap: "16px",
    minHeight: "420px",
    width: "100%",
    marginTop: "6px",
    alignItems: "stretch",
  },
  sidebar: {
    width: "272px",
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    borderRight: `1px solid ${theme.palette.swatches?.grey?.[300] || "#333"}`,
    paddingRight: "14px",
  },
  sidebarHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    marginBottom: "10px",
  },
  sidebarTitle: {
    fontSize: "13px",
    fontWeight: 600,
    letterSpacing: "0.4px",
    textTransform: "uppercase",
    color: theme.palette.swatches?.grey?.[700] || "#ccc",
  },
  addBtn: {
    minWidth: "auto !important",
    padding: "4px 10px !important",
    fontSize: "12px !important",
    textTransform: "none !important",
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
    borderRadius: "4px",
    cursor: "pointer",
    border: `1px solid ${theme.palette.swatches?.grey?.[300] || "#333"}`,
    background: theme.palette.swatches?.grey?.[100] || "rgba(255,255,255,0.03)",
    transition: "background 0.12s ease, border-color 0.12s ease",
    "&:hover": {
      background:
        theme.palette.swatches?.grey?.[200] || "rgba(255,255,255,0.06)",
    },
  },
  listItemSelected: {
    borderColor: `${theme.palette.accent?.main || "#08aeea"} !important`,
    background: `${
      theme.palette.swatches?.grey?.[200] || "rgba(8,174,234,0.1)"
    } !important`,
  },
  listItemTop: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  },
  listItemTitle: {
    fontSize: "13px",
    fontWeight: 600,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    flex: 1,
  },
  listItemIndex: {
    fontSize: "11px",
    opacity: 0.65,
    marginRight: "6px",
    fontFamily: "monospace",
  },
  listItemMeta: {
    display: "flex",
    flexWrap: "wrap",
    gap: "4px",
  },
  metaChip: {
    height: "18px !important",
    fontSize: "10px !important",
    "& .MuiChip-label": {
      padding: "0 6px !important",
    },
  },
  listItemActions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: "2px",
    marginTop: "2px",
  },
  actionIcon: {
    padding: "3px !important",
  },
  infoBlurb: {
    marginTop: "12px",
    padding: "10px 12px",
    borderRadius: "4px",
    fontSize: "12px",
    lineHeight: 1.45,
    color: theme.palette.swatches?.grey?.[600] || "#aaa",
    background: theme.palette.swatches?.grey?.[100] || "rgba(255,255,255,0.03)",
    border: `1px solid ${theme.palette.swatches?.grey?.[300] || "#333"}`,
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
    paddingBottom: "10px",
    marginBottom: "14px",
    borderBottom: `1px solid ${theme.palette.swatches?.grey?.[300] || "#333"}`,
  },
  detailTitle: {
    fontSize: "15px",
    fontWeight: 600,
  },
  emptyState: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: "32px 20px",
    textAlign: "center",
    gap: "12px",
    color: theme.palette.swatches?.grey?.[600] || "#999",
    border: `1px dashed ${theme.palette.swatches?.grey?.[300] || "#444"}`,
    borderRadius: "6px",
  },
  accRoot: {
    width: "100%",
    border: `1px solid ${theme.palette.swatches?.grey?.[300] || "#333"}`,
    borderRadius: "6px",
    padding: "12px 14px",
    background: theme.palette.swatches?.grey?.[100] || "rgba(255,255,255,0.02)",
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
  },
  accDesc: {
    fontSize: "12px",
    color: theme.palette.swatches?.grey?.[500] || "#999",
    marginTop: "2px",
  },
  accRow: {
    border: `1px solid ${theme.palette.swatches?.grey?.[300] || "#333"}`,
    borderRadius: "4px",
    marginBottom: "6px",
    overflow: "hidden",
    background: theme.palette.swatches?.grey?.[100] || "rgba(255,255,255,0.03)",
  },
  accSummary: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    padding: "6px 10px",
    cursor: "pointer",
    "&:hover": {
      background:
        theme.palette.swatches?.grey?.[200] || "rgba(255,255,255,0.06)",
    },
  },
  accSummaryLeft: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    minWidth: 0,
    flex: 1,
  },
  accBody: {
    padding: "12px",
    borderTop: `1px solid ${theme.palette.swatches?.grey?.[300] || "#333"}`,
  },
  accSwatch: {
    width: "12px",
    height: "12px",
    borderRadius: "3px",
    border: "1px solid rgba(255,255,255,0.25)",
    flexShrink: 0,
  },
}));

/**
 * Generic master-detail sidebar editor for `objectarray` metaconfig entries
 * that declare `"layout": "sidebar"`.
 *
 * Metadata supported on the `objectarray` component in `plugin.json`:
 * - `listTitle`: Sidebar header label (defaults to `com.name`)
 * - `addLabel`: Add button label (defaults to `"Add"`)
 * - `itemNoun`: Singular noun for fallback titles/empty states (defaults to `"Item"`)
 * - `itemLabelField`: Field name on each item used as its list title (fallback: `title`, `name`, `id`)
 * - `itemMetaFields`: Array of field names rendered as compact chips under each item's title
 * - `idField` / `idPrefix`: Optional field auto-populated with a unique id on add/clone
 * - `infoBlurb`: Optional callout text at the bottom of the sidebar (falls back to `com.description`)
 * - `emptyText`: Optional empty-state message when the array has no items
 */
export default function ObjectArraySidebarEditor({
  com,
  items,
  itemValue,
  passesShowIf,
  renderField,
  onAdd,
  onRemove,
  onClone,
  onMove,
}) {
  const c = useStyles();
  const [selectedIdx, setSelectedIdx] = useState(0);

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
  const infoText = com.infoBlurb || com.description || "";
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

  const handleAdd = () => {
    const nextIdx = items.length;
    onAdd();
    setSelectedIdx(nextIdx);
  };

  const handleClone = (e, idx) => {
    e.stopPropagation();
    onClone(idx);
    setSelectedIdx(idx + 1);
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
    onRemove(idx);
    if (selectedIdx >= items.length - 1) {
      setSelectedIdx(Math.max(0, items.length - 2));
    } else if (idx < selectedIdx) {
      setSelectedIdx(Math.max(0, selectedIdx - 1));
    }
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

        <Box className={c.list}>
          {items.map((item, idx) => {
            const isSelected = idx === safeIdx;
            const label = getItemLabel(item, idx);
            return (
              <Box
                key={idx}
                className={`${c.listItem} ${
                  isSelected ? c.listItemSelected : ""
                }`}
                onClick={() => setSelectedIdx(idx)}
              >
                <Box className={c.listItemTop}>
                  <Typography className={c.listItemTitle} title={label}>
                    <span className={c.listItemIndex}>{idx + 1}.</span>
                    {label}
                  </Typography>
                </Box>

                {metaFields.length > 0 && (
                  <Box className={c.listItemMeta}>
                    {metaFields.map((mf) => {
                      const val = itemValue(item, mf);
                      if (val == null || String(val).trim() === "") return null;
                      return (
                        <Chip
                          key={mf}
                          label={String(val)}
                          size="small"
                          variant="outlined"
                          className={c.metaChip}
                        />
                      );
                    })}
                  </Box>
                )}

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
            );
          })}
        </Box>

        {infoText && (
          <Box
            className={c.infoBlurb}
            dangerouslySetInnerHTML={{ __html: safeHTML(infoText) }}
          />
        )}
      </Box>

      <Box className={c.detail}>
        {selectedItem ? (
          <>
            <Box className={c.detailHeader}>
              <Typography className={c.detailTitle}>
                #{safeIdx + 1} — {getItemLabel(selectedItem, safeIdx)}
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
                    xs={icom.width || 4}
                    md={icom.width || 4}
                    lg={icom.width || 4}
                    xl={icom.width || 4}
                    key={`${safeIdx}-${idx2}`}
                  >
                    {renderField(icom, idx2, selectedItem, safeIdx)}
                  </Grid>
                ))}
            </Grid>
          </>
        ) : (
          <Box className={c.emptyState}>
            <Typography variant="body2">
              {com.emptyText ||
                `No ${itemNoun.toLowerCase()}s configured yet. Click "${addLabel}" to add one.`}
            </Typography>
            <Button
              variant="outlined"
              size="small"
              startIcon={<AddIcon fontSize="small" />}
              onClick={handleAdd}
            >
              {addLabel}
            </Button>
          </Box>
        )}
      </Box>
    </Box>
  );
}

/**
 * Compact collapsible accordion editor used automatically for nested
 * `objectarray`s (depth >= 1) or any `objectarray` declaring
 * `"layout": "accordion"`. Supports reorder, clone, delete, and inline expand
 * without spawning a second nested sidebar.
 */
export function ObjectArrayAccordionEditor({
  com,
  items,
  itemValue,
  passesShowIf,
  renderField,
  onAdd,
  onRemove,
  onClone,
  onMove,
}) {
  const c = useStyles();
  const [expandedIdx, setExpandedIdx] = useState(0);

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

  const getSwatchColor = (item) => {
    if (!item || typeof item !== "object") return null;
    for (const key of ["color", "fillColor", "strokeColor"]) {
      const v = item[key];
      if (typeof v === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v.trim())) {
        return v.trim();
      }
    }
    return null;
  };

  const handleAdd = () => {
    const nextIdx = items.length;
    onAdd();
    setExpandedIdx(nextIdx);
  };

  const handleClone = (e, idx) => {
    e.stopPropagation();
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
    onRemove(idx);
    if (expandedIdx === idx) setExpandedIdx(-1);
    else if (idx < expandedIdx) setExpandedIdx(expandedIdx - 1);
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
            <Box key={idx} className={c.accRow}>
              <Box
                className={c.accSummary}
                onClick={() => setExpandedIdx(isOpen ? -1 : idx)}
              >
                <Box className={c.accSummaryLeft}>
                  {isOpen ? (
                    <ExpandMoreIcon sx={{ fontSize: 16, opacity: 0.7 }} />
                  ) : (
                    <ChevronRightIcon sx={{ fontSize: 16, opacity: 0.7 }} />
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
                        label={String(val)}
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
                          xs={icom.width || 4}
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
