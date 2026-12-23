const { test, expect } = require("@playwright/test");
const fs = require("fs");
const os = require("os");
const path = require("path");

const policy = require("../../API/permissions/policy");
const mcpPolicy = require("../../plugins/core/backend/Mcp/policy");
const { listMissionFiles, parseAllowedExtensionsEnv } = require("../../plugins/core/backend/Utils/missionFiles");
const stacRouter = require("../../plugins/core/backend/Stac/routes/stac");
const utilsRouter = require("../../plugins/core/backend/Utils/routes/utils");

test.describe("mission.files.list RBAC & MCP ceiling", () => {
  test("granted only to superadmin, mission-scoped on tokens, off by default on MCP", () => {
    const superadmin = {
      authenticated: true,
      bindings: [{ role: "superadmin", scope: "global" }],
    };
    const superadminScopedToken = {
      authenticated: true,
      bindings: [{ role: "superadmin", scope: "global" }],
      token: { scopes: null, missions: ["Mars"] },
    };
    const missionAdmin = {
      authenticated: true,
      bindings: [{ role: "mission_admin", scope: "mission:Mars" }],
    };
    const dataAdmin = {
      authenticated: true,
      bindings: [{ role: "data_admin", scope: "global" }],
    };

    expect(policy.can(superadmin, "mission.files.list", { mission: "Mars" })).toBe(true);
    expect(policy.can(superadminScopedToken, "mission.files.list", { mission: "Mars" })).toBe(true);
    expect(policy.can(superadminScopedToken, "mission.files.list", { mission: "Lunar" })).toBe(false);
    expect(policy.can(missionAdmin, "mission.files.list", { mission: "Mars" })).toBe(false);
    expect(policy.can(dataAdmin, "mission.files.list", { mission: "Mars" })).toBe(false);

    const readCfg = mcpPolicy.config({ MCP_ENABLED: "true", MCP_READ_ONLY: "true" });
    const writeCfg = mcpPolicy.config({ MCP_ENABLED: "true", MCP_READ_ONLY: "false" });
    expect(readCfg.allowedCapabilities).not.toContain("mission.files.list");
    expect(writeCfg.allowedCapabilities).not.toContain("mission.files.list");
    expect(readCfg.allowedCapabilities).not.toContain("data.stac.write");
    expect(writeCfg.allowedCapabilities).not.toContain("data.stac.write");
  });
});

