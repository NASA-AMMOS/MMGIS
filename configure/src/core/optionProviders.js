/**
 * Dropdown options a plugin can't know when it writes its manifest.
 *
 * A metaconfig `dropdown`/`searchdropdown` normally lists its `options`
 * literally, which works for "circle | square" and not at all for "a property
 * of this layer's data" — the case every plugin that reads feature properties
 * has, and which therefore ends up as an unchecked free-text field. Such a
 * component names a provider instead:
 *
 *     { "type": "dropdown", "name": "Azimuth property",
 *       "field": "variables.layerAttachments.lookDirection.azimuthProp",
 *       "optionsFrom": "layerProperties" }
 *
 * Providers are async, resolved once per (provider, layer) and cached for the
 * session; `options`, if also given, is what the field shows until (and if) the
 * provider answers.
 *
 * @module optionProviders
 */

const _cache = {}

const _domain = () => {
  const g = window.mmgisglobal || {}
  let domain =
    g.NODE_ENV === "development" ? "http://localhost:8888/" : g.ROOT_PATH || ""
  if (domain.length > 0 && !domain.endsWith("/")) domain += "/"
  return domain
}

const _json = async (url) => {
  const res = await fetch(url, { credentials: "same-origin" })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return res.json()
}

const _postJson = async (url, body = {}) => {
  const res = await fetch(url, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return res.json()
}

const _collectCoordPropertyKeys = (coordProps, keys) => {
  if (!coordProps || typeof coordProps !== "object") return false
  let found = false
  if (Array.isArray(coordProps)) {
    const sample = coordProps.find((v) => v && typeof v === "object")
    if (sample) {
      Object.keys(sample).forEach((k) => keys.add(k))
      found = true
    }
    return found
  }
  Object.entries(coordProps).forEach(([k, v]) => {
    if (Array.isArray(v)) {
      const sample = v.find((el) => el && typeof el === "object")
      if (sample) {
        Object.keys(sample).forEach((sk) => keys.add(sk))
      } else {
        keys.add(k)
      }
      found = true
    } else {
      keys.add(k)
      found = true
    }
  })
  return found
}

/**
 * Property names of the layer's own features, linked Postgres datasets,
 * Enhanced GeoJSON `coord_properties`, and virtual geometry fields.
 */
async function layerProperties({ layer, missionPath }) {
  const url = typeof layer?.url === "string" ? layer.url : ""
  const keys = new Set()
  let hasCoordProps = false
  let hasVectorData = false

  const isGeodataset =
    layer?.sourceType === "geodatasets" ||
    url.toLowerCase().startsWith("geodatasets:")

  if (isGeodataset && url.length > 0) {
    const name = url.toLowerCase().startsWith("geodatasets:")
      ? url.split(":").slice(1).join(":").split("?")[0]
      : url.split("?")[0]
    try {
      const data = await _json(
        `${_domain()}api/geodatasets/schema?layers=${encodeURIComponent(name)}`
      )
      Object.keys(data?.schema || {}).forEach((k) => keys.add(k))
      hasVectorData = true
    } catch (err) {
      console.warn("optionProviders: geodataset schema fetch failed", err)
    }
  } else if (url.length > 0 && /\.(geojson|json)(\?.*)?$/i.test(url)) {
    try {
      const absolute = /^https?:\/\//i.test(url)
      const data = await _json(
        absolute ? url : `${_domain()}${missionPath || ""}${url}`
      )
      for (const feature of (data?.features || []).slice(0, 50)) {
        const props = feature?.properties || {}
        for (const k of Object.keys(props)) {
          if (k === "coord_properties") {
            if (_collectCoordPropertyKeys(props.coord_properties, keys)) {
              hasCoordProps = true
            }
          } else {
            keys.add(k)
          }
        }
      }
      hasVectorData = true
    } catch (err) {
      console.warn("optionProviders: geojson sample fetch failed", err)
    }
  }

  // Also sample columns from any linked Postgres datasets on this layer
  const datasetNames = new Set()
  const links = layer?.variables?.datasetLinks
  if (Array.isArray(links)) {
    links.forEach((lnk) => {
      if (lnk?.dataset && typeof lnk.dataset === "string") {
        datasetNames.add(lnk.dataset)
      }
    })
  }
  const graphs = layer?.variables?.graphs
  if (Array.isArray(graphs)) {
    graphs.forEach((g) => {
      if (g?.dataset && typeof g.dataset === "string") {
        datasetNames.add(g.dataset)
      }
    })
  }
  for (const dsName of datasetNames) {
    try {
      const res = await _postJson(`${_domain()}api/datasets/get`, {
        queries: JSON.stringify([{ dataset: dsName, limit: 1 }]),
      })
      const firstResult = Array.isArray(res?.body) ? res.body[0] : null
      const rows = Array.isArray(firstResult?.results)
        ? firstResult.results
        : []
      if (rows[0] && typeof rows[0] === "object") {
        Object.keys(rows[0]).forEach((k) => keys.add(k))
        hasVectorData = true
      }
    } catch (err) {
      console.warn("optionProviders: dataset sample fetch failed", err)
    }
  }

  if (hasVectorData || keys.size > 0) {
    keys.add("$lon")
    keys.add("$lat")
    keys.add("$depth")
    keys.add("$id")
    if (hasCoordProps) keys.add("$vertexIndex")
  }

  return [...keys].sort()
}

/** Registered MMGIS Postgres dataset names. */
async function datasets() {
  try {
    const res = await _postJson(`${_domain()}api/datasets/entries`, {})
    const entries = Array.isArray(res?.body?.entries) ? res.body.entries : []
    return entries
      .map((e) => e?.name)
      .filter((n) => typeof n === "string" && n.length > 0)
      .sort()
  } catch (err) {
    console.warn("optionProviders: datasets entries fetch failed", err)
    return []
  }
}

/** Every layer in the mission being configured, by name. */
async function layers({ configuration }) {
  const names = []
  const walk = (list) => {
    ;(list || []).forEach((l) => {
      if (l?.name) names.push(l.name)
      if (l?.sublayers) walk(l.sublayers)
    })
  }
  walk(configuration?.layers)
  return names
}

/** Registered layer type ids, including plugin types. */
async function layerTypes({ layerTypeConfiguration }) {
  return Object.keys(layerTypeConfiguration || {}).sort()
}

export const OPTION_PROVIDERS = { layerProperties, layers, layerTypes, datasets }

/** Provider names, for validation and for the docs table. */
export const OPTION_PROVIDER_NAMES = Object.keys(OPTION_PROVIDERS)

/**
 * Resolve a named provider. Never throws: a provider that fails logs and
 * answers with nothing, so a settings form still renders.
 *
 * @param {string} name
 * @param {object} ctx { layer, configuration, layerTypeConfiguration, missionPath }
 * @returns {Promise<Array>}
 */
export async function resolveOptions(name, ctx = {}) {
  const provider = OPTION_PROVIDERS[name]
  if (provider == null) {
    console.warn(
      `Maker: unknown optionsFrom '${name}'. Known providers: ${OPTION_PROVIDER_NAMES.join(
        ", "
      )}.`
    )
    return []
  }

  const dsSig = [
    ...(Array.isArray(ctx.layer?.variables?.datasetLinks)
      ? ctx.layer.variables.datasetLinks.map((l) => l?.dataset || "")
      : []),
    ...(Array.isArray(ctx.layer?.variables?.graphs)
      ? ctx.layer.variables.graphs.map((g) => g?.dataset || "")
      : []),
  ]
    .filter(Boolean)
    .sort()
    .join(",")

  const key = `${name}|${ctx.layer?.uuid || ctx.layer?.name || ""}|${
    ctx.layer?.sourceType || ""
  }|${ctx.layer?.url || ""}|${dsSig}`
  if (_cache[key] !== undefined) return _cache[key]

  try {
    const options = (await provider(ctx)) || []
    _cache[key] = options
    return options
  } catch (err) {
    console.warn(`Maker: optionsFrom '${name}' failed`, err)
    return []
  }
}

const optionProviders = {
  OPTION_PROVIDERS,
  OPTION_PROVIDER_NAMES,
  resolveOptions,
}

export default optionProviders
