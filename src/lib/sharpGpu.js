// Motor da IA de nitidez direto na placa de vídeo (WebGPU, iOS 26 ou mais novo).
//
// A rede (balloon-sharp.bin, ver o NOTICE) é uma fila de 18 convoluções 3x3 com
// 64 canais. Escrita à mão aqui, ela dispensa o onnxruntime (28 MB de programa e
// uma memória que só cresce): são 2 buffers de trabalho fixos, reaproveitados em
// todas as camadas e em todos os balões, cerca de 25 MB no total.

const CONVS = 18, MID = 16, LAST = 12; // canais em grupos de 4: 64 e 48
export const MAX_SIDE = 152; // maior pedaço (com vizinhança), em pixels do arquivo

const HEAD = /* wgsl */`
struct Size { w: u32, h: u32, k: u32, pad: u32 }
@group(0) @binding(0) var<uniform> size: Size;
`;

const conv = (ci, co) => HEAD + /* wgsl */`
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;
@group(0) @binding(3) var<storage, read> mats: array<mat4x4f>;
@group(0) @binding(4) var<storage, read> tail: array<vec4f>; // ${co} de soma + ${co} de inclinação (PReLU)
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= size.w || id.y >= size.h) { return; }
  var acc: array<vec4f, ${co}>;
  for (var o = 0u; o < ${co}u; o++) { acc[o] = tail[o]; }
  for (var k = 0u; k < 9u; k++) {
    let x = i32(id.x + k % 3u) - 1;
    let y = i32(id.y + k / 3u) - 1;
    if (x < 0 || y < 0 || x >= i32(size.w) || y >= i32(size.h)) { continue; }
    let at = (u32(y) * size.w + u32(x)) * ${ci}u;
    for (var i = 0u; i < ${ci}u; i++) {
      let v = src[at + i];
      for (var o = 0u; o < ${co}u; o++) { acc[o] += mats[(o * ${ci}u + i) * 9u + k] * v; }
    }
  }
  let to = (id.y * size.w + id.x) * ${co}u;
  for (var o = 0u; o < ${co}u; o++) {
    let v = acc[o];
    dst[to + o] = select(v * tail[${co}u + o], v, v >= vec4f(0.0));
  }
}`;

const UNPACK = HEAD + /* wgsl */`
@group(0) @binding(1) var<storage, read> rgba: array<u32>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= size.w || id.y >= size.h) { return; }
  let i = id.y * size.w + id.x;
  dst[i] = vec4f(unpack4x8unorm(rgba[i]).rgb, 0.0);
}`;

// 48 canais -> 4x4 pixels RGB, somados ao original; k = 2 tira a média de 2x2
const SHUFFLE = HEAD + /* wgsl */`
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read> rgba: array<u32>;
@group(0) @binding(3) var<storage, read_write> dst: array<u32>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= size.w * size.k || id.y >= size.h * size.k) { return; }
  let q = 4u / size.k;
  let i = (id.y / size.k) * size.w + id.x / size.k;
  let base = unpack4x8unorm(rgba[i]).rgb;
  var sum = vec3f(0.0);
  for (var b = 0u; b < q; b++) {
    for (var a = 0u; a < q; a++) {
      let s = ((id.y % size.k) * q + b) * 4u + (id.x % size.k) * q + a;
      let up = vec3f(src[i * ${LAST}u + s / 4u][s % 4u], src[i * ${LAST}u + 4u + s / 4u][s % 4u], src[i * ${LAST}u + 8u + s / 4u][s % 4u]);
      sum += clamp(base + up, vec3f(0.0), vec3f(1.0));
    }
  }
  dst[id.y * size.w * size.k + id.x] = pack4x8unorm(vec4f(sum / f32(q * q), 1.0));
}`;

// pesos guardados em 16 bits (metade do download) -> 32 bits
export function halfToFloat(half) {
  const out = new Float32Array(half.length);
  for (let i = 0; i < half.length; i++) {
    const h = half[i], e = (h >> 10) & 31, m = h & 1023;
    const v = e ? (1 + m / 1024) * 2 ** (e - 15) : (m / 1024) * 2 ** -14;
    out[i] = h & 0x8000 ? -v : v;
  }
  return out;
}

