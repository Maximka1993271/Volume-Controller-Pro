'use strict';

const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile } = require('./test-helpers.cjs');

const offscreen = readProjectFile('offscreen.js');
const background = readProjectFile('background.js');

function extract(source, startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `${label} must remain in the project`);
  return source.slice(start, end);
}

const stopCaptureSource = extract(offscreen, 'function stopCapture() {', '// EN: Consume the single-use tab stream ID immediately', 'offscreen stopCapture');
const stopCaptureSandbox = {
  activeGraphCalibration: null,
  audioContextRecoveryTimer: null,
  audioContextRecoveryPromise: null,
  audioContextRecoveryAttempts: 0,
  audioContextRecoveryLastError: '',
  stopAbWaveformLoop() {}, stopSpectrumLoop() {}, stopAutoGenreLoop() {},
  abLevelMatchTimer: null, protectionTimer: null,
  clippingHoldUntil: 0, lastPeakSample: 0, lastSignalDetectedAt: 0,
  captureStartedAt: 0, lastAudioQualityHistorySampleAt: 0, timeDomainBuffer: null,
  visualizerEnabled: false, visualizerLastHeartbeatAt: 0,
  sourceNode: null, rumbleFilter: null, bassBoostFilter: null, bassContourFilter: null,
  bassEnhancerFilter: null, bassEnhancerShaper: null, bassEnhancerWetGain: null, bassEnhancerMixGain: null,
  stereoWidthSplitter: null, stereoWidthMerger: null, stereoWidthMatrixGains: [],
  crossfeedSplitter: null, crossfeedMerger: null, crossfeedDirectGains: [], crossfeedFilters: [], crossfeedDelays: [], crossfeedSendGains: [],
  spatialConvolver: null, spatialWetGain: null, spatialMixGain: null, abProcessedGain: null, abDryGain: null,
  abLevelMatchGain: null, abProcessedBoostGain: null, abProcessedAnalyserNode: null, abProcessedAnalysisSinkGain: null,
  voiceBodyFilter: null, voicePresenceFilter: null, voiceSibilanceFilter: null, voiceDynamicsNode: null,
  graphicEqFilters: [], parametricEqFilters: [], deviceTuningFilters: [], deviceCalibrationPreamp: null,
  deviceCalibrationFilters: [], eqHeadroomGain: null, parametricEqPreampGain: null, gainNode: null,
  compressor: null, compressorMakeupGain: null, nightModeCompressor: null, nightModeCompressorMakeupGain: null,
  truePeakLimiterNode: null, limiter: null, limiterMakeupGain: null, safetyCeilingPreGain: null,
  safetyCeilingShaper: null, safetyCeilingPostGain: null, peakLimiterAttenuationGain: null,
  nightModeAttenuationGain: null, loudnessNormalizationGain: null, analyserNode: null,
  outputProtectionAnalyserNode: null, loudnessMeterNode: null, loudnessMeterSinkGain: null,
  genreAnalyserNode: null, genreAnalysisSinkGain: null,
  voiceDynamicsDownstreamNode: null, voiceDynamicsConnected: false, voiceDynamicsStatus: 'active',
  bassEnhancerCurveAmount: 1, truePeakLimiterStatus: 'active', truePeakLimiterReductionDb: 3,
  samplePeakProtectionRoutingActive: true, loudnessConnectedSourceNode: null, loudnessMeterAvailable: true,
  loudnessLastPublishAt: 10,
  loudnessMetrics: {}, loudnessNormalizationGainDb: 2, lastWorkletMessageAt: 1,
  frequencyBuffer: [], genreFrequencyBuffer: [], genreTimeDomainBuffer: [],
  currentStream: { getTracks: () => [{ stop() { trackStopCount += 1; } }] },
  audioContextCleanupPromise: Promise.resolve(),
  audioContext: null,
  currentTabId: 41, currentVolume: 3, currentMuted: true,
  activeAudioOutputDeviceId: 'device-x', currentSourceTitle: 'track', currentSourceTrackId: 'track-id',
  currentSourceGenreHints: ['music'], currentAutoGenreProfile: {}, lastProtectionSignature: 'old',
  currentAutoGenre: 'music', currentAutoGenreConfidence: 0.9, currentAutoGenreSource: 'metadata',
  autoGenreSamples: [1], genrePreviousSpectrum: [1], autoGenreLastCandidate: 'music', autoGenreCandidateStreak: 3,
  clearTimeout() {}, clearInterval() {}, console,
  chrome: { runtime: { sendMessage: () => Promise.resolve() } },
  publishProtectionStatus() {}, publishAutoGenreStatus() {},
  errorMessage: (error) => String(error)
};
let trackStopCount = 0;
let resolveContextClose;
let closeCount = 0;
const closePromise = new Promise((resolve) => { resolveContextClose = resolve; });
stopCaptureSandbox.audioContext = {
  state: 'running',
  close() { closeCount += 1; return closePromise; }
};
vm.createContext(stopCaptureSandbox);
vm.runInContext(stopCaptureSource, stopCaptureSandbox, { filename: 'offscreen.js#stopCapture' });
const firstStopPromise = vm.runInContext('stopCapture()', stopCaptureSandbox);
const secondStopPromise = vm.runInContext('stopCapture()', stopCaptureSandbox);
assert.strictEqual(firstStopPromise, secondStopPromise, 'repeated stop calls must share the original AudioContext cleanup promise');
assert.equal(closeCount, 1, 'AudioContext.close must be called only once');
assert.equal(trackStopCount, 1, 'stream tracks must be stopped exactly once');
assert.equal(stopCaptureSandbox.currentTabId, null);
assert.equal(stopCaptureSandbox.currentVolume, 1, 'offscreen master gain must return to unity after cleanup');
assert.equal(stopCaptureSandbox.currentMuted, false, 'mute state must not leak into the next graph');
assert.equal(stopCaptureSandbox.audioContext, null);
assert.equal(stopCaptureSandbox.abMode, 'processed', 'A/B session mode must reset between captures');
resolveContextClose();
firstStopPromise.catch(() => {});

