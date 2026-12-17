import { test, expect } from "@playwright/test";
import { expressionBand } from "../../src/essence/Basics/Layers_/LayerUtils.js";

/**
 * expressionBand unit tests — an expression that only names a band reads that
 * band's pixel values, so the Identifier may still name them from the layer's
 * classes; one that computes something does not.
 */

test.describe("expressionBand", () => {
  test("a lone band reference is that band", () => {
    expect(expressionBand("b1")).toBe(1);
    expect(expressionBand(" B3 ")).toBe(3);
    expect(expressionBand("asset_b2")).toBe(2);
    expect(expressionBand("((b12))")).toBe(12);
  });

  test("anything computed is no band", () => {
    expect(expressionBand("b1*2")).toBe(null);
    expect(expressionBand("(b1-b2)/(b1+b2)")).toBe(null);
    expect(expressionBand("b1;b2")).toBe(null);
    expect(expressionBand("(b1)+(b2)")).toBe(null);
    expect(expressionBand("b0")).toBe(null);
    expect(expressionBand("")).toBe(null);
    expect(expressionBand(null)).toBe(null);
  });
});