export async function gpuAdapter() {
  const a = await globalThis.navigator?.gpu?.requestAdapter().catch(() => null);
  // placa emulada pelo processador seria lenta demais
  return a && !(a.info?.isFallbackAdapter ?? a.isFallbackAdapter) ? a : null;
}

// bin: ArrayBuffer de balloon-sharp.bin
export async function createSharpGpu(adapter, bin) {
  const dev = await adapter.requestDevice();
  let lost = null;
  dev.lost.then((i) => { lost = i.message || 'placa perdida'; });
  dev.pushErrorScope('validation');
  dev.pushErrorScope('out-of-memory');

  const U = GPUBufferUsage, buf = (size, usage) => dev.createBuffer({ size, usage });
  const load = (data) => { const b = buf(data.byteLength, U.STORAGE | U.COPY_DST); dev.queue.writeBuffer(b, 0, data); return b; };
  const px = MAX_SIDE * MAX_SIDE;
  const size = buf(16, U.UNIFORM | U.COPY_DST);
  const rgba = buf(px * 4, U.STORAGE | U.COPY_DST);
  const work = [buf(px * MID * 16, U.STORAGE), buf(px * MID * 16, U.STORAGE)];
  const result = buf(px * 16 * 4, U.STORAGE | U.COPY_SRC);
  const read = buf(px * 16 * 4, U.MAP_READ | U.COPY_DST);

  const pipe = (code) => dev.createComputePipelineAsync({ layout: 'auto', compute: { module: dev.createShaderModule({ code }), entryPoint: 'main' } });
  const [unpack, first, mid, last, shuffle] = await Promise.all([UNPACK, conv(1, MID), conv(MID, MID), conv(MID, LAST), SHUFFLE].map(pipe));
  const bind = (p, list) => dev.createBindGroup({ layout: p.getBindGroupLayout(0), entries: list.map((buffer, binding) => ({ binding, resource: { buffer } })) });

  const w = halfToFloat(new Uint16Array(bin));
  const steps = [[unpack, bind(unpack, [size, rgba, work[0]])]];
  let at = 0, cur = 0;
  for (let n = 0; n < CONVS; n++) {
    const ci = n ? MID : 1, co = n === CONVS - 1 ? LAST : MID, p = !n ? first : n === CONVS - 1 ? last : mid;
    const mats = load(w.subarray(at, at += ci * co * 9 * 16)), tail = load(w.subarray(at, at += co * 8));
    steps.push([p, bind(p, [size, work[cur], work[1 - cur], mats, tail])]);
    cur = 1 - cur;
  }
  if (at !== w.length) throw new Error('modelo com tamanho errado');
  steps.push([shuffle, bind(shuffle, [size, work[cur], rgba, result])]);
  const err = (await dev.popErrorScope()) || (await dev.popErrorScope());
  if (err) { dev.destroy(); throw new Error(err.message); }

  return {
    destroy: () => dev.destroy(),
    // pedaço RGBA (Uint8) de W x H -> RGBA de W*k x H*k; k = 2 ou 4
    async run(tile, W, H, k) {
      if (lost) throw new Error(lost);
      dev.queue.writeBuffer(size, 0, new Uint32Array([W, H, k, 0]));
      dev.queue.writeBuffer(rgba, 0, tile);
      // poucas camadas por vez, para não travar a animação da tela
      for (let i = 0; i < steps.length; i += 3) {
        const enc = dev.createCommandEncoder();
        for (const [p, g] of steps.slice(i, i + 3)) {
          const f = p === shuffle ? k : 1;
          const pass = enc.beginComputePass();
          pass.setPipeline(p); pass.setBindGroup(0, g);
          pass.dispatchWorkgroups(Math.ceil((W * f) / 8), Math.ceil((H * f) / 8));
          pass.end();
        }
        if (i + 3 >= steps.length) enc.copyBufferToBuffer(result, 0, read, 0, W * H * k * k * 4);
        dev.queue.submit([enc.finish()]);
      }
      const bytes = W * H * k * k * 4;
      await read.mapAsync(GPUMapMode.READ, 0, bytes);
      const out = new Uint8Array(read.getMappedRange(0, bytes).slice(0));
      read.unmap();
      return out;
    },
  };
}
