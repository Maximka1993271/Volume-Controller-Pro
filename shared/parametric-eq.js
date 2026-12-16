/* Shared, validated defaults and genre-aware AUTO curves for the 10/20-band parametric equalizer. */
var VCPParametricEq = (() => {
  // Log-spaced centres cover the audible range while keeping useful low-frequency resolution.
  const FREQUENCIES = Object.freeze([
    31.5, 45, 63, 90, 125, 180, 250, 355, 500, 710,
    1000, 1400, 2000, 2800, 4000, 5600, 8000, 11000, 14000, 16000
  ]);
  const MIN_FREQUENCY = 20;
  const MAX_FREQUENCY = 18000;
  const MIN_GAIN = -12;
  const MAX_GAIN = 12;
  const MIN_Q = 0.3;
  const MAX_Q = 8;
  const AUTO_ANCHOR_FREQUENCIES = Object.freeze([60, 250, 1000, 4000, 12000]);

  // Subtle, broad tonal accents. The adaptive five-band curve remains the primary
  // track-specific input; these shapes only add a small genre character detail.
  const FAMILY_AUTO_ACCENTS = Object.freeze({
    hiphop:     [0.45,0.55,0.55,0.40,0.20,0.05,-0.10,-0.10,-0.05,0,0,0.05,0.12,0.18,0.25,0.25,0.20,0.12,0.05,0],
    bassHeavy:  [0.65,0.65,0.50,0.32,0.12,-0.10,-0.22,-0.28,-0.25,-0.12,0,0.08,0.15,0.20,0.25,0.20,0.15,0.08,0,0],
    pop:        [0.12,0.18,0.22,0.18,0.08,0,0,0.08,0.16,0.18,0.12,0.12,0.18,0.22,0.28,0.24,0.20,0.14,0.05,0],
    rock:       [0.18,0.15,0.18,0.25,0.22,0.08,-0.08,-0.10,0,0.08,0.12,0.20,0.28,0.32,0.26,0.20,0.14,0.08,0,0],
    electronic: [0.38,0.42,0.34,0.22,0.10,0,-0.10,-0.14,-0.14,-0.05,0,0.08,0.15,0.22,0.28,0.28,0.22,0.16,0.06,0],
    atmosphere: [0.04,0.06,0.06,0.10,0.10,0.06,0,0,0.04,0.06,0.06,0.10,0.12,0.12,0.16,0.16,0.14,0.10,0.04,0],
    jazz:       [0,0.04,0.08,0.10,0.10,0.06,0,0,0.08,0.12,0.12,0.10,0.10,0.10,0.12,0.10,0.08,0.06,0,0],
    vocal:      [0,0,0.04,0.04,0.06,0.06,0.06,0.10,0.16,0.20,0.24,0.24,0.20,0.16,0.12,0.08,0.06,0.02,0,0],
    acoustic:   [0.04,0.04,0.06,0.10,0.10,0.10,0.06,0.06,0.10,0.12,0.14,0.12,0.10,0.10,0.10,0.08,0.06,0.02,0,0],
    classical:  [0,0.02,0.04,0.04,0.06,0.06,0.04,0,0,0.02,0.04,0.04,0.04,0.04,0.04,0.04,0.02,0,0,0],
    world:      [0.08,0.08,0.08,0.08,0.08,0.04,0,0,0,0.04,0.08,0.08,0.08,0.08,0.08,0.08,0.04,0,0,0],
    neutral:    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]
  });

  function createDefaultBands() {
    return FREQUENCIES.map((frequency) => ({ frequency, gain: 0, q: 1.0 }));
  }

  function isValidBand(band) {
    return Boolean(band && typeof band === 'object' && !Array.isArray(band) &&
      Number.isFinite(band.frequency) && band.frequency >= MIN_FREQUENCY && band.frequency <= MAX_FREQUENCY &&
      Number.isFinite(band.gain) && band.gain >= MIN_GAIN && band.gain <= MAX_GAIN &&
      Number.isFinite(band.q) && band.q >= MIN_Q && band.q <= MAX_Q);
  }

  // The runtime keeps one canonical 20-slot bank. In 10-band mode the UI edits
  // every second slot; accept a compact 10-item transport payload and expand it
  // to those active slots before it reaches the audio graph.
  function isValidBands(bands) {
    return Array.isArray(bands) && bands.length === 20 && bands.every(isValidBand);
  }

  function isValidBandsForMode(bands, mode) {
    return isValidBands(bands) || (mode === '10' && Array.isArray(bands) && bands.length === 10 && bands.every(isValidBand));
  }

  function normalizeBand(band) {
    return {
      frequency: Math.round(band.frequency * 10) / 10,
      gain: Math.round(band.gain * 2) / 2,
      q: Math.round(band.q * 10) / 10
    };
  }

  function normalizeBands(bands, mode = '20') {
    if (isValidBands(bands)) {
      const normalized = bands.map(normalizeBand);
      if (mode === '10') {
        const defaults = createDefaultBands();
        const previousTop = normalized[18];
        const newTop = normalized[19];
        const isDefault = (band, base) => Math.abs(band.frequency - base.frequency) < 0.1 && Math.abs(band.gain - base.gain) < 0.001 && Math.abs(band.q - base.q) < 0.001;
        if (!isDefault(previousTop, defaults[18]) && isDefault(newTop, defaults[19])) {
          normalized[19] = { ...previousTop, frequency: defaults[19].frequency };
          normalized[18] = { ...defaults[18] };
        }
      }
      return normalized;
    }
    if (mode === '10' && Array.isArray(bands) && bands.length === 10 && bands.every(isValidBand)) {
      const expanded = createDefaultBands();
      activeIndices('10').forEach((targetIndex, compactIndex) => {
        expanded[targetIndex] = { ...normalizeBand(bands[compactIndex]), frequency: FREQUENCIES[targetIndex] };
      });
      return expanded;
    }
    return createDefaultBands();
  }

  function activeIndices(mode) {
    return mode === '10'
      ? [0, 2, 4, 6, 8, 10, 12, 14, 16, 19]
      : Array.from({ length: 20 }, (_, index) => index);
  }

  function isValidMode(mode) {
    return mode === '10' || mode === '20';
  }

  function buildAutoBands(genreId, graphicEqBands, family = 'neutral') {
    const anchors = Array.isArray(graphicEqBands) && graphicEqBands.length === 5 &&
      graphicEqBands.every(Number.isFinite)
      ? graphicEqBands.map((value) => Math.max(-3, Math.min(3, value)))
      : [0, 0, 0, 0, 0];
    const accents = FAMILY_AUTO_ACCENTS[family] || FAMILY_AUTO_ACCENTS.neutral;
    const logAnchors = AUTO_ANCHOR_FREQUENCIES.map((frequency) => Math.log(frequency));
    const interpolate = (frequency) => {
      const target = Math.log(frequency);
      if (target <= logAnchors[0]) return anchors[0];
      if (target >= logAnchors[logAnchors.length - 1]) return anchors[anchors.length - 1];
      for (let index = 0; index < logAnchors.length - 1; index += 1) {
        if (target <= logAnchors[index + 1]) {
          const ratio = (target - logAnchors[index]) / (logAnchors[index + 1] - logAnchors[index]);
          return anchors[index] + (anchors[index + 1] - anchors[index]) * ratio;
        }
      }
      return 0;
    };
    return FREQUENCIES.map((frequency, index) => {
      // The 5-band EQ remains active separately. Blend only a fraction of that
      // adaptive curve into PEQ to avoid exaggerated double-boosting.
      const inheritedShape = interpolate(frequency) * 0.38;
      const fineGenreShape = accents[index] || 0;
      const gain = Math.max(-2.0, Math.min(2.0, inheritedShape + fineGenreShape));
      const q = frequency < 180 ? 0.85 : (frequency < 5000 ? 1.0 : 0.9);
      return {
        frequency,
        gain: Math.round(gain * 10) / 10,
        q
      };
    });
  }

  return Object.freeze({
    FREQUENCIES, MIN_FREQUENCY, MAX_FREQUENCY, MIN_GAIN, MAX_GAIN, MIN_Q, MAX_Q,
    createDefaultBands, isValidBands, isValidBandsForMode, normalizeBands, activeIndices, isValidMode, buildAutoBands
  });
})();
