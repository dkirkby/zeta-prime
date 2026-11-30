/** Load a generated dataset in a browser or Node.js; all arrays remain flat. */
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const types = { "<f8": Float64Array, "<u4": Uint32Array };

async function readBytes(url) {
  if (url.protocol === "file:") {
    // Dynamic import keeps the browser path free of Node.js dependencies.
    const { readFile } = await import("node:fs/promises");
    const bytes = await readFile(url);
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url}: HTTP ${response.status}`);
  return response.arrayBuffer();
}

function decode(buffer, spec) {
  const Type = types[spec.dtype];
  if (!Type) throw new Error(`Unsupported dtype: ${spec.dtype}`);
  const length = spec.shape.reduce((a, b) => a * b, 1);
  if (buffer.byteLength !== length * Type.BYTES_PER_ELEMENT ||
      buffer.byteLength !== spec.byteLength) {
    throw new Error(`Wrong byte length for ${spec.file}`);
  }
  if (!littleEndian) {
    const bytes = new Uint8Array(buffer);
    const size = Type.BYTES_PER_ELEMENT;
    for (let start = 0; start < bytes.length; start += size) {
      bytes.subarray(start, start + size).reverse();
    }
  }
  return new Type(buffer);
}

/**
 * base can be a URL or a path relative to this module. Examples:
 *   loadArrays()                    // manifest beside this copied loader
 *   loadArrays(new URL('./data/', import.meta.url))
 *   loadArrays('https://example.org/data/')
 * Pass names to load selected arrays only: { names: ['pi_x', 'pi_approx'] }.
 */
export async function loadArrays(base = new URL("./", import.meta.url), { names } = {}) {
  const baseUrl = new URL(base, import.meta.url);
  if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/";
  const manifest = JSON.parse(new TextDecoder().decode(
    await readBytes(new URL("manifest.json", baseUrl))));
  if (manifest.schemaVersion !== 1 || manifest.byteOrder !== "little" || manifest.order !== "C") {
    throw new Error("Unsupported dataset schema, byte order, or array order");
  }
  const arrays = {};
  await Promise.all((names ?? Object.keys(manifest.arrays)).map(async (name) => {
    const spec = manifest.arrays[name];
    if (!spec) throw new Error(`Unknown array: ${name}`);
    arrays[name] = decode(await readBytes(new URL(spec.file, baseUrl)), spec);
  }));
  return { manifest, arrays };
}

/** Read one entry using the shape in the manifest, in C (row-major) order. */
export function valueAt(dataset, name, ...indices) {
  const spec = dataset.manifest.arrays[name];
  const values = dataset.arrays[name];
  if (!spec || !values) throw new Error(`Array not loaded: ${name}`);
  if (indices.length !== spec.shape.length) throw new RangeError("Wrong number of indices");
  let offset = 0;
  indices.forEach((index, axis) => {
    if (!Number.isInteger(index) || index < 0 || index >= spec.shape[axis]) {
      throw new RangeError(`Index out of bounds for axis ${axis}`);
    }
    offset = offset * spec.shape[axis] + index;
  });
  return values[offset];
}
