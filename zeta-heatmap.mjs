/** GPU bicubic interpolation and percentile coloring, with a Canvas 2D fallback. */
const VERTEX = `#version 300 es
in vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D grid;
uniform sampler2D quantiles;
uniform sampler2D palette;
uniform ivec2 gridSize;
uniform vec2 gridOrigin;
uniform float gridStep;
uniform vec4 bounds;
uniform vec2 resolution;
uniform int quantileCount;
uniform int paletteCount;
uniform bool magnitudeMode;
out vec4 color;
const float PI = 3.14159265358979323846;
vec2 lookup(sampler2D table, int index) {
  return texelFetch(table, ivec2(index % 1024, index / 1024), 0).rg;
}
void stencil(float coordinate, int count, out ivec4 indices, out vec4 weights) {
  if (count == 1) { indices = ivec4(0); weights = vec4(1, 0, 0, 0); return; }
  coordinate = clamp(coordinate, 0.0, float(count - 1));
  int cell = min(int(floor(coordinate)), count - 2);
  float t = coordinate - float(cell);
  if (count == 2) { indices = ivec4(0, 1, 1, 1); weights = vec4(1.0-t, t, 0, 0); return; }
  float t2 = t*t, t3 = t2*t;
  vec4 w = vec4(-.5*t+t2-.5*t3, 1.0-2.5*t2+1.5*t3, .5*t+2.0*t2-1.5*t3, -.5*t2+.5*t3);
  if (cell == 0) { indices = ivec4(0, 1, 2, 2); weights = vec4(3.0*w.x+w.y, -3.0*w.x+w.z, w.x+w.w, 0); }
  else if (cell == count-2) { indices = ivec4(cell-1, cell, cell+1, cell+1); weights = vec4(w.x+w.w, w.y-3.0*w.w, w.z+3.0*w.w, 0); }
  else { indices = ivec4(cell-1, cell, cell+1, cell+2); weights = w; }
}
float percentile(float value) {
  if (value == 0.0) return 0.0;
  if (quantileCount == 0) return .48;
  float logarithm = log(value);
  int low = 0, high = quantileCount;
  for (int i=0; i<32 && low<high; i++) {
    int middle = (low+high)/2;
    if (lookup(quantiles, middle).x <= logarithm) low = middle+1;
    else high = middle;
  }
  float rank;
  if (low == 0) rank = lookup(quantiles, 0).y;
  else if (low == quantileCount) rank = lookup(quantiles, low-1).y;
  else {
    vec2 a = lookup(quantiles, low-1), b = lookup(quantiles, low);
    rank = mix(a.y, b.y, (logarithm-a.x)/(b.x-a.x));
  }
  return .08 + .80*rank;
}
void main() {
  vec2 s = mix(bounds.xz, bounds.yw, gl_FragCoord.xy/resolution);
  s.x = clamp(s.x, gridOrigin.x, gridOrigin.x+float(gridSize.x-1)*gridStep);
  s.y = clamp(s.y, -float(gridSize.y-1)*gridStep, float(gridSize.y-1)*gridStep);
  ivec4 xi, yi; vec4 xw, yw;
  stencil((s.x-gridOrigin.x)/gridStep, gridSize.x, xi, xw);
  stencil(abs(s.y)/gridStep, gridSize.y, yi, yw);
  vec2 g = vec2(0);
  for (int row=0; row<4; row++) {
    vec2 horizontal = vec2(0);
    for (int col=0; col<4; col++) horizontal += xw[col]*lookup(grid, yi[row]*gridSize.x+xi[col]);
    g += yw[row]*horizontal;
  }
  if (s.y < 0.0) g.y = -g.y;
  vec2 divisor = s-vec2(1, 0);
  float denominator = dot(divisor, divisor), position;
  if (denominator == 0.0) {
    if (!magnitudeMode) { color = vec4(222.0,230.0,240.0,255.0)/255.0; return; }
    position = 1.0;
  } else if (magnitudeMode) position = percentile(length(g)/sqrt(denominator));
  else {
    if (all(equal(g, vec2(0)))) { color = vec4(222.0,230.0,240.0,255.0)/255.0; return; }
    vec2 z = vec2(dot(g, divisor), g.y*divisor.x-g.x*divisor.y)/denominator;
    position = clamp((atan(z.y, z.x)+PI)/(2.0*PI), 0.0, 1.0);
  }
  int index = int(floor(position*float(paletteCount-1)+.5));
  color = texelFetch(palette, ivec2(index%1024, index/1024), 0);
}
`;

