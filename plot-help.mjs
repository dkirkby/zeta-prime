import { createHelpMarkdown } from "./help-content.mjs?v=20261205-insets";

export const HELP_TOPICS = Object.freeze({
  domain: { file: "domain.md", title: "About the complex domain", placement: "right" },
  range: { file: "range.md", title: "About the critical-line image", placement: "left" },
  primes: { file: "primes.md", title: "About the prime-counting approximation", placement: "top" },
});

let rendererPromise;
function loadRenderer() {
  rendererPromise ??= Promise.all([
    import("./vendor/marked/marked.esm.js"),
    import("./vendor/dompurify/purify.es.mjs"),
    import("./vendor/katex/katex.mjs"),
  ]).then(([{ Marked }, { default: purify }, { default: katex }]) =>
    ({ markdown: createHelpMarkdown(Marked), purify, katex })).catch(error => {
    rendererPromise = null;
    throw error;
  });
  return rendererPromise;
}

export async function renderHelpMarkdown(element, source) {
  const { markdown, purify, katex } = await loadRenderer();
  element.innerHTML = purify.sanitize(markdown.parse(source), { USE_PROFILES: { html: true } });
  for (const equation of element.querySelectorAll("[data-help-math]")) {
    katex.render(equation.dataset.latex, equation, { displayMode: equation.dataset.helpMath === "display",
      throwOnError: false, trust: false, errorColor: "#c73935" });
  }
  for (const link of element.querySelectorAll("a[href]")) {
    if (link.protocol === "https:" || link.protocol === "http:") {
      link.target = "_blank"; link.rel = "noopener noreferrer";
    }
  }
}

export function setupPlotHelp({ pause = () => {} } = {}) {
  const dialog = document.getElementById("help-dialog"), content = document.getElementById("help-content");
  const title = document.getElementById("help-title"), close = document.getElementById("help-close");
  const buttons = [...document.querySelectorAll("[data-help-topic]")];
  let request = 0, trigger;

  async function open(button) {
    const topic = HELP_TOPICS[button.dataset.helpTopic];
    if (!topic) return;
    const current = ++request;
    trigger = button; pause();
    title.textContent = topic.title; dialog.dataset.placement = topic.placement;
    for (const item of buttons) item.setAttribute("aria-expanded", String(item === button));
    content.replaceChildren(Object.assign(document.createElement("p"), { textContent: "Loading…" }));
    content.setAttribute("aria-busy", "true");
    document.body.classList.add("help-open");
    if (!dialog.open) dialog.showModal();
    try {
      const response = await fetch(new URL(topic.file, import.meta.url), { cache: "no-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const source = await response.text();
      // Render offscreen so closing or switching topics during the initial
      // library download cannot insert a stale document into the live dialog.
      const rendered = document.createElement("article");
      await renderHelpMarkdown(rendered, source);
      if (current !== request || !dialog.open) return;
      content.replaceChildren(...rendered.childNodes); content.scrollTop = 0;
    } catch {
      if (current !== request || !dialog.open) return;
      const message = Object.assign(document.createElement("p"), { textContent: `Could not load ${topic.file}.` });
      message.setAttribute("role", "alert");
      const retry = Object.assign(document.createElement("button"), { type: "button", textContent: "Retry" });
      retry.addEventListener("click", () => open(button));
      content.replaceChildren(message, retry);
    } finally {
      if (current === request) content.setAttribute("aria-busy", "false");
    }
  }

  for (const button of buttons) button.addEventListener("click", () => open(button));
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  dialog.addEventListener("close", () => {
    request++;
    document.body.classList.remove("help-open");
    content.setAttribute("aria-busy", "false");
    for (const button of buttons) button.setAttribute("aria-expanded", "false");
    trigger?.focus({ preventScroll: true });
  });
}