const resetSource = extract(background, 'async function resetMasterVolumeAfterCaptureStop() {', '// EN: Last-resort release path', 'resetMasterVolumeAfterCaptureStop');
const persisted = {};
const profiles = {
  youtubeAudioProfile: { enabled: true, volume: 3, bassBoostDb: 5 },
  youtubeMusicAudioProfile: { enabled: false, volume: 2, customField: 'keep' },
  spotifyAudioProfile: { enabled: true, volume: 4, voiceBoostDb: 2 }
};
const resetSandbox = {
  chrome: {
    storage: { local: {
      get: async (keys) => Object.fromEntries(keys.map((key) => [key, profiles[key]]).filter(([key]) => Object.hasOwn(profiles, key))),
      set: async (updates) => Object.assign(persisted, updates)
    } },
    action: { setBadgeText: async () => {} }
  },
  errorMessage: (error) => String(error),
  console
};
vm.createContext(resetSandbox);
vm.runInContext(resetSource, resetSandbox, { filename: 'background.js#resetMasterVolumeAfterCaptureStop' });
(async () => {
  await vm.runInContext('resetMasterVolumeAfterCaptureStop()', resetSandbox);
  assert.equal(persisted.volume, 1);
  assert.equal(persisted.volumeCaptureSession, null);
  assert.ok(Number.isFinite(persisted.volumeResetAt));
  for (const key of Object.keys(profiles)) {
    assert.equal(persisted[key].volume, 1, `${key} volume must reset to unity`);
  }
  assert.equal(persisted.youtubeAudioProfile.bassBoostDb, 5, 'reset must preserve the other service-profile options');
  assert.equal(persisted.youtubeMusicAudioProfile.customField, 'keep', 'reset must preserve unknown profile metadata');

  const stopHandler = extract(background, 'async function handleStopCapture() {', 'async function handleStartCapture(tabId) {', 'background handleStopCapture');
  const startHandler = extract(background, 'async function handleStartCapture(tabId) {', 'function errorMessage(error) {', 'background handleStartCapture');
  const stopOrder = [
    'await sendToOffscreen({ type: \'STOP_CAPTURE\' })',
    "sendToOffscreen({ type: 'GET_CAPTURE_STATUS' })",
    'waitForTabRelease(stoppedTabId, 2500)',
    'await resetMasterVolumeAfterCaptureStop()'
  ];
  let prior = -1;
  for (const marker of stopOrder) {
    const index = stopHandler.indexOf(marker);
    assert.ok(index > prior, `stop flow must preserve ordering: ${marker}`);
    prior = index;
  }

  const startOrder = [
    "sendToOffscreen({ type: 'STOP_CAPTURE' })",
    'waitForTabRelease(previousTabId)',
    'chrome.tabCapture.getMediaStreamId({ targetTabId: tabId })',
    "type: 'START_CAPTURE'",
    "state: 'active', tabId, startedAt: Date.now()",
    'applySavedAudioSettingsToOffscreen(tabId)'
  ];
  prior = -1;
  for (const marker of startOrder) {
    const index = (marker === "state: 'active', tabId, startedAt: Date.now()" || marker === 'applySavedAudioSettingsToOffscreen(tabId)')
      ? startHandler.lastIndexOf(marker) : startHandler.indexOf(marker);
    assert.ok(index > prior, `start flow must preserve ordering: ${marker}`);
    prior = index;
  }

  assert.match(background, /captureQueue\.then\(\(\) => handleStopCapture\(\)\)/, 'stop must share the lifecycle queue');
  assert.match(background, /captureQueue\.then\(\(\) => handleStartCapture\(message\.tabId\)\)/, 'start must share the lifecycle queue');
  console.log('PASS capture-lifecycle: repeated AudioContext cleanup, stop reset, profile preservation, and START/STOP ordering');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
