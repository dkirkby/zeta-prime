import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Marked } from "./vendor/marked/marked.esm.js";
import katex from "./vendor/katex/katex.mjs";
import { createHelpMarkdown, mathToken } from "./help-content.mjs";
import { HELP_TOPICS } from "./plot-help.mjs";

function equations(source) {
  const parser = createHelpMarkdown(Marked), result = [];
  parser.walkTokens(parser.lexer(source), token => {
    if (token.type === "helpMathBlock" || token.type === "helpMathInline") result.push(token);
  });
  return result;
}

test("inline and display math preserve TeX before Markdown processes backslashes and underscores", () => {
  const source = String.raw`**Zeta** at $s=x_i+iy$:

$$
\pi_k(x)=\sum_{m=1}^{\lfloor\log_2 x\rfloor}\frac{\mu(m)}{m}J_k\left(x^{1/m}\right).
$$

More $\{x\}$ and $a*b_c$.`;
  const tokens = equations(source);
  assert.equal(tokens.length, 4);
  assert.equal(tokens[0].text, "s=x_i+iy");
  assert.equal(tokens[1].display, true);
  assert.ok(tokens[1].text.includes(String.raw`\lfloor\log_2 x\rfloor`));
  assert.equal(tokens[2].text, String.raw`\{x\}`);
  assert.equal(tokens[3].text, "a*b_c");
  const html = createHelpMarkdown(Marked).parse(source);
  assert.ok(html.includes("<strong>Zeta</strong>"));
  assert.ok(!html.includes("<em>"));
  assert.ok(html.includes('class="help-equation"'));
});

test("code spans, fenced code, escaped dollars, and unmatched delimiters stay literal", () => {
  const source = String.raw`A literal \$5, code \`$x$\`, and an unmatched $.

\`\`\`tex
$$z^2$$
\`\`\`

Actual $y^2$.`.replaceAll("\\`", "`");
  const tokens = equations(source);
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].text, "y^2");
  const html = createHelpMarkdown(Marked).parse(source);
  assert.ok(html.includes("<code>$x$</code>"));
  assert.ok(html.includes('class="language-tex">$$z^2$$'));
  assert.equal(mathToken("$unclosed"), undefined);
  assert.equal(mathToken("$$unclosed"), undefined);
});

test("escaped dollars inside TeX do not close the equation", () => {
  const token = mathToken(String.raw`$\text{price: \$5}+x$ after`);
  assert.equal(token.text, String.raw`\text{price: \$5}+x`);
  assert.equal(token.raw, String.raw`$\text{price: \$5}+x$`);
  assert.equal(mathToken("$$x^2$$").display, true);
  assert.equal(equations("before $$x^2$$ after")[0].display, true);
});

test("math placeholders escape HTML attributes before sanitizing and typesetting", () => {
  const html = createHelpMarkdown(Marked).parse('$x"><img src=x onerror="boom">$');
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("&quot;&gt;&lt;img"));
  assert.ok(html.includes('data-help-math="inline"'));
});

test("each help topic uses the requested file and opposite-side placement", () => {
  assert.equal(HELP_TOPICS.domain.file, "domain.md"); assert.equal(HELP_TOPICS.domain.placement, "right");
  assert.equal(HELP_TOPICS.range.file, "range.md"); assert.equal(HELP_TOPICS.range.placement, "left");
  assert.equal(HELP_TOPICS.primes.file, "primes.md"); assert.equal(HELP_TOPICS.primes.placement, "top");
});

test("the editable help files contain valid inline and display LaTeX", async () => {
  for (const topic of Object.values(HELP_TOPICS)) {
    const source = await readFile(new URL(topic.file, import.meta.url), "utf8");
    const tokens = equations(source);
    assert.ok(tokens.some(token => token.display), `${topic.file}: display equation`);
    assert.ok(tokens.some(token => !token.display), `${topic.file}: inline equation`);
    for (const token of tokens) assert.doesNotThrow(() => katex.renderToString(token.text,
      { displayMode: token.display, throwOnError: true, trust: false }), topic.file);
  }
});
