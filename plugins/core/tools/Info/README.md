---
title: Info
slug: tools/info
description: "Display the geojson properties field of a clicked point."
---

Display the geojson properties field of a clicked point. Any clicked feature will open the Info tool and display the data in JSON formatting. Some layer 'kinds' disable opening the Info tool and displaying data automatically, like the "Waypoints" kind layer.

To activate, left-click on the tool and then click on a feature in the Map view. The feature properties and geometry will be displayed on a panel on the left side of the web page. Left-clicking the Info icon will close the panel.

## Example Tool Tab Variables

```javascript
{
    "sortAlphabetically": true
}
```

_"sortAlphabetically"_: Whether to sort properties alphabetically or not. Defaults to true.

## Layer variables

Set these optional keys in a layer's **Variables** to use different properties for
the hover tooltip and the Info feature dropdown:

```json
{
    "useKeyAsName": "name",
    "useKeyAsDisplay": "summary",
    "useKeyAsID": "site_id"
}
```

The CursorShow interaction displays the summary on hover, while the Info dropdown
shows the site ID. Each override names one top-level string or numeric property.
If the property is missing or has another type, the usual name selection applies.
These settings do not change the feature's stored ID or click actions.
