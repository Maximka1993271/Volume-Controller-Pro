/*
 * EN: Offscreen audio engine. Builds the Web Audio graph, applies volume/EQ/protection,
 *     analyzes track metadata/spectrum, and streams compact visualization data to the popup.
 * RU: Offscreen-аудиодвижок. Создаёт Web Audio-граф, применяет громкость/EQ/защиту,
 *     анализирует метаданные и спектр трека, отправляет данные визуализации в popup.
 * UK: Offscreen-аудіорушій. Створює Web Audio-граф, застосовує гучність/EQ/захист,
 *     аналізує метадані й спектр треку та надсилає дані візуалізації до popup.
 */
let audioContext = null;
let audioContextCleanupPromise = Promise.resolve();
let audioContextRecoveryTimer = null;
let audioContextRecoveryPromise = null;
let audioContextRecoveryAttempts = 0;
let audioContextRecoveryLastError = '';
let adaptiveClipGuardProfile = { estimatedPeakDb: 0, headroomDb: 0, knee: 0.88, ceiling: 0.932, softRange: 0.10 };
let adaptiveClipGuardLastCurveKnee = 0.88;
let preferredAudioOutputDeviceId = 'default';
let activeAudioOutputDeviceId = 'default';
let audioOutputDeviceSupported = typeof AudioContext !== 'undefined' && typeof AudioContext.prototype.setSinkId === 'function';
let audioOutputFallbackActive = false;
let sourceNode = null;
let rumbleFilter = null;
let bassBoostFilter = null;
let bassContourFilter = null;
let bassEnhancerFilter = null;
let bassEnhancerShaper = null;
let bassEnhancerWetGain = null;
let bassEnhancerMixGain = null;
let bassEnhancerCurveAmount = -1;
let stereoWidthSplitter = null;
let stereoWidthMerger = null;
let stereoWidthMatrixGains = [];
let crossfeedSplitter = null;
let crossfeedMerger = null;
let crossfeedDirectGains = [];
let crossfeedFilters = [];
let crossfeedDelays = [];
let crossfeedSendGains = [];
let spatialConvolver = null;
let spatialWetGain = null;
let spatialMixGain = null;
let abProcessedGain = null;
let abDryGain = null;
let abLevelMatchGain = null;
let abProcessedBoostGain = null;
let processedOutputBoostDb = 0;
let processedOutputBoostMode = 'auto';
let abProcessedAnalyserNode = null;
let abProcessedAnalysisSinkGain = null;
let abProcessedTimeDomainBuffer = null;
let abLevelMatchTimer = null;
let abLevelMatchEnabled = false;
let abLevelMatchReady = false;
let abLevelMatchDb = 0;
let abMode = 'processed';
const AB_LEVEL_MATCH_LIMIT_DB = 9; // Maximum automatic boost added to A.
const AB_LEVEL_MATCH_MAX_ATTENUATION_DB = 18; // Enough to cancel the full manual A boost.
const AB_LEVEL_MATCH_GATE_DB = -55;
const AB_LEVEL_MATCH_INTERVAL_MS = 250;
const PROCESSED_OUTPUT_BOOST_MAX_DB = 18;
const DEFAULT_PROCESSED_OUTPUT_BOOST_DB = 0;

function normalizeProcessedOutputBoostDb(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_PROCESSED_OUTPUT_BOOST_DB;
  return Math.max(0, Math.min(PROCESSED_OUTPUT_BOOST_MAX_DB, Math.round(parsed * 2) / 2));
}

function getProcessedOutputBoostGain(value) {
  return Math.pow(10, normalizeProcessedOutputBoostDb(value) / 20);
}

function setProcessedOutputBoost(value, mode = processedOutputBoostMode) {
  processedOutputBoostDb = normalizeProcessedOutputBoostDb(value);
  processedOutputBoostMode = mode === 'manual' ? 'manual' : 'auto';
  if (abProcessedBoostGain && audioContext && audioContext.state !== 'closed') {
    const effectiveBoostDb = processedOutputBoostMode === 'manual' ? processedOutputBoostDb : 0;
    abProcessedBoostGain.gain.setTargetAtTime(getProcessedOutputBoostGain(effectiveBoostDb), audioContext.currentTime, 0.08);
  }
  // Once the user has entered A/B comparison (selected B), keep level matching
  // active in both Manual and Auto boost modes. Changing the A boost while comparing
  // restarts the measurement; it must not silently disable matching.
  if (abLevelMatchEnabled && audioContext && audioContext.state !== 'closed' && abProcessedAnalyserNode) {
    startAbLevelMatchMonitor();
  } else if (abMode === 'original' && audioContext && audioContext.state !== 'closed' && abProcessedAnalyserNode) {
    abLevelMatchEnabled = true;
    startAbLevelMatchMonitor();
  }
  return {
    success: true,
    boostDb: processedOutputBoostDb,
    mode: processedOutputBoostMode,
    linearGain: getProcessedOutputBoostGain(processedOutputBoostMode === 'manual' ? processedOutputBoostDb : 0),
    active: Boolean(abProcessedBoostGain),
    autoMatchEnabled: abLevelMatchEnabled
  };
}

let voiceBodyFilter = null;
let voicePresenceFilter = null;
let voiceSibilanceFilter = null;
let voiceDynamicsNode = null;
let activeGraphCalibration = null;
let voiceDynamicsDownstreamNode = null;
let voiceDynamicsConnected = false;
let voiceDeEsserEnabled = true;
let voiceCompressionEnabled = true;
let voiceDetectorEnabled = true;
let voiceDynamicsMode = 'auto';
let voiceDeEsserAmount = 50;
let voiceCompressionAmount = 40;
let voiceDynamicsScene = '';
let voiceDynamicsStatus = 'inactive'; // inactive | loading | active | unavailable | runtime-error
let voiceDetectorSensitivity = 100;
let graphicEqFilters = [];
let parametricEqFilters = [];
let deviceTuningFilters = [];
let deviceCalibrationFilters = [];
let deviceCalibrationPreamp = null;
let deviceCalibrationProfile = null;
let deviceCalibrationInputNode = null;
let deviceCalibrationRoutingActive = false;
let optionalDspRoutingSignature = '';
let optionalDspWidthOutputNode = null;
let optionalDspCrossfeedOutputNode = null;
let deviceTuningType = 'neutral';
let deviceTuningStrength = 50;
let parametricEqEnabled = true;
let parametricEqAuto = true;
let parametricEqMode = '20';
let parametricEqBands = VCPParametricEq.createDefaultBands();
let graphicEqEnabled = true;
let graphicEqAuto = true;
let graphicEqBands = [0, 0, 0, 0, 0];
let eqHeadroomGain = null;
let parametricEqPreampGain = null;
let gainNode = null;
let compressor = null;
let compressorMakeupGain = null;
let nightModeCompressor = null;
let nightModeCompressorMakeupGain = null;
let truePeakLimiterNode = null;
let truePeakLimiterStatus = 'inactive'; // inactive | loading | active | unavailable | runtime-error
let truePeakLimiterReductionDb = 0;
let samplePeakProtectionRoutingActive = false;
let loudnessNormalizationGain = null;
let limiter = null;
let limiterMakeupGain = null;
let safetyCeilingShaper = null;
let safetyCeilingPreGain = null;
let safetyCeilingPostGain = null;
let peakLimiterAttenuationGain = null;
let nightModeAttenuationGain = null;
// Both switches use a final output trim after their respective dynamics/protection stages.
// The limiter retains a subtle -0.5 dB trim so ON remains measurably quieter without masking the master boost.
const PEAK_LIMITER_OUTPUT_ATTENUATION_DB = 0.5;
const NIGHT_MODE_OUTPUT_ATTENUATION_DB = 6;


// EN: OfflineAudioContext measures the browser's fixed compressor makeup once per parameter tuple.
// RU: OfflineAudioContext один раз измеряет автоматический makeup компрессора для набора параметров.
// UK: OfflineAudioContext один раз вимірює автоматичний makeup компресора для набору параметрів.
const dynamicsMakeupMeasuredCache = new Map();
const dynamicsMakeupPending = new Map();
const DYNAMICS_MAKEUP_CACHE_LIMIT = 48;
let activeProgrammeMakeupTarget = null;
let activeLimiterMakeupTarget = null;

function getDynamicsMakeupKey(params) {
  return [params.thresholdDb, params.kneeDb, params.ratio]
    .map((value) => Number(value).toFixed(3)).join('|');
}

function rememberDynamicsMakeup(key, value) {
  if (dynamicsMakeupMeasuredCache.has(key)) dynamicsMakeupMeasuredCache.delete(key);
  dynamicsMakeupMeasuredCache.set(key, value);
  while (dynamicsMakeupMeasuredCache.size > DYNAMICS_MAKEUP_CACHE_LIMIT) {
    dynamicsMakeupMeasuredCache.delete(dynamicsMakeupMeasuredCache.keys().next().value);
  }
}

async function measureDynamicsCompressorMakeupOffline(params) {
  const OfflineContext = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (typeof OfflineContext !== 'function') return null;

  const sampleRate = 48000;
  const durationSeconds = 0.75;
  const frameCount = Math.floor(sampleRate * durationSeconds);
  const levelsDb = [-54, -18, 0];
  const offline = new OfflineContext(levelsDb.length, frameCount, sampleRate);
  const inputBuffer = offline.createBuffer(levelsDb.length, frameCount, sampleRate);
  const inputRms = [];

  levelsDb.forEach((levelDb, channel) => {
    const amplitude = Math.pow(10, levelDb / 20);
    const data = inputBuffer.getChannelData(channel);
    let sumSquares = 0;
    for (let index = 0; index < frameCount; index += 1) {
      const sample = amplitude * Math.sin(2 * Math.PI * 997 * index / sampleRate);
      data[index] = sample;
      sumSquares += sample * sample;
    }
    inputRms[channel] = Math.sqrt(sumSquares / frameCount);
  });

  const source = offline.createBufferSource();
  source.buffer = inputBuffer;
  const splitter = offline.createChannelSplitter(levelsDb.length);
  const merger = offline.createChannelMerger(levelsDb.length);
  source.connect(splitter);
  for (let channel = 0; channel < levelsDb.length; channel += 1) {
    const testCompressor = offline.createDynamicsCompressor();
    testCompressor.threshold.value = params.thresholdDb;
    testCompressor.knee.value = params.kneeDb;
    testCompressor.ratio.value = params.ratio;
    testCompressor.attack.value = 0.003;
    testCompressor.release.value = 0.12;
    testCompressor.channelCount = 1;
    testCompressor.channelCountMode = 'explicit';
    splitter.connect(testCompressor, channel, 0);
    testCompressor.connect(merger, 0, channel);
  }
  merger.connect(offline.destination);
  source.start(0);
  const rendered = await offline.startRendering();

  // -54 dBFS is below the app's lowest compressor threshold (-40 dB), so it
  // measures the fixed makeup stage without programme-dependent reduction.
  const firstFrame = Math.floor(sampleRate * 0.35);
  const lastFrame = Math.floor(sampleRate * 0.70);
  const outputRms = levelsDb.map((_level, channel) => {
    const data = rendered.getChannelData(channel);
    let sumSquares = 0;
    let count = 0;
    for (let index = firstFrame; index < lastFrame; index += 1) {
      const sample = Number.isFinite(data[index]) ? data[index] : 0;
      sumSquares += sample * sample;
      count += 1;
    }
    return count ? Math.sqrt(sumSquares / count) : 0;
  });
  if (!Number.isFinite(outputRms[0]) || outputRms[0] <= 0 || inputRms[0] <= 0) return null;
  const measuredDb = 20 * Math.log10(outputRms[0] / inputRms[0]);
  if (!Number.isFinite(measuredDb) || measuredDb < -0.5 || measuredDb > 24) return null;

  // Retain -18 dBFS and 0 dBFS measurements as sanity checks for the rendered curve.
  if (outputRms.slice(1).some((value) => !Number.isFinite(value) || value <= 0)) return null;
  return measuredDb;
}

function getOrStartDynamicsMakeupMeasurement(params) {
  const key = getDynamicsMakeupKey(params);
  if (dynamicsMakeupMeasuredCache.has(key)) {
    const value = dynamicsMakeupMeasuredCache.get(key);
    // Refresh insertion order for bounded LRU behaviour.
    rememberDynamicsMakeup(key, value);
    return { key, value, promise: null };
  }
  const fallback = VCPRuntimeResilience.calculateDynamicsCompressorMakeupDb(
    params.thresholdDb, params.kneeDb, params.ratio
  );
  if (params.ratio <= 1.000001 || params.thresholdDb >= 0) {
    rememberDynamicsMakeup(key, 0);
    return { key, value: 0, promise: null };
  }
  if (!dynamicsMakeupPending.has(key)) {
    const promise = measureDynamicsCompressorMakeupOffline(params)
      .then((measured) => {
        const resolved = Number.isFinite(measured) ? measured : fallback;
        rememberDynamicsMakeup(key, resolved);
        return resolved;
      })
      .catch((error) => {
        console.debug('Offline compressor makeup measurement unavailable; using the Web Audio formula.', errorMessage(error));
        rememberDynamicsMakeup(key, fallback);
        return fallback;
      })
      .finally(() => dynamicsMakeupPending.delete(key));
    dynamicsMakeupPending.set(key, promise);
  }
  return { key, value: fallback, promise: dynamicsMakeupPending.get(key) };
}

function applyDynamicsMakeupCompensation(kind, node, params, userMakeupDb = 0) {
  if (!node || !audioContext || audioContext.state === 'closed') return;
  const target = { node, key: getDynamicsMakeupKey(params), userMakeupDb };
  if (kind === 'limiter') activeLimiterMakeupTarget = target;
  else activeProgrammeMakeupTarget = target;

  const measurement = getOrStartDynamicsMakeupMeasurement(params);
  const applyMeasuredValue = (automaticMakeupDb) => {
    const active = kind === 'limiter' ? activeLimiterMakeupTarget : activeProgrammeMakeupTarget;
    if (!active || active.node !== node || active.key !== target.key || active.userMakeupDb !== userMakeupDb) return;
    if (!audioContext || audioContext.state === 'closed' || (kind === 'limiter' && !peakLimiterEnabled)) return;
    const correctionDb = Math.max(-24, Math.min(12, userMakeupDb - automaticMakeupDb));
    node.gain.setTargetAtTime(Math.pow(10, correctionDb / 20), audioContext.currentTime, 0.12);
  };

  // Use the normative formula immediately. Replace it with a cached OfflineAudioContext
  // measurement when available; stale async results are ignored by the active-target check.
  applyMeasuredValue(measurement.value);
  if (measurement.promise) measurement.promise.then(applyMeasuredValue).catch(() => {});
}

function getPeakLimiterOutputGain(enabled) {
  return Math.pow(10, (enabled === true ? -PEAK_LIMITER_OUTPUT_ATTENUATION_DB : 0) / 20);
}

function getNightModeOutputGain(enabled) {
  return Math.pow(10, (enabled === true ? -NIGHT_MODE_OUTPUT_ATTENUATION_DB : 0) / 20);
}

// A/B loudness match is deliberately session-scoped and is engaged only after
// the user selects B (Original). It never changes ordinary playback before comparison.
function calculateAbLevelMatchTargetDb(referenceRmsDb, processedRmsDb, manualBoostDb = 0) {
  if (!Number.isFinite(referenceRmsDb) || !Number.isFinite(processedRmsDb)) return null;
  if (referenceRmsDb < AB_LEVEL_MATCH_GATE_DB || processedRmsDb < AB_LEVEL_MATCH_GATE_DB) return null;

  // The processed analyser is downstream of the manual A boost, so the measured
  // difference already includes that setting. Match in both directions: attenuate
  // A when DSP/manual gain makes it louder, and boost it only when headroom allows.
  const normalizedManualBoostDb = normalizeProcessedOutputBoostDb(manualBoostDb);
  const remainingHeadroomDb = Math.max(0, PROCESSED_OUTPUT_BOOST_MAX_DB - normalizedManualBoostDb);
  const maxAutomaticBoostDb = Math.min(AB_LEVEL_MATCH_LIMIT_DB, remainingHeadroomDb);
  const requestedCorrectionDb = referenceRmsDb - processedRmsDb;
  return Math.max(-AB_LEVEL_MATCH_MAX_ATTENUATION_DB, Math.min(maxAutomaticBoostDb, requestedCorrectionDb));
}

function calculateBufferRmsDb(buffer) {
  if (!buffer || !buffer.length) return null;
  let sumSquares = 0;
  for (let index = 0; index < buffer.length; index += 1) {
    const sample = Number.isFinite(buffer[index]) ? buffer[index] : 0;
    sumSquares += sample * sample;
  }
  const rms = Math.sqrt(sumSquares / buffer.length);
  return 20 * Math.log10(Math.max(rms, 1e-6));
}

function getFinalOutputLoudnessTarget(requestedTarget, nightEnabled, peakLimiterEnabled) {
  const nightOffset = nightEnabled === true ? NIGHT_MODE_OUTPUT_ATTENUATION_DB : 0;
  const limiterOffset = peakLimiterEnabled === true ? PEAK_LIMITER_OUTPUT_ATTENUATION_DB : 0;
  return requestedTarget - nightOffset - limiterOffset;
}
let analyserNode = null;
let outputProtectionAnalyserNode = null;
let outputProtectionTimeDomainBuffer = null;
let frequencyBuffer = null;
let spectrumTimer = null;
let abWaveformTimer = null;
let abWaveformSamplingEnabled = false;
let abWaveformLastHeartbeatAt = 0;
const AB_WAVEFORM_SAMPLE_INTERVAL_MS = 66;
const AB_WAVEFORM_HEARTBEAT_TIMEOUT_MS = 2600;
let spectrumLevelPeakDb = -90;
let spectrumLevelRmsDb = -90;
let spectrumSampleIntervalMs = 66;
let protectionTimer = null;
let lastAudioQualityHistorySampleAt = 0;
let timeDomainBuffer = null;
let clippingHoldUntil = 0;
let lastPeakSample = 0;
let lastSignalDetectedAt = 0;
let captureStartedAt = 0;
let lastProtectionSignature = '';
let visualizerEnabled = false;
let visualizerLastHeartbeatAt = 0;
let visualizerHandoffUntil = 0;
const VISUALIZER_HEARTBEAT_TIMEOUT_MS = 2600;
let spectrumBandCount = 48;
let currentStream = null;
let currentTabId = null;
let autoGenreEnabled = false;
let autoGenreBassManualOverride = false;
let autoGenreVoiceManualOverride = false;
let autoGenreTimer = null;
let currentSourceTitle = '';
let currentSourceTrackId = '';
let currentSourceGenreHints = [];
let currentAutoGenreProfile = null;
let genreAnalyserNode = null;
let genreAnalysisSinkGain = null;
let genreFrequencyBuffer = null;
let genreTimeDomainBuffer = null;
let genrePreviousSpectrum = null;
const GENRE_SPECTRUM_RANGES = Object.freeze([
  ['sub', 30, 80], ['bass', 80, 250], ['lowMid', 250, 500],
  ['mid', 500, 2000], ['highMid', 2000, 6000], ['treble', 6000, 12000]
]);
let currentAutoGenre = null;
let currentAutoGenreConfidence = 0;
let currentAutoGenreSource = null;
let autoGenreSamples = [];
let autoGenreLastCandidate = null;
let autoGenreCandidateStreak = 0;
let lastAutoGenreStatusSignature = '';
// EN: Genres map to a small set of conservative EQ families; audio-only classification uses broad families only.
// RU: Жанры сопоставляются с набором умеренных EQ-профилей; анализ только звука выбирает лишь широкую категорию.
// UK: Жанри зіставляються з набором помірних EQ-профілів; аналіз лише звуку вибирає тільки широку категорію.
const AUTO_GENRE_PROFILE_FAMILIES = {
  // Balanced starting curves: modest low-end, restrained presence, and no broad smile-EQ.
  // Each track receives only small spectrum-based corrections around these values.
  hiphop:     { bassBoostEnabled: true, bassBoostDb: 3, voiceBoostEnabled: true, voiceBoostDb: 1, volumeTrimDb: -0.2, graphicEqBands: [1, 0, -1, 0, 1] },
  bassHeavy:  { bassBoostEnabled: true, bassBoostDb: 4, voiceBoostEnabled: true, voiceBoostDb: 1, volumeTrimDb: -0.8, graphicEqBands: [0, -1, -1, 1, 0] },
  pop:        { bassBoostEnabled: true, bassBoostDb: 2, voiceBoostEnabled: true, voiceBoostDb: 1, volumeTrimDb: -0.1, graphicEqBands: [1, 0, 0, 1, 0] },
  rock:       { bassBoostEnabled: true, bassBoostDb: 2, voiceBoostEnabled: true, voiceBoostDb: 1, volumeTrimDb: -0.2, graphicEqBands: [1, 1, -1, 0, 0] },
  electronic: { bassBoostEnabled: true, bassBoostDb: 3, voiceBoostEnabled: true, voiceBoostDb: 1, volumeTrimDb: -0.4, graphicEqBands: [1, 0, -1, 1, 0] },
  atmosphere: { bassBoostEnabled: true, bassBoostDb: 1, voiceBoostEnabled: true, voiceBoostDb: 1, volumeTrimDb: 0.2, graphicEqBands: [0, 0, 0, 0, 1] },
  jazz:       { bassBoostEnabled: true, bassBoostDb: 1, voiceBoostEnabled: true, voiceBoostDb: 1, volumeTrimDb: 0.1, graphicEqBands: [0, 0, 0, 1, 0] },
  vocal:      { bassBoostEnabled: true, bassBoostDb: 1, voiceBoostEnabled: true, voiceBoostDb: 2, volumeTrimDb: 0, graphicEqBands: [0, -1, 1, 0, 0] },
  acoustic:   { bassBoostEnabled: true, bassBoostDb: 1, voiceBoostEnabled: true, voiceBoostDb: 1, volumeTrimDb: 0.1, graphicEqBands: [0, 0, 1, 0, 0] },
  classical:  { bassBoostEnabled: false, bassBoostDb: 0, voiceBoostEnabled: true, voiceBoostDb: 1, volumeTrimDb: 0.2, graphicEqBands: [0, 0, 0, 0, 0] },
  world:      { bassBoostEnabled: true, bassBoostDb: 2, voiceBoostEnabled: true, voiceBoostDb: 1, volumeTrimDb: 0, graphicEqBands: [1, 0, 0, 0, 0] },
  neutral:    { bassBoostEnabled: true, bassBoostDb: 1, voiceBoostEnabled: true, voiceBoostDb: 1, volumeTrimDb: 0, graphicEqBands: [0, 0, 0, 0, 0] }
};
const offscreenGenreApi = typeof VCPGenres !== 'undefined' && VCPGenres &&
  Array.isArray(VCPGenres.catalog) && VCPGenres.catalog.every((item) => item &&
    typeof item.id === 'string' && typeof item.family === 'string' && Array.isArray(item.aliases))
  ? VCPGenres : null;
if (!offscreenGenreApi || !offscreenGenreApi.catalog.length) {
  // Fail open for audio capture: only automatic genre classification is unavailable.
  console.error('Automatic genre catalogue is missing or invalid; audio capture and volume processing remain available.');
}
const AUTO_GENRE_CATALOG = offscreenGenreApi ? offscreenGenreApi.catalog : [];
const AUTO_GENRE_EQ_PRESET_BY_FAMILY = Object.freeze({
  hiphop: 'hipHop', bassHeavy: 'fullBass', atmosphere: 'soft', pop: 'pop',
  rock: 'rock', jazz: 'jazz', vocal: 'vocal', acoustic: 'ballad',
  classical: 'classic', electronic: 'techno', world: 'reggae', neutral: 'alternative'
});
// Every genre in the shared 81-entry catalogue receives a named EQ preset.
// More specific subgenres intentionally override their broad family default.
const AUTO_GENRE_EQ_PRESET_BY_GENRE = Object.freeze({
  hiphop: 'hipHop', trap: 'fullBass', drill: 'rap', grime: 'rap', phonk: 'fullBass',
  wave: 'soft', lofi: 'soft', ambient: 'soft', newAge: 'soft', chillout: 'soft',
  pop: 'pop', dancePop: 'dance', kpop: 'pop', jpop: 'pop', indiePop: 'alternative', hyperpop: 'fullTreble',
  rock: 'rock', altRock: 'alternative', hardRock: 'heavyMetal', postRock: 'softRock',
  metal: 'heavyMetal', metalcore: 'heavyMetal', punk: 'industrial', indie: 'alternative',
  grunge: 'heavyMetal', emo: 'alternative', shoegaze: 'soft',
  jazz: 'jazz', blues: 'jazz', funk: 'fullBassTreble', soul: 'vocal', rnb: 'vocal', disco: 'dance',
  country: 'ballad', folk: 'ballad', bluegrass: 'classic', acoustic: 'ballad',
  classical: 'classic', orchestral: 'classic', soundtrack: 'largeHall', gameMusic: 'largeHall',
  animeMusic: 'pop', opera: 'vocal',
  electronic: 'techno', house: 'club', deepHouse: 'club', progressiveHouse: 'club', techno: 'techno',
  trance: 'dance', dubstep: 'fullBass', drumBass: 'club', jungle: 'club', breakbeat: 'dance',
  electro: 'industrial', hardstyle: 'dance', synthwave: 'alternative', vaporwave: 'soft',
  tripHop: 'hipHop', garage: 'club',
  reggae: 'reggae', dancehall: 'reggae', ska: 'ska', reggaeton: 'party', salsa: 'party',
  bachata: 'dance', cumbia: 'party', afrobeats: 'dance', amapiano: 'fullBass', gospel: 'vocal',
  latin: 'party', bossaNova: 'jazz', samba: 'party', tango: 'ballad', flamenco: 'live', bollywood: 'party',
  experimental: 'industrial',
  audioBassHeavy: 'fullBass', audioElectronic: 'techno', audioAtmospheric: 'soft',
  audioVocal: 'vocal', audioOther: 'alternative'
});
// The named preset controls the complete AUTO starting point: Bass, Voice and
// level trim as well as the five EQ bands. Spectrum analysis refines these values
// for the individual track after the first stable analysis windows.
const AUTO_GENRE_EQ_PRESET_TUNING = Object.freeze({
  alternative:    { bassBoostDb: 2, voiceBoostDb: 1, volumeTrimDb: -0.2 },
  ballad:         { bassBoostDb: 1, voiceBoostDb: 2, volumeTrimDb: 0.1 },
  classic:        { bassBoostDb: 0, voiceBoostDb: 1, volumeTrimDb: 0.2 },
  club:           { bassBoostDb: 3, voiceBoostDb: 1, volumeTrimDb: -0.5 },
  dance:          { bassBoostDb: 3, voiceBoostDb: 1, volumeTrimDb: -0.4 },
  fullBass:       { bassBoostDb: 4, voiceBoostDb: 1, volumeTrimDb: -0.8 },
  fullBassTreble: { bassBoostDb: 3, voiceBoostDb: 1, volumeTrimDb: -0.5 },
  fullTreble:     { bassBoostDb: 1, voiceBoostDb: 1, volumeTrimDb: -0.1 },
  headphones:     { bassBoostDb: 2, voiceBoostDb: 1, volumeTrimDb: -0.2 },
  heavyMetal:     { bassBoostDb: 3, voiceBoostDb: 1, volumeTrimDb: -0.6 },
  hipHop:         { bassBoostDb: 4, voiceBoostDb: 1, volumeTrimDb: -0.7 },
  industrial:     { bassBoostDb: 3, voiceBoostDb: 0, volumeTrimDb: -0.5 },
  jazz:           { bassBoostDb: 1, voiceBoostDb: 2, volumeTrimDb: 0.1 },
  largeHall:      { bassBoostDb: 1, voiceBoostDb: 1, volumeTrimDb: 0.1 },
  live:           { bassBoostDb: 2, voiceBoostDb: 2, volumeTrimDb: -0.2 },
  party:          { bassBoostDb: 4, voiceBoostDb: 1, volumeTrimDb: -0.8 },
  pop:            { bassBoostDb: 2, voiceBoostDb: 2, volumeTrimDb: -0.2 },
  rap:            { bassBoostDb: 4, voiceBoostDb: 2, volumeTrimDb: -0.7 },
  reggae:         { bassBoostDb: 2, voiceBoostDb: 1, volumeTrimDb: -0.2 },
  rock:           { bassBoostDb: 3, voiceBoostDb: 1, volumeTrimDb: -0.4 },
  ska:            { bassBoostDb: 2, voiceBoostDb: 1, volumeTrimDb: -0.2 },
  soft:           { bassBoostDb: 1, voiceBoostDb: 1, volumeTrimDb: 0.1 },
  softRock:       { bassBoostDb: 2, voiceBoostDb: 1, volumeTrimDb: -0.2 },
  techno:         { bassBoostDb: 3, voiceBoostDb: 0, volumeTrimDb: -0.6 },
  vocal:          { bassBoostDb: 1, voiceBoostDb: 2, volumeTrimDb: 0 }
});
const AUTO_GENRE_PROFILES = Object.fromEntries(AUTO_GENRE_CATALOG.map((item) => [item.id, AUTO_GENRE_PROFILE_FAMILIES[item.family] || AUTO_GENRE_PROFILE_FAMILIES.neutral]));

