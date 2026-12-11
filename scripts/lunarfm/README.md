# LunarFM MMGIS demo

Create the **LunarFM Embeddings** reference mission in Configure. The blueprint
ships five COGs: the PCA RGB overview, four PCA components, two UMAP axes,
five discrete clusters, and four random-forest composition estimates. The
scalar bands appear as independent toggles. These are embedding
visualizations or model outputs, not geological classes or new measurements.

TiTiler must expose the bundled `MoonGeographicSphere` TileMatrixSet. The
sample Compose mounts the matrix definitions and separate Missions volume for
TiTiler; build the MMGIS service from this demo checkout, not the published
development image. Set `WITH_TITILER=true`. STAC is not needed. Do not publish
TiTiler's port in a deployment.

## Regenerate data and enable search

Install the prep tools in a separate venv. Extract the embedding and grid
parquets, the WAC TiO₂ parquet, and `chips/lunar_grid_halfdegree/lpgrs.parquet`
from the LunarFM release. Use a private, durable search directory; do not put
it under Missions or commit it.

```sh
python -m pip install numpy pyarrow scikit-learn umap-learn==0.6.0 rasterio Pillow
OPENBLAS_NUM_THREADS=4 OMP_NUM_THREADS=4 python scripts/lunarfm/prepare.py \
  /path/to/lunarlab-public \
  --rasters blueprints/Missions/Reference-Mission-LunarFM/Data \
  --search /path/to/private/lunarfm-search
```

Point `LUNARFM_SEARCH_DIR` at the private directory in the MMGIS process
(mount it read-only into the MMGIS container if using Compose). Restart MMGIS
after changing the index. If the search is not configured or the index failed to
load, check that the MMGIS process can read all four files:
`standardized.f32`, `tio2.f32`, `cells.i32`, and `index.json`. The server
log names a missing file. An older index containing `embeddings.f32` instead
must be rebuilt. To prepare the required files without regenerating COGs:

```sh
python scripts/lunarfm/prepare.py /path/to/lunarlab-public --search /private/mmgis-search
```

If using Docker, set the index variable to the in-container mount path.

### Few-shot Python setup

Set `LUNARFM_PYTHON` in MMGIS's `.env` to the same venv interpreter used for
preparation, then restart MMGIS. For a native Windows installation:

```dotenv
LUNARFM_PYTHON=C:/Users/<you>/lunarfm/venv/Scripts/python.exe
```

Replace `<you>` and the venv path with your own. That interpreter needs
`numpy`, `Pillow`, and `scikit-learn` for training. If left unset, MMGIS
uses `python` from the server's PATH, so you can also start native MMGIS
from a shell with the venv active. In Docker, the Python executable and
dependencies must be available inside the MMGIS container. Check the MMGIS
server log for the Python error if training fails.

The mission uses the global LRO WAC grayscale mosaic from [NASA Moon Trek](https://trek.nasa.gov/moon/)
(imagery: NASA/GSFC/Arizona State University). The browser fetches WMTS tiles
directly over HTTPS; no basemap download or TiTiler configuration is needed.
The PCA RGB layer starts at 60% opacity so the mosaic is visible beneath it.
See [NASA's media usage guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/)
for reuse.

The **Lunar Similarity** tool offers four modes:

- **Single chip**: click an embedded chip. Use cosine similarity (larger is
  closer) or Euclidean L2 on the supplied standardized vectors (smaller is
  closer). Yellow outlines mark the query; cyan outlines mark neighbors.
- **Region search**: click opposite corners of a box. Search uses the mean
  standardized vector of embedded chips whose centers fall inside the box,
  and excludes those chips from results. This works with either metric.
- **Few-shot TiO₂**: select five chips in each label group. The random forest
  trains on the ten corresponding WAC values, not on the high/low labels, and
  predicts every embedded chip. The color ramp shows the 2nd–98th percentile
  range of the predictions. The displayed Pearson correlation compares all
  embedded chips with a WAC reference, including the ten training chips. It is
  not a held-out score or a replication of the paper's multi-run benchmark.
- **Mineral query**: enable individual mineral thresholds, choose strict
  greater-than or less-than comparisons, and combine them with AND or OR.
  TiTiler renders RGB proportional to FeO, MgO and Al₂O₃ using the same band
  ranges as the individual layers. Non-matching or NoData chips are transparent.
  TiO₂ uses the WAC Parquet's `chipvals` scale throughout. The release does not
  specify its units or a conversion to wt%; do not interpret the 22.03–126.12
  display range as percentages. Match area
  sums the half-degree cells on the mission's 1737.4 km-radius sphere.

Missing cells are not filled. Click a similarity result row to zoom to it.

`params.json` records the visual reductions and held-out error. The mineral
Tile layers use the band-specific 2nd–98th percentile ranges in
`mineral_ranges` as their TiTiler rescale limits. If you regenerate the COGs,
copy the new band ranges into the blueprint's `cogMin` and `cogMax` fields.

The mineral models use WAC TiO₂ and GRS FeO, MgO and Al₂O₃ as reference labels; evaluation
holds out WAC geographic blocks and GRS source pixels. The GRS instrument's
resolution is coarser than the display grid. Do not interpret a prediction as
an independent measurement at chip resolution.

On a local public demo instance, verify cosine, L2, and antimeridian region
search against the release vectors with:

```sh
OPENBLAS_NUM_THREADS=1 python scripts/lunarfm/verify_search.py \
  /path/to/lunarlab-public http://localhost:8888
```
