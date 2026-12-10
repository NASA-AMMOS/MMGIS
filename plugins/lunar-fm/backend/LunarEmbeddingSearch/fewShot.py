"""Fit a regional-composition demo model from ten WAC-labeled LunarFM chips."""

import base64
import io
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image
from sklearn import config_context
from sklearn.ensemble import RandomForestRegressor


WIDTH, HEIGHT, DIMENSIONS = 720, 280, 768
RAMP = np.array([[68, 1, 84], [59, 82, 139], [33, 145, 140],
                 [94, 201, 98], [253, 231, 37]])


def make_overlay(predictions, cells, low, high):
    rgba = np.zeros((HEIGHT * WIDTH, 4), dtype=np.uint8)
    scaled = np.clip((predictions - low) / (high - low), 0, 1) if high > low else 0.5
    stops = np.linspace(0, 1, len(RAMP))
    rgba[cells, :3] = np.column_stack([
        np.interp(np.broadcast_to(scaled, predictions.shape), stops, band)
        for band in RAMP.T
    ])
    rgba[cells, 3] = 255
    buffer = io.BytesIO()
    Image.fromarray(rgba.reshape(HEIGHT, WIDTH, 4)).save(buffer, format="PNG")
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def predict(path, ids):
    index = json.loads((path / "index.json").read_text())
    rows = {key: row for row, key in enumerate(index["chipIds"])}
    if any(key not in rows for key in ids):
        return {"error": "At least one selected chip has no LunarFM embedding."}
    train = [rows[key] for key in ids]
    reference = np.fromfile(path / "tio2.f32", dtype="<f4")
    if not np.isfinite(reference[train]).all():
        return {"error": "Each training chip must have a valid WAC TiO₂ value."}
    matrix = np.memmap(path / "standardized.f32", mode="r", dtype="<f4",
                       shape=(len(rows), DIMENSIONS))
    model = RandomForestRegressor(n_estimators=48, max_features="sqrt", random_state=42, n_jobs=2)
    with config_context(assume_finite=True):
        model.fit(matrix[train], reference[train])
        predictions = model.predict(matrix)
    valid = np.isfinite(reference)
    correlation = None
    if np.ptp(reference[valid]) > 0 and np.ptp(predictions[valid]) > 0:
        correlation = float(np.corrcoef(predictions[valid], reference[valid])[0, 1])
    low, high = np.percentile(predictions, [2, 98]).tolist()
    return {
        "image": make_overlay(predictions, index["cells"], low, high),
        "range": [low, high],
        "correlation": correlation,
        "reference_count": int(valid.sum()),
        "predicted_count": len(predictions),
    }


if __name__ == "__main__":
    print(json.dumps(predict(Path(sys.argv[1]), json.loads(sys.argv[2])), allow_nan=False))
