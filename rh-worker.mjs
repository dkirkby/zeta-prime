import { counterfactualCorrection } from "./rh-counterfactual.mjs?v=20261205-insets";

let axis;
self.addEventListener("message", ({ data }) => {
  if (data.type === "init") { axis = data.axis; return; }
  const { id, beta, gamma } = data;
  try {
    const correction = counterfactualCorrection(axis, beta, gamma);
    self.postMessage({ id, correction }, [correction.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
});
