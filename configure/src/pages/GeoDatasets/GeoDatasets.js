import React, { useEffect } from "react";
import { useSelector, useDispatch } from "react-redux";
import { makeStyles } from "@mui/styles";

import { calls } from "../../core/calls";
import { copyToClipboard, downloadObject, trimString } from "../../core/utils";
import {
  setSnackBarText,
  setGeodatasets,
  setModal,
} from "../../core/ConfigureStore";

import PropTypes from "prop-types";
import { alpha } from "@mui/material/styles";
import Box from "@mui/material/Box";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TablePagination from "@mui/material/TablePagination";
import TableRow from "@mui/material/TableRow";
import TableSortLabel from "@mui/material/TableSortLabel";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import Paper from "@mui/material/Paper";
import IconButton from "@mui/material/IconButton";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import InputAdornment from "@mui/material/InputAdornment";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Tooltip from "@mui/material/Tooltip";
import Divider from "@mui/material/Divider";
import Badge from "@mui/material/Badge";
import { visuallyHidden } from "@mui/utils";

import InventoryIcon from "@mui/icons-material/Inventory";
import PreviewIcon from "@mui/icons-material/Preview";
import DownloadIcon from "@mui/icons-material/Download";
import UploadIcon from "@mui/icons-material/Upload";
import DeleteForeverIcon from "@mui/icons-material/DeleteForever";
import AddIcon from "@mui/icons-material/Add";
import SearchIcon from "@mui/icons-material/Search";
import ShapeLineIcon from "@mui/icons-material/ShapeLine";
import ControlPointDuplicateIcon from "@mui/icons-material/ControlPointDuplicate";
import QueryStatsIcon from "@mui/icons-material/QueryStats";
import TableChartIcon from "@mui/icons-material/TableChart";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import BoltIcon from "@mui/icons-material/Bolt";

import NewGeoDatasetModal from "./Modals/NewGeoDatasetModal/NewGeoDatasetModal";
import DeleteGeoDatasetModal from "./Modals/DeleteGeoDatasetModal/DeleteGeoDatasetModal";
import LayersUsedByModal from "./Modals/LayersUsedByModal/LayersUsedByModal";
import FieldStatsModal from "./Modals/FieldStatsModal/FieldStatsModal";
import PreviewGeoDatasetModal from "./Modals/PreviewGeoDatasetModal/PreviewGeoDatasetModal";
import AppendGeoDatasetModal from "./Modals/AppendGeoDatasetModal/AppendGeoDatasetModal";
import UpdateGeoDatasetModal from "./Modals/UpdateGeoDatasetModal/UpdateGeoDatasetModal";
import DataMissionAccessModal, {
  MissionAccessChips,
} from "../../components/DataMissionAccessModal/DataMissionAccessModal";

function descendingComparator(a, b, orderBy) {
  if (b[orderBy] < a[orderBy]) {
    return -1;
  }
  if (b[orderBy] > a[orderBy]) {
    return 1;
  }
  return 0;
}

function getComparator(order, orderBy) {
  return order === "desc"
    ? (a, b) => descendingComparator(a, b, orderBy)
    : (a, b) => -descendingComparator(a, b, orderBy);
}

// Since 2020 all major browsers ensure sort stability with Array.prototype.sort().
// stableSort() brings sort stability to non-modern browsers (notably IE11). If you
// only support modern browsers you can replace stableSort(exampleArray, exampleComparator)
// with exampleArray.slice().sort(exampleComparator)
function stableSort(array, comparator) {
  const stabilizedThis = array.map((el, index) => [el, index]);
  stabilizedThis.sort((a, b) => {
    const order = comparator(a[0], b[0]);
    if (order !== 0) {
      return order;
    }
    return a[1] - b[1];
  });
  return stabilizedThis.map((el) => el[0]);
}

