/*
 * EN: Manifest V3 service worker. It serializes capture start/stop, validates popup commands,
 *     mediates between the popup and offscreen audio graph, and persists status messages.
 * RU: Фоновый сервис MV3. Он сериализует запуск/остановку захвата, проверяет команды popup,
 *     связывает интерфейс с offscreen-аудиографом и сохраняет статусы.
 * UK: Фоновий сервіс MV3. Він серіалізує запуск/зупинку захоплення, перевіряє команди popup,
 *     з'єднує інтерфейс з offscreen-аудіографом і зберігає статуси.
 */
importScripts('shared/site-policy.js', 'shared/parametric-eq.js', 'shared/device-calibration.js', 'shared/pro-audio-voicing.js', 'shared/validation.js', 'shared/settings-migrations.js', 'shared/manual-auto-controls.js', 'shared/spotify-shuffle-storage.js', 'shared/smart-audio-scenes.js', 'shared/runtime-resilience.js', 'shared/youtube-watch-history.js');
try {
  importScripts('shared/genres.js');
} catch (error) {
  // Genre automation is optional: a missing/broken catalogue must not disable capture or volume controls.
  console.error('Automatic genre catalogue failed to load; genre status will be ignored:', error);
}
const backgroundGenreApi = typeof VCPGenres !== 'undefined' && VCPGenres && typeof VCPGenres === 'object'
  ? VCPGenres : null;
function isBackgroundGenreApiConsistent(api) {
  if (!api || !Array.isArray(api.catalog) || !Array.isArray(api.allowedGenreIds) ||
      !Array.isArray(api.allowedStates)) return false;
  const allowedFamilies = new Set([
    'hiphop', 'bassHeavy', 'pop', 'rock', 'electronic', 'atmosphere',
    'jazz', 'vocal', 'acoustic', 'classical', 'world', 'neutral'
  ]);
  const catalog = api.catalog;
  const allowedIds = api.allowedGenreIds;
  if (catalog.length !== allowedIds.length) return false;
  if (!catalog.every((item) => item && typeof item.id === 'string' && item.id.length > 0 &&
      typeof item.label === 'string' && allowedFamilies.has(item.family) &&
      Array.isArray(item.aliases) && item.aliases.every((alias) => typeof alias === 'string'))) return false;
  const catalogIdSet = new Set(catalog.map((item) => item.id));
  const allowedIdSet = new Set(allowedIds);
  if (catalogIdSet.size !== catalog.length || allowedIdSet.size !== allowedIds.length) return false;
  if (!Array.from(catalogIdSet).every((id) => allowedIdSet.has(id))) return false;
  const requiredStates = ['disabled', 'waiting-capture', 'detected', 'detecting'];
  return requiredStates.every((state) => api.allowedStates.includes(state)) &&
    new Set(api.allowedStates).size === api.allowedStates.length &&
    api.allowedStates.every((state) => typeof state === 'string');
}
const backgroundGenreApiIsConsistent = isBackgroundGenreApiConsistent(backgroundGenreApi);
if (!backgroundGenreApiIsConsistent) {
  console.error('Automatic genre catalogue is unavailable or inconsistent; capture and volume controls remain available.');
}
const allowedGenreIdSet = new Set(backgroundGenreApiIsConsistent ? backgroundGenreApi.allowedGenreIds : []);
const allowedGenreStateSet = new Set(backgroundGenreApiIsConsistent
  ? backgroundGenreApi.allowedStates
  : ['disabled', 'waiting-capture', 'detected', 'detecting']);

let currentCapturedTabId = null;
let offscreenSetupPromise = null;
/** @type {Promise<void>} */
let captureQueue = Promise.resolve();
// A persisted capture marker lets a cold MV3 worker distinguish a live session from
// a stream interrupted by extension shutdown, browser restart, or an engine failure.
let volumeRecoveryPromise = Promise.resolve();
let lastVolumeIndicatorWarningAt = 0;
let lastPersistedAutoGenreStatusSignature = '';
let autoGenreStatusPersistenceQueue = Promise.resolve();
let audioQualityHistoryWriteQueue = Promise.resolve();
let audioEngineEventWriteQueue = Promise.resolve();
let legacySpotifyShuffleCleanupPromise = Promise.resolve();

// EN: Serialize all capture lifecycle transitions, including browser events, to prevent stale STOP/START races.
// RU: Сериализуем все переходы захвата, включая события браузера, чтобы старый STOP не прервал новый START.
// UK: Серіалізуємо всі переходи захоплення, включно з подіями браузера, щоб старий STOP не перервав новий START.
// All capture lifecycle transitions, including browser-generated tab events,
// must share one queue. Otherwise a delayed STOP from an old stream can stop a
// newer stream that has already started.
// EN: Serializes capture lifecycle tasks so delayed events cannot race newer starts.
// RU: Сериализует операции захвата, чтобы запоздавшие события не мешали новому запуску.
// UK: Серіалізує операції захоплення, щоб запізнілі події не заважали новому запуску.
/**
 * @template T
 * @param {() => Promise<T> | T} task
 * @returns {Promise<T>}
 */
function enqueueCaptureTask(task) {
  const resultPromise = captureQueue.then(task);
  captureQueue = resultPromise.then(() => undefined, () => undefined);
  return resultPromise;
}

// EN: Removes the optional page badge and safely handles tabs that no longer exist.
// RU: Удаляет необязательный индикатор на странице и учитывает закрытые или изменившиеся вкладки.
// UK: Видаляє необов’язковий індикатор на сторінці та враховує закриті або змінені вкладки.
async function hidePageIndicator(tabId) {
  if (!Number.isInteger(tabId)) return;
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'HIDE_INDICATOR' });
  } catch (_) {
    // The tab may have navigated, closed, or never received the optional script.
  }
}

// EN: Starts the trusted page metadata watcher and repairs a missing/stale content-script listener once.
// RU: Запускает доверенный наблюдатель метаданных и один раз восстанавливает отсутствующий/устаревший обработчик content script.
// UK: Запускає довірений спостерігач метаданих і один раз відновлює відсутній/застарілий обробник content script.
async function startPageTrackWatcher(tabId, reason = 'capture') {
  if (!Number.isInteger(tabId)) return false;
  const sendStart = () => chrome.tabs.sendMessage(tabId, { type: 'START_TRACK_WATCHER' }).catch(() => null);
  let response = await sendStart();
  if (response && response.success === true) return true;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['shared/site-policy.js', 'content.js']
    });
    response = await sendStart();
    if (response && response.success === true) return true;
  } catch (error) {
    console.debug(`Could not restore the page track watcher (${reason}):`, errorMessage(error));
  }
  console.warn(`Page track watcher did not acknowledge start (${reason}).`);
  return false;
}

// EN: Clear tab-scoped Shuffle markers left behind by a browser crash or previous session.
// RU: Удаляем метки Shuffle вкладок, оставшиеся после сбоя или предыдущего сеанса.
// UK: Видаляємо мітки Shuffle вкладок, що залишилися після збою або попереднього сеансу.
// Tab IDs can be reused after restart, so stale extension-local values must never
// override the live Spotify DOM state in a new browser session.
function clearLegacySpotifyShuffleState(reason) {
  legacySpotifyShuffleCleanupPromise = VCPSpotifyShuffleStorage.clearLegacyKeys(chrome.storage.local).then((count) => {
    if (count) console.debug(`Removed ${count} stale Spotify Shuffle state key(s) on ${reason}.`);
    return count;
  }).catch((error) => {
    console.debug(`Could not clear stale Spotify Shuffle state on ${reason}:`, errorMessage(error));
    return 0;
  });
  return legacySpotifyShuffleCleanupPromise;
}

// Persist the safe default for first installs and older profiles without this preference.
// Do not overwrite an explicit user choice when the extension is updated.
chrome.runtime.onStartup.addListener(() => {
  void clearLegacySpotifyShuffleState('startup');
  lastPersistedAutoGenreStatusSignature = '';
  chrome.storage.local.remove('autoGenreStatus').catch(() => {});
  chrome.storage.session.remove('autoGenreStatus').catch((error) => {
    console.debug('Could not clear session-only automatic genre status on startup:', errorMessage(error));
  });
});

chrome.runtime.onInstalled.addListener((details) => {
  void clearLegacySpotifyShuffleState('install/update');
  if (details && details.reason === 'update') {
    // Older builds did not persist a capture-session marker. On upgrade, recover
    // a stale boost only after confirming that Chrome no longer owns a capture.
    const legacyRecovery = volumeRecoveryPromise
      .then(() => recoverInterruptedVolumeSession({ allowLegacyRecovery: true }))
      .catch((error) => {
        console.warn('Legacy volume recovery after update could not complete:', errorMessage(error));
        return { recovered: false, reason: 'recovery-error' };
      });
    volumeRecoveryPromise = legacyRecovery;
    captureQueue = captureQueue.then(() => volumeRecoveryPromise, () => volumeRecoveryPromise);
  }
  // Remove obsolete preferences from the retired Previous-button split menu.
  chrome.storage.local.remove(['mediaPreviousBehavior', 'mediaPreviousBehaviorDefaultVersion', 'mediaPreviousButtonMode']).catch(() => {});
  chrome.storage.session.get(null).then((snapshot) => {
    const obsoleteHistoryKeys = Object.keys(snapshot || {}).filter((key) => key.startsWith('vcpYouTubeMediaHistory:'));
    if (obsoleteHistoryKeys.length) return chrome.storage.session.remove(obsoleteHistoryKeys);
    return undefined;
  }).catch((error) => console.debug('Could not clean retired YouTube Previous history:', errorMessage(error)));
  // Automatic genre status contains transient track metadata; keep it session-scoped.
  chrome.storage.local.remove('autoGenreStatus').catch(() => {});
  // EN/RU/UK: Remove the obsolete preference from older builds; it no longer controls any UI.
  chrome.storage.local.remove('showCaptureTabCircle').catch(() => {});
  chrome.storage.local.get(['nightModeEnabled', 'compressorEnabled', 'compressorStrength', 'advancedControlModes', 'rgbGlow', 'autoGenreEnabled', 'energySavingEnabled', 'smartScenesEnabled'])
    .then((data) => {
      const defaults = {};
      if (typeof data.nightModeEnabled !== 'boolean') defaults.nightModeEnabled = false;
      if (typeof data.compressorEnabled !== 'boolean') defaults.compressorEnabled = true;
      if (!Number.isInteger(data.compressorStrength) || data.compressorStrength < 0 || data.compressorStrength > 100) defaults.compressorStrength = 35;
      if (!VCPManualAutoControls.isValid(data.advancedControlModes)) defaults.advancedControlModes = VCPManualAutoControls.normalize(VCPManualAutoControls.DEFAULTS);
      // Default the new options to ON without overriding an explicit saved user choice.
      if (typeof data.rgbGlow !== 'boolean') defaults.rgbGlow = true;
      if (typeof data.smartScenesEnabled !== 'boolean') defaults.smartScenesEnabled = true;
      if (typeof data.autoGenreEnabled !== 'boolean') defaults.autoGenreEnabled = true;
      if (typeof data.energySavingEnabled !== 'boolean') defaults.energySavingEnabled = true;
      return Object.keys(defaults).length ? chrome.storage.local.set(defaults) : undefined;
    })
    .catch((error) => {
      console.warn('Could not initialize default preferences:', errorMessage(error));
    });
});

// One-time migration to the separate Bass Boost / Voice Boost cards' balanced defaults.
// Preserve Custom presets and explicit per-site profiles; only retune the untouched factory values.
// EN: Migrate the factory Bass/Voice starting values without overwriting deliberate user choices.
// RU: Обновляет заводские уровни Bass/Voice, не перезаписывая пользовательские настройки.
// UK: Оновлює заводські рівні Bass/Voice, не перезаписуючи налаштування користувача.
async function ensureBalancedSettingsProfile() {
  try {
    await VCPSettingsMigrations.migrateBalancedBoostDefaults(chrome.storage.local);
  } catch (error) {
    // Settings remain usable with runtime fallbacks if storage is unavailable.
    console.warn('Could not migrate balanced Bass/Voice defaults:', errorMessage(error));
  }
}

// EN: Creates or reuses the offscreen document that owns the Web Audio graph.
// RU: Создаёт или повторно использует offscreen-документ, в котором работает Web Audio-граф.
// UK: Створює або повторно використовує offscreen-документ, у якому працює Web Audio-граф.
async function setupOffscreenDocument() {
  if (offscreenSetupPromise) return offscreenSetupPromise;

  offscreenSetupPromise = (async () => {
    const existingContexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL('offscreen.html')]
    });

    if (existingContexts.length > 0) return;

    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['USER_MEDIA'],
      justification: 'Capture tab audio for volume control'
    });
  })();

  try {
    await offscreenSetupPromise;
  } finally {
    // Keep the promise only while creation is in flight. The offscreen document can
    // be closed independently of the service worker, so every later start must check
    // getContexts() again instead of trusting an already-fulfilled promise forever.
    offscreenSetupPromise = null;
  }
}

// EN: Routes a validated extension command to the offscreen audio document.
// RU: Передаёт проверенную команду из расширения в offscreen-аудиодокумент.
// UK: Передає перевірену команду з розширення до offscreen-аудіодокумента.
function sendToOffscreen(message) {
  return chrome.runtime.sendMessage({
    ...message,
    target: 'offscreen'
  });
}

// EN: Serializes automatic-genre status writes and retries after failed persistence.
// RU: Сериализует сохранение статуса автожанра и позволяет повторить запись после ошибки.
// UK: Серіалізує збереження статусу автожанру та дозволяє повторити запис після помилки.
function enqueueAutoGenreStatusPersistence(storageArea, statusSnapshot, persistenceSignature) {
  const snapshot = { ...statusSnapshot };
  autoGenreStatusPersistenceQueue = autoGenreStatusPersistenceQueue
    .catch(() => undefined)
    // Invoke storage.set inside the chain so both synchronous throws and rejected promises are handled.
    .then(() => storageArea.set({ autoGenreStatus: snapshot }))
    .catch((error) => {
      if (lastPersistedAutoGenreStatusSignature === persistenceSignature) {
        lastPersistedAutoGenreStatusSignature = '';
      }
      console.warn('Could not persist automatic genre status:', errorMessage(error));
    });
  return autoGenreStatusPersistenceQueue;
}

// MV3 service workers can be suspended and restarted while the offscreen
// document keeps processing the captured stream. Reconstruct this volatile
// state from the offscreen document instead of unnecessarily stopping audio.
// EN: Recovers the active capture tab ID after a Manifest V3 service-worker restart.
// RU: Восстанавливает ID вкладки захвата после перезапуска service worker Manifest V3.
// UK: Відновлює ID вкладки захоплення після перезапуску service worker Manifest V3.
async function reconcileCapturedTabState() {
  try {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL('offscreen.html')]
    });
    if (!contexts.length) {
      currentCapturedTabId = null;
      return null;
    }

    const state = await sendToOffscreen({ type: 'GET_CAPTURE_STATUS' });
    currentCapturedTabId = state && state.success === true && state.active === true && Number.isInteger(state.tabId)
      ? state.tabId
      : null;
    return currentCapturedTabId;
  } catch (error) {
    // A missing/inaccessible offscreen document means there is no safely
    // confirmed active capture; later startup will create/reconcile it again.
    currentCapturedTabId = null;
    return null;
  }
}

// EN: Detect a conservative content scene and keep its live status in session storage.
// RU: Определяет сценарий только по явным подсказкам плеера и хранит его статус в session storage.
// UK: Визначає сценарій лише за явними підказками плеєра та зберігає його стан у session storage.
async function updateSmartSceneStatus(tabId, platform, title, hints = [], trackId = '') {
  const preferences = await chrome.storage.local.get('smartScenesEnabled');
  const enabled = preferences.smartScenesEnabled !== false;
  const detection = enabled && typeof VCPSmartAudioScenes !== 'undefined'
    ? VCPSmartAudioScenes.detectScene(platform, title, hints)
    : { scene: null, confidence: 0, source: null, reason: enabled ? 'detector-unavailable' : 'disabled' };
  const status = {
    enabled,
    scene: detection.scene,
    confidence: Number.isFinite(detection.confidence) ? Math.max(0, Math.min(1, detection.confidence)) : 0,
    source: detection.source || null,
    reason: detection.reason || 'unknown',
    platform: ['spotify', 'youtube', 'soundcloud', 'tiktok', 'twitch', 'kick'].includes(platform) ? platform : '',
    tabId: Number.isInteger(tabId) ? tabId : null,
    trackId: typeof trackId === 'string' ? trackId.slice(0, 280) : '',
    title: typeof title === 'string' ? title.slice(0, 180) : '',
    updatedAt: Date.now()
  };
  const previousData = await chrome.storage.session.get('smartSceneStatus').catch(() => ({}));
  const previous = previousData && previousData.smartSceneStatus;
  const changed = !previous || previous.enabled !== status.enabled || previous.tabId !== status.tabId || previous.scene !== status.scene;
  await chrome.storage.session.set({ smartSceneStatus: status });
  return { status, changed };
}

// EN: Re-evaluate the active captured tab when the user toggles automatic scenes.
// RU: Повторно определяет сценарий активной захваченной вкладки после изменения переключателя.
// UK: Повторно визначає сценарій активної захопленої вкладки після зміни перемикача.
async function refreshSmartSceneForCurrentCapture() {
  await reconcileCapturedTabState();
  if (!Number.isInteger(currentCapturedTabId)) {
    const preferences = await chrome.storage.local.get('smartScenesEnabled');
    const enabled = preferences.smartScenesEnabled !== false;
    await chrome.storage.session.set({ smartSceneStatus: {
      enabled, scene: null, confidence: 0, source: null, reason: enabled ? 'waiting-capture' : 'disabled',
      platform: '', tabId: null, trackId: '', title: '', updatedAt: Date.now()
    }});
    return { active: false, changed: false };
  }
  const tabId = currentCapturedTabId;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || !isSupportedCaptureUrl(tab.url)) return { active: false, changed: false };
  const platform = getSupportedCapturePlatform(tab.url);
  const metadata = await chrome.tabs.sendMessage(tabId, { type: 'GET_MEDIA_TRACK_METADATA' }).catch(() => null);
  const sourceTitle = metadata && typeof metadata.title === 'string' ? metadata.title : (tab.title || '');
  const hints = metadata && Array.isArray(metadata.genreHints) ? metadata.genreHints : [];
  const trackId = metadata && typeof metadata.trackId === 'string' ? metadata.trackId : getTrackIdFromUrl(tab.url);
  const result = await updateSmartSceneStatus(tabId, platform, sourceTitle, hints, trackId);
  await applySavedAudioSettingsToOffscreen(tabId);
  return { active: true, changed: result.changed, status: result.status };
}

// EN: Resolve the effective global or site-specific settings, then apply them to the active audio graph.
// RU: Выбирает общие или сайт-специфичные параметры и передаёт их активному аудиографу.
// UK: Обирає загальні або специфічні для сайту параметри й передає їх активному аудіографу.
async function applySavedAudioSettingsToOffscreen(tabId = currentCapturedTabId, modeOverrides = {}) {
  const data = await chrome.storage.local.get([
    'volume', 'muted', 'bassBoostEnabled', 'bassBoostDb', 'bassToneMode', 'voiceBoostEnabled', 'voiceBoostDb', 'voiceToneMode',
    'voiceDeEsserEnabled', 'voiceCompressionEnabled', 'voiceDetectorEnabled', 'voiceDynamicsMode', 'voiceDeEsserAmount', 'voiceCompressionAmount', 'voiceDetectorSensitivity',
    'peakLimiterEnabled', 'nightModeEnabled', 'compressorEnabled', 'compressorStrength', 'youtubeAudioProfile', 'youtubeMusicAudioProfile', 'spotifyAudioProfile', 'soundcloudAudioProfile', 'tiktokAudioProfile', 'twitchAudioProfile', 'kickAudioProfile',
    'autoGenreBassManualOverride', 'autoGenreVoiceManualOverride', 'graphicEqEnabled', 'graphicEqAuto', 'graphicEqBands',
    'parametricEqEnabled', 'parametricEqAuto', 'parametricEqMode', 'parametricEqBands', 'parametricEqPreampDb', 'protectionMode',
    'deviceTuningProfile', 'deviceTuningStrength', 'deviceCalibrationProfile', 'smartScenesEnabled',
    'stereoWidth', 'crossfeedEnabled', 'crossfeedAmount', 'bassEnhancerEnabled', 'bassEnhancerAmount', 'spatialEnabled', 'spatialAmount', 'advancedControlModes', 'processedOutputBoostDb', 'processedOutputBoostMode'
  ]);
  const volume = data.volume !== undefined ? Number(data.volume) : 1;
  let effective = {
    volume: Number.isFinite(volume) ? Math.min(6, Math.max(0, volume)) : 1,
    bassBoostEnabled: data.bassBoostEnabled === undefined ? true : data.bassBoostEnabled === true,
    bassBoostDb: Number.isFinite(Number(data.bassBoostDb)) ? Math.min(12, Math.max(0, Number(data.bassBoostDb))) : 3,
    bassToneMode: VCPProAudioVoicing.isBassMode(data.bassToneMode) ? data.bassToneMode : 'balanced',
    voiceBoostEnabled: data.voiceBoostEnabled === undefined ? true : data.voiceBoostEnabled === true,
    voiceBoostDb: Number.isFinite(Number(data.voiceBoostDb)) ? Math.min(8, Math.max(0, Number(data.voiceBoostDb))) : 1,
    voiceToneMode: VCPProAudioVoicing.isVoiceMode(data.voiceToneMode) ? data.voiceToneMode : 'natural',
    voiceDeEsserEnabled: data.voiceDeEsserEnabled !== false,
    voiceCompressionEnabled: data.voiceCompressionEnabled !== false,
    voiceDetectorEnabled: data.voiceDetectorEnabled !== false,
    voiceDynamicsMode: data.voiceDynamicsMode === 'manual' ? 'manual' : 'auto',
    voiceDeEsserAmount: Number.isInteger(data.voiceDeEsserAmount) && data.voiceDeEsserAmount >= 0 && data.voiceDeEsserAmount <= 100 ? data.voiceDeEsserAmount : 50,
    voiceCompressionAmount: Number.isInteger(data.voiceCompressionAmount) && data.voiceCompressionAmount >= 0 && data.voiceCompressionAmount <= 100 ? data.voiceCompressionAmount : 40,
    voiceDetectorSensitivity: Number.isInteger(data.voiceDetectorSensitivity) && data.voiceDetectorSensitivity >= 0 && data.voiceDetectorSensitivity <= 100 ? data.voiceDetectorSensitivity : 100,
    peakLimiterEnabled: data.peakLimiterEnabled !== false,
    nightModeEnabled: data.nightModeEnabled === true,
    compressorEnabled: data.compressorEnabled !== false,
    compressorStrength: Number.isInteger(data.compressorStrength) && data.compressorStrength >= 0 && data.compressorStrength <= 100 ? data.compressorStrength : 35,
    equalizerEnabled: data.graphicEqEnabled !== false,
    equalizerAuto: data.graphicEqAuto !== false,
    equalizerBands: Array.isArray(data.graphicEqBands) && data.graphicEqBands.length === 5 && data.graphicEqBands.every(Number.isInteger)
      ? data.graphicEqBands.map((value) => Math.max(-12, Math.min(12, value))) : [0, 0, 0, 0, 0],
    parametricEqEnabled: data.parametricEqEnabled !== false,
    parametricEqAuto: data.parametricEqAuto !== false,
    parametricEqMode: VCPParametricEq.isValidMode(data.parametricEqMode) ? data.parametricEqMode : '20',
    parametricEqBands: VCPParametricEq.normalizeBands(data.parametricEqBands),
    parametricEqPreampDb: Number.isFinite(data.parametricEqPreampDb) ? Math.max(-12, Math.min(6, Math.round(data.parametricEqPreampDb * 2) / 2)) : 0,
    protectionMode: ['transparent', 'balanced', 'strong'].includes(data.protectionMode) ? data.protectionMode : 'balanced',
    deviceTuningType: ['neutral', 'headphones', 'speakers', 'custom'].includes(data.deviceTuningProfile) ? data.deviceTuningProfile : 'neutral',
    deviceCalibrationProfile: (typeof VCPDeviceCalibration !== 'undefined' && VCPDeviceCalibration.isValidProfile(data.deviceCalibrationProfile)) ? VCPDeviceCalibration.normalizeProfile(data.deviceCalibrationProfile) : null,
    deviceTuningStrength: Number.isInteger(data.deviceTuningStrength) && data.deviceTuningStrength >= 0 && data.deviceTuningStrength <= 100 ? data.deviceTuningStrength : 50,
    stereoWidth: Number.isInteger(data.stereoWidth) ? Math.max(0, Math.min(150, data.stereoWidth)) : 100,
    crossfeedEnabled: data.crossfeedEnabled === true,
    crossfeedAmount: Number.isInteger(data.crossfeedAmount) ? Math.max(0, Math.min(100, data.crossfeedAmount)) : 30,
    bassEnhancerEnabled: data.bassEnhancerEnabled === true,
    bassEnhancerAmount: Number.isInteger(data.bassEnhancerAmount) ? Math.max(0, Math.min(100, data.bassEnhancerAmount)) : 25,
    spatialEnabled: data.spatialEnabled === true,
    spatialAmount: Number.isInteger(data.spatialAmount) ? Math.max(0, Math.min(100, data.spatialAmount)) : 20,
    advancedControlModes: VCPManualAutoControls.normalize(data.advancedControlModes)
  };

  // Site profiles are optional and never trigger capture themselves. They only override
  // the general audio settings after the user explicitly started capture on that site.
  const capturedTab = Number.isInteger(tabId) ? await chrome.tabs.get(tabId).catch(() => null) : null;
  if (Number.isInteger(tabId) && !capturedTab) {
    console.debug('Site profile not applied: captured tab no longer exists', { tabId });
  }
  let profile = null;
  if (capturedTab && typeof capturedTab.url === 'string') {
    let host = '';
    try { host = new URL(capturedTab.url).hostname.toLowerCase(); } catch (_) {}
    const serviceProfileKey = host === 'music.youtube.com' ? 'youtubeMusicAudioProfile'
      : VCPSitePolicy.youtubeHosts.includes(host) ? 'youtubeAudioProfile'
        : host === 'open.spotify.com' ? 'spotifyAudioProfile'
          : VCPSitePolicy.soundcloudHosts.includes(host) ? 'soundcloudAudioProfile'
            : VCPSitePolicy.tiktokHosts.includes(host) ? 'tiktokAudioProfile'
              : VCPSitePolicy.twitchHosts.includes(host) ? 'twitchAudioProfile'
                : VCPSitePolicy.kickHosts.includes(host) ? 'kickAudioProfile' : '';
    const candidate = serviceProfileKey ? data[serviceProfileKey] : null;
    if (candidate && candidate.enabled === true) profile = candidate;
  }
  if (profile) {
    const profileVolume = Number(profile.volume);
    const profileBassDb = Number(profile.bassBoostDb);
    const profileVoiceDb = Number(profile.voiceBoostDb);
    if (Number.isFinite(profileVolume) && profileVolume >= 0 && profileVolume <= 6) effective.volume = profileVolume;
    if (typeof profile.bassBoostEnabled === 'boolean') effective.bassBoostEnabled = profile.bassBoostEnabled;
    if (Number.isFinite(profileBassDb) && profileBassDb >= 0 && profileBassDb <= 12) effective.bassBoostDb = profileBassDb;
    if (typeof profile.voiceBoostEnabled === 'boolean') effective.voiceBoostEnabled = profile.voiceBoostEnabled;
    if (Number.isFinite(profileVoiceDb) && profileVoiceDb >= 0 && profileVoiceDb <= 8) effective.voiceBoostDb = profileVoiceDb;
    if (typeof profile.peakLimiterEnabled === 'boolean') effective.peakLimiterEnabled = profile.peakLimiterEnabled;
    if (typeof profile.nightModeEnabled === 'boolean') effective.nightModeEnabled = profile.nightModeEnabled;
  }

  // Automatic scenes are a temporary layer over global/service preferences.
  // They never overwrite the user's saved profile or disable the peak limiter.
  // Explicit MANUAL Bass/Voice choices remain higher priority than a scene;
  // otherwise the active scene temporarily takes control away from genre AUTO.
  const bassManualPreference = typeof modeOverrides.bassManualOverride === 'boolean'
    ? modeOverrides.bassManualOverride : data.autoGenreBassManualOverride === true;
  const voiceManualPreference = typeof modeOverrides.voiceManualOverride === 'boolean'
    ? modeOverrides.voiceManualOverride : data.autoGenreVoiceManualOverride === true;
  let sceneActive = false;
  let voiceDynamicsScene = '';
  if (data.smartScenesEnabled !== false && Number.isInteger(tabId) && typeof VCPSmartAudioScenes !== 'undefined') {
    const sessionScene = await chrome.storage.session.get('smartSceneStatus').catch(() => ({}));
    const sceneStatus = sessionScene && sessionScene.smartSceneStatus;
    if (sceneStatus && sceneStatus.enabled === true && sceneStatus.tabId === tabId &&
        ['music', 'movies', 'games', 'podcasts'].includes(sceneStatus.scene)) {
      voiceDynamicsScene = sceneStatus.scene;
      const sceneSettings = VCPSmartAudioScenes.applyPresetToSettings(effective, sceneStatus.scene, {
        bass: bassManualPreference,
        voice: voiceManualPreference
      });
      if (sceneSettings) {
        sceneActive = true;
        effective = sceneSettings;
      }
    }
  }

  const result = await sendToOffscreen({
    type: 'UPDATE_VOLUME',
    ...effective,
    bassBoostDb: Math.round(effective.bassBoostDb),
    bassToneMode: effective.bassToneMode,
    voiceBoostDb: Math.round(effective.voiceBoostDb),
    voiceToneMode: effective.voiceToneMode,
    muted: data.muted === true,
    bassManualOverride: bassManualPreference || sceneActive,
    voiceManualOverride: voiceManualPreference || sceneActive,
    ...(voiceDynamicsScene ? { voiceDynamicsScene } : {})
  });
  if (!result || result.success !== true) {
    const reason = result && result.error ? result.error : 'No confirmation from audio processor.';
    console.warn('Offscreen audio settings were not applied:', reason);
    throw new Error(reason);
  }
  const rawProcessedBoostDb = data.processedOutputBoostDb;
  const processedBoostDb = typeof rawProcessedBoostDb === 'number' && Number.isFinite(rawProcessedBoostDb)
    ? Math.max(0, Math.min(18, Math.round(rawProcessedBoostDb * 2) / 2)) : 0;
  const processedBoostMode = data.processedOutputBoostMode === 'manual' ? 'manual' : 'auto';
  const processedBoostResult = await sendToOffscreen({ type: 'SET_PROCESSED_OUTPUT_BOOST', boostDb: processedBoostDb, mode: processedBoostMode });
  if (!processedBoostResult || processedBoostResult.success !== true) {
    const reason = processedBoostResult && processedBoostResult.error ? processedBoostResult.error : 'No confirmation for processed output boost.';
    console.warn('Offscreen processed output boost was not applied:', reason);
    throw new Error(reason);
  }
  return true;
}

// Reapply a just-imported settings snapshot to the currently active capture,
// even when the import UI runs in its own extension tab and is not the media tab.
async function reapplySavedSettingsToCurrentCapture() {
  await reconcileCapturedTabState();
  const targetTabId = currentCapturedTabId;
  if (!Number.isInteger(targetTabId)) return { success: false, applied: false, pending: true };
  const status = await sendToOffscreen({ type: 'GET_CAPTURE_STATUS' }).catch(() => null);
  if (!status || status.success !== true || status.active !== true || status.tabId !== targetTabId) {
    return { success: false, applied: false, pending: true };
  }
  await applySavedAudioSettingsToOffscreen(targetTabId);
  return { success: true, applied: true, pending: false, tabId: targetTabId };
}

// EN: Waits for an earlier tab capture to release before another capture starts.
// RU: Ожидает освобождения предыдущего захвата вкладки перед следующим запуском.
// UK: Очікує завершення попереднього захоплення вкладки перед наступним запуском.
async function waitForTabRelease(tabId, maxWaitMs = 2500) {
  const startTime = Date.now();

  while (Date.now() - startTime < maxWaitMs) {
    const capturedTabs = await chrome.tabCapture.getCapturedTabs();
    const busy = capturedTabs.some((tab) => {
      const isRelevantTab = tabId === null || tab.tabId === tabId;
      return isRelevantTab && tab.status !== 'stopped' && tab.status !== 'error';
    });

    if (!busy) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  return false;
}

// EN: Extracts a stable track or video identity from supported media URLs.
// RU: Извлекает стабильный идентификатор трека или видео из поддерживаемого URL.
// UK: Витягує стабільний ідентифікатор треку або відео з підтримуваного URL.
function getTrackIdFromUrl(url) {
  try {
    const parsed = new URL(url);
    if (!isSupportedCaptureUrl(url)) return '';
    const platform = getSupportedCapturePlatform(url);
    if (platform === 'youtube') {
      const videoId = parsed.searchParams.get('v') || (parsed.pathname.match(/^\/(?:shorts|live|embed)\/([^/?#]+)/i) || [])[1];
      return videoId ? `youtube:${videoId.slice(0, 160)}` : '';
    }
    if (platform === 'spotify') {
      const match = parsed.pathname.match(/\/(track|episode)\/([A-Za-z0-9]+)/);
      if (!match) return '';
      return match[1] === 'episode' ? `spotify:episode:${match[2]}` : `spotify:${match[2]}`;
    }
    const safePath = (parsed.pathname || '/').replace(/\/+/g, '/').replace(/\/$/, '') || '/';
    return platform ? `${platform}:${safePath}`.slice(0, 280) : '';
  } catch (_) {}
  return '';
}

const YOUTUBE_WATCH_HISTORY_KEY_PREFIX = 'vcpYouTubeWatchHistory:';
const youtubeWatchHistoryQueues = new Map();
// Briefly suppress history events after our own Previous navigation. The history
// pointer is moved before tabs.update(); this guard prevents the same browser
// navigation from being interpreted as a fresh visit by content/webNavigation.
const youtubeWatchHistoryIgnoreUntil = new Map();
function suppressNextYouTubeHistoryRecord(tabId, durationMs = 2500) {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  const duration = Math.max(500, Math.min(4000, Number(durationMs) || 2500));
  youtubeWatchHistoryIgnoreUntil.set(tabId, Date.now() + duration);
}
function shouldIgnoreYouTubeHistoryRecord(tabId) {
  const until = youtubeWatchHistoryIgnoreUntil.get(tabId) || 0;
  if (!until) return false;
  if (Date.now() >= until) {
    youtubeWatchHistoryIgnoreUntil.delete(tabId);
    return false;
  }
  return true;
}
function clearYouTubeHistorySuppression(tabId) {
  youtubeWatchHistoryIgnoreUntil.delete(tabId);
}
function youtubeWatchHistoryStorageKey(tabId) {
  return `${YOUTUBE_WATCH_HISTORY_KEY_PREFIX}${tabId}`;
}

// Serialize history reads/writes/navigation per tab, independently from audio capture.
// YouTube navigation must continue to be recorded even when capture state is being reconciled.
function withYouTubeWatchHistoryLock(tabId, operation) {
  const previous = youtubeWatchHistoryQueues.get(tabId) || Promise.resolve();
  const result = previous.catch(() => undefined).then(operation);
  const settled = result.then(() => undefined, () => undefined);
  youtubeWatchHistoryQueues.set(tabId, settled);
  return result.finally(() => {
    if (youtubeWatchHistoryQueues.get(tabId) === settled) youtubeWatchHistoryQueues.delete(tabId);
  });
}

async function recordYouTubeWatchHistoryUnlocked(tabId, trackId, title, pageUrl) {
  if (!Number.isInteger(tabId) || !globalThis.VCPYouTubeWatchHistory) return { success: false, reason: 'invalid-tab-or-helper' };
  const entry = VCPYouTubeWatchHistory.createEntry(pageUrl, title, trackId);
  if (!entry) return { success: false, reason: 'not-a-youtube-video' };
  const key = youtubeWatchHistoryStorageKey(tabId);
  const stored = await chrome.storage.session.get(key).catch(() => ({}));
  if (shouldIgnoreYouTubeHistoryRecord(tabId)) {
    return { success: true, skipped: true, history: VCPYouTubeWatchHistory.normalizeHistory(stored[key]) };
  }
  const history = VCPYouTubeWatchHistory.recordVisit(stored[key], entry);
  await chrome.storage.session.set({ [key]: history });
  return { success: true, history };
}

async function recordYouTubeWatchHistory(tabId, trackId, title, pageUrl) {
  if (!Number.isInteger(tabId) || !globalThis.VCPYouTubeWatchHistory) return { success: false, reason: 'invalid-tab-or-helper' };
  return withYouTubeWatchHistoryLock(tabId, () => recordYouTubeWatchHistoryUnlocked(tabId, trackId, title, pageUrl));
}

// Record a YouTube visit from the isolated content script. This channel is
// intentionally independent from MEDIA_TRACK_CHANGED, audio capture queues,
// titles/artwork and genre analysis so a failure in those features cannot lose history.
async function recordYouTubeVideoSeenFromContent(message, sender) {
  if (!sender || sender.id !== chrome.runtime.id || !Number.isInteger(sender.tab && sender.tab.id) ||
      (sender.frameId !== undefined && sender.frameId !== 0) || !message || typeof message.url !== 'string') {
    return { success: false, reason: 'untrusted-or-invalid-sender' };
  }
  let senderUrl;
  let visitUrl;
  try {
    senderUrl = new URL(String(sender.url || ''));
    visitUrl = new URL(message.url);
  } catch (_) {
    return { success: false, reason: 'invalid-url' };
  }
  const allowedHosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com'];
  if (senderUrl.protocol !== 'https:' || visitUrl.protocol !== 'https:' ||
      !allowedHosts.includes(senderUrl.hostname.toLowerCase()) ||
      !allowedHosts.includes(visitUrl.hostname.toLowerCase())) {
    return { success: false, reason: 'not-regular-youtube' };
  }
  const safeTitle = typeof message.title === 'string'
    ? message.title.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240)
    : '';
  const entry = VCPYouTubeWatchHistory.createEntry(visitUrl.href, safeTitle);
  if (!entry) return { success: false, reason: 'not-a-youtube-video' };
  const result = await recordYouTubeWatchHistory(sender.tab.id, `youtube:${entry.videoId}`, safeTitle, entry.url);
  return result && result.success
    ? { success: true, videoId: entry.videoId, count: result.history.entries.length }
    : { success: false, reason: result && result.reason || 'history-write-failed' };
}

// Browser-level navigation is authoritative for YouTube SPA transitions. This
// must NOT depend on audio capture: navigation is a property of the tab and can
// happen while capture state is starting, stopping, or being reconciled.
async function recordYouTubeWatchHistoryFromNavigation(details) {
  if (!details || details.frameId !== 0 || !Number.isInteger(details.tabId) || typeof details.url !== 'string') {
    return { success: false, reason: 'invalid-navigation-event' };
  }
  let parsed;
  try { parsed = new URL(details.url); } catch (_) { return { success: false, reason: 'invalid-url' }; }
  if (parsed.protocol !== 'https:' || !['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(parsed.hostname.toLowerCase())) {
    return { success: false, reason: 'not-regular-youtube' };
  }
  const trackId = getTrackIdFromUrl(details.url);
  if (!trackId || !trackId.startsWith('youtube:')) return { success: false, reason: 'not-a-youtube-video' };

  // Use the URL supplied by webNavigation, not tabs.get().url: that value can be stale during SPA transitions.
  // Do not wait for metadata, audio capture reconciliation or any other asynchronous subsystem.
  return recordYouTubeWatchHistory(details.tabId, trackId, '', details.url);
}

// Seed only the tab explicitly selected by the extension popup. The popup action
// already grants temporary activeTab access, so no broad tabs/host permission is needed.
async function seedYouTubeWatchHistoryForTab(tabId) {
  if (!Number.isInteger(tabId)) return { success: false, reason: 'invalid-tab' };
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || !Number.isInteger(tab.id) || typeof tab.url !== 'string') return { success: false, reason: 'tab-unavailable' };
  const trackId = getTrackIdFromUrl(tab.url);
  if (!trackId || !trackId.startsWith('youtube:')) return { success: false, reason: 'not-regular-youtube-video' };
  return recordYouTubeWatchHistory(tab.id, trackId, typeof tab.title === 'string' ? tab.title : '', tab.url);
}

function handleYouTubeBrowserNavigation(details) {
  recordYouTubeWatchHistoryFromNavigation(details).catch((error) => {
    console.debug('Could not record YouTube browser navigation in watch history:', errorMessage(error));
  });
}

if (chrome.webNavigation && chrome.webNavigation.onCommitted && chrome.webNavigation.onHistoryStateUpdated) {
  const youtubeNavigationFilter = { url: [{ schemes: ['https'], hostSuffix: 'youtube.com' }] };
  chrome.webNavigation.onCommitted.addListener(handleYouTubeBrowserNavigation, youtubeNavigationFilter);
  chrome.webNavigation.onHistoryStateUpdated.addListener(handleYouTubeBrowserNavigation, youtubeNavigationFilter);
}

// tabs.onUpdated is a second browser-level path for full navigations and Edge
// builds that do not surface every YouTube History API transition consistently.
// recordVisit() de-duplicates the same video when webNavigation/content.js also sees it.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = typeof changeInfo.url === 'string'
    ? changeInfo.url
    : (changeInfo.status === 'complete' && tab && typeof tab.url === 'string' ? tab.url : '');
  if (!url) return;
  const trackId = getTrackIdFromUrl(url);
  if (!trackId.startsWith('youtube:')) return;
  recordYouTubeWatchHistory(tabId, trackId, tab && typeof tab.title === 'string' ? tab.title : '', url)
    .catch((error) => console.debug('Could not record YouTube tab URL update:', errorMessage(error)));
});

// Read the browser's same-origin navigation entries as a recovery path when the
// extension history channel missed a YouTube SPA transition. YouTube video-to-video
// transitions stay on the same origin, so Navigation API entries can recover them
// without using the unsafe cross-site-capable history.back() fallback.
async function readYouTubeNavigationHistory(tabId, expectedCurrentVideoId) {
  if (!Number.isInteger(tabId) || !expectedCurrentVideoId) return [];
  try {
    const injected = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [expectedCurrentVideoId],
      func: (expectedVideoId) => {
        const parseVideo = (rawValue) => {
          try {
            const url = new URL(String(rawValue || ''));
            const host = url.hostname.toLowerCase();
            if (url.protocol !== 'https:' || !['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host) ||
                url.username || url.password || url.port) return null;
            let videoId = '';
            let route = 'watch';
            if (url.pathname === '/watch') videoId = url.searchParams.get('v') || '';
            else {
              const match = url.pathname.match(/^\/(shorts|live|embed)\/([A-Za-z0-9_-]{6,20})\/?$/i);
              if (!match) return null;
              route = match[1].toLowerCase();
              videoId = match[2];
            }
            if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return null;
            return {
              videoId,
              url: route === 'shorts'
                ? `https://www.youtube.com/shorts/${videoId}`
                : `https://www.youtube.com/watch?v=${videoId}`
            };
          } catch (_) { return null; }
        };

        const current = parseVideo(location.href);
        if (!current || current.videoId !== expectedVideoId) return { entries: [], currentVideoId: '' };
        const navigation = window.navigation;
        if (!navigation || typeof navigation.entries !== 'function' || !navigation.currentEntry) {
          return { entries: [], currentVideoId: current.videoId };
        }
        const browserEntries = navigation.entries();
        let currentIndex = Number(navigation.currentEntry.index);
        if (!Number.isInteger(currentIndex) || currentIndex < 0 || currentIndex >= browserEntries.length) {
          currentIndex = browserEntries.findIndex((entry) => entry && entry.key === navigation.currentEntry.key);
        }
        if (currentIndex < 0) return { entries: [], currentVideoId: current.videoId };

        const visits = [];
        for (let index = 0; index <= currentIndex; index += 1) {
          const parsed = parseVideo(browserEntries[index] && browserEntries[index].url);
          if (!parsed) continue;
          const last = visits[visits.length - 1];
          if (last && last.videoId === parsed.videoId) continue;
          visits.push(parsed);
        }
        if (!visits.length || visits[visits.length - 1].videoId !== current.videoId) visits.push(current);
        return { entries: visits.slice(-50), currentVideoId: current.videoId };
      }
    });
    const result = injected && injected[0] && injected[0].result;
    if (!result || result.currentVideoId !== expectedCurrentVideoId || !Array.isArray(result.entries)) return [];
    const entries = [];
    for (const item of result.entries) {
      const parsed = item && VCPYouTubeWatchHistory.createEntry(item.url, item.title || '', `youtube:${item.videoId || ''}`);
      if (!parsed) continue;
      const last = entries[entries.length - 1];
      if (last && last.videoId === parsed.videoId) continue;
      entries.push(parsed);
    }
    if (!entries.length || entries[entries.length - 1].videoId !== expectedCurrentVideoId) return [];
    return entries.slice(-50);
  } catch (error) {
    console.debug('Could not recover YouTube SPA history from the page Navigation API:', errorMessage(error));
    return [];
  }
}

async function navigateToPreviousWatchedYouTubeVideo(tab) {
  if (!tab || !Number.isInteger(tab.id)) {
    return { success: false, errorCode: 'mediaErrorPreviousVideoUnavailable', error: 'No current YouTube tab is available.' };
  }
  const currentTrackId = getTrackIdFromUrl(tab.url);
  const currentEntry = VCPYouTubeWatchHistory.createEntry(tab.url, '', currentTrackId);
  if (!currentEntry) {
    return { success: false, errorCode: 'mediaErrorPreviousVideoUnavailable', error: 'Open a YouTube video before using Previous video history.' };
  }
  const key = youtubeWatchHistoryStorageKey(tab.id);
  // Capture the page's own same-origin navigation list before taking the storage
  // lock. This is a recovery source only; normal extension history remains primary.
  const browserHistory = await readYouTubeNavigationHistory(tab.id, currentEntry.videoId);
  const step = await withYouTubeWatchHistoryLock(tab.id, async () => {
    const stored = await chrome.storage.session.get(key).catch(() => ({}));
    const oldHistory = VCPYouTubeWatchHistory.normalizeHistory(stored[key]);
    // First use the extension-managed per-tab stack, re-anchoring to the actual
    // video. If its event channel missed SPA transitions, rebuild from the page's
    // same-origin Navigation API entries instead of failing with a false empty-stack
    // message. Navigation API never exposes cross-origin entries.
    let result = VCPYouTubeWatchHistory.stepPrevious(oldHistory, currentEntry);
    let rollbackHistory = VCPYouTubeWatchHistory.recordVisit(oldHistory, currentEntry);
    if (!result.success && browserHistory.length > 1) {
      let recovered = VCPYouTubeWatchHistory.normalizeHistory(null);
      for (const entry of browserHistory) recovered = VCPYouTubeWatchHistory.recordVisit(recovered, entry);
      const recoveredResult = VCPYouTubeWatchHistory.stepPrevious(recovered, currentEntry);
      if (recoveredResult.success) {
        result = recoveredResult;
        rollbackHistory = recovered;
      }
    }
    await chrome.storage.session.set({ [key]: result.history });
    return { result, rollbackHistory };
  });
  if (!step.result.success || !step.result.entry || !step.result.entry.url) {
    return { success: false, errorCode: 'mediaErrorPreviousVideoUnavailable', error: 'Предыдущий ролик не найден в истории этой вкладки. Откройте ещё одно видео в этой же вкладке и повторите.' };
  }
  // The URL comes from the strict helper and is rebuilt from a validated YouTube video ID.
  // Set suppression before tabs.update because navigation events may arrive immediately.
  suppressNextYouTubeHistoryRecord(tab.id, 2500);
  try {
    await chrome.tabs.update(tab.id, { url: step.result.entry.url });
    return { success: true, navigation: 'previous-video', videoId: step.result.entry.videoId, title: step.result.entry.title || '' };
  } catch (error) {
    clearYouTubeHistorySuppression(tab.id);
    await withYouTubeWatchHistoryLock(tab.id, async () => {
      const latest = await chrome.storage.session.get(key).catch(() => ({}));
      const current = VCPYouTubeWatchHistory.normalizeHistory(latest[key]);
      // Roll back only if no newer navigation has changed the history pointer.
      if (current.index === step.result.history.index && current.entries[current.index]?.videoId === step.result.entry.videoId) {
        await chrome.storage.session.set({ [key]: step.rollbackHistory });
      }
    }).catch(() => {});
    return { success: false, errorCode: 'mediaErrorPreviousVideoNavigation', error: errorMessage(error) };
  }
}

function normalizePageArtworkUrl(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) return '';
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    return parsed.href;
  } catch (_) {
    return '';
  }
}

// EN: Resolve track metadata without allowing a stale DOM snapshot to override the current URL's canonical ID.
// RU: Выбирает название, обложку и жанровые теги только от актуального трека; устаревший DOM-снимок не подменяет канонический ID.
// UK: Обирає назву, обкладинку й жанрові теги лише від поточного треку; застарілий DOM-знімок не підміняє канонічний ID.
function resolveCaptureSourceMetadata(tab, pageTrack) {
  const urlTrackId = getTrackIdFromUrl(tab && tab.url);
  const pageTrackId = pageTrack && typeof pageTrack.trackId === 'string' && pageTrack.trackId.length <= 280
    ? pageTrack.trackId : '';
  const pageTrackMatchesUrl = !urlTrackId || !pageTrackId || pageTrackId === urlTrackId;
  const pageTitle = pageTrackMatchesUrl && pageTrack && typeof pageTrack.title === 'string'
    ? pageTrack.title.trim().slice(0, 500) : '';
  const pageGenreHints = pageTrackMatchesUrl && pageTrack && Array.isArray(pageTrack.genreHints)
    ? pageTrack.genreHints.filter((hint) => typeof hint === 'string').slice(0, 24).map((hint) => hint.trim().slice(0, 100)).filter(Boolean)
    : [];
  const sourceArtworkUrl = pageTrackMatchesUrl && pageTrack ? normalizePageArtworkUrl(pageTrack.artworkUrl) : '';
  const tabTitle = tab && typeof tab.title === 'string' ? tab.title.trim().slice(0, 500) : '';
  return {
    sourceTitle: pageTitle || tabTitle,
    sourceTrackId: urlTrackId || pageTrackId,
    sourceGenreHints: pageGenreHints,
    sourceArtworkUrl
  };
}

// EN: Restrict capture to known HTTPS player hosts and real media routes; reject lookalike hosts, credentials, and custom ports.
// RU: Разрешаем захват только на известных HTTPS-хостах плееров и реальных маршрутах медиа; отклоняем похожие домены, учётные данные и нестандартные порты.
// UK: Дозволяємо захоплення лише на відомих HTTPS-хостах плеєрів і справжніх медіамаршрутах; відхиляємо схожі домени, облікові дані та нестандартні порти.
function isSupportedCaptureUrl(url) {
  return Boolean(globalThis.VCPSitePolicy && VCPSitePolicy.isSupportedCaptureUrl(url));
}

// EN: Return the supported media platform only after full capture URL validation.
// RU: Возвращает платформу только после полной проверки URL для захвата.
// UK: Повертає платформу лише після повної перевірки URL для захоплення.
function getSupportedCapturePlatform(url) {
  return isSupportedCaptureUrl(url) && globalThis.VCPSitePolicy
    ? VCPSitePolicy.getPlatform(url) : '';
}

// EN: Resolve a popup-selected player tab without depending on which Chrome window currently has focus.
// RU: Получает выбранную popup вкладку плеера независимо от того, какое окно Chrome сейчас в фокусе.
// UK: Отримує вибрану popup вкладку плеєра незалежно від того, яке вікно Chrome зараз у фокусі.
async function getActiveSupportedPlayerTab(tabId) {
  if (!Number.isInteger(tabId)) return null;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  // `active` means active inside its own browser window. The source tab remains active
  // there while the extension's separate wide window is focused.
  return tab && tab.active === true && isSupportedCaptureUrl(tab.url) ? tab : null;
}

// EN: Runs an explicit media transport command in the popup-selected supported player tab.
// RU: Выполняет команду управления в выбранной поддерживаемой вкладке плеера.
// UK: Виконує команду керування у вибраній вкладці підтримуваного плеєра.
async function handleMediaControl(action, tabId, seekTargetTime = null) {
  // Do not let a command race startup cleanup and read a tab ID left by a prior browser session.
  await legacySpotifyShuffleCleanupPromise;
  // EN: Media transport requires a confirmed capture in this exact tab.
  // RU: Управление плеером требует подтверждённого захвата именно этой вкладки.
  // UK: Керування плеєром потребує підтвердженого захоплення саме цієї вкладки.
  // Reconcile with offscreen so stale worker state cannot authorize a command.
  await reconcileCapturedTabState();
  if (!Number.isInteger(tabId) || currentCapturedTabId !== tabId) {
    return {
      success: false,
      errorCode: 'mediaErrorCaptureRequired',
      error: 'Media controls are available only while Volume Controller Pro is capturing this tab. Enable capture for this tab first.'
    };
  }
  if (!['toggle', 'previous', 'next', 'status', 'shuffle', 'repeat', 'seekBackward', 'seekForward', 'seekTo'].includes(action)) {
    return { success: false, errorCode: 'mediaErrorUnsupported', error: 'Unsupported media command.' };
  }
  const tab = await getActiveSupportedPlayerTab(tabId);
  if (!tab) {
    return { success: false, errorCode: 'mediaErrorOpenPlayer', error: 'Open or return to a supported media player tab first.' };
  }
  const sourcePlatform = getSupportedCapturePlatform(tab.url);
  const isRegularYouTubeVideo = sourcePlatform === 'youtube' && !/^music\.youtube\.com$/i.test(new URL(tab.url).hostname);
  if (action === 'previous' && isRegularYouTubeVideo) {
    return navigateToPreviousWatchedYouTubeVideo(tab);
  }
  const supportsExtensionPlaylistTransport = ['youtube', 'spotify', 'soundcloud'].includes(sourcePlatform);
  const supportsTikTokVideoNavigation = sourcePlatform === 'tiktok' && ['previous', 'next'].includes(action);
  const supportsTikTokVideoModes = sourcePlatform === 'tiktok' && ['shuffle', 'repeat'].includes(action);
  const supportsTwitchVideoTransport = sourcePlatform === 'twitch' && ['previous', 'next', 'shuffle', 'repeat'].includes(action);
  const supportsKickVideoTransport = sourcePlatform === 'kick' && ['previous', 'next', 'shuffle', 'repeat'].includes(action);
  if (!supportsExtensionPlaylistTransport && !supportsTikTokVideoNavigation && !supportsTikTokVideoModes && !supportsTwitchVideoTransport && !supportsKickVideoTransport && !['toggle', 'status', 'seekBackward', 'seekForward', 'seekTo'].includes(action)) {
    return { success: false, errorCode: 'mediaErrorTransportNotSupported', error: 'This service supports tab audio processing and Play/Pause here. Use the native player for Previous, Next, Shuffle, and Repeat.' };
  }
  const supportsDirectSeeking = ['youtube', 'spotify', 'soundcloud', 'tiktok', 'twitch', 'kick'].includes(sourcePlatform);
  if (['seekBackward', 'seekForward', 'seekTo'].includes(action) && !supportsDirectSeeking) {
    return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'Seeking is not supported for this media player.' };
  }
  const safeSeekTargetTime = seekTargetTime !== null && seekTargetTime !== undefined && Number.isFinite(Number(seekTargetTime)) ? Number(seekTargetTime) : null;
  if (action === 'seekTo' && safeSeekTargetTime === null) {
    return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The requested playback position is invalid.' };
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    // YouTube and SoundCloud need page-world access to their own player state.
    // SoundCloud exposes track hydration/player state in the page world and uses
    // a MediaSource-backed HTMLAudioElement; other adapters remain isolated.
    world: ['youtube', 'soundcloud'].includes(getSupportedCapturePlatform(tab.url)) ? 'MAIN' : 'ISOLATED',
    args: [action, tab.id, safeSeekTargetTime],
    func: async (command, currentTabId, requestedSeekTime) => {
      const host = String(location.hostname || '').toLowerCase();
      const isSpotify = host === 'open.spotify.com';
      const isYouTubeMusic = host === 'music.youtube.com';
      const isYouTubeShorts = (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com') && /^\/shorts\/[^/?#]+/i.test(String(location.pathname || ''));
      const isTikTok = host === 'tiktok.com' || host === 'www.tiktok.com' || host === 'm.tiktok.com';
      const isTwitch = host === 'twitch.tv' || host === 'www.twitch.tv' || host === 'm.twitch.tv';
      const isKick = host === 'kick.com' || host === 'www.kick.com';
      // TikTok/Kick shuffle state belongs to the extension session, not the site's
      // page-readable sessionStorage. Keep YouTube/SoundCloud's MAIN-world storage
      // path unchanged because their adapters intentionally operate in page context.
      const privateShuffleStorageKeys = [
        'vcpTikTokShufflePool', 'vcpMediaShuffleEnabled', 'vcpTikTokShuffleRecent',
        'vcpKickShuffleEnabled', 'vcpKickRepeatEnabled', 'vcpKickShuffleRecent'
      ];
      const privateShuffleState = Object.create(null);
      const usesPrivateShuffleStorage = isTikTok || isKick;
      const privateShuffleStorageAvailable = usesPrivateShuffleStorage &&
        typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session;
      const privateShuffleKey = (key) => `vcpMediaShuffleState:${Number.isInteger(currentTabId) ? currentTabId : 'active'}:${key}`;
      let privateShuffleStorageReady = Promise.resolve();
      if (privateShuffleStorageAvailable) {
        privateShuffleStorageReady = (async () => {
          const storageKeys = privateShuffleStorageKeys.map(privateShuffleKey);
          const stored = await chrome.storage.session.get(storageKeys);
          const migrate = {};
          for (const key of privateShuffleStorageKeys) {
            const storageKey = privateShuffleKey(key);
            if (Object.prototype.hasOwnProperty.call(stored, storageKey)) {
              privateShuffleState[key] = String(stored[storageKey]);
            } else {
              let legacy = null;
              try { legacy = sessionStorage.getItem(key); } catch (_) {}
              if (legacy !== null) {
                privateShuffleState[key] = legacy;
                migrate[storageKey] = legacy;
              }
            }
            try { sessionStorage.removeItem(key); } catch (_) {}
          }
          if (Object.keys(migrate).length) await chrome.storage.session.set(migrate);
        })().catch(() => {});
      }
      const readShuffleStorage = (key) => {
        if (privateShuffleStorageAvailable) return Object.prototype.hasOwnProperty.call(privateShuffleState, key) ? privateShuffleState[key] : null;
        try { return sessionStorage.getItem(key); } catch (_) { return null; }
      };
      const writeShuffleStorage = (key, value) => {
        const text = String(value);
        if (privateShuffleStorageAvailable) {
          privateShuffleState[key] = text;
          chrome.storage.session.set({ [privateShuffleKey(key)]: text }).catch(() => {});
          return;
        }
        try { sessionStorage.setItem(key, text); } catch (_) {}
      };
      const removeShuffleStorage = (key) => {
        if (privateShuffleStorageAvailable) {
          delete privateShuffleState[key];
          chrome.storage.session.remove(privateShuffleKey(key)).catch(() => {});
          return;
        }
        try { sessionStorage.removeItem(key); } catch (_) {}
      };
      await privateShuffleStorageReady;
      const spotifyShuffleStorageKey = `vcpSpotifyShuffleMode:${Number.isInteger(currentTabId) ? currentTabId : 'active'}`;
      let extensionStoredSpotifyShuffleMode = null;
      if (isSpotify && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        try {
          const stored = await chrome.storage.local.get(spotifyShuffleStorageKey);
          const value = stored && stored[spotifyShuffleStorageKey];
          if (['off', 'shuffle', 'smart'].includes(value)) extensionStoredSpotifyShuffleMode = value;
        } catch (_) {}
      }
      const mediaElements = Array.from(document.querySelectorAll('video, audio'))
        .filter((node) => node && typeof node.paused === 'boolean');
      const resolveMediaSeekTarget = (currentTime, deltaSeconds, minimumTime, maximumTime, absoluteTargetTime = null) => {
        const hasAbsoluteTarget = absoluteTargetTime !== null && absoluteTargetTime !== undefined &&
          Number.isFinite(Number(absoluteTargetTime));
        const requested = hasAbsoluteTarget ? Number(absoluteTargetTime) : Number(currentTime) + Number(deltaSeconds);
        const min = Number(minimumTime);
        const max = Number(maximumTime);
        if (!Number.isFinite(requested) || !Number.isFinite(min) || !Number.isFinite(max) || max < min) return NaN;
        return Math.max(min, Math.min(max, requested));
      };
      const isVisibleMediaNode = (node) => {
        if (!node || node.isConnected === false) return false;
        try {
          const style = getComputedStyle(node);
          if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) <= 0.01) return false;
          const rect = node.getBoundingClientRect?.();
          if (rect && (rect.width <= 1 || rect.height <= 1)) return false;
        } catch (_) {}
        return true;
      };
      // SoundCloud normally uses light-DOM controls, but its SPA can mount
      // player internals beneath open shadow roots. Keep the fast light-DOM
      // lookup first and scan deep scopes only as a fallback.
      const getSoundCloudDeepScopes = () => {
        const cached = globalThis.__vcpSoundCloudScopesCache;
        if (cached && Date.now() - cached.createdAt < 1400 &&
            Array.isArray(cached.scopes) && cached.scopes.every((scope) => scope === document || scope?.host?.isConnected !== false)) {
          return cached.scopes;
        }
        const scopes = [document];
        const seen = new Set(scopes);
        const scan = (scope, depth = 0) => {
          if (!scope || depth > 4 || !scope.querySelectorAll) return;
          let elements = [];
          try { elements = Array.from(scope.querySelectorAll('*')); } catch (_) { return; }
          for (const element of elements) {
            try {
              const shadow = element.shadowRoot;
              if (shadow && !seen.has(shadow) && scopes.length < 80) {
                seen.add(shadow);
                scopes.push(shadow);
                scan(shadow, depth + 1);
              }
              // Only same-origin frames can be inspected. Cross-origin embeds
              // are intentionally skipped and continue to use their own API.
              if (element.tagName === 'IFRAME' && scopes.length < 80) {
                const frameDocument = element.contentDocument;
                if (frameDocument && !seen.has(frameDocument)) {
                  seen.add(frameDocument);
                  scopes.push(frameDocument);
                  scan(frameDocument, depth + 1);
                }
              }
            } catch (_) {}
          }
        };
        scan(document);
        globalThis.__vcpSoundCloudScopesCache = { scopes, createdAt: Date.now() };
        return scopes;
      };
      const querySoundCloudNodes = (selector, root = null) => {
        const results = [];
        const seen = new Set();
        const addFrom = (scope) => {
          try {
            if (!scope?.querySelectorAll) return;
            for (const node of scope.querySelectorAll(selector)) {
              if (node && !seen.has(node)) { seen.add(node); results.push(node); }
            }
          } catch (_) {}
        };
        if (root && root !== document) addFrom(root);
        addFrom(document);
        // Audio nodes can be duplicated: the light DOM may contain a stale
        // preload while the active player audio lives in an open shadow root.
        // Merge deep audio candidates so active-state ranking can choose correctly.
        if (!results.length || selector === 'audio') {
          for (const scope of getSoundCloudDeepScopes()) addFrom(scope);
        }
        return results;
      };
      const isVisibleSoundCloudControl = (node) => {
        if (!node || node.isConnected === false) return false;
        try {
          const style = getComputedStyle(node);
          const rect = node.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' &&
            Number(style.opacity || 1) > 0.01 && style.pointerEvents !== 'none' &&
            rect.width > 1 && rect.height > 0;
        } catch (_) { return true; }
      };
      const findSoundCloudPlayerRoot = () => {
        const selectors = ['.playControls__inner', '.playControls', '[data-testid="playback-controls"]',
          '.playControls__timeline', '.playbackTimeline', '.playbackSoundBadge'];
        for (const selector of selectors) {
          const visible = querySoundCloudNodes(selector).find(isVisibleSoundCloudControl);
          if (visible) return visible;
        }
        for (const selector of selectors) {
          const any = querySoundCloudNodes(selector)[0];
          if (any) return any;
        }
        return document;
      };
      const findSoundCloudActiveAudio = () => {
        const nodes = querySoundCloudNodes('audio').filter((node) =>
          node && node.isConnected !== false && typeof node.currentTime === 'number' && typeof node.paused === 'boolean' &&
          !(node.error && Number(node.error.code) > 0) && Number(node.networkState) !== 3);
        if (!nodes.length) return null;
        const root = findSoundCloudPlayerRoot();
        const ranked = nodes.map((node) => {
          let inPlayer = false;
          try { inPlayer = Boolean(root && root !== document && (root.contains?.(node) || root.getRootNode?.() === node.getRootNode?.())); } catch (_) {}
          const active = !node.paused && !node.ended;
          const hasSource = Boolean(node.currentSrc || node.src || node.querySelector?.('source[src]'));
          const readyState = Number(node.readyState) || 0;
          const ready = readyState >= 3 ? 260 : readyState >= 2 ? 180 : readyState >= 1 ? 70 : 0;
          const duration = Number(node.duration);
          const hasFiniteDuration = Number.isFinite(duration) && duration > 0;
          const hasPlayhead = Number.isFinite(Number(node.currentTime)) && Number(node.currentTime) >= 0;
          // The actual playing element must outrank stale/preloaded elements.
          const score = (active ? 1200 : 0) + ready + (hasSource ? 100 : 0) +
            (hasFiniteDuration ? 60 : 0) + (hasPlayhead ? 30 : 0) + (inPlayer ? 10 : 0);
          return { node, score };
        }).sort((a, b) => b.score - a.score);
        return ranked[0]?.node || null;
      };
      const findSoundCloudTimelineControl = (root = findSoundCloudPlayerRoot()) => {
        const selectors = [
          '.playbackTimeline__progressWrapper',
          '.playControls__timeline .playbackTimeline__progressWrapper',
          '.playbackTimeline input[type="range"]',
          '.playbackTimeline [role="slider"]',
          '.playControls__timeline input[type="range"]',
          '.playControls__timeline [role="slider"]',
          '[data-testid*="playback-progress" i]',
          '[data-testid*="progress" i][role="slider"]',
          '[data-testid*="progress-bar" i]',
          '[class*="playbackTimeline" i][role="slider"]',
          '[role="slider"][aria-label*="progress" i]',
          '[role="slider"][aria-label*="seek" i]',
          '.playbackTimeline__progressBackground'
        ];
        const isUsableRail = (node) => {
          if (!node || node.isConnected === false) return false;
          try {
            const style = getComputedStyle(node);
            const rect = node.getBoundingClientRect();
            return style.display !== 'none' && style.visibility !== 'hidden' &&
              style.pointerEvents !== 'none' && rect.width > 24 && rect.height > 0;
          } catch (_) { return true; }
        };
        const promoteToRail = (node) => {
          if (!node) return null;
          // SoundCloud's progress fill is only the played portion. Its parent
          // progress wrapper is the full-width seek target.
          try {
            const wrapper = node.closest?.('.playbackTimeline__progressWrapper, .playbackTimeline, .playControls__timeline');
            if (wrapper && isUsableRail(wrapper)) return wrapper;
          } catch (_) {}
          return node;
        };
        const seen = new Set();
        for (const selector of selectors) {
          const candidates = querySoundCloudNodes(selector, root);
          for (const candidate of candidates) {
            const rail = promoteToRail(candidate);
            if (rail && !seen.has(rail) && isUsableRail(rail)) {
              seen.add(rail);
              return rail;
            }
          }
        }
        // Class-name fallback: find the time rail, but avoid selecting the
        // changing progress-fill itself whenever its full-width wrapper exists.
        try {
          const scopes = root && root !== document ? [root, document] : [document];
          for (const scope of scopes) {
            const candidates = Array.from(scope.querySelectorAll('[class*="progress" i], [class*="timeline" i], input[type="range"], [role="slider"]'));
            for (const candidate of candidates) {
              const cue = `${candidate.className || ''} ${candidate.getAttribute?.('aria-label') || ''} ${candidate.getAttribute?.('data-testid') || ''}`.toLowerCase();
              if (!/(progress|timeline|playback|seek)/.test(cue) || /(timepassed|duration|time-remaining)/.test(cue)) continue;
              const rail = promoteToRail(candidate);
              if (isUsableRail(rail)) return rail;
            }
          }
        } catch (_) {}
        return null;
      };
      const readSoundCloudHydratedDuration = (root = findSoundCloudPlayerRoot()) => {
        const findTrackLink = () => {
          const selectors = [
            '.playbackSoundBadge__titleLink[href]',
            '.playbackSoundBadge__title a[href]',
            '.playControls__soundBadge a[href]',
            '[data-testid*="now-playing" i] a[href]',
            'a[data-testid*="track-title" i][href]'
          ];
          for (const selector of selectors) {
            try {
              const node = (root && root !== document ? root.querySelector(selector) : null) || document.querySelector(selector);
              if (node && node.href) return node.href;
            } catch (_) {}
          }
          return location.href;
        };
        let trackHref = findTrackLink();
        let trackPath = '';
        try { trackPath = new URL(trackHref, location.href).pathname.replace(/\/+$/, '').toLowerCase(); } catch (_) {}
        if (!trackPath) trackPath = String(location.pathname || '').replace(/\/+$/, '').toLowerCase();
        const cache = globalThis.__vcpSoundCloudDurationCache;
        if (cache && cache.trackPath === trackPath && Date.now() - cache.createdAt < 30000) return cache.duration;
        let entries = Array.isArray(window.__sc_hydration) ? window.__sc_hydration : null;
        if (!entries) {
          try {
            const scripts = Array.from(document.scripts || []);
            for (const script of scripts) {
              const text = String(script.textContent || '');
              if (!text.includes('__sc_hydration')) continue;
              const match = text.match(/(?:window\.)?__sc_hydration\s*=\s*(\[[\s\S]*?\])\s*;/);
              if (!match) continue;
              try { entries = JSON.parse(match[1]); } catch (_) { entries = null; }
              if (entries) break;
            }
          } catch (_) {}
        }
        let selected = null;
        if (Array.isArray(entries)) {
          const sounds = [];
          const collect = (value) => {
            if (!value || typeof value !== 'object') return;
            if (value.hydratable === 'sound' && value.data && typeof value.data === 'object') sounds.push(value.data);
            if (Array.isArray(value)) value.forEach(collect);
          };
          collect(entries);
          selected = sounds.find((sound) => {
            try { return new URL(sound.permalink_url || '', location.href).pathname.replace(/\/+$/, '').toLowerCase() === trackPath; }
            catch (_) { return false; }
          }) || (sounds.length === 1 && (trackPath === String(location.pathname || '').replace(/\/+$/, '').toLowerCase()) ? sounds[0] : null);
        }
        const rawDuration = Number(selected?.full_duration || selected?.duration || selected?.media?.transcodings?.[0]?.duration);
        const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration / 1000 : NaN;
        globalThis.__vcpSoundCloudDurationCache = { trackPath, duration, createdAt: Date.now() };
        return duration;
      };
      const findYouTubeMusicMedia = () => {
        if (!isYouTubeMusic) return null;
        const playerRoots = [...new Set([
          document.querySelector('ytmusic-app-layout'),
          document.querySelector('ytmusic-player'),
          document.querySelector('ytmusic-player-page'),
          document.querySelector('ytmusic-player-bar'),
          document.querySelector('ytmusic-miniplayer'),
          document.querySelector('ytmusic-mini-player'),
          document.querySelector('ytmusic-wiz-player-controls')
        ].filter(Boolean))];
        const candidates = [];
        const candidateSet = new Set();
        const addMedia = (scope) => {
          try {
            if (scope && /^(audio|video)$/i.test(String(scope.tagName || '')) && !candidateSet.has(scope)) {
              candidateSet.add(scope);
              candidates.push(scope);
            }
            for (const node of Array.from(scope?.querySelectorAll?.('video, audio') || [])) {
              if (node && !candidateSet.has(node)) { candidateSet.add(node); candidates.push(node); }
            }
          } catch (_) {}
        };
        // First add ordinary light-DOM media, then inspect only the known
        // YouTube Music player roots and their open shadow roots. The Wiz
        // miniplayer can mount its media element below a shadow boundary.
        addMedia(document);
        const scopes = [...playerRoots];
        const visited = new Set();
        while (scopes.length && visited.size < 32) {
          const scope = scopes.shift();
          if (!scope || visited.has(scope)) continue;
          visited.add(scope);
          addMedia(scope);
          try {
            const descendants = scope.querySelectorAll?.('*') || [];
            for (let index = 0; index < descendants.length && scopes.length < 32; index += 1) {
              const shadow = descendants[index]?.shadowRoot;
              if (shadow && !visited.has(shadow)) scopes.push(shadow);
            }
          } catch (_) {}
          try { if (scope.shadowRoot && !visited.has(scope.shadowRoot)) scopes.push(scope.shadowRoot); } catch (_) {}
        }
        const connected = candidates.filter((node) => node && node.isConnected !== false &&
          typeof node.currentTime === 'number' && typeof node.paused === 'boolean');
        const hasSource = (node) => Boolean(node.currentSrc || node.src || node.querySelector?.('source[src]'));
        return connected.find((node) => !node.paused && !node.ended && node.readyState >= 2 && hasSource(node)) ||
          connected.find((node) => !node.paused && !node.ended && hasSource(node)) ||
          connected.find((node) => node.readyState >= 2 && hasSource(node)) ||
          connected.find((node) => node.readyState >= 1 && hasSource(node)) ||
          connected.find((node) => !node.paused && !node.ended) || connected[0] || null;
      };
      const findTikTokActiveVideo = () => {
        if (!isTikTok) return null;
        const viewportWidth = Math.max(1, Number(window.innerWidth) || document.documentElement?.clientWidth || 1);
        const viewportHeight = Math.max(1, Number(window.innerHeight) || document.documentElement?.clientHeight || 1);
        // TikTok may replace the active <video> element while moving through the
        // feed. Do not use the one-time mediaElements snapshot created before the
        // navigation command: refresh the candidate list whenever the active item
        // is resolved, so confirmation and seeking see the newly mounted video.
        const liveVideoElements = Array.from(document.querySelectorAll('video'));
        // Keep newly mounted/paused TikTok videos eligible: their metadata may
        // arrive a little after the feed activates the card.
        const candidates = liveVideoElements.filter((node) =>
          node && String(node.tagName || '').toLowerCase() === 'video' &&
          typeof node.currentTime === 'number');
        const ranked = candidates.map((video) => {
          const rect = video.getBoundingClientRect?.();
          const isPlaying = !video.paused && !video.ended;
          const readyBonus = video.readyState >= 2 ? viewportWidth * viewportHeight * 0.035 : 0;
          if (!rect) return { video, score: (isPlaying ? 2 : 0) + readyBonus };
          const visibleWidth = Math.max(0, Math.min(rect.right, viewportWidth) - Math.max(rect.left, 0));
          const visibleHeight = Math.max(0, Math.min(rect.bottom, viewportHeight) - Math.max(rect.top, 0));
          const visibleArea = visibleWidth * visibleHeight;
          let styleVisible = true;
          try {
            const style = getComputedStyle(video);
            styleVisible = style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0.01;
          } catch (_) {}
          // TikTok keeps adjacent/previous feed videos mounted, and some remain
          // technically playing while visually hidden. Never let their playback
          // bonus outrank the actual on-screen reel.
          if (!styleVisible || visibleArea <= 1) return { video, score: -1 };
          const centerX = rect.left + rect.width / 2;
          const centerY = rect.top + rect.height / 2;
          const centerDistance = Math.hypot(centerX - viewportWidth / 2, centerY - viewportHeight / 2);
          const playbackBonus = isPlaying ? viewportWidth * viewportHeight * 0.35 : 0;
          return { video, score: visibleArea + playbackBonus + readyBonus - centerDistance };
        }).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score);
        return ranked[0]?.video || candidates.find((video) => !video.paused && !video.ended) || candidates[0] || null;
      };
      const findTwitchActiveVideo = () => {
        if (!isTwitch) return null;
        const viewportWidth = Math.max(1, Number(window.innerWidth) || document.documentElement?.clientWidth || 1);
        const viewportHeight = Math.max(1, Number(window.innerHeight) || document.documentElement?.clientHeight || 1);
        const candidates = Array.from(document.querySelectorAll('video')).filter((node) =>
          node && typeof node.currentTime === 'number' && node.isConnected !== false);
        const ranked = candidates.map((video) => {
          let rect = null;
          let styleVisible = true;
          try {
            rect = video.getBoundingClientRect();
            const style = getComputedStyle(video);
            styleVisible = style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0;
          } catch (_) {}
          if (!styleVisible || (rect && (rect.width <= 1 || rect.height <= 1))) return { video, score: -1 };
          const width = rect ? Math.max(0, Math.min(rect.right, viewportWidth) - Math.max(rect.left, 0)) : 0;
          const height = rect ? Math.max(0, Math.min(rect.bottom, viewportHeight) - Math.max(rect.top, 0)) : 0;
          const area = width * height;
          const playerAncestor = video.closest?.('[data-a-target="video-player"], [data-a-target*="video-player"], .video-player__container, [class*="video-player"]');
          const inMainPlayer = Boolean(playerAncestor);
          const playingBonus = !video.paused && !video.ended ? viewportWidth * viewportHeight * 1.2 : 0;
          const readyBonus = video.readyState >= 2 ? viewportWidth * viewportHeight * 0.06 : 0;
          const playerBonus = inMainPlayer ? viewportWidth * viewportHeight * 0.5 : 0;
          return { video, score: area + playingBonus + readyBonus + playerBonus };
        }).filter((entry) => entry.score >= 0).sort((a, b) => b.score - a.score);
        return ranked[0]?.video || candidates.find((video) => !video.paused && !video.ended) || candidates[0] || null;
      };
      const findKickActiveVideo = () => {
        if (!isKick) return null;
        // Kick's top-level player currently exposes #video-player. Keep a
        // resilient fallback for refreshed player wrappers and avoid preview videos.
        const primary = document.querySelector('video#video-player, #video-player video, [data-testid*="video-player"] video');
        if (primary && isVisibleMediaNode(primary) && typeof primary.currentTime === 'number') return primary;
        const viewportWidth = Math.max(1, Number(window.innerWidth) || document.documentElement?.clientWidth || 1);
        const viewportHeight = Math.max(1, Number(window.innerHeight) || document.documentElement?.clientHeight || 1);
        const candidates = Array.from(document.querySelectorAll('video')).filter((node) =>
          node && node.isConnected !== false && typeof node.currentTime === 'number');
        const ranked = candidates.map((video) => {
          let rect = null;
          let visible = true;
          try {
            rect = video.getBoundingClientRect();
            const style = getComputedStyle(video);
            visible = style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0;
          } catch (_) {}
          if (!visible || (rect && (rect.width <= 1 || rect.height <= 1))) return { video, score: -1 };
          const width = rect ? Math.max(0, Math.min(rect.right, viewportWidth) - Math.max(rect.left, 0)) : 0;
          const height = rect ? Math.max(0, Math.min(rect.bottom, viewportHeight) - Math.max(rect.top, 0)) : 0;
          const playerRoot = video.closest?.('#video-player, [data-testid*="player" i], [class*="player-container" i], [class*="video-player" i], [class*="player-wrapper" i]');
          const activeBonus = !video.paused && !video.ended ? viewportWidth * viewportHeight * 1.1 : 0;
          const readyBonus = video.readyState >= 2 ? viewportWidth * viewportHeight * 0.08 : 0;
          const playerBonus = playerRoot ? viewportWidth * viewportHeight * 0.7 : 0;
          return { video, score: width * height + activeBonus + readyBonus + playerBonus };
        }).filter((item) => item.score >= 0).sort((a, b) => b.score - a.score);
        return ranked[0]?.video || candidates.find((video) => !video.paused && !video.ended) || candidates[0] || null;
      };
      const isSoundCloud = host === 'soundcloud.com' || host === 'www.soundcloud.com' || host === 'm.soundcloud.com';
      const media = (isYouTubeMusic && findYouTubeMusicMedia()) || (isTikTok && findTikTokActiveVideo()) || (isTwitch && findTwitchActiveVideo()) || (isKick && findKickActiveVideo()) || (isSoundCloud && findSoundCloudActiveAudio()) ||
        mediaElements.find((node) => !node.paused && !node.ended) ||
        mediaElements.find((node) => node.readyState >= 2 && (node.currentSrc || node.src)) ||
        mediaElements.find((node) => node.readyState >= 1) || mediaElements[0] || null;
      const pauseFor = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
      const seekMediaBySeconds = async (deltaSeconds, preferredMedia = null, absoluteTargetTime = null) => {
        // Re-query at command time: TikTok can replace its video node after the initial
        // media snapshot, and the newly active node must remain eligible for seeking.
        const freshMediaElements = Array.from(document.querySelectorAll('video, audio'))
          .filter((node) => node && typeof node.paused === 'boolean');
        const seekableCandidates = Array.from(new Set([preferredMedia, ...freshMediaElements, ...mediaElements]))
          .filter((node) => node && Number.isFinite(Number(node.currentTime)) &&
            typeof node.currentTime === 'number' && node.readyState >= 1 && typeof node.paused === 'boolean');
        const targetMedia = (preferredMedia && seekableCandidates.includes(preferredMedia) ? preferredMedia : null) ||
          (media && seekableCandidates.includes(media) ? media : null) ||
          seekableCandidates.find((node) => !node.paused && !node.ended) ||
          seekableCandidates.find((node) => Number.isFinite(Number(node.duration)) && Number(node.duration) > 0) ||
          seekableCandidates[0] || null;
        if (!targetMedia) return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The current player has no seekable media element.' };

        const currentTime = Number(targetMedia.currentTime);
        if (!Number.isFinite(currentTime) || currentTime < 0) {
          return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The media playhead is not available.' };
        }
        const duration = Number(targetMedia.duration);
        let minTime = 0;
        let maxTime = Number.isFinite(duration) && duration > 0 ? duration : NaN;

        // Live streams may have an infinite duration but expose a finite DVR seek window.
        if (!Number.isFinite(maxTime)) {
          const seekable = targetMedia.seekable;
          if (!seekable || seekable.length < 1) {
            return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The current stream does not expose a seekable range.' };
          }
          let selectedRange = seekable.length - 1;
          for (let index = 0; index < seekable.length; index += 1) {
            const start = Number(seekable.start(index));
            const end = Number(seekable.end(index));
            if (currentTime >= start - 0.25 && currentTime <= end + 0.25) { selectedRange = index; break; }
          }
          minTime = Number(seekable.start(selectedRange));
          maxTime = Number(seekable.end(selectedRange));
          if (!Number.isFinite(minTime) || !Number.isFinite(maxTime) || maxTime < minTime) {
            return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The live seek window is invalid.' };
          }
        }

        const requestedTime = resolveMediaSeekTarget(currentTime, deltaSeconds, minTime, maxTime, absoluteTargetTime);
        if (!Number.isFinite(requestedTime)) return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The requested playback position is outside the available timeline.' };
        if (Math.abs(requestedTime - currentTime) < 0.05) {
          return { success: true, currentTime, previousTime: currentTime, duration: Number.isFinite(duration) ? duration : null, atBoundary: true };
        }
        try {
          targetMedia.currentTime = requestedTime;
          for (let attempt = 0; attempt < 12; attempt += 1) {
            await pauseFor(80);
            const observed = Number(targetMedia.currentTime);
            if (Number.isFinite(observed) && Math.abs(observed - requestedTime) <= 1.5) {
              return { success: true, currentTime: observed, previousTime: currentTime, duration: Number.isFinite(duration) ? duration : null, method: 'media-element' };
            }
          }
          return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The player did not confirm the requested playback position.' };
        } catch (_) {
          return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The player rejected the seek request.' };
        }
      };
      const parseSpotifyClock = (value) => {
        const match = String(value || '').replace(/\s+/g, ' ').match(/(?:^|[^\d])(\d{1,3}:\d{2}(?::\d{2})?)(?:[^\d]|$)/);
        if (!match) return NaN;
        const parts = match[1].split(':').map(Number);
        if (parts.some((part) => !Number.isFinite(part))) return NaN;
        return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
      };
      const getSpotifyProgressSnapshot = () => {
        if (!isSpotify) return null;
        const root = document.querySelector('footer [data-testid="now-playing-bar"]') ||
          document.querySelector('[data-testid="now-playing-bar"]') ||
          (document.querySelector('footer [data-testid="control-button-playpause"]') ? document.querySelector('footer') : null);
        if (!root) return null;
        const progressRoot = root.querySelector('[data-testid="playback-progressbar"], [data-testid="playback-progress-bar"]') || root;
        const semanticSlider = progressRoot.matches?.('input[type="range"], [role="slider"]')
          ? progressRoot
          : progressRoot.querySelector('input[type="range"], [role="slider"][aria-valuenow], [role="slider"]');
        const progressTrack = progressRoot.querySelector('[data-testid="progress-bar"]') || progressRoot;
        const slider = semanticSlider || progressTrack;
        const durationNode = root.querySelector('[data-testid="playback-duration"], [data-testid="playback_duration"]');
        const positionNode = root.querySelector('[data-testid="player-position"], [data-testid="playback-position"], [data-testid="playback_position"]');
        const duration = parseSpotifyClock(durationNode?.textContent || durationNode?.getAttribute?.('aria-label'));
        const position = parseSpotifyClock(positionNode?.textContent || positionNode?.getAttribute?.('aria-label'));
        const ariaText = slider?.getAttribute?.('aria-valuetext') || '';
        const ariaTimes = String(ariaText).match(/\d{1,3}:\d{2}(?::\d{2})?/g) || [];
        const ariaPosition = Number(slider?.getAttribute?.('aria-valuenow'));
        const ariaMinRaw = Number(slider?.getAttribute?.('aria-valuemin'));
        const ariaMaxRaw = Number(slider?.getAttribute?.('aria-valuemax'));
        const sliderValue = slider && String(slider.tagName || '').toLowerCase() === 'input'
          ? Number(slider.value) : ariaPosition;
        const sliderMin = slider && String(slider.tagName || '').toLowerCase() === 'input'
          ? Number(slider.min) : ariaMinRaw;
        const sliderMax = slider && String(slider.tagName || '').toLowerCase() === 'input'
          ? Number(slider.max) : ariaMaxRaw;
        const safeDuration = Number.isFinite(duration) && duration > 0
          ? duration
          : (Number.isFinite(sliderMax) && sliderMax > 100 ? sliderMax : NaN);
        let currentTime = ariaTimes.length > 0 ? parseSpotifyClock(ariaTimes[0]) : NaN;
        if (!Number.isFinite(currentTime) && Number.isFinite(position)) currentTime = position;
        if (!Number.isFinite(currentTime) && Number.isFinite(sliderValue)) {
          const min = Number.isFinite(sliderMin) ? sliderMin : 0;
          const max = Number.isFinite(sliderMax) && sliderMax > min ? sliderMax : NaN;
          if (Number.isFinite(max) && Number.isFinite(safeDuration)) {
            const range = max - min;
            const maxMatchesDuration = Math.abs(max - safeDuration) <= Math.max(2, safeDuration * 0.01);
            currentTime = maxMatchesDuration ? sliderValue : ((sliderValue - min) / range) * safeDuration;
          } else {
            currentTime = sliderValue;
          }
        }
        if (!Number.isFinite(currentTime)) {
          const progressNode = progressRoot.querySelector('[data-testid="progress-bar"]');
          const styleText = `${progressNode?.getAttribute?.('style') || ''} ${progressNode?.style?.cssText || ''}`;
          const transformMatch = styleText.match(/--progress-bar-transform\s*:\s*([\d.]+)%/i);
          if (transformMatch && Number.isFinite(safeDuration)) currentTime = safeDuration * Number(transformMatch[1]) / 100;
        }
        if (!Number.isFinite(currentTime) || !Number.isFinite(safeDuration) || safeDuration <= 0 || currentTime < 0) return null;
        currentTime = Math.max(0, Math.min(safeDuration, currentTime));
        return { root, progressRoot, slider, currentTime, duration: safeDuration, seekStart: 0, seekEnd: safeDuration, timelineAvailable: true, live: false };
      };
      const seekSpotifyToTime = async (requestedTime) => {
        const snapshot = getSpotifyProgressSnapshot();
        if (!snapshot || !Number.isFinite(Number(requestedTime))) {
          return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'Spotify has not exposed its playback timeline yet.' };
        }
        const targetTime = Math.max(0, Math.min(snapshot.duration, Number(requestedTime)));
        const slider = snapshot.slider;
        if (!slider) {
          // Fall back to the media element only when its duration agrees with Spotify's own timeline.
          const fallbackMedia = mediaElements.find((node) => !node.paused && !node.ended &&
            Number.isFinite(Number(node.duration)) && Math.abs(Number(node.duration) - snapshot.duration) <= 2) || null;
          if (fallbackMedia) {
            try { fallbackMedia.currentTime = targetTime; }
            catch (_) { return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'Spotify rejected the seek request.' }; }
          } else {
            return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'Spotify did not expose an interactive seek control.' };
          }
        } else {
          const tagName = String(slider.tagName || '').toLowerCase();
          if (tagName === 'input' && slider.type === 'range') {
            const min = Number.isFinite(Number(slider.min)) ? Number(slider.min) : 0;
            const max = Number.isFinite(Number(slider.max)) && Number(slider.max) > min ? Number(slider.max) : 100;
            const maxMatchesDuration = Math.abs(max - snapshot.duration) <= Math.max(2, snapshot.duration * 0.01);
            const sliderValue = maxMatchesDuration ? targetTime : min + (targetTime / snapshot.duration) * (max - min);
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
            if (setter) setter.call(slider, String(sliderValue));
            else slider.value = String(sliderValue);
            slider.dispatchEvent(new Event('input', { bubbles: true }));
            slider.dispatchEvent(new Event('change', { bubbles: true }));
          } else {
            const rect = slider.getBoundingClientRect?.();
            if (!rect || rect.width <= 0) return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'Spotify seek control is not currently visible.' };
            const ratio = Math.max(0, Math.min(1, targetTime / snapshot.duration));
            const clientX = rect.left + rect.width * ratio;
            const clientY = rect.top + rect.height / 2;
            const pointerBase = { bubbles: true, cancelable: true, composed: true, clientX, clientY, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true };
            try {
              if (typeof PointerEvent === 'function') {
                slider.dispatchEvent(new PointerEvent('pointerdown', pointerBase));
                slider.dispatchEvent(new PointerEvent('pointerup', { ...pointerBase, buttons: 0 }));
              }
              slider.dispatchEvent(new MouseEvent('mousedown', pointerBase));
              slider.dispatchEvent(new MouseEvent('mouseup', { ...pointerBase, buttons: 0 }));
              slider.dispatchEvent(new MouseEvent('click', { ...pointerBase, buttons: 0 }));
            } catch (_) {
              return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'Spotify rejected the seek interaction.' };
            }
          }
        }
        for (let attempt = 0; attempt < 10; attempt += 1) {
          await pauseFor(100);
          const observed = getSpotifyProgressSnapshot();
          if (observed && Math.abs(observed.currentTime - targetTime) <= 2.5) {
            return { success: true, currentTime: observed.currentTime, previousTime: snapshot.currentTime, duration: snapshot.duration, method: 'spotify-native-timeline' };
          }
        }
        return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'Spotify did not confirm the new playback position. Use the player timeline on the site.' };
      };
      const seekSpotifyBySeconds = async (deltaSeconds) => {
        const timeline = getSpotifyProgressSnapshot();
        if (!timeline || !Number.isFinite(Number(deltaSeconds))) {
          return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'Spotify has not exposed the current track position yet.' };
        }
        return seekSpotifyToTime(timeline.currentTime + Number(deltaSeconds));
      };
      // SoundCloud layouts can render the playhead visually without exposing
      // readable elapsed-time text. Recover the position from the native slider
      // ARIA values or its played-fill geometry before declaring the timeline unavailable.
      const readSoundCloudTimelinePosition = (timeline, duration, seekStart = 0, seekEnd = duration) => {
        const readAttribute = (name) => {
          const raw = timeline?.getAttribute?.(name);
          if (raw === null || raw === undefined || String(raw).trim() === '') return NaN;
          const value = Number(raw);
          return Number.isFinite(value) ? value : NaN;
        };
        const ariaNow = readAttribute('aria-valuenow');
        const ariaMin = readAttribute('aria-valuemin');
        const ariaMax = readAttribute('aria-valuemax');
        let currentTime = NaN;
        let progressRatio = NaN;
        if (Number.isFinite(ariaNow)) {
          if (Number.isFinite(ariaMin) && Number.isFinite(ariaMax) && ariaMax > ariaMin) {
            if (ariaMax > 100 && (!Number.isFinite(Number(duration)) ||
                Math.abs(ariaMax - Number(duration)) <= Math.max(2, Number(duration) * 0.02))) {
              // SoundCloud occasionally exposes the native slider in seconds.
              currentTime = ariaNow;
            } else {
              progressRatio = Math.max(0, Math.min(1, (ariaNow - ariaMin) / (ariaMax - ariaMin)));
            }
          }
        }
        if (!Number.isFinite(progressRatio) && timeline) {
          try {
            const railRect = timeline.getBoundingClientRect?.();
            const railWidth = Number(railRect?.width);
            if (Number.isFinite(railWidth) && railWidth > 24) {
              const selectors = [
                '.playbackTimeline__progressBar',
                '.playbackTimeline__progressFill',
                '[class*="playbackTimeline__progressBar" i]',
                '[class*="playbackTimeline__progressFill" i]',
                '[data-testid*="progress-fill" i]'
              ];
              const candidates = [];
              const seen = new Set();
              for (const selector of selectors) {
                for (const node of Array.from(timeline.querySelectorAll?.(selector) || [])) {
                  if (node && node !== timeline && !seen.has(node)) { seen.add(node); candidates.push(node); }
                }
              }
              for (const node of candidates) {
                const rect = node.getBoundingClientRect?.();
                const width = Number(rect?.width);
                if (!Number.isFinite(width) || width <= 0 || width > railWidth * 1.02) continue;
                const ratio = width / railWidth;
                if (ratio >= 0 && ratio <= 1.02) { progressRatio = Math.max(0, Math.min(1, ratio)); break; }
              }
            }
          } catch (_) {}
        }
        if (!Number.isFinite(currentTime) && Number.isFinite(progressRatio)) {
          const start = Number.isFinite(Number(seekStart)) ? Number(seekStart) : 0;
          const end = Number(seekEnd);
          if (Number.isFinite(end) && end > start) currentTime = start + progressRatio * (end - start);
        }
        if (Number.isFinite(currentTime) && Number.isFinite(Number(seekStart)) && Number.isFinite(Number(seekEnd)) && Number(seekEnd) > Number(seekStart)) {
          currentTime = Math.max(Number(seekStart), Math.min(Number(seekEnd), currentTime));
        }
        return { currentTime, progressRatio };
      };

      const readSoundCloudTimelineSnapshot = (preferredMedia = null) => {
        const root = findSoundCloudPlayerRoot();
        const audio = findSoundCloudActiveAudio() || (preferredMedia && preferredMedia.isConnected !== false ? preferredMedia : null);
        const queryFirst = (selectors) => {
          for (const selector of selectors) {
            const node = querySoundCloudNodes(selector, root)[0];
            if (node) return node;
          }
          return null;
        };
        const clockText = (node) => {
          if (!node) return '';
          const inner = node.querySelector?.('[aria-hidden="true"], [data-testid*="time" i]');
          return String(inner?.textContent || node.textContent || node.getAttribute?.('aria-valuetext') || node.getAttribute?.('aria-label') || '').trim();
        };
        const parseClock = (value) => {
          const match = String(value || '').replace(/\s+/g, ' ').match(/(?:^|[^\d])(-?\d{1,4}:\d{2}(?::\d{2})?)(?:$|[^\d])/);
          if (!match) return NaN;
          const parts = match[1].replace(/^-/, '').split(':').map(Number);
          if (parts.some((part) => !Number.isFinite(part)) || parts.slice(1).some((part) => part > 59)) return NaN;
          return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
        };
        const elapsedNode = queryFirst([
          '.playControls__timeline .playbackTimeline__timePassed span:nth-child(2)',
          '.playbackTimeline__timePassed span:nth-child(2)',
          '.playControls__timeline .playbackTimeline__timePassed span[aria-hidden="true"]',
          '.playControls__timeline .playbackTimeline__timePassed',
          '.playbackTimeline__timePassed span[aria-hidden="true"]',
          '.playbackTimeline__timePassed',
          '[class*="playbackTimeline__timePassed"]',
          '[data-testid*="elapsed" i]',
          '[aria-label*="elapsed" i]',
          '[aria-label*="current time" i]'
        ]);
        const durationNode = queryFirst([
          '.playControls__timeline .playbackTimeline__duration span:nth-child(2)',
          '.playbackTimeline__duration span:nth-child(2)',
          '.playControls__timeline .playbackTimeline__duration span[aria-hidden="true"]',
          '.playControls__timeline .playbackTimeline__duration',
          '.playbackTimeline__duration span[aria-hidden="true"]',
          '.playbackTimeline__duration',
          '[class*="playbackTimeline__duration"]',
          '[data-testid*="duration" i]',
          '[aria-label*="duration" i]'
        ]);
        const timeline = findSoundCloudTimelineControl(root);
        const elapsedText = clockText(elapsedNode);
        const durationText = clockText(durationNode);
        const elapsed = parseClock(elapsedText);
        const durationFromLabel = parseClock(durationText);
        const audioCurrent = audio ? Number(audio.currentTime) : NaN;
        const audioDuration = audio ? Number(audio.duration) : NaN;
        let currentTime = Number.isFinite(audioCurrent) && audioCurrent >= 0 ? audioCurrent : elapsed;
        // If the selected HTMLMediaElement belongs to an ad/preview or stale
        // track, the visible SoundCloud player clock is the authoritative playhead.
        if (Number.isFinite(elapsed) && (!Number.isFinite(audioCurrent) || audio?.readyState < 2 || Math.abs(audioCurrent - elapsed) > 4)) {
          currentTime = elapsed;
        }
        let duration = Number.isFinite(audioDuration) && audioDuration > 0 ? audioDuration : NaN;
        if (!Number.isFinite(duration)) {
          const hydratedDuration = readSoundCloudHydratedDuration(root);
          if (Number.isFinite(hydratedDuration) && hydratedDuration > 0) duration = hydratedDuration;
        }
        if (Number.isFinite(durationFromLabel) && durationFromLabel > 0) {
          const labelDuration = /^\s*[-−]/.test(durationText) && Number.isFinite(elapsed) ? elapsed + durationFromLabel : durationFromLabel;
          if (!Number.isFinite(duration) || Math.abs(duration - labelDuration) > 4) duration = labelDuration;
        }
        let seekStart = 0;
        let seekEnd = Number.isFinite(duration) ? duration : NaN;
        let live = !Number.isFinite(duration);
        // MSE and live audio may expose a finite DVR range even when duration is Infinity.
        if (audio) {
          try {
            const ranges = audio.seekable;
            if ((!Number.isFinite(seekEnd) || !Number.isFinite(currentTime)) && ranges && ranges.length > 0) {
              let selected = ranges.length - 1;
              for (let index = 0; index < ranges.length; index += 1) {
                const start = Number(ranges.start(index));
                const end = Number(ranges.end(index));
                if (Number.isFinite(currentTime) && currentTime >= start - 0.5 && currentTime <= end + 0.5) { selected = index; break; }
              }
              const start = Number(ranges.start(selected));
              const end = Number(ranges.end(selected));
              if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
                seekStart = start;
                seekEnd = end;
                live = true;
              }
            }
          } catch (_) {}
        }
        // Some SoundCloud layouts expose the exact elapsed/total pair only in
        // aria-valuetext on the slider, not in the visible clock elements.
        const ariaValueText = String(timeline?.getAttribute?.('aria-valuetext') || '');
        if ((!Number.isFinite(currentTime) || !Number.isFinite(seekEnd)) && ariaValueText) {
          const clocks = ariaValueText.match(/\d{1,4}:\d{2}(?::\d{2})?/g) || [];
          if (!Number.isFinite(currentTime) && clocks.length) currentTime = parseClock(clocks[0]);
          if (!Number.isFinite(seekEnd) && clocks.length > 1) {
            duration = parseClock(clocks[1]);
            seekEnd = duration;
            live = false;
          }
        }
        if (!Number.isFinite(seekEnd) && timeline) {
          const ariaMin = Number(timeline.getAttribute('aria-valuemin'));
          const ariaMax = Number(timeline.getAttribute('aria-valuemax'));
          // Ignore 0..100 slider percentages; they are not seconds.
          if (Number.isFinite(ariaMin) && Number.isFinite(ariaMax) && ariaMax > ariaMin && ariaMax > 100) {
            seekStart = ariaMin;
            seekEnd = ariaMax;
            duration = ariaMax;
            live = false;
          }
        }
        if (!Number.isFinite(currentTime) || currentTime < seekStart - 0.5) {
          const recovered = readSoundCloudTimelinePosition(timeline, duration, seekStart, seekEnd);
          if (Number.isFinite(recovered.currentTime)) currentTime = recovered.currentTime;
        }
        const hasPlayerTimeline = Boolean(audio || timeline);
        const timelineAvailable = Boolean(hasPlayerTimeline && Number.isFinite(currentTime) && currentTime >= seekStart - 0.5 &&
          Number.isFinite(seekStart) && Number.isFinite(seekEnd) && seekEnd > seekStart);
        if (timelineAvailable) currentTime = Math.max(seekStart, Math.min(seekEnd, currentTime));
        return {
          timelineAvailable,
          currentTime: Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : null,
          duration: Number.isFinite(duration) && duration > 0 ? duration : (Number.isFinite(seekEnd) ? seekEnd : null),
          seekStart,
          seekEnd: Number.isFinite(seekEnd) ? seekEnd : null,
          live
        };
      };
      const readMediaTimeline = (preferredMedia = null) => {
        if (isSoundCloud) return readSoundCloudTimelineSnapshot(preferredMedia);
        if (isSpotify) {
          const spotifyTimeline = getSpotifyProgressSnapshot();
          if (spotifyTimeline) {
            const { root, progressRoot, slider, ...timeline } = spotifyTimeline;
            return timeline;
          }
        }
        const freshMedia = Array.from(document.querySelectorAll('video, audio'))
          .filter((node) => node && typeof node.currentTime === 'number' && typeof node.paused === 'boolean' && node.isConnected !== false);
        const soundCloudHost = isSoundCloud;
        const platformMedia = isYouTubeMusic ? findYouTubeMusicMedia()
          : isTikTok ? findTikTokActiveVideo()
            : isTwitch ? findTwitchActiveVideo()
              : isKick ? findKickActiveVideo()
                : soundCloudHost ? findSoundCloudActiveAudio()
                  : null;
        // Prefer the freshly resolved site player over the one-time media
        // snapshot: these sites replace media nodes during track/video changes.
        const candidates = Array.from(new Set([platformMedia, preferredMedia, media, ...freshMedia].filter(Boolean)))
          .filter((node) => node.isConnected !== false && typeof node.currentTime === 'number' && typeof node.paused === 'boolean');
        const target = candidates.find((node) => !node.paused && !node.ended && node.readyState >= 1) ||
          candidates.find((node) => node.readyState >= 1) || candidates[0] || null;
        let currentTime = target ? Number(target.currentTime) : NaN;
        const rawDuration = target ? Number(target.duration) : NaN;
        let duration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : null;
        let seekStart = 0;
        let seekEnd = duration;
        const live = duration === null;

        if (live && target) {
          try {
            const ranges = target.seekable;
            if (ranges && ranges.length > 0) {
              let selected = ranges.length - 1;
              for (let index = 0; index < ranges.length; index += 1) {
                const start = Number(ranges.start(index));
                const end = Number(ranges.end(index));
                if (Number.isFinite(currentTime) && currentTime >= start - 0.5 && currentTime <= end + 0.5) { selected = index; break; }
              }
              seekStart = Number(ranges.start(selected));
              seekEnd = Number(ranges.end(selected));
            }
          } catch (_) {}
        }

        // SoundCloud sometimes exposes duration only through its bottom-player clock.
        if (soundCloudHost && (!Number.isFinite(seekEnd) || !Number.isFinite(currentTime))) {
          const parseClock = (value) => {
            const match = String(value || '').replace(/\s+/g, ' ').match(/[-−+]?\d{1,3}:\d{2}(?::\d{2})?/);
            if (!match) return NaN;
            const parts = match[0].replace(/[−+]/g, '').replace(/^-/, '').split(':').map(Number);
            if (parts.some((part) => !Number.isFinite(part))) return NaN;
            return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
          };
          const elapsedNode = document.querySelector('.playbackTimeline__timePassed');
          const remainingNode = document.querySelector('.playbackTimeline__duration');
          const elapsed = parseClock(elapsedNode?.textContent || elapsedNode?.getAttribute?.('aria-label'));
          const remainingText = remainingNode?.textContent || remainingNode?.getAttribute?.('aria-label') || '';
          const remaining = parseClock(remainingText);
          if (!Number.isFinite(currentTime) && Number.isFinite(elapsed)) currentTime = elapsed;
          if (!Number.isFinite(seekEnd) && Number.isFinite(elapsed) && Number.isFinite(remaining)) {
            duration = /^\s*[-−]/.test(remainingText) ? elapsed + remaining : Math.max(elapsed, remaining);
            seekEnd = duration;
          }
        }

        const timelineAvailable = Boolean(target && Number.isFinite(currentTime) && currentTime >= 0 &&
          Number.isFinite(seekStart) && Number.isFinite(seekEnd) && seekEnd > seekStart);
        return {
          timelineAvailable,
          currentTime: Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : null,
          duration,
          seekStart: Number.isFinite(seekStart) ? seekStart : 0,
          seekEnd: Number.isFinite(seekEnd) ? seekEnd : null,
          live
        };
      };

      const findTikTokProgressControl = (video) => {
        const selectors = [
          '[data-e2e="video-progress"]',
          '[data-e2e*="video-progress"]',
          '[data-e2e*="progress"] [role="slider"]',
          '[data-testid*="progress" i][role="slider"]',
          '[class*="ProgressBar"] [role="slider"]',
          '[class*="progress"] [role="slider"]',
          '[role="slider"][aria-label*="progress" i]',
          '[role="slider"][aria-label*="seek" i]',
          'input[type="range"]'
        ];
        const card = video?.closest?.('[data-e2e="feed-video"], [data-e2e="recommend-list-item-container"], [data-e2e*="feed-video"], [class*="DivVideoCard"], [id^="xgwrapper-0-"]');
        const roots = [card, document].filter(Boolean);
        for (const root of roots) {
          for (const selector of selectors) {
            let nodes = [];
            try { nodes = Array.from(root.querySelectorAll(selector)); } catch (_) {}
            for (const node of nodes) {
              try {
                const rect = node.getBoundingClientRect();
                if (!rect || rect.width < 70 || rect.height < 2) continue;
                const hint = `${node.getAttribute?.('data-e2e') || ''} ${node.getAttribute?.('aria-label') || ''} ${node.getAttribute?.('class') || ''}`.toLowerCase();
                if (selector === 'input[type="range"]' && !/progress|seek|time|video/.test(hint)) continue;
                if (node.disabled || node.getAttribute?.('aria-disabled') === 'true') continue;
                return { node, rect, hint };
              } catch (_) {}
            }
          }
        }
        return null;
      };
      const seekTikTokProgressControl = (control, targetTime, minTime, maxTime) => {
        if (!control || !Number.isFinite(targetTime) || !Number.isFinite(maxTime) || maxTime <= minTime) return false;
        const { node, rect } = control;
        const ratio = Math.max(0, Math.min(1, (targetTime - minTime) / (maxTime - minTime)));
        const x = rect.left + rect.width * ratio;
        const y = rect.top + rect.height / 2;
        try {
          if (String(node.tagName || '').toLowerCase() === 'input') {
            const min = Number(node.min);
            const max = Number(node.max);
            const targetValue = Number.isFinite(min) && Number.isFinite(max) && max > min
              ? min + ratio * (max - min)
              : ratio * 100;
            node.value = String(targetValue);
            node.dispatchEvent(new Event('input', { bubbles: true }));
            node.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          }
          const pointerOptions = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1, composed: true };
          if (typeof PointerEvent === 'function') {
            node.dispatchEvent(new PointerEvent('pointerdown', { ...pointerOptions, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
            node.dispatchEvent(new PointerEvent('pointerup', { ...pointerOptions, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 0 }));
          }
          node.dispatchEvent(new MouseEvent('mousedown', pointerOptions));
          node.dispatchEvent(new MouseEvent('mouseup', { ...pointerOptions, buttons: 0 }));
          node.dispatchEvent(new MouseEvent('click', { ...pointerOptions, buttons: 0 }));
          return true;
        } catch (_) { return false; }
      };
      const seekTikTokVideoBySeconds = async (deltaSeconds, absoluteTargetTime = null) => {
        let targetVideo = null;
        let duration = NaN;
        let currentTime = NaN;
        let seekable = null;
        let originalVideoIdentity = '';

        // TikTok can mount a visible video before it exposes duration/seekable.
        // Keep polling the visible active element, not the initial media snapshot.
        for (let attempt = 0; attempt < 30; attempt += 1) {
          targetVideo = findTikTokActiveVideo();
          if (targetVideo) {
            currentTime = Number(targetVideo.currentTime);
            duration = Number(targetVideo.duration);
            try { seekable = targetVideo.seekable; } catch (_) { seekable = null; }
            const hasDuration = Number.isFinite(duration) && duration > 0;
            const hasSeekableRange = Boolean(seekable && seekable.length > 0);
            const timelineReady = targetVideo.readyState >= 2 || hasDuration || hasSeekableRange;
            if (timelineReady && Number.isFinite(currentTime) && currentTime >= 0) {
              originalVideoIdentity = getTikTokVideoIdentity().key || '';
              break;
            }
          }
          await pauseFor(100);
        }

        if (!targetVideo || !Number.isFinite(currentTime) || currentTime < 0) {
          return { success: false, errorCode: 'mediaErrorSeekUnavailableTikTok', error: 'TikTok has not loaded the active video timeline yet. Start playback and try again.' };
        }

        duration = Number(targetVideo.duration);
        let minTime = 0;
        let maxTime = Number.isFinite(duration) && duration > 0 ? duration : NaN;
        try { seekable = targetVideo.seekable; } catch (_) { seekable = null; }
        if (seekable && seekable.length > 0) {
          let rangeIndex = seekable.length - 1;
          for (let index = 0; index < seekable.length; index += 1) {
            try {
              const rangeStart = Number(seekable.start(index));
              const rangeEnd = Number(seekable.end(index));
              if (currentTime >= rangeStart - 0.5 && currentTime <= rangeEnd + 0.5) { rangeIndex = index; break; }
            } catch (_) {}
          }
          try {
            const rangeStart = Number(seekable.start(rangeIndex));
            const rangeEnd = Number(seekable.end(rangeIndex));
            if (Number.isFinite(rangeStart) && Number.isFinite(rangeEnd) && rangeEnd > rangeStart) {
              minTime = rangeStart;
              maxTime = Number.isFinite(maxTime) ? Math.min(maxTime, rangeEnd) : rangeEnd;
            }
          } catch (_) {}
        }

        // MediaSource-backed TikTok videos occasionally report duration=NaN and
        // an empty TimeRanges during startup. Attempt currentTime once readyState
        // indicates that a frame is available; the result is verified below.
        if (!Number.isFinite(maxTime) || maxTime <= minTime) {
          if (targetVideo.readyState < 2) {
            return { success: false, errorCode: 'mediaErrorSeekUnavailableTikTok', error: 'TikTok is still preparing the video timeline. Wait for playback to begin.' };
          }
          minTime = 0;
          maxTime = deltaSeconds > 0 ? currentTime + 10 : Math.max(currentTime, 0);
        }
        const requestedTime = resolveMediaSeekTarget(currentTime, deltaSeconds, minTime, maxTime, absoluteTargetTime);
        if (!Number.isFinite(requestedTime)) return { success: false, errorCode: 'mediaErrorSeekUnavailableTikTok', error: 'The requested TikTok position is outside the available timeline.' };
        const atBoundary = Math.abs(requestedTime - currentTime) < 0.05;
        if (atBoundary) {
          return { success: true, currentTime, previousTime: currentTime, duration: Number.isFinite(duration) && duration > 0 ? duration : null, atBoundary: true, method: 'boundary' };
        }

        const stillSameVideo = () => {
          const currentIdentity = getTikTokVideoIdentity();
          if (originalVideoIdentity && currentIdentity.key && currentIdentity.key !== originalVideoIdentity) return false;
          if (currentIdentity.video === targetVideo) return true;
          if (originalVideoIdentity && currentIdentity.key === originalVideoIdentity && currentIdentity.video) {
            targetVideo = currentIdentity.video;
            return true;
          }
          return false;
        };
        const hasReachedTarget = () => {
          const value = Number(targetVideo?.currentTime);
          return Number.isFinite(value) && Math.abs(value - requestedTime) <= 1.5;
        };

        try { targetVideo.currentTime = requestedTime; } catch (_) {}
        for (let attempt = 0; attempt < 12; attempt += 1) {
          if (hasReachedTarget()) {
            return { success: true, currentTime: Number(targetVideo.currentTime), previousTime: currentTime, duration: Number.isFinite(duration) && duration > 0 ? duration : null, atBoundary: false, method: 'currentTime' };
          }
          await pauseFor(100);
          if (!stillSameVideo()) {
            return { success: false, errorCode: 'mediaErrorSeekUnavailableTikTok', error: 'The active TikTok video changed while seeking. Try again on the current video.' };
          }
        }

        // Fall back to the site's visible progress bar when a MediaSource player
        // ignores currentTime assignment but exposes an accessible timeline.
        const progressControl = findTikTokProgressControl(targetVideo);
        const usedProgressControl = seekTikTokProgressControl(progressControl, requestedTime, minTime, maxTime);
        if (usedProgressControl) {
          for (let attempt = 0; attempt < 18; attempt += 1) {
            await pauseFor(100);
            if (hasReachedTarget()) {
              return { success: true, currentTime: Number(targetVideo.currentTime), previousTime: currentTime, duration: Number.isFinite(duration) && duration > 0 ? duration : null, atBoundary: false, method: 'site-progress-control' };
            }
            if (!stillSameVideo()) break;
          }
        }

        return { success: false, errorCode: 'mediaErrorSeekUnavailableTikTok', error: 'TikTok did not move the current video playhead. The site may have temporarily disabled seeking for this video.' };
      };
      const getTikTokVideoIdentity = () => {
        const video = findTikTokActiveVideo();
        const pathId = String(location.pathname || '').match(/\/video\/(\d+)/i)?.[1] || '';
        let cardId = '';
        let feedItemId = '';
        let overlayItemId = '';
        let card = null;
        try {
          card = video?.closest?.('[data-e2e="feed-video"], [data-e2e="recommend-list-item-container"], [data-e2e*="feed-video"], [class*="DivVideoCard"]') || null;
          const link = card?.querySelector?.('a[href*="/video/"]');
          cardId = String(link?.href || '').match(/\/video\/(\d+)/i)?.[1] || '';
          const wrapper = video?.closest?.('[id^="xgwrapper-0-"]') || card?.querySelector?.('[id^="xgwrapper-0-"]');
          feedItemId = String(wrapper?.id || card?.id || '').match(/xgwrapper-0-(\d+)/i)?.[1] || String(card?.id || '');
          // TikTok's newer For You (cinema) layout keeps video media in one card
          // and publishes the active item id in a shared overlay.
          const overlayItem = document.querySelector('[data-e2e="anchoring-chrome-host"] [data-more-menu-item-id]');
          overlayItemId = String(overlayItem?.getAttribute?.('data-more-menu-item-id') || '');
        } catch (_) {}
        const source = String(video?.currentSrc || video?.src || '');
        const poster = String(video?.poster || '');
        const cardRoute = String(card?.getAttribute?.('data-e2e') || '');
        const identityParts = [
          pathId && `id:${pathId}`, cardId && `card:${cardId}`, feedItemId && `feed:${feedItemId}`,
          overlayItemId && `overlay:${overlayItemId}`, source && `src:${source}`, poster && `poster:${poster}`,
          cardRoute && `container:${cardRoute}`
        ].filter(Boolean);
        return { key: identityParts.join('|'), video, source, poster, currentTime: Number(video?.currentTime) };
      };
      const navigateTikTokFeed = async (direction) => {
        const activeElement = document.activeElement;
        const isEditable = (node) => Boolean(node?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"]'));
        if (isEditable(activeElement)) {
          return { success: false, errorCode: 'mediaErrorTikTokNavigationUnavailable', error: 'Move focus away from the search or comment field before changing videos.' };
        }

        const before = getTikTokVideoIdentity();
        const video = before.video;
        const focusTarget = video?.closest?.('[data-e2e="feed-video"], [data-e2e="recommend-list-item-container"], [data-e2e*="feed-video"], [class*="DivVideoCard"]') || video || document.body;
        const getPathVideoId = (value) => {
          try {
            const url = new URL(value || location.href, location.href);
            return url.pathname.match(/\/(?:@[^/]+\/)?video\/(\d+)/i)?.[1] || '';
          } catch (_) { return ''; }
        };
        const activeCardForIdentity = video?.closest?.('[data-e2e="feed-video"], [data-e2e="recommend-list-item-container"], [data-e2e*="feed-video"], [class*="DivVideoCard"], [id^="xgwrapper-0-"]') || null;
        const activeCardLink = activeCardForIdentity?.querySelector?.('a[href*="/video/"]');
        const currentVideoId = getPathVideoId(location.href) ||
          String(before.key || '').match(/(?:card|overlay|feed):([^|]+)/i)?.[1] ||
          getPathVideoId(activeCardLink?.href || '');
        const getVisibleShuffleCandidates = () => {
          const found = new Map();
          const links = Array.from(document.querySelectorAll('a[href*="/video/"]'));
          for (const link of links) {
            let url;
            try { url = new URL(link.href || link.getAttribute('href') || '', location.href); } catch (_) { continue; }
            if (!['www.tiktok.com', 'tiktok.com', 'm.tiktok.com'].includes(url.hostname.toLowerCase())) continue;
            const id = getPathVideoId(url.href);
            if (!id || id === currentVideoId || found.has(id)) continue;
            if (link.closest?.('[data-e2e*="comment"], [data-e2e*="share"], [data-e2e*="report"], [data-e2e*="ad-tag"], [data-e2e*="sponsored"]')) continue;
            const card = link.closest?.('[data-e2e="recommend-list-item-container"], [data-e2e*="feed-video"], [class*="DivVideoCard"], [id^="xgwrapper-0-"]') || link;
            let visible = true;
            try {
              const style = getComputedStyle(card);
              const rect = card.getBoundingClientRect();
              visible = style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0 && rect.width > 24 && rect.height > 24;
            } catch (_) {}
            if (!visible) continue;
            found.set(id, { id, href: url.href, link });
          }
          let storedPool = [];
          try {
            const parsed = JSON.parse(readShuffleStorage('vcpTikTokShufflePool') || '[]');
            if (Array.isArray(parsed)) storedPool = parsed.filter((item) => item && typeof item.id === 'string' && typeof item.href === 'string');
          } catch (_) {}
          const merged = new Map(storedPool.map((item) => [item.id, item]));
          for (const item of found.values()) merged.set(item.id, { id: item.id, href: item.href });
          const pool = Array.from(merged.values()).slice(-80);
          try { writeShuffleStorage('vcpTikTokShufflePool', JSON.stringify(pool)); } catch (_) {}
          return pool.filter((item) => item.id !== currentVideoId);
        };

        const findTikTokScrollable = (startNode) => {
          let node = startNode?.parentElement || null;
          while (node && node !== document.body && node !== document.documentElement) {
            try {
              const style = getComputedStyle(node);
              if (/(auto|scroll|overlay)/i.test(`${style.overflowY} ${style.overflow}`) && node.scrollHeight > node.clientHeight + 40) return node;
            } catch (_) {}
            node = node.parentElement;
          }
          return document.scrollingElement || document.documentElement || document.body;
        };
        const scrollTikTokFeed = (scrollDirection) => {
          const activeCard = video?.closest?.('[data-e2e="feed-video"], [data-e2e="recommend-list-item-container"], [data-e2e*="feed-video"], [class*="DivVideoCard"], [id^="xgwrapper-0-"]') || video;
          const cards = Array.from(document.querySelectorAll('[data-e2e="feed-video"], [data-e2e="recommend-list-item-container"], [data-e2e*="feed-video"], [class*="DivVideoCard"], [id^="xgwrapper-0-"]'));
          let activeRect = null;
          try { activeRect = activeCard?.getBoundingClientRect?.() || video?.getBoundingClientRect?.() || null; } catch (_) {}
          if (activeRect) {
            const candidates = cards.filter((card) => card !== activeCard).map((card) => {
              try { return { card, rect: card.getBoundingClientRect() }; } catch (_) { return null; }
            }).filter(Boolean).filter((entry) => scrollDirection === 'next'
              ? entry.rect.top > activeRect.top + Math.max(24, activeRect.height * 0.2)
              : entry.rect.top < activeRect.top - Math.max(24, activeRect.height * 0.2));
            candidates.sort((a, b) => scrollDirection === 'next' ? a.rect.top - b.rect.top : b.rect.bottom - a.rect.bottom);
            const adjacentCard = candidates[0]?.card;
            if (adjacentCard?.scrollIntoView) {
              try { adjacentCard.scrollIntoView({ block: 'center', behavior: 'smooth' }); return { moved: true, method: 'adjacent-feed-card' }; } catch (_) {}
            }
          }
          const scrollTarget = findTikTokScrollable(activeCard);
          const distance = Math.max(360, Math.round(Number(scrollTarget?.clientHeight || window.innerHeight || 720) * 0.88));
          const beforeTop = Number(scrollTarget?.scrollTop || 0);
          try {
            if (scrollTarget && typeof scrollTarget.scrollBy === 'function') {
              scrollTarget.scrollBy({ top: (scrollDirection === 'next' ? 1 : -1) * distance, behavior: 'smooth' });
            } else if (scrollTarget) {
              scrollTarget.scrollTop = beforeTop + (scrollDirection === 'next' ? 1 : -1) * distance;
            } else {
              window.scrollBy(0, (scrollDirection === 'next' ? 1 : -1) * distance);
            }
            // scrollBy changes the real scroll position and emits the native
            // scroll event. Do not also dispatch a synthetic wheel event here:
            // that can make TikTok advance twice on builds handling both paths.
            return { moved: true, method: 'feed-scroll', beforeTop, distance };
          } catch (_) { return { moved: false, method: 'unavailable' }; }
        };

        // TikTok's scrollable surface differs between the legacy feed and the
        // refreshed cinema player. A scrollBy call can be accepted by the DOM
        // while TikTok ignores it because the video stage has not received focus.
        // After an unconfirmed scroll/button attempt, focus the active video card
        // and send the platform's own ArrowUp/ArrowDown navigation shortcut.
        const dispatchTikTokNavigationKey = (keyDirection) => {
          const key = keyDirection === 'next' ? 'ArrowDown' : 'ArrowUp';
          const keyCode = keyDirection === 'next' ? 40 : 38;
          try {
            if (focusTarget && typeof focusTarget.focus === 'function') {
              if (!focusTarget.hasAttribute?.('tabindex') && !/^(BUTTON|A|INPUT|VIDEO)$/.test(String(focusTarget.tagName || '').toUpperCase())) {
                focusTarget.setAttribute?.('tabindex', '-1');
                addedTabIndex = true;
              }
              focusTarget.focus({ preventScroll: true });
            }
            const activeTarget = document.activeElement && document.activeElement !== document.body
              ? document.activeElement
              : focusTarget;
            const eventTarget = activeTarget && typeof activeTarget.dispatchEvent === 'function' ? activeTarget : document;
            const options = { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true };
            eventTarget.dispatchEvent(new KeyboardEvent('keydown', options));
            eventTarget.dispatchEvent(new KeyboardEvent('keyup', options));
            return true;
          } catch (_) { return false; }
        };

        // Shuffle mode first chooses randomly from videos that TikTok has already
        // rendered in the feed. Its DOM is virtualized, so when only the active
        // item exists we randomize between the available adjacent feed controls.
        const shuffleEnabled = direction === 'next' && (() => {
          try { return readShuffleStorage('vcpMediaShuffleEnabled') === '1'; } catch (_) { return false; }
        })();
        let shuffledCandidate = null;
        let navigationDirection = direction;
        let navigationMethod = 'native-control';
        if (shuffleEnabled) {
          const candidates = getVisibleShuffleCandidates();
          let recentIds = [];
          try {
            const parsed = JSON.parse(readShuffleStorage('vcpTikTokShuffleRecent') || '[]');
            if (Array.isArray(parsed)) recentIds = parsed.filter((id) => typeof id === 'string').slice(-20);
          } catch (_) {}
          let pool = candidates.filter((item) => !recentIds.includes(item.id));
          if (!pool.length) pool = candidates;
          if (pool.length) {
            shuffledCandidate = pool[Math.floor(Math.random() * pool.length)];
            navigationMethod = 'shuffle-loaded-feed-item';
            try {
              const updated = [...recentIds.filter((id) => id !== shuffledCandidate.id), shuffledCandidate.id].slice(-20);
              writeShuffleStorage('vcpTikTokShuffleRecent', JSON.stringify(updated));
            } catch (_) {}
          } else {
            const nextProbe = findButton(['[data-e2e="feed-navigation-next"] button', '[data-e2e="feed-navigation-next"] [role="button"]', '[data-e2e="feed-navigation-next"]', '[data-testid="feed-navigation-next"]'], document);
            const prevProbe = findButton(['[data-e2e="feed-navigation-prev"] button', '[data-e2e="feed-navigation-prev"] [role="button"]', '[data-e2e="feed-navigation-prev"]', '[data-testid="feed-navigation-prev"]'], document);
            const availableDirections = [];
            if (nextProbe) availableDirections.push('next');
            if (prevProbe) availableDirections.push('prev');
            // When the feed does not publish nav buttons, scrolling remains the
            // supported navigation gesture. Randomize the direction instead of
            // silently falling back to the normal Next action every time.
            if (availableDirections.length < 2) availableDirections.push(...['next', 'prev'].filter((item) => !availableDirections.includes(item)));
            navigationDirection = availableDirections[Math.floor(Math.random() * availableDirections.length)];
            navigationMethod = candidates.length ? 'shuffle-adjacent-feed' : 'shuffle-random-feed-scroll';
          }
        }

        // TikTok currently serves more than one desktop navigation layout. The
        // cinema feed uses feed-navigation-* hooks, while other video pages expose
        // accessible Next/Previous video buttons or arrow-right/arrow-left hooks.
        // Prefer these native controls before attempting a scroll gesture.
        const navigationSelectors = navigationDirection === 'next'
          ? [
              '[data-e2e="feed-navigation-next"] button',
              '[data-e2e="feed-navigation-next"] [role="button"]',
              'button[data-e2e="feed-navigation-next"]',
              '[data-e2e="feed-navigation-next"]',
              '[data-testid="feed-navigation-next"]',
              'button[aria-label="Next video"]',
              '[role="button"][aria-label="Next video"]',
              'button[aria-label*="next video" i]',
              '[data-e2e="arrow-right"]'
            ]
          : [
              '[data-e2e="feed-navigation-prev"] button',
              '[data-e2e="feed-navigation-prev"] [role="button"]',
              'button[data-e2e="feed-navigation-prev"]',
              '[data-e2e="feed-navigation-prev"]',
              '[data-testid="feed-navigation-prev"]',
              'button[aria-label="Previous video"]',
              '[role="button"][aria-label="Previous video"]',
              'button[aria-label*="previous video" i]',
              '[data-e2e="arrow-left"]'
            ];
        const nativeNavigationButton = findButton(navigationSelectors, document);
        const liveShuffleLink = shuffledCandidate
          ? Array.from(document.querySelectorAll('a[href*="/video/"]')).find((link) => {
              try { return getPathVideoId(link.href || link.getAttribute('href')) === shuffledCandidate.id; } catch (_) { return false; }
            }) || null
          : null;

        let addedTabIndex = false;
        let didUseScrollFallback = false;
        try {
          if (shuffledCandidate && liveShuffleLink) {
            liveShuffleLink.click();
          } else if (nativeNavigationButton) {
            nativeNavigationButton.click();
          } else {
            const scrollResult = scrollTikTokFeed(navigationDirection);
            if (scrollResult.moved) {
              didUseScrollFallback = true;
              navigationMethod = scrollResult.method || 'feed-scroll';
            } else {
              navigationMethod = 'keyboard-fallback';
              if (focusTarget && typeof focusTarget.focus === 'function') {
                if (!focusTarget.hasAttribute?.('tabindex')) {
                  focusTarget.setAttribute?.('tabindex', '-1');
                  addedTabIndex = true;
                }
                focusTarget.focus({ preventScroll: true });
              }
              const key = navigationDirection === 'next' ? 'ArrowDown' : 'ArrowUp';
              const keyCode = navigationDirection === 'next' ? 40 : 38;
              const eventTarget = focusTarget && typeof focusTarget.dispatchEvent === 'function' ? focusTarget : document;
              const options = { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true };
              eventTarget.dispatchEvent(new KeyboardEvent('keydown', options));
              eventTarget.dispatchEvent(new KeyboardEvent('keyup', options));
            }
          }
        } catch (_) {
          if (addedTabIndex) focusTarget.removeAttribute?.('tabindex');
          return { success: false, errorCode: 'mediaErrorTikTokNavigationUnavailable', error: 'TikTok rejected the video navigation action. Click the video area and try again.' };
        }

        // TikTok virtualizes its feed and often reuses one <video> node. Confirm
        // navigation from URL/card/overlay identity, media source, poster or a
        // playhead reset rather than requiring a new element instance.
        for (let attempt = 0; attempt < 50; attempt += 1) {
          await pauseFor(100);
          const current = getTikTokVideoIdentity();
          const keyChanged = Boolean(current.key && before.key && current.key !== before.key);
          const elementReplaced = Boolean(current.video && before.video && current.video !== before.video);
          const mediaChanged = Boolean(current.video && before.video && (
            (current.source && before.source && current.source !== before.source) ||
            (current.poster && before.poster && current.poster !== before.poster)
          ));
          const playheadReset = Boolean(current.video && before.video && Number.isFinite(before.currentTime) && before.currentTime > 2 &&
            Number.isFinite(current.currentTime) && current.currentTime < 1.25 && !current.video.paused && !current.video.ended);
          if (keyChanged || elementReplaced || mediaChanged || playheadReset) {
            if (addedTabIndex) focusTarget.removeAttribute?.('tabindex');
            return {
              success: true,
              playing: Boolean(current.video && !current.video.paused && !current.video.ended),
              platform: 'tiktok',
              shuffle: shuffleEnabled,
              shuffleMode: shuffleEnabled ? 'shuffle' : 'off',
              navigationStarted: true,
              navigationMethod
            };
          }
        }
        // If TikTok ignored the first button/link action, use the actual feed
        // scroll gesture as a second path. Avoid repeating the scroll if it was
        // already the primary action, otherwise this could skip two cards.
        if (!didUseScrollFallback) {
          const scrollResult = scrollTikTokFeed(navigationDirection);
          didUseScrollFallback = Boolean(scrollResult.moved);
          if (scrollResult.moved) {
            navigationMethod = scrollResult.method || 'feed-scroll-fallback';
            for (let attempt = 0; attempt < 30; attempt += 1) {
              await pauseFor(100);
              const current = getTikTokVideoIdentity();
              const keyChanged = Boolean(current.key && before.key && current.key !== before.key);
              const elementReplaced = Boolean(current.video && before.video && current.video !== before.video);
              const mediaChanged = Boolean(current.video && before.video && ((current.source && before.source && current.source !== before.source) || (current.poster && before.poster && current.poster !== before.poster)));
              const playheadReset = Boolean(current.video && before.video && Number.isFinite(before.currentTime) && before.currentTime > 2 && Number.isFinite(current.currentTime) && current.currentTime < 1.25 && !current.video.paused && !current.video.ended);
              if (keyChanged || elementReplaced || mediaChanged || playheadReset) {
                if (addedTabIndex) focusTarget.removeAttribute?.('tabindex');
                return { success: true, playing: Boolean(current.video && !current.video.paused && !current.video.ended), platform: 'tiktok', shuffle: shuffleEnabled, shuffleMode: shuffleEnabled ? 'shuffle' : 'off', navigationStarted: true, navigationMethod };
              }
            }
          }
        }
        // A scroll method returning successfully is not proof that TikTok moved
        // the feed. The old flow treated that as a completed fallback and returned
        // the error without ever delivering the keyboard shortcut. Always try the
        // focused video-stage shortcut once navigation remains unconfirmed.
        const keyboardNavigationSent = dispatchTikTokNavigationKey(navigationDirection);
        if (keyboardNavigationSent) {
          for (let attempt = 0; attempt < 24; attempt += 1) {
            await pauseFor(100);
            const current = getTikTokVideoIdentity();
            const keyChanged = Boolean(current.key && before.key && current.key !== before.key);
            const elementReplaced = Boolean(current.video && before.video && current.video !== before.video);
            const mediaChanged = Boolean(current.video && before.video && (
              (current.source && before.source && current.source !== before.source) ||
              (current.poster && before.poster && current.poster !== before.poster)
            ));
            const playheadReset = Boolean(current.video && before.video && Number.isFinite(before.currentTime) && before.currentTime > 2 &&
              Number.isFinite(current.currentTime) && current.currentTime < 1.25 && !current.video.paused && !current.video.ended);
            if (keyChanged || elementReplaced || mediaChanged || playheadReset) {
              if (addedTabIndex) focusTarget.removeAttribute?.('tabindex');
              return {
                success: true,
                playing: Boolean(current.video && !current.video.paused && !current.video.ended),
                platform: 'tiktok',
                shuffle: shuffleEnabled,
                shuffleMode: shuffleEnabled ? 'shuffle' : 'off',
                navigationStarted: true,
                navigationMethod: 'focused-keyboard-fallback'
              };
            }
          }
        }
        if (addedTabIndex) focusTarget.removeAttribute?.('tabindex');
        if (shuffledCandidate) {
          try {
            const candidateUrl = new URL(shuffledCandidate.href, location.href);
            if (candidateUrl.origin === location.origin && /\/video\/\d+/i.test(candidateUrl.pathname)) {
              location.href = candidateUrl.href;
              return { success: true, playing: false, platform: 'tiktok', shuffle: true, shuffleMode: 'shuffle', navigationStarted: true, navigationMethod: 'shuffle-cached-video-route' };
            }
          } catch (_) {}
        }
        return {
          success: false,
          errorCode: 'mediaErrorTikTokNavigationUnavailable',
          error: shuffledCandidate
            ? 'TikTok could not open a randomly selected video from the loaded feed. Load more videos and try Shuffle again.'
            : (nativeNavigationButton
              ? 'TikTok navigation was requested, but the active video did not change. Make sure the feed is ready and the control is enabled.'
              : 'TikTok feed did not respond to scrolling. Click the video area once and try again.')
        };
      };


      // SoundCloud's web app uses a MediaSource-backed player and may expose an
      // <audio> element whose seekable ranges are temporarily empty. When direct
      // currentTime seeking is rejected or ignored, use SoundCloud's own timeline
      // control as a fallback instead of treating the whole player as unseekable.
      const parseSoundCloudClock = (value) => {
        const match = String(value || '').replace(/\s+/g, ' ').match(/[-−+]?\d{1,3}:\d{2}(?::\d{2})?/);
        if (!match) return NaN;
        const token = match[0].replace(/[−+]/g, '').replace(/^-/, '');
        const parts = token.split(':').map((part) => Number(part));
        if (!parts.length || parts.some((part) => !Number.isFinite(part))) return NaN;
        if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
        return parts[0] * 60 + parts[1];
      };
      const seekSoundCloudBySeconds = async (deltaSeconds, absoluteTargetTime = null) => {
        const parseClockText = (node) => parseSoundCloudClock(node && (
          node.textContent || node.getAttribute?.('aria-valuetext') || node.getAttribute?.('aria-label')));
        const findElapsedNode = () => {
          const root = findSoundCloudPlayerRoot();
          const selectors = [
            '.playbackTimeline__timePassed span[aria-hidden="true"]',
            '.playbackTimeline__timePassed',
            '[class*="playbackTimeline__timePassed"]',
            '[data-testid*="elapsed" i]',
            '[aria-label*="elapsed" i]',
            '[aria-label*="current time" i]'
          ];
          for (const selector of selectors) {
            try {
              const node = (root && root !== document ? root.querySelector(selector) : null) || document.querySelector(selector);
              if (node) return node;
            } catch (_) {}
          }
          return null;
        };
        const findDurationNode = () => {
          const root = findSoundCloudPlayerRoot();
          const selectors = [
            '.playbackTimeline__duration span[aria-hidden="true"]',
            '.playbackTimeline__duration',
            '[class*="playbackTimeline__duration"]',
            '[data-testid*="duration" i]',
            '[aria-label*="duration" i]'
          ];
          for (const selector of selectors) {
            try {
              const node = (root && root !== document ? root.querySelector(selector) : null) || document.querySelector(selector);
              if (node) return node;
            } catch (_) {}
          }
          return null;
        };
        const readSnapshot = () => {
          const root = findSoundCloudPlayerRoot();
          const audio = findSoundCloudActiveAudio();
          const elapsedNode = findElapsedNode();
          const durationNode = findDurationNode();
          const elapsed = parseClockText(elapsedNode);
          const durationText = String(durationNode?.textContent || durationNode?.getAttribute?.('aria-valuetext') || durationNode?.getAttribute?.('aria-label') || '');
          const durationClock = parseSoundCloudClock(durationText);
          const audioCurrent = audio ? Number(audio.currentTime) : NaN;
          let currentTime = Number.isFinite(audioCurrent) && audioCurrent >= 0 ? audioCurrent : elapsed;
          if (Number.isFinite(elapsed) && (!Number.isFinite(audioCurrent) || audio?.readyState < 2 || Math.abs(audioCurrent - elapsed) > 2.5)) {
            currentTime = elapsed;
          }
          const audioDuration = audio ? Number(audio.duration) : NaN;
          const hydratedDuration = readSoundCloudHydratedDuration(root);
          let duration = Number.isFinite(audioDuration) && audioDuration > 0 ? audioDuration :
            (Number.isFinite(hydratedDuration) && hydratedDuration > 0 ? hydratedDuration : NaN);
          if (Number.isFinite(durationClock) && durationClock > 0) {
            const labelTotal = /^\s*[-−]/.test(durationText) && Number.isFinite(elapsed)
              ? elapsed + durationClock : durationClock;
            if (!Number.isFinite(duration) || Math.abs(duration - labelTotal) > 3) duration = labelTotal;
          }
          const timeline = findSoundCloudTimelineControl(root);
          let minimumTime = 0;
          let maximumTime = Number.isFinite(duration) ? duration : NaN;
          if (audio) {
            try {
              const ranges = audio.seekable;
              if (ranges && ranges.length > 0 && !Number.isFinite(maximumTime)) {
                let index = ranges.length - 1;
                for (let i = 0; i < ranges.length; i += 1) {
                  const start = Number(ranges.start(i));
                  const end = Number(ranges.end(i));
                  if (Number.isFinite(currentTime) && currentTime >= start - 0.5 && currentTime <= end + 0.5) { index = i; break; }
                }
                minimumTime = Number(ranges.start(index));
                maximumTime = Number(ranges.end(index));
              }
            } catch (_) {}
          }
          if (!Number.isFinite(maximumTime) && timeline) {
            const valueText = String(timeline.getAttribute?.('aria-valuetext') || '');
            const clocks = valueText.match(/\d{1,4}:\d{2}(?::\d{2})?/g) || [];
            if (clocks.length > 1) maximumTime = parseSoundCloudClock(clocks[1]);
            if (!Number.isFinite(currentTime) && clocks.length) currentTime = parseSoundCloudClock(clocks[0]);
            const ariaMin = Number(timeline.getAttribute?.('aria-valuemin'));
            const ariaMax = Number(timeline.getAttribute?.('aria-valuemax'));
            if (!Number.isFinite(maximumTime) && Number.isFinite(ariaMin) && Number.isFinite(ariaMax) && ariaMax > 100 && ariaMax > ariaMin) {
              minimumTime = ariaMin;
              maximumTime = ariaMax;
            }
          }
          if (!Number.isFinite(currentTime) || currentTime < minimumTime - 0.5) {
            const recovered = readSoundCloudTimelinePosition(timeline, duration, minimumTime, maximumTime);
            if (Number.isFinite(recovered.currentTime)) currentTime = recovered.currentTime;
          }
          return { audio, timeline, currentTime, duration: Number.isFinite(duration) ? duration : maximumTime,
            minimumTime, maximumTime, elapsed, elapsedNode, durationText };
        };

        let snapshot = readSnapshot();
        // SoundCloud mounts/replaces its MediaSource audio node asynchronously.
        for (let attempt = 0; attempt < 12 && (!Number.isFinite(snapshot.currentTime) || !Number.isFinite(snapshot.maximumTime) || snapshot.maximumTime <= snapshot.minimumTime); attempt += 1) {
          await pauseFor(120);
          snapshot = readSnapshot();
        }
        const { audio, timeline, currentTime, minimumTime, maximumTime } = snapshot;
        const duration = Number.isFinite(snapshot.duration) && snapshot.duration > 0 ? snapshot.duration : maximumTime;
        if (!Number.isFinite(currentTime) || currentTime < 0 || !Number.isFinite(maximumTime) || maximumTime <= minimumTime) {
          return { success: false, errorCode: 'mediaErrorSeekUnavailableSoundCloud', error: 'SoundCloud has not exposed a valid track clock and seek range. Start playback on a normal track and try again.' };
        }
        const requestedTime = resolveMediaSeekTarget(currentTime, deltaSeconds, minimumTime, maximumTime, absoluteTargetTime);
        if (!Number.isFinite(requestedTime)) return { success: false, errorCode: 'mediaErrorSeekUnavailableSoundCloud', error: 'The requested SoundCloud position is outside the available track timeline.' };
        if (Math.abs(requestedTime - currentTime) < 0.05) {
          return { success: true, currentTime, previousTime: currentTime, duration, atBoundary: true };
        }

        const confirmSeek = async (maxAttempts = 16) => {
          for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
            await pauseFor(100);
            // Re-resolve both the media element and clock after each wait. SoundCloud
            // can replace its player DOM nodes when a seek starts or the track changes.
            const observedSnapshot = readSnapshot();
            const observedAudioTime = observedSnapshot.audio ? Number(observedSnapshot.audio.currentTime) : NaN;
            const observedTime = Number.isFinite(observedAudioTime) && observedAudioTime >= 0 &&
              (!Number.isFinite(observedSnapshot.elapsed) || Math.abs(observedAudioTime - observedSnapshot.elapsed) <= 2.5)
              ? observedAudioTime : observedSnapshot.currentTime;
            if (Number.isFinite(observedTime) && Math.abs(observedTime - requestedTime) <= 2.25) {
              return { success: true, currentTime: observedTime, previousTime: currentTime, duration,
                method: audio && observedSnapshot.audio === audio ? 'soundcloud-media' : 'soundcloud-native-timeline' };
            }
          }
          return null;
        };

        // Preferred path: SoundCloud's own HTMLMediaElement (its web player is
        // HTMLAudioElement + MSE). Use currentTime, then fastSeek as a fallback.
        if (audio && audio.isConnected !== false && Number(audio.readyState) >= 1) {
          try { audio.currentTime = requestedTime; } catch (_) {}
          let confirmed = await confirmSeek(7);
          if (confirmed) return confirmed;
          const freshAudio = findSoundCloudActiveAudio();
          if (freshAudio && freshAudio !== audio && Number(freshAudio.readyState) >= 1) {
            try { freshAudio.currentTime = requestedTime; } catch (_) {}
            confirmed = await confirmSeek(5);
            if (confirmed) return confirmed;
          }
          if (audio && typeof audio.fastSeek === 'function') {
            try { audio.fastSeek(requestedTime); } catch (_) {}
            confirmed = await confirmSeek(5);
            if (confirmed) return confirmed;
          }
        }

        // Fallback path: interact with SoundCloud's full-width progress wrapper.
        // The wrapper, not the animated played-fill child, receives mousedown/up.
        const freshTimeline = findSoundCloudTimelineControl(findSoundCloudPlayerRoot()) || timeline;
        if (!freshTimeline) {
          return { success: false, errorCode: 'mediaErrorSeekUnavailableSoundCloud', error: 'SoundCloud exposes the track time but no interactive progress rail. Use the timeline on the SoundCloud page.' };
        }
        const rect = freshTimeline.getBoundingClientRect();
        if (!rect || rect.width <= 24 || rect.height <= 0) {
          return { success: false, errorCode: 'mediaErrorSeekUnavailableSoundCloud', error: 'SoundCloud progress rail is not visible yet. Expand the player and try again.' };
        }
        const ratio = Math.max(0, Math.min(1, (requestedTime - minimumTime) / (maximumTime - minimumTime)));
        const clientX = Math.max(rect.left + 1, Math.min(rect.right - 1, rect.left + rect.width * ratio));
        const clientY = rect.height >= 12 ? Math.min(rect.bottom - 1, rect.top + 10) : rect.top + rect.height / 2;
        const eventOptions = { bubbles: true, cancelable: true, view: window, clientX, clientY, button: 0, buttons: 1, detail: 1 };
        try {
          freshTimeline.dispatchEvent(new MouseEvent('mousedown', eventOptions));
          await pauseFor(24);
          freshTimeline.dispatchEvent(new MouseEvent('mouseup', { ...eventOptions, buttons: 0 }));
          freshTimeline.dispatchEvent(new MouseEvent('click', { ...eventOptions, buttons: 0 }));
        } catch (_) {
          return { success: false, errorCode: 'mediaErrorSeekUnavailableSoundCloud', error: 'SoundCloud rejected the timeline interaction. Use the timeline on the SoundCloud page.' };
        }
        const confirmed = await confirmSeek(18);
        if (confirmed) return confirmed;
        return { success: false, errorCode: 'mediaErrorSeekUnavailableSoundCloud', error: 'SoundCloud did not move its playhead after the seek request. Try the native player timeline or another track.' };
      };
      const isUsableButton = (node) => {
        if (!node || !node.isConnected || typeof node.click !== 'function' || node.disabled === true ||
            node.getAttribute('aria-disabled') === 'true') return false;
        const className = typeof node.className === 'string' ? node.className : '';
        if (/\b(disabled|ytp-button-disabled)\b/i.test(className)) return false;
        const style = typeof getComputedStyle === 'function' ? getComputedStyle(node) : null;
        if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
        const rect = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
        return !rect || (rect.width > 0 && rect.height > 0);
      };
      const toClickable = (node) => {
        if (!node) return null;
        if (node.matches && node.matches('button,[role="button"],a')) return node;
        return (node.closest && node.closest('button,[role="button"],a')) || node;
      };
      const findButton = (selectors, scope) => {
        for (const selector of selectors) {
          let candidates = [];
          try { candidates = Array.from((scope || document).querySelectorAll(selector)); } catch (_) {}
          for (const found of candidates) {
            const candidate = toClickable(found);
            if (isUsableButton(candidate)) return candidate;
          }
        }
        return null;
      };

      const kickShuffleKey = 'vcpKickShuffleEnabled';
      const kickRepeatKey = 'vcpKickRepeatEnabled';
      const readKickShuffle = () => { try { return readShuffleStorage(kickShuffleKey) === '1'; } catch (_) { return false; } };
      const writeKickShuffle = (enabled) => { try { writeShuffleStorage(kickShuffleKey, enabled ? '1' : '0'); } catch (_) {} };
      const readKickRepeat = () => { try { return readShuffleStorage(kickRepeatKey) === '1'; } catch (_) { return false; } };
      const writeKickRepeat = (enabled) => { try { writeShuffleStorage(kickRepeatKey, enabled ? '1' : '0'); } catch (_) {} };
      const kickRouteItem = (value) => {
        try {
          const url = new URL(value || '', location.href);
          if (!/^https:$/.test(url.protocol) || !['kick.com', 'www.kick.com'].includes(url.hostname.toLowerCase())) return null;
          const path = url.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
          let match = path.match(/^\/video\/([^/]+)$/i);
          if (match) return { key: `video:${match[1]}`, kind: 'video', href: url.href };
          match = path.match(/^\/([^/]+)\/videos\/([^/]+)/i);
          if (match) return { key: `video:${match[2]}`, kind: 'video', href: url.href };
          match = path.match(/^\/([^/]+)\/clips?\/(clip_[A-Za-z0-9_-]+)/i);
          if (match) return { key: `clip:${match[2]}`, kind: 'clip', href: url.href };
          match = path.match(/^\/clip\/(clip_[A-Za-z0-9_-]+)/i);
          if (match) return { key: `clip:${match[1]}`, kind: 'clip', href: url.href };
          const segments = path.split('/').filter(Boolean);
          if (url.searchParams.has('clip') && segments.length === 1 && /^[A-Za-z0-9_]{1,40}$/.test(segments[0])) {
            const clipId = url.searchParams.get('clip');
            if (/^clip_[A-Za-z0-9_-]+$/i.test(clipId || '')) return { key: `clip:${clipId}`, kind: 'clip', href: url.href };
          }
          if (segments.length >= 2 && /^(videos|clips|collections|about|home)$/i.test(segments[1]) && /^[A-Za-z0-9_]{1,40}$/.test(segments[0])) {
            return { key: `channel:${segments[0].toLowerCase()}`, kind: 'channel', href: `${url.origin}/${segments[0]}` };
          }
          const blocked = /^(categories|category|video|videos|live|browse|search|clips|clip|settings|login|signup|terms|privacy|wallet|subscriptions|store|dashboard|moderation)$/i;
          if (segments.length === 1 && !blocked.test(segments[0]) && /^[A-Za-z0-9_]{1,40}$/.test(segments[0])) {
            return { key: `channel:${segments[0].toLowerCase()}`, kind: 'channel', href: url.href };
          }
          return null;
        } catch (_) { return null; }
      };
      const getKickCurrentItem = () => kickRouteItem(location.href);
      const collectKickItems = () => {
        if (!isKick) return [];
        // Kick VOD and clip URLs may be nested under a channel. Include card links
        // anywhere in the rendered page (including offscreen cards), but ignore
        // navigation links that are not inside an actual media/channel card.
        const selectors = [
          'a[href*="/videos/"]', 'a[href^="/video/"]', 'a[href*="/clips/"]',
          'a[href*="/clip/"]', 'a[href*="?clip="]',
          'article a[href]', '[data-testid*="card" i] a[href]',
          '[class*="video-card" i] a[href]', '[class*="clip-card" i] a[href]',
          '[class*="channel-card" i] a[href]', '[class*="stream-card" i] a[href]',
          '[class*="livestream-card" i] a[href]', '[class*="sidebar" i] a[href]'
        ].join(',');
        let anchors = [];
        try { anchors = Array.from(document.querySelectorAll(selectors)); } catch (_) {}
        const unique = new Map();
        for (const anchor of anchors) {
          if (!anchor?.href || anchor.closest?.('[aria-hidden="true"], [hidden]')) continue;
          const item = kickRouteItem(anchor.href);
          if (!item) continue;
          const style = typeof getComputedStyle === 'function' ? getComputedStyle(anchor) : null;
          if (style && (style.display === 'none' || style.visibility === 'hidden')) continue;
          const previous = unique.get(item.key);
          const card = anchor.closest?.('article, [data-testid*="card" i], [class*="video-card" i], [class*="clip-card" i], [class*="channel-card" i], [class*="stream-card" i], [class*="livestream-card" i], [class*="sidebar" i]');
          if (!previous || (!previous.card && card)) unique.set(item.key, { ...item, link: anchor, card: Boolean(card) });
        }
        return Array.from(unique.values());
      };
      const isKickVodOrClip = () => {
        const path = String(location.pathname || '');
        return /^\/video\/[^/]+\/?$/i.test(path) || /^\/[^/]+\/videos\/[^/]+\/?$/i.test(path) ||
          /^\/[^/]+\/clips?\/clip_[^/]+\/?$/i.test(path) || /^\/clip\/clip_[^/]+\/?$/i.test(path) ||
          (/^\/[^/]+\/?$/i.test(path) && /^clip_[A-Za-z0-9_-]+$/i.test(new URL(location.href).searchParams.get('clip') || ''));
      };
      const ensureKickRepeat = (enabled) => {
        const runtimeVersion = 1;
        let runtime = window.__vcpKickRepeatRuntime;
        if (!runtime || runtime.version !== runtimeVersion) {
          const oldHandler = window.__vcpKickRepeatMediaHandler;
          if (oldHandler) ['loadedmetadata', 'loadeddata', 'durationchange', 'play', 'playing'].forEach((type) => {
            try { document.removeEventListener(type, oldHandler, true); } catch (_) {}
          });
          const oldOriginals = window.__vcpKickRepeatOriginals;
          if (oldOriginals instanceof Map) {
            oldOriginals.forEach((state, node) => { try { if (node?.isConnected !== false) node.loop = Boolean(state.loop); } catch (_) {} });
            oldOriginals.clear();
          }
          runtime = { version: runtimeVersion, enabled: false, originals: new Map(), mediaHandler: null, applyToVideo: null, isValidPage: null };
          window.__vcpKickRepeatRuntime = runtime;
          window.__vcpKickRepeatMediaHandler = null;
          window.__vcpKickRepeatOriginals = runtime.originals;
        }
        runtime.isValidPage = () => Boolean(isKick && isKickVodOrClip());
        runtime.applyToVideo = (node) => {
          if (!node || String(node.tagName || '').toLowerCase() !== 'video' || node.isConnected === false) return false;
          if (!runtime.originals.has(node)) runtime.originals.set(node, { loop: Boolean(node.loop) });
          try { node.loop = true; } catch (_) { return false; }
          runtime.originals.forEach((state, savedNode) => { if (savedNode !== node && savedNode?.isConnected === false) runtime.originals.delete(savedNode); });
          return node.loop === true;
        };
        if (enabled) {
          runtime.enabled = true;
          if (!runtime.mediaHandler) {
            runtime.mediaHandler = (event) => {
              const node = event?.target;
              if (!runtime.enabled || !readKickRepeat() || !runtime.isValidPage?.()) return;
              if (node && String(node.tagName || '').toLowerCase() === 'video') runtime.applyToVideo?.(node);
            };
            ['loadedmetadata', 'loadeddata', 'durationchange', 'play', 'playing'].forEach((type) => document.addEventListener(type, runtime.mediaHandler, true));
            window.__vcpKickRepeatMediaHandler = runtime.mediaHandler;
          }
          const active = findKickActiveVideo();
          const applied = runtime.applyToVideo(active);
          return { success: true, applied: Boolean(applied), pending: !active };
        }
        runtime.enabled = false;
        if (runtime.mediaHandler) {
          ['loadedmetadata', 'loadeddata', 'durationchange', 'play', 'playing'].forEach((type) => {
            try { document.removeEventListener(type, runtime.mediaHandler, true); } catch (_) {}
          });
          runtime.mediaHandler = null;
          window.__vcpKickRepeatMediaHandler = null;
        }
        runtime.originals.forEach((state, node) => { try { if (node?.isConnected !== false) node.loop = Boolean(state.loop); } catch (_) {} });
        runtime.originals.clear();
        return { success: true, applied: false };
      };
      const seekKickBySeconds = async (deltaSeconds, absoluteTargetTime = null) => {
        let video = findKickActiveVideo();
        for (let attempt = 0; !video && attempt < 15; attempt += 1) { await pauseFor(120); video = findKickActiveVideo(); }
        if (!video) return { success: false, errorCode: 'mediaErrorKickPlayerUnavailable', error: 'Kick player video has not loaded. Start a live stream, VOD, or clip first.' };
        for (let attempt = 0; video.readyState < 1 && attempt < 15; attempt += 1) await pauseFor(120);
        const current = Number(video.currentTime);
        if (!Number.isFinite(current) || current < 0) return { success: false, errorCode: 'mediaErrorKickSeekUnavailable', error: 'Kick has not exposed the current playback position yet.' };
        const duration = Number(video.duration);
        let minTime = 0;
        let maxTime = Number.isFinite(duration) && duration > 0 ? duration : NaN;
        if (!Number.isFinite(maxTime)) {
          const ranges = video.seekable;
          if (!ranges || ranges.length < 1) return { success: false, errorCode: 'mediaErrorKickLiveSeekUnavailable', error: 'Kick LIVE rewind is available only when the channel exposes a DVR/seekable window. VODs and clips can be seeked normally.' };
          let rangeIndex = ranges.length - 1;
          for (let index = 0; index < ranges.length; index += 1) {
            const start = Number(ranges.start(index)); const end = Number(ranges.end(index));
            if (current >= start - 0.5 && current <= end + 0.5) { rangeIndex = index; break; }
          }
          minTime = Number(ranges.start(rangeIndex)); maxTime = Number(ranges.end(rangeIndex));
        }
        if (!Number.isFinite(maxTime) || maxTime <= minTime) return { success: false, errorCode: 'mediaErrorKickSeekUnavailable', error: 'Kick has not exposed a usable seek timeline for this video.' };
        const requested = resolveMediaSeekTarget(current, deltaSeconds, minTime, maxTime, absoluteTargetTime);
        if (!Number.isFinite(requested)) return { success: false, errorCode: 'mediaErrorKickSeekUnavailable', error: 'The requested Kick position is outside the available timeline.' };
        if (Math.abs(requested - current) < 0.05) return { success: true, currentTime: current, previousTime: current, duration: Number.isFinite(duration) ? duration : null, atBoundary: true };
        try { video.currentTime = requested; } catch (_) { return { success: false, errorCode: 'mediaErrorKickSeekUnavailable', error: 'Kick rejected the seek request. Use the player timeline on the site.' }; }
        for (let attempt = 0; attempt < 10; attempt += 1) {
          await pauseFor(80);
          const observed = Number(video.currentTime);
          if (Number.isFinite(observed) && Math.abs(observed - requested) <= 1.5) return { success: true, currentTime: observed, previousTime: current, duration: Number.isFinite(duration) ? duration : null, method: 'kick-video-currentTime' };
        }
        return { success: false, errorCode: 'mediaErrorKickSeekUnavailable', error: 'Kick did not confirm the position change. The current LIVE stream may not allow rewind.' };
      };
      const kickStatus = () => {
        const active = findKickActiveVideo();
        const repeatEnabled = readKickRepeat() && isKickVodOrClip();
        return { success: true, playing: Boolean(active && !active.paused && !active.ended), shuffle: readKickShuffle(), shuffleMode: readKickShuffle() ? 'shuffle' : 'off', repeat: repeatEnabled, repeatMode: repeatEnabled ? 'track' : 'off', platform: 'kick', live: !isKickVodOrClip(), ...readMediaTimeline(active) };
      };
      const navigateKickItem = async (direction) => {
        const current = getKickCurrentItem();
        const allItems = collectKickItems();
        const items = allItems.filter((item) => !current || item.key !== current.key);
        if (!items.length) return { success: false, errorCode: 'mediaErrorKickNavigationUnavailable', error: 'No other loaded Kick VOD, clip, or channel cards were found on this page. Open a channel Videos/Clips tab or Kick Browse, then load more cards.' };
        let chosen = null;
        if (direction === 'next' && readKickShuffle()) {
          let recent = [];
          try { recent = JSON.parse(readShuffleStorage('vcpKickShuffleRecent') || '[]').filter((key) => typeof key === 'string').slice(-15); } catch (_) {}
          const pool = items.filter((item) => !recent.includes(item.key));
          const source = pool.length ? pool : items;
          chosen = source[Math.floor(Math.random() * source.length)];
          try { writeShuffleStorage('vcpKickShuffleRecent', JSON.stringify([...recent.filter((key) => key !== chosen.key), chosen.key].slice(-15))); } catch (_) {}
        } else {
          const currentIndex = current ? allItems.findIndex((item) => item.key === current.key) : -1;
          if (currentIndex >= 0 && allItems.length > 1) chosen = allItems[(currentIndex + (direction === 'next' ? 1 : -1) + allItems.length) % allItems.length];
          else chosen = direction === 'next' ? items[0] : items[items.length - 1];
        }
        if (!chosen?.href || chosen.href === location.href) return { success: false, errorCode: 'mediaErrorKickNavigationUnavailable', error: 'Kick could not find a different loaded item. Open a Videos/Clips page or load more cards.' };
        const before = location.href;
        try { chosen.link?.click(); } catch (_) {}
        for (let attempt = 0; attempt < 12; attempt += 1) { await pauseFor(100); if (location.href !== before) return { ...kickStatus(), navigationStarted: true, navigationMethod: 'kick-card-click' }; }
        try { location.assign(chosen.href); return { ...kickStatus(), navigationStarted: true, navigationMethod: 'kick-card-navigation' }; }
        catch (_) { return { success: false, errorCode: 'mediaErrorKickNavigationUnavailable', error: 'Kick did not open the selected video or channel.' }; }
      };
      const handleKickCommand = async (kickCommand) => {
        if (kickCommand === 'status') {
          if (readKickRepeat() && isKickVodOrClip()) ensureKickRepeat(true);
          else if (readKickRepeat() && !isKickVodOrClip()) { writeKickRepeat(false); ensureKickRepeat(false); }
          return kickStatus();
        }
        if (kickCommand === 'toggle') {
          const video = findKickActiveVideo();
          if (!video) return { success: false, errorCode: 'mediaErrorKickPlayerUnavailable', error: 'Kick player video has not loaded. Start a live stream, VOD, or clip first.' };
          const before = !video.paused;
          const root = video.closest?.('#video-player, [data-testid*="player" i], [class*="player-container" i], [class*="video-player" i]') || video.parentElement || document;
          const button = findButton(['[data-testid*="play-pause" i]', 'button[aria-label*="pause" i]', 'button[aria-label*="play" i]', 'button[title*="pause" i]', 'button[title*="play" i]'], root);
          try {
            if (button) button.click();
            else if (video.paused) await video.play();
            else video.pause();
          } catch (_) { return { success: false, errorCode: 'mediaErrorKickPlayerUnavailable', error: 'Kick did not accept the playback command. Use the player controls on the site.' }; }
          for (let attempt = 0; attempt < 12; attempt += 1) { await pauseFor(80); if ((!video.paused) !== before) return kickStatus(); }
          return { success: false, errorCode: 'mediaErrorKickPlayerUnavailable', error: 'Kick did not confirm the Play/Pause change.' };
        }
        if (kickCommand === 'seekBackward' || kickCommand === 'seekForward' || kickCommand === 'seekTo') {
          const delta = kickCommand === 'seekTo' ? 0 : (kickCommand === 'seekBackward' ? -10 : 10);
          if (!Number.isFinite(delta) || (kickCommand === 'seekTo' && !Number.isFinite(Number(requestedSeekTime)))) {
            return { success: false, errorCode: 'mediaErrorKickSeekUnavailable', error: 'Kick has not exposed a valid playback position yet.' };
          }
          const result = await seekKickBySeconds(delta, kickCommand === 'seekTo' ? requestedSeekTime : null);
          return result.success ? { ...kickStatus(), ...result, seekSeconds: kickCommand === 'seekTo' ? null : delta } : result;
        }
        if (kickCommand === 'previous' || kickCommand === 'next') return navigateKickItem(kickCommand);
        if (kickCommand === 'shuffle') {
          const enabled = !readKickShuffle();
          writeKickShuffle(enabled);
          if (!enabled) { try { removeShuffleStorage('vcpKickShuffleRecent'); } catch (_) {} }
          return kickStatus();
        }
        if (kickCommand === 'repeat') {
          const enabled = !readKickRepeat();
          if (enabled && !isKickVodOrClip()) return { success: false, errorCode: 'mediaErrorKickRepeatLiveUnavailable', error: 'Repeat is available for Kick VODs and clips, not for a live stream.' };
          if (enabled && !findKickActiveVideo()) return { success: false, errorCode: 'mediaErrorKickPlayerUnavailable', error: 'Kick has not loaded the VOD or clip player yet.' };
          writeKickRepeat(enabled);
          const applied = ensureKickRepeat(enabled);
          if (enabled && !applied.applied) { writeKickRepeat(false); ensureKickRepeat(false); return { success: false, errorCode: 'mediaErrorKickRepeatUnavailable', error: 'Kick did not allow Repeat to be applied to this VOD or clip.' }; }
          return kickStatus();
        }
        return { success: false, errorCode: 'mediaErrorUnsupported', error: 'Unsupported Kick player command.' };
      };

      const twitchShuffleKey = 'vcpTwitchShuffleEnabled';
      const twitchRepeatKey = 'vcpTwitchRepeatEnabled';
      const readTwitchShuffle = () => {
        try { return sessionStorage.getItem(twitchShuffleKey) === '1'; } catch (_) { return false; }
      };
      const writeTwitchShuffle = (enabled) => {
        try { sessionStorage.setItem(twitchShuffleKey, enabled ? '1' : '0'); } catch (_) {}
      };
      const readTwitchRepeat = () => {
        try { return sessionStorage.getItem(twitchRepeatKey) === '1'; } catch (_) { return false; }
      };
      const writeTwitchRepeat = (enabled) => {
        try { sessionStorage.setItem(twitchRepeatKey, enabled ? '1' : '0'); } catch (_) {}
      };
      const twitchRouteItem = (value) => {
        try {
          const url = new URL(value || '', location.href);
          if (url.origin !== location.origin) return null;
          const path = url.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
          let match = path.match(/^\/videos\/(\d+)/i);
          if (match) return { key: `video:${match[1]}`, kind: 'video', href: url.href };
          match = path.match(/^\/([^/]+)\/clip\/([A-Za-z0-9_-]+)/i);
          if (match) return { key: `clip:${match[2]}`, kind: 'clip', href: url.href };
          match = path.match(/^\/clip\/([A-Za-z0-9_-]+)/i);
          if (match) return { key: `clip:${match[1]}`, kind: 'clip', href: url.href };
          const segments = path.split('/').filter(Boolean);
          // Channel tabs are the same channel item for navigation purposes.
          // This lets the collector find VOD/clip cards on /<channel>/videos
          // without treating the tab itself as a separate playlist entry.
          if (segments.length >= 2 && /^(videos|clips|collections|schedule|about|home)$/i.test(segments[1]) && /^[A-Za-z0-9_]{2,40}$/.test(segments[0])) {
            return { key: `channel:${segments[0].toLowerCase()}`, kind: 'channel', href: `${url.origin}/${segments[0]}` };
          }
          if (segments.length === 1 && !/^(directory|videos|clip|collections|category|settings|login|signup|wallet|inventory|subscriptions|turbo|store|downloads|jobs|p)$/i.test(segments[0])) {
            return { key: `channel:${segments[0].toLowerCase()}`, kind: 'channel', href: url.href };
          }
          return null;
        } catch (_) { return null; }
      };
      const getTwitchCurrentItem = () => twitchRouteItem(location.href);
      const collectTwitchItems = () => {
        if (!isTwitch) return [];
        // Twitch renders VODs, clips and channels in several card variants.
        // Some cards are below the viewport, while others live in the followed /
        // recommended-channel sidebar. Collect every rendered card in the current
        // DOM; do not reject an item merely because the user has not scrolled to it.
        const selector = [
          'a[data-a-target="preview-card-image-link"]',
          'a[data-a-target*="preview-card"]',
          'a[data-a-target*="video-card"]',
          'a[data-a-target*="channel-card"]',
          'a[data-a-target*="side-nav"]',
          'a[data-a-target*="followed-channel"]',
          'a[data-a-target*="recommended-channel"]',
          'a[href*="/videos/"]',
          'a[href*="/clip/"]',
          '[data-a-target*="preview-card"] a[href]',
          '[data-a-target*="channel-card"] a[href]',
          '[data-a-target="side-nav-bar"] a[href]',
          '[data-a-target="side-nav-card"] a[href]',
          '[data-a-target*="side-nav"] a[href]',
          '[data-a-target*="followed-channel"] a[href]',
          '[data-a-target*="recommended-channel"] a[href]',
          '[data-test-selector*="card"] a[href]',
          'article a[href*="/videos/"]',
          'article a[href*="/clip/"]',
          'main a[href*="/videos/"]',
          'main a[href*="/clip/"]'
        ].join(',');
        const found = new Map();
        let anchors = [];
        try { anchors = Array.from(document.querySelectorAll(selector)); } catch (_) {}
        for (const anchor of anchors) {
          if (!anchor || !anchor.href) continue;
          const item = twitchRouteItem(anchor.href);
          if (!item) continue;
          const sideNav = anchor.closest?.('[data-a-target="side-nav-bar"], [data-a-target="side-nav-card"], [data-a-target*="side-nav"], [data-a-target*="followed-channel"], [data-a-target*="recommended-channel"], [class*="side-nav"]');
          const chat = anchor.closest?.('[data-a-target*="chat"], [data-test-selector*="chat"], [class*="chat-room"], [class*="chat-input"]');
          if (chat) continue;
          if (anchor.closest?.('header, footer') || (anchor.closest?.('nav') && !sideNav)) continue;
          const card = anchor.closest?.([
            '[data-a-target*="preview-card"]', '[data-a-target*="video-card"]',
            '[data-a-target*="channel-card"]', '[data-test-selector*="card"]',
            '[data-a-target*="card"]', 'article', '[class*="preview-card"]',
            '[class*="video-card"]', '[class*="channel-card"]', '[class*="stream-card"]'
          ].join(', '));
          // Channel links are valid only when part of an actual card or Twitch's
          // side navigation. This avoids picking up generic profile/menu links.
          if (item.kind === 'channel' && !card && !sideNav) continue;
          // Ignore empty/hidden shells, but allow cards rendered below the fold.
          let measured = null;
          try { measured = (card || anchor).getBoundingClientRect?.() || null; } catch (_) {}
          if (measured && (measured.width < 20 || measured.height < 16)) continue;
          let styleVisible = true;
          try {
            const node = card || anchor;
            const style = getComputedStyle(node);
            styleVisible = style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || 1) > 0;
          } catch (_) {}
          if (!styleVisible) continue;
          const link = anchor.matches?.('a') ? anchor : anchor.querySelector?.('a[href]');
          if (!link?.href) continue;
          item.href = new URL(link.href, location.href).href;
          item.link = link;
          item.card = card || sideNav || anchor;
          // Keep DOM order, but prefer a card's primary title/image link if
          // multiple nested anchors identify the same item.
          const previous = found.get(item.key);
          if (!previous || (!previous.card && item.card)) found.set(item.key, item);
        }
        return Array.from(found.values());
      };
      const isTwitchVodOrClip = () => {
        const path = String(location.pathname || '');
        return /^\/videos\/\d+/i.test(path) || /^\/[^/]+\/clip\//i.test(path) || /^\/clip\//i.test(path);
      };
      const ensureTwitchRepeat = (enabled) => {
        // Twitch updates a large part of its SPA DOM continuously (chat, playback
        // controls, recommendations). A document-wide MutationObserver that scans
        // every <video> on each mutation can create a heavy feedback loop. Repeat
        // is therefore event-driven: apply only when a media element is activated.
        const runtimeVersion = 2;
        let runtime = window.__vcpTwitchRepeatRuntime;
        if (!runtime || runtime.version !== runtimeVersion) {
          // Clean up listeners/observer left by the previous implementation before
          // installing the lightweight event-driven controller.
          try { window.__vcpTwitchRepeatObserver?.disconnect(); } catch (_) {}
          const oldMediaHandler = window.__vcpTwitchRepeatMediaHandler;
          if (oldMediaHandler) {
            ['loadedmetadata', 'loadeddata', 'durationchange', 'play'].forEach((type) => {
              try { document.removeEventListener(type, oldMediaHandler, true); } catch (_) {}
            });
          }
          const oldEndedHandler = window.__vcpTwitchRepeatEndedHandler;
          if (oldEndedHandler) {
            try { document.removeEventListener('ended', oldEndedHandler, true); } catch (_) {}
          }
          const oldOriginals = window.__vcpTwitchRepeatOriginals;
          if (oldOriginals instanceof Map) {
            oldOriginals.forEach((state, node) => {
              try { if (node && node.isConnected !== false) node.loop = Boolean(state.loop); } catch (_) {}
            });
            oldOriginals.clear();
          }
          window.__vcpTwitchRepeatObserver = null;
          window.__vcpTwitchRepeatMediaHandler = null;
          window.__vcpTwitchRepeatEndedHandler = null;
          runtime = {
            version: runtimeVersion,
            enabled: false,
            originals: new Map(),
            mediaHandler: null,
            applyToVideo: null,
            isValidPage: null
          };
          window.__vcpTwitchRepeatRuntime = runtime;
        }

        // Refresh closures on every command injection while retaining a single set
        // of document listeners for the lifetime of the Twitch page.
        runtime.isValidPage = () => Boolean(isTwitch && isTwitchVodOrClip());
        runtime.applyToVideo = (node) => {
          if (!node || String(node.tagName || '').toLowerCase() !== 'video' || node.isConnected === false) return null;
          if (!runtime.originals.has(node)) runtime.originals.set(node, { loop: Boolean(node.loop) });
          try {
            // Use the native media loop flag only. Do not separately mutate the
            // loop attribute, seek to zero, or call play() from an ended handler:
            // the browser's native loop handles the boundary without fighting
            // Twitch's own playback state machine.
            if (node.loop !== true) node.loop = true;
          } catch (_) { return null; }
          // Drop detached video nodes so long Twitch sessions do not retain them.
          runtime.originals.forEach((state, savedNode) => {
            if (savedNode !== node && savedNode?.isConnected === false) runtime.originals.delete(savedNode);
          });
          return node.loop === true ? node : null;
        };

        if (enabled) {
          runtime.enabled = true;
          if (!runtime.mediaHandler) {
            const mediaHandler = (event) => {
              const node = event?.target;
              if (!runtime.enabled || !readTwitchRepeat() || !runtime.isValidPage?.()) return;
              if (node && String(node.tagName || '').toLowerCase() === 'video') {
                runtime.applyToVideo?.(node);
              }
            };
            runtime.mediaHandler = mediaHandler;
            // Media events are captured at document level because they do not
            // bubble consistently and Twitch may replace its <video> node.
            ['loadedmetadata', 'loadeddata', 'durationchange', 'play', 'playing'].forEach((type) => {
              document.addEventListener(type, mediaHandler, true);
            });
          }
          const active = findTwitchActiveVideo();
          const applied = runtime.applyToVideo(active);
          return { success: true, applied: Boolean(applied && applied.loop), pending: !active };
        }

        runtime.enabled = false;
        if (runtime.mediaHandler) {
          ['loadedmetadata', 'loadeddata', 'durationchange', 'play', 'playing'].forEach((type) => {
            try { document.removeEventListener(type, runtime.mediaHandler, true); } catch (_) {}
          });
          runtime.mediaHandler = null;
        }
        runtime.originals.forEach((state, node) => {
          try {
            if (node && node.isConnected !== false && node.loop !== Boolean(state.loop)) node.loop = Boolean(state.loop);
          } catch (_) {}
        });
        runtime.originals.clear();
        return { success: true, applied: false };
      };
      const seekTwitchBySeconds = async (deltaSeconds, absoluteTargetTime = null) => {
        let video = findTwitchActiveVideo();
        for (let attempt = 0; !video && attempt < 15; attempt += 1) {
          await pauseFor(120);
          video = findTwitchActiveVideo();
        }
        if (!video) return { success: false, errorCode: 'mediaErrorSeekUnavailableTwitch', error: 'Twitch player video is not ready yet. Start playback and try again.' };
        for (let attempt = 0; video.readyState < 1 && attempt < 15; attempt += 1) await pauseFor(120);
        const current = Number(video.currentTime);
        if (!Number.isFinite(current) || current < 0) return { success: false, errorCode: 'mediaErrorSeekUnavailableTwitch', error: 'Twitch has not exposed the current playback position yet.' };
        const duration = Number(video.duration);
        let minTime = 0;
        let maxTime = Number.isFinite(duration) && duration > 0 ? duration : NaN;
        if (!Number.isFinite(maxTime)) {
          let ranges = null;
          try { ranges = video.seekable; } catch (_) {}
          if (!ranges || ranges.length < 1) {
            return { success: false, errorCode: 'mediaErrorTwitchLiveSeekUnavailable', error: 'Twitch LIVE rewind is available only when Stream Rewind/DVR is enabled for this channel and your account is eligible. VODs and clips can be seeked normally.' };
          }
          let rangeIndex = ranges.length - 1;
          for (let index = 0; index < ranges.length; index += 1) {
            const start = Number(ranges.start(index));
            const end = Number(ranges.end(index));
            if (current >= start - 0.5 && current <= end + 0.5) { rangeIndex = index; break; }
          }
          minTime = Number(ranges.start(rangeIndex));
          maxTime = Number(ranges.end(rangeIndex));
        }
        if (!Number.isFinite(maxTime) || maxTime <= minTime) return { success: false, errorCode: 'mediaErrorSeekUnavailableTwitch', error: 'Twitch has not exposed a seekable timeline for this video yet.' };
        const requested = resolveMediaSeekTarget(current, deltaSeconds, minTime, maxTime, absoluteTargetTime);
        if (!Number.isFinite(requested)) return { success: false, errorCode: 'mediaErrorSeekUnavailableTwitch', error: 'The requested Twitch position is outside the available timeline.' };
        if (Math.abs(requested - current) < 0.05) return { success: true, currentTime: requested, previousTime: current, duration: Number.isFinite(duration) ? duration : null, atBoundary: true };
        try { video.currentTime = requested; } catch (_) {
          return { success: false, errorCode: 'mediaErrorSeekUnavailableTwitch', error: 'Twitch rejected the seek request. Use the seek bar on the site.' };
        }
        for (let attempt = 0; attempt < 8; attempt += 1) {
          await pauseFor(75);
          const observed = Number(video.currentTime);
          if (Number.isFinite(observed) && Math.abs(observed - requested) <= 1.5) {
            return { success: true, currentTime: observed, previousTime: current, duration: Number.isFinite(duration) ? duration : null, method: 'twitch-video-currentTime' };
          }
        }
        return { success: false, errorCode: 'mediaErrorSeekUnavailableTwitch', error: 'Twitch did not confirm the playback position change. The current stream may not allow seeking.' };
      };
      const twitchStatus = () => {
        const active = findTwitchActiveVideo();
        const repeatEnabled = readTwitchRepeat() && isTwitchVodOrClip();
        return {
          success: true,
          playing: Boolean(active && !active.paused && !active.ended),
          shuffle: readTwitchShuffle(),
          shuffleMode: readTwitchShuffle() ? 'shuffle' : 'off',
          repeat: repeatEnabled,
          repeatMode: repeatEnabled ? 'track' : 'off',
          platform: 'twitch',
          live: !isTwitchVodOrClip(),
          ...readMediaTimeline(active)
        };
      };
      const navigateTwitchItem = async (direction) => {
        const current = getTwitchCurrentItem();
        const items = collectTwitchItems().filter((item) => !current || item.key !== current.key);
        if (items.length < 1) return { success: false, errorCode: 'mediaErrorTwitchNavigationUnavailable', error: 'No other loaded Twitch video, clip, or channel cards were found on this page. Scroll the page to load more items, or open a channel Videos tab or Twitch Browse page.' };
        let chosen = null;
        if (direction === 'next' && readTwitchShuffle()) {
          let recent = [];
          try { recent = JSON.parse(sessionStorage.getItem('vcpTwitchShuffleRecent') || '[]').filter((key) => typeof key === 'string').slice(-15); } catch (_) {}
          const pool = items.filter((item) => !recent.includes(item.key));
          const source = pool.length ? pool : items;
          chosen = source[Math.floor(Math.random() * source.length)];
          try { sessionStorage.setItem('vcpTwitchShuffleRecent', JSON.stringify([...recent.filter((key) => key !== chosen.key), chosen.key].slice(-15))); } catch (_) {}
        } else {
          const allItems = collectTwitchItems();
          const currentIndex = current ? allItems.findIndex((item) => item.key === current.key) : -1;
          if (currentIndex >= 0 && allItems.length > 1) {
            const targetIndex = (currentIndex + (direction === 'next' ? 1 : -1) + allItems.length) % allItems.length;
            chosen = allItems[targetIndex];
          } else {
            chosen = direction === 'next' ? items[0] : items[items.length - 1];
          }
        }
        if (!chosen?.href || chosen.href === location.href) return { success: false, errorCode: 'mediaErrorTwitchNavigationUnavailable', error: 'Twitch could not find a different loaded item on this page. Scroll to load more cards or open a Videos/Browse page.' };
        const beforeHref = location.href;
        try { chosen.link?.click(); } catch (_) {}
        for (let attempt = 0; attempt < 10; attempt += 1) {
          await pauseFor(100);
          if (location.href !== beforeHref) return { ...twitchStatus(), navigationStarted: true, navigationMethod: 'twitch-card-click' };
        }
        try {
          location.assign(chosen.href);
          return { ...twitchStatus(), navigationStarted: true, navigationMethod: 'twitch-card-navigation' };
        } catch (_) {
          return { success: false, errorCode: 'mediaErrorTwitchNavigationUnavailable', error: 'Twitch did not open the selected video or channel.' };
        }
      };
      const handleTwitchCommand = async (twitchCommand) => {
        if (twitchCommand === 'status') {
          if (readTwitchRepeat() && isTwitchVodOrClip()) ensureTwitchRepeat(true);
          else if (readTwitchRepeat() && !isTwitchVodOrClip()) {
            writeTwitchRepeat(false);
            ensureTwitchRepeat(false);
          }
          return twitchStatus();
        }
        if (twitchCommand === 'toggle') {
          const video = findTwitchActiveVideo();
          if (!video) return { success: false, errorCode: 'mediaErrorTwitchPlayerUnavailable', error: 'Twitch video player has not loaded. Start a stream or VOD first.' };
          const before = !video.paused;
          const button = findButton(['[data-a-target="player-play-pause-button"]', 'button[aria-label*="pause" i]', 'button[aria-label*="play" i]'], document.querySelector('[data-a-target="video-player"]') || document);
          try {
            if (button) button.click();
            else if (video.paused) await video.play();
            else video.pause();
          } catch (_) { return { success: false, errorCode: 'mediaErrorTwitchPlayerUnavailable', error: 'Twitch did not accept the playback command. Use the site player controls.' }; }
          for (let attempt = 0; attempt < 8; attempt += 1) {
            await pauseFor(75);
            if ((!video.paused) !== before) return twitchStatus();
          }
          return { success: false, errorCode: 'mediaErrorTwitchPlayerUnavailable', error: 'Twitch did not confirm the play/pause change.' };
        }
        if (twitchCommand === 'seekBackward' || twitchCommand === 'seekForward' || twitchCommand === 'seekTo') {
          const delta = twitchCommand === 'seekTo' ? 0 : (twitchCommand === 'seekBackward' ? -10 : 10);
          if (!Number.isFinite(delta) || (twitchCommand === 'seekTo' && !Number.isFinite(Number(requestedSeekTime)))) {
            return { success: false, errorCode: 'mediaErrorSeekUnavailableTwitch', error: 'Twitch has not exposed a valid playback position yet.' };
          }
          const result = await seekTwitchBySeconds(delta, twitchCommand === 'seekTo' ? requestedSeekTime : null);
          return result.success ? { ...twitchStatus(), ...result, seekSeconds: twitchCommand === 'seekTo' ? null : delta } : result;
        }
        if (twitchCommand === 'previous' || twitchCommand === 'next') return navigateTwitchItem(twitchCommand);
        if (twitchCommand === 'shuffle') {
          const enabled = !readTwitchShuffle();
          writeTwitchShuffle(enabled);
          if (!enabled) { try { sessionStorage.removeItem('vcpTwitchShuffleRecent'); } catch (_) {} }
          return twitchStatus();
        }
        if (twitchCommand === 'repeat') {
          const enabled = !readTwitchRepeat();
          if (enabled && !isTwitchVodOrClip()) {
            return { success: false, errorCode: 'mediaErrorTwitchRepeatLiveUnavailable', error: 'Repeat is available for Twitch VODs and clips, not for live streams. Open a recording or clip to repeat it.' };
          }
          if (enabled && !findTwitchActiveVideo()) return { success: false, errorCode: 'mediaErrorTwitchPlayerUnavailable', error: 'Twitch has not loaded the VOD or clip player yet.' };
          writeTwitchRepeat(enabled);
          const repeatResult = ensureTwitchRepeat(enabled);
          if (enabled && !repeatResult.applied) {
            writeTwitchRepeat(false);
            ensureTwitchRepeat(false);
            return { success: false, errorCode: 'mediaErrorTwitchRepeatUnavailable', error: 'Twitch did not allow Repeat to be applied to this VOD or clip.' };
          }
          return twitchStatus();
        }
        return { success: false, errorCode: 'mediaErrorUnsupported', error: 'Unsupported Twitch player command.' };
      };

      if (isKick) return handleKickCommand(command);
      if (isTwitch) return handleTwitchCommand(command);

      if (command === 'seekBackward' || command === 'seekForward' || command === 'seekTo') {
        let deltaSeconds = command === 'seekBackward' ? -10 : (command === 'seekForward' ? 10 : NaN);
        if (command === 'seekTo') {
          if (!Number.isFinite(Number(requestedSeekTime))) {
            return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The requested playback position is invalid.' };
          }
          // SoundCloud and TikTok resolve their active media node at command
          // time. Let those adapters validate the latest timeline and clamp the
          // absolute thumb target themselves instead of deriving a stale delta
          // from a possibly replaced video/audio element.
          if (isSoundCloud || isTikTok) deltaSeconds = 0;
          else {
            const timeline = readMediaTimeline(media);
            if (!timeline.timelineAvailable) {
              return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The current player has not exposed a seekable timeline.' };
            }
            const target = Math.max(timeline.seekStart, Math.min(timeline.seekEnd, Number(requestedSeekTime)));
            deltaSeconds = target - timeline.currentTime;
          }
        }
        if (!Number.isFinite(deltaSeconds)) return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The requested playback position is invalid.' };
        const exactTarget = command === 'seekTo' ? requestedSeekTime : null;
        const seekResult = isSpotify
          ? (command === 'seekTo' ? await seekSpotifyToTime(requestedSeekTime) : await seekSpotifyBySeconds(deltaSeconds))
          : (isSoundCloud
            ? await seekSoundCloudBySeconds(deltaSeconds, exactTarget)
            : (isTikTok ? await seekTikTokVideoBySeconds(deltaSeconds, exactTarget) : await seekMediaBySeconds(deltaSeconds, null, exactTarget)));
        if (!seekResult.success) return seekResult;
        return {
          success: true,
          playing: Boolean(media && !media.paused && !media.ended),
          seekSeconds: command === 'seekTo' ? null : deltaSeconds,
          currentTime: seekResult.currentTime,
          duration: seekResult.duration,
          seekMethod: seekResult.method || 'media',
          platform: isTikTok ? 'tiktok' : (isSpotify ? 'spotify' : (isSoundCloud ? 'soundcloud' : (isYouTubeMusic ? 'youtubeMusic' : 'youtube')))
        };
      }

      if (isTikTok && (command === 'previous' || command === 'next')) {
        return navigateTikTokFeed(command);
      }

      // SoundCloud has a dedicated bottom transport bar. Keep all transport
      // discovery scoped to that bar, except Shuffle: SoundCloud places its
      // Shuffle action on playlist/Likes headers rather than in the bottom bar.
      // The selectors below prefer stable SoundCloud class hooks and then use
      // accessible labels as a fallback for refreshed layouts.
      if (host === 'soundcloud.com' || host === 'www.soundcloud.com' || host === 'm.soundcloud.com') {
        const soundCloudRoot = document.querySelector('.playControls') ||
          document.querySelector('.playControls__inner') ||
          document.querySelector('[data-testid="playback-controls"]') ||
          document.querySelector('.playbackSoundBadge');
        const soundCloudFind = (selectors, pattern, allowDocumentFallback = false) => {
          const scopes = soundCloudRoot ? [soundCloudRoot] : [];
          if (allowDocumentFallback) scopes.push(document);
          for (const scope of scopes) {
            const bySelector = findButton(selectors, scope);
            if (bySelector) return bySelector;
            if (pattern) {
              const candidates = Array.from(scope.querySelectorAll('button,[role="button"],a,[tabindex="0"]'));
              const match = candidates.map(toClickable).find((node) => isUsableButton(node) && pattern.test(labelOfSoundCloud(node)));
              if (match) return match;
            }
          }
          return null;
        };
        const labelOfSoundCloud = (node) => [
          node?.getAttribute?.('aria-label'), node?.getAttribute?.('title'),
          node?.getAttribute?.('data-testid'), node?.getAttribute?.('data-tooltip-text'),
          node?.innerText, node?.textContent
        ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().toLowerCase();
        const soundCloudPlayButton = soundCloudFind(
          ['.playControl', '[data-testid*="playpause" i]', 'button[aria-label*="play" i]', 'button[aria-label*="pause" i]'],
          /\b(play|pause)\b|воспроизвест|пауза|відтвор|призупин/i
        );
        const soundCloudPreviousButton = soundCloudFind(
          ['.skipControl__previous', 'button[aria-label*="previous" i]', '[data-testid*="previous" i]'],
          /previous|prev\b|skip back|предыдущ|поперед/i
        );
        const soundCloudNextButton = soundCloudFind(
          ['.skipControl__next', 'button[aria-label*="next" i]', '[data-testid*="next" i]'],
          /next|skip forward|следующ|наступн/i
        );
        const soundCloudShuffleButton = soundCloudFind(
          ['.shuffleControl', 'button[aria-label*="shuffle" i]', '[data-testid*="shuffle" i]'],
          /shuffle|random|перемеш|переміш/i,
          true
        );
        const soundCloudRepeatButton = soundCloudFind(
          ['.repeatControl', 'button[aria-label*="repeat" i]', '[data-testid*="repeat" i]'],
          /repeat|повтор/i
        );
        const soundCloudAudio = Array.from(document.querySelectorAll('audio'))
          .filter((node) => node && typeof node.paused === 'boolean');
        const activeSoundCloudAudio = soundCloudAudio.find((node) => !node.paused && !node.ended) ||
          soundCloudAudio.find((node) => node.readyState >= 2 && (node.currentSrc || node.src)) ||
          soundCloudAudio[0] || null;
        const soundCloudClassText = (node) => [
          typeof node?.className === 'string' ? node.className : node?.getAttribute?.('class'),
          typeof node?.parentElement?.className === 'string' ? node.parentElement.className : node?.parentElement?.getAttribute?.('class')
        ].filter(Boolean).join(' ').toLowerCase();
        const soundCloudPlaying = () => {
          if (activeSoundCloudAudio) return !activeSoundCloudAudio.paused && !activeSoundCloudAudio.ended;
          const label = labelOfSoundCloud(soundCloudPlayButton);
          const classes = soundCloudClassText(soundCloudPlayButton);
          if (/\bpause\b|пауза|призупин/i.test(label) || /sc-button-pause|m-playing|is-playing/.test(classes)) return true;
          if (/\bplay\b|воспроизвест|відтвор/i.test(label) || /sc-button-play/.test(classes)) return false;
          return false;
        };
        const soundCloudShuffleMode = () => {
          if (!soundCloudShuffleButton) return 'off';
          const classes = soundCloudClassText(soundCloudShuffleButton);
          if (/m-shuffling|shuffle-active|is-active/.test(classes) || soundCloudShuffleButton.getAttribute('aria-pressed') === 'true') return 'shuffle';
          return 'off';
        };
        const soundCloudRepeatMode = () => {
          if (!soundCloudRepeatButton) return 'off';
          const classes = soundCloudClassText(soundCloudRepeatButton);
          if (/\bm-one\b/.test(classes)) return 'track';
          if (/\bm-all\b/.test(classes)) return 'context';
          if (/\bm-none\b/.test(classes)) return 'off';
          if (soundCloudRepeatButton.getAttribute('aria-pressed') === 'true') return 'track';
          return 'off';
        };
        const waitForSoundCloudState = async (reader, previous, timeoutMs = 1000) => {
          const attempts = Math.ceil(timeoutMs / 80);
          for (let attempt = 0; attempt < attempts; attempt += 1) {
            await pauseFor(80);
            const current = reader();
            if (current !== previous) return current;
          }
          return reader();
        };
        const soundCloudStatus = () => ({
          success: true,
          playing: soundCloudPlaying(),
          shuffle: soundCloudShuffleMode() !== 'off',
          shuffleMode: soundCloudShuffleMode(),
          repeat: soundCloudRepeatMode() !== 'off',
          repeatMode: soundCloudRepeatMode(),
          platform: 'soundcloud',
          ...readMediaTimeline(activeSoundCloudAudio)
        });

        if (command === 'status') return soundCloudStatus();
        if (command === 'toggle') {
          const before = soundCloudPlaying();
          if (soundCloudPlayButton) {
            soundCloudPlayButton.click();
          } else if (activeSoundCloudAudio) {
            try {
              if (activeSoundCloudAudio.paused) await activeSoundCloudAudio.play();
              else activeSoundCloudAudio.pause();
            } catch (_) {
              return { success: false, errorCode: 'mediaErrorControlUnavailable', error: 'SoundCloud playback could not be changed. Use the player controls on the page.' };
            }
          } else {
            return { success: false, errorCode: 'mediaErrorControlUnavailable', error: 'SoundCloud player controls are not available. Start a track on SoundCloud first.' };
          }
          const observed = await waitForSoundCloudState(soundCloudPlaying, before, 900);
          if (observed === before) {
            return { success: false, errorCode: 'mediaErrorPlaybackNotChanged', error: 'SoundCloud playback did not change. Use the player controls on the page.' };
          }
          return soundCloudStatus();
        }
        if (command === 'previous' || command === 'next') {
          const control = command === 'previous' ? soundCloudPreviousButton : soundCloudNextButton;
          if (!control) {
            const message = command === 'previous'
              ? 'SoundCloud Previous is available only when a playlist or queue has a previous track.'
              : 'SoundCloud Next is available only when another track is present in the current playlist or queue.';
            return { success: false, errorCode: command === 'previous' ? 'mediaErrorPreviousUnavailable' : 'mediaErrorNextUnavailableSoundCloud', error: message };
          }
          control.click();
          await pauseFor(180);
          return soundCloudStatus();
        }
        if (command === 'shuffle') {
          if (!soundCloudShuffleButton) {
            return { success: false, errorCode: 'mediaErrorShuffleUnavailable', error: 'SoundCloud Shuffle is available on Likes and playlist pages. Open a playlist or Likes first.' };
          }
          const before = soundCloudShuffleMode();
          soundCloudShuffleButton.click();
          const observed = await waitForSoundCloudState(soundCloudShuffleMode, before, 1000);
          if (observed === before) {
            return { success: false, errorCode: 'mediaErrorShuffleNotChangedSoundCloud', error: 'SoundCloud did not confirm a Shuffle state change.' };
          }
          return { success: true, playing: soundCloudPlaying(), shuffle: observed !== 'off', shuffleMode: observed, repeat: soundCloudRepeatMode() !== 'off', repeatMode: soundCloudRepeatMode(), platform: 'soundcloud' };
        }
        if (command === 'repeat') {
          if (!soundCloudRepeatButton) {
            return { success: false, errorCode: 'mediaErrorRepeatUnavailable', error: 'SoundCloud Repeat is not available until the bottom player has loaded a track.' };
          }
          const before = soundCloudRepeatMode();
          soundCloudRepeatButton.click();
          const observed = await waitForSoundCloudState(soundCloudRepeatMode, before, 1000);
          if (observed === before) {
            return { success: false, errorCode: 'mediaErrorRepeatNotChanged', error: 'SoundCloud did not confirm a Repeat state change.' };
          }
          return { success: true, playing: soundCloudPlaying(), shuffle: soundCloudShuffleMode() !== 'off', shuffleMode: soundCloudShuffleMode(), repeat: observed !== 'off', repeatMode: observed, platform: 'soundcloud' };
        }
        return { success: false, errorCode: 'mediaErrorUnsupported', error: 'Unsupported SoundCloud command.' };
      }

      // Spotify has many controls named Shuffle on playlist pages. Always anchor
      // discovery to the actual Now Playing bar; never fall back to document-wide
      // selectors, which can click the large playlist-page Smart Shuffle button.
      const findSpotifyNowPlayingRoot = () => {
        if (!isSpotify) return null;
        const exactBar = document.querySelector('footer [data-testid="now-playing-bar"]') ||
          document.querySelector('[data-testid="now-playing-bar"]');
        if (exactBar) return exactBar;

        // Older layouts omit the now-playing-bar test id but keep the transport
        // controls inside the footer.
        const footer = document.querySelector('footer');
        if (footer && footer.querySelector('[data-testid="control-button-playpause"]')) return footer;

        // Last resort: derive the smallest visible ancestor containing the three
        // transport anchors. Reject page-level playlist controls outside the bar.
        const playButtons = Array.from(document.querySelectorAll('[data-testid="control-button-playpause"]'));
        for (const playButton of playButtons) {
          if (!isUsableButton(playButton)) continue;
          const rect = playButton.getBoundingClientRect?.();
          const nearViewportBottom = !rect || rect.top >= (window.innerHeight || 0) * 0.45;
          let ancestor = playButton.parentElement;
          for (let depth = 0; ancestor && depth < 9; depth += 1, ancestor = ancestor.parentElement) {
            const hasPrevious = !!ancestor.querySelector('[data-testid="control-button-skip-back"]');
            const hasNext = !!ancestor.querySelector('[data-testid="control-button-skip-forward"]');
            if (hasPrevious && hasNext && nearViewportBottom) return ancestor;
          }
        }
        return null;
      };
      const waitForSpotifyNowPlayingRoot = async (timeoutMs = 1800) => {
        const immediate = findSpotifyNowPlayingRoot();
        if (immediate) return immediate;
        if (!isSpotify || typeof MutationObserver !== 'function' || !document.documentElement) return null;
        return new Promise((resolve) => {
          let finished = false;
          const observer = new MutationObserver(() => {
            const found = findSpotifyNowPlayingRoot();
            if (found) finish(found);
          });
          const finish = (value) => {
            if (finished) return;
            finished = true;
            observer.disconnect();
            clearTimeout(timer);
            resolve(value);
          };
          const timer = setTimeout(() => finish(findSpotifyNowPlayingRoot()), timeoutMs);
          observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-testid', 'aria-label'] });
        });
      };
      const spotifyNowPlayingBar = isSpotify ? await waitForSpotifyNowPlayingRoot() : null;
      const spotifyPlayerControls = isSpotify
        ? spotifyNowPlayingBar?.querySelector('[data-testid="player-controls"]') || spotifyNowPlayingBar
        : null;
      const playerScope = isSpotify
        ? spotifyPlayerControls || spotifyNowPlayingBar
        : document.querySelector('#movie_player') || document;
      // Spotify has shipped several Web Player layouts. Some versions put the
      // accessible name on the nested SVG rather than on the button itself, so
      // collect semantic labels from the control and its icon before matching.
      const labelOf = (node) => {
        if (!node) return '';
        const parts = [
          node.getAttribute?.('aria-label'), node.getAttribute?.('aria-description'),
          node.getAttribute?.('title'), node.getAttribute?.('data-testid'),
          node.getAttribute?.('data-tooltip-text'), node.getAttribute?.('data-tooltip'),
          node.getAttribute?.('data-encore-id'), node.innerText, node.textContent
        ];
        try {
          const descendants = Array.from(node.querySelectorAll?.('[aria-label],[aria-description],[title],[data-testid],[data-tooltip-text],[data-tooltip],[data-encore-id]') || []);
          for (const child of descendants.slice(0, 12)) {
            parts.push(child.getAttribute('aria-label'), child.getAttribute('aria-description'),
              child.getAttribute('title'), child.getAttribute('data-testid'),
              child.getAttribute('data-tooltip-text'), child.getAttribute('data-tooltip'),
              child.getAttribute('data-encore-id'));
          }
        } catch (_) {}
        return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      };
      const findByLabel = (pattern, scope = playerScope) => {
        let candidates = [];
        try {
          candidates = Array.from(scope.querySelectorAll('button,[role="button"],a,[tabindex="0"],[aria-label],[title],[data-testid]'));
        } catch (_) {}
        for (const found of candidates) {
          const candidate = toClickable(found);
          if (isUsableButton(candidate) && pattern.test(labelOf(candidate))) return candidate;
        }
        return null;
      };
      const findSpotifyControl = (selectors, pattern) => {
        if (!isSpotify) return null;
        // Deliberately limited to the verified Now Playing transport region.
        const liveBar = findSpotifyNowPlayingRoot();
        const liveControls = liveBar?.querySelector('[data-testid="player-controls"]') || liveBar;
        const scopes = [...new Set([liveControls, liveBar].filter(Boolean))];
        for (const scope of scopes) {
          const selected = findButton(selectors, scope);
          if (selected) return selected;
          const labelled = findByLabel(pattern, scope);
          if (labelled) return labelled;
        }
        return null;
      };
      const playPauseButton = isSpotify
        ? findSpotifyControl(
          ['[data-testid="control-button-playpause"]', '[data-testid*="playpause"]', 'button[aria-label*="Play"]', 'button[aria-label*="Pause"]'],
          /\b(play|pause)\b|воспроизвест|пауза|відтвор|призупин/i
        )
        : findButton(['#movie_player .ytp-play-button', '.ytp-play-button'], playerScope) ||
          findByLabel(/(^|[\s_-])(play|pause)([\s_-]|$)|воспроизвест|пауза|відтвор|призупин/i);
      const previousButton = isSpotify
        ? findSpotifyControl(['[data-testid="control-button-skip-back"]', '[data-testid*="skip-back"]'], /previous|prev\b|skip back|skip-back|предыдущ|поперед/i)
        : findButton(['#movie_player .ytp-prev-button', '.ytp-prev-button'], playerScope) || findByLabel(/previous|prev\b|skip back|skip-back|предыдущ|поперед/i);
      const nextButton = isSpotify
        ? findSpotifyControl(['[data-testid="control-button-skip-forward"]', '[data-testid*="skip-forward"]'], /next\b|skip forward|skip-forward|следующ|наступн/i)
        : findButton(['#movie_player .ytp-next-button', '.ytp-next-button'], playerScope) || findByLabel(/next\b|skip forward|skip-forward|следующ|наступн/i);
      const youtubePlaylistScope = document.querySelector('ytd-playlist-panel-renderer') || document.querySelector('#playlist') || document;
      const findSpotifyShuffleByTransportOrder = () => {
        if (!isSpotify) return null;
        // In the standard Spotify transport row the order is Shuffle, Previous,
        // Play/Pause, Next, Repeat. This is a fallback for builds that removed
        // the shuffle test id and put the label only in a tooltip rendered on hover.
        const roots = [...new Set([spotifyPlayerControls, spotifyNowPlayingBar].filter(Boolean))];
        for (const root of roots) {
          let foundButtons = [];
          try { foundButtons = Array.from(root.querySelectorAll('button,[role="button"]')); } catch (_) {}
          const buttons = [...new Set(foundButtons.map(toClickable).filter(isUsableButton))];
          const previousIndex = previousButton ? buttons.indexOf(previousButton) : -1;
          const playIndex = playPauseButton ? buttons.indexOf(playPauseButton) : -1;
          const nextIndex = nextButton ? buttons.indexOf(nextButton) : -1;
          if (previousIndex > 0 && playIndex === previousIndex + 1 && nextIndex === playIndex + 1) {
            const candidate = buttons[previousIndex - 1];
            const candidateLabel = labelOf(candidate).toLowerCase();
            if (!/previous|skip back|play|pause|next|skip forward|repeat|volume|lyrics|queue/i.test(candidateLabel)) return candidate;
          }
        }
        return null;
      };
      const shuffleButton = isSpotify
        ? (findSpotifyControl([
            '[data-testid="control-button-shuffle"]', '[data-testid*="shuffle" i]',
            'button[aria-label*="shuffle" i]', '[aria-label*="shuffle" i]',
            'button[title*="shuffle" i]', '[title*="shuffle" i]',
            '[data-tooltip-text*="shuffle" i]', '[data-tooltip*="shuffle" i]'
          ], /shuffle|random(?:ize|ise)?|случайн|перемеш|переміш/i) || findSpotifyShuffleByTransportOrder())
        : findButton(['#movie_player .ytp-shuffle-button', 'ytd-playlist-panel-renderer [aria-label*="Shuffle"]', '#playlist [aria-label*="Shuffle"]'], playerScope) ||
          findButton(['.ytp-shuffle-button', '[aria-label*="Shuffle"]', '[title*="Shuffle"]'], youtubePlaylistScope) || findByLabel(/shuffle|перемеш|переміш/i, youtubePlaylistScope);
      // Spotify re-renders its transport row after a Shuffle click. Never keep
      // reading a detached button: resolve the live control from the current DOM.
      const findSpotifyShuffleButtonFresh = () => {
        if (!isSpotify) return shuffleButton;
        const liveBar = findSpotifyNowPlayingRoot();
        if (!liveBar) return null;
        const liveControls = liveBar.querySelector('[data-testid="player-controls"]') || liveBar;
        const scopes = [...new Set([liveControls, liveBar].filter(Boolean))];
        const selectors = [
          '[data-testid="control-button-shuffle"]',
          '[data-testid*="shuffle" i]',
          'button[aria-label*="shuffle" i]', '[role="button"][aria-label*="shuffle" i]',
          'button[title*="shuffle" i]', '[title*="shuffle" i]',
          '[data-tooltip-text*="shuffle" i]', '[data-tooltip*="shuffle" i]'
        ];
        for (const scope of scopes) {
          const exact = findButton(selectors, scope);
          if (exact && /shuffle|smart[\s_-]*shuffle/i.test(labelOf(exact))) return exact;
          let candidates = [];
          try { candidates = Array.from(scope.querySelectorAll('button,[role="button"]')); } catch (_) {}
          const semantic = [...new Set(candidates.map(toClickable).filter(isUsableButton))]
            .find((candidate) => /shuffle|smart[\s_-]*shuffle/i.test(labelOf(candidate)) &&
              !/repeat|previous|skip back|next|skip forward|volume|lyrics|queue/i.test(labelOf(candidate)));
          if (semantic) return semantic;
        }

        // Structural fallback: Shuffle immediately precedes Previous in Spotify's
        // transport row. This runs only inside the verified Now Playing bar.
        let buttons = [];
        try { buttons = [...new Set(Array.from(liveControls.querySelectorAll('button,[role="button"]')).map(toClickable).filter(isUsableButton))]; } catch (_) {}
        const indexByTestId = (testId) => buttons.findIndex((button) =>
          button.getAttribute('data-testid') === testId ||
          !!button.querySelector?.(`[data-testid="${testId}"]`));
        const previousIndex = Math.max(indexByTestId('control-button-skip-back'),
          buttons.findIndex((button) => /previous|skip back|prev\b/i.test(labelOf(button))));
        const playIndex = Math.max(indexByTestId('control-button-playpause'),
          buttons.findIndex((button) => /play|pause/i.test(labelOf(button))));
        const nextIndex = Math.max(indexByTestId('control-button-skip-forward'),
          buttons.findIndex((button) => /next|skip forward/i.test(labelOf(button))));
        if (previousIndex > 0 && playIndex === previousIndex + 1 && nextIndex === playIndex + 1) {
          const candidate = buttons[previousIndex - 1];
          if (!/repeat|previous|skip back|play|pause|next|skip forward|volume|lyrics|queue/i.test(labelOf(candidate))) return candidate;
        }
        return null;
      };
      const getCurrentSpotifyShuffleButton = () => {
        const liveBar = findSpotifyNowPlayingRoot();
        const fresh = findSpotifyShuffleButtonFresh();
        if (fresh && fresh.isConnected !== false && liveBar?.contains?.(fresh)) return fresh;
        // A cached control is safe only while it still belongs to the current
        // Now Playing bar. Never click a detached or reparented playlist CTA.
        if (shuffleButton && shuffleButton.isConnected !== false && liveBar?.contains?.(shuffleButton)) return shuffleButton;
        return null;
      };

      const repeatButton = isSpotify
        ? findSpotifyControl(['[data-testid="control-button-repeat"]', '[data-testid*="repeat"]'], /repeat|повтор/i)
        : findButton(['#movie_player .ytp-loop-button', 'ytd-playlist-panel-renderer [aria-label*="Loop"]', '#playlist [aria-label*="Loop"]'], playerScope) ||
          findButton(['.ytp-loop-button', '[aria-label*="Loop"]', '[title*="Loop"]', '[aria-label*="Repeat"]'], youtubePlaylistScope) || findByLabel(/repeat|loop|повтор/i, youtubePlaylistScope);
      const getButtonLabel = (button) => String(button?.getAttribute('aria-label') || button?.getAttribute('title') || button?.getAttribute('data-tooltip-text') || '').toLowerCase();
      const readButtonToggleState = (button, mode) => {
        if (!button) return null;
        let explicitOff = false;
        for (const attribute of ['aria-pressed', 'aria-checked', 'data-state', 'data-active', 'data-checked']) {
          const value = String(button.getAttribute(attribute) || '').toLowerCase();
          if (value === 'true' || value === 'active' || value === 'checked' || value === 'on') return true;
          if (value === 'false' || value === 'inactive' || value === 'unchecked' || value === 'off') explicitOff = true;
        }
        const label = labelOf(button).toLowerCase();
        if (mode === 'shuffle') {
          if (/turn off|disable|stop shuffle|shuffle on|отключить|выключить|вимкнути|вимкн/i.test(label)) return true;
          if (/turn on|enable|shuffle off|включить|увімкнути/i.test(label)) explicitOff = true;
        } else {
          if (/turn off|disable|remove repeat|repeat on|loop on|отключить|выключить|вимкнути|вимкн/i.test(label)) return true;
          if (/turn on|enable|repeat off|loop off|включить|увімкнути/i.test(label)) explicitOff = true;
        }
        // Spotify can update the Encore active class before its ARIA state.
        // Prefer the visible active class over a stale aria-pressed="false".
        const classValue = typeof button.className === 'string' ? button.className : String(button.getAttribute('class') || '');
        if (/(^|\s)(active|selected|is-active|checked|on)(\s|$)|encore-bright-accent-set|shuffle-active/i.test(classValue)) return true;
        // Some Spotify builds put the active Encore/data marker on the nested
        // icon rather than on the clickable button itself. Inspect only descendants
        // of the already-scoped transport control, never adjacent page controls.
        const activeChild = button.querySelector?.(
          '[aria-pressed="true"], [aria-checked="true"], [data-active="true"], [data-state="active"], [class*="encore-bright-accent-set"], [class*="shuffle-active"]'
        );
        if (activeChild) return true;
        return explicitOff ? false : null;
      };

      // YouTube Music supports both its legacy Polymer player bar and the
      // experimental Wiz miniplayer. Prefer the shared app player API/queue;
      // use native controls as a compatibility fallback for either layout.
      const getYouTubeMusicPlayerBar = () => isYouTubeMusic
        ? document.querySelector('ytmusic-player-bar')
        : null;
      const getYouTubeMusicAppLayout = () => isYouTubeMusic
        ? document.querySelector('ytmusic-app-layout')
        : null;
      const getYouTubeMusicPlayerPage = () => isYouTubeMusic
        ? document.querySelector('ytmusic-player-page')
        : null;
      const getYouTubeMusicAppController = () => {
        const layout = getYouTubeMusicAppLayout();
        try { return layout?.polymerController || layout?.__dataHost || layout || null; }
        catch (_) { return layout || null; }
      };
      const getYouTubeMusicPlayerApi = (requiredMethod = null) => {
        // The app layout, player page and the actual #movie_player API can be
        // different objects, especially with the Wiz miniplayer experiment.
        // Prefer the real #movie_player transport object when it exposes the
        // requested method; a truthy app wrapper may not implement Previous.
        const roots = [
          getYouTubeMusicAppLayout(), getYouTubeMusicPlayerPage(),
          document.querySelector('ytmusic-app'), document.querySelector('ytmusic-player'),
          document.querySelector('ytmusic-miniplayer'), document.querySelector('ytmusic-wiz-player-controls')
        ].filter(Boolean);
        const directPlayerCandidates = [];
        const appCandidates = [];
        const directSeen = new Set();
        const appSeen = new Set();
        const isValid = (candidate) => {
          if (!candidate || (typeof candidate !== 'object' && typeof candidate !== 'function')) return false;
          return requiredMethod
            ? typeof candidate[requiredMethod] === 'function'
            : ['getPlayerState', 'getVideoData', 'playVideo', 'nextVideo', 'previousVideo', 'seekTo'].some((name) => typeof candidate[name] === 'function');
        };
        const add = (list, seen, candidate) => {
          if (isValid(candidate) && !seen.has(candidate)) { seen.add(candidate); list.push(candidate); }
        };
        const addNode = (node) => {
          if (!node) return;
          const isDirectPlayer = node.matches?.('#movie_player') === true || String(node.id || '') === 'movie_player';
          const list = isDirectPlayer ? directPlayerCandidates : appCandidates;
          const seen = isDirectPlayer ? directSeen : appSeen;
          try { add(list, seen, node.playerApi); } catch (_) {}
          try { add(list, seen, node.polymerController?.playerApi); } catch (_) {}
          try { add(list, seen, node.__dataHost?.playerApi); } catch (_) {}
          try { add(list, seen, node.__data?.playerApi); } catch (_) {}
          // IFrame-compatible player methods are exposed directly on #movie_player.
          if (isDirectPlayer) add(list, seen, node);
        };
        const queue = [...roots];
        const visited = new Set();
        const selector = '#movie_player, ytmusic-app-layout, ytmusic-player-page, ytmusic-player-bar, ytmusic-player, ytmusic-wiz-player-controls, ytmusic-miniplayer, ytmusic-mini-player';
        while (queue.length && visited.size < 40) {
          const scope = queue.shift();
          if (!scope || visited.has(scope)) continue;
          visited.add(scope);
          addNode(scope);
          try {
            for (const node of Array.from(scope.querySelectorAll?.(selector) || [])) addNode(node);
          } catch (_) {}
          try {
            const descendants = scope.querySelectorAll?.('*') || [];
            for (let index = 0; index < descendants.length && queue.length < 40; index += 1) {
              const node = descendants[index];
              if (node?.matches?.(selector)) addNode(node);
              if (node?.shadowRoot && !visited.has(node.shadowRoot)) queue.push(node.shadowRoot);
            }
          } catch (_) {}
          try { if (scope.shadowRoot && !visited.has(scope.shadowRoot)) queue.push(scope.shadowRoot); } catch (_) {}
        }
        return directPlayerCandidates[0] || appCandidates[0] || null;
      };
      const getYouTubeMusicPlayerQueueElement = () => {
        if (!isYouTubeMusic) return null;
        return document.querySelector('ytmusic-player-queue') || document.querySelector('#queue') || null;
      };
      const getYouTubeMusicQueue = () => {
        const queueElement = getYouTubeMusicPlayerQueueElement();
        const bar = getYouTubeMusicPlayerBar();
        const page = getYouTubeMusicPlayerPage();
        try {
          return queueElement?.queue || bar?.queue || page?.queue ||
            getYouTubeMusicAppController()?.queue || null;
        } catch (_) { return queueElement?.queue || bar?.queue || null; }
      };
      const getYouTubeMusicQueueState = () => {
        const queue = getYouTubeMusicQueue();
        const queueElement = getYouTubeMusicPlayerQueueElement();
        const stores = [
          queue?.store?.store, queue?.store, queueElement?.store?.store,
          queueElement?.store, getYouTubeMusicPlayerPage()?.polymerController?.store
        ].filter(Boolean);
        for (const store of stores) {
          try {
            const state = typeof store.getState === 'function' ? store.getState() : store.state;
            const queueState = state?.queue || state;
            if (queueState && typeof queueState === 'object') return queueState;
          } catch (_) {}
        }
        try {
          const state = queue?.getState?.();
          if (state && typeof state === 'object') return state.queue || state;
        } catch (_) {}
        return null;
      };
      const ytmLabel = (node) => String(labelOf(node) || '').toLowerCase();
      const ytmClickable = (node) => {
        if (!node) return null;
        const selector = 'button,[role="button"],tp-yt-paper-icon-button,[tabindex="0"]';
        try {
          if (node.matches?.(selector)) return node;
          const closest = node.closest?.(selector);
          if (closest) return closest;
          return node.querySelector?.(selector) || node;
        } catch (_) { return node; }
      };
      const getYouTubeMusicControlScopes = () => {
        if (!isYouTubeMusic) return [];
        const roots = [
          getYouTubeMusicAppLayout(), getYouTubeMusicPlayerPage(),
          document.querySelector('ytmusic-app'), document.querySelector('ytmusic-player'),
          getYouTubeMusicPlayerBar(), document.querySelector('ytmusic-wiz-player-controls'),
          document.querySelector('ytmusic-miniplayer'), document.querySelector('ytmusic-mini-player')
        ].filter((node) => node && node.isConnected !== false);
        const selector = 'ytmusic-player-bar,ytmusic-player-page,ytmusic-player,ytmusic-wiz-player-controls,ytmusic-miniplayer,ytmusic-mini-player,#movie_player';
        const discovered = [];
        // The new Wiz controls can live below one or more open shadow roots,
        // so document.querySelector alone is not sufficient to find them.
        for (const root of roots) {
          try { discovered.push(...ytmDeepQueryAll(root, selector, 40, 120)); } catch (_) {}
        }
        return [...new Set([...roots, ...discovered])].filter((node) => node && node.isConnected !== false);
      };
      // Traverse only the known player components and their open shadow roots.
      // This is called on explicit media commands, never from a page-wide observer.
      const ytmDeepQueryAll = (root, selector, maxScopes = 18, maxMatches = 160) => {
        if (!root?.querySelectorAll) return [];
        const queue = [root];
        const visited = new Set();
        const result = [];
        while (queue.length && visited.size < maxScopes && result.length < maxMatches) {
          const scope = queue.shift();
          if (!scope || visited.has(scope)) continue;
          visited.add(scope);
          try { result.push(...Array.from(scope.querySelectorAll(selector)).slice(0, maxMatches - result.length)); }
          catch (_) {}
          if (visited.size >= maxScopes) break;
          try {
            const descendants = scope.querySelectorAll('*');
            for (let index = 0; index < descendants.length && queue.length < maxScopes; index += 1) {
              const shadow = descendants[index]?.shadowRoot;
              if (shadow && !visited.has(shadow)) queue.push(shadow);
            }
          } catch (_) {}
        }
        return [...new Set(result)];
      };
      const findYouTubeMusicControl = (kind) => {
        const specs = {
          play: {
            selectors: ['.play-pause-button', '#play-pause-button', '[data-tooltip-target-id="play-pause-button"]', '[data-testid*="play-pause" i]', 'button[aria-label*="Play" i]', 'button[aria-label*="Pause" i]', '[role="button"][aria-label*="Play" i]', '[role="button"][aria-label*="Pause" i]'],
            pattern: /(^|[\s_-])(play|pause)([\s_-]|$)|воспроизвест|пауза|відтвор|призупин/i
          },
          previous: {
            selectors: ['.previous-button', '#previous-button', '[data-tooltip-target-id="previous-button"]', '[data-testid*="previous" i]', 'button[aria-label*="Previous" i]', 'button[aria-label*="Prev" i]', '[role="button"][aria-label*="Previous" i]'],
            pattern: /previous|prev(?:ious)? song|предыдущ|попередн/i
          },
          next: {
            selectors: ['.next-button', '#next-button', '[data-tooltip-target-id="next-button"]', '[data-testid*="next" i]', 'button[aria-label*="Next" i]', '[role="button"][aria-label*="Next" i]'],
            pattern: /next(?: song)?|следующ|наступн/i
          },
          shuffle: {
            selectors: ['#shuffle-button', '.shuffle-button', '.shuffle', '[data-tooltip-target-id*="shuffle" i]', '[data-testid*="shuffle" i]', 'button[aria-label*="shuffle" i]', '[role="button"][aria-label*="shuffle" i]', 'ytmusic-toggle-button-renderer[button-type*="shuffle" i]'],
            pattern: /shuffle|random(?:ize|ise)?|случайн|перемеш|переміш/i
          },
          repeat: {
            selectors: ['#repeat-button', '.repeat-button', '.repeat', '[data-tooltip-target-id*="repeat" i]', '[data-testid*="repeat" i]', 'button[aria-label*="repeat" i]', '[role="button"][aria-label*="repeat" i]', 'ytmusic-toggle-button-renderer[button-type*="repeat" i]'],
            pattern: /repeat|повтор/i
          }
        };
        const spec = specs[kind];
        if (!spec) return null;
        const scopes = getYouTubeMusicControlScopes();
        for (const scope of scopes) {
          for (const selector of spec.selectors) {
            for (const match of ytmDeepQueryAll(scope, selector, 18, 80)) {
              const candidate = ytmClickable(match);
              if (candidate && isUsableButton(candidate)) return candidate;
            }
          }
        }
        for (const scope of scopes) {
          const semanticNodes = ytmDeepQueryAll(scope, 'button,[role="button"],tp-yt-paper-icon-button,[tabindex="0"],[aria-label],[title],[data-tooltip-text]', 18, 260);
          const semantic = semanticNodes.map(ytmClickable).find((candidate) =>
            candidate && isUsableButton(candidate) && spec.pattern.test(labelOf(candidate)));
          if (semantic) return semantic;
        }
        // Legacy Polymer layout exposes explicit handlers and stable control slots.
        const bar = getYouTubeMusicPlayerBar();
        if (bar && (kind === 'shuffle' || kind === 'repeat')) {
          const containers = [...new Set([
            ...Array.from(bar.querySelectorAll('.right-controls-buttons')),
            ...Array.from(bar.querySelectorAll('.right-controls'))
          ])];
          for (const container of containers) {
            const toggles = Array.from(container.querySelectorAll('ytmusic-toggle-button-renderer'));
            const renderer = toggles[kind === 'repeat' ? 0 : 1];
            const target = ytmClickable(renderer);
            if (target && isUsableButton(target)) return target;
          }
        }
        return null;
      };
      const ytmStateNodes = (button) => {
        if (!button) return [];
        return [button, ...ytmDeepQueryAll(button, '[aria-pressed],[aria-checked],[data-state],[active],[aria-label],[title],[data-tooltip-text],[class]', 8, 32)];
      };
      const normalizeYtmRepeatMode = (value) => {
        if (value === 2 || value === '2' || /track|one|song/i.test(String(value))) return 'track';
        if (value === 1 || value === '1' || /all|context|playlist|queue/i.test(String(value))) return 'context';
        if (value === 0 || value === '0' || /off|none|disabled/i.test(String(value))) return 'off';
        return null;
      };
      const readYouTubeMusicShuffleDom = () => {
        const button = findYouTubeMusicControl('shuffle');
        if (button) {
          const labels = ytmStateNodes(button).map(ytmLabel).filter(Boolean).join(' ');
          if (/turn off shuffle|disable shuffle|shuffle (?:is )?on|отключить перемеш|выключить перемеш|вимкнути переміш/i.test(labels)) return 'shuffle';
          if (/turn on shuffle|enable shuffle|shuffle off|включить перемеш|увімкнути переміш/i.test(labels)) return 'off';
          const state = readButtonToggleState(button, 'shuffle');
          if (state === true) return 'shuffle';
          if (state === false) return 'off';
        }
        const queueState = getYouTubeMusicQueueState();
        for (const value of [queueState?.shuffleEnabled, queueState?.isShuffled, queueState?.shuffle]) {
          if (typeof value === 'boolean') return value ? 'shuffle' : 'off';
        }
        return null;
      };
      const readYouTubeMusicRepeatDom = () => {
        const queueState = getYouTubeMusicQueueState();
        for (const value of [queueState?.repeatMode, queueState?.repeat, queueState?.repeatState]) {
          const normalized = normalizeYtmRepeatMode(value);
          if (normalized !== null) return normalized;
        }
        const button = findYouTubeMusicControl('repeat');
        if (!button) return null;
        const nodes = ytmStateNodes(button);
        const labels = nodes.map(ytmLabel).filter(Boolean).join(' ');
        if (/repeat one|repeat track|repeat song|повтор одного|повтор трека|повтор пісн/i.test(labels) ||
            nodes.some((node) => node.matches?.('[data-repeat-mode="track"], [data-testid*="repeat-one" i], [aria-label*="repeat one" i]') ||
              node.querySelector?.('[data-repeat-mode="track"], [data-testid*="repeat-one" i], [aria-label*="repeat one" i]')) ||
            nodes.some((node) => Array.from(node.querySelectorAll?.('span') || []).some((span) => String(span.textContent || '').trim() === '1'))) return 'track';
        if (/repeat all|repeat playlist|повтор плейлиста|повтор списку|repeat (?:is )?on|turn off repeat|disable repeat|отключить повтор|выключить повтор|вимкнути повтор/i.test(labels)) return 'context';
        if (/turn on repeat|enable repeat|repeat off|включить повтор|увімкнути повтор/i.test(labels)) return 'off';
        const state = readButtonToggleState(button, 'repeat');
        return state === false ? 'off' : state === true ? 'context' : null;
      };
      const readYouTubeMusicShuffleMode = () => {
        const detected = readYouTubeMusicShuffleDom();
        if (detected !== null) return detected;
        try { return sessionStorage.getItem('vcpYouTubeMusicShuffleMode') === 'shuffle' ? 'shuffle' : 'off'; }
        catch (_) { return 'off'; }
      };
      const readYouTubeMusicRepeatMode = () => {
        const detected = readYouTubeMusicRepeatDom();
        if (detected !== null) return detected;
        try {
          const stored = sessionStorage.getItem('vcpYouTubeMusicRepeatMode');
          return ['off', 'context', 'track'].includes(stored) ? stored : 'off';
        } catch (_) { return 'off'; }
      };
      const storeYouTubeMusicShuffleMode = (mode) => {
        try { sessionStorage.setItem('vcpYouTubeMusicShuffleMode', mode === 'shuffle' ? 'shuffle' : 'off'); } catch (_) {}
      };
      const storeYouTubeMusicRepeatMode = (mode) => {
        try { sessionStorage.setItem('vcpYouTubeMusicRepeatMode', ['off', 'context', 'track'].includes(mode) ? mode : 'off'); } catch (_) {}
      };
      const getYouTubeMusicCurrentItem = () => {
        const page = getYouTubeMusicPlayerPage();
        try { return page?.polymerController?.currentItem || page?.currentItem || null; }
        catch (_) { return page?.currentItem || null; }
      };
      const getYouTubeMusicTrackIdentity = () => {
        const bar = getYouTubeMusicPlayerBar();
        const page = getYouTubeMusicPlayerPage();
        const item = getYouTubeMusicCurrentItem();
        const nestedItem = item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer ||
          item?.playlistPanelVideoRenderer || item?.videoRenderer || item;
        const api = getYouTubeMusicPlayerApi('getVideoData');
        let videoData = null;
        try { videoData = api?.getVideoData?.() || null; } catch (_) {}
        const title = bar?.querySelector('.title, yt-formatted-string.title, [class*="title"]') ||
          page?.querySelector('#title, .title, [class*="title"]');
        const byline = bar?.querySelector('.byline, yt-formatted-string.byline, [class*="byline"]') ||
          page?.querySelector('.byline, [class*="byline"]');
        const activeMedia = findYouTubeMusicMedia();
        const itemId = nestedItem?.videoId || nestedItem?.video_id || nestedItem?.id ||
          nestedItem?.navigationEndpoint?.watchEndpoint?.videoId || '';
        const titleText = String(title?.textContent || title?.innerText || videoData?.title || nestedItem?.title || '').replace(/\s+/g, ' ').trim();
        const bylineText = String(byline?.textContent || byline?.innerText || videoData?.author || '').replace(/\s+/g, ' ').trim();
        const apiVideoId = videoData?.video_id || videoData?.videoId || '';
        const mediaSource = String(activeMedia?.currentSrc || activeMedia?.src || '');
        return `${itemId || apiVideoId}|${titleText}|${bylineText}|${mediaSource}`;
      };
      const waitForYouTubeMusicTrackChange = async (beforeIdentity, timeoutMs = 5000) => {
        const attempts = Math.ceil(timeoutMs / 100);
        for (let attempt = 0; attempt < attempts; attempt += 1) {
          await pauseFor(100);
          const current = getYouTubeMusicTrackIdentity();
          if (current && current !== beforeIdentity && !/^\|\|\|$/.test(current)) return true;
        }
        return false;
      };
      const readYouTubeMusicControlPlaybackState = () => {
        const button = findYouTubeMusicControl('play');
        if (!button) return null;
        const labels = [
          button.getAttribute?.('aria-label'), button.getAttribute?.('title'),
          button.getAttribute?.('data-tooltip-text'), labelOf(button)
        ].filter(Boolean).join(' ').toLowerCase();
        // The accessible label describes the action available on the button:
        // "Pause" means the current track is playing; "Play" means it is paused.
        if (/\bpause\b|пауза|призупин/i.test(labels)) return true;
        if (/\bplay\b|воспроизвест|відтворити|відтворення/i.test(labels)) return false;
        const pressed = button.getAttribute?.('aria-pressed');
        if (pressed === 'true') return true;
        if (pressed === 'false') return false;
        return null;
      };
      const getYouTubeMusicPlaybackState = () => {
        // The active HTML media node is the most direct signal. The expanded
        // shadow-DOM scan above ensures the Wiz layout's current node is found,
        // rather than a stale hidden node from the previous track.
        const activeMedia = findYouTubeMusicMedia();
        const mediaReady = Boolean(activeMedia && activeMedia.readyState >= 2 &&
          (activeMedia.currentSrc || activeMedia.src));
        if (mediaReady) return !activeMedia.paused && !activeMedia.ended;

        // The visible control label is the next best fallback; the player API
        // is used when neither the current media node nor controls are ready.
        const controlState = readYouTubeMusicControlPlaybackState();
        if (controlState !== null) return controlState;
        const api = getYouTubeMusicPlayerApi('getPlayerState');
        let apiState = null;
        try { apiState = api?.getPlayerState?.(); } catch (_) {}
        if (apiState === 1) return true;
        if (apiState === 2 || apiState === 0 || apiState === -1) return false;
        return activeMedia ? !activeMedia.paused && !activeMedia.ended : false;
      };
      const waitForYouTubeMusicPlaybackState = async (timeoutMs = 3200, fallbackPlaying = null) => {
        const attempts = Math.max(1, Math.ceil(timeoutMs / 90));
        let stablePausedReads = 0;
        let elapsedMs = 0;
        for (let attempt = 0; attempt < attempts; attempt += 1) {
          const activeMedia = findYouTubeMusicMedia();
          const mediaReady = Boolean(activeMedia && activeMedia.readyState >= 2 &&
            (activeMedia.currentSrc || activeMedia.src));
          const api = getYouTubeMusicPlayerApi('getPlayerState');
          let apiState = null;
          try { apiState = api?.getPlayerState?.(); } catch (_) {}
          const controlState = readYouTubeMusicControlPlaybackState();

          // Trust a ready current media node first. If it is still paused but
          // the previous track was playing, keep the last state through the
          // transition window instead of flashing Pause while the next song loads.
          if (mediaReady) {
            if (!activeMedia.paused && !activeMedia.ended) return true;
            stablePausedReads += 1;
          } else {
            if (apiState === 1 || controlState === true) return true;
            const confirmedPause = apiState === 2 || apiState === 0 || apiState === -1 || controlState === false;
            if (confirmedPause) stablePausedReads += 1;
            else stablePausedReads = 0;
          }

          const pauseGraceMs = fallbackPlaying === true ? timeoutMs + 1 : 540;
          if (fallbackPlaying !== true && stablePausedReads >= 4 && elapsedMs >= pauseGraceMs) return false;
          await pauseFor(90);
          elapsedMs += 90;
        }
        if (typeof fallbackPlaying === 'boolean') return fallbackPlaying;
        return getYouTubeMusicPlaybackState();
      };
      const seekYouTubeMusicBySeconds = async (deltaSeconds, absoluteTargetTime = null) => {
        const activeMedia = findYouTubeMusicMedia();
        if (activeMedia?.readyState >= 1 && Number.isFinite(Number(activeMedia.currentTime))) {
          return seekMediaBySeconds(deltaSeconds, activeMedia, absoluteTargetTime);
        }
        const api = getYouTubeMusicPlayerApi('seekTo');
        let current = NaN;
        let duration = NaN;
        try {
          current = Number(api?.getCurrentTime?.());
          duration = Number(api?.getDuration?.());
          if (Number.isFinite(current) && current >= 0 && Number.isFinite(duration) && duration > 0 && typeof api?.seekTo === 'function') {
            const requested = resolveMediaSeekTarget(current, deltaSeconds, 0, duration, absoluteTargetTime);
            if (!Number.isFinite(requested)) return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'The requested YouTube Music position is outside the track timeline.' };
            api.seekTo(requested, true);
            await pauseFor(180);
            const observed = Number(api.getCurrentTime?.());
            if (Number.isFinite(observed) && Math.abs(observed - current) >= 1.5) {
              return { success: true, currentTime: observed, previousTime: current, duration, method: 'playerApi' };
            }
          }
        } catch (_) {}
        return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'YouTube Music has not exposed a seekable track position yet. Start playback and try again.' };
      };
      const readYouTubeMusicTimeline = () => {
        const activeMedia = findYouTubeMusicMedia();
        const timeline = readMediaTimeline(activeMedia);
        if (timeline.timelineAvailable) return timeline;
        const api = getYouTubeMusicPlayerApi('getCurrentTime');
        let currentTime = NaN;
        let duration = NaN;
        try {
          currentTime = Number(api?.getCurrentTime?.());
          duration = Number(api?.getDuration?.());
        } catch (_) {}
        if (Number.isFinite(currentTime) && currentTime >= 0 && Number.isFinite(duration) && duration > 0) {
          return { timelineAvailable: true, currentTime, duration, seekStart: 0, seekEnd: duration, live: false };
        }
        return timeline;
      };
      const seekYouTubeMusicToTime = async (targetTime) => {
        const timeline = readYouTubeMusicTimeline();
        if (!timeline.timelineAvailable || !Number.isFinite(Number(targetTime))) {
          return { success: false, errorCode: 'mediaErrorSeekUnavailable', error: 'YouTube Music has not exposed a seekable track timeline yet.' };
        }
        const requested = Math.max(timeline.seekStart, Math.min(timeline.seekEnd, Number(targetTime)));
        return seekYouTubeMusicBySeconds(requested - timeline.currentTime, requested);
      };
      const handleYouTubeMusicCommand = async (ytmCommand) => {
        if (ytmCommand === 'status') {
          const shuffleMode = readYouTubeMusicShuffleMode();
          const repeatMode = readYouTubeMusicRepeatMode();
          return { success: true, playing: getYouTubeMusicPlaybackState(), shuffle: shuffleMode !== 'off', shuffleMode, repeat: repeatMode !== 'off', repeatMode, platform: 'youtubeMusic', ...readYouTubeMusicTimeline() };
        }
        if (ytmCommand === 'seekBackward' || ytmCommand === 'seekForward' || ytmCommand === 'seekTo') {
          const seekResult = ytmCommand === 'seekTo'
            ? await seekYouTubeMusicToTime(requestedSeekTime)
            : await seekYouTubeMusicBySeconds(ytmCommand === 'seekBackward' ? -10 : 10);
          if (!seekResult.success) return seekResult;
          return { success: true, playing: getYouTubeMusicPlaybackState(), seekSeconds: ytmCommand === 'seekTo' ? null : (ytmCommand === 'seekBackward' ? -10 : 10), currentTime: seekResult.currentTime, duration: seekResult.duration, seekMethod: seekResult.method || 'media', platform: 'youtubeMusic' };
        }
        if (ytmCommand === 'toggle') {
          const button = findYouTubeMusicControl('play');
          const activeMedia = findYouTubeMusicMedia();
          const before = getYouTubeMusicPlaybackState();
          const api = getYouTubeMusicPlayerApi(before ? 'pauseVideo' : 'playVideo');
          if (!button && !activeMedia && !api) return { success: false, errorCode: 'mediaErrorPlaybackUnavailable', error: 'YouTube Music has not loaded a track yet. Start playback on the site first.' };
          try {
            if (button) button.click();
            else if (typeof (before ? api?.pauseVideo : api?.playVideo) === 'function') {
              (before ? api.pauseVideo : api.playVideo).call(api);
            } else if (activeMedia?.paused) await activeMedia.play();
            else activeMedia?.pause();
          } catch (_) { return { success: false, errorCode: 'mediaErrorPlaybackFailed', error: 'YouTube Music did not accept the playback command. Use the player controls on the site.' }; }
          for (let attempt = 0; attempt < 24; attempt += 1) {
            await pauseFor(70);
            const now = getYouTubeMusicPlaybackState();
            if (now !== before) return { success: true, playing: now, shuffle: readYouTubeMusicShuffleMode() !== 'off', shuffleMode: readYouTubeMusicShuffleMode(), repeat: readYouTubeMusicRepeatMode() !== 'off', repeatMode: readYouTubeMusicRepeatMode(), platform: 'youtubeMusic' };
          }
          return { success: false, errorCode: 'mediaErrorPlaybackNotChanged', error: 'YouTube Music did not confirm the playback change.' };
        }
        if (ytmCommand === 'previous' || ytmCommand === 'next') {
          const wasPlaying = getYouTubeMusicPlaybackState();
          const beforeIdentity = getYouTubeMusicTrackIdentity();
          const method = ytmCommand === 'previous' ? 'previousVideo' : 'nextVideo';
          const api = getYouTubeMusicPlayerApi(method);
          const control = findYouTubeMusicControl(ytmCommand);
          const mediaBefore = findYouTubeMusicMedia();
          const apiBefore = getYouTubeMusicPlayerApi('getCurrentTime');
          const mediaTimeBefore = Number(mediaBefore?.currentTime);
          let apiTimeBefore = NaN;
          try { apiTimeBefore = Number(apiBefore?.getCurrentTime?.()); } catch (_) {}
          const timeBefore = Number.isFinite(mediaTimeBefore) ? mediaTimeBefore : apiTimeBefore;
          let actionPerformed = false;
          let actionSource = '';
          try {
            // Prefer the real player transport API: it works even when the queue
            // drawer is closed and avoids depending on a rendered Previous button.
            if (typeof api?.[method] === 'function') {
              await api[method]();
              actionPerformed = true;
              actionSource = 'playerApi';
            } else if (control) {
              control.click();
              actionPerformed = true;
              actionSource = 'player-button';
            } else {
              const bar = getYouTubeMusicPlayerBar();
              const pageController = (() => { try { return getYouTubeMusicPlayerPage()?.polymerController || null; } catch (_) { return null; } })();
              const appController = getYouTubeMusicAppController();
              const methodNames = ytmCommand === 'previous'
                ? ['onPreviousButtonClick', 'previousVideo', 'playPrevious']
                : ['onNextButtonClick', 'nextVideo', 'playNext'];
              for (const owner of [bar, pageController, appController, getYouTubeMusicQueue()]) {
                const methodName = methodNames.find((name) => typeof owner?.[name] === 'function');
                if (!methodName) continue;
                await owner[methodName]();
                actionPerformed = true;
                actionSource = `controller:${methodName}`;
                break;
              }
            }
          } catch (_) {
            return { success: false, errorCode: ytmCommand === 'previous' ? 'mediaErrorPreviousUnavailable' : 'mediaErrorNextUnavailableYoutube', error: 'YouTube Music rejected the track navigation command.' };
          }
          if (!actionPerformed) {
            const friendly = ytmCommand === 'previous'
              ? 'The YouTube Music player has no previous-track control available. Start a song or radio session, then try Previous again; the queue drawer does not need to be open.'
              : 'The YouTube Music player has no next-track control available. Start a song or radio session, then try Next again.';
            return { success: false, errorCode: ytmCommand === 'previous' ? 'mediaErrorPreviousUnavailable' : 'mediaErrorNextUnavailableYoutube', error: friendly };
          }
          let changed = await waitForYouTubeMusicTrackChange(beforeIdentity, 6000);
          // YouTube Music's Previous action restarts the current track when the
          // playhead is beyond its restart threshold. Treat that as a successful
          // Previous action instead of claiming the queue is missing.
          if (!changed && ytmCommand === 'previous' && Number.isFinite(timeBefore) && timeBefore > 3) {
            for (let attempt = 0; attempt < 18; attempt += 1) {
              await pauseFor(80);
              const currentMedia = findYouTubeMusicMedia();
              let currentTime = Number(currentMedia?.currentTime);
              if (!Number.isFinite(currentTime)) {
                try { currentTime = Number(getYouTubeMusicPlayerApi('getCurrentTime')?.getCurrentTime?.()); } catch (_) {}
              }
              if (Number.isFinite(currentTime) && currentTime <= 3) { changed = true; break; }
            }
          }
          if (!changed) {
            const message = ytmCommand === 'previous'
              ? 'YouTube Music did not expose a previous item for the current playback. The queue panel does not need to be open; start playback from a playlist, album, or radio that has a previous track.'
              : 'YouTube Music did not confirm a track change. Make sure a queue, playlist, album, or radio is playing.';
            return { success: false, errorCode: ytmCommand === 'previous' ? 'mediaErrorPreviousUnavailable' : 'mediaErrorNextUnavailableYoutube', error: message, actionSource };
          }
          // A new track can report buffering/cued for a short time. Preserve the
          // pre-navigation state while it settles so a playing track does not
          // briefly turn into a Pause icon/status in the extension popup.
          const playing = await waitForYouTubeMusicPlaybackState(3200, wasPlaying);
          const shuffleMode = readYouTubeMusicShuffleMode();
          const repeatMode = readYouTubeMusicRepeatMode();
          return { success: true, playing, shuffle: shuffleMode !== 'off', shuffleMode, repeat: repeatMode !== 'off', repeatMode, platform: 'youtubeMusic', navigationStarted: true, playbackStateSettled: true, actionSource };
        }
        if (ytmCommand === 'shuffle') {
          const before = readYouTubeMusicShuffleMode();
          const expected = before === 'off' ? 'shuffle' : 'off';
          const queue = getYouTubeMusicQueue();
          const button = findYouTubeMusicControl('shuffle');
          let actionPerformed = false;
          try {
            if (typeof queue?.shuffle === 'function') {
              await queue.shuffle();
              actionPerformed = true;
            } else if (button) {
              button.click();
              actionPerformed = true;
            }
          } catch (_) { return { success: false, errorCode: 'mediaErrorShuffleUnavailable', error: 'YouTube Music could not activate Shuffle. Open the queue and try again.' }; }
          if (!actionPerformed) return { success: false, errorCode: 'mediaErrorShuffleUnavailable', error: 'YouTube Music Shuffle is unavailable until a track queue is loaded. Open the player queue and try again.' };
          let observed = null;
          for (let attempt = 0; attempt < 22; attempt += 1) {
            await pauseFor(80);
            observed = readYouTubeMusicShuffleDom();
            if (observed !== null && observed !== before) break;
          }
          if (observed === null || observed === before) observed = expected;
          storeYouTubeMusicShuffleMode(observed);
          const repeatMode = readYouTubeMusicRepeatMode();
          return { success: true, playing: getYouTubeMusicPlaybackState(), shuffle: observed !== 'off', shuffleMode: observed, stateConfirmed: readYouTubeMusicShuffleDom() === observed, repeat: repeatMode !== 'off', repeatMode, platform: 'youtubeMusic' };
        }
        if (ytmCommand === 'repeat') {
          const before = readYouTubeMusicRepeatMode();
          const expected = before === 'off' ? 'context' : before === 'context' ? 'track' : 'off';
          const bar = getYouTubeMusicPlayerBar();
          const pageController = (() => { try { return getYouTubeMusicPlayerPage()?.polymerController || null; } catch (_) { return null; } })();
          const queue = getYouTubeMusicQueue();
          const button = findYouTubeMusicControl('repeat');
          let actionPerformed = false;
          try {
            if (button) { button.click(); actionPerformed = true; }
            else if (typeof bar?.onRepeatButtonClick === 'function') { bar.onRepeatButtonClick(); actionPerformed = true; }
            else if (typeof pageController?.onRepeatButtonClick === 'function') { pageController.onRepeatButtonClick(); actionPerformed = true; }
            else {
              const methodName = ['cycleRepeatMode', 'toggleRepeat', 'onRepeatButtonClick'].find((name) => typeof queue?.[name] === 'function');
              if (methodName) { await queue[methodName](); actionPerformed = true; }
            }
          } catch (_) { return { success: false, errorCode: 'mediaErrorRepeatUnavailable', error: 'YouTube Music could not activate Repeat. Open the player queue and try again.' }; }
          if (!actionPerformed) return { success: false, errorCode: 'mediaErrorRepeatUnavailable', error: 'YouTube Music Repeat control was not found in the current player layout.' };
          let observed = null;
          for (let attempt = 0; attempt < 22; attempt += 1) {
            await pauseFor(80);
            observed = readYouTubeMusicRepeatDom();
            if (observed !== null && observed !== before) break;
          }
          if (observed === null || observed === before) observed = expected;
          storeYouTubeMusicRepeatMode(observed);
          const shuffleMode = readYouTubeMusicShuffleMode();
          return { success: true, playing: getYouTubeMusicPlaybackState(), shuffle: shuffleMode !== 'off', shuffleMode, repeat: observed !== 'off', repeatMode: observed, stateConfirmed: readYouTubeMusicRepeatDom() === observed, platform: 'youtubeMusic' };
        }
        return { success: false, errorCode: 'mediaErrorUnsupported', error: 'Unsupported YouTube Music command.' };
      };
      if (isYouTubeMusic) return handleYouTubeMusicCommand(command);

      const getStoredSpotifyShuffleMode = () => isSpotify ? extensionStoredSpotifyShuffleMode : null;
      const writeStoredSpotifyShuffleMode = (mode) => {
        if (!isSpotify || !['off', 'shuffle', 'smart'].includes(mode)) return;
        extensionStoredSpotifyShuffleMode = mode;
        // chrome.storage.local belongs to the extension and is not exposed to page scripts.
        try {
          if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
            void chrome.storage.local.set({ [spotifyShuffleStorageKey]: mode }).catch(() => {});
          }
        } catch (_) {}
      };
      const readSpotifyShuffleModeFromDom = (buttonOverride = null) => {
        if (!isSpotify) return null;
        const button = buttonOverride || getCurrentSpotifyShuffleButton();
        if (!button) return null;
        const label = labelOf(button).toLowerCase();
        const smartAction = /(?:disable|turn off|stop|switch off).*smart[\s_-]*shuffle|smart[\s_-]*shuffle.*(?:on|enabled|active)|(?:умн\w*|розумн\w*).*(?:включен|увімкнен|актив)|(?:вимкнути|выключить).*умн\w*/i.test(label);
        const smartActiveMarker = !!button.querySelector?.(
          '[data-testid*="smart-shuffle-active" i], [data-testid*="smartshuffle-active" i], [data-state="active"][data-icon*="smart" i], [class*="smart-shuffle-active" i], [data-tooltip-text*="disable smart shuffle" i]'
        );
        if (smartAction || smartActiveMarker) return 'smart';
        const state = readButtonToggleState(button, 'shuffle');
        if (state === true) return 'shuffle';
        if (state === false) {
          const explicitlyOff = /(?:turn on|enable|shuffle off|включить|увімкнути|увімкнути перемішування)/i.test(label);
          const storedMode = getStoredSpotifyShuffleMode();
          // Do not let a stale aria-pressed=false override a mode we just applied.
          // Native Spotify clicks update the stored mode through the click bridge.
          if (storedMode && storedMode !== 'off' && !explicitlyOff) return null;
          return 'off';
        }
        return null;
      };
      const readSpotifyShuffleMode = () => {
        const detected = readSpotifyShuffleModeFromDom();
        const stored = getStoredSpotifyShuffleMode();
        if (detected === 'smart') return 'smart';
        if (detected === 'shuffle') return 'shuffle';
        if (detected === 'off') return 'off';
        return stored || 'off';
      };
      const isSmartShuffleAvailable = (button) => {
        if (!isSpotify) return false;
        const bar = findSpotifyNowPlayingRoot();
        const smartSelector = '[data-testid*="smart-shuffle" i], [aria-label*="smart shuffle" i], [title*="smart shuffle" i], [data-tooltip-text*="smart shuffle" i], [data-tooltip*="smart shuffle" i]';
        try {
          return Boolean(button?.matches?.(smartSelector) || button?.querySelector?.(smartSelector) ||
            bar?.querySelector?.(smartSelector) || /smart[\s_-]*shuffle/i.test(labelOf(button)));
        } catch (_) { return /smart[\s_-]*shuffle/i.test(labelOf(button)); }
      };
      const nextSpotifyShuffleMode = (mode, smartAvailable) =>
        mode === 'off' ? 'shuffle' : mode === 'shuffle' ? (smartAvailable ? 'smart' : 'off') : 'off';
      // Remember native Spotify Shuffle clicks as well as extension clicks. Spotify
      // sometimes leaves aria-pressed=false stale after a successful state change,
      // so the last user-selected mode is the fallback until the live control gives
      // a newer, meaningful state signal.
      const installSpotifyShuffleStateBridge = () => {
        if (!isSpotify || !window || window.__vcpSpotifyShuffleStateBridgeInstalled) return;
        window.__vcpSpotifyShuffleStateBridgeInstalled = true;
        try {
          document.addEventListener('click', (event) => {
            if (window.__vcpSpotifyShuffleProgrammaticClick) return;
            const clicked = event.target?.closest?.('button,[role="button"]');
            const bar = findSpotifyNowPlayingRoot();
            if (!clicked || !bar || !bar.contains(clicked)) return;
            if (!/shuffle|smart[\s_-]*shuffle/i.test(labelOf(clicked))) return;
            const currentMode = getStoredSpotifyShuffleMode() ||
              readSpotifyShuffleModeFromDom(clicked) || 'off';
            const expectedMode = nextSpotifyShuffleMode(currentMode, isSmartShuffleAvailable(clicked));
            // Let Spotify's React handler process the click before storing its new mode.
            setTimeout(() => writeStoredSpotifyShuffleMode(expectedMode), 220);
          }, true);
        } catch (_) {}
      };
      installSpotifyShuffleStateBridge();
      const getCustomYoutubeShufflePreference = () => {
        if (isSpotify) return null;
        try {
          const value = readShuffleStorage('vcpMediaShuffleEnabled');
          return value === null ? null : value === '1';
        } catch (_) { return null; }
      };
      const readCustomYoutubeShuffle = () => getCustomYoutubeShufflePreference() === true;
      const writeCustomYoutubeShuffle = (enabled) => {
        writeShuffleStorage('vcpMediaShuffleEnabled', enabled ? '1' : '0');
      };
      const recordTikTokShuffleCandidates = () => {
        if (!isTikTok) return [];
        const pool = new Map();
        try {
          const stored = JSON.parse(readShuffleStorage('vcpTikTokShufflePool') || '[]');
          if (Array.isArray(stored)) stored.forEach((item) => {
            if (item && typeof item.id === 'string' && typeof item.href === 'string') pool.set(item.id, item);
          });
        } catch (_) {}
        const videoIdFromUrl = (value) => {
          try {
            const url = new URL(value || '', location.href);
            if (!['www.tiktok.com', 'tiktok.com', 'm.tiktok.com'].includes(url.hostname.toLowerCase())) return '';
            return url.pathname.match(/\/video\/(\d+)/i)?.[1] || '';
          } catch (_) { return ''; }
        };
        const routeId = videoIdFromUrl(location.href);
        if (routeId) pool.set(routeId, { id: routeId, href: location.href });
        try {
          Array.from(document.querySelectorAll('a[href*="/video/"]')).forEach((link) => {
            const href = String(link.href || link.getAttribute?.('href') || '');
            const id = videoIdFromUrl(href);
            if (id) {
              try { pool.set(id, { id, href: new URL(href, location.href).href }); } catch (_) {}
            }
          });
        } catch (_) {}
        const result = Array.from(pool.values()).slice(-100);
        writeShuffleStorage('vcpTikTokShufflePool', JSON.stringify(result));
        return result;
      };
      const setTikTokShuffleEnabled = (enabled) => {
        if (!isTikTok) return { success: false };
        writeCustomYoutubeShuffle(enabled);
        if (!enabled) {
          try { window.__vcpTikTokShuffleObserver?.disconnect(); } catch (_) {}
          window.__vcpTikTokShuffleObserver = null;
          if (window.__vcpTikTokShuffleTimer) {
            try { clearTimeout(window.__vcpTikTokShuffleTimer); } catch (_) {}
            window.__vcpTikTokShuffleTimer = null;
          }
          removeShuffleStorage('vcpTikTokShuffleRecent');
          return { success: true, enabled: false };
        }
        recordTikTokShuffleCandidates();
        if (!window.__vcpTikTokShuffleObserver && typeof MutationObserver === 'function') {
          const observer = new MutationObserver(() => {
            if (window.__vcpTikTokShuffleTimer) return;
            window.__vcpTikTokShuffleTimer = setTimeout(() => {
              window.__vcpTikTokShuffleTimer = null;
              recordTikTokShuffleCandidates();
            }, 300);
          });
          try { observer.observe(document.documentElement || document, { childList: true, subtree: true }); } catch (_) {}
          window.__vcpTikTokShuffleObserver = observer;
        }
        return { success: true, enabled: true };
      };
      const getCustomYoutubeRepeatPreference = () => {
        if (isSpotify) return null;
        try {
          const value = sessionStorage.getItem('vcpMediaRepeatEnabled');
          return value === null ? null : value === '1';
        } catch (_) { return null; }
      };
      const writeCustomYoutubeRepeat = (enabled) => {
        try { sessionStorage.setItem('vcpMediaRepeatEnabled', enabled ? '1' : '0'); } catch (_) {}
      };
      const setTikTokRepeatEnabled = (enabled) => {
        if (!isTikTok) return { success: false, applied: false };
        const activeAtRequest = findTikTokActiveVideo();
        try { sessionStorage.setItem('vcpMediaRepeatEnabled', enabled ? '1' : '0'); } catch (_) {}
        const getOriginals = () => {
          let originals = window.__vcpTikTokRepeatOriginalLoops;
          if (!(originals instanceof Map)) {
            originals = new Map();
            window.__vcpTikTokRepeatOriginalLoops = originals;
          }
          return originals;
        };
        const applyToActiveVideo = () => {
          const activeVideo = findTikTokActiveVideo();
          if (!activeVideo) return null;
          const originals = getOriginals();
          if (!originals.has(activeVideo)) {
            originals.set(activeVideo, {
              loop: Boolean(activeVideo.loop),
              hadAttribute: Boolean(activeVideo.hasAttribute?.('loop'))
            });
          }
          try {
            if (activeVideo.loop !== Boolean(enabled)) activeVideo.loop = Boolean(enabled);
            const hasLoopAttribute = Boolean(activeVideo.hasAttribute?.('loop'));
            if (enabled && !hasLoopAttribute) activeVideo.setAttribute?.('loop', '');
            else if (!enabled && hasLoopAttribute) activeVideo.removeAttribute?.('loop');
          } catch (_) {}
          window.__vcpTikTokRepeatActiveVideo = activeVideo;
          return activeVideo;
        };

        if (enabled) {
          window.__vcpTikTokRepeatApply = applyToActiveVideo;
          if (!window.__vcpTikTokRepeatObserver && typeof MutationObserver === 'function') {
            const observer = new MutationObserver(() => applyToActiveVideo());
            try {
              observer.observe(document.documentElement || document, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['src', 'poster', 'loop']
              });
            } catch (_) {}
            window.__vcpTikTokRepeatObserver = observer;
          }
          if (!window.__vcpTikTokRepeatMediaHandler) {
            const handler = (event) => {
              const node = event?.target;
              if (node && String(node.tagName || '').toLowerCase() === 'video') {
                const active = findTikTokActiveVideo();
                if (node === active && node.loop !== true) {
                  try {
                    node.loop = true;
                    if (!node.hasAttribute?.('loop')) node.setAttribute?.('loop', '');
                  } catch (_) {}
                }
                applyToActiveVideo();
              }
            };
            window.__vcpTikTokRepeatMediaHandler = handler;
            document.addEventListener('loadedmetadata', handler, true);
            document.addEventListener('loadeddata', handler, true);
            document.addEventListener('durationchange', handler, true);
            document.addEventListener('play', handler, true);
            document.addEventListener('timeupdate', handler, true);
          }
          if (!window.__vcpTikTokRepeatEndedHandler) {
            const endedHandler = (event) => {
              const node = event?.target;
              if (!node || String(node.tagName || '').toLowerCase() !== 'video') return;
              let enabledNow = false;
              try { enabledNow = sessionStorage.getItem('vcpMediaRepeatEnabled') === '1'; } catch (_) {}
              if (!enabledNow || node !== findTikTokActiveVideo()) return;
              try {
                // Native loop should handle the usual case. This fallback covers
                // TikTok builds that reset loop while their own end handler runs.
                if (node.loop !== true) node.loop = true;
                if (!node.hasAttribute?.('loop')) node.setAttribute?.('loop', '');
                if (Number.isFinite(Number(node.duration)) && Number(node.duration) > 0) node.currentTime = 0;
                const playResult = node.play?.();
                if (playResult && typeof playResult.catch === 'function') playResult.catch(() => {});
                event.stopImmediatePropagation?.();
                event.stopPropagation?.();
              } catch (_) {}
            };
            window.__vcpTikTokRepeatEndedHandler = endedHandler;
            document.addEventListener('ended', endedHandler, true);
          }
          const activeVideo = applyToActiveVideo();
          return { success: true, applied: Boolean(activeVideo && activeVideo.loop === true), pending: !activeVideo };
        }

        try { window.__vcpTikTokRepeatObserver?.disconnect(); } catch (_) {}
        window.__vcpTikTokRepeatObserver = null;
        const mediaHandler = window.__vcpTikTokRepeatMediaHandler;
        if (mediaHandler) {
          ['loadedmetadata', 'loadeddata', 'durationchange', 'play', 'timeupdate'].forEach((type) => document.removeEventListener(type, mediaHandler, true));
        }
        window.__vcpTikTokRepeatMediaHandler = null;
        const endedHandler = window.__vcpTikTokRepeatEndedHandler;
        if (endedHandler) document.removeEventListener('ended', endedHandler, true);
        window.__vcpTikTokRepeatEndedHandler = null;
        const originals = window.__vcpTikTokRepeatOriginalLoops;
        if (originals instanceof Map) {
          originals.forEach((originalState, node) => {
            try {
              if (!node?.isConnected) return;
              if (originalState && typeof originalState === 'object') {
                node.loop = Boolean(originalState.loop);
                if (originalState.hadAttribute) node.setAttribute?.('loop', '');
                else node.removeAttribute?.('loop');
              } else {
                node.loop = Boolean(originalState);
                if (originalState) node.setAttribute?.('loop', '');
                else node.removeAttribute?.('loop');
              }
            } catch (_) {}
          });
          originals.clear();
        }
        window.__vcpTikTokRepeatActiveVideo = null;
        window.__vcpTikTokRepeatApply = null;
        return { success: true, applied: false, pending: false };
      };
      const readShuffleMode = () => {
        if (isSpotify) return readSpotifyShuffleMode();
        const customPreference = getCustomYoutubeShufflePreference();
        if (customPreference !== null) return customPreference ? 'shuffle' : 'off';
        const buttonState = readButtonToggleState(shuffleButton, 'shuffle');
        if (buttonState !== null) return buttonState ? 'shuffle' : 'off';
        return 'off';
      };
      const readShuffleState = () => readShuffleMode() !== 'off';
      // Spotify exposes a real three-state repeat control. aria-checked is the
      // authoritative signal: false=off, true=repeat context, mixed=repeat track.
      // Labels provide a fallback for builds that expose only accessible names.
      const readSpotifyRepeatMode = () => {
        if (!isSpotify || !repeatButton) return null;
        const checked = String(repeatButton.getAttribute('aria-checked') || '').toLowerCase();
        if (checked === 'mixed') return 'track';
        if (checked === 'true') return 'context';
        if (checked === 'false') return 'off';
        const label = labelOf(repeatButton).toLowerCase();
        if (/enable repeat one|enable repeat track|включить повтор одного|увімкнути повтор одного/.test(label)) return 'context';
        if (/disable repeat one|repeat one enabled|repeat track enabled|повтор одного включен|повтор одного увімкнен/.test(label)) return 'track';
        if (/disable repeat|repeat one|repeat track|повтор одного|повтор одного треку/.test(label)) return 'track';
        if (/enable repeat|repeat off|включить повтор|увімкнути повтор/.test(label)) return 'off';
        const repeatOneIndicator = repeatButton.querySelector?.('[data-testid*="repeat-one"], [aria-label*="repeat one" i], [title*="repeat one" i], [data-repeat-mode="track"]');
        if (repeatOneIndicator || Array.from(repeatButton.querySelectorAll?.('span') || []).some((node) => String(node.textContent || '').trim() === '1')) return 'track';
        const pressed = String(repeatButton.getAttribute('aria-pressed') || '').toLowerCase();
        if (pressed === 'true') return 'context';
        if (pressed === 'false') return 'off';
        const classValue = typeof repeatButton.className === 'string' ? repeatButton.className : '';
        if (/(^|\s)(active|selected|is-active|on)(\s|$)/i.test(classValue)) return 'context';
        return null;
      };
      const getStoredSpotifyRepeatMode = () => {
        try {
          const value = sessionStorage.getItem('vcpSpotifyRepeatMode');
          return ['off', 'context', 'track'].includes(value) ? value : null;
        } catch (_) { return null; }
      };
      const storeSpotifyRepeatMode = (mode) => {
        try { sessionStorage.setItem('vcpSpotifyRepeatMode', mode); } catch (_) {}
      };
      const readRepeatMode = () => {
        if (isSpotify) {
          const detected = readSpotifyRepeatMode();
          const stored = getStoredSpotifyRepeatMode();
          if (stored && detected === 'context' && repeatButton) {
            const checked = String(repeatButton.getAttribute('aria-checked') || '').toLowerCase();
            const label = labelOf(repeatButton).toLowerCase();
            const hasTriStateSignal = ['false', 'true', 'mixed'].includes(checked) ||
              /enable repeat|disable repeat|repeat one|repeat track/.test(label);
            if (!hasTriStateSignal) return stored;
          }
          return detected || stored || 'off';
        }
        const customPreference = getCustomYoutubeRepeatPreference();
        if (customPreference !== null) return customPreference ? 'context' : 'off';
        const buttonState = readButtonToggleState(repeatButton, 'repeat');
        if (buttonState !== null) return buttonState ? 'context' : 'off';
        return media?.loop === true ? 'context' : 'off';
      };
      const readRepeatState = () => readRepeatMode() !== 'off';
      const savedShufflePreference = getCustomYoutubeShufflePreference();
      if (isTikTok && savedShufflePreference === true) setTikTokShuffleEnabled(true);
      const savedRepeatPreference = getCustomYoutubeRepeatPreference();
      if (isTikTok && savedRepeatPreference === true) {
        setTikTokRepeatEnabled(true);
      } else if (!isSpotify && !isTikTok && media && savedRepeatPreference !== null) {
        try { media.loop = savedRepeatPreference; } catch (_) {}
      }
      // YouTube's player API handles playlist/queue navigation when available.
      // A standalone watch page has no playlist Next button, so use the actual
      // related-video renderers (including the newer lockup layout) as fallback.
      const getCurrentYouTubeVideoId = () => {
        try {
          const url = new URL(location.href);
          if (url.pathname === '/watch') return url.searchParams.get('v') || '';
          const routeMatch = url.pathname.match(/^\/(?:shorts|live|embed)\/([^/?#]+)/i);
          return routeMatch ? routeMatch[1] : '';
        } catch (_) { return ''; }
      };
      const getYouTubeShortsIdentity = () => {
        const activeRenderer = document.querySelector('ytd-reel-video-renderer[is-active]') ||
          document.querySelector('ytd-shorts ytd-reel-video-renderer[is-active]');
        const activeVideo = activeRenderer?.querySelector('video') ||
          document.querySelector('#shorts-player video, ytd-shorts video');
        const rendererId = activeRenderer?.getAttribute('video-id') ||
          activeRenderer?.getAttribute('data-video-id') || '';
        const mediaSource = activeVideo?.currentSrc || activeVideo?.src || '';
        const poster = activeVideo?.getAttribute('poster') || '';
        return [getCurrentYouTubeVideoId(), rendererId, mediaSource, poster].join('|');
      };
      const getYouTubeShortsNavigationControl = (direction) => {
        if (!isYouTubeShorts) return { button: null, blocked: false };
        const isNext = direction === 'next';
        const buttonId = isNext ? 'down' : 'up';
        const ariaLabel = isNext ? 'Next' : 'Previous';
        const selectors = [
          `ytd-shorts #navigation-button-${buttonId} button`,
          `ytd-reel-video-renderer[is-active] #navigation-button-${buttonId} button`,
          `#navigation-button-${buttonId} button`,
          `ytd-shorts-navigation-button[direction=\"${buttonId}\"] button`,
          `#navigation-button-${buttonId} [role=\"button\"]`,
          `#navigation-button-${buttonId}`,
          `ytd-shorts button[aria-label*=\"${ariaLabel}\" i]`
        ];
        let visibleDisabledControl = false;
        for (const selector of selectors) {
          let candidates = [];
          try { candidates = Array.from(document.querySelectorAll(selector)); } catch (_) {}
          for (const candidateNode of candidates) {
            const button = toClickable(candidateNode) || candidateNode;
            if (!button || typeof button.click !== 'function') continue;
            // YouTube can leave hidden/stale disabled controls mounted during a
            // reel transition. Ignore those; only a visible disabled control
            // is evidence that the requested direction is unavailable.
            const style = typeof getComputedStyle === 'function' ? getComputedStyle(button) : null;
            const rect = typeof button.getBoundingClientRect === 'function' ? button.getBoundingClientRect() : null;
            const visible = (!style || (style.display !== 'none' && style.visibility !== 'hidden')) &&
              (!rect || (rect.width > 0 && rect.height > 0));
            if (!visible) continue;
            const disabled = button.disabled === true ||
              String(button.getAttribute?.('aria-disabled') || '').toLowerCase() === 'true' ||
              /(^|\s)(disabled|ytp-button-disabled)(\s|$)/i.test(String(button.className || ''));
            if (disabled) {
              visibleDisabledControl = true;
              continue;
            }
            if (isUsableButton(button)) return { button, blocked: false };
          }
        }
        return { button: null, blocked: visibleDisabledControl };
      };
      const navigateYouTubeShort = async (direction) => {
        if (!isYouTubeShorts) return { success: false };
        const beforeIdentity = getYouTubeShortsIdentity();
        const control = getYouTubeShortsNavigationControl(direction);
        if (control.blocked) {
          return {
            success: false,
            errorCode: 'mediaErrorShortsNavigationUnavailable',
            error: 'YouTube Shorts has no available next/previous Short in the current feed.'
          };
        }
        const waitForShortIdentityChange = async (attempts) => {
          for (let attempt = 0; attempt < attempts; attempt += 1) {
            await pauseFor(100);
            const currentIdentity = getYouTubeShortsIdentity();
            if (currentIdentity && currentIdentity !== beforeIdentity) return true;
          }
          return false;
        };
        if (control.button) {
          try {
            control.button.click();
            // A click is not proof that YouTube moved to another reel. Wait for
            // the route, active renderer, media source, or poster to change.
            if (await waitForShortIdentityChange(30)) {
              return { success: true, navigationStarted: true, method: 'shorts-navigation-button' };
            }
          } catch (_) {}
        }
        const focused = document.activeElement;
        const tagName = String(focused?.tagName || '').toLowerCase();
        if (focused?.isContentEditable || ['input', 'textarea', 'select'].includes(tagName)) {
          return {
            success: false,
            errorCode: 'mediaErrorShortsNavigationUnavailable',
            error: 'Move focus out of a text field before navigating YouTube Shorts.'
          };
        }
        const key = direction === 'next' ? 'ArrowDown' : 'ArrowUp';
        try {
          document.dispatchEvent(new KeyboardEvent('keydown', {
            key, code: key, keyCode: direction === 'next' ? 40 : 38,
            which: direction === 'next' ? 40 : 38,
            bubbles: true, cancelable: true, view: window
          }));
          document.dispatchEvent(new KeyboardEvent('keyup', {
            key, code: key, keyCode: direction === 'next' ? 40 : 38,
            which: direction === 'next' ? 40 : 38,
            bubbles: true, cancelable: true, view: window
          }));
        } catch (_) {
          return {
            success: false,
            errorCode: 'mediaErrorShortsNavigationUnavailable',
            error: 'YouTube Shorts did not accept the navigation command.'
          };
        }
        if (await waitForShortIdentityChange(18)) {
          return { success: true, navigationStarted: true, method: 'shorts-keyboard' };
        }
        return {
          success: false,
          errorCode: 'mediaErrorShortsNavigationUnavailable',
          error: 'YouTube Shorts did not move to another Short. Use the on-page Shorts arrows and try again.'
        };
      };
      const findYoutubeNextRecommendation = async () => {
        if (isSpotify || isYouTubeShorts) return null;
        const currentVideoId = getCurrentYouTubeVideoId();
        const selectors = [
          '#related a[href*="/watch?v="]',
          '#related #contents a[href*="/watch?v="]',
          '#secondary a[href*="/watch?v="]',
          'ytd-watch-next-secondary-results-renderer a[href*="/watch?v="]',
          'ytd-watch-next-secondary-results-renderer a#thumbnail[href*="/watch?v="]',
          'ytd-watch-flexy #secondary a[href*="/watch?v="]',
          'ytd-compact-video-renderer a[href*="/watch?v="]',
          'ytd-compact-video-renderer a#thumbnail[href*="/watch?v="]',
          'ytd-video-renderer a[href*="/watch?v="]',
          'ytd-video-renderer a#thumbnail[href*="/watch?v="]',
          'ytd-rich-item-renderer a[href*="/watch?v="]',
          'ytd-rich-grid-renderer a[href*="/watch?v="]',
          'yt-lockup-view-model a[href*="/watch?v="]',
          'yt-lockup-view-model a#thumbnail[href*="/watch?v="]',
          'ytm-watch-next-secondary-results-renderer a[href*="/watch?v="]',
          'ytm-compact-video-renderer a[href*="/watch?v="]',
          'ytm-video-with-context-renderer a[href*="/watch?v="]',
          'ytm-rich-item-renderer a[href*="/watch?v="]',
          'ytm-rich-grid-renderer a[href*="/watch?v="]'
        ];
        const adSelector = [
          'ytd-ad-slot-renderer', 'ytd-promoted-video-renderer',
          'ytd-promoted-sparkles-web-renderer', 'ytd-in-feed-ad-layout-renderer',
          'ytd-display-ad-renderer', 'ytd-banner-promo-renderer',
          '.video-ads', '.ytp-ad-player-overlay'
        ].join(',');
        const findCandidate = () => {
          const seen = new Set();
          const matches = [];
          for (const selector of selectors) {
            let candidates = [];
            try { candidates = Array.from(document.querySelectorAll(selector)); } catch (_) {}
            for (const candidate of candidates) {
              if (!candidate || seen.has(candidate)) continue;
              seen.add(candidate);
              if (candidate.closest && candidate.closest(adSelector)) continue;
              const renderer = candidate.closest?.(
                'ytd-compact-video-renderer,ytd-video-renderer,ytd-rich-item-renderer,' +
                'yt-lockup-view-model,ytm-compact-video-renderer,ytm-video-with-context-renderer'
              );
              const rendererText = String(renderer?.innerText || renderer?.textContent || '');
              if (/\b(sponsored|advertisement|promoted)\b|реклама|спонсорован/i.test(rendererText)) continue;
              let targetUrl;
              try { targetUrl = new URL(candidate.href || candidate.getAttribute('href') || '', location.href); }
              catch (_) { continue; }
              if (targetUrl.origin !== location.origin || targetUrl.pathname !== '/watch') continue;
              const nextVideoId = targetUrl.searchParams.get('v') || '';
              if (!nextVideoId || nextVideoId === currentVideoId || matches.some((item) => item.videoId === nextVideoId)) continue;
              const style = typeof getComputedStyle === 'function' ? getComputedStyle(candidate) : null;
              if (style && (style.display === 'none' || style.visibility === 'hidden')) continue;
              const rect = typeof candidate.getBoundingClientRect === 'function' ? candidate.getBoundingClientRect() : null;
              if (rect && (rect.width <= 0 || rect.height <= 0)) continue;
              matches.push({ candidate, url: targetUrl.href, videoId: nextVideoId });
            }
          }
          if (!matches.length) return null;
          if (readCustomYoutubeShuffle() && matches.length > 1) {
            return matches[Math.floor(Math.random() * matches.length)];
          }
          return matches[0];
        };
        // YouTube hydrates recommendations asynchronously and can take several
        // seconds after the player becomes ready. Observe the recommendations
        // container instead of repeatedly querying the entire page; throttle
        // callbacks and ignore player class/style churn to avoid a busy loop.
        const waitForCandidate = async (timeoutMs = 6500) => {
          const immediate = findCandidate();
          if (immediate) return immediate;
          const observationRoot = document.querySelector('#related') ||
            document.querySelector('#secondary') || document.querySelector('ytd-watch-flexy') ||
            document.body || document.documentElement;
          if (typeof MutationObserver === 'function' && observationRoot) {
            return new Promise((resolve) => {
              let settled = false;
              let scanTimer = null;
              let timeoutTimer = null;
              let observer = null;
              const finish = (value) => {
                if (settled) return;
                settled = true;
                if (observer) observer.disconnect();
                if (scanTimer !== null) clearTimeout(scanTimer);
                if (timeoutTimer !== null) clearTimeout(timeoutTimer);
                resolve(value || null);
              };
              const scan = () => {
                scanTimer = null;
                const found = findCandidate();
                if (found) finish(found);
              };
              try {
                observer = new MutationObserver(() => {
                  if (settled || scanTimer !== null) return;
                  scanTimer = setTimeout(scan, 180);
                });
                observer.observe(observationRoot, {
                  childList: true,
                  subtree: true,
                  attributes: true,
                  // Avoid observing class/style churn from the video player's
                  // progress bar; recommendation anchors announce hydration via
                  // childList/href/visibility attributes.
                  attributeFilter: ['href', 'hidden', 'aria-hidden', 'aria-label']
                });
                timeoutTimer = setTimeout(() => finish(findCandidate()), timeoutMs);
                // Recheck after observation is active to close the race between
                // the initial scan and observer registration.
                scanTimer = setTimeout(scan, 80);
              } catch (_) {
                if (observer) observer.disconnect();
                finish(null);
              }
            });
          }
          const deadline = Date.now() + timeoutMs;
          while (Date.now() < deadline) {
            await pauseFor(250);
            const found = findCandidate();
            if (found) return found;
          }
          return findCandidate();
        };
        return waitForCandidate(6500);
      };
      const advanceYouTubePlayerQueue = async () => {
        if (isSpotify) return false;
        const player = document.getElementById('movie_player');
        if (!player || typeof player.nextVideo !== 'function') return false;
        const beforeId = getCurrentYouTubeVideoId();
        const getPlayerVideoId = () => {
          try { return String(player.getVideoData?.()?.video_id || ''); } catch (_) { return ''; }
        };
        const beforePlayerId = getPlayerVideoId();
        try { player.nextVideo(); } catch (_) { return false; }
        for (let attempt = 0; attempt < 16; attempt += 1) {
          await pauseFor(100);
          if (getCurrentYouTubeVideoId() !== beforeId ||
              (beforePlayerId && getPlayerVideoId() && getPlayerVideoId() !== beforePlayerId)) return true;
        }
        return false;
      };
      const isPlaying = () => {
        // On Spotify the player button is the most reliable source of truth.
        // Its audio element may be a silent/transitioning media node and can lag
        // behind the Web Player's actual transport state.
        if (isSpotify && playPauseButton) {
          const label = `${getButtonLabel(playPauseButton)} ${labelOf(playPauseButton)}`.toLowerCase();
          if (/\bpause\b|пауза|призупин/i.test(label)) return true;
          if (/\bplay\b|воспроизвест|відтвор/i.test(label)) return false;
        }
        if (media && typeof media.paused === 'boolean') return !media.paused && !media.ended;
        return /pause|пауза|призупин/i.test(getButtonLabel(playPauseButton));
      };

      if (command === 'status') return { success: true, playing: isPlaying(), shuffle: readShuffleState(), shuffleMode: readShuffleMode(), repeat: readRepeatState(), repeatMode: readRepeatMode(), platform: isTikTok ? 'tiktok' : (isSpotify ? 'spotify' : 'youtube'), ...readMediaTimeline(media) };

      const wasPlaying = isPlaying();
      if (command === 'toggle') {
        if (isSpotify) {
          // Spotify's React transport button is authoritative. Do not call the
          // underlying audio element first and then click again: on some Web
          // Player builds this produces a double-toggle (play immediately paused).
          if (playPauseButton) {
            playPauseButton.click();
          } else if (media) {
            try {
              if (wasPlaying) media.pause();
              else await Promise.resolve(media.play());
            } catch (_) {
              return { success: false, errorCode: 'mediaErrorPlaybackFailed', error: 'Spotify could not change playback. Use the player controls on the site.' };
            }
          } else {
            return { success: false, errorCode: 'mediaErrorPlaybackUnavailable', error: 'Spotify playback controls are not available. Start a track first.' };
          }
        } else {
          let mediaCommandFailed = false;
          if (media) {
            try {
              if (wasPlaying) media.pause();
              else await Promise.resolve(media.play());
            } catch (_) { mediaCommandFailed = true; }
            await pauseFor(120);
          }
          // YouTube can guard its media element; fall back to its native button.
          if ((!media || mediaCommandFailed || isPlaying() === wasPlaying) && playPauseButton) {
            playPauseButton.click();
          }
        }
        for (let attempt = 0; attempt < 20; attempt += 1) {
          await pauseFor(70);
          if (isPlaying() !== wasPlaying) break;
        }
        if (isPlaying() === wasPlaying) {
          return { success: false, errorCode: 'mediaErrorPlaybackNotChanged', error: 'The player did not change playback state. Make sure a track or video is loaded.' };
        }
      } else if (command === 'shuffle') {
        const wasMode = readShuffleMode();
        const wasEnabled = wasMode !== 'off';
        const customYoutubeShuffleActive = getCustomYoutubeShufflePreference() !== null;
        let nextMode = 'off';
        if (isTikTok) {
          nextMode = wasEnabled ? 'off' : 'shuffle';
          setTikTokShuffleEnabled(nextMode !== 'off');
        } else if (isSpotify) {
          let liveShuffleButton = getCurrentSpotifyShuffleButton();
          let shuffleTarget = toClickable(liveShuffleButton);
          if (!shuffleTarget || !isUsableButton(shuffleTarget)) {
            return { success: false, errorCode: 'mediaErrorShuffleUnavailableSpotify', error: 'Spotify Shuffle is unavailable here. Start a track and make sure the Now Playing bar is visible.' };
          }
          const smartShuffleAvailable = isSmartShuffleAvailable(shuffleTarget);
          const expectedMode = nextSpotifyShuffleMode(wasMode, smartShuffleAvailable);
          const originalLabel = labelOf(shuffleTarget);
          const originalPressed = shuffleTarget.getAttribute('aria-pressed');
          const originalClass = typeof shuffleTarget.className === 'string' ? shuffleTarget.className : String(shuffleTarget.getAttribute('class') || '');
          // Click the currently mounted Spotify control once. Mark the click so
          // the native-click bridge does not double-advance the stored mode.
          // Spotify may keep aria-pressed=false stale even though the click worked.
          try { window.__vcpSpotifyShuffleProgrammaticClick = true; } catch (_) {}
          shuffleTarget.click();
          setTimeout(() => { try { window.__vcpSpotifyShuffleProgrammaticClick = false; } catch (_) {} }, 500);
          let observedState = null;
          let observedMode = null;
          let observedButton = shuffleTarget;
          for (let attempt = 0; attempt < 24; attempt += 1) {
            await pauseFor(100);
            liveShuffleButton = getCurrentSpotifyShuffleButton();
            observedButton = toClickable(liveShuffleButton) || shuffleTarget;
            observedMode = readSpotifyShuffleModeFromDom(observedButton);
            observedState = readButtonToggleState(observedButton, 'shuffle');
            if (observedMode && observedMode !== wasMode && !(wasMode === 'smart' && observedMode === 'shuffle' && observedState === true)) break;
            if (wasMode === 'off' && observedState === true) break;
            if (wasMode === 'shuffle' && (observedState === true || observedState === false)) break;
            if (wasMode === 'smart' && observedState === false) break;
          }
          const currentLabel = labelOf(observedButton);
          const currentClass = typeof observedButton.className === 'string' ? observedButton.className : String(observedButton.getAttribute('class') || '');
          const mountedNodeChanged = observedButton !== shuffleTarget;
          const visualStateChanged = currentLabel !== originalLabel || currentClass !== originalClass ||
            observedButton.getAttribute('aria-pressed') !== originalPressed || mountedNodeChanged;

          if (observedMode && observedMode !== wasMode) {
            nextMode = observedMode;
          } else if (wasMode === 'off') {
            // The click was dispatched to the live Now Playing Shuffle control.
            // A stale aria-pressed=false is not evidence that Spotify ignored it.
            nextMode = 'shuffle';
          } else if (wasMode === 'shuffle') {
            const explicitlyDisabled = /(?:turn on|enable|shuffle off|включить|увімкнути)/i.test(labelOf(observedButton));
            // Only advance to Smart Shuffle when the live Now Playing DOM exposes
            // a Smart Shuffle affordance. In album/liked-songs contexts without it,
            // the expected cycle is simply off -> shuffle -> off.
            if (observedState === false && (explicitlyDisabled || !visualStateChanged)) nextMode = 'off';
            else if (smartShuffleAvailable) nextMode = 'smart';
            else nextMode = observedState === false ? 'off' : 'shuffle';
          } else {
            // Smart Shuffle -> off. Spotify's accessible state may lag behind the click.
            nextMode = 'off';
          }
          if (!['off', 'shuffle', 'smart'].includes(nextMode)) nextMode = expectedMode;
          writeStoredSpotifyShuffleMode(nextMode);
        } else if (customYoutubeShuffleActive) {
          // YouTube does not expose a Smart Shuffle state; its custom mode remains on/off.
          if (shuffleButton) shuffleButton.click();
          nextMode = wasEnabled ? 'off' : 'shuffle';
          writeCustomYoutubeShuffle(nextMode !== 'off');
        } else if (shuffleButton) {
          const shuffleTarget = toClickable(shuffleButton);
          if (!isUsableButton(shuffleTarget)) {
            return { success: false, errorCode: 'mediaErrorShuffleUnavailable', error: 'Shuffle is unavailable on this page.' };
          }
          shuffleTarget.click();
          let nextState = null;
          for (let attempt = 0; attempt < 10; attempt += 1) {
            await pauseFor(80);
            nextState = readButtonToggleState(shuffleButton, 'shuffle');
            if (nextState !== null && nextState !== wasEnabled) break;
          }
          nextMode = nextState === null ? (wasEnabled ? 'off' : 'shuffle') : (nextState ? 'shuffle' : 'off');
          if (nextState === null || nextState === wasEnabled) writeCustomYoutubeShuffle(nextMode !== 'off');
        } else {
          // On standalone YouTube video, Shuffle randomizes a recommendation selected by Next.
          nextMode = wasEnabled ? 'off' : 'shuffle';
          writeCustomYoutubeShuffle(nextMode !== 'off');
        }
        const shuffleMode = isSpotify ? nextMode : readShuffleMode();
        return { success: true, playing: isPlaying(), shuffle: shuffleMode !== 'off', shuffleMode, repeat: readRepeatState(), repeatMode: readRepeatMode(), platform: isTikTok ? 'tiktok' : (isSpotify ? 'spotify' : 'youtube') };
      } else if (command === 'repeat') {
        const wasMode = readRepeatMode();
        const wasEnabled = wasMode !== 'off';
        const customYoutubeRepeatActive = getCustomYoutubeRepeatPreference() !== null;
        if (isTikTok) {
          const nextEnabled = !wasEnabled;
          if (nextEnabled && !findTikTokActiveVideo()) {
            return { success: false, errorCode: 'mediaErrorTikTokRepeatUnavailable', error: 'TikTok has not mounted the active video yet. Start playback and try Repeat again.' };
          }
          writeCustomYoutubeRepeat(nextEnabled);
          const repeatResult = setTikTokRepeatEnabled(nextEnabled);
          if (nextEnabled && (!repeatResult?.success || !repeatResult?.applied)) {
            writeCustomYoutubeRepeat(false);
            setTikTokRepeatEnabled(false);
            return { success: false, errorCode: 'mediaErrorTikTokRepeatUnavailable', error: 'TikTok did not allow Repeat to be applied to the active video. Start playback and try again.' };
          }
        } else if (isSpotify) {
          if (!repeatButton) {
            return { success: false, errorCode: 'mediaErrorRepeatUnavailableSpotify', error: 'Spotify repeat control is unavailable. Start a track and open the player controls.' };
          }
          const nextModeForFallback = wasMode === 'off' ? 'context' : wasMode === 'context' ? 'track' : 'off';
          repeatButton.click();
          let nextMode = null;
          for (let attempt = 0; attempt < 12; attempt += 1) {
            await pauseFor(80);
            nextMode = readSpotifyRepeatMode();
            if (nextMode && nextMode !== wasMode) break;
          }
          if (!nextMode || nextMode === wasMode) {
            // Some Spotify builds omit aria-checked updates from the cloned DOM.
            // Still keep a page-session mode so the next click advances the cycle.
            nextMode = nextModeForFallback;
          }
          storeSpotifyRepeatMode(nextMode);
        } else if (customYoutubeRepeatActive && media) {
          try {
            if (repeatButton) repeatButton.click();
            media.loop = !wasEnabled;
            writeCustomYoutubeRepeat(!wasEnabled);
          } catch (_) {
            return { success: false, errorCode: 'mediaErrorRepeatFailed', error: 'Could not change video repeat mode.' };
          }
        } else if (repeatButton) {
          repeatButton.click();
          await pauseFor(180);
          const nextState = readButtonToggleState(repeatButton, 'repeat');
          if ((nextState === null || nextState === wasEnabled) && media) {
            try {
              media.loop = !wasEnabled;
              writeCustomYoutubeRepeat(!wasEnabled);
            } catch (_) {
              return { success: false, errorCode: 'mediaErrorRepeatFailed', error: 'Could not change video repeat mode.' };
            }
          } else if (nextState === null || nextState === wasEnabled) {
            return { success: false, errorCode: 'mediaErrorRepeatNotChanged', error: 'The player did not change repeat mode. Try using the repeat control on the site.' };
          }
        } else if (media) {
          try {
            media.loop = !wasEnabled;
            writeCustomYoutubeRepeat(!wasEnabled);
          } catch (_) {
            return { success: false, errorCode: 'mediaErrorRepeatFailed', error: 'Could not change video repeat mode.' };
          }
        } else {
          return { success: false, errorCode: 'mediaErrorRepeatUnavailable', error: 'The repeat control is unavailable on this page.' };
        }
        const repeatMode = readRepeatMode();
        return { success: true, playing: isPlaying(), shuffle: readShuffleState(), shuffleMode: readShuffleMode(), repeat: repeatMode !== 'off', repeatMode, platform: isTikTok ? 'tiktok' : (isSpotify ? 'spotify' : 'youtube') };
      } else if (command === 'previous') {
        if (isYouTubeShorts) {
          const navigation = await navigateYouTubeShort('previous');
          if (!navigation.success) return navigation;
          return { success: true, playing: wasPlaying, shuffle: readShuffleState(), shuffleMode: readShuffleMode(), repeat: readRepeatState(), repeatMode: readRepeatMode(), platform: 'youtube', navigationStarted: true };
        }
        if (previousButton) {
          // Spotify's Previous button restarts the current track after a few seconds.
          // Rewind first so one click consistently selects the previous track.
          if (isSpotify && media && Number.isFinite(Number(media.currentTime)) && Number(media.currentTime) > 3) {
            try { media.currentTime = 0; } catch (_) {}
            for (let attempt = 0; attempt < 8 && Number(media.currentTime) > 3; attempt += 1) {
              await pauseFor(50);
            }
          }
          previousButton.click();
        } else if (!isSpotify && media) {
          // A standalone YouTube video has no previous item; replay it from the beginning.
          try { media.currentTime = 0; } catch (_) {
            return { success: false, errorCode: 'mediaErrorPreviousUnavailable', error: 'Could not rewind the current video.' };
          }
        } else {
          return { success: false, errorCode: 'mediaErrorPreviousUnavailable', error: 'The previous-track control is unavailable. Open a playlist or queue first.' };
        }
      } else if (command === 'next') {
        if (isYouTubeShorts) {
          const navigation = await navigateYouTubeShort('next');
          if (!navigation.success) return navigation;
          return { success: true, playing: wasPlaying, shuffle: readShuffleState(), shuffleMode: readShuffleMode(), repeat: readRepeatState(), repeatMode: readRepeatMode(), platform: 'youtube', navigationStarted: true };
        }
        const useRandomYoutubeRecommendation = !isSpotify && readCustomYoutubeShuffle();
        if (nextButton && !useRandomYoutubeRecommendation) {
          nextButton.click();
        } else if (!isSpotify) {
          // Use the player queue normally; custom Shuffle bypasses ordered queues
          // and chooses randomly from the available recommendations below.
          const advancedByPlayer = useRandomYoutubeRecommendation ? false : await advanceYouTubePlayerQueue();
          if (advancedByPlayer) {
            return { success: true, playing: wasPlaying, shuffle: readShuffleState(), shuffleMode: readShuffleMode(), repeat: readRepeatState(), repeatMode: readRepeatMode(), platform: 'youtube', navigationStarted: true };
          }
          // Then use the first real recommendation from all known desktop/mobile
          // layouts. Navigate by URL if the site's synthetic click handler does not.
          const recommendation = await findYoutubeNextRecommendation();
          if (recommendation) {
            const beforeId = getCurrentYouTubeVideoId();
            try { recommendation.candidate.click(); } catch (_) {}
            for (let attempt = 0; attempt < 12; attempt += 1) {
              await pauseFor(120);
              if (getCurrentYouTubeVideoId() !== beforeId) {
                return { success: true, playing: wasPlaying, shuffle: readShuffleState(), shuffleMode: readShuffleMode(), repeat: readRepeatState(), repeatMode: readRepeatMode(), platform: 'youtube', navigationStarted: true };
              }
            }
            try {
              location.assign(recommendation.url);
              return { success: true, playing: wasPlaying, shuffle: readShuffleState(), shuffleMode: readShuffleMode(), repeat: readRepeatState(), repeatMode: readRepeatMode(), platform: 'youtube', navigationStarted: true };
            } catch (_) {
              return { success: false, errorCode: 'mediaErrorNextOpenFailed', error: 'YouTube found the next video but could not open it.' };
            }
          }
          return { success: false, errorCode: 'mediaErrorNextUnavailableYoutube', error: 'YouTube has not made the next video available yet. Make sure recommendations have loaded, then try Next again.' };
        } else {
          return { success: false, errorCode: 'mediaErrorNextUnavailableSpotify', error: 'Spotify has no next track available. Start a track or open a queue/playlist first.' };
        }
      }
      await pauseFor(120);
      return { success: true, playing: isPlaying(), shuffle: readShuffleState(), shuffleMode: readShuffleMode(), repeat: readRepeatState(), repeatMode: readRepeatMode(), platform: isSpotify ? 'spotify' : 'youtube' };
    }
  }).catch((error) => {
    console.warn('Media-control script could not be injected into the active player:', errorMessage(error));
    return null;
  });
  if (!results) return { success: false, errorCode: 'mediaErrorControlUnavailable', error: 'The active player did not allow a control script to run. Reload the player tab and try again.' };
  const result = results && results[0] && results[0].result;
  return result && typeof result.success === 'boolean' ? result : { success: false, errorCode: 'mediaErrorNoResult', error: 'The player did not return a result.' };
}

// EN: Checks that a command comes from this extension’s own popup document.
// RU: Проверяет, что команда пришла из собственного popup-документа расширения.
// UK: Перевіряє, що команда надійшла з власного popup-документа розширення.
function isTrustedPopupSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id || typeof sender.url !== 'string') return false;
  try {
    const senderUrl = new URL(sender.url);
    const popupUrl = new URL(chrome.runtime.getURL('popup.html'));
    // Allow only the exact popup document; query/hash parameters are used by
    // dedicated import and showcase tabs and do not widen the trusted path.
    return senderUrl.origin === popupUrl.origin && senderUrl.pathname === popupUrl.pathname;
  } catch (_) {
    return false;
  }
}

// Shared with offscreen.js through shared/validation.js.
function validAudioSettingsMessage(message) {
  return VCPValidation.isValidAudioSettingsMessage(message, { requireTabId: true });
}

// EN: Applies a validated volume/EQ command to the active offscreen audio graph.
// RU: Применяет проверенную команду громкости и эквалайзера к активному аудиографу.
// UK: Застосовує перевірену команду гучності й еквалайзера до активного аудіографа.
async function handleVolumeUpdate(message) {
  await reconcileCapturedTabState();
  const normalizedMessage = VCPValidation.normalizeAudioSettingsMessage(message);
  if (!normalizedMessage || !validAudioSettingsMessage(normalizedMessage) || normalizedMessage.tabId !== currentCapturedTabId) {
    return { success: false, error: 'Invalid or inactive tab audio request.' };
  }
  message = normalizedMessage;

  const activeTab = await getActiveSupportedPlayerTab(message.tabId);
  if (!activeTab || activeTab.id !== currentCapturedTabId) {
    return { success: false, error: 'Volume changes are limited to the active captured player tab.' };
  }

  // Live volume preference writes share captureQueue with STOP_CAPTURE. Therefore
  // an earlier SET_VOLUME is reset by a later stop, while a late update after stop
  // is rejected above and cannot restore a stale boosted value.
  if (message.persistVolumePreference === true) {
    if (message.serviceProfileStorageKey) {
      await chrome.storage.local.set({
        [message.serviceProfileStorageKey]: { ...message.serviceAudioProfile, volume: message.volume }
      });
    } else {
      await chrome.storage.local.set({ volume: message.volume });
    }
  }

  // The page indicator is optional; failure to message the page must not affect audio.
  chrome.tabs.sendMessage(message.tabId, {
    type: 'SET_VOLUME',
    volume: message.volume,
    muted: message.muted
  }).catch((error) => {
    // The floating indicator is optional; keep audio control working but leave a
    // rate-limited diagnostic when the content script is missing after navigation.
    const now = Date.now();
    if (now - lastVolumeIndicatorWarningAt >= 5000) {
      lastVolumeIndicatorWarningAt = now;
      console.debug('Page volume indicator is unavailable; audio processing remains active:', errorMessage(error));
    }
  });

  const sessionSceneData = await chrome.storage.session.get('smartSceneStatus').catch(() => ({}));
  const currentSceneStatus = sessionSceneData && sessionSceneData.smartSceneStatus;
  const voiceDynamicsScene = currentSceneStatus && currentSceneStatus.enabled === true &&
    currentSceneStatus.tabId === message.tabId &&
    ['music', 'movies', 'games', 'podcasts'].includes(currentSceneStatus.scene)
      ? currentSceneStatus.scene : '';

  const result = await sendToOffscreen({
    type: 'UPDATE_VOLUME',
    volume: message.volume,
    muted: message.muted,
    bassBoostEnabled: message.bassBoostEnabled,
    bassBoostDb: message.bassBoostDb,
    bassToneMode: message.bassToneMode,
    voiceBoostEnabled: message.voiceBoostEnabled,
    voiceBoostDb: message.voiceBoostDb,
    voiceToneMode: message.voiceToneMode,
    voiceDeEsserEnabled: message.voiceDeEsserEnabled,
    voiceCompressionEnabled: message.voiceCompressionEnabled,
    voiceDetectorEnabled: message.voiceDetectorEnabled,
    voiceDynamicsMode: message.voiceDynamicsMode,
    voiceDeEsserAmount: message.voiceDeEsserAmount,
    voiceCompressionAmount: message.voiceCompressionAmount,
    voiceDetectorSensitivity: message.voiceDetectorSensitivity,
    equalizerEnabled: message.equalizerEnabled,
    equalizerAuto: message.equalizerAuto,
    equalizerBands: message.equalizerBands,
    parametricEqEnabled: message.parametricEqEnabled,
    parametricEqAuto: message.parametricEqAuto,
    parametricEqMode: message.parametricEqMode,
    parametricEqBands: message.parametricEqBands,
    parametricEqPreampDb: message.parametricEqPreampDb,
    protectionMode: message.protectionMode,
    deviceTuningType: message.deviceTuningType,
    deviceTuningStrength: message.deviceTuningStrength,
    deviceCalibrationProfile: message.deviceCalibrationProfile,
    peakLimiterEnabled: message.peakLimiterEnabled,
    nightModeEnabled: message.nightModeEnabled,
    compressorEnabled: message.compressorEnabled,
    compressorStrength: message.compressorStrength,
    stereoWidth: message.stereoWidth,
    crossfeedEnabled: message.crossfeedEnabled,
    crossfeedAmount: message.crossfeedAmount,
    bassEnhancerEnabled: message.bassEnhancerEnabled,
    bassEnhancerAmount: message.bassEnhancerAmount,
    spatialEnabled: message.spatialEnabled,
    spatialAmount: message.spatialAmount,
    advancedControlModes: message.advancedControlModes,
    ...(voiceDynamicsScene ? { voiceDynamicsScene } : {}),
    bassManualOverride: message.bassManualOverride === true,
    voiceManualOverride: message.voiceManualOverride === true
  });
  if (!result || result.success !== true) {
    const detail = result && typeof result.error === 'string' ? result.error : 'No acknowledgement from the audio processor.';
    console.warn('Audio processor did not confirm volume/EQ settings:', detail);
    return { success: false, error: detail };
  }
  return { success: true };
}

// EN: Serializes service-profile writes with capture start/stop so stale popup saves cannot restore boosted volume.
// RU: Сериализует сохранение профиля сервиса с запуском/остановкой захвата, чтобы устаревшая запись popup не вернула повышенную громкость.
// UK: Серіалізує збереження профілю сервісу із запуском/зупинкою захоплення, щоб застарілий запис popup не повернув підвищену гучність.
async function handleServiceProfilePersistence(message) {
  if (!VCPValidation.isValidServiceProfilePersistenceMessage(message)) {
    return { success: false, error: 'Invalid service audio profile.' };
  }

  await reconcileCapturedTabState();
  const { serviceProfileStorageKey } = message;
  const profileToPersist = { ...message.serviceAudioProfile };
  let requestedCaptureIsActive = false;

  if (Number.isInteger(message.tabId) && message.tabId === currentCapturedTabId) {
    const activeTab = await getActiveSupportedPlayerTab(message.tabId).catch(() => null);
    requestedCaptureIsActive = Boolean(activeTab && activeTab.id === currentCapturedTabId);
  }

  // A profile edit made during capture may arrive after STOP_CAPTURE. Keep the
  // worker's current volume (the stop path has reset it to 1.0) while retaining
  // the user's other profile edits. Queue order decides which value is current.
  if (Number.isInteger(message.tabId) && !requestedCaptureIsActive) {
    const stored = await chrome.storage.local.get(serviceProfileStorageKey);
    const storedProfile = stored && stored[serviceProfileStorageKey];
    const storedVolume = storedProfile && Number.isFinite(storedProfile.volume)
      ? storedProfile.volume : 1;
    profileToPersist.volume = Math.min(6, Math.max(0, storedVolume));
  }

  await chrome.storage.local.set({ [serviceProfileStorageKey]: profileToPersist });
  return { success: true, appliedToActiveCapture: requestedCaptureIsActive };
}

// EN: Message router: offscreen status is accepted from the offscreen document; user commands only from popup.html.
// RU: Маршрутизатор сообщений: статус аудио принимается от offscreen, пользовательские команды - только от popup.html.
// UK: Маршрутизатор повідомлень: статус аудіо приймається від offscreen, команди користувача - лише від popup.html.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return;

  if (message.type === 'RUN_ACTIVE_GRAPH_SELF_CALIBRATION') {
    const popupUrl = chrome.runtime.getURL('popup.html');
    const trustedPopup = Boolean(sender && sender.id === chrome.runtime.id &&
      (sender.url === popupUrl || sender.documentUrl === popupUrl ||
        (typeof sender.url === 'string' && sender.url.startsWith(`${popupUrl}?`))));
    if (!trustedPopup) return;
    const calibrationTask = enqueueCaptureTask(async () => {
      await reconcileCapturedTabState();
      if (!Number.isInteger(currentCapturedTabId)) {
        return { success: false, error: 'Start capture on a supported media tab before calibration.' };
      }
      return sendToOffscreen({ type: 'RUN_ACTIVE_GRAPH_SELF_CALIBRATION' });
    });
    calibrationTask.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'AUDIO_ENGINE_FAULT') {
    const offscreenUrl = chrome.runtime.getURL('offscreen.html');
    const trustedOffscreen = Boolean(sender && sender.id === chrome.runtime.id &&
      (sender.url === offscreenUrl || sender.documentUrl === offscreenUrl));
    if (!trustedOffscreen || !Number.isInteger(message.tabId) || message.tabId !== currentCapturedTabId) return;
    const recoveryTask = enqueueCaptureTask(async () => {
      if (currentCapturedTabId !== message.tabId) return { success: true, stale: true };
      console.warn('Offscreen AudioContext failed to recover; releasing capture and restoring 100% volume.', message.reason || 'unknown');
      await handleStopCapture();
      return { success: true, stopped: true };
    });
    recoveryTask.then(sendResponse, (error) => sendResponse({ success: false, error: errorMessage(error) }));
    return true;
  }

  // Persist a compact audio-quality sample only when it comes from our offscreen document
  // and belongs to the currently captured tab. Keep the history bounded to avoid storage growth.
  if (message.type === 'AUDIO_QUALITY_SAMPLE') {
    const offscreenUrl = chrome.runtime.getURL('offscreen.html');
    const trustedOffscreen = Boolean(sender && sender.id === chrome.runtime.id &&
      (sender.url === offscreenUrl || sender.documentUrl === offscreenUrl));
    if (!trustedOffscreen || message.target !== 'history' || !Number.isInteger(message.tabId) || message.tabId !== currentCapturedTabId) return;
    const sample = {
      timestamp: Number.isFinite(message.timestamp) ? Math.max(0, Math.floor(message.timestamp)) : Date.now(),
      rmsDb: Number.isFinite(message.rmsDb) ? Math.max(-100, Math.min(6, message.rmsDb)) : null,
      peakDb: Number.isFinite(message.peakDb) ? Math.max(-100, Math.min(12, message.peakDb)) : null,
      shortTermLufs: Number.isFinite(message.shortTermLufs) ? Math.max(-70, Math.min(6, message.shortTermLufs)) : null,
      truePeakDbtp: Number.isFinite(message.truePeakDbtp) ? Math.max(-100, Math.min(12, message.truePeakDbtp)) : null,
      clipping: message.clipping === true
    };
    if (sample.rmsDb === null && sample.peakDb === null) return;
    const persistTask = audioQualityHistoryWriteQueue.catch(() => undefined).then(async () => {
      const stored = await chrome.storage.local.get('audioQualityHistory');
      const history = Array.isArray(stored.audioQualityHistory) ? stored.audioQualityHistory.slice(-179) : [];
      const last = history[history.length - 1];
      if (last && sample.timestamp - Number(last.timestamp || 0) < 3000) return { success: true, skipped: true };
      history.push(sample);
      await chrome.storage.local.set({ audioQualityHistory: history.slice(-180) });
      return { success: true, saved: true };
    });
    audioQualityHistoryWriteQueue = persistTask.then(() => undefined, () => undefined);
    persistTask.then(sendResponse, (error) => sendResponse({ success: false, error: errorMessage(error) }));
    return true;
  }

  // The offscreen document publishes genre-analysis status; persist it here
  // instead of depending on chrome.storage being exposed in the offscreen context.
  // Accept only messages originating from our exact offscreen URL.
  if (message.type === 'AUTO_GENRE_STATUS') {
    const offscreenUrl = chrome.runtime.getURL('offscreen.html');
    const trustedOffscreen = Boolean(sender && sender.id === chrome.runtime.id &&
      (sender.url === offscreenUrl || sender.documentUrl === offscreenUrl));
    if (!trustedOffscreen) return;
    if (message.target !== 'popup') return;

    const validGenre = allowedGenreIdSet.has(message.genre);
    const persistedStatus = {
      enabled: message.enabled === true,
      active: message.active === true,
      genre: validGenre ? message.genre : null,
      confidence: typeof message.confidence === 'number' && Number.isFinite(message.confidence)
        ? Math.max(0, Math.min(1, message.confidence)) : 0,
      source: message.source === 'metadata' || message.source === 'title' || message.source === 'audio' ? message.source : null,
      trackId: typeof message.trackId === 'string' && message.trackId.length <= 280 ? message.trackId : '',
      trackTitle: typeof message.trackTitle === 'string' && message.trackTitle.length <= 500 ? message.trackTitle : '',
      bassBoostEnabled: validGenre && typeof message.bassBoostEnabled === 'boolean' ? message.bassBoostEnabled : null,
      bassBoostDb: validGenre && Number.isFinite(message.bassBoostDb) ? Math.max(0, Math.min(12, message.bassBoostDb)) : null,
      voiceBoostEnabled: validGenre && typeof message.voiceBoostEnabled === 'boolean' ? message.voiceBoostEnabled : null,
      voiceBoostDb: validGenre && Number.isFinite(message.voiceBoostDb) ? Math.max(0, Math.min(8, message.voiceBoostDb)) : null,
      volumeTrimDb: validGenre && Number.isFinite(message.volumeTrimDb) ? Math.max(-2, Math.min(1, message.volumeTrimDb)) : null,
      graphicEqBands: validGenre && Array.isArray(message.graphicEqBands) && message.graphicEqBands.length === 5 && message.graphicEqBands.every((value) => Number.isFinite(value))
        ? message.graphicEqBands.map((value) => Math.max(-3, Math.min(3, Math.round(value * 2) / 2))) : null,
      bassManualOverride: message.bassManualOverride === true,
      voiceManualOverride: message.voiceManualOverride === true,
      state: allowedGenreStateSet.has(message.state) ? message.state : 'detecting',
      updatedAt: typeof message.updatedAt === 'number' && Number.isFinite(message.updatedAt)
        ? message.updatedAt : Date.now()
    };

    try {
      const storageArea = chrome.storage && chrome.storage.session;
      if (storageArea && typeof storageArea.set === 'function') {
        // Confidence can fluctuate on every analysis pass. Persist only material
        // status changes and confidence changes of at least 0.1 to avoid excess I/O.
        persistedStatus.confidence = Math.round(persistedStatus.confidence * 10) / 10;
        const persistenceSnapshot = { ...persistedStatus };
        delete persistenceSnapshot.updatedAt;
        const persistenceSignature = JSON.stringify(persistenceSnapshot);
        if (persistenceSignature !== lastPersistedAutoGenreStatusSignature) {
          lastPersistedAutoGenreStatusSignature = persistenceSignature;
          // Serialize writes so a slow older track cannot overwrite a newer status.
          enqueueAutoGenreStatusPersistence(storageArea, persistedStatus, persistenceSignature);
        }
      } else {
        console.warn('Storage API unavailable while persisting automatic genre status.');
      }
    } catch (error) {
      console.warn('Could not persist automatic genre status:', errorMessage(error));
    }
    return false;
  }

  // A dedicated YouTube visit message records the actual video independently
  // from metadata sync, genre detection and the audio-capture queue.
  if (message.type === 'YT_VIDEO_SEEN') {
    const visitTask = recordYouTubeVideoSeenFromContent(message, sender);
    visitTask.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, reason: 'history-write-failed', error: errorMessage(error) })
    );
    return true;
  }

  // Track metadata comes only from our top-frame content script and only affects
  // the tab that the extension is already capturing. It cannot start/stop capture.
  if (message.type === 'MEDIA_TRACK_CHANGED') {
    const senderUrl = sender && typeof sender.url === 'string' ? sender.url : '';
    const senderPlatform = getSupportedCapturePlatform(senderUrl);
    const allowedTrackPrefixes = { youtube: 'youtube:', spotify: 'spotify:', soundcloud: 'soundcloud:', tiktok: 'tiktok:', twitch: 'twitch:', kick: 'kick:' };
    const expectedTrackPrefix = allowedTrackPrefixes[message.platform];
    const validTrackId = typeof message.trackId === 'string' && message.trackId.length > 0 && message.trackId.length <= 280 &&
      typeof expectedTrackPrefix === 'string' && message.trackId.startsWith(expectedTrackPrefix);
    const trustedContentSender = Boolean(sender && sender.id === chrome.runtime.id &&
      Number.isInteger(sender.tab && sender.tab.id) && (sender.frameId === undefined || sender.frameId === 0) &&
      senderPlatform && expectedTrackPrefix && message.platform === senderPlatform);
    const genreHintsValid = message.genreHints === undefined || (Array.isArray(message.genreHints) && message.genreHints.length <= 24 &&
      message.genreHints.every((hint) => typeof hint === 'string' && hint.length <= 100));
    const artworkFieldValid = message.artworkUrl === undefined || message.artworkUrl === null ||
      (typeof message.artworkUrl === 'string' && message.artworkUrl.length <= 2048);
    if (!trustedContentSender || typeof message.title !== 'string' || message.title.length > 500 || !validTrackId || !genreHintsValid || !artworkFieldValid) return false;
    const tabId = sender.tab.id;
    const task = enqueueCaptureTask(async () => {
      await reconcileCapturedTabState();
      if (currentCapturedTabId !== tabId) {
        return { success: false, retry: false, reason: 'capture-not-active' };
      }
      const capturedTab = await chrome.tabs.get(tabId).catch(() => null);
      if (!capturedTab || getSupportedCapturePlatform(capturedTab.url) !== message.platform) {
        return { success: false, retry: true, retryAfterMs: 700, reason: 'tab-url-not-ready' };
      }
      // A YouTube SPA can emit its navigation event before chrome.tabs.get() reflects
      // the new URL. Reject stale metadata explicitly and let content.js retry it;
      // never silently consume the one and only notification for a new video.
      const currentUrlTrackId = getTrackIdFromUrl(capturedTab.url);
      if (currentUrlTrackId && currentUrlTrackId !== message.trackId) {
        return { success: false, retry: true, retryAfterMs: 450, reason: 'stale-spa-url' };
      }
      const safeTitle = message.title.trim().slice(0, 500) || 'YouTube video';
      if (message.platform === 'youtube') {
        const historyResult = await recordYouTubeWatchHistory(tabId, message.trackId, safeTitle, capturedTab.url);
        if (!historyResult || historyResult.success !== true) {
          return { success: false, retry: true, retryAfterMs: 800, reason: historyResult && historyResult.reason || 'history-write-failed' };
        }
      }
      const safeHints = Array.isArray(message.genreHints) ? message.genreHints.slice(0, 24) : [];
      const safeArtworkUrl = normalizePageArtworkUrl(message.artworkUrl);
      await chrome.storage.session.set({ mediaTrackMetadata: {
        tabId, platform: message.platform, trackId: message.trackId.slice(0, 280),
        title: safeTitle, artworkUrl: safeArtworkUrl, updatedAt: Date.now()
      }}).catch((error) => console.debug('Could not persist current track artwork:', errorMessage(error)));
      await sendToOffscreen({
        type: 'SET_SOURCE_METADATA',
        title: safeTitle,
        trackId: message.trackId.slice(0, 280),
        genreHints: safeHints
      });
      const sceneResult = await updateSmartSceneStatus(tabId, message.platform, safeTitle, safeHints, message.trackId);
      if (sceneResult.changed) await applySavedAudioSettingsToOffscreen(tabId);
      // The popup only receives a suggestion; applying a matching track profile always requires a user click.
      chrome.runtime.sendMessage({
        type: 'TRACK_PROFILE_TRACK_CHANGED', tabId, platform: message.platform,
        trackId: message.trackId.slice(0, 280), title: safeTitle, artworkUrl: safeArtworkUrl
      }).catch(() => {});
      return { success: true, trackId: message.trackId, recorded: message.platform === 'youtube' };
    });
    task.then(
      (result) => sendResponse(result),
      (error) => {
        console.warn('Could not sync track metadata:', errorMessage(error));
        sendResponse({ success: false, retry: true, retryAfterMs: 900, error: errorMessage(error) });
      }
    );
    return true;
  }

  // Only the extension popup may issue commands. Webpage content scripts and
  // other extension contexts cannot start/stop capture or change global audio state.
  if (!isTrustedPopupSender(sender)) return;

  if (message.type === 'SEED_YOUTUBE_WATCH_HISTORY') {
    const task = seedYouTubeWatchHistoryForTab(message.tabId);
    task.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, reason: 'seed-failed', error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'SMART_SCENES_SETTINGS') {
    if (typeof message.enabled !== 'boolean') {
      sendResponse({ success: false, error: 'Invalid smart-scene setting.' });
      return false;
    }
    const resultPromise = enqueueCaptureTask(async () => {
      await chrome.storage.local.set({ smartScenesEnabled: message.enabled });
      const result = await refreshSmartSceneForCurrentCapture();
      if (!message.enabled) {
        const sessionData = await chrome.storage.session.get('smartSceneStatus').catch(() => ({}));
        const previous = sessionData && sessionData.smartSceneStatus || {};
        await chrome.storage.session.set({ smartSceneStatus: {
          ...previous, enabled: false, scene: null, confidence: 0, source: null,
          reason: 'disabled', updatedAt: Date.now()
        }});
      }
      return { success: true, enabled: message.enabled, active: result.active === true };
    });
    captureQueue = resultPromise.then(() => undefined, () => undefined);
    resultPromise.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'SET_AUDIO_OUTPUT_DEVICE') {
    if (typeof message.deviceId !== 'string' || message.deviceId.length < 1 || message.deviceId.length > 512 ||
        (message.label !== undefined && (typeof message.label !== 'string' || message.label.length > 120))) {
      sendResponse({ success: false, error: 'Invalid audio output selection.' });
      return false;
    }
    const task = enqueueCaptureTask(async () => {
      const selectedOutput = { deviceId: message.deviceId, label: typeof message.label === 'string' ? message.label.slice(0, 120) : '' };
      await chrome.storage.local.set({ audioOutputDevice: selectedOutput });
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [chrome.runtime.getURL('offscreen.html')]
      }).catch(() => []);
      if (!contexts.length) {
        return { success: true, applied: false, pending: true, supported: true, deviceId: selectedOutput.deviceId };
      }
      const result = await sendToOffscreen({ type: 'SET_AUDIO_OUTPUT_DEVICE', deviceId: selectedOutput.deviceId });
      if (!result || result.success !== true) throw new Error(result && result.error ? result.error : 'Audio output route was not accepted.');
      return { ...result, label: selectedOutput.label };
    });
    task.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error), applied: false })
    );
    return true;
  }

  if (message.type === 'AUDIO_ENGINE_EVENT') {
    const offscreenUrl = chrome.runtime.getURL('offscreen.html');
    const trustedOffscreen = Boolean(sender && sender.id === chrome.runtime.id &&
      (sender.url === offscreenUrl || sender.documentUrl === offscreenUrl));
    if (!trustedOffscreen || message.target !== 'background' ||
        typeof message.event !== 'string' || !/^(context-suspended|resume-attempt|resume-succeeded|resume-failed|context-closed|recovery-exhausted|runtime-error|promise-rejection)$/.test(message.event) ||
        (message.tabId !== null && message.tabId !== undefined && !Number.isInteger(message.tabId))) return;
    const entry = {
      timestamp: Number.isFinite(message.timestamp) ? Math.max(0, Math.floor(message.timestamp)) : Date.now(),
      tabId: Number.isInteger(message.tabId) ? message.tabId : null,
      event: message.event,
      state: typeof message.state === 'string' ? message.state.slice(0, 24) : 'unknown',
      attempt: Number.isInteger(message.attempt) ? Math.max(0, Math.min(10, message.attempt)) : 0,
      detail: typeof message.detail === 'string' ? message.detail.slice(0, 180) : ''
    };
    const persist = audioEngineEventWriteQueue.catch(() => undefined).then(async () => {
      const stored = await chrome.storage.local.get('audioEngineEventHistory');
      const history = Array.isArray(stored.audioEngineEventHistory) ? stored.audioEngineEventHistory.slice(-39) : [];
      history.push(entry);
      await chrome.storage.local.set({ audioEngineEventHistory: history.slice(-40) });
      return { success: true };
    });
    audioEngineEventWriteQueue = persist.then(() => undefined, () => undefined);
    persist.then(sendResponse, (error) => {
      console.debug('Could not persist audio engine diagnostic event:', errorMessage(error));
      sendResponse({ success: false });
    });
    return true;
  }

  if (message.type === 'RUN_DIAGNOSTICS') {
    const diagnosticsTask = (async () => {
      const requiredPermissions = ['activeTab', 'scripting', 'storage', 'tabCapture', 'offscreen'];
      const manifestPermissions = chrome.runtime.getManifest().permissions || [];
      // Feature-detect the actual extension APIs used by the MV3 build. This is more reliable
      // than trusting a browser-version string, especially across Edge/Chromium release channels.
      const extensionApiAvailability = {
        runtime: Boolean(chrome.runtime && typeof chrome.runtime.sendMessage === 'function' && typeof chrome.runtime.getManifest === 'function'),
        scripting: Boolean(chrome.scripting && typeof chrome.scripting.executeScript === 'function'),
        storage: Boolean(chrome.storage && chrome.storage.local && typeof chrome.storage.local.get === 'function' && typeof chrome.storage.local.set === 'function'),
        tabCapture: Boolean(chrome.tabCapture && typeof chrome.tabCapture.getMediaStreamId === 'function'),
        offscreen: Boolean(chrome.offscreen && typeof chrome.offscreen.createDocument === 'function'),
        tabs: Boolean(chrome.tabs && typeof chrome.tabs.get === 'function' && typeof chrome.tabs.query === 'function'),
        windows: Boolean(chrome.windows && typeof chrome.windows.create === 'function')
      };
      const missingExtensionApis = Object.entries(extensionApiAvailability).filter(([, available]) => !available).map(([name]) => name);

      // Detect the offscreen document with a compatibility fallback. A diagnostics
      // request must not fail just because one discovery API is unavailable.
      let offscreenReady = false;
      let offscreenDetectionMethod = 'unavailable';
      let offscreenDetectionError = '';
      if (chrome.runtime && typeof chrome.runtime.getContexts === 'function') {
        try {
          const contexts = await chrome.runtime.getContexts({
            contextTypes: ['OFFSCREEN_DOCUMENT'],
            documentUrls: [chrome.runtime.getURL('offscreen.html')]
          });
          offscreenReady = Array.isArray(contexts) && contexts.length > 0;
          offscreenDetectionMethod = 'runtime.getContexts';
        } catch (error) {
          offscreenDetectionError = errorMessage(error);
        }
      }
      if (offscreenDetectionMethod === 'unavailable' || offscreenDetectionError) {
        if (chrome.offscreen && typeof chrome.offscreen.hasDocument === 'function') {
          try {
            offscreenReady = await chrome.offscreen.hasDocument();
            offscreenDetectionMethod = 'offscreen.hasDocument';
            offscreenDetectionError = '';
          } catch (error) {
            offscreenDetectionError = errorMessage(error);
          }
        }
      }
      if (offscreenDetectionMethod === 'unavailable' && !offscreenDetectionError) {
        offscreenDetectionError = 'No supported API is available to detect the offscreen document.';
      }

      let captureState = null;
      let captureStatusError = '';
      if (offscreenReady) {
        let statusTimeout = 0;
        try {
          captureState = await Promise.race([
            sendToOffscreen({ type: 'GET_CAPTURE_STATUS' }),
            new Promise((_, reject) => {
              statusTimeout = setTimeout(() => reject(new Error('Audio processor status request timed out.')), 3500);
            })
          ]);
          if (!captureState || captureState.success !== true) {
            captureStatusError = captureState && typeof captureState.error === 'string'
              ? captureState.error : 'Audio processor did not return a status response.';
          }
        } catch (error) {
          captureStatusError = errorMessage(error);
        } finally {
          if (statusTimeout) clearTimeout(statusTimeout);
        }
      }

      // Preserve the existing service-worker state-recovery behavior: an active
      // offscreen stream is the authoritative source after a worker restart.
      currentCapturedTabId = captureState && captureState.success === true && captureState.active === true && Number.isInteger(captureState.tabId)
        ? captureState.tabId : null;
      const capturedTabId = currentCapturedTabId;
      const capturedTab = Number.isInteger(capturedTabId)
        ? await chrome.tabs.get(capturedTabId).catch(() => null)
        : null;
      const diagnosticTab = Number.isInteger(message.tabId)
        ? await chrome.tabs.get(message.tabId).catch(() => null)
        : null;
      const diagnosticTabSupported = Boolean(diagnosticTab && typeof diagnosticTab.url === 'string' && isSupportedCaptureUrl(diagnosticTab.url));
      const diagnosticTabPlatform = diagnosticTabSupported ? getSupportedCapturePlatform(diagnosticTab.url) : '';
      let pageCompatibility = null;
      if (diagnosticTabSupported && extensionApiAvailability.scripting) {
        try {
          const injection = await chrome.scripting.executeScript({
            target: { tabId: diagnosticTab.id },
            func: () => {
              const media = Array.from(document.querySelectorAll('audio, video'));
              const validDuration = (element) => Number.isFinite(element.duration) && element.duration > 0;
              const seekable = (element) => {
                try { return Boolean(element.seekable && element.seekable.length > 0); } catch (_) { return false; }
              };
              return {
                readyState: document.readyState,
                host: location.hostname,
                mediaCount: media.length,
                activeMediaCount: media.filter((element) => !element.paused && !element.ended).length,
                seekableMediaCount: media.filter((element) => validDuration(element) && seekable(element)).length,
                durationMediaCount: media.filter(validDuration).length,
                pageVisible: document.visibilityState !== 'hidden'
              };
            }
          });
          pageCompatibility = injection && injection[0] && injection[0].result && typeof injection[0].result === 'object'
            ? injection[0].result : null;
        } catch (error) {
          pageCompatibility = { error: errorMessage(error), mediaCount: 0, activeMediaCount: 0, seekableMediaCount: 0, durationMediaCount: 0 };
        }
      }

      // Verify that extension storage can write, read and remove a temporary probe.
      // The probe key is unique and is always cleaned up; no user settings are modified.
      const storageArea = chrome.storage && chrome.storage.local;
      const storageProbeKey = `__vcpDiagnosticsProbe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const storageProbeValue = 'vcp-diagnostics-ok';
      let storageWriteOk = false;
      let storageReadOk = false;
      let storageCleanupOk = true;
      let storageBytes = null;
      let storageError = '';
      let storageProbeCreated = false;
      if (storageArea) {
        try {
          storageProbeCreated = true;
          await storageArea.set({ [storageProbeKey]: storageProbeValue });
          storageWriteOk = true;
          const probe = await storageArea.get(storageProbeKey);
          storageReadOk = Boolean(probe && probe[storageProbeKey] === storageProbeValue);
          if (typeof storageArea.getBytesInUse === 'function') {
            try {
              const bytes = await storageArea.getBytesInUse(null);
              storageBytes = Number.isFinite(bytes) ? bytes : null;
            } catch (error) {
              storageError = `Storage usage unavailable: ${errorMessage(error)}`;
            }
          }
        } catch (error) {
          storageError = errorMessage(error);
        } finally {
          if (storageProbeCreated) {
            try {
              await storageArea.remove(storageProbeKey);
            } catch (error) {
              storageCleanupOk = false;
              storageError = storageError || `Probe cleanup failed: ${errorMessage(error)}`;
            }
          }
        }
      } else {
        storageError = 'chrome.storage.local is unavailable.';
      }
      const storageHealthy = Boolean(storageArea && storageWriteOk && storageReadOk && storageCleanupOk);
      const engineEventStore = await chrome.storage.local.get('audioEngineEventHistory').catch(() => ({}));
      const audioEngineEventHistory = Array.isArray(engineEventStore.audioEngineEventHistory)
        ? engineEventStore.audioEngineEventHistory.filter((entry) => entry && typeof entry.event === 'string').slice(-20) : [];

      return {
        success: true,
        extensionVersion: chrome.runtime.getManifest().version,
        offscreenReady,
        offscreenDetectionMethod,
        offscreenDetectionError,
        captureStatusAvailable: Boolean(captureState && captureState.success === true),
        captureStatusError,
        captureActive: Boolean(captureState && captureState.success === true && captureState.active === true),
        capturedPlatform: capturedTab ? getSupportedCapturePlatform(capturedTab.url) : '',
        audioEngineEventHistory,
        diagnosticTabSupported,
        diagnosticTabPlatform,
        pageCompatibility,
        audioContextState: captureState && typeof captureState.audioContextState === 'string'
          ? captureState.audioContextState : 'closed',
        sampleRate: captureState && Number.isFinite(captureState.sampleRate) ? captureState.sampleRate : null,
        baseLatency: captureState && Number.isFinite(captureState.baseLatency) ? captureState.baseLatency : null,
        outputLatency: captureState && Number.isFinite(captureState.outputLatency) ? captureState.outputLatency : null,
        processingLatencyMs: captureState && Number.isFinite(captureState.processingLatencyMs) ? captureState.processingLatencyMs : null,
        abMode: captureState && ['processed', 'original'].includes(captureState.abMode) ? captureState.abMode : 'processed',
        abLevelMatchEnabled: Boolean(captureState && captureState.abLevelMatchEnabled === true),
        abLevelMatchReady: Boolean(captureState && captureState.abLevelMatchReady === true),
        abLevelMatchDb: captureState && Number.isFinite(captureState.abLevelMatchDb) ? captureState.abLevelMatchDb : null,
        abLevelMatchLimitDb: captureState && Number.isFinite(captureState.abLevelMatchLimitDb) ? captureState.abLevelMatchLimitDb : 9,
        clippingActive: Boolean(captureState && captureState.clippingActive === true),
        adaptiveClipGuard: captureState && captureState.adaptiveClipGuard ? captureState.adaptiveClipGuard : null,
        audioContextRecovery: captureState && captureState.audioContextRecovery ? captureState.audioContextRecovery : null,
        highGainRisk: Boolean(captureState && captureState.highGainRisk === true),
        masterMuted: Boolean(captureState && captureState.masterMuted === true),
        lastPeakSample: captureState && Number.isFinite(captureState.lastPeakSample) ? captureState.lastPeakSample : null,
        audioSignalChecked: Boolean(captureState && captureState.audioSignalChecked === true),
        audioSignalActive: Boolean(captureState && captureState.audioSignalActive === true),
        lastSignalAgeMs: captureState && Number.isFinite(captureState.lastSignalAgeMs) ? captureState.lastSignalAgeMs : null,
        liveAudioTrackCount: captureState && Number.isInteger(captureState.liveAudioTrackCount)
          ? captureState.liveAudioTrackCount : 0,
        mutedAudioTrackCount: captureState && Number.isInteger(captureState.mutedAudioTrackCount)
          ? captureState.mutedAudioTrackCount : 0,
        audioTrackStates: captureState && Array.isArray(captureState.audioTrackStates) ? captureState.audioTrackStates : [],
        audioGraph: captureState && captureState.audioGraph && typeof captureState.audioGraph === 'object' ? captureState.audioGraph : null,
        loudnessMeterAvailable: Boolean(captureState && captureState.loudnessMeterAvailable === true),
        loudnessLastUpdateAgeMs: captureState && Number.isFinite(captureState.loudnessLastUpdateAgeMs)
          ? captureState.loudnessLastUpdateAgeMs : null,
        visualizerActive: Boolean(captureState && captureState.visualizerActive === true),
        preferredAudioOutputDeviceId: captureState && typeof captureState.preferredAudioOutputDeviceId === 'string' ? captureState.preferredAudioOutputDeviceId : 'default',
        activeAudioOutputDeviceId: captureState && typeof captureState.activeAudioOutputDeviceId === 'string' ? captureState.activeAudioOutputDeviceId : 'default',
        audioOutputDeviceSupported: Boolean(captureState && captureState.audioOutputDeviceSupported === true),
        audioOutputFallbackActive: Boolean(captureState && captureState.audioOutputFallbackActive === true),
        requiredPermissionsPresent: requiredPermissions.every((permission) => manifestPermissions.includes(permission)),
        extensionApiAvailability,
        missingExtensionApis,
        storageHealth: {
          available: Boolean(storageArea),
          writeOk: storageWriteOk,
          readOk: storageReadOk,
          cleanupOk: storageCleanupOk,
          healthy: storageHealthy,
          bytes: storageBytes,
          error: storageError
        }
      };
    })();
    diagnosticsTask.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'RESET_AUDIO_PEAK_HOLD') {
    const task = sendToOffscreen({ type: 'RESET_AUDIO_PEAK_HOLD' }).catch((error) => ({ success: false, error: errorMessage(error) }));
    task.then((result) => sendResponse(result || { success: false, error: 'Audio meter is unavailable.' }));
    return true;
  }

  if (message.type === 'REAPPLY_SAVED_SETTINGS') {
    const resultPromise = captureQueue.then(() => reapplySavedSettingsToCurrentCapture());
    captureQueue = resultPromise.then(() => undefined, () => undefined);
    resultPromise.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, applied: false, pending: true, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'RESET_AUTO_GENRE_STATUS') {
    const resetTask = autoGenreStatusPersistenceQueue.catch(() => undefined).then(async () => {
      // Invalidate any queued signature and let this service worker own the sole persisted write path.
      lastPersistedAutoGenreStatusSignature = '';
      await chrome.storage.session.remove('autoGenreStatus');
      return { success: true };
    });
    resetTask.then(sendResponse, (error) => sendResponse({ success: false, error: errorMessage(error) }));
    return true;
  }

  if (message.type === 'VISUALIZER_HEARTBEAT') {
    sendToOffscreen({ type: 'VISUALIZER_HEARTBEAT' }).then(
      (result) => sendResponse(result || { success: false }),
      () => sendResponse({ success: false })
    );
    return true;
  }

  if (message.type === 'MEDIA_CONTROL') {
    // EN: Keep media commands ordered with capture start/stop transitions.
    // RU: Упорядочиваем команды плеера вместе с запуском и остановкой захвата.
    // UK: Упорядковуємо команди плеєра разом із запуском і зупинкою захоплення.
    // This prevents a delayed page script from targeting a replaced session.
    const mediaTask = enqueueCaptureTask(() => handleMediaControl(message.action, message.tabId, message.seekTargetTime));
    mediaTask.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'EQ_MODE_SETTINGS') {
    if (!['bass', 'voice'].includes(message.kind) || typeof message.enabled !== 'boolean') {
      sendResponse({ success: false, error: 'Invalid Bass/Voice AUTO mode setting.' });
      return false;
    }
    const isBass = message.kind === 'bass';
    const key = isBass ? 'autoGenreBassManualOverride' : 'autoGenreVoiceManualOverride';
    const manualOverride = message.enabled !== true;
    const resultPromise = captureQueue.then(async () => {
      let storagePersisted = true;
      try {
        await chrome.storage.local.set({
          [key]: manualOverride,
          genreParameterModeVersion: 1
        });
      } catch (storageError) {
        storagePersisted = false;
        console.warn('Could not persist per-effect AUTO mode; applying the current session value:', errorMessage(storageError));
      }

      await reconcileCapturedTabState();
      const applied = Number.isInteger(currentCapturedTabId);
      if (applied) {
        await applySavedAudioSettingsToOffscreen(currentCapturedTabId, isBass
          ? { bassManualOverride: manualOverride }
          : { voiceManualOverride: manualOverride });
      }
      return { success: true, kind: message.kind, enabled: message.enabled, storagePersisted, applied };
    });
    captureQueue = resultPromise.then(() => undefined, () => undefined);
    resultPromise.then(
      (result) => sendResponse(result),
      (error) => {
        console.warn('Could not apply per-effect AUTO mode:', errorMessage(error));
        sendResponse({ success: false, error: errorMessage(error) });
      }
    );
    return true;
  }

  if (message.type === 'AUTO_GENRE_SETTINGS') {
    if (typeof message.enabled !== 'boolean') {
      sendResponse({ success: false, error: 'Invalid auto genre setting.' });
      return false;
    }
    const resultPromise = captureQueue.then(async () => {
      let storagePersisted = true;
      try {
        await chrome.storage.local.set({ autoGenreEnabled: message.enabled });
      } catch (storageError) {
        storagePersisted = false;
        console.warn('Could not persist automatic genre setting; applying it for the current session:', errorMessage(storageError));
      }
      await reconcileCapturedTabState();
      if (Number.isInteger(currentCapturedTabId)) {
        const capturedTab = await chrome.tabs.get(currentCapturedTabId).catch(() => null);
        const offscreenResult = await sendToOffscreen({
          type: 'AUTO_GENRE_SETTINGS',
          enabled: message.enabled,
          title: capturedTab && typeof capturedTab.title === 'string' ? capturedTab.title.slice(0, 500) : '',
          trackId: capturedTab ? getTrackIdFromUrl(capturedTab.url) : ''
        });
        if (!offscreenResult || offscreenResult.success !== true) {
          const rejectionReason = offscreenResult && offscreenResult.error
            ? offscreenResult.error : 'Offscreen document did not apply automatic genre settings.';
          console.warn('Offscreen rejected automatic genre settings:', rejectionReason);
          throw new Error(rejectionReason);
        }
      }
      return { success: true, enabled: message.enabled, storagePersisted };
    });
    captureQueue = resultPromise.then(() => undefined, () => undefined);
    resultPromise.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'SET_AB_MODE') {
    if (message.mode !== 'processed' && message.mode !== 'original') {
      sendResponse({ success: false, error: 'Invalid A/B mode.' });
      return false;
    }
    const modeTask = enqueueCaptureTask(async () => {
      await reconcileCapturedTabState();
      if (!Number.isInteger(currentCapturedTabId)) {
        return { success: false, error: 'An active tab capture is required for A/B comparison.' };
      }
      const result = await sendToOffscreen({ type: 'SET_AB_MODE', mode: message.mode });
      if (!result || result.success !== true) throw new Error(result?.error || 'The audio engine rejected the A/B mode.');
      return result;
    });
    modeTask.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'SET_PROCESSED_OUTPUT_BOOST') {
    const rawBoostDb = Number(message.boostDb);
    if (!Number.isFinite(rawBoostDb) || rawBoostDb < 0 || rawBoostDb > 18 ||
        Math.round(rawBoostDb * 2) !== rawBoostDb * 2 ||
        (message.mode !== undefined && !['auto', 'manual'].includes(message.mode)) ||
        (message.persist !== undefined && typeof message.persist !== 'boolean')) {
      sendResponse({ success: false, error: 'Invalid processed output boost value.' });
      return false;
    }
    const boostDb = Math.round(rawBoostDb * 2) / 2;
    const mode = message.mode === 'manual' ? 'manual' : 'auto';
    const settingTask = enqueueCaptureTask(async () => {
      await reconcileCapturedTabState();
      if (message.persist === true) await chrome.storage.local.set({ processedOutputBoostDb: boostDb, processedOutputBoostMode: mode });
      if (!Number.isInteger(currentCapturedTabId)) return { success: true, deferred: true, boostDb, mode };
      const result = await sendToOffscreen({ type: 'SET_PROCESSED_OUTPUT_BOOST', boostDb, mode });
      if (!result || result.success !== true) throw new Error(result?.error || 'The audio engine rejected processed output boost.');
      return { success: true, applied: true, deferred: false, boostDb, mode };
    });
    settingTask.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'GET_CAPTURE_STATUS') {
    const resultPromise = captureQueue.then(async () => {
      await reconcileCapturedTabState();
      // If this tab changed to a restricted/non-player URL, don't leave a stale
      // stream running. URL may be hidden for an inactive tab without extra host permissions.
      if (Number.isInteger(currentCapturedTabId)) {
        const capturedTab = await chrome.tabs.get(currentCapturedTabId).catch(() => null);
        if (capturedTab && typeof capturedTab.url === 'string' && !isSupportedCaptureUrl(capturedTab.url)) {
          await handleStopCapture();
        }
      }
      let engineStatus = null;
      if (Number.isInteger(currentCapturedTabId)) {
        engineStatus = await sendToOffscreen({ type: 'GET_CAPTURE_STATUS' }).catch(() => null);
      }
      return {
        ...(engineStatus && engineStatus.success === true ? engineStatus : {}),
        success: true, active: Number.isInteger(currentCapturedTabId), tabId: currentCapturedTabId
      };
    });
    captureQueue = resultPromise.then(() => undefined, () => undefined);
    resultPromise.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error), active: false, tabId: null })
    );
    return true;
  }

  if (message.type === 'STOP_CAPTURE') {
    const resultPromise = captureQueue.then(() => handleStopCapture());
    captureQueue = resultPromise.then(() => undefined, () => undefined);
    resultPromise.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'START_CAPTURE') {
    // Serialize start/stop transitions so fast popup reopenings cannot race.
    const resultPromise = captureQueue.then(() => handleStartCapture(message.tabId));
    captureQueue = resultPromise.then(() => undefined, () => undefined);

    resultPromise.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'SET_VOLUME') {
    // Serialize setting changes against capture transitions to avoid startup races.
    const resultPromise = captureQueue.then(() => handleVolumeUpdate(message));
    captureQueue = resultPromise.then(() => undefined, () => undefined);
    resultPromise.then(
      (result) => sendResponse(result),
      (error) => {
        console.warn('Could not update offscreen volume:', errorMessage(error));
        sendResponse({ success: false, error: 'Audio processor is unavailable.' });
      }
    );
    return true;
  }

  if (message.type === 'PERSIST_SERVICE_PROFILE') {
    const resultPromise = enqueueCaptureTask(() => handleServiceProfilePersistence(message));
    resultPromise.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'METER_ANALYSIS_SETTINGS') {
    const allowedMeterKeys = ['rms', 'peak', 'lufsM', 'lufsS', 'lufsI', 'lra', 'truePeak'];
    const flags = message.flags;
    if (!flags || typeof flags !== 'object' || Array.isArray(flags) ||
        Object.keys(flags).some((key) => !allowedMeterKeys.includes(key)) ||
        allowedMeterKeys.some((key) => typeof flags[key] !== 'boolean')) {
      sendResponse({ success: false, error: 'Invalid meter analysis settings.' });
      return false;
    }
    const resultPromise = enqueueCaptureTask(async () => {
      await chrome.storage.local.set({ visualizerMeterVisibility: flags });
      await reconcileCapturedTabState();
      if (!Number.isInteger(currentCapturedTabId)) return { success: true, deferred: true };
      const result = await sendToOffscreen({ type: 'METER_ANALYSIS_SETTINGS', flags });
      if (!result || result.success !== true) throw new Error(result?.error || 'Offscreen did not confirm meter analysis settings.');
      return result;
    });
    resultPromise.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'VISUALIZER_SETTINGS') {
    const allowedBandCounts = [24, 36, 48, 64, 96];
    const allowedSampleIntervals = [33, 66, 200];
    const sampleIntervalMs = message.sampleIntervalMs === undefined ? 66 : message.sampleIntervalMs;
    if (!allowedBandCounts.includes(message.bandCount) || !allowedSampleIntervals.includes(sampleIntervalMs)) {
      sendResponse({ success: false, error: 'Invalid visualizer settings.' });
      return false;
    }
    const resultPromise = enqueueCaptureTask(async () => {
      await reconcileCapturedTabState();
      if (!Number.isInteger(currentCapturedTabId)) return { success: true, deferred: true };
      const result = await sendToOffscreen({ type: 'VISUALIZER_SETTINGS', bandCount: message.bandCount, sampleIntervalMs });
      if (!result || result.success !== true) {
        throw new Error(result && result.error ? result.error : 'Offscreen did not confirm visualizer settings.');
      }
      return result;
    });
    resultPromise.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'AB_WAVEFORM_CONTROL') {
    const popupUrl = chrome.runtime.getURL('popup.html');
    const trustedPopup = Boolean(sender && sender.id === chrome.runtime.id &&
      (sender.url === popupUrl || sender.documentUrl === popupUrl ||
        (typeof sender.url === 'string' && sender.url.startsWith(`${popupUrl}?`))));
    if (!trustedPopup) return;
    if (typeof message.enabled !== 'boolean') {
      sendResponse({ success: false, error: 'Invalid A/B waveform control.' });
      return false;
    }
    if (message.enabled === false) {
      sendToOffscreen({ type: 'AB_WAVEFORM_CONTROL', enabled: false }).then(
        (result) => sendResponse(result || { success: true, deferred: true }),
        () => sendResponse({ success: true, deferred: true })
      );
      return true;
    }
    const waveformTask = enqueueCaptureTask(async () => {
      await reconcileCapturedTabState();
      if (!Number.isInteger(currentCapturedTabId)) return { success: false, error: 'No active capture for A/B waveform.' };
      const result = await sendToOffscreen({ type: 'AB_WAVEFORM_CONTROL', enabled: true });
      if (!result || result.success !== true) throw new Error(result?.error || 'Offscreen did not confirm A/B waveform sampling.');
      return result;
    });
    waveformTask.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'AB_WAVEFORM_HEARTBEAT') {
    const popupUrl = chrome.runtime.getURL('popup.html');
    const trustedPopup = Boolean(sender && sender.id === chrome.runtime.id &&
      (sender.url === popupUrl || sender.documentUrl === popupUrl ||
        (typeof sender.url === 'string' && sender.url.startsWith(`${popupUrl}?`))));
    if (!trustedPopup) return;
    sendToOffscreen({ type: 'AB_WAVEFORM_HEARTBEAT' }).then(
      (result) => sendResponse(result || { success: true, deferred: true }),
      () => sendResponse({ success: true, deferred: true })
    );
    return true;
  }

  if (message.type === 'VISUALIZER_HANDOFF') {
    const popupUrl = chrome.runtime.getURL('popup.html');
    const trustedPopup = Boolean(sender && sender.id === chrome.runtime.id &&
      (sender.url === popupUrl || sender.documentUrl === popupUrl ||
        (typeof sender.url === 'string' && sender.url.startsWith(`${popupUrl}?`))));
    if (!trustedPopup) return;
    if (!Number.isInteger(currentCapturedTabId)) {
      sendResponse({ success: false, active: false });
      return false;
    }
    sendToOffscreen({ type: 'VISUALIZER_HANDOFF', graceMs: 12000 }).then(
      (result) => sendResponse(result || { success: false, active: false }),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'VISUALIZER_CONTROL') {
    if (typeof message.enabled !== 'boolean') {
      sendResponse({ success: false, error: 'Invalid visualizer control.' });
      return false;
    }
    // Stopping analyser sampling is idempotent and does not alter the Web Audio graph.
    // Do it outside captureQueue so opening Settings cannot wait behind volume/capture
    // transitions or delay subsequent audio commands. A missing offscreen document
    // simply means there is nothing to sample.
    if (message.enabled === false) {
      sendToOffscreen({ type: 'VISUALIZER_CONTROL', enabled: false }).then(
        (result) => sendResponse(result || { success: true, deferred: true }),
        () => sendResponse({ success: true, deferred: true })
      );
      return true;
    }
    const resultPromise = enqueueCaptureTask(async () => {
      await reconcileCapturedTabState();
      if (!Number.isInteger(currentCapturedTabId)) {
        return { success: false, error: 'No active capture for visualizer.' };
      }
      const result = await sendToOffscreen({ type: 'VISUALIZER_CONTROL', enabled: true });
      if (!result || result.success !== true) {
        throw new Error(result && result.error ? result.error : 'Offscreen did not confirm visualizer state.');
      }
      return result;
    });
    resultPromise.then(
      (result) => sendResponse(result),
      (error) => sendResponse({ success: false, error: errorMessage(error) })
    );
    return true;
  }

  if (message.type === 'UPDATE_BADGE') {
    const text = typeof message.text === 'string' ? message.text : '';
    const isValidBadge = text === '' || (/^\d{1,3}$/.test(text) && Number(text) >= 0 && Number(text) <= 600);
    if (!isValidBadge) {
      sendResponse({ success: false, error: 'Invalid badge value.' });
      return false;
    }
    const isBoostBadge = Boolean(text && Number.parseInt(text, 10) > 100);
    const backgroundColor = isBoostBadge ? '#f97316' : '#ffffff';
    const textColor = isBoostBadge ? '#ffffff' : '#000000';
    Promise.all([
      chrome.action.setBadgeText({ text }),
      chrome.action.setBadgeBackgroundColor({ color: backgroundColor }),
      chrome.action.setBadgeTextColor({ color: textColor })
    ]).catch((error) => {
      console.debug('Could not update extension badge:', errorMessage(error));
    });

    sendResponse({ success: true });
    return false;
  }
});

// EN: Reset all extension master-volume preferences to unity after capture is disabled.
// RU: После выключения захвата возвращает общую громкость и громкость профилей сервисов к 100%.
// UK: Після вимкнення захоплення повертає загальну гучність і гучність профілів сервісів до 100%.
async function resetMasterVolumeAfterCaptureStop() {
  const serviceProfileStorageKeys = ['youtubeAudioProfile', 'youtubeMusicAudioProfile', 'spotifyAudioProfile', 'soundcloudAudioProfile', 'tiktokAudioProfile', 'twitchAudioProfile', 'kickAudioProfile'];
  const storedProfiles = await chrome.storage.local.get(serviceProfileStorageKeys);
  const updates = {
    volume: 1,
    // Clear the durable live-session marker in the same write as the 100% reset.
    volumeCaptureSession: null,
    // A timestamp lets an already-open popup reset its visible slider immediately.
    volumeResetAt: Date.now()
  };

  for (const key of serviceProfileStorageKeys) {
    const profile = storedProfiles && storedProfiles[key];
    if (profile && typeof profile === 'object' && !Array.isArray(profile)) {
      // Preserve every service-profile option; only its master volume returns to 100%.
      updates[key] = { ...profile, volume: 1 };
    }
  }

  await chrome.storage.local.set(updates);
  // The toolbar badge mirrors the selected boost; clear it even when no popup is open.
  await chrome.action.setBadgeText({ text: '' }).catch((error) => {
    console.debug('Volume reset succeeded, but toolbar badge cleanup failed:', errorMessage(error));
  });
  return true;
}

// EN: Last-resort release path: destroy the offscreen owner, then wait for Chrome to
//     confirm that the captured tab has actually been released before resetting gain.
// RU: Аварийный путь освобождения: закрывает offscreen-документ и ждёт подтверждения
//     Chrome, что захват действительно завершён, прежде чем сбрасывать усиление.
// UK: Резервний шлях звільнення: закриває offscreen-документ і чекає підтвердження
//     Chrome, що захоплення завершене, перш ніж скидати підсилення.
async function forceReleaseOffscreenCapture(tabId = null) {
  try {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL('offscreen.html')]
    });
    if (contexts.length > 0) await chrome.offscreen.closeDocument();
    offscreenSetupPromise = null;
  } catch (error) {
    console.warn('Could not force-close the offscreen audio owner:', errorMessage(error));
  }

  try {
    return await waitForTabRelease(Number.isInteger(tabId) ? tabId : null, 2500);
  } catch (error) {
    console.warn('Could not confirm tab-capture release after forced cleanup:', errorMessage(error));
    return false;
  }
}

// EN: Recover only an interrupted capture session. A queued volume value without a
//     capture marker is intentionally preserved for the user's next manual start.
// RU: Восстанавливаем только прерванный сеанс захвата. Подготовленную громкость без
//     маркера активного сеанса сохраняем для следующего ручного запуска.
// UK: Відновлюємо лише перерваний сеанс захоплення. Підготовлену гучність без
//     маркера активного сеансу зберігаємо для наступного ручного запуску.
async function recoverInterruptedVolumeSession({ allowLegacyRecovery = false } = {}) {
  const serviceProfileStorageKeys = ['youtubeAudioProfile', 'youtubeMusicAudioProfile', 'spotifyAudioProfile', 'soundcloudAudioProfile', 'tiktokAudioProfile', 'twitchAudioProfile', 'kickAudioProfile'];
  const stored = await chrome.storage.local.get(['volumeCaptureSession', 'volume', ...serviceProfileStorageKeys]);
  const marker = stored && stored.volumeCaptureSession && typeof stored.volumeCaptureSession === 'object'
    ? stored.volumeCaptureSession : null;
  const legacyVolume = Number(stored && stored.volume);
  const hasLegacyBoost = (Number.isFinite(legacyVolume) && legacyVolume > 1.0001) ||
    serviceProfileStorageKeys.some((key) => {
      const profileVolume = Number(stored && stored[key] && stored[key].volume);
      return Number.isFinite(profileVolume) && profileVolume > 1.0001;
    });
  if (!marker && !(allowLegacyRecovery && hasLegacyBoost)) {
    return { recovered: false, reason: 'no-interrupted-session-marker' };
  }

  // The offscreen graph is the authoritative signal if it still exists.
  try {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL('offscreen.html')]
    });
    if (contexts.length > 0) {
      const state = await sendToOffscreen({ type: 'GET_CAPTURE_STATUS' }).catch(() => null);
      if (state && state.success === true && state.active === true) {
        currentCapturedTabId = Number.isInteger(state.tabId) ? state.tabId : currentCapturedTabId;
        if (Number.isInteger(state.tabId)) {
          await chrome.storage.local.set({ volumeCaptureSession: { version: 1, tabId: state.tabId, startedAt: marker && Number.isFinite(marker.startedAt) ? marker.startedAt : Date.now() } });
        }
        return { recovered: false, reason: 'capture-still-active' };
      }
    }
  } catch (error) {
    // If liveness cannot be checked, do not reset the gain underneath a possible live stream.
    console.warn('Could not inspect offscreen capture during volume recovery:', errorMessage(error));
    return { recovered: false, reason: 'capture-state-unknown' };
  }

  try {
    const capturedTabs = await chrome.tabCapture.getCapturedTabs();
    // The extension owns a single capture graph. Treat any live browser capture
    // as authoritative, even when a stale marker points to a previous tab ID.
    const liveCapture = capturedTabs.find((tab) => tab.status !== 'stopped' && tab.status !== 'error');
    if (liveCapture) {
      currentCapturedTabId = Number.isInteger(liveCapture.tabId) ? liveCapture.tabId : currentCapturedTabId;
      if (Number.isInteger(liveCapture.tabId)) {
        await chrome.storage.local.set({ volumeCaptureSession: { version: 1, tabId: liveCapture.tabId, startedAt: marker && Number.isFinite(marker.startedAt) ? marker.startedAt : Date.now() } });
      }
      return { recovered: false, reason: 'browser-still-reports-live-capture' };
    }
  } catch (error) {
    console.warn('Could not verify browser capture state during volume recovery:', errorMessage(error));
    return { recovered: false, reason: 'capture-state-unknown' };
  }

  await resetMasterVolumeAfterCaptureStop();
  currentCapturedTabId = null;
  console.info('Recovered an interrupted audio-capture session; master volume was reset to 100%.');
  return { recovered: true, reason: 'interrupted-capture-released' };
}

// EN: Stop the current stream, release the offscreen graph and clean up the owning tab's indicator.
// RU: Останавливает текущий поток, освобождает offscreen-аудиограф и очищает индикатор исходной вкладки.
// UK: Зупиняє поточний потік, звільняє offscreen-аудіограф і прибирає індикатор вихідної вкладки.
async function handleStopCapture() {
  // Keep a durable owner fallback because worker globals are lost after a restart.
  const previouslyKnownTabId = currentCapturedTabId;
  const storedSession = await chrome.storage.local.get('volumeCaptureSession').catch(() => ({}));
  const storedTabId = storedSession && storedSession.volumeCaptureSession &&
    Number.isInteger(storedSession.volumeCaptureSession.tabId) ? storedSession.volumeCaptureSession.tabId : null;
  await reconcileCapturedTabState();
  const stoppedTabId = Number.isInteger(currentCapturedTabId) ? currentCapturedTabId
    : (Number.isInteger(previouslyKnownTabId) ? previouslyKnownTabId : storedTabId);

  try {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL('offscreen.html')]
    });
    if (contexts.length > 0) {
      await sendToOffscreen({ type: 'VISUALIZER_CONTROL', enabled: false }).catch((error) => {
        console.debug('Could not disable visualizer before stopping capture:', errorMessage(error));
      });
      const stopResult = await sendToOffscreen({ type: 'STOP_CAPTURE' });
      if (!stopResult || stopResult.success !== true) {
        throw new Error(stopResult && stopResult.error ? stopResult.error : 'Offscreen-документ не подтвердил остановку захвата.');
      }
      const stoppedState = await sendToOffscreen({ type: 'GET_CAPTURE_STATUS' });
      if (!stoppedState || stoppedState.success !== true || stoppedState.active !== false) {
        throw new Error('Offscreen capture is not confirmed stopped.');
      }
      try {
        await chrome.offscreen.closeDocument();
        offscreenSetupPromise = null;
      } catch (closeError) {
        // STOP_CAPTURE already stopped tracks and closed AudioContext; a close failure is diagnostic.
        console.debug('Could not close the idle offscreen document:', errorMessage(closeError));
      }
    }

    // Do not persist 100% until the browser also confirms that the stream has released.
    if (!await waitForTabRelease(stoppedTabId, 2500)) {
      throw new Error('Chrome still reports an active tab-audio capture after STOP_CAPTURE.');
    }

    currentCapturedTabId = null;
    await chrome.storage.session.remove('mediaTrackMetadata').catch(() => {});
    await hidePageIndicator(stoppedTabId);
    await resetMasterVolumeAfterCaptureStop();
    return { success: true, tabId: stoppedTabId, active: false, volumeReset: true };
  } catch (error) {
    // A dead/unresponsive offscreen context must not leave a boosted session behind.
    const forceReleased = await forceReleaseOffscreenCapture(stoppedTabId);
    if (forceReleased) {
      currentCapturedTabId = null;
      await chrome.storage.session.remove('mediaTrackMetadata').catch(() => {});
      await hidePageIndicator(stoppedTabId);
      try {
        await resetMasterVolumeAfterCaptureStop();
        console.warn('Normal capture shutdown failed; forced offscreen release restored volume to 100%.', errorMessage(error));
        return { success: true, tabId: stoppedTabId, active: false, volumeReset: true, recovered: true };
      } catch (resetError) {
        console.error('Audio capture was released, but volume preferences could not be reset:', errorMessage(resetError));
        return { success: false, tabId: stoppedTabId, active: false, errorCode: 'volumeResetError', error: errorMessage(resetError) };
      }
    }

    // Keep the durable marker so the next service-worker activation retries recovery.
    await reconcileCapturedTabState();
    await hidePageIndicator(stoppedTabId);
    console.warn('Could not confirm release of tab audio capture:', errorMessage(error));
    return { success: false, tabId: stoppedTabId, active: Number.isInteger(currentCapturedTabId), errorCode: 'captureStopError', error: errorMessage(error) };
  }
}

// EN: Start only after explicit popup action, active-tab confirmation, URL validation and stream-release checks.
// RU: Запускает захват только после ручной команды, проверки активной вкладки/URL и освобождения старого потока.
// UK: Запускає захоплення лише після ручної команди, перевірки активної вкладки/URL і звільнення старого потоку.
async function handleStartCapture(tabId) {
  if (!Number.isInteger(tabId)) {
    return { success: false, errorCode: 'activeTabError', error: 'Не удалось определить активную вкладку.' };
  }

  const activeTab = await getActiveSupportedPlayerTab(tabId);
  if (!activeTab) {
    return { success: false, errorCode: 'activeTabOnlyError', error: 'Вернитесь к исходной активной вкладке поддерживаемого плеера и повторите запуск.' };
  }

  await reconcileCapturedTabState();
  await ensureBalancedSettingsProfile();

  if (currentCapturedTabId === tabId) {
    try {
      // Repair the durable session marker if the service worker restarted mid-capture.
      await chrome.storage.local.set({ volumeCaptureSession: { version: 1, state: 'active', tabId, startedAt: Date.now() } });
      // Re-arm the content watcher on popup reopen too; a live capture may outlast
      // a content-script reset or an extension context reload.
      await startPageTrackWatcher(tabId, 'already-captured');
      // Reapply settings on popup reopen, including defaults migrated in this version.
      await applySavedAudioSettingsToOffscreen(tabId);
      return { success: true, tabId, alreadyCaptured: true };
    } catch (error) {
      return { success: false, error: errorMessage(error) };
    }
  }

  try {
    await setupOffscreenDocument();

    const previousTabId = currentCapturedTabId;

    // Wait for offscreen cleanup to finish before requesting a new single-use stream ID.
    const stopResult = await sendToOffscreen({ type: 'STOP_CAPTURE' });
    if (!stopResult || stopResult.success !== true) {
      throw new Error(stopResult && stopResult.error ? stopResult.error : 'Offscreen-документ не подтвердил остановку предыдущего захвата.');
    }
    currentCapturedTabId = null;
    await chrome.storage.session.remove('mediaTrackMetadata').catch(() => {});
    // A capture handoff must also stop the old tab's metadata polling and remove
    // its floating indicator; otherwise an idle content-script timer can live on.
    if (Number.isInteger(previousTabId) && previousTabId !== tabId) {
      await hidePageIndicator(previousTabId);
    }

    const previousReleased = await waitForTabRelease(previousTabId);
    if (!previousReleased) {
      throw Object.assign(new Error('Браузер не освободил предыдущий аудиопоток. Повторите запуск захвата.'), { code: 'captureReleaseError' });
    }

    if (previousTabId !== tabId) {
      const targetReleased = await waitForTabRelease(tabId);
      if (!targetReleased) {
        throw Object.assign(new Error('Эта вкладка уже захватывается другим процессом. Остановите другой захват и повторите попытку.'), { code: 'tabBusyError' });
      }
    }

    // Resolve storage and page metadata before creating the single-use stream ID.
    // Chrome expires an unused tabCapture stream ID after a few seconds, so no
    // storage/content-script requests may sit between ID creation and consumption.
    const storedAutoGenre = await chrome.storage.local.get([
      'autoGenreEnabled', 'autoGenreBassManualOverride', 'autoGenreVoiceManualOverride', 'audioOutputDevice', 'visualizerMeterVisibility'
    ]);
    const meterKeys = ['rms', 'peak', 'lufsM', 'lufsS', 'lufsI', 'lra', 'truePeak'];
    const storedMeterVisibility = storedAutoGenre.visualizerMeterVisibility && typeof storedAutoGenre.visualizerMeterVisibility === 'object'
      ? storedAutoGenre.visualizerMeterVisibility : {};
    const meterAnalysisFlags = Object.fromEntries(meterKeys.map((key) => [key, storedMeterVisibility[key] !== false]));
    const pageTrack = await chrome.tabs.sendMessage(tabId, { type: 'GET_MEDIA_TRACK_METADATA' }).catch(() => null);

    // The tab may have navigated or lost activeTab permission while metadata was read.
    // Revalidate immediately before requesting the one-time stream ID.
    const captureTab = await getActiveSupportedPlayerTab(tabId);
    if (!captureTab || getSupportedCapturePlatform(captureTab.url) !== getSupportedCapturePlatform(activeTab.url)) {
      throw Object.assign(new Error('The selected player tab changed, became inactive, or is no longer supported before audio capture started.'), { code: 'captureTabChanged' });
    }

    const { sourceTitle, sourceTrackId, sourceGenreHints, sourceArtworkUrl } = resolveCaptureSourceMetadata(captureTab, pageTrack);

    // Persist the intent before asking Chrome for a one-shot stream ID. If the worker
    // dies during START_CAPTURE, the next activation can safely reconcile this marker.
    await chrome.storage.local.set({ volumeCaptureSession: { version: 1, state: 'starting', tabId, startedAt: Date.now() } });

    // Create the ID only after all awaited preparation, then consume it immediately.
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    const captureResult = await sendToOffscreen({
      type: 'START_CAPTURE',
      streamId,
      tabId,
      sourceTitle,
      sourceTrackId,
      sourceGenreHints,
      autoGenreEnabled: storedAutoGenre.autoGenreEnabled !== false,
      meterAnalysisFlags,
      bassManualOverride: storedAutoGenre.autoGenreBassManualOverride === true,
      voiceManualOverride: storedAutoGenre.autoGenreVoiceManualOverride === true,
      outputDeviceId: storedAutoGenre.audioOutputDevice && typeof storedAutoGenre.audioOutputDevice.deviceId === 'string'
        ? storedAutoGenre.audioOutputDevice.deviceId.slice(0, 512) : 'default'
    });

    if (!captureResult || !captureResult.success) {
      const detail = captureResult && captureResult.error
        ? captureResult.error
        : 'Offscreen-документ не подтвердил запуск захвата.';
      throw Object.assign(new Error(detail), { code: captureResult && captureResult.errorCode ? captureResult.errorCode : 'offscreenStartError' });
    }

    currentCapturedTabId = tabId;
    if (getSupportedCapturePlatform(captureTab.url) === 'youtube') {
      await recordYouTubeWatchHistory(tabId, sourceTrackId, sourceTitle, captureTab.url).catch((error) => {
        console.debug('Could not seed YouTube watch history at capture start:', errorMessage(error));
      });
    }
    // Persist only after offscreen confirms a live stream. Cold worker starts can now
    // distinguish a live capture from an interrupted one without discarding queued settings.
    await chrome.storage.local.set({ volumeCaptureSession: { version: 1, state: 'active', tabId, startedAt: Date.now() } });
    await chrome.storage.session.set({ mediaTrackMetadata: {
      tabId, platform: getSupportedCapturePlatform(captureTab.url), trackId: sourceTrackId,
      title: sourceTitle, artworkUrl: sourceArtworkUrl, updatedAt: Date.now()
    }}).catch((error) => console.debug('Could not persist initial track artwork:', errorMessage(error)));
    // Start (or force-refresh) the page metadata watcher only after the capture
    // owner is committed. A pre-capture snapshot is intentionally not accepted
    // by MEDIA_TRACK_CHANGED, so this post-start request is required for history.
    await startPageTrackWatcher(tabId, 'capture-start');
    await updateSmartSceneStatus(tabId, getSupportedCapturePlatform(captureTab.url), sourceTitle, sourceGenreHints, sourceTrackId);

    // Apply the latest saved EQ, volume and detected scene after starting the stream.
    await applySavedAudioSettingsToOffscreen(tabId);
    const latestTrackMetadata = await chrome.tabs.sendMessage(tabId, { type: 'GET_MEDIA_TRACK_METADATA' }).catch(() => null);
    if (latestTrackMetadata && typeof latestTrackMetadata.title === 'string' &&
        typeof latestTrackMetadata.trackId === 'string' && latestTrackMetadata.trackId.length <= 280) {
      await chrome.storage.session.set({ mediaTrackMetadata: {
        tabId, platform: getSupportedCapturePlatform(captureTab.url), trackId: latestTrackMetadata.trackId,
        title: latestTrackMetadata.title.slice(0, 500),
        artworkUrl: normalizePageArtworkUrl(latestTrackMetadata.artworkUrl), updatedAt: Date.now()
      }}).catch((error) => console.debug('Could not refresh current track artwork:', errorMessage(error)));
      await sendToOffscreen({
        type: 'SET_SOURCE_METADATA',
        title: latestTrackMetadata.title.slice(0, 500),
        trackId: latestTrackMetadata.trackId,
        genreHints: Array.isArray(latestTrackMetadata.genreHints) ? latestTrackMetadata.genreHints.slice(0, 24) : []
      }).catch((error) => {
        console.debug('Could not refresh source metadata after capture startup:', errorMessage(error));
      });
    }

    return { success: true, tabId };
  } catch (error) {
    // Complete cleanup before releasing captureQueue. An un-awaited STOP here
    // could otherwise arrive after the next START and stop that newer stream.
    currentCapturedTabId = null;
    let startupCleanupConfirmed = false;
    try {
      const cleanupResult = await sendToOffscreen({ type: 'STOP_CAPTURE' });
      startupCleanupConfirmed = Boolean(cleanupResult && cleanupResult.success === true);
      if (!startupCleanupConfirmed) {
        console.warn('Offscreen did not confirm cleanup after failed capture startup:',
          cleanupResult && cleanupResult.error ? cleanupResult.error : 'No STOP_CAPTURE confirmation.');
      }
    } catch (cleanupError) {
      console.warn('Could not clean up failed capture startup:', errorMessage(cleanupError));
    }
    if (!startupCleanupConfirmed) {
      startupCleanupConfirmed = await forceReleaseOffscreenCapture(tabId);
    } else {
      startupCleanupConfirmed = await waitForTabRelease(tabId, 2500);
    }
    if (startupCleanupConfirmed) {
      try { await resetMasterVolumeAfterCaptureStop(); }
      catch (resetError) { console.warn('Capture startup failed and volume reset could not be saved:', errorMessage(resetError)); }
    }
    // Capture setup can fail after content.js has started its metadata timer; always clean that up too.
    // Захват может не запуститься после внедрения content.js; в любом случае останавливаем таймер метаданных.
    // Захоплення може не запуститися після впровадження content.js; у будь-якому разі зупиняємо таймер метаданих.
    await hidePageIndicator(tabId);
    const detail = errorMessage(error);
    console.error('Capture failed:', detail, error);
    return { success: false, errorCode: error && typeof error.code === 'string' ? error.code : 'captureStartError', error: detail };
  }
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

// EN: Browser-event handlers refresh track metadata and stop capture if the captured tab leaves supported sites.
// RU: Обработчики событий браузера обновляют метаданные трека и останавливают захват при уходе со страницы-плеера.
// UK: Обробники подій браузера оновлюють метадані треку й зупиняють захоплення, якщо вкладка залишає сторінку плеєра.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  // Once the active capture owner is known, ignore unrelated tab updates before
  // touching the offscreen document or entering the serialized capture queue.
  if (Number.isInteger(currentCapturedTabId) && currentCapturedTabId !== tabId) return;
  const changedUrl = typeof changeInfo.url === 'string' ? changeInfo.url : null;
  const changedTitle = typeof changeInfo.title === 'string' ? changeInfo.title : null;
  if (changedTitle) {
    const titleTask = enqueueCaptureTask(async () => {
      await reconcileCapturedTabState();
      if (currentCapturedTabId === tabId) {
        const trackId = getTrackIdFromUrl((tab && tab.url) || changedUrl || '');
        await sendToOffscreen({
          type: 'SET_SOURCE_METADATA',
          title: changedTitle.slice(0, 500),
          ...(trackId ? { trackId } : {})
        }).catch((error) => {
          console.debug('Could not update source metadata after tab title change:', errorMessage(error));
        });
      }
    });
    titleTask.catch((error) => console.warn('Auto-genre source title update failed:', errorMessage(error)));
  }

  if (changeInfo.status === 'complete') {
    const reloadTask = enqueueCaptureTask(async () => {
      await reconcileCapturedTabState();
      const urlToCheck = (tab && tab.url) || changedUrl || '';
      if (currentCapturedTabId !== tabId || !isSupportedCaptureUrl(urlToCheck)) return;
      try {
        // EN: Probe the existing content script first. Reinjection is only needed when no listener answers;
        //     content.js is re-entrant as a second line of defence against overlapping lifecycle events.
        // RU: Сначала проверяем уже работающий content script. Повторное внедрение нужно только без ответа слушателя;
        //     сам content.js также безопасен при повторном запуске на случай гонки событий.
        // UK: Спочатку перевіряємо вже активний content script. Повторне впровадження потрібне лише без відповіді слухача;
        //     сам content.js також безпечний для повторного запуску на випадок гонки подій.
        let metadata = null;
        let hasContentScript = false;
        try {
          metadata = await chrome.tabs.sendMessage(tabId, { type: 'GET_MEDIA_TRACK_METADATA' });
          hasContentScript = true;
        } catch (_) {
          hasContentScript = false;
        }
        if (!hasContentScript) {
          await chrome.scripting.insertCSS({ target: { tabId }, files: ['styles.css'] }).catch(() => {});
          await chrome.scripting.executeScript({ target: { tabId }, files: ['shared/site-policy.js', 'content.js'] });
          metadata = await chrome.tabs.sendMessage(tabId, { type: 'GET_MEDIA_TRACK_METADATA' }).catch(() => null);
        }
        if (metadata && typeof metadata.title === 'string' && typeof metadata.trackId === 'string') {
          await sendToOffscreen({
            type: 'SET_SOURCE_METADATA', title: metadata.title.slice(0, 500), trackId: metadata.trackId.slice(0, 280),
            genreHints: Array.isArray(metadata.genreHints) ? metadata.genreHints.slice(0, 24) : []
          });
        }
        // A full document navigation creates a fresh content-script context with
        // an inactive watcher. Re-arm it after each completed reload while capture
        // still owns this tab, so history keeps tracking after YouTube reloads.
        await startPageTrackWatcher(tabId, 'page-reload');
      } catch (error) {
        console.debug('Track watcher reinjection skipped:', errorMessage(error));
      }
    });
    reloadTask.catch((error) => console.warn('Could not refresh track watcher after navigation:', errorMessage(error)));
  }

  if (!changedUrl) return;
  const resultPromise = enqueueCaptureTask(async () => {
    await reconcileCapturedTabState();
    const urlToCheck = typeof tab.url === 'string' ? tab.url : changedUrl;
    // YouTube Music is an SPA: a route change on music.youtube.com must not
    // stop the tabCapture stream while audio continues in the same tab.
    // The shared policy keeps this exception strict to that exact HTTPS host.
    const shouldStopForNavigation = globalThis.VCPSitePolicy &&
      typeof VCPSitePolicy.shouldStopCaptureForNavigation === 'function'
      ? VCPSitePolicy.shouldStopCaptureForNavigation(urlToCheck)
      : !isSupportedCaptureUrl(urlToCheck);
    if (currentCapturedTabId === tabId && shouldStopForNavigation) {
      await handleStopCapture();
    }
  });
  resultPromise.catch((error) => console.warn('Capture navigation guard failed:', errorMessage(error)));
});


chrome.tabs.onRemoved.addListener((tabId) => {
  clearYouTubeHistorySuppression(tabId);
  youtubeWatchHistoryQueues.delete(tabId);
  chrome.storage.session.remove(youtubeWatchHistoryStorageKey(tabId)).catch(() => {});
  // Shuffle/recent state is private extension-session data scoped to the source tab.
  chrome.storage.local.remove(`vcpSpotifyShuffleMode:${tabId}`).catch(() => {});
  const privateShuffleKeys = [
    'vcpTikTokShufflePool', 'vcpMediaShuffleEnabled', 'vcpTikTokShuffleRecent',
    'vcpKickShuffleEnabled', 'vcpKickRepeatEnabled', 'vcpKickShuffleRecent'
  ].map((key) => `vcpMediaShuffleState:${tabId}:${key}`);
  chrome.storage.session.remove(privateShuffleKeys).catch(() => {});
  // Serialize the event with START/STOP and check ownership only when the task
  // reaches the head of the queue. A closing old tab must not stop a new tab.
  const resultPromise = enqueueCaptureTask(async () => {
    const capturedTabId = await reconcileCapturedTabState();
    if (capturedTabId === tabId) await handleStopCapture();
  });
  resultPromise.catch((error) => console.warn('Capture cleanup after tab close failed:', errorMessage(error)));
});

chrome.tabCapture.onStatusChanged.addListener((info) => {
  if (info.status !== 'stopped' && info.status !== 'error') return;

  const resultPromise = enqueueCaptureTask(async () => {
    // Reconcile from the offscreen document instead of trusting the volatile
    // worker variable or the event's arrival order.
    const capturedTabId = await reconcileCapturedTabState();
    if (capturedTabId !== info.tabId) {
      // Offscreen can observe an ended track and clear its own tab ID before this
      // browser event runs. Clean up only the event's old tab, never the current stream.
      await hidePageIndicator(info.tabId);
      return;
    }

    // A late STOPPED event from a previous stream for this same tab can arrive
    // after a replacement stream has started. Preserve the replacement if Chrome
    // still reports an active capture for the tab.
    let capturedTabs = [];
    try {
      capturedTabs = await chrome.tabCapture.getCapturedTabs();
    } catch (_) {
      // If the API cannot confirm a live replacement, release our own stream.
    }
    const hasLiveCaptureForTab = capturedTabs.some((tab) =>
      tab.tabId === info.tabId && tab.status !== 'stopped' && tab.status !== 'error'
    );
    if (hasLiveCaptureForTab) return;

    await handleStopCapture();
  });
  resultPromise.catch((error) => console.warn('Capture status cleanup failed:', errorMessage(error)));
});


// Recover an interrupted session on every cold service-worker activation, including
// re-enabling the extension after it was disabled. Queue all later capture actions
// behind this one-time check so the reset cannot race a new manual capture.
volumeRecoveryPromise = recoverInterruptedVolumeSession().catch((error) => {
  console.warn('Interrupted volume-session recovery could not complete:', errorMessage(error));
  return { recovered: false, reason: 'recovery-error' };
});
captureQueue = volumeRecoveryPromise.then(() => undefined, () => undefined);
