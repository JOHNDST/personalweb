#!/usr/bin/env node
/*
Light copies of the 3D models the project pages show (every .glb under
public/content), so a page no longer downloads megabytes of geometry that
the viewer then draws as a few thousand characters.

    node scripts/compress-models.mjs                # remake every copy
    node scripts/compress-models.mjs --only siyang  # just the ones matching

A copy is the same model with the same parts: every node, mesh, material
and primitive of the original is kept, in the same order. Only the
triangles inside each part change:

  - Detail finer than ERROR (a fraction of the model's size) is removed.
    Vertices are only ever dropped, never added or shifted about, so every
    vertex of a copy is a vertex of the original, with its normal. Where
    two parts touch, their shared vertices are kept, so no gaps can open
    between them, and so are the vertices that mark the model's extent.
  - The data is stored with meshopt instead of Draco, positions rounded to
    a grid of POSITION_STEP (far below a pixel of the viewer) and normals
    to 16 bits. The viewer decodes that with code it already has, so it
    no longer fetches a decoder from Google first.

ERROR is set where the viewer's picture stays the original's: with it, a
still frame of a copy differs from the same frame of the original in
fewer characters than half of what the original itself changes from one
frame of its turning to the next (measured for the six models here, on
the desktop and phone layouts), and the camera sits exactly where it did.

The size the original declares for each part is copied as it is, even
where it is wrong (in the models here it mostly is: the tool that wrote
them recorded two of each part's vertices, not its extent). The viewer
frames the model from those numbers, so correcting them would move the
camera.

Copies go to public/content/web/ under the original's own path, and the
pages find them through src/components/contentModels.json, keyed by the
original's path under public/content. The originals stay where they are,
untouched; a model without a copy is shown as it is. A model this script
cannot keep identical (textures, animation, morph targets, ...) gets no
copy and says why. Needs the meshoptimizer and three packages that are
already in node_modules.
*/
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT = path.join(ROOT, "public", "content");
const COPIES = "web";
const MANIFEST = path.join(ROOT, "src", "components", "contentModels.json");

const ERROR = 0.0002; // of the model's largest dimension
const NORMAL_TURN = 0.1; // radians a surface normal may be off by where the shape itself is exact
const POSITION_STEP = 2 ** -15; // of the model's size: the grid positions are rounded to
const NORMAL_BITS = 16;

const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] || "" : "";

// ---------------------------------------------------------------- GLB

const DRACO = "KHR_draco_mesh_compression";
const GLB = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

function readGlb(file) {
  const data = fs.readFileSync(file);
  if (data.readUInt32LE(0) !== GLB) throw new Error("not a .glb file");
  let json = null;
  let bin = new Uint8Array(0);
  for (let at = 12; at < data.length; ) {
    const length = data.readUInt32LE(at);
    const type = data.readUInt32LE(at + 4);
    const body = data.subarray(at + 8, at + 8 + length);
    if (type === JSON_CHUNK) json = JSON.parse(body.toString("utf8"));
    else if (type === BIN_CHUNK) bin = new Uint8Array(body);
    at += 8 + length;
  }
  return { json, bin };
}

