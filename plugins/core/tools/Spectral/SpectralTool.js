import $ from 'jquery'
import * as echarts from 'echarts'
import L_ from '@basics/Layers_/Layers_'
import Map_ from '@basics/Map_/Map_'
import Help from '@basics/UserInterface_/components/Help/Help'
import TC_ from '@basics/ToolController_/ToolController_'
import tippy from 'tippy.js'

import './SpectralTool.css'

const helpKey = 'SpectralTool'

// Tool markup
// prettier-ignore
var markup = [
    "<div id='spectralTool'>",
        "<div id='spectralToolHeader'>",
            "<div class='left'>",
                "<div id='spectralToolTitle'>Spectral Profile</div>",
                Help.getComponent(helpKey),
            "</div>",
            "<div class='right'>",
                "<div id='spectralToolCopy' title='Copy Data to Clipboard'>",
                    "<i class='mdi mdi-clipboard-outline mdi-18px'></i>",
                "</div>",
                "<div id='spectralToolDownload' title='Download as CSV'>",
                    "<i class='mdi mdi-download mdi-18px'></i>",
                "</div>",
            "</div>",
        "</div>",
        "<div id='spectralToolLocation'>",
            "<div id='spectralToolLocationText'>Click on a NetCDF layer to view spectral profile</div>",
        "</div>",
        "<div id='spectralToolChart'>",
            "<!-- ECharts renders here -->",
        "</div>",
        "<div id='spectralToolNoData' style='display:none;'>",
            "No spectral data available at this location",
        "</div>",
    "</div>"
].join('\n');

const SpectralTool = {
    height: 0,
    width: 500,
    chartInstance: null,
    currentData: null,
    MMGISInterface: null,

    initialize: function () {
        if (L_.UserInterface_.isMobile === true) {
            this.width = 'full'
        }
    },

    make: function () {
        this.MMGISInterface = new interfaceWithMMGIS()
    },

    destroy: function () {
        if (this.chartInstance) {
            this.chartInstance.dispose()
            this.chartInstance = null
        }
        if (this.MMGISInterface) this.MMGISInterface.separateFromMMGIS()
    },

    getUrlString: function () {
        return ''
    },

    use: function (layerConfig, lon, lat) {
        // Query the backend for spectral data
        this.querySpectralData(layerConfig, lon, lat)
    },

    querySpectralData: function (layerConfig, lon, lat) {
        const { url, variable, group } = layerConfig

        if (!url || !variable) {
            console.error('SpectralTool: Missing layer configuration (url or variable)')
            $('#spectralToolNoData').show()
            $('#spectralToolChart').hide()
            return
        }

        // Build API URL
        const origin = window.location.origin
        const basePath = window.mmgisglobal.ROOT_PATH || ''

        // Resolve the NetCDF file path to an absolute URL for titiler-xarray
        let netcdfFileUrl = url
        if (netcdfFileUrl.startsWith('../../')) {
            netcdfFileUrl = `${origin}${basePath}/${netcdfFileUrl.substring(6)}`
        } else if (netcdfFileUrl.startsWith('/')) {
            netcdfFileUrl = `${origin}${basePath}${netcdfFileUrl}`
        }

        // Encode the file URL
        const encodedFileUrl = encodeURIComponent(netcdfFileUrl)

        let apiUrl = `${origin}${basePath}/titilerxarray/netcdf/point?url=${encodedFileUrl}&lon=${lon}&lat=${lat}&variable=${variable}`

        if (group) {
            apiUrl += `&group=${encodeURIComponent(group)}`
        }

        console.log('SpectralTool: Fetching', apiUrl)

        // Show loading state
        $('#spectralToolLocationText').text(`Querying ${lat.toFixed(4)}, ${lon.toFixed(4)}...`)
        $('#spectralToolNoData').hide()
        $('#spectralToolChart').show()

        // Fetch spectral data
        $.ajax({
            url: apiUrl,
            method: 'GET',
            success: (data) => {
                console.log('SpectralTool: Received data', data)
                this.currentData = data
                this.renderSpectralPlot(data)
                $('#spectralToolLocationText').html(
                    `Lat: ${lat.toFixed(4)}, Lon: ${lon.toFixed(4)} | ` +
                    `Pixel: (${data.pixel.x}, ${data.pixel.y})`
                )
            },
            error: (xhr, status, error) => {
                console.error('SpectralTool: Error fetching spectral data', error)
                $('#spectralToolNoData').text(
                    xhr.responseJSON?.detail || 'Error fetching spectral data'
                ).show()
                $('#spectralToolChart').hide()
                $('#spectralToolLocationText').text('Error')
            }
        })
    },

    renderSpectralPlot: function (data) {
        const { wavelengths, values, units } = data

        if (!wavelengths || !values || wavelengths.length === 0) {
            $('#spectralToolNoData').show()
            $('#spectralToolChart').hide()
            return
        }

        // Initialize ECharts if not already done
        const chartDom = document.getElementById('spectralToolChart')

        if (!this.chartInstance) {
            this.chartInstance = echarts.init(chartDom, null, {
                renderer: 'canvas'
            })

            // Handle resize
            window.addEventListener('resize', () => {
                if (this.chartInstance) {
                    this.chartInstance.resize()
                }
            })
        }

        // Prepare data for ECharts
        const chartData = wavelengths.map((wl, idx) => [wl, values[idx]])

        // ECharts renders to canvas and cannot interpret CSS variables, so
        // resolve theme colors to concrete strings (with readable fallbacks).
        const cssVar = (name, fallback) => {
            const v = getComputedStyle(chartDom).getPropertyValue(name).trim()
            return v || fallback
        }
        const textColor = cssVar('--color-f', '#e8e8e8')
        const axisColor = cssVar('--color-e', '#8a8a8a')
        const gridColor = cssVar('--color-d', '#4a4a4a')

        // Configure chart
        const option = {
            title: {
                text: 'Spectral Profile',
                left: 'center',
                top: 10,
                textStyle: {
                    fontSize: 16,
                    color: textColor
                }
            },
            tooltip: {
                trigger: 'axis',
                formatter: function(params) {
                    const p = params[0]
                    return `Wavelength: ${p.data[0]} nm<br/>${units}: ${p.data[1].toFixed(6)}`
                },
                backgroundColor: 'rgba(50, 50, 50, 0.9)',
                borderColor: '#333',
                textStyle: {
                    color: '#fff'
                }
            },
            toolbox: {
                feature: {
                    dataZoom: {
                        yAxisIndex: 'none',
                        title: {
                            zoom: 'Zoom',
                            back: 'Reset'
                        }
                    },
                    restore: {
                        title: 'Restore'
                    },
                    saveAsImage: {
                        name: 'spectral_profile',
                        title: 'Save as Image',
                        backgroundColor: '#fff'
                    }
                },
                right: 20
            },
            dataZoom: [
                {
                    type: 'inside',
                    start: 0,
                    end: 100,
                    zoomOnMouseWheel: true,
                    moveOnMouseMove: true
                },
                {
                    type: 'slider',
                    start: 0,
                    end: 100,
                    height: 20,
                    bottom: 12
                }
            ],
            grid: {
                left: 60,
                right: 40,
                top: 60,
                bottom: 100
            },
            xAxis: {
                type: 'value',
                name: 'Wavelength (nm)',
                nameLocation: 'middle',
                nameGap: 35,
                nameTextStyle: {
                    fontSize: 13,
                    color: textColor
                },
                axisLabel: {
                    color: textColor
                },
                axisLine: {
                    lineStyle: {
                        color: axisColor
                    }
                },
                splitLine: {
                    lineStyle: {
                        color: gridColor
                    }
                }
            },
            yAxis: {
                type: 'value',
                name: units,
                nameLocation: 'middle',
                nameGap: 45,
                nameTextStyle: {
                    fontSize: 13,
                    color: textColor
                },
                axisLabel: {
                    color: textColor,
                    formatter: function(value) {
                        return value.toFixed(4)
                    }
                },
                axisLine: {
                    lineStyle: {
                        color: axisColor
                    }
                },
                splitLine: {
                    lineStyle: {
                        color: gridColor
                    }
                }
            },
            series: [
                {
                    name: units,
                    type: 'line',
                    smooth: false,
                    symbol: 'none',
                    lineStyle: {
                        width: 2,
                        color: '#2196f3'
                    },
                    data: chartData
                }
            ]
        }

        this.chartInstance.setOption(option, true)
    }
}

