import { test, expect } from "@playwright/test";
import { hasVisiblePolygonFill } from "../../src/essence/Basics/Map_/polygonFill.js";

test("a polygon without a visible fill lets clicks through", () => {
  for (const style of [
    { fill: false },
    { fillOpacity: 0 },
    { fillOpacity: "0" },
    { fillColor: "rgba(12, 34, 56, 0)" },
    { fillColor: "transparent" },
    { color: "#12345600" },
  ]) {
    expect(hasVisiblePolygonFill({ fill: true, ...style })).toBe(false);
  }
});

test("visible fills and unresolved CSS colors preserve the selection", () => {
  for (const style of [
    {},
    { fillOpacity: 0.01 },
    { fillColor: "rgba(12, 34, 56, 0.5)" },
    { fillColor: "red", color: "transparent" },
    { fillColor: "var(--fill)" },
  ]) {
    expect(hasVisiblePolygonFill({ fill: true, ...style })).toBe(true);
  }
});

test("SVG patterns replace the fill color but respect fill opacity", () => {
  const style = { fill: true, fillPattern: {}, fillColor: "transparent" };
  expect(hasVisiblePolygonFill(style)).toBe(true);
  expect(hasVisiblePolygonFill(style, false)).toBe(false);
  expect(hasVisiblePolygonFill({ ...style, fillOpacity: 0 })).toBe(false);
});
