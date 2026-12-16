'use strict';

const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readProjectFile, loadScripts } = require('./test-helpers.cjs');

const popupSource = readProjectFile('popup.js');
const sendVolumeStart = popupSource.indexOf('async function sendVolume(value) {');
const sendVolumeEnd = popupSource.indexOf('// EN: Displays a temporary success or persistent error message', sendVolumeStart);
assert.ok(sendVolumeStart >= 0 && sendVolumeEnd > sendVolumeStart, 'sendVolume must remain a single inspectable function');
const sendVolumeSource = popupSource.slice(sendVolumeStart, sendVolumeEnd);
const backgroundSource = readProjectFile('background.js');
const handleVolumeStart = backgroundSource.indexOf('async function handleVolumeUpdate(message) {');
const handleVolumeEnd = backgroundSource.indexOf('// EN: Message router', handleVolumeStart);
assert.ok(handleVolumeStart >= 0 && handleVolumeEnd > handleVolumeStart, 'handleVolumeUpdate must remain a single inspectable function');
const handleVolumeSource = backgroundSource.slice(handleVolumeStart, handleVolumeEnd);
const validationSandbox = loadScripts([
  'shared/parametric-eq.js', 'shared/device-calibration.js', 'shared/pro-audio-voicing.js',
  'shared/manual-auto-controls.js', 'shared/validation.js'
]);
const VCPValidation = validationSandbox.VCPValidation;

