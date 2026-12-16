/* Frequency-aware headroom estimation for cascaded Web Audio biquads. */
(function (root) {
  'use strict';

  const IDENTITY = Object.freeze({ b0: 1, b1: 0, b2: 0, a0: 1, a1: 0, a2: 0 });
  const HEADROOM_CACHE_LIMIT = 48;
  const headroomCache = new Map();
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function coefficients(filter, sampleRate) {
    if (!filter || typeof filter !== 'object') return IDENTITY;
    const type = filter.type;
    const frequency = Number(filter.frequency);
    const q = clamp(Number.isFinite(Number(filter.q)) ? Number(filter.q) : 0.707, 0.1, 18);
    const gainDb = clamp(Number.isFinite(Number(filter.gain)) ? Number(filter.gain) : 0, -36, 24);
    if (!['peaking', 'lowshelf', 'highshelf'].includes(type) ||
        !Number.isFinite(frequency) || frequency <= 0 || frequency >= sampleRate / 2 || gainDb === 0) return IDENTITY;

    const A = Math.pow(10, gainDb / 40);
    const w0 = 2 * Math.PI * frequency / sampleRate;
    const cos = Math.cos(w0);
    const sin = Math.sin(w0);
    const alpha = sin / (2 * q);

    if (type === 'peaking') {
      return {
        b0: 1 + alpha * A,
        b1: -2 * cos,
        b2: 1 - alpha * A,
        a0: 1 + alpha / A,
        a1: -2 * cos,
        a2: 1 - alpha / A
      };
    }

    // Web Audio shelf biquads use a fixed, gentle slope; Q is not used by shelf filters.
    const shelfAlpha = sin / Math.sqrt(2);
    const beta = 2 * Math.sqrt(A) * shelfAlpha;
    if (type === 'lowshelf') {
      return {
        b0: A * ((A + 1) - (A - 1) * cos + beta),
        b1: 2 * A * ((A - 1) - (A + 1) * cos),
        b2: A * ((A + 1) - (A - 1) * cos - beta),
        a0: (A + 1) + (A - 1) * cos + beta,
        a1: -2 * ((A - 1) + (A + 1) * cos),
        a2: (A + 1) + (A - 1) * cos - beta
      };
    }
    return {
      b0: A * ((A + 1) + (A - 1) * cos + beta),
      b1: -2 * A * ((A - 1) + (A + 1) * cos),
      b2: A * ((A + 1) + (A - 1) * cos - beta),
      a0: (A + 1) - (A - 1) * cos + beta,
      a1: 2 * ((A - 1) - (A + 1) * cos),
      a2: (A + 1) - (A - 1) * cos - beta
    };
  }

  function responseDb(coeff, frequency, sampleRate) {
    const omega = 2 * Math.PI * frequency / sampleRate;
    const cos1 = Math.cos(omega);
    const sin1 = -Math.sin(omega);
    const cos2 = Math.cos(2 * omega);
    const sin2 = -Math.sin(2 * omega);
    const realNumerator = coeff.b0 + coeff.b1 * cos1 + coeff.b2 * cos2;
    const imaginaryNumerator = coeff.b1 * sin1 + coeff.b2 * sin2;
    const realDenominator = coeff.a0 + coeff.a1 * cos1 + coeff.a2 * cos2;
    const imaginaryDenominator = coeff.a1 * sin1 + coeff.a2 * sin2;
    const numerator = Math.hypot(realNumerator, imaginaryNumerator);
    const denominator = Math.hypot(realDenominator, imaginaryDenominator);
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator < 1e-12) return 0;
    return 20 * Math.log10(Math.max(1e-12, numerator / denominator));
  }

  function estimatePeakBoostDb(filters, sampleRate, preampDb = 0, resolution = 384) {
    const rate = Number.isFinite(sampleRate) && sampleRate >= 8000 ? sampleRate : 48000;
    const maxFrequency = Math.min(20000, rate * 0.475);
    const minFrequency = 20;
    const count = clamp(Math.round(Number(resolution) || 384), 96, 2048);
    const validFilters = Array.isArray(filters) ? filters.filter((item) => item && typeof item === 'object') : [];
    const compiled = validFilters.map((item) => coefficients(item, rate));
    const basePreamp = clamp(Number.isFinite(Number(preampDb)) ? Number(preampDb) : 0, -36, 24);
    // A/B, master-volume and UI updates often reapply identical DSP values. Cache
    // by the compiled filter response so those updates do not repeat the full sweep.
    const cacheKey = JSON.stringify([rate, basePreamp, count, compiled]);
    if (headroomCache.has(cacheKey)) {
      const cached = headroomCache.get(cacheKey);
      headroomCache.delete(cacheKey);
      headroomCache.set(cacheKey, cached);
      return cached;
    }
    let peakDb = basePreamp;

    for (let index = 0; index < count; index += 1) {
      const ratio = index / (count - 1);
      const frequency = minFrequency * Math.pow(maxFrequency / minFrequency, ratio);
      let response = basePreamp;
      for (const coeff of compiled) response += responseDb(coeff, frequency, rate);
      if (Number.isFinite(response)) peakDb = Math.max(peakDb, response);
    }
    const result = Math.max(0, Math.round(peakDb * 100) / 100);
    headroomCache.set(cacheKey, result);
    if (headroomCache.size > HEADROOM_CACHE_LIMIT) {
      const oldestKey = headroomCache.keys().next().value;
      headroomCache.delete(oldestKey);
    }
    return result;
  }

  function estimateRegionPeakBoostDb(filters, sampleRate, minFrequency = 50, maxFrequency = 150, resolution = 96) {
    const rate = Number.isFinite(sampleRate) && sampleRate >= 8000 ? sampleRate : 48000;
    const low = clamp(Number(minFrequency) || 50, 20, rate * 0.45);
    const high = clamp(Number(maxFrequency) || 150, low, rate * 0.475);
    const count = clamp(Math.round(Number(resolution) || 96), 16, 512);
    const compiled = (Array.isArray(filters) ? filters : []).map((item) => coefficients(item, rate));
    let peak = 0;
    for (let index = 0; index < count; index += 1) {
      const ratio = count === 1 ? 0 : index / (count - 1);
      const frequency = low * Math.pow(high / low, ratio);
      let response = 0;
      for (const coeff of compiled) response += responseDb(coeff, frequency, rate);
      if (Number.isFinite(response)) peak = Math.max(peak, response);
    }
    return Math.max(0, Math.round(peak * 100) / 100);
  }

  function limitRegionBoostScale(filters, sampleRate, minFrequency = 50, maxFrequency = 150, ceilingDb = 5) {
    const source = Array.isArray(filters) ? filters.filter((item) => item && typeof item === 'object') : [];
    const ceiling = clamp(Number.isFinite(Number(ceilingDb)) ? Number(ceilingDb) : 5, 0, 12);
    if (!source.length || estimateRegionPeakBoostDb(source, sampleRate, minFrequency, maxFrequency) <= ceiling) return 1;
    let low = 0;
    let high = 1;
    for (let iteration = 0; iteration < 20; iteration += 1) {
      const middle = (low + high) / 2;
      const scaled = source.map((filter) => ({ ...filter, gain: Number(filter.gain) * middle }));
      if (estimateRegionPeakBoostDb(scaled, sampleRate, minFrequency, maxFrequency) <= ceiling) low = middle;
      else high = middle;
    }
    return Math.max(0, Math.min(1, low));
  }

  root.VCPEqHeadroom = Object.freeze({
    coefficients, responseDb, estimatePeakBoostDb, estimateRegionPeakBoostDb, limitRegionBoostScale
  });
})(globalThis);
