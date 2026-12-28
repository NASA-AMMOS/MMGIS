/**
 * A `_FillValue` attribute as a number, or null when there is none to compare
 * against (NaN is always transparent, so it needs no comparison).
 *
 * xarray writes floating-point fill values into Zarr v3 attributes as base64 of
 * the little-endian float64, since JSON has no NaN.
 */
function decodeFill(fill) {
  let value = fill
  if (typeof fill === 'string') {
    value = Number(fill)
    if (Number.isNaN(value) && /^[A-Za-z0-9+/]{11}=$/.test(fill)) {
      const bytes = Uint8Array.from(atob(fill), (c) => c.charCodeAt(0))
      value = new DataView(bytes.buffer).getFloat64(0, true)
    }
  }
  if (typeof value === 'bigint') value = Number(value)
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * CF packing and no-data metadata of an array. Everything returned is in the
 * stored (packed) domain, which is what the shader compares.
 *
 * - `_FillValue` wins over the array's own `fill_value`. That one is mandatory
 *   in Zarr and 0 when the writer never chose one, so a 0 there is not taken to
 *   mean no-data: it would hide every real zero.
 * - `actual_range` is not read. It describes the unpacked data that is present,
 *   not which stored values are valid.
 */
export function readPacking(attrs = {}, groupAttrs = {}, arrayFillValue = null) {
  const number = (value, fallback) => (typeof value === 'number' ? value : fallback)
  const range = Array.isArray(attrs.valid_range) ? attrs.valid_range : []
  return {
    scaleFactor: attrs.scale_factor ?? groupAttrs.scale_factor ?? 1,
    addOffset: attrs.add_offset ?? groupAttrs.add_offset ?? 0,
    fillValue:
      attrs._FillValue != null ? decodeFill(attrs._FillValue) : decodeFill(arrayFillValue) || null,
    noDataMin: number(attrs.valid_min ?? range[0], -Infinity),
    noDataMax: number(attrs.valid_max ?? range[1], Infinity),
  }
}
