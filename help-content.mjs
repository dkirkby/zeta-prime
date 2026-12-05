/** Keep TeX intact while the surrounding text goes through a Markdown parser. */
const escapeAttribute = text => text.replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

function escaped(source, index) {
  let slashes = 0;
  while (source[--index] === "\\") slashes++;
  return slashes % 2 === 1;
}

export function mathToken(source) {
  if (source[0] !== "$") return;
  const delimiter = source.startsWith("$$") ? "$$" : "$";
  let end = source.indexOf(delimiter, delimiter.length);
  while (end !== -1 && escaped(source, end)) end = source.indexOf(delimiter, end + delimiter.length);
  if (end === -1) return;
  const text = source.slice(delimiter.length, end);
  if (!text.trim()) return;
  return { raw: source.slice(0, end + delimiter.length), text, display: delimiter === "$$" };
}

export function createHelpMarkdown(Marked) {
  const placeholder = token => `<span class="help-math${token.display ? " help-math-display" : ""}" data-help-math="${token.display ? "display" : "inline"}" data-latex="${escapeAttribute(token.text)}"></span>`;
  return new Marked({ async: false, gfm: true, extensions: [
    {
      name: "helpMathBlock", level: "block",
      start: source => source.indexOf("$$"),
      tokenizer(source) {
        const prefix = source.match(/^ {0,3}(?=\$\$)/)?.[0];
        if (prefix === undefined) return;
        const token = mathToken(source.slice(prefix.length));
        if (!token) return;
        const trailing = source.slice(prefix.length + token.raw.length).match(/^[ \t]*(?:\n|$)/);
        if (!trailing) return;
        return { ...token, type: "helpMathBlock", raw: prefix + token.raw + trailing[0] };
      },
      renderer: token => `<div class="help-equation">${placeholder(token)}</div>\n`,
    },
    {
      name: "helpMathInline", level: "inline",
      start(source) {
        for (let i = 0; i < source.length; i++) if (source[i] === "$" && !escaped(source, i)) return i;
      },
      tokenizer(source) {
        const token = mathToken(source);
        if (token) return { ...token, type: "helpMathInline" };
      },
      renderer: placeholder,
    },
  ] });
}
