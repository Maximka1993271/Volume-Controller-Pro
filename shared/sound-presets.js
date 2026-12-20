/* Full-chain sound presets. Built-in presets sit beside the legacy audio profiles and do not replace them. */
var VCPSoundPresets = (() => {
  const FORMAT = 'volume-controller-pro-sound-presets';
  const SCHEMA_VERSION = 1;
  const MAX_IMPORTED_PRESETS = 32;
  const FREQUENCIES = Object.freeze([
    31.5, 45, 63, 90, 125, 180, 250, 355, 500, 710,
    1000, 1400, 2000, 2800, 4000, 5600, 8000, 11000, 14000, 16000
  ]);

  function makeBands(gains = []) {
    return FREQUENCIES.map((frequency, index) => ({
      frequency,
      gain: Math.max(-12, Math.min(12, Number(gains[index]) || 0)),
      q: frequency < 180 ? 0.85 : (frequency < 5000 ? 1 : 0.9)
    }));
  }


  function createDefaultParametricBands() {
    return FREQUENCIES.map((frequency) => ({ frequency, gain: 0, q: 1 }));
  }

  function normalizeParametricBands(rawBands, mode) {
    const bands = Array.isArray(rawBands) && rawBands.length > 0 ? rawBands : createDefaultParametricBands();
    const parametricApi = typeof VCPParametricEq !== 'undefined' ? VCPParametricEq : null;
    if (parametricApi && typeof parametricApi.isValidBandsForMode === 'function' && typeof parametricApi.normalizeBands === 'function') {
      if (!parametricApi.isValidBandsForMode(bands, mode)) return null;
      return parametricApi.normalizeBands(bands, mode);
    }

    const isBand = (band) => Boolean(band && typeof band === 'object' && !Array.isArray(band) &&
      Number.isFinite(Number(band.frequency)) && Number(band.frequency) >= 20 && Number(band.frequency) <= 18000 &&
      Number.isFinite(Number(band.gain)) && Number(band.gain) >= -12 && Number(band.gain) <= 12 &&
      Number.isFinite(Number(band.q)) && Number(band.q) >= 0.3 && Number(band.q) <= 8);
    const normalizeBand = (band, fallbackFrequency) => ({
      frequency: Math.round(Number(band.frequency) * 10) / 10 || fallbackFrequency,
      gain: Math.round(Number(band.gain) * 2) / 2,
      q: Math.round(Number(band.q) * 10) / 10
    });
    if (bands.length === 20 && bands.every(isBand)) return bands.map((band, index) => normalizeBand(band, FREQUENCIES[index]));
    if (mode === '10' && bands.length === 10 && bands.every(isBand)) {
      const expanded = createDefaultParametricBands();
      const active = [0, 2, 4, 6, 8, 10, 12, 14, 16, 19];
      active.forEach((targetIndex, sourceIndex) => {
        expanded[targetIndex] = { ...normalizeBand(bands[sourceIndex], FREQUENCIES[targetIndex]), frequency: FREQUENCIES[targetIndex] };
      });
      return expanded;
    }
    return null;
  }

  const common = Object.freeze({
    volume: 1,
    muted: false,
    bassBoostEnabled: true,
    bassBoostDb: 2,
    voiceBoostEnabled: true,
    voiceBoostDb: 1,
    graphicEqEnabled: true,
    graphicEqAuto: false,
    graphicEqBands: [0, 0, 0, 0, 0],
    parametricEqEnabled: true,
    parametricEqAuto: false,
    parametricEqMode: '20',
    parametricEqPreampDb: -0.5,
    compressorEnabled: true,
    compressorStrength: 40,
    compressorMode: 'auto',
    peakLimiterEnabled: true,
    peakLimiterMode: 'auto',
    protectionMode: 'balanced',
    spatialEffectsMode: 'auto',
    spatialEffectsModeCustomized: false,
    nightModeEnabled: false,
    stereoWidth: 100,
    crossfeedEnabled: false,
    crossfeedAmount: 30,
    bassEnhancerEnabled: false,
    bassEnhancerAmount: 25,
    spatialEnabled: false,
    spatialAmount: 20
  });

  function preset(id, labelKey, descriptionKey, icon, overrides, eqGains = []) {
    return Object.freeze({
      id,
      labelKey,
      descriptionKey,
      icon,
      settings: Object.freeze({ ...common, ...overrides, graphicEqBands: [...(overrides.graphicEqBands || common.graphicEqBands)], parametricEqBands: makeBands(eqGains) })
    });
  }

  const BUILT_INS = Object.freeze([
    preset('night', 'soundPresetNight', 'soundPresetNightDescription', '🌙', {
      volume: 0.78, bassBoostDb: 1, voiceBoostDb: 3, graphicEqBands: [-2, -1, 0, 1, 1],
      compressorStrength: 62, protectionMode: 'balanced', nightModeEnabled: true, stereoWidth: 95,
      crossfeedEnabled: true, crossfeedAmount: 18
    }, [-0.5, -0.4, -0.2, 0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.8, 0.7, 0.5, 0.3, 0.2, 0.1, 0, 0]),
    preset('cinema', 'soundPresetCinema', 'soundPresetCinemaDescription', '🎬', {
      volume: 1, bassBoostDb: 3, voiceBoostDb: 2, graphicEqBands: [2, 1, 0, 1, 2],
      compressorStrength: 48, protectionMode: 'strong', stereoWidth: 115, bassEnhancerEnabled: true,
      bassEnhancerAmount: 24, spatialEnabled: true, spatialAmount: 32
    }, [0.6, 0.7, 0.8, 0.7, 0.5, 0.2, 0, 0, 0, 0, 0, 0.1, 0.2, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1]),
    preset('podcast', 'soundPresetPodcast', 'soundPresetPodcastDescription', '🎙️', {
      volume: 1, bassBoostDb: 1, voiceBoostDb: 4, graphicEqBands: [-2, -1, 1, 2, 1],
      compressorStrength: 58, protectionMode: 'balanced', stereoWidth: 100
    }, [-0.8, -0.7, -0.6, -0.4, -0.2, 0, 0.1, 0.2, 0.4, 0.5, 0.7, 0.9, 1, 1, 0.8, 0.5, 0.2, 0, -0.1, -0.2]),
    preset('games', 'soundPresetGames', 'soundPresetGamesDescription', '🎮', {
      volume: 1, bassBoostDb: 2, voiceBoostDb: 2, graphicEqBands: [1, 0, 1, 2, 1],
      compressorStrength: 40, protectionMode: 'strong', stereoWidth: 112, crossfeedEnabled: true,
      crossfeedAmount: 24, spatialEnabled: true, spatialAmount: 22
    }, [0.3, 0.4, 0.5, 0.3, 0.1, -0.1, -0.2, 0, 0.2, 0.3, 0.4, 0.5, 0.7, 0.8, 0.7, 0.5, 0.4, 0.3, 0.2, 0.1]),
    preset('sports', 'soundPresetSports', 'soundPresetSportsDescription', '🏟️', {
      volume: 1.08, bassBoostDb: 2, voiceBoostDb: 3, graphicEqBands: [1, 0, 1, 2, 2],
      compressorStrength: 55, protectionMode: 'balanced', stereoWidth: 108, spatialEnabled: true, spatialAmount: 14
    }, [0.2, 0.3, 0.4, 0.3, 0.1, 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.8, 0.7, 0.6, 0.5, 0.3, 0.2]),
    preset('headphones', 'soundPresetHeadphones', 'soundPresetHeadphonesDescription', '🎧', {
      volume: 1, bassBoostDb: 2, voiceBoostDb: 1, graphicEqBands: [1, 0, 0, 1, 1],
      compressorStrength: 35, protectionMode: 'transparent', stereoWidth: 102, crossfeedEnabled: true, crossfeedAmount: 22
    }, [0.4, 0.5, 0.4, 0.2, 0, 0, 0, 0, 0.1, 0.2, 0.2, 0.2, 0.3, 0.3, 0.3, 0.2, 0.1, 0, 0, 0]),
    preset('speakers', 'soundPresetSpeakers', 'soundPresetSpeakersDescription', '🔊', {
      volume: 1, bassBoostDb: 2, voiceBoostDb: 1, graphicEqBands: [1, 0, 0, 1, 1],
      compressorStrength: 35, protectionMode: 'balanced', stereoWidth: 110, spatialEnabled: true, spatialAmount: 12
    }, [0.2, 0.3, 0.5, 0.4, 0.2, 0, 0, 0, 0.1, 0.1, 0.1, 0.1, 0.2, 0.2, 0.2, 0.2, 0.1, 0, 0, 0]),
    preset('loud', 'soundPresetLoud', 'soundPresetLoudDescription', '🔊', {
      volume: 1.15, bassBoostDb: 2, voiceBoostDb: 2, graphicEqBands: [1, 1, 0, 1, 1],
      compressorStrength: 72, protectionMode: 'strong', nightModeEnabled: true, stereoWidth: 100
    }, [0.3, 0.4, 0.4, 0.2, 0, 0, 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1, 0, 0, 0])
  ]);

  const REQUIRED_SETTINGS = Object.freeze([
    'volume', 'muted', 'bassBoostEnabled', 'bassBoostDb', 'voiceBoostEnabled', 'voiceBoostDb',
    'graphicEqEnabled', 'graphicEqAuto', 'graphicEqBands', 'parametricEqEnabled', 'parametricEqAuto',
    'parametricEqMode', 'parametricEqPreampDb', 'compressorEnabled',
    'compressorStrength', 'compressorMode', 'peakLimiterEnabled', 'peakLimiterMode', 'protectionMode',
    'spatialEffectsMode', 'spatialEffectsModeCustomized', 'nightModeEnabled', 'stereoWidth',
    'crossfeedEnabled', 'crossfeedAmount', 'bassEnhancerEnabled', 'bassEnhancerAmount',
    'spatialEnabled', 'spatialAmount'
  ]);

  function sanitizeText(value, maxLength) {
    return typeof value === 'string'
      ? value.trim().replace(/[<>\u0000-\u001f]/g, '').slice(0, maxLength)
      : '';
  }

  function normalizeSettings(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const numberOr = (key, fallback, min, max, integer = true, decimals = 1) => {
      const value = Number(raw[key]);
      if (!Number.isFinite(value)) return fallback;
      const bounded = Math.max(min, Math.min(max, value));
      if (integer) return Math.round(bounded);
      const scale = 10 ** decimals;
      return Math.round(bounded * scale) / scale;
    };
    const booleanOr = (key, fallback) => typeof raw[key] === 'boolean' ? raw[key] : fallback;
    const graphicBands = Array.isArray(raw.graphicEqBands) && raw.graphicEqBands.length === 5
      ? raw.graphicEqBands.map((value) => Math.max(-12, Math.min(12, Math.round(Number(value) || 0))))
      : [0, 0, 0, 0, 0];
    const mode = raw.parametricEqMode === '10' ? '10' : '20';
    const hasRequired = REQUIRED_SETTINGS.every((key) => Object.prototype.hasOwnProperty.call(raw, key));
    if (!hasRequired || !Array.isArray(raw.graphicEqBands) || raw.graphicEqBands.length !== 5) return null;
    const parametricEqBands = normalizeParametricBands(raw.parametricEqBands, mode);
    if (!parametricEqBands) return null;
    return {
      volume: numberOr('volume', 1, 0, 6, false, 2),
      muted: booleanOr('muted', false),
      bassBoostEnabled: booleanOr('bassBoostEnabled', true),
      bassBoostDb: numberOr('bassBoostDb', 3, 0, 12),
      voiceBoostEnabled: booleanOr('voiceBoostEnabled', true),
      voiceBoostDb: numberOr('voiceBoostDb', 1, 0, 8),
      graphicEqEnabled: booleanOr('graphicEqEnabled', true),
      graphicEqAuto: booleanOr('graphicEqAuto', false),
      graphicEqBands: graphicBands,
      parametricEqEnabled: booleanOr('parametricEqEnabled', true),
      parametricEqAuto: booleanOr('parametricEqAuto', false),
      parametricEqMode: mode,
      parametricEqBands,
      parametricEqPreampDb: numberOr('parametricEqPreampDb', 0, -12, 6, false),
      compressorEnabled: booleanOr('compressorEnabled', true),
      compressorStrength: numberOr('compressorStrength', 35, 0, 100),
      compressorMode: raw.compressorMode === 'manual' ? 'manual' : 'auto',
      peakLimiterEnabled: booleanOr('peakLimiterEnabled', true),
      peakLimiterMode: raw.peakLimiterMode === 'manual' ? 'manual' : 'auto',
      protectionMode: ['transparent', 'balanced', 'strong'].includes(raw.protectionMode) ? raw.protectionMode : 'balanced',
      spatialEffectsMode: raw.spatialEffectsModeCustomized === true && raw.spatialEffectsMode === 'manual' ? 'manual' : 'auto',
      spatialEffectsModeCustomized: raw.spatialEffectsModeCustomized === true,
      nightModeEnabled: booleanOr('nightModeEnabled', false),
      stereoWidth: numberOr('stereoWidth', 100, 0, 150),
      crossfeedEnabled: booleanOr('crossfeedEnabled', false),
      crossfeedAmount: numberOr('crossfeedAmount', 30, 0, 100),
      bassEnhancerEnabled: booleanOr('bassEnhancerEnabled', false),
      bassEnhancerAmount: numberOr('bassEnhancerAmount', 25, 0, 100),
      spatialEnabled: booleanOr('spatialEnabled', false),
      spatialAmount: numberOr('spatialAmount', 20, 0, 100),
      autoGenreBassManualOverride: raw.autoGenreBassManualOverride === true,
      autoGenreVoiceManualOverride: raw.autoGenreVoiceManualOverride === true
    };
  }

  function normalizeCustomPresets(raw) {
    if (!Array.isArray(raw)) return [];
    const seenIds = new Set();
    const seenNames = new Set();
    return raw.slice(0, MAX_IMPORTED_PRESETS).map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item) ||
          typeof item.id !== 'string' || !/^user-sound-[a-z0-9-]{8,80}$/i.test(item.id)) return null;
      const name = sanitizeText(item.name, 40);
      const description = sanitizeText(item.description, 140);
      const id = item.id.toLowerCase();
      const normalizedName = name.toLocaleLowerCase();
      const settings = normalizeSettings(item.settings);
      if (!name || !settings || seenIds.has(id) || seenNames.has(normalizedName)) return null;
      seenIds.add(id);
      seenNames.add(normalizedName);
      return { id, name, description, icon: sanitizeText(item.icon, 4) || '🎚️', settings };
    }).filter(Boolean);
  }

  function parseImportPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
        payload.format !== FORMAT || payload.schemaVersion !== SCHEMA_VERSION ||
        !Array.isArray(payload.presets) || payload.presets.length < 1 || payload.presets.length > MAX_IMPORTED_PRESETS + BUILT_INS.length) {
      throw new Error('invalid-format');
    }
    const imported = [];
    const seen = new Set();
    for (const item of payload.presets) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('invalid-preset');
      const name = sanitizeText(item.name, 40);
      const description = sanitizeText(item.description, 140);
      const settings = normalizeSettings(item.settings);
      if (!name || !settings) throw new Error('invalid-preset');
      const sourceId = typeof item.id === 'string' ? item.id.slice(0, 90) : '';
      const key = `${sourceId}:${name.toLocaleLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      imported.push({ sourceId, name, description, icon: sanitizeText(item.icon, 4) || '🎚️', settings });
    }
    return imported;
  }

  function createExportPayload(presets) {
    if (!Array.isArray(presets)) throw new TypeError('presets must be an array');
    return {
      format: FORMAT,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      presets: presets.map((item) => ({
        id: String(item.id || ''),
        name: sanitizeText(item.name, 40),
        description: sanitizeText(item.description, 140),
        icon: sanitizeText(item.icon, 4) || '🎚️',
        settings: normalizeSettings(item.settings)
      }))
    };
  }

  return Object.freeze({
    FORMAT,
    SCHEMA_VERSION,
    MAX_IMPORTED_PRESETS,
    BUILT_INS,
    normalizeSettings,
    normalizeCustomPresets,
    parseImportPayload,
    createExportPayload
  });
})();
