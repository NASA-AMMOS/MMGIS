/**
 * Rehype plugin that wraps h3 and h4 subsections in semantic container divs
 * (.mmgis-sub-h3, .mmgis-sub-h4) so desktop CSS can subtly indent subheadings
 * and their body content beneath h2 sections without affecting Markdown or TOC.
 */
function headingLevel(node) {
  if (node?.type !== "element") return 0;
  // Support both bare <h3> and Starlight's .sl-heading-wrapper.level-h3
  if (/^h[1-6]$/.test(node.tagName)) {
    return Number(node.tagName[1]);
  }
  const cls = node.properties?.className;
  if (Array.isArray(cls) && cls.includes("sl-heading-wrapper")) {
    const lvl = cls.find((c) => /^level-h[1-6]$/.test(c));
    if (lvl) return Number(lvl.slice(-1));
  }
  return 0;
}

function wrapLevel(nodes, targetLevel, className) {
  const out = [];
  let current = null;

  for (const node of nodes) {
    const lvl = headingLevel(node);
    if (lvl === targetLevel) {
      current = {
        type: "element",
        tagName: "div",
        properties: { className: ["mmgis-sub", className] },
        children: [node],
      };
      out.push(current);
    } else if (lvl > 0 && lvl < targetLevel) {
      current = null;
      out.push(node);
    } else if (current) {
      current.children.push(node);
    } else {
      out.push(node);
    }
  }
  return out;
}

export function rehypeIndentSubsections() {
  return (tree) => {
    if (!Array.isArray(tree.children)) return;
    // Wrap h3 subsections at root, then wrap nested h4 subsections inside each h3 (and at root)
    tree.children = wrapLevel(tree.children, 3, "mmgis-sub-h3");
    tree.children = tree.children.map((node) => {
      if (
        node.type === "element" &&
        Array.isArray(node.properties?.className) &&
        node.properties.className.includes("mmgis-sub-h3")
      ) {
        node.children = wrapLevel(node.children, 4, "mmgis-sub-h4");
      }
      return node;
    });
    tree.children = wrapLevel(tree.children, 4, "mmgis-sub-h4");
  };
}
