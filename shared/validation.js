/*
 * Shared validation helpers for the MV3 service worker and offscreen document.
 * Keep security-sensitive audio-setting bounds in one place.
 */
var VCPValidation = (() => {
  const SERVICE_PROFILE_STORAGE_KEYS = Object.freeze([
    'youtubeAudioProfile', 'youtubeMusicAudioProfile', 'spotifyAudioProfile',
    'soundcloudAudioProfile', 'tiktokAudioProfile', 'twitchAudioProfile', 'kickAudioProfile'
  ]);
  const SERVICE_PROFILE_PRESETS = Object.freeze([
    'default', 'podcasts', 'audiobooks', 'music', 'video', 'series',
    'movies', 'games', 'sports', 'broadcasts', 'streams', 'custom'
  ]);
  const OPTIONAL_FIELDS = Object.freeze([
    'compressorEnabled', 'compressorStrength', 'bassManualOverride', 'voiceManualOverride',
    'persistVolumePreference', 'serviceProfileStorageKey', 'serviceAudioProfile',
    'equalizerEnabled', 'equalizerAuto', 'equalizerBands', 'parametricEqEnabled',
    'parametricEqAuto', 'parametricEqMode', 'parametricEqBands', 'parametricEqPreampDb', 'protectionMode', 'deviceTuningType',
    'deviceTuningStrength', 'deviceCalibrationProfile',
    'stereoWidth', 'crossfeedEnabled', 'crossfeedAmount', 'bassEnhancerEnabled', 'bassEnhancerAmount', 'spatialEnabled', 'spatialAmount', 'bassToneMode', 'voiceToneMode', 'voiceDeEsserEnabled', 'voiceCompressionEnabled', 'voiceDetectorEnabled', 'voiceDynamicsMode', 'voiceDeEsserAmount', 'voiceCompressionAmount', 'voiceDetectorSensitivity', 'voiceDynamicsScene', 'advancedControlModes'
  ]);

  function isOptional(message, key, predicate) {
    const value = message[key];
    return value === undefined || value === null || predicate(value);
  }

  function isValidServiceAudioProfile(profile, expectedVolume) {
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return false;
    const allowedKeys = ['enabled', 'volume', 'bassBoostEnabled', 'bassBoostDb', 'voiceBoostEnabled', 'voiceBoostDb', 'peakLimiterEnabled', 'nightModeEnabled', 'activeAudioPreset'];
    if (Object.keys(profile).some((key) => !allowedKeys.includes(key))) return false;
    return typeof profile.enabled === 'boolean' &&
      typeof profile.volume === 'number' && Number.isFinite(profile.volume) && profile.volume >= 0 && profile.volume <= 6 &&
      (expectedVolume === undefined || profile.volume === expectedVolume) &&
      typeof profile.bassBoostEnabled === 'boolean' && Number.isInteger(profile.bassBoostDb) && profile.bassBoostDb >= 0 && profile.bassBoostDb <= 12 &&
      typeof profile.voiceBoostEnabled === 'boolean' && Number.isInteger(profile.voiceBoostDb) && profile.voiceBoostDb >= 0 && profile.voiceBoostDb <= 8 &&
      typeof profile.peakLimiterEnabled === 'boolean' && typeof profile.nightModeEnabled === 'boolean' &&
      typeof profile.activeAudioPreset === 'string' && SERVICE_PROFILE_PRESETS.includes(profile.activeAudioPreset);
  }

  function isValidServiceProfilePersistenceMessage(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
    const allowedKeys = ['type', 'tabId', 'serviceProfileStorageKey', 'serviceAudioProfile'];
    return Object.keys(message).every((key) => allowedKeys.includes(key)) &&
      message.type === 'PERSIST_SERVICE_PROFILE' &&
      (message.tabId === null || (Number.isInteger(message.tabId) && message.tabId >= 0)) &&
      SERVICE_PROFILE_STORAGE_KEYS.includes(message.serviceProfileStorageKey) &&
      isValidServiceAudioProfile(message.serviceAudioProfile);
  }

  function normalizeAudioSettingsMessage(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
    const normalized = { ...message };
    // Treat explicit null the same as an omitted optional setting. Required
    // fields remain strict and are still rejected by isValidAudioSettingsMessage.
    for (const key of OPTIONAL_FIELDS) {
      if (normalized[key] === null) delete normalized[key];
    }
    // The background deliberately uses an empty string when no Smart Audio
    // Scene is active. Treat that sentinel as an omitted optional field so a
    // normal capture does not fail offscreen validation before the first scene
    // has been detected. Non-empty unknown scene names remain rejected.
    if (normalized.voiceDynamicsScene === '') delete normalized.voiceDynamicsScene;
    const mode = normalized.parametricEqMode;
    const bands = normalized.parametricEqBands;
    if (bands !== undefined && bands !== null &&
        typeof VCPParametricEq !== 'undefined' && VCPParametricEq &&
        typeof VCPParametricEq.isValidBandsForMode === 'function' &&
        VCPParametricEq.isValidBandsForMode(bands, mode) &&
        Array.isArray(bands) && bands.length === 10) {
      normalized.parametricEqBands = VCPParametricEq.normalizeBands(bands, mode);
    }
    return normalized;
  }

  function isValidAudioSettingsMessage(message, options = {}) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
    const requireTabId = options && options.requireTabId === true;
    const optionalBoolean = (key) => isOptional(message, key, (value) => typeof value === 'boolean');
    // Strength controls support 1% precision; the UI slider and audio graph use
    // the same 0..100 integer range so valid values are never silently dropped.
    const optionalStrength = (key) => isOptional(message, key,
      (value) => Number.isInteger(value) && value >= 0 && value <= 100);
    const optionalBands = (key) => isOptional(message, key,
      (value) => Array.isArray(value) && value.length === 5 && value.every((band) => Number.isInteger(band) && band >= -12 && band <= 12));
    const optionalParametricBands = () => isOptional(message, 'parametricEqBands',
      (value) => typeof VCPParametricEq !== 'undefined' && VCPParametricEq &&
        typeof VCPParametricEq.isValidBandsForMode === 'function' &&
        VCPParametricEq.isValidBandsForMode(value, message.parametricEqMode));
    const hasServiceProfileKey = message.serviceProfileStorageKey !== undefined && message.serviceProfileStorageKey !== null;
    const hasServiceProfile = message.serviceAudioProfile !== undefined && message.serviceAudioProfile !== null;
    const profilePersistenceValid = (!hasServiceProfileKey && !hasServiceProfile) ||
      (message.persistVolumePreference === true && hasServiceProfileKey && hasServiceProfile &&
        SERVICE_PROFILE_STORAGE_KEYS.includes(message.serviceProfileStorageKey) &&
        isValidServiceAudioProfile(message.serviceAudioProfile, message.volume));

    return (!requireTabId || Number.isInteger(message.tabId)) &&
      typeof message.volume === 'number' && Number.isFinite(message.volume) && message.volume >= 0 && message.volume <= 6 &&
      typeof message.muted === 'boolean' &&
      typeof message.bassBoostEnabled === 'boolean' &&
      Number.isInteger(message.bassBoostDb) && message.bassBoostDb >= 0 && message.bassBoostDb <= 12 &&
      typeof message.voiceBoostEnabled === 'boolean' &&
      Number.isInteger(message.voiceBoostDb) && message.voiceBoostDb >= 0 && message.voiceBoostDb <= 8 &&
      typeof message.peakLimiterEnabled === 'boolean' &&
      typeof message.nightModeEnabled === 'boolean' &&
      optionalBoolean('persistVolumePreference') && profilePersistenceValid &&
      optionalBoolean('compressorEnabled') && optionalStrength('compressorStrength') &&
      optionalBoolean('bassManualOverride') && optionalBoolean('voiceManualOverride') &&
      optionalBoolean('equalizerEnabled') && optionalBoolean('equalizerAuto') && optionalBands('equalizerBands') &&
      optionalBoolean('parametricEqEnabled') && optionalBoolean('parametricEqAuto') &&
      isOptional(message, 'parametricEqMode', (value) => value === '10' || value === '20') &&
      optionalParametricBands() &&
      isOptional(message, 'parametricEqPreampDb', (value) => typeof value === 'number' && Number.isFinite(value) && value >= -12 && value <= 6 && Math.round(value * 2) === value * 2) &&
      isOptional(message, 'protectionMode', (value) => ['transparent', 'balanced', 'strong'].includes(value)) &&
      isOptional(message, 'deviceTuningType', (value) => ['neutral', 'headphones', 'speakers', 'custom'].includes(value)) &&
      optionalStrength('deviceTuningStrength') &&
      isOptional(message, 'deviceCalibrationProfile', (value) => typeof VCPDeviceCalibration !== 'undefined' && VCPDeviceCalibration.isValidProfile(value)) &&
      isOptional(message, 'bassToneMode', (value) => typeof VCPProAudioVoicing !== 'undefined' && VCPProAudioVoicing.isBassMode(value)) &&
      isOptional(message, 'voiceToneMode', (value) => typeof VCPProAudioVoicing !== 'undefined' && VCPProAudioVoicing.isVoiceMode(value)) &&
      optionalBoolean('voiceDeEsserEnabled') && optionalBoolean('voiceCompressionEnabled') && optionalBoolean('voiceDetectorEnabled') &&
      isOptional(message, 'voiceDynamicsMode', (value) => value === 'auto' || value === 'manual') &&
      optionalStrength('voiceDeEsserAmount') && optionalStrength('voiceCompressionAmount') && optionalStrength('voiceDetectorSensitivity') &&
      isOptional(message, 'voiceDynamicsScene', (value) => value === '' || ['music', 'movies', 'games', 'podcasts'].includes(value)) &&
      isOptional(message, 'advancedControlModes', (value) => typeof VCPManualAutoControls !== 'undefined' && VCPManualAutoControls.isValid(value)) &&
      isOptional(message, 'stereoWidth', (value) => Number.isInteger(value) && value >= 0 && value <= 150) &&
      optionalBoolean('crossfeedEnabled') && isOptional(message, 'crossfeedAmount', (value) => Number.isInteger(value) && value >= 0 && value <= 100) &&
      optionalBoolean('bassEnhancerEnabled') && isOptional(message, 'bassEnhancerAmount', (value) => Number.isInteger(value) && value >= 0 && value <= 100) &&
      optionalBoolean('spatialEnabled') && isOptional(message, 'spatialAmount', (value) => Number.isInteger(value) && value >= 0 && value <= 100);
  }

  return Object.freeze({ isValidAudioSettingsMessage, isValidServiceProfilePersistenceMessage, normalizeAudioSettingsMessage });
})();