function writeGlb(json, bin) {
  let text = Buffer.from(JSON.stringify(json), "utf8");
  if (text.length % 4) text = Buffer.concat([text, Buffer.alloc(4 - (text.length % 4), 0x20)]);
  const body = Buffer.concat([Buffer.from(bin.buffer, bin.byteOffset, bin.byteLength), Buffer.alloc((4 - (bin.byteLength % 4)) % 4)]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(GLB, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + text.length + 8 + body.length, 8);
  const chunk = (type, length) => {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(length, 0);
    b.writeUInt32LE(type, 4);
    return b;
  };
  return Buffer.concat([head, chunk(JSON_CHUNK, text.length), text, chunk(BIN_CHUNK, body.length), body]);
}

const COMPONENTS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function readAccessor(json, bin, index) {
  const accessor = json.accessors[index];
  if (accessor.sparse) throw new Error("sparse accessors");
  const view = json.bufferViews[accessor.bufferView];
  const Type = COMPONENTS[accessor.componentType];
  const size = SIZES[accessor.type];
  const stride = view.byteStride || Type.BYTES_PER_ELEMENT * size;
  const start = (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const data = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const read = { 5120: "getInt8", 5121: "getUint8", 5122: "getInt16", 5123: "getUint16", 5125: "getUint32", 5126: "getFloat32" }[accessor.componentType];
  const out = new Type(accessor.count * size);
  for (let i = 0; i < accessor.count; i++) for (let c = 0; c < size; c++) out[i * size + c] = data[read](start + i * stride + c * Type.BYTES_PER_ELEMENT, true);
  return out;
}

// -------------------------------------------------------------- Draco

// three ships the decoder the viewer's own loader is built around
async function loadDraco() {
  const require = createRequire(import.meta.url);
  const dir = path.join(path.dirname(require.resolve("three")), "..", "examples", "jsm", "libs", "draco", "gltf");
  const file = path.join(dir, "draco_wasm_wrapper.js");
  const factory = new Function("require", "__dirname", "__filename", `${fs.readFileSync(file, "utf8")}\nreturn DracoDecoderModule;`)(require, dir, file);
  return factory({ wasmBinary: fs.readFileSync(path.join(dir, "draco_decoder.wasm")) });
}

function decodeDraco(draco, bytes, ids) {
  const decoder = new draco.Decoder();
  const buffer = new draco.DecoderBuffer();
  buffer.Init(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), bytes.byteLength);
  const mesh = new draco.Mesh();
  const status = decoder.DecodeBufferToMesh(buffer, mesh);
  if (!status.ok() || !mesh.ptr) throw new Error(`Draco: ${status.error_msg()}`);
  const points = mesh.num_points();
  const attribute = (id, size) => {
    const found = decoder.GetAttributeByUniqueId(mesh, id);
    if (found.num_components() !== size) throw new Error("unexpected attribute size");
    const length = points * size * 4;
    const at = draco._malloc(length);
    decoder.GetAttributeDataArrayForAllPoints(mesh, found, draco.DT_FLOAT32, length, at);
    const out = new Float32Array(draco.HEAPF32.buffer, at, points * size).slice();
    draco._free(at);
    return out;
  };
  const position = attribute(ids.POSITION, 3);
  const normal = ids.NORMAL === undefined ? null : attribute(ids.NORMAL, 3);
  const length = mesh.num_faces() * 3 * 4;
  const at = draco._malloc(length);
  decoder.GetTrianglesUInt32Array(mesh, length, at);
  const index = new Uint32Array(draco.HEAPF32.buffer, at, mesh.num_faces() * 3).slice();
  draco._free(at);
  draco.destroy(mesh);
  draco.destroy(buffer);
  draco.destroy(decoder);
  return { position, normal, index };
}

// ------------------------------------------------------------- matrices

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function multiply(a, b) {
  const out = new Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return out;
}

function localMatrix(node) {
  if (node.matrix) return node.matrix;
  const [x, y, z, w] = node.rotation || [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale || [1, 1, 1];
  const [tx, ty, tz] = node.translation || [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

// where each mesh stands in the scene the viewer shows: one matrix per use
function meshPlacements(json) {
  const placements = json.meshes.map(() => []);
  const scene = json.scenes[json.scene || 0];
  const visit = (index, parent) => {
    const node = json.nodes[index];
    const world = multiply(parent, localMatrix(node));
    if (node.mesh !== undefined) placements[node.mesh].push(world);
    (node.children || []).forEach((child) => visit(child, world));
  };
  scene.nodes.forEach((index) => visit(index, IDENTITY));
  return placements;
}

const stretch = (m) => Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]));

// ------------------------------------------------------------- geometry

// A model this script would not reproduce exactly is left alone.
function unsupported(json) {
  // material settings are copied as they are; anything else would need handling here
  const extra = (json.extensionsUsed || []).filter((name) => name !== DRACO && !name.startsWith("KHR_materials_"));
  if (extra.length) return `uses ${extra.join(", ")}`;
  if ((json.textures || []).length || (json.images || []).length) return "has textures";
  if ((json.animations || []).length) return "is animated";
  if ((json.skins || []).length) return "has a skeleton";
  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives) {
      if (prim.mode !== undefined && prim.mode !== 4) return "has lines or points";
      if (prim.targets) return "has morph targets";
      const other = Object.keys(prim.attributes).filter((name) => name !== "POSITION" && name !== "NORMAL" && !name.startsWith("TEXCOORD_"));
      if (other.length) return `has ${other.join(", ")} data`;
      for (const name of ["POSITION", "NORMAL"]) {
        const accessor = json.accessors[prim.attributes[name]];
        if (accessor && (accessor.componentType !== 5126 || accessor.type !== "VEC3")) return `stores ${name} in a packed form`;
      }
    }
  }
  return null;
}

