import { test, expect } from "@playwright/test";
import {
  namesClass,
  legendClassKeys,
  shownClasses,
  setShownClasses,
  shownColorTable,
} from "../../src/essence/Basics/Layers_/legend/classFilter.js";

/**
 * classFilter unit tests — the Legend lets a classified raster be narrowed to
 * a chosen few of its named classes by sending TiTiler a shorter color table.
 */

const TABLE = {
  1: [70, 130, 180, 255],
  2: [90, 170, 120, 255],
  3: [220, 220, 120, 255],
  4: [0, 0, 0, 0],
};
const LEGEND = [
  { shape: "square", value: "Shoreline", propertyValue: 1 },
  { shape: "square", value: "Lowland", propertyValue: "2" },
  { shape: "square", value: "Slopes", propertyValue: 3 },
];

test.describe("legendClassKeys", () => {
  test("gives each named class its color table key", () => {
    expect(legendClassKeys(LEGEND, TABLE)).toEqual(["1", "2", "3"]);
    expect(legendClassKeys(LEGEND, JSON.stringify(TABLE))).toEqual(["1", "2", "3"]);
  });

  test("a row that is only its number still stands for its class", () => {
    const legend = [
      { shape: "square", value: "Water", propertyValue: 1 },
      { shape: "square", value: "3", propertyValue: 3 },
    ];
    expect(legendClassKeys(legend, TABLE)).toEqual(["1", "3"]);
    expect(legend.map(namesClass)).toEqual([true, false]);
    expect(namesClass({ value: "", propertyValue: 1 })).toBe(false);
  });

  test("leaves out entries that are not classes the table draws", () => {
    const legend = [
      { shape: "square", value: "No value" }, // no pixel value recorded
      { shape: "square", value: "Hidden", propertyValue: 4 }, // transparent
      { shape: "square", value: "Unlisted", propertyValue: 9 }, // not in table
      { shape: "continuous", value: "Low", propertyValue: 1 }, // a scale stop
      { shape: "square", value: "Off", propertyValue: 2, hideFromLegend: true },
      { shape: "square", value: "Lowland", propertyValue: 2 },
    ];
    expect(legendClassKeys(legend, TABLE)).toEqual([
      null, null, null, null, null, "2",
    ]);
  });

  test("offers nothing without a discrete color table", () => {
    expect(legendClassKeys(LEGEND, null)).toEqual([null, null, null]);
    expect(legendClassKeys(LEGEND, [[[0, 1], [0, 0, 0, 255]]])).toEqual([
      null, null, null,
    ]);
    expect(legendClassKeys("legend.png", TABLE)).toEqual([]);
  });
});

test.describe("shown classes", () => {
  test("a layer with no choice draws its whole table", () => {
    const layer = { cogColormapJson: TABLE };
    expect(shownClasses(layer)).toBeNull();
    expect(shownColorTable(layer)).toBe(TABLE);
  });

  test("a choice shortens the table to the chosen classes", () => {
    const layer = { cogColormapJson: JSON.stringify(TABLE) };
    setShownClasses(layer, ["1", "3"]);
    expect([...shownClasses(layer)]).toEqual(["1", "3"]);
    expect(shownColorTable(layer)).toEqual({ 1: TABLE[1], 3: TABLE[3] });
  });

  test("choosing none goes back to the whole table", () => {
    const layer = { cogColormapJson: TABLE };
    setShownClasses(layer, ["2"]);
    setShownClasses(layer, []);
    expect(shownClasses(layer)).toBeNull();
    expect(shownColorTable(layer)).toBe(TABLE);
    setShownClasses(layer, ["2"]);
    setShownClasses(layer, null);
    expect(shownColorTable(layer)).toBe(TABLE);
  });

  test("a choice the table no longer has is ignored", () => {
    const layer = { cogColormapJson: TABLE };
    setShownClasses(layer, ["9"]);
    expect(shownClasses(layer)).toBeNull();
    expect(shownColorTable(layer)).toBe(TABLE);
    setShownClasses(layer, ["9", "2"]);
    expect(shownColorTable(layer)).toEqual({ 2: TABLE[2] });
  });
});
