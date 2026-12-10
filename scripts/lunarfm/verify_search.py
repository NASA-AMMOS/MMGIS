#!/usr/bin/env python3
"""Compare the running demo API to NumPy's cosine search on the source parquet."""

import argparse
import json
from pathlib import Path
from time import perf_counter
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen

import numpy as np
import pyarrow.parquet as pq


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_root", type=Path)
    parser.add_argument("base_url")
    args = parser.parse_args()
    root = args.archive_root
    grid = pq.read_table(root / "chips/lunar_grid_halfdegree.parquet",
                         columns=["identifier", "centroid_lonlat"])
    grid_rows = dict(zip(grid["identifier"].to_pylist(), grid["centroid_lonlat"].to_pylist()))
    table = pq.read_table(
        root / "embeddings/lunar_grid_halfdegree_standardized_chiplevel_embeddings.parquet"
    ).combine_chunks()
    ids = np.array(table["chip_id"].to_pylist())
    matrix = table["embedding"].chunk(0).values.to_numpy().reshape(-1, 768).copy()
    matrix /= np.linalg.norm(matrix, axis=1, keepdims=True)
    rows = {key: i for i, key in enumerate(ids)}
    near = lambda x, y: min(grid_rows, key=lambda key:
                            (grid_rows[key][0] - x) ** 2 + (grid_rows[key][1] - y) ** 2
                            if key in rows else float("inf"))
    probes = [near(23.47, 0.67), near(-179.75, 10), near(179.75, 10)]
    url = args.base_url.rstrip("/") + "/api/lunarfm/similar?"
    for key in probes:
        lng, lat = grid_rows[key]
        row = rows[key]
        scores = matrix @ matrix[row]
        scores[row] = -np.inf
        candidates = np.argsort(scores)[-10:][::-1]
        started = perf_counter()
        with urlopen(url + urlencode({"lng": lng, "lat": lat, "k": 10}), timeout=10) as handle:
            result = json.load(handle)
        elapsed = (perf_counter() - started) * 1000
        source, *matches = [feature["properties"] for feature in result["features"]]
        assert source["chip_id"] == key
        assert [match["chip_id"] for match in matches] == ids[candidates].tolist()
        np.testing.assert_allclose([match["score"] for match in matches], scores[candidates], atol=1e-6)
        print(f"{key} ({lng}, {lat}): exact top 10 match; {result['search_ms']} ms worker / {elapsed:.0f} ms HTTP")
    missing = next((lng, lat) for key, (lng, lat) in grid_rows.items() if abs(lat) < 70 and key not in rows)
    try:
        with urlopen(url + urlencode({"lng": missing[0], "lat": missing[1]}), timeout=10):
            raise AssertionError("Missing cell should return 404")
    except HTTPError as exc:
        assert exc.code == 404, exc
        print(f"Missing cell {missing}: HTTP 404")


if __name__ == "__main__":
    main()
