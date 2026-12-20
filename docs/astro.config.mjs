import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { buildSidebar } from "./scripts/build-sidebar.mjs";

export default defineConfig({
  site: "https://nasa-ammos.github.io",
  base: "/MMGIS",
  integrations: [
    starlight({
      title: "MMGIS",
      description:
        "Web-based Spatial Data Infrastructure for Planetary Science Operations",
      logo: {
        src: "./assets/images/logo-small-text.png",
        alt: "MMGIS",
        replacesTitle: true,
      },
      favicon: "/favicon.ico",
      social: {
        github: "https://github.com/NASA-AMMOS/MMGIS",
        slack: "https://nasa-ammos.slack.com/archives/C076L0Q1P4H",
      },
      editLink: {
        baseUrl: "https://github.com/NASA-AMMOS/MMGIS/edit/development/docs/pages/",
      },
      customCss: ["./src/styles/custom.css"],
      sidebar: buildSidebar(),
    }),
  ],
});
