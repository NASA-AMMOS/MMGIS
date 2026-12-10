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
python -m pip install numpy pyarrow scikit-learn umap-learn==0.6.0 rasterio
OPENBLAS_NUM_THREADS=4 OMP_NUM_THREADS=4 python scripts/lunarfm/prepare.py \
  /path/to/lunarlab-public \
  --rasters blueprints/Missions/Reference-Mission-LunarFM/Data \
  --search /path/to/private/lunarfm-search
```

Point `LUNARFM_SEARCH_DIR` at the private directory in the MMGIS process
(mount it read-only into the MMGIS container if using Compose). Restart MMGIS
after changing the index. Open the Lunar Similarity tool and click an embedded
chip. Missing cells are not filled and show no search match. Yellow outlines
mark the query; cyan outlines mark neighbors. A result row zooms to the chip.

`params.json` records the visual reductions and held-out error. The mineral
Tile layers use the band-specific 2nd–98th percentile ranges in
`mineral_ranges` as their TiTiler rescale limits. If you regenerate the COGs,
copy the new band ranges into the blueprint's `cogMin` and `cogMax` fields.

The mineral models use WAC TiO₂ and GRS FeO, MgO and Al₂O₃ as reference labels; evaluation
holds out WAC geographic blocks and GRS source pixels. The GRS instrument's
resolution is coarser than the display grid. Do not interpret a prediction as
an independent measurement at chip resolution.

On a local public demo instance, verify the live search against the release
vectors with:

```sh
OPENBLAS_NUM_THREADS=1 python scripts/lunarfm/verify_search.py \
  /path/to/lunarlab-public http://localhost:8888
```