function createHarness({ activeProfile = false } = {}) {
  let captureActive = true;
  const storage = {
    volume: 1,
    youtubeAudioProfile: {
      enabled: true, volume: 1, bassBoostEnabled: true, bassBoostDb: 3,
      voiceBoostEnabled: true, voiceBoostDb: 1, peakLimiterEnabled: true,
      nightModeEnabled: false, activeAudioPreset: 'default'
    }
  };
  const pendingWrites = [];
  const localWrites = [];
  const sentMessages = [];
  const sandbox = {
    recordVolumeHistory() {},
    isMuted: false,
    bassBoostEnabled: true, bassBoostDb: 3, bassToneMode: 'balanced',
    voiceBoostEnabled: true, voiceBoostDb: 1, voiceToneMode: 'natural',
    voiceDeEsserEnabled: true, voiceCompressionEnabled: true, voiceDetectorEnabled: true,
    voiceDynamicsMode: 'auto', voiceDeEsserAmount: 50, voiceCompressionAmount: 40,
    voiceDetectorSensitivity: 100,
    graphicEqEnabled: true, graphicEqAuto: true, graphicEqBands: [0, 0, 0, 0, 0],
    parametricEqEnabled: true, parametricEqAuto: true, parametricEqMode: '20',
    parametricEqBands: Array.from({ length: 20 }, () => ({ type: 'peaking', frequency: 1000, gain: 0, q: 1 })),
    parametricEqPreampDb: 0, protectionMode: 'balanced', stereoWidth: 100,
    crossfeedEnabled: false, crossfeedAmount: 30, bassEnhancerEnabled: false,
    bassEnhancerAmount: 25, spatialEnabled: false, spatialAmount: 20,
    deviceTuningProfile: 'neutral', deviceTuningMode: 'auto', deviceTuningStrength: 50,
    deviceCalibrationProfile: null, deviceCalibrationTargetCurve: null,
    peakLimiterEnabled: true, nightModeEnabled: false, compressorEnabled: true,
    compressorStrength: 35, advancedControlModes: {}, lastBoostValue: 200,
    activeAudioPreset: 'default', activePlatformProfileKey: activeProfile ? 'youtube' : null,
    SERVICE_PROFILE_KEYS: ['youtube', 'youtubeMusic', 'spotify', 'soundcloud', 'tiktok', 'twitch', 'kick'],
    serviceAudioProfiles: {
      youtube: {
        enabled: true, volume: 1, bassBoostEnabled: true, bassBoostDb: 3,
        voiceBoostEnabled: true, voiceBoostDb: 1, peakLimiterEnabled: true,
        nightModeEnabled: false, activeAudioPreset: 'default'
      }
    },
    globalAudioSettings: { volume: 1, muted: false },
    autoGenreBassManualOverride: false, autoGenreVoiceManualOverride: false,
    GENRE_PARAMETER_MODE_VERSION: 1,
    currentTabId: 41,
    currentTabHasCapture: () => captureActive,
    getServiceProfileStorageKey: (key) => `${key}AudioProfile`,
    syncServiceProfileUI() {},
    showStatus() {},
    t: (key) => key,
    VCPParametricEq: { normalizeBands: (bands) => bands },
    VCPManualAutoControls: { normalize: (modes) => modes },
    chrome: { runtime: { sendMessage: async (message) => { sentMessages.push(message); return { success: true }; } } },
    writeLocalSettings(values) {
      localWrites.push(values);
      return new Promise((resolve) => pendingWrites.push(() => {
        Object.assign(storage, JSON.parse(JSON.stringify(values)));
        resolve();
      }));
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(sendVolumeSource, sandbox, { filename: 'popup.js#sendVolume' });
  return {
    storage, pendingWrites, localWrites, sentMessages, sandbox,
    setCaptureActive(value) { captureActive = value; }
  };
}

async function reproduceStopRace(activeProfile) {
  const harness = createHarness({ activeProfile });
  const operation = vm.runInContext('sendVolume(300)', harness.sandbox);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(harness.pendingWrites.length, 1, 'sendVolume should wait for its queued local storage write');

  // Model the worker completing STOP_CAPTURE while the popup's queued storage
  // operation is still pending. The worker's reset is the authoritative final state.
  harness.storage.volume = 1;
  harness.storage.youtubeAudioProfile = { ...harness.storage.youtubeAudioProfile, volume: 1 };
  harness.setCaptureActive(false);
  harness.pendingWrites.shift()();
  await operation;
  return harness.storage;
}

async function verifyLiveVolumeMessage(activeProfile) {
  const harness = createHarness({ activeProfile });
  const operation = vm.runInContext('sendVolume(250)', harness.sandbox);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(harness.pendingWrites.length, 1);
  const localWrite = harness.pendingWrites.shift();
  localWrite();
  await operation;
  const message = harness.sentMessages.find((item) => item.type === 'SET_VOLUME');
  assert.ok(message, 'an active capture should receive the live volume update');
  assert.equal(message.persistVolumePreference, activeProfile ? undefined : true, 'global live volume persistence must be delegated to the worker queue');
  if (activeProfile) {
    const profileMessage = harness.sentMessages.find((item) => item.type === 'PERSIST_SERVICE_PROFILE');
    assert.ok(profileMessage, 'active service profile must be persisted through the same capture queue');
    assert.equal(profileMessage.tabId, 41);
    assert.equal(profileMessage.serviceProfileStorageKey, 'youtubeAudioProfile');
    assert.equal(profileMessage.serviceAudioProfile.volume, 2.5);
    assert.equal(profileMessage.serviceAudioProfile.enabled, true);
    assert.equal(message.serviceProfileStorageKey, undefined, 'SET_VOLUME does not carry profile persistence metadata');
    assert.equal(message.serviceAudioProfile, undefined);
  } else {
    assert.equal(message.serviceProfileStorageKey, undefined, 'global volume must not be written as a service profile');
    assert.equal(message.serviceAudioProfile, undefined);
  }
  assert.equal(Object.hasOwn(harness.localWrites[0], 'volume'), false,
    'popup-local storage must not include the live global volume');
  assert.equal(Object.hasOwn(harness.localWrites[0], 'youtubeAudioProfile'), false,
    'popup-local storage must not include the active service profile during live capture');
}


async function verifyLateServiceProfileSnapshotPreservesNonVolumeEdits() {
  const harness = createHarness({ activeProfile: true });
  harness.sandbox.bassBoostDb = 7;
  const operation = vm.runInContext('sendVolume(300)', harness.sandbox);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(harness.pendingWrites.length, 1);

  // STOP completes while the popup's unrelated local settings write is pending.
  harness.storage.youtubeAudioProfile = { ...harness.storage.youtubeAudioProfile, volume: 1 };
  harness.setCaptureActive(false);
  harness.pendingWrites.shift()();
  await operation;

  const profileMessage = harness.sentMessages.find((item) => item.type === 'PERSIST_SERVICE_PROFILE');
  assert.ok(profileMessage,
    'active service-profile edits must be committed separately even if STOP wins before SET_VOLUME');
  assert.equal(profileMessage.tabId, 41);
  assert.equal(profileMessage.serviceProfileStorageKey, 'youtubeAudioProfile');
  assert.equal(profileMessage.serviceAudioProfile.bassBoostDb, 7,
    'non-volume profile changes must not be lost when a late SET_VOLUME is rejected');
  assert.equal(profileMessage.serviceAudioProfile.volume, 3,
    'the snapshot carries the value to apply only if the capture is still active');
  assert.equal(harness.sentMessages.some((item) => item.type === 'SET_VOLUME'), false,
    'a popup must not send a live update after it observes that capture has stopped');
}


const persistProfileStart = popupSource.indexOf('async function persistActiveServiceProfile(key, options = {}) {');
const persistProfileEnd = popupSource.indexOf('// EN: Applies an edited service profile', persistProfileStart);
assert.ok(persistProfileStart >= 0 && persistProfileEnd > persistProfileStart,
  'persistActiveServiceProfile must remain a single inspectable function');
const persistProfileSource = popupSource.slice(persistProfileStart, persistProfileEnd);
const persistWorkerStart = backgroundSource.indexOf('async function handleServiceProfilePersistence(message) {');
const persistWorkerEnd = backgroundSource.indexOf('// EN: Message router', persistWorkerStart);
assert.ok(persistWorkerStart >= 0 && persistWorkerEnd > persistWorkerStart, 'background service-profile persistence handler must remain inspectable');
const persistWorkerSource = backgroundSource.slice(persistWorkerStart, persistWorkerEnd);

async function verifyActiveProfileEditsUseCaptureQueue() {
  let captureActive = true;
  const localWrites = [];
  const messages = [];
  const profile = {
    enabled: true, volume: 3, bassBoostEnabled: true, bassBoostDb: 3,
    voiceBoostEnabled: true, voiceBoostDb: 1, peakLimiterEnabled: true,
    nightModeEnabled: false, activeAudioPreset: 'default'
  };
  const sandbox = {
    currentTabId: 99,
    capturedTabId: 41,
    extensionCaptureActive: true,
    currentTabHasCapture: () => captureActive,
    serviceAudioProfiles: { youtube: { ...profile } },
    normalizeServiceAudioProfile: (value) => ({ ...value }),
    getServiceProfileStorageKey: () => 'youtubeAudioProfile',
    syncServiceProfileUI() {},
    writeLocalSettings: async (values) => { localWrites.push(values); },
    chrome: { runtime: { sendMessage: async (message) => { messages.push(message); return { success: true }; } } }
  };
  vm.createContext(sandbox);
  vm.runInContext(persistProfileSource, sandbox, { filename: 'popup.js#persistActiveServiceProfile' });
  await vm.runInContext("persistActiveServiceProfile('youtube')", sandbox);
  assert.equal(localWrites.length, 0,
    'an active-capture service profile must not be written directly from popup storage');
  assert.equal(messages.length, 1, 'an active-capture service profile must be persisted through the worker');
  assert.equal(messages[0].type, 'PERSIST_SERVICE_PROFILE');
  assert.equal(messages[0].tabId, 41, 'persistence is tied to the active capture owner even if popup focus changes');
  assert.equal(messages[0].serviceProfileStorageKey, 'youtubeAudioProfile');
  assert.equal(messages[0].serviceAudioProfile.volume, 3);

  captureActive = false;
  sandbox.extensionCaptureActive = false;
  await vm.runInContext("persistActiveServiceProfile('youtube')", sandbox);
  assert.equal(localWrites.length, 0, 'all profile writes should use the worker queue');
  assert.equal(messages.length, 2);
  assert.equal(messages[1].tabId, null,
    'a profile edit made without capture is marked as a next-start preference');
}

function makeWorkerHarness(activeTabId = 41) {
  const events = [];
  const storage = {};
  const sandbox = {
    currentCapturedTabId: activeTabId,
    reconcileCapturedTabState: async () => { events.push('reconcile'); },
    VCPValidation,
    validAudioSettingsMessage: (message) => VCPValidation.isValidAudioSettingsMessage(message, { requireTabId: true }),
    getActiveSupportedPlayerTab: async (tabId) => ({ id: tabId }),
    sendToOffscreen: async (message) => {
      events.push('offscreen');
      assert.equal(message.persistVolumePreference, undefined, 'persistence metadata must not be forwarded to offscreen');
      assert.equal(message.serviceProfileStorageKey, undefined);
      return { success: true };
    },
    errorMessage: (error) => error && error.message ? error.message : String(error),
    chrome: {
      tabs: { sendMessage: () => Promise.resolve() },
      storage: {
        session: { get: async () => ({}) },
        local: { set: async (updates) => {
          events.push('persist');
          Object.assign(storage, JSON.parse(JSON.stringify(updates)));
        } }
      }
    },
    console,
    Date,
    Math,
    Number,
    Object,
    Array,
    Set,
    URL
  };
  vm.createContext(sandbox);
  vm.runInContext(handleVolumeSource, sandbox, { filename: 'background.js#handleVolumeUpdate' });
  return { sandbox, events, storage };
}

function makeProfileWorkerHarness({ activeTabId = 41, storedProfile = null, readError = null } = {}) {
  const events = [];
  const storage = storedProfile ? { youtubeAudioProfile: { ...storedProfile } } : {};
  const sandbox = {
    currentCapturedTabId: activeTabId,
    reconcileCapturedTabState: async () => { events.push('reconcile'); },
    VCPValidation,
    getActiveSupportedPlayerTab: async (tabId) => ({ id: tabId }),
    chrome: {
      storage: { local: {
        get: async (key) => { if (readError) throw readError; return { [key]: storage[key] }; },
        set: async (updates) => { events.push('persist'); Object.assign(storage, JSON.parse(JSON.stringify(updates))); }
      } }
    },
    Math, Number, Object
  };
  vm.createContext(sandbox);
  vm.runInContext(persistWorkerSource, sandbox, { filename: 'background.js#handleServiceProfilePersistence' });
  return { sandbox, storage, events };
}

const featureApplyStart = popupSource.indexOf('async function applyFeatureAudioProfileSettings(rawSettings, options = {}) {');
const featureApplyEnd = popupSource.indexOf('async function applySelectedFeatureAudioProfile()', featureApplyStart);
assert.ok(featureApplyStart >= 0 && featureApplyEnd > featureApplyStart,
  'applyFeatureAudioProfileSettings must remain a single inspectable function');
const featureApplySource = popupSource.slice(featureApplyStart, featureApplyEnd);

function createFeatureApplyHarness({ captureActive = true, activeProfile = false } = {}) {
  const writes = [];
  const profileWrites = [];
  const liveVolumes = [];
  const profile = {
    enabled: true, volume: 1, bassBoostEnabled: true, bassBoostDb: 3,
    voiceBoostEnabled: true, voiceBoostDb: 1, peakLimiterEnabled: true,
    nightModeEnabled: false, activeAudioPreset: 'default'
  };
  const settings = {
    volume: 2.7, muted: false, compressorMode: 'auto', peakLimiterMode: 'auto',
    spatialEffectsMode: 'auto', spatialEffectsModeCustomized: false,
    protectionMode: 'balanced', bassBoostEnabled: true, bassBoostDb: 3,
    voiceBoostEnabled: true, voiceBoostDb: 1, graphicEqEnabled: true,
    graphicEqAuto: true, graphicEqBands: [0, 0, 0, 0, 0],
    parametricEqEnabled: false, parametricEqAuto: true, parametricEqMode: '20',
    parametricEqBands: Array.from({ length: 20 }, () => ({ type: 'peaking', frequency: 1000, gain: 0, q: 1 })),
    parametricEqPreampDb: 0, compressorEnabled: true, compressorStrength: 35,
    peakLimiterEnabled: true, nightModeEnabled: false, stereoWidth: 100,
    crossfeedEnabled: false, crossfeedAmount: 30, bassEnhancerEnabled: false,
    bassEnhancerAmount: 20, spatialEnabled: false, spatialAmount: 20
  };
  const sandbox = {
    extensionCaptureActive: captureActive,
    capturedTabId: captureActive ? 41 : null,
    currentTabId: 99,
    currentTabHasCapture: () => captureActive,
    normalizeFeatureAudioSettings: (value) => value,
    activePlatformProfileKey: activeProfile ? 'youtube' : null,
    serviceAudioProfiles: { youtube: { ...profile } },
    VCPManualAutoControls: { normalize: (value) => value },
    VCPParametricEq: { normalizeBands: (value) => value },
    advancedControlModes: {},
    globalAudioSettings: { volume: 1, muted: false },
    writeLocalSettings: async (value) => { writes.push(JSON.parse(JSON.stringify(value))); },
    persistActiveServiceProfile: async (key, options) => { profileWrites.push({ key, options }); },
    syncServiceProfileUI() {},
    updateUI() {}, updateMuteButton() {}, updateBassUI() {}, updateVoiceUI() {},
    updateGraphicEqUI() {}, updateParametricEqUI() {}, updateCompressorUI() {},
    updateProtectionUI() {}, updateAdvancedControlModesUI() {}, updateProfessionalDspUI() {},
    slider: { value: '100' },
    sendVolume: async (value) => { liveVolumes.push(value); return true; },
    autoGenreBassManualOverride: false, autoGenreVoiceManualOverride: false,
    isMuted: false, bassBoostEnabled: true, bassBoostDb: 3, voiceBoostEnabled: true, voiceBoostDb: 1,
    graphicEqEnabled: false, graphicEqAuto: true, graphicEqBands: [],
    parametricEqEnabled: false, parametricEqAuto: true, parametricEqMode: '20', parametricEqBands: [], parametricEqPreampDb: 0,
    compressorEnabled: true, compressorStrength: 35, peakLimiterEnabled: true, nightModeEnabled: false,
    stereoWidth: 100, crossfeedEnabled: false, crossfeedAmount: 30, bassEnhancerEnabled: false,
    bassEnhancerAmount: 20, spatialEnabled: false, spatialAmount: 20,
    protectionMode: 'balanced'
  };
  vm.createContext(sandbox);
  sandbox.rawFeatureSettings = settings;
  vm.runInContext(featureApplySource, sandbox, { filename: 'popup.js#applyFeatureAudioProfileSettings' });
  return { sandbox, writes, profileWrites, liveVolumes };
}

async function verifyFeatureProfileDoesNotRaceVolumeReset() {
  const globalActive = createFeatureApplyHarness({ captureActive: true, activeProfile: false });
  await vm.runInContext('applyFeatureAudioProfileSettings(rawFeatureSettings)', globalActive.sandbox);
  assert.equal(Object.hasOwn(globalActive.writes[0], 'volume'), false,
    'applying a feature profile during capture must not persist global volume through the popup queue');
  assert.deepEqual(globalActive.liveVolumes, [270], 'the active capture update remains the owner of live volume persistence');

  const serviceActive = createFeatureApplyHarness({ captureActive: true, activeProfile: true });
  await vm.runInContext('applyFeatureAudioProfileSettings(rawFeatureSettings)', serviceActive.sandbox);
  assert.equal(Object.hasOwn(serviceActive.writes[0], 'volume'), false,
    'applying a feature profile during a service capture must not persist global volume locally');
  assert.equal(Object.hasOwn(serviceActive.writes[0], 'youtubeAudioProfile'), false,
    'the full service profile must not bypass the worker queue');
  assert.equal(serviceActive.profileWrites.length, 1);
  assert.equal(serviceActive.profileWrites[0].options.captureTabIdAtStart, 41);
  assert.deepEqual(serviceActive.liveVolumes, [270]);

  const inactive = createFeatureApplyHarness({ captureActive: false, activeProfile: false });
  await vm.runInContext('applyFeatureAudioProfileSettings(rawFeatureSettings)', inactive.sandbox);
  assert.equal(inactive.writes[0].volume, 2.7,
    'when no capture is active, the selected volume remains a next-start preference');
  assert.equal(inactive.liveVolumes.length, 0);
}

async function verifyWorkerServiceProfilePersistence() {
  const profile = {
    enabled: true, volume: 3, bassBoostEnabled: true, bassBoostDb: 6,
    voiceBoostEnabled: true, voiceBoostDb: 2, peakLimiterEnabled: true,
    nightModeEnabled: false, activeAudioPreset: 'music'
  };
  const active = makeProfileWorkerHarness({ activeTabId: 41 });
  const activeResult = await vm.runInContext(`handleServiceProfilePersistence(${JSON.stringify({
    type: 'PERSIST_SERVICE_PROFILE', tabId: 41, serviceProfileStorageKey: 'youtubeAudioProfile', serviceAudioProfile: profile
  })})`, active.sandbox);
  assert.equal(activeResult.success, true);
  assert.equal(activeResult.appliedToActiveCapture, true);
  assert.equal(active.storage.youtubeAudioProfile.volume, 3,
    'a profile edit for the same active capture may persist its requested volume');

  const stopped = makeProfileWorkerHarness({ activeTabId: null, storedProfile: { ...profile, volume: 1 } });
  const stoppedResult = await vm.runInContext(`handleServiceProfilePersistence(${JSON.stringify({
    type: 'PERSIST_SERVICE_PROFILE', tabId: 41, serviceProfileStorageKey: 'youtubeAudioProfile', serviceAudioProfile: profile
  })})`, stopped.sandbox);
  assert.equal(stoppedResult.success, true);
  assert.equal(stoppedResult.appliedToActiveCapture, false);
  assert.equal(stopped.storage.youtubeAudioProfile.volume, 1,
    'a profile edit queued after STOP must retain the worker-reset unity volume');
  assert.equal(stopped.storage.youtubeAudioProfile.bassBoostDb, 6,
    'non-volume profile edits must still be persisted after STOP');

  const nextStart = makeProfileWorkerHarness({ activeTabId: 41 });
  const nextStartResult = await vm.runInContext(`handleServiceProfilePersistence(${JSON.stringify({
    type: 'PERSIST_SERVICE_PROFILE', tabId: null, serviceProfileStorageKey: 'youtubeAudioProfile', serviceAudioProfile: profile
  })})`, nextStart.sandbox);
  assert.equal(nextStartResult.success, true);
  assert.equal(nextStart.storage.youtubeAudioProfile.volume, 3,
    'a profile edit made before capture remains a next-start preference');

  const storageFailure = makeProfileWorkerHarness({ activeTabId: null, storedProfile: { ...profile, volume: 1 }, readError: new Error('storage read unavailable') });
  await assert.rejects(
    vm.runInContext(`handleServiceProfilePersistence(${JSON.stringify({
      type: 'PERSIST_SERVICE_PROFILE', tabId: 41, serviceProfileStorageKey: 'youtubeAudioProfile', serviceAudioProfile: profile
    })})`, storageFailure.sandbox),
    /storage read unavailable/,
    'a storage read failure must not guess a replacement volume and persist partial profile data'
  );
  assert.equal(storageFailure.events.includes('persist'), false,
    'no profile write should occur after the current stored volume could not be read');

  const invalid = makeProfileWorkerHarness({ activeTabId: 41 });
  const invalidResult = await vm.runInContext(`handleServiceProfilePersistence(${JSON.stringify({
    type: 'PERSIST_SERVICE_PROFILE', tabId: null, serviceProfileStorageKey: '__proto__', serviceAudioProfile: profile
  })})`, invalid.sandbox);
  assert.equal(invalidResult.success, false, 'unknown profile storage keys must be rejected');
  assert.equal(Object.keys(invalid.storage).length, 0);

  const invalidTab = makeProfileWorkerHarness({ activeTabId: 41 });
  const invalidTabResult = await vm.runInContext(`handleServiceProfilePersistence(${JSON.stringify({
    type: 'PERSIST_SERVICE_PROFILE', tabId: -1, serviceProfileStorageKey: 'youtubeAudioProfile', serviceAudioProfile: profile
  })})`, invalidTab.sandbox);
  assert.equal(invalidTabResult.success, false, 'negative tab identifiers must be rejected');
  assert.equal(Object.keys(invalidTab.storage).length, 0);

  assert.match(backgroundSource, /enqueueCaptureTask\(\(\) => handleServiceProfilePersistence\(message\)\)/,
    'service-profile persistence must share captureQueue with START_CAPTURE and STOP_CAPTURE');
  const popupTrustGate = backgroundSource.indexOf('if (!isTrustedPopupSender(sender)) return;');
  const profileMessageRoute = backgroundSource.indexOf("if (message.type === 'PERSIST_SERVICE_PROFILE')");
  assert.ok(popupTrustGate >= 0 && profileMessageRoute > popupTrustGate,
    'service-profile persistence must only be accepted after popup sender validation');

  const featureApplyStart = popupSource.indexOf('async function applyFeatureAudioProfileSettings(rawSettings, options = {}) {');
  const featureApplyEnd = popupSource.indexOf('async function applySelectedFeatureAudioProfile()', featureApplyStart);
  assert.ok(featureApplyStart >= 0 && featureApplyEnd > featureApplyStart,
    'feature audio profile application must remain inspectable');
  const featureApplySource = popupSource.slice(featureApplyStart, featureApplyEnd);
  assert.match(featureApplySource, /persistActiveServiceProfile\(activeServiceKey, \{ captureTabIdAtStart: profileCaptureTabIdAtStart \}\)/,
    'applying a feature audio profile must serialize its service-profile write with the capture that existed at action start');
  assert.doesNotMatch(featureApplySource, /persistedSettings\[getServiceProfileStorageKey\(/,
    'feature profile persistence must not bypass the worker queue with a full local profile write');
}

function baseAudioMessage(overrides = {}) {
  return {
    tabId: 41, volume: 2.5, muted: false,
    bassBoostEnabled: true, bassBoostDb: 3,
    voiceBoostEnabled: true, voiceBoostDb: 1,
    peakLimiterEnabled: true, nightModeEnabled: false,
    ...overrides
  };
}

async function verifyWorkerPersistence() {
  const globalWorker = makeWorkerHarness();
  const globalResult = await vm.runInContext(`handleVolumeUpdate(${JSON.stringify(baseAudioMessage({ persistVolumePreference: true }))})`, globalWorker.sandbox);
  assert.equal(globalResult.success, true);
  assert.equal(globalWorker.storage.volume, 2.5);
  assert.deepEqual(globalWorker.events.slice(-2), ['persist', 'offscreen'], 'global preference must be persisted inside the active capture task before applying audio');

  const serviceProfile = {
    enabled: true, volume: 2.5, bassBoostEnabled: true, bassBoostDb: 3,
    voiceBoostEnabled: true, voiceBoostDb: 1, peakLimiterEnabled: true,
    nightModeEnabled: false, activeAudioPreset: 'default'
  };
  const profileWorker = makeWorkerHarness();
  const profileMessage = baseAudioMessage({ persistVolumePreference: true, serviceProfileStorageKey: 'youtubeAudioProfile', serviceAudioProfile: serviceProfile });
  const profileResult = await vm.runInContext(`handleVolumeUpdate(${JSON.stringify(profileMessage)})`, profileWorker.sandbox);
  assert.equal(profileResult.success, true);
  assert.equal(profileWorker.storage.youtubeAudioProfile.volume, 2.5);
  assert.equal(profileWorker.storage.volume, undefined, 'service-profile volume must not overwrite the global volume preference');

  const invalidWorker = makeWorkerHarness();
  const invalidMessage = baseAudioMessage({ persistVolumePreference: true, serviceProfileStorageKey: 'youtubeAudioProfile', serviceAudioProfile: { ...serviceProfile, volume: 1 } });
  const invalidResult = await vm.runInContext(`handleVolumeUpdate(${JSON.stringify(invalidMessage)})`, invalidWorker.sandbox);
  assert.equal(invalidResult.success, false, 'a service profile with a mismatched volume must be rejected');
  assert.equal(Object.keys(invalidWorker.storage).length, 0, 'invalid profile data must not be persisted');

  const inactiveWorker = makeWorkerHarness(null);
  const inactiveResult = await vm.runInContext(`handleVolumeUpdate(${JSON.stringify(baseAudioMessage({ persistVolumePreference: true }))})`, inactiveWorker.sandbox);
  assert.equal(inactiveResult.success, false, 'volume preference changes must be rejected when no capture is active');
  assert.equal(Object.keys(inactiveWorker.storage).length, 0, 'an inactive tab must not persist a volume preference');
}

(async () => {
  const globalStorage = await reproduceStopRace(false);
  assert.equal(globalStorage.volume, 1, 'an in-flight global volume edit must not overwrite the STOP_CAPTURE reset');

  const profileStorage = await reproduceStopRace(true);
  assert.equal(profileStorage.youtubeAudioProfile.volume, 1, 'an in-flight service-profile volume edit must not overwrite the STOP_CAPTURE reset');

  await verifyLiveVolumeMessage(false);
  await verifyLiveVolumeMessage(true);
  await verifyLateServiceProfileSnapshotPreservesNonVolumeEdits();
  await verifyActiveProfileEditsUseCaptureQueue();
  await verifyFeatureProfileDoesNotRaceVolumeReset();
  await verifyWorkerServiceProfilePersistence();
  await verifyWorkerPersistence();

  assert.match(backgroundSource, /captureQueue\.then\(\(\) => handleVolumeUpdate\(message\)\)/, 'SET_VOLUME must continue to share captureQueue');
  assert.match(backgroundSource, /captureQueue\.then\(\(\) => handleStopCapture\(\)\)/, 'STOP_CAPTURE must continue to share captureQueue');

  console.log('PASS volume-persistence-race: global/profile writes are queue-serialized, bounded, and inactive updates are rejected');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
