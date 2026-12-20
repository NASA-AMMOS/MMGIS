import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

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
      sidebar: [
        { label: "Overview", link: "/" },
        { label: "Setup", autogenerate: { directory: "setup" } },
        { label: "Configure", autogenerate: { directory: "configure" } },
        { label: "Tools", autogenerate: { directory: "tools" } },
        { label: "APIs", autogenerate: { directory: "apis" } },
        { label: "Database", autogenerate: { directory: "database" } },
        {
          label: "Data Processing",
          autogenerate: { directory: "data-processing" },
        },
        { label: "Auxiliary Scripts", link: "/scripts/" },
        { label: "Migration", autogenerate: { directory: "migration" } },
        { label: "Contributing", autogenerate: { directory: "contributing" } },
        { label: "Miscellaneous", autogenerate: { directory: "miscellaneous" } },
        { label: "License", link: "/license/" },
      ],
    }),
  ],
});