export class BicubicHeatmap {
  constructor(interpolator, palettes, invalidate = () => {}) {
    this.interpolator = interpolator; this.palettes = palettes;
    this.canvas = document.createElement("canvas");
    try {
      const gl = this.canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
      if (!gl) throw new Error("WebGL 2 unavailable");
      this.gl = gl;
      const floats = Float32Array.from(interpolator.values);
      if (floats.some((value, i) => !Number.isFinite(value) || Math.abs(value) > 1e18 || (value === 0 && interpolator.values[i] !== 0))) {
        throw new Error("Dataset needs Float64 interpolation");
      }
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
        const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader); gl.deleteShader(shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      this.uniforms = Object.fromEntries(["grid", "quantiles", "palette", "gridSize", "gridOrigin", "gridStep", "bounds", "resolution", "quantileCount", "paletteCount", "magnitudeMode"]
        .map(name => [name, gl.getUniformLocation(program, name)]));
      const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
      const attribute = gl.getAttribLocation(program, "position"); gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, 2, gl.FLOAT, false, 0, 0);
      this.grid = this.texture(floats, 2, 0);
      this.quantiles = gl.createTexture();
      this.paletteTextures = Object.fromEntries(Object.entries(palettes).map(([name, colors], i) =>
        [name, this.texture(Uint8Array.from(colors.flatMap(color => [...color, 255])), 4, i + 2)]));
      gl.uniform1i(this.uniforms.grid, 0); gl.uniform1i(this.uniforms.quantiles, 1);
      gl.uniform2i(this.uniforms.gridSize, interpolator.nx, interpolator.ny);
      gl.uniform2f(this.uniforms.gridOrigin, interpolator.x[0], 0);
      gl.uniform1f(this.uniforms.gridStep, interpolator.step);
      if (gl.getError() !== gl.NO_ERROR) throw new Error("Texture upload failed");
      this.canvas.addEventListener("webglcontextlost", event => {
        event.preventDefault(); this.fallback(); invalidate();
      });
    } catch {
      this.fallback();
    }
  }

  fallback() {
    this.gl = null;
    this.canvas = document.createElement("canvas");
    this.image = null;
  }

  texture(values, channels, unit, texture = this.gl.createTexture()) {
    const gl = this.gl, height = Math.max(1, Math.ceil(values.length / channels / 1024));
    const padded = new values.constructor(1024 * height * channels); padded.set(values);
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, channels === 2 ? gl.RG32F : gl.RGBA8, 1024, height, 0,
      channels === 2 ? gl.RG : gl.RGBA, channels === 2 ? gl.FLOAT : gl.UNSIGNED_BYTE, padded);
    return texture;
  }

  render(bounds, cssWidth, cssHeight, dpr, mode, magnitudePosition) {
    // The fallback still interpolates every CSS pixel; GPU rendering also covers
    // Retina device pixels without holding up playback or dragging.
    const width = Math.max(1, Math.ceil(cssWidth * (this.gl ? dpr : 1)));
    const height = Math.max(1, Math.ceil(cssHeight * (this.gl ? dpr : 1)));
    const colors = this.palettes[mode];
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width; this.canvas.height = height; this.image = null;
    }
    if (this.gl) {
      const gl = this.gl, u = this.uniforms;
      if (magnitudePosition) {
        // Float32 can merge very close log knots. Coalesce them to midpoint
        // ranks so the shader never divides by zero between identical knots.
        const pairs = [];
        for (let i = 0; i < magnitudePosition.logs.length;) {
          const value = Math.fround(magnitudePosition.logs[i]); let end = i + 1;
          while (end < magnitudePosition.logs.length && Math.fround(magnitudePosition.logs[end]) === value) end++;
          pairs.push(value, (magnitudePosition.ranks[i] + magnitudePosition.ranks[end - 1]) / 2); i = end;
        }
        this.texture(Float32Array.from(pairs), 2, 1, this.quantiles);
        gl.uniform1i(u.quantileCount, pairs.length / 2);
      }
      gl.viewport(0, 0, width, height);
      gl.uniform4f(u.bounds, bounds.xmin, bounds.xmax, bounds.ymin, bounds.ymax);
      gl.uniform2f(u.resolution, width, height);
      gl.uniform1i(u.magnitudeMode, mode === "magnitude");
      gl.uniform1i(u.paletteCount, colors.length);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.paletteTextures[mode]);
      gl.uniform1i(u.palette, 2);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    } else {
      const context = this.canvas.getContext("2d");
      this.image ??= context.createImageData(width, height);
      this.interpolator.raster(bounds, width, height, mode, colors, magnitudePosition, this.image.data);
      context.putImageData(this.image, 0, 0);
    }
    return this.canvas;
  }
}