const useStyles = makeStyles((theme) => ({
  GeoDatasets: { width: "100%", height: "100%" },
  GeoDatasetsInner: {
    width: "100%",
    height: "100%",
    display: "flex",
    flexFlow: "column",
    backgroundImage: "url(configure/build/gridlines.png)",
  },
  table: {
    flex: 1,
    overflowY: "auto",
    "& tr": {
      background: theme.palette.swatches.grey[850],
    },
    "& td": {
      borderRight: `1px solid ${theme.palette.swatches.grey[800]}`,
      borderBottom: `1px solid ${theme.palette.swatches.grey[700]} !important`,
    },
    "& td:first-child": {
      fontWeight: "bold",
      letterSpacing: "1px",
      fontSize: "15px",
      color: `${theme.palette.swatches.p[13]}`,
    },
  },
  toolbarBox: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    margin: "32px 32px 0px 32px",
    padding: "12px 16px",
    background: theme.palette.swatches.grey[850],
    borderRadius: "4px",
    boxShadow: "0px 1px 7px 0px rgba(0, 0, 0, 0.2)",
  },
  field: {
    "& .MuiInputBase-root": {
      height: "34px",
      fontSize: "14px",
      background: theme.palette.swatches.grey[1000],
    },
  },
  search: { width: "320px" },
  grow: { flex: 1 },
  barButton: {
    height: "34px",
    whiteSpace: "nowrap",
    padding: "0px 16px !important",
  },
  tableInner: {
    margin: "0px 32px 32px 32px",
    width: "calc(100% - 64px) !important",
    boxShadow: "0px 1px 7px 0px rgba(0, 0, 0, 0.2)",
  },
  actions: {
    display: "flex",
    justifyContent: "right",
  },
  inIcon: {
    width: "40px !important",
    height: "40px !important",
  },
  previewIcon: {
    width: "40px !important",
    height: "40px !important",
  },
  downloadIcon: {
    marginRight: "4px !important",
    width: "40px !important",
    height: "40px !important",
  },
  appendIcon: {
    marginLeft: "4px !important",
    width: "40px !important",
    height: "40px !important",
  },
  renameIcon: {
    width: "40px !important",
    height: "40px !important",
  },
  statsIcon: {
    width: "40px !important",
    height: "40px !important",
  },
  updateIcon: {
    marginRight: "4px !important",
    width: "40px !important",
    height: "40px !important",
  },
  deleteIcon: {
    marginLeft: "4px !important",
    width: "40px !important",
    height: "40px !important",
    "&:hover": {
      background: "#c43541 !important",
      color: `${theme.palette.swatches.grey[900]} !important`,
    },
  },
  badge: {
    "& > span": {
      backgroundColor: `${theme.palette.swatches.p[11]} !important`,
    },
  },
  topbar: {
    width: "calc(100% - 100px)",
    height: "44px",
    minHeight: "44px !important",
    display: "flex",
    justifyContent: "space-between",
    padding: `0px 20px`,
    boxSizing: `border-box !important`,
  },
  topbarTitle: {
    display: "flex",
    color: theme.palette.swatches.grey[150],
    "& > svg": {
      color: theme.palette.swatches.grey[150],
      margin: "3px 10px 0px 2px",
    },
  },
  bottomBar: {
    background: theme.palette.swatches.grey[850],
    boxShadow: "inset 10px 0px 10px -5px rgba(0,0,0,0.3)",
  },
  th: {
    fontWeight: "bold !important",
    lineHeight: "1rem !important",
    fontSize: "12px !important",
    textTransform: "uppercase",
    backgroundColor: `${theme.palette.swatches.grey[1000]} !important`,
    borderRight: `1px solid ${theme.palette.swatches.grey[900]}`,
  },
}));

const headCells = [
  {
    id: "name",
    label: "Name",
  },
  {
    id: "updated",
    label: "Last Updated",
  },
  {
    id: "filename",
    label: "Uploaded From",
  },
  {
    id: "num_features",
    label: "# of Features",
  },
  {
    id: "start_time_field",
    label: "Start Time Field",
  },
  {
    id: "end_time_field",
    label: "End Time Field",
  },
  {
    id: "group_id_field",
    label: "Group Id Field",
  },
  {
    id: "feature_id_field",
    label: "Feature Id Field",
  },
  {
    id: "missions",
    label: "Missions",
  },
  {
    id: "actions",
    label: "",
  },
];

