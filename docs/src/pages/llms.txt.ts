import { getCollection } from "astro:content";

export async function GET({ site }) {
  const docs = await getCollection("docs");
  const base = (site ? site.toString().replace(/\/$/, "") : "https://nasa-ammos.github.io") + "/MMGIS";

  const sorted = [...docs].sort((a, b) => a.id.localeCompare(b.id));
  const lines = [
    "# MMGIS Documentation",
    "",
    "> Web-based Spatial Data Infrastructure for Planetary Science Operations (NASA-AMMOS/MMGIS).",
    "> Source Markdown lives in `docs/pages/`; OpenAPI spec lives in `docs/mmgis-openapi.json`.",
    "",
    "## Pages",
    "",
  ];

  for (const entry of sorted) {
    const slug = entry.data.slug ?? entry.id;
    const url = slug === "" || slug === "index" ? `${base}/` : `${base}/${slug.replace(/^\/+/, "")}/`;
    const desc = entry.data.description ? `: ${entry.data.description}` : "";
    lines.push(`- [${entry.data.title}](${url})${desc}`);
  }

  return new Response(lines.join("\n") + "\n", {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