// Common words are not reliable genre tags when they appear inside a song or artist title.
// Exact one-word titles and words adjacent to clear music context remain eligible.
const AUTO_GENRE_AMBIGUOUS_WORDS = new Set(
  offscreenGenreApi && Array.isArray(offscreenGenreApi.ambiguousAliases) ? offscreenGenreApi.ambiguousAliases : []
);
const AUTO_GENRE_CONTEXT_WORDS = new Set([
  'music', 'mix', 'remix', 'playlist', 'beats', 'beat', 'radio', 'genre', 'soundtrack', 'song', 'songs',
  'style', 'version', 'type', 'session', 'set', 'compilation', 'hits', 'hit', 'album', 'track',
  'музыка', 'музика', 'микс', 'мікс', 'плейлист', 'жанр', 'трек', 'песня', 'песни', 'пісня', 'пісні',
  'збірка', 'сборник', 'саундтрек', 'хиты', 'хіти', 'музичний', 'музыкальный'
]);
const AUTO_GENRE_MATCHERS = AUTO_GENRE_CATALOG.flatMap((item) => item.aliases.map((alias) => {
  const normalizedAlias = normalizeGenreText(alias);
  const tokens = normalizedAlias ? normalizedAlias.split(' ') : [];
  const genreTokens = tokens.filter((token) => !AUTO_GENRE_CONTEXT_WORDS.has(token));
  return {
    item,
    sourceAlias: alias,
    alias: normalizedAlias,
    tokenCount: tokens.length,
    // A specific subgenre phrase (e.g. "latin pop") outranks generic suffixes (e.g. "pop playlist").
    score: normalizedAlias ? genreTokens.length * 100 + normalizedAlias.length : 0
  };
})).filter((entry) => entry.alias).sort((a, b) => b.score - a.score);

// Balanced defaults: Bass +3 dB and restrained Voice +1 dB before genre-specific tuning.
let currentVolume = 1;
let currentMuted = false;
let bassBoostEnabled = true;
let bassBoostDb = 3;
let voiceBoostEnabled = true;
let voiceBoostDb = 1;
let peakLimiterEnabled = true;
let nightModeEnabled = false;
let compressorEnabled = true;
let compressorStrength = 35;
let advancedControlModes = VCPManualAutoControls.normalize(VCPManualAutoControls.DEFAULTS);
let parametricEqPreampDb = 0;
// Professional DSP controls. Defaults are neutral/off so an update never changes the user's sound.
let stereoWidth = 100;
let crossfeedEnabled = false;
let crossfeedAmount = 30;
let bassEnhancerEnabled = false;
let bassEnhancerAmount = 25;
let bassToneMode = 'balanced';
let voiceToneMode = 'natural';


let spatialEnabled = false;
let spatialAmount = 20;
let protectionMode = 'balanced';
let loudnessMeterNode = null;
let loudnessMeterSinkGain = null;
let loudnessMeterOutputConnected = false;
let loudnessMetrics = { momentaryLufs: null, shortTermLufs: null, integratedLufs: null, loudnessRange: null, truePeakDbtp: null, truePeakHoldDbtp: null, measurementDurationSeconds: 0 };
let loudnessNormalizationGainDb = 0;
let loudnessMeterAvailable = false;
let lastLoudnessWorkletMessageAt = 0;
let loudnessConnectedSourceNode = null;
let loudnessLastPublishAt = 0;
let meterAnalysisFlags = { rms: true, peak: true, lufsM: true, lufsS: true, lufsI: true, lra: true, truePeak: true };
function applyMeterAnalysisFlags() {
  // Loudness normalisation has a DSP dependency on LUFS-S even when every visible meter is hidden.
  const normalizerNeedsLufs = advancedControlModes.loudnessNormalizationEnabled === true;
  const effectiveFlags = { ...meterAnalysisFlags, lufsS: meterAnalysisFlags.lufsS || normalizerNeedsLufs };
  const needsLufs = Boolean(effectiveFlags.lufsM || effectiveFlags.lufsS || effectiveFlags.lufsI || effectiveFlags.lra);
  const shouldConnect = needsLufs || effectiveFlags.truePeak;
  if (loudnessMeterNode?.port) loudnessMeterNode.port.postMessage({ type: 'SET_METERS', flags: { ...effectiveFlags, lufs: needsLufs } });
  const source = getLoudnessSourceNode();
  if (!shouldConnect) {
    if (loudnessConnectedSourceNode && loudnessMeterNode) {
      try { loudnessConnectedSourceNode.disconnect(loudnessMeterNode); } catch (_) {}
    }
    loudnessConnectedSourceNode = null;
    if (loudnessMeterOutputConnected && loudnessMeterNode && loudnessMeterSinkGain) {
      try { loudnessMeterNode.disconnect(loudnessMeterSinkGain); } catch (_) {}
      loudnessMeterOutputConnected = false;
    }
    loudnessMetrics = { ...loudnessMetrics, momentaryLufs: null, shortTermLufs: null, integratedLufs: null, loudnessRange: null, truePeakDbtp: null, truePeakHoldDbtp: null, measurementDurationSeconds: 0 };
  } else if (loudnessMeterAvailable && source && loudnessMeterNode && loudnessMeterSinkGain) {
    if (!loudnessMeterOutputConnected) {
      try { loudnessMeterNode.connect(loudnessMeterSinkGain); loudnessMeterOutputConnected = true; }
      catch (error) { console.warn('Could not resume the audio meter output:', errorMessage(error)); }
    }
    if (loudnessConnectedSourceNode !== source) {
      if (loudnessConnectedSourceNode) { try { loudnessConnectedSourceNode.disconnect(loudnessMeterNode); } catch (_) {} }
      try { source.connect(loudnessMeterNode); loudnessConnectedSourceNode = source; }
      catch (error) { loudnessConnectedSourceNode = null; console.warn('Could not enable selected audio meters:', errorMessage(error)); }
    }
  }
  publishLoudnessMetrics(true);
}

function applyVoiceDynamicsSettings() {
  if (voiceDynamicsNode?.port) voiceDynamicsNode.port.postMessage({
    type: 'SETTINGS', enabled: voiceBoostEnabled,
    deEsserEnabled: voiceDeEsserEnabled, compressionEnabled: voiceCompressionEnabled,
    detectorEnabled: voiceDetectorEnabled, mode: voiceDynamicsMode,
    deEsserAmount: voiceDeEsserAmount, compressionAmount: voiceCompressionAmount,
    detectorSensitivity: voiceDetectorSensitivity, scene: voiceDynamicsScene
  });
}
function applyVoiceDynamicsRouting() {
  if (!voiceDynamicsNode || !voiceSibilanceFilter || !voiceDynamicsDownstreamNode) return;
  const shouldConnect = voiceBoostEnabled && voiceDynamicsScene !== 'music' &&
    ((voiceDeEsserEnabled && voiceDeEsserAmount > 0) || (voiceCompressionEnabled && voiceCompressionAmount > 0));
  if (shouldConnect === voiceDynamicsConnected) return;
  try {
    if (shouldConnect) {
      try { voiceSibilanceFilter.disconnect(voiceDynamicsDownstreamNode); } catch (_) {}
      voiceSibilanceFilter.connect(voiceDynamicsNode);
      voiceDynamicsNode.connect(voiceDynamicsDownstreamNode);
      voiceDynamicsConnected = true;
    } else {
      try { voiceSibilanceFilter.disconnect(voiceDynamicsNode); } catch (_) {}
      try { voiceDynamicsNode.disconnect(voiceDynamicsDownstreamNode); } catch (_) {}
      voiceSibilanceFilter.connect(voiceDynamicsDownstreamNode);
      voiceDynamicsConnected = false;
    }
  } catch (error) {
    console.warn('Could not change the Voice Boost dynamics route:', errorMessage(error));
  }
}

// A crashed voice processor must never leave a dead node in series with the EQ.
// Detach it and connect the pre-EQ node straight to the exact downstream EQ node.
function handleVoiceDynamicsProcessorError(failedNode = voiceDynamicsNode) {
  if (!failedNode || failedNode !== voiceDynamicsNode) return false;
  const downstream = voiceDynamicsDownstreamNode;
  const wasConnected = voiceDynamicsConnected;
  voiceDynamicsNode = null;
  voiceDynamicsConnected = false;
  voiceDynamicsStatus = 'runtime-error';
  try { failedNode.port.onmessage = null; failedNode.port.close(); } catch (_) {}
  try { failedNode.disconnect(); } catch (_) {}
  if (wasConnected && voiceSibilanceFilter && downstream) {
    try { voiceSibilanceFilter.disconnect(failedNode); } catch (_) {}
    try { voiceSibilanceFilter.connect(downstream); } catch (error) {
      console.error('Voice Dynamics failed and the direct EQ bypass could not be connected:', errorMessage(error));
      voiceDynamicsStatus = 'fallback-error';
    }
  }
  console.error('Voice Dynamics AudioWorklet processor crashed; the EQ path has been bypassed.');
  publishProtectionStatus(true);
  return voiceDynamicsStatus === 'runtime-error';
}

// Last-resort output route used only if the normal graph rebuild itself fails.
// It deliberately bypasses DSP that may be faulty, but retains the permanent
// sample-peak Clip Guard before the physical AudioContext destination.
function connectSamplePeakFallbackRoute(failedNode = null) {
  const disconnectNodes = [
    analyserNode, nightModeCompressor, nightModeCompressorMakeupGain, limiter,
    limiterMakeupGain, safetyCeilingPreGain, safetyCeilingShaper, safetyCeilingPostGain,
    peakLimiterAttenuationGain, failedNode, nightModeAttenuationGain, outputProtectionAnalyserNode
  ];
  for (const node of disconnectNodes) {
    if (node && typeof node.disconnect === 'function') {
      try { node.disconnect(); } catch (_) {}
    }
  }
  if (!analyserNode || !audioContext?.destination) throw new Error('Emergency sample-peak fallback has no output source.');
  let tail = analyserNode;
  let clipGuardConnected = false;
  if (nightModeEnabled && nightModeCompressor && nightModeCompressorMakeupGain) {
    tail.connect(nightModeCompressor);
    nightModeCompressor.connect(nightModeCompressorMakeupGain);
    tail = nightModeCompressorMakeupGain;
  }
  if (safetyCeilingPreGain && safetyCeilingShaper && safetyCeilingPostGain) {
    tail.connect(safetyCeilingPreGain);
    safetyCeilingPreGain.connect(safetyCeilingShaper);
    safetyCeilingShaper.connect(safetyCeilingPostGain);
    tail = safetyCeilingPostGain;
    clipGuardConnected = true;
  } else if (safetyCeilingShaper) {
    tail.connect(safetyCeilingShaper);
    tail = safetyCeilingShaper;
    clipGuardConnected = true;
  }
  if (peakLimiterAttenuationGain) {
    peakLimiterAttenuationGain.gain.setTargetAtTime(getPeakLimiterOutputGain(peakLimiterEnabled), audioContext.currentTime, 0.08);
    tail.connect(peakLimiterAttenuationGain);
    tail = peakLimiterAttenuationGain;
  }
  if (nightModeAttenuationGain) {
    tail.connect(nightModeAttenuationGain);
    tail = nightModeAttenuationGain;
  }
  if (outputProtectionAnalyserNode) {
    tail.connect(outputProtectionAnalyserNode);
    outputProtectionAnalyserNode.connect(audioContext.destination);
  } else {
    tail.connect(audioContext.destination);
  }
  samplePeakProtectionRoutingActive = clipGuardConnected;
  loudnessConnectedSourceNode = null;
  try { connectLoudnessMeterSource(); } catch (_) {}
  return true;
}

// True Peak failure is not silent: remove the failed worklet, rebuild the normal
// graph without it (Clip Guard remains active), and use a minimal sample-peak route
// if that rebuild throws for any reason.
function handleTruePeakLimiterProcessorError(failedNode = truePeakLimiterNode) {
  if (!failedNode || failedNode !== truePeakLimiterNode) return false;
  truePeakLimiterNode = null;
  truePeakLimiterStatus = 'runtime-error';
  truePeakLimiterReductionDb = 0;
  try { failedNode.port.onmessage = null; failedNode.port.close(); } catch (_) {}
  try { failedNode.disconnect(); } catch (_) {}
  try {
    if (!audioContext || !analyserNode || !limiter) throw new Error('Required limiter graph nodes are missing.');
    applyLimiterRouting();
  } catch (rebuildError) {
    console.error('True Peak failed and the normal fallback graph could not be rebuilt:', errorMessage(rebuildError));
    try { connectSamplePeakFallbackRoute(failedNode); }
    catch (fallbackError) { console.error('Emergency Clip Guard routing failed:', errorMessage(fallbackError)); }
  }
  console.error('True Peak Limiter AudioWorklet processor crashed; sample-peak Clip Guard remains the active fallback.');
  publishProtectionStatus(true);
  return true;
}

// Run a quiet self-test through the active captured-tab processing graph. The
// programme input is briefly detached and replaced with a -20 dBFS RMS calibration
// tone; the final analyser is routed through a zero-gain sink during the test, so the
// tone is measured after protection but is never played through the user's speakers.
async function runActiveGraphSelfCalibration() {
  if (activeGraphCalibration) return { success: false, error: 'A calibration is already running.' };
  if (!currentStream || !audioContext || audioContext.state === 'closed' || !sourceNode || !rumbleFilter ||
      !abProcessedGain || !abDryGain || !outputProtectionAnalyserNode || !audioContext.destination) {
    return { success: false, error: 'Start audio capture before running self-calibration.' };
  }
  if (currentMuted || currentVolume <= 0) {
    return { success: false, error: 'Unmute audio and set a non-zero volume before calibration.' };
  }

  const context = audioContext;
  const token = { cancelled: false };
  activeGraphCalibration = token;
  const previousAbMode = abMode;
  const previousProcessedGain = Number.isFinite(abProcessedGain.gain.value) ? abProcessedGain.gain.value : (abMode === 'processed' ? 1 : 0);
  const previousDryGain = Number.isFinite(abDryGain.gain.value) ? abDryGain.gain.value : (abMode === 'original' ? 1 : 0);
  const previousOutputBuffer = outputProtectionTimeDomainBuffer;
  const now = context.currentTime;
  let oscillator = null;
  let toneGain = null;
  let muteSink = null;
  let sourceEdgeDetached = false;
  let outputEdgeDetached = false;
  const setRamp = (param, value, at, duration = 0.015) => {
    if (!param) return;
    const current = Number.isFinite(param.value) ? param.value : value;
    if (typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(at);
    if (typeof param.setValueAtTime === 'function') param.setValueAtTime(current, at);
    if (typeof param.linearRampToValueAtTime === 'function') param.linearRampToValueAtTime(value, at + duration);
    else param.value = value;
  };
  const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
  try {
    // Isolate only the programme-processing edge. Other capture analysis taps remain alive.
    sourceNode.disconnect(rumbleFilter);
    sourceEdgeDetached = true;
    setRamp(abDryGain.gain, 0, now);
    setRamp(abProcessedGain.gain, 1, now);
    abMode = 'processed';

    // Keep the final meter attached, but silence its destination edge for this test.
    muteSink = context.createGain();
    muteSink.gain.setValueAtTime(0, now);
    outputProtectionAnalyserNode.disconnect(context.destination);
    outputEdgeDetached = true;
    outputProtectionAnalyserNode.connect(muteSink);
    muteSink.connect(context.destination);

    toneGain = context.createGain();
    toneGain.gain.setValueAtTime(0.0001, now);
    toneGain.gain.linearRampToValueAtTime(Math.SQRT2 * 0.1, now + 0.06); // -20 dBFS RMS.
    toneGain.gain.setValueAtTime(Math.SQRT2 * 0.1, now + 0.90);
    toneGain.gain.linearRampToValueAtTime(0.0001, now + 0.98);
    oscillator = context.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(997, now);
    oscillator.connect(toneGain);
    toneGain.connect(rumbleFilter);
    oscillator.start(now + 0.02);
    oscillator.stop(now + 1.0);

    await wait(360);
    if (token.cancelled || audioContext !== context || context.state === 'closed') {
      return { success: false, cancelled: true, error: 'Calibration was interrupted because audio capture stopped.' };
    }

    const measurementBuffer = new Float32Array(outputProtectionAnalyserNode.fftSize || 4096);
    let sumSquares = 0;
    let measuredSamples = 0;
    let peak = 0;
    for (let windowIndex = 0; windowIndex < 5; windowIndex += 1) {
      if (token.cancelled || audioContext !== context || context.state === 'closed') {
        return { success: false, cancelled: true, error: 'Calibration was interrupted because audio capture stopped.' };
      }
      outputProtectionAnalyserNode.getFloatTimeDomainData(measurementBuffer);
      for (let index = 0; index < measurementBuffer.length; index += 1) {
        const sample = Number.isFinite(measurementBuffer[index]) ? measurementBuffer[index] : 0;
        sumSquares += sample * sample;
        measuredSamples += 1;
        peak = Math.max(peak, Math.abs(sample));
      }
      await wait(45);
    }
    const rms = Math.sqrt(sumSquares / Math.max(1, measuredSamples));
    const outputRmsDbfs = rms > 1e-9 ? 20 * Math.log10(rms) : -100;
    const outputPeakDbfs = peak > 1e-9 ? 20 * Math.log10(peak) : -100;
    if (!Number.isFinite(outputRmsDbfs) || !Number.isFinite(outputPeakDbfs) || peak <= 1e-8) {
      return { success: false, error: 'The output meter did not receive the calibration signal. Check the audio graph and try again.' };
    }
    return {
      success: true,
      inputRmsDbfs: -20,
      outputRmsDbfs: Math.max(-100, Math.min(12, outputRmsDbfs)),
      gainDeltaDb: Math.max(-60, Math.min(24, outputRmsDbfs + 20)),
      outputPeakDbfs: Math.max(-100, Math.min(12, outputPeakDbfs)),
      sampleRate: context.sampleRate,
      frequencyHz: 997,
      measurementPoint: 'post-protection Web Audio graph; before operating-system output, codec and DAC'
    };
  } catch (error) {
    return { success: false, error: errorMessage(error) };
  } finally {
    if (oscillator) {
      try { oscillator.stop(); } catch (_) {}
      try { oscillator.disconnect(); } catch (_) {}
    }
    if (toneGain) { try { toneGain.disconnect(); } catch (_) {} }
    if (muteSink) { try { muteSink.disconnect(); } catch (_) {} }
    if (audioContext === context && context.state !== 'closed') {
      if (sourceEdgeDetached) {
        try { sourceNode.connect(rumbleFilter); } catch (error) { console.warn('Could not restore captured programme route after calibration:', errorMessage(error)); }
      }
      if (outputEdgeDetached) {
        try { outputProtectionAnalyserNode.disconnect(muteSink); } catch (_) {}
        try { outputProtectionAnalyserNode.connect(context.destination); } catch (error) { console.warn('Could not restore output route after calibration:', errorMessage(error)); }
      }
      const restoreAt = context.currentTime;
      setRamp(abProcessedGain.gain, previousProcessedGain, restoreAt);
      setRamp(abDryGain.gain, previousDryGain, restoreAt);
      abMode = previousAbMode;
    }
    outputProtectionTimeDomainBuffer = previousOutputBuffer;
    if (activeGraphCalibration === token) activeGraphCalibration = null;
  }
}

// EN: This listener accepts control messages only from the extension service worker, never from a page.
// RU: Обработчик принимает управляющие сообщения только от фонового процесса расширения, не от веб-страницы.
// UK: Обробник приймає керувальні повідомлення лише від фонового процесу розширення, а не від вебсторінки.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Accept audio-graph commands only from this extension's service worker.
  // A page/content script must not be able to stop capture or manipulate gain.
  if (!sender || sender.id !== chrome.runtime.id ||
      sender.url !== chrome.runtime.getURL('background.js')) return;
  if (!message || message.target !== 'offscreen') return;

  if (message.type === 'START_CAPTURE') {
    const meterKeys = ['rms', 'peak', 'lufsM', 'lufsS', 'lufsI', 'lra', 'truePeak'];
    if (message.meterAnalysisFlags !== undefined && (!message.meterAnalysisFlags || typeof message.meterAnalysisFlags !== 'object' || Array.isArray(message.meterAnalysisFlags) || meterKeys.some((key) => typeof message.meterAnalysisFlags[key] !== 'boolean'))) {
      sendResponse({ success: false, error: 'Invalid meter analysis settings.' });
      return false;
    }
    if (typeof message.streamId !== 'string' || message.streamId.length === 0 || message.streamId.length > 1024 || !Number.isInteger(message.tabId) || message.tabId < 0 ||
        (message.autoGenreEnabled !== undefined && typeof message.autoGenreEnabled !== 'boolean') ||
        (message.sourceTitle !== undefined && typeof message.sourceTitle !== 'string') ||
        (message.sourceTrackId !== undefined && (typeof message.sourceTrackId !== 'string' || message.sourceTrackId.length > 280)) ||
        (message.sourceGenreHints !== undefined && (!Array.isArray(message.sourceGenreHints) || message.sourceGenreHints.length > 24 ||
          !message.sourceGenreHints.every((hint) => typeof hint === 'string' && hint.length <= 100))) ||
        (message.bassManualOverride !== undefined && typeof message.bassManualOverride !== 'boolean') ||
        (message.voiceManualOverride !== undefined && typeof message.voiceManualOverride !== 'boolean') ||
        (message.outputDeviceId !== undefined && (typeof message.outputDeviceId !== 'string' || message.outputDeviceId.length < 1 || message.outputDeviceId.length > 512))) {
      sendResponse({ success: false, error: 'Invalid capture request.' });
      return false;
    }
    startCapture(
      message.streamId,
      message.tabId,
      typeof message.sourceTitle === 'string' ? message.sourceTitle.slice(0, 500) : '',
      message.autoGenreEnabled !== false,
      typeof message.sourceTrackId === 'string' ? message.sourceTrackId.slice(0, 280) : '',
      message.bassManualOverride === true,
      message.voiceManualOverride === true,
      Array.isArray(message.sourceGenreHints) ? message.sourceGenreHints.slice(0, 24) : [],
      typeof message.outputDeviceId === 'string' ? message.outputDeviceId : 'default',
      message.meterAnalysisFlags
    ).then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'METER_ANALYSIS_SETTINGS') {
    const flags = message.flags;
    const keys = ['rms', 'peak', 'lufsM', 'lufsS', 'lufsI', 'lra', 'truePeak'];
    if (!flags || typeof flags !== 'object' || keys.some((key) => typeof flags[key] !== 'boolean')) {
      sendResponse({ success: false, error: 'Invalid meter analysis flags.' });
      return false;
    }
    meterAnalysisFlags = Object.fromEntries(keys.map((key) => [key, flags[key]]));
    applyMeterAnalysisFlags();
    sendResponse({ success: true, activeAnalysis: Boolean(meterAnalysisFlags.lufsM || meterAnalysisFlags.lufsS || meterAnalysisFlags.lufsI || meterAnalysisFlags.lra || meterAnalysisFlags.truePeak) });
    return false;
  }

  if (message.type === 'RESET_AUDIO_PEAK_HOLD') {
    if (loudnessMeterNode && loudnessMeterNode.port) {
      loudnessMeterNode.port.postMessage({ type: 'RESET_PEAK_HOLD' });
    }
    loudnessMetrics.truePeakHoldDbtp = null;
    publishLoudnessMetrics(true);
    sendResponse({ success: true, active: Boolean(currentStream && audioContext) });
    return false;
  }

  if (message.type === 'SET_AB_MODE') {
    if (message.mode !== 'processed' && message.mode !== 'original') {
      sendResponse({ success: false, error: 'Invalid A/B mode.' });
      return false;
    }
    sendResponse(setAbMode(message.mode));
    return false;
  }

  if (message.type === 'SET_AUDIO_OUTPUT_DEVICE') {
    if (typeof message.deviceId !== 'string' || message.deviceId.length < 1 || message.deviceId.length > 512) {
      sendResponse({ success: false, error: 'Invalid audio output device ID.' });
      return false;
    }
    preferredAudioOutputDeviceId = message.deviceId;
    setAudioOutputDevice(message.deviceId).then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error), applied: false })
    );
    return true;
  }

  if (message.type === 'SET_PROCESSED_OUTPUT_BOOST') {
    const rawBoostDb = Number(message.boostDb);
    if (!Number.isFinite(rawBoostDb) || rawBoostDb < 0 || rawBoostDb > PROCESSED_OUTPUT_BOOST_MAX_DB || Math.round(rawBoostDb * 2) !== rawBoostDb * 2) {
      sendResponse({ success: false, error: 'Invalid processed output boost value.' });
      return false;
    }
    if (message.mode !== undefined && !['auto', 'manual'].includes(message.mode)) {
      sendResponse({ success: false, error: 'Invalid processed output boost mode.' });
      return false;
    }
    sendResponse(setProcessedOutputBoost(rawBoostDb, message.mode));
    return false;
  }

  if (message.type === 'UPDATE_VOLUME') {
    const normalizedMessage = VCPValidation.normalizeAudioSettingsMessage(message);
    if (!normalizedMessage || !VCPValidation.isValidAudioSettingsMessage(normalizedMessage)) {
      sendResponse({ success: false, error: 'Invalid audio settings.' });
      return false;
    }
    message = normalizedMessage;
    voiceDynamicsScene = ['music', 'movies', 'games', 'podcasts'].includes(message.voiceDynamicsScene)
      ? message.voiceDynamicsScene : '';
    updateAudioSettings(
      message.volume,
      message.muted,
      message.bassBoostEnabled,
      message.bassBoostDb,
      message.voiceBoostEnabled,
      message.voiceBoostDb,
      message.peakLimiterEnabled,
      message.nightModeEnabled,
      message.bassManualOverride,
      message.voiceManualOverride,
      message.equalizerEnabled,
      message.equalizerBands,
      message.equalizerAuto,
      message.compressorEnabled,
      message.compressorStrength,
      message.parametricEqEnabled,
      message.parametricEqMode,
      message.parametricEqBands,
      message.parametricEqAuto,
      message.deviceTuningType,
      message.deviceTuningStrength,
      message.deviceCalibrationProfile,
      message.parametricEqPreampDb,
      message.protectionMode,
      message.stereoWidth,
      message.crossfeedEnabled,
      message.crossfeedAmount,
      message.bassEnhancerEnabled,
      message.bassEnhancerAmount,
      message.spatialEnabled,
      message.spatialAmount,
      message.bassToneMode,
      message.voiceToneMode,
      message.voiceDeEsserAmount,
      message.voiceCompressionAmount,
      message.voiceDetectorSensitivity,
      message.voiceDeEsserEnabled,
      message.voiceCompressionEnabled,
      message.voiceDetectorEnabled,
      message.voiceDynamicsMode,
      message.advancedControlModes
    );
    sendResponse({ success: true });
    return false;
  }

  if (message.type === 'STOP_CAPTURE') {
    // Do not acknowledge STOP until tracks are stopped and AudioContext.close() settles.
    let cleanupPromise;
    try {
      cleanupPromise = stopCapture();
    } catch (error) {
      console.warn('Could not begin stopping audio capture:', errorMessage(error));
      sendResponse({ success: false, error: errorMessage(error) });
      return false;
    }
    Promise.resolve(cleanupPromise).then(
      () => sendResponse({ success: true }),
      (error) => {
        console.warn('Could not finish stopping audio capture:', errorMessage(error));
        sendResponse({ success: false, error: errorMessage(error) });
      }
    );
    return true;
  }

  if (message.type === 'AUTO_GENRE_SETTINGS') {
    if (typeof message.enabled !== 'boolean' || (message.title !== undefined && (typeof message.title !== 'string' || message.title.length > 500)) || (message.trackId !== undefined && (typeof message.trackId !== 'string' || message.trackId.length > 280))) {
      sendResponse({ success: false, error: 'Invalid auto genre setting.' });
      return false;
    }
    const nextTitle = typeof message.title === 'string' && message.title.length <= 500
      ? message.title : currentSourceTitle;
    const nextTrackId = typeof message.trackId === 'string' && message.trackId.length <= 280
      ? message.trackId : undefined;
    const trackIdChanged = typeof nextTrackId === 'string' && nextTrackId.length > 0 && nextTrackId !== currentSourceTrackId;
    if (nextTitle !== currentSourceTitle || trackIdChanged) {
      updateAutoGenreSourceMetadata(nextTitle, nextTrackId);
    }
    setAutoGenreEnabled(message.enabled);
    sendResponse({ success: true, enabled: autoGenreEnabled, genre: currentAutoGenre });
    return false;
  }

  if (message.type === 'SET_SOURCE_METADATA') {
    if (typeof message.title !== 'string' || message.title.length > 500 ||
        (message.trackId !== undefined && (typeof message.trackId !== 'string' || message.trackId.length > 280))) {
      sendResponse({ success: false, error: 'Invalid source metadata.' });
      return false;
    }
    if (message.genreHints !== undefined && (!Array.isArray(message.genreHints) || message.genreHints.length > 24 ||
        !message.genreHints.every((hint) => typeof hint === 'string' && hint.length <= 100))) {
      sendResponse({ success: false, error: 'Invalid genre hints.' });
      return false;
    }
    updateAutoGenreSourceMetadata(
      message.title,
      typeof message.trackId === 'string' ? message.trackId : undefined,
      Array.isArray(message.genreHints) ? message.genreHints : undefined
    );
    sendResponse({ success: true });
    return false;
  }

  if (message.type === 'RUN_ACTIVE_GRAPH_SELF_CALIBRATION') {
    runActiveGraphSelfCalibration().then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'GET_CAPTURE_STATUS') {
    const audioTracks = currentStream ? currentStream.getAudioTracks() : [];
    const hasLiveAudio = audioTracks.some((track) => track.readyState === 'live');
    sendResponse({
      success: true,
      active: Boolean(currentStream && hasLiveAudio && Number.isInteger(currentTabId)),
      tabId: currentStream && hasLiveAudio && Number.isInteger(currentTabId) ? currentTabId : null,
      sourceTitle: currentSourceTitle,
      sourceTrackId: currentSourceTrackId,
      audioContextState: audioContext && typeof audioContext.state === 'string' ? audioContext.state : 'closed',
      audioContextRecovery: { attempts: audioContextRecoveryAttempts, pending: Boolean(audioContextRecoveryTimer || audioContextRecoveryPromise), lastError: audioContextRecoveryLastError.slice(0, 180) },
      adaptiveClipGuard: { ...adaptiveClipGuardProfile },
      sampleRate: audioContext && Number.isFinite(audioContext.sampleRate) ? audioContext.sampleRate : null,
      baseLatency: audioContext && Number.isFinite(audioContext.baseLatency) ? audioContext.baseLatency : null,
      outputLatency: audioContext && Number.isFinite(audioContext.outputLatency) ? audioContext.outputLatency : null,
      processingLatencyMs: audioContext && Number.isFinite(audioContext.baseLatency)
        ? Math.max(0, (audioContext.baseLatency + (Number.isFinite(audioContext.outputLatency) ? audioContext.outputLatency : 0)) * 1000) : null,
      abMode,
      abLevelMatchEnabled,
      abLevelMatchReady,
      abLevelMatchDb: abLevelMatchReady ? Math.round(abLevelMatchDb * 10) / 10 : null,
      abLevelMatchLimitDb: AB_LEVEL_MATCH_LIMIT_DB,
      processedOutputBoostDb,
      processedOutputBoostMode,
      processedOutputBoostLinearGain: getProcessedOutputBoostGain(processedOutputBoostMode === 'manual' ? processedOutputBoostDb : 0),
      clippingActive: Boolean(currentStream && Date.now() < clippingHoldUntil),
      outputProtectionAnalyser: Boolean(outputProtectionAnalyserNode),
      highGainRisk: Boolean(currentStream && isExcessiveGainRisk()),
      masterMuted: Boolean(currentMuted || currentVolume <= 0),
      lastPeakSample,
      audioSignalChecked: Boolean(currentStream && captureStartedAt && Date.now() - captureStartedAt >= 5000),
      audioSignalActive: Boolean(currentStream && lastSignalDetectedAt && Date.now() - lastSignalDetectedAt < 1800),
      lastSignalAgeMs: lastSignalDetectedAt ? Math.max(0, Date.now() - lastSignalDetectedAt) : null,
      audioTrackCount: audioTracks.length,
      liveAudioTrackCount: audioTracks.filter((track) => track.readyState === 'live').length,
      mutedAudioTrackCount: audioTracks.filter((track) => track.muted === true).length,
      visualizerActive: Boolean(visualizerEnabled && currentStream && hasLiveAudio),
      audioTrackStates: audioTracks.map((track) => ({ readyState: track.readyState, muted: track.muted === true, enabled: track.enabled === true })),
      audioGraph: {
        source: Boolean(sourceNode),
        analyser: Boolean(analyserNode),
        compressor: Boolean(compressor),
        limiter: Boolean(limiter),
        clipGuard: Boolean(safetyCeilingShaper),
        peakLimiterOutputTrim: Boolean(peakLimiterAttenuationGain),
        nightModeOutputTrim: Boolean(nightModeAttenuationGain),
        loudnessNormalization: Boolean(loudnessNormalizationGain),
        masterGain: Boolean(gainNode),
        abProcessedBranch: Boolean(abProcessedGain),
        abOriginalBranch: Boolean(abDryGain),
        abLevelMatchGain: Boolean(abLevelMatchGain),
        processedOutputBoostGain: Boolean(abProcessedBoostGain),
        abProcessedAnalyser: Boolean(abProcessedAnalyserNode),
        stereoWidth: Boolean(stereoWidthSplitter && stereoWidthMerger),
        crossfeed: Boolean(crossfeedSplitter && crossfeedMerger),
        bassEnhancer: Boolean(bassEnhancerFilter && bassEnhancerShaper),
        spatial: Boolean(spatialConvolver && spatialMixGain),
        loudnessWorklet: Boolean(loudnessMeterNode && loudnessMeterAvailable),
        meterAnalysisActive: Boolean(meterAnalysisFlags.lufsM || meterAnalysisFlags.lufsS || meterAnalysisFlags.lufsI || meterAnalysisFlags.lra || meterAnalysisFlags.truePeak),
        meterAnalysisFlags: { ...meterAnalysisFlags },
        meterOutputConnected: loudnessMeterOutputConnected,
        voiceDynamics: Boolean(voiceDynamicsNode),
        voiceDynamicsActive: Boolean(voiceDynamicsNode && voiceDynamicsConnected),
        voiceDynamicsStatus,
        truePeakLimiter: Boolean(truePeakLimiterNode),
        truePeakLimiterStatus,
        samplePeakProtectionActive: samplePeakProtectionRoutingActive
      },
      loudnessMeterAvailable,
      loudnessLastUpdateAgeMs: lastLoudnessWorkletMessageAt ? Math.max(0, Date.now() - lastLoudnessWorkletMessageAt) : null,
      preferredAudioOutputDeviceId,
      activeAudioOutputDeviceId,
      audioOutputDeviceSupported,
      audioOutputFallbackActive
    });
    return false;
  }

  if (message.type === 'AB_WAVEFORM_CONTROL') {
    if (typeof message.enabled !== 'boolean') {
      sendResponse({ success: false, error: 'Invalid A/B waveform state.' });
      return false;
    }
    if (message.enabled && currentStream && genreAnalyserNode && abProcessedAnalyserNode) {
      abWaveformSamplingEnabled = true;
      abWaveformLastHeartbeatAt = Date.now();
      startAbWaveformLoop();
    } else {
      stopAbWaveformLoop(true);
    }
    sendResponse({ success: true, active: abWaveformSamplingEnabled && Boolean(currentStream) });
    return false;
  }

  if (message.type === 'AB_WAVEFORM_HEARTBEAT') {
    if (abWaveformSamplingEnabled && currentStream) abWaveformLastHeartbeatAt = Date.now();
    sendResponse({ success: true, active: abWaveformSamplingEnabled && Boolean(currentStream) });
    return false;
  }

  if (message.type === 'VISUALIZER_SETTINGS') {
    const sampleIntervalMs = message.sampleIntervalMs === undefined ? 66 : message.sampleIntervalMs;
    if (![24, 36, 48, 64, 96].includes(message.bandCount) || ![33, 66, 200].includes(sampleIntervalMs)) {
      sendResponse({ success: false, error: 'Invalid visualizer settings.' });
      return false;
    }
    spectrumBandCount = message.bandCount;
    if (spectrumSampleIntervalMs !== sampleIntervalMs) {
      spectrumSampleIntervalMs = sampleIntervalMs;
      const wasEnabled = visualizerEnabled;
      stopSpectrumLoop();
      if (wasEnabled) startSpectrumLoop();
    }
    sendResponse({ success: true, bandCount: spectrumBandCount, sampleIntervalMs: spectrumSampleIntervalMs });
    return false;
  }

  if (message.type === 'VISUALIZER_HANDOFF') {
    if (!visualizerEnabled || !currentStream || !analyserNode) {
      sendResponse({ success: false, active: false });
      return false;
    }
    const graceMs = Math.max(1000, Math.min(15000, Number(message.graceMs) || 12000));
    visualizerHandoffUntil = Date.now() + graceMs;
    sendResponse({ success: true, active: true, graceMs });
    return false;
  }

  if (message.type === 'VISUALIZER_CONTROL') {
    if (typeof message.enabled !== 'boolean') {
      sendResponse({ success: false, error: 'Invalid visualizer state.' });
      return false;
    }
    visualizerEnabled = message.enabled;
    visualizerHandoffUntil = 0;
    visualizerLastHeartbeatAt = visualizerEnabled ? Date.now() : 0;
    if (visualizerEnabled) startSpectrumLoop();
    else stopSpectrumLoop();
    sendResponse({ success: true, active: Boolean(currentStream && analyserNode) });
    return false;
  }

  if (message.type === 'VISUALIZER_HEARTBEAT') {
    if (visualizerEnabled && currentStream) {
      visualizerLastHeartbeatAt = Date.now();
      visualizerHandoffUntil = 0;
    }
    sendResponse({ success: true, active: visualizerEnabled && Boolean(currentStream) });
    return false;
  }
});

