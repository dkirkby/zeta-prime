# Browser libraries

These pinned distributions are served locally. No npm install or CDN is needed
to run or deploy the page. JavaScript is loaded when plot help is first opened.

| Library | Version | Source | License |
| --- | --- | --- | --- |
| KaTeX | 0.19.1 | https://github.com/KaTeX/KaTeX | MIT, see `katex/LICENSE` |
| Marked | 18.4.0 | https://github.com/markedjs/marked | MIT, see `marked/LICENSE` |
| DOMPurify | 3.5.1 | https://github.com/cure53/DOMPurify | Apache-2.0 or MPL-2.0, see `dompurify/LICENSE` and `dompurify/LICENSE-MPL` |

Obtained from the official npm packages using `npm pack --ignore-scripts`.
Only the ESM browser modules, licenses, KaTeX stylesheet, and WOFF2 fonts are
included. Source-map comments and the stylesheet's legacy WOFF/TTF fallback
URLs were removed; the WOFF2 font files are unmodified.
