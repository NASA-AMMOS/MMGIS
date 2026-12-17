import { test, expect } from "@playwright/test";
import {
  MOVING_HANDLERS,
  isMapFrozen,
  setMapFrozen,
} from "../../src/essence/Basics/Map_/mapFreeze.js";

/**
 * mapFreeze unit tests — the map's freeze button turns off the gestures
 * that move the map, and puts back only the ones that were on.
 */

function handler(on) {
  return {
    on,
    enabled() { return this.on; },
    enable() { this.on = true; },
    disable() { this.on = false; },
  };
}

function fakeMap(off = []) {
  const map = {};
  MOVING_HANDLERS.forEach((name) => { map[name] = handler(!off.includes(name)); });
  return map;
}

const state = (map) => MOVING_HANDLERS.filter((name) => map[name].on);

test.describe("mapFreeze", () => {
  test("freezing turns off every gesture that moves the map", () => {
    const map = fakeMap();
    expect(setMapFrozen(map, true)).toBe(true);
    expect(isMapFrozen(map)).toBe(true);
    expect(state(map)).toEqual([]);
  });

  test("unfreezing puts back only what was on", () => {
    const map = fakeMap(["keyboard", "boxZoom"]);
    setMapFrozen(map, true);
    expect(setMapFrozen(map, false)).toBe(false);
    expect(isMapFrozen(map)).toBe(false);
    expect(state(map)).toEqual(["dragging", "scrollWheelZoom", "doubleClickZoom", "touchZoom"]);
  });

  test("freezing twice still remembers the first state", () => {
    const map = fakeMap();
    setMapFrozen(map, true);
    setMapFrozen(map, true);
    setMapFrozen(map, false);
    expect(state(map)).toEqual(MOVING_HANDLERS);
  });

  test("a tool turning dragging back on while frozen does not unlock the map", () => {
    // Draw's arrow edit: disable dragging on grab, enable it on release.
    const map = fakeMap();
    setMapFrozen(map, true);
    map.dragging.disable();
    map.dragging.enable();
    map.doubleClickZoom.enable();
    expect(map.dragging.on).toBe(false);
    expect(map.doubleClickZoom.on).toBe(false);
    expect(isMapFrozen(map)).toBe(true);
    setMapFrozen(map, false);
    expect(state(map)).toEqual(MOVING_HANDLERS);
  });

  test("a tool turning a gesture off while frozen keeps it off after unfreeze", () => {
    const map = fakeMap();
    setMapFrozen(map, true);
    map.dragging.disable();
    setMapFrozen(map, false);
    expect(map.dragging.on).toBe(false);
    map.dragging.enable();
    expect(map.dragging.on).toBe(true);
  });

  test("a tool turning on a gesture the mission had off, while frozen, gets it on unfreeze", () => {
    const map = fakeMap(["keyboard"]);
    setMapFrozen(map, true);
    map.keyboard.enable();
    expect(map.keyboard.on).toBe(false);
    setMapFrozen(map, false);
    expect(map.keyboard.on).toBe(true);
  });

  test("unfreezing puts the handlers' own methods back", () => {
    class Handler {
      constructor() { this.on = true; }
      enabled() { return this.on; }
      enable() { this.on = true; return this; }
      disable() { this.on = false; return this; }
    }
    const map = {};
    MOVING_HANDLERS.forEach((name) => { map[name] = new Handler(); });
    setMapFrozen(map, true);
    setMapFrozen(map, false);
    MOVING_HANDLERS.forEach((name) => {
      expect(Object.prototype.hasOwnProperty.call(map[name], "enable")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(map[name], "disable")).toBe(false);
    });
    map.dragging.disable();
    expect(map.dragging.on).toBe(false);
  });

  test("unfreezing a map that was never frozen changes nothing", () => {
    const map = fakeMap(["dragging"]);
    expect(setMapFrozen(map, false)).toBe(false);
    expect(map.dragging.on).toBe(false);
  });

  test("a map without a handler, or no map, is tolerated", () => {
    const map = fakeMap();
    delete map.touchZoom;
    expect(setMapFrozen(map, true)).toBe(true);
    expect(setMapFrozen(map, false)).toBe(false);
    expect(setMapFrozen(null, true)).toBe(false);
    expect(isMapFrozen(null)).toBe(false);
  });

  test("while frozen, a pinch over the map does not reach the browser", () => {
    const listeners = {};
    const container = {
      style: { touchAction: "pan-x" },
      addEventListener(type, fn) { listeners[type] = fn; },
      removeEventListener(type, fn) { if (listeners[type] === fn) delete listeners[type]; },
    };
    const map = fakeMap();
    map.getContainer = () => container;
    const fire = (type, props) => {
      let stopped = false;
      listeners[type]?.({ preventDefault() { stopped = true; }, ...props });
      return stopped;
    };

    setMapFrozen(map, true);
    expect(container.style.touchAction).toBe("none");
    expect(fire("touchmove", { touches: [{}, {}] })).toBe(true);
    expect(fire("touchmove", { touches: [{}] })).toBe(false);
    expect(fire("gesturestart", {})).toBe(true);
    expect(fire("wheel", { ctrlKey: true })).toBe(true);
    expect(fire("wheel", { ctrlKey: false })).toBe(false);

    setMapFrozen(map, false);
    expect(Object.keys(listeners)).toEqual([]);
    expect(container.style.touchAction).toBe("pan-x");
    expect(fire("touchmove", { touches: [{}, {}] })).toBe(false);
  });
});