test.describe("listMissionFiles streaming, security, TMS skip & filtering", () => {
  let tmpRoot;

  test.beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mmgis-mission-files-"));
    const mars = path.join(tmpRoot, "Mars");
    const other = path.join(tmpRoot, "Other");
    fs.mkdirSync(path.join(mars, "Layers", "COGs"), { recursive: true });
    fs.mkdirSync(path.join(mars, "Layers", "Tiles", "0", "0"), { recursive: true });
    fs.mkdirSync(path.join(mars, "Layers", "Tiles", "1", "0"), { recursive: true });
    fs.mkdirSync(path.join(mars, "Layers", "Tiles", "2", "0"), { recursive: true });
    fs.mkdirSync(other, { recursive: true });

    fs.writeFileSync(path.join(mars, ".env"), "SECRET=1");
    fs.writeFileSync(path.join(mars, "tilemapresource.xml"), "<TileMap/>");
    fs.writeFileSync(path.join(mars, "Layers", "COGs", "jezero_dem_2026.tif"), "fake-tif");
    fs.writeFileSync(path.join(mars, "Layers", "COGs", "jezero_ortho.cog"), "fake-cog");
    fs.writeFileSync(path.join(mars, "Layers", "COGs", "notes.txt"), "hello");
    fs.writeFileSync(path.join(mars, "Layers", "Tiles", "tilemapresource.xml"), "<TileMap/>");
    fs.writeFileSync(path.join(mars, "Layers", "Tiles", "0", "0", "0.png"), "tile");
    fs.writeFileSync(path.join(other, "secret.tif"), "other-mission");
  });

  test.afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  test("lists files, skips dotfiles, enforces MCP_MISSION_FILES_ALLOWED_EXTENSIONS and pattern globs", async () => {
    expect(parseAllowedExtensionsEnv(".tif, .cog")).toEqual([".tif", ".cog"]);
    expect(parseAllowedExtensionsEnv('["tif", ".geojson"]')).toEqual([".tif", ".geojson"]);
    expect(parseAllowedExtensionsEnv("")).toBeNull();

    const top = await listMissionFiles({
      mission: "Mars",
      missionsRootDir: tmpRoot,
    });
    expect(top.status).toBe("success");
    expect(top.entries.some((e) => e.name === ".env")).toBe(false);
    // Presence of stray tilemapresource.xml in mission root must NOT block listing
    expect(top.entries.some((e) => e.name === "Layers" && e.type === "dir")).toBe(true);

    const filtered = await listMissionFiles({
      mission: "Mars",
      subpath: "Layers/COGs",
      env: { MCP_MISSION_FILES_ALLOWED_EXTENSIONS: ".tif,.cog" },
      missionsRootDir: tmpRoot,
    });
    expect(filtered.status).toBe("success");
    expect(filtered.allowedExtensions).toEqual([".tif", ".cog"]);
    expect(filtered.entries.map((e) => e.name).sort()).toEqual([
      "jezero_dem_2026.tif",
      "jezero_ortho.cog",
    ]);
    expect(filtered.entries.find((e) => e.name === "jezero_dem_2026.tif").url).toBe(
      "/Missions/Mars/Layers/COGs/jezero_dem_2026.tif"
    );

    const globbed = await listMissionFiles({
      mission: "Mars",
      recursive: true,
      maxDepth: 3,
      pattern: "*dem*.tif",
      env: { MCP_MISSION_FILES_ALLOWED_EXTENSIONS: ".tif,.cog" },
      missionsRootDir: tmpRoot,
    });
    expect(globbed.status).toBe("success");
    expect(globbed.entries.map((e) => e.path)).toEqual(["Layers/COGs/jezero_dem_2026.tif"]);
  });

  test("auto-skips numeric TMS tile pyramids during recursive walk and enforces limit/scan budgets", async () => {
    const rec = await listMissionFiles({
      mission: "Mars",
      subpath: "Layers",
      recursive: true,
      maxDepth: 3,
      missionsRootDir: tmpRoot,
    });
    expect(rec.status).toBe("success");
    const tilesEntry = rec.entries.find((e) => e.name === "Tiles");
    expect(tilesEntry).toBeTruthy();
    expect(tilesEntry.type).toBe("tileset_dir");
    expect(tilesEntry.skippedReason).toBe("tms_tile_pyramid");
    expect(tilesEntry.hasTilemapResource).toBe(true);
    expect(tilesEntry.tilemapResourceUrl).toBe(
      "/Missions/Mars/Layers/Tiles/tilemapresource.xml"
    );
    expect(rec.entries.some((e) => e.path.includes("Tiles/0"))).toBe(false);

    // Flat extension filter omits intermediate dirs and returns only matching file locations
    const allCogs = await listMissionFiles({
      mission: "Mars",
      recursive: true,
      maxDepth: 3,
      extensions: [".tif", ".cog"],
      missionsRootDir: tmpRoot,
    });
    expect(allCogs.status).toBe("success");
    expect(allCogs.entries.every((e) => e.type === "file")).toBe(true);
    expect(allCogs.entries.map((e) => e.path).sort()).toEqual([
      "Layers/COGs/jezero_dem_2026.tif",
      "Layers/COGs/jezero_ortho.cog",
    ]);

    // Pattern search for tilemapresource.xml finds pyramid manifests without recursing into tiles
    const tilemaps = await listMissionFiles({
      mission: "Mars",
      recursive: true,
      maxDepth: 3,
      pattern: "tilemapresource.xml",
      missionsRootDir: tmpRoot,
    });
    expect(tilemaps.status).toBe("success");
    expect(tilemaps.entries.map((e) => e.path).sort()).toEqual([
      "Layers/Tiles/tilemapresource.xml",
      "tilemapresource.xml",
    ]);

    const limited = await listMissionFiles({
      mission: "Mars",
      subpath: "Layers/COGs",
      limit: 1,
      missionsRootDir: tmpRoot,
    });
    expect(limited.status).toBe("success");
    expect(limited.entries.length).toBe(1);
    expect(limited.truncated).toBe(true);
    expect(limited.truncatedReason).toBe("limit");

    const scanCapped = await listMissionFiles({
      mission: "Mars",
      subpath: "Layers/COGs",
      maxScanned: 1,
      missionsRootDir: tmpRoot,
    });
    expect(scanCapped.status).toBe("success");
    expect(scanCapped.truncated).toBe(true);
    expect(scanCapped.truncatedReason).toBe("scan_budget");
  });

  test("blocks path traversal and escaping symlinks", async () => {
    const traversal = await listMissionFiles({
      mission: "Mars",
      subpath: "../Other",
      missionsRootDir: tmpRoot,
    });
    expect(traversal.status).toBe("failure");
    expect(traversal.httpStatus).toBe(400);

    const linkPath = path.join(tmpRoot, "Mars", "escape_link");
    fs.symlinkSync(path.join(tmpRoot, "Other"), linkPath);
    const viaLink = await listMissionFiles({
      mission: "Mars",
      subpath: "escape_link",
      missionsRootDir: tmpRoot,
    });
    expect(viaLink.status).toBe("failure");
    expect(viaLink.httpStatus).toBe(400);

    // Explicit dot-directory subpath is blocked
    fs.mkdirSync(path.join(tmpRoot, "Mars", ".git"), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, "Mars", ".git", "config"), "secret");
    const dotDir = await listMissionFiles({
      mission: "Mars",
      subpath: ".git",
      missionsRootDir: tmpRoot,
    });
    expect(dotDir.status).toBe("failure");
    expect(dotDir.httpStatus).toBe(400);

    // maxDepth: 0 with recursive: true does not recurse into subdirectories
    const depthZero = await listMissionFiles({
      mission: "Mars",
      recursive: true,
      maxDepth: 0,
      missionsRootDir: tmpRoot,
    });
    expect(depthZero.status).toBe("success");
    expect(depthZero.entries.some((e) => e.path.includes("Layers/COGs"))).toBe(false);
  });
});

