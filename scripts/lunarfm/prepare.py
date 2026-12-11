#!/usr/bin/env python3
"""Create LunarFM demo rasters and a private exact-search index."""

import argparse
import json
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import rasterio as rio
from rasterio.enums import ColorInterp
from rasterio.io import MemoryFile
from rasterio.shutil import copy as copy_raster
from rasterio.transform import from_origin
from sklearn.cluster import MiniBatchKMeans
from sklearn.decomposition import PCA
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error
from umap import UMAP


WIDTH, HEIGHT = 720, 280
SEED, NODATA = 42, -9999.0
ROOT = Path(__file__).resolve().parents[2]
TMS = ROOT / "adjacent-servers/resources/tilematrixsets/planetcantile_v4/MoonGeographicSphere.json"


def read_grid(root):
    grid = pq.read_table(root / "chips/lunar_grid_halfdegree.parquet",
                         columns=["identifier", "centroid_lonlat"])
    ids, centers = grid["identifier"].to_pylist(), grid["centroid_lonlat"].to_pylist()
    cells = {}
    for chip_id, (lng, lat) in zip(ids, centers, strict=True):
        if -70 < lat < 70:
            cell = int((70 - lat) * 2) * WIDTH + int((lng + 180) * 2)
            cells[chip_id] = cell
    if len(cells) != WIDTH * HEIGHT or len(set(cells.values())) != WIDTH * HEIGHT:
        raise ValueError("Expected a complete, unique half-degree grid in the demo extent")
    return cells


def read_embeddings(root, cells):
    data = pq.read_table(
        root / "embeddings/lunar_grid_halfdegree_standardized_chiplevel_embeddings.parquet"
    ).combine_chunks()
    ids = data["chip_id"].to_pylist()
    vectors = data["embedding"].chunk(0)
    if not np.all(vectors.value_lengths().to_numpy() == 768) or len(set(ids)) != len(ids):
        raise ValueError("Expected one 768-dimensional vector per chip ID")
    matrix = vectors.values.to_numpy().reshape(-1, 768)
    if not np.isfinite(matrix).all():
        raise ValueError("Embeddings contain non-finite values")
    order = np.argsort([cells[chip_id] for chip_id in ids])
    return [ids[i] for i in order], matrix[order]


def write_cog(path, values, cells, names, *, rgb=False, categorical=False):
    values = np.asarray(values)
    if values.ndim == 1:
        values = values[:, None]
    nodata = None if rgb else 0 if categorical else NODATA
    grid = np.full((len(names), HEIGHT * WIDTH), nodata or 0, dtype=values.dtype)
    grid[:, cells] = values.T
    crs = rio.crs.CRS.from_wkt(json.loads(TMS.read_text())["crs"])
    with rio.Env(GDAL_TIFF_INTERNAL_MASK=True), MemoryFile() as mem:
        with mem.open(driver="GTiff", width=WIDTH, height=HEIGHT, count=len(names),
                      dtype=grid.dtype, crs=crs, transform=from_origin(-180, 70, 0.5, 0.5),
                      nodata=nodata) as dataset:
            dataset.write(grid.reshape(len(names), HEIGHT, WIDTH))
            dataset.descriptions = tuple(names)
            if rgb:
                dataset.colorinterp = (ColorInterp.red, ColorInterp.green, ColorInterp.blue)
                mask = np.zeros(HEIGHT * WIDTH, dtype=np.uint8)
                mask[cells] = 255
                dataset.write_mask(mask.reshape(HEIGHT, WIDTH))
        copy_raster(mem.name, path, driver="COG", compress="DEFLATE", blocksize=256,
                    overview_resampling="NEAREST" if categorical else "AVERAGE")


def read_tio2(root, ids):
    wac = pq.read_table(root / "chips/lunar_grid_halfdegree/merged_TiO2_map_resterio_reprojected.parquet",
                        columns=["chip_id", "chipvals"])
    values = dict(zip(wac["chip_id"].to_pylist(), wac["chipvals"].to_numpy(), strict=True))
    return np.array([values.get(key, np.nan) for key in ids], dtype=np.float32)