function readPrimitive(json, bin, prim, draco) {
  const packed = prim.extensions && prim.extensions[DRACO];
  if (packed) {
    const view = json.bufferViews[packed.bufferView];
    return decodeDraco(draco, bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength), packed.attributes);
  }
  const position = readAccessor(json, bin, prim.attributes.POSITION);
  const normal = prim.attributes.NORMAL === undefined ? null : readAccessor(json, bin, prim.attributes.NORMAL);
  const index = prim.indices === undefined ? Uint32Array.from({ length: position.length / 3 }, (_, i) => i) : Uint32Array.from(readAccessor(json, bin, prim.indices));
  return { position, normal, index };
}

// one vertex for each distinct position + normal (bit for bit), and no unused ones
function weld({ position, normal, index }) {
  const bits = [new Uint32Array(position.buffer, position.byteOffset, position.length)];
  if (normal) bits.push(new Uint32Array(normal.buffer, normal.byteOffset, normal.length));
  const seen = new Map();
  const remap = new Uint32Array(position.length / 3).fill(0xffffffff);
  const keep = [];
  const out = new Uint32Array(index.length);
  for (let i = 0; i < index.length; i++) {
    const v = index[i];
    if (remap[v] === 0xffffffff) {
      let key = "";
      for (const b of bits) key += `${b[v * 3]},${b[v * 3 + 1]},${b[v * 3 + 2]},`;
      let to = seen.get(key);
      if (to === undefined) {
        to = keep.length;
        keep.push(v);
        seen.set(key, to);
      }
      remap[v] = to;
    }
    out[i] = remap[v];
  }
  const pick = (source) => {
    const picked = new Float32Array(keep.length * 3);
    for (let i = 0; i < keep.length; i++) picked.set(source.subarray(keep[i] * 3, keep[i] * 3 + 3), i * 3);
    return picked;
  };
  return { position: pick(position), normal: normal ? pick(normal) : null, index: out };
}

function simplify(part, error, lock) {
  const scale = MeshoptSimplifier.getScale(part.position, 3);
  if (!(scale > 0) || part.index.length <= 3) return part.index;
  const count = part.position.length / 3;
  // a normal that is NORMAL_TURN off costs as much as a surface that is `error` off
  const weight = error / scale / NORMAL_TURN;
  const flags = ["ErrorAbsolute"];
  const [index] = part.normal
    ? MeshoptSimplifier.simplifyWithAttributes(part.index, part.position, 3, part.normal, 3, [weight, weight, weight], lock, 0, error, flags)
    : MeshoptSimplifier.simplifyWithAttributes(part.index, part.position, 3, new Float32Array(count), 1, [0], lock, 0, error, flags);
  return index.length >= 3 ? index : part.index;
}

// drops the vertices no triangle uses any more and puts the rest in drawing order
function pack(part, index) {
  const order = index.slice();
  const [remap, count] = MeshoptEncoder.reorderMesh(order, true, true);
  const move = (source) => {
    const moved = new Float32Array(count * 3);
    for (let v = 0; v < remap.length; v++) if (remap[v] !== 0xffffffff) moved.set(source.subarray(v * 3, v * 3 + 3), remap[v] * 3);
    return moved;
  };
  return { position: move(part.position), normal: part.normal ? move(part.normal) : null, index: order };
}

// --------------------------------------------------------------- a copy

function concat(arrays, Type) {
  const out = new Type(arrays.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of arrays) {
    out.set(a, at);
    at += a.length;
  }
  return out;
}

const bytesOf = (array) => new Uint8Array(array.buffer, array.byteOffset, array.byteLength);

function sameBytes(a, b) {
  return a.length === b.length && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0;
}

