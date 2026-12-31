import React, { useEffect, useState } from "react";
import { useSelector, useDispatch } from "react-redux";
import { makeStyles } from "@mui/styles";

import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import FormControlLabel from "@mui/material/FormControlLabel";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import Box from "@mui/material/Box";
import CloseSharpIcon from "@mui/icons-material/CloseSharp";
import LockIcon from "@mui/icons-material/Lock";

import { calls } from "../../core/calls";
import { setModal, setSnackBarText } from "../../core/ConfigureStore";

const useStyles = makeStyles((theme) => ({
  contents: {
    background: theme.palette.primary.main,
    width: "520px",
    maxWidth: "95vw",
  },
  heading: {
    height: theme.headHeights[2],
    boxSizing: "border-box",
    background: theme.palette.swatches.p[0],
    borderBottom: `1px solid ${theme.palette.swatches.grey[800]}`,
    padding: `4px ${theme.spacing(2)} 4px ${theme.spacing(3)} !important`,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "15px",
    fontWeight: "bold",
    textTransform: "uppercase",
  },
  content: {
    padding: "16px 24px !important",
  },
  missionList: {
    display: "flex",
    flexDirection: "column",
    maxHeight: "260px",
    overflowY: "auto",
    marginTop: "8px",
    padding: "8px 12px",
    background: theme.palette.swatches.grey[900],
    borderRadius: "4px",
  },
  note: {
    fontSize: "12px",
    color: theme.palette.swatches.grey[300],
    marginTop: "8px",
  },
}));

export function MissionAccessPicker({ writeCap, value, onChange }) {
  const c = useStyles();
  const allMissions = useSelector((state) => state.core.missions) || [];
  const [writableMissions, setWritableMissions] = useState(undefined);

  useEffect(() => {
    setWritableMissions(undefined);
    calls.api(
      "access_me",
      {},
      (res) => {
        const wm = res?.body?.missions?.[writeCap];
        const resolved = wm === undefined ? [] : wm;
        setWritableMissions(resolved);
        if (Array.isArray(resolved) && (value === null || value === undefined)) {
          onChange([...resolved]);
        }
      },
      () => setWritableMissions([])
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [writeCap]);

  const loading = writableMissions === undefined;
  const isGlobal = writableMissions === null;
  const available = isGlobal ? allMissions : writableMissions || [];
  const mode = isGlobal && value === null ? "all" : "restricted";
  const selected = Array.isArray(value) ? value : [];

  const toggle = (name) => {
    const next = selected.includes(name)
      ? selected.filter((m) => m !== name)
      : [...selected, name];
    onChange(next);
  };

  if (loading) {
    return (
      <Box sx={{ mt: 2 }}>
        <Typography sx={{ fontSize: "13px", fontWeight: "bold", mb: 0.5 }}>
          Mission Access
        </Typography>
        <Typography sx={{ fontSize: "12px", opacity: 0.7 }}>
          Loading mission permissions...
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ mt: 2 }}>
      <Typography sx={{ fontSize: "13px", fontWeight: "bold", mb: 0.5 }}>
        Mission Access
      </Typography>
      {isGlobal && (
        <RadioGroup
          row
          value={mode}
          onChange={(e) => onChange(e.target.value === "all" ? null : [])}
        >
          <FormControlLabel
            value="all"
            control={<Radio size="small" />}
            label="All missions"
          />
          <FormControlLabel
            value="restricted"
            control={<Radio size="small" />}
            label="Restrict to selected missions"
          />
        </RadioGroup>
      )}
      {(!isGlobal || mode === "restricted") && (
        <div className={c.missionList} style={{ maxHeight: "140px" }}>
          {available.length === 0 ? (
            <Typography className={c.note}>No missions available.</Typography>
          ) : (
            available.map((m) => (
              <FormControlLabel
                key={m}
                control={
                  <Checkbox
                    size="small"
                    checked={selected.includes(m)}
                    onChange={() => toggle(m)}
                  />
                }
                label={m}
              />
            ))
          )}
        </div>
      )}
    </Box>
  );
}

export function MissionAccessChips({ row, onClick }) {
  const isAll = row.missions === null || row.missions === undefined;
  const list = Array.isArray(row.missions) ? row.missions : [];
  const others = row.other_missions_count || 0;

  let content;
  if (isAll) {
    content = <Chip size="small" label="All missions" variant="outlined" />;
  } else if (list.length === 0 && others === 0) {
    content = <Chip size="small" label="Admin only" color="warning" variant="outlined" />;
  } else {
    content = (
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: "4px", justifyContent: "flex-end" }}>
        {list.slice(0, 3).map((m) => (
          <Chip key={m} size="small" label={m} color="primary" variant="outlined" />
        ))}
        {list.length > 3 && (
          <Chip size="small" label={`+${list.length - 3} more`} variant="outlined" />
        )}
        {others > 0 && (
          <Chip
            size="small"
            icon={<LockIcon style={{ fontSize: 13 }} />}
            label={`+${others} other`}
            variant="outlined"
          />
        )}
      </Box>
    );
  }

  return (
    <Box
      onClick={onClick}
      sx={{
        cursor: onClick ? "pointer" : "default",
        display: "inline-flex",
        alignItems: "center",
      }}
    >
      {content}
    </Box>
  );
}

