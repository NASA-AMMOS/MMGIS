const fs = require("fs");

const path = require("path");

// Make a pug copy of index.html too
let htmlStr = fs.readFileSync(
  path.join(__dirname, "..", "build/index.html"),
  "utf8"
);
fs.writeFileSync(
  path.join(__dirname, "..", "build/index.pug"),
  // Piped text keeps the markup as is while pug still fills in #{...}
  htmlStr
    .split(/\r?\n/)
    .map((line) => `| ${line}`)
    .join("\n")
);