// EN: Routes the offscreen Web Audio graph to an explicitly user-authorized output.
// RU: Переключает offscreen-аудиограф на аудиовыход, разрешённый самим пользователем.
// UK: Перемикає offscreen-аудіограф на аудіовихід, дозволений самим користувачем.
async function setAudioOutputDevice(deviceId) {
  const nextId = typeof deviceId === 'string' && deviceId.length > 0 && deviceId.length <= 512 ? deviceId : 'default';
  preferredAudioOutputDeviceId = nextId;
  audioOutputDeviceSupported = Boolean(audioContext && typeof audioContext.setSinkId === 'function') ||
    (typeof AudioContext !== 'undefined' && typeof AudioContext.prototype.setSinkId === 'function');
  if (!audioContext || audioContext.state === 'closed') {
    const isDefault = nextId === 'default';
    return { success: true, applied: isDefault, pending: !isDefault, supported: isDefault || audioOutputDeviceSupported, deviceId: nextId };
  }
  if (nextId !== 'default' && typeof audioContext.setSinkId !== 'function') {
    audioOutputFallbackActive = true;
    activeAudioOutputDeviceId = 'default';
    return { success: true, applied: false, pending: false, supported: false, deviceId: nextId };
  }
  try {
    if (typeof audioContext.setSinkId === 'function') {
      await audioContext.setSinkId(nextId === 'default' ? '' : nextId);
    } else if (nextId !== 'default') {
      audioOutputFallbackActive = true;
      activeAudioOutputDeviceId = 'default';
      return { success: true, applied: false, pending: false, supported: false, deviceId: nextId };
    }
    activeAudioOutputDeviceId = nextId;
    audioOutputFallbackActive = false;
    return { success: true, applied: true, pending: false, supported: true, deviceId: nextId };
  } catch (error) {
    // Never stop playback because a selected Bluetooth/USB output disappeared or lost permission.
    audioOutputFallbackActive = true;
    activeAudioOutputDeviceId = 'default';
    try {
      if (typeof audioContext.setSinkId === 'function') await audioContext.setSinkId('');
    } catch (_) {}
    return {
      success: true,
      applied: false,
      pending: false,
      supported: true,
      fallback: true,
      deviceId: nextId,
      errorName: error && typeof error.name === 'string' ? error.name.slice(0, 60) : 'OutputSwitchError'
    };
  }
}