function EnhancedTableHead(props) {
  const { order, orderBy, rowCount, onRequestSort } = props;
  const createSortHandler = (property) => (event) => {
    onRequestSort(event, property);
  };

  const c = useStyles();

  return (
    <TableHead>
      <TableRow>
        {headCells.map((headCell, idx) => (
          <TableCell
            className={c.th}
            key={headCell.id}
            align={idx === 0 ? "left" : "right"}
            padding={"normal"}
            sortDirection={orderBy === headCell.id ? order : false}
          >
            <TableSortLabel
              active={orderBy === headCell.id}
              direction={orderBy === headCell.id ? order : "asc"}
              onClick={createSortHandler(headCell.id)}
            >
              {headCell.label}
              {orderBy === headCell.id ? (
                <Box component="span" sx={visuallyHidden}>
                  {order === "desc" ? "sorted descending" : "sorted ascending"}
                </Box>
              ) : null}
            </TableSortLabel>
          </TableCell>
        ))}
      </TableRow>
    </TableHead>
  );
}

EnhancedTableHead.propTypes = {
  onRequestSort: PropTypes.func.isRequired,
  onSelectAllClick: PropTypes.func.isRequired,
  order: PropTypes.oneOf(["asc", "desc"]).isRequired,
  orderBy: PropTypes.string.isRequired,
  rowCount: PropTypes.number.isRequired,
};

function EnhancedTableToolbar(props) {
  const c = useStyles();

  return (
    <Toolbar className={c.topbar}>
      <div className={c.topbarTitle}>
        <ShapeLineIcon />
        <Typography
          style={{ fontWeight: "bold", fontSize: "16px", lineHeight: "29px" }}
          variant="h6"
          component="div"
        >
          GEODATASETS
        </Typography>

        <Typography
          style={{
            fontWeight: "bold",
            fontSize: "14px",
            lineHeight: "29px",
            paddingLeft: "20px",
          }}
          variant="h6"
          component="div"
        >
          {`1) Create a New GeoDataset. 2) Set a Vector Layer URL to 'geodatasets:{geodataset_name}'`}
        </Typography>
      </div>
    </Toolbar>
  );
}

EnhancedTableToolbar.propTypes = {
  numSelected: PropTypes.number.isRequired,
};

