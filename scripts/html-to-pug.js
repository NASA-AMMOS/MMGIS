// Wraps built HTML as a pug template: each line becomes piped text, so pug
// emits the markup as is and still fills in #{...} placeholders.
module.exports = function htmlToPug(html) {
  return html
    .split(/\r?\n/)
    .map((line) => `| ${line}`)
    .join("\n");
};