async function enumerateAudioOutputsWithTimeout(timeoutMs = 3500) {
  const mediaDevices = navigator.mediaDevices;
  if (!mediaDevices || typeof mediaDevices.enumerateDevices !== 'function') return [];
  let timeoutId = 0;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      const error = new Error('Audio output enumeration timed out.');
      error.name = 'TimeoutError';
      reject(error);
    }, Math.max(500, Math.min(8000, Number(timeoutMs) || 3500)));
  });
  try {
    const outputs = await Promise.race([Promise.resolve().then(() => mediaDevices.enumerateDevices()), timeout]);
    return Array.isArray(outputs) ? outputs : [];
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

// A disconnected selected device falls back to the OS default without deleting its profile.
// When it returns, the offscreen graph automatically restores the user's preferred route.
if (navigator.mediaDevices && typeof navigator.mediaDevices.addEventListener === 'function') {
  navigator.mediaDevices.addEventListener('devicechange', async () => {
    if (!audioContext || audioContext.state === 'closed' || preferredAudioOutputDeviceId === 'default') return;
    try {
      const outputs = await enumerateAudioOutputsWithTimeout(3500);
      const isAvailable = outputs.some((item) => item && item.kind === 'audiooutput' && item.deviceId === preferredAudioOutputDeviceId);
      const exposesNonDefaultOutputs = outputs.some((item) => item && item.kind === 'audiooutput' && item.deviceId && item.deviceId !== 'default');
      if (isAvailable || !exposesNonDefaultOutputs) {
        // A permission-filtered Edge list may contain only "default" even while a saved sink is usable.
        // Try the sink directly; setAudioOutputDevice() falls back safely if the ID is invalid or revoked.
        await setAudioOutputDevice(preferredAudioOutputDeviceId);
      } else {
        audioOutputFallbackActive = true;
        if (typeof audioContext.setSinkId === 'function') {
          await audioContext.setSinkId('').catch(() => {});
        }
        activeAudioOutputDeviceId = 'default';
      }
    } catch (error) {
      console.debug('Audio output reconnection check failed:', errorMessage(error));
    }
  });
}

// EN: Disconnect every node/timer and close the AudioContext; retain the user's AUTO/MANUAL choices.
// RU: Отключает узлы и таймеры, закрывает AudioContext и сохраняет пользовательские режимы AUTO/РУЧНОЙ.
// UK: Від'єднує вузли й таймери, закриває AudioContext і зберігає режими користувача AUTO/РУЧНИЙ.
function stopCapture() {
  if (activeGraphCalibration) activeGraphCalibration.cancelled = true;
  if (audioContextRecoveryTimer) { clearTimeout(audioContextRecoveryTimer); audioContextRecoveryTimer = null; }
  audioContextRecoveryPromise = null;
  audioContextRecoveryAttempts = 0;
  audioContextRecoveryLastError = '';
  stopAbWaveformLoop(true);
  stopSpectrumLoop();
  stopAutoGenreLoop();
  if (abLevelMatchTimer) {
    clearInterval(abLevelMatchTimer);
    abLevelMatchTimer = null;
  }
  if (protectionTimer) {
    clearInterval(protectionTimer);
    protectionTimer = null;
  }
  clippingHoldUntil = 0;
  lastPeakSample = 0;
  lastSignalDetectedAt = 0;
  captureStartedAt = 0;
  lastAudioQualityHistorySampleAt = 0;
  timeDomainBuffer = null;
  visualizerEnabled = false;
  visualizerLastHeartbeatAt = 0;
  visualizerHandoffUntil = 0;
  [sourceNode, rumbleFilter, bassBoostFilter, bassContourFilter, bassEnhancerFilter, bassEnhancerShaper, bassEnhancerWetGain, bassEnhancerMixGain,
    stereoWidthSplitter, stereoWidthMerger, ...stereoWidthMatrixGains,
    crossfeedSplitter, crossfeedMerger, ...crossfeedDirectGains, ...crossfeedFilters, ...crossfeedDelays, ...crossfeedSendGains,
    spatialConvolver, spatialWetGain, spatialMixGain, abProcessedGain, abDryGain, abLevelMatchGain, abProcessedBoostGain,
    abProcessedAnalyserNode, abProcessedAnalysisSinkGain,
    voiceBodyFilter, voicePresenceFilter, voiceSibilanceFilter, voiceDynamicsNode, ...graphicEqFilters, ...parametricEqFilters, ...deviceTuningFilters, deviceCalibrationPreamp,
    ...deviceCalibrationFilters, eqHeadroomGain, parametricEqPreampGain, gainNode, compressor, compressorMakeupGain, nightModeCompressor, nightModeCompressorMakeupGain, truePeakLimiterNode, limiter, limiterMakeupGain, safetyCeilingPreGain, safetyCeilingShaper, safetyCeilingPostGain, peakLimiterAttenuationGain,
    nightModeAttenuationGain, loudnessNormalizationGain, analyserNode, outputProtectionAnalyserNode, loudnessMeterNode, loudnessMeterSinkGain, genreAnalyserNode, genreAnalysisSinkGain].forEach((node) => {
    if (node) {
      try { node.disconnect(); } catch (_) {}
    }
  });
  sourceNode = null;
  rumbleFilter = null;
  bassBoostFilter = null;
  bassContourFilter = null;
  bassEnhancerFilter = null;
  bassEnhancerShaper = null;
  bassEnhancerWetGain = null;
  bassEnhancerMixGain = null;
  bassEnhancerCurveAmount = -1;
  stereoWidthSplitter = null;
  stereoWidthMerger = null;
  stereoWidthMatrixGains = [];
  crossfeedSplitter = null;
  crossfeedMerger = null;
  crossfeedDirectGains = [];
  crossfeedFilters = [];
  crossfeedDelays = [];
  crossfeedSendGains = [];
  spatialConvolver = null;
  spatialWetGain = null;
  spatialMixGain = null;
  abProcessedGain = null;
  abDryGain = null;
  abLevelMatchGain = null;
  abProcessedBoostGain = null;
  abProcessedAnalyserNode = null;
  abProcessedAnalysisSinkGain = null;
  abProcessedTimeDomainBuffer = null;
  abLevelMatchEnabled = false;
  abLevelMatchReady = false;
  abLevelMatchDb = 0;
  abMode = 'processed';
  voiceBodyFilter = null;
  voicePresenceFilter = null;
  voiceSibilanceFilter = null;
  voiceDynamicsNode = null;
  voiceDynamicsStatus = 'inactive';
  voiceDynamicsDownstreamNode = null;
  voiceDynamicsConnected = false;
  voiceDynamicsScene = '';
  graphicEqFilters = [];
  parametricEqFilters = [];
  deviceTuningFilters = [];
  deviceCalibrationFilters = [];
  deviceCalibrationPreamp = null;
  deviceCalibrationProfile = null;
  deviceCalibrationInputNode = null;
  deviceCalibrationRoutingActive = false;
  optionalDspRoutingSignature = '';
  optionalDspWidthOutputNode = null;
  optionalDspCrossfeedOutputNode = null;
  eqHeadroomGain = null;
  parametricEqPreampGain = null;
  gainNode = null;
  compressor = null;
  compressorMakeupGain = null;
  nightModeCompressor = null;
  nightModeCompressorMakeupGain = null;
  truePeakLimiterNode = null;
  truePeakLimiterStatus = 'inactive';
  truePeakLimiterReductionDb = 0;
  samplePeakProtectionRoutingActive = false;
  loudnessNormalizationGain = null;
  limiter = null;
  limiterMakeupGain = null;
  activeProgrammeMakeupTarget = null;
  activeLimiterMakeupTarget = null;
  safetyCeilingShaper = null;
  safetyCeilingPreGain = null;
  safetyCeilingPostGain = null;
  peakLimiterAttenuationGain = null;
  nightModeAttenuationGain = null;
  analyserNode = null;
  outputProtectionAnalyserNode = null;
  outputProtectionTimeDomainBuffer = null;
  loudnessMeterNode = null;
  loudnessMeterSinkGain = null;
  loudnessConnectedSourceNode = null;
  loudnessMeterAvailable = false;
  loudnessLastPublishAt = 0;
  loudnessMetrics = { momentaryLufs: null, shortTermLufs: null, integratedLufs: null, loudnessRange: null, truePeakDbtp: null, truePeakHoldDbtp: null, measurementDurationSeconds: 0 };
  loudnessNormalizationGainDb = 0;
  lastLoudnessWorkletMessageAt = 0;
  chrome.runtime.sendMessage({
    type: 'LOUDNESS_DATA', target: 'popup', active: false, available: false,
    momentaryLufs: null, shortTermLufs: null, integratedLufs: null, loudnessRange: null, truePeakDbtp: null, truePeakHoldDbtp: null, measurementDurationSeconds: 0
  }).catch(() => {});
  frequencyBuffer = null;
  genreAnalyserNode = null;
  genreAnalysisSinkGain = null;
  genreFrequencyBuffer = null;
  genreTimeDomainBuffer = null;

  if (currentStream) {
    currentStream.getTracks().forEach((track) => track.stop());
    currentStream = null;
  }
  // EN: Close the old context after disconnecting the graph so audio-device and DSP resources are released.
  //     startCapture awaits the close promise before creating a fresh context for the next stream.
  // RU: Закрываем старый AudioContext после отключения графа, чтобы освободить ресурсы аудио-устройства и DSP.
  //     startCapture ждёт завершения закрытия и только потом создаёт новый контекст для следующего потока.
  // UK: Закриваємо старий AudioContext після від'єднання графа, щоб звільнити ресурси аудіопристрою та DSP.
  //     startCapture очікує завершення закриття й лише потім створює новий контекст для наступного потоку.
  const contextToClose = audioContext;
  audioContext = null;
  if (contextToClose && contextToClose.state !== 'closed' && typeof contextToClose.close === 'function') {
    try {
      // Keep this promise until this exact close operation settles. A second stopCapture()
      // sees audioContext === null and must return the existing promise, not replace it.
      audioContextCleanupPromise = Promise.resolve(contextToClose.close()).catch((error) => {
        console.warn('Could not close audio context cleanly:', errorMessage(error));
      });
    } catch (error) {
      // EN: A synchronous close failure is logged; disconnected nodes and stopped tracks still allow cleanup.
      // RU: Синхронная ошибка close записывается в журнал; отсоединённые узлы и остановленные треки всё равно очищены.
      // UK: Синхронну помилку close записуємо в журнал; від'єднані вузли й зупинені треки все одно очищені.
      console.warn('Could not close audio context cleanly:', errorMessage(error));
      // Keep the existing cleanup promise: it may belong to an earlier close still in flight.
    }
  }
  currentTabId = null;
  // Never carry an old master gain/mute state into a new capture graph. The
  // background applies the user's current preferences after START_CAPTURE.
  currentVolume = 1;
  currentMuted = false;
  activeAudioOutputDeviceId = 'default';
  currentSourceTitle = '';
  currentSourceTrackId = '';
  currentSourceGenreHints = [];
  currentAutoGenreProfile = null;
  // Keep the user's AUTO/MANUAL preference across capture stop/start transitions.
  lastProtectionSignature = '';
  currentAutoGenre = null;
  currentAutoGenreConfidence = 0;
  currentAutoGenreSource = null;
  autoGenreSamples = [];
  genrePreviousSpectrum = null;
  autoGenreLastCandidate = null;
  autoGenreCandidateStreak = 0;
  publishProtectionStatus(true);
  publishAutoGenreStatus(true);
  return audioContextCleanupPromise;
}

// EN: Consume the single-use tab stream ID immediately, build one audible graph plus a silent source-analysis tap.
// RU: Сразу использует одноразовый stream ID, создаёт один слышимый аудиограф и отдельную беззвучную ветку анализа.
// UK: Одразу використовує одноразовий stream ID, створює один чутний аудіограф і окрему беззвучну гілку аналізу.
// Prefer interactive scheduling for media playback; use balanced only as a fallback.
function createPreferredAudioContext(AudioContextConstructor) {
  try { return new AudioContextConstructor({ latencyHint: 'interactive' }); }
  catch (_) { return new AudioContextConstructor({ latencyHint: 'balanced' }); }
}

function recordAudioEngineEvent(event, detail = '') {
  const payload = {
    type: 'AUDIO_ENGINE_EVENT', target: 'background', tabId: Number.isInteger(currentTabId) ? currentTabId : null,
    timestamp: Date.now(), event, state: audioContext && typeof audioContext.state === 'string' ? audioContext.state : 'closed',
    attempt: audioContextRecoveryAttempts, detail: String(detail || '').slice(0, 180)
  };
  chrome.runtime.sendMessage(payload).catch(() => {});
}

function summarizeRuntimeFailure(value) {
  if (typeof value === 'string') return value.slice(0, 180);
  if (value && typeof value === 'object') {
    const name = typeof value.name === 'string' ? value.name.slice(0, 48) : 'Error';
    const message = typeof value.message === 'string' ? value.message.slice(0, 130) : '';
    return `${name}${message ? `: ${message}` : ''}`.slice(0, 180);
  }
  return String(value ?? 'Unknown runtime failure').slice(0, 180);
}

// Persist only short error summaries, never stacks, page URLs, track metadata or audio payloads.
globalThis.addEventListener?.('error', (event) => {
  recordAudioEngineEvent('runtime-error', summarizeRuntimeFailure(event?.error || event?.message || 'Uncaught offscreen error'));
});
globalThis.addEventListener?.('unhandledrejection', (event) => {
  recordAudioEngineEvent('promise-rejection', summarizeRuntimeFailure(event?.reason || 'Unhandled offscreen promise rejection'));
});

function scheduleAudioContextRecovery(ownedContext, delayMs = 0) {
  if (!ownedContext || audioContext !== ownedContext || !currentStream || ownedContext.state !== 'suspended' ||
      audioContextRecoveryTimer || audioContextRecoveryPromise) return;
  if (audioContextRecoveryAttempts >= 4) {
    const failedTabId = currentTabId;
    recordAudioEngineEvent('recovery-exhausted', audioContextRecoveryLastError || 'resume did not restore running state');
    if (Number.isInteger(failedTabId)) {
      chrome.runtime.sendMessage({ type: 'AUDIO_ENGINE_FAULT', tabId: failedTabId, reason: 'audio-context-resume-failed' }).catch(() => {});
    }
    return;
  }
  audioContextRecoveryTimer = setTimeout(() => {
    audioContextRecoveryTimer = null;
    if (audioContext !== ownedContext || !currentStream || ownedContext.state !== 'suspended') return;
    audioContextRecoveryAttempts += 1;
    recordAudioEngineEvent('resume-attempt', 'attempting AudioContext.resume()');
    audioContextRecoveryPromise = Promise.resolve().then(() => ownedContext.resume()).then(() => {
      if (audioContext !== ownedContext || !currentStream) return;
      if (ownedContext.state === 'running') {
        // statechange owns the success event and counter reset; avoid duplicate log entries here.
        audioContextRecoveryAttempts = 0;
        audioContextRecoveryLastError = '';
        return;
      }
      audioContextRecoveryLastError = `resume resolved in state ${ownedContext.state}`;
    }).catch((error) => {
      audioContextRecoveryLastError = errorMessage(error).slice(0, 180);
      recordAudioEngineEvent('resume-failed', audioContextRecoveryLastError);
    }).finally(() => {
      audioContextRecoveryPromise = null;
      if (audioContext === ownedContext && currentStream && ownedContext.state === 'suspended') {
        const delay = typeof VCPRuntimeResilience !== 'undefined'
          ? VCPRuntimeResilience.getAudioContextRecoveryDelay(Math.max(0, audioContextRecoveryAttempts - 1))
          : [180, 500, 1200, 2600][Math.min(3, audioContextRecoveryAttempts - 1)];
        if (audioContextRecoveryAttempts < 4) scheduleAudioContextRecovery(ownedContext, delay);
        else scheduleAudioContextRecoveryExhaustion(ownedContext);
      }
    });
  }, Math.max(0, Math.min(5000, Number(delayMs) || 0)));
}

function scheduleAudioContextRecoveryExhaustion(ownedContext) {
  if (audioContext !== ownedContext || !currentStream || ownedContext.state !== 'suspended' || audioContextRecoveryTimer) return;
  audioContextRecoveryTimer = setTimeout(() => {
    audioContextRecoveryTimer = null;
    if (audioContext !== ownedContext || !currentStream || ownedContext.state !== 'suspended') return;
    const failedTabId = currentTabId;
    recordAudioEngineEvent('recovery-exhausted', audioContextRecoveryLastError || 'AudioContext remained suspended after four attempts');
    if (Number.isInteger(failedTabId)) {
      chrome.runtime.sendMessage({ type: 'AUDIO_ENGINE_FAULT', tabId: failedTabId, reason: 'audio-context-resume-failed' }).catch(() => {});
    }
  }, typeof VCPRuntimeResilience !== 'undefined' ? VCPRuntimeResilience.getAudioContextRecoveryDelay(3) : 2600);
}

async function startCapture(streamId, tabId, sourceTitle = '', enableAutoGenre = false, sourceTrackId = '', bassManualOverride = false, voiceManualOverride = false, sourceGenreHints = [], outputDeviceId = 'default', nextMeterAnalysisFlags = null) {
  await stopCapture();
  if (nextMeterAnalysisFlags && typeof nextMeterAnalysisFlags === 'object') {
    meterAnalysisFlags = { ...nextMeterAnalysisFlags };
  }
  currentSourceTitle = typeof sourceTitle === 'string' ? sourceTitle.slice(0, 500) : '';
  currentSourceTrackId = typeof sourceTrackId === 'string' ? sourceTrackId.slice(0, 280) : '';
  currentSourceGenreHints = Array.isArray(sourceGenreHints)
    ? sourceGenreHints.filter((hint) => typeof hint === 'string').slice(0, 24).map((hint) => hint.trim().slice(0, 100)).filter(Boolean)
    : [];
  currentAutoGenreProfile = null;
  loudnessMetrics = { momentaryLufs: null, shortTermLufs: null, integratedLufs: null, loudnessRange: null, truePeakDbtp: null, truePeakHoldDbtp: null, measurementDurationSeconds: 0 };
  loudnessNormalizationGainDb = 0;
  lastLoudnessWorkletMessageAt = 0;
  autoGenreEnabled = enableAutoGenre === true;
  autoGenreBassManualOverride = bassManualOverride === true;
  autoGenreVoiceManualOverride = voiceManualOverride === true;
  preferredAudioOutputDeviceId = typeof outputDeviceId === 'string' && outputDeviceId.length <= 512 ? outputDeviceId : 'default';
  audioOutputFallbackActive = false;

  if (typeof streamId !== 'string' || streamId.length === 0) {
    const error = new Error('Не получен streamId. Запрос захвата не был адресован offscreen-документу правильно.');
    console.error('Offscreen capture failed:', error.message);
    return { success: false, errorCode: 'offscreenStartError', error: error.message };
  }

  try {
    // Stream IDs are single-use and short-lived, so consume them immediately.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId
        }
      },
      video: false
    });

    currentStream = stream;
    currentTabId = Number.isInteger(tabId) ? tabId : null;
    captureStartedAt = Date.now();
  lastAudioQualityHistorySampleAt = 0;
    lastPeakSample = 0;
    lastSignalDetectedAt = 0;

    // If the tab closes or Chrome ends the captured track outside our control,
    // release the graph and timers even when the service worker has restarted.
    for (const track of stream.getTracks()) {
      track.addEventListener?.('ended', () => {
        if (currentStream === stream) {
          stopCapture().catch((error) => console.debug('Cleanup after audio track end failed:', errorMessage(error)));
        }
      }, { once: true });
    }

    if (!stream.getAudioTracks().length) {
      throw Object.assign(new Error('Браузер создал медиапоток без аудиодорожки.'), { code: 'captureNoAudioTrack' });
    }

    if (!audioContext || audioContext.state === 'closed') {
      audioContext = createPreferredAudioContext(AudioContext);
      const ownedAudioContext = audioContext;
      ownedAudioContext.addEventListener?.('statechange', () => {
        if (audioContext !== ownedAudioContext || !currentStream) return;
        if (ownedAudioContext.state === 'running') {
          if (audioContextRecoveryTimer) clearTimeout(audioContextRecoveryTimer);
          audioContextRecoveryTimer = null;
          if (audioContextRecoveryAttempts > 0) recordAudioEngineEvent('resume-succeeded', 'running');
          audioContextRecoveryAttempts = 0;
          audioContextRecoveryPromise = null;
          audioContextRecoveryLastError = '';
          return;
        }
        if (ownedAudioContext.state === 'suspended') {
          recordAudioEngineEvent('context-suspended', 'suspended');
          scheduleAudioContextRecovery(ownedAudioContext, 0);
          return;
        }
        // stopCapture() clears audioContext before its intentional close(), so only
        // a still-owned live stream is treated as an unexpected engine failure.
        if (ownedAudioContext.state !== 'closed') return;
        const failedTabId = currentTabId;
        recordAudioEngineEvent('context-closed', 'closed');
        console.error('AudioContext closed unexpectedly; stopping the captured stream.');
        stopCapture().catch((error) => console.warn('Cleanup after unexpected AudioContext closure failed:', errorMessage(error)));
        if (Number.isInteger(failedTabId)) {
          chrome.runtime.sendMessage({ type: 'AUDIO_ENGINE_FAULT', tabId: failedTabId, reason: 'audio-context-closed' }).catch(() => {});
        }
      });
    }
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }
    const outputRoute = await setAudioOutputDevice(preferredAudioOutputDeviceId);
    if (!outputRoute.applied && preferredAudioOutputDeviceId !== 'default') {
      console.warn('Preferred audio output could not be applied; system default remains active.', outputRoute.errorName || 'unsupported');
    }

    sourceNode = audioContext.createMediaStreamSource(stream);
    abLevelMatchEnabled = false;
    abLevelMatchReady = false;
    abLevelMatchDb = 0;

    // Analyze a silent parallel tap of the unprocessed source so track adaptation
    // measures the original music, not the EQ that the extension has already applied.
    genreAnalyserNode = audioContext.createAnalyser();
    // 4096 samples give useful resolution in the 30–250 Hz region without an excessive CPU cost.
    // Float dB bins are converted to linear power before calculating band-energy shares.
    genreAnalyserNode.fftSize = 4096;
    genreAnalyserNode.smoothingTimeConstant = 0.50;
    genreAnalyserNode.minDecibels = -100;
    genreAnalyserNode.maxDecibels = -18;
    genreFrequencyBuffer = new Float32Array(genreAnalyserNode.frequencyBinCount);
    genreTimeDomainBuffer = new Float32Array(genreAnalyserNode.fftSize);
    genreAnalysisSinkGain = audioContext.createGain();
    genreAnalysisSinkGain.gain.setValueAtTime(0, audioContext.currentTime);
    sourceNode.connect(genreAnalyserNode);
    // Keep the analysis branch rendered in every Chromium build without adding audible volume.
    // The zero-gain sink ensures analyser data continues to update even though this branch is silent.
    genreAnalyserNode.connect(genreAnalysisSinkGain);
    genreAnalysisSinkGain.connect(audioContext.destination);

    // Remove subsonic rumble while preserving audible deep bass.
    rumbleFilter = audioContext.createBiquadFilter();
    rumbleFilter.type = 'highpass';
    rumbleFilter.frequency.setValueAtTime(25, audioContext.currentTime);
    rumbleFilter.Q.setValueAtTime(-3.0103, audioContext.currentTime);

    // A low-shelf filter boosts bass without muddying the mids/highs.
    bassBoostFilter = audioContext.createBiquadFilter();
    bassBoostFilter.type = 'lowshelf';
    bassBoostFilter.frequency.setValueAtTime(105, audioContext.currentTime);
    bassBoostFilter.gain.setValueAtTime(0, audioContext.currentTime);

    bassContourFilter = audioContext.createBiquadFilter();
    bassContourFilter.type = 'peaking';
    bassContourFilter.frequency.setValueAtTime(64, audioContext.currentTime);
    bassContourFilter.Q.setValueAtTime(0.85, audioContext.currentTime);
    bassContourFilter.gain.setValueAtTime(0, audioContext.currentTime);

    // Voice clarity EQ: subtle lower-mid body plus presence; AUTO starts at +1 dB.
    // Higher levels are available manually but can make sibilants and consonants harsh.
    voiceBodyFilter = audioContext.createBiquadFilter();
    voiceBodyFilter.type = 'peaking';
    voiceBodyFilter.frequency.setValueAtTime(1250, audioContext.currentTime);
    voiceBodyFilter.Q.setValueAtTime(0.85, audioContext.currentTime);
    voiceBodyFilter.gain.setValueAtTime(0, audioContext.currentTime);

    voicePresenceFilter = audioContext.createBiquadFilter();
    voicePresenceFilter.type = 'peaking';
    voicePresenceFilter.frequency.setValueAtTime(2800, audioContext.currentTime);
    voicePresenceFilter.Q.setValueAtTime(0.95, audioContext.currentTime);
    voicePresenceFilter.gain.setValueAtTime(0, audioContext.currentTime);

    voiceSibilanceFilter = audioContext.createBiquadFilter();
    voiceSibilanceFilter.type = 'peaking';
    voiceSibilanceFilter.frequency.setValueAtTime(7200, audioContext.currentTime);
    voiceSibilanceFilter.Q.setValueAtTime(1.1, audioContext.currentTime);
    voiceSibilanceFilter.gain.setValueAtTime(0, audioContext.currentTime);

    // Speech dynamics: voice-gated adaptive compression and dynamic de-essing.
    // A runtime processor failure is handled separately from a load failure: the
    // failed node is detached and the EQ path is reconnected directly.
    voiceDynamicsStatus = 'loading';
    try {
      await audioContext.audioWorklet.addModule(chrome.runtime.getURL('voice-dynamics-worklet.js'));
      voiceDynamicsNode = new AudioWorkletNode(audioContext, 'vcp-voice-dynamics', {
        numberOfInputs: 1, numberOfOutputs: 1,
        // Let the worklet output follow the input channel count dynamically.
        // `max` avoids a forced stereo downmix; `discrete` preserves channels 3+.
        channelCountMode: 'max', channelInterpretation: 'discrete'
      });
      voiceDynamicsStatus = 'active';
      const node = voiceDynamicsNode;
      node.onprocessorerror = () => handleVoiceDynamicsProcessorError(node);
    } catch (voiceWorkletError) {
      voiceDynamicsNode = null;
      voiceDynamicsStatus = 'unavailable';
      console.warn('Voice dynamics worklet unavailable; static Voice Boost remains active:', errorMessage(voiceWorkletError));
    }

    // Dedicated 4x FIR look-ahead True Peak limiter. If AudioWorklet is unavailable
    // or later crashes, the permanent Clip Guard remains in the path as a sample-peak
    // fallback. The UI receives an explicit capability state instead of implying TP
    // protection is still active.
    truePeakLimiterStatus = 'loading';
    try {
      await audioContext.audioWorklet.addModule(chrome.runtime.getURL('true-peak-limiter-worklet.js'));
      truePeakLimiterNode = new AudioWorkletNode(audioContext, 'vcp-true-peak-limiter', {
        numberOfInputs: 1, numberOfOutputs: 1,
        // Follow the upstream channel count: mono, stereo and discrete surround remain intact.
        channelCountMode: 'max', channelInterpretation: 'discrete',
        processorOptions: { ceilingDbtp: -1.2 }
      });
      truePeakLimiterStatus = 'active';
      truePeakLimiterNode.port.onmessage = (event) => {
        const data = event.data || {};
        if (data.type !== 'GAIN_REDUCTION') return;
        truePeakLimiterReductionDb = Number.isFinite(data.reductionDb)
          ? Math.max(0, Math.min(60, data.reductionDb)) : 0;
        publishProtectionStatus();
      };
      const node = truePeakLimiterNode;
      node.onprocessorerror = () => handleTruePeakLimiterProcessorError(node);
    } catch (truePeakLimiterError) {
      truePeakLimiterNode = null;
      truePeakLimiterStatus = 'unavailable';
      console.warn('True Peak limiter worklet unavailable; Clip Guard remains active:', errorMessage(truePeakLimiterError));
    }

    // Five independent peaking filters form the user-facing graphic equalizer.
    // Frequencies are spaced logarithmically for useful low/mid/high tone shaping.
    graphicEqFilters = [60, 250, 1000, 4000, 12000].map((frequency) => {
      const filter = audioContext.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.setValueAtTime(frequency, audioContext.currentTime);
      filter.Q.setValueAtTime(0.85, audioContext.currentTime);
      filter.gain.setValueAtTime(0, audioContext.currentTime);
      return filter;
    });

    // Independent 20-band parametric bank. The UI can expose all 20 bands or
    // every second centre for a lighter 10-band mode; each active band has F/Q/gain.
    parametricEqFilters = VCPParametricEq.FREQUENCIES.map((frequency) => {
      const filter = audioContext.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.setValueAtTime(frequency, audioContext.currentTime);
      filter.Q.setValueAtTime(1.0, audioContext.currentTime);
      filter.gain.setValueAtTime(0, audioContext.currentTime);
      return filter;
    });

    // Device voicing is a small, optional general-purpose tone adjustment. It is
    // deliberately separate from genre EQ and is not represented as measured room/headphone calibration.
    deviceTuningFilters = [
      { type: 'lowshelf', frequency: 95, q: 0.707 },
      { type: 'peaking', frequency: 280, q: 0.85 },
      { type: 'peaking', frequency: 3200, q: 0.9 },
      { type: 'highshelf', frequency: 9500, q: 0.707 }
    ].map((definition) => {
      const filter = audioContext.createBiquadFilter();
      filter.type = definition.type;
      filter.frequency.setValueAtTime(definition.frequency, audioContext.currentTime);
      filter.Q.setValueAtTime(definition.q, audioContext.currentTime);
      filter.gain.setValueAtTime(0, audioContext.currentTime);
      return filter;
    });

    // A separate imported correction bank lets measured headphone/speaker data run
    // independently from the music and genre EQ. Unused filters stay flat at 0 dB.
    deviceCalibrationPreamp = audioContext.createGain();
    deviceCalibrationPreamp.gain.setValueAtTime(1, audioContext.currentTime);
    deviceCalibrationFilters = Array.from({ length: 20 }, () => {
      const filter = audioContext.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.setValueAtTime(1000, audioContext.currentTime);
      filter.Q.setValueAtTime(1, audioContext.currentTime);
      filter.gain.setValueAtTime(0, audioContext.currentTime);
      return filter;
    });

    // A small automatic EQ pre-attenuation preserves headroom without changing EQ controls.
    // This is deliberately conservative; the final dynamics stages handle remaining peaks.
    eqHeadroomGain = audioContext.createGain();
    eqHeadroomGain.gain.setValueAtTime(1, audioContext.currentTime);
    parametricEqPreampGain = audioContext.createGain();
    parametricEqPreampGain.gain.setValueAtTime(1, audioContext.currentTime);

    // Bass Enhancer is a parallel low-frequency harmonic stage. The dry path stays intact;
    // only a low-passed, gently saturated bass branch is mixed back in at user-selected level.
    bassEnhancerFilter = audioContext.createBiquadFilter();
    bassEnhancerFilter.type = 'lowpass';
    bassEnhancerFilter.frequency.setValueAtTime(145, audioContext.currentTime);
    bassEnhancerFilter.Q.setValueAtTime(-3.0103, audioContext.currentTime);
    bassEnhancerShaper = audioContext.createWaveShaper();
    bassEnhancerShaper.oversample = '2x';
    bassEnhancerShaper.curve = createBassEnhancerCurve(0);
    bassEnhancerWetGain = audioContext.createGain();
    bassEnhancerWetGain.gain.setValueAtTime(0, audioContext.currentTime);
    bassEnhancerMixGain = audioContext.createGain();

    gainNode = audioContext.createGain();

    // Programme levelling remains independent; Night Mode adds its own downstream compressor stage.
    compressor = audioContext.createDynamicsCompressor();
    // Force a two-channel speaker layout before stereo matrices; mono sources are safely upmixed.
    compressor.channelCount = 2;
    compressor.channelCountMode = 'explicit';
    compressor.channelInterpretation = 'speakers';
    compressor.threshold.setValueAtTime(-6, audioContext.currentTime);
    compressor.knee.setValueAtTime(18, audioContext.currentTime);
    compressor.ratio.setValueAtTime(1.25, audioContext.currentTime);
    compressor.attack.setValueAtTime(0.018, audioContext.currentTime);
    compressor.release.setValueAtTime(0.24, audioContext.currentTime);
    compressorMakeupGain = audioContext.createGain();
    compressorMakeupGain.gain.setValueAtTime(1, audioContext.currentTime);

    // Night Mode has its own dynamics stage. When OFF, a unity-ratio state keeps
    // the node neutral; when ON, it applies the documented -24 dB / 3:1 levelling
    // before final peak protection. A separate makeup node cancels Web Audio's
    // implementation-dependent automatic makeup gain.
    nightModeCompressor = audioContext.createDynamicsCompressor();
    nightModeCompressor.threshold.setValueAtTime(0, audioContext.currentTime);
    nightModeCompressor.knee.setValueAtTime(0, audioContext.currentTime);
    nightModeCompressor.ratio.setValueAtTime(1, audioContext.currentTime);
    nightModeCompressor.attack.setValueAtTime(0.010, audioContext.currentTime);
    nightModeCompressor.release.setValueAtTime(0.250, audioContext.currentTime);
    nightModeCompressorMakeupGain = audioContext.createGain();
    nightModeCompressorMakeupGain.gain.setValueAtTime(1, audioContext.currentTime);

    // The peak-limiter output trim is placed after its dynamics stage and the Clip Guard.
    // This gives the user-requested deterministic direction: limiter ON is quieter, OFF is louder.
    peakLimiterAttenuationGain = audioContext.createGain();
    peakLimiterAttenuationGain.gain.setValueAtTime(1, audioContext.currentTime);

    // The final Night Mode trim stays after protection; its dedicated compressor is upstream of the limiter.
    nightModeAttenuationGain = audioContext.createGain();
    nightModeAttenuationGain.gain.setValueAtTime(1, audioContext.currentTime);
    loudnessNormalizationGain = audioContext.createGain();
    loudnessNormalizationGain.gain.setValueAtTime(1, audioContext.currentTime);

    // A final fast limiter stage catches peaks from large volume/bass settings; Clip Guard remains after it.
    limiter = audioContext.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-2.5, audioContext.currentTime);
    limiter.knee.setValueAtTime(0, audioContext.currentTime);
    limiter.ratio.setValueAtTime(20, audioContext.currentTime);
    limiter.attack.setValueAtTime(0.003, audioContext.currentTime);
    limiter.release.setValueAtTime(0.12, audioContext.currentTime);
    limiterMakeupGain = audioContext.createGain();
    limiterMakeupGain.gain.setValueAtTime(1, audioContext.currentTime);

    // EN: Add a smooth, bounded safety ceiling after the compressor limiter to catch residual sample peaks.
    //     This is a soft clip/ceiling stage, not a claim of mathematically perfect true-peak limiting.
    // RU: Добавляем мягкий ограничитель после компрессорного лимитера, чтобы сгладить остаточные пики сэмплов.
    //     Это мягкий потолок амплитуды, а не гарантия идеального true-peak limiting.
    // UK: Додаємо м'який обмежувач після компресорного лімітера, щоб згладити залишкові піки семплів.
    //     Це м'яка стеля амплітуди, а не гарантія ідеального true-peak limiting.
    // WaveShaperNode clamps its input domain to [-1, 1]. Scale the audio down
    // by 12 dB so source peaks up to +12 dBFS remain inside that domain; the
    // transfer curve is scaled back internally and the output gain restores unity.
    safetyCeilingPreGain = audioContext.createGain();
    safetyCeilingPreGain.gain.setValueAtTime(0.25, audioContext.currentTime);
    safetyCeilingShaper = audioContext.createWaveShaper();
    safetyCeilingShaper.curve = createSafetyCeilingCurve(8192, adaptiveClipGuardProfile.knee, adaptiveClipGuardProfile.ceiling, adaptiveClipGuardProfile.softRange);
    safetyCeilingShaper.oversample = '4x';
    safetyCeilingPostGain = audioContext.createGain();
    safetyCeilingPostGain.gain.setValueAtTime(4, audioContext.currentTime);

    // Stereo Width uses a true mid/side matrix. 100% is an exact L/R passthrough,
    // 0% folds to mono, and values above 100% expand the side channel conservatively.
    stereoWidthSplitter = audioContext.createChannelSplitter(2);
    stereoWidthMerger = audioContext.createChannelMerger(2);
    stereoWidthMatrixGains = Array.from({ length: 4 }, () => audioContext.createGain());

    // Crossfeed sends a quiet, low-passed and slightly delayed copy of each channel
    // into the opposite ear. It is designed for headphones and remains off by default.
    crossfeedSplitter = audioContext.createChannelSplitter(2);
    crossfeedMerger = audioContext.createChannelMerger(2);
    crossfeedDirectGains = Array.from({ length: 2 }, () => audioContext.createGain());
    crossfeedFilters = Array.from({ length: 2 }, () => audioContext.createBiquadFilter());
    crossfeedDelays = Array.from({ length: 2 }, () => audioContext.createDelay(0.02));
    crossfeedSendGains = Array.from({ length: 2 }, () => audioContext.createGain());
    crossfeedFilters.forEach((filter) => {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(720, audioContext.currentTime);
      filter.Q.setValueAtTime(-3.0103, audioContext.currentTime);
    });
    crossfeedDelays.forEach((delay) => delay.delayTime.setValueAtTime(0.00025, audioContext.currentTime));
    crossfeedDirectGains.forEach((gain) => gain.gain.setValueAtTime(1, audioContext.currentTime));
    crossfeedSendGains.forEach((gain) => gain.gain.setValueAtTime(0, audioContext.currentTime));

    // Short stereo room impulse response adds subtle ambience. It is not HRTF/binaural
    // positioning; it creates early reflections and a short diffuse tail only.
    spatialConvolver = audioContext.createConvolver();
    spatialConvolver.normalize = false;
    spatialConvolver.buffer = createSpatialRoomImpulse(audioContext, 0.34);
    spatialWetGain = audioContext.createGain();
    spatialWetGain.gain.setValueAtTime(0, audioContext.currentTime);
    spatialMixGain = audioContext.createGain();
    // A/B comparison uses parallel wet/dry branches that rejoin before master volume
    // and final protection. Switching never pauses or recreates the captured stream.
    abProcessedGain = audioContext.createGain();
    abDryGain = audioContext.createGain();
    abLevelMatchGain = audioContext.createGain();
    abLevelMatchGain.gain.setValueAtTime(1, audioContext.currentTime);
    abProcessedBoostGain = audioContext.createGain();
    abProcessedBoostGain.gain.setValueAtTime(getProcessedOutputBoostGain(processedOutputBoostMode === 'manual' ? processedOutputBoostDb : 0), audioContext.currentTime);
    abProcessedAnalyserNode = audioContext.createAnalyser();
    abProcessedAnalyserNode.fftSize = 4096;
    abProcessedAnalyserNode.smoothingTimeConstant = 0;
    abProcessedTimeDomainBuffer = new Float32Array(abProcessedAnalyserNode.fftSize);
    abProcessedAnalysisSinkGain = audioContext.createGain();
    abProcessedAnalysisSinkGain.gain.setValueAtTime(0, audioContext.currentTime);
    abProcessedGain.gain.setValueAtTime(1, audioContext.currentTime);
    abDryGain.gain.setValueAtTime(0, audioContext.currentTime);
    abLevelMatchEnabled = false;
    abLevelMatchReady = false;
    abLevelMatchDb = 0;
    abMode = 'processed';

    // Inline analyzer tap exposes the post-volume signal to the visualizer and
    // measures pre-limiter peaks without creating a parallel audible path.
    analyserNode = audioContext.createAnalyser();
    // A 4096-point FFT improves bass-band stability; moderate smoothing keeps meters responsive.
    analyserNode.fftSize = 4096;
    analyserNode.smoothingTimeConstant = 0.62;
    analyserNode.minDecibels = -90;
    analyserNode.maxDecibels = -18;
    frequencyBuffer = new Uint8Array(analyserNode.frequencyBinCount);
    timeDomainBuffer = new Float32Array(analyserNode.fftSize);

    // This identity analyser is placed AFTER all protection/output trims.
    // It keeps clipping diagnostics and quality-history peak/RMS on the same
    // delivered-output point as the LUFS/True Peak worklet.
    outputProtectionAnalyserNode = audioContext.createAnalyser();
    outputProtectionAnalyserNode.fftSize = 4096;
    outputProtectionAnalyserNode.smoothingTimeConstant = 0;
    outputProtectionTimeDomainBuffer = new Float32Array(outputProtectionAnalyserNode.fftSize);

    sourceNode.connect(rumbleFilter);
    rumbleFilter.connect(bassBoostFilter);
    bassBoostFilter.connect(bassContourFilter);
    bassContourFilter.connect(voiceBodyFilter);
    voiceBodyFilter.connect(voicePresenceFilter);
    voicePresenceFilter.connect(voiceSibilanceFilter);
    let eqInputNode = voiceSibilanceFilter;
    if (voiceDynamicsNode) {
      voiceDynamicsDownstreamNode = graphicEqFilters[0] || parametricEqFilters[0] || parametricEqPreampGain;
      if (voiceDynamicsDownstreamNode) {
        voiceSibilanceFilter.connect(voiceDynamicsNode);
        eqInputNode = voiceDynamicsNode;
        voiceDynamicsConnected = true;
      }
    }
    graphicEqFilters.forEach((filter) => {
      eqInputNode.connect(filter);
      eqInputNode = filter;
    });
    parametricEqFilters.forEach((filter) => {
      eqInputNode.connect(filter);
      eqInputNode = filter;
    });
    eqInputNode.connect(parametricEqPreampGain);
    eqInputNode = parametricEqPreampGain;
    deviceTuningFilters.forEach((filter) => {
      eqInputNode.connect(filter);
      eqInputNode = filter;
    });
    // Keep the imported calibration bank outside the live graph unless a measured
    // custom profile is active. The bypass is a direct connection from device voicing.
    deviceCalibrationInputNode = eqInputNode;
    eqInputNode.connect(eqHeadroomGain);
    // The programme compressor stays connected with the same parameters in every mode.
    // Night Mode uses its own downstream compressor and deterministic final -6 dB trim.
    // Compress the EQ-shaped source before master volume so the volume slider does not
    // change the compressor's behaviour. The master gain remains before the final limiter.
    // The optional bass, width, crossfeed and spatial branches are connected by
    // rebuildOptionalDspRouting() only when the active settings require them.
    eqHeadroomGain.connect(compressor);
    compressor.connect(compressorMakeupGain);
    // The manual output boost is exclusive to A (processed); B (original) remains byte-for-byte
    // the raw captured branch. Meter after manual gain so automatic matching cannot cancel it.
    compressorMakeupGain.connect(abProcessedBoostGain);
    abProcessedBoostGain.connect(abProcessedAnalyserNode);
    // Keep the analyser rendered while B is audible without adding a second audible path.
    abProcessedAnalyserNode.connect(abProcessedAnalysisSinkGain);
    abProcessedAnalysisSinkGain.connect(audioContext.destination);
    abProcessedAnalyserNode.connect(abLevelMatchGain);
    abLevelMatchGain.connect(abProcessedGain);
    abProcessedGain.connect(gainNode);
    sourceNode.connect(abDryGain);
    abDryGain.connect(gainNode);
    // Programme gain and LUFS normalization run before peak protection. Peak Limiter and Night Mode
    // output trims are placed after protection so normalization cannot cancel their quieter ON states.
    gainNode.connect(loudnessNormalizationGain);
    loudnessNormalizationGain.connect(analyserNode);
    applyLimiterRouting();
    // LUFS measures the actual delivered output, after the optional peak limiter, Clip Guard,
    // peak-limiter output trim and Night Mode attenuation. RMS/Peak visualization remains
    // upstream so it can still show peaks presented to the protection stage.
    await setupLoudnessMeter();

    applyAudioSettings();
    applyMeterAnalysisFlags();
    applyVoiceDynamicsSettings();
    applyVoiceDynamicsRouting();
    startProtectionMonitor();
    if (autoGenreEnabled) startAutoGenreLoop();
    publishProtectionStatus(true);
    publishAutoGenreStatus(true);
    console.info('Tab audio capture started', {
      tabId: currentTabId,
      bassBoostEnabled,
      bassBoostDb,
      voiceBoostEnabled,
      voiceBoostDb
    });
    return { success: true, tabId: currentTabId, outputDeviceId: activeAudioOutputDeviceId, outputDeviceApplied: !audioOutputFallbackActive, outputDeviceSupported: audioOutputDeviceSupported };
  } catch (error) {
    await stopCapture();
    const detail = errorMessage(error);
    console.error('Offscreen capture failed:', detail, error);
    return {
      success: false,
      tabId: Number.isInteger(tabId) ? tabId : null,
      errorCode: error && typeof error.code === 'string' ? error.code : 'captureStartError',
      error: detail
    };
  }
}