//
function interfaceWithMMGIS() {
    this.separateFromMMGIS = function () {
        separateFromMMGIS()
    }

    // Get the tools container
    const divID = L_.UserInterface_.isMobile === true ? '#tools' : '#toolPanel'
    const toolsContainer = $(divID)
    toolsContainer.css('background', 'var(--color-a)')

    // Clear it
    toolsContainer.empty()

    // Add semantic container
    const tools = $('<div>').css('height', '100%').html(markup)

    // Add markup to container
    toolsContainer.append(tools)

    Help.finalize(helpKey)
    TC_.injectCloseButton()

    // Set up event handlers
    $('#spectralToolCopy').on('click', function() {
        SpectralTool.copyToClipboard()
    })

    $('#spectralToolDownload').on('click', function() {
        SpectralTool.downloadAsCSV()
    })

    // Tooltips
    tippy('#spectralToolCopy', {
        content: 'Copy spectral data to clipboard',
        placement: 'bottom',
        theme: 'blue',
    })

    tippy('#spectralToolDownload', {
        content: 'Download spectral data as CSV',
        placement: 'bottom',
        theme: 'blue',
    })

    function separateFromMMGIS() {
        $('#spectralToolCopy').off('click')
        $('#spectralToolDownload').off('click')
    }
}

// Export functions
SpectralTool.copyToClipboard = function() {
    if (!this.currentData) {
        return
    }

    const { wavelengths, values, units, location } = this.currentData

    // Format as tab-separated values
    let text = `Spectral Profile\n`
    text += `Location: Lat ${location.lat}, Lon ${location.lon}\n\n`
    text += `Wavelength (nm)\t${units}\n`

    for (let i = 0; i < wavelengths.length; i++) {
        text += `${wavelengths[i]}\t${values[i]}\n`
    }

    // Copy to clipboard
    navigator.clipboard.writeText(text).then(() => {
        console.log('SpectralTool: Copied to clipboard')
        // Visual feedback
        $('#spectralToolCopy i').removeClass('mdi-clipboard-outline').addClass('mdi-check')
        setTimeout(() => {
            $('#spectralToolCopy i').removeClass('mdi-check').addClass('mdi-clipboard-outline')
        }, 1000)
    }).catch(err => {
        console.error('SpectralTool: Failed to copy', err)
    })
}

SpectralTool.downloadAsCSV = function() {
    if (!this.currentData) {
        return
    }

    const { wavelengths, values, units, location } = this.currentData

    // Format as CSV
    let csv = `# Spectral Profile\n`
    csv += `# Location: Lat ${location.lat}, Lon ${location.lon}\n`
    csv += `Wavelength_nm,${units}\n`

    for (let i = 0; i < wavelengths.length; i++) {
        csv += `${wavelengths[i]},${values[i]}\n`
    }

    // Create download
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `spectral_profile_${location.lat}_${location.lon}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)

    console.log('SpectralTool: Downloaded CSV')
}

export default SpectralTool
