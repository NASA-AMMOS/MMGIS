import { defineConfig } from "astro/config";
import { unified } from "@astrojs/markdown-remark";
import starlight from "@astrojs/starlight";
import { buildSidebar } from "./scripts/build-sidebar.mjs";
import { rehypeIndentSubsections } from "./scripts/rehype-indent-subsections.mjs";

export default defineConfig({
  site: "https://nasa-ammos.github.io",
  base: "/MMGIS",
  redirects: {
    "/configure/layers/attachments": "/MMGIS/layer-attachments",
    "/setup/mcp": "/MMGIS/mcp",
    "/setup/ldap": "/MMGIS/auth-providers/ldap",
    "/setup/stac": "/MMGIS/adjacent-servers/stac",
    "/setup/titiler": "/MMGIS/adjacent-servers/titiler",
    "/setup/tipg": "/MMGIS/adjacent-servers/tipg",
    "/setup/veloserver": "/MMGIS/adjacent-servers/veloserver",
  },
  markdown: {
    processor: unified({ rehypePlugins: [rehypeIndentSubsections] }),
  },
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
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/NASA-AMMOS/MMGIS",
        },
        {
          icon: "slack",
          label: "Slack",
          href: "https://nasa-ammos.slack.com/archives/C076L0Q1P4H",
        },
      ],
      editLink: {
        baseUrl: "https://github.com/NASA-AMMOS/MMGIS/edit/development/docs/",
      },
      customCss: ["./src/styles/custom.css"],
      // Docs live outside src/content/docs, so name their folders for asides to render
      markdown: {
        headingLinks: false,
        processedDirs: ["./pages", "./generated-plugin-docs"],
      },
      components: {
        Sidebar: "./src/components/Sidebar.astro",
        SiteTitle: "./src/components/SiteTitle.astro",
      },
      expressiveCode: {
        themes: ["tokyo-night", "github-light"],
        styleOverrides: {
          borderRadius: "6px",
          borderColor: "var(--sl-color-hairline-light)",
          codeBackground: ({ theme }) =>
            theme.type === "dark" ? "#16181d" : "#f6f8fa",
          frames: {
            editorTabBarBackground: ({ theme }) =>
              theme.type === "dark" ? "#1c1f26" : "#eef1f5",
            terminalTitlebarBackground: ({ theme }) =>
              theme.type === "dark" ? "#1c1f26" : "#eef1f5",
            frameBoxShadowCssValue: "none",
          },
        },
      },
      sidebar: buildSidebar(),
    }),
  ],
});