// the triangle packing may start a triangle at another of its corners; it is still the same triangle
function sameTriangles(a, b) {
  if (a.length !== b.length) return false;
  const turned = (i, turn) => b[i] === a[i + turn] && b[i + 1] === a[i + ((turn + 1) % 3)] && b[i + 2] === a[i + ((turn + 2) % 3)];
  for (let i = 0; i < a.length; i += 3) if (!turned(i, 0) && !turned(i, 1) && !turned(i, 2)) return false;
  return true;
}

function compress(file, draco) {
  const { json, bin } = readGlb(file);
  const reason = unsupported(json);
  if (reason) return { skipped: reason };

  const placements = meshPlacements(json);
  const read = [];
  json.meshes.forEach((mesh, m) => mesh.primitives.forEach((prim, p) => read.push({ mesh: m, prim: p, ...readPrimitive(json, bin, prim, draco) })));
  const parts = read.map((part) => ({ ...part, ...weld(part) }));

  // The model's extent as the viewer measures it, and the vertices that reach it.
  const world = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  const measure = (list) => {
    const found = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], reach: new Array(6).fill(null) };
    list.forEach((part, id) => {
      for (const m of placements[part.mesh]) {
        for (let v = 0; v < part.position.length; v += 3) {
          const at = world(m, part.position[v], part.position[v + 1], part.position[v + 2]);
          for (let a = 0; a < 3; a++) {
            if (at[a] < found.min[a]) (found.min[a] = at[a]), (found.reach[a] = [id, v / 3]);
            if (at[a] > found.max[a]) (found.max[a] = at[a]), (found.reach[a + 3] = [id, v / 3]);
          }
        }
      }
    });
    return found;
  };
  const { min, max, reach } = measure(parts);
  const size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  if (!(size > 0)) return { skipped: "is empty" };
  // the viewer measures every vertex in the file; one that no triangle uses cannot be carried over
  const whole = measure(read);
  if (whole.min.some((v, a) => v !== min[a]) || whole.max.some((v, a) => v !== max[a])) return { skipped: "is sized by a vertex that no triangle uses" };

  const locks = parts.map((part) => new Uint8Array(part.position.length / 3));
  reach.forEach((hit) => hit && (locks[hit[0]][hit[1]] = 1));
  // a place where two parts meet: both keep their vertex there
  const cell = size / 2 ** 20;
  const first = new Map();
  parts.forEach((part, id) => {
    for (const m of placements[part.mesh]) {
      for (let v = 0; v < part.position.length; v += 3) {
        const at = world(m, part.position[v], part.position[v + 1], part.position[v + 2]);
        const key = `${Math.round((at[0] - min[0]) / cell)},${Math.round((at[1] - min[1]) / cell)},${Math.round((at[2] - min[2]) / cell)}`;
        const seen = first.get(key);
        if (seen === undefined) first.set(key, [id, v / 3]);
        else if (seen[0] !== id) {
          locks[seen[0]][seen[1]] = 1;
          locks[id][v / 3] = 1;
        }
      }
    }
  });

  const before = { triangles: 0, vertices: 0 };
  const after = { triangles: 0, vertices: 0 };
  const done = parts.map((part, id) => {
    const scale = Math.max(1e-12, ...placements[part.mesh].map(stretch));
    const packed = pack(part, placements[part.mesh].length ? simplify(part, (ERROR * size) / scale, locks[id]) : part.index);
    before.triangles += part.index.length / 3;
    before.vertices += part.position.length / 3;
    after.triangles += packed.index.length / 3;
    after.vertices += packed.position.length / 3;
    return packed;
  });

  // Shared streams (positions, normals, triangles); each part reads its own stretch.
  const streams = [];
  const unpack = (bytes, count, stride, mode, filter) => {
    const back = new Uint8Array(count * stride);
    MeshoptDecoder.decodeGltfBuffer(back, count, stride, bytes, mode, filter || "NONE");
    return back;
  };
  const stream = (bytes, plain, count, stride, mode, filter, target) => {
    // what the viewer will unpack, checked here against what went in
    if (plain) {
      const back = unpack(bytes, count, stride, mode, filter);
      const same = mode === "TRIANGLES" ? sameTriangles(plain, new plain.constructor(back.buffer)) : sameBytes(back, plain);
      if (!same) throw new Error(`the packed ${mode} data does not unpack to what went in`);
    }
    streams.push({ bytes, count, stride, mode, filter, target });
    return streams.length - 1;
  };

  // Positions are rounded to a grid far finer than a pixel of the viewer. The
  // parts that reach the model's extent keep theirs exactly, and so does any
  // part the rounding would push past it: the copy then measures the same
  // as the original to the last digit, and the viewer frames it identically.
  const exact = new Set(reach.filter(Boolean).map((hit) => hit[0]));
  const inside = (values, matrices) => {
    for (const m of matrices) {
      for (let v = 0; v < values.length; v += 3) {
        const at = world(m, values[v], values[v + 1], values[v + 2]);
        for (let a = 0; a < 3; a++) if (at[a] < min[a] || at[a] > max[a]) return false;
      }
    }
    return true;
  };
  let rounded = null;
  while (exact.size < done.length) {
    const flat = concat(done.filter((part, id) => !exact.has(id)).map((part) => part.position), Float32Array);
    // the encoder's grid step for a component is 2^(its largest exponent - (bits - 1))
    let top = -100;
    for (let i = 0; i < flat.length; i++) if (flat[i] !== 0) top = Math.max(top, Math.floor(Math.log2(Math.abs(flat[i]))) + 1);
    const bits = Math.ceil(top - Math.log2(POSITION_STEP * size)) + 1;
    if (bits > 24) {
      done.forEach((part, id) => exact.add(id)); // too far from the origin to round usefully
      break;
    }
    const count = flat.length / 3;
    const bytes = MeshoptEncoder.encodeVertexBuffer(MeshoptEncoder.encodeFilterExp(flat, count, 12, Math.max(bits, 2), "SharedComponent"), count, 12);
    const back = new Float32Array(unpack(bytes, count, 12, "ATTRIBUTES", "EXPONENTIAL").buffer);
    const escaped = [];
    let at = 0;
    done.forEach((part, id) => {
      if (exact.has(id)) return;
      if (!inside(back.subarray(at, at + part.position.length), placements[parts[id].mesh])) escaped.push(id);
      at += part.position.length;
    });
    if (!escaped.length) {
      rounded = { bytes, count };
      break;
    }
    escaped.forEach((id) => exact.add(id));
  }
  const kept = concat(done.filter((part, id) => exact.has(id)).map((part) => part.position), Float32Array);
  const views = { exact: -1, rounded: -1, normal: -1, index: -1 };
  if (kept.length) views.exact = stream(MeshoptEncoder.encodeVertexBuffer(bytesOf(kept), kept.length / 3, 12), bytesOf(kept), kept.length / 3, 12, "ATTRIBUTES", null, 34962);
  if (rounded) views.rounded = stream(rounded.bytes, null, rounded.count, 12, "ATTRIBUTES", "EXPONENTIAL", 34962);

  const normal = concat(done.map((part) => part.normal || new Float32Array(0)), Float32Array);
  const normals = normal.length / 3;
  const normalStride = 8; // x, y, z and a spare, 16 bits each
  if (normals) {
    const four = new Float32Array(normals * 4);
    for (let i = 0; i < normals; i++) four.set(normal.subarray(i * 3, i * 3 + 3), i * 4);
    const folded = MeshoptEncoder.encodeFilterOct(four, normals, normalStride, NORMAL_BITS);
    views.normal = stream(MeshoptEncoder.encodeVertexBuffer(folded, normals, normalStride), null, normals, normalStride, "ATTRIBUTES", "OCTAHEDRAL", 34962);
  }

  const small = done.every((part) => part.position.length / 3 <= 65535);
  const index = concat(done.map((part) => part.index), small ? Uint16Array : Uint32Array);
  const indexBytes = small ? 2 : 4;
  views.index = stream(MeshoptEncoder.encodeIndexBuffer(bytesOf(index), index.length, indexBytes), index, index.length, indexBytes, "TRIANGLES", null, 34963);

  // The file: the original's description with only the geometry entries replaced.
  const out = JSON.parse(JSON.stringify(json));
  out.accessors = [];
  out.bufferViews = [];
  let packedAt = 0;
  let plainAt = 0;
  const chunks = [];
  for (const s of streams) {
    const pad = (4 - (s.bytes.length % 4)) % 4;
    const view = { buffer: 1, byteOffset: plainAt, byteLength: s.count * s.stride, target: s.target };
    if (s.mode === "ATTRIBUTES") view.byteStride = s.stride;
    view.extensions = { EXT_meshopt_compression: { buffer: 0, byteOffset: packedAt, byteLength: s.bytes.length, byteStride: s.stride, count: s.count, mode: s.mode } };
    if (s.filter) view.extensions.EXT_meshopt_compression.filter = s.filter;
    out.bufferViews.push(view);
    chunks.push(s.bytes, new Uint8Array(pad));
    packedAt += s.bytes.length + pad;
    plainAt += s.count * s.stride + ((4 - ((s.count * s.stride) % 4)) % 4);
  }
  out.buffers = [{ byteLength: packedAt }, { byteLength: plainAt, extensions: { EXT_meshopt_compression: { fallback: true } } }];

  const at = { exact: 0, rounded: 0, normal: 0, index: 0 };
  parts.forEach((part, id) => {
    const source = json.meshes[part.mesh].primitives[part.prim];
    const prim = out.meshes[part.mesh].primitives[part.prim];
    const declared = json.accessors[source.attributes.POSITION];
    const count = done[id].position.length / 3;
    const from = exact.has(id) ? "exact" : "rounded";
    const pos = { bufferView: views[from], byteOffset: at[from] * 12, componentType: 5126, count, type: "VEC3" };
    if (declared.min && declared.max) Object.assign(pos, { min: declared.min, max: declared.max });
    prim.attributes = { POSITION: out.accessors.push(pos) - 1 };
    at[from] += count;
    if (done[id].normal) {
      const nor = { bufferView: views.normal, byteOffset: at.normal * normalStride, componentType: 5122, normalized: true, count, type: "VEC3" };
      prim.attributes.NORMAL = out.accessors.push(nor) - 1;
      at.normal += count;
    }
    prim.indices = out.accessors.push({ bufferView: views.index, byteOffset: at.index * indexBytes, componentType: small ? 5123 : 5125, count: done[id].index.length, type: "SCALAR" }) - 1;
    at.index += done[id].index.length;
    if (prim.extensions) {
      delete prim.extensions[DRACO];
      if (!Object.keys(prim.extensions).length) delete prim.extensions;
    }
  });
  const added = ["EXT_meshopt_compression", "KHR_mesh_quantization"]; // the second: normals as 16-bit integers
  out.extensionsUsed = (json.extensionsUsed || []).filter((name) => name !== DRACO).concat(added);
  out.extensionsRequired = (json.extensionsRequired || []).filter((name) => name !== DRACO).concat(added);

  return { glb: writeGlb(out, concat(chunks, Uint8Array)), parts: parts.length, exact: exact.size, before, after };
}