// EN/RU/UK: Compare raw-source RMS against post-DSP RMS and smoothly compensate only A.
// Matching is engaged by the first B selection so normal playback is untouched until comparison.
function updateAbLevelMatch() {
  if (!abLevelMatchEnabled || !audioContext || !genreAnalyserNode || !genreTimeDomainBuffer ||
      !abProcessedAnalyserNode || !abProcessedTimeDomainBuffer || !abLevelMatchGain) return;
  try {
    genreAnalyserNode.getFloatTimeDomainData(genreTimeDomainBuffer);
    abProcessedAnalyserNode.getFloatTimeDomainData(abProcessedTimeDomainBuffer);
    const referenceRmsDb = calculateBufferRmsDb(genreTimeDomainBuffer);
    const processedRmsDb = calculateBufferRmsDb(abProcessedTimeDomainBuffer);
    const manualBoostDb = processedOutputBoostMode === 'manual' ? processedOutputBoostDb : 0;
    const targetDb = calculateAbLevelMatchTargetDb(referenceRmsDb, processedRmsDb, manualBoostDb);
    // Hold the last stable value during silence, track gaps, or near-noise-floor passages.
    if (targetDb === null) return;
    const wasReady = abLevelMatchReady;
    if (!abLevelMatchReady) {
      abLevelMatchDb = targetDb;
      abLevelMatchReady = true;
    } else {
      // Smooth the measurement itself to avoid audible pumping from short musical transients.
      abLevelMatchDb += (targetDb - abLevelMatchDb) * 0.18;
    }
    const compensationGain = Math.pow(10, abLevelMatchDb / 20);
    abLevelMatchGain.gain.setTargetAtTime(compensationGain, audioContext.currentTime, 0.35);
    if (!wasReady) {
      chrome.runtime.sendMessage({
        type: 'AB_LEVEL_MATCH_STATUS', tabId: currentTabId, enabled: true, ready: true,
        db: Math.round(abLevelMatchDb * 10) / 10, limitDb: AB_LEVEL_MATCH_LIMIT_DB
      }).catch(() => {});
    }
  } catch (error) {
    console.warn('A/B loudness matching sample failed:', errorMessage(error));
  }
}

function startAbLevelMatchMonitor() {
  if (abLevelMatchTimer) clearInterval(abLevelMatchTimer);
  updateAbLevelMatch();
  abLevelMatchTimer = setInterval(updateAbLevelMatch, AB_LEVEL_MATCH_INTERVAL_MS);
}

// EN/RU/UK: Smoothly selects the processed (A) or original (B) branch without restarting playback.
function setAbMode(mode) {
  if (activeGraphCalibration) return { success: false, error: 'Audio graph calibration is running.' };
  if (!['processed', 'original'].includes(mode)) return { success: false, error: 'Invalid A/B mode.' };
  if (!audioContext || audioContext.state === 'closed' || !abProcessedGain || !abDryGain || !currentStream) {
    return { success: false, error: 'No active audio graph.' };
  }
  if (mode === 'original' && !abLevelMatchEnabled) {
    // Start matching for every boost mode. Manual A gain is measured and compensated,
    // rather than bypassing loudness matching and leaving A/B at unequal levels.
    abLevelMatchEnabled = true;
    startAbLevelMatchMonitor();
  }
  const now = audioContext.currentTime;
  const processed = mode === 'processed' ? 1 : 0;
  const dry = mode === 'original' ? 1 : 0;
  // Complementary 12 ms linear ramps keep the summed branch gain constant.
  // Read the current values before cancelling automation so rapid repeated toggles
  // continue from the instantaneous level instead of jumping back to an endpoint.
  for (const [node, value, fallback] of [
    [abProcessedGain, processed, abMode === 'processed' ? 1 : 0],
    [abDryGain, dry, abMode === 'original' ? 1 : 0]
  ]) {
    const param = node.gain;
    const currentValue = Number.isFinite(param.value) ? param.value : fallback;
    param.cancelScheduledValues(now);
    param.setValueAtTime(currentValue, now);
    param.linearRampToValueAtTime(value, now + 0.012);
  }
  abMode = mode;
  return {
    success: true, mode: abMode,
    levelMatchEnabled: abLevelMatchEnabled,
    levelMatchReady: abLevelMatchReady,
    levelMatchDb: abLevelMatchReady ? Math.round(abLevelMatchDb * 10) / 10 : null,
    levelMatchLimitDb: AB_LEVEL_MATCH_LIMIT_DB
  };
}

// EN: Stores validated values and applies them to the current Web Audio nodes.
// RU: Сохраняет проверенные значения и применяет их к текущим узлам Web Audio.
// UK: Зберігає перевірені значення та застосовує їх до поточних вузлів Web Audio.
function updateAudioSettings(volume, muted, enabled, boostDb, voiceEnabled, voiceDb, limiterEnabled, nightEnabled, bassManualOverride, voiceManualOverride, eqEnabled, eqBands, eqAuto, nextCompressorEnabled, nextCompressorStrength, nextParametricEqEnabled, nextParametricEqMode, nextParametricEqBands, nextParametricEqAuto, nextDeviceTuningType, nextDeviceTuningStrength, nextDeviceCalibrationProfile, nextParametricEqPreampDb, nextProtectionMode, nextStereoWidth, nextCrossfeedEnabled, nextCrossfeedAmount, nextBassEnhancerEnabled, nextBassEnhancerAmount, nextSpatialEnabled, nextSpatialAmount, nextBassToneMode, nextVoiceToneMode, nextVoiceDeEsserAmount, nextVoiceCompressionAmount, nextVoiceDetectorSensitivity, nextVoiceDeEsserEnabled, nextVoiceCompressionEnabled, nextVoiceDetectorEnabled, nextVoiceDynamicsMode, nextAdvancedControlModes) {
  if (volume !== undefined) {
    const parsedVolume = Number(volume);
    currentVolume = Number.isFinite(parsedVolume)
      ? Math.min(6, Math.max(0, parsedVolume))
      : 1;
  }
  if (muted !== undefined) currentMuted = muted === true;
  if (enabled !== undefined) bassBoostEnabled = enabled === true;
  if (boostDb !== undefined) {
    const parsedDb = Number(boostDb);
    bassBoostDb = Number.isFinite(parsedDb)
      ? Math.min(12, Math.max(0, parsedDb))
      : 3;
  }
  if (VCPProAudioVoicing.isBassMode(nextBassToneMode)) bassToneMode = nextBassToneMode;
  if (VCPProAudioVoicing.isVoiceMode(nextVoiceToneMode)) voiceToneMode = nextVoiceToneMode;
  if (voiceEnabled !== undefined) voiceBoostEnabled = voiceEnabled === true;
  if (voiceDb !== undefined) {
    const parsedVoiceDb = Number(voiceDb);
    voiceBoostDb = Number.isFinite(parsedVoiceDb)
      ? Math.min(8, Math.max(0, parsedVoiceDb))
      : 1;
  }
  if (Number.isInteger(nextVoiceDeEsserAmount)) voiceDeEsserAmount = Math.max(0, Math.min(100, nextVoiceDeEsserAmount));
  if (Number.isInteger(nextVoiceCompressionAmount)) voiceCompressionAmount = Math.max(0, Math.min(100, nextVoiceCompressionAmount));
  if (Number.isInteger(nextVoiceDetectorSensitivity)) voiceDetectorSensitivity = Math.max(0, Math.min(100, nextVoiceDetectorSensitivity));
  if (typeof nextVoiceDeEsserEnabled === 'boolean') voiceDeEsserEnabled = nextVoiceDeEsserEnabled;
  if (typeof nextVoiceCompressionEnabled === 'boolean') voiceCompressionEnabled = nextVoiceCompressionEnabled;
  if (typeof nextVoiceDetectorEnabled === 'boolean') voiceDetectorEnabled = nextVoiceDetectorEnabled;
  if (nextVoiceDynamicsMode === 'auto' || nextVoiceDynamicsMode === 'manual') voiceDynamicsMode = nextVoiceDynamicsMode;
  if (typeof VCPManualAutoControls !== 'undefined' && VCPManualAutoControls.isValid(nextAdvancedControlModes)) advancedControlModes = VCPManualAutoControls.normalize(nextAdvancedControlModes);
  if (limiterEnabled !== undefined) {
    const nextLimiterState = limiterEnabled === true;
    if (nextLimiterState !== peakLimiterEnabled) {
      peakLimiterEnabled = nextLimiterState;
      applyLimiterRouting();
    }
  }
  if (nightEnabled !== undefined) nightModeEnabled = nightEnabled === true;
  if (nextCompressorEnabled !== undefined) compressorEnabled = nextCompressorEnabled === true;
  if (nextCompressorStrength !== undefined && Number.isInteger(nextCompressorStrength) && nextCompressorStrength >= 0 && nextCompressorStrength <= 100) compressorStrength = nextCompressorStrength;
  if (Number.isFinite(nextParametricEqPreampDb)) parametricEqPreampDb = Math.max(-12, Math.min(6, Math.round(nextParametricEqPreampDb * 2) / 2));
  if (['transparent', 'balanced', 'strong'].includes(nextProtectionMode)) protectionMode = nextProtectionMode;
  if (Number.isInteger(nextStereoWidth)) stereoWidth = Math.max(0, Math.min(150, nextStereoWidth));
  if (typeof nextCrossfeedEnabled === 'boolean') crossfeedEnabled = nextCrossfeedEnabled;
  if (Number.isInteger(nextCrossfeedAmount)) crossfeedAmount = Math.max(0, Math.min(100, nextCrossfeedAmount));
  if (typeof nextBassEnhancerEnabled === 'boolean') bassEnhancerEnabled = nextBassEnhancerEnabled;
  if (Number.isInteger(nextBassEnhancerAmount)) bassEnhancerAmount = Math.max(0, Math.min(100, nextBassEnhancerAmount));
  if (typeof nextSpatialEnabled === 'boolean') spatialEnabled = nextSpatialEnabled;
  if (Number.isInteger(nextSpatialAmount)) spatialAmount = Math.max(0, Math.min(100, nextSpatialAmount));
  if (bassManualOverride !== undefined) autoGenreBassManualOverride = bassManualOverride === true;
  if (voiceManualOverride !== undefined) autoGenreVoiceManualOverride = voiceManualOverride === true;
  if (eqEnabled !== undefined) graphicEqEnabled = eqEnabled === true;
  if (eqAuto !== undefined) graphicEqAuto = eqAuto === true;
  if (Array.isArray(eqBands) && eqBands.length === 5 && eqBands.every((value) => Number.isFinite(value))) {
    graphicEqBands = eqBands.map((value) => Math.max(-12, Math.min(12, Math.round(value))));
  }
  if (nextParametricEqEnabled !== undefined) parametricEqEnabled = nextParametricEqEnabled === true;
  if (nextParametricEqAuto !== undefined) parametricEqAuto = nextParametricEqAuto === true;
  if (VCPParametricEq.isValidMode(nextParametricEqMode)) parametricEqMode = nextParametricEqMode;
  if (VCPParametricEq.isValidBands(nextParametricEqBands)) parametricEqBands = VCPParametricEq.normalizeBands(nextParametricEqBands);
  if (['neutral', 'headphones', 'speakers', 'custom'].includes(nextDeviceTuningType)) deviceTuningType = nextDeviceTuningType;
  if (nextDeviceCalibrationProfile !== undefined) {
    deviceCalibrationProfile = (typeof VCPDeviceCalibration !== 'undefined' && VCPDeviceCalibration.isValidProfile(nextDeviceCalibrationProfile))
      ? VCPDeviceCalibration.normalizeProfile(nextDeviceCalibrationProfile) : null;
  }
  if (Number.isInteger(nextDeviceTuningStrength) && nextDeviceTuningStrength >= 0 && nextDeviceTuningStrength <= 100) deviceTuningStrength = nextDeviceTuningStrength;
  applyAudioSettings();
  applyMeterAnalysisFlags();
  applyVoiceDynamicsSettings();
  applyVoiceDynamicsRouting();
  publishProtectionStatus(true);
  publishAutoGenreStatus(true);
}

// EN: Generate a gentle, bounded saturation curve for the low-frequency harmonic enhancer.
// RU: Создаёт мягкую ограниченную кривую насыщения для генератора низкочастотных гармоник.
// UK: Створює м'яку обмежену криву насичення для генератора низькочастотних гармонік.
function createBassEnhancerCurve(amountPercent, sampleCount = 2048) {
  const amount = Math.max(0, Math.min(100, Number(amountPercent) || 0));
  const drive = 1 + (amount / 100) * 2.2;
  const curve = new Float32Array(sampleCount);
  const normalization = Math.tanh(drive) || 1;
  for (let index = 0; index < sampleCount; index += 1) {
    const x = (index * 2 / (sampleCount - 1)) - 1;
    curve[index] = Math.tanh(x * drive) / normalization;
  }
  return curve;
}

// EN: A deterministic, short stereo room impulse. This is ambience, not HRTF or head tracking.
// RU: Детерминированный короткий стереоимпульс помещения. Это реверберация, а не HRTF или отслеживание головы.
// UK: Детермінований короткий стереоімпульс приміщення. Це реверберація, а не HRTF чи відстеження голови.
function createSpatialRoomImpulse(context, durationSeconds = 0.34) {
  const sampleRate = context.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * Math.max(0.15, Math.min(0.6, durationSeconds))));
  const impulse = context.createBuffer(2, length, sampleRate);
  const reflectionTimes = [
    [0.009, 0.017, 0.029, 0.043, 0.061, 0.082, 0.107, 0.137],
    [0.011, 0.021, 0.034, 0.049, 0.068, 0.091, 0.119, 0.151]
  ];

  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel);
    // Independent deterministic xorshift streams avoid identical L/R noise while
    // remaining reproducible across browsers and test runs.
    let seed = channel === 0 ? 0x243f6a88 : 0x9e3779b9;
    let dampedNoise = 0;
    const nextNoise = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return ((seed >>> 0) / 2147483648) - 1;
    };
    for (let index = 0; index < length; index += 1) {
      const time = index / sampleRate;
      const envelope = Math.exp(-time * 15.5);
      dampedNoise = dampedNoise * 0.88 + nextNoise() * 0.12;
      data[index] = dampedNoise * envelope * 0.024;
    }
    reflectionTimes[channel].forEach((seconds, reflectionIndex) => {
      const sample = Math.min(length - 1, Math.floor(seconds * sampleRate));
      // Same polarity on both channels; reflection-time asymmetry supplies spaciousness
      // without introducing an intentional anti-phase component.
      data[sample] += 0.085 / (1 + reflectionIndex * 0.55);
    });
  }
  return impulse;
}

// EN: Builds a symmetric soft ceiling over the +/-4 source domain (up to +12 dBFS).
//     A 0.25 input gain and 4x output gain keep WaveShaper inputs in range without hard-clipping at 0 dBFS.
// RU: Создаёт симметричный мягкий потолок в диапазоне +/-4 (до +12 dBFS).
//     Усиления 0,25 до WaveShaper и 4 после него исключают жёсткое ограничение при входе выше 0 dBFS.
// UK: Створює симетричну м'яку стелю в діапазоні +/-4 (до +12 dBFS).
//     Підсилення 0,25 перед WaveShaper і 4 після нього запобігають жорсткому обрізанню вище 0 dBFS.
function createSafetyCeilingCurve(sampleCount = 8192, knee = 0.88, ceiling = 0.932, softRange = 0.10) {
  const safeCount = Math.max(1024, Math.min(16384, Math.floor(Number(sampleCount) || 8192)));
  const safeKnee = Math.max(0.72, Math.min(0.94, Number(knee) || 0.88));
  const safeCeiling = Math.max(0.85, Math.min(0.995, Number(ceiling) || 0.932));
  const safeRange = Math.max(0.02, Math.min(0.18, Number(softRange) || 0.10));
  const curve = new Float32Array(safeCount);
  for (let index = 0; index < safeCount; index += 1) {
    const x = (index * 2) / (safeCount - 1) - 1;
    const magnitude = Math.abs(x) * 4; // Convert normalized WaveShaper input back to the +/-4 source domain.
    const shaped = magnitude <= safeKnee
      ? magnitude
      : safeKnee + safeRange * Math.tanh((magnitude - safeKnee) / safeRange);
    curve[index] = Math.sign(x) * Math.min(safeCeiling, shaped) / 4;
  }
  return curve;
}

function updateAdaptiveClipGuard(estimatedPeakDb) {
  const profile = typeof VCPRuntimeResilience !== 'undefined'
    ? VCPRuntimeResilience.getAdaptiveClipGuardProfile(estimatedPeakDb)
    : { estimatedPeakDb, headroomDb: -estimatedPeakDb, knee: 0.88, ceiling: 0.932, softRange: 0.10 };
  adaptiveClipGuardProfile = profile;
  if (safetyCeilingShaper && Math.abs(profile.knee - adaptiveClipGuardLastCurveKnee) >= 0.008) {
    // Rebuild only when the protection tier meaningfully changes, never in the audio polling loop.
    safetyCeilingShaper.curve = createSafetyCeilingCurve(8192, profile.knee, profile.ceiling, profile.softRange);
    adaptiveClipGuardLastCurveKnee = profile.knee;
  }
  return profile;
}

// EN/RU/UK: The LUFS tap must be reconnected after applyLimiterRouting(), because
// disconnect() on the protection nodes removes every outgoing edge, including meter taps.
function getLoudnessSourceNode() {
  // The transparent output analyser sits after every audible protection/trim stage.
  return outputProtectionAnalyserNode || nightModeAttenuationGain || peakLimiterAttenuationGain || safetyCeilingShaper || (peakLimiterEnabled ? limiter : analyserNode);
}

function connectLoudnessMeterSource() {
  if (!audioContext || !loudnessMeterNode || !loudnessMeterSinkGain) return false;
  if (!(meterAnalysisFlags.lufsM || meterAnalysisFlags.lufsS || meterAnalysisFlags.lufsI || meterAnalysisFlags.lra || meterAnalysisFlags.truePeak || advancedControlModes.loudnessNormalizationEnabled)) return true;
  const source = getLoudnessSourceNode();
  if (!source) return false;
  try {
    source.connect(loudnessMeterNode);
    loudnessConnectedSourceNode = source;
    return true;
  } catch (error) {
    loudnessConnectedSourceNode = null;
    console.warn('Could not connect the LUFS meter to the protected output:', errorMessage(error));
    return false;
  }
}

function publishLoudnessMetrics(force = false) {
  const now = Date.now();
  if (!force && now - loudnessLastPublishAt < 200) return;
  loudnessLastPublishAt = now;
  const active = Boolean(currentStream && audioContext && audioContext.state !== 'closed');
  chrome.runtime.sendMessage({
    type: 'LOUDNESS_DATA',
    target: 'popup',
    active,
    available: loudnessMeterAvailable,
    momentaryLufs: active ? loudnessMetrics.momentaryLufs : null,
    shortTermLufs: active ? loudnessMetrics.shortTermLufs : null,
    integratedLufs: active ? loudnessMetrics.integratedLufs : null,
    loudnessRange: active ? loudnessMetrics.loudnessRange : null,
    truePeakDbtp: active ? loudnessMetrics.truePeakDbtp : null,
    truePeakHoldDbtp: active ? loudnessMetrics.truePeakHoldDbtp : null,
    measurementDurationSeconds: active ? loudnessMetrics.measurementDurationSeconds : 0,
    sampleRate: audioContext && Number.isFinite(audioContext.sampleRate) ? audioContext.sampleRate : null
  }).catch(() => {
    // The popup may be closed; a live audio capture must continue independently.
  });
}

