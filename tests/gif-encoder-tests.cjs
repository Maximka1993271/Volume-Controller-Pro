'use strict';

const assert = require('node:assert/strict');
require('../shared/gif-encoder.js');

const encoder = globalThis.VCPGifEncoder;
assert.ok(encoder && typeof encoder.encode === 'function', 'GIF encoder must be exposed');


function countGifImageDescriptors(bytes) {
  let offset = 6;
  if (offset + 7 > bytes.length) throw new Error('GIF logical screen descriptor is missing');
  const packed = bytes[offset + 4];
  offset += 7;
  if (packed & 0x80) offset += 3 * (1 << ((packed & 0x07) + 1));
  let framesFound = 0;
  while (offset < bytes.length) {
    const marker = bytes[offset++];
    if (marker === 0x3B) return framesFound;
    if (marker === 0x21) {
      if (offset >= bytes.length) throw new Error('Truncated GIF extension');
      offset += 1; // Extension label.
      while (offset < bytes.length) {
        const blockSize = bytes[offset++];
        if (blockSize === 0) break;
        offset += blockSize;
      }
      continue;
    }
    if (marker !== 0x2C) throw new Error(`Unexpected GIF block marker 0x${marker.toString(16)}`);
    if (offset + 9 > bytes.length) throw new Error('Truncated GIF image descriptor');
    const imagePacked = bytes[offset + 8];
    offset += 9;
    if (imagePacked & 0x80) offset += 3 * (1 << ((imagePacked & 0x07) + 1));
    if (offset >= bytes.length) throw new Error('Missing LZW minimum code size');
    offset += 1; // LZW minimum code size.
    while (offset < bytes.length) {
      const blockSize = bytes[offset++];
      if (blockSize === 0) break;
      offset += blockSize;
    }
    framesFound += 1;
  }
  throw new Error('GIF trailer is missing');
}

function makeFrame(width, height, phase) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      data[offset] = (x * 7 + phase * 23) & 255;
      data[offset + 1] = (y * 11 + phase * 13) & 255;
      data[offset + 2] = (x * 3 + y * 5 + phase * 17) & 255;
      data[offset + 3] = 255;
    }
  }
  return { width, height, data };
}

const frames = Array.from({ length: 10 }, (_, index) => makeFrame(96, 64, index));
const gif = encoder.encode(frames, { delayMs: 180 });
assert.ok(gif instanceof Uint8Array);
assert.equal(String.fromCharCode(...gif.subarray(0, 6)), 'GIF89a');
assert.equal(gif[6] | (gif[7] << 8), 96, 'GIF width must match frame width');
assert.equal(gif[8] | (gif[9] << 8), 64, 'GIF height must match frame height');
assert.ok(gif.length > 768, 'GIF must contain palette, frame data, and trailer');
assert.equal(gif[gif.length - 1], 0x3B, 'GIF must end with the trailer byte');
assert.equal(countGifImageDescriptors(gif), frames.length, 'GIF must contain every requested animation frame');

const indices = encoder.quantizeRgba(frames[0].data, 96 * 64);
assert.equal(indices.length, 96 * 64);
assert.ok(indices.every((value) => value >= 0 && value <= 255));
assert.ok(encoder.lzwEncode(indices).length > 0, 'LZW stream must not be empty');

const adaptive = encoder.buildAdaptivePalette(frames, 96 * 64);
assert.equal(adaptive.palette.length, 256 * 3, 'Adaptive GIF palette must contain 256 RGB entries');
assert.equal(adaptive.lookup.length, 32 * 32 * 32, 'Adaptive colour lookup must cover the 5-bit RGB cube');
assert.ok(adaptive.colorCount > 32, 'Adaptive palette should preserve more screenshot colours than fixed 3-3-2 quantization');
const adaptiveIndices = encoder.quantizeRgba(frames[0].data, 96 * 64, adaptive.lookup);
assert.equal(adaptiveIndices.length, 96 * 64);
assert.ok(adaptiveIndices.every((value) => value >= 0 && value <= 255));

let adaptiveSquaredError = 0;
let fixedSquaredError = 0;
const fixed332Palette = Array.from({ length: 256 }, (_, index) => [
  Math.round(((index >>> 5) & 7) * 255 / 7),
  Math.round(((index >>> 2) & 7) * 255 / 7),
  Math.round((index & 3) * 255 / 3)
]);
for (let pixel = 0; pixel < 96 * 64; pixel += 1) {
  const offset = pixel * 4;
  const adaptiveIndex = adaptiveIndices[pixel];
  const fixedIndex = indices[pixel];
  for (let channel = 0; channel < 3; channel += 1) {
    const source = frames[0].data[offset + channel];
    const adaptiveDelta = source - adaptive.palette[adaptiveIndex * 3 + channel];
    const fixedDelta = source - fixed332Palette[fixedIndex][channel];
    adaptiveSquaredError += adaptiveDelta * adaptiveDelta;
    fixedSquaredError += fixedDelta * fixedDelta;
  }
}
assert.ok(adaptiveSquaredError < fixedSquaredError * 0.5,
  'Adaptive palette should materially reduce screenshot colour error compared with fixed 3-3-2 quantization');

assert.throws(() => encoder.encode([frames[0]]), /2 to 24 frames/);
assert.throws(() => encoder.encode([frames[0], makeFrame(95, 64, 1)]), /matching dimensions/);
assert.throws(() => encoder.encode([{ width: 96, height: 64, data: new Uint8Array(4) }, frames[1]]), /incomplete/);

console.log(`PASS gif-encoder: ${frames.length} frames encoded, dimensions and GIF89a structure validated.`);
