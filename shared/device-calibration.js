/*
 * Device calibration import and normalization.
 * Supports AutoEQ Parametric EQ text, VCP JSON and measurement CSV (frequency, dB SPL).
 * CSV processing supports selectable target curves and reports fit/scatter estimates; a single CSV cannot certify measurement accuracy.
 */
(function (root) {
  'use strict';
  const FORMAT = 'vcp-device-calibration';
  const MAX_FILTERS = 20;
  const MAX_BYTES = 128 * 1024;
  const TARGET_CURVES = Object.freeze({
    flat: [[20, 0], [20000, 0]],
    warm: [[20, 4], [50, 3.6], [100, 2.5], [200, 1.2], [500, 0], [1000, 0], [5000, -0.7], [10000, -1.5], [20000, -1.5]],
    bright: [[20, -1.5], [100, -1], [500, 0], [1000, 0], [5000, 1], [10000, 1.5], [20000, 1.5]]
  });

  function interpolateTarget(targetCurve, frequency) {
    const anchors = TARGET_CURVES[targetCurve] || TARGET_CURVES.flat;
    const x = Math.log2(frequency);
    for (let i = 1; i < anchors.length; i += 1) {
      const [f1, y1] = anchors[i - 1];
      const [f2, y2] = anchors[i];
      if (frequency <= f2) {
        const t = (x - Math.log2(f1)) / (Math.log2(f2) - Math.log2(f1));
        return y1 + (y2 - y1) * Math.max(0, Math.min(1, t));
      }
    }
    return anchors[anchors.length - 1][1];
  }

  function median(values) {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }


  function normalizeFilter(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const typeMap = Object.freeze({
      pk: 'peaking', peaking: 'peaking',
      ls: 'lowshelf', lsc: 'lowshelf', lowshelf: 'lowshelf',
      hs: 'highshelf', hsc: 'highshelf', highshelf: 'highshelf'
    });
    const typeKey = String(raw.type || raw.kind || 'pk').toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(typeMap, typeKey)) return null;
    const type = typeMap[typeKey];
    const frequency = Number(raw.frequency ?? raw.fc);
    const gain = Number(raw.gain ?? raw.gainDb);
    const q = Number(raw.q ?? raw.Q ?? 0.707);
    if (!type || !Number.isFinite(frequency) || frequency < 20 || frequency > 20000 ||
        !Number.isFinite(gain) || gain < -12 || gain > 12 || !Number.isFinite(q) || q < 0.3 || q > 8) return null;
    return { type, frequency: Math.round(frequency * 10) / 10, gain: Math.round(gain * 10) / 10, q: Math.round(q * 100) / 100 };
  }

  function normalizeProfile(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    if (raw.format && raw.format !== FORMAT) return null;
    if (raw.version !== undefined && raw.version !== 1) return null;
    const rawFilters = Array.isArray(raw.filters) ? raw.filters : Array.isArray(raw.bands) ? raw.bands : null;
    if (!rawFilters || rawFilters.length < 1 || rawFilters.length > MAX_FILTERS) return null;
    const filters = rawFilters.map(normalizeFilter);
    if (filters.some((filter) => !filter)) return null;
    const preampDb = Number(raw.preampDb ?? raw.preamp ?? 0);
    if (!Number.isFinite(preampDb) || preampDb < -24 || preampDb > 6) return null;
    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : 'Custom calibration';
    const source = ['measurement-csv', 'autoeq', 'vcp-json', 'custom'].includes(raw.source) ? raw.source : 'custom';
    const measurementPointCount = Number.isInteger(raw.measurementPointCount) && raw.measurementPointCount >= 8 && raw.measurementPointCount <= 100000 ? raw.measurementPointCount : null;
    const targetCurve = Object.prototype.hasOwnProperty.call(TARGET_CURVES, raw.targetCurve) ? raw.targetCurve : undefined;
    const quality = raw.measurementQuality && typeof raw.measurementQuality === 'object' ? raw.measurementQuality : null;
    const measurementQuality = quality && Number.isFinite(quality.fitRmseDb) && Number.isFinite(quality.noiseSigmaDb)
      ? Object.freeze({
          fitRmseDb: Math.max(0, Math.min(30, quality.fitRmseDb)),
          noiseSigmaDb: Math.max(0, Math.min(30, quality.noiseSigmaDb)),
          estimatedErrorDb: Number.isFinite(quality.estimatedErrorDb)
            ? Math.max(0, Math.min(30, quality.estimatedErrorDb))
            : Math.hypot(Math.max(0, quality.fitRmseDb), Math.max(0, quality.noiseSigmaDb)),
          outlierCount: Number.isInteger(quality.outlierCount) ? Math.max(0, Math.min(100000, quality.outlierCount)) : 0,
          minFrequencyHz: Number.isFinite(quality.minFrequencyHz) ? Math.max(20, Math.min(20000, quality.minFrequencyHz)) : null,
          maxFrequencyHz: Number.isFinite(quality.maxFrequencyHz) ? Math.max(20, Math.min(20000, quality.maxFrequencyHz)) : null,
          coverageOctaves: Number.isFinite(quality.coverageOctaves) ? Math.max(0, Math.min(12, quality.coverageOctaves)) : 0,
          sampleRateHz: Number.isFinite(quality.sampleRateHz) ? Math.max(8000, Math.min(384000, quality.sampleRateHz)) : 48000,
          sampleRateAssumed: quality.sampleRateAssumed !== false,
          qualityLabel: ['good', 'fair', 'limited'].includes(quality.qualityLabel) ? quality.qualityLabel : 'limited'
        }) : null;
    return Object.freeze({
      format: FORMAT, version: 1, name, preampDb: Math.round(preampDb * 10) / 10,
      filters, source, ...(measurementPointCount ? { measurementPointCount } : {}),
      ...(targetCurve ? { targetCurve } : {}), ...(measurementQuality ? { measurementQuality } : {})
    });
  }


  // Magnitude response of the Web Audio/RBJ peaking biquad used by the calibration bank.
  // 48 kHz is the nominal design rate; the response estimate is a model-fit metric, not
  // a claim about the microphone's absolute SPL accuracy or the transducer's uncertainty.
  function peakingBiquadMagnitudeDb(filter, frequency, sampleRate = 48000) {
    const f0 = Math.max(1, Math.min(sampleRate * 0.499, filter.frequency));
    const f = Math.max(1, Math.min(sampleRate * 0.499, frequency));
    const q = Math.max(0.05, filter.q);
    const A = Math.pow(10, filter.gain / 40);
    const omega0 = 2 * Math.PI * f0 / sampleRate;
    const omega = 2 * Math.PI * f / sampleRate;
    const alpha = Math.sin(omega0) / (2 * q);
    const cos0 = Math.cos(omega0);
    const b0 = 1 + alpha * A;
    const b1 = -2 * cos0;
    const b2 = 1 - alpha * A;
    const a0 = 1 + alpha / A;
    const a1 = -2 * cos0;
    const a2 = 1 - alpha / A;
    const cos1 = Math.cos(omega);
    const sin1 = Math.sin(omega);
    const cos2 = Math.cos(2 * omega);
    const sin2 = Math.sin(2 * omega);
    const numeratorReal = (b0 + b1 * cos1 + b2 * cos2) / a0;
    const numeratorImag = (-b1 * sin1 - b2 * sin2) / a0;
    const denominatorReal = 1 + (a1 / a0) * cos1 + (a2 / a0) * cos2;
    const denominatorImag = -(a1 / a0) * sin1 - (a2 / a0) * sin2;
    const numerator = Math.hypot(numeratorReal, numeratorImag);
    const denominator = Math.hypot(denominatorReal, denominatorImag);
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 1e-12) return 0;
    return 20 * Math.log10(Math.max(1e-12, numerator / denominator));
  }

  function parseMeasurementCsv(source, options = {}) {
    const requestedSampleRate = Number(options.sampleRate);
    const hasMeasuredSampleRate = Number.isFinite(requestedSampleRate) && requestedSampleRate >= 8000 && requestedSampleRate <= 384000;
    const sampleRate = hasMeasuredSampleRate ? requestedSampleRate : 48000;
    const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length < 8) throw new Error('CSV needs at least 8 measurement rows.');
    const candidates = [',', ';', '\t'];
    const delimiter = candidates.map((candidate) => ({
      candidate,
      score: lines.slice(0, 8).reduce((sum, line) => sum + Math.max(0, line.split(candidate).length - 1), 0)
    })).sort((a, b) => b.score - a.score)[0];
    if (!delimiter || delimiter.score < 7) throw new Error('CSV delimiter not recognized. Use comma, semicolon, or tab.');
    const rows = lines.map((line) => line.split(delimiter.candidate).map((cell) => cell.trim().replace(/^"|"$/g, '')));
    const header = rows[0].map((cell) => cell.toLowerCase());
    const frequencyColumn = header.findIndex((cell) => /freq|frequency|hz/.test(cell));
    const levelColumn = header.findIndex((cell) => /spl|level|magnitude|response|db/.test(cell));
    const hasHeader = frequencyColumn >= 0 && levelColumn >= 0 && frequencyColumn !== levelColumn;
    const fIndex = hasHeader ? frequencyColumn : 0;
    const lIndex = hasHeader ? levelColumn : 1;
    const points = [];
    for (const row of rows.slice(hasHeader ? 1 : 0)) {
      if (row.length <= Math.max(fIndex, lIndex)) continue;
      const frequency = Number(row[fIndex].replace(',', '.'));
      const level = Number(row[lIndex].replace(',', '.'));
      if (Number.isFinite(frequency) && frequency >= 20 && frequency <= 20000 && Number.isFinite(level) && level >= -100 && level <= 150) {
        points.push({ frequency, level });
      }
    }
    const unique = Array.from(new Map(points.map((point) => [Math.round(point.frequency * 10), point])).values()).sort((a, b) => a.frequency - b.frequency);
    if (unique.length < 8) throw new Error('CSV must contain at least 8 valid frequency / dB SPL points in columns 1 and 2.');
    const mids = unique.filter((point) => point.frequency >= 500 && point.frequency <= 2000).map((point) => point.level).sort((a, b) => a - b);
    const baselineSet = mids.length >= 3 ? mids : unique.map((point) => point.level).sort((a, b) => a - b);
    const baseline = baselineSet[Math.floor(baselineSet.length / 2)];
    const logPoints = unique.map((point) => ({ x: Math.log2(point.frequency), y: point.level }));
    const smoothAt = (frequency) => {
      const x = Math.log2(frequency);
      let sum = 0;
      let weightSum = 0;
      for (const point of logPoints) {
        const z = (point.x - x) / 0.085; // ~1/6 octave smoothing to reduce measurement noise.
        if (Math.abs(z) > 3) continue;
        const weight = Math.exp(-0.5 * z * z);
        sum += point.y * weight;
        weightSum += weight;
      }
      if (weightSum) return sum / weightSum;
      return logPoints.reduce((best, point) => Math.abs(point.x - x) < Math.abs(best.x - x) ? point : best).y;
    };
    const targetCurve = Object.prototype.hasOwnProperty.call(TARGET_CURVES, options.targetCurve) ? options.targetCurve : 'flat';
    const targetAt = (frequency) => interpolateTarget(targetCurve, frequency);
    const desiredAt = (frequency) => baseline + targetAt(frequency);
    const centers = [31.5, 50, 80, 125, 200, 315, 500, 800, 1250, 2000, 3150, 5000, 8000, 12500];
    const filters = centers.map((frequency) => ({
      type: 'peaking', frequency,
      gain: Math.round(Math.max(-6, Math.min(6, desiredAt(frequency) - smoothAt(frequency))) * 10) / 10,
      q: frequency < 100 ? 0.9 : 1.05
    })).filter((filter) => Math.abs(filter.gain) >= 0.2);
    if (!filters.length) throw new Error('The measured curve is already nearly flat; no correction filters were created.');
    const maxPositiveCorrection = Math.max(0, ...filters.map((filter) => filter.gain));
    const preampDb = -Math.min(8, maxPositiveCorrection + 0.5);
    const residuals = unique.map((point) => point.level - smoothAt(point.frequency));
    const residualMedian = median(residuals);
    const absoluteDeviations = residuals.map((value) => Math.abs(value - residualMedian));
    const noiseSigmaDb = 1.4826 * median(absoluteDeviations);
    const outlierCount = absoluteDeviations.filter((value) => value > Math.max(2.5, noiseSigmaDb * 3)).length;
    const fitErrors = unique.map((point) => {
      const correction = filters.reduce((sum, filter) => sum + peakingBiquadMagnitudeDb(filter, point.frequency, sampleRate), 0);
      return (smoothAt(point.frequency) + correction) - desiredAt(point.frequency);
    });
    const fitRmseDb = Math.sqrt(fitErrors.reduce((sum, error) => sum + error * error, 0) / Math.max(1, fitErrors.length));
    const estimatedErrorDb = Math.hypot(fitRmseDb, noiseSigmaDb);
    const minFrequencyHz = unique[0].frequency;
    const maxFrequencyHz = unique[unique.length - 1].frequency;
    const coverageOctaves = Math.log2(maxFrequencyHz / minFrequencyHz);
    const qualityLabel = (unique.length >= 30 && coverageOctaves >= 8 && noiseSigmaDb <= 1.5 && fitRmseDb <= 2 && estimatedErrorDb <= 2.5) ? 'good'
      : (unique.length >= 16 && coverageOctaves >= 5 && noiseSigmaDb <= 3 && fitRmseDb <= 4 && estimatedErrorDb <= 5) ? 'fair' : 'limited';
    const measurementQuality = {
      fitRmseDb, noiseSigmaDb, estimatedErrorDb, outlierCount, minFrequencyHz, maxFrequencyHz,
      coverageOctaves, sampleRateHz: sampleRate, sampleRateAssumed: !hasMeasuredSampleRate, qualityLabel
    };
    const fileName = typeof options.name === 'string' ? options.name.replace(/\.[^.]+$/, '').trim().slice(0, 80) : '';
    return normalizeProfile({
      name: fileName || 'Measured response (CSV)', preampDb, filters,
      source: 'measurement-csv', measurementPointCount: unique.length, targetCurve, measurementQuality
    });
  }

  function parse(text, options = {}) {
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_BYTES) {
      throw new Error('Calibration file is empty or too large (maximum 128 KB).');
    }
    const source = text.replace(/^\uFEFF/, '').trim();
    if (source.startsWith('{')) {
      let parsed;
      try { parsed = JSON.parse(source); } catch (_) { throw new Error('Calibration JSON is invalid.'); }
      const profile = normalizeProfile(parsed);
      if (!profile) throw new Error('JSON profile must contain 1–20 valid filters (20–20000 Hz, −12…+12 dB, Q 0.3…8).');
      return Object.freeze({ ...profile, source: parsed.source === 'measurement-csv' ? 'measurement-csv' : 'vcp-json' });
    }
    const firstLines = source.split(/\r?\n/).slice(0, 8);
    const looksLikeCsv = firstLines.some((line) => /^\s*\d+(?:\.\d+)?\s*[,;\t]/.test(line)) ||
      firstLines.some((line) => /freq|frequency/i.test(line) && /spl|level|db/i.test(line) && /[,;\t]/.test(line));
    if (looksLikeCsv) return parseMeasurementCsv(source, options);

    const filters = [];
    let preampDb = 0;
    let modelName = '';
    let totalEnabledFilters = 0;
    let limitedBoosts = 0;
    let skippedNarrowBoosts = 0;
    const lines = source.split(/\r?\n/);
    const activeFilterLine = /^Filter\s*\d+\s*:\s*ON\b/i;
    const filterPattern = /^Filter\s*\d+\s*:\s*(ON|OFF)\s+(PK|LSC?|HSC?)\s+Fc\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*Hz\s+Gain\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*dB\s+Q\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*$/i;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const titleMatch = trimmed.match(/^#?\s*(?:Generated\s+for|Model|Name)\s*:\s*(.+)$/i);
      if (titleMatch) { modelName = titleMatch[1].trim().slice(0, 80); continue; }
      if (trimmed.startsWith('#') || trimmed.startsWith('//')) continue;
      const preampMatch = trimmed.match(/^Preamp\s*:\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*dB\s*$/i);
      if (preampMatch) { preampDb = Number(preampMatch[1]); continue; }

      // Count every enabled AutoEQ filter declaration, including malformed or
      // unsupported ON lines, so partial imports are reported instead of hidden.
      if (activeFilterLine.test(trimmed)) totalEnabledFilters += 1;
      const filterMatch = trimmed.match(filterPattern);
      if (!filterMatch || filterMatch[1].toUpperCase() !== 'ON') {
        continue;
      }

      const candidate = normalizeFilter({
        type: filterMatch[2].toLowerCase(),
        frequency: Number(filterMatch[3]),
        gain: Number(filterMatch[4]),
        q: Number(filterMatch[5])
      });
      if (!candidate || filters.length >= MAX_FILTERS) {
        continue;
      }
      // Conservative AutoEQ import: do not turn narrow positive notches into
      // resonant boosts, and cap imported positive corrections at +3 dB.
      if (candidate.gain > 0 && candidate.q > 3) {
        skippedNarrowBoosts += 1;
        continue;
      }
      if (candidate.gain > 3) {
        candidate.gain = 3;
        limitedBoosts += 1;
      }
      filters.push(candidate);
    }
    if (!filters.length) {
      throw new Error(`No valid active AutoEQ filters found (0 imported from ${totalEnabledFilters} active lines). Expected PK, LS/LSC or HS/HSC filter lines.`);
    }
    const profile = normalizeProfile({ name: modelName || 'AutoEQ calibration', preampDb, filters, source: 'autoeq' });
    if (!profile) throw new Error('AutoEQ profile contains invalid values or an out-of-range Preamp.');
    const skipped = totalEnabledFilters - filters.length;
    return Object.freeze({
      ...profile,
      importStats: Object.freeze({
        imported: filters.length, total: totalEnabledFilters, skipped,
        limitedBoosts, skippedNarrowBoosts
      })
    });
  }

  function isValidProfile(value) { return Boolean(normalizeProfile(value)); }
  function toExport(profile) {
    const normalized = normalizeProfile(profile);
    if (!normalized) throw new Error('No valid calibration profile to export.');
    return JSON.stringify(normalized, null, 2);
  }
  root.VCPDeviceCalibration = Object.freeze({ FORMAT, MAX_FILTERS, TARGET_CURVES, normalizeFilter, normalizeProfile, isValidProfile, parse, parseMeasurementCsv, toExport });
})(globalThis);