export default function DataMissionAccessModal({
  modalName,
  callName,
  kindLabel,
  writeCap,
  onSaved,
}) {
  const c = useStyles();
  const dispatch = useDispatch();
  const modal = useSelector((state) => state.core.modal[modalName]);
  const allMissions = useSelector((state) => state.core.missions) || [];

  const [writableMissions, setWritableMissions] = useState(undefined); // undefined = loading, null = global
  const [mode, setMode] = useState("all"); // "all" | "restricted"
  const [selected, setSelected] = useState([]);
  const [saving, setSaving] = useState(false);

  const entry = modal?.entry || null;
  const open = Boolean(modal && entry);
  const loadingPermissions = writableMissions === undefined;
  const isGlobal = writableMissions === null;

  useEffect(() => {
    if (!open) return;
    setWritableMissions(undefined);
    calls.api(
      "access_me",
      {},
      (res) => {
        const wm = res?.body?.missions?.[writeCap];
        setWritableMissions(wm === undefined ? [] : wm);
      },
      () => setWritableMissions([])
    );
  }, [open, writeCap]);

  useEffect(() => {
    if (!entry) return;
    if (entry.missions === null || entry.missions === undefined) {
      setMode("all");
      setSelected([]);
    } else {
      setMode("restricted");
      setSelected(Array.isArray(entry.missions) ? [...entry.missions] : []);
    }
  }, [entry]);

  const handleClose = () => {
    dispatch(setModal({ name: modalName, on: false }));
  };

  if (!open) return null;

  const availableMissions = isGlobal ? allMissions : writableMissions || [];
  const visibleLockedMissions =
    !isGlobal && Array.isArray(entry.missions)
      ? entry.missions.filter((m) => !availableMissions.includes(m))
      : [];
  const lockedOtherCount = (entry.other_missions_count || 0) + visibleLockedMissions.length;
  const readOnlyAll = !isGlobal && (entry.missions === null || entry.missions === undefined);

  const toggleMission = (name) => {
    setSelected((prev) =>
      prev.includes(name) ? prev.filter((m) => m !== name) : [...prev, name]
    );
  };

  const handleSave = () => {
    setSaving(true);
    const payloadMissions =
      isGlobal && mode === "all"
        ? null
        : isGlobal
          ? selected
          : selected.filter((m) => availableMissions.includes(m));
    calls.api(
      callName,
      {
        urlReplacements: { name: encodeURIComponent(entry.name) },
        missions: payloadMissions,
      },
      () => {
        setSaving(false);
        dispatch(
          setSnackBarText({
            text: `Updated mission access for ${kindLabel} '${entry.name}'.`,
            severity: "success",
          })
        );
        if (typeof onSaved === "function") onSaved();
        handleClose();
      },
      (res) => {
        setSaving(false);
        dispatch(
          setSnackBarText({
            text: res?.message || `Failed to update mission access for '${entry.name}'.`,
            severity: "error",
          })
        );
      }
    );
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      PaperProps={{ className: c.contents }}
    >
      <DialogTitle className={c.heading}>
        <div className={c.title}>
          <LockIcon fontSize="small" />
          <span>Mission Access — {entry.name}</span>
        </div>
        <IconButton size="small" onClick={handleClose} aria-label="close">
          <CloseSharpIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent className={c.content}>
        {loadingPermissions ? (
          <Typography className={c.note}>Loading mission permissions...</Typography>
        ) : readOnlyAll ? (
          <Typography className={c.note}>
            This {kindLabel} is currently accessible to <strong>all missions</strong>. Only a
            site-wide Data Admin or SuperAdmin can restrict it.
          </Typography>
        ) : (
          <>
            {isGlobal && (
              <RadioGroup
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <FormControlLabel
                  value="all"
                  control={<Radio size="small" />}
                  label="All missions (any user who can read shared data)"
                />
                <FormControlLabel
                  value="restricted"
                  control={<Radio size="small" />}
                  label="Restrict to selected missions (leave empty for Admin-only)"
                />
              </RadioGroup>
            )}

            {(!isGlobal || mode === "restricted") && (
              <div className={c.missionList}>
                {availableMissions.length === 0 ? (
                  <Typography className={c.note}>No missions available.</Typography>
                ) : (
                  availableMissions.map((m) => (
                    <FormControlLabel
                      key={m}
                      control={
                        <Checkbox
                          size="small"
                          checked={selected.includes(m)}
                          onChange={() => toggleMission(m)}
                        />
                      }
                      label={m}
                    />
                  ))
                )}
              </div>
            )}

            {!isGlobal && lockedOtherCount > 0 && (
              <Typography className={c.note}>
                Also shared with {lockedOtherCount} other mission
                {lockedOtherCount === 1 ? "" : "s"} outside your Data Admin scope (unchanged on
                save).
              </Typography>
            )}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} variant="outlined" size="small">
          Cancel
        </Button>
        {!loadingPermissions && !readOnlyAll && modal.entry?.can_edit_missions !== false && (
          <Button
            onClick={handleSave}
            variant="contained"
            size="small"
            disabled={saving}
          >
            Save
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