def predict_minerals(root, ids, cells, matrix, rng, tio2):
    chip_dir = root / "chips/lunar_grid_halfdegree"
    grs = pq.read_table(chip_dir / "lpgrs.parquet", columns=[
        "__index_level_0__", "PIXEL_INDEX", "W_FEO", "W_MGO", "W_AL2O3",
    ])
    grs_rows = {key: i for i, key in enumerate(grs["__index_level_0__"].to_pylist())}
    gi = [grs_rows[key] for key in ids]
    blocks = (cells // WIDTH // 20) * (WIDTH // 20) + cells % WIDTH // 20
    targets = [
        ("TiO2", tio2, blocks),
        *[(name, grs["W_" + name.upper()].to_numpy()[gi] * 100,
           grs["PIXEL_INDEX"].to_numpy()[gi]) for name in ["FeO", "MgO", "Al2O3"]],
    ]
    predictions, metrics = [], {}
    for name, y, groups in targets:
        group_ids = np.unique(groups)
        test_groups = rng.choice(group_ids, len(group_ids) // 5, replace=False)
        test = np.isin(groups, test_groups)
        train = np.flatnonzero(np.isfinite(y) & ~test)
        train = rng.choice(train, min(24000, len(train)), replace=False)
        test = np.flatnonzero(np.isfinite(y) & test)
        model = RandomForestRegressor(n_estimators=48, min_samples_leaf=6, max_features="sqrt",
                                      random_state=SEED, n_jobs=4)
        model.fit(matrix[train], y[train])
        values = model.predict(matrix).astype(np.float32)
        predictions.append(values)
        metrics[name] = {
            "training_samples": len(train),
            "holdout_samples": len(test),
            "holdout_mae": float(mean_absolute_error(y[test], values[test])),
        }
        print(f"{name}: {metrics[name]}", flush=True)
    return np.column_stack(predictions), [name + " (model estimate)" for name, _, _ in targets], metrics


def write_search(path, ids, cells, matrix, tio2):
    norms = np.linalg.norm(matrix, axis=1)
    if not np.isfinite(norms).all() or np.any(norms == 0):
        raise ValueError("Zero or invalid embedding norms cannot be indexed for cosine search")
    matrix.astype("<f4", copy=False).tofile(path / "standardized.f32")
    tio2.astype("<f4", copy=False).tofile(path / "tio2.f32")
    cell_to_row = np.full(WIDTH * HEIGHT, -1, dtype="<i4")
    cell_to_row[cells] = np.arange(len(ids))
    cell_to_row.tofile(path / "cells.i32")
    (path / "index.json").write_text(json.dumps({
        "chipIds": ids, "cells": cells.tolist(),
    }, separators=(",", ":")) + "\n")


def limits(values):
    return np.percentile(values, [2, 98], axis=0).T.tolist()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_root", type=Path, help="extracted lunarlab-public directory")
    parser.add_argument("--rasters", type=Path, help="omit to build only the private search index")
    parser.add_argument("--search", required=True, type=Path)
    args = parser.parse_args()
    args.search.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(SEED)
    grid = read_grid(args.archive_root)
    ids, matrix = read_embeddings(args.archive_root, grid)
    cells = np.array([grid[key] for key in ids])
    print(f"{len(ids)} embeddings; {WIDTH * HEIGHT - len(ids)} missing", flush=True)
    tio2 = read_tio2(args.archive_root, ids)
    write_search(args.search, ids, cells, matrix, tio2)
    if args.rasters is None:
        return
    args.rasters.mkdir(parents=True, exist_ok=True)

    model = PCA(n_components=32, svd_solver="randomized", random_state=SEED)
    reduced = model.fit_transform(matrix)
    pca = reduced[:, :4]
    rgb_limits = np.asarray(limits(pca[:, :3]))
    rgb = np.round(np.clip((pca[:, :3] - rgb_limits[:, 0]) /
                           (rgb_limits[:, 1] - rgb_limits[:, 0]), 0, 1) * 255).astype(np.uint8)
    write_cog(args.rasters / "pca-rgb.tif", rgb, cells, ["PC1", "PC2", "PC3"], rgb=True)
    write_cog(args.rasters / "pca.tif", pca, cells, ["PC1", "PC2", "PC3", "PC4"])

    clusters = MiniBatchKMeans(n_clusters=5, random_state=SEED, n_init=5, batch_size=2048)
    classes = clusters.fit_predict(reduced)
    order = np.argsort(np.argsort(clusters.cluster_centers_[:, 0])) + 1
    write_cog(args.rasters / "clusters.tif", order[classes].astype(np.uint8),
              cells, ["Cluster (1–5)"], categorical=True)

    sample = np.sort(rng.choice(len(ids), min(18000, len(ids)), replace=False))
    manifold = UMAP(n_neighbors=30, min_dist=0.15, metric="euclidean",
                    random_state=SEED, n_jobs=1, low_memory=True)
    umap = np.empty((len(ids), 2), dtype=np.float32)
    umap[sample] = manifold.fit_transform(reduced[sample])
    unseen = np.setdiff1d(np.arange(len(ids)), sample)
    for batch in np.array_split(unseen, max(1, len(unseen) // 10000)):
        if len(batch):
            umap[batch] = manifold.transform(reduced[batch])
    write_cog(args.rasters / "umap.tif", umap, cells, ["UMAP 1", "UMAP 2"])
    print(f"UMAP fit on {len(sample)} embedded chips", flush=True)

    minerals, names, metrics = predict_minerals(args.archive_root, ids, cells, matrix, rng, tio2)
    write_cog(args.rasters / "minerals.tif", minerals, cells, names)
    (args.rasters / "params.json").write_text(json.dumps({
        "seed": SEED,
        "pca_variance_ratio": model.explained_variance_ratio_.tolist(),
        "pca_ranges": limits(pca),
        "umap": {"fit_samples": len(sample), "n_neighbors": 30, "min_dist": 0.15,
                 "input_pca_dimensions": 32, "ranges": limits(umap)},
        "kmeans": {"k": 5, "input_pca_dimensions": 32},
        "mineral_ranges": limits(minerals),
        "mineral_holdouts": metrics,
    }, indent=2) + "\n")


if __name__ == "__main__":
    main()
