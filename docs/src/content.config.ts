import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { docsSchema } from "@astrojs/starlight/schema";

export const collections = {
  docs: defineCollection({
    loader: glob({
      base: "./pages",
      pattern: "**/[^_]*.{md,mdx,markdown}",
      generateId: ({ entry, data }) => {
        if (typeof data.slug === "string") {
          const normalized = data.slug.replace(/^\/+|\/+$/g, "");
          return normalized === "" ? "index" : normalized;
        }
        return entry.replace(/\.[^.]+$/, "").toLowerCase();
      },
    }),
    schema: docsSchema(),
  }),
};