test.describe("MCP registration for list_mission_files (MCP-only) and STAC write tools", () => {
  test("list_mission_files is MCP-only (not on utils HTTP router) and stac registers 5 data.stac.write tools", async () => {
    const utilsHasHttpRoute = (utilsRouter._routeMetadata || []).some(
      (r) =>
        r.path === "/listMissionFiles" ||
        (r.surfaces && r.surfaces.mcp && r.surfaces.mcp.name === "list_mission_files")
    );
    expect(utilsHasHttpRoute).toBe(false);

    const { z } = await import("zod");
    const mcpTools = require("../../plugins/core/backend/Mcp/tools");
    const allTools = mcpTools.buildToolDefinitions(z);
    const listTool = allTools.find((t) => t.name === "list_mission_files");
    expect(listTool).toBeTruthy();
    expect(listTool.capability).toBe("mission.files.list");
    expect(listTool.mutating).toBe(false);
    expect(listTool.missionArg).toBe("mission");

    const stacWriteTools = (stacRouter._routeMetadata || [])
      .filter((r) => r.surfaces && r.surfaces.mcp && r.capability === "data.stac.write")
      .map((r) => ({ name: r.surfaces.mcp.name, mutating: r.surfaces.mcp.mutating }))
      .sort((a, b) => a.name.localeCompare(b.name));

    expect(stacWriteTools).toEqual([
      { name: "create_stac_collection", mutating: true },
      { name: "delete_stac_collection", mutating: true },
      { name: "delete_stac_item", mutating: true },
      { name: "update_stac_collection", mutating: true },
      { name: "upsert_stac_items", mutating: true },
    ]);
  });

  test("initialize instructions are dynamically filtered by caller role and MCP ceilings", async () => {
    const { z } = await import("zod");
    const mcpTools = require("../../plugins/core/backend/Mcp/tools");
    const mcpPolicy = require("../../plugins/core/backend/Mcp/policy");
    const { buildServerInstructions } = require("../../plugins/core/backend/Mcp/routes/mcp");

    const allTools = mcpTools.buildToolDefinitions(z);
    const fullCfg = mcpPolicy.config({
      MCP_ENABLED: "true",
      MCP_READ_ONLY: "false",
      MCP_ALLOWED_CAPABILITIES:
        "site.view,mission.view,mission.layer.edit,mission.config.edit,mission.files.list,mission.create,mission.manage,groups.manage,options.manage,data.geodatasets.read,data.geodatasets.write,data.datasets.read,data.datasets.write,data.stac.read,data.stac.write",
    });

    const defaultCfg = mcpPolicy.config({
      MCP_ENABLED: "true",
      MCP_READ_ONLY: "false",
    });

    const forPrincipal = (principal, cfg = fullCfg) => {
      const visible = allTools.filter(
        (t) =>
          (typeof t.isEnabled !== "function" || t.isEnabled()) &&
          mcpPolicy.canListTool(principal, t, cfg)
      );
      return buildServerInstructions(visible, cfg);
    };

    const viewerDefaultText = forPrincipal(
      {
        authenticated: true,
        id: "v",
        username: "v",
        bindings: [{ role: "viewer", scope: "mission:m1" }],
      },
      defaultCfg
    );
    expect(viewerDefaultText).toContain("Access mode: read-only");
    expect(viewerDefaultText).not.toContain("list_mission_files");
    expect(viewerDefaultText).not.toContain("expectedVersion");
    expect(viewerDefaultText).not.toContain("rollback_mission_config");
    expect(viewerDefaultText).not.toContain("STAC collections");
    expect(viewerDefaultText).not.toContain("GeoDatasets");

    const layerEditorText = forPrincipal(
      {
        authenticated: true,
        id: "le",
        username: "le",
        bindings: [{ role: "layer_editor", scope: "mission:m1" }],
      },
      defaultCfg
    );
    expect(layerEditorText).toContain("expectedVersion");
    expect(layerEditorText).not.toContain("placement.path");
    expect(layerEditorText).not.toContain("rollback_mission_config");
    expect(layerEditorText).not.toContain("list_mission_files");
    expect(layerEditorText).not.toContain("STAC collections");

    const prevWithStac = process.env.WITH_STAC;
    process.env.WITH_STAC = "true";
    try {
      const dataAdminText = forPrincipal({
        authenticated: true,
        id: "da",
        username: "da",
        bindings: [{ role: "data_admin", scope: "global" }],
      });
      expect(dataAdminText).toContain("GeoDatasets");
      expect(dataAdminText).toContain("Datasets");
      expect(dataAdminText).toContain("create_stac_collection");
      expect(dataAdminText).not.toContain("list_mission_files");
      expect(dataAdminText).not.toContain("expectedVersion");

      const superAdminFullText = forPrincipal({
        authenticated: true,
        id: "sa",
        username: "sa",
        bindings: [{ role: "superadmin", scope: "global" }],
      });
      expect(superAdminFullText).toContain("list_mission_files");
      expect(superAdminFullText).toContain("create_stac_collection");
      expect(superAdminFullText).toContain("expectedVersion");
      expect(superAdminFullText).toContain("rollback_mission_config");
      expect(superAdminFullText).not.toContain("Access mode: read-only");
    } finally {
      if (prevWithStac === undefined) delete process.env.WITH_STAC;
      else process.env.WITH_STAC = prevWithStac;
    }
  });
});
