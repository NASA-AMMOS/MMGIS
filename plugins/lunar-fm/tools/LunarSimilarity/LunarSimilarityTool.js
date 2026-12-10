import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import ToolController_ from '@basics/ToolController_/ToolController_'
import L_ from '@basics/Layers_/Layers_'
import Map_ from '@basics/Map_/Map_'
import { IconButton } from '@design/components'

import './LunarSimilarityTool.css'

function LunarSimilarityPanel() {
    const [k, setK] = useState('10')
    const [minimum, setMinimum] = useState('')
    const [result, setResult] = useState(null)
    const [status, setStatus] = useState('Click the map to search from a lunar chip.')
    const options = useRef({})
    const layerId = L_.getToolVars('lunarsimilarity').resultsLayer
    const map = Map_.map
    const rootPath = (window.mmgisglobal.ROOT_PATH || '').replace(/\/$/, '')

    useEffect(() => {
        options.current = { k, minimum }
    }, [k, minimum])

    useEffect(() => {
        let active
        const onClick = async ({ latlng }) => {
            if (!latlng) return
            active?.abort()
            const { k, minimum } = options.current
            if (!Number.isInteger(Number(k)) || Number(k) < 1 || Number(k) > 50 ||
                (minimum !== '' && (Number(minimum) < -1 || Number(minimum) > 1))) {
                setStatus('Set results to 1–50 and an optional score between −1 and 1.')
                return
            }
            const request = new AbortController()
            active = request
            const { lat, lng } = latlng
            const longitude = ((lng + 180) % 360 + 360) % 360 - 180
            const params = new URLSearchParams({ lng: longitude, lat, k })
            setStatus('Searching the LunarFM vectors…')
            setResult(null)
            L_.clearVectorLayer(layerId)
            try {
                const response = await fetch(`${rootPath}/api/lunarfm/similar?${params}`, {
                    signal: request.signal,
                })
                const data = await response.json()
                if (request.signal.aborted) return
                if (!response.ok) {
                    setStatus(data.error || 'LunarFM search is unavailable.')
                    return
                }
                const features = data.features.filter(
                    ({ properties }) => properties.rank === 0 || minimum === '' || properties.score >= Number(minimum)
                )
                L_.updateVectorLayer(layerId, { ...data, features })
                setResult(features)
                setStatus(`${features.length - 1} matches · ${data.search_ms} ms search`)
            } catch {
                if (!request.signal.aborted) setStatus('Could not reach LunarFM search.')
            }
        }
        map.on('click', onClick)
        return () => {
            active?.abort()
            map.off('click', onClick)
            L_.clearVectorLayer(layerId)
        }
    }, [layerId, map, rootPath])

    const source = result?.[0]?.properties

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
                <p>Find chips with similar LunarFM embeddings. Scores are cosine similarity, not geographic proximity.</p>
                <div className='lunarSimilarityTool_controls'>
                    <label>
                        Results
                        <input type='number' min='1' max='50' value={k} onChange={(e) => setK(e.target.value)} />
                    </label>
                    <label>
                        Min. cosine
                        <input type='number' min='-1' max='1' step='0.01' placeholder='Any'
                            value={minimum} onChange={(e) => setMinimum(e.target.value)} />
                    </label>
                </div>
                <p role='status'>{status}</p>
                {source && (
                    <>
                        <p className='lunarSimilarityTool_source'>Source: {source.chip_id}</p>
                        <ol className='lunarSimilarityTool_results'>
                            {result.slice(1).map(({ properties }) => {
                                const [lng, lat] = properties.centroid
                                return (
                                    <li key={properties.chip_id}>
                                        <button type='button' onClick={() => map.setView([lat, lng], Math.max(6, map.getZoom()))}>
                                            <span>{properties.chip_id}</span>
                                            <span>{properties.score.toFixed(4)}</span>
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
