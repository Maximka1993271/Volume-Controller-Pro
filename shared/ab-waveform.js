/*
 * EN: Compact, bounded oscilloscope sampling for the live A/B audio branches.
 * RU: Компактная ограниченная выборка осциллограмм для активных ветвей A/B.
 * UK: Компактна обмежена вибірка осцилограм для активних гілок A/B.
 */
(function initAbWaveform(root) {
  'use strict';

  const SAMPLE_COUNT = 128;

  function sample(analyser, buffer, sampleCount = SAMPLE_COUNT) {
    if (!analyser || typeof analyser.getFloatTimeDomainData !== 'function' ||
        !buffer || typeof buffer.length !== 'number' || buffer.length < 2 ||
        !Number.isInteger(sampleCount) || sampleCount < 16 || sampleCount > 256) return null;

    analyser.getFloatTimeDomainData(buffer);
    const values = new Array(sampleCount);
    if (buffer.length < sampleCount) {
      // Preserve the requested packet size for the popup protocol. Linear
      // interpolation avoids empty buckets and fabricated zero segments when
      // a short analyser buffer is sampled at a higher display resolution.
      const sourceTail = buffer.length - 1;
      for (let index = 0; index < sampleCount; index += 1) {
        const position = sampleCount === 1 ? 0 : index * sourceTail / (sampleCount - 1);
        const left = Math.floor(position);
        const right = Math.min(sourceTail, left + 1);
        const fraction = position - left;
        const a = Number.isFinite(buffer[left]) ? buffer[left] : 0;
        const b = Number.isFinite(buffer[right]) ? buffer[right] : 0;
        values[index] = Math.max(-1, Math.min(1, a + (b - a) * fraction));
      }
      return values;
    }
    // Use a short, contiguous tail window and average each bucket. This preserves
    // a readable time-domain trace while reducing aliasing from aggressive decimation.
    const windowSize = Math.min(buffer.length, sampleCount * 8);
    const start = buffer.length - windowSize;
    for (let index = 0; index < sampleCount; index += 1) {
      const bucketStart = start + Math.floor(index * windowSize / sampleCount);
      const bucketEnd = Math.min(buffer.length, start + Math.floor((index + 1) * windowSize / sampleCount));
      let sum = 0;
      let count = 0;
      for (let sourceIndex = bucketStart; sourceIndex < bucketEnd; sourceIndex += 1) {
        sum += Number.isFinite(buffer[sourceIndex]) ? buffer[sourceIndex] : 0;
        count += 1;
      }
      const value = count ? sum / count : 0;
      values[index] = Math.max(-1, Math.min(1, value));
    }
    return values;
  }

  function normalize(values, sampleCount = SAMPLE_COUNT) {
    if (!Array.isArray(values) || values.length !== sampleCount ||
        values.some((value) => !Number.isFinite(value))) return null;
    return values.map((value) => Math.max(-1, Math.min(1, value)));
  }

  root.VCPAbWaveform = Object.freeze({ SAMPLE_COUNT, sample, normalize });
})(typeof globalThis !== 'undefined' ? globalThis : self);
