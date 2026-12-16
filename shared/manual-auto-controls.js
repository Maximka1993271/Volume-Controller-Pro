/* Shared normalization and bounds for the 5.0.8 AUTO / MANUAL audio controls. */
var VCPManualAutoControls = (() => {
  const DEFAULTS = Object.freeze({
    compressorMode: 'auto',
    compressorManualThresholdDb: -18,
    compressorManualRatio: 3,
    compressorManualAttackMs: 10,
    compressorManualReleaseMs: 120,
    compressorManualMakeupDb: 0,
    peakLimiterMode: 'auto',
    peakLimiterManualCeilingDb: -2.5,
    peakLimiterManualAttackMs: 3,
    peakLimiterManualReleaseMs: 120,
    deviceCalibrationMode: 'auto',
    deviceCalibrationManualProfile: 'neutral',
    // Spatial processing starts in AUTO and is independent from the device-calibration mode.
    spatialEffectsMode: 'auto',
    spatialEffectsModeCustomized: false,
    loudnessNormalizationEnabled: false,
    loudnessNormalizationMode: 'auto',
    loudnessNormalizationTargetLufs: -14,
    loudnessNormalizationMaxGainDb: 4,
    suddenVolumeProtectionEnabled: true
  });

  const roundTo = (value, decimals = 0) => {
    const scale = 10 ** decimals;
    return Math.round(value * scale) / scale;
  };

  function normalize(raw) {
    const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const number = (key, fallback, min, max, decimals = 0) => {
      const candidate = Number(value[key]);
      return Number.isFinite(candidate) ? roundTo(Math.max(min, Math.min(max, candidate)), decimals) : fallback;
    };
    return {
      compressorMode: value.compressorMode === 'manual' ? 'manual' : DEFAULTS.compressorMode,
      compressorManualThresholdDb: number('compressorManualThresholdDb', DEFAULTS.compressorManualThresholdDb, -40, -6, 1),
      compressorManualRatio: number('compressorManualRatio', DEFAULTS.compressorManualRatio, 1, 12, 1),
      compressorManualAttackMs: number('compressorManualAttackMs', DEFAULTS.compressorManualAttackMs, 1, 100, 0),
      compressorManualReleaseMs: number('compressorManualReleaseMs', DEFAULTS.compressorManualReleaseMs, 20, 500, 0),
      compressorManualMakeupDb: number('compressorManualMakeupDb', DEFAULTS.compressorManualMakeupDb, -6, 12, 1),
      peakLimiterMode: value.peakLimiterMode === 'manual' ? 'manual' : DEFAULTS.peakLimiterMode,
      peakLimiterManualCeilingDb: number('peakLimiterManualCeilingDb', DEFAULTS.peakLimiterManualCeilingDb, -6, -0.5, 1),
      peakLimiterManualAttackMs: number('peakLimiterManualAttackMs', DEFAULTS.peakLimiterManualAttackMs, 1, 20, 0),
      peakLimiterManualReleaseMs: number('peakLimiterManualReleaseMs', DEFAULTS.peakLimiterManualReleaseMs, 20, 300, 0),
      deviceCalibrationMode: value.deviceCalibrationMode === 'manual' ? 'manual' : DEFAULTS.deviceCalibrationMode,
      deviceCalibrationManualProfile: ['neutral', 'headphones', 'speakers', 'custom'].includes(value.deviceCalibrationManualProfile) ? value.deviceCalibrationManualProfile : DEFAULTS.deviceCalibrationManualProfile,
      spatialEffectsMode: value.spatialEffectsModeCustomized === true && value.spatialEffectsMode === 'manual' ? 'manual' : 'auto',
      spatialEffectsModeCustomized: value.spatialEffectsModeCustomized === true,
      loudnessNormalizationEnabled: value.loudnessNormalizationEnabled === true,
      loudnessNormalizationMode: value.loudnessNormalizationMode === 'manual' ? 'manual' : DEFAULTS.loudnessNormalizationMode,
      loudnessNormalizationTargetLufs: number('loudnessNormalizationTargetLufs', DEFAULTS.loudnessNormalizationTargetLufs, -24, -8, 0),
      loudnessNormalizationMaxGainDb: number('loudnessNormalizationMaxGainDb', DEFAULTS.loudnessNormalizationMaxGainDb, 0, 12, 0),
      suddenVolumeProtectionEnabled: value.suddenVolumeProtectionEnabled !== false
    };
  }

  function isValid(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const n = normalize(raw);
    // Older backups may legitimately omit controls introduced in later releases.
    // Missing fields are supplied by normalize(); fields that are present must
    // still be valid and already be in canonical form.
    const presentKnownKeys = Object.keys(DEFAULTS).filter((key) => Object.prototype.hasOwnProperty.call(raw, key));
    const fieldsValid = presentKnownKeys.every((key) => {
      // Old 5.1.x backups used spatialEffectsMode='manual' as a default without
      // recording explicit user intent. Preserve the established migration to AUTO.
      if (key === 'spatialEffectsMode' && raw.spatialEffectsModeCustomized === undefined && raw.spatialEffectsMode === 'manual') return true;
      return raw[key] === n[key];
    });
    return fieldsValid && (raw.spatialEffectsModeCustomized === undefined || typeof raw.spatialEffectsModeCustomized === 'boolean');
  }

  // EN: Resolve the effective compressor values once so the audio node and its
  //     makeup compensation always use the exact same in-scope parameter set.
  // RU: Один раз вычисляет эффективные параметры компрессора для аудиоу��ла и
  //     компенсации makeup, исключая расхождение значений и ошибок области видимости.
  // UK: Один раз обчислює ефективні параметри компресора для аудіовузла та
  //     компенсації makeup, щоб уникнути розбіжностей і помилок області видимості.
  function getCompressorRuntimeParameters(raw, enabled, strength) {
    const controls = normalize(raw);
    const active = enabled === true;
    const safeStrength = Number.isFinite(strength)
      ? Math.max(0, Math.min(100, strength)) : 0;
    const amount = active ? safeStrength / 100 : 0;
    const manual = controls.compressorMode === 'manual';
    const configuredThresholdDb = manual
      ? controls.compressorManualThresholdDb : -6 - amount * 5;
    const configuredRatio = manual
      ? controls.compressorManualRatio : 1 + amount * 2.2;
    const configuredKneeDb = manual ? 6 : (active ? 8 + amount * 5 : 0);
    const attackSeconds = manual
      ? controls.compressorManualAttackMs / 1000 : 0.028 - amount * 0.012;
    const releaseSeconds = manual
      ? controls.compressorManualReleaseMs / 1000 : 0.30 - amount * 0.08;
    return Object.freeze({
      thresholdDb: active ? configuredThresholdDb : 0,
      ratio: active ? configuredRatio : 1,
      kneeDb: active ? configuredKneeDb : 0,
      attackSeconds,
      releaseSeconds,
      userMakeupDb: manual && active ? controls.compressorManualMakeupDb : 0
    });
  }

  function withDeviceCalibrationSelection(raw, nextMode) {
    const current = normalize(raw);
    if (!['auto', 'headphones', 'speakers', 'neutral', 'custom'].includes(nextMode)) return current;
    return normalize({
      ...current,
      deviceCalibrationMode: nextMode === 'auto' ? 'auto' : 'manual',
      deviceCalibrationManualProfile: nextMode === 'auto' ? current.deviceCalibrationManualProfile : nextMode
    });
  }

  function withSpatialEffectsMode(raw, nextMode) {
    const current = normalize(raw);
    if (!['auto', 'manual'].includes(nextMode)) return current;
    return normalize({ ...current, spatialEffectsMode: nextMode, spatialEffectsModeCustomized: true });
  }


  return Object.freeze({ DEFAULTS, normalize, isValid, getCompressorRuntimeParameters, withDeviceCalibrationSelection, withSpatialEffectsMode });
})();
