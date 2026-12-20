/*
 * EN: Small dependency-free GIF89a encoder for animated extension screenshots.
 * RU: Небольшой GIF89a-кодировщик без зависимостей для анимированных снимков расширения.
 * UK: Невеликий GIF89a-кодер без залежностей для анімованих знімків розширення.
 */
(() => {
  'use strict';

  const PALETTE_SIZE = 256;
  const MIN_LZW_CODE_SIZE = 8;
  const CLEAR_CODE = 1 << MIN_LZW_CODE_SIZE;
  const END_CODE = CLEAR_CODE + 1;

  function pushWord(bytes, value) {
    bytes.push(value & 255, (value >>> 8) & 255);
  }

  // Build one adaptive 256-colour palette from every frame. This is much
  // clearer for UI screenshots than a fixed 3-3-2 palette, especially for
  // small text, subtle card borders, neon gradients, and spectrograms.
  function buildAdaptivePalette(frames, pixelCount) {
    const binCount = 32 * 32 * 32;
    const counts = new Uint32Array(binCount);
    const redSums = new Float64Array(binCount);
    const greenSums = new Float64Array(binCount);
    const blueSums = new Float64Array(binCount);
    const totalPixels = pixelCount * frames.length;
    const sampleStep = Math.max(1, Math.floor(totalPixels / 1_800_000));

    for (const frame of frames) {
      const rgba = frame.data;
      for (let pixel = 0; pixel < pixelCount; pixel += sampleStep) {
        const offset = pixel * 4;
        const red = rgba[offset];
        const green = rgba[offset + 1];
        const blue = rgba[offset + 2];
        const bin = ((red >>> 3) << 10) | ((green >>> 3) << 5) | (blue >>> 3);
        counts[bin] += 1;
        redSums[bin] += red;
        greenSums[bin] += green;
        blueSums[bin] += blue;
      }
    }

    const occupied = [];
    for (let index = 0; index < binCount; index += 1) {
      if (counts[index]) occupied.push(index);
    }
    if (!occupied.length) occupied.push(0);

    const component = (index, axis) => axis === 0 ? ((index >>> 10) & 31) : axis === 1 ? ((index >>> 5) & 31) : (index & 31);
    const inspectBox = (indices) => {
      let minR = 31, minG = 31, minB = 31;
      let maxR = 0, maxG = 0, maxB = 0;
      let weight = 0;
      for (const index of indices) {
        const r = (index >>> 10) & 31;
        const g = (index >>> 5) & 31;
        const b = index & 31;
        minR = Math.min(minR, r); maxR = Math.max(maxR, r);
        minG = Math.min(minG, g); maxG = Math.max(maxG, g);
        minB = Math.min(minB, b); maxB = Math.max(maxB, b);
        weight += counts[index];
      }
      const ranges = [maxR - minR, maxG - minG, maxB - minB];
      let axis = 0;
      if (ranges[1] > ranges[axis]) axis = 1;
      if (ranges[2] > ranges[axis]) axis = 2;
      return { indices, weight, axis, range: ranges[axis], score: ranges[axis] * Math.log2(weight + 1) };
    };

    const boxes = [inspectBox(occupied)];
    while (boxes.length < PALETTE_SIZE) {
      let selectedIndex = -1;
      let selectedScore = 0;
      for (let index = 0; index < boxes.length; index += 1) {
        const box = boxes[index];
        if (box.indices.length < 2 || box.range < 1) continue;
        if (box.score > selectedScore) {
          selectedScore = box.score;
          selectedIndex = index;
        }
      }
      if (selectedIndex < 0) break;

      const selected = boxes[selectedIndex];
      selected.indices.sort((a, b) => component(a, selected.axis) - component(b, selected.axis));
      const halfWeight = selected.weight / 2;
      let accumulated = 0;
      let splitAt = 1;
      for (let index = 0; index < selected.indices.length - 1; index += 1) {
        accumulated += counts[selected.indices[index]];
        splitAt = index + 1;
        if (accumulated >= halfWeight) break;
      }
      splitAt = Math.max(1, Math.min(selected.indices.length - 1, splitAt));
      const left = inspectBox(selected.indices.slice(0, splitAt));
      const right = inspectBox(selected.indices.slice(splitAt));
      boxes.splice(selectedIndex, 1, left, right);
    }

    const palette = new Uint8Array(PALETTE_SIZE * 3);
    const colors = boxes.map((box, paletteIndex) => {
      let total = 0, red = 0, green = 0, blue = 0;
      for (const index of box.indices) {
        const count = counts[index];
        total += count;
        red += redSums[index];
        green += greenSums[index];
        blue += blueSums[index];
      }
      const color = [Math.round(red / Math.max(1, total)), Math.round(green / Math.max(1, total)), Math.round(blue / Math.max(1, total))];
      palette[paletteIndex * 3] = color[0];
      palette[paletteIndex * 3 + 1] = color[1];
      palette[paletteIndex * 3 + 2] = color[2];
      return color;
    });
    const lastColor = colors[colors.length - 1] || [0, 0, 0];
    for (let index = colors.length; index < PALETTE_SIZE; index += 1) {
      palette[index * 3] = lastColor[0];
      palette[index * 3 + 1] = lastColor[1];
      palette[index * 3 + 2] = lastColor[2];
    }

    // Precompute nearest palette entries for every 5-bit RGB cell. This gives
    // fast per-pixel conversion without the banding of a fixed 3-3-2 palette.
    const lookup = new Uint8Array(binCount);
    for (let bin = 0; bin < binCount; bin += 1) {
      const red = ((bin >>> 10) & 31) * 8 + 4;
      const green = ((bin >>> 5) & 31) * 8 + 4;
      const blue = (bin & 31) * 8 + 4;
      let nearest = 0;
      let nearestDistance = Infinity;
      for (let colorIndex = 0; colorIndex < colors.length; colorIndex += 1) {
        const color = colors[colorIndex];
        const dr = red - color[0];
        const dg = green - color[1];
        const db = blue - color[2];
        const distance = dr * dr * 0.30 + dg * dg * 0.59 + db * db * 0.11;
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearest = colorIndex;
        }
      }
      lookup[bin] = nearest;
    }
    return { palette, lookup, colorCount: colors.length };
  }

  function quantizeRgba(rgba, pixelCount, lookup = null) {
    if (!rgba || rgba.length < pixelCount * 4) throw new TypeError('GIF frame pixel data is incomplete');
    const indexed = new Uint8Array(pixelCount);
    if (lookup && lookup.length >= 32 * 32 * 32) {
      for (let pixel = 0, offset = 0; pixel < pixelCount; pixel += 1, offset += 4) {
        const bin = ((rgba[offset] >>> 3) << 10) | ((rgba[offset + 1] >>> 3) << 5) | (rgba[offset + 2] >>> 3);
        indexed[pixel] = lookup[bin];
      }
      return indexed;
    }
    // Backward-compatible fallback used by lightweight external callers.
    for (let pixel = 0, offset = 0; pixel < pixelCount; pixel += 1, offset += 4) {
      indexed[pixel] = ((rgba[offset] >>> 5) << 5) | ((rgba[offset + 1] >>> 5) << 2) | (rgba[offset + 2] >>> 6);
    }
    return indexed;
  }

  function lzwEncode(indexed) {
    if (!(indexed instanceof Uint8Array) || indexed.length === 0) throw new TypeError('GIF frame must contain indexed pixels');
    const output = [];
    let bitBuffer = 0;
    let bitCount = 0;
    let codeSize = MIN_LZW_CODE_SIZE + 1;
    let nextCode = END_CODE + 1;
    let dictionary = new Map();

    const writeCode = (code) => {
      bitBuffer |= code << bitCount;
      bitCount += codeSize;
      while (bitCount >= 8) {
        output.push(bitBuffer & 255);
        bitBuffer >>>= 8;
        bitCount -= 8;
      }
    };

    writeCode(CLEAR_CODE);
    let prefix = indexed[0];
    for (let index = 1; index < indexed.length; index += 1) {
      const symbol = indexed[index];
      const key = prefix * 256 + symbol;
      const knownCode = dictionary.get(key);
      if (knownCode !== undefined) {
        prefix = knownCode;
        continue;
      }

      writeCode(prefix);
      if (nextCode < 4096) {
        dictionary.set(key, nextCode);
        nextCode += 1;
        if (nextCode === (1 << codeSize) + 1 && codeSize < 12) codeSize += 1;
      } else {
        writeCode(CLEAR_CODE);
        dictionary = new Map();
        codeSize = MIN_LZW_CODE_SIZE + 1;
        nextCode = END_CODE + 1;
      }
      prefix = symbol;
    }
    writeCode(prefix);
    writeCode(END_CODE);
    if (bitCount > 0) output.push(bitBuffer & 255);
    return new Uint8Array(output);
  }

  function appendSubBlocks(bytes, payload) {
    for (let offset = 0; offset < payload.length; offset += 255) {
      const size = Math.min(255, payload.length - offset);
      bytes.push(size);
      for (let index = 0; index < size; index += 1) bytes.push(payload[offset + index]);
    }
    bytes.push(0);
  }

  function encode(frames, options = {}) {
    if (!Array.isArray(frames) || frames.length < 2 || frames.length > 24) {
      throw new RangeError('Animated GIF requires 2 to 24 frames');
    }
    const first = frames[0];
    const width = Number(first?.width);
    const height = Number(first?.height);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 65535 || height > 65535) {
      throw new RangeError('GIF dimensions must be integers from 1 to 65535');
    }
    const pixelCount = width * height;
    if (!Number.isSafeInteger(pixelCount) || pixelCount > 4_000_000) throw new RangeError('GIF frame exceeds the safe pixel limit');
    for (const frame of frames) {
      if (Number(frame?.width) !== width || Number(frame?.height) !== height) {
        throw new RangeError('All GIF frames must have matching dimensions');
      }
    }

    const delayMs = Number.isFinite(Number(options.delayMs)) ? Math.max(50, Math.min(2000, Number(options.delayMs))) : 180;
    const delayCentiseconds = Math.max(5, Math.min(200, Math.round(delayMs / 10)));
    const adaptive = buildAdaptivePalette(frames, pixelCount);
    const palette = adaptive.palette;
    const bytes = [];
    for (const character of 'GIF89a') bytes.push(character.charCodeAt(0));
    pushWord(bytes, width);
    pushWord(bytes, height);
    bytes.push(0xF7, 0, 0); // Global 256-colour table, 8-bit colour resolution.
    for (const value of palette) bytes.push(value);

    // Infinite loop extension (0 = forever).
    bytes.push(0x21, 0xFF, 0x0B);
    for (const character of 'NETSCAPE2.0') bytes.push(character.charCodeAt(0));
    bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);

    for (const frame of frames) {
      bytes.push(0x21, 0xF9, 0x04, 0x04); // Graphic Control Extension, disposal method 1.
      pushWord(bytes, delayCentiseconds);
      bytes.push(0x00, 0x00);
      bytes.push(0x2C, 0x00, 0x00, 0x00, 0x00); // Image descriptor, left/top origin 0,0.
      pushWord(bytes, width);
      pushWord(bytes, height);
      bytes.push(0x00); // Use global colour table.
      bytes.push(MIN_LZW_CODE_SIZE);
      const indexed = quantizeRgba(frame.data, pixelCount, adaptive.lookup);
      appendSubBlocks(bytes, lzwEncode(indexed));
    }
    bytes.push(0x3B);
    return new Uint8Array(bytes);
  }

  globalThis.VCPGifEncoder = Object.freeze({ encode, quantizeRgba, lzwEncode, buildAdaptivePalette });
})();
