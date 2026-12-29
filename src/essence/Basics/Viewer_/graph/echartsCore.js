/**
 * ECharts build for Viewer graphs: only the series types and components the
 * built-in graph types use, so the full library stays out of the bundle.
 * A graph type or `echartsOverrides` that needs anything else must register
 * it here.
 */
import * as echarts from 'echarts/core'
import {
    BarChart,
    BoxplotChart,
    HeatmapChart,
    LineChart,
    ParallelChart,
    SankeyChart,
    ScatterChart,
    SunburstChart,
} from 'echarts/charts'
import {
    AxisPointerComponent,
    BrushComponent,
    DatasetComponent,
    DataZoomComponent,
    GraphicComponent,
    GridComponent,
    LegendComponent,
    MarkAreaComponent,
    MarkLineComponent,
    MarkPointComponent,
    ParallelComponent,
    TitleComponent,
    ToolboxComponent,
    TooltipComponent,
    TransformComponent,
    VisualMapComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([
    BarChart,
    BoxplotChart,
    HeatmapChart,
    LineChart,
    ParallelChart,
    SankeyChart,
    ScatterChart,
    SunburstChart,
    AxisPointerComponent,
    BrushComponent,
    DatasetComponent,
    DataZoomComponent,
    GraphicComponent,
    GridComponent,
    LegendComponent,
    MarkAreaComponent,
    MarkLineComponent,
    MarkPointComponent,
    ParallelComponent,
    TitleComponent,
    ToolboxComponent,
    TooltipComponent,
    TransformComponent,
    VisualMapComponent,
    CanvasRenderer,
])

export default echarts