export default function GeoDatasets() {
  const [order, setOrder] = React.useState("asc");
  const [orderBy, setOrderBy] = React.useState("name");
  const [page, setPage] = React.useState(0);
  const [rowsPerPage, setRowsPerPage] = React.useState(25);
  // Which geodataset is being rescanned, if any - a whole-table pass.
  const [recomputing, setRecomputing] = React.useState(null);
  // Which geodataset's properties are being rewritten, if any.
  const [converting, setConverting] = React.useState(null);
  // The row whose kebab menu is open, as { anchor, row, open }. The row is
  // kept through the closing transition, which the items are still drawn in.
  const [rowMenu, setRowMenu] = React.useState(null);
  const closeRowMenu = () =>
    setRowMenu((menu) => (menu ? { ...menu, open: false } : null));

  const c = useStyles();

  const dispatch = useDispatch();
  const allGeodatasets = useSelector((state) => state.core.geodatasets);
  const [search, setSearch] = React.useState("");
  const geodatasets = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allGeodatasets;
    return allGeodatasets.filter((g) =>
      [g.name, g.filename].some((v) =>
        String(v || "")
          .toLowerCase()
          .includes(q),
      ),
    );
  }, [allGeodatasets, search]);

  const queryGeoDatasets = () => {
    calls.api(
      "geodatasets_entries",
      {},
      (res) => {
        if (res.status === "success")
          dispatch(
            setGeodatasets(
              res.body.entries.map((en, idx) => {
                en.id = idx;
                return en;
              }),
            ),
          );
        else
          dispatch(
            setSnackBarText({
              text: res?.message || "Failed to get geodatasets.",
              severity: "error",
            }),
          );
      },
      (res) => {
        dispatch(
          setSnackBarText({
            text: res?.message || "Failed to get geodatasets.",
            severity: "error",
          }),
        );
      },
    );
  };
  useEffect(() => {
    queryGeoDatasets();
  }, []);

  const handleRequestSort = (event, property) => {
    const isAsc = orderBy === property && order === "asc";
    setOrder(isAsc ? "desc" : "asc");
    setOrderBy(property);
  };

  const handleChangePage = (event, newPage) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  // Avoid a layout jump when reaching the last page with empty rows.
  const emptyRows =
    page > 0 ? Math.max(0, (1 + page) * rowsPerPage - geodatasets.length) : 0;

  const visibleRows = React.useMemo(
    () =>
      stableSort(geodatasets, getComparator(order, orderBy)).slice(
        page * rowsPerPage,
        page * rowsPerPage + rowsPerPage,
      ),
    [order, orderBy, page, rowsPerPage, geodatasets],
  );

  // Recompute a geodataset's dataset-wide statistics from the features it
  // already holds - what one written before they were kept needs, since an
  // append only summarizes what it appends.
  const recomputeStats = (name) => {
    setRecomputing(name);
    const done = (res) => {
      setRecomputing(null);
      dispatch(
        setSnackBarText({
          text: res?.message || "Failed to recompute statistics.",
          severity: res?.status === "success" ? "success" : "error",
        }),
      );
      // The entries hold each geodataset's statistics, so a rescan makes the
      // ones in hand stale.
      if (res?.status === "success") queryGeoDatasets();
    };
    calls.api(
      "geodatasets_recompute_stats",
      { urlReplacements: { name: name } },
      done,
      done,
    );
  };

  // Rewrite a geodataset's properties column as jsonb - stored parsed, so
  // property reads stop reparsing the whole document.
  const convertProperties = (name) => {
    setConverting(name);
    const done = (res) => {
      setConverting(null);
      dispatch(
        setSnackBarText({
          text: res?.message || "Failed to convert properties to jsonb.",
          severity: res?.status === "success" ? "success" : "error",
        }),
      );
      if (res?.status === "success") queryGeoDatasets();
    };
    calls.api(
      "geodatasets_convert_properties",
      { urlReplacements: { name: name } },
      done,
      done,
    );
  };

  const LIMIT_COL_TO_N_CHARS = 37;

  return (
    <>
      <Box className={c.GeoDatasets}>
        <Paper className={c.GeoDatasetsInner}>
          <EnhancedTableToolbar />
          <TableContainer className={c.table}>
            <div className={c.toolbarBox}>
              <TextField
                size="small"
                className={`${c.field} ${c.search}`}
                placeholder="Search by name or filename"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" />
                    </InputAdornment>
                  ),
                }}
              />
              <span className={c.grow} />
              <Button
                variant="contained"
                disableElevation
                className={c.barButton}
                startIcon={<AddIcon />}
                onClick={() => {
                  dispatch(setModal({ name: "newGeoDataset" }));
                }}
              >
                New GeoDataset
              </Button>
            </div>
            <Table
              className={c.tableInner}
              sx={{ minWidth: 750 }}
              aria-labelledby="tableTitle"
              size="small"
              stickyHeader
            >
              <EnhancedTableHead
                order={order}
                orderBy={orderBy}
                onRequestSort={handleRequestSort}
                rowCount={geodatasets.length}
              />
              <TableBody>
                {visibleRows.map((row, index) => {
                  let numOccurrences = 0;
                  if (row.occurrences) {
                    Object.keys(row.occurrences).forEach((m) => {
                      numOccurrences += row.occurrences[m].length;
                    });
                  }

                  return (
                    <TableRow
                      hover
                      role="checkbox"
                      aria-checked={false}
                      tabIndex={-1}
                      key={row.id}
                      selected={false}
                    >
                      <TableCell
                        align="left"
                        title={`${row.name} - Click to Copy`}
                        onClick={() => {
                          copyToClipboard(row.name);

                          dispatch(
                            setSnackBarText({
                              text: "Copied to Clipboard!",
                              severity: "success",
                            }),
                          );
                        }}
                      >
                        {trimString(row.name, LIMIT_COL_TO_N_CHARS)}
                      </TableCell>
                      <TableCell align="right">
                        {row.updated
                          ? new Date(row.updated).toLocaleString()
                          : row.updated}
                      </TableCell>
                      <TableCell
                        align="right"
                        title={`${row.filename} - Click to Copy`}
                        onClick={() => {
                          copyToClipboard(row.filename);

                          dispatch(
                            setSnackBarText({
                              text: "Copied to Clipboard!",
                              severity: "success",
                            }),
                          );
                        }}
                      >
                        {trimString(row.filename, LIMIT_COL_TO_N_CHARS)}
                      </TableCell>
                      <TableCell align="right">{row.num_features}</TableCell>
                      <TableCell align="right">
                        {row.start_time_field}
                      </TableCell>
                      <TableCell align="right">{row.end_time_field}</TableCell>
                      <TableCell align="right">{row.group_id_field}</TableCell>
                      <TableCell align="right">
                        {row.feature_id_field}
                      </TableCell>
                      <TableCell align="right">
                        <Tooltip title="Edit mission access" placement="top" arrow>
                          <span>
                            <MissionAccessChips
                              row={row}
                              onClick={() =>
                                dispatch(
                                  setModal({
                                    name: "geoDatasetMissionAccess",
                                    entry: row,
                                  }),
                                )
                              }
                            />
                          </span>
                        </Tooltip>
                      </TableCell>
                      <TableCell align="right">
                        <div className={c.actions}>
                          <Tooltip title={"Used By"} placement="top" arrow>
                            <IconButton
                              className={c.inIcon}
                              title="Used By"
                              aria-label="used by"
                              onClick={() => {
                                dispatch(
                                  setModal({
                                    name: "layersUsedByGeoDataset",
                                    geoDataset: row,
                                  }),
                                );
                              }}
                            >
                              <Badge
                                className={c.badge}
                                badgeContent={numOccurrences}
                                color="primary"
                              >
                                <InventoryIcon fontSize="small" />
                              </Badge>
                            </IconButton>
                          </Tooltip>
                          <Tooltip title={"Preview"} placement="top" arrow>
                            <IconButton
                              className={c.previewIcon}
                              title="Preview"
                              aria-label="preview"
                              onClick={() => {
                                dispatch(
                                  setModal({
                                    name: "previewGeoDataset",
                                    geoDataset: row,
                                  }),
                                );
                              }}
                            >
                              <PreviewIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title={"Download"} placement="top" arrow>
                            <IconButton
                              className={c.downloadIcon}
                              title="Download"
                              aria-label="download"
                              onClick={() => {
                                if (row.name)
                                  calls.api(
                                    "geodatasets_get",
                                    {
                                      layer: row.name,
                                    },
                                    (res) => {
                                      downloadObject(
                                        res,
                                        `${row.name}-geodataset`,
                                        ".geojson",
                                      );
                                      dispatch(
                                        setSnackBarText({
                                          text:
                                            res?.message ||
                                            "Successfully downloaded GeoDataset.",
                                          severity: "success",
                                        }),
                                      );
                                    },
                                    (res) => {
                                      dispatch(
                                        setSnackBarText({
                                          text:
                                            res?.message ||
                                            "Failed to download GeoDataset.",
                                          severity: "error",
                                        }),
                                      );
                                    },
                                  );
                              }}
                            >
                              <DownloadIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Divider orientation="vertical" flexItem />
                          <Tooltip
                            title={
                              row.can_write === false
                                ? "Shared with missions outside your Data Admin scope"
                                : "Append"
                            }
                            placement="top"
                            arrow
                          >
                            <span>
                              <IconButton
                                className={c.appendIcon}
                                title="Append"
                                aria-label="append"
                                disabled={row.can_write === false}
                                onClick={() => {
                                  dispatch(
                                    setModal({
                                      name: "appendGeoDataset",
                                      geoDataset: row,
                                    }),
                                  );
                                }}
                              >
                                <ControlPointDuplicateIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                          {/*
                          <Tooltip title={"Rename"} placement="top" arrow>
                            <IconButton
                              className={c.renameIcon}
                              title="Rename"
                              aria-label="rename"
                              onClick={() => {}}
                            >
                              <DriveFileRenameOutlineIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                            */}
                          <Tooltip
                            title={
                              row.can_write === false
                                ? "Shared with missions outside your Data Admin scope"
                                : "Update"
                            }
                            placement="top"
                            arrow
                          >
                            <span>
                              <IconButton
                                className={c.updateIcon}
                                title="Update"
                                aria-label="update"
                                disabled={row.can_write === false}
                                onClick={() => {
                                  dispatch(
                                    setModal({
                                      name: "updateGeoDataset",
                                      geoDataset: row,
                                    }),
                                  );
                                }}
                              >
                                <UploadIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                          <Divider orientation="vertical" flexItem />

                          <Tooltip
                            title={
                              row.can_write === false
                                ? "Shared with missions outside your Data Admin scope"
                                : "Delete"
                            }
                            placement="top"
                            arrow
                          >
                            <span>
                              <IconButton
                                className={c.deleteIcon}
                                title="Delete"
                                aria-label="delete"
                                disabled={row.can_write === false}
                                onClick={() => {
                                  dispatch(
                                    setModal({
                                      name: "deleteGeoDataset",
                                      geoDataset: row,
                                    }),
                                  );
                                }}
                              >
                                <DeleteForeverIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                          <Tooltip title={"More"} placement="top" arrow>
                            <IconButton
                              className={c.inIcon}
                              title="More"
                              aria-label="more"
                              onClick={(e) => {
                                setRowMenu({
                                  anchor: e.currentTarget,
                                  row: row,
                                  open: true,
                                });
                              }}
                            >
                              <MoreVertIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {emptyRows > 0 && (
                  <TableRow
                    style={{
                      height: 33 * emptyRows,
                    }}
                  >
                    <TableCell colSpan={6} />
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            className={c.bottomBar}
            rowsPerPageOptions={[25, 50, 100]}
            component="div"
            count={geodatasets.length}
            rowsPerPage={rowsPerPage}
            page={page}
            onPageChange={handleChangePage}
            onRowsPerPageChange={handleChangeRowsPerPage}
          />
        </Paper>
      </Box>
      <NewGeoDatasetModal queryGeoDatasets={queryGeoDatasets} />
      <DeleteGeoDatasetModal queryGeoDatasets={queryGeoDatasets} />
      <LayersUsedByModal />
      <FieldStatsModal />
      <PreviewGeoDatasetModal />
      <AppendGeoDatasetModal queryGeoDatasets={queryGeoDatasets} />
      <UpdateGeoDatasetModal queryGeoDatasets={queryGeoDatasets} />
      <DataMissionAccessModal
        modalName="geoDatasetMissionAccess"
        callName="geodatasets_missions"
        kindLabel="geodataset"
        writeCap="data.geodatasets.write"
        onSaved={queryGeoDatasets}
      />
      <Menu
        anchorEl={rowMenu?.anchor}
        open={rowMenu?.open === true}
        onClose={closeRowMenu}
        TransitionProps={{
          // Not a menu that has been opened again since the close began.
          onExited: () => setRowMenu((menu) => (menu?.open ? menu : null)),
        }}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <MenuItem
          onClick={() => {
            dispatch(
              setModal({
                name: "geoDatasetFieldStats",
                geoDataset: rowMenu.row,
              }),
            );
            closeRowMenu();
          }}
        >
          <ListItemIcon>
            <TableChartIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Field Statistics</ListItemText>
        </MenuItem>
        <MenuItem
          disabled={recomputing != null || rowMenu?.row?.can_write === false}
          onClick={() => {
            if (rowMenu.row.name) recomputeStats(rowMenu.row.name);
            closeRowMenu();
          }}
        >
          <ListItemIcon>
            <QueryStatsIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText
            secondary="Rescan every feature. Only needed for a geodataset uploaded before statistics were kept."
            secondaryTypographyProps={{ style: { whiteSpace: "normal" } }}
          >
            Recompute Statistics
          </ListItemText>
        </MenuItem>
        <MenuItem
          disabled={
            converting != null ||
            rowMenu?.row?.properties_type === "jsonb" ||
            rowMenu?.row?.can_write === false
          }
          onClick={() => {
            if (rowMenu.row.name) convertProperties(rowMenu.row.name);
            closeRowMenu();
          }}
        >
          <ListItemIcon>
            <BoltIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText
            secondary={
              rowMenu?.row?.properties_type === "jsonb"
                ? "Already jsonb."
                : "Faster property reads. Rewrites the table and locks it while it runs."
            }
            secondaryTypographyProps={{ style: { whiteSpace: "normal" } }}
          >
            Convert Properties to jsonb
          </ListItemText>
        </MenuItem>
      </Menu>
    </>
  );
}
