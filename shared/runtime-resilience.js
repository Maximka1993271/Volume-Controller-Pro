/*
 * EN: Bounded recovery and adaptive-protection helpers shared by the audio engine and UI.
 * RU: Общие функции ограниченного восстановления и адаптивной защиты.
 * UK: Спільні функції обмеженого відновлення та адаптивного захисту.
 */
(function (root) {
  'use strict';
  const RECOVERY_DELAYS_MS = Object.freeze([180, 500, 1200, 2600]);
  function getAudioContextRecoveryDelay(attempt) {
    const index = Math.max(0, Math.min(RECOVERY_DELAYS_MS.length - 1, Math.floor(Number(attempt) || 0)));
    return RECOVERY_DELAYS_MS[index];
  }
  function getAdaptiveClipGuardProfile(estimatedPeakDb) {
    const peakDb = Number.isFinite(estimatedPeakDb) ? Math.max(-24, Math.min(24, estimatedPeakDb)) : 0;
    const riskDb = Math.max(0, peakDb + 1.5);
    const knee = Math.max(0.78, Math.min(0.93, 0.93 - (Math.min(18, riskDb) / 18) * 0.15));
    const ceiling = 0.932;
    const softRange = Math.max(0.025, (ceiling - knee) * 0.88);
    return Object.freeze({
      estimatedPeakDb: Math.round(peakDb * 10) / 10,
      headroomDb: Math.round((0 - peakDb) * 10) / 10,
      knee: Math.round(knee * 1000) / 1000,
      ceiling,
      softRange
    });
  }

  // Classifies the delivered output against common headroom/clipping thresholds.
  // Prefer True Peak (dBTP); fall back to sample peak from the same final-output analyser
  // only when the optional True Peak meter is disabled.
  function getOutputPeakStatus(samplePeak, truePeakDbtp) {
    const safeSamplePeak = Number.isFinite(samplePeak) ? Math.abs(samplePeak) : 0;
    const hasTruePeak = Number.isFinite(truePeakDbtp);
    const peakAtOrAbove = (thresholdDb) => hasTruePeak
      ? truePeakDbtp >= thresholdDb
      : safeSamplePeak >= Math.pow(10, thresholdDb / 20);
    return Object.freeze({
      nearCeiling: peakAtOrAbove(-1.0),
      clipping: peakAtOrAbove(-0.1)
    });
  }

  // EN: Spec-based fallback for the fixed automatic makeup stage of DynamicsCompressorNode.
  // RU: Резервный расчёт автоматического makeup gain по алгоритму спецификации Web Audio.
  // UK: Резервний розрахунок автоматичного makeup gain за алгоритмом специфікації Web Audio.
  function calculateDynamicsCompressorMakeupDb(thresholdDb, kneeDb, ratio) {
    const threshold = Number.isFinite(thresholdDb) ? Math.max(-100, Math.min(0, thresholdDb)) : -24;
    const knee = Number.isFinite(kneeDb) ? Math.max(0, Math.min(40, kneeDb)) : 30;
    const safeRatio = Number.isFinite(ratio) ? Math.max(1, Math.min(20, ratio)) : 12;
    if (safeRatio <= 1.000001 || threshold >= 0) return 0;

    const dbToLinear = (value) => Math.pow(10, value / 20);
    const linearToDb = (value) => value > 0 ? 20 * Math.log10(value) : -1000;
    const thresholdLinear = dbToLinear(threshold);
    const kneeEndDb = threshold + knee;
    const kneeEndLinear = dbToLinear(kneeEndDb);
    const desiredSlope = 1 / safeRatio;

    // A hard-knee curve has no exponential transition interval.
    if (knee <= 0.000001) {
      const outputAtFullScaleDb = threshold + ((0 - threshold) * desiredSlope);
      return Math.max(0, Math.min(24, -0.6 * outputAtFullScaleDb));
    }

    const kneeCurve = (input, curveK) => input < thresholdLinear
      ? input
      : thresholdLinear + (1 - Math.exp(-curveK * (input - thresholdLinear))) / curveK;
    const slopeAt = (input, curveK) => {
      if (input <= thresholdLinear) return 1;
      const next = input * 1.001;
      const denominator = linearToDb(next) - linearToDb(input);
      if (Math.abs(denominator) < 1e-12) return 1;
      return (linearToDb(kneeCurve(next, curveK)) - linearToDb(kneeCurve(input, curveK))) / denominator;
    };

    let curveK = 5;
    let minK = 0.1;
    let maxK = 10000;
    for (let index = 0; index < 24; index += 1) {
      const slope = slopeAt(kneeEndLinear, curveK);
      if (slope < desiredSlope) maxK = curveK;
      else minK = curveK;
      curveK = Math.sqrt(minK * maxK);
    }

    const kneeOutputDb = linearToDb(kneeCurve(kneeEndLinear, curveK));
    const saturate = (input) => input < kneeEndLinear
      ? kneeCurve(input, curveK)
      : dbToLinear(kneeOutputDb + desiredSlope * (linearToDb(input) - kneeEndDb));
    const fullScaleGain = saturate(1);
    if (!Number.isFinite(fullScaleGain) || fullScaleGain <= 0) return 0;
    const makeupGain = Math.pow(1 / fullScaleGain, 0.6);
    const makeupDb = linearToDb(makeupGain);
    return Number.isFinite(makeupDb) ? Math.max(0, Math.min(24, makeupDb)) : 0;
  }

  function normalizeFavoriteSettingIds(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    const result = [];
    for (const item of value) {
      if (typeof item !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,100}$/.test(item) || seen.has(item)) continue;
      seen.add(item);
      result.push(item);
      if (result.length >= 200) break;
    }
    return result;
  }
  function isValidFavoriteSettingIds(value) {
    return Array.isArray(value) && value.length <= 200 &&
      value.every((item) => typeof item === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,100}$/.test(item)) &&
      new Set(value).size === value.length;
  }
  // Canonical JSON follows JSON.stringify semantics while sorting object keys. This
  // keeps SHA-256 checksums stable before and after a backup is written/read as JSON.
  function stableJsonStringify(value) {
    const ancestors = new Set();
    function serialize(item, inArray = false) {
      if (item === null) return 'null';
      const type = typeof item;
      if (type === 'number') {
        if (!Number.isFinite(item)) throw new TypeError('Non-finite numbers cannot be included in a settings backup.');
        return JSON.stringify(item); // JSON.stringify canonicalizes -0 to 0.
      }
      if (type === 'undefined' || type === 'function' || type === 'symbol') return inArray ? 'null' : undefined;
      if (type === 'bigint') throw new TypeError('BigInt values cannot be included in a settings backup.');
      if (type === 'object') {
        if (ancestors.has(item)) throw new TypeError('Circular values cannot be included in a settings backup.');
        ancestors.add(item);
        let output;
        if (Array.isArray(item)) {
          output = `[${Array.from(item, (entry) => serialize(entry, true) ?? 'null').join(',')}]`;
        } else {
          const entries = Object.keys(item).sort()
            .map((key) => {
              const serialized = serialize(item[key], false);
              return serialized === undefined ? null : `${JSON.stringify(key)}:${serialized}`;
            }).filter(Boolean);
          output = `{${entries.join(',')}}`;
        }
        ancestors.delete(item);
        return output;
      }
      const serialized = JSON.stringify(item);
      return serialized === undefined ? (inArray ? 'null' : undefined) : serialized;
    }
    return serialize(value, true) ?? 'null';
  }
  async function sha256Hex(text) {
    const cryptoApi = root.crypto;
    const Encoder = root.TextEncoder;
    if (!cryptoApi?.subtle || typeof Encoder !== 'function') throw new Error('Web Crypto SHA-256 is unavailable.');
    const digest = await cryptoApi.subtle.digest('SHA-256', new Encoder().encode(String(text)));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  root.VCPRuntimeResilience = Object.freeze({
    RECOVERY_DELAYS_MS, getAudioContextRecoveryDelay, getAdaptiveClipGuardProfile, getOutputPeakStatus, calculateDynamicsCompressorMakeupDb,
    normalizeFavoriteSettingIds, isValidFavoriteSettingIds, stableJsonStringify, sha256Hex
  });
})(globalThis);
