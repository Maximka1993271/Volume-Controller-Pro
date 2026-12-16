/* Per-track audio profiles: explicit apply, stable trackId identity, and bounded storage. */
var VCPTrackProfiles = (() => {
  const STORE_VERSION = 1;
  const MAX_TRACKS = 100;
  const MAX_TRACK_ID_LENGTH = 280;
  const MAX_TITLE_LENGTH = 500;
  const PLATFORMS = new Set(['youtube', 'spotify', 'soundcloud', 'tiktok', 'twitch', 'kick']);
  const PARAMETRIC_EQ_FREQUENCIES = Object.freeze([
    31.5, 45, 63, 90, 125, 180, 250, 355, 500, 710,
    1000, 1400, 2000, 2800, 4000, 5600, 8000, 11000, 14000, 16000
  ]);
  function createDefaultParametricBands() {
    try {
      if (typeof VCPParametricEq !== 'undefined' && VCPParametricEq && typeof VCPParametricEq.createDefaultBands === 'function') {
        return VCPParametricEq.createDefaultBands();
      }
    } catch (_) {}
    return PARAMETRIC_EQ_FREQUENCIES.map((frequency) => ({ frequency, gain: 0, q: 1 }));
  }

  const DEFAULTS = Object.freeze({
    volume: 1, muted: false,
    bassBoostEnabled: true, bassBoostDb: 3, bassToneMode: 'balanced',
    voiceBoostEnabled: true, voiceBoostDb: 1, voiceToneMode: 'natural',
    voiceDeEsserEnabled: true, voiceCompressionEnabled: true, voiceDetectorEnabled: true,
    voiceDynamicsMode: 'auto', voiceDeEsserAmount: 50, voiceCompressionAmount: 40, voiceDetectorSensitivity: 100,
    deviceCalibrationTargetCurve: 'flat', activeAudioPreset: 'default', lastBoostValue: 200,
    processedOutputBoostDb: 0, processedOutputBoostMode: 'manual',
    peakLimiterEnabled: true, nightModeEnabled: false, compressorEnabled: true, compressorStrength: 35,
    graphicEqEnabled: true, graphicEqAuto: true, graphicEqBands: [0, 0, 0, 0, 0],
    parametricEqEnabled: true, parametricEqAuto: true, parametricEqMode: '20', parametricEqBands: createDefaultParametricBands(), parametricEqPreampDb: 0,
    protectionMode: 'balanced', stereoWidth: 100, crossfeedEnabled: false, crossfeedAmount: 30,
    bassEnhancerEnabled: false, bassEnhancerAmount: 25, spatialEnabled: false, spatialAmount: 20,
    deviceTuningMode: 'auto', deviceTuningProfile: 'neutral', deviceTuningStrength: 50, deviceCalibrationProfile: null,
    bassBoostMode: 'auto', voiceBoostMode: 'auto', advancedControlModes: {}
  });

  const AUDIO_KEYS = Object.freeze(Object.keys(DEFAULTS));
  const clamp = (value, min, max, fallback, integer = true) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    const bounded = Math.max(min, Math.min(max, number));
    return integer ? Math.round(bounded) : Math.round(bounded * 100) / 100;
  };
  const bool = (value, fallback) => typeof value === 'boolean' ? value : fallback;
  const safeText = (value, limit) => typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, limit) : '';
  const isPlainObject = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));

  function cloneJson(value, maxBytes = 32000) {
    try {
      const serialized = JSON.stringify(value);
      if (typeof serialized !== 'string' || serialized.length > maxBytes) return null;
      return JSON.parse(serialized);
    } catch (_) { return null; }
  }

  function normalizeAudioSettings(raw) {
    if (!isPlainObject(raw)) return null;
    const source = { ...DEFAULTS, ...raw };
    const graphicEqBands = Array.isArray(source.graphicEqBands) && source.graphicEqBands.length === 5
      ? source.graphicEqBands.map((value) => clamp(value, -12, 12, 0)) : null;
    // A missing or empty PEQ bank is a legacy/default state, not a corrupt
    // track profile. Migrate it to the canonical neutral 20-band bank.
    const rawParametricEqBands = Array.isArray(source.parametricEqBands) && source.parametricEqBands.length > 0
      ? source.parametricEqBands : createDefaultParametricBands();
    const parametricEqBands = Array.isArray(rawParametricEqBands) && rawParametricEqBands.length >= 1 && rawParametricEqBands.length <= 20
      ? rawParametricEqBands.map((band) => {
        if (!isPlainObject(band)) return null;
        const frequency = Number(band.frequency);
        const gain = Number(band.gain);
        const q = Number(band.q);
        if (![frequency, gain, q].every(Number.isFinite)) return null;
        return {
          frequency: Math.max(20, Math.min(20000, Math.round(frequency))),
          gain: Math.max(-12, Math.min(12, Math.round(gain * 2) / 2)),
          q: Math.max(0.2, Math.min(10, Math.round(q * 10) / 10))
        };
      }) : null;
    if (!graphicEqBands || !parametricEqBands || parametricEqBands.some((band) => !band)) return null;

    const clonedAdvancedControlModes = cloneJson(source.advancedControlModes, 12000);
    const advancedControlModes = isPlainObject(clonedAdvancedControlModes) &&
      typeof VCPManualAutoControls !== 'undefined' && VCPManualAutoControls &&
      typeof VCPManualAutoControls.normalize === 'function'
        ? VCPManualAutoControls.normalize(clonedAdvancedControlModes)
        : clonedAdvancedControlModes;
    const deviceCalibrationProfile = source.deviceCalibrationProfile === null
      ? null : cloneJson(source.deviceCalibrationProfile, 12000);
    if (!isPlainObject(advancedControlModes) || (source.deviceCalibrationProfile !== null && deviceCalibrationProfile === null)) return null;

    return {
      volume: clamp(source.volume, 0, 6, 1, false),
      muted: bool(source.muted, false),
      bassBoostEnabled: bool(source.bassBoostEnabled, true),
      bassBoostDb: clamp(source.bassBoostDb, 0, 12, 3),
      bassToneMode: ['balanced', 'deep', 'punch', 'warm'].includes(source.bassToneMode) ? source.bassToneMode : 'balanced',
      voiceBoostEnabled: bool(source.voiceBoostEnabled, true),
      voiceBoostDb: clamp(source.voiceBoostDb, 0, 8, 1),
      voiceToneMode: ['natural', 'dialogue', 'podcast'].includes(source.voiceToneMode) ? source.voiceToneMode : 'natural',
      voiceDeEsserEnabled: bool(source.voiceDeEsserEnabled, true),
      voiceCompressionEnabled: bool(source.voiceCompressionEnabled, true),
      voiceDetectorEnabled: bool(source.voiceDetectorEnabled, true),
      voiceDynamicsMode: ['auto', 'manual'].includes(source.voiceDynamicsMode) ? source.voiceDynamicsMode : 'auto',
      voiceDeEsserAmount: clamp(source.voiceDeEsserAmount, 0, 100, 50),
      voiceCompressionAmount: clamp(source.voiceCompressionAmount, 0, 100, 40),
      voiceDetectorSensitivity: clamp(source.voiceDetectorSensitivity, 0, 100, 100),
      deviceCalibrationTargetCurve: safeText(source.deviceCalibrationTargetCurve, 80) || 'flat',
      activeAudioPreset: safeText(source.activeAudioPreset, 40) || 'custom',
      lastBoostValue: clamp(source.lastBoostValue, 100, 600, 200),
      processedOutputBoostDb: clamp(source.processedOutputBoostDb, 0, 24, 0, false),
      processedOutputBoostMode: source.processedOutputBoostMode === 'auto' ? 'auto' : 'manual',
      peakLimiterEnabled: bool(source.peakLimiterEnabled, true),
      nightModeEnabled: bool(source.nightModeEnabled, false),
      compressorEnabled: bool(source.compressorEnabled, true),
      compressorStrength: clamp(source.compressorStrength, 0, 100, 35),
      graphicEqEnabled: bool(source.graphicEqEnabled, true),
      graphicEqAuto: bool(source.graphicEqAuto, true),
      graphicEqBands,
      parametricEqEnabled: bool(source.parametricEqEnabled, true),
      parametricEqAuto: bool(source.parametricEqAuto, true),
      parametricEqMode: source.parametricEqMode === '10' ? '10' : '20',
      parametricEqBands,
      parametricEqPreampDb: clamp(source.parametricEqPreampDb, -12, 6, 0, false),
      protectionMode: ['transparent', 'balanced', 'strong'].includes(source.protectionMode) ? source.protectionMode : 'balanced',
      stereoWidth: clamp(source.stereoWidth, 0, 200, 100),
      crossfeedEnabled: bool(source.crossfeedEnabled, false),
      crossfeedAmount: clamp(source.crossfeedAmount, 0, 100, 30),
      bassEnhancerEnabled: bool(source.bassEnhancerEnabled, false),
      bassEnhancerAmount: clamp(source.bassEnhancerAmount, 0, 100, 25),
      spatialEnabled: bool(source.spatialEnabled, false),
      spatialAmount: clamp(source.spatialAmount, 0, 100, 20),
      deviceTuningMode: ['auto', 'headphones', 'speakers', 'neutral', 'custom'].includes(source.deviceTuningMode) ? source.deviceTuningMode : 'auto',
      deviceTuningProfile: ['neutral', 'headphones', 'speakers', 'custom'].includes(source.deviceTuningProfile) ? source.deviceTuningProfile : 'neutral',
      deviceTuningStrength: clamp(source.deviceTuningStrength, 0, 100, 50),
      deviceCalibrationProfile,
      bassBoostMode: source.bassBoostMode === 'manual' ? 'manual' : 'auto',
      voiceBoostMode: source.voiceBoostMode === 'manual' ? 'manual' : 'auto',
      advancedControlModes
    };
  }

  function normalizeProfile(raw) {
    if (!isPlainObject(raw)) return null;
    const trackId = safeText(raw.trackId, MAX_TRACK_ID_LENGTH);
    const title = safeText(raw.title, MAX_TITLE_LENGTH);
    const platform = PLATFORMS.has(raw.platform) ? raw.platform : '';
    const settings = normalizeAudioSettings(raw.settings);
    if (!trackId || !title || !platform || !settings || !trackId.startsWith(`${platform}:`)) return null;
    const now = Date.now();
    const createdAt = Number.isFinite(raw.createdAt) ? Math.max(0, Math.min(now + 86400000, raw.createdAt)) : now;
    const updatedAt = Number.isFinite(raw.updatedAt) ? Math.max(createdAt, Math.min(now + 86400000, raw.updatedAt)) : createdAt;
    return { trackId, title, platform, settings, createdAt, updatedAt };
  }

  function normalizeStore(raw) {
    const entries = Array.isArray(raw) ? raw : (isPlainObject(raw) && Array.isArray(raw.profiles) ? raw.profiles : []);
    const byId = new Map();
    for (const entry of entries) {
      const profile = normalizeProfile(entry);
      if (!profile) continue;
      const existing = byId.get(profile.trackId);
      if (!existing || profile.updatedAt >= existing.updatedAt) byId.set(profile.trackId, profile);
    }
    return Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_TRACKS);
  }

  function get(profiles, trackId) {
    const safeId = safeText(trackId, MAX_TRACK_ID_LENGTH);
    return normalizeStore(profiles).find((profile) => profile.trackId === safeId) || null;
  }

  function upsert(profiles, rawProfile, now = Date.now()) {
    const normalized = normalizeProfile({ ...rawProfile, updatedAt: now });
    if (!normalized) return { profiles: normalizeStore(profiles), saved: false, evicted: null };
    const current = normalizeStore(profiles);
    const previous = current.find((profile) => profile.trackId === normalized.trackId);
    if (previous) normalized.createdAt = previous.createdAt;
    const next = [normalized, ...current.filter((profile) => profile.trackId !== normalized.trackId)]
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const evicted = next.length > MAX_TRACKS ? next[MAX_TRACKS] : null;
    return { profiles: next.slice(0, MAX_TRACKS), saved: true, evicted };
  }

  function remove(profiles, trackId) {
    const safeId = safeText(trackId, MAX_TRACK_ID_LENGTH);
    return normalizeStore(profiles).filter((profile) => profile.trackId !== safeId);
  }

  return Object.freeze({ STORE_VERSION, MAX_TRACKS, AUDIO_KEYS, normalizeAudioSettings, normalizeProfile, normalizeStore, get, upsert, remove });
})();
