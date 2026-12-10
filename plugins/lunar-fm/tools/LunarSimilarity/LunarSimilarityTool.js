import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import ToolController_ from '@basics/ToolController_/ToolController_'
import L_ from '@basics/Layers_/Layers_'
import Map_ from '@basics/Map_/Map_'
import { IconButton } from '@design/components'

import MineralQueryPanel from './MineralQueryPanel'
import './LunarSimilarityTool.css'

const modeInstructions = {
    chip: 'Click the map to search from a lunar chip.',
    region: 'Click two opposite corners to draw a search box.',
    'few-shot': 'Mark five high and five low TiO₂ chips, then train a model.',
}
const normalizeLng = (lng) => ((lng + 180) % 360 + 360) % 360 - 180

async function api(url, request, options) {
    const response = await fetch(url, { ...options, signal: request.signal })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || 'LunarFM request failed.')
    return data
}

function LunarSimilarityPanel() {
    const [mode, setMode] = useState('chip')
    const [metric, setMetric] = useState('cosine')
    const [k, setK] = useState('10')
    const [minimum, setMinimum] = useState('')
    const [result, setResult] = useState(null)
    const [status, setStatus] = useState(modeInstructions.chip)
    const [mark, setMark] = useState('high')
    const [samples, setSamples] = useState([])
    const [prediction, setPrediction] = useState(null)
    const [busy, setBusy] = useState(false)
    const active = useRef(null)
    const corner = useRef(null)
    const rectangle = useRef(null)
    const layerId = L_.getToolVars('lunarsimilarity').resultsLayer
    const map = Map_.map
    const rootPath = (window.mmgisglobal.ROOT_PATH || '').replace(/\/$/, '')
    const apiPath = `${rootPath}/api/lunarfm`
    const high = samples.filter((sample) => sample.mark === 'high')
    const low = samples.filter((sample) => sample.mark === 'low')

    function beginRequest() {
        active.current?.abort()
        active.current = new AbortController()
        return active.current
    }

    function changeMode(next) {
        active.current?.abort()
        rectangle.current?.remove()
        rectangle.current = null
        corner.current = null
        L_.clearVectorLayer(layerId)
        setResult(null)
        setBusy(false)
        setMode(next)
        setStatus(modeInstructions[next])
    }

    useEffect(() => {
        return () => {
            active.current?.abort()
            rectangle.current?.remove()
            L_.clearVectorLayer(layerId)
        }
    }, [layerId])

    useEffect(() => {
        if (mode !== 'few-shot') return
        const group = window.L.layerGroup().addTo(map)
        for (const sample of samples) {
            const [lng, lat] = sample.chip.properties.centroid
            window.L.rectangle([[lat - 0.25, lng - 0.25], [lat + 0.25, lng + 0.25]], {
                color: sample.mark === 'high' ? '#ffce55' : '#51e5ff',
                weight: 2,
                fill: false,
                interactive: false,
            }).addTo(group)
        }
        return () => group.remove()
    }, [map, mode, samples])

    useEffect(() => {
        if (mode !== 'few-shot' || !prediction) return
        const overlay = window.L.imageOverlay(`data:image/png;base64,${prediction.image}`, [[-70, -180], [70, 180]], {
            opacity: 0.92,
            interactive: false,
            className: 'lunarSimilarityTool_prediction',
        }).addTo(map).bringToBack()
        return () => overlay.remove()
    }, [map, mode, prediction])

    useEffect(() => {
        if (mode === 'minerals') return
        const move = ({ latlng }) => {
            if (mode === 'region' && corner.current) rectangle.current.setBounds([corner.current, latlng])
        }
        const onClick = async ({ latlng }) => {
            if (!latlng) return
            const point = { lng: normalizeLng(latlng.lng), lat: latlng.lat }
            if (mode === 'few-shot') {
                if (busy) return
                if (samples.filter((sample) => sample.mark === mark).length >= 5) {
                    setStatus(`Already selected five ${mark} chips. Change label or remove a chip.`)
                    return
                }
                const request = beginRequest()
                try {
                    const data = await api(`${apiPath}/chip?${new URLSearchParams(point)}`, request)
                    if (request.signal.aborted) return
                    if (samples.some(({ chip }) => chip.id === data.chip.id)) {
                        setStatus('That chip is already selected.')
                        return
                    }
                    setSamples([...samples, { ...data, mark }])
                    setPrediction(null)
                    setStatus(`Marked ${data.chip.id} as ${mark}.`)
                } catch (error) {
                    if (!request.signal.aborted) setStatus(error.message)
                }
                return
            }

            const invalidMinimum = metric === 'cosine' && minimum !== '' &&
                (!Number.isFinite(Number(minimum)) || Number(minimum) < -1 || Number(minimum) > 1)
            if (!Number.isInteger(Number(k)) || Number(k) < 1 || Number(k) > 50 || invalidMinimum) {
                setStatus('Set results to 1–50 and an optional cosine score between −1 and 1.')
                return
            }
            const request = beginRequest()
            let query = point
            if (mode === 'region') {
                if (!corner.current) {
                    corner.current = latlng
                    rectangle.current?.remove()
                    rectangle.current = window.L.rectangle([latlng, latlng], {
                        color: '#ffce55', weight: 2, fillOpacity: 0.12, interactive: false,
                    }).addTo(map)
                    setResult(null)
                    L_.clearVectorLayer(layerId)
                    setStatus('Click the opposite corner to search outside the box.')
                    return
                }
                const start = corner.current
                corner.current = null
                rectangle.current.setBounds([start, latlng])
                query = {
                    west: normalizeLng(Math.min(start.lng, latlng.lng)),
                    span: Math.abs(start.lng - latlng.lng),
                    south: Math.max(-90, Math.min(start.lat, latlng.lat)),
                    north: Math.min(90, Math.max(start.lat, latlng.lat)),
                }
            }
            const params = new URLSearchParams({ ...query, k, metric })
            setStatus('Searching the LunarFM vectors…')
            setResult(null)
            L_.clearVectorLayer(layerId)
            try {
                const data = await api(`${apiPath}/similar?${params}`, request)
                if (request.signal.aborted) return
                const features = data.features.filter(
                    ({ properties }) => properties.rank === 0 || metric === 'l2' ||
                        minimum === '' || properties.score >= Number(minimum)
                )
                L_.updateVectorLayer(layerId, { ...data, features })
                const matches = features.filter(({ properties }) => properties.rank > 0)
                setResult({ ...data, source: features.find(({ properties }) => properties.rank === 0), matches })
                setStatus(`${matches.length} matches · ${data.search_ms} ms search`)
            } catch (error) {
                if (!request.signal.aborted) setStatus(error.message)
            }
        }
        map.on('click', onClick)
        map.on('mousemove', move)
        return () => {
            map.off('click', onClick)
            map.off('mousemove', move)
        }
    }, [apiPath, busy, k, layerId, map, mark, metric, minimum, mode, samples])

    function removeSample(id) {
        active.current?.abort()
        setSamples(samples.filter(({ chip }) => chip.id !== id))
        setPrediction(null)
        setStatus(modeInstructions['few-shot'])
    }

    async function train() {
        const request = beginRequest()
        setBusy(true)
        setPrediction(null)
        setStatus('Training from the ten selected chips…')
        try {
            const data = await api(`${apiPath}/few-shot`, request, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ high: high.map(({ chip }) => chip.id), low: low.map(({ chip }) => chip.id) }),
            })
            if (request.signal.aborted) return
            setPrediction(data)
            setStatus(`${data.predicted_count.toLocaleString()} chips predicted.`)
        } catch (error) {
            if (!request.signal.aborted) setStatus(error.message)
        } finally {
            if (!request.signal.aborted) setBusy(false)
        }
    }

    return (
        <div className='lunarSimilarityTool'>
            <div className='mmgisToolHeader'>
                <div>
                    <div>
                        <div className='mmgisToolTitle'>Lunar Similarity</div>
                    </div>
                    <div>
                        <IconButton
                            size='sm'
                            onClick={() => ToolController_.closeActiveTool()}
                            title='Close Lunar Similarity'
                        >
                            <i className='mdi mdi-close mdi-18px' />
                        </IconButton>
                    </div>
                </div>
            </div>
            <div className='lunarSimilarityTool_content'>
                <div className='lunarSimilarityTool_controls'>
                    <label>
                        Mode
                        <select value={mode} onChange={(e) => changeMode(e.target.value)}>
                            <option value='chip'>Single chip</option>
                            <option value='region'>Region search</option>
                            <option value='few-shot'>Few-shot TiO₂</option>
                            <option value='minerals'>Mineral query</option>
                        </select>
                    </label>
                    {(mode === 'chip' || mode === 'region') && (
                        <label>
                            Metric
                            <select value={metric} onChange={(e) => setMetric(e.target.value)}>
                                <option value='cosine'>Cosine</option>
                                <option value='l2'>L2 distance</option>
                            </select>
                        </label>
                    )}
                </div>
                {(mode === 'chip' || mode === 'region') && (
                    <>
                        <p>{mode === 'region'
                            ? 'Search by the mean embedding of the chips in your box, excluding those chips from the results.'
                            : 'Find similar embeddings, not the nearest places on the map.'}</p>
                        <div className='lunarSimilarityTool_controls'>
                            <label>
                                Results
                                <input type='number' min='1' max='50' value={k} onChange={(e) => setK(e.target.value)} />
                            </label>
                            {metric === 'cosine' && (
                                <label>
                                    Min. cosine
                                    <input type='number' min='-1' max='1' step='0.01' placeholder='Any'
                                        value={minimum} onChange={(e) => setMinimum(e.target.value)} />
                                </label>
                            )}
                        </div>
                    </>
                )}
                {mode === 'few-shot' && (
                    <>
                        <p>Pick five known high and five low TiO₂ chips. The model trains on their measured reference values, not the high/low tags.</p>
                        <div className='lunarSimilarityTool_controls'>
                            <label>
                                Label next chip
                                <select disabled={busy} value={mark} onChange={(e) => setMark(e.target.value)}>
                                    <option value='high'>High ({high.length}/5)</option>
                                    <option value='low'>Low ({low.length}/5)</option>
                                </select>
                            </label>
                            <button type='button' disabled={busy || high.length !== 5 || low.length !== 5} onClick={train}>
                                Train model
                            </button>
                        </div>
                    </>
                )}
                {mode === 'minerals' ? <MineralQueryPanel map={map} /> : <p role='status'>{status}</p>}
                {prediction && mode === 'few-shot' && (
                    <>
                        <p><strong>Pearson r: {prediction.correlation?.toFixed(3) ?? 'undefined'}</strong><br />
                            Compared with {prediction.reference_count.toLocaleString()} WAC reference chips, including the training chips.</p>
                        <div className='lunarSimilarityTool_predictionLegend' />
                        <p>{prediction.range.map((value) => value.toFixed(2)).join(' – ')} · WAC TiO₂ scale</p>
                    </>
                )}
                {mode === 'few-shot' && samples.length > 0 && (
                    <ul className='lunarSimilarityTool_results'>
                        {samples.map(({ chip, mark, tio2 }) => (
                            <li key={chip.id}>
                                <button type='button' disabled={busy} onClick={() => removeSample(chip.id)}
                                    title='Remove training chip'>
                                    <span>{mark === 'high' ? 'High' : 'Low'} · {chip.id}</span>
                                    <span>{tio2.toFixed(2)} ×</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                {result && (
                    <>
                        {result.source && <p className='lunarSimilarityTool_source'>Source: {result.source.properties.chip_id}</p>}
                        {result.region_size != null && <p className='lunarSimilarityTool_source'>Region: {result.region_size.toLocaleString()} chips</p>}
                        <p>{result.metric === 'l2' ? 'L2 distance · smaller is closer' : 'Cosine similarity · larger is closer'}</p>
                        <ol className='lunarSimilarityTool_results'>
                            {result.matches.map(({ properties }) => {
                                const [lng, lat] = properties.centroid
                                return (
                                    <li key={properties.chip_id}>
                                        <button type='button' onClick={() => map.setView([lat, lng], Math.max(6, map.getZoom()))}>
                                            <span>{properties.chip_id}</span>
                                            <span>{(properties.distance ?? properties.score).toFixed(4)}</span>
                                        </button>
                                    </li>
                                )
                            })}
                        </ol>
                    </>
                )}
            </div>
        </div>
    )
}

const LunarSimilarityTool = {
    height: 0,
    width: 310,
    disableLayerInteractions: true,
    make() {
        const panel = document.getElementById('toolPanel')
        if (!panel) return
        this._root = createRoot(panel)
        this._root.render(<LunarSimilarityPanel />)
    },
    destroy() {
        this._root?.unmount()
        this._root = null
    },
}

export default LunarSimilarityTool