function getAutomaticLoudnessTargetLufs() {
  const text = `${currentSourceTitle || ''} ${(Array.isArray(currentSourceGenreHints) ? currentSourceGenreHints : []).join(' ')}`
    .toLowerCase().normalize('NFKC').replace(/[’`]/g, "'");
  const hasLatinToken = (pattern) => pattern.test(text);
  if (hasLatinToken(/(?:^|[^a-z0-9])(?:podcasts?|audiobooks?|audio\s+books?|interviews?|dialogue|speech|lectures?)(?=$|[^a-z0-9])/) ||
      /лекци|подкаст|аудиокниг|інтерв[' ]?ю/.test(text)) return -16;
  if (hasLatinToken(/(?:^|[^a-z0-9])(?:movies?|films?|cinema|series)(?=$|[^a-z0-9])/) ||
      /фильм|кино|сериал|серіал/.test(text)) return -18;
  if (hasLatinToken(/(?:^|[^a-z0-9])(?:gameplay|gaming|games?|stream)(?=$|[^a-z0-9])/) ||
      /игра|гейм|стрим/.test(text)) return -18;
  return -14;
}

function applyLoudnessNormalization() {
  if (!audioContext || !loudnessNormalizationGain) return;
  const controls = advancedControlModes;
  const hasMeasurement = Number.isFinite(loudnessMetrics.shortTermLufs) && loudnessMetrics.measurementDurationSeconds >= 3;
  if (!controls.loudnessNormalizationEnabled) {
    if (Math.abs(loudnessNormalizationGainDb) < 0.001) return;
    loudnessNormalizationGainDb = 0;
    loudnessNormalizationGain.gain.setTargetAtTime(1, audioContext.currentTime, 0.8);
    return;
  }
  if (!hasMeasurement) {
    if (Math.abs(loudnessNormalizationGainDb) < 0.001) return;
    loudnessNormalizationGainDb = 0;
    loudnessNormalizationGain.gain.setTargetAtTime(1, audioContext.currentTime, 0.8);
    return;
  }

  const requestedTarget = controls.loudnessNormalizationMode === 'manual'
    ? controls.loudnessNormalizationTargetLufs : getAutomaticLoudnessTargetLufs();
  // Metering is post-output-trim. Offset the target for both enabled output attenuators so
  // normalization does not undo either user's quieter ON state.
  const target = getFinalOutputLoudnessTarget(requestedTarget, nightModeEnabled, peakLimiterEnabled);
  const maxGainDb = controls.loudnessNormalizationMaxGainDb;
  const errorDb = target - loudnessMetrics.shortTermLufs;
  // A deadband prevents audible pumping from tiny short-term loudness fluctuations.
  const effectiveErrorDb = Math.abs(errorDb) <= 0.45 ? 0 : errorDb - Math.sign(errorDb) * 0.45;
  let stepDb = Math.max(-0.05, Math.min(0.05, effectiveErrorDb * 0.03));

  // Do not keep pushing a signal into a limiter that is already working hard.
  // The meter is post-protection, so this limiter-reduction guard is essential to avoid runaway gain.
  const limiterReductionDb = peakLimiterEnabled && limiter && Number.isFinite(limiter.reduction) ? Math.max(0, -limiter.reduction) : 0;
  if (stepDb > 0 && limiterReductionDb >= 1.25) stepDb = 0;
  else if (stepDb > 0 && limiterReductionDb >= 0.5) stepDb = Math.min(stepDb, 0.05);

  // Keep at least 1 dBTP margin whenever the worklet publishes a finite true-peak reading.
  if (stepDb > 0 && Number.isFinite(loudnessMetrics.truePeakDbtp)) {
    const availablePeakMarginDb = -1.0 - loudnessMetrics.truePeakDbtp;
    stepDb = Math.min(stepDb, Math.max(0, availablePeakMarginDb));
  }

  loudnessNormalizationGainDb = Math.max(-maxGainDb, Math.min(maxGainDb, loudnessNormalizationGainDb + stepDb));
  const targetGain = Math.pow(10, loudnessNormalizationGainDb / 20);
  loudnessNormalizationGain.gain.setTargetAtTime(targetGain, audioContext.currentTime, 0.8);
}

// EN/RU/UK: Attach a silent parallel K-weighted loudness-analysis branch.
// LUFS reporting is independent from FFT visualization, so it also works in Simple/Advanced UI modes.
async function setupLoudnessMeter() {
  if (!audioContext || !audioContext.audioWorklet || typeof AudioWorkletNode !== 'function') {
    loudnessMeterAvailable = false;
    publishLoudnessMetrics(true);
    return false;
  }
  try {
    await audioContext.audioWorklet.addModule(chrome.runtime.getURL('loudness-meter-worklet.js'));
    loudnessMeterNode = new AudioWorkletNode(audioContext, 'vcp-k-weighted-loudness', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 2,
      channelCountMode: 'max',
      channelInterpretation: 'speakers'
    });
    loudnessMeterSinkGain = audioContext.createGain();
    // The meter's output is intentionally silent; its input branch is parallel to the audible path.
    loudnessMeterSinkGain.gain.setValueAtTime(0, audioContext.currentTime);
    loudnessMeterNode.port.onmessage = (event) => {
      const data = event && event.data;
      if (!data || data.type !== 'VCP_LOUDNESS') return;
      lastLoudnessWorkletMessageAt = Date.now();
      loudnessMetrics = {
        momentaryLufs: Number.isFinite(data.momentaryLufs) ? Math.max(-70, Math.min(6, data.momentaryLufs)) : null,
        shortTermLufs: Number.isFinite(data.shortTermLufs) ? Math.max(-70, Math.min(6, data.shortTermLufs)) : null,
        integratedLufs: Number.isFinite(data.integratedLufs) ? Math.max(-70, Math.min(6, data.integratedLufs)) : null,
        loudnessRange: Number.isFinite(data.loudnessRange) ? Math.max(0, Math.min(50, data.loudnessRange)) : null,
        truePeakDbtp: Number.isFinite(data.truePeakDbtp) ? Math.max(-100, Math.min(12, data.truePeakDbtp)) : null,
        truePeakHoldDbtp: Number.isFinite(data.truePeakHoldDbtp) ? Math.max(-100, Math.min(12, data.truePeakHoldDbtp)) : null,
        measurementDurationSeconds: Number.isFinite(data.measurementDurationSeconds) ? Math.max(0, data.measurementDurationSeconds) : 0
      };
      applyLoudnessNormalization();
      publishLoudnessMetrics();
    };
    loudnessMeterNode.onprocessorerror = () => {
      loudnessMeterAvailable = false;
      loudnessNormalizationGainDb = 0;
      if (loudnessNormalizationGain && audioContext) {
        loudnessNormalizationGain.gain.setTargetAtTime(1, audioContext.currentTime, 0.8);
      }
      loudnessMetrics = { momentaryLufs: null, shortTermLufs: null, integratedLufs: null, loudnessRange: null, truePeakDbtp: null, truePeakHoldDbtp: null, measurementDurationSeconds: 0 };
      publishLoudnessMetrics(true);
      console.warn('The LUFS AudioWorklet processor stopped unexpectedly. Loudness normalization has returned to unity gain.');
    };
    loudnessMeterNode.connect(loudnessMeterSinkGain);
    loudnessMeterOutputConnected = true;
    loudnessMeterSinkGain.connect(audioContext.destination);
    const normalizerNeedsLufs = advancedControlModes.loudnessNormalizationEnabled === true;
    const initialLufsFlags = { ...meterAnalysisFlags, lufsS: meterAnalysisFlags.lufsS || normalizerNeedsLufs };
    loudnessMeterNode.port.postMessage({ type: 'SET_METERS', flags: { ...initialLufsFlags, lufs: Boolean(initialLufsFlags.lufsM || initialLufsFlags.lufsS || initialLufsFlags.lufsI || initialLufsFlags.lra) } });
    loudnessConnectedSourceNode = null;
    if (!connectLoudnessMeterSource()) throw new Error('Protected output could not be connected to the LUFS meter.');
    loudnessMeterAvailable = true;
    loudnessLastPublishAt = 0;
    publishLoudnessMetrics(true);
    return true;
  } catch (error) {
    if (loudnessConnectedSourceNode && loudnessMeterNode) {
      try { loudnessConnectedSourceNode.disconnect(loudnessMeterNode); } catch (_) {}
    }
    if (loudnessMeterNode) { try { loudnessMeterNode.disconnect(); } catch (_) {} }
    if (loudnessMeterSinkGain) { try { loudnessMeterSinkGain.disconnect(); } catch (_) {} }
    loudnessMeterNode = null;
    loudnessMeterSinkGain = null;
    loudnessMeterOutputConnected = false;
    loudnessConnectedSourceNode = null;
    loudnessMeterAvailable = false;
    loudnessMetrics = { momentaryLufs: null, shortTermLufs: null, integratedLufs: null, loudnessRange: null, truePeakDbtp: null, truePeakHoldDbtp: null, measurementDurationSeconds: 0 };
    publishLoudnessMetrics(true);
    console.warn('K-weighted loudness meter is unavailable; RMS/Peak monitoring remains active:', errorMessage(error));
    return false;
  }
}

// EN: Routes the optional final peak limiter + safety ceiling. The programme compressor used by Night Mode remains connected upstream.
// RU: Управляет отдельным финальным ограничителем пиков и мягким потолком. Компрессор основного тракта, используемый ночным режимом, остаётся подключённым выше по цепи.
// UK: Керує окремим фінальним обмежувачем піків і м'якою стелею. Компресор основного тракту, який використовує нічний режим, залишається підключеним вище за ланцюгом.
function applyLimiterRouting() {
  if (!audioContext || !analyserNode || !limiter) return;
  // Disconnect old outgoing edges before rebuilding the one-and-only audible path.
  // Disconnecting the final Night Mode node also removes its old LUFS meter tap.
  try { analyserNode.disconnect(); } catch (_) {}
  if (outputProtectionAnalyserNode) {
    try { outputProtectionAnalyserNode.disconnect(); } catch (_) {}
  }
  try { limiter.disconnect(); } catch (_) {}
  if (safetyCeilingPreGain) {
    try { safetyCeilingPreGain.disconnect(); } catch (_) {}
  }
  if (safetyCeilingShaper) {
    try { safetyCeilingShaper.disconnect(); } catch (_) {}
  }
  if (safetyCeilingPostGain) {
    try { safetyCeilingPostGain.disconnect(); } catch (_) {}
  }
  if (limiterMakeupGain) {
    try { limiterMakeupGain.disconnect(); } catch (_) {}
  }
  if (peakLimiterAttenuationGain) {
    try { peakLimiterAttenuationGain.disconnect(); } catch (_) {}
  }
  if (nightModeAttenuationGain) {
    try { nightModeAttenuationGain.disconnect(); } catch (_) {}
  }
  if (nightModeCompressor) { try { nightModeCompressor.disconnect(); } catch (_) {} }
  if (nightModeCompressorMakeupGain) { try { nightModeCompressorMakeupGain.disconnect(); } catch (_) {} }
  if (truePeakLimiterNode) { try { truePeakLimiterNode.disconnect(); } catch (_) {} }
  loudnessConnectedSourceNode = null;

  let finalProtectionNode = analyserNode;
  let samplePeakProtectionRouted = false;
  // The Night Mode compressor is neutral when OFF and performs programme levelling when ON.
  if (nightModeCompressor && nightModeCompressorMakeupGain) {
    finalProtectionNode.connect(nightModeCompressor);
    nightModeCompressor.connect(nightModeCompressorMakeupGain);
    finalProtectionNode = nightModeCompressorMakeupGain;
  }
  if (peakLimiterEnabled) {
    finalProtectionNode.connect(limiter);
    finalProtectionNode = limiter;
  }

  // Cancel DynamicsCompressorNode's fixed makeup before the final sample-peak ceiling.
  // When the optional limiter is bypassed, this gain remains unity.
  if (limiterMakeupGain) {
    finalProtectionNode.connect(limiterMakeupGain);
    finalProtectionNode = limiterMakeupGain;
  }

  // The always-on Clip Guard follows the optional fast limiter and its makeup correction.
  if (safetyCeilingPreGain && safetyCeilingShaper && safetyCeilingPostGain) {
    finalProtectionNode.connect(safetyCeilingPreGain);
    safetyCeilingPreGain.connect(safetyCeilingShaper);
    safetyCeilingShaper.connect(safetyCeilingPostGain);
    finalProtectionNode = safetyCeilingPostGain;
    samplePeakProtectionRouted = true;
  } else if (safetyCeilingShaper) {
    finalProtectionNode.connect(safetyCeilingShaper);
    finalProtectionNode = safetyCeilingShaper;
    samplePeakProtectionRouted = true;
  }

  samplePeakProtectionRoutingActive = samplePeakProtectionRouted;

  // Clip Guard ceiling 0.932 (about -0.61 dBFS) plus this ON trim (-0.5 dB) targets about -1.11 dBFS before WaveShaper oversampling margin. OFF restores 0 dB trim.
  if (peakLimiterAttenuationGain) {
    finalProtectionNode.connect(peakLimiterAttenuationGain);
    peakLimiterAttenuationGain.gain.setTargetAtTime(getPeakLimiterOutputGain(peakLimiterEnabled), audioContext.currentTime, 0.08);
    finalProtectionNode = peakLimiterAttenuationGain;
  }

  // Look-ahead True Peak limiting is the final dynamics safeguard before the
  // user-facing Night Mode trim. It constrains inter-sample peaks, not only samples.
  if (truePeakLimiterNode) {
    finalProtectionNode.connect(truePeakLimiterNode);
    finalProtectionNode = truePeakLimiterNode;
  }

  // Night Mode output trim follows all dynamics/protection stages. ON applies -6 dB; OFF is exactly 0 dB.
  // Neither output trim can be undone by LUFS normalization, compressor makeup, or peak protection.
  if (nightModeAttenuationGain) {
    finalProtectionNode.connect(nightModeAttenuationGain);
    finalProtectionNode = nightModeAttenuationGain;
  }

  // Keep a transparent analyser in the audible path after every final trim.
  // Its output is identical to the delivered signal and also feeds the LUFS meter.
  if (outputProtectionAnalyserNode) {
    finalProtectionNode.connect(outputProtectionAnalyserNode);
    outputProtectionAnalyserNode.connect(audioContext.destination);
  } else {
    finalProtectionNode.connect(audioContext.destination);
  }

  // Meter after both final trims, so diagnostics/LUFS represent the delivered output.
  connectLoudnessMeterSource();
}

function disconnectAudioEdge(source, destination) {
  if (!source || !destination) return;
  try { source.disconnect(destination); } catch (_) {}
}

// Connect or bypass the 20-band imported correction bank. This avoids running
// twenty flat BiquadFilterNodes on every sample when no custom profile is selected.
function setDeviceCalibrationRouting(enabled) {
  const shouldConnect = enabled === true && Boolean(deviceCalibrationProfile) &&
    deviceTuningType === 'custom' && deviceCalibrationInputNode && deviceCalibrationPreamp &&
    deviceCalibrationFilters.length > 0 && eqHeadroomGain;
  if (Boolean(shouldConnect) === deviceCalibrationRoutingActive) return;
  const input = deviceCalibrationInputNode;
  const lastFilter = deviceCalibrationFilters[deviceCalibrationFilters.length - 1];
  if (!input || !eqHeadroomGain || !deviceCalibrationPreamp || !lastFilter) return;
  if (shouldConnect) {
    disconnectAudioEdge(input, eqHeadroomGain);
    input.connect(deviceCalibrationPreamp);
    let node = deviceCalibrationPreamp;
    deviceCalibrationFilters.forEach((filter) => { node.connect(filter); node = filter; });
    lastFilter.connect(eqHeadroomGain);
  } else {
    disconnectAudioEdge(input, deviceCalibrationPreamp);
    disconnectAudioEdge(input, eqHeadroomGain);
    disconnectAudioEdge(deviceCalibrationPreamp, deviceCalibrationFilters[0]);
    for (let index = 0; index < deviceCalibrationFilters.length - 1; index += 1) {
      disconnectAudioEdge(deviceCalibrationFilters[index], deviceCalibrationFilters[index + 1]);
    }
    disconnectAudioEdge(lastFilter, eqHeadroomGain);
    input.connect(eqHeadroomGain);
  }
  deviceCalibrationRoutingActive = Boolean(shouldConnect);
}

// Optional topology is rebuilt only when an effect crosses its on/off boundary.
// Parameter changes continue to use AudioParam automation and never rebuild a live route.
function rebuildOptionalDspRouting(effectiveSpatial = {}) {
  if (!eqHeadroomGain || !compressorMakeupGain || !abProcessedBoostGain) return;
  const bassActive = bassEnhancerEnabled && bassEnhancerAmount > 0;
  const widthActive = Number(effectiveSpatial.stereoWidth ?? stereoWidth) !== 100;
  const crossfeedActive = effectiveSpatial.crossfeedEnabled === true && Number(effectiveSpatial.crossfeedAmount ?? crossfeedAmount) > 0;
  const spatialActive = effectiveSpatial.spatialEnabled === true && Number(effectiveSpatial.spatialAmount ?? spatialAmount) > 0;
  const calibrationActive = deviceTuningType === 'custom' && Boolean(deviceCalibrationProfile);
  const signature = [bassActive, widthActive, crossfeedActive, spatialActive, calibrationActive].join(':');
  setDeviceCalibrationRouting(calibrationActive);
  if (signature === optionalDspRoutingSignature) return;

  // Remove all possible optional edges. Only these named edges are touched; the
  // A/B analyser, dry branch, master gain, and final protection remain connected.
  disconnectAudioEdge(eqHeadroomGain, bassEnhancerMixGain);
  disconnectAudioEdge(eqHeadroomGain, bassEnhancerFilter);
  disconnectAudioEdge(bassEnhancerWetGain, bassEnhancerMixGain);
  disconnectAudioEdge(bassEnhancerMixGain, compressor);
  disconnectAudioEdge(eqHeadroomGain, compressor);

  disconnectAudioEdge(compressorMakeupGain, stereoWidthSplitter);
  disconnectAudioEdge(compressorMakeupGain, abProcessedBoostGain);
  disconnectAudioEdge(stereoWidthSplitter, stereoWidthMatrixGains[0]);
  disconnectAudioEdge(stereoWidthSplitter, stereoWidthMatrixGains[1]);
  disconnectAudioEdge(stereoWidthSplitter, stereoWidthMatrixGains[2]);
  disconnectAudioEdge(stereoWidthSplitter, stereoWidthMatrixGains[3]);
  stereoWidthMatrixGains.forEach((node) => disconnectAudioEdge(node, stereoWidthMerger));
  disconnectAudioEdge(stereoWidthMerger, crossfeedSplitter);

  disconnectAudioEdge(crossfeedSplitter, crossfeedDirectGains[0]);
  disconnectAudioEdge(crossfeedSplitter, crossfeedDirectGains[1]);
  disconnectAudioEdge(crossfeedDirectGains[0], crossfeedMerger);
  disconnectAudioEdge(crossfeedDirectGains[1], crossfeedMerger);
  disconnectAudioEdge(crossfeedSplitter, crossfeedFilters[0]);
  disconnectAudioEdge(crossfeedSplitter, crossfeedFilters[1]);
  crossfeedFilters.forEach((node, index) => {
    disconnectAudioEdge(node, crossfeedDelays[index]);
    disconnectAudioEdge(crossfeedDelays[index], crossfeedSendGains[index]);
    disconnectAudioEdge(crossfeedSendGains[index], crossfeedMerger);
  });
  disconnectAudioEdge(crossfeedMerger, spatialMixGain);
  disconnectAudioEdge(crossfeedMerger, spatialConvolver);
  disconnectAudioEdge(spatialConvolver, spatialWetGain);
  disconnectAudioEdge(spatialWetGain, spatialMixGain);
  disconnectAudioEdge(spatialMixGain, abProcessedBoostGain);

  if (bassActive) {
    eqHeadroomGain.connect(bassEnhancerMixGain);
    eqHeadroomGain.connect(bassEnhancerFilter);
    bassEnhancerFilter.connect(bassEnhancerShaper);
    bassEnhancerShaper.connect(bassEnhancerWetGain);
    bassEnhancerWetGain.connect(bassEnhancerMixGain);
    bassEnhancerMixGain.connect(compressor);
  } else {
    eqHeadroomGain.connect(compressor);
  }

  let widthOutput = compressorMakeupGain;
  if (widthActive) {
    compressorMakeupGain.connect(stereoWidthSplitter);
    const [widthLL, widthLR, widthRL, widthRR] = stereoWidthMatrixGains;
    stereoWidthSplitter.connect(widthLL, 0); widthLL.connect(stereoWidthMerger, 0, 0);
    stereoWidthSplitter.connect(widthLR, 1); widthLR.connect(stereoWidthMerger, 0, 0);
    stereoWidthSplitter.connect(widthRL, 0); widthRL.connect(stereoWidthMerger, 0, 1);
    stereoWidthSplitter.connect(widthRR, 1); widthRR.connect(stereoWidthMerger, 0, 1);
    widthOutput = stereoWidthMerger;
  }

  let crossfeedOutput = widthOutput;
  if (crossfeedActive) {
    widthOutput.connect(crossfeedSplitter);
    const [directLeft, directRight] = crossfeedDirectGains;
    const [filterLeft, filterRight] = crossfeedFilters;
    const [delayLeft, delayRight] = crossfeedDelays;
    const [sendLeft, sendRight] = crossfeedSendGains;
    crossfeedSplitter.connect(directLeft, 0); directLeft.connect(crossfeedMerger, 0, 0);
    crossfeedSplitter.connect(directRight, 1); directRight.connect(crossfeedMerger, 0, 1);
    crossfeedSplitter.connect(filterLeft, 1); filterLeft.connect(delayLeft); delayLeft.connect(sendLeft); sendLeft.connect(crossfeedMerger, 0, 0);
    crossfeedSplitter.connect(filterRight, 0); filterRight.connect(delayRight); delayRight.connect(sendRight); sendRight.connect(crossfeedMerger, 0, 1);
    crossfeedOutput = crossfeedMerger;
  }

  if (spatialActive) {
    crossfeedOutput.connect(spatialMixGain);
    crossfeedOutput.connect(spatialConvolver);
    spatialConvolver.connect(spatialWetGain);
    spatialWetGain.connect(spatialMixGain);
    spatialMixGain.connect(abProcessedBoostGain);
  } else {
    crossfeedOutput.connect(abProcessedBoostGain);
  }

  optionalDspWidthOutputNode = widthOutput;
  optionalDspCrossfeedOutputNode = crossfeedOutput;
  optionalDspRoutingSignature = signature;
}

// EN: Estimates whether current gain/EQ settings could create excessive output peaks.
// RU: Оценивает риск чрезмерных пиков при текущей громкости и настройках EQ.
// UK: Оцінює ризик надмірних піків за поточної гучності та налаштувань EQ.
function isExcessiveGainRisk() {
  if (currentMuted || currentVolume <= 0) return false;
  const automaticPreset = autoGenreEnabled ? getSelectedAutoGenreProfile() : null;
  // The master switches own power; a genre profile only changes risk when its effective recommendation adds EQ.
  const effectiveBassEnabled = bassBoostEnabled;
  const effectiveBassDb = autoGenreEnabled && !autoGenreBassManualOverride
    ? (automaticPreset ? automaticPreset.bassBoostDb : 3) : bassBoostDb;
  const effectiveVoiceEnabled = voiceBoostEnabled;
  const effectiveVoiceDb = autoGenreEnabled && !autoGenreVoiceManualOverride
    ? (automaticPreset ? automaticPreset.voiceBoostDb : 1) : voiceBoostDb;
  const effectiveVolumeTrimDb = automaticPreset ? automaticPreset.volumeTrimDb : 0;
  const effectiveVolume = Math.min(6, currentVolume * Math.pow(10, effectiveVolumeTrimDb / 20));
  return effectiveVolume >= 5 ||
    (effectiveVolume >= 3 && effectiveBassEnabled && effectiveBassDb >= 3) ||
    (effectiveVolume >= 4 && effectiveVoiceEnabled && effectiveVoiceDb >= 5);
}

// EN: Publishes current limiter, peak, and high-gain status to the extension UI.
// RU: Передаёт интерфейсу состояние ограничителя, пиков и чрезмерного усиления.
// UK: Передає інтерфейсу стан обмежувача, піків і надмірного підсилення.
function publishProtectionStatus(force = false, peak = 0) {
  const active = Boolean(currentStream && outputProtectionAnalyserNode && outputProtectionTimeDomainBuffer);
  const peakStatus = VCPRuntimeResilience.getOutputPeakStatus(peak, loudnessMetrics.truePeakDbtp);
  const clipping = active && (peakStatus.clipping || Date.now() < clippingHoldUntil);
  const nearCeiling = active && peakStatus.nearCeiling;
  const highGain = isExcessiveGainRisk();
  const compressorReductionDb = compressor && Number.isFinite(compressor.reduction) ? Math.max(0, -compressor.reduction) : 0;
  const limiterReductionDb = limiter && Number.isFinite(limiter.reduction) ? Math.max(0, -limiter.reduction) : 0;
  const nightModeReductionDb = nightModeCompressor && nightModeEnabled && Number.isFinite(nightModeCompressor.reduction)
    ? Math.max(0, -nightModeCompressor.reduction) : 0;
  const reductionBucket = (value) => Math.round(value * 2) / 2;
  const compressorBucket = reductionBucket(compressorReductionDb);
  const limiterBucket = reductionBucket(limiterReductionDb);
  const nightBucket = reductionBucket(nightModeReductionDb);
  const truePeakBucket = reductionBucket(truePeakLimiterReductionDb);
  const samplePeakProtectionActive = samplePeakProtectionRoutingActive;
  const voiceDynamicsFallbackActive = ['unavailable', 'runtime-error', 'fallback-error'].includes(voiceDynamicsStatus);
  const signature = `${active}:${peakLimiterEnabled}:${nearCeiling}:${clipping}:${highGain}:${compressorBucket}:${limiterBucket}:${nightBucket}:${truePeakBucket}:${truePeakLimiterStatus}:${samplePeakProtectionActive}:${voiceDynamicsStatus}`;
  if (!force && signature === lastProtectionSignature) return;
  lastProtectionSignature = signature;
  chrome.runtime.sendMessage({
    type: 'AUDIO_PROTECTION_STATUS',
    target: 'popup',
    active,
    peakLimiterEnabled,
    nearCeiling,
    clipping,
    highGain,
    compressorReductionDb: compressorBucket,
    limiterReductionDb: limiterBucket,
    nightModeReductionDb: nightBucket,
    truePeakReductionDb: truePeakBucket,
    truePeakLimiterStatus,
    samplePeakProtectionActive,
    voiceDynamicsStatus,
    voiceDynamicsFallbackActive,
    peak: Number.isFinite(peak) ? Math.round(peak * 1000) / 1000 : 0
  }).catch(() => {});
}

// EN: Chooses a bounded sampling interval for peak monitoring.
// RU: Выбирает ограниченный интервал измерения звуковых пиков.
// UK: Вибирає обмежений інтервал вимірювання звукових піків.
function getProtectionSampleIntervalMs() {
  // Read overlapping time-domain windows so short peaks are less likely to fall
  // between polls. The interval adapts to the active context's sample rate and
  // is bounded to avoid excessive background work on unusual audio devices.
  if (!audioContext || !outputProtectionAnalyserNode || !Number.isFinite(audioContext.sampleRate) || audioContext.sampleRate <= 0) return 40;
  const windowDurationMs = (outputProtectionAnalyserNode.fftSize / audioContext.sampleRate) * 1000;
  return Math.max(10, Math.min(100, Math.floor(windowDurationMs * 0.75)));
}

// EN: Starts monitoring the active output signal for clipping-risk peaks.
// RU: Запускает наблюдение за выходным сигналом для обнаружения опасных пиков.
// UK: Запускає спостереження за вихідним сигналом для виявлення небезпечних піків.
function startProtectionMonitor() {
  if (protectionTimer) clearInterval(protectionTimer);
  protectionTimer = setInterval(() => {
    if (!currentStream || !outputProtectionAnalyserNode || !outputProtectionTimeDomainBuffer) {
      publishProtectionStatus();
      return;
    }
    let peak = 0;
    let sumSquares = 0;
    try {
      outputProtectionAnalyserNode.getFloatTimeDomainData(outputProtectionTimeDomainBuffer);
      for (let index = 0; index < outputProtectionTimeDomainBuffer.length; index += 1) {
        const sample = Number.isFinite(outputProtectionTimeDomainBuffer[index]) ? outputProtectionTimeDomainBuffer[index] : 0;
        const absolute = Math.abs(sample);
        if (absolute > peak) peak = absolute;
        sumSquares += sample * sample;
      }
    } catch (error) {
      console.warn('Could not read audio peak level:', errorMessage(error));
    }
    lastPeakSample = Math.round(peak * 1000) / 1000;
    if (peak >= 0.0001) lastSignalDetectedAt = Date.now();
    // Classify clipping only at the delivered-output point. Prefer post-protection
    // True Peak; use the same analyser's sample peak only if the user disabled TP metering.
    const outputPeakStatus = VCPRuntimeResilience.getOutputPeakStatus(peak, loudnessMetrics.truePeakDbtp);
    if (outputPeakStatus.clipping) clippingHoldUntil = Date.now() + 1200;
    publishProtectionStatus(false, peak);
    // Persist one small quality sample every five seconds. Reuse the protection
    // buffer above so history adds no extra analyser reads or high-frequency messages.
    const nowMs = Date.now();
    if (nowMs - lastAudioQualityHistorySampleAt >= 5000) {
      lastAudioQualityHistorySampleAt = nowMs;
      const rms = Math.sqrt(sumSquares / Math.max(1, outputProtectionTimeDomainBuffer.length));
      const toDb = (value) => 20 * Math.log10(Math.max(1e-6, value));
      chrome.runtime.sendMessage({
        type: 'AUDIO_QUALITY_SAMPLE', target: 'history', tabId: currentTabId, timestamp: nowMs,
        rmsDb: toDb(rms), peakDb: toDb(peak),
        shortTermLufs: Number.isFinite(loudnessMetrics.shortTermLufs) ? loudnessMetrics.shortTermLufs : null,
          nearCeiling: outputPeakStatus.nearCeiling,
        clipping: outputPeakStatus.clipping
      }).catch(() => {});
    }
  }, getProtectionSampleIntervalMs());
}

// EN: Apply the selected global/site level, adaptive genre dB values, master switches and protection settings to Web Audio.
// RU: Применяет к Web Audio общую/сайт-громкость, адаптивные значения жанра, главные переключатели и защиту.
// UK: Застосовує до Web Audio загальну/сайт-гучність, адаптивні значення жанру, головні перемикачі та захист.
const DEVICE_TUNING_CURVES = Object.freeze({
  neutral: [0, 0, 0, 0],
  // Subtle general voicing only; response varies substantially between models.
  headphones: [0.6, -0.35, 0.35, -0.25],
  speakers: [0.25, -0.4, 0.2, 0.15]
});

function applyDeviceTuning(now) {
  if (!deviceTuningFilters.length) return [0, 0, 0, 0];
  const base = deviceTuningType === 'custom' ? DEVICE_TUNING_CURVES.neutral : (DEVICE_TUNING_CURVES[deviceTuningType] || DEVICE_TUNING_CURVES.neutral);
  const scale = deviceTuningStrength / 100;
  return base.map((value) => Math.max(-1, Math.min(1, value * scale)));
}

// Applies a bounded transition to the master output gain. Large upward changes
// are ramped instead of jumping immediately; smaller changes retain the normal
// smoothing path. The target level itself is never altered.
function scheduleProtectedOutputGain(gainParam, targetGain, now, protectionEnabled, smoothOutput = false) {
  if (!gainParam || !Number.isFinite(targetGain) || !Number.isFinite(now)) return { mode: 'skipped' };
  const canHoldCurrentValue = typeof gainParam.cancelAndHoldAtTime === 'function';
  if (canHoldCurrentValue) gainParam.cancelAndHoldAtTime(now);
  const previousGain = Number.isFinite(gainParam.value) ? Math.max(0, gainParam.value) : 0;
  const increaseDb = previousGain > 0.0001 && targetGain > previousGain
    ? 20 * Math.log10(targetGain / previousGain) : 0;
  if (protectionEnabled && increaseDb >= 2.0) {
    const rampSeconds = Math.min(1.25, Math.max(0.28, 0.24 + increaseDb * 0.075));
    if (!canHoldCurrentValue) {
      gainParam.cancelScheduledValues(now);
      gainParam.setValueAtTime(previousGain, now);
    }
    gainParam.linearRampToValueAtTime(targetGain, now + rampSeconds);
    return { mode: 'ramp', increaseDb, rampSeconds, from: previousGain, to: targetGain };
  }
  if (!canHoldCurrentValue) {
    gainParam.cancelScheduledValues(now);
    gainParam.setValueAtTime(previousGain, now);
  }
  gainParam.setTargetAtTime(targetGain, now, smoothOutput ? 0.18 : 0.025);
  return { mode: 'target', increaseDb, from: previousGain, to: targetGain };
}

function applyAudioSettings(options = {}) {
  if (!audioContext) return;
  const now = audioContext.currentTime;
  const automaticPreset = autoGenreEnabled ? getSelectedAutoGenreProfile() : null;
  const effectiveBassEnabled = bassBoostEnabled;
  const effectiveBassDb = autoGenreEnabled && !autoGenreBassManualOverride
    ? (automaticPreset ? automaticPreset.bassBoostDb : 3) : bassBoostDb;
  const effectiveVoiceEnabled = voiceBoostEnabled;
  const effectiveVoiceDb = autoGenreEnabled && !autoGenreVoiceManualOverride
    ? (automaticPreset ? automaticPreset.voiceBoostDb : 1) : voiceBoostDb;
  const effectiveVolumeTrimDb = automaticPreset ? automaticPreset.volumeTrimDb : 0;
  const effectiveGraphicEqBands = graphicEqAuto
    ? (automaticPreset && Array.isArray(automaticPreset.graphicEqBands) ? automaticPreset.graphicEqBands : [-1, 0, 0, 1, 1])
    : graphicEqBands;
  const effectiveOutputVolume = currentMuted ? 0 : Math.min(6, currentVolume * Math.pow(10, effectiveVolumeTrimDb / 20));
  const autoSpatial = advancedControlModes.spatialEffectsMode === 'auto';
  const effectiveSpatial = autoSpatial
    ? (deviceTuningType === 'headphones'
      ? { stereoWidth: 100, crossfeedEnabled: true, crossfeedAmount: 18, spatialEnabled: false, spatialAmount: 0 }
      : deviceTuningType === 'speakers'
        ? { stereoWidth: 108, crossfeedEnabled: false, crossfeedAmount: 0, spatialEnabled: true, spatialAmount: 12 }
        : { stereoWidth: 100, crossfeedEnabled: false, crossfeedAmount: 0, spatialEnabled: false, spatialAmount: 0 })
    : { stereoWidth, crossfeedEnabled, crossfeedAmount, spatialEnabled, spatialAmount };
  const deviceTuningGains = typeof applyDeviceTuning === 'function' ? applyDeviceTuning(now) : [0, 0, 0, 0];
  rebuildOptionalDspRouting(effectiveSpatial);
  const compressorActive = compressorEnabled;
  // Keep the effective values in the function scope shared by the DynamicsCompressorNode
  // and its makeup-compensation stage. Previously these consts lived inside `if (compressor)`
  // but were read below, which threw ReferenceError during every capture startup.
  const compressorParameters = VCPManualAutoControls.getCompressorRuntimeParameters(
    advancedControlModes, compressorActive, compressorStrength
  );
  if (compressor) {
    // Main programme dynamics remain independent of Night Mode. The separate Night Mode
    // compressor below provides levelling, while the final -6 dB trim remains deterministic.
    compressor.threshold.setTargetAtTime(compressorParameters.thresholdDb, now, 0.06);
    compressor.knee.setTargetAtTime(compressorParameters.kneeDb, now, 0.06);
    compressor.ratio.setTargetAtTime(compressorParameters.ratio, now, 0.06);
    compressor.attack.setTargetAtTime(compressorParameters.attackSeconds, now, 0.06);
    compressor.release.setTargetAtTime(compressorParameters.releaseSeconds, now, 0.06);
  }
  if (compressorMakeupGain) {
    applyDynamicsMakeupCompensation(
      'programme', compressorMakeupGain, compressorParameters, compressorParameters.userMakeupDb
    );
  }
  if (nightModeCompressor && nightModeCompressorMakeupGain) {
    const nightParameters = nightModeEnabled
      ? { thresholdDb: -24, kneeDb: 6, ratio: 3, attackSeconds: 0.010, releaseSeconds: 0.250, userMakeupDb: 0 }
      : { thresholdDb: 0, kneeDb: 0, ratio: 1, attackSeconds: 0.010, releaseSeconds: 0.250, userMakeupDb: 0 };
    nightModeCompressor.threshold.setTargetAtTime(nightParameters.thresholdDb, now, 0.08);
    nightModeCompressor.knee.setTargetAtTime(nightParameters.kneeDb, now, 0.08);
    nightModeCompressor.ratio.setTargetAtTime(nightParameters.ratio, now, 0.08);
    nightModeCompressor.attack.setTargetAtTime(nightParameters.attackSeconds, now, 0.08);
    nightModeCompressor.release.setTargetAtTime(nightParameters.releaseSeconds, now, 0.08);
    applyDynamicsMakeupCompensation('night-mode', nightModeCompressorMakeupGain, nightParameters, 0);
  }
  if (peakLimiterAttenuationGain) {
    peakLimiterAttenuationGain.gain.setTargetAtTime(getPeakLimiterOutputGain(peakLimiterEnabled), now, 0.08);
  }
  if (nightModeAttenuationGain) {
    nightModeAttenuationGain.gain.setTargetAtTime(getNightModeOutputGain(nightModeEnabled), now, 0.08);
  }
  if (!advancedControlModes.loudnessNormalizationEnabled && loudnessNormalizationGain) {
    loudnessNormalizationGainDb = 0;
    loudnessNormalizationGain.gain.setTargetAtTime(1, now, 0.8);
  }
  if (limiter) {
    // Keep the selected ceiling independent from master volume. Lowering the
    // threshold as the user raises the slider counteracted the requested gain
    // (at 400–600% it could remove several dB of the boost). The limiter still
    // catches peaks at the selected protection ceiling; Clip Guard remains last.
    const profiles = {
      transparent: { threshold: -1.4, ratio: 12, knee: 5, attack: 0.004, release: 0.09 },
      balanced: { threshold: -2.5, ratio: 20, knee: 6, attack: 0.003, release: 0.12 },
      strong: { threshold: -4.0, ratio: 30, knee: 8, attack: 0.0015, release: 0.18 }
    };
    const profile = profiles[protectionMode] || profiles.balanced;
    const manualLimiter = advancedControlModes.peakLimiterMode === 'manual';
    const limiterParameters = {
      thresholdDb: manualLimiter ? advancedControlModes.peakLimiterManualCeilingDb : profile.threshold,
      ratio: manualLimiter ? 20 : Math.min(20, profile.ratio),
      kneeDb: manualLimiter ? 0 : profile.knee
    };
    limiter.threshold.setTargetAtTime(limiterParameters.thresholdDb, now, 0.10);
    limiter.ratio.setTargetAtTime(limiterParameters.ratio, now, 0.10);
    limiter.knee.setTargetAtTime(limiterParameters.kneeDb, now, 0.10);
    limiter.attack.setTargetAtTime(manualLimiter ? advancedControlModes.peakLimiterManualAttackMs / 1000 : profile.attack, now, 0.10);
    limiter.release.setTargetAtTime(manualLimiter ? advancedControlModes.peakLimiterManualReleaseMs / 1000 : profile.release, now, 0.10);
    if (limiterMakeupGain) {
      if (peakLimiterEnabled) {
        applyDynamicsMakeupCompensation('limiter', limiterMakeupGain, limiterParameters, 0);
      } else {
        activeLimiterMakeupTarget = null;
        limiterMakeupGain.gain.setTargetAtTime(1, now, 0.08);
      }
    }
  }
  const automaticGenreProfile = autoGenreEnabled ? getSelectedAutoGenreProfile() : null;
  const effectiveParametricEqBands = parametricEqAuto
    ? (automaticGenreProfile && VCPParametricEq.isValidBands(automaticGenreProfile.parametricEqBands)
      ? automaticGenreProfile.parametricEqBands : VCPParametricEq.createDefaultBands())
    : parametricEqBands;
  const bassProfile = VCPProAudioVoicing.getBassProfile(bassToneMode);
  let lowFrequencyBoostScale = 1;
  const scalePositiveLowCorrection = (gain, frequency) =>
    Number(gain) > 0 && Number(frequency) >= 50 && Number(frequency) <= 150
      ? Number(gain) * lowFrequencyBoostScale : Number(gain) || 0;
  if (parametricEqPreampGain) {
    const preampDb = parametricEqEnabled ? parametricEqPreampDb : 0;
    parametricEqPreampGain.gain.setTargetAtTime(Math.pow(10, preampDb / 20), now, 0.08);
  }
  if (eqHeadroomGain) {
    // Estimate the actual cascaded EQ response across frequency instead of adding every
    // positive band together (the old sum badly over-attenuated unrelated frequencies).
    const voiceProfile = VCPProAudioVoicing.getVoiceProfile(voiceToneMode);
    const headroomFilters = [];
    const addFilter = (type, frequency, q, gain) => {
      if (Number.isFinite(frequency) && Number.isFinite(q) && Number.isFinite(gain) && Math.abs(gain) > 0.001) {
        headroomFilters.push({ type, frequency, q, gain });
      }
    };
    if (effectiveBassEnabled) {
      addFilter(bassProfile.main.type, bassProfile.main.frequency, bassProfile.main.q, effectiveBassDb * bassProfile.main.scale);
      addFilter(bassProfile.contour.type, bassProfile.contour.frequency, bassProfile.contour.q, effectiveBassDb * bassProfile.contour.scale);
    }
    if (effectiveVoiceEnabled) {
      addFilter('peaking', voiceProfile.bodyFrequency, voiceProfile.bodyQ, effectiveVoiceDb * voiceProfile.bodyScale);
      addFilter('peaking', voiceProfile.presenceFrequency, voiceProfile.presenceQ, effectiveVoiceDb * voiceProfile.presenceScale);
      addFilter('peaking', voiceProfile.sibilanceFrequency, voiceProfile.sibilanceQ, effectiveVoiceDb * voiceProfile.sibilanceScale);
    }
    if (graphicEqEnabled) {
      [60, 250, 1000, 4000, 12000].forEach((frequency, index) => addFilter('peaking', frequency, 0.85, effectiveGraphicEqBands[index]));
    }
    const activeParametricIndices = VCPParametricEq.activeIndices(parametricEqMode);
    if (parametricEqEnabled) {
      activeParametricIndices.forEach((index) => {
        const band = effectiveParametricEqBands[index];
        if (band) addFilter('peaking', band.frequency, band.q, band.gain);
      });
    }
    const deviceDefinitions = [
      { type: 'lowshelf', frequency: 95, q: 0.707 },
      { type: 'peaking', frequency: 280, q: 0.85 },
      { type: 'peaking', frequency: 3200, q: 0.9 },
      { type: 'highshelf', frequency: 9500, q: 0.707 }
    ];
    deviceDefinitions.forEach((item, index) => addFilter(item.type, item.frequency, item.q, deviceTuningGains[index] || 0));
    const calibration = deviceTuningType === 'custom' ? deviceCalibrationProfile : null;
    const calibrationScale = deviceTuningStrength / 100;
    if (calibration) calibration.filters.forEach((item) => addFilter(item.type, item.frequency, item.q, item.gain * calibrationScale));
    // C-06: cap the combined positive correction of every EQ filter centred in
    // 50–150 Hz (Bass, Graphic/PEQ, Device Tuning and imported calibration) at +5 dB.
    // Negative cuts are not scaled. Stored presets are never rewritten; only the
    // effective DSP gains are reduced for this render configuration.
    const lowFrequencyPositiveFilters = headroomFilters.filter((item) =>
      item.frequency >= 50 && item.frequency <= 150 && item.gain > 0
    );
    if (typeof VCPEqHeadroom !== 'undefined' && typeof VCPEqHeadroom.limitRegionBoostScale === 'function') {
      lowFrequencyBoostScale = VCPEqHeadroom.limitRegionBoostScale(
        lowFrequencyPositiveFilters, audioContext.sampleRate, 50, 150, 5
      );
    } else {
      lowFrequencyBoostScale = Math.min(1, 5 / Math.max(5, lowFrequencyPositiveFilters.reduce((sum, item) => sum + item.gain, 0)));
    }
    const effectiveHeadroomFilters = headroomFilters.map((item) => ({
      ...item,
      gain: item.frequency >= 50 && item.frequency <= 150 && item.gain > 0
        ? item.gain * lowFrequencyBoostScale : item.gain
    }));
    const preampDb = (parametricEqEnabled ? parametricEqPreampDb : 0) + (calibration ? calibration.preampDb * calibrationScale : 0);
    const peakEqBoostDb = typeof VCPEqHeadroom !== 'undefined'
      ? VCPEqHeadroom.estimatePeakBoostDb(effectiveHeadroomFilters, audioContext.sampleRate, preampDb)
      : Math.max(0, preampDb + effectiveHeadroomFilters.reduce((sum, item) => sum + Math.max(0, item.gain) * 0.25, 0));
    const nonlinearMarginDb = (bassEnhancerEnabled ? 0.25 + bassEnhancerAmount * 0.004 : 0) +
      (effectiveSpatial.spatialEnabled ? effectiveSpatial.spatialAmount * 0.003 : 0) +
      20 * Math.log10(Math.max(1, effectiveSpatial.stereoWidth / 100));
    // Leave 1.5 dB for transients; the final limiter/Clip Guard handles residual peaks.
    // Cap only the pre-attenuation, not the user's audible master-volume setting.
    const compensationDb = Math.max(0, Math.min(10, peakEqBoostDb + nonlinearMarginDb - 1.5));
    const compensationGain = Math.pow(10, -compensationDb / 20);
    eqHeadroomGain.gain.setTargetAtTime(compensationGain, now, 0.08);
    const masterGainDb = 20 * Math.log10(Math.max(0.0001, effectiveOutputVolume));
    const estimatedPeakDb = masterGainDb + peakEqBoostDb + nonlinearMarginDb - compensationDb;
    updateAdaptiveClipGuard(estimatedPeakDb);
  }
  deviceTuningFilters.forEach((filter, index) => {
    const frequency = [95, 280, 3200, 9500][index];
    filter.gain.setTargetAtTime(scalePositiveLowCorrection(deviceTuningGains[index] || 0, frequency), now, 0.10);
  });
  if (bassEnhancerShaper && bassEnhancerWetGain) {
    if (bassEnhancerCurveAmount !== bassEnhancerAmount) {
      bassEnhancerShaper.curve = createBassEnhancerCurve(bassEnhancerAmount);
      bassEnhancerCurveAmount = bassEnhancerAmount;
    }
    bassEnhancerWetGain.gain.setTargetAtTime(bassEnhancerEnabled ? (bassEnhancerAmount / 100) * 0.22 : 0, now, 0.12);
  }
  if (stereoWidthMatrixGains.length === 4) {
    const width = effectiveSpatial.stereoWidth / 100;
    const direct = (1 + width) / 2;
    const cross = (1 - width) / 2;
    const matrix = [direct, cross, cross, direct];
    stereoWidthMatrixGains.forEach((node, index) => node.gain.setTargetAtTime(matrix[index], now, 0.08));
  }
  if (crossfeedSendGains.length === 2) {
    const requestedCrossfeedSend = effectiveSpatial.crossfeedEnabled
      ? (effectiveSpatial.crossfeedAmount / 100) * 0.5 : 0;
    // Normalize direct + crossfeed contributions to unity for correlated low-frequency mono content.
    const crossfeedNormalization = 1 / (1 + requestedCrossfeedSend);
    const crossfeedGain = requestedCrossfeedSend * crossfeedNormalization;
    const directGain = crossfeedNormalization;
    crossfeedSendGains.forEach((node) => node.gain.setTargetAtTime(crossfeedGain, now, 0.10));
    crossfeedDirectGains.forEach((node) => node.gain.setTargetAtTime(directGain, now, 0.10));
  }
  if (spatialWetGain) {
    spatialWetGain.gain.setTargetAtTime(effectiveSpatial.spatialEnabled ? (effectiveSpatial.spatialAmount / 100) * 0.28 : 0, now, 0.16);
  }
  if (gainNode) {
    // Large upward jumps use a short ramp; the chosen final gain remains exact.
    scheduleProtectedOutputGain(
      gainNode.gain, effectiveOutputVolume, now,
      advancedControlModes.suddenVolumeProtectionEnabled !== false,
      options.smoothOutput === true
    );
  }
  const voiceProfile = VCPProAudioVoicing.getVoiceProfile(voiceToneMode);
  if (bassBoostFilter) {
    bassBoostFilter.type = bassProfile.main.type;
    bassBoostFilter.frequency.setTargetAtTime(bassProfile.main.frequency, now, 0.10);
    bassBoostFilter.Q.setTargetAtTime(bassProfile.main.q, now, 0.10);
    bassBoostFilter.gain.setTargetAtTime(effectiveBassEnabled ? scalePositiveLowCorrection(effectiveBassDb * bassProfile.main.scale, bassProfile.main.frequency) : 0, now, 0.10);
  }
  if (bassContourFilter) {
    bassContourFilter.type = bassProfile.contour.type;
    bassContourFilter.frequency.setTargetAtTime(bassProfile.contour.frequency, now, 0.10);
    bassContourFilter.Q.setTargetAtTime(bassProfile.contour.q, now, 0.10);
    bassContourFilter.gain.setTargetAtTime(effectiveBassEnabled ? scalePositiveLowCorrection(effectiveBassDb * bassProfile.contour.scale, bassProfile.contour.frequency) : 0, now, 0.10);
  }
  if (voiceBodyFilter) {
    voiceBodyFilter.frequency.setTargetAtTime(voiceProfile.bodyFrequency, now, 0.10);
    voiceBodyFilter.Q.setTargetAtTime(voiceProfile.bodyQ, now, 0.10);
    voiceBodyFilter.gain.setTargetAtTime(effectiveVoiceEnabled ? effectiveVoiceDb * voiceProfile.bodyScale : 0, now, 0.10);
  }
  if (voicePresenceFilter) {
    voicePresenceFilter.frequency.setTargetAtTime(voiceProfile.presenceFrequency, now, 0.10);
    voicePresenceFilter.Q.setTargetAtTime(voiceProfile.presenceQ, now, 0.10);
    voicePresenceFilter.gain.setTargetAtTime(effectiveVoiceEnabled ? effectiveVoiceDb * voiceProfile.presenceScale : 0, now, 0.10);
  }
  if (voiceSibilanceFilter) {
    voiceSibilanceFilter.frequency.setTargetAtTime(voiceProfile.sibilanceFrequency, now, 0.10);
    voiceSibilanceFilter.Q.setTargetAtTime(voiceProfile.sibilanceQ, now, 0.10);
    voiceSibilanceFilter.gain.setTargetAtTime(effectiveVoiceEnabled ? effectiveVoiceDb * voiceProfile.sibilanceScale : 0, now, 0.10);
  }
  graphicEqFilters.forEach((filter, index) => {
    const frequency = [60, 250, 1000, 4000, 12000][index];
    const gain = graphicEqEnabled ? scalePositiveLowCorrection(effectiveGraphicEqBands[index], frequency) : 0;
    // Give profile changes a softer transition so the equalizer never snaps audibly between tracks.
    filter.gain.setTargetAtTime(gain, now, graphicEqAuto ? 0.28 : 0.08);
  });
  const activeParametricIndices = new Set(VCPParametricEq.activeIndices(parametricEqMode));
  parametricEqFilters.forEach((filter, index) => {
    const band = effectiveParametricEqBands[index];
    filter.frequency.setTargetAtTime(band.frequency, now, 0.08);
    filter.Q.setTargetAtTime(band.q, now, 0.08);
    const gain = parametricEqEnabled && activeParametricIndices.has(index)
      ? scalePositiveLowCorrection(band.gain, band.frequency) : 0;
    filter.gain.setTargetAtTime(gain, now, 0.10);
  });

  // Imported device corrections are independent from the genre and music EQ banks.
  const calibration = deviceTuningType === 'custom' ? deviceCalibrationProfile : null;
  const calibrationScale = deviceTuningStrength / 100;
  if (deviceCalibrationPreamp) {
    const preampDb = calibration ? calibration.preampDb * calibrationScale : 0;
    deviceCalibrationPreamp.gain.setTargetAtTime(Math.pow(10, preampDb / 20), now, 0.12);
  }
  deviceCalibrationFilters.forEach((filter, index) => {
    const definition = calibration && calibration.filters[index];
    if (definition) {
      filter.type = definition.type;
      filter.frequency.setTargetAtTime(definition.frequency, now, 0.12);
      filter.Q.setTargetAtTime(definition.q, now, 0.12);
      filter.gain.setTargetAtTime(scalePositiveLowCorrection(definition.gain * calibrationScale, definition.frequency), now, 0.12);
    } else {
      filter.gain.setTargetAtTime(0, now, 0.12);
    }
  });
}

// EN: Persists global genre analysis without changing independent Bass/Voice AUTO/MANUAL choices.
// RU: Сохраняет общий режим определения жанра, не меняя независимые режимы Bass/Voice AUTO/РУЧНОЙ.
// UK: Зберігає загальний режим визначення жанру, не змінюючи незалежні режими Bass/Voice AUTO/РУЧНИЙ.
function setAutoGenreEnabled(enabled) {
  const next = enabled === true;
  if (autoGenreEnabled === next) {
    if (next && currentStream && analyserNode && !autoGenreTimer) startAutoGenreLoop();
    if (!next && autoGenreTimer) stopAutoGenreLoop();
    publishAutoGenreStatus(true);
    return;
  }
  autoGenreEnabled = next;
  // Global genre detection is independent from the per-effect AUTO/MANUAL choices.
  // Keep the user's Bass/Voice mode selections when detection is paused or resumed.
  autoGenreSamples = [];
  genrePreviousSpectrum = null;
  autoGenreLastCandidate = null;
  autoGenreCandidateStreak = 0;
  if (!next) {
    stopAutoGenreLoop();
    currentAutoGenre = null;
    currentAutoGenreConfidence = 0;
    currentAutoGenreSource = null;
    currentAutoGenreProfile = null;
    applyAudioSettings(); // Return immediately to the user's saved/manual EQ values.
    publishAutoGenreStatus(true);
    return;
  }
  currentAutoGenre = null;
  currentAutoGenreConfidence = 0;
  currentAutoGenreSource = null;
  currentAutoGenreProfile = null;
  if (currentStream && analyserNode) startAutoGenreLoop();
  applyAudioSettings();
  publishAutoGenreStatus(true);
}

// EN: Starts periodic audio analysis while capture and auto genre mode are active.
// RU: Запускает периодический анализ звука, пока активны захват и автоопределение жанра.
// UK: Запускає періодичний аналіз звуку, доки активні захоплення й автовизначення жанру.
function startAutoGenreLoop() {
  if (autoGenreTimer) clearInterval(autoGenreTimer);
  if (!autoGenreEnabled || !currentStream || !analyserNode) return;
  autoGenreTimer = setInterval(runAutoGenreAnalysis, 1000);
  runAutoGenreAnalysis();
}

// EN: Stops genre-analysis polling and releases its timer.
// RU: Останавливает периодический анализ жанра и освобождает таймер.
// UK: Зупиняє періодичний аналіз жанру та звільняє таймер.
function stopAutoGenreLoop() {
  if (autoGenreTimer) clearInterval(autoGenreTimer);
  autoGenreTimer = null;
}

// EN: Reset genre samples/profile when track identity changes; preserve the user's independent AUTO/MANUAL choices.
// RU: Сбрасывает анализ и профиль при смене трека, сохраняя независимый выбор AUTO/РУЧНОЙ пользователя.
// UK: Скидає аналіз і профіль при зміні треку, зберігаючи незалежний вибір AUTO/РУЧНИЙ користувача.
function updateAutoGenreSourceMetadata(title, trackId, genreHints) {
  const nextTitle = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  const nextTrackId = typeof trackId === 'string' && trackId.trim() ? trackId.trim().slice(0, 280) : currentSourceTrackId;
  const nextGenreHints = Array.isArray(genreHints)
    ? genreHints.filter((hint) => typeof hint === 'string').slice(0, 24).map((hint) => hint.replace(/\s+/g, ' ').trim().slice(0, 100)).filter(Boolean)
    : currentSourceGenreHints;
  const trackChanged = Boolean(nextTrackId && nextTrackId !== currentSourceTrackId &&
    (currentSourceTrackId || currentSourceTitle || currentAutoGenre || currentAutoGenreSource));
  const titleChanged = nextTitle !== currentSourceTitle;
  const hintsChanged = JSON.stringify(nextGenreHints) !== JSON.stringify(currentSourceGenreHints);
  if (!trackChanged && !titleChanged && !hintsChanged) return;

  currentSourceTitle = nextTitle;
  if (nextTrackId) currentSourceTrackId = nextTrackId;
  currentSourceGenreHints = nextGenreHints;
  if (trackChanged) {
    // Do not carry analysis or a manual override from the previous video/track.
    // Each track gets a fresh genre decision and its own adaptive tuning.
    autoGenreSamples = [];
    genrePreviousSpectrum = null;
    autoGenreLastCandidate = null;
    autoGenreCandidateStreak = 0;
    currentAutoGenre = null;
    currentAutoGenreConfidence = 0;
    currentAutoGenreSource = null;
    currentAutoGenreProfile = null;
    // A track change resets analysis, not the user's selected AUTO/MANUAL modes.
    applyAudioSettings({ smoothOutput: true });
  } else if (titleChanged || hintsChanged) {
    autoGenreSamples = [];
    genrePreviousSpectrum = null;
    autoGenreLastCandidate = null;
    autoGenreCandidateStreak = 0;
    const metadataResult = classifyGenreFromMetadataHints(currentSourceGenreHints);
    const titleResult = metadataResult || classifyGenreFromTitle(currentSourceTitle);
    if (!titleResult && (currentAutoGenreSource === 'title' || currentAutoGenreSource === 'metadata')) {
      currentAutoGenre = null;
      currentAutoGenreConfidence = 0;
      currentAutoGenreSource = null;
      currentAutoGenreProfile = null;
      applyAudioSettings();
    } else if (titleResult && autoGenreEnabled) {
      setDetectedAutoGenre({ ...titleResult, profile: buildAdaptiveGenreProfile(titleResult.genre) });
    }
  }
  if (autoGenreEnabled && currentStream) runAutoGenreAnalysis();
  else publishAutoGenreStatus(true);
}

// EN: Normalizes text for reliable genre matching across case and punctuation.
// RU: Нормализует текст для сопоставления жанров независимо от регистра и пунктуации.
// UK: Нормалізує текст для зіставлення жанрів незалежно від регістру та пунктуації.
function normalizeGenreText(value) {
  return String(value || '').toLowerCase().replace(/й/g, 'и').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// EN: Match bounded, normalized aliases and prefer the most specific known subgenre; ambiguous titles fall back to audio.
// RU: Сопоставляет нормализованные слова/фразы и выбирает самый конкретный поджанр; неоднозначные названия передаются анализу звука.
// UK: Зіставляє нормалізовані слова/фрази й обирає найконкретніший піджанр; неоднозначні назви передаються аналізу звуку.
function classifyGenreFromTitle(title) {
  // When the optional shared catalogue is unavailable, skip classification cheaply.
  if (!AUTO_GENRE_MATCHERS.length) return null;
  const rawTitle = String(title || '');
  const normalized = normalizeGenreText(rawTitle);
  if (!normalized) return null;
  const titleTokens = normalized.split(' ');
  const padded = ` ${normalized} `;
  // Compute literal ampersand pairs once per title and reuse them for all aliases.
  const rawAmpersandPairs = new Set(
    Array.from(rawTitle.matchAll(/([a-z]+)[ \t]*&[ \t]*([a-z]+)/gi))
      .map((pair) => `${pair[1].toLowerCase()}&${pair[2].toLowerCase()}`)
  );
  const bestByGenre = new Map();

  for (const matcher of AUTO_GENRE_MATCHERS) {
    if (!padded.includes(` ${matcher.alias} `)) continue;

    // Keep a literal ampersand meaningful: "R&B" matches, but "R B" does not.
    // Alternate aliases without ampersands (such as "rock and roll") remain supported.
    if (matcher.sourceAlias.includes('&')) {
      const ampersandPair = matcher.sourceAlias.match(/([a-z]+)[ \t]*&[ \t]*([a-z]+)/i);
      if (ampersandPair) {
        const key = `${ampersandPair[1].toLowerCase()}&${ampersandPair[2].toLowerCase()}`;
        if (!rawAmpersandPairs.has(key)) continue;
      }
    }

    // A bare word like "house" or "rock" inside an ordinary song title is weak evidence.
    // Permit it when the complete title is that genre, or a music-context token is adjacent.
    if (matcher.tokenCount === 1 && AUTO_GENRE_AMBIGUOUS_WORDS.has(matcher.alias) && normalized !== matcher.alias) {
      const index = titleTokens.indexOf(matcher.alias);
      const previous = index > 0 ? titleTokens[index - 1] : '';
      const next = index >= 0 ? titleTokens[index + 1] || '' : '';
      if (!AUTO_GENRE_CONTEXT_WORDS.has(previous) && !AUTO_GENRE_CONTEXT_WORDS.has(next)) continue;
    }

    const previous = bestByGenre.get(matcher.item.id);
    if (!previous || matcher.score > previous.score) bestByGenre.set(matcher.item.id, matcher);
  }

  const candidates = Array.from(bestByGenre.values()).sort((a, b) => b.score - a.score);
  if (!candidates.length) return null;
  // Do not guess when equally strong aliases point to different genres (e.g. "pop rock").
  if (candidates.length > 1 && candidates[0].score === candidates[1].score) return null;

  const best = candidates[0];
  const isExactGenreTitle = normalized === best.alias;
  const contextualGeneric = best.tokenCount === 1 && AUTO_GENRE_AMBIGUOUS_WORDS.has(best.alias);
  const confidence = best.tokenCount > 1
    ? Math.min(0.97, 0.86 + Math.min(20, best.score % 100) * 0.004)
    : (contextualGeneric && !isExactGenreTitle ? 0.80 : (isExactGenreTitle ? 0.84 : 0.88));
  return { genre: best.item.id, confidence, source: 'title' };
}

// EN: Use explicit genre tags published by the player before falling back to title/audio heuristics.
//     Conflicting tags are rejected rather than choosing an arbitrary style.
// RU: Сначала используем явные жанровые теги плеера, затем - название и анализ аудио.
//     Противоречивые теги отклоняются, а не превращаются в случайный выбор жанра.
// UK: Спочатку використовуємо явні жанрові теги плеєра, потім - назву й аналіз аудіо.
//     Суперечливі теги відхиляються, а не перетворюються на випадковий вибір жанру.
function classifyGenreFromMetadataHints(hints) {
  if (!Array.isArray(hints) || !hints.length) return null;
  const uniqueHints = offscreenGenreApi && typeof offscreenGenreApi.uniqueHints === 'function'
    ? offscreenGenreApi.uniqueHints(hints)
    : Array.from(new Set(hints.slice(0, 24).filter((hint) => typeof hint === 'string').map(normalizeGenreText).filter(Boolean)));
  if (uniqueHints.length < 2) return null;
  const scores = new Map();
  for (const hint of uniqueHints) {
    const candidate = classifyGenreFromTitle(hint);
    if (!candidate) continue;
    const current = scores.get(candidate.genre) || { genre: candidate.genre, votes: 0, confidence: 0 };
    current.votes += 1;
    current.confidence = Math.max(current.confidence, candidate.confidence);
    scores.set(candidate.genre, current);
  }
  const ranked = Array.from(scores.values()).map((item) => ({
    ...item,
    score: item.confidence + Math.min(0.12, Math.max(0, item.votes - 1) * 0.06)
  })).sort((a, b) => b.score - a.score);
  if (!ranked.length) return null;
  // Page tags are user-generated metadata. One tag alone must never override
  // title/audio evidence; require at least two agreeing tags and reject close ties.
  if (ranked[0].votes < 2) return null;
  if (ranked.length > 1 && ranked[0].score - ranked[1].score < 0.08) return null;
  return {
    genre: ranked[0].genre,
    confidence: Math.min(0.85, ranked[0].score + 0.02),
    source: 'metadata'
  };
}

// EN: Measures coarse frequency-band energies used by the heuristic genre classifier.
// RU: Измеряет энергию широких частотных диапазонов для эвристического определения жанра.
// UK: Вимірює енергію широких частотних діапазонів для евристичного визначення жанру.
function readGenreAudioFeatures() {
  if (!audioContext || !genreAnalyserNode || !genreFrequencyBuffer || !genreTimeDomainBuffer) return null;
  genreAnalyserNode.getFloatFrequencyData(genreFrequencyBuffer);
  genreAnalyserNode.getFloatTimeDomainData(genreTimeDomainBuffer);
  let squares = 0;
  for (let i = 0; i < genreTimeDomainBuffer.length; i += 1) squares += genreTimeDomainBuffer[i] * genreTimeDomainBuffer[i];
  const rms = Math.sqrt(squares / Math.max(1, genreTimeDomainBuffer.length));
  const rmsDb = 20 * Math.log10(Math.max(rms, 0.00001));
  const binWidth = audioContext.sampleRate / genreAnalyserNode.fftSize;
  const energies = { sub: 0, bass: 0, lowMid: 0, mid: 0, highMid: 0, treble: 0 };
  for (const [name, lowHz, highHz] of GENRE_SPECTRUM_RANGES) {
    const start = Math.max(0, Math.floor(lowHz / binWidth));
    const end = Math.min(genreFrequencyBuffer.length, Math.ceil(highHz / binWidth));
    let powerSum = 0;
    for (let i = start; i < end; i += 1) {
      const db = genreFrequencyBuffer[i];
      // AnalyserNode values are dBFS; convert to linear power before band comparison.
      if (Number.isFinite(db) && db > -120) powerSum += Math.pow(10, db / 10);
    }
    energies[name] = powerSum;
  }

  // Additional texture features: spectral centroid (brightness), flatness (noise-like vs tonal),
  // and positive spectral flux (how much the spectrum changes between analysis windows).
  const lowBin = Math.max(0, Math.floor(30 / binWidth));
  const highBin = Math.min(genreFrequencyBuffer.length, Math.ceil(12000 / binWidth));
  const spectrumLength = Math.max(0, highBin - lowBin);
  const previousSpectrum = genrePreviousSpectrum;
  const currentSpectrum = previousSpectrum && previousSpectrum.length === spectrumLength
    ? previousSpectrum : new Float32Array(spectrumLength);
  let spectralPower = 0;
  let weightedFrequency = 0;
  let logPowerSum = 0;
  let fluxSum = 0;
  let previousPowerSum = 0;
  for (let i = lowBin; i < highBin; i += 1) {
    const db = genreFrequencyBuffer[i];
    const power = Number.isFinite(db) && db > -120 ? Math.pow(10, db / 10) : 0;
    const index = i - lowBin;
    const previousPower = previousSpectrum && previousSpectrum.length === spectrumLength ? previousSpectrum[index] : 0;
    if (previousSpectrum && previousSpectrum.length === spectrumLength) {
      fluxSum += Math.max(0, power - previousPower);
      previousPowerSum += previousPower;
    }
    // Reuse the previous typed-array window after reading its sample to avoid
    // allocating a new FFT-sized buffer on each one-second genre-analysis pass.
    currentSpectrum[index] = power;
    spectralPower += power;
    weightedFrequency += power * (i * binWidth);
    logPowerSum += Math.log(Math.max(power, 1e-12));
  }
  const spectralCentroidHz = spectralPower > 1e-12 ? weightedFrequency / spectralPower : 0;
  const arithmeticMean = spectralPower / Math.max(1, currentSpectrum.length);
  const geometricMean = currentSpectrum.length > 0 ? Math.exp(logPowerSum / currentSpectrum.length) : 0;
  const spectralFlatness = arithmeticMean > 1e-12 ? Math.min(1, geometricMean / arithmeticMean) : 0;
  const spectralFlux = previousPowerSum > 1e-12 ? Math.min(1, fluxSum / previousPowerSum) : 0;
  genrePreviousSpectrum = currentSpectrum;

  const total = energies.sub + energies.bass + energies.lowMid + energies.mid + energies.highMid + energies.treble;
  if (total < 1e-12) return { ...energies, total, subShare: 0, bassShare: 0, lowMidShare: 0, midShare: 0, highMidShare: 0, trebleShare: 0, highShare: 0, rmsDb, spectralCentroidHz, spectralFlatness, spectralFlux };
  return {
    ...energies, total, subShare: energies.sub / total,
    bassShare: (energies.sub + energies.bass) / total,
    lowMidShare: energies.lowMid / total, midShare: (energies.lowMid + energies.mid) / total,
    highMidShare: energies.highMid / total, trebleShare: energies.treble / total,
    highShare: (energies.highMid + energies.treble) / total, rmsDb,
    spectralCentroidHz, spectralFlatness, spectralFlux
  };
}

// EN: Audio-only classification is heuristic, requires multiple windows and returns broad sound families, not guaranteed genre labels.
// RU: Классификация только по аудио эвристическая, использует несколько окон и определяет широкое звучание, а не гарантированный жанр.
// UK: Класифікація лише за аудіо евристична, використовує кілька вікон і визначає широкий тип звучання, а не гарантований жанр.
function classifyGenreFromAudio(samples) {
  if (!Array.isArray(samples) || samples.length < 5) return null;
  const average = (key) => samples.reduce((sum, sample) => sum + (Number.isFinite(sample[key]) ? sample[key] : 0), 0) / samples.length;
  const meanTotal = average('total');
  const meanRmsDb = average('rmsDb');
  if (meanTotal < 1e-12 || meanRmsDb < -68) return null;
  const bassShare = average('bassShare');
  const midShare = average('midShare');
  const highShare = average('highShare');
  const centroid = average('spectralCentroidHz');
  const flatness = average('spectralFlatness');
  const spectralFlux = average('spectralFlux');
  const bassPulse = samples.slice(1).reduce((sum, sample, index) => sum + Math.abs(sample.bass - samples[index].bass), 0) / Math.max(1, samples.length - 1);
  const pulseRatio = bassPulse / Math.max(1e-12, average('bass'));

  // Audio-only results are intentionally broad sound profiles, never specific subgenres.
  // Requiring several independent cues reduces false genre changes on intros and quiet passages.
  if (bassShare > 0.36 && highShare > 0.17 && (pulseRatio > 0.055 || spectralFlux > 0.028)) {
    return { genre: 'audioBassHeavy', confidence: Math.min(0.79, 0.59 + bassShare * 0.16 + Math.max(pulseRatio, spectralFlux) * 0.10), source: 'audio' };
  }
  if (bassShare > 0.25 && highShare > 0.23 && centroid > 1700 && flatness > 0.025 && spectralFlux > 0.012) {
    return { genre: 'audioElectronic', confidence: Math.min(0.76, 0.58 + bassShare * 0.10 + highShare * 0.08 + spectralFlux * 0.12), source: 'audio' };
  }
  if (pulseRatio < 0.038 && spectralFlux < 0.012 && bassShare < 0.28 && centroid < 3800) {
    return { genre: 'audioAtmospheric', confidence: Math.min(0.72, 0.58 + Math.max(0, 0.038 - pulseRatio) * 1.4 + Math.max(0, 0.012 - spectralFlux) * 1.5), source: 'audio' };
  }
  if (midShare > 0.30 && centroid >= 900 && centroid <= 4300 && flatness < 0.23 && highShare > 0.16 && spectralFlux >= 0.012) {
    return { genre: 'audioVocal', confidence: Math.min(0.73, 0.58 + midShare * 0.16 + (0.23 - flatness) * 0.18), source: 'audio' };
  }
  // Keep a low-confidence neutral result rather than inventing a genre. The UI labels it explicitly.
  return { genre: 'audioOther', confidence: 0.56, source: 'audio' };
}

// EN: Make small per-track corrections from raw spectrum/RMS data while keeping each genre family within safe bounds.
// RU: Незначительно корректирует профиль под конкретный трек по исходному спектру/RMS, удерживая значения в заданных пределах.
// UK: Незначно коригує профіль під конкретний трек за вихідним спектром/RMS, утримуючи значення в заданих межах.
function buildAdaptiveGenreProfile(genre) {
  const base = AUTO_GENRE_PROFILES[genre];
  if (!base) return null;
  const profile = { ...base, graphicEqBands: Array.isArray(base.graphicEqBands) ? [...base.graphicEqBands] : [0, 0, 0, 0, 0] };
  const genreCatalog = typeof AUTO_GENRE_CATALOG !== 'undefined' && Array.isArray(AUTO_GENRE_CATALOG) ? AUTO_GENRE_CATALOG : [];
  const genrePresetMap = typeof AUTO_GENRE_EQ_PRESET_BY_FAMILY !== 'undefined' ? AUTO_GENRE_EQ_PRESET_BY_FAMILY : {};
  const genreOverrides = typeof AUTO_GENRE_EQ_PRESET_BY_GENRE !== 'undefined' ? AUTO_GENRE_EQ_PRESET_BY_GENRE : {};
  const genreEntry = genreCatalog.find((item) => item.id === genre);
  const mappedPresetId = genreOverrides[genre] || (genreEntry ? genrePresetMap[genreEntry.family] : null);
  const mappedPreset = typeof VCPEqPresets !== 'undefined' && VCPEqPresets && mappedPresetId
    ? VCPEqPresets.get(mappedPresetId) : null;
  const presetTuning = mappedPresetId && AUTO_GENRE_EQ_PRESET_TUNING[mappedPresetId]
    ? AUTO_GENRE_EQ_PRESET_TUNING[mappedPresetId] : null;
  if (presetTuning) {
    profile.bassBoostDb = presetTuning.bassBoostDb;
    profile.bassBoostEnabled = presetTuning.bassBoostDb > 0;
    profile.voiceBoostDb = presetTuning.voiceBoostDb;
    profile.voiceBoostEnabled = presetTuning.voiceBoostDb > 0;
    profile.volumeTrimDb = presetTuning.volumeTrimDb;
  }
  if (mappedPreset && Array.isArray(mappedPreset.bands) && mappedPreset.bands.length === 5) {
    // Keep the character of each named preset while limiting automatic boosts
    // to a balanced range; the source spectrum then makes small per-track refinements.
    profile.graphicEqBands = mappedPreset.bands.map((value) =>
      Math.max(-2.5, Math.min(2.5, Math.round(value * 0.65 * 2) / 2))
    );
  }
  if (autoGenreSamples.length < 4) {
    profile.parametricEqBands = VCPParametricEq.buildAutoBands(genre, profile.graphicEqBands, genreEntry ? genreEntry.family : 'neutral');
    return profile;
  }
  const average = (key) => autoGenreSamples.reduce((sum, sample) => sum + (Number.isFinite(sample[key]) ? sample[key] : 0), 0) / autoGenreSamples.length;
  const bassShare = average('bassShare');
  const midShare = average('midShare');
  const highShare = average('highShare');
  const rmsDb = average('rmsDb');

  // Track-specific correction is deliberately small and based on raw-source
  // analysis. It refines, rather than replaces, the broad genre family profile.
  // Reduce bass only when the source is clearly bass-dominant; moderate low-end
  // content should not collapse every neutral Spotify track to 0 dB.
  if (bassShare >= 0.56) profile.bassBoostDb -= 2;
  else if (bassShare >= 0.46) profile.bassBoostDb -= 1;
  else if (bassShare < 0.20) profile.bassBoostDb += 1;
  profile.bassBoostDb = Math.max(0, Math.min(5, Math.round(profile.bassBoostDb)));
  profile.bassBoostEnabled = profile.bassBoostEnabled && profile.bassBoostDb > 0;

  const voicePresenceShare = average('midShare') * 0.65 + average('highMidShare') * 0.35;
  if (voicePresenceShare > 0.48 && highShare > 0.30) profile.voiceBoostDb -= 1;
  else if (voicePresenceShare < 0.20) profile.voiceBoostDb += 1;
  profile.voiceBoostDb = Math.max(0, Math.min(2, Math.round(profile.voiceBoostDb)));
  profile.voiceBoostEnabled = profile.voiceBoostEnabled && profile.voiceBoostDb > 0;

  // Adapt each visible five-band slider to the actual track spectrum. This is a
  // deliberately small correction (max ±1 dB per band) around a conservative
  // genre curve; it does not attempt to claim a mathematically perfect EQ.
  const subShare = average('subShare');
  const lowMidShare = average('lowMidShare');
  const highMidShare = average('highMidShare');
  const trebleShare = average('trebleShare');
  const eq = profile.graphicEqBands;
  if (subShare > 0.19 || bassShare > 0.44) eq[0] -= 1;
  else if (subShare < 0.07 && bassShare < 0.24) eq[0] += 1;
  if (lowMidShare > 0.22) eq[1] -= 1;
  else if (lowMidShare < 0.09) eq[1] += 1;
  if (midShare > 0.42) eq[2] -= 1;
  else if (midShare < 0.19) eq[2] += 1;
  if (highMidShare > 0.25) eq[3] -= 1;
  else if (highMidShare < 0.10) eq[3] += 1;
  if (trebleShare > 0.23) eq[4] -= 1;
  else if (trebleShare < 0.07) eq[4] += 1;
  profile.graphicEqBands = eq.map((value) => Math.max(-3, Math.min(3, Math.round(value * 2) / 2)));

  if (rmsDb > -5.5) profile.volumeTrimDb -= 0.8;
  else if (rmsDb > -8) profile.volumeTrimDb -= 0.4;
  else if (rmsDb < -20) profile.volumeTrimDb += 0.6;
  else if (rmsDb < -15) profile.volumeTrimDb += 0.3;
  profile.volumeTrimDb = Math.max(-2, Math.min(1, Math.round(profile.volumeTrimDb * 4) / 4));
  profile.parametricEqBands = VCPParametricEq.buildAutoBands(genre, profile.graphicEqBands, genreEntry ? genreEntry.family : 'neutral');
  return profile;
}

// EN: Resolves a stable genre result to the corresponding EQ and loudness profile.
// RU: Преобразует устойчиво определённый жанр в профиль EQ и поправки громкости.
// UK: Перетворює стабільно визначений жанр на профіль EQ і поправки гучності.
function getSelectedAutoGenreProfile() {
  if (typeof currentAutoGenre !== 'string' ||
      !Object.prototype.hasOwnProperty.call(AUTO_GENRE_PROFILES, currentAutoGenre)) return null;
  const profile = currentAutoGenreProfile || AUTO_GENRE_PROFILES[currentAutoGenre];
  return profile && typeof profile === 'object' ? profile : null;
}

// EN: Applies the accepted genre profile and publishes its effective values.
// RU: Применяет подтверждённый профиль жанра и публикует реально используемые значения.
// UK: Застосовує підтверджений профіль жанру та публікує фактично використані значення.
function setDetectedAutoGenre(result) {
  if (!result || !AUTO_GENRE_PROFILES[result.genre]) return;
  const nextProfile = result.profile || buildAdaptiveGenreProfile(result.genre);
  const profileChanged = JSON.stringify(currentAutoGenreProfile) !== JSON.stringify(nextProfile);
  const changed = currentAutoGenre !== result.genre || currentAutoGenreSource !== result.source || profileChanged;
  currentAutoGenre = result.genre;
  currentAutoGenreConfidence = result.confidence;
  currentAutoGenreSource = result.source;
  currentAutoGenreProfile = nextProfile ? { ...nextProfile } : { ...AUTO_GENRE_PROFILES[result.genre] };
  if (changed) applyAudioSettings({ smoothOutput: true });
  publishAutoGenreStatus(changed);
}

// EN: Combines track metadata and recent audio features to update the genre estimate.
// RU: Объединяет метаданные трека и недавние характеристики звука для оценки жанра.
// UK: Поєднує метадані треку й недавні характеристики звуку для оцінювання жанру.
function runAutoGenreAnalysis() {
  if (!autoGenreEnabled || !currentStream || !analyserNode || !frequencyBuffer) {
    publishAutoGenreStatus();
    return;
  }
  try {
    const features = readGenreAudioFeatures();
    if (features) {
      autoGenreSamples.push(features);
      if (autoGenreSamples.length > 10) autoGenreSamples.shift();
    }

    const metadataResult = classifyGenreFromMetadataHints(currentSourceGenreHints);
    const titleResult = metadataResult || classifyGenreFromTitle(currentSourceTitle);
    if (titleResult) {
      setDetectedAutoGenre({ ...titleResult, profile: buildAdaptiveGenreProfile(titleResult.genre) });
      return;
    }
    if (!features) return;
    const audioResult = classifyGenreFromAudio(autoGenreSamples);
    if (!audioResult) {
      autoGenreLastCandidate = null;
      autoGenreCandidateStreak = 0;
      // Do not jump between profiles in ambiguous passages; hold a previous confident choice.
      publishAutoGenreStatus();
      return;
    }
    if (audioResult.genre === autoGenreLastCandidate) autoGenreCandidateStreak += 1;
    else {
      autoGenreLastCandidate = audioResult.genre;
      autoGenreCandidateStreak = 1;
    }
    if (autoGenreCandidateStreak >= 2 && audioResult.confidence >= 0.56) setDetectedAutoGenre({ ...audioResult, profile: buildAdaptiveGenreProfile(audioResult.genre) });
    else publishAutoGenreStatus();
  } catch (error) {
    console.warn('Automatic genre analysis failed:', errorMessage(error));
  }
}

// EN: Send status to the service worker; it persists the status because storage may be unavailable in this context.
// RU: Передаёт статус фоновому процессу; именно он сохраняет состояние, поскольку storage может быть недоступен здесь.
// UK: Передає статус фоновому процесу; саме він зберігає стан, оскільки storage може бути недоступним у цьому контексті.
function publishAutoGenreStatus(force = false) {
  const active = Boolean(currentStream && analyserNode);
  const genreAvailable = typeof currentAutoGenre === 'string' &&
    Object.prototype.hasOwnProperty.call(AUTO_GENRE_PROFILES, currentAutoGenre);
  const state = !autoGenreEnabled ? 'disabled' : (!active ? 'waiting-capture' : (genreAvailable ? 'detected' : 'detecting'));
  const selectedProfile = genreAvailable ? getSelectedAutoGenreProfile() : null;
  const status = {
    type: 'AUTO_GENRE_STATUS',
    target: 'popup',
    enabled: autoGenreEnabled,
    active,
    genre: genreAvailable ? currentAutoGenre : null,
    confidence: genreAvailable ? currentAutoGenreConfidence : 0,
    source: genreAvailable ? currentAutoGenreSource : null,
    trackId: currentSourceTrackId,
    trackTitle: currentSourceTitle,
    // Report the user's independent power toggles; report adaptive or manual dB
    // separately so popup cards never infer power-off from a genre profile.
    bassBoostEnabled: selectedProfile ? bassBoostEnabled : null,
    bassBoostDb: selectedProfile && !autoGenreBassManualOverride ? selectedProfile.bassBoostDb : (selectedProfile ? bassBoostDb : null),
    voiceBoostEnabled: selectedProfile ? voiceBoostEnabled : null,
    voiceBoostDb: selectedProfile && !autoGenreVoiceManualOverride ? selectedProfile.voiceBoostDb : (selectedProfile ? voiceBoostDb : null),
    bassManualOverride: autoGenreBassManualOverride,
    voiceManualOverride: autoGenreVoiceManualOverride,
    volumeTrimDb: selectedProfile ? selectedProfile.volumeTrimDb : null,
    graphicEqBands: selectedProfile && Array.isArray(selectedProfile.graphicEqBands) ? selectedProfile.graphicEqBands.slice(0, 5) : null,
    state,
    updatedAt: Date.now()
  };
  const signature = `${status.enabled}:${status.active}:${status.trackId || ''}:${status.trackTitle || ''}:${status.genre || ''}:${status.source || ''}:${status.state}:${Math.round(status.confidence * 100)}:${status.bassBoostEnabled}:${status.bassBoostDb}:${status.voiceBoostEnabled}:${status.voiceBoostDb}:${status.volumeTrimDb}:${Array.isArray(status.graphicEqBands) ? status.graphicEqBands.join(',') : ''}:${status.bassManualOverride}:${status.voiceManualOverride}`;
  if (!force && signature === lastAutoGenreStatusSignature) return;
  lastAutoGenreStatusSignature = signature;
  // The offscreen audio document may not expose chrome.storage in every Edge
  // build/context. Send status to the service worker, which owns persistence.
  // Runtime messaging also broadcasts the status to an open popup.
  chrome.runtime.sendMessage(status).catch(() => {
    // The popup may be closed; the background service worker persists the latest status.
  });
}

// EN: Returns a useful, safe text representation of an unknown error value.
// RU: Преобразует ошибку в понятное и безопасное текстовое сообщение.
// UK: Перетворює помилку на зрозуміле й безпечне текстове повідомлення.
function errorMessage(error) {
  if (error && typeof error.message === 'string' && error.message.trim()) {
    const name = typeof error.name === 'string' ? error.name : '';
    return name && name !== 'Error' ? `${name}: ${error.message}` : error.message;
  }
  return String(error || 'Неизвестная ошибка');
}


// EN: Publishes synchronized samples from the untouched source and processed A branch.
//     The analysis taps are silent and do not alter either audible path.
// RU: Передаёт синхронные отсчёты исходного сигнала и обработанной ветви A.
//     Аналитические ответвления бесшумны и не меняют аудиотракт.
// UK: Передає синхронні відліки вихідного сигналу й обробленої гілки A.
//     Аналітичні відгалуження беззвучні й не змінюють аудіотракт.
function startAbWaveformLoop() {
  if (abWaveformTimer || !abWaveformSamplingEnabled) return;
  abWaveformTimer = setInterval(() => {
    if (!abWaveformSamplingEnabled || !currentStream || !audioContext || audioContext.state !== 'running' ||
        !genreAnalyserNode || !genreTimeDomainBuffer || !abProcessedAnalyserNode || !abProcessedTimeDomainBuffer) {
      return;
    }
    if (!abWaveformLastHeartbeatAt || Date.now() - abWaveformLastHeartbeatAt > AB_WAVEFORM_HEARTBEAT_TIMEOUT_MS) {
      stopAbWaveformLoop(true);
      return;
    }
    try {
      const original = globalThis.VCPAbWaveform?.sample(genreAnalyserNode, genreTimeDomainBuffer);
      const processed = globalThis.VCPAbWaveform?.sample(abProcessedAnalyserNode, abProcessedTimeDomainBuffer);
      if (!original || !processed) return;
      chrome.runtime.sendMessage({
        type: 'AB_WAVEFORM_DATA', target: 'popup', active: true, mode: abMode,
        timestamp: Date.now(), original, processed
      }).catch(() => {});
    } catch (error) {
      console.debug('A/B waveform sampling is temporarily unavailable:', errorMessage(error));
    }
  }, AB_WAVEFORM_SAMPLE_INTERVAL_MS);
}

function stopAbWaveformLoop(notifyPopup = false) {
  if (abWaveformTimer) { clearInterval(abWaveformTimer); abWaveformTimer = null; }
  const wasEnabled = abWaveformSamplingEnabled;
  abWaveformSamplingEnabled = false;
  abWaveformLastHeartbeatAt = 0;
  if (wasEnabled && notifyPopup) {
    chrome.runtime.sendMessage({ type: 'AB_WAVEFORM_DATA', target: 'popup', active: false, original: [], processed: [] }).catch(() => {});
  }
}

// EN: Sample compact logarithmic bands only while visualization is enabled to limit messaging/CPU work.
// RU: Считывает логарифмические полосы только при включённой визуализации, сокращая сообщения и нагрузку CPU.
// UK: Зчитує логарифмічні смуги лише за ввімкненої візуалізації, зменшуючи кількість повідомлень і навантаження CPU.
// EN/RU/UK: Calculate post-output RMS and sample peak from a reusable time-domain buffer.
// These are measured after final limiter / Night Mode trims, at the delivered output point.
function readTimeDomainDbLevels(analyser, buffer) {
  if (!analyser || typeof analyser.getFloatTimeDomainData !== 'function' || !buffer || !buffer.length) return null;
  analyser.getFloatTimeDomainData(buffer);
  let peak = 0;
  let sumSquares = 0;
  for (let index = 0; index < buffer.length; index += 1) {
    const sample = Number.isFinite(buffer[index]) ? buffer[index] : 0;
    const absolute = Math.abs(sample);
    if (absolute > peak) peak = absolute;
    sumSquares += sample * sample;
  }
  const rms = Math.sqrt(sumSquares / Math.max(1, buffer.length));
  const toDb = (value) => Math.max(-90, Math.min(0, 20 * Math.log10(Math.max(value, 0.0000316))));
  return { rmsDb: toDb(rms), peakDb: toDb(peak) };
}

function startSpectrumLoop() {
  if (spectrumTimer) return;
  // Roughly 15 frames/s keeps extension messaging light; the popup animates locally at 60 FPS.
  spectrumTimer = setInterval(() => {
    if (!visualizerEnabled) return;
    if ((!visualizerLastHeartbeatAt || Date.now() - visualizerLastHeartbeatAt > VISUALIZER_HEARTBEAT_TIMEOUT_MS) &&
        Date.now() > visualizerHandoffUntil) {
      visualizerEnabled = false;
      visualizerHandoffUntil = 0;
      visualizerLastHeartbeatAt = 0;
      stopSpectrumLoop();
      return;
    }
    const active = Boolean(currentStream && analyserNode && frequencyBuffer);
    let bins = [];
    if (active) {
      try {
        analyserNode.getByteFrequencyData(frequencyBuffer);
        bins = toLogarithmicBands(frequencyBuffer, audioContext.sampleRate, spectrumBandCount);
        const needPeak = meterAnalysisFlags.peak;
        const needRms = meterAnalysisFlags.rms;
        // Measure what the listener actually receives, not the pre-limiter tap.
        // The dedicated output analyser includes limiter and Night Mode attenuation.
        // Fall back to the programme analyser only if the final output tap is unavailable.
        if (needPeak || needRms) {
          let levels = null;
          try {
            levels = readTimeDomainDbLevels(
              outputProtectionAnalyserNode || analyserNode,
              outputProtectionTimeDomainBuffer || timeDomainBuffer
            );
          } catch (meterError) {
            if (outputProtectionAnalyserNode && outputProtectionAnalyserNode !== analyserNode) {
              try { levels = readTimeDomainDbLevels(analyserNode, timeDomainBuffer); }
              catch (fallbackMeterError) { console.debug('Could not sample output RMS/Peak:', fallbackMeterError?.message || fallbackMeterError); }
            } else {
              console.debug('Could not sample output RMS/Peak:', meterError?.message || meterError);
            }
          }
          if (levels) {
            if (needPeak) spectrumLevelPeakDb = levels.peakDb;
            if (needRms) spectrumLevelRmsDb = levels.rmsDb;
          }
        }
      } catch (error) {
        console.warn('Could not read frequency spectrum:', errorMessage(error));
      }
    }
    chrome.runtime.sendMessage({
      type: 'SPECTRUM_DATA',
      target: 'popup',
      active,
      bins,
      peakDb: active && meterAnalysisFlags.peak ? spectrumLevelPeakDb : -90,
      rmsDb: active && meterAnalysisFlags.rms ? spectrumLevelRmsDb : -90,
      momentaryLufs: active ? loudnessMetrics.momentaryLufs : null,
      shortTermLufs: active ? loudnessMetrics.shortTermLufs : null,
      integratedLufs: active ? loudnessMetrics.integratedLufs : null,
      loudnessRange: active ? loudnessMetrics.loudnessRange : null,
      truePeakDbtp: active ? loudnessMetrics.truePeakDbtp : null,
      truePeakHoldDbtp: active ? loudnessMetrics.truePeakHoldDbtp : null,
      measurementDurationSeconds: active ? loudnessMetrics.measurementDurationSeconds : 0
    }).catch(() => {
      // The popup may have closed between ticks; sampling is disabled by pagehide.
    });
  }, spectrumSampleIntervalMs);
}

// EN: Stops sending analyser spectrum samples to the popup.
// RU: Останавливает отправку спектральных данных анализатора в popup.
// UK: Зупиняє надсилання спектральних даних аналізатора до popup.
function stopSpectrumLoop() {
  if (spectrumTimer) {
    clearInterval(spectrumTimer);
    spectrumTimer = null;
  }
}

// EN: Converts FFT bins into log-spaced bands suitable for the visualizer.
// RU: Преобразует FFT-бинs в логарифмические полосы для визуализатора.
// UK: Перетворює FFT-біни на логарифмічні смуги для візуалізатора.
function toLogarithmicBands(data, sampleRate, bandCount) {
  const nyquist = sampleRate / 2;
  const minFrequency = 35;
  const maxFrequency = Math.max(minFrequency + 1, Math.min(17000, nyquist * 0.96));
  const binWidth = sampleRate / (data.length * 2);
  const bands = new Array(bandCount).fill(0);

  for (let band = 0; band < bandCount; band += 1) {
    const startFrequency = minFrequency * Math.pow(maxFrequency / minFrequency, band / bandCount);
    const endFrequency = minFrequency * Math.pow(maxFrequency / minFrequency, (band + 1) / bandCount);
    const start = Math.min(data.length - 1, Math.max(0, Math.floor(startFrequency / binWidth)));
    const end = Math.min(data.length, Math.max(start + 1, Math.ceil(endFrequency / binWidth)));
    let sum = 0;
    let peak = 0;
    let count = 0;
    for (let index = start; index < end; index += 1) {
      const value = data[index] / 255;
      sum += value;
      peak = Math.max(peak, value);
      count += 1;
    }
    // Average gives a stable band; a little peak weighting keeps transients visible.
    bands[band] = count ? Math.min(1, (sum / count) * 0.72 + peak * 0.28) : 0;
  }
  return bands;
}