// ----------------------------------------------------------------- run

function findModels(dir, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (full !== path.join(CONTENT, COPIES)) findModels(full, found);
    } else if (entry.name.toLowerCase().endsWith(".glb")) found.push(full);
  }
  return found;
}

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const zipped = (data) => zlib.gzipSync(data, { level: 9 }).length;

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready, MeshoptDecoder.ready]);
MeshoptSimplifier.useExperimentalFeatures = true; // simplifyWithAttributes: normals and locked vertices
const draco = await loadDraco();
const manifest = {};
let total = [0, 0];
for (const file of findModels(CONTENT).sort()) {
  const key = path.relative(CONTENT, file).split(path.sep).join("/");
  if (only && !key.includes(only)) continue;
  let result;
  try {
    result = compress(file, draco);
  } catch (error) {
    result = { skipped: `could not be read (${error.message})` };
  }
  if (result.skipped) {
    console.log(`${key}: no copy, it ${result.skipped}`);
    continue;
  }
  const target = path.join(CONTENT, COPIES, key);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, result.glb);
  manifest[key] = `${COPIES}/${key}`;
  const was = zipped(fs.readFileSync(file));
  const now = zipped(result.glb);
  total = [total[0] + was, total[1] + now];
  console.log(
    `${key}: ${result.parts} parts, ${result.before.triangles} -> ${result.after.triangles} triangles, ${result.before.vertices} -> ${result.after.vertices} vertices; ` +
      `${kb(was)} -> ${kb(now)} over the wire`
  );
}
console.log(`total over the wire: ${kb(total[0])} -> ${kb(total[1])}`);
if (!only) {
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`listed in ${path.relative(ROOT, MANIFEST)}`);
}
