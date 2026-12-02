import Filtering from '@basics/Layers_/Filtering/Filtering'
import vectorExport from '../Vector/export'
import { FilterSettings } from '../Vector/settings'

const querySettings = {
    export: vectorExport,
    sections(layer) {
        if (!Filtering.isFilterable(layer.name)) return []

        return [
            {
                id: 'filter',
                label: 'Filter',
                icon: 'filter-variant',
                order: 10,
                Component: FilterSettings,
            },
        ]
    },
}

export default querySettings
