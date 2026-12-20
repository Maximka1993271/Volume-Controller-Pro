/*
 * EN: Popup controller. Owns UI state, settings persistence, translations, per-site profiles,
 *     genre-mode selection and visualization rendering. The background worker owns capture lifecycle.
 * RU: Контроллер всплывающего окна. Управляет интерфейсом, сохранением параметров, переводами,
 *     профилями сайтов, режимами жанровой настройки и отрисовкой визуализации. Захватом управляет background.
 * UK: Контролер спливного вікна. Керує інтерфейсом, збереженням параметрів, перекладами,
 *     профілями сайтів, режимами жанрового налаштування та візуалізацією. Захопленням керує background.
 */
const isShowcaseMode = globalThis.VCPShowcaseTools?.isShowcaseMode === true;
const isSettingsShowcaseMode = globalThis.VCPShowcaseTools?.isSettingsShowcaseMode === true;
const showcasePreset = globalThis.VCPShowcaseMode?.preset || (isSettingsShowcaseMode ? 'github-settings' : 'github-main');
const SEASONAL_FEATURES_BUILD_ENABLED = globalThis.VCP_SEASONAL_CONFIG?.enabled === true;
// One-time preference migration that re-enables snowfall for users upgrading from a build where it was disabled.
const HOLIDAY_SEASONAL_DEFAULT_VERSION = 2;
// One-time migration to make AUTO the startup mode for every general audio control.
const AUTO_AUDIO_DEFAULTS_VERSION = 1;
// Must be initialized before setSettingsPreferencesReady(false) performs its
// first top-level UI refresh, which can call the disclosure animation helper.
// Declaring this beside the other startup state avoids a temporal-dead-zone error.
const disclosurePanelAnimations = new WeakMap();
const showcaseToolbar = document.getElementById('showcaseToolbar');
const showcaseModeBtn = document.getElementById('showcaseModeBtn');
const viewCaptureModeBtn = document.getElementById('viewCaptureModeBtn');
const showcaseCaptureBtn = document.getElementById('showcaseCaptureBtn');
const showcaseSettingsBtn = document.getElementById('showcaseSettingsBtn');
const showcaseMainBtn = document.getElementById('showcaseMainBtn');
const showcaseToolbarTitle = document.querySelector('.showcase-toolbar-copy strong');
const showcaseToolbarHint = document.querySelector('.showcase-toolbar-copy small');
const settingsShowcaseModeBtn = document.getElementById('settingsShowcaseModeBtn');
const showcaseExitBtn = document.getElementById('showcaseExitBtn');
const showcaseCaptureStatus = document.getElementById('showcaseCaptureStatus');
const showcasePresetSelect = document.getElementById('showcasePresetSelect');
const showcaseCaptureFormatSelect = document.getElementById('showcaseCaptureFormat');
let showcasePreviewAnimationTimer = null;
let showcaseAbWaveformDemoTimer = null;
const slider = document.getElementById('volumeSlider');
const sliderFill = document.getElementById('sliderFill');
const volumeValue = document.getElementById('volumeValue');
const volumeNumberText = document.createTextNode('100');
const volumePercentSymbol = volumeValue.querySelector('span') || document.createElement('span');
volumePercentSymbol.textContent = '%';
volumeValue.replaceChildren(volumeNumberText, volumePercentSymbol);
const extensionVersion = document.getElementById('extensionVersion');
if (extensionVersion) extensionVersion.textContent = chrome.runtime.getManifest().version;
const muteButton = document.getElementById('muteButton');
const compressorToggle = document.getElementById('compressorToggle');
const quickCompressorToggle = document.getElementById('quickCompressorToggle');
const compressorStrengthSlider = document.getElementById('compressorStrengthSlider');
const compressorStrengthValue = document.getElementById('compressorStrengthValue');
const compressorModeSelect = document.getElementById('compressorModeSelect');
const compressorManualSettings = document.getElementById('compressorManualSettings');
const compressorNightModeOverrideHint = document.getElementById('compressorNightModeOverrideHint');
const compressorManualControls = {
  threshold: [document.getElementById('compressorManualThresholdSlider'), document.getElementById('compressorManualThresholdValue')],
  ratio: [document.getElementById('compressorManualRatioSlider'), document.getElementById('compressorManualRatioValue')],
  attack: [document.getElementById('compressorManualAttackSlider'), document.getElementById('compressorManualAttackValue')],
  release: [document.getElementById('compressorManualReleaseSlider'), document.getElementById('compressorManualReleaseValue')],
  makeup: [document.getElementById('compressorManualMakeupSlider'), document.getElementById('compressorManualMakeupValue')]
};
const peakLimiterModeSelect = document.getElementById('peakLimiterModeSelect');
const peakLimiterManualSettings = document.getElementById('peakLimiterManualSettings');
const peakLimiterManualControls = {
  ceiling: [document.getElementById('peakLimiterManualCeilingSlider'), document.getElementById('peakLimiterManualCeilingValue')],
  attack: [document.getElementById('peakLimiterManualAttackSlider'), document.getElementById('peakLimiterManualAttackValue')],
  release: [document.getElementById('peakLimiterManualReleaseSlider'), document.getElementById('peakLimiterManualReleaseValue')]
};
const loudnessNormalizationEnabledToggle = document.getElementById('loudnessNormalizationEnabledToggle');
const loudnessNormalizationModeSelect = document.getElementById('loudnessNormalizationModeSelect');
const loudnessNormalizationManualSettings = document.getElementById('loudnessNormalizationManualSettings');
const loudnessNormalizationTargetSlider = document.getElementById('loudnessNormalizationTargetSlider');
const loudnessNormalizationTargetValue = document.getElementById('loudnessNormalizationTargetValue');
const loudnessNormalizationMaxGainSlider = document.getElementById('loudnessNormalizationMaxGainSlider');
const loudnessNormalizationMaxGainValue = document.getElementById('loudnessNormalizationMaxGainValue');
const suddenVolumeProtectionToggle = document.getElementById('suddenVolumeProtectionToggle');
const headphoneTestControls = {
  left: document.getElementById('headphoneTestLeftBtn'),
  right: document.getElementById('headphoneTestRightBtn'),
  center: document.getElementById('headphoneTestCenterBtn'),
  sweep: document.getElementById('headphoneTestSweepBtn'),
  stop: document.getElementById('headphoneTestStopBtn'),
  status: document.getElementById('headphoneTestStatus')
};
const activeGraphCalibrationControls = {
  run: document.getElementById('runActiveGraphCalibrationBtn'),
  status: document.getElementById('activeGraphCalibrationStatus')
};
const audioQualityHistorySummary = document.getElementById('audioQualityHistorySummary');
const audioQualityHistoryChart = document.getElementById('audioQualityHistoryChart');
const refreshAudioQualityHistoryBtn = document.getElementById('refreshAudioQualityHistoryBtn');
const clearAudioQualityHistoryBtn = document.getElementById('clearAudioQualityHistoryBtn');
const protectionModeSelect = document.getElementById('protectionModeSelect');
const parametricEqPreampSlider = document.getElementById('parametricEqPreampSlider');
const parametricEqPreampValue = document.getElementById('parametricEqPreampValue');
const stereoWidthSlider = document.getElementById('stereoWidthSlider');
const stereoWidthValue = document.getElementById('stereoWidthValue');
const crossfeedToggle = document.getElementById('crossfeedToggle');
const crossfeedAmountSlider = document.getElementById('crossfeedAmountSlider');
const crossfeedAmountValue = document.getElementById('crossfeedAmountValue');
const bassEnhancerToggle = document.getElementById('bassEnhancerToggle');
const bassEnhancerAmountSlider = document.getElementById('bassEnhancerAmountSlider');
const bassEnhancerAmountValue = document.getElementById('bassEnhancerAmountValue');
const spatialToggle = document.getElementById('spatialToggle');
const spatialAmountSlider = document.getElementById('spatialAmountSlider');
const spatialAmountValue = document.getElementById('spatialAmountValue');
const spatialEffectsModeSelect = document.getElementById('spatialEffectsModeSelect');
// Advanced audio tool controls are declared with the other DOM references because
// setSettingsPreferencesReady(false) runs during top-level initialization.
// Keeping this slider here avoids a temporal-dead-zone access from that early call.
const processedOutputBoostSlider = document.getElementById('processedOutputBoostSlider');
const processedOutputBoostValue = document.getElementById('processedOutputBoostValue');
const processedOutputBoostModeSelect = document.getElementById('processedOutputBoostModeSelect');
const processedOutputBoostResetBtn = document.getElementById('processedOutputBoostResetBtn');
const processedOutputBoostModeHint = document.getElementById('processedOutputBoostModeHint');
const peakLimiterToggle = document.getElementById('peakLimiterToggle');
const quickPeakLimiterToggle = document.getElementById('quickPeakLimiterToggle');
const showClippingWarningToggle = document.getElementById('showClippingWarningToggle');
const showLimiterOffWarningToggle = document.getElementById('showLimiterOffWarningToggle');
const showAllMessagesToggle = document.getElementById('showAllMessagesToggle');
let activeAbMode = 'processed';
let abWaveformSamplingEnabled = false;
const abWaveformState = { active: false, original: [], processed: [], timestamp: 0 };
let activeAbLevelMatchState = { enabled: false, ready: false, db: null, limitDb: 9 };
let customAudioProfiles = [];

// EN: Restrict legacy-indicator cleanup to supported media player hosts.
// RU: Ограничиваем удаление устаревшего индикатора поддерживаемыми сайтами-плеерами.
// UK: Обмежуємо видалення застарілого індикатора підтримуваними сайтами-плеєрами.
function isCaptureCapableHost(tabUrl) {
  return Boolean(globalThis.VCPSitePolicy && VCPSitePolicy.isSupportedHostUrl(tabUrl));
}

function getSupportedPlatformForUrl(tabUrl) {
  return Boolean(globalThis.VCPSitePolicy && VCPSitePolicy.isSupportedCaptureUrl(tabUrl))
    ? VCPSitePolicy.getPlatform(tabUrl) : '';
}

function getCaptureSourceTranslationKey(platform = currentTabPlatform, tabUrl = currentTabUrl) {
  if (platform === 'youtube' && /(?:^|\.)music\.youtube\.com$/i.test((() => { try { return new URL(tabUrl).hostname; } catch (_) { return ''; } })())) return 'captureStatusSourceYoutubeMusic';
  const keys = {
    youtube: 'captureStatusSourceYoutube', spotify: 'captureStatusSourceSpotify',
    soundcloud: 'captureStatusSourceSoundcloud', tiktok: 'captureStatusSourceTiktok',
    twitch: 'captureStatusSourceTwitch', kick: 'captureStatusSourceKick'
  };
  return keys[platform] || 'captureStatusSourceUnavailable';
}

// EN: Remove the obsolete page-side green dot only from supported media sites.
// RU: Удаляем устаревший зелёный кружок только на поддерживаемых музыкальных сайтах.
// UK: Видаляємо застарілий зелений кружок лише на підтримуваних музичних сайтах.
async function removeObsoleteCaptureCircleFromActiveTab() {
  try {
    const params = new URLSearchParams(window.location.search);
    const expandedTargetId = params.get('expanded') === '1' ? Number(params.get('targetTabId')) : NaN;
    let tab = null;
    if (Number.isInteger(expandedTargetId) && expandedTargetId > 0) {
      tab = await chrome.tabs.get(expandedTargetId).catch(() => null);
    } else {
      [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    }
    if (!tab || !Number.isInteger(tab.id) || !isCaptureCapableHost(tab.url)) return;
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        document.querySelectorAll('#vc-capture-circle, [id="vc-capture-circle"]').forEach((node) => node.remove());
      }
    });
  } catch (_) {
    // Cleanup is optional; never interfere with popup initialization or audio capture.
  }
}
void removeObsoleteCaptureCircleFromActiveTab();
const showCaptureStatusIndicatorToggle = document.getElementById('showCaptureStatusIndicatorToggle');
const screenshotToolsEnabledToggle = document.getElementById('screenshotToolsEnabledToggle');
const showQuickSettingsToggle = document.getElementById('showQuickSettingsToggle');
const quickSettingsPanel = document.getElementById('quickSettingsPanel');
const quickSettingsExpandToggle = document.getElementById('quickSettingsExpandToggle');
const mainDashboardBody = document.getElementById('mainDashboardBody');
const mainDashboardExpandToggle = document.getElementById('mainDashboardExpandToggle');
const quickSettingsGrid = document.getElementById('quickSettingsGrid');
const mediaControlsPanel = document.getElementById('mediaControlsPanel');
const showMediaControlsToggle = document.getElementById('showMediaControlsToggle');
const mediaControlsExpandToggle = document.getElementById('mediaControlsExpandToggle');
const mediaControlsBody = document.getElementById('mediaControlsBody');
const graphicEqDisclosure = document.getElementById('graphicEqDisclosure');
const graphicEqPanel = document.getElementById('graphicEqPanel');
const graphicEqEnabledToggle = document.getElementById('graphicEqEnabledToggle');
const graphicEqAutoToggle = document.getElementById('graphicEqAutoToggle');
const graphicEqResetBtn = document.getElementById('graphicEqResetBtn');
const graphicEqPresetSelect = document.getElementById('graphicEqPresetSelect');
const mediaControlStatus = document.getElementById('mediaControlStatus');
const mediaSeekBar = document.getElementById('mediaSeekBar');
const mediaSeekCurrentTime = document.getElementById('mediaSeekCurrentTime');
const mediaSeekEndTime = document.getElementById('mediaSeekEndTime');
const mediaPlayPauseBtn = document.getElementById('mediaPlayPauseBtn');
const mediaPlayIcon = document.getElementById('mediaPlayIcon');
const mediaPauseIcon = document.getElementById('mediaPauseIcon');
const mediaShuffleBtn = document.getElementById('mediaShuffleBtn');
const mediaRepeatBtn = document.getElementById('mediaRepeatBtn');
const graphicEqBandInputs = Array.from({ length: 5 }, (_, index) => document.getElementById(`graphicEqBand${index}`));
const graphicEqBandValues = Array.from({ length: 5 }, (_, index) => document.getElementById(`graphicEqValue${index}`));
const graphicEqMeterFills = Array.from({ length: 5 }, (_, index) => document.getElementById(`graphicEqMeterFill${index}`));
const parametricEqEnabledToggle = document.getElementById('parametricEqEnabledToggle');
const parametricEqDisclosure = document.getElementById('parametricEqDisclosure');
const parametricEqDisclosureLabel = document.getElementById('parametricEqDisclosureLabel');
const parametricEqBody = document.getElementById('parametricEqBody');
const parametricEqModeSelect = document.getElementById('parametricEqModeSelect');
const parametricEqAutoModeSelect = document.getElementById('parametricEqAutoModeSelect');
const parametricEqAutoStatus = document.getElementById('parametricEqAutoStatus');
const parametricEqResetBtn = document.getElementById('parametricEqResetBtn');
const parametricEqBandsContainer = document.getElementById('parametricEqBands');
let parametricEqBandControls = [];
const deviceCalibrationModeSelect = document.getElementById('deviceCalibrationModeSelect');
const deviceTuningModeSelect = document.getElementById('deviceTuningModeSelect');
const deviceTuningHeadphonesBtn = document.getElementById('deviceTuningHeadphonesBtn');
const deviceTuningSpeakersBtn = document.getElementById('deviceTuningSpeakersBtn');
const deviceTuningStrengthSlider = document.getElementById('deviceTuningStrengthSlider');
const deviceTuningStrengthValue = document.getElementById('deviceTuningStrengthValue');
const deviceTuningDetectButton = document.getElementById('deviceTuningDetectButton');
const deviceTuningStatus = document.getElementById('deviceTuningStatus');
const deviceCalibrationImportBtn = document.getElementById('deviceCalibrationImportBtn');
const deviceCalibrationExportBtn = document.getElementById('deviceCalibrationExportBtn');
const deviceCalibrationFile = document.getElementById('deviceCalibrationFile');
const deviceCalibrationTargetCurveSelect = document.getElementById('deviceCalibrationTargetCurveSelect');
const deviceCalibrationQuality = document.getElementById('deviceCalibrationQuality');
const audioOutputChooseBtn = document.getElementById('audioOutputChooseBtn');
const audioOutputDeviceSelect = document.getElementById('audioOutputDeviceSelect');
const audioOutputDefaultBtn = document.getElementById('audioOutputDefaultBtn');
const audioOutputCurrentDevice = document.getElementById('audioOutputCurrentDevice');
const audioOutputStatus = document.getElementById('audioOutputStatus');
const volumeGainDb = document.getElementById('volumeGainDb');
const settingsSearchInput = document.getElementById('settingsSearchInput');
const settingsSearchEmpty = document.getElementById('settingsSearchEmpty');
const settingsSearchClear = document.getElementById('settingsSearchClear');
const settingsSearchResultCount = document.getElementById('settingsSearchResultCount');
const settingsFavoritesOnlyToggle = document.getElementById('settingsFavoritesOnlyToggle');
const settingsFavoritesCount = document.getElementById('settingsFavoritesCount');
const settingsRecentToggle = document.getElementById('settingsRecentToggle');
const settingsRecentCount = document.getElementById('settingsRecentCount');
const settingsRecentPanel = document.getElementById('settingsRecentPanel');
const settingsRecentList = document.getElementById('settingsRecentList');
const settingsRecentEmpty = document.getElementById('settingsRecentEmpty');
const settingsRecentClear = document.getElementById('settingsRecentClear');
const runDiagnosticsBtn = document.getElementById('runDiagnosticsBtn');
const diagnosticsStatus = document.getElementById('diagnosticsStatus');
const diagnosticsResults = document.getElementById('diagnosticsResults');
const exportDiagnosticsBtn = document.getElementById('exportDiagnosticsBtn');
const diagnosticsExportStatus = document.getElementById('diagnosticsExportStatus');
const meterDisplayOffsetSlider = document.getElementById('meterDisplayOffsetSlider');
const meterDisplayOffsetValue = document.getElementById('meterDisplayOffsetValue');
const volumeHistoryList = document.getElementById('volumeHistoryList');
const volumeHistoryEmpty = document.getElementById('volumeHistoryEmpty');
const clearVolumeHistoryBtn = document.getElementById('clearVolumeHistoryBtn');
const autoGenreEnabledToggle = document.getElementById('autoGenreEnabledToggle');
const autoGenreStatusCard = document.getElementById('autoGenreStatusCard');
const autoGenreStatusTitle = document.getElementById('autoGenreStatusTitle');
const autoGenreStatusDescription = document.getElementById('autoGenreStatusDescription');
const autoGenreStatusBadge = document.getElementById('autoGenreStatusBadge');
const autoGenreProfileDetails = document.getElementById('autoGenreProfileDetails');
const mediaNowPlayingCard = document.getElementById('mediaNowPlayingCard');
const mediaTrackArtwork = document.getElementById('mediaTrackArtwork');
const mediaTrackArtworkFallback = document.getElementById('mediaTrackArtworkFallback');
const mediaTrackTitle = document.getElementById('mediaTrackTitle');
const mediaTrackPlatformBadge = document.getElementById('mediaTrackPlatformBadge');
const nightModeToggle = document.getElementById('nightModeToggle');
const quickNightModeToggle = document.getElementById('quickNightModeToggle');
const quickBassBoostToggle = document.getElementById('quickBassBoostToggle');
const quickVoiceBoostToggle = document.getElementById('quickVoiceBoostToggle');
const quickAutoGenreToggle = document.getElementById('quickAutoGenreToggle');
const quickRgbGlowToggle = document.getElementById('quickRgbGlowToggle');
const quickYoutubeProfileToggle = document.getElementById('quickYoutubeProfileToggle');
const quickSpotifyProfileToggle = document.getElementById('quickSpotifyProfileToggle');
const audioProtectionIndicator = document.getElementById('audioProtectionIndicator');
const audioProtectionTitle = document.getElementById('audioProtectionTitle');
const audioProtectionDescription = document.getElementById('audioProtectionDescription');
const truePeakLimiterStatusLabel = document.getElementById('truePeakLimiterStatus');
const voiceDynamicsStatusLabel = document.getElementById('voiceDynamicsStatus');
const gainReductionReadout = document.getElementById('gainReductionReadout');
const peakLimiterBadge = document.getElementById('peakLimiterBadge');
const bassBoostToggle = document.getElementById('bassBoostToggle');
const settingsBassBoostToggle = document.getElementById('settingsBassBoostToggle');
const settingsBassModeStatusToggle = document.getElementById('settingsBassModeStatusToggle');
const showBassBoostPanelToggle = document.getElementById('showBassBoostPanelToggle');
const bassBoostSlider = document.getElementById('bassBoostSlider');
const bassToneModeSelect = document.getElementById('bassToneModeSelect');
const bassBoostValue = document.getElementById('bassBoostValue');
const bassBoostAutoBadge = document.getElementById('bassBoostAutoBadge');
const voiceBoostToggle = document.getElementById('voiceBoostToggle');
const settingsVoiceBoostToggle = document.getElementById('settingsVoiceBoostToggle');
const settingsVoiceModeStatusToggle = document.getElementById('settingsVoiceModeStatusToggle');
const showVoiceBoostPanelToggle = document.getElementById('showVoiceBoostPanelToggle');
const hideInactiveEffectsToggle = document.getElementById('hideInactiveEffectsToggle');
const voiceBoostSlider = document.getElementById('voiceBoostSlider');
const voiceToneModeSelect = document.getElementById('voiceToneModeSelect');
const voiceBoostValue = document.getElementById('voiceBoostValue');
const voiceDeEsserSlider = document.getElementById('voiceDeEsserSlider');
const voiceDeEsserValue = document.getElementById('voiceDeEsserValue');
const voiceCompressionSlider = document.getElementById('voiceCompressionSlider');
const voiceCompressionValue = document.getElementById('voiceCompressionValue');
const voiceDetectorSensitivitySlider = document.getElementById('voiceDetectorSensitivitySlider');
const voiceDetectorSensitivityValue = document.getElementById('voiceDetectorSensitivityValue');
const voiceDeEsserEnabledToggle = document.getElementById('voiceDeEsserEnabledToggle');
const voiceCompressionEnabledToggle = document.getElementById('voiceCompressionEnabledToggle');
const voiceDetectorEnabledToggle = document.getElementById('voiceDetectorEnabledToggle');
const voiceDynamicsModeSelect = document.getElementById('voiceDynamicsModeSelect');
const voiceBoostAutoBadge = document.getElementById('voiceBoostAutoBadge');
const statusMessageElement = document.getElementById('status');
const doneButton = document.getElementById('doneButton');
let statusTimer = null;
let recentSettingsChanges = [];
let favoriteSettingIds = [];
let settingsFavoritesOnly = false;
let recentSettingsWriteTimer = 0;
let diagnosticsRunning = false;
let lastDiagnosticsReport = null;
let meterDisplayOffsetDb = 0;
let volumeChangeHistory = [];
let volumeHistoryReady = false;
let lastRecordedVolumePercent = null;
const captureStatusIndicator = document.getElementById('captureStatusIndicator');
const captureStatusTitle = document.getElementById('captureStatusTitle');
const captureStatusDescription = document.getElementById('captureStatusDescription');
const captureSourceBadge = document.getElementById('captureSourceBadge');
const presetBtns = document.querySelectorAll('.preset-btn');
const languageSelect = document.getElementById('languageSelect');
const settingsBtn = document.getElementById('settingsBtn');
const expandWindowBtn = document.getElementById('expandWindowBtn');
const enableExtensionBtn = document.getElementById('enableExtensionBtn');
const disableExtensionBtn = document.getElementById('disableExtensionBtn');
const settingsPanel = document.getElementById('settingsPanel');
const settingsCloseBtn = document.getElementById('settingsCloseBtn');
const settingsCategoryTabs = document.querySelectorAll('[data-settings-category]');
const settingsCategoryPanels = document.querySelectorAll('[data-settings-category-panel]');
const uiModeButtons = Array.from(document.querySelectorAll('[data-ui-mode-select]'));
const uiModeSelector = document.getElementById('uiModeSelector');
const uiModeSelectorOptions = document.getElementById('uiModeOptions');
const uiModeSelectorDisclosure = document.getElementById('uiModeSelectorDisclosure');
const showUiModeSelectorToggle = document.getElementById('showUiModeSelectorToggle');
let uiMode = 'simple';
const themeSelect = document.getElementById('themeSelect');
const themeScheduleSettings = document.getElementById('themeScheduleSettings');
const themeDayStartTimeInput = document.getElementById('themeDayStartTime');
const themeNightStartTimeInput = document.getElementById('themeNightStartTime');
const themeScheduleStatus = document.getElementById('themeScheduleStatus');
const gtaPaletteToggle = document.getElementById('gtaPaletteToggle');
const gtaPaletteContent = document.getElementById('gtaPaletteContent');
const gtaPaletteGallery = document.getElementById('gtaPaletteGallery');
const gtaPalettePreview = document.getElementById('gtaPalettePreview');
const gtaPalettePreviewName = document.getElementById('gtaPalettePreviewName');
const rgbGlowToggle = document.getElementById('rgbGlowToggle');
const showScrollbarToggle = document.getElementById('showScrollbarToggle');
const visualizerStyleSelect = document.getElementById('visualizerStyleSelect');
const visualizerSettingsDisclosure = document.getElementById('visualizerSettingsDisclosure');
const visualizerSettingsContent = document.getElementById('visualizerSettingsContent');
const visualizerPaletteSelect = document.getElementById('visualizerPaletteSelect');
const visualizerGlowToggle = document.getElementById('visualizerGlowToggle');
const visualizerPeakHoldToggle = document.getElementById('visualizerPeakHoldToggle');
const spectrogramGridToggle = document.getElementById('spectrogramGridToggle');
const spectrogramSmoothingToggle = document.getElementById('spectrogramSmoothingToggle');
const spectrogramGlowToggle = document.getElementById('spectrogramGlowToggle');
const visualizerSensitivitySlider = document.getElementById('visualizerSensitivitySlider');
const visualizerSensitivityValue = document.getElementById('visualizerSensitivityValue');
const visualizerBandsSelect = document.getElementById('visualizerBandsSelect');
const spectrogramPaletteSelect = document.getElementById('spectrogramPaletteSelect');
const holidayVisualizerModeToggle = document.getElementById('holidayVisualizerModeToggle');
const newYearCountdownCard = document.getElementById('newYearCountdownCard');
const newYearCountdownHeading = document.getElementById('newYearCountdownHeading');
const newYearCountdownYearValue = document.getElementById('newYearCountdownYear');
const newYearCountdownTimer = document.getElementById('newYearCountdownTimer');
const newYearCountdownDaysValue = document.getElementById('newYearCountdownDays');
const newYearCountdownHoursValue = document.getElementById('newYearCountdownHours');
const newYearCountdownMinutesValue = document.getElementById('newYearCountdownMinutes');
const newYearCountdownSecondsValue = document.getElementById('newYearCountdownSeconds');
const newYearCountdownMessage = document.getElementById('newYearCountdownMessage');
const trackProfileCard = document.getElementById('trackProfileCard');
const trackProfileCurrentTrackTitle = document.getElementById('trackProfileCurrentTrackTitle');
const trackProfileStatusText = document.getElementById('trackProfileStatusText');
const trackProfileCountValue = document.getElementById('trackProfileCountValue');
const trackProfileSuggestion = document.getElementById('trackProfileSuggestion');
const trackProfileSuggestionText = document.getElementById('trackProfileSuggestionText');
const trackProfileDashboardSuggestion = document.getElementById('trackProfileDashboardSuggestion');
const applyTrackProfileDashboardBtn = document.getElementById('applyTrackProfileDashboardBtn');
const dismissTrackProfileDashboardBtn = document.getElementById('dismissTrackProfileDashboardBtn');
const saveTrackProfileBtn = document.getElementById('saveTrackProfileBtn');
const applyTrackProfileBtn = document.getElementById('applyTrackProfileBtn');
const dismissTrackProfileSuggestionBtn = document.getElementById('dismissTrackProfileSuggestionBtn');
const deleteTrackProfileBtn = document.getElementById('deleteTrackProfileBtn');
const spectrogramDurationSelect = document.getElementById('spectrogramDurationSelect');
const visualizerAnimationToggle = document.getElementById('visualizerAnimationToggle');
const showFrequencyVisualizerToggle = document.getElementById('showFrequencyVisualizerToggle');
const showSpectrogramToggle = document.getElementById('showSpectrogramToggle');
const showVisualizerEffectButtonsToggle = document.getElementById('showVisualizerEffectButtonsToggle');
const showSpectrogramEffectButtonsToggle = document.getElementById('showSpectrogramEffectButtonsToggle');
const visualizerEffectSwitcher = document.getElementById('visualizerEffectSwitcher');
const spectrogramEffectSwitcher = document.getElementById('spectrogramEffectSwitcher');
const energySavingToggle = document.getElementById('energySavingToggle');
const energySavingModeSelect = document.getElementById('energySavingModeSelect');
const visualizerPanel = document.querySelector('.visualizer-panel');
const spectrogramPanel = document.querySelector('.spectrogram-panel');
const bassBoostPanel = document.querySelector('.bass-panel');
const voiceBoostPanel = document.querySelector('.voice-panel');
const profilePresetBtns = document.querySelectorAll('.profile-preset');
const audioProfilesWorkspaceTab = document.getElementById('audioProfilesWorkspaceTab');
const soundPresetsWorkspaceTab = document.getElementById('soundPresetsWorkspaceTab');
const audioProfilesWorkspacePanel = document.getElementById('audioProfilesWorkspacePanel');
const soundPresetsWorkspacePanel = document.getElementById('soundPresetsWorkspacePanel');
const soundPresetsGrid = document.getElementById('soundPresetsGrid');
const soundPresetsStatus = document.getElementById('soundPresetsStatus');
const exportSoundPresetsBtn = document.getElementById('exportSoundPresetsBtn');
const importSoundPresetsBtn = document.getElementById('importSoundPresetsBtn');
const soundPresetsImportFile = document.getElementById('soundPresetsImportFile');
const smartScenesEnabledToggle = document.getElementById('smartScenesEnabledToggle');
const smartSceneStatusText = document.getElementById('smartSceneStatusText');
const smartScenesCard = document.querySelector('.smart-scenes-card');
const factoryResetBtn = document.getElementById('factoryResetBtn');
const applyRecommendedSettingsBtn = document.getElementById('applyRecommendedSettingsBtn');
const exportSettingsBtn = document.getElementById('exportSettingsBtn');
const importSettingsBtn = document.getElementById('importSettingsBtn');
const settingsImportFile = document.getElementById('settingsImportFile');
const SERVICE_PROFILE_CONTROLS = {
  youtube: {
    enabled: document.getElementById('youtubeProfileEnabledToggle'), quickEnabled: document.getElementById('quickYoutubeProfileToggle'),
    volume: document.getElementById('youtubeProfileVolumeSlider'), volumeValue: document.getElementById('youtubeProfileVolumeValue'),
    bassEnabled: document.getElementById('youtubeProfileBassEnabledToggle'),
    bassDb: document.getElementById('youtubeProfileBassDbSlider'), bassDbValue: document.getElementById('youtubeProfileBassDbValue'),
    voiceEnabled: document.getElementById('youtubeProfileVoiceEnabledToggle'),
    voiceDb: document.getElementById('youtubeProfileVoiceDbSlider'), voiceDbValue: document.getElementById('youtubeProfileVoiceDbValue'),
    limiter: document.getElementById('youtubeProfileLimiterToggle'), night: document.getElementById('youtubeProfileNightToggle')
  },
  spotify: {
    enabled: document.getElementById('spotifyProfileEnabledToggle'), quickEnabled: document.getElementById('quickSpotifyProfileToggle'),
    volume: document.getElementById('spotifyProfileVolumeSlider'), volumeValue: document.getElementById('spotifyProfileVolumeValue'),
    bassEnabled: document.getElementById('spotifyProfileBassEnabledToggle'),
    bassDb: document.getElementById('spotifyProfileBassDbSlider'), bassDbValue: document.getElementById('spotifyProfileBassDbValue'),
    voiceEnabled: document.getElementById('spotifyProfileVoiceEnabledToggle'),
    voiceDb: document.getElementById('spotifyProfileVoiceDbSlider'), voiceDbValue: document.getElementById('spotifyProfileVoiceDbValue'),
    limiter: document.getElementById('spotifyProfileLimiterToggle'), night: document.getElementById('spotifyProfileNightToggle')
  },
  youtubeMusic: {
    enabled: document.getElementById('youtubeMusicProfileEnabledToggle'), volume: document.getElementById('youtubeMusicProfileVolumeSlider'), volumeValue: document.getElementById('youtubeMusicProfileVolumeValue'),
    bassEnabled: document.getElementById('youtubeMusicProfileBassEnabledToggle'), bassDb: document.getElementById('youtubeMusicProfileBassDbSlider'), bassDbValue: document.getElementById('youtubeMusicProfileBassDbValue'),
    voiceEnabled: document.getElementById('youtubeMusicProfileVoiceEnabledToggle'), voiceDb: document.getElementById('youtubeMusicProfileVoiceDbSlider'), voiceDbValue: document.getElementById('youtubeMusicProfileVoiceDbValue'),
    limiter: document.getElementById('youtubeMusicProfileLimiterToggle'), night: document.getElementById('youtubeMusicProfileNightToggle')
  },
  soundcloud: {
    enabled: document.getElementById('soundcloudProfileEnabledToggle'), volume: document.getElementById('soundcloudProfileVolumeSlider'), volumeValue: document.getElementById('soundcloudProfileVolumeValue'),
    bassEnabled: document.getElementById('soundcloudProfileBassEnabledToggle'), bassDb: document.getElementById('soundcloudProfileBassDbSlider'), bassDbValue: document.getElementById('soundcloudProfileBassDbValue'),
    voiceEnabled: document.getElementById('soundcloudProfileVoiceEnabledToggle'), voiceDb: document.getElementById('soundcloudProfileVoiceDbSlider'), voiceDbValue: document.getElementById('soundcloudProfileVoiceDbValue'),
    limiter: document.getElementById('soundcloudProfileLimiterToggle'), night: document.getElementById('soundcloudProfileNightToggle')
  },
  tiktok: {
    enabled: document.getElementById('tiktokProfileEnabledToggle'), volume: document.getElementById('tiktokProfileVolumeSlider'), volumeValue: document.getElementById('tiktokProfileVolumeValue'),
    bassEnabled: document.getElementById('tiktokProfileBassEnabledToggle'), bassDb: document.getElementById('tiktokProfileBassDbSlider'), bassDbValue: document.getElementById('tiktokProfileBassDbValue'),
    voiceEnabled: document.getElementById('tiktokProfileVoiceEnabledToggle'), voiceDb: document.getElementById('tiktokProfileVoiceDbSlider'), voiceDbValue: document.getElementById('tiktokProfileVoiceDbValue'),
    limiter: document.getElementById('tiktokProfileLimiterToggle'), night: document.getElementById('tiktokProfileNightToggle')
  },
  twitch: {
    enabled: document.getElementById('twitchProfileEnabledToggle'), volume: document.getElementById('twitchProfileVolumeSlider'), volumeValue: document.getElementById('twitchProfileVolumeValue'),
    bassEnabled: document.getElementById('twitchProfileBassEnabledToggle'), bassDb: document.getElementById('twitchProfileBassDbSlider'), bassDbValue: document.getElementById('twitchProfileBassDbValue'),
    voiceEnabled: document.getElementById('twitchProfileVoiceEnabledToggle'), voiceDb: document.getElementById('twitchProfileVoiceDbSlider'), voiceDbValue: document.getElementById('twitchProfileVoiceDbValue'),
    limiter: document.getElementById('twitchProfileLimiterToggle'), night: document.getElementById('twitchProfileNightToggle')
  },
  kick: {
    enabled: document.getElementById('kickProfileEnabledToggle'), volume: document.getElementById('kickProfileVolumeSlider'), volumeValue: document.getElementById('kickProfileVolumeValue'),
    bassEnabled: document.getElementById('kickProfileBassEnabledToggle'), bassDb: document.getElementById('kickProfileBassDbSlider'), bassDbValue: document.getElementById('kickProfileBassDbValue'),
    voiceEnabled: document.getElementById('kickProfileVoiceEnabledToggle'), voiceDb: document.getElementById('kickProfileVoiceDbSlider'), voiceDbValue: document.getElementById('kickProfileVoiceDbValue'),
    limiter: document.getElementById('kickProfileLimiterToggle'), night: document.getElementById('kickProfileNightToggle')
  }
};
const frequencyCanvas = document.getElementById('frequencyCanvas');
const spectrogramCanvas = document.getElementById('spectrogramCanvas');
const spectrogramEmpty = document.getElementById('spectrogramEmpty');
const visualizerLive = document.getElementById('visualizerLive');
const visualizerLiveText = document.getElementById('visualizerLiveText');
const spectrogramLive = document.getElementById('spectrogramLive');
const spectrogramLiveText = document.getElementById('spectrogramLiveText');
const visualizerRmsFill = document.getElementById('visualizerRmsFill');
const visualizerRmsValue = document.getElementById('visualizerRmsValue');
const visualizerPeakFill = document.getElementById('visualizerPeakFill');
const visualizerPeakValue = document.getElementById('visualizerPeakValue');
const visualizerLufsMomentaryFill = document.getElementById('visualizerLufsMomentaryFill');
const visualizerLufsMomentaryValue = document.getElementById('visualizerLufsMomentaryValue');
const visualizerLufsShortTermFill = document.getElementById('visualizerLufsShortTermFill');
const visualizerLufsShortTermValue = document.getElementById('visualizerLufsShortTermValue');
const visualizerLufsIntegratedFill = document.getElementById('visualizerLufsIntegratedFill');
const visualizerLufsIntegratedValue = document.getElementById('visualizerLufsIntegratedValue');
const visualizerLraFill = document.getElementById('visualizerLraFill');
const visualizerLraValue = document.getElementById('visualizerLraValue');
const visualizerTruePeakFill = document.getElementById('visualizerTruePeakFill');
const visualizerTruePeakValue = document.getElementById('visualizerTruePeakValue');
const visualizerMeterToggles = {
  rms: document.getElementById('showMeterRmsToggle'),
  peak: document.getElementById('showMeterPeakToggle'),
  lufsM: document.getElementById('showMeterLufsMToggle'),
  lufsS: document.getElementById('showMeterLufsSToggle'),
  lufsI: document.getElementById('showMeterLufsIToggle'),
  lra: document.getElementById('showMeterLraToggle'),
  truePeak: document.getElementById('showMeterTruePeakToggle')
};
const visualizerMeterElements = new Map(Array.from(document.querySelectorAll('.visualizer-level-meter[data-meter-key]'), (element) => [element.dataset.meterKey, element]));
const visualizerLevelMeters = document.querySelector('.visualizer-level-meters');
const visualizerMeterTools = document.getElementById('visualizerMeterTools');
const eqMeasurementsPanel = document.querySelector('.eq-measurements-panel');
const visualizerMeasurementDuration = document.getElementById('visualizerMeasurementDuration');
const resetPeakHoldBtn = document.getElementById('resetPeakHoldBtn');
const visualizerEffectName = document.getElementById('visualizerEffectName');
const visualizerEffectPrev = document.getElementById('visualizerEffectPrev');
const visualizerEffectNext = document.getElementById('visualizerEffectNext');
const visualizerEffectIndex = document.getElementById('visualizerEffectIndex');
const spectrogramEffectName = document.getElementById('spectrogramEffectName');
const spectrogramEffectIndex = document.getElementById('spectrogramEffectIndex');
const spectrogramEffectPrev = document.getElementById('spectrogramEffectPrev');
const spectrogramEffectNext = document.getElementById('spectrogramEffectNext');
const visualizerEmpty = document.getElementById('visualizerEmpty');
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
// Default cadence stays unchanged unless power saving is explicitly enabled.
const ENERGY_SAVING_MODES = ['balanced', 'performance', 'efficiency'];
const SETTINGS_CONFIG_FORMAT = 'volume-controller-pro-settings';
const SETTINGS_CONFIG_SCHEMA_VERSION = 59;
const VISUALIZER_GTA_THEME_VERSION = 1;
const SETTINGS_CONFIG_MAX_BYTES = 1024 * 1024;

// User-selected GTA VI color themes: ten user-supplied palettes (01–10) plus the 15 original image palettes (11–25).
const GTA6_PALETTE_VERSION = 2;
const GTA6_COLOR_PALETTES = Object.freeze({
  'gta-01': Object.freeze(['#EB9998', '#5D549C', '#6F70A2', '#7E3A63', '#A373D3']),
  'gta-02': Object.freeze(['#7AB3C9', '#7679B5', '#C1E1CD', '#9993C3', '#2B3F5A']),
  'gta-03': Object.freeze(['#382E23', '#6F5E48', '#EDECEC', '#DCCA9C', '#684549']),
  'gta-04': Object.freeze(['#EA92A4', '#210B0E', '#FAB67C', '#D395C5', '#712C3E']),
  'gta-05': Object.freeze(['#230A09', '#C8441F', '#E4C9D0', '#EAC396', '#4D150B']),
  'gta-06': Object.freeze(['#DFE8F1', '#95A6C9', '#E2DCD2', '#4C9682', '#404541']),
  'gta-07': Object.freeze(['#BBA87A', '#6E421A', '#D59E46', '#C78A3D', '#845120']),
  'gta-08': Object.freeze(['#4B3733', '#B6A9AA', '#B17B57', '#E8A759', '#7C3E1A']),
  'gta-09': Object.freeze(['#231144', '#461C4C', '#1B1C2E', '#5865F2', '#F4A97E']),
  'gta-10': Object.freeze(['#261868', '#4B165C', '#432026', '#6486D8', '#D466A6', '#F8AE70']),
  'gta-11': Object.freeze(['#3d6ff6', '#7277fc', '#aa63da', '#d73394', '#f70026', '#fd2100']),
  'gta-12': Object.freeze(['#ff9347', '#ff726a', '#f143a2', '#c739c3', '#6c43c2', '#335dce']),
  'gta-13': Object.freeze(['#2c0090', '#4d0baa', '#7927ec', '#aa46ff', '#d55df0', '#f677b0', '#ff8f92', '#fda6b5']),
  'gta-14': Object.freeze(['#74adc8', '#b7b6dc', '#f8c2c8', '#f3ecdc', '#9fd3c8', '#5fb3b0']),
  'gta-15': Object.freeze(['#864777', '#d4879a', '#fea76e', '#a99ae2', '#8f6ccc']),
  'gta-16': Object.freeze(['#4b3c79', '#62599b', '#8f76c1', '#c28aca', '#f79ac9']),
  'gta-17': Object.freeze(['#f15596', '#bc344e', '#1c0a12', '#2a2058', '#646ee4']),
  'gta-18': Object.freeze(['#bf8ebd', '#de93b6', '#f69f9f', '#ffbfa0', '#e85351']),
  'gta-19': Object.freeze(['#e42499', '#ff726b', '#ffbe92', '#7e36bc', '#00133a']),
  'gta-20': Object.freeze(['#2f7fd0', '#7cc0ec', '#d6eff4', '#5fd8cc', '#10a7a0']),
  'gta-21': Object.freeze(['#b5d1f9', '#f8c0fe', '#feaaff', '#f78efd', '#a872fc', '#5253ff', '#2437ff']),
  'gta-22': Object.freeze(['#e6a192', '#dc8bcc', '#cd75f4', '#b563fc', '#9b51ea', '#8643bb', '#6f3b75', '#5f382a']),
  'gta-23': Object.freeze(['#ecdcb4', '#94d6bd', '#6abcc9', '#4f86b8', '#2f6a8f']),
  'gta-24': Object.freeze(['#dff2fb', '#46b9d3', '#018aa5', '#00527d', '#1e3a63']),
  'gta-25': Object.freeze(['#ffcb60', '#f2a048', '#db7128', '#9a4119', '#5a240d'])
});
const GTA6_PALETTE_IDS = Object.freeze(['classic', ...Object.keys(GTA6_COLOR_PALETTES)]);
const DEFAULT_UI_GRADIENT = Object.freeze(['#4bd9ed', '#7d91ff', '#b88aff']);

// Migrates legacy backup IDs: original palettes 01–15 become 11–25, while user palettes 16–25 become 01–10.
// Current 4.8.2+ settings already use compact IDs 01–10 and are kept unchanged by paletteVersion.
function migrateLegacyGtaPaletteId(paletteId) {
  if (paletteId === 'classic') return 'classic';
  const match = typeof paletteId === 'string' ? /^gta-(\d{2})$/.exec(paletteId) : null;
  if (!match) return null;
  const oldNumber = Number(match[1]);
  if (oldNumber >= 16 && oldNumber <= 25) return `gta-${String(oldNumber - 15).padStart(2, '0')}`;
  if (oldNumber >= 1 && oldNumber <= 15) return `gta-${String(oldNumber + 10).padStart(2, '0')}`;
  return null;
}

function normalizeStoredGtaPaletteId(paletteId, paletteVersion) {
  const candidate = paletteVersion >= GTA6_PALETTE_VERSION ? paletteId : migrateLegacyGtaPaletteId(paletteId);
  return GTA6_PALETTE_IDS.includes(candidate) ? candidate : 'classic';
}

// EN: Storage queue, URL guards and translation helpers keep UI state safe and predictable.
// RU: Очередь записи, проверки URL и функции переводов делают состояние интерфейса предсказуемым.
// UK: Черга запису, перевірки URL і функції перекладу роблять стан інтерфейсу передбачуваним.
// leave an older value as the final saved state. A failed write does not poison the queue.
let localSettingsWriteQueue = Promise.resolve();
function writeLocalSettings(values) {
  const operation = localSettingsWriteQueue.then(() => chrome.storage.local.set(values));
  localSettingsWriteQueue = operation.catch(() => {});
  return operation;
}

// EN: Serialize Quick Settings actions so rapid clicks cannot race storage writes or audio-graph updates.
// RU: Последовательно выполняет действия быстрых настроек, чтобы быстрые клики не конкурировали за запись и обновление аудиографа.
// UK: Послідовно виконує дії швидких налаштувань, щоб швидкі кліки не створювали гонки запису й оновлення аудіографа.
let quickSettingsActionQueue = Promise.resolve();
function enqueueQuickSettingsAction(action) {
  const operation = quickSettingsActionQueue.catch(() => {}).then(async () => {
    try {
      await action();
    } catch (error) {
      // Consume unexpected handler failures so discarded UI promises never become unhandled rejections.
      console.warn('Quick Settings action failed:', error?.message || error);
    }
  });
  // Each queued operation resolves after handling its own error, so one failure
  // cannot block later clicks or leave the sequence in a rejected state.
  quickSettingsActionQueue = operation;
  return operation;
}

function bindQuickSettingToggle(control, setter) {
  if (!control || typeof setter !== 'function') return;
  control.addEventListener('change', (event) => {
    const source = event.currentTarget || event.target;
    const requestedState = source.checked === true;
    void enqueueQuickSettingsAction(() => setter(requestedState));
  });
}

// EN: Applies a selectable GTA VI gradient as the popup's accent system without changing audio behavior.
// RU: Применяет выбранный градиент GTA VI к акцентам popup, не затрагивая работу аудиодвижка.
// UK: Застосовує вибраний градієнт GTA VI до акцентів popup, не змінюючи роботу аудіорушія.
// EN: Samples five readable volume accents from the selected palette without discarding intermediate stops.
// RU: Получает пять цветовых акцентов уровней громкости из выбранной палитры, сохраняя промежуточные оттенки.
// UK: Отримує п'ять кольорових акцентів рівнів гучності з вибраної палітри, зберігаючи проміжні відтінки.
function interpolateHexColor(startHex, endHex, ratio) {
  const start = startHex.match(/[0-9a-f]{2}/gi).map((channel) => Number.parseInt(channel, 16));
  const end = endHex.match(/[0-9a-f]{2}/gi).map((channel) => Number.parseInt(channel, 16));
  const amount = Math.min(1, Math.max(0, Number(ratio) || 0));
  const channels = start.map((value, index) => Math.round(value + (end[index] - value) * amount));
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function getGtaVolumeThresholdColors(colors) {
  const stops = Array.isArray(colors) && colors.length ? colors : DEFAULT_UI_GRADIENT;
  return [0, 1, 2, 3, 4].map((step) => {
    const position = (step / 4) * (stops.length - 1);
    const lowerIndex = Math.floor(position);
    const upperIndex = Math.min(stops.length - 1, Math.ceil(position));
    return interpolateHexColor(stops[lowerIndex], stops[upperIndex], position - lowerIndex);
  });
}

function getGtaCurrentVolumeColor(percent, colors) {
  if (!Array.isArray(colors) || !colors.length || !Number.isFinite(Number(percent)) || Number(percent) <= 100) return null;
  const thresholdIndex = Math.min(4, Math.max(0, Math.floor(Number(percent) / 100) - 2));
  return getGtaVolumeThresholdColors(colors)[thresholdIndex] || null;
}

function applyGtaVolumeNumberColor(percent, colors) {
  if (!volumeValue) return;
  const color = getGtaCurrentVolumeColor(percent, colors);
  if (color) volumeValue.style.setProperty('--vcp-current-volume-color', color);
  else volumeValue.style.removeProperty('--vcp-current-volume-color');
}

function applyGtaVolumeThresholdColors(colors) {
  const thresholdColors = colors ? getGtaVolumeThresholdColors(colors) : [];
  document.querySelectorAll('[data-volume-threshold]').forEach((element) => {
    const threshold = Number.parseInt(element.dataset.volumeThreshold, 10);
    const colorIndex = threshold / 100 - 2;
    const color = Number.isInteger(colorIndex) && colorIndex >= 0 && colorIndex <= 4 ? thresholdColors[colorIndex] : null;
    if (color) element.style.setProperty('--vcp-volume-threshold-color', color);
    else element.style.removeProperty('--vcp-volume-threshold-color');
  });
}

function getHexLuminance(hex) {
  const channels = hex.match(/[0-9a-f]{2}/gi).map((channel) => parseInt(channel, 16) / 255).map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

const GTA6_PALETTE_TRANSLATION_KEYS = Object.freeze({
  'gta-01': 'themeViceCityPinkAmethyst',
  'gta-02': 'themeLeonidaCoastalHaze',
  'gta-03': 'themeHavanaVintage',
  'gta-04': 'themeViceCitySunsetBloom',
  'gta-05': 'themeLeonidaCrimsonSunset',
  'gta-06': 'themeOceanDriveSeaGlass',
  'gta-07': 'themeLeonidaGoldenHour',
  'gta-08': 'themeViceCityDesertAmber',
  'gta-09': 'themeViceCityNightPromenade',
  'gta-10': 'themeGtaPromoPalette',
  'gta-11': 'themeGtaNeonTriTone',
  'gta-12': 'themeGtaSunsetSpectrum',
  'gta-13': 'themeGtaVioletBloom',
  'gta-14': 'themeGtaPastelCoast',
  'gta-15': 'themeGtaWarmPastels',
  'gta-16': 'themeGtaAnalogViolet',
  'gta-17': 'themeGtaNightContrast',
  'gta-18': 'themeGtaPastelSunset',
  'gta-19': 'themeGtaNeonCoast',
  'gta-20': 'themeGtaOceanAnalog',
  'gta-21': 'themeGtaSkyAndNeon',
  'gta-22': 'themeGtaPinkVioletUmber',
  'gta-23': 'themeGtaSandAndSea',
  'gta-24': 'themeGtaDeepOcean',
  'gta-25': 'themeGtaAmberEarth',
});

function getGtaPaletteName(paletteId = gtaPalette) {
  if (paletteId === 'classic') return t('gtaPaletteClassic');
  const match = /^gta-(\d{2})$/.exec(paletteId);
  if (!match) return t('gtaPaletteClassic');
  const translationKey = GTA6_PALETTE_TRANSLATION_KEYS[paletteId] || `gtaPalette${match[1]}`;
  const translatedName = t(translationKey);
  return translatedName === translationKey ? `GTA VI · ${match[1]}` : translatedName;
}

// EN: Renders the 25 selectable palette swatches as a compact, scrollable gallery.
// RU: Отображает 25 палитр в виде компактной прокручиваемой галереи.
// UK: Відображає 25 палітр у вигляді компактної прокручуваної галереї.
function updateGtaPaletteGallerySelection() {
  if (!gtaPaletteGallery) return;
  gtaPaletteGallery.querySelectorAll('[data-gta-palette]').forEach((button) => {
    const isSelected = button.dataset.gtaPalette === gtaPalette;
    button.setAttribute('aria-checked', String(isSelected));
    button.tabIndex = isSelected ? 0 : -1;
    button.classList.toggle('is-selected', isSelected);
  });
}

function renderGtaPaletteGallery() {
  if (!gtaPaletteGallery) return;
  const fragment = document.createDocumentFragment();
  GTA6_PALETTE_IDS.forEach((paletteId) => {
    const colors = GTA6_COLOR_PALETTES[paletteId] || DEFAULT_UI_GRADIENT;
    const name = getGtaPaletteName(paletteId);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'gta-palette-card';
    button.dataset.gtaPalette = paletteId;
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', String(paletteId === gtaPalette));
    button.setAttribute('aria-label', `${name}. ${t('gtaPaletteChoose')}`);
    button.title = name;
    button.tabIndex = paletteId === gtaPalette ? 0 : -1;

    const swatch = document.createElement('span');
    swatch.className = 'gta-palette-card-swatch';
    swatch.style.background = `linear-gradient(112deg, ${colors.join(', ')})`;
    swatch.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.className = 'gta-palette-card-label';
    label.textContent = paletteId === 'classic' ? t('gtaPaletteClassicShort') : paletteId.slice(-2);
    label.setAttribute('aria-hidden', 'true');

    const nameLabel = document.createElement('span');
    nameLabel.className = 'gta-palette-card-name';
    nameLabel.textContent = name;
    nameLabel.setAttribute('aria-hidden', 'true');

    button.append(swatch, label, nameLabel);
    fragment.append(button);
  });
  gtaPaletteGallery.replaceChildren(fragment);
  gtaPaletteGallery.setAttribute('aria-label', t('gtaPaletteLabel'));
  updateGtaPaletteGallerySelection();
}

// EN: Keeps the GTA VI palette gallery collapsed state and its accessibility attributes in sync.
// RU: Синхронизирует свёрнутое состояние галереи GTA VI и атрибуты доступности.
// UK: Синхронізує згорнутий стан галереї GTA VI та атрибути доступності.
function updateGtaPaletteGalleryDisclosure() {
  if (!gtaPaletteToggle || !gtaPaletteContent) return;
  const expanded = gtaPaletteGalleryExpanded === true;
  gtaPaletteToggle.setAttribute('aria-expanded', String(expanded));
  gtaPaletteToggle.classList.toggle('is-expanded', expanded);
  gtaPaletteContent.hidden = !expanded;
}

// EN: Persists the user's expand/collapse choice and restores the previous state if storage fails.
// RU: Сохраняет выбор раскрытия галереи и восстанавливает прежнее состояние при ошибке хранилища.
// UK: Зберігає вибір розкриття галереї та відновлює попередній стан у разі помилки сховища.
async function setGtaPaletteGalleryExpanded(expanded) {
  const previous = gtaPaletteGalleryExpanded;
  const next = Boolean(expanded);
  if (previous === next) return;
  gtaPaletteGalleryExpanded = next;
  updateGtaPaletteGalleryDisclosure();
  try {
    await writeLocalSettings({ gtaPaletteGalleryExpanded: next });
  } catch (error) {
    gtaPaletteGalleryExpanded = previous;
    updateGtaPaletteGalleryDisclosure();
    showStatus(t('settingsSaveError'), true);
  }
}

function applyGtaPalette(paletteId = gtaPalette) {
  const selected = GTA6_PALETTE_IDS.includes(paletteId) ? paletteId : 'classic';
  document.body.dataset.accentPalette = selected;
  const customProperties = ['--vcp-gta-deep', '--vcp-gta-bright', '--vcp-gta-gradient', '--vcp-gta-soft', '--vcp-gta-border'];
  customProperties.forEach((property) => document.body.style.removeProperty(property));
  const colors = GTA6_COLOR_PALETTES[selected];
  const mediaAccentProperties = [
    '--vcp-media-accent', '--vcp-media-accent-strong', '--vcp-media-accent-ink',
    '--vcp-media-accent-soft', '--vcp-media-accent-border', '--vcp-media-accent-glow'
  ];
  mediaAccentProperties.forEach((property) => document.body.style.removeProperty(property));
  if (Array.isArray(colors) && colors.length) {
    // Choose a palette stop with enough contrast for the current surface: brighter on dark,
    // deeper on light. This lets the player and EQ follow both theme mode and GTA palette.
    const isLightTheme = document.body.dataset.theme === 'light';
    const preferredLuminance = isLightTheme ? 0.30 : 0.62;
    const mediaAccent = [...colors].sort((left, right) =>
      Math.abs(getHexLuminance(left) - preferredLuminance) - Math.abs(getHexLuminance(right) - preferredLuminance)
    )[0];
    document.body.style.setProperty('--vcp-media-accent', mediaAccent);
    document.body.style.setProperty('--vcp-media-accent-strong', mediaAccent);
    document.body.style.setProperty('--vcp-media-accent-ink', isLightTheme ? '#ffffff' : '#142036');
    document.body.style.setProperty('--vcp-media-accent-soft', `color-mix(in srgb, ${mediaAccent} 16%, transparent)`);
    document.body.style.setProperty('--vcp-media-accent-border', `color-mix(in srgb, ${mediaAccent} 54%, transparent)`);
    document.body.style.setProperty('--vcp-media-accent-glow', `color-mix(in srgb, ${mediaAccent} 20%, transparent)`);
  }
  applyGtaVolumeThresholdColors(colors);
  applyGtaVolumeNumberColor(Number(slider?.value ?? 100), colors);
  ['--vcp-visualizer-start', '--vcp-visualizer-mid', '--vcp-visualizer-end'].forEach((property) => document.body.style.removeProperty(property));
  if (colors && colors.length) {
    document.body.style.setProperty('--vcp-visualizer-start', colors[0]);
    document.body.style.setProperty('--vcp-visualizer-mid', colors[Math.floor((colors.length - 1) / 2)]);
    document.body.style.setProperty('--vcp-visualizer-end', colors[colors.length - 1]);
  }
  if (colors) {
    const ordered = [...colors].sort((left, right) => getHexLuminance(left) - getHexLuminance(right));
    document.body.style.setProperty('--vcp-gta-deep', ordered[0]);
    document.body.style.setProperty('--vcp-gta-bright', ordered[ordered.length - 1]);
    document.body.style.setProperty('--vcp-gta-gradient', `linear-gradient(112deg, ${colors.join(', ')})`);
    document.body.style.setProperty('--vcp-gta-soft', `color-mix(in srgb, ${ordered[0]} 18%, transparent)`);
    document.body.style.setProperty('--vcp-gta-border', `color-mix(in srgb, ${ordered[ordered.length - 1]} 48%, transparent)`);
  }
  updateGtaPaletteGallerySelection();
  if (gtaPalettePreview) {
    const previewColors = colors || DEFAULT_UI_GRADIENT;
    gtaPalettePreview.style.background = `linear-gradient(90deg, ${previewColors.join(', ')})`;
    gtaPalettePreview.setAttribute('aria-label', `${t('gtaPalettePreview')}: ${getGtaPaletteName(selected)}`);
  }
  if (gtaPalettePreviewName) gtaPalettePreviewName.textContent = getGtaPaletteName(selected);
  // The live spectrum and waterfall follow the selected GTA VI accent palette when set to "gta".
  if (typeof updateGtaVisualizerPalette === 'function') updateGtaVisualizerPalette();
}

// EN: Accepts only the secure Spotify Web Player origin.
// RU: Разрешает только защищённый адрес Spotify Web Player.
// UK: Дозволяє лише захищену адресу Spotify Web Player.
function isSpotifyWebPlayerUrl(tabUrl) {
  try {
    const parsed = new URL(tabUrl);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password &&
      (!parsed.port || parsed.port === '443') && parsed.hostname.toLowerCase() === 'open.spotify.com';
  } catch {
    return false;
  }
}

// EN: Checks that a URL is a supported YouTube video page, not a channel/settings page.
// RU: Проверяет, что URL ведёт на поддерживаемое видео YouTube, а не на канал или настройки.
// UK: Перевіряє, що URL веде на підтримуване відео YouTube, а не на канал чи налаштування.
function isYouTubeVideoUrl(tabUrl) {
  return Boolean(globalThis.VCPSitePolicy && VCPSitePolicy.isYouTubeVideoUrl(tabUrl));
}

let translations = {};
let fallbackTranslations = {};
const translationCache = new Map();
function getDefaultUiLanguage() {
  let locale = 'en';
  try { locale = String(chrome.i18n?.getUILanguage?.() || navigator.language || 'en').toLowerCase(); } catch (_) {}
  if (locale.startsWith('ru')) return 'ru';
  if (locale.startsWith('uk')) return 'uk';
  return 'en';
}
let language = getDefaultUiLanguage();
let themeMode = 'system';
let themeDayStartTime = '07:00';
let themeNightStartTime = '19:00';
let gtaPalette = 'classic';
let gtaPaletteGalleryExpanded = false;
let rgbGlowEnabled = true;
let showScrollbar = true;
let visualizerStyle = 'bars';
let visualizerPaletteMode = 'gta';
let holidayVisualizerModeEnabled = false;

// The saved preference is preserved even when seasonal features are disabled in source code.
function isHolidayVisualizerModeActive() {
  return SEASONAL_FEATURES_BUILD_ENABLED && holidayVisualizerModeEnabled;
}
let newYearCountdownIntervalId = null;
let visualizerGlowEnabled = true;
let visualizerPeakHoldEnabled = true;
let spectrogramGridEnabled = true;
let spectrogramSmoothingEnabled = true;
let spectrogramGlowEnabled = true;
let visualizerSensitivity = 100;
let savedVisualizerSensitivity = 100;
let visualizerBands = 48;
let spectrogramPaletteMode = 'gta';
let spectrogramDuration = 4;
let visualizerAnimationEnabled = true;
let showFrequencyVisualizer = true;
let showSpectrogram = true;
let showVisualizerEffectButtons = true;
let showSpectrogramEffectButtons = true;
let showBassBoostPanel = true;
let showVoiceBoostPanel = true;
let showBoostModeValueLabels = true; // Legacy combined preference retained for old backup compatibility.
let showBassBoostModeStatus = true;
let showVoiceBoostModeStatus = true;
let energySavingEnabled = true;
let energySavingMode = 'balanced';
let settingsPreferencesReady = false;
const VISUALIZER_BAND_OPTIONS = [24, 36, 48, 64, 96];
const VISUALIZER_STYLES = ['bars', 'line', 'wave', 'mirror', 'dots', 'area', 'radial', 'segments', 'peakline', 'ribbon', 'mountain', 'embers', 'dualwave', 'orbit', 'pulse', 'liquid', 'nebula', 'vortex', 'tunnel', 'lasers', 'constellation', 'hologram', 'glitch', 'garland'];
const SPECTROGRAM_PALETTES = ['gta', 'neon', 'ocean', 'fire', 'mono', 'aurora', 'plasma', 'ice', 'matrix', 'sunset', 'candy', 'toxic', 'copper', 'deep', 'rose', 'holo', 'infrared', 'synthwave', 'arctic', 'emerald', 'garland'];
const SPECTROGRAM_DURATIONS = [2, 4, 6, 8, 12];
const VISUALIZER_METER_KEYS = Object.freeze(['rms', 'peak', 'lufsM', 'lufsS', 'lufsI', 'lra', 'truePeak']);
const DEFAULT_VISUALIZER_METER_VISIBILITY = Object.freeze({ rms: true, peak: true, lufsM: true, lufsS: true, lufsI: true, lra: true, truePeak: true });
let visualizerMeterVisibility = { ...DEFAULT_VISUALIZER_METER_VISIBILITY };
function normalizeVisualizerMeterVisibility(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return Object.fromEntries(VISUALIZER_METER_KEYS.map((key) => [key, typeof source[key] === 'boolean' ? source[key] : true]));
}
function isValidVisualizerMeterVisibility(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    VISUALIZER_METER_KEYS.every((key) => typeof value[key] === 'boolean'));
}
const systemThemeQuery = window.matchMedia('(prefers-color-scheme: light)');

// EN: Returns sampling/rendering limits for the selected energy-saving mode.
// RU: Возвращает параметры частоты опроса и отрисовки для выбранного энергосберегающего режима.
// UK: Повертає параметри частоти опитування й відтворення для вибраного режиму енергозбереження.
const vcpHardwareCores = Number.isFinite(navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : 4;
const vcpDeviceMemoryGb = Number.isFinite(navigator.deviceMemory) ? navigator.deviceMemory : null;
const vcpLowEndDevice = vcpHardwareCores <= 4 || (vcpDeviceMemoryGb !== null && vcpDeviceMemoryGb <= 4);
function getEnergySavingProfile() {
  if (!energySavingEnabled) {
    if (vcpLowEndDevice) return { sampleIntervalMs: 100, frameIntervalMs: 50, canvasDpr: 1 };
    return { sampleIntervalMs: 66, frameIntervalMs: reducedMotionQuery.matches ? 66 : 33, canvasDpr: 1.5 };
  }
  if (energySavingMode === 'performance') {
    return vcpLowEndDevice
      ? { sampleIntervalMs: 66, frameIntervalMs: 33, canvasDpr: 1.1 }
      : { sampleIntervalMs: reducedMotionQuery.matches ? 66 : 33, frameIntervalMs: reducedMotionQuery.matches ? 66 : 16, canvasDpr: 1.5 };
  }
  if (energySavingMode === 'efficiency') {
    return { sampleIntervalMs: 200, frameIntervalMs: 100, canvasDpr: 1 };
  }
  return vcpLowEndDevice
    ? { sampleIntervalMs: 100, frameIntervalMs: 50, canvasDpr: 1 }
    : { sampleIntervalMs: 66, frameIntervalMs: reducedMotionQuery.matches ? 66 : 33, canvasDpr: 1.25 };
}

// Neon + canvas shadow blur is the most expensive visualizer combination.
// Keep it smooth, but cap its redraw rate at 30 FPS when glow is enabled so
// rendering cannot monopolize the extension UI thread on lower-end devices.
function getVisualizerFrameIntervalMs() {
  const requestedInterval = getEnergySavingProfile().frameIntervalMs;
  if (visualizerPaletteMode === 'neon' && visualizerGlowEnabled && !reducedMotionQuery.matches) {
    return Math.max(33, requestedInterval);
  }
  return requestedInterval;
}

// EN: Loads a language dictionary and rejects malformed translation data.
// RU: Загружает словарь языка и отклоняет некорректные данные переводов.
// UK: Завантажує словник мови та відхиляє некоректні дані перекладів.
async function readLanguageFile(code) {
  if (!['ru', 'en', 'uk'].includes(code)) throw new Error(`Unsupported language: ${code}`);
  if (!translationCache.has(code)) {
    const response = await fetch(chrome.runtime.getURL(`lang/${code}.json`));
    if (!response.ok) throw new Error(`Could not load lang/${code}.json (${response.status})`);
    const dictionary = await response.json();
    if (!dictionary || typeof dictionary !== 'object' || Array.isArray(dictionary)) {
      throw new Error(`Invalid language file: ${code}`);
    }
    translationCache.set(code, dictionary);
  }
  return translationCache.get(code);
}

// EN: Loads the requested locale with a safe fallback to the default language.
// RU: Загружает выбранный язык с безопасным возвратом к языку по умолчанию.
// UK: Завантажує вибрану мову з безпечним поверненням до мови за замовчуванням.
async function loadTranslations(code) {
  fallbackTranslations = await readLanguageFile('en');
  translations = code === 'en' ? fallbackTranslations : await readLanguageFile(code);
}

// EN: Resolves a translation key and safely interpolates its named placeholders.
// RU: Находит перевод по ключу и безопасно подставляет именованные значения.
// UK: Знаходить переклад за ключем і безпечно підставляє іменовані значення.
function t(key, values = {}) {
  let text = translations[key] ?? fallbackTranslations[key] ?? key;
  for (const [name, value] of Object.entries(values)) {
    text = text.replaceAll(`{{${name}}}`, String(value));
  }
  return text;
}

// EN: Maps known technical errors to concise messages in the current language.
// RU: Преобразует известные технические ошибки в краткие сообщения на выбранном языке.
// UK: Перетворює відомі технічні помилки на короткі повідомлення вибраною мовою.
function localizeErrorDetail(detail, errorCode = '') {
  if (typeof errorCode === 'string' && errorCode && translations[errorCode]) return t(errorCode);
  const knownErrors = {
    'Не удалось определить активную вкладку.': 'activeTabError',
    'Браузер не освободил предыдущий аудиопоток. Повторите запуск захвата.': 'captureReleaseError',
    'Браузер создал медиапоток без аудиодорожки.': 'captureNoAudioTrack',
    'Эта вкладка уже захватывается другим процессом. Остановите другой захват и повторите попытку.': 'tabBusyError',
    'Offscreen-документ не подтвердил запуск захвата.': 'offscreenStartError',
    'Запуск разрешён только для текущей активной вкладки поддерживаемого плеера.': 'activeTabOnlyError',
    'Захват доступен на поддерживаемых сайтах.': 'siteNotSupported',
    'This service supports tab audio processing and Play/Pause here. Use the native player for Previous, Next, Shuffle, and Repeat.': 'mediaTransportNotSupported',
    'The active tab changed or is no longer supported before audio capture started.': 'captureTabChanged',
    'Audio processor is unavailable.': 'captureStartError',
    'The player did not return a result.': 'mediaControlError',
    'Media controls are available only while Volume Controller Pro is capturing this tab. Enable capture for this tab first.': 'mediaErrorCaptureRequired'
  };
  const key = knownErrors[String(detail || '').trim()];
  return key ? t(key) : detail;
}

// EN: Applies dictionary strings to marked HTML text, titles, and accessibility labels.
// RU: Применяет переводы к помеченному HTML-тексту, подсказкам и доступным подписям.
// UK: Застосовує переклади до позначеного HTML-тексту, підказок і доступних підписів.
function applyTranslations() {
  document.documentElement.lang = language;
  document.querySelectorAll('[data-i18n]').forEach((element) => {
    const key = element.dataset.i18n;
    element.textContent = key === 'spectrogramSubtitle' ? t(key, { seconds: spectrogramDuration }) : t(key);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((element) => {
    element.title = t(element.dataset.i18nTitle);
  });
  document.querySelectorAll('[data-i18n-aria-label]').forEach((element) => {
    element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
  });
  languageSelect.value = language;
  languageSelect.setAttribute('aria-label', t('languageLabel'));
  themeSelect.value = themeMode;
  themeSelect.setAttribute('aria-label', t('settingsTheme'));
  updateThemeScheduleUI();
  renderGtaPaletteGallery();
  updateGtaPaletteGalleryDisclosure();
  applyGtaPalette(gtaPalette);
  rgbGlowToggle.setAttribute('aria-label', t('rgbGlow'));
  updateScrollbarVisibilityUI();
  if (visualizerStyleSelect) visualizerStyleSelect.setAttribute('aria-label', t('visualizerStyleLabel'));
  if (visualizerPaletteSelect) visualizerPaletteSelect.setAttribute('aria-label', t('visualizerPaletteLabel'));
  if (visualizerGlowToggle) visualizerGlowToggle.setAttribute('aria-label', t('visualizerGlowLabel'));
  if (visualizerPeakHoldToggle) visualizerPeakHoldToggle.setAttribute('aria-label', t('visualizerPeakHoldLabel'));
  if (spectrogramGridToggle) spectrogramGridToggle.setAttribute('aria-label', t('spectrogramGridLabel'));
  if (spectrogramSmoothingToggle) spectrogramSmoothingToggle.setAttribute('aria-label', t('spectrogramSmoothingLabel'));
  if (spectrogramGlowToggle) spectrogramGlowToggle.setAttribute('aria-label', t('spectrogramGlowLabel'));
  if (visualizerSensitivitySlider) visualizerSensitivitySlider.setAttribute('aria-label', t('visualizerSensitivityLabel'));
  if (visualizerBandsSelect) visualizerBandsSelect.setAttribute('aria-label', t('visualizerBandsLabel'));
  if (deviceTuningModeSelect) deviceTuningModeSelect.setAttribute('aria-label', t('deviceTuningModeLabel'));
  if (deviceTuningHeadphonesBtn) deviceTuningHeadphonesBtn.setAttribute('aria-label', t('deviceTuningHeadphonesQuickButton'));
  if (deviceTuningSpeakersBtn) deviceTuningSpeakersBtn.setAttribute('aria-label', t('deviceTuningSpeakersQuickButton'));
  if (deviceTuningStrengthSlider) deviceTuningStrengthSlider.setAttribute('aria-label', t('deviceTuningStrengthLabel'));
  if (deviceTuningDetectButton) deviceTuningDetectButton.textContent = t('deviceTuningDetectButton');
  if (spectrogramPaletteSelect) spectrogramPaletteSelect.setAttribute('aria-label', t('spectrogramPaletteLabel'));
  if (spectrogramDurationSelect) spectrogramDurationSelect.setAttribute('aria-label', t('spectrogramDurationLabel'));
  if (visualizerAnimationToggle) visualizerAnimationToggle.setAttribute('aria-label', t('visualizerAnimationLabel'));
  if (showFrequencyVisualizerToggle) showFrequencyVisualizerToggle.setAttribute('aria-label', t('showVisualizerLabel'));
  if (showSpectrogramToggle) showSpectrogramToggle.setAttribute('aria-label', t('showSpectrogramLabel'));
  if (showBassBoostPanelToggle) showBassBoostPanelToggle.setAttribute('aria-label', t('showBassBoostPanelLabel'));
  if (showVoiceBoostPanelToggle) showVoiceBoostPanelToggle.setAttribute('aria-label', t('showVoiceBoostPanelLabel'));
  if (peakLimiterToggle) peakLimiterToggle.setAttribute('aria-label', t('peakLimiterLabel'));
  if (quickPeakLimiterToggle) quickPeakLimiterToggle.setAttribute('aria-label', t('peakLimiterLabel'));
  if (showClippingWarningToggle) showClippingWarningToggle.setAttribute('aria-label', t('showClippingWarningLabel'));
  if (showLimiterOffWarningToggle) showLimiterOffWarningToggle.setAttribute('aria-label', t('showLimiterOffWarningLabel'));
  if (hideInactiveEffectsToggle) hideInactiveEffectsToggle.setAttribute('aria-label', t('hideInactiveEffectsLabel'));
  if (showAllMessagesToggle) showAllMessagesToggle.setAttribute('aria-label', t('showAllMessagesLabel'));
  if (nightModeToggle) nightModeToggle.setAttribute('aria-label', t('nightModeLabel'));
  if (quickNightModeToggle) quickNightModeToggle.setAttribute('aria-label', t('nightModeLabel')); 
  if (energySavingToggle) energySavingToggle.setAttribute('aria-label', t('energySavingToggleLabel'));
  if (energySavingModeSelect) energySavingModeSelect.setAttribute('aria-label', t('energySavingModeLabel'));
  updateEnergySavingUI();
  updateSmartSceneStatusUI();
  updateNightModeUI();
  updateVisualizerSettingsUI();
  updateDeviceTuningUI();
  updateAudioPanelVisibilityUI();
  updateClippingWarningSettingUI();
  updateProtectionUI();
  settingsBtn.setAttribute('aria-label', t('settingsButton'));
  settingsCloseBtn.setAttribute('aria-label', t('settingsClose'));
  updateMuteButton();
  updateCaptureStatusIndicator();
  updateMainDashboardExpandedUI();
  if (typeof renderSoundPresetCards === 'function') renderSoundPresetCards();
  // Re-apply the disclosure's localized expand/collapse accessibility label after language changes.
  setVisualizerSettingsExpanded(Boolean(visualizerSettingsContent && !visualizerSettingsContent.hidden));
  const previousActionButton = document.getElementById('mediaPreviousBtn');
  if (previousActionButton) {
    const regularYouTube = currentTabPlatform === 'youtube' && !/^https:\/\/music\.youtube\.com(?:[/:?#]|$)/i.test(String(currentTabUrl || ''));
    const previousActionKey = regularYouTube ? 'mediaPreviousWatchedVideo' : 'mediaPrevious';
    previousActionButton.setAttribute('aria-label', t(previousActionKey));
    previousActionButton.title = t(previousActionKey);
  }
  updateMediaTransportAvailability();
}

// EN: Applies the selected color theme and synchronizes RGB-related controls.
// RU: Применяет выбранную тему и синхронизирует переключатели RGB-подсветки.
// UK: Застосовує вибрану тему та синхронізує перемикачі RGB-підсвічування.
function isValidThemeTime(value) {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function getScheduledTheme(now = new Date()) {
  const toMinutes = (value) => {
    const [hours, minutes] = value.split(':').map(Number);
    return hours * 60 + minutes;
  };
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const dayStart = toMinutes(themeDayStartTime);
  const nightStart = toMinutes(themeNightStartTime);
  // A day interval may cross midnight when users choose a night-start time earlier than the day-start time.
  const isDaytime = dayStart < nightStart
    ? currentMinutes >= dayStart && currentMinutes < nightStart
    : currentMinutes >= dayStart || currentMinutes < nightStart;
  return isDaytime ? 'light' : 'dark';
}

function getEffectiveTheme(mode = themeMode, now = new Date()) {
  if (mode === 'schedule') return getScheduledTheme(now);
  if (mode === 'system') return systemThemeQuery.matches ? 'light' : 'dark';
  return mode === 'light' ? 'light' : 'dark';
}

function updateThemeScheduleUI() {
  if (themeScheduleSettings) themeScheduleSettings.hidden = themeMode !== 'schedule';
  if (themeDayStartTimeInput) themeDayStartTimeInput.value = themeDayStartTime;
  if (themeNightStartTimeInput) themeNightStartTimeInput.value = themeNightStartTime;
  if (themeScheduleStatus) {
    const currentThemeKey = getScheduledTheme() === 'light' ? 'themeLight' : 'themeDark';
    themeScheduleStatus.textContent = t('themeScheduleStatus', { theme: t(currentThemeKey) });
  }
}

function applyTheme(mode = themeMode) {
  const effectiveTheme = getEffectiveTheme(mode);
  document.documentElement.dataset.vcpInitialTheme = effectiveTheme;
  document.body.dataset.theme = effectiveTheme;
  document.body.classList.toggle('rgb-glow', rgbGlowEnabled);
  applyGtaPalette(gtaPalette);
  // Rebuild the waterfall colors whenever the UI theme changes. The graph itself
  // keeps a dedicated high-contrast dark surface in both light and dark UI themes.
  if (typeof rebuildSpectrogramColorLut === 'function') rebuildSpectrogramColorLut();
  if (typeof renderSpectrogram === 'function') renderSpectrogram({ chunked: true });
  if (themeSelect) themeSelect.value = mode;
  updateThemeScheduleUI();
  if (rgbGlowToggle) rgbGlowToggle.checked = rgbGlowEnabled;
  if (quickRgbGlowToggle) quickRgbGlowToggle.checked = rgbGlowEnabled;
}

// EN: Opens or closes the settings panel and updates its accessibility state.
// RU: Открывает или закрывает панель настроек и обновляет её состояние доступности.
// UK: Відкриває або закриває панель налаштувань та оновлює її стан доступності.
let mainScreenScrollTopBeforeSettings = 0;

function setSettingsPanelOpen(isOpen) {
  const wasOpen = settingsPanel.hidden === false;
  if (isOpen && !wasOpen) {
    mainScreenScrollTopBeforeSettings = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
    document.body.classList.add('settings-only-mode');
  }
  settingsPanel.hidden = !isOpen;
  settingsBtn.setAttribute('aria-expanded', String(isOpen));
  settingsBtn.classList.toggle('active', isOpen);
  if (isOpen) {
    // Settings should not compete with the playing tab for main-thread/GPU time.
    // Stop local canvas work synchronously before changing the view.
    stopSpectrumRendering();
    pauseSpectrogramRendering();
    // Keep the settings page at its own top; dashboard content is hidden via settings-only-mode.
    setVisualizerSettingsExpanded(false);
    window.requestAnimationFrame(() => window.scrollTo({ top: 0, left: 0, behavior: 'auto' }));
  } else if (wasOpen) {
    document.body.classList.remove('settings-only-mode');
    window.requestAnimationFrame(() => window.scrollTo({ top: mainScreenScrollTopBeforeSettings, left: 0, behavior: 'auto' }));
  }
  // This only starts/stops analyser sampling; it never stops or rebuilds the audio graph.
  // The background handles a stop request outside the capture/audio command queue.
  void syncSpectrumSampling();
  if (!isOpen && wasOpen) {
    updateProtectionUI();
    if (pendingLiveAutoGenreStatus) {
      const pending = pendingLiveAutoGenreStatus;
      pendingLiveAutoGenreStatus = null;
      acceptAutoGenreStatus(pending);
    }
  }
  if (!isOpen && !spectrumState.captureActive && showFrequencyVisualizer) {
    requestAnimationFrame(() => drawSpectrum(0, true));
  }
  if (!isOpen && showSpectrogram) renderSpectrogram({ chunked: true });
  if (!isOpen && showMediaControls && mediaControlsExpanded && currentTabHasCapture()) {
    void refreshMediaPlaybackState();
  }
}

// EN: Keeps advanced visualizer options collapsed until the user explicitly opens them.
// RU: Скрывает подробные настройки визуализатора до явного открытия пользователем.
// UK: Приховує докладні налаштування візуалізатора, доки користувач явно їх не відкриє.
function setVisualizerSettingsExpanded(expanded) {
  const isExpanded = expanded === true;
  if (visualizerSettingsContent) visualizerSettingsContent.hidden = !isExpanded;
  if (visualizerSettingsDisclosure) {
    visualizerSettingsDisclosure.setAttribute('aria-expanded', String(isExpanded));
    visualizerSettingsDisclosure.classList.toggle('is-expanded', isExpanded);
    const label = t(isExpanded ? 'visualizerSettingsCollapseLabel' : 'visualizerSettingsExpandLabel');
    visualizerSettingsDisclosure.setAttribute('aria-label', label);
    visualizerSettingsDisclosure.title = label;
  }
}

visualizerSettingsDisclosure?.addEventListener('click', () => {
  const expanded = visualizerSettingsDisclosure.getAttribute('aria-expanded') === 'true';
  setVisualizerSettingsExpanded(!expanded);
});

// EN: Settings categories behave as an accordion: click once to expand, click the same item again to collapse.
// RU: Категории настроек работают как аккордеон: первое нажатие раскрывает раздел, повторное - сворачивает.
// UK: Категорії налаштувань працюють як акордеон: перше натискання відкриває розділ, повторне - згортає.
uiModeButtons.forEach((button) => {
  button.addEventListener('click', () => {
    if (!button.disabled) void setUiMode(button.dataset.uiModeSelect);
  });
});

let expandedSettingsCategory = null;

function setSettingsCategory(category) {
  const activeTab = Array.from(settingsCategoryTabs).find((tab) => tab.dataset.settingsCategory === category);
  if (!activeTab || (settingsFavoritesOnly && activeTab.hidden)) return false;

  const shouldExpand = expandedSettingsCategory !== category;
  expandedSettingsCategory = shouldExpand ? category : null;

  settingsCategoryTabs.forEach((tab) => {
    const isExpanded = shouldExpand && tab === activeTab;
    tab.classList.toggle('is-active', isExpanded);
    tab.setAttribute('aria-expanded', String(isExpanded));
  });

  settingsCategoryPanels.forEach((panel) => {
    const isExpanded = shouldExpand && panel.dataset.settingsCategoryPanel === category;
    panel.hidden = !isExpanded;
    panel.classList.toggle('is-active', isExpanded);
  });

  settingsPanel.dataset.activeCategory = expandedSettingsCategory || '';
  return shouldExpand;
}

// EN: Applies progressive disclosure only; all audio values and processing remain unchanged.
// RU: Переключает только видимость разделов; аудиопараметры и обработка не изменяются.
// UK: Перемикає лише видимість розділів; аудіопараметри та обробка не змінюються.
function applyUiMode(nextMode) {
  const appRoot = document.querySelector('.app');
  uiMode = VCPUiModes.applyToPopup(appRoot, uiModeButtons, nextMode, () => {
    // Keep the graphic EQ profile and five-band controls collapsed by default in every UI level.
    // The user opens this panel explicitly; full Showcase mode has its own temporary visual override.
    updateGraphicEqUI();
  });
}

async function setUiMode(nextMode) {
  const next = VCPUiModes.normalizeMode(nextMode);
  if (next === uiMode) return;
  const previousMode = uiMode;
  const previousGraphicEqExpanded = graphicEqExpanded;
  applyUiMode(next);
  try {
    await writeLocalSettings({ uiMode: next });
    await syncSpectrumSampling();
  } catch (error) {
    applyUiMode(previousMode);
    graphicEqExpanded = previousGraphicEqExpanded;
    updateGraphicEqUI();
    showStatus(t('settingsSaveError'), true);
  }
}


function getSettingsRowControlIds(row) {
  if (!row) return [];
  const controls = Array.from(row.querySelectorAll('input[id], select[id], textarea[id]'));
  const ids = controls.map((control) => control.id).filter((id) => /^[A-Za-z][A-Za-z0-9_-]{0,100}$/.test(id));
  if (!ids.length && row.matches('label[for]') && /^[A-Za-z][A-Za-z0-9_-]{0,100}$/.test(row.htmlFor)) ids.push(row.htmlFor);
  return Array.from(new Set(ids));
}

function installSettingsFavoriteControls() {
  const rows = Array.from(document.querySelectorAll('.settings-category-panels .settings-row'));
  rows.forEach((row) => {
    if (row.querySelector(':scope > .settings-favorite-toggle')) return;
    const ids = getSettingsRowControlIds(row);
    if (!ids.length) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'settings-favorite-toggle';
    button.dataset.settingFavoriteIds = JSON.stringify(ids);
    button.textContent = '☆';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', t('settingsFavoriteAdd'));
    button.title = t('settingsFavoriteAdd');
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const rowIds = getSettingsRowControlIds(row);
      const allSelected = rowIds.length > 0 && rowIds.every((id) => favoriteSettingIds.includes(id));
      const next = new Set(favoriteSettingIds);
      rowIds.forEach((id) => allSelected ? next.delete(id) : next.add(id));
      const previousFavorites = favoriteSettingIds;
      favoriteSettingIds = typeof VCPRuntimeResilience !== 'undefined'
        ? VCPRuntimeResilience.normalizeFavoriteSettingIds(Array.from(next)) : Array.from(next).slice(0, 200);
      renderSettingsFavorites();
      void writeLocalSettings({ favoriteSettingIds }).catch((error) => {
        favoriteSettingIds = previousFavorites;
        renderSettingsFavorites();
        showStatus(t('settingsSaveError'), true);
        console.debug('Could not save favorite settings:', error?.message || error);
      });
    });
    row.append(button);
  });
  renderSettingsFavorites();
}

function renderSettingsFavorites() {
  const favorites = new Set(favoriteSettingIds);
  const buttons = document.querySelectorAll('.settings-category-panels .settings-favorite-toggle');
  buttons.forEach((button) => {
    let ids = [];
    try { ids = JSON.parse(button.dataset.settingFavoriteIds || '[]'); } catch (_) {}
    const selected = ids.length > 0 && ids.every((id) => favorites.has(id));
    button.textContent = selected ? '★' : '☆';
    button.classList.toggle('is-favorite', selected);
    button.setAttribute('aria-pressed', String(selected));
    const label = t(selected ? 'settingsFavoriteRemove' : 'settingsFavoriteAdd');
    button.setAttribute('aria-label', label);
    button.title = label;
  });
  if (settingsFavoritesCount) settingsFavoritesCount.textContent = String(favoriteSettingIds.length);
  if (settingsFavoritesOnlyToggle) {
    settingsFavoritesOnlyToggle.setAttribute('aria-pressed', String(settingsFavoritesOnly));
    settingsFavoritesOnlyToggle.classList.toggle('is-active', settingsFavoritesOnly);
  }
  applySettingsFavoritesFilter();
  if (settingsFavoritesOnly) {
    const activeTab = Array.from(settingsCategoryTabs).find((tab) => tab.dataset.settingsCategory === expandedSettingsCategory);
    if (!activeTab || activeTab.hidden) {
      const nextTab = Array.from(settingsCategoryTabs).find((tab) => !tab.hidden);
      if (nextTab) {
        expandedSettingsCategory = null;
        setSettingsCategory(nextTab.dataset.settingsCategory);
      } else {
        expandedSettingsCategory = null;
        settingsCategoryTabs.forEach((tab) => { tab.classList.remove('is-active'); tab.setAttribute('aria-expanded', 'false'); });
        settingsCategoryPanels.forEach((panel) => { panel.hidden = true; panel.classList.remove('is-active'); });
        if (settingsPanel) settingsPanel.dataset.activeCategory = '';
      }
    }
    if (settingsSearchEmpty && favoriteSettingIds.length === 0) {
      settingsSearchEmpty.textContent = t('settingsNoFavorites');
      settingsSearchEmpty.hidden = false;
    }
  } else if (settingsSearchEmpty && settingsSearchInput && !settingsSearchInput.value) {
    settingsSearchEmpty.hidden = true;
  }
}

function settingsCategoryHasFavorite(panel) {
  if (!panel) return false;
  return Array.from(panel.querySelectorAll('.settings-row')).some((row) => {
    const ids = getSettingsRowControlIds(row);
    return ids.length > 0 && ids.every((id) => favoriteSettingIds.includes(id));
  });
}

function applySettingsFavoritesFilter() {
  const rows = document.querySelectorAll('.settings-category-panels .settings-row');
  rows.forEach((row) => {
    const ids = getSettingsRowControlIds(row);
    const selected = ids.length > 0 && ids.every((id) => favoriteSettingIds.includes(id));
    row.classList.toggle('is-favorite-setting', selected);
    row.hidden = settingsFavoritesOnly && !selected;
  });
  settingsCategoryPanels.forEach((panel) => {
    const categoryHasFavorite = settingsCategoryHasFavorite(panel);
    const tab = Array.from(settingsCategoryTabs).find((item) => item.dataset.settingsCategory === panel.dataset.settingsCategoryPanel);
    if (tab && settingsFavoritesOnly && !categoryHasFavorite) tab.hidden = true;
  });
}

async function toggleSettingsFavoritesOnly() {
  settingsFavoritesOnly = !settingsFavoritesOnly;
  renderSettingsFavorites();
  // When a filtered view is active, automatically open the first category that still contains a favorite.
  if (!settingsFavoritesOnly) {
    applySettingsCategorySearch(settingsSearchInput ? settingsSearchInput.value : '');
  }
  try { await writeLocalSettings({ settingsFavoritesOnly }); }
  catch (error) { settingsFavoritesOnly = !settingsFavoritesOnly; renderSettingsFavorites(); showStatus(t('settingsSaveError'), true); }
}

function normalizeSettingsSearchText(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/[\s\u00a0]+/g, ' ').trim();
}

function applySettingsCategorySearch(rawQuery) {
  const query = normalizeSettingsSearchText(rawQuery);
  if (settingsSearchEmpty) settingsSearchEmpty.hidden = true;
  if (settingsSearchClear) settingsSearchClear.hidden = !query;
  if (!query) {
    settingsCategoryTabs.forEach((tab) => {
      tab.hidden = false;
      const active = tab.dataset.settingsCategory === expandedSettingsCategory;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-expanded', String(active));
    });
    settingsCategoryPanels.forEach((panel) => {
      const active = panel.dataset.settingsCategoryPanel === expandedSettingsCategory;
      panel.hidden = !active;
      panel.classList.toggle('is-active', active);
    });
    if (settingsPanel) settingsPanel.dataset.activeCategory = expandedSettingsCategory || '';
    if (settingsSearchResultCount) settingsSearchResultCount.textContent = '';
    applySettingsFavoritesFilter();
    return;
  }
  const matches = [];
  settingsCategoryTabs.forEach((tab) => {
    const category = tab.dataset.settingsCategory;
    const panel = Array.from(settingsCategoryPanels).find((item) => item.dataset.settingsCategoryPanel === category);
    const content = normalizeSettingsSearchText(`${tab.textContent || ''} ${panel?.textContent || ''}`);
    const visible = content.includes(query) && (!settingsFavoritesOnly || settingsCategoryHasFavorite(panel));
    tab.hidden = !visible;
    if (visible) matches.push(category);
  });
  if (settingsSearchResultCount) settingsSearchResultCount.textContent = t('settingsSearchResultCount', { count: matches.length });
  if (matches.length) {
    const first = matches.includes(expandedSettingsCategory) ? expandedSettingsCategory : matches[0];
    expandedSettingsCategory = null;
    setSettingsCategory(first);
  } else {
    expandedSettingsCategory = null;
    settingsCategoryTabs.forEach((tab) => { tab.classList.remove('is-active'); tab.setAttribute('aria-expanded', 'false'); });
    settingsCategoryPanels.forEach((panel) => { panel.hidden = true; panel.classList.remove('is-active'); });
    if (settingsSearchEmpty) settingsSearchEmpty.hidden = false;
    if (settingsPanel) settingsPanel.dataset.activeCategory = '';
  }
  applySettingsFavoritesFilter();
}

if (settingsFavoritesOnlyToggle) settingsFavoritesOnlyToggle.addEventListener('click', () => { void toggleSettingsFavoritesOnly(); });
if (settingsSearchInput) settingsSearchInput.addEventListener('input', (event) => applySettingsCategorySearch(event.target.value));
if (settingsSearchClear) settingsSearchClear.addEventListener('click', () => {
  if (!settingsSearchInput) return;
  settingsSearchInput.value = '';
  applySettingsCategorySearch('');
  settingsSearchInput.focus();
});

function getSettingsCategoryTitle(category) {
  const tab = Array.from(settingsCategoryTabs).find((item) => item.dataset.settingsCategory === category);
  return tab ? (tab.querySelector('.settings-category-label')?.textContent || tab.textContent || category).trim() : category;
}

function renderRecentSettingsChanges() {
  if (!settingsRecentList || !settingsRecentCount || !settingsRecentEmpty) return;
  settingsRecentList.replaceChildren();
  settingsRecentCount.textContent = String(recentSettingsChanges.length);
  settingsRecentEmpty.hidden = recentSettingsChanges.length > 0;
  recentSettingsChanges.forEach((item) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'settings-recent-item';
    button.dataset.settingId = item.id;
    button.dataset.settingCategory = item.category;
    const name = document.createElement('span');
    name.className = 'settings-recent-item-name';
    name.textContent = item.label;
    const category = document.createElement('small');
    category.textContent = getSettingsCategoryTitle(item.category);
    button.append(name, category);
    settingsRecentList.append(button);
  });
}

function recordRecentSettingsChange(event) {
  const control = event.target;
  if (!settingsPanel || !settingsPanel.contains(control) || !control || !control.matches ||
      !control.matches('input, select, textarea') || !control.id || control.id === 'settingsSearchInput' ||
      !settingsPreferencesReady) return;
  const panel = control.closest('[data-settings-category-panel]');
  if (!panel) return;
  const row = control.closest('.settings-row, .settings-option, .settings-subsection, .visualizer-settings-section, .audio-effects-settings-section') || control.parentElement;
  const labelElement = row && row.querySelector('.settings-label, .settings-option-copy strong, .settings-option-copy .settings-label');
  const associatedLabel = settingsPanel.querySelector(`label[for="${CSS.escape(control.id)}"]`);
  const label = String(labelElement?.textContent || associatedLabel?.textContent || control.getAttribute('aria-label') || control.id)
    .replace(/\s+/g, ' ').trim().slice(0, 100);
  const entry = { id: control.id, category: panel.dataset.settingsCategoryPanel, label, changedAt: Date.now() };
  recentSettingsChanges = [entry, ...recentSettingsChanges.filter((item) => item.id !== entry.id)].slice(0, 8);
  renderRecentSettingsChanges();
  window.clearTimeout(recentSettingsWriteTimer);
  recentSettingsWriteTimer = window.setTimeout(() => {
    chrome.storage.local.set({ recentSettingsChanges }).catch((error) => {
      console.debug('Could not save recent settings history:', error?.message || error);
    });
  }, 250);
}

settingsPanel?.addEventListener('change', recordRecentSettingsChange, true);
settingsPanel?.addEventListener('input', (event) => {
  if (event.target && event.target.type === 'range') return; // Range controls are recorded on change/release.
  recordRecentSettingsChange(event);
}, true);

settingsRecentToggle?.addEventListener('click', () => {
  const expanded = settingsRecentPanel.hidden;
  settingsRecentPanel.hidden = !expanded;
  settingsRecentToggle.setAttribute('aria-expanded', String(expanded));
});
settingsRecentClear?.addEventListener('click', () => {
  recentSettingsChanges = [];
  renderRecentSettingsChanges();
  chrome.storage.local.remove('recentSettingsChanges').catch(() => {});
});
settingsRecentList?.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-setting-id]');
  if (!button) return;
  const { settingId, settingCategory } = button.dataset;
  const target = document.getElementById(settingId);
  if (!target) return;
  if (settingsSearchInput) {
    settingsSearchInput.value = '';
    applySettingsCategorySearch('');
  }
  expandedSettingsCategory = null;
  setSettingsCategory(settingCategory);
  window.requestAnimationFrame(() => {
    target.scrollIntoView({ behavior: reducedMotionQuery.matches ? 'auto' : 'smooth', block: 'center' });
    target.focus({ preventScroll: true });
  });
});

// Ctrl/Cmd+K focuses settings search; Escape clears the query without changing audio settings.
document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (settingsPanel.hidden) setSettingsPanelOpen(true);
    window.setTimeout(() => settingsSearchInput?.focus(), 0);
  } else if (event.key === 'Escape' && document.activeElement === settingsSearchInput) {
    if (settingsSearchInput.value) {
      settingsSearchInput.value = '';
      applySettingsCategorySearch('');
    } else {
      settingsSearchInput.blur();
    }
  }
});
function normalizeVolumeHistory(value) {
  if (!Array.isArray(value)) return [];
  const now = Date.now();
  return value.slice(0, 12).filter((item) => item &&
    Number.isFinite(item.from) && item.from >= 0 && item.from <= 600 &&
    Number.isFinite(item.to) && item.to >= 0 && item.to <= 600 &&
    Number.isFinite(item.at) && item.at <= now + 60_000 && item.at >= now - 365 * 24 * 60 * 60 * 1000)
    .map((item) => ({ from: Math.round(item.from), to: Math.round(item.to), at: Math.round(item.at) }))
    .slice(0, 12);
}

function renderVolumeHistory() {
  if (!volumeHistoryList) return;
  volumeHistoryList.replaceChildren();
  volumeChangeHistory.forEach((entry) => {
    const item = document.createElement('li');
    item.className = 'volume-history-item';
    const change = document.createElement('strong');
    change.textContent = t('volumeHistoryEntry', { from: entry.from, to: entry.to });
    const time = document.createElement('time');
    time.dateTime = new Date(entry.at).toISOString();
    time.textContent = new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    item.append(change, time);
    volumeHistoryList.append(item);
  });
  if (volumeHistoryEmpty) volumeHistoryEmpty.hidden = volumeChangeHistory.length > 0;
  if (clearVolumeHistoryBtn) clearVolumeHistoryBtn.disabled = volumeChangeHistory.length === 0;
}

let volumeHistoryWriteTimer = 0;
function recordVolumeHistory(value) {
  if (!volumeHistoryReady || !Number.isFinite(value)) return;
  const nextValue = Math.round(Math.max(0, Math.min(600, value)));
  if (lastRecordedVolumePercent === null) {
    lastRecordedVolumePercent = nextValue;
    return;
  }
  const previousValue = lastRecordedVolumePercent;
  lastRecordedVolumePercent = nextValue;
  if (Math.abs(nextValue - previousValue) < 2) return;

  const now = Date.now();
  const latest = volumeChangeHistory[0];
  if (latest && now - latest.at <= 1200) {
    latest.to = nextValue;
    latest.at = now;
    if (latest.from === latest.to) volumeChangeHistory.shift();
  } else {
    volumeChangeHistory.unshift({ from: previousValue, to: nextValue, at: now });
  }
  volumeChangeHistory = volumeChangeHistory.slice(0, 12);
  renderVolumeHistory();
  if (volumeHistoryWriteTimer) window.clearTimeout(volumeHistoryWriteTimer);
  volumeHistoryWriteTimer = window.setTimeout(() => {
    volumeHistoryWriteTimer = 0;
    chrome.storage.local.set({ volumeChangeHistory }).catch((error) => {
      console.debug('Could not persist volume history:', error?.message || error);
    });
  }, 350);
}

async function clearVolumeHistory() {
  if (volumeHistoryWriteTimer) window.clearTimeout(volumeHistoryWriteTimer);
  volumeHistoryWriteTimer = 0;
  volumeChangeHistory = [];
  lastRecordedVolumePercent = Math.round(Number(slider?.value) || 100);
  renderVolumeHistory();
  try {
    await chrome.storage.local.set({ volumeChangeHistory: [] });
  } catch (error) {
    showStatus(t('volumeHistoryClearFailed'), true);
    console.warn('Could not clear volume history:', error?.message || error);
    return;
  }
  showStatus(t('volumeHistoryCleared'));
}

function flushVolumeHistory() {
  if (volumeHistoryWriteTimer) window.clearTimeout(volumeHistoryWriteTimer);
  volumeHistoryWriteTimer = 0;
  if (!volumeHistoryReady) return;
  chrome.storage.local.set({ volumeChangeHistory }).catch((error) => {
    console.debug('Could not flush volume history:', error?.message || error);
  });
}

window.addEventListener('pagehide', flushVolumeHistory, { capture: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushVolumeHistory();
});

async function runSettingsDiagnostics() {
  if (diagnosticsRunning || !runDiagnosticsBtn || !diagnosticsStatus || !diagnosticsResults) return;
  diagnosticsRunning = true;
  runDiagnosticsBtn.disabled = true;
  if (exportDiagnosticsBtn) exportDiagnosticsBtn.disabled = true;
  diagnosticsStatus.dataset.state = 'running';
  diagnosticsStatus.textContent = t('diagnosticsRunning');
  diagnosticsResults.hidden = true;
  lastDiagnosticsReport = null;
  try {
    // Wrap API calls in Promise.resolve().then(...) so synchronous API
    // availability errors are caught as well as Promise rejections.
    const [runtime, fallbackStorageBytes] = await Promise.all([
      Promise.resolve()
        .then(() => chrome.runtime.sendMessage({ type: 'RUN_DIAGNOSTICS' }))
        .catch((error) => ({ success: false, error: error?.message || String(error) })),
      Promise.resolve()
        .then(() => {
          const storageArea = chrome.storage && chrome.storage.local;
          return storageArea && typeof storageArea.getBytesInUse === 'function'
            ? storageArea.getBytesInUse(null) : null;
        })
        .catch(() => null)
    ]);
    if (!runtime || runtime.success !== true) {
      throw new Error(runtime?.error || 'Background diagnostics did not return a successful response.');
    }
    const storageHealth = runtime.storageHealth && typeof runtime.storageHealth === 'object'
      ? runtime.storageHealth : null;
    const storageBytes = Number.isFinite(storageHealth?.bytes) ? storageHealth.bytes : fallbackStorageBytes;
    const storageHealthy = storageHealth
      ? storageHealth.healthy === true
      : Number.isFinite(storageBytes);

    const userAgent = String(navigator.userAgent || '');
    const edgeMatch = userAgent.match(/Edg(?:e|A|iOS)?\/([\d.]+)/i);
    const chromeMatch = userAgent.match(/(?:Chrome|Chromium)\/([\d.]+)/i);
    const browserVersion = edgeMatch ? `Microsoft Edge ${edgeMatch[1]}`
      : chromeMatch ? `Chromium ${chromeMatch[1]}`
        : (navigator.userAgentData?.brands?.find((brand) => /Microsoft Edge|Chromium|Chrome/i.test(brand.brand))?.brand || t('diagnosticsBrowserUnknown'));
    const edgeMajorVersion = edgeMatch ? Number.parseInt(edgeMatch[1].split('.')[0], 10) : null;
    const edgeTargetText = edgeMajorVersion === null ? t('diagnosticsEdgeTargetUnknown')
      : edgeMajorVersion >= 159 ? t('diagnosticsEdgeTargetOk', { version: edgeMatch[1] })
        : t('diagnosticsEdgeTargetUpdate', { version: edgeMatch[1] });
    const extensionApiAvailability = runtime.extensionApiAvailability && typeof runtime.extensionApiAvailability === 'object'
      ? runtime.extensionApiAvailability : {};
    const requiredExtensionApiNames = ['runtime', 'scripting', 'storage', 'tabCapture', 'offscreen', 'tabs', 'windows'];
    const missingExtensionApis = requiredExtensionApiNames.filter((name) => extensionApiAvailability[name] !== true);
    const extensionApisHealthy = missingExtensionApis.length === 0;
    const extensionApisText = extensionApisHealthy ? t('diagnosticsExtensionApisOk')
      : t('diagnosticsExtensionApisMissing', { apis: missingExtensionApis.join(', ') });
    const storageSizeText = Number.isFinite(storageBytes)
      ? (storageBytes >= 1024 * 1024 ? `${(storageBytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(storageBytes / 1024)} KB`)
      : '';
    const storageText = storageHealthy
      ? `${t('diagnosticsStorageHealthy')}${storageSizeText ? ` · ${storageSizeText}` : ''}`
      : `${t('diagnosticsStorageFailed')}${storageHealth?.error ? ` · ${String(storageHealth.error).slice(0, 140)}` : ''}`;
    const platform = runtime.capturedPlatform ? runtime.capturedPlatform.toUpperCase() : t('diagnosticsNoCapture');
    const contextState = runtime.captureActive
      ? (runtime.audioContextState === 'running' ? t('diagnosticsAudioRunning') : t('diagnosticsAudioState', { state: runtime.audioContextState }))
      : (runtime.offscreenReady ? t('diagnosticsAudioIdle') : t('diagnosticsOffscreenNotStarted'));
    const permissionText = runtime.requiredPermissionsPresent ? t('diagnosticsPermissionsOk') : t('diagnosticsPermissionsMissing');
    const graph = runtime.audioGraph && typeof runtime.audioGraph === 'object' ? runtime.audioGraph : {};
    const graphEntries = Object.entries(graph).filter(([, available]) => typeof available === 'boolean');
    const availableGraphNodes = graphEntries.filter(([, available]) => available).map(([name]) => name);
    const missingGraphNodes = graphEntries.filter(([, available]) => !available).map(([name]) => name);
    const criticalGraphHealthy = !runtime.captureActive || (graph.source === true && graph.masterGain === true && graph.limiter === true && graph.clipGuard === true);
    const graphText = graphEntries.length
      ? t('diagnosticsDspNodes', { available: availableGraphNodes.length, total: graphEntries.length })
      : t('diagnosticsUnavailable');
    const liveTracks = Number.isInteger(runtime.liveAudioTrackCount) ? runtime.liveAudioTrackCount : 0;
    const mutedTracks = Number.isInteger(runtime.mutedAudioTrackCount) ? runtime.mutedAudioTrackCount : 0;
    const trackText = runtime.captureActive
      ? (mutedTracks > 0 ? t('diagnosticsTracksMuted', { live: liveTracks, muted: mutedTracks }) : t('diagnosticsTracksHealthy', { count: liveTracks }))
      : t('diagnosticsNoCapture');
    const lufsAge = Number.isFinite(runtime.loudnessLastUpdateAgeMs) ? runtime.loudnessLastUpdateAgeMs : null;
    const lufsHealthy = runtime.captureActive && runtime.loudnessMeterAvailable === true && lufsAge !== null && lufsAge <= 1500;
    const lufsText = !runtime.captureActive ? t('diagnosticsNoCapture')
      : runtime.loudnessMeterAvailable !== true ? t('diagnosticsLoudnessUnavailable')
        : lufsAge === null ? t('diagnosticsLoudnessWarming')
          : lufsAge <= 1500 ? t('diagnosticsLoudnessLive', { age: lufsAge })
            : t('diagnosticsLoudnessStale', { age: lufsAge });
    const outputText = runtime.audioOutputFallbackActive
      ? t('diagnosticsOutputFallback')
      : runtime.audioOutputDeviceSupported ? t('diagnosticsOutputSelected') : t('diagnosticsOutputDefault');
    const tracksHealthy = !runtime.captureActive || (liveTracks > 0 && mutedTracks === 0);
    const audioHealthy = !runtime.captureActive || runtime.audioContextState === 'running';
    const loudnessStatus = !runtime.captureActive || (runtime.loudnessMeterAvailable === true && (lufsAge === null || lufsAge <= 1500));

    const rows = [
      { label: t('diagnosticsExtensionVersion'), value: runtime.extensionVersion || chrome.runtime.getManifest().version, state: 'ok' },
      { label: t('diagnosticsBrowser'), value: browserVersion, state: edgeMatch ? 'ok' : 'warning' },
      { label: t('diagnosticsEdgeTargetLabel'), value: edgeTargetText, state: edgeMajorVersion === null ? 'neutral' : (edgeMajorVersion >= 158 ? 'ok' : 'warning') },
      { label: t('diagnosticsExtensionApisLabel'), value: extensionApisText, state: extensionApisHealthy ? 'ok' : 'warning' },
      { label: t('diagnosticsCaptureSource'), value: platform, state: runtime.captureActive ? 'ok' : 'neutral' },
      { label: t('diagnosticsAudioPipeline'), value: contextState, state: audioHealthy ? (runtime.captureActive ? 'ok' : 'neutral') : 'warning' },
      { label: t('diagnosticsAudioRecovery'), value: runtime.audioContextRecovery ? `${runtime.audioContextRecovery.pending ? 'pending' : 'idle'} · ${runtime.audioContextRecovery.attempts || 0} ${t('diagnosticsRecoveryAttempts')}${runtime.audioContextRecovery.lastError ? ` · ${String(runtime.audioContextRecovery.lastError).slice(0, 90)}` : ''}` : t('diagnosticsUnavailable'), state: runtime.audioContextRecovery?.lastError ? 'warning' : 'neutral' },
      { label: t('diagnosticsAdaptiveClipGuard'), value: runtime.adaptiveClipGuard ? `${runtime.adaptiveClipGuard.knee} knee · ${runtime.adaptiveClipGuard.headroomDb} dB headroom` : t('diagnosticsUnavailable'), state: runtime.captureActive ? 'ok' : 'neutral' },
      { label: t('diagnosticsSampleRate'), value: runtime.sampleRate ? `${Math.round(runtime.sampleRate).toLocaleString()} Hz` : '-', state: runtime.captureActive && runtime.sampleRate ? 'ok' : 'neutral' },
      { label: t('diagnosticsLiveTracks'), value: trackText, state: tracksHealthy ? (runtime.captureActive ? 'ok' : 'neutral') : 'warning' },
      { label: t('diagnosticsAudioGraph'), value: graphText, state: criticalGraphHealthy ? (runtime.captureActive ? 'ok' : 'neutral') : 'warning' },
      { label: t('diagnosticsDspComponents'), value: availableGraphNodes.length ? availableGraphNodes.join(', ') : t('diagnosticsUnavailable'), state: criticalGraphHealthy ? (runtime.captureActive ? 'ok' : 'neutral') : 'warning' },
      { label: t('diagnosticsLoudnessMeter'), value: lufsText, state: loudnessStatus ? (runtime.captureActive && lufsHealthy ? 'ok' : 'neutral') : 'warning' },
      { label: t('diagnosticsOutputRoute'), value: outputText, state: runtime.audioOutputFallbackActive ? 'warning' : 'ok' },
      { label: t('diagnosticsStorage'), value: storageText, state: storageHealthy ? 'ok' : 'warning' },
      { label: t('diagnosticsPermissions'), value: permissionText, state: runtime.requiredPermissionsPresent ? 'ok' : 'warning' }
    ];
    if (runtime.offscreenDetectionError) {
      rows.push({ label: t('diagnosticsOffscreenStatus'), value: String(runtime.offscreenDetectionError).slice(0, 180), state: 'warning' });
    }
    if (runtime.captureStatusError) {
      rows.push({ label: t('diagnosticsProcessorResponse'), value: String(runtime.captureStatusError).slice(0, 180), state: 'warning' });
    }
    const engineEvents = Array.isArray(runtime.audioEngineEventHistory) ? runtime.audioEngineEventHistory.slice(-5) : [];
    if (engineEvents.length) {
      const eventSummary = engineEvents.map((entry) => `${new Date(entry.timestamp).toLocaleTimeString()} ${entry.event}${entry.detail ? `: ${entry.detail}` : ''}`).join(' | ');
      rows.push({ label: t('diagnosticsEngineEvents'), value: eventSummary.slice(0, 420), state: engineEvents.some((entry) => /failed|exhausted|closed|runtime-error|promise-rejection/.test(entry.event)) ? 'warning' : 'neutral' });
    } else {
      rows.push({ label: t('diagnosticsEngineEvents'), value: t('diagnosticsNoEngineEvents'), state: 'neutral' });
    }
    diagnosticsResults.replaceChildren();
    rows.forEach((row) => {
      const item = document.createElement('div');
      item.className = `diagnostics-result diagnostics-${row.state}`;
      const label = document.createElement('span');
      label.className = 'diagnostics-result-label';
      label.textContent = row.label;
      const value = document.createElement('strong');
      value.className = 'diagnostics-result-value';
      value.textContent = row.value;
      item.append(label, value);
      diagnosticsResults.append(item);
    });
    diagnosticsResults.hidden = false;

    lastDiagnosticsReport = {
      reportVersion: 1,
      generatedAt: new Date().toISOString(),
      extension: { name: 'Volume Controller Pro', version: runtime.extensionVersion || chrome.runtime.getManifest().version },
      browser: { name: edgeMatch ? 'Microsoft Edge' : 'Chromium-based browser', version: edgeMatch?.[1] || chromeMatch?.[1] || null, edge158Target: edgeMajorVersion === null ? null : edgeMajorVersion >= 158, userAgent: userAgent.slice(0, 300) },
      extensionApis: { available: extensionApiAvailability, missing: missingExtensionApis, healthy: extensionApisHealthy },
      capture: {
        active: runtime.captureActive === true,
        source: runtime.capturedPlatform || null,
        audioContextState: runtime.audioContextState || 'unknown',
        audioContextRecovery: runtime.audioContextRecovery && typeof runtime.audioContextRecovery === 'object' ? runtime.audioContextRecovery : null,
        adaptiveClipGuard: runtime.adaptiveClipGuard && typeof runtime.adaptiveClipGuard === 'object' ? runtime.adaptiveClipGuard : null,
        sampleRate: Number.isFinite(runtime.sampleRate) ? runtime.sampleRate : null,
        liveAudioTrackCount: liveTracks,
        mutedAudioTrackCount: mutedTracks,
        audioTrackStates: Array.isArray(runtime.audioTrackStates) ? runtime.audioTrackStates : []
      },
      audioGraph: { available: graph, availableNodes: availableGraphNodes, missingNodes: missingGraphNodes, criticalHealthy: criticalGraphHealthy },
      loudness: { workletAvailable: runtime.loudnessMeterAvailable === true, lastUpdateAgeMs: lufsAge, healthy: lufsHealthy },
      output: { routingSupported: runtime.audioOutputDeviceSupported === true, fallbackActive: runtime.audioOutputFallbackActive === true },
      permissions: { requiredPresent: runtime.requiredPermissionsPresent === true },
      storage: {
        localBytes: Number.isFinite(storageBytes) ? storageBytes : null,
        available: storageHealth?.available === true,
        writeOk: storageHealth?.writeOk === true,
        readOk: storageHealth?.readOk === true,
        cleanupOk: storageHealth?.cleanupOk === true,
        healthy: storageHealthy,
        error: storageHealth?.error || ''
      },
      offscreen: {
        ready: runtime.offscreenReady === true,
        detectionMethod: runtime.offscreenDetectionMethod || 'unavailable',
        detectionError: runtime.offscreenDetectionError || ''
      },
      processor: {
        statusAvailable: runtime.captureStatusAvailable === true,
        statusError: runtime.captureStatusError || ''
      },
      volumeHistory: Array.isArray(volumeChangeHistory) ? volumeChangeHistory.slice(0, 12) : [],
      audioEngineEvents: engineEvents
    };
    if (exportDiagnosticsBtn) exportDiagnosticsBtn.disabled = false;
    const processorStatusHealthy = !runtime.offscreenDetectionError && (!runtime.offscreenReady || runtime.captureStatusAvailable === true);
    const hasWarnings = !runtime.requiredPermissionsPresent || !storageHealthy || !processorStatusHealthy || !extensionApisHealthy ||
      (edgeMajorVersion !== null && edgeMajorVersion < 158) ||
      (runtime.captureActive && (!audioHealthy || !criticalGraphHealthy || !tracksHealthy || !loudnessStatus || Boolean(runtime.audioContextRecovery?.lastError)));
    diagnosticsStatus.dataset.state = hasWarnings ? 'warning' : 'ok';
    diagnosticsStatus.textContent = hasWarnings ? t('diagnosticsCompleteWarnings') : (runtime.captureActive ? t('diagnosticsComplete') : t('diagnosticsCompleteNoCapture'));
  } catch (error) {
    const detail = String(error?.message || error || 'Unknown diagnostics error').slice(0, 200);
    diagnosticsStatus.dataset.state = 'error';
    diagnosticsStatus.textContent = `${t('diagnosticsFailed')}: ${detail}`;
    diagnosticsResults.replaceChildren();
    const item = document.createElement('div');
    item.className = 'diagnostics-result diagnostics-error';
    const label = document.createElement('span');
    label.className = 'diagnostics-result-label';
    label.textContent = t('diagnosticsFailureReason');
    const value = document.createElement('strong');
    value.className = 'diagnostics-result-value';
    value.textContent = detail;
    item.append(label, value);
    diagnosticsResults.append(item);
    diagnosticsResults.hidden = false;
    console.warn('Settings diagnostics failed:', detail);
  } finally {
    diagnosticsRunning = false;
    runDiagnosticsBtn.disabled = false;
  }
}

async function exportDiagnosticsReport() {
  if (!lastDiagnosticsReport || !exportDiagnosticsBtn) return;
  let objectUrl = null;
  exportDiagnosticsBtn.disabled = true;
  if (diagnosticsExportStatus) diagnosticsExportStatus.textContent = t('diagnosticsExportPreparing');
  try {
    const blob = new Blob([JSON.stringify(lastDiagnosticsReport, null, 2)], { type: 'application/json;charset=utf-8' });
    objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `volume-controller-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    if (diagnosticsExportStatus) diagnosticsExportStatus.textContent = t('diagnosticsExportSuccess');
  } catch (error) {
    if (diagnosticsExportStatus) diagnosticsExportStatus.textContent = t('diagnosticsExportFailed');
    console.warn('Diagnostics export failed:', error?.message || error);
  } finally {
    if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    exportDiagnosticsBtn.disabled = !lastDiagnosticsReport;
  }
}

runDiagnosticsBtn?.addEventListener('click', () => { void runSettingsDiagnostics(); });
exportDiagnosticsBtn?.addEventListener('click', () => { void exportDiagnosticsReport(); });
clearVolumeHistoryBtn?.addEventListener('click', () => { void clearVolumeHistory(); });
meterDisplayOffsetSlider?.addEventListener('input', () => {
  const next = Number(meterDisplayOffsetSlider.value);
  meterDisplayOffsetDb = Number.isFinite(next) ? Math.max(-6, Math.min(6, Math.round(next * 2) / 2)) : 0;
  if (meterDisplayOffsetValue) meterDisplayOffsetValue.textContent = `${meterDisplayOffsetDb.toFixed(1)} dB`;
  updateSpectrumLevelMeters();
});
meterDisplayOffsetSlider?.addEventListener('change', () => {
  chrome.storage.local.set({ meterDisplayOffsetDb }).catch((error) => console.warn('Could not save meter display offset:', error?.message || error));
});
resetPeakHoldBtn?.addEventListener('click', async () => {
  if (!spectrumState.captureActive || resetPeakHoldBtn.disabled) return;
  resetPeakHoldBtn.disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({ type: 'RESET_AUDIO_PEAK_HOLD' });
    if (!result || result.success !== true) throw new Error(result?.error || 'Peak Hold reset failed');
    spectrumState.truePeakHoldDbtp = null;
    updateSpectrumLevelMeters();
    showStatus(t('visualizerPeakHoldReset'));
  } catch (error) {
    showStatus(t('visualizerPeakHoldResetFailed'), true);
    console.warn('Could not reset True Peak hold:', error?.message || error);
  } finally {
    resetPeakHoldBtn.disabled = !spectrumState.captureActive;
  }
});

settingsCategoryTabs.forEach((tab, index) => {
  tab.addEventListener('click', () => setSettingsCategory(tab.dataset.settingsCategory));
  tab.addEventListener('keydown', (event) => {
    const keyMoves = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
    if (!keyMoves.includes(event.key) || !settingsCategoryTabs.length) return;
    event.preventDefault();
    let nextIndex = index;
    if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = settingsCategoryTabs.length - 1;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % settingsCategoryTabs.length;
    else nextIndex = (index - 1 + settingsCategoryTabs.length) % settingsCategoryTabs.length;
    // Arrow keys move focus only. Enter/Space or pointer click activates the focused button.
    settingsCategoryTabs[nextIndex].focus();
  });
});

// EN: Persists a theme choice and applies it to the popup.
// RU: Сохраняет выбор темы и применяет его к popup.
// UK: Зберігає вибір теми та застосовує її до popup.
async function setTheme(nextTheme) {
  if (!['dark', 'light', 'system', 'schedule'].includes(nextTheme)) {
    themeSelect.value = themeMode;
    return;
  }
  const previousTheme = themeMode;
  themeMode = nextTheme;
  applyTheme(themeMode);
  try {
    await writeLocalSettings({ themeMode });
    showStatus(t('themeSet', { theme: t(`theme${nextTheme.charAt(0).toUpperCase()}${nextTheme.slice(1)}`) }));
  } catch (error) {
    themeMode = previousTheme;
    applyTheme(themeMode);
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Persists the selected GTA VI accent palette and rolls back if storage fails.
// RU: Сохраняет выбранную палитру GTA VI и возвращает прежнюю, если запись в хранилище не удалась.
// UK: Зберігає вибрану палітру GTA VI та повертає попередню, якщо запис у сховище не вдався.
async function setThemeScheduleTime(which, value) {
  const previousDay = themeDayStartTime;
  const previousNight = themeNightStartTime;
  const nextDay = which === 'day' ? value : themeDayStartTime;
  const nextNight = which === 'night' ? value : themeNightStartTime;
  if (!isValidThemeTime(nextDay) || !isValidThemeTime(nextNight)) {
    updateThemeScheduleUI();
    return;
  }
  if (nextDay === nextNight) {
    updateThemeScheduleUI();
    showStatus(t('themeScheduleTimesMustDiffer'), true);
    return;
  }
  themeDayStartTime = nextDay;
  themeNightStartTime = nextNight;
  updateThemeScheduleUI();
  if (themeMode === 'schedule') applyTheme('schedule');
  try {
    await writeLocalSettings({ themeDayStartTime, themeNightStartTime });
    showStatus(t('themeScheduleUpdated'));
  } catch (error) {
    themeDayStartTime = previousDay;
    themeNightStartTime = previousNight;
    updateThemeScheduleUI();
    if (themeMode === 'schedule') applyTheme('schedule');
    showStatus(t('settingsSaveError'), true);
  }
}

async function setGtaPalette(nextPalette) {
  if (!GTA6_PALETTE_IDS.includes(nextPalette)) {
    updateGtaPaletteGallerySelection();
    return;
  }
  if (nextPalette === gtaPalette) return;
  const previous = gtaPalette;
  gtaPalette = nextPalette;
  applyGtaPalette(gtaPalette);
  try {
    await writeLocalSettings({ gtaPalette, gtaPaletteVersion: GTA6_PALETTE_VERSION });
    showStatus(t('gtaPaletteSet', { palette: getGtaPaletteName(gtaPalette) }));
  } catch (error) {
    gtaPalette = previous;
    applyGtaPalette(gtaPalette);
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Persists and applies the optional RGB glow effect.
// RU: Сохраняет и применяет необязательный эффект RGB-подсветки.
// UK: Зберігає та застосовує необов’язковий ефект RGB-підсвічування.
async function setRgbGlow(enabled) {
  const previousValue = rgbGlowEnabled;
  rgbGlowEnabled = Boolean(enabled);
  if (quickRgbGlowToggle) quickRgbGlowToggle.checked = rgbGlowEnabled;
  applyTheme(themeMode);
  try {
    await writeLocalSettings({ rgbGlow: rgbGlowEnabled });
    showStatus(t('rgbGlowStatus', { state: t(rgbGlowEnabled ? 'on' : 'off') }));
  } catch (error) {
    rgbGlowEnabled = previousValue;
    applyTheme(themeMode);
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Applies scrollbar visibility without disabling scrolling; its thumb follows the active GTA VI palette.
// RU: Управляет только видимостью полосы прокрутки, не отключая прокрутку; цвет ползунка следует активной палитре GTA VI.
// UK: Керує лише видимістю смуги прокручування, не вимикаючи прокручування; колір повзунка відповідає активній палітрі GTA VI.
function updateScrollbarVisibilityUI() {
  const visibility = showScrollbar ? 'true' : 'false';
  // Chromium may paint the viewport scrollbar from the root element rather than body.
  document.documentElement.dataset.showScrollbar = visibility;
  document.body.dataset.showScrollbar = visibility;

  if (showScrollbarToggle) {
    showScrollbarToggle.checked = showScrollbar;
    showScrollbarToggle.disabled = !settingsPreferencesReady;
    showScrollbarToggle.setAttribute('role', 'switch');
    showScrollbarToggle.setAttribute('aria-checked', String(showScrollbar));
    showScrollbarToggle.setAttribute('aria-label', t('showScrollbarLabel'));
  }
}

// EN: Shows or hides the UI-level selector. The main Showcase temporarily forces it visible for presentation.
// RU: Показывает или скрывает панель выбора уровня интерфейса. Полная Showcase-презентация временно показывает её.
// UK: Показує або приховує панель вибору рівня інтерфейсу. Повна Showcase-презентація тимчасово показує її.
function updateUiModeSelectorExpandedUI() {
  uiModeSelectorExpanded = VCPUiModeSelectorPreference.normalizeExpanded(uiModeSelectorExpanded);
  VCPUiModeSelectorPreference.applyExpanded(uiModeSelectorOptions, uiModeSelectorDisclosure, uiModeSelectorExpanded, isShowcaseMode, {
    collapse: t('uiModeSelectorCollapseLabel'),
    expand: t('uiModeSelectorExpandLabel')
  });
  if (uiModeSelectorDisclosure) uiModeSelectorDisclosure.disabled = !settingsPreferencesReady;
}

async function setUiModeSelectorExpanded(expanded) {
  const previous = uiModeSelectorExpanded;
  const next = VCPUiModeSelectorPreference.normalizeExpanded(expanded);
  if (previous === next) return;
  uiModeSelectorExpanded = next;
  updateUiModeSelectorExpandedUI();
  try {
    await writeLocalSettings({ uiModeSelectorExpanded: next });
  } catch (error) {
    uiModeSelectorExpanded = previous;
    updateUiModeSelectorExpandedUI();
    showStatus(t('settingsSaveError'), true);
  }
}

function updateUiModeSelectorVisibilityUI() {
  showUiModeSelector = VCPUiModeSelectorPreference.normalize(showUiModeSelector);
  VCPUiModeSelectorPreference.apply(uiModeSelector, showUiModeSelector, isShowcaseMode);
  updateUiModeSelectorExpandedUI();
  if (showUiModeSelectorToggle) {
    showUiModeSelectorToggle.checked = showUiModeSelector;
    showUiModeSelectorToggle.disabled = !settingsPreferencesReady;
    showUiModeSelectorToggle.setAttribute('aria-label', t('uiModeSelectorVisibilityLabel'));
  }
}

async function setShowUiModeSelector(enabled) {
  const previous = showUiModeSelector;
  showUiModeSelector = VCPUiModeSelectorPreference.normalize(enabled);
  updateUiModeSelectorVisibilityUI();
  try {
    await writeLocalSettings({ showUiModeSelector });
    showStatus(t(showUiModeSelector ? 'uiModeSelectorShownStatus' : 'uiModeSelectorHiddenStatus'));
    return true;
  } catch (error) {
    showUiModeSelector = previous;
    updateUiModeSelectorVisibilityUI();
    showStatus(t('settingsSaveError'), true);
    return false;
  }
}

async function setShowScrollbar(enabled) {
  const previous = showScrollbar;
  showScrollbar = enabled === true;
  updateScrollbarVisibilityUI();
  try {
    await writeLocalSettings({ showScrollbar });
    showStatus(t(showScrollbar ? 'scrollbarShownStatus' : 'scrollbarHiddenStatus'));
    return true;
  } catch (error) {
    showScrollbar = previous;
    updateScrollbarVisibilityUI();
    showStatus(t('settingsSaveError'), true);
    return false;
  }
}

// EN: Saves the selected language and refreshes all localized UI labels.
// RU: Сохраняет выбранный язык и обновляет подписи интерфейса.
// UK: Зберігає вибрану мову й оновлює підписи інтерфейсу.
async function setLanguage(nextLanguage) {
  if (!['ru', 'en', 'uk'].includes(nextLanguage)) {
    languageSelect.value = language;
    return;
  }
  if (language === nextLanguage) return;

  const previousLanguage = language;
  try {
    await loadTranslations(nextLanguage);
  } catch (error) {
    languageSelect.value = previousLanguage;
    showStatus(t('languageLoadError'), true);
    return;
  }

  language = nextLanguage;
  applyTranslations();
  renderSettingsFavorites();
  updateCaptureButtons();
  try {
    await writeLocalSettings({ language });
    showStatus(t('languageSet'));
  } catch (error) {
    language = previousLanguage;
    try {
      await loadTranslations(previousLanguage);
      applyTranslations();
      renderSettingsFavorites();
      updateCaptureButtons();
    } catch (_) {}
    showStatus(t('languageSaveError'), true);
  }
}

let isMuted = false;
let lastBoostValue = 200;
let currentTabId = null;
let currentTrackProfileContext = null;
let currentTrackProfileMatch = null;
let dismissedTrackProfileTrackId = '';
let trackProfileStore = [];
let currentTabIsSpotifyWebPlayer = false;
let currentTabIsYouTubeVideo = false;
let currentTabSupportsCapture = false;
let currentTabPlatform = '';
let currentTabUrl = '';
let capturedTabId = null;
let extensionCaptureActive = false;
// Preserve the live offscreen sampler while the popup hands its captured tab to a dedicated showcase tab.
let preserveVisualizerSamplingOnPageHide = false;
let captureTransitionInProgress = false;
let captureTransitionStatus = null;
let captureIndicatorError = false;
let bassBoostEnabled = true;
let bassBoostDb = 3;
let bassToneMode = 'balanced';
let voiceBoostEnabled = true;
let voiceBoostDb = 1;
let voiceToneMode = 'natural';
let voiceDeEsserEnabled = true;
let voiceCompressionEnabled = true;
let voiceDetectorEnabled = true;
let voiceDynamicsMode = 'auto';
let voiceDeEsserAmount = 50;
let voiceCompressionAmount = 40;
let voiceDetectorSensitivity = 100;
let peakLimiterEnabled = true;
let showClippingWarning = true;
let showLimiterOffWarning = false;
let hideInactiveEffects = false;
let showAllMessages = true;
let showCaptureStatusIndicator = true;
let screenshotToolsEnabled = false;
let showUiModeSelector = true;
let uiModeSelectorExpanded = true;
let showQuickSettings = true;
let quickSettingsExpanded = false;
let mainDashboardExpanded = true;
let showMediaControls = true;
let mediaControlsExpanded = true;
let graphicEqExpanded = false;
let graphicEqEnabled = true;
let graphicEqAuto = true; // Automatic per-track EQ by default; moving a band switches to Manual.
let graphicEqBands = [0, 0, 0, 0, 0];
let parametricEqEnabled = true;
let parametricEqExpanded = false; // Keep the advanced PEQ controls collapsed in the normal popup by default.
let parametricEqAuto = true; // Genre-aware parametric curve is enabled by default; MANUAL keeps a separate saved curve.
let parametricEqMode = '20';
let parametricEqBands = VCPParametricEq.createDefaultBands();
let parametricEqPreampDb = 0;
let protectionMode = 'balanced';
let stereoWidth = 100;
let crossfeedEnabled = false;
let crossfeedAmount = 30;
let bassEnhancerEnabled = false;
let bassEnhancerAmount = 25;
let spatialEnabled = false;
let spatialAmount = 20;
const DEFAULT_PROCESSED_OUTPUT_BOOST_DB = 0;
const DEFAULT_PROCESSED_OUTPUT_BOOST_MODE = 'auto';
const MAX_PROCESSED_OUTPUT_BOOST_DB = 18;
let processedOutputBoostDb = DEFAULT_PROCESSED_OUTPUT_BOOST_DB;
let processedOutputBoostMode = DEFAULT_PROCESSED_OUTPUT_BOOST_MODE;
let processedOutputBoostApplyTimer = null;
let deviceTuningMode = 'auto';
let deviceTuningProfile = 'neutral';
let deviceTuningStrength = 50;
let deviceCalibrationProfile = null;
let deviceCalibrationTargetCurve = 'flat';
let audioOutputDevice = { deviceId: 'default', label: '' };
let audioDeviceProfiles = {};
let audioOutputConnected = true;
let audioOutputApplySupported = typeof AudioContext !== 'undefined' && typeof AudioContext.prototype.setSinkId === 'function';
// Enumerated outputs are only those Edge exposes to this extension origin. We never request microphone access.
let enumeratedAudioOutputDevices = [];
let audioOutputStatusKey = 'audioOutputHint';
let audioOutputStatusValues = {};
let deviceTuningStatusKey = 'deviceTuningAutoUnknown';
let deviceTuningDetectionInProgress = false;
let deviceTuningDetectionPromise = null;
let lastEnumeratedAudioOutputs = null;
let lastAudioOutputEnumerationAt = 0;
let deviceTuningStatusValues = {};
let autoGenreEnabled = true;
let autoGenreBassManualOverride = false; // false means AUTO by default
let autoGenreVoiceManualOverride = false; // false means AUTO by default
const GENRE_PARAMETER_MODE_VERSION = 1;
let autoGenreStatus = { enabled: false, active: false, genre: null, confidence: 0, source: null, trackId: '', trackTitle: '', graphicEqBands: null, bassManualOverride: false, voiceManualOverride: false, state: 'disabled' };
let mediaTrackMetadata = null;
// Keep the newest offscreen profile update if it arrives while the popup is still loading preferences.
let pendingLiveAutoGenreStatus = null;
let nightModeEnabled = false;
let compressorEnabled = true;
let compressorStrength = 35;
let advancedControlModes = VCPManualAutoControls.normalize(VCPManualAutoControls.DEFAULTS);
let protectionMonitorActive = false;
let truePeakLimiterRuntimeStatus = 'inactive';
let samplePeakProtectionActive = false;
let voiceDynamicsRuntimeStatus = 'inactive';
let latestGainReduction = { compressor: 0, night: 0, limiter: 0, truePeak: 0 };
let peakClippingDetected = false;
let activeAudioPreset = 'default';
let smartScenesEnabled = true;
let smartSceneStatus = null;
let audioControlsReady = false;
const SERVICE_PROFILE_KEYS = Object.freeze(['youtube', 'youtubeMusic', 'spotify', 'soundcloud', 'tiktok', 'twitch', 'kick']);
const SERVICE_PROFILE_STORAGE_KEYS = Object.freeze({
  youtube: 'youtubeAudioProfile', youtubeMusic: 'youtubeMusicAudioProfile', spotify: 'spotifyAudioProfile',
  soundcloud: 'soundcloudAudioProfile', tiktok: 'tiktokAudioProfile', twitch: 'twitchAudioProfile', kick: 'kickAudioProfile'
});
const SERVICE_PROFILE_TITLE_KEYS = Object.freeze({
  youtube: 'youtubeAudioProfileTitle', youtubeMusic: 'youtubeMusicAudioProfileTitle', spotify: 'spotifyAudioProfileTitle',
  soundcloud: 'soundcloudAudioProfileTitle', tiktok: 'tiktokAudioProfileTitle', twitch: 'twitchAudioProfileTitle', kick: 'kickAudioProfileTitle'
});
function createDefaultServiceAudioProfiles() {
  return Object.fromEntries(SERVICE_PROFILE_KEYS.map((key) => [key, createDefaultServiceAudioProfile(false)]));
}
function normalizeServiceAudioProfiles(source = {}) {
  return Object.fromEntries(SERVICE_PROFILE_KEYS.map((key) => [key, normalizeServiceAudioProfile(source[SERVICE_PROFILE_STORAGE_KEYS[key]] ?? source[key])]));
}
function serviceAudioProfileStorageEntries(profiles = serviceAudioProfiles) {
  return Object.fromEntries(SERVICE_PROFILE_KEYS.map((key) => [SERVICE_PROFILE_STORAGE_KEYS[key], normalizeServiceAudioProfile(profiles[key])]));
}
// EN: Builds the default independent settings object for one streaming service.
// RU: Создаёт стандартный набор отдельных настроек для одного стримингового сервиса.
// UK: Створює типовий набір окремих налаштувань для одного стримінгового сервісу.
function createDefaultServiceAudioProfile(enabled = false) {
  return { enabled, volume: 1, bassBoostEnabled: true, bassBoostDb: 3, voiceBoostEnabled: true, voiceBoostDb: 1, peakLimiterEnabled: true, nightModeEnabled: false, activeAudioPreset: 'default' };
}
// EN: Clamps and fills missing values in a saved YouTube/Spotify profile.
// RU: Ограничивает диапазоны и заполняет отсутствующие значения профиля YouTube/Spotify.
// UK: Обмежує діапазони й заповнює відсутні значення профілю YouTube/Spotify.
function normalizeServiceAudioProfile(raw) {
  const defaults = createDefaultServiceAudioProfile(false);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
  const volume = Number(raw.volume);
  const bassDb = Number(raw.bassBoostDb);
  const voiceDb = Number(raw.voiceBoostDb);
  return {
    enabled: raw.enabled === true,
    volume: Number.isFinite(volume) ? Math.min(6, Math.max(0, volume)) : defaults.volume,
    bassBoostEnabled: typeof raw.bassBoostEnabled === 'boolean' ? raw.bassBoostEnabled : defaults.bassBoostEnabled,
    bassBoostDb: Number.isFinite(bassDb) ? Math.min(12, Math.max(0, Math.round(bassDb))) : defaults.bassBoostDb,
    voiceBoostEnabled: typeof raw.voiceBoostEnabled === 'boolean' ? raw.voiceBoostEnabled : defaults.voiceBoostEnabled,
    voiceBoostDb: Number.isFinite(voiceDb) ? Math.min(8, Math.max(0, Math.round(voiceDb))) : defaults.voiceBoostDb,
    peakLimiterEnabled: typeof raw.peakLimiterEnabled === 'boolean' ? raw.peakLimiterEnabled : defaults.peakLimiterEnabled,
    nightModeEnabled: typeof raw.nightModeEnabled === 'boolean' ? raw.nightModeEnabled : defaults.nightModeEnabled,
    activeAudioPreset: typeof raw.activeAudioPreset === 'string' && ['default', 'podcasts', 'audiobooks', 'music', 'video', 'series', 'movies', 'games', 'sports', 'broadcasts', 'streams', 'custom'].includes(raw.activeAudioPreset) ? raw.activeAudioPreset : defaults.activeAudioPreset
  };
}
// EN: Checks whether an imported service profile contains valid typed values.
// RU: Проверяет корректность типов и значений импортируемого профиля сервиса.
// UK: Перевіряє коректність типів і значень профілю сервісу під час імпорту.
function isValidServiceAudioProfile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  return typeof raw.enabled === 'boolean' && typeof raw.volume === 'number' && Number.isFinite(raw.volume) && raw.volume >= 0 && raw.volume <= 6 &&
    typeof raw.bassBoostEnabled === 'boolean' && Number.isInteger(raw.bassBoostDb) && raw.bassBoostDb >= 0 && raw.bassBoostDb <= 12 &&
    typeof raw.voiceBoostEnabled === 'boolean' && Number.isInteger(raw.voiceBoostDb) && raw.voiceBoostDb >= 0 && raw.voiceBoostDb <= 8 &&
    typeof raw.peakLimiterEnabled === 'boolean' && typeof raw.nightModeEnabled === 'boolean' &&
    typeof raw.activeAudioPreset === 'string' && ['default', 'podcasts', 'audiobooks', 'music', 'video', 'series', 'movies', 'games', 'sports', 'broadcasts', 'streams', 'custom'].includes(raw.activeAudioPreset);
}
let serviceAudioProfiles = createDefaultServiceAudioProfiles();
let serviceAudioProfileConfigured = Object.fromEntries(SERVICE_PROFILE_KEYS.map((key) => [key, false]));
let activePlatformProfileKey = null;
let globalAudioSettings = { volume: 1, muted: false, bassBoostEnabled: true, bassBoostDb: 3, bassToneMode: 'balanced', voiceBoostEnabled: true, voiceBoostDb: 1, voiceToneMode: 'natural', voiceDeEsserEnabled: true, voiceCompressionEnabled: true, voiceDetectorEnabled: true, voiceDynamicsMode: 'auto', voiceDeEsserAmount: 50, voiceCompressionAmount: 40, voiceDetectorSensitivity: 100, peakLimiterEnabled: true, nightModeEnabled: false, compressorEnabled: true, compressorStrength: 35, advancedControlModes: VCPManualAutoControls.normalize(VCPManualAutoControls.DEFAULTS), parametricEqEnabled: true, parametricEqAuto: true, parametricEqMode: '20', parametricEqBands: VCPParametricEq.createDefaultBands(), parametricEqPreampDb: 0, protectionMode: 'balanced', deviceTuningMode: 'auto', deviceTuningProfile: 'neutral', deviceTuningStrength: 50, deviceCalibrationProfile: null, stereoWidth: 100, crossfeedEnabled: false, crossfeedAmount: 30, bassEnhancerEnabled: false, bassEnhancerAmount: 25, spatialEnabled: false, spatialAmount: 20, activeAudioPreset: 'default', lastBoostValue: 200 };

const AUDIO_PRESETS = {
  // Neutral/default UI profile uses the balanced Bass +3 dB / Voice +1 dB starter values.
  default:    { bassBoostEnabled: true, bassBoostDb: 3, voiceBoostEnabled: true,  voiceBoostDb: 1, labelKey: 'presetDefault' },
  // Conservative presets gently shape the source instead of overpowering it.
  podcasts:   { bassBoostEnabled: true, bassBoostDb: 2, voiceBoostEnabled: true,  voiceBoostDb: 3, labelKey: 'presetPodcasts' },
  audiobooks: { bassBoostEnabled: true, bassBoostDb: 1, voiceBoostEnabled: true,  voiceBoostDb: 3, labelKey: 'presetAudiobooks' },
  music:      { bassBoostEnabled: true, bassBoostDb: 4, voiceBoostEnabled: true, voiceBoostDb: 1, labelKey: 'presetMusic' },
  video:      { bassBoostEnabled: true, bassBoostDb: 3, voiceBoostEnabled: true,  voiceBoostDb: 2, labelKey: 'presetVideo' },
  series:     { bassBoostEnabled: true, bassBoostDb: 3, voiceBoostEnabled: true,  voiceBoostDb: 2, labelKey: 'presetSeries' },
  movies:     { bassBoostEnabled: true, bassBoostDb: 4, voiceBoostEnabled: true,  voiceBoostDb: 2, labelKey: 'presetMovies' },
  games:      { bassBoostEnabled: true, bassBoostDb: 2, voiceBoostEnabled: true,  voiceBoostDb: 1, labelKey: 'presetGames' },
  sports:     { bassBoostEnabled: true, bassBoostDb: 3, voiceBoostEnabled: true,  voiceBoostDb: 2, labelKey: 'presetSports' },
  broadcasts: { bassBoostEnabled: true, bassBoostDb: 1, voiceBoostEnabled: true,  voiceBoostDb: 4, labelKey: 'presetBroadcasts' },
  streams:    { bassBoostEnabled: true, bassBoostDb: 2, voiceBoostEnabled: true,  voiceBoostDb: 3, labelKey: 'presetStreams' }
};

// Previous preset values. A one-time migration retunes only exact legacy-preset matches;
// manually customised EQ values are preserved.
const LEGACY_AUDIO_PRESETS = {
  podcasts: { bassBoostEnabled: true, bassBoostDb: 2, voiceBoostEnabled: true, voiceBoostDb: 4 },
  music:    { bassBoostEnabled: true, bassBoostDb: 5, voiceBoostEnabled: false, voiceBoostDb: 0 },
  video:    { bassBoostEnabled: true, bassBoostDb: 4, voiceBoostEnabled: true, voiceBoostDb: 2 },
  movies:   { bassBoostEnabled: true, bassBoostDb: 6, voiceBoostEnabled: true, voiceBoostDb: 3 },
  games:    { bassBoostEnabled: true, bassBoostDb: 3, voiceBoostEnabled: true, voiceBoostDb: 2 },
  streams:  { bassBoostEnabled: true, bassBoostDb: 3, voiceBoostEnabled: true, voiceBoostDb: 4 }
};

// EN: Maps the current supported tab URL to its YouTube or Spotify profile key.
// RU: Определяет ключ профиля YouTube или Spotify для текущей вкладки.
// UK: Визначає ключ профілю YouTube або Spotify для поточної вкладки.
function getSiteProfileKeyForCurrentTab() {
  if (currentTabPlatform === 'youtube') {
    try { return new URL(currentTabUrl).hostname.toLowerCase() === 'music.youtube.com' ? 'youtubeMusic' : 'youtube'; }
    catch (_) { return currentTabIsYouTubeVideo ? 'youtube' : null; }
  }
  return SERVICE_PROFILE_KEYS.includes(currentTabPlatform) ? currentTabPlatform : null;
}

// EN/RU/UK: Resolve the independent storage key for each supported website.
function getServiceProfileStorageKey(key) {
  return SERVICE_PROFILE_STORAGE_KEYS[key] || SERVICE_PROFILE_STORAGE_KEYS.youtube;
}

// EN: Collects the controls belonging to a service-profile settings section.
// RU: Собирает элементы управления, относящиеся к настройкам профиля сервиса.
// UK: Збирає елементи керування, що належать до налаштувань профілю сервісу.
function getServiceProfileControlsList() {
  return Object.values(SERVICE_PROFILE_CONTROLS).flatMap((controls) => [
    controls.enabled, controls.volume, controls.bassEnabled, controls.bassDb,
    controls.voiceEnabled, controls.voiceDb, controls.limiter, controls.night
  ]).filter(Boolean);
}

// EN: Copies a profile into the main controls and refreshes their displayed values.
// RU: Переносит параметры профиля в основные элементы управления и обновляет значения.
// UK: Переносить параметри профілю до основних елементів керування та оновлює значення.
function applyAudioStateToMainControls(audioState) {
  if (!audioState) return;
  const normalized = { ...globalAudioSettings, ...audioState };
  slider.value = String(Math.round(Math.min(6, Math.max(0, Number(normalized.volume) || 0)) * 100));
  if (Object.prototype.hasOwnProperty.call(normalized, 'muted')) isMuted = normalized.muted === true;
  bassBoostEnabled = normalized.bassBoostEnabled === true;
  bassBoostDb = Math.min(12, Math.max(0, Math.round(Number(normalized.bassBoostDb) || 0)));
  voiceBoostEnabled = normalized.voiceBoostEnabled === true;
  voiceBoostDb = Math.min(8, Math.max(0, Math.round(Number(normalized.voiceBoostDb) || 0)));
  peakLimiterEnabled = normalized.peakLimiterEnabled !== false;
  nightModeEnabled = normalized.nightModeEnabled === true;
  compressorEnabled = globalAudioSettings.compressorEnabled !== false;
  compressorStrength = Number.isInteger(globalAudioSettings.compressorStrength) ? Math.max(0, Math.min(100, globalAudioSettings.compressorStrength)) : 35;
  activeAudioPreset = normalized.activeAudioPreset || 'custom';
  updateMuteButton();
  updateBassUI();
  updateVoiceUI();
  updateNightModeUI();
  updateProtectionUI();
  updateAudioPresetUI();
  updateUI(Number(slider.value));
}

// EN: Synchronizes service-profile switches, sliders, values, and labels from saved state.
// RU: Синхронизирует переключатели, ползунки и подписи профилей сервисов с сохранёнными данными.
// UK: Синхронізує перемикачі, повзунки й підписи профілів сервісів зі збереженими даними.
function syncServiceProfileUI() {
  for (const key of SERVICE_PROFILE_KEYS) {
    const profile = serviceAudioProfiles[key];
    const controls = SERVICE_PROFILE_CONTROLS[key];
    if (!controls || !profile) continue;
    if (controls.enabled) controls.enabled.checked = profile.enabled;
    if (controls.quickEnabled) {
      controls.quickEnabled.checked = profile.enabled;
      controls.quickEnabled.disabled = !settingsPreferencesReady;
      controls.quickEnabled.setAttribute('aria-label', t(SERVICE_PROFILE_TITLE_KEYS[key] || 'serviceProfilesTitle'));
    }
    controls.volume.value = String(Math.round(profile.volume * 100));
    controls.volumeValue.textContent = `${Math.round(profile.volume * 100)}%`;
    controls.bassEnabled.checked = profile.bassBoostEnabled;
    controls.bassDb.value = String(profile.bassBoostDb);
    controls.bassDbValue.textContent = `${profile.bassBoostDb} dB`;
    controls.voiceEnabled.checked = profile.voiceBoostEnabled;
    controls.voiceDb.value = String(profile.voiceBoostDb);
    controls.voiceDbValue.textContent = `${profile.voiceBoostDb} dB`;
    controls.limiter.checked = profile.peakLimiterEnabled;
    controls.night.checked = profile.nightModeEnabled;
    [controls.enabled, controls.volume, controls.bassEnabled, controls.bassDb, controls.voiceEnabled, controls.voiceDb, controls.limiter, controls.night]
      .filter(Boolean).forEach((control) => { control.disabled = !settingsPreferencesReady; });
  }
}

// EN: Initializes a new service profile from current global audio preferences.
// RU: Инициализирует новый профиль сервиса текущими общими аудионастройками.
// UK: Ініціалізує новий профіль сервісу поточними загальними аудіоналаштуваннями.
function seedServiceProfileFromGlobal(key) {
  const base = globalAudioSettings || {};
  const wasEnabled = serviceAudioProfiles[key]?.enabled === true;
  serviceAudioProfiles[key] = {
    ...createDefaultServiceAudioProfile(wasEnabled),
    enabled: wasEnabled,
    volume: Number.isFinite(base.volume) ? Math.min(6, Math.max(0, base.volume)) : 1,
    bassBoostEnabled: typeof base.bassBoostEnabled === 'boolean' ? base.bassBoostEnabled : true,
    bassBoostDb: Number.isInteger(base.bassBoostDb) ? base.bassBoostDb : 4,
    voiceBoostEnabled: typeof base.voiceBoostEnabled === 'boolean' ? base.voiceBoostEnabled : true,
    voiceBoostDb: Number.isInteger(base.voiceBoostDb) ? base.voiceBoostDb : 2,
    peakLimiterEnabled: typeof base.peakLimiterEnabled === 'boolean' ? base.peakLimiterEnabled : true,
    nightModeEnabled: typeof base.nightModeEnabled === 'boolean' ? base.nightModeEnabled : false,
    activeAudioPreset: typeof base.activeAudioPreset === 'string' ? base.activeAudioPreset : 'default'
  };
  serviceAudioProfileConfigured[key] = true;
}

// EN: Selects the enabled site profile or falls back to global preferences.
// RU: Выбирает включённый профиль сайта либо возвращается к общим настройкам.
// UK: Вибирає ввімкнений профіль сайту або повертається до загальних налаштувань.
function activateServiceProfileForCurrentTab() {
  const tabProfileKey = getSiteProfileKeyForCurrentTab();
  const nextActiveKey = tabProfileKey && serviceAudioProfiles[tabProfileKey]?.enabled ? tabProfileKey : null;
  activePlatformProfileKey = nextActiveKey;
  if (nextActiveKey) {
    applyAudioStateToMainControls(serviceAudioProfiles[nextActiveKey]);
  } else {
    applyAudioStateToMainControls(globalAudioSettings);
  }
  syncServiceProfileUI();
}

// EN: Normalizes a service profile and persists it through the worker capture queue.
// RU: Нормализует профиль сервиса и сохраняет его через фоновую очередь захвата.
// UK: Нормалізує профіль сервісу та зберігає його через фонову чергу захоплення.
async function persistActiveServiceProfile(key, options = {}) {
  const profile = normalizeServiceAudioProfile(serviceAudioProfiles[key]);
  serviceAudioProfiles[key] = profile;
  const captureTabIdAtStart = Object.hasOwn(options, 'captureTabIdAtStart')
    ? options.captureTabIdAtStart
    : (extensionCaptureActive === true && Number.isInteger(capturedTabId) ? capturedTabId : null);
  const result = await chrome.runtime.sendMessage({
    type: 'PERSIST_SERVICE_PROFILE',
    tabId: Number.isInteger(captureTabIdAtStart) ? captureTabIdAtStart : null,
    serviceProfileStorageKey: getServiceProfileStorageKey(key),
    serviceAudioProfile: profile
  });
  if (!result || result.success !== true) {
    throw new Error(result && result.error ? result.error : 'Service audio profile could not be saved.');
  }
  syncServiceProfileUI();
}

// EN: Applies an edited service profile when its matching site is currently active.
// RU: Применяет изменённый профиль, если сейчас активен соответствующий сайт.
// UK: Застосовує змінений профіль, якщо зараз активний відповідний сайт.
async function applyUpdatedServiceProfile(key) {
  if (getSiteProfileKeyForCurrentTab() !== key) return;
  if (serviceAudioProfiles[key].enabled) {
    activePlatformProfileKey = key;
    applyAudioStateToMainControls(serviceAudioProfiles[key]);
  } else if (activePlatformProfileKey === key) {
    activateServiceProfileForCurrentTab();
  }
  if (currentTabHasCapture()) {
    const applied = await sendVolume(Number(slider.value));
    if (!applied) showStatus(t('serviceProfileSavedPendingAudio'));
  }
}

// EN: Enables/disables one site profile, persists the choice, and rolls back on save failure.
// RU: Включает/выключает профиль сайта, сохраняет выбор и откатывает его при ошибке записи.
// UK: Вмикає/вимикає профіль сайту, зберігає вибір і відкочує його в разі помилки запису.
async function setServiceProfileEnabled(key, enabled) {
  const previousProfile = { ...serviceAudioProfiles[key] };
  const previousConfigured = serviceAudioProfileConfigured[key];
  const wasEnabled = previousProfile.enabled;
  if (enabled && !serviceAudioProfileConfigured[key]) seedServiceProfileFromGlobal(key);
  serviceAudioProfiles[key].enabled = enabled === true;
  try {
    await persistActiveServiceProfile(key);
    if (getSiteProfileKeyForCurrentTab() === key) {
      activateServiceProfileForCurrentTab();
      if (currentTabHasCapture() && wasEnabled !== serviceAudioProfiles[key].enabled) {
        const applied = await sendVolume(Number(slider.value));
        if (!applied) showStatus(t('serviceProfileSavedPendingAudio'));
      }
    }
  } catch (error) {
    // If saving the enable switch fails, restore the entire profile and its setup flag.
    // Если не удалось сохранить переключатель, восстанавливаем весь профиль и флаг его настройки.
    // Якщо не вдалося зберегти перемикач, відновлюємо весь профіль і прапорець його налаштування.
    serviceAudioProfiles[key] = previousProfile;
    serviceAudioProfileConfigured[key] = previousConfigured;
    syncServiceProfileUI();
    if (getSiteProfileKeyForCurrentTab() === key) activateServiceProfileForCurrentTab();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Updates one profile field, refreshes its value label, and saves the profile.
// RU: Обновляет одно поле профиля, подпись значения и сохраняет профиль.
// UK: Оновлює одне поле профілю, підпис значення та зберігає профіль.
async function updateServiceProfileField(key, field, target) {
  const controls = SERVICE_PROFILE_CONTROLS[key];
  const previousProfile = { ...serviceAudioProfiles[key] };
  const previousConfigured = serviceAudioProfileConfigured[key];
  if (!serviceAudioProfileConfigured[key]) seedServiceProfileFromGlobal(key);
  const profile = serviceAudioProfiles[key];
  if (field === 'volume') profile.volume = Math.min(6, Math.max(0, Number(target.value) / 100));
  else if (field === 'bassBoostDb') profile.bassBoostDb = Math.min(12, Math.max(0, Number.parseInt(target.value, 10) || 0));
  else if (field === 'voiceBoostDb') profile.voiceBoostDb = Math.min(8, Math.max(0, Number.parseInt(target.value, 10) || 0));
  else if (field in profile && typeof profile[field] === 'boolean') profile[field] = target.checked === true;
  // Keep current profile slider outputs responsive while dragging; save on change.
  // Во время перетаскивания обновляем цифры сразу, а изменения сохраняем по завершении.
  // Під час перетягування одразу оновлюємо значення, а зміни зберігаємо після завершення.
  if (controls.volumeValue) controls.volumeValue.textContent = `${Math.round(profile.volume * 100)}%`;
  if (controls.bassDbValue) controls.bassDbValue.textContent = `${profile.bassBoostDb} dB`;
  if (controls.voiceDbValue) controls.voiceDbValue.textContent = `${profile.voiceBoostDb} dB`;
  try {
    await persistActiveServiceProfile(key);
    await applyUpdatedServiceProfile(key);
  } catch (error) {
    // Revert in-memory edits if persistence fails; never show unsaved values as saved.
    // При ошибке сохранения возвращаем прежние значения, чтобы интерфейс не показывал несохранённые настройки.
    // Якщо збереження не вдалося, повертаємо попередні значення, щоб не показувати незбережені налаштування.
    serviceAudioProfiles[key] = previousProfile;
    serviceAudioProfileConfigured[key] = previousConfigured;
    syncServiceProfileUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Connects YouTube/Spotify settings controls to their persistence handlers.
// RU: Связывает элементы настроек YouTube/Spotify с обработчиками сохранения.
// UK: Пов’язує елементи налаштувань YouTube/Spotify з обробниками збереження.
function bindServiceProfileControls() {
  for (const key of SERVICE_PROFILE_KEYS) {
    const controls = SERVICE_PROFILE_CONTROLS[key];
    if (controls.enabled) controls.enabled.addEventListener('change', (event) => { void setServiceProfileEnabled(key, event.target.checked); });
    bindQuickSettingToggle(controls.quickEnabled, (enabled) => setServiceProfileEnabled(key, enabled));
    const bindings = [
      [controls.volume, 'volume'], [controls.bassEnabled, 'bassBoostEnabled'], [controls.bassDb, 'bassBoostDb'],
      [controls.voiceEnabled, 'voiceBoostEnabled'], [controls.voiceDb, 'voiceBoostDb'],
      [controls.limiter, 'peakLimiterEnabled'], [controls.night, 'nightModeEnabled']
    ];
    bindings.forEach(([control, field]) => {
      if (!control) return;
      if (control.type === 'range') {
        control.addEventListener('input', () => {
          if (field === 'volume') controls.volumeValue.textContent = `${Number.parseInt(control.value, 10)}%`;
          if (field === 'bassBoostDb') controls.bassDbValue.textContent = `${control.value} dB`;
          if (field === 'voiceBoostDb') controls.voiceDbValue.textContent = `${control.value} dB`;
        });
      }
      control.addEventListener('change', (event) => { void updateServiceProfileField(key, field, event.target); });
    });
  }
}

// Prevent user input from racing initial storage reads or tab-capture startup.
// EN: Enables preference controls only after settings have loaded safely.
// RU: Разрешает изменение настроек только после безопасной загрузки параметров.
// UK: Дозволяє змінювати налаштування лише після безпечного завантаження параметрів.
function setSettingsPreferencesReady(ready) {
  const preferenceControls = [
    ...uiModeButtons, showUiModeSelectorToggle, uiModeSelectorDisclosure, languageSelect, themeSelect, rgbGlowToggle, showScrollbarToggle, settingsBassModeStatusToggle, settingsVoiceModeStatusToggle,
    visualizerSettingsDisclosure, visualizerStyleSelect, visualizerPaletteSelect, holidayVisualizerModeToggle, visualizerGlowToggle, visualizerPeakHoldToggle,
    spectrogramGridToggle, spectrogramSmoothingToggle, spectrogramGlowToggle,
    ...Object.values(visualizerMeterToggles), visualizerSensitivitySlider, visualizerBandsSelect, spectrogramPaletteSelect,
    spectrogramDurationSelect, visualizerAnimationToggle,
    showFrequencyVisualizerToggle, showSpectrogramToggle, showVisualizerEffectButtonsToggle, showSpectrogramEffectButtonsToggle,
    showBassBoostPanelToggle, showVoiceBoostPanelToggle, hideInactiveEffectsToggle, showClippingWarningToggle, showLimiterOffWarningToggle, showAllMessagesToggle, showCaptureStatusIndicatorToggle, screenshotToolsEnabledToggle, showQuickSettingsToggle, quickSettingsExpandToggle, mainDashboardExpandToggle, showMediaControlsToggle, mediaControlsExpandToggle, graphicEqEnabledToggle, ...graphicEqBandInputs, autoGenreEnabledToggle,
    quickAutoGenreToggle, quickRgbGlowToggle, quickYoutubeProfileToggle, quickSpotifyProfileToggle, ...getServiceProfileControlsList(),
    energySavingToggle, energySavingModeSelect, compressorToggle, quickCompressorToggle, compressorStrengthSlider, compressorModeSelect,
    ...Object.values(compressorManualControls).map(([input]) => input), protectionModeSelect, peakLimiterModeSelect,
    ...Object.values(peakLimiterManualControls).map(([input]) => input), loudnessNormalizationEnabledToggle, loudnessNormalizationModeSelect,
    loudnessNormalizationTargetSlider, loudnessNormalizationMaxGainSlider, parametricEqPreampSlider,
    stereoWidthSlider, crossfeedToggle, crossfeedAmountSlider, bassEnhancerToggle, bassEnhancerAmountSlider, spatialToggle, spatialAmountSlider, spatialEffectsModeSelect,
    deviceCalibrationModeSelect, deviceTuningModeSelect, deviceTuningHeadphonesBtn, deviceTuningSpeakersBtn, deviceTuningStrengthSlider, deviceTuningDetectButton, deviceCalibrationImportBtn, deviceCalibrationExportBtn, deviceCalibrationTargetCurveSelect, audioOutputChooseBtn, audioOutputDeviceSelect, audioOutputDefaultBtn, bassToneModeSelect, voiceToneModeSelect, voiceDeEsserSlider, voiceCompressionSlider, voiceDetectorSensitivitySlider, voiceDeEsserEnabledToggle, voiceCompressionEnabledToggle, voiceDetectorEnabledToggle, voiceDynamicsModeSelect, processedOutputBoostSlider, processedOutputBoostModeSelect, processedOutputBoostResetBtn
  ];
  preferenceControls.forEach((control) => {
    if (control) control.disabled = !ready;
  });
  settingsPreferencesReady = ready;
  if (holidayVisualizerModeToggle) holidayVisualizerModeToggle.disabled = !SEASONAL_FEATURES_BUILD_ENABLED || !ready;
  if (ready) {
    chrome.runtime.sendMessage({ type: 'METER_ANALYSIS_SETTINGS', flags: { ...visualizerMeterVisibility } }).catch((error) => {
      console.debug('Meter analysis options will be applied on next capture:', error?.message || error);
    });
  }
  // Persistent audio options are configuration controls, not live-only transport controls.
  // Let users choose them before starting capture; the selection is saved for next time.
  updateBassUI();
  updateVoiceUI();
  updateBoostModeValueLabelsUI();
  updateScrollbarVisibilityUI();
  updateUiModeSelectorVisibilityUI();
  updateScreenshotToolsUI();
  updateProtectionUI();
  updateDeviceTuningUI();
  updateParametricEqUI();
  updateProfessionalDspUI();
  updateNightModeUI();
  updateCompressorUI();
  updateEnergySavingUI();
  syncServiceProfileUI();
  updateProcessedOutputBoostUI();
  updateTrackProfileCardUI();
}


// EN: Updates the device-voicing controls and the current calibration-helper status.
// RU: Обновляет настройки коррекции устройства и статус помощника калибровки.
// UK: Оновлює налаштування корекції пристрою та стан помічника калібрування.
function updateDeviceTuningUI() {
  updateAudioOutputDeviceUI();
  if (deviceTuningModeSelect) {
    // The profile list remains selectable in AUTO. Choosing Headphones or Speakers
    // explicitly switches the calibration mode to MANUAL in setDeviceTuningMode().
    deviceTuningModeSelect.value = ['auto', 'headphones', 'speakers', 'neutral', 'custom'].includes(deviceTuningMode) ? deviceTuningMode : 'auto';
    deviceTuningModeSelect.disabled = !settingsPreferencesReady;
  }
  if (deviceCalibrationModeSelect) {
    deviceCalibrationModeSelect.value = advancedControlModes.deviceCalibrationMode;
    deviceCalibrationModeSelect.disabled = !settingsPreferencesReady;
  }
  if (deviceTuningHeadphonesBtn) {
    const headphonesSelected = advancedControlModes.deviceCalibrationMode === 'manual' && deviceTuningMode === 'headphones';
    deviceTuningHeadphonesBtn.disabled = !settingsPreferencesReady;
    deviceTuningHeadphonesBtn.classList.toggle('is-selected', headphonesSelected);
    deviceTuningHeadphonesBtn.setAttribute('aria-pressed', String(headphonesSelected));
    deviceTuningHeadphonesBtn.setAttribute('aria-label', t('deviceTuningHeadphonesQuickButton'));
    deviceTuningHeadphonesBtn.title = t('deviceTuningHeadphonesQuickButton');
  }
  if (deviceTuningSpeakersBtn) {
    const speakersSelected = advancedControlModes.deviceCalibrationMode === 'manual' && deviceTuningMode === 'speakers';
    deviceTuningSpeakersBtn.disabled = !settingsPreferencesReady;
    deviceTuningSpeakersBtn.classList.toggle('is-selected', speakersSelected);
    deviceTuningSpeakersBtn.setAttribute('aria-pressed', String(speakersSelected));
    deviceTuningSpeakersBtn.setAttribute('aria-label', t('deviceTuningSpeakersQuickButton'));
    deviceTuningSpeakersBtn.title = t('deviceTuningSpeakersQuickButton');
  }
  if (deviceTuningStrengthSlider) {
    deviceTuningStrengthSlider.value = String(deviceTuningStrength);
    deviceTuningStrengthSlider.disabled = !settingsPreferencesReady || deviceTuningProfile === 'neutral' || (deviceTuningProfile === 'custom' && !deviceCalibrationProfile);
  }
  if (deviceTuningStrengthValue) deviceTuningStrengthValue.textContent = t('deviceTuningStrengthValue', { value: deviceTuningStrength });
  if (deviceTuningDetectButton) {
    deviceTuningDetectButton.disabled = !settingsPreferencesReady || deviceTuningDetectionInProgress || advancedControlModes.deviceCalibrationMode !== 'auto' || deviceTuningMode === 'custom';
    deviceTuningDetectButton.setAttribute('aria-busy', String(deviceTuningDetectionInProgress));
  }
  if (deviceCalibrationImportBtn) deviceCalibrationImportBtn.disabled = !settingsPreferencesReady;
  if (deviceCalibrationTargetCurveSelect) {
    deviceCalibrationTargetCurveSelect.value = ['flat', 'warm', 'bright'].includes(deviceCalibrationTargetCurve) ? deviceCalibrationTargetCurve : 'flat';
    deviceCalibrationTargetCurveSelect.disabled = !settingsPreferencesReady;
  }
  if (deviceCalibrationQuality) {
    const quality = deviceCalibrationProfile && deviceCalibrationProfile.measurementQuality;
    if (quality) {
      const labelKey = quality.qualityLabel === 'good' ? 'deviceCalibrationQualityGood' : quality.qualityLabel === 'fair' ? 'deviceCalibrationQualityFair' : 'deviceCalibrationQualityLimited';
      deviceCalibrationQuality.textContent = t('deviceCalibrationQualitySummary', {
        quality: t(labelKey), points: deviceCalibrationProfile.measurementPointCount || 0,
        rmse: quality.fitRmseDb.toFixed(2), noise: quality.noiseSigmaDb.toFixed(2),
        error: (Number.isFinite(quality.estimatedErrorDb) ? quality.estimatedErrorDb : Math.hypot(quality.fitRmseDb, quality.noiseSigmaDb)).toFixed(2),
        outliers: quality.outlierCount, coverage: quality.coverageOctaves.toFixed(1)
      });
    } else {
      deviceCalibrationQuality.textContent = deviceCalibrationProfile ? t('deviceCalibrationQualityNoStats') : t('deviceCalibrationQualityNoData');
    }
  }
  if (deviceCalibrationExportBtn) deviceCalibrationExportBtn.disabled = !settingsPreferencesReady || !deviceCalibrationProfile;
  if (deviceTuningStatus) {
    const baseStatus = t(deviceTuningStatusKey, deviceTuningStatusValues);
    const profileSuffix = deviceCalibrationProfile ? t('deviceCalibrationLoaded', { name: deviceCalibrationProfile.name, filters: deviceCalibrationProfile.filters.length, preamp: Number(deviceCalibrationProfile.preampDb || 0).toFixed(1) }) : t('deviceCalibrationNotLoaded');
    deviceTuningStatus.textContent = `${baseStatus} ${profileSuffix}`.trim();
    deviceTuningStatus.dataset.state = deviceTuningDetectionInProgress ? 'detecting' : (['deviceTuningDetectionTimeout', 'deviceTuningDetectionFailed'].includes(deviceTuningStatusKey) ? 'warning' : 'idle');
    deviceTuningStatus.setAttribute('aria-busy', String(deviceTuningDetectionInProgress));
  }
}

// EN: Shows native output selection where available, or Edge's permission-filtered device list.
// RU: Показывает системный выбор аудиовыхода или доступный Edge список разрешённых выходов.
// UK: Показує системний вибір аудіовиходу або доступний Edge список дозволених виходів.
function updateAudioOutputDeviceUI() {
  const selectedLabel = audioOutputDevice.deviceId === 'default'
    ? t('audioOutputSystemDefault')
    : (audioOutputDevice.label || t('audioOutputDeviceLabel'));
  if (audioOutputCurrentDevice) audioOutputCurrentDevice.textContent = selectedLabel;
  if (audioOutputStatus) audioOutputStatus.textContent = t(audioOutputStatusKey, audioOutputStatusValues);

  const mediaDevices = navigator.mediaDevices;
  const nativeChooserSupported = Boolean(mediaDevices && typeof mediaDevices.selectAudioOutput === 'function');
  const enumeratorSupported = Boolean(mediaDevices && typeof mediaDevices.enumerateDevices === 'function');
  const canChooseOutput = audioOutputApplySupported && (nativeChooserSupported || enumeratorSupported);
  if (audioOutputChooseBtn) {
    audioOutputChooseBtn.disabled = !settingsPreferencesReady || !canChooseOutput;
    audioOutputChooseBtn.textContent = nativeChooserSupported
      ? t('audioOutputChooseButton')
      : t('audioOutputRefreshButton');
    audioOutputChooseBtn.title = canChooseOutput ? '' : t('audioOutputUnsupported');
  }
  if (audioOutputDeviceSelect) {
    const hasSelectableOutputs = !nativeChooserSupported && enumeratedAudioOutputDevices.some((item) => item.deviceId !== 'default');
    audioOutputDeviceSelect.hidden = !hasSelectableOutputs;
    audioOutputDeviceSelect.disabled = !settingsPreferencesReady || !hasSelectableOutputs;
    if (hasSelectableOutputs) {
      const hasCurrentOption = enumeratedAudioOutputDevices.some((item) => item.deviceId === audioOutputDevice.deviceId);
      audioOutputDeviceSelect.value = hasCurrentOption ? audioOutputDevice.deviceId : 'default';
    }
  }
  if (audioOutputDefaultBtn) audioOutputDefaultBtn.disabled = !settingsPreferencesReady || audioOutputDevice.deviceId === 'default';
}

function getCurrentDeviceTuningSnapshot() {
  return {
    mode: deviceTuningMode,
    profile: deviceTuningProfile,
    strength: deviceTuningStrength,
    calibrationProfile: deviceCalibrationProfile ? VCPDeviceCalibration.normalizeProfile(deviceCalibrationProfile) : null
  };
}

function makeDeviceProfileStoreWithCurrent() {
  const next = { ...audioDeviceProfiles };
  const deviceId = audioOutputDevice.deviceId || 'default';
  const tuning = VCPAudioDeviceProfiles.normalizeTuningProfile(getCurrentDeviceTuningSnapshot());
  if (!tuning) return VCPAudioDeviceProfiles.normalizeProfileStore(next);
  next[deviceId] = { ...tuning, label: audioOutputDevice.label || '', updatedAt: Date.now() };
  return VCPAudioDeviceProfiles.normalizeProfileStore(next, 16);
}

async function persistActiveDeviceTuningProfile() {
  audioDeviceProfiles = makeDeviceProfileStoreWithCurrent();
  await writeLocalSettings({ audioDeviceProfiles });
}

function applyStoredDeviceTuningProfile(deviceId, label = '') {
  const saved = audioDeviceProfiles[deviceId];
  if (saved) {
    deviceTuningMode = saved.mode;
    advancedControlModes = VCPManualAutoControls.withDeviceCalibrationSelection(advancedControlModes, saved.mode);
    deviceTuningProfile = saved.profile;
    deviceTuningStrength = saved.strength;
    deviceCalibrationProfile = saved.calibrationProfile ? VCPDeviceCalibration.normalizeProfile(saved.calibrationProfile) : null;
    deviceTuningStatusKey = deviceTuningMode === 'custom' ? 'deviceCalibrationActive'
      : deviceTuningProfile === 'headphones' ? 'deviceTuningManualHeadphones'
      : deviceTuningProfile === 'speakers' ? 'deviceTuningManualSpeakers'
      : 'deviceTuningNeutralStatus';
    return true;
  }
  // A user-selected MANUAL profile remains in force for an unconfigured new output.
  // AUTO is used only when the global calibration mode is AUTO.
  if (advancedControlModes.deviceCalibrationMode === 'manual') {
    deviceTuningMode = ['headphones', 'speakers', 'neutral', 'custom'].includes(deviceTuningMode) ? deviceTuningMode : 'neutral';
    deviceTuningProfile = deviceTuningMode;
    deviceTuningStatusKey = deviceTuningMode === 'custom' ? 'deviceCalibrationActive'
      : deviceTuningMode === 'headphones' ? 'deviceTuningManualHeadphones'
      : deviceTuningMode === 'speakers' ? 'deviceTuningManualSpeakers' : 'deviceTuningNeutralStatus';
    return false;
  }
  const inferred = VCPAudioDeviceProfiles.classifyOutputLabel(label);
  deviceTuningMode = 'auto';
  advancedControlModes = VCPManualAutoControls.withDeviceCalibrationSelection(advancedControlModes, 'auto');
  deviceTuningProfile = inferred;
  deviceTuningStrength = 50;
  deviceCalibrationProfile = null;
  deviceTuningStatusKey = inferred === 'headphones' ? 'deviceTuningAutoDetectedHeadphones'
    : inferred === 'speakers' ? 'deviceTuningAutoDetectedSpeakers' : 'deviceTuningAutoUnknown';
  return false;
}

async function sendAudioOutputSelection() {
  const response = await chrome.runtime.sendMessage({
    type: 'SET_AUDIO_OUTPUT_DEVICE',
    deviceId: audioOutputDevice.deviceId,
    label: audioOutputDevice.label || ''
  });
  if (!response || response.success !== true) throw new Error(response?.error || 'Audio output could not be applied.');
  if (audioOutputDevice.deviceId !== 'default' && !audioOutputApplySupported) response.supported = false;
  return response;
}

let audioOutputEnumerationPromise = null;
let lastAudioOutputEnumerationFailureAt = 0;
let lastAudioOutputEnumerationFailureName = '';

function enumerateAudioOutputsWithTimeout(timeoutMs = 700) {
  const mediaDevices = navigator.mediaDevices;
  if (!mediaDevices || typeof mediaDevices.enumerateDevices !== 'function') {
    const error = new Error('Audio output enumeration is unavailable.');
    error.name = 'NotSupportedError';
    return Promise.reject(error);
  }
  // Merge initialization, device-change and user refresh calls into one request.
  if (audioOutputEnumerationPromise) return audioOutputEnumerationPromise;

  let timeoutId = 0;
  const timeout = new Promise((_, reject) => {
    timeoutId = window.setTimeout(() => {
      const error = new Error('Audio output enumeration timed out.');
      error.name = 'TimeoutError';
      reject(error);
    }, Math.max(300, Math.min(2500, Number(timeoutMs) || 700)));
  });
  const request = Promise.race([
    Promise.resolve().then(() => mediaDevices.enumerateDevices()),
    timeout
  ]).then((outputs) => {
    const safeOutputs = Array.isArray(outputs) ? outputs : [];
    lastEnumeratedAudioOutputs = safeOutputs;
    lastAudioOutputEnumerationAt = Date.now();
    lastAudioOutputEnumerationFailureAt = 0;
    lastAudioOutputEnumerationFailureName = '';
    return safeOutputs;
  }).catch((error) => {
    lastAudioOutputEnumerationFailureAt = Date.now();
    lastAudioOutputEnumerationFailureName = error?.name || 'Error';
    throw error;
  }).finally(() => {
    if (timeoutId) window.clearTimeout(timeoutId);
  });
  const sharedRequest = request.finally(() => {
    if (audioOutputEnumerationPromise === sharedRequest) audioOutputEnumerationPromise = null;
  });
  audioOutputEnumerationPromise = sharedRequest;
  return sharedRequest;
}

function normalizeEnumeratedAudioOutputs(outputs) {
  const result = [{ deviceId: 'default', label: t('audioOutputSystemDefault') }];
  const seen = new Set(['default']);
  for (const device of Array.isArray(outputs) ? outputs : []) {
    if (!device || device.kind !== 'audiooutput' || typeof device.deviceId !== 'string' ||
        !device.deviceId || device.deviceId.length > 512 || seen.has(device.deviceId)) continue;
    seen.add(device.deviceId);
    result.push({
      deviceId: device.deviceId,
      label: typeof device.label === 'string' && device.label.trim()
        ? device.label.trim().slice(0, 120)
        : t('audioOutputUnnamedDevice', { index: result.length })
    });
    if (result.length >= 33) break;
  }
  return result;
}

function fillAudioOutputDeviceSelect() {
  if (!audioOutputDeviceSelect) return;
  audioOutputDeviceSelect.replaceChildren();
  for (const device of enumeratedAudioOutputDevices) {
    const option = document.createElement('option');
    option.value = device.deviceId;
    option.textContent = device.label;
    audioOutputDeviceSelect.append(option);
  }
  const selected = enumeratedAudioOutputDevices.some((item) => item.deviceId === audioOutputDevice.deviceId)
    ? audioOutputDevice.deviceId : 'default';
  audioOutputDeviceSelect.value = selected;
}

async function applySelectedAudioOutputDevice(selected) {
  if (!selected || selected.kind && selected.kind !== 'audiooutput' ||
      typeof selected.deviceId !== 'string' || !selected.deviceId || selected.deviceId.length > 512) {
    throw new Error('Invalid audio output device selection.');
  }
  const previousDevice = { ...audioOutputDevice };
  const previousTuning = {
    deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile,
    advancedControlModes: VCPManualAutoControls.normalize(advancedControlModes),
    deviceTuningStatusKey, deviceTuningStatusValues: { ...deviceTuningStatusValues }
  };
  try {
    if (audioOutputDevice.deviceId !== selected.deviceId) await persistActiveDeviceTuningProfile();
    audioOutputDevice = VCPAudioDeviceProfiles.normalizeSelectedOutput({ deviceId: selected.deviceId, label: selected.label });
    const restored = applyStoredDeviceTuningProfile(audioOutputDevice.deviceId, audioOutputDevice.label);
    await writeLocalSettings({ audioOutputDevice, advancedControlModes, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile });
    const response = await sendAudioOutputSelection();
    await persistActiveDeviceTuningProfile();
    updateDeviceTuningUI();
    if (currentTabHasCapture()) await sendVolume(Number.parseInt(slider.value, 10));
    audioOutputStatusKey = response.supported === false ? 'audioOutputUnsupported'
      : (response.fallback
        ? (response.errorName === 'NotAllowedError' ? 'audioOutputPermissionError' : 'audioOutputUnavailable')
        : response.applied ? 'audioOutputApplied' : 'audioOutputSavedPending');
    audioOutputStatusValues = { device: audioOutputDevice.label || t('audioOutputSystemDefault') };
    updateAudioOutputDeviceUI();
    if (response.fallback || response.supported === false) {
      showStatus(t(audioOutputStatusKey), true);
    } else {
      showStatus(t(restored ? 'audioOutputProfileRestored' : 'audioOutputProfileCreated'));
    }
    return response;
  } catch (error) {
    audioOutputDevice = previousDevice;
    deviceTuningMode = previousTuning.deviceTuningMode;
    deviceTuningProfile = previousTuning.deviceTuningProfile;
    deviceTuningStrength = previousTuning.deviceTuningStrength;
    deviceCalibrationProfile = previousTuning.deviceCalibrationProfile;
    advancedControlModes = previousTuning.advancedControlModes;
    globalAudioSettings.advancedControlModes = VCPManualAutoControls.normalize(advancedControlModes);
    deviceTuningStatusKey = previousTuning.deviceTuningStatusKey;
    deviceTuningStatusValues = previousTuning.deviceTuningStatusValues;
    await writeLocalSettings({
      audioOutputDevice: previousDevice,
      advancedControlModes, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile
    }).catch(() => {});
    updateDeviceTuningUI();
    throw error;
  }
}

async function chooseAudioOutputDevice() {
  const mediaDevices = navigator.mediaDevices;
  if (!mediaDevices || !audioOutputApplySupported || typeof mediaDevices.enumerateDevices !== 'function') {
    audioOutputStatusKey = 'audioOutputUnsupported';
    updateAudioOutputDeviceUI();
    return;
  }
  try {
    audioOutputStatusKey = 'audioOutputSelecting';
    updateAudioOutputDeviceUI();

    // Use the native picker when the browser implements it (and only from this user gesture).
    if (typeof mediaDevices.selectAudioOutput === 'function') {
      const selected = await mediaDevices.selectAudioOutput();
      enumeratedAudioOutputDevices = [];
      await applySelectedAudioOutputDevice(selected);
      return;
    }

    // Microsoft Edge fallback: enumerate only outputs already exposed to this extension origin.
    // No microphone permission is requested. Some Edge builds expose only the system default.
    const outputs = await enumerateAudioOutputsWithTimeout(2200);
    enumeratedAudioOutputDevices = normalizeEnumeratedAudioOutputs(outputs);
    const hasNonDefaultOutputs = enumeratedAudioOutputDevices.some((item) => item.deviceId !== 'default');
    if (!hasNonDefaultOutputs) {
      enumeratedAudioOutputDevices = [];
      audioOutputStatusKey = 'audioOutputNoAdditionalDevices';
      updateAudioOutputDeviceUI();
      return;
    }
    fillAudioOutputDeviceSelect();
    audioOutputStatusKey = 'audioOutputListReady';
    audioOutputStatusValues = {};
    updateAudioOutputDeviceUI();
  } catch (error) {
    audioOutputStatusKey = error && ['NotAllowedError', 'AbortError', 'InvalidStateError'].includes(error.name)
      ? 'audioOutputPermissionError' : 'audioOutputUnsupported';
    updateAudioOutputDeviceUI();
    if (error && error.name !== 'NotAllowedError' && error.name !== 'AbortError') {
      console.warn('Audio output enumeration failed:', error?.message || error);
    }
  }
}

async function applyEnumeratedAudioOutputDevice(deviceId) {
  const selected = enumeratedAudioOutputDevices.find((item) => item.deviceId === deviceId);
  if (!selected) {
    audioOutputStatusKey = 'audioOutputNoAdditionalDevices';
    updateAudioOutputDeviceUI();
    return;
  }
  try {
    await applySelectedAudioOutputDevice({ ...selected, kind: 'audiooutput' });
  } catch (error) {
    audioOutputStatusKey = error && error.name === 'NotAllowedError'
      ? 'audioOutputPermissionError' : 'audioOutputApplyFailed';
    updateAudioOutputDeviceUI();
    showStatus(t('audioOutputApplyFailed'), true);
  }
}

async function useSystemDefaultAudioOutput() {
  if (audioOutputDevice.deviceId === 'default') return;
  const previousDevice = { ...audioOutputDevice };
  const previousTuning = {
    deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile,
    advancedControlModes: VCPManualAutoControls.normalize(advancedControlModes),
    deviceTuningStatusKey, deviceTuningStatusValues: { ...deviceTuningStatusValues }
  };
  try {
    await persistActiveDeviceTuningProfile();
    const outputs = await enumerateAudioOutputsWithTimeout(2500).catch(() => []);
    const defaultOutput = outputs.find((item) => item.kind === 'audiooutput' && item.deviceId === 'default');
    audioOutputDevice = { deviceId: 'default', label: defaultOutput?.label || '' };
    const restored = applyStoredDeviceTuningProfile('default', audioOutputDevice.label);
    await writeLocalSettings({ audioOutputDevice, advancedControlModes, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile });
    const response = await sendAudioOutputSelection();
    await persistActiveDeviceTuningProfile();
    updateDeviceTuningUI();
    if (currentTabHasCapture()) await sendVolume(Number.parseInt(slider.value, 10));
    audioOutputStatusKey = response.supported === false ? 'audioOutputUnsupported' : (response.fallback ? 'audioOutputUnavailable' : response.applied ? 'audioOutputApplied' : 'audioOutputSavedPending');
    audioOutputStatusValues = { device: audioOutputDevice.label || t('audioOutputSystemDefault') };
    updateAudioOutputDeviceUI();
    showStatus(t(restored ? 'audioOutputProfileRestored' : 'audioOutputProfileCreated'));
  } catch (error) {
    audioOutputDevice = previousDevice;
    deviceTuningMode = previousTuning.deviceTuningMode;
    deviceTuningProfile = previousTuning.deviceTuningProfile;
    deviceTuningStrength = previousTuning.deviceTuningStrength;
    deviceCalibrationProfile = previousTuning.deviceCalibrationProfile;
    advancedControlModes = previousTuning.advancedControlModes;
    globalAudioSettings.advancedControlModes = VCPManualAutoControls.normalize(advancedControlModes);
    deviceTuningStatusKey = previousTuning.deviceTuningStatusKey;
    deviceTuningStatusValues = previousTuning.deviceTuningStatusValues;
    await writeLocalSettings({
      audioOutputDevice: previousDevice,
      advancedControlModes, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile
    }).catch(() => {});
    audioOutputStatusKey = 'audioOutputPermissionError';
    updateDeviceTuningUI();
    updateAudioOutputDeviceUI();
    showStatus(t('settingsSaveError'), true);
  }
}

async function refreshAudioOutputAvailability({ handleReconnect = false, restoreProfile = false } = {}) {
  const mediaDevices = navigator.mediaDevices;
  if (!mediaDevices || typeof mediaDevices.enumerateDevices !== 'function') {
    audioOutputConnected = audioOutputDevice.deviceId === 'default';
    updateAudioOutputDeviceUI();
    return { connected: audioOutputConnected, devices: [] };
  }
  try {
    const outputs = (await enumerateAudioOutputsWithTimeout()).filter((item) => item && item.kind === 'audiooutput');
    const selected = audioOutputDevice.deviceId === 'default'
      ? outputs.find((item) => item.deviceId === 'default')
      : outputs.find((item) => item.deviceId === audioOutputDevice.deviceId);
    const wasConnected = audioOutputConnected;
    const exposesNonDefaultOutputs = outputs.some((item) => item.deviceId && item.deviceId !== 'default');
    // If Edge exposes only the default output, a saved custom ID may be hidden by its permission model.
    // Do not misreport that as a disconnected device; offscreen will attempt the saved route at capture start.
    const visibilityLimited = audioOutputDevice.deviceId !== 'default' && !selected && !exposesNonDefaultOutputs;
    audioOutputConnected = audioOutputDevice.deviceId === 'default' || Boolean(selected);
    if (selected && selected.label) audioOutputDevice = { deviceId: selected.deviceId, label: selected.label.slice(0, 120) };
    if (visibilityLimited) {
      audioOutputStatusKey = 'audioOutputNotEnumerated';
      audioOutputStatusValues = {};
      if (restoreProfile) {
        const restored = applyStoredDeviceTuningProfile(audioOutputDevice.deviceId, audioOutputDevice.label);
        if (restored) {
          audioDeviceProfiles = makeDeviceProfileStoreWithCurrent();
          await writeLocalSettings({ advancedControlModes, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile, audioDeviceProfiles });
          updateDeviceTuningUI();
        }
      }
    } else if (!audioOutputConnected) {
      audioOutputStatusKey = 'audioOutputUnavailable';
      audioOutputStatusValues = {};
    } else {
      if ((restoreProfile || (handleReconnect && !wasConnected)) && audioOutputDevice.deviceId !== 'default') {
        const restored = applyStoredDeviceTuningProfile(audioOutputDevice.deviceId, audioOutputDevice.label);
        if (restored) {
          audioDeviceProfiles = makeDeviceProfileStoreWithCurrent();
          await writeLocalSettings({ advancedControlModes, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile, audioDeviceProfiles });
          updateDeviceTuningUI();
          if (currentTabHasCapture()) await sendVolume(Number.parseInt(slider.value, 10));
        }
      }
      if (handleReconnect && audioOutputDevice.deviceId !== 'default') {
      const response = await sendAudioOutputSelection().catch(() => null);
      if (response && response.success) {
        audioOutputStatusKey = response.supported === false ? 'audioOutputUnsupported' : (response.fallback ? 'audioOutputUnavailable' : response.applied ? 'audioOutputApplied' : 'audioOutputSavedPending');
        audioOutputStatusValues = { device: audioOutputDevice.label || t('audioOutputDeviceLabel') };
      }
      }
    }
    await writeLocalSettings({ audioOutputDevice });
    updateAudioOutputDeviceUI();
    return { connected: audioOutputConnected, devices: outputs, visibilityLimited };
  } catch (error) {
    console.debug('Could not enumerate audio outputs:', error?.message || error);
    audioOutputConnected = false;
    audioOutputStatusKey = 'audioOutputUnsupported';
    updateAudioOutputDeviceUI();
    return { connected: false, devices: [] };
  }
}

// EN: Detects a default output category from labels exposed by Chromium; it never requests microphone permission.
// RU: Определяет тип устройства по доступным Chromium названиям выходов; разрешение на микрофон не запрашивается.
// UK: Визначає тип пристрою за доступними Chromium назвами виходів; дозвіл на мікрофон не запитується.
function detectAudioOutputProfile({ applyAudio = true, persist = true, showProgress = false, timeoutMs = 700 } = {}) {
  if (advancedControlModes.deviceCalibrationMode === 'manual' && deviceTuningMode !== 'auto') {
    return Promise.resolve({ profile: deviceTuningProfile, label: audioOutputDevice.label || '', detected: false, reason: 'manual-mode' });
  }
  // devicechange, popup initialization and the manual Detect button can fire together.
  // Share one bounded request so concurrent calls cannot leave a permanent busy indicator.
  if (deviceTuningDetectionPromise) {
    if (showProgress) {
      deviceTuningDetectionInProgress = true;
      deviceTuningStatusKey = 'deviceTuningDetecting';
      deviceTuningStatusValues = {};
      updateDeviceTuningUI();
      return deviceTuningDetectionPromise.finally(() => {
        deviceTuningDetectionInProgress = false;
        updateDeviceTuningUI();
      });
    }
    return deviceTuningDetectionPromise;
  }

  // Passive startup/device-change detection is silent. The spinner is used only
  // for an explicit click on "Detect output device", never for hover or AUTO rendering.
  deviceTuningDetectionInProgress = showProgress === true;
  if (showProgress) {
    deviceTuningStatusKey = 'deviceTuningDetecting';
    deviceTuningStatusValues = {};
  }
  updateDeviceTuningUI();

  const detectionTask = (async () => {
    let resolvedOutput;
    try {
      const cachedOutputs = Array.isArray(lastEnumeratedAudioOutputs) && Date.now() - lastAudioOutputEnumerationAt <= 8000
        ? lastEnumeratedAudioOutputs : null;
      // Avoid immediately retrying an enumeration that just timed out during startup.
      // A user-initiated Detect click may bypass this cooldown and try again.
      if (!showProgress && !cachedOutputs && lastAudioOutputEnumerationFailureAt && Date.now() - lastAudioOutputEnumerationFailureAt < 5000) {
        const recentError = new Error('Recent audio-output enumeration failed.');
        recentError.name = lastAudioOutputEnumerationFailureName || 'NotReadableError';
        throw recentError;
      }
      const outputs = cachedOutputs || await enumerateAudioOutputsWithTimeout(timeoutMs);
      resolvedOutput = VCPAudioDeviceProfiles.resolveOutputProfile(outputs, audioOutputDevice.deviceId);
    } catch (error) {
      console.debug('Could not read the default audio output label:', error?.message || error);
      deviceTuningStatusKey = error?.name === 'TimeoutError' ? 'deviceTuningDetectionTimeout' : 'deviceTuningDetectionFailed';
      deviceTuningStatusValues = {};
      updateDeviceTuningUI();
      return { profile: deviceTuningProfile, label: audioOutputDevice.label || '', detected: false, reason: error?.name || 'error' };
    }

    const detectedProfile = resolvedOutput.profile;
    const deviceLabel = resolvedOutput.label;
    if (resolvedOutput.deviceId) audioOutputDevice = { deviceId: resolvedOutput.deviceId, label: deviceLabel };
    if (deviceTuningMode !== 'custom') deviceTuningProfile = detectedProfile;

    if (deviceTuningMode === 'custom') {
      deviceTuningStatusKey = 'deviceCalibrationActive';
      deviceTuningStatusValues = {};
    } else if (deviceLabel && detectedProfile === 'headphones') {
      deviceTuningStatusKey = 'deviceTuningAutoDetectedHeadphones';
      deviceTuningStatusValues = { device: deviceLabel };
    } else if (deviceLabel && detectedProfile === 'speakers') {
      deviceTuningStatusKey = 'deviceTuningAutoDetectedSpeakers';
      deviceTuningStatusValues = { device: deviceLabel };
    } else {
      deviceTuningStatusKey = 'deviceTuningAutoUnknown';
      deviceTuningStatusValues = {};
    }
    updateDeviceTuningUI();

    if (persist) {
      try {
        audioDeviceProfiles = makeDeviceProfileStoreWithCurrent();
        await writeLocalSettings({ advancedControlModes, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile, audioOutputDevice, audioDeviceProfiles });
      } catch (error) {
        console.warn('Could not persist the detected output profile:', error?.message || error);
      }
    }
    if (applyAudio && currentTabHasCapture()) {
      try {
        await sendVolume(Number.parseInt(slider.value, 10));
      } catch (error) {
        console.warn('Could not apply the detected output profile:', error?.message || error);
      }
    }
    return { profile: deviceTuningProfile, label: deviceLabel, detected: Boolean(deviceLabel), reason: resolvedOutput.reason };
  })();

  deviceTuningDetectionPromise = detectionTask.finally(() => {
    deviceTuningDetectionInProgress = false;
    deviceTuningDetectionPromise = null;
    updateDeviceTuningUI();
  });
  return deviceTuningDetectionPromise;
}

async function setDeviceTuningMode(nextMode) {
  if (!['auto', 'headphones', 'speakers', 'neutral', 'custom'].includes(nextMode)) return;
  if (nextMode === 'custom' && !deviceCalibrationProfile) {
    showStatus(t('deviceCalibrationImportFirst'), true);
    updateDeviceTuningUI();
    return;
  }
  const previous = { deviceTuningMode, deviceTuningProfile, deviceTuningStatusKey, deviceTuningStatusValues: { ...deviceTuningStatusValues }, advancedControlModes: VCPManualAutoControls.normalize(advancedControlModes) };
  deviceTuningMode = nextMode;
  advancedControlModes = VCPManualAutoControls.withDeviceCalibrationSelection(advancedControlModes, nextMode);
  globalAudioSettings.advancedControlModes = VCPManualAutoControls.normalize(advancedControlModes);
  if (nextMode === 'auto') {
    const inferred = VCPAudioDeviceProfiles.classifyOutputLabel(audioOutputDevice.label);
    deviceTuningProfile = inferred;
    deviceTuningStatusKey = inferred === 'headphones' ? 'deviceTuningAutoDetectedHeadphones'
      : inferred === 'speakers' ? 'deviceTuningAutoDetectedSpeakers' : 'deviceTuningAutoUnknown';
    deviceTuningStatusValues = audioOutputDevice.label ? { device: audioOutputDevice.label } : {};
  } else {
    deviceTuningProfile = nextMode;
    deviceTuningStatusKey = nextMode === 'headphones' ? 'deviceTuningManualHeadphones' : nextMode === 'speakers' ? 'deviceTuningManualSpeakers' : nextMode === 'custom' ? 'deviceCalibrationActive' : 'deviceTuningNeutralStatus';
    deviceTuningStatusValues = {};
  }
  updateDeviceTuningUI();
  updateAdvancedControlModesUI();
  try {
    audioDeviceProfiles = makeDeviceProfileStoreWithCurrent();
    await writeLocalSettings({ advancedControlModes, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile, audioDeviceProfiles });
    if (currentTabHasCapture()) await sendVolume(Number.parseInt(slider.value, 10));
    if (nextMode === 'auto') void detectAudioOutputProfile({ applyAudio: currentTabHasCapture(), persist: true, showProgress: false, timeoutMs: 700 });
    showStatus(t('deviceTuningSaved'));
  } catch (error) {
    deviceTuningMode = previous.deviceTuningMode;
    deviceTuningProfile = previous.deviceTuningProfile;
    deviceTuningStatusKey = previous.deviceTuningStatusKey;
    deviceTuningStatusValues = previous.deviceTuningStatusValues;
    advancedControlModes = previous.advancedControlModes;
    globalAudioSettings.advancedControlModes = VCPManualAutoControls.normalize(previous.advancedControlModes);
    updateDeviceTuningUI();
    updateAdvancedControlModesUI();
    showStatus(t('settingsSaveError'), true);
  }
}

async function saveDeviceTuningStrength(nextStrength) {
  if (!Number.isInteger(nextStrength) || nextStrength < 0 || nextStrength > 100) return;
  const previous = deviceTuningStrength;
  deviceTuningStrength = nextStrength;
  updateDeviceTuningUI();
  try {
    audioDeviceProfiles = makeDeviceProfileStoreWithCurrent();
    await writeLocalSettings({ advancedControlModes, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile, audioDeviceProfiles });
    if (currentTabHasCapture()) await sendVolume(Number.parseInt(slider.value, 10));
    showStatus(t('deviceTuningSaved'));
  } catch (error) {
    deviceTuningStrength = previous;
    updateDeviceTuningUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// Import measured device EQ data (VCP JSON or AutoEQ Parametric EQ text).
async function importDeviceCalibration(file) {
  if (!file) return;
  const previous = { deviceCalibrationProfile, deviceTuningMode, deviceTuningProfile, deviceTuningStatusKey, advancedControlModes: VCPManualAutoControls.normalize(advancedControlModes) };
  try {
    const captureStatus = await chrome.runtime.sendMessage({ type: 'GET_CAPTURE_STATUS' }).catch(() => null);
    const measuredSampleRate = captureStatus && captureStatus.success === true && captureStatus.active === true &&
      Number.isFinite(captureStatus.sampleRate) && captureStatus.sampleRate >= 8000 && captureStatus.sampleRate <= 384000
        ? captureStatus.sampleRate : undefined;
    const parsed = VCPDeviceCalibration.parse(await file.text(), {
      name: file.name,
      targetCurve: deviceCalibrationTargetCurve,
      ...(measuredSampleRate ? { sampleRate: measuredSampleRate } : {})
    });
    const importStats = parsed.importStats && Number.isInteger(parsed.importStats.imported) &&
      Number.isInteger(parsed.importStats.total) && Number.isInteger(parsed.importStats.skipped)
      ? parsed.importStats : null;
    deviceCalibrationProfile = VCPDeviceCalibration.normalizeProfile(parsed);
    if (!deviceCalibrationProfile) throw new Error('Imported calibration profile failed validation.');
    deviceTuningMode = 'custom';
    deviceTuningProfile = 'custom';
    advancedControlModes = VCPManualAutoControls.withDeviceCalibrationSelection(advancedControlModes, 'custom');
    globalAudioSettings.advancedControlModes = VCPManualAutoControls.normalize(advancedControlModes);
    deviceTuningStatusKey = 'deviceCalibrationActive';
    audioDeviceProfiles = makeDeviceProfileStoreWithCurrent();
    await writeLocalSettings({ advancedControlModes, deviceCalibrationProfile, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, audioDeviceProfiles });
    updateDeviceTuningUI();
    if (currentTabHasCapture()) await sendVolume(Number.parseInt(slider.value, 10));
    if (importStats) {
      showStatus(t('deviceCalibrationImportSummary', {
        name: deviceCalibrationProfile.name,
        imported: importStats.imported,
        total: importStats.total,
        skipped: importStats.skipped,
        skippedNarrowBoosts: importStats.skippedNarrowBoosts || 0,
        limitedBoosts: importStats.limitedBoosts || 0,
        preamp: Number(deviceCalibrationProfile.preampDb || 0).toFixed(1)
      }));
    } else {
      showStatus(t('deviceCalibrationImported', {
        name: deviceCalibrationProfile.name,
        filters: deviceCalibrationProfile.filters.length,
        preamp: Number(deviceCalibrationProfile.preampDb || 0).toFixed(1)
      }));
    }
  } catch (error) {
    deviceCalibrationProfile = previous.deviceCalibrationProfile;
    advancedControlModes = previous.advancedControlModes;
    globalAudioSettings.advancedControlModes = VCPManualAutoControls.normalize(advancedControlModes);
    deviceTuningMode = previous.deviceTuningMode;
    deviceTuningProfile = previous.deviceTuningProfile;
    deviceTuningStatusKey = previous.deviceTuningStatusKey;
    updateDeviceTuningUI();
    showStatus(t('deviceCalibrationImportError', { error: String(error?.message || error).slice(0, 180) }), true);
  } finally {
    if (deviceCalibrationFile) deviceCalibrationFile.value = '';
  }
}

function exportDeviceCalibration() {
  if (!deviceCalibrationProfile) return;
  let objectUrl = null;
  try {
    const blob = new Blob([VCPDeviceCalibration.toExport(deviceCalibrationProfile)], { type: 'application/json;charset=utf-8' });
    objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const safeName = deviceCalibrationProfile.name.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'device-calibration';
    anchor.href = objectUrl;
    anchor.download = `${safeName}.vcp-calibration.json`;
    anchor.click();
    showStatus(t('deviceCalibrationExported'));
  } catch (error) {
    showStatus(t('deviceCalibrationExportError'), true);
  } finally {
    if (objectUrl) setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

// EN: Reflects the saved energy-saving switch and mode in the UI.
// RU: Отображает сохранённый переключатель энергосбережения и выбранный режим.
// UK: Відображає збережений перемикач енергозбереження та вибраний режим.
function updateEnergySavingUI() {
  if (energySavingToggle) {
    energySavingToggle.checked = energySavingEnabled;
    energySavingToggle.disabled = !settingsPreferencesReady;
    energySavingToggle.setAttribute('aria-label', t('energySavingToggleLabel'));
  }
  if (energySavingModeSelect) {
    energySavingModeSelect.value = ENERGY_SAVING_MODES.includes(energySavingMode) ? energySavingMode : 'balanced';
    energySavingModeSelect.disabled = !settingsPreferencesReady || !energySavingEnabled;
    energySavingModeSelect.setAttribute('aria-label', t('energySavingModeLabel'));
  }
}

// EN: Returns the visualization sample interval for the active performance mode.
// RU: Возвращает интервал выборки визуализации для текущего режима производительности.
// UK: Повертає інтервал вибірки візуалізації для поточного режиму продуктивності.
function getEnergySavingSampleIntervalMs() {
  return getEnergySavingProfile().sampleIntervalMs;
}

// EN: Persists energy-saving choices and reconfigures visualization sampling.
// RU: Сохраняет параметры энергосбережения и перенастраивает частоту визуализации.
// UK: Зберігає параметри енергозбереження та переналаштовує частоту візуалізації.
async function setEnergySavingPreferences(enabled, mode) {
  if (typeof enabled !== 'boolean' || !ENERGY_SAVING_MODES.includes(mode)) return;
  const previous = { energySavingEnabled, energySavingMode };
  energySavingEnabled = enabled;
  energySavingMode = mode;
  updateEnergySavingUI();
  spectrogramState.maxRows = Math.max(1, Math.round((spectrogramDuration * 1000) / getEnergySavingProfile().sampleIntervalMs));
  if (spectrogramState.history.length > spectrogramState.maxRows) spectrogramState.history.length = spectrogramState.maxRows;
  resizeSpectrumCanvas();
  resizeSpectrogramCanvas();
  if (showFrequencyVisualizer && !visualizerAnimationEnabled) drawSpectrum(0, true);

  try {
    await writeLocalSettings({ energySavingEnabled, energySavingMode });
    const runtimeApplied = await persistVisualizerOptionsToBackground();
    if (!runtimeApplied && spectrumState.captureActive) throw new Error('Could not apply sampling interval');
    if (shouldRenderFrequencySpectrum() && spectrumState.captureActive) {
      stopSpectrumRendering();
      startSpectrumRendering();
    }
    showStatus(t(energySavingEnabled ? 'energySavingEnabledStatus' : 'energySavingDisabledStatus'));
  } catch (error) {
    energySavingEnabled = previous.energySavingEnabled;
    energySavingMode = previous.energySavingMode;
    await writeLocalSettings(previous).catch(() => {});
    updateEnergySavingUI();
    spectrogramState.maxRows = Math.max(1, Math.round((spectrogramDuration * 1000) / getEnergySavingProfile().sampleIntervalMs));
    if (spectrogramState.history.length > spectrogramState.maxRows) spectrogramState.history.length = spectrogramState.maxRows;
    resizeSpectrumCanvas();
    resizeSpectrogramCanvas();
    await persistVisualizerOptionsToBackground();
    if (shouldRenderFrequencySpectrum() && spectrumState.captureActive) {
      stopSpectrumRendering();
      startSpectrumRendering();
    }
    showStatus(t('energySavingSaveError'), true);
  }
}

// EN: Enables export/import/reset controls after settings initialization.
// RU: Разрешает экспорт, импорт и сброс после инициализации настроек.
// UK: Дозволяє експорт, імпорт і скидання після ініціалізації налаштувань.
function setSettingsBackupReady(ready) {
  [applyRecommendedSettingsBtn, factoryResetBtn, exportSettingsBtn, importSettingsBtn, settingsImportFile].forEach((control) => {
    if (control) control.disabled = !ready;
  });
}

setAudioControlsReady(false);
setSettingsPreferencesReady(false);
setSettingsBackupReady(false);

// EN: Updates the extension toolbar badge with the current volume percentage.
// RU: Обновляет значок расширения на панели браузера текущим процентом громкости.
// UK: Оновлює значок розширення на панелі браузера поточним відсотком гучності.
function updateBadge(value) {
  const text = value === 100 || value === 0 ? '' : `${Math.round(value)}`;
  chrome.runtime.sendMessage({ type: 'UPDATE_BADGE', text }).catch((error) => {
    console.debug('Could not update the extension badge:', error?.message || error);
  });
}

// EN: Refreshes the main volume number, slider fill, presets, badge, and risk indicators.
// RU: Обновляет число громкости, заполнение ползунка, пресеты, значок и индикаторы риска.
// UK: Оновлює число гучності, заповнення повзунка, пресети, значок та індикатори ризику.
function updateUI(value) {
  const percent = Math.round(value);
  // Update a text node instead of parsing dynamic content as HTML.
  volumeNumberText.textContent = String(percent);
  volumeValue.classList.toggle('boosted', percent > 100);
  if (volumeGainDb) {
    const gainDb = percent > 0 ? 20 * Math.log10(percent / 100) : -Infinity;
    volumeGainDb.textContent = Number.isFinite(gainDb) ? `${gainDb > 0 ? '+' : ''}${gainDb.toFixed(1)} dB` : '−∞ dB';
    volumeGainDb.dataset.level = percent >= 500 ? 'high' : percent >= 300 ? 'boosted' : 'normal';
  }
  applyGtaVolumeNumberColor(percent, GTA6_COLOR_PALETTES[gtaPalette]);
  sliderFill.style.width = `${(percent / 600) * 100}%`;
  updateBadge(percent);
  presetBtns.forEach(btn => {
    btn.classList.toggle('active', Number.parseInt(btn.dataset.value, 10) === percent);
  });
  updateProtectionUI();
}

// EN: Reflects mute state in the button style, accessible label, and protection UI.
// RU: Отображает состояние mute в кнопке, доступной подписи и блоке защиты.
// UK: Відображає стан mute у кнопці, доступному підписі та блоці захисту.
function updateMuteButton() {
  if (!muteButton) return;
  const label = t(isMuted ? 'unmuteAction' : 'muteAction');
  muteButton.classList.toggle('is-muted', isMuted);
  muteButton.setAttribute('aria-pressed', String(isMuted));
  muteButton.setAttribute('aria-label', label);
  muteButton.title = label;
  updateProtectionUI();
}

// EN: Shows/hides the Bass Boost and Voice Boost cards from saved preferences.
// RU: Показывает или скрывает карточки Bass Boost и Voice Boost согласно настройкам.
// UK: Показує або приховує картки Bass Boost і Voice Boost відповідно до налаштувань.
function isAudioEffectPanelVisible(userVisible, effectEnabled, hideInactive) {
  return userVisible === true && (hideInactive !== true || effectEnabled === true);
}

function updateAudioPanelVisibilityUI() {
  if (showBassBoostPanelToggle) {
    showBassBoostPanelToggle.checked = showBassBoostPanel;
    showBassBoostPanelToggle.disabled = !settingsPreferencesReady;
    showBassBoostPanelToggle.setAttribute('aria-label', t('showBassBoostPanelLabel'));
  }
  if (showVoiceBoostPanelToggle) {
    showVoiceBoostPanelToggle.checked = showVoiceBoostPanel;
    showVoiceBoostPanelToggle.disabled = !settingsPreferencesReady;
    showVoiceBoostPanelToggle.setAttribute('aria-label', t('showVoiceBoostPanelLabel'));
  }
  if (hideInactiveEffectsToggle) {
    hideInactiveEffectsToggle.checked = hideInactiveEffects;
    hideInactiveEffectsToggle.disabled = !settingsPreferencesReady;
    hideInactiveEffectsToggle.setAttribute('aria-label', t('hideInactiveEffectsLabel'));
  }
  if (bassBoostPanel) bassBoostPanel.hidden = !isAudioEffectPanelVisible(showBassBoostPanel, bassBoostEnabled, hideInactiveEffects);
  if (voiceBoostPanel) voiceBoostPanel.hidden = !isAudioEffectPanelVisible(showVoiceBoostPanel, voiceBoostEnabled, hideInactiveEffects);
}

async function setHideInactiveEffects(enabled) {
  const previous = hideInactiveEffects;
  hideInactiveEffects = enabled === true;
  updateAudioPanelVisibilityUI();
  try {
    await writeLocalSettings({ hideInactiveEffects });
    return true;
  } catch (error) {
    hideInactiveEffects = previous;
    updateAudioPanelVisibilityUI();
    showStatus(t('settingsSaveError'), true);
    return false;
  }
}

// EN: Shows or hides the AUTO/MANUAL · dB readout independently on each EQ card.
// RU: Независимо показывает или скрывает строку «Авто/Ручной · dB» в каждой карточке EQ.
// UK: Незалежно показує або приховує рядок «Авто/Ручний · dB» у кожній картці EQ.
function updateBoostModeValueLabelsUI() {
  // Preserve the legacy combined key as true; new per-card preferences own visibility.
  showBoostModeValueLabels = true;
  if (bassBoostValue) bassBoostValue.hidden = !showBassBoostModeStatus;
  if (voiceBoostValue) voiceBoostValue.hidden = !showVoiceBoostModeStatus;
  if (settingsBassModeStatusToggle) {
    settingsBassModeStatusToggle.checked = showBassBoostModeStatus;
    settingsBassModeStatusToggle.disabled = !settingsPreferencesReady;
    settingsBassModeStatusToggle.setAttribute('aria-label', t('bassAutoModeSettingLabel'));
  }
  if (settingsVoiceModeStatusToggle) {
    settingsVoiceModeStatusToggle.checked = showVoiceBoostModeStatus;
    settingsVoiceModeStatusToggle.disabled = !settingsPreferencesReady;
    settingsVoiceModeStatusToggle.setAttribute('aria-label', t('voiceAutoModeSettingLabel'));
  }
}

// EN: Toggles only the mode/value readout; it never changes the actual AUTO/MANUAL audio mode.
// RU: Переключает только видимость строки режима и dB, не меняя фактический режим обработки звука.
// UK: Перемикає лише видимість рядка режиму та dB, не змінюючи фактичний режим обробки звуку.
async function setBoostModeStatusVisibility(kind, enabled) {
  const isBass = kind === 'bass';
  const key = isBass ? 'showBassBoostModeStatus' : 'showVoiceBoostModeStatus';
  const previous = isBass ? showBassBoostModeStatus : showVoiceBoostModeStatus;
  const next = enabled === true;
  if (previous === next) {
    updateBoostModeValueLabelsUI();
    return true;
  }
  if (isBass) showBassBoostModeStatus = next;
  else showVoiceBoostModeStatus = next;
  updateBoostModeValueLabelsUI();
  try {
    await writeLocalSettings({ [key]: next });
    return true;
  } catch (error) {
    if (isBass) showBassBoostModeStatus = previous;
    else showVoiceBoostModeStatus = previous;
    updateBoostModeValueLabelsUI();
    showStatus(t('settingsSaveError'), true);
    return false;
  }
}

// EN: Persists a card visibility choice and restores the old value on failure.
// RU: Сохраняет видимость карточки и восстанавливает прежнее значение при ошибке.
// UK: Зберігає видимість картки та відновлює попереднє значення в разі помилки.
async function setAudioPanelVisibility(kind, enabled) {
  const isBass = kind === 'bass';
  const current = isBass ? showBassBoostPanel : showVoiceBoostPanel;
  const next = enabled === true;
  if (current === next) return;
  if (isBass) showBassBoostPanel = next;
  else showVoiceBoostPanel = next;
  updateAudioPanelVisibilityUI();
  try {
    await writeLocalSettings(isBass ? { showBassBoostPanel: next } : { showVoiceBoostPanel: next });
  } catch (error) {
    if (isBass) showBassBoostPanel = current;
    else showVoiceBoostPanel = current;
    updateAudioPanelVisibilityUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Genre-mode helpers decide which dB value is actually applied and keep the UI synced with the audio graph.
// RU: Функции жанрового режима выбирают реально применяемое значение dB и синхронизируют интерфейс с аудиографом.
// UK: Функції жанрового режиму обирають фактично застосоване значення dB і синхронізують інтерфейс з аудіографом.
function getAvailableAutoGenreProfile(kind) {
  const dbKey = kind === 'bass' ? 'bassBoostDb' : 'voiceBoostDb';
  const enabledKey = kind === 'bass' ? 'bassBoostEnabled' : 'voiceBoostEnabled';
  if (!autoGenreEnabled || autoGenreStatus.enabled !== true || autoGenreStatus.active !== true ||
      typeof autoGenreStatus.genre !== 'string' ||
      !Object.prototype.hasOwnProperty.call(AUTO_GENRE_LABELS, autoGenreStatus.genre) ||
      typeof autoGenreStatus[enabledKey] !== 'boolean' || !Number.isFinite(autoGenreStatus[dbKey])) return null;
  return {
    genre: autoGenreStatus.genre,
    enabled: autoGenreStatus[enabledKey],
    db: Math.max(0, Math.min(kind === 'bass' ? 12 : 8, Math.round(autoGenreStatus[dbKey])))
  };
}

// EN: Returns the effective automatic Bass Boost profile unless manual override is selected.
// RU: Возвращает автоматический профиль Bass Boost, если не выбран ручной режим.
// UK: Повертає автоматичний профіль Bass Boost, якщо не вибрано ручний режим.
function getAppliedAutoBassProfile() {
  if (autoGenreBassManualOverride) return null;
  return getAvailableAutoGenreProfile('bass');
}

// EN: Formats the displayed dB value consistently for Bass Boost and Voice Boost.
// RU: Единообразно форматирует значение dB для Bass Boost и Voice Boost.
// UK: Однаково форматує значення dB для Bass Boost і Voice Boost.
function formatBoostValueText(effectEnabled, autoProfile, manualDb, manualOverride = false, autoFallbackDb = manualDb) {
  // AUTO has a real, audible balanced fallback while per-track analysis is warming up.
  // Site-specific manual values must never leak into AUTO (Spotify profiles may save 0 dB).
  const usingAuto = manualOverride !== true;
  const displayedDb = effectEnabled
    ? (usingAuto ? (autoProfile ? autoProfile.db : autoFallbackDb) : manualDb)
    : 0;
  const modeLabel = usingAuto ? t('bassAutoBadge') : t('manualOverrideBadge');
  return `${modeLabel} · ${displayedDb > 0 ? '+' : ''}${displayedDb} dB`;
}

// EN: Synchronizes the Bass Boost power switch, dB slider, mode badge, and disabled styling.
// RU: Синхронизирует питание Bass Boost, ползунок dB, режим и серое состояние карточки.
// UK: Синхронізує живлення Bass Boost, повзунок dB, режим і сірий стан картки.
function updateBassUI() {
  if (bassToneModeSelect) bassToneModeSelect.value = VCPProAudioVoicing.isBassMode(bassToneMode) ? bassToneMode : 'balanced';
  const availableProfile = getAvailableAutoGenreProfile('bass');
  const autoProfile = getAppliedAutoBassProfile();
  // The badge displays the current selected mode. The title explains the alternate
  // mode that will be selected when clicked. The preference is independent of track status.
  const manualOverride = autoGenreBassManualOverride;
  // Always show the current mode while genre automation is enabled, even before a track is captured.
  const canSwitchGenreMode = autoGenreEnabled;
  // AUTO / РУЧНОЙ selects the source of the intensity value only. The separate
  // Bass Boost switch owns effect power, so changing mode must never grey the card.
  const displayedBassEnabled = bassBoostEnabled;
  const displayedBassDb = displayedBassEnabled ? (autoGenreEnabled && !manualOverride ? (autoProfile ? autoProfile.db : 3) : bassBoostDb) : 0;
  const autoProfileLabel = availableProfile ? t(AUTO_GENRE_LABELS[availableProfile.genre]) : '';

  bassBoostValue.textContent = formatBoostValueText(displayedBassEnabled, autoProfile, bassBoostDb, manualOverride, 3);
  bassBoostValue.hidden = !showBassBoostModeStatus;
  if (bassBoostPanel) bassBoostPanel.classList.toggle('is-effect-disabled', !displayedBassEnabled);
  bassBoostToggle.checked = displayedBassEnabled;
  if (quickBassBoostToggle) { quickBassBoostToggle.checked = displayedBassEnabled; quickBassBoostToggle.disabled = !settingsPreferencesReady; quickBassBoostToggle.setAttribute('aria-label', t('serviceProfileBassEnabledLabel')); }
  // The main audio-card toggle is transport-aware; the settings and quick toggles
  // remain usable without an active capture and save their values for the next session.
  bassBoostToggle.disabled = !audioControlsReady;
  if (settingsBassBoostToggle) {
    settingsBassBoostToggle.checked = displayedBassEnabled;
    settingsBassBoostToggle.disabled = !settingsPreferencesReady;
    settingsBassBoostToggle.setAttribute('aria-label', t('bassEffectEnabledLabel'));
  }
  if (settingsBassModeStatusToggle) {
    settingsBassModeStatusToggle.checked = showBassBoostModeStatus;
    settingsBassModeStatusToggle.disabled = !settingsPreferencesReady;
    settingsBassModeStatusToggle.setAttribute('aria-label', t('bassAutoModeSettingLabel'));
  }
  bassBoostSlider.value = String(displayedBassDb);
  // A disabled effect is shown grey and its intensity slider is inactive.
  // Turn the effect back on with the toggle; the saved intensity is preserved.
  bassBoostSlider.disabled = !audioControlsReady || !displayedBassEnabled;
  bassBoostSlider.classList.toggle('is-auto-adjusted', autoGenreEnabled && !manualOverride);
  if (bassBoostAutoBadge) {
    bassBoostAutoBadge.hidden = !canSwitchGenreMode;
    // Show the current mode; the tooltip describes the mode switch action.
    bassBoostAutoBadge.textContent = manualOverride ? t('manualOverrideBadge') : t('bassAutoBadge');
    bassBoostAutoBadge.title = manualOverride
      ? t('manualOverrideTitle')
      : t('manualModeSwitchTitle');
    bassBoostAutoBadge.setAttribute('aria-label', bassBoostAutoBadge.title);
    bassBoostAutoBadge.setAttribute('aria-pressed', String(manualOverride));
  }
  bassBoostSlider.setAttribute('aria-valuetext', autoProfile
    ? t('bassAutoValueTitle', { genre: autoProfileLabel, value: displayedBassDb })
    : `${displayedBassDb} dB`);
  bassBoostSlider.setAttribute('title', autoProfile
    ? t('bassAutoValueTitle', { genre: autoProfileLabel, value: displayedBassDb })
    : t('bassSliderLabel'));
  updateAudioPanelVisibilityUI();
  updateProtectionUI();
}

// EN: Returns the effective automatic Voice Boost profile unless manual override is selected.
// RU: Возвращает автоматический профиль Voice Boost, если не выбран ручной режим.
// UK: Повертає автоматичний профіль Voice Boost, якщо не вибрано ручний режим.
function getAppliedAutoVoiceProfile() {
  if (autoGenreVoiceManualOverride) return null;
  return getAvailableAutoGenreProfile('voice');
}

// EN: Synchronizes the Voice Boost switch, dB slider, mode badge, and disabled styling.
// RU: Синхронизирует питание Voice Boost, ползунок dB, плашку режима и серое состояние карточки.
// UK: Синхронізує живлення Voice Boost, повзунок dB, плашку режиму та сірий стан картки.
function updateVoiceUI() {
  if (voiceToneModeSelect) voiceToneModeSelect.value = VCPProAudioVoicing.isVoiceMode(voiceToneMode) ? voiceToneMode : 'natural';
  const availableProfile = getAvailableAutoGenreProfile('voice');
  const autoProfile = getAppliedAutoVoiceProfile();
  // Keep the mode switch present while in manual mode, even during transient
  // genre-status updates. The Voice Boost panel visibility is controlled only by
  // the user's dedicated "show panel" preference, never by Auto/Manual mode.
  const manualOverride = autoGenreVoiceManualOverride;
  // Keep the labeled mode button available while genre automation is enabled.
  const canSwitchGenreMode = autoGenreEnabled;
  // AUTO / РУЧНОЙ selects the source of the intensity value only. The separate
  // Voice Boost switch owns effect power, mirroring Bass Boost behavior.
  const displayedVoiceEnabled = voiceBoostEnabled;
  const displayedVoiceDb = displayedVoiceEnabled ? (autoGenreEnabled && !manualOverride ? (autoProfile ? autoProfile.db : 1) : voiceBoostDb) : 0;
  const autoProfileLabel = availableProfile ? t(AUTO_GENRE_LABELS[availableProfile.genre]) : '';

  // Match Bass Boost: an active automatic zero-gain profile reads AUTO · 0 dB.
  voiceBoostValue.textContent = formatBoostValueText(displayedVoiceEnabled, autoProfile, voiceBoostDb, manualOverride, 1);
  voiceBoostValue.hidden = !showVoiceBoostModeStatus;
  if (voiceBoostPanel) voiceBoostPanel.classList.toggle('is-effect-disabled', !displayedVoiceEnabled);
  voiceBoostToggle.checked = displayedVoiceEnabled;
  if (quickVoiceBoostToggle) { quickVoiceBoostToggle.checked = displayedVoiceEnabled; quickVoiceBoostToggle.disabled = !settingsPreferencesReady; quickVoiceBoostToggle.setAttribute('aria-label', t('serviceProfileVoiceEnabledLabel')); }
  voiceBoostToggle.disabled = !audioControlsReady;
  if (settingsVoiceBoostToggle) {
    settingsVoiceBoostToggle.checked = displayedVoiceEnabled;
    settingsVoiceBoostToggle.disabled = !settingsPreferencesReady;
    settingsVoiceBoostToggle.setAttribute('aria-label', t('voiceEffectEnabledLabel'));
  }
  if (settingsVoiceModeStatusToggle) {
    settingsVoiceModeStatusToggle.checked = showVoiceBoostModeStatus;
    settingsVoiceModeStatusToggle.disabled = !settingsPreferencesReady;
    settingsVoiceModeStatusToggle.setAttribute('aria-label', t('voiceAutoModeSettingLabel'));
  }
  voiceBoostSlider.value = String(displayedVoiceDb);
  // A disabled effect is shown grey and its intensity slider is inactive.
  // Turn the effect back on with the toggle; the saved intensity is preserved.
  voiceBoostSlider.disabled = !audioControlsReady || !displayedVoiceEnabled;
  voiceBoostSlider.classList.toggle('is-auto-adjusted', autoGenreEnabled && !manualOverride);
  if (voiceBoostAutoBadge) {
    voiceBoostAutoBadge.hidden = !canSwitchGenreMode;
    // Match Bass Boost: the button itself displays the active AUTO/MANUAL mode.
    // The adjacent dB value remains numeric only (for example, "0 dB").
    voiceBoostAutoBadge.textContent = manualOverride ? t('manualOverrideBadge') : t('bassAutoBadge');
    voiceBoostAutoBadge.title = manualOverride
      ? t('manualOverrideTitle')
      : t('manualModeSwitchTitle');
    voiceBoostAutoBadge.setAttribute('aria-label', voiceBoostAutoBadge.title);
    voiceBoostAutoBadge.setAttribute('aria-pressed', String(manualOverride));
  }
  voiceBoostSlider.setAttribute('aria-valuetext', autoProfile
    ? t('bassAutoValueTitle', { genre: autoProfileLabel, value: displayedVoiceDb })
    : `${displayedVoiceDb} dB`);
  voiceBoostSlider.setAttribute('title', autoProfile
    ? t('bassAutoValueTitle', { genre: autoProfileLabel, value: displayedVoiceDb })
    : t('voiceSliderLabel'));
  updateVoiceDynamicsUI();
  updateAudioPanelVisibilityUI();
  updateProtectionUI();
}

function updateVoiceDynamicsUI() {
  const controls = [
    [voiceDeEsserSlider, voiceDeEsserValue, voiceDeEsserAmount, voiceDeEsserEnabled],
    [voiceCompressionSlider, voiceCompressionValue, voiceCompressionAmount, voiceCompressionEnabled],
    [voiceDetectorSensitivitySlider, voiceDetectorSensitivityValue, voiceDetectorSensitivity, voiceDetectorEnabled]
  ];
  for (const [input, output, value, enabled] of controls) {
    if (input) { input.value = String(value); input.disabled = !settingsPreferencesReady || !voiceBoostEnabled || !enabled; }
    if (output) output.textContent = `${value}%`;
  }
  if (voiceDeEsserEnabledToggle) voiceDeEsserEnabledToggle.checked = voiceDeEsserEnabled;
  if (voiceCompressionEnabledToggle) voiceCompressionEnabledToggle.checked = voiceCompressionEnabled;
  if (voiceDetectorEnabledToggle) voiceDetectorEnabledToggle.checked = voiceDetectorEnabled;
  if (voiceDynamicsModeSelect) {
    voiceDynamicsModeSelect.value = voiceDynamicsMode;
    voiceDynamicsModeSelect.disabled = !settingsPreferencesReady || !voiceBoostEnabled;
  }
}

// EN: Stores whether Bass/Voice Boost uses manual values instead of the detected genre.
// RU: Сохраняет выбор ручного значения вместо профиля определённого жанра.
// UK: Зберігає вибір ручного значення замість профілю визначеного жанру.
function setGenreParameterOverride(kind, enabled, refresh = true, persist = true) {
  const isBass = kind === 'bass';
  const next = enabled === true;
  const previous = isBass ? autoGenreBassManualOverride : autoGenreVoiceManualOverride;
  if (isBass) {
    autoGenreBassManualOverride = next;
    autoGenreStatus = { ...autoGenreStatus, bassManualOverride: next };
  } else {
    autoGenreVoiceManualOverride = next;
    autoGenreStatus = { ...autoGenreStatus, voiceManualOverride: next };
  }
  if (persist && previous !== next) {
    void writeLocalSettings({
      autoGenreBassManualOverride,
      autoGenreVoiceManualOverride,
      genreParameterModeVersion: GENRE_PARAMETER_MODE_VERSION
    }).catch((error) => console.warn('Could not save EQ control mode:', error));
  }
  if (refresh) {
    if (isBass) updateBassUI(); else updateVoiceUI();
  }
  return previous !== next;
}

// EN: Applies and persists one EQ mode before sending it to the live audio graph.
// RU: Сначала сохраняет отдельный режим EQ, затем передаёт его активному аудиографу.
// UK: Спочатку зберігає окремий режим EQ, а потім передає його активному аудіографу.
async function applyGenreParameterMode(kind, manualOverride) {
  const isBass = kind === 'bass';
  const previous = isBass ? autoGenreBassManualOverride : autoGenreVoiceManualOverride;
  const next = manualOverride === true;
  if (previous === next) {
    if (isBass) updateBassUI(); else updateVoiceUI();
    return true;
  }

  // Update the UI immediately, then ask the service worker to persist and apply
  // this exact per-effect mode directly to the active offscreen audio graph.
  setGenreParameterOverride(kind, next, false, false);
  if (isBass) updateBassUI(); else updateVoiceUI();
  updateProtectionUI();

  try {
    const result = await chrome.runtime.sendMessage({
      type: 'EQ_MODE_SETTINGS',
      kind,
      enabled: !next
    });
    if (!result || result.success !== true) {
      throw new Error(result && result.error ? result.error : 'The audio processor did not confirm the EQ mode change.');
    }
    if (result.storagePersisted === false && result.applied !== true) {
      throw new Error('The mode could not be saved or applied to an active audio stream.');
    }
    if (result.storagePersisted === false) {
      showStatus(t('eqModeAppliedNotSaved'), true);
    } else if (!result.applied) {
      showStatus(t('audioSettingsSavedPendingCapture'));
    } else {
      showStatus(t('audioSettingsApplied'));
    }
    return true;
  } catch (error) {
    // Roll back both the switch and the displayed mode if saving or live apply failed.
    setGenreParameterOverride(kind, previous, false, false);
    if (isBass) updateBassUI(); else updateVoiceUI();
    updateProtectionUI();
    // Keep background storage consistent with the rolled-back checkbox state.
    await chrome.runtime.sendMessage({
      type: 'EQ_MODE_SETTINGS',
      kind,
      enabled: !previous
    }).catch((rollbackError) => console.warn('Could not restore the previous EQ mode in background:', rollbackError));
    console.warn('Could not change per-effect AUTO mode:', error);
    showStatus(t('settingsSaveError'), true);
    return false;
  }
}

// EN: Switches one EQ control between AUTO and MANUAL without changing effect power.
// RU: Переключает один регулятор EQ между AUTO и РУЧНОЙ, не меняя питание эффекта.
// UK: Перемикає один регулятор EQ між AUTO та РУЧНИЙ, не змінюючи стан ефекту.
async function toggleGenreParameterMode(kind) {
  const isBass = kind === 'bass';
  const currentManual = isBass ? autoGenreBassManualOverride : autoGenreVoiceManualOverride;
  return applyGenreParameterMode(kind, !currentManual);
}

// EN: Checks the effective current EQ and volume for an excessive-gain warning.
// RU: Проверяет текущие эффективные EQ и громкость на риск чрезмерного усиления.
// UK: Перевіряє поточні ефективні EQ і гучність на ризик надмірного підсилення.
function hasExcessiveGainRisk() {
  const volumePercent = Number.parseInt(slider.value, 10) || 0;
  if (isMuted || volumePercent <= 0) return false;
  const autoBassProfile = getAppliedAutoBassProfile();
  const autoVoiceProfile = getAppliedAutoVoiceProfile();
  // Risk warnings must reflect the user's independent power switches as well as the active genre profile.
  const effectiveBassEnabled = bassBoostEnabled && (!autoBassProfile || autoBassProfile.enabled);
  const effectiveBassDb = autoBassProfile ? autoBassProfile.db : bassBoostDb;
  const effectiveVoiceEnabled = voiceBoostEnabled && (!autoVoiceProfile || autoVoiceProfile.enabled);
  const effectiveVoiceDb = autoVoiceProfile ? autoVoiceProfile.db : voiceBoostDb;
  // Match the offscreen engine: adaptive genre loudness trim contributes to the
  // effective output gain even when Bass/Voice use a manual dB override.
  const status = autoGenreStatus && typeof autoGenreStatus === 'object' ? autoGenreStatus : null;
  const effectiveVolumeTrimDb = autoGenreEnabled && status && status.enabled === true && status.active === true &&
    typeof status.genre === 'string' && Number.isFinite(status.volumeTrimDb)
      ? Math.max(-2, Math.min(1, status.volumeTrimDb)) : 0;
  const effectiveVolume = Math.min(6, (volumePercent / 100) * Math.pow(10, effectiveVolumeTrimDb / 20));
  return effectiveVolume >= 5 ||
    (effectiveVolume >= 3 && effectiveBassEnabled && effectiveBassDb >= 3) ||
    (effectiveVolume >= 4 && effectiveVoiceEnabled && effectiveVoiceDb >= 5);
}

// EN: Protection state combines limiter preference, recent clipping samples and a high-gain warning.
// RU: Состояние защиты объединяет настройку ограничителя, недавние пики и предупреждение о чрезмерном усилении.
// UK: Стан захисту поєднує налаштування обмежувача, недавні піки та попередження про надмірне підсилення.
function shouldHideProtectionIndicator({ showAll, showWarnings, limiterEnabled, showLimiterOff, highGain, clipping }) {
  if (!showAll || !showWarnings) return true;
  return limiterEnabled === false && showLimiterOff !== true && highGain !== true && clipping !== true;
}

// EN: Synchronizes the Professional DSP controls with persisted settings.
// RU: Синхронизирует элементы Professional DSP с сохранёнными параметрами.
// UK: Синхронізує елементи Professional DSP зі збереженими параметрами.
function updateProfessionalDspUI() {
  const controls = [stereoWidthSlider, crossfeedToggle, crossfeedAmountSlider, bassEnhancerToggle,
    bassEnhancerAmountSlider, spatialToggle, spatialAmountSlider].filter(Boolean);
  controls.forEach((control) => { control.disabled = !settingsPreferencesReady; });
  if (stereoWidthSlider) stereoWidthSlider.value = String(stereoWidth);
  if (stereoWidthValue) stereoWidthValue.textContent = `${stereoWidth}%`;
  if (crossfeedToggle) crossfeedToggle.checked = crossfeedEnabled;
  if (crossfeedAmountSlider) crossfeedAmountSlider.value = String(crossfeedAmount);
  if (crossfeedAmountValue) crossfeedAmountValue.textContent = `${crossfeedAmount}%`;
  if (bassEnhancerToggle) bassEnhancerToggle.checked = bassEnhancerEnabled;
  if (bassEnhancerAmountSlider) bassEnhancerAmountSlider.value = String(bassEnhancerAmount);
  if (bassEnhancerAmountValue) bassEnhancerAmountValue.textContent = `${bassEnhancerAmount}%`;
  if (spatialToggle) spatialToggle.checked = spatialEnabled;
  if (spatialAmountSlider) spatialAmountSlider.value = String(spatialAmount);
  if (spatialAmountValue) spatialAmountValue.textContent = `${spatialAmount}%`;
  if (crossfeedAmountSlider) crossfeedAmountSlider.disabled = !settingsPreferencesReady || !crossfeedEnabled || advancedControlModes.spatialEffectsMode !== 'manual';
  if (bassEnhancerAmountSlider) bassEnhancerAmountSlider.disabled = !settingsPreferencesReady || !bassEnhancerEnabled;
  if (spatialAmountSlider) spatialAmountSlider.disabled = !settingsPreferencesReady || !spatialEnabled || advancedControlModes.spatialEffectsMode !== 'manual';
  if (stereoWidthSlider) stereoWidthSlider.disabled = !settingsPreferencesReady || advancedControlModes.spatialEffectsMode !== 'manual';
  if (crossfeedToggle) crossfeedToggle.disabled = !settingsPreferencesReady || advancedControlModes.spatialEffectsMode !== 'manual';
  if (spatialToggle) spatialToggle.disabled = !settingsPreferencesReady || advancedControlModes.spatialEffectsMode !== 'manual';
  if (spatialEffectsModeSelect) spatialEffectsModeSelect.disabled = !settingsPreferencesReady;
  updateAdvancedControlModesUI();
}

// EN: Validates a Professional DSP setting and applies it through the existing audio-settings pipeline.
// RU: Проверяет параметр Professional DSP и применяет его через существующий аудиоконвейер.
// UK: Перевіряє параметр Professional DSP і застосовує його через наявний аудіоконвеєр.
async function setProfessionalDspOption(key, nextValue) {
  const validators = {
    stereoWidth: (value) => Number.isInteger(value) && value >= 0 && value <= 150,
    crossfeedEnabled: (value) => typeof value === 'boolean',
    crossfeedAmount: (value) => Number.isInteger(value) && value >= 0 && value <= 100,
    bassEnhancerEnabled: (value) => typeof value === 'boolean',
    bassEnhancerAmount: (value) => Number.isInteger(value) && value >= 0 && value <= 100,
    spatialEnabled: (value) => typeof value === 'boolean',
    spatialAmount: (value) => Number.isInteger(value) && value >= 0 && value <= 100
  };
  if (!Object.prototype.hasOwnProperty.call(validators, key) || !validators[key](nextValue)) return false;
  const state = { stereoWidth, crossfeedEnabled, crossfeedAmount, bassEnhancerEnabled, bassEnhancerAmount, spatialEnabled, spatialAmount };
  state[key] = nextValue;
  ({ stereoWidth, crossfeedEnabled, crossfeedAmount, bassEnhancerEnabled, bassEnhancerAmount, spatialEnabled, spatialAmount } = state);
  updateProfessionalDspUI();
  // sendVolume persists the setting even without active capture and sends it to the offscreen graph when active.
  const volumePercent = Number.parseInt(slider.value, 10);
  return sendVolume(Number.isFinite(volumePercent) ? volumePercent : 100);
}

function updateAudioWorkletStatusUI() {
  if (truePeakLimiterStatusLabel) {
    const status = truePeakLimiterRuntimeStatus;
    let key = 'truePeakStatusInactive';
    let state = 'inactive';
    let hidden = status === 'inactive';
    if (status === 'loading') { key = 'truePeakStatusLoading'; state = 'loading'; hidden = false; }
    else if (status === 'active') { key = 'truePeakStatusActive'; state = 'active'; hidden = false; }
    else if (['unavailable', 'runtime-error'].includes(status)) {
      key = samplePeakProtectionActive ? 'truePeakStatusFallback' : 'truePeakStatusFallbackMissing';
      state = samplePeakProtectionActive ? 'fallback' : 'error';
      hidden = false;
    }
    truePeakLimiterStatusLabel.textContent = t(key);
    truePeakLimiterStatusLabel.dataset.state = state;
    truePeakLimiterStatusLabel.hidden = hidden;
  }
  if (voiceDynamicsStatusLabel) {
    const failed = ['unavailable', 'runtime-error', 'fallback-error'].includes(voiceDynamicsRuntimeStatus);
    voiceDynamicsStatusLabel.textContent = t('voiceDynamicsStatusFallback');
    voiceDynamicsStatusLabel.dataset.state = voiceDynamicsRuntimeStatus === 'fallback-error' ? 'error' : 'fallback';
    voiceDynamicsStatusLabel.hidden = !failed;
  }
}

function acceptAudioWorkletStatus(message) {
  const graph = message?.audioGraph || message || {};
  const truePeakStatus = graph.truePeakLimiterStatus;
  const voiceStatus = graph.voiceDynamicsStatus;
  if (['inactive', 'loading', 'active', 'unavailable', 'runtime-error'].includes(truePeakStatus)) {
    truePeakLimiterRuntimeStatus = truePeakStatus;
  }
  if (['inactive', 'loading', 'active', 'unavailable', 'runtime-error', 'fallback-error'].includes(voiceStatus)) {
    voiceDynamicsRuntimeStatus = voiceStatus;
  }
  if (typeof graph.samplePeakProtectionActive === 'boolean') samplePeakProtectionActive = graph.samplePeakProtectionActive;
  updateAudioWorkletStatusUI();
}

function updateProtectionUI() {
  if (!audioProtectionIndicator || !audioProtectionTitle || !audioProtectionDescription || !peakLimiterBadge) return;
  updateAudioWorkletStatusUI();
  const highGain = hasExcessiveGainRisk();
  let state = 'safe';
  let titleKey = 'protectionSafeTitle';
  let descriptionKey = 'protectionSafeDescription';

  if (peakClippingDetected) {
    state = 'clipping';
    titleKey = peakLimiterEnabled ? 'protectionClippingLimitedTitle' : 'protectionClippingUnprotectedTitle';
    descriptionKey = peakLimiterEnabled ? 'protectionClippingLimitedDescription' : 'protectionClippingUnprotectedDescription';
  } else if (highGain) {
    state = 'warning';
    titleKey = 'protectionHighGainTitle';
    descriptionKey = 'protectionHighGainDescription';
  } else if (!peakLimiterEnabled && showLimiterOffWarning) {
    state = 'limiter-off';
    titleKey = 'protectionLimiterOffTitle';
    descriptionKey = 'protectionLimiterOffDescription';
  } else if (!protectionMonitorActive && peakLimiterEnabled) {
    state = 'waiting';
    titleKey = 'protectionWaitingTitle';
    descriptionKey = 'protectionWaitingDescription';
  }

  // This preference controls visibility of the entire protection status card, including
  // the “Peak limiter is off” message. Peak detection and audio protection keep running.
  const workletFallbackWarning = ['unavailable', 'runtime-error'].includes(truePeakLimiterRuntimeStatus) ||
    ['unavailable', 'runtime-error', 'fallback-error'].includes(voiceDynamicsRuntimeStatus);
  audioProtectionIndicator.hidden = shouldHideProtectionIndicator({
    showAll: showAllMessages,
    showWarnings: showClippingWarning,
    limiterEnabled: peakLimiterEnabled,
    showLimiterOff: showLimiterOffWarning,
    highGain,
    clipping: peakClippingDetected
  }) && !workletFallbackWarning;
  audioProtectionIndicator.dataset.state = state;
  audioProtectionTitle.textContent = t(titleKey);
  if (highGain && slider) {
    const percent = Math.max(0, Number.parseInt(slider.value, 10) || 0);
    const gainDb = percent > 0 ? 20 * Math.log10(percent / 100) : -Infinity;
    audioProtectionDescription.textContent = t('protectionHighGainDescription', {
      volume: percent, gain: Number.isFinite(gainDb) ? `${gainDb > 0 ? '+' : ''}${gainDb.toFixed(1)}` : '−∞',
      limiter: peakLimiterEnabled ? t('limiterEnabled') : t('limiterDisabled')
    });
  } else {
    audioProtectionDescription.textContent = t(descriptionKey);
  }
  peakLimiterBadge.textContent = t(peakLimiterEnabled ? 'limiterEnabled' : 'limiterDisabled');
  if (gainReductionReadout) {
    const formatReduction = (value) => {
      const formatted = Math.max(0, Math.min(60, Number(value) || 0)).toFixed(1);
      return ['ru', 'uk'].includes(document.documentElement.lang) ? formatted.replace('.', ',') : formatted;
    };
    gainReductionReadout.textContent = t('gainReductionSummary', {
      compressor: formatReduction(latestGainReduction.compressor),
      night: formatReduction(latestGainReduction.night),
      limiter: formatReduction(latestGainReduction.limiter),
      truePeak: formatReduction(latestGainReduction.truePeak)
    });
  }
  if (peakLimiterToggle) {
    peakLimiterToggle.checked = peakLimiterEnabled;
    peakLimiterToggle.disabled = !settingsPreferencesReady;
  }
  if (quickPeakLimiterToggle) {
    quickPeakLimiterToggle.checked = peakLimiterEnabled;
    quickPeakLimiterToggle.disabled = !settingsPreferencesReady;
  }
  if (protectionModeSelect) {
    protectionModeSelect.value = protectionMode;
    protectionModeSelect.disabled = !settingsPreferencesReady || advancedControlModes.peakLimiterMode === 'manual';
  }
}

// EN: Keeps compressor controls, intensity output, and quick toggle synchronized.
// RU: Синхронизирует переключатели компрессора и отображение его интенсивности.
// UK: Синхронізує перемикачі компресора та відображення його інтенсивності.
function updateAdvancedControlModesUI() {
  advancedControlModes = VCPManualAutoControls.normalize(advancedControlModes);
  const modes = advancedControlModes;
  if (suddenVolumeProtectionToggle) { suddenVolumeProtectionToggle.checked = modes.suddenVolumeProtectionEnabled !== false; suddenVolumeProtectionToggle.disabled = !settingsPreferencesReady; }
  if (compressorModeSelect) { compressorModeSelect.value = modes.compressorMode; compressorModeSelect.disabled = !settingsPreferencesReady; }
  if (compressorStrengthSlider) compressorStrengthSlider.disabled = !settingsPreferencesReady || !compressorEnabled || modes.compressorMode === 'manual';
  if (compressorManualSettings) compressorManualSettings.hidden = modes.compressorMode !== 'manual';
  const compressorManualDisabled = !settingsPreferencesReady || !compressorEnabled || modes.compressorMode !== 'manual';
  if (compressorNightModeOverrideHint) compressorNightModeOverrideHint.hidden = !nightModeEnabled || modes.compressorMode !== 'manual';
  const compressorSpecs = [
    ['threshold', 'compressorManualThresholdDb', (value) => `${value} dB`],
    ['ratio', 'compressorManualRatio', (value) => `${value}:1`],
    ['attack', 'compressorManualAttackMs', (value) => `${value} ms`],
    ['release', 'compressorManualReleaseMs', (value) => `${value} ms`],
    ['makeup', 'compressorManualMakeupDb', (value) => `${value > 0 ? '+' : ''}${value} dB`]
  ];
  for (const [id, key, format] of compressorSpecs) {
    const [input, output] = compressorManualControls[id];
    if (input) { input.value = String(modes[key]); input.disabled = compressorManualDisabled; }
    if (output) output.textContent = format(modes[key]);
  }

  if (peakLimiterModeSelect) { peakLimiterModeSelect.value = modes.peakLimiterMode; peakLimiterModeSelect.disabled = !settingsPreferencesReady; }
  if (protectionModeSelect) protectionModeSelect.disabled = !settingsPreferencesReady || modes.peakLimiterMode === 'manual';
  if (peakLimiterManualSettings) peakLimiterManualSettings.hidden = modes.peakLimiterMode !== 'manual';
  const limiterSpecs = [
    ['ceiling', 'peakLimiterManualCeilingDb', (value) => `${value.toFixed(1)} dBFS`],
    ['attack', 'peakLimiterManualAttackMs', (value) => `${value} ms`],
    ['release', 'peakLimiterManualReleaseMs', (value) => `${value} ms`]
  ];
  for (const [id, key, format] of limiterSpecs) {
    const [input, output] = peakLimiterManualControls[id];
    if (input) { input.value = String(modes[key]); input.disabled = !settingsPreferencesReady || !peakLimiterEnabled || modes.peakLimiterMode !== 'manual'; }
    if (output) output.textContent = format(modes[key]);
  }

  if (deviceCalibrationModeSelect) {
    deviceCalibrationModeSelect.value = modes.deviceCalibrationMode;
    deviceCalibrationModeSelect.disabled = !settingsPreferencesReady;
  }
  if (spatialEffectsModeSelect) { spatialEffectsModeSelect.value = modes.spatialEffectsMode; spatialEffectsModeSelect.disabled = !settingsPreferencesReady; }
  const manualSpatial = modes.spatialEffectsMode === 'manual';
  [stereoWidthSlider, crossfeedToggle, crossfeedAmountSlider, spatialToggle, spatialAmountSlider]
    .filter(Boolean).forEach((control) => { control.disabled = !settingsPreferencesReady || !manualSpatial || (control === crossfeedAmountSlider && !crossfeedEnabled) || (control === spatialAmountSlider && !spatialEnabled); });

  if (loudnessNormalizationEnabledToggle) loudnessNormalizationEnabledToggle.checked = modes.loudnessNormalizationEnabled;
  if (loudnessNormalizationEnabledToggle) loudnessNormalizationEnabledToggle.disabled = !settingsPreferencesReady;
  if (loudnessNormalizationModeSelect) { loudnessNormalizationModeSelect.value = modes.loudnessNormalizationMode; loudnessNormalizationModeSelect.disabled = !settingsPreferencesReady || !modes.loudnessNormalizationEnabled; }
  if (loudnessNormalizationManualSettings) loudnessNormalizationManualSettings.hidden = !modes.loudnessNormalizationEnabled || modes.loudnessNormalizationMode !== 'manual';
  if (loudnessNormalizationTargetSlider) {
    loudnessNormalizationTargetSlider.value = String(modes.loudnessNormalizationTargetLufs);
    loudnessNormalizationTargetSlider.disabled = !settingsPreferencesReady || !modes.loudnessNormalizationEnabled || modes.loudnessNormalizationMode !== 'manual';
  }
  if (loudnessNormalizationTargetValue) loudnessNormalizationTargetValue.textContent = `${modes.loudnessNormalizationTargetLufs} LUFS`;
  if (loudnessNormalizationMaxGainSlider) {
    loudnessNormalizationMaxGainSlider.value = String(modes.loudnessNormalizationMaxGainDb);
    loudnessNormalizationMaxGainSlider.disabled = !settingsPreferencesReady || !modes.loudnessNormalizationEnabled;
  }
  if (loudnessNormalizationMaxGainValue) loudnessNormalizationMaxGainValue.textContent = `±${modes.loudnessNormalizationMaxGainDb} dB`;
}

async function setAdvancedControlModesPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return false;
  const previous = VCPManualAutoControls.normalize(advancedControlModes);
  const nextRaw = { ...previous, ...patch };
  const next = Object.prototype.hasOwnProperty.call(patch, 'spatialEffectsMode')
    ? VCPManualAutoControls.withSpatialEffectsMode(nextRaw, patch.spatialEffectsMode)
    : VCPManualAutoControls.normalize(nextRaw);
  if (Object.keys(patch).every((key) => previous[key] === next[key])) {
    updateAdvancedControlModesUI();
    return true;
  }
  advancedControlModes = next;
  globalAudioSettings.advancedControlModes = VCPManualAutoControls.normalize(next);
  updateAdvancedControlModesUI();
  try {
    await writeLocalSettings({ advancedControlModes });
    const applied = await sendVolume(Number.parseInt(slider.value, 10));
    showStatus(applied ? t('audioSettingsApplied') : t('audioSettingsSavedPendingCapture'));
    return true;
  } catch (error) {
    advancedControlModes = previous;
    globalAudioSettings.advancedControlModes = VCPManualAutoControls.normalize(previous);
    updateAdvancedControlModesUI();
    showStatus(t('settingsSaveError'), true);
    console.warn('Could not save AUTO/MANUAL audio controls:', error?.message || error);
    return false;
  }
}

async function setDeviceCalibrationControlMode(nextMode) {
  if (!['auto', 'manual'].includes(nextMode)) return false;
  const previousAdvancedControlModes = VCPManualAutoControls.normalize(advancedControlModes);
  const previousMode = previousAdvancedControlModes.deviceCalibrationMode;
  const previousTuningMode = deviceTuningMode;
  const previousProfile = deviceTuningProfile;
  const previousStatusKey = deviceTuningStatusKey;
  const previousStatusValues = { ...deviceTuningStatusValues };
  if (nextMode === 'auto') {
    advancedControlModes = VCPManualAutoControls.withDeviceCalibrationSelection(advancedControlModes, 'auto');
    deviceTuningMode = 'auto';
    const inferred = VCPAudioDeviceProfiles.classifyOutputLabel(audioOutputDevice.label);
    deviceTuningProfile = inferred;
    deviceTuningStatusKey = inferred === 'headphones' ? 'deviceTuningAutoDetectedHeadphones'
      : inferred === 'speakers' ? 'deviceTuningAutoDetectedSpeakers' : 'deviceTuningAutoUnknown';
    deviceTuningStatusValues = audioOutputDevice.label ? { device: audioOutputDevice.label } : {};
  } else {
    const manualProfile = ['neutral', 'headphones', 'speakers', 'custom'].includes(advancedControlModes.deviceCalibrationManualProfile)
      ? advancedControlModes.deviceCalibrationManualProfile : 'neutral';
    advancedControlModes = VCPManualAutoControls.withDeviceCalibrationSelection(advancedControlModes, manualProfile);
    deviceTuningMode = manualProfile;
    deviceTuningProfile = manualProfile;
    deviceTuningStatusKey = deviceTuningMode === 'custom' ? 'deviceCalibrationActive' : deviceTuningMode === 'headphones' ? 'deviceTuningManualHeadphones' : deviceTuningMode === 'speakers' ? 'deviceTuningManualSpeakers' : 'deviceTuningNeutralStatus';
    deviceTuningStatusValues = {};
  }
  updateDeviceTuningUI();
  updateAdvancedControlModesUI();
  try {
    audioDeviceProfiles = makeDeviceProfileStoreWithCurrent();
    await writeLocalSettings({ advancedControlModes, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile, audioDeviceProfiles });
    if (currentTabHasCapture()) await sendVolume(Number.parseInt(slider.value, 10));
    if (nextMode === 'auto') void detectAudioOutputProfile({ applyAudio: currentTabHasCapture(), persist: true, showProgress: false, timeoutMs: 700 });
    showStatus(t('deviceTuningSaved'));
    return true;
  } catch (error) {
    advancedControlModes = previousAdvancedControlModes;
    globalAudioSettings.advancedControlModes = VCPManualAutoControls.normalize(previousAdvancedControlModes);
    deviceTuningMode = previousTuningMode;
    deviceTuningProfile = previousProfile;
    deviceTuningStatusKey = previousStatusKey;
    deviceTuningStatusValues = previousStatusValues;
    updateDeviceTuningUI();
    updateAdvancedControlModesUI();
    showStatus(t('settingsSaveError'), true);
    return false;
  }
}

function updateCompressorUI() {
  if (compressorToggle) {
    compressorToggle.checked = compressorEnabled;
    compressorToggle.disabled = !settingsPreferencesReady;
    compressorToggle.setAttribute('aria-label', t('compressorLabel'));
  }
  if (quickCompressorToggle) {
    quickCompressorToggle.checked = compressorEnabled;
    quickCompressorToggle.disabled = !settingsPreferencesReady;
    quickCompressorToggle.setAttribute('aria-label', t('compressorLabel'));
  }
  if (compressorStrengthSlider) {
    compressorStrengthSlider.value = String(compressorStrength);
    compressorStrengthSlider.disabled = !settingsPreferencesReady || !compressorEnabled;
    compressorStrengthSlider.setAttribute('aria-valuetext', `${compressorStrength}%`);
  }
  if (compressorStrengthValue) compressorStrengthValue.textContent = `${compressorStrength}%`;
  updateAdvancedControlModesUI();
}

// EN: Persists compressor preferences globally so the same protection is used on every supported site.
// RU: Сохраняет параметры компрессора глобально, чтобы защита одинаково работала на всех поддерживаемых сайтах.
// UK: Зберігає параметри компресора глобально, щоб захист однаково працював на всіх підтримуваних сайтах.
async function setCompressorPreferences(nextEnabled, nextStrength = compressorStrength) {
  if (typeof nextEnabled !== 'boolean' || !Number.isInteger(nextStrength) || nextStrength < 0 || nextStrength > 100) return;
  const previous = { compressorEnabled, compressorStrength };
  compressorEnabled = nextEnabled;
  compressorStrength = nextStrength;
  updateCompressorUI();
  try {
    await writeLocalSettings({ compressorEnabled, compressorStrength });
    const appliedLive = await sendVolume(Number.parseInt(slider.value, 10));
    if (appliedLive) {
      showStatus(t(compressorEnabled ? 'compressorEnabledStatus' : 'compressorDisabledStatus'));
    } else {
      showStatus(t('audioSettingsSavedPendingCapture'));
    }
  } catch (error) {
    compressorEnabled = previous.compressorEnabled;
    compressorStrength = previous.compressorStrength;
    updateCompressorUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Synchronizes the preference that shows or hides clipping-warning messages.
// RU: Синхронизирует настройку отображения предупреждений о пиках.
// UK: Синхронізує налаштування показу попереджень про піки.
function updateClippingWarningSettingUI() {
  if (showClippingWarningToggle) {
    showClippingWarningToggle.checked = showClippingWarning;
    showClippingWarningToggle.disabled = !settingsPreferencesReady;
    showClippingWarningToggle.setAttribute('aria-label', t('showClippingWarningLabel'));
  }
  if (showLimiterOffWarningToggle) {
    showLimiterOffWarningToggle.checked = showLimiterOffWarning;
    showLimiterOffWarningToggle.disabled = !settingsPreferencesReady;
    showLimiterOffWarningToggle.setAttribute('aria-label', t('showLimiterOffWarningLabel'));
  }
}

async function setShowLimiterOffWarning(enabled) {
  const previous = showLimiterOffWarning;
  showLimiterOffWarning = enabled === true;
  updateClippingWarningSettingUI();
  updateProtectionUI();
  try {
    await writeLocalSettings({ showLimiterOffWarning });
    return true;
  } catch (error) {
    showLimiterOffWarning = previous;
    updateClippingWarningSettingUI();
    updateProtectionUI();
    showStatus(t('settingsSaveError'), true);
    return false;
  }
}

// EN: Saves clipping-warning visibility and reverts the switch if saving fails.
// RU: Сохраняет видимость предупреждений о пиках и откатывает переключатель при ошибке.
// UK: Зберігає видимість попереджень про піки та відкочує перемикач у разі помилки.
async function setShowClippingWarning(enabled) {
  const previous = showClippingWarning;
  showClippingWarning = enabled === true;
  updateClippingWarningSettingUI();
  updateProtectionUI();
  try {
    await writeLocalSettings({ showClippingWarning });
  } catch (error) {
    showClippingWarning = previous;
    updateClippingWarningSettingUI();
    updateProtectionUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Keeps screenshot entry points hidden unless the user explicitly enables them in Appearance settings.
// RU: Скрывает кнопки снимков, пока пользователь явно не включит их в настройках оформления.
// UK: Приховує кнопки знімків, доки користувач явно не ввімкне їх у налаштуваннях вигляду.
function updateScreenshotToolsUI() {
  screenshotToolsEnabled = VCPScreenshotToolsPreference.normalize(screenshotToolsEnabled);
  if (screenshotToolsEnabledToggle) {
    screenshotToolsEnabledToggle.checked = screenshotToolsEnabled;
    screenshotToolsEnabledToggle.disabled = !settingsPreferencesReady;
    screenshotToolsEnabledToggle.setAttribute('aria-label', t('screenshotToolsLabel'));
  }
  VCPScreenshotToolsPreference.applyVisibility(screenshotToolsEnabled, [
    showcaseModeBtn,
    viewCaptureModeBtn
  ]);
  if (settingsShowcaseModeBtn) settingsShowcaseModeBtn.hidden = !screenshotToolsEnabled || isSettingsShowcaseMode;
}

// EN: Persists the screenshot-tools master switch and reverts it if storage fails.
// RU: Сохраняет общий переключатель инструментов снимков и возвращает прежнее значение при ошибке.
// UK: Зберігає головний перемикач інструментів знімків і відновлює попереднє значення в разі помилки.
async function setScreenshotToolsEnabled(enabled) {
  const previous = screenshotToolsEnabled;
  screenshotToolsEnabled = VCPScreenshotToolsPreference.normalize(enabled);
  updateScreenshotToolsUI();
  try {
    await writeLocalSettings({ screenshotToolsEnabled });
  } catch (error) {
    screenshotToolsEnabled = previous;
    updateScreenshotToolsUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Synchronizes the preference and visibility of the capture-status card.
// RU: Синхронизирует настройку и видимость карточки состояния захвата.
// UK: Синхронізує налаштування та видимість картки стану захоплення.
function updateCaptureStatusIndicatorVisibilityUI() {
  if (showCaptureStatusIndicatorToggle) {
    showCaptureStatusIndicatorToggle.checked = showCaptureStatusIndicator;
    showCaptureStatusIndicatorToggle.disabled = !settingsPreferencesReady;
    showCaptureStatusIndicatorToggle.setAttribute('aria-label', t('showCaptureStatusIndicatorLabel'));
  }
  if (captureStatusIndicator) captureStatusIndicator.hidden = !showCaptureStatusIndicator;
  if (showCaptureStatusIndicator) updateCaptureStatusIndicator();
}

// EN: Persists capture-status visibility and restores the old choice on failure.
// RU: Сохраняет видимость статуса захвата и восстанавливает прежний выбор при ошибке.
// UK: Зберігає видимість стану захоплення та відновлює попередній вибір у разі помилки.
async function setShowCaptureStatusIndicator(enabled) {
  const previous = showCaptureStatusIndicator;
  showCaptureStatusIndicator = enabled === true;
  updateCaptureStatusIndicatorVisibilityUI();
  try {
    await writeLocalSettings({ showCaptureStatusIndicator });
  } catch (error) {
    showCaptureStatusIndicator = previous;
    updateCaptureStatusIndicatorVisibilityUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Master visibility control for every extension message/card; audio logic remains unchanged.
// RU: Главный переключатель всех сообщений/карточек расширения; логика обработки аудио не меняется.
// UK: Головний перемикач усіх повідомлень/карток розширення; логіка обробки аудіо не змінюється.
function updateAllMessagesVisibilityUI() {
  if (showAllMessagesToggle) {
    showAllMessagesToggle.checked = showAllMessages;
    showAllMessagesToggle.disabled = !settingsPreferencesReady;
    showAllMessagesToggle.setAttribute('aria-label', t('showAllMessagesLabel'));
  }

  // The regular status line is a transient notice surface, not an audio control.
  if (statusMessageElement) {
    const persistentError = statusMessageElement.classList.contains('error') && Boolean(statusMessageElement.textContent);
    if (!showAllMessages && !persistentError) {
      clearTimeout(statusTimer);
      statusMessageElement.textContent = '';
      statusMessageElement.classList.remove('success', 'error');
      statusMessageElement.hidden = true;
    } else {
      // Keep the status area hidden until there is a real notice; the Done button
      // is the persistent action at the bottom of the main popup.
      statusMessageElement.hidden = !statusMessageElement.textContent;
    }
  }
  // The LIVE/IDLE label is also a status badge; hiding it does not stop the visualizer.
  if (visualizerLive) {
    visualizerLive.hidden = !showAllMessages;
    visualizerLive.setAttribute('aria-live', showAllMessages ? 'polite' : 'off');
  }
  if (spectrogramLive) {
    spectrogramLive.hidden = !showAllMessages;
    spectrogramLive.setAttribute('aria-live', 'off');
  }

  // Re-render each card using the master flag plus its individual preference.
  updateCaptureStatusIndicatorVisibilityUI();
  updateProtectionUI();
  updateAutoGenreStatusUI();
}

// EN: Saves the master message switch, restoring its previous value if storage fails.
// RU: Сохраняет общий переключатель сообщений и восстанавливает прежнее значение при ошибке записи.
// UK: Зберігає головний перемикач повідомлень і відновлює попереднє значення, якщо запис не вдався.
async function setShowAllMessages(enabled) {
  const previous = showAllMessages;
  showAllMessages = enabled === true;
  updateAllMessagesVisibilityUI();
  try {
    await writeLocalSettings({ showAllMessages });
  } catch (error) {
    showAllMessages = previous;
    updateAllMessagesVisibilityUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Shows or hides the quick-settings group and updates its settings toggle.
// RU: Показывает или скрывает блок быстрых настроек и обновляет его переключатель.
// UK: Показує або приховує блок швидких налаштувань та оновлює його перемикач.
function updateQuickSettingsVisibilityUI() {
  if (showQuickSettingsToggle) {
    showQuickSettingsToggle.checked = showQuickSettings;
    showQuickSettingsToggle.disabled = !settingsPreferencesReady;
    showQuickSettingsToggle.setAttribute('aria-label', t('showQuickSettingsLabel'));
  }
  if (quickSettingsPanel) quickSettingsPanel.hidden = !showQuickSettings;
  updateQuickSettingsExpandedUI();
}

// EN: Updates the quick-settings accordion without changing any quick-toggle values.
// RU: Обновляет сворачивание быстрых настроек, не меняя значения быстрых переключателей.
// UK: Оновлює згортання швидких налаштувань, не змінюючи значення швидких перемикачів.
function updateQuickSettingsExpandedUI() {
  const expanded = quickSettingsExpanded === true;
  if (quickSettingsGrid) quickSettingsGrid.hidden = !expanded;
  if (quickSettingsExpandToggle) {
    const label = t(expanded ? 'quickSettingsCollapseLabel' : 'quickSettingsExpandLabel');
    quickSettingsExpandToggle.setAttribute('aria-expanded', String(expanded));
    quickSettingsExpandToggle.setAttribute('aria-label', label);
    quickSettingsExpandToggle.setAttribute('title', label);
    quickSettingsExpandToggle.classList.toggle('is-expanded', expanded);
  }
}

// EN: Persists the expand/collapse state of the quick-settings panel and rolls back on storage errors.
// RU: Сохраняет состояние раскрытия быстрых настроек и откатывает его при ошибке хранилища.
// UK: Зберігає стан розгортання швидких налаштувань і повертає його назад у разі помилки сховища.
async function setQuickSettingsExpanded(expanded) {
  const previous = quickSettingsExpanded;
  const next = expanded === true;
  if (previous === next) return;
  quickSettingsExpanded = next;
  updateQuickSettingsExpandedUI();
  try {
    await writeLocalSettings({ quickSettingsExpanded: next });
  } catch (error) {
    quickSettingsExpanded = previous;
    updateQuickSettingsExpandedUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Collapses the complete home dashboard without stopping tab capture or audio processing.
// RU: Сворачивает всю главную панель, не останавливая захват вкладки и обработку звука.
// UK: Згортає всю головну панель, не зупиняючи захоплення вкладки та обробку звуку.
function updateMainDashboardExpandedUI() {
  const expanded = mainDashboardExpanded === true;
  // Let the native action popup shrink to its content when the dashboard is collapsed.
  // The audio session remains untouched; only the document sizing state changes.
  document.documentElement.classList.toggle('dashboard-collapsed', !expanded);
  if (mainDashboardBody) mainDashboardBody.hidden = !expanded;
  if (mainDashboardExpandToggle) {
    const key = expanded ? 'mainDashboardCollapse' : 'mainDashboardExpand';
    const label = t(key);
    mainDashboardExpandToggle.setAttribute('aria-expanded', String(expanded));
    mainDashboardExpandToggle.setAttribute('aria-label', label);
    mainDashboardExpandToggle.setAttribute('title', label);
    const labelNode = mainDashboardExpandToggle.querySelector('.main-dashboard-disclosure-label');
    if (labelNode) labelNode.textContent = label;
    mainDashboardExpandToggle.classList.toggle('is-expanded', expanded);
  }
}

async function setMainDashboardExpanded(expanded) {
  const previous = mainDashboardExpanded;
  const next = expanded === true;
  if (previous === next) return;
  mainDashboardExpanded = next;
  updateMainDashboardExpandedUI();
  try {
    await writeLocalSettings({ mainDashboardExpanded: next });
  } catch (error) {
    mainDashboardExpanded = previous;
    updateMainDashboardExpandedUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Persists the visibility preference for the quick-settings group.
// RU: Сохраняет настройку видимости блока быстрых настроек.
// UK: Зберігає налаштування видимості блоку швидких налаштувань.
async function setShowQuickSettings(enabled) {
  const previous = showQuickSettings;
  showQuickSettings = enabled === true;
  updateQuickSettingsVisibilityUI();
  try {
    await writeLocalSettings({ showQuickSettings });
  } catch (error) {
    showQuickSettings = previous;
    updateQuickSettingsVisibilityUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Shows or hides the optional player panel without changing audio processing.
// RU: Показывает или скрывает панель плеера, не меняя обработку звука.
// UK: Показує або приховує панель плеєра, не змінюючи обробку звуку.
function updateMediaControlsVisibilityUI() {
  if (showMediaControlsToggle) {
    showMediaControlsToggle.checked = showMediaControls;
    showMediaControlsToggle.disabled = !settingsPreferencesReady;
  }
  if (mediaControlsPanel) mediaControlsPanel.hidden = !showMediaControls;
  updateMediaControlsExpandedUI();
}

function updateMediaControlsExpandedUI() {
  const expanded = mediaControlsExpanded === true;
  if (mediaControlsBody) mediaControlsBody.hidden = !expanded;
  if (mediaControlsExpandToggle) {
    const label = t(expanded ? 'mediaControlsCollapse' : 'mediaControlsExpand');
    mediaControlsExpandToggle.setAttribute('aria-expanded', String(expanded));
    mediaControlsExpandToggle.setAttribute('aria-label', label);
    mediaControlsExpandToggle.setAttribute('title', label);
    mediaControlsExpandToggle.classList.toggle('is-expanded', expanded);
  }
}

async function setMediaControlsExpanded(expanded) {
  const previous = mediaControlsExpanded;
  mediaControlsExpanded = expanded === true;
  updateMediaControlsExpandedUI();
  void syncSpectrumSampling();
  if (expanded && showMediaControls && currentTabHasCapture() && settingsPanel?.hidden !== false) {
    void refreshMediaPlaybackState();
  }
  try {
    await writeLocalSettings({ mediaControlsExpanded });
  } catch (error) {
    mediaControlsExpanded = previous;
    updateMediaControlsExpandedUI();
    void syncSpectrumSampling();
    showStatus(t('settingsSaveError'), true);
  }
}

async function setShowMediaControls(enabled) {
  const previous = showMediaControls;
  showMediaControls = enabled === true;
  updateMediaControlsVisibilityUI();
  void syncSpectrumSampling();
  if (enabled && mediaControlsExpanded && currentTabHasCapture() && settingsPanel?.hidden !== false) {
    void refreshMediaPlaybackState();
  }
  try {
    await writeLocalSettings({ showMediaControls });
  } catch (error) {
    showMediaControls = previous;
    updateMediaControlsVisibilityUI();
    void syncSpectrumSampling();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Animates disclosure panels without changing their state or disabling motion accessibility.
// RU: Плавно раскрывает панели, сохраняя корректное состояние и поддержку reduced motion.
// UK: Плавно розгортає панелі, зберігаючи правильний стан і підтримку reduced motion.
function setAnimatedDisclosurePanel(panel, expanded) {
  if (!panel) return;
  const shouldExpand = expanded === true;
  const wasVisible = panel.hidden !== true;
  const previousState = disclosurePanelAnimations.get(panel);

  // updateGraphicEqUI/updateParametricEqUI can run repeatedly while a panel is
  // animating. Keep the in-flight animation when its target has not changed;
  // restarting it on every refresh prevents it from ever finishing and leaves
  // the panel clipped at a partial height (which looked like deleted content).
  if (previousState && previousState.expanded === shouldExpand &&
      previousState.animation && previousState.animation.playState !== 'idle' &&
      previousState.animation.playState !== 'finished') {
    return;
  }

  const previousAnimation = previousState && previousState.animation;
  const startHeight = wasVisible ? Math.max(0, panel.getBoundingClientRect().height) : 0;
  const measuredOpacity = wasVisible && typeof window.getComputedStyle === 'function'
    ? Number.parseFloat(window.getComputedStyle(panel).opacity)
    : (wasVisible ? 1 : 0);
  const startOpacity = Number.isFinite(measuredOpacity) ? Math.max(0, Math.min(1, measuredOpacity)) : (wasVisible ? 1 : 0);

  if (previousAnimation) {
    disclosurePanelAnimations.delete(panel);
    previousAnimation.cancel();
  }
  if (wasVisible === shouldExpand && !previousAnimation) {
    panel.inert = !shouldExpand;
    return;
  }

  let hiddenAncestor = panel.parentElement;
  while (hiddenAncestor && !hiddenAncestor.hidden) hiddenAncestor = hiddenAncestor.parentElement;
  const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canAnimate = typeof panel.animate === 'function' && !reducedMotion && !document.hidden && !hiddenAncestor;

  if (!canAnimate) {
    panel.hidden = !shouldExpand;
    panel.inert = !shouldExpand;
    panel.classList.remove('is-opening', 'is-closing');
    panel.style.removeProperty('overflow');
    return;
  }

  if (shouldExpand) {
    panel.hidden = false;
    panel.inert = false;
  } else {
    panel.inert = true;
  }

  const targetHeight = shouldExpand ? Math.max(0, panel.scrollHeight) : 0;
  const targetOpacity = shouldExpand ? 1 : 0;
  panel.style.overflow = 'hidden';
  panel.classList.toggle('is-opening', shouldExpand);
  panel.classList.toggle('is-closing', !shouldExpand);

  const animation = panel.animate([
    { height: `${startHeight}px`, opacity: startOpacity, transform: shouldExpand ? 'translateY(-5px)' : 'translateY(0)' },
    { height: `${targetHeight}px`, opacity: targetOpacity, transform: shouldExpand ? 'translateY(0)' : 'translateY(-4px)' }
  ], {
    duration: shouldExpand ? 260 : 190,
    easing: 'cubic-bezier(.22,.68,.18,1)',
    fill: 'both'
  });
  disclosurePanelAnimations.set(panel, { animation, expanded: shouldExpand });
  animation.onfinish = () => {
    const activeState = disclosurePanelAnimations.get(panel);
    if (!activeState || activeState.animation !== animation) return;
    disclosurePanelAnimations.delete(panel);
    animation.cancel();
    panel.style.removeProperty('overflow');
    panel.classList.remove('is-opening', 'is-closing');
    panel.hidden = !shouldExpand;
    panel.inert = !shouldExpand;
  };
}

// EN: Highlights a changed automatic EQ value without forcing synchronous layout.
// RU: Подсвечивает новое значение EQ без принудительного синхронного пересчёта layout.
// UK: Підсвічує нове значення EQ без примусового синхронного перерахунку layout.
const graphicEqBandAnimations = new WeakMap();
function animateGraphicEqBandChange(band) {
  if (!band || typeof band.animate !== 'function') return;
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const previous = graphicEqBandAnimations.get(band);
  if (previous) {
    graphicEqBandAnimations.delete(band);
    previous.cancel();
  }
  const animation = band.animate([
    { transform: 'translateY(0) scale(1)', filter: 'brightness(1)' },
    { transform: 'translateY(-2px) scale(1.015)', filter: 'brightness(1.16)' },
    { transform: 'translateY(0) scale(1)', filter: 'brightness(1)' }
  ], { duration: 390, easing: 'cubic-bezier(.2,.72,.25,1)' });
  graphicEqBandAnimations.set(band, animation);
  animation.onfinish = () => {
    if (graphicEqBandAnimations.get(band) !== animation) return;
    graphicEqBandAnimations.delete(band);
  };
}

// EN: Drives the five EQ meter columns from live FFT energy in the matching frequency ranges.
// RU: Двигает пять индикаторов эквалайзера по реальной FFT-энергии соответствующих частот.
// UK: Рухається п'ять індикаторів еквалайзера за реальною FFT-енергією відповідних частот.
const GRAPHIC_EQ_METER_CENTERS = [60, 250, 1000, 4000, 12000];
function updateGraphicEqReactiveMeters(bins = spectrumState.target) {
  const hasLiveSignal = spectrumState.captureActive && Array.isArray(bins) && bins.length > 0;
  const minFrequency = 35;
  const maxFrequency = 17000;
  const logRange = Math.log(maxFrequency / minFrequency);

  graphicEqMeterFills.forEach((fill, index) => {
    if (!fill) return;
    let level = 0;
    if (hasLiveSignal) {
      const center = GRAPHIC_EQ_METER_CENTERS[index];
      const lowFrequency = Math.max(minFrequency, center / Math.SQRT2);
      const highFrequency = Math.min(maxFrequency, center * Math.SQRT2);
      const start = Math.max(0, Math.min(bins.length - 1, Math.floor(Math.log(lowFrequency / minFrequency) / logRange * bins.length)));
      const end = Math.max(start + 1, Math.min(bins.length, Math.ceil(Math.log(highFrequency / minFrequency) / logRange * bins.length)));
      let sum = 0;
      let peak = 0;
      let count = 0;
      for (let bin = start; bin < end; bin += 1) {
        const value = Math.max(0, Math.min(1, Number(bins[bin]) || 0));
        sum += value;
        peak = Math.max(peak, value);
        count += 1;
      }
      const energy = count ? (sum / count) * 0.48 + peak * 0.52 : 0;
      // Lift quiet detail slightly while retaining headroom for strong transients.
      level = Math.pow(Math.max(0, Math.min(1, (energy - 0.018) / 0.48)), 0.72);
    }
    const percent = Math.round(level * 100);
    fill.style.setProperty('--eq-meter-level', level.toFixed(3));
    const meter = fill.parentElement;
    if (meter) {
      meter.classList.toggle('is-active', hasLiveSignal && percent > 3);
      meter.setAttribute('aria-hidden', 'true');
    }
  });
}

function ensureGraphicEqPresetOptions() {
  if (!graphicEqPresetSelect || graphicEqPresetSelect.dataset.catalogReady === 'true' ||
      typeof VCPEqPresets === 'undefined' || !Array.isArray(VCPEqPresets.catalog)) return;
  VCPEqPresets.catalog.forEach((preset) => {
    const option = document.createElement('option');
    option.value = preset.id;
    option.dataset.i18n = preset.labelKey;
    option.textContent = t(preset.labelKey);
    graphicEqPresetSelect.append(option);
  });
  graphicEqPresetSelect.dataset.catalogReady = 'true';
}

function getSelectedGraphicEqPresetId() {
  if (graphicEqAuto) return 'auto';
  if (typeof VCPEqPresets !== 'undefined' && VCPEqPresets && typeof VCPEqPresets.findMatching === 'function') {
    return VCPEqPresets.findMatching(graphicEqBands) || 'custom';
  }
  return 'custom';
}

async function applyGraphicEqPreset(presetId) {
  if (presetId === 'auto') {
    await setGraphicEqAuto(true);
    return;
  }
  const preset = typeof VCPEqPresets !== 'undefined' && VCPEqPresets && typeof VCPEqPresets.get === 'function'
    ? VCPEqPresets.get(presetId) : null;
  if (!preset) return;
  const previousBands = [...graphicEqBands];
  const previousAuto = graphicEqAuto;
  graphicEqBands = [...preset.bands];
  graphicEqAuto = false;
  updateGraphicEqUI();
  if (!(await persistGraphicEqSettings())) {
    graphicEqBands = previousBands;
    graphicEqAuto = previousAuto;
    updateGraphicEqUI();
  } else {
    showStatus(t('mediaEqualizerPresetApplied', { preset: t(preset.labelKey) }));
  }
}

function getDisplayedGraphicEqBands() {
  const autoBandsAvailable = autoGenreEnabled && autoGenreStatus && autoGenreStatus.enabled === true &&
    autoGenreStatus.active === true && Array.isArray(autoGenreStatus.graphicEqBands) &&
    autoGenreStatus.graphicEqBands.length === 5 && autoGenreStatus.graphicEqBands.every((value) => Number.isFinite(value));
  const displayed = graphicEqAuto
    ? (autoBandsAvailable ? autoGenreStatus.graphicEqBands : [-1, 0, 0, 1, 1])
    : graphicEqBands;
  return displayed.map((value) => Math.max(-12, Math.min(12, Math.round(Number(value) || 0))));
}

function updateGraphicEqUI() {
  ensureGraphicEqPresetOptions();
  if (graphicEqPresetSelect) {
    graphicEqPresetSelect.value = getSelectedGraphicEqPresetId();
    graphicEqPresetSelect.disabled = !settingsPreferencesReady;
  }
  if (graphicEqEnabledToggle) {
    graphicEqEnabledToggle.checked = graphicEqEnabled;
    graphicEqEnabledToggle.disabled = !settingsPreferencesReady;
  }
  // Keep the visual readout aligned with the audio engine and reuse the exact
  // displayed values when the user changes from AUTO to MANUAL.
  const displayedBands = getDisplayedGraphicEqBands();
  if (graphicEqAutoToggle) {
    graphicEqAutoToggle.textContent = t(graphicEqAuto ? 'mediaEqualizerAuto' : 'mediaEqualizerManual');
    graphicEqAutoToggle.classList.toggle('is-active', graphicEqAuto);
    graphicEqAutoToggle.setAttribute('aria-pressed', String(graphicEqAuto));
    graphicEqAutoToggle.setAttribute('aria-label', t(graphicEqAuto ? 'mediaEqualizerAutoTitle' : 'mediaEqualizerManualTitle'));
    graphicEqAutoToggle.title = t(graphicEqAuto ? 'mediaEqualizerAutoTitle' : 'mediaEqualizerManualTitle');
    graphicEqAutoToggle.disabled = !settingsPreferencesReady;
  }
  graphicEqBandInputs.forEach((input, index) => {
    if (!input) return;
    const value = Math.max(-12, Math.min(12, Math.round((Number(displayedBands[index]) || 0) * 2) / 2));
    const previousValue = Number(input.value);
    const valueChanged = Number.isFinite(previousValue) && previousValue !== value;
    input.value = String(value);
    // AUTO controls are live indicators, not disabled grey controls. A user can grab
    // any band; the existing change handler captures the chosen value and switches to Manual.
    input.disabled = !settingsPreferencesReady || !graphicEqEnabled;
    const band = input.closest ? input.closest('.media-eq-band') : input.parentElement;
    if (band) {
      if (valueChanged) animateGraphicEqBandChange(band);
      band.classList.toggle('is-auto', graphicEqAuto && graphicEqEnabled);
      band.classList.toggle('is-manual', !graphicEqAuto && graphicEqEnabled);
      band.classList.toggle('is-disabled', !graphicEqEnabled || !settingsPreferencesReady);
    }
    const formattedValue = Number.isInteger(value) ? String(value) : value.toFixed(1);
    if (graphicEqBandValues[index]) graphicEqBandValues[index].textContent = `${value > 0 ? '+' : ''}${formattedValue} dB`;
    input.setAttribute('aria-valuetext', `${formattedValue} dB`);
  });
  if (graphicEqResetBtn) graphicEqResetBtn.disabled = !settingsPreferencesReady || graphicEqAuto;
  updateGraphicEqReactiveMeters();
  updateParametricEqUI();
  if (graphicEqDisclosure) {
    const label = t(graphicEqExpanded ? 'mediaEqualizerHide' : 'mediaEqualizerShow');
    graphicEqDisclosure.setAttribute('aria-expanded', String(graphicEqExpanded));
    graphicEqDisclosure.setAttribute('aria-label', label);
    graphicEqDisclosure.setAttribute('title', label);
    graphicEqDisclosure.classList.toggle('is-active', graphicEqExpanded);
  }
  if (graphicEqPanel) setAnimatedDisclosurePanel(graphicEqPanel, graphicEqExpanded);
}

function getParametricEqActiveBandIndices() {
  return VCPParametricEq.activeIndices(parametricEqMode);
}

function getDisplayedParametricEqBands() {
  if (!parametricEqAuto) return VCPParametricEq.normalizeBands(parametricEqBands);
  const status = autoGenreStatus && typeof autoGenreStatus === 'object' ? autoGenreStatus : null;
  const detected = Boolean(autoGenreEnabled && status && status.enabled === true && status.active === true &&
    typeof status.genre === 'string' && Object.prototype.hasOwnProperty.call(AUTO_GENRE_LABELS, status.genre));
  if (!detected) return VCPParametricEq.createDefaultBands();
  const entry = Array.isArray(VCPGenres.catalog) ? VCPGenres.catalog.find((item) => item.id === status.genre) : null;
  return VCPParametricEq.buildAutoBands(status.genre, status.graphicEqBands, entry ? entry.family : 'neutral');
}

function createParametricEqBandRow(index) {
  const band = getDisplayedParametricEqBands()[index];
  const row = document.createElement('div');
  row.className = 'parametric-eq-row';
  row.dataset.parametricBandIndex = String(index);
  row.style.setProperty('--peq-row-index', String(index));

  const title = document.createElement('div');
  title.className = 'parametric-eq-row-title';
  const titleText = document.createElement('strong');
  titleText.textContent = `${t('parametricEqBand')} ${index + 1}`;
  const frequencyText = document.createElement('small');
  frequencyText.textContent = band.frequency >= 1000 ? `${Number((band.frequency / 1000).toFixed(2))} kHz` : `${band.frequency} Hz`;
  title.append(titleText, frequencyText);

  const frequencyLabel = document.createElement('label');
  frequencyLabel.className = 'parametric-eq-field';
  const frequencyCaption = document.createElement('span');
  frequencyCaption.textContent = t('parametricEqFrequency');
  const frequencyInput = document.createElement('input');
  frequencyInput.type = 'number';
  frequencyInput.min = String(VCPParametricEq.MIN_FREQUENCY);
  frequencyInput.max = String(VCPParametricEq.MAX_FREQUENCY);
  frequencyInput.step = '0.1';
  frequencyInput.dataset.parametricField = 'frequency';
  frequencyInput.setAttribute('aria-label', `${t('parametricEqBand')} ${index + 1}: ${t('parametricEqFrequency')}`);
  frequencyLabel.append(frequencyCaption, frequencyInput);

  const gainLabel = document.createElement('label');
  gainLabel.className = 'parametric-eq-field';
  const gainCaption = document.createElement('span');
  gainCaption.textContent = t('parametricEqGain');
  const gainControl = document.createElement('div');
  gainControl.className = 'parametric-eq-gain-control';
  const gainInput = document.createElement('input');
  gainInput.type = 'range';
  gainInput.min = String(VCPParametricEq.MIN_GAIN);
  gainInput.max = String(VCPParametricEq.MAX_GAIN);
  gainInput.step = '0.5';
  gainInput.dataset.parametricField = 'gain';
  gainInput.setAttribute('aria-label', `${t('parametricEqBand')} ${index + 1}: ${t('parametricEqGain')}`);
  const gainOutput = document.createElement('output');
  gainControl.append(gainInput, gainOutput);
  gainLabel.append(gainCaption, gainControl);

  const qLabel = document.createElement('label');
  qLabel.className = 'parametric-eq-field';
  const qCaption = document.createElement('span');
  qCaption.textContent = t('parametricEqQ');
  const qInput = document.createElement('input');
  qInput.type = 'number';
  qInput.min = String(VCPParametricEq.MIN_Q);
  qInput.max = String(VCPParametricEq.MAX_Q);
  qInput.step = '0.1';
  qInput.dataset.parametricField = 'q';
  qInput.setAttribute('aria-label', `${t('parametricEqBand')} ${index + 1}: ${t('parametricEqQ')}`);
  qLabel.append(qCaption, qInput);

  frequencyInput.addEventListener('change', () => { void setParametricEqBand(index, 'frequency', frequencyInput.value); });
  qInput.addEventListener('change', () => { void setParametricEqBand(index, 'q', qInput.value); });
  gainInput.addEventListener('input', () => {
    const value = Math.round((Number(gainInput.value) || 0) * 2) / 2;
    gainOutput.textContent = `${value > 0 ? '+' : ''}${value.toFixed(1)} dB`;
  });
  gainInput.addEventListener('change', () => { void setParametricEqBand(index, 'gain', gainInput.value); });

  row.append(title, frequencyLabel, gainLabel, qLabel);
  return { index, row, titleText, frequencyText, frequencyInput, gainInput, gainOutput, qInput };
}

function renderParametricEqBandRows() {
  if (!parametricEqBandsContainer) return;
  const fragment = document.createDocumentFragment();
  parametricEqBandControls = getParametricEqActiveBandIndices().map((index) => {
    const controls = createParametricEqBandRow(index);
    fragment.append(controls.row);
    return controls;
  });
  parametricEqBandsContainer.replaceChildren(fragment);
  parametricEqBandsContainer.dataset.renderedMode = parametricEqMode;
}

function updateParametricEqUI() {
  if (!parametricEqBandsContainer) return;
  if (parametricEqBandsContainer.dataset.renderedMode !== parametricEqMode) renderParametricEqBandRows();
  if (parametricEqBody) setAnimatedDisclosurePanel(parametricEqBody, parametricEqExpanded);
  if (parametricEqDisclosure) {
    const labelKey = parametricEqExpanded ? 'parametricEqCollapse' : 'parametricEqExpand';
    const label = t(labelKey);
    parametricEqDisclosure.setAttribute('aria-expanded', String(parametricEqExpanded));
    parametricEqDisclosure.setAttribute('aria-label', label);
    parametricEqDisclosure.title = label;
    parametricEqDisclosure.classList.toggle('is-expanded', parametricEqExpanded);
    if (parametricEqDisclosureLabel) parametricEqDisclosureLabel.textContent = label;
  }
  if (parametricEqEnabledToggle) {
    parametricEqEnabledToggle.checked = parametricEqEnabled;
    parametricEqEnabledToggle.disabled = !settingsPreferencesReady;
  }
  if (parametricEqModeSelect) {
    parametricEqModeSelect.value = parametricEqMode;
    parametricEqModeSelect.disabled = !settingsPreferencesReady;
  }
  if (parametricEqAutoModeSelect) {
    parametricEqAutoModeSelect.value = parametricEqAuto ? 'auto' : 'manual';
    parametricEqAutoModeSelect.disabled = !settingsPreferencesReady;
  }
  if (parametricEqResetBtn) parametricEqResetBtn.disabled = !settingsPreferencesReady;
  if (parametricEqPreampSlider) {
    parametricEqPreampSlider.value = String(parametricEqPreampDb);
    parametricEqPreampSlider.disabled = !settingsPreferencesReady || !parametricEqEnabled;
  }
  if (parametricEqPreampValue) parametricEqPreampValue.textContent = `${parametricEqPreampDb > 0 ? '+' : ''}${parametricEqPreampDb.toFixed(1)} dB`;

  const displayedBands = getDisplayedParametricEqBands();
  const status = autoGenreStatus && typeof autoGenreStatus === 'object' ? autoGenreStatus : null;
  const detected = Boolean(parametricEqAuto && autoGenreEnabled && status && status.enabled === true && status.active === true &&
    typeof status.genre === 'string' && Object.prototype.hasOwnProperty.call(AUTO_GENRE_LABELS, status.genre));
  if (parametricEqAutoStatus) {
    if (!parametricEqAuto) {
      parametricEqAutoStatus.textContent = t('parametricEqManualActive');
      parametricEqAutoStatus.classList.remove('is-active');
    } else if (detected) {
      const genreLabel = t(AUTO_GENRE_LABELS[status.genre]);
      parametricEqAutoStatus.textContent = `${t('parametricEqAutoActive')}: ${genreLabel}`;
      parametricEqAutoStatus.classList.add('is-active');
    } else {
      parametricEqAutoStatus.textContent = t('parametricEqAutoWaiting');
      parametricEqAutoStatus.classList.remove('is-active');
    }
  }

  parametricEqBandControls.forEach((controls) => {
    const band = displayedBands[controls.index];
    controls.titleText.textContent = `${t('parametricEqBand')} ${controls.index + 1}`;
    controls.frequencyText.textContent = band.frequency >= 1000
      ? `${Number((band.frequency / 1000).toFixed(2))} kHz` : `${band.frequency} Hz`;
    controls.frequencyInput.value = String(band.frequency);
    controls.gainInput.value = String(band.gain);
    controls.gainOutput.textContent = `${band.gain > 0 ? '+' : ''}${band.gain.toFixed(1)} dB`;
    controls.qInput.value = band.q.toFixed(1);
    const disabled = !settingsPreferencesReady || !parametricEqEnabled || parametricEqAuto;
    controls.frequencyInput.disabled = disabled;
    controls.gainInput.disabled = disabled;
    controls.qInput.disabled = disabled;
    controls.row.classList.toggle('is-disabled', disabled);
    // AUTO rows are read-only previews of the active genre curve, not unavailable content.
    controls.row.classList.toggle('is-auto', parametricEqAuto);
  });
}

async function persistParametricEqSettings() {
  const settings = {
    parametricEqEnabled,
    parametricEqAuto,
    parametricEqMode,
    parametricEqBands: VCPParametricEq.normalizeBands(parametricEqBands),
    parametricEqPreampDb
  };
  try {
    await writeLocalSettings(settings);
    if (currentTabHasCapture()) await sendVolume(Number.parseInt(slider.value, 10));
    else showStatus(t('audioSettingsSavedPendingCapture'));
    return true;
  } catch (error) {
    showStatus(t('settingsSaveError'), true);
    return false;
  }
}

async function setParametricEqPreampDb(rawValue) {
  const next = Math.max(-12, Math.min(6, Math.round(Number(rawValue) * 2) / 2));
  if (!Number.isFinite(next)) return;
  const previous = parametricEqPreampDb;
  parametricEqPreampDb = next;
  updateParametricEqUI();
  if (!(await persistParametricEqSettings())) {
    parametricEqPreampDb = previous;
    updateParametricEqUI();
  }
}

async function setParametricEqEnabled(enabled) {
  const previous = parametricEqEnabled;
  parametricEqEnabled = enabled === true;
  updateParametricEqUI();
  if (!(await persistParametricEqSettings())) {
    parametricEqEnabled = previous;
    updateParametricEqUI();
  }
}

async function setParametricEqAuto(enabled) {
  const previous = parametricEqAuto;
  parametricEqAuto = enabled === true;
  updateParametricEqUI();
  if (!(await persistParametricEqSettings())) {
    parametricEqAuto = previous;
    updateParametricEqUI();
  }
}

async function setParametricEqMode(mode) {
  if (!VCPParametricEq.isValidMode(mode)) return;
  const previous = parametricEqMode;
  parametricEqMode = mode;
  renderParametricEqBandRows();
  updateParametricEqUI();
  if (!(await persistParametricEqSettings())) {
    parametricEqMode = previous;
    renderParametricEqBandRows();
    updateParametricEqUI();
  }
}

async function setParametricEqBand(index, field, rawValue) {
  if (!Number.isInteger(index) || index < 0 || index >= 20 || !['frequency', 'gain', 'q'].includes(field)) return;
  const limits = field === 'frequency'
    ? [VCPParametricEq.MIN_FREQUENCY, VCPParametricEq.MAX_FREQUENCY]
    : field === 'gain' ? [VCPParametricEq.MIN_GAIN, VCPParametricEq.MAX_GAIN] : [VCPParametricEq.MIN_Q, VCPParametricEq.MAX_Q];
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) { updateParametricEqUI(); return; }
  const precision = 10;
  const nextValue = Math.round(Math.max(limits[0], Math.min(limits[1], parsed)) * precision) / precision;
  const previousBands = parametricEqBands.map((band) => ({ ...band }));
  const previousAuto = parametricEqAuto;
  parametricEqAuto = false;
  parametricEqBands[index] = { ...parametricEqBands[index], [field]: nextValue };
  updateParametricEqUI();
  if (!(await persistParametricEqSettings())) {
    parametricEqBands = previousBands;
    parametricEqAuto = previousAuto;
    updateParametricEqUI();
  }
}

async function resetParametricEq() {
  const previousBands = parametricEqBands.map((band) => ({ ...band }));
  const previousAuto = parametricEqAuto;
  parametricEqAuto = false;
  parametricEqBands = VCPParametricEq.createDefaultBands();
  updateParametricEqUI();
  if (!(await persistParametricEqSettings())) {
    parametricEqBands = previousBands;
    parametricEqAuto = previousAuto;
    updateParametricEqUI();
  }
}

async function persistGraphicEqSettings() {
  const settings = { graphicEqEnabled, graphicEqAuto, graphicEqBands: [...graphicEqBands] };
  try {
    await writeLocalSettings(settings);
    const volumePercent = Number.parseInt(slider.value, 10) || 100;
    if (currentTabHasCapture()) await sendVolume(volumePercent);
    else showStatus(t('audioSettingsSavedPendingCapture'));
    return true;
  } catch (error) {
    showStatus(t('settingsSaveError'), true);
    return false;
  }
}

async function setGraphicEqAuto(enabled) {
  const previous = graphicEqAuto;
  graphicEqAuto = enabled === true;
  updateGraphicEqUI();
  if (!(await persistGraphicEqSettings())) {
    graphicEqAuto = previous;
    updateGraphicEqUI();
  }
}

async function setGraphicEqEnabled(enabled) {
  const previous = graphicEqEnabled;
  graphicEqEnabled = enabled === true;
  updateGraphicEqUI();
  if (!(await persistGraphicEqSettings())) {
    graphicEqEnabled = previous;
    updateGraphicEqUI();
  }
}

async function setGraphicEqBand(index, value) {
  if (!Number.isInteger(index) || index < 0 || index >= 5) return;
  const previous = [...graphicEqBands];
  const previousAuto = graphicEqAuto;
  if (graphicEqAuto) graphicEqBands = getDisplayedGraphicEqBands();
  graphicEqAuto = false;
  const next = Math.max(-12, Math.min(12, Math.round(Number(value) || 0)));
  graphicEqBands[index] = next;
  updateGraphicEqUI();
  if (!(await persistGraphicEqSettings())) {
    graphicEqBands = previous;
    graphicEqAuto = previousAuto;
    updateGraphicEqUI();
  }
}

async function resetGraphicEq() {
  if (graphicEqAuto) return;
  const previous = [...graphicEqBands];
  graphicEqBands = [0, 0, 0, 0, 0];
  updateGraphicEqUI();
  if (!(await persistGraphicEqSettings())) {
    graphicEqBands = previous;
    updateGraphicEqUI();
  }
}

let mediaSeekDragging = false;
let mediaSeekActionInFlight = false;
let mediaStatusRefreshInFlight = false;
let lastMediaTimeline = null;
let mediaTimelineAnchorAt = 0;

function getMediaTimelineNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function formatMediaTime(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return '0:00';
  const total = Math.floor(value);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function updateMediaSeekBar(timeline = null) {
  if (!mediaSeekBar) return;
  if (timeline && typeof timeline === 'object') {
    lastMediaTimeline = timeline;
    mediaTimelineAnchorAt = getMediaTimelineNow();
  }
  const state = lastMediaTimeline;
  const available = Boolean(state && state.timelineAvailable === true &&
    Number.isFinite(Number(state.currentTime)) && Number.isFinite(Number(state.seekStart)) &&
    Number.isFinite(Number(state.seekEnd)) && Number(state.seekEnd) > Number(state.seekStart));
  mediaSeekBar.dataset.timelineAvailable = String(available);
  if (!available) {
    mediaSeekBar.min = '0';
    mediaSeekBar.max = '1';
    if (!mediaSeekDragging) mediaSeekBar.value = '0';
    if (mediaSeekCurrentTime) mediaSeekCurrentTime.textContent = '0:00';
    if (mediaSeekEndTime) mediaSeekEndTime.textContent = '0:00';
    mediaSeekBar.style.setProperty('--media-seek-progress', '0%');
    mediaSeekBar.title = t('mediaSeekBarUnavailable');
  } else {
    const start = Number(state.seekStart);
    const end = Number(state.seekEnd);
    // The site status is polled less frequently to avoid repeated page injections.
    // Advance the displayed clock locally between snapshots so it does not jump
    // by two seconds when a 1.5-second poll crosses a whole-second boundary.
    const elapsedSinceSnapshot = state.playing === true && mediaTimelineAnchorAt > 0
      ? Math.max(0, (getMediaTimelineNow() - mediaTimelineAnchorAt) / 1000)
      : 0;
    const estimatedCurrent = Number(state.currentTime) + elapsedSinceSnapshot;
    const current = Math.max(start, Math.min(end, estimatedCurrent));
    mediaSeekBar.min = String(start);
    mediaSeekBar.max = String(end);
    mediaSeekBar.step = '0.1';
    if (!mediaSeekDragging) mediaSeekBar.value = String(current);
    const displayedCurrent = mediaSeekDragging ? Number(mediaSeekBar.value) : current;
    const isLiveWindow = state.live === true;
    if (mediaSeekCurrentTime) mediaSeekCurrentTime.textContent = formatMediaTime(isLiveWindow ? displayedCurrent - start : displayedCurrent);
    if (mediaSeekEndTime) mediaSeekEndTime.textContent = formatMediaTime(isLiveWindow ? end - start : end);
    const progressTime = mediaSeekDragging ? Number(mediaSeekBar.value) : current;
    const progress = Math.max(0, Math.min(100, ((progressTime - start) / (end - start)) * 100));
    mediaSeekBar.style.setProperty('--media-seek-progress', `${progress}%`);
    mediaSeekBar.title = t('mediaSeekBarLabel');
  }
  mediaSeekBar.disabled = !available || !currentTabHasCapture() || mediaSeekActionInFlight;
}

function setMediaPlaybackState(playing) {
  const isPlaying = playing === true;
  if (mediaPlayIcon) mediaPlayIcon.hidden = isPlaying;
  if (mediaPauseIcon) mediaPauseIcon.hidden = !isPlaying;
  if (mediaPlayPauseBtn) mediaPlayPauseBtn.setAttribute('aria-pressed', String(isPlaying));
  if (mediaPlayPauseBtn) {
    const label = t(isPlaying ? 'mediaPause' : 'mediaPlay');
    mediaPlayPauseBtn.setAttribute('aria-label', label);
    mediaPlayPauseBtn.setAttribute('title', label);
  }
}

// The extension's media transport belongs to the active tab-capture session.
// When capture is off, never leave a stale site-playing state (pause glyph / "Playing")
// in the extension UI. The site itself may continue playing independently.
function setMediaInactiveState() {
  setMediaPlaybackState(false);
  lastMediaTimeline = null;
  mediaTimelineAnchorAt = 0;
  mediaSeekDragging = false;
  updateMediaSeekBar(null);
  setMediaModesState(false, false, 'off', 'off');
  if (!mediaControlStatus) return;
  mediaControlStatus.classList.remove('is-error');
  const statusKey = !currentTabSupportsCapture
    ? 'siteNotSupported'
    : (extensionCaptureActive ? 'mediaCaptureOtherTab' : 'mediaExtensionOff');
  mediaControlStatus.textContent = t(statusKey);
}

function setMediaShuffleState(mode) {
  if (!mediaShuffleBtn) return;
  const shuffleMode = ['off', 'shuffle', 'smart'].includes(mode) ? mode : 'off';
  const enabled = shuffleMode !== 'off';
  const labelKey = shuffleMode === 'smart' ? 'mediaShuffleSmart' : shuffleMode === 'shuffle' ? 'mediaShuffleOn' : 'mediaShuffleOff';
  const label = currentTabPlatform === 'tiktok'
    ? t(enabled ? 'mediaTikTokShuffleOn' : 'mediaTikTokShuffleOff')
    : currentTabPlatform === 'twitch'
      ? t(enabled ? 'mediaTwitchShuffleOn' : 'mediaTwitchShuffleOff')
      : currentTabPlatform === 'kick'
        ? t(enabled ? 'mediaKickShuffleOn' : 'mediaKickShuffleOff')
        : t(labelKey);
  mediaShuffleBtn.classList.toggle('is-active', enabled);
  mediaShuffleBtn.classList.toggle('is-smart-shuffle', shuffleMode === 'smart');
  mediaShuffleBtn.dataset.shuffleMode = shuffleMode;
  mediaShuffleBtn.setAttribute('aria-pressed', String(enabled));
  mediaShuffleBtn.setAttribute('aria-label', label);
  mediaShuffleBtn.setAttribute('title', label);
  const badge = document.getElementById('mediaShuffleSmartBadge');
  if (badge) badge.hidden = shuffleMode !== 'smart';
}

function setMediaRepeatState(mode) {
  if (!mediaRepeatBtn) return;
  const repeatMode = ['off', 'context', 'track'].includes(mode) ? mode : 'off';
  const enabled = repeatMode !== 'off';
  const labelKey = repeatMode === 'track' ? 'mediaRepeatTrack' : repeatMode === 'context' ? 'mediaRepeatAll' : 'mediaRepeatOff';
  const label = currentTabPlatform === 'tiktok'
    ? t(enabled ? 'mediaTikTokRepeatOn' : 'mediaTikTokRepeatOff')
    : currentTabPlatform === 'twitch'
      ? t(enabled ? 'mediaTwitchRepeatOn' : 'mediaTwitchRepeatOff')
      : currentTabPlatform === 'kick'
        ? t(enabled ? 'mediaKickRepeatOn' : 'mediaKickRepeatOff')
        : t(labelKey);
  mediaRepeatBtn.classList.toggle('is-active', enabled);
  mediaRepeatBtn.classList.toggle('is-track-repeat', repeatMode === 'track');
  mediaRepeatBtn.setAttribute('aria-pressed', String(enabled));
  mediaRepeatBtn.setAttribute('aria-label', label);
  mediaRepeatBtn.setAttribute('title', label);
  const badge = document.getElementById('mediaRepeatOneBadge');
  if (badge) badge.hidden = repeatMode !== 'track';
}

function setMediaModesState(shuffle, repeat, repeatMode, shuffleMode) {
  setMediaShuffleState(shuffleMode || (shuffle ? 'shuffle' : 'off'));
  setMediaRepeatState(repeatMode || (repeat ? 'context' : 'off'));
}

function updateMediaTransportAvailability() {
  const isTikTokTab = currentTabPlatform === 'tiktok';
  const isTwitchTab = currentTabPlatform === 'twitch';
  const isKickTab = currentTabPlatform === 'kick';
  const isYouTubeTab = currentTabPlatform === 'youtube' && !/^https:\/\/music\.youtube\.com(?:[/:?#]|$)/i.test(String(currentTabUrl || ''));
  const supportsPlaylistTransport = ['youtube', 'spotify', 'soundcloud'].includes(currentTabPlatform);
  const supportsVideoNavigation = supportsPlaylistTransport || isTikTokTab || isTwitchTab || isKickTab;
  const captureAvailableHere = currentTabHasCapture();
  const previousButton = document.getElementById('mediaPreviousBtn');
  const nextButton = document.getElementById('mediaNextBtn');
  const navigationControls = [previousButton, nextButton].filter(Boolean);
  const modeControls = [mediaShuffleBtn, mediaRepeatBtn].filter(Boolean);
  const supportsShuffleRepeat = supportsPlaylistTransport || isTikTokTab || isTwitchTab || isKickTab;
  const seekControls = [document.getElementById('mediaSeekBackBtn'), document.getElementById('mediaSeekForwardBtn')].filter(Boolean);
  navigationControls.forEach((button) => {
    button.disabled = !supportsVideoNavigation || !captureAvailableHere;
    const label = button === previousButton && isYouTubeTab
      ? t('mediaPreviousWatchedVideo')
      : isTikTokTab
        ? t(button === previousButton ? 'mediaTikTokPreviousVideo' : 'mediaTikTokNextVideo')
        : isTwitchTab
          ? t(button === previousButton ? 'mediaTwitchPreviousItem' : 'mediaTwitchNextItem')
          : isKickTab
            ? t(button === previousButton ? 'mediaKickPreviousItem' : 'mediaKickNextItem')
            : t(button.dataset.i18nAriaLabel || 'mediaNext');
    button.setAttribute('aria-label', label);
    if (!captureAvailableHere) {
      button.title = t(extensionCaptureActive ? 'mediaCaptureOtherTab' : (currentTabSupportsCapture ? 'mediaExtensionOff' : 'siteNotSupported'));
    } else if (!supportsVideoNavigation) {
      button.title = t('mediaTransportUseNativePlayer');
    } else {
      button.title = label;
    }
  });
  modeControls.forEach((button) => {
    button.disabled = !supportsShuffleRepeat || !captureAvailableHere;
    button.title = !captureAvailableHere
      ? t(extensionCaptureActive ? 'mediaCaptureOtherTab' : (currentTabSupportsCapture ? 'mediaExtensionOff' : 'siteNotSupported'))
      : (isTikTokTab
        ? t(button === mediaShuffleBtn ? 'mediaTikTokShuffleTooltip' : 'mediaTikTokRepeatTooltip')
        : isTwitchTab
          ? t(button === mediaShuffleBtn ? 'mediaTwitchShuffleTooltip' : 'mediaTwitchRepeatTooltip')
          : isKickTab
            ? t(button === mediaShuffleBtn ? 'mediaKickShuffleTooltip' : 'mediaKickRepeatTooltip')
            : (!supportsShuffleRepeat ? t('mediaTransportUseNativePlayer') : (button.getAttribute('aria-label') || '')));
  });
  const supportsDirectSeeking = ['youtube', 'spotify', 'soundcloud', 'tiktok', 'twitch', 'kick'].includes(currentTabPlatform);
  seekControls.forEach((button) => {
    button.disabled = !supportsDirectSeeking || !captureAvailableHere;
    button.title = !captureAvailableHere
      ? t(extensionCaptureActive ? 'mediaCaptureOtherTab' : (currentTabSupportsCapture ? 'mediaExtensionOff' : 'siteNotSupported'))
      : (!supportsDirectSeeking ? t('mediaErrorSeekUnavailable') : (button.getAttribute('aria-label') || ''));
  });
  if (mediaSeekBar) updateMediaSeekBar(lastMediaTimeline);
  if (mediaPlayPauseBtn) {
    mediaPlayPauseBtn.disabled = !currentTabSupportsCapture || !captureAvailableHere;
    if (!captureAvailableHere) {
      const unavailableLabel = t(extensionCaptureActive ? 'mediaCaptureOtherTab' : (currentTabSupportsCapture ? 'mediaExtensionOff' : 'siteNotSupported'));
      mediaPlayPauseBtn.setAttribute('title', unavailableLabel);
      mediaPlayPauseBtn.setAttribute('aria-label', unavailableLabel);
    } else {
      const isPlaying = mediaPlayPauseBtn.getAttribute('aria-pressed') === 'true';
      const availableLabel = t(isPlaying ? 'mediaPause' : 'mediaPlay');
      mediaPlayPauseBtn.setAttribute('title', availableLabel);
      mediaPlayPauseBtn.setAttribute('aria-label', availableLabel);
    }
  }
}

function shouldPollMediaPlaybackState() {
  return !document.hidden && settingsPanel?.hidden !== false && showMediaControls &&
    mediaControlsExpanded && currentTabHasCapture();
}

async function refreshMediaPlaybackState() {
  if (mediaStatusRefreshInFlight) return;
  if (!currentTabHasCapture()) {
    setMediaInactiveState();
    updateMediaTransportAvailability();
    return;
  }
  mediaStatusRefreshInFlight = true;
  const requestedTabId = currentTabId;
  try {
    const result = await chrome.runtime.sendMessage({ type: 'MEDIA_CONTROL', action: 'status', tabId: requestedTabId });
    // Ignore a late page response if capture was disabled or moved to another tab.
    if (currentTabId !== requestedTabId || !currentTabHasCapture()) {
      setMediaInactiveState();
      updateMediaTransportAvailability();
      return;
    }
    if (result && result.success === true) {
      setMediaPlaybackState(result.playing === true);
      setMediaModesState(result.shuffle === true, result.repeat === true, result.repeatMode, result.shuffleMode);
      updateMediaSeekBar(result);
      if (mediaControlStatus && !mediaControlStatus.classList.contains('is-error')) {
        mediaControlStatus.textContent = t(result.playing ? 'mediaPlaying' : 'mediaPaused');
      }
    }
  } catch (_) {
    // Keep the inactive/default state; media status must never imply extension playback while capture is off.
  } finally {
    mediaStatusRefreshInFlight = false;
  }
}

async function runMediaControl(action, extra = {}) {
  if (!mediaControlStatus) return;
  if (!currentTabHasCapture()) {
    setMediaInactiveState();
    updateMediaTransportAvailability();
    return;
  }
  const requestedTabId = currentTabId;
  const previousPlaying = mediaPlayPauseBtn?.getAttribute('aria-pressed') === 'true';
  const previousShuffle = mediaShuffleBtn?.dataset.shuffleMode || (mediaShuffleBtn?.getAttribute('aria-pressed') === 'true' ? 'shuffle' : 'off');
  const previousRepeat = mediaRepeatBtn?.getAttribute('aria-pressed') === 'true';
  const previousRepeatMode = mediaRepeatBtn?.classList.contains('is-track-repeat') ? 'track' : previousRepeat ? 'context' : 'off';
  if (action === 'toggle') setMediaPlaybackState(!previousPlaying);
  mediaControlStatus.classList.remove('is-error');
  mediaControlStatus.textContent = t('mediaControlWorking');
  const buttons = [
    document.getElementById('mediaPreviousBtn'), mediaPlayPauseBtn,
    document.getElementById('mediaNextBtn'), mediaShuffleBtn, mediaRepeatBtn,
    document.getElementById('mediaSeekBackBtn'), document.getElementById('mediaSeekForwardBtn'), mediaSeekBar
  ].filter(Boolean);
  buttons.forEach((button) => { button.disabled = true; });
  try {
    if (action === 'seekTo') mediaSeekActionInFlight = true;
    const result = await chrome.runtime.sendMessage({ type: 'MEDIA_CONTROL', action, tabId: requestedTabId, ...extra });
    if (currentTabId !== requestedTabId || !currentTabHasCapture()) {
      setMediaInactiveState();
      return;
    }
    if (!result || result.success !== true) {
      const failure = new Error(result && result.errorCode
        ? localizeErrorDetail(result.error, result.errorCode)
        : result && result.error ? localizeErrorDetail(result.error) : t('mediaControlError'));
      if (result && typeof result.errorCode === 'string') failure.code = result.errorCode;
      throw failure;
    }
    if (typeof result.playing === 'boolean') setMediaPlaybackState(result.playing);
    if (typeof result.shuffle === 'boolean' || typeof result.repeat === 'boolean') {
      setMediaModesState(result.shuffle === true, result.repeat === true, result.repeatMode, result.shuffleMode);
    }
    if (action === 'shuffle') mediaControlStatus.textContent = t(currentTabPlatform === 'tiktok'
      ? (result.shuffle ? 'mediaTikTokShuffleOn' : 'mediaTikTokShuffleOff')
      : currentTabPlatform === 'twitch'
        ? (result.shuffle ? 'mediaTwitchShuffleOn' : 'mediaTwitchShuffleOff')
        : currentTabPlatform === 'kick'
          ? (result.shuffle ? 'mediaKickShuffleOn' : 'mediaKickShuffleOff')
          : (result.shuffleMode === 'smart' ? 'mediaShuffleSmart' : result.shuffle ? 'mediaShuffleOn' : 'mediaShuffleOff'));
    else if (action === 'repeat') mediaControlStatus.textContent = t(currentTabPlatform === 'tiktok'
      ? (result.repeat ? 'mediaTikTokRepeatOn' : 'mediaTikTokRepeatOff')
      : currentTabPlatform === 'twitch'
        ? (result.repeat ? 'mediaTwitchRepeatOn' : 'mediaTwitchRepeatOff')
        : currentTabPlatform === 'kick'
          ? (result.repeat ? 'mediaKickRepeatOn' : 'mediaKickRepeatOff')
          : (result.repeatMode === 'track' ? 'mediaRepeatTrack' : result.repeatMode === 'context' || result.repeat ? 'mediaRepeatAll' : 'mediaRepeatOff'));
    else if (action === 'seekBackward') mediaControlStatus.textContent = t('mediaSeekBackwardDone');
    else if (action === 'seekForward') mediaControlStatus.textContent = t('mediaSeekForwardDone');
    else if (action === 'seekTo') mediaControlStatus.textContent = t(result.playing ? 'mediaPlaying' : 'mediaPaused');
    else if (action === 'previous' && result.navigation === 'previous-video') mediaControlStatus.textContent = t('mediaPreviousVideoDone');
    else if (currentTabPlatform === 'tiktok' && action === 'previous') mediaControlStatus.textContent = t('mediaTikTokPreviousDone');
    else if (currentTabPlatform === 'tiktok' && action === 'next') mediaControlStatus.textContent = t('mediaTikTokNextDone');
    else if (currentTabPlatform === 'twitch' && action === 'previous') mediaControlStatus.textContent = t('mediaTwitchPreviousDone');
    else if (currentTabPlatform === 'twitch' && action === 'next') mediaControlStatus.textContent = t('mediaTwitchNextDone');
    else if (currentTabPlatform === 'kick' && action === 'previous') mediaControlStatus.textContent = t('mediaKickPreviousDone');
    else if (currentTabPlatform === 'kick' && action === 'next') mediaControlStatus.textContent = t('mediaKickNextDone');
    else mediaControlStatus.textContent = t(result.playing ? 'mediaPlaying' : 'mediaPaused');
  } catch (error) {
    if (!currentTabHasCapture()) {
      setMediaInactiveState();
      return;
    }
    if (action === 'toggle') setMediaPlaybackState(previousPlaying);
    if (action === 'shuffle') setMediaShuffleState(previousShuffle);
    if (action === 'repeat') setMediaRepeatState(previousRepeatMode);
    mediaControlStatus.textContent = error && error.message ? localizeErrorDetail(error.message, error.code || 'mediaControlError') : t('mediaControlError');
    mediaControlStatus.classList.add('is-error');
  } finally {
    mediaSeekActionInFlight = false;
    buttons.forEach((button) => { button.disabled = false; });
    updateMediaTransportAvailability();
    if (action === 'seekTo') void refreshMediaPlaybackState();
  }
}

// Genre labels come from shared/genres.js; keep popup usable if the optional catalogue fails to load.
const AUTO_GENRE_LABELS = typeof VCPGenres !== 'undefined' && VCPGenres && VCPGenres.labelKeys
  ? VCPGenres.labelKeys
  : Object.freeze(Object.create(null));

// EN: Displays detected track/genre status and syncs quick toggles with stored preferences.
// RU: Показывает состояние трека/жанра и синхронизирует быстрые переключатели с настройками.
// UK: Показує стан треку/жанру та синхронізує швидкі перемикачі з налаштуваннями.
// EN: Clears a persisted genre card when no capture is active anywhere.
// RU: Очищает сохранённую карточку жанра, если активного захвата больше нет.
// UK: Очищає збережену картку жанру, якщо активного захоплення більше немає.
async function resetStaleAutoGenreStatus() {
  autoGenreStatus = {
    enabled: autoGenreEnabled, active: false, genre: null, confidence: 0,
    source: null, trackId: '', trackTitle: '',
    bassManualOverride: autoGenreBassManualOverride,
    voiceManualOverride: autoGenreVoiceManualOverride,
    state: autoGenreEnabled ? 'waiting-capture' : 'disabled'
  };
  updateAutoGenreStatusUI();
  try {
    const result = await chrome.runtime.sendMessage({ type: 'RESET_AUTO_GENRE_STATUS' });
    if (!result || result.success !== true) throw new Error(result?.error || 'Background did not confirm status reset');
  } catch (error) {
    console.debug('Could not request automatic genre status reset:', error?.message || error);
  }
}

function normalizeMediaArtworkUrl(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) return '';
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    return parsed.href;
  } catch (_) {
    return '';
  }
}

function acceptMediaTrackMetadata(message) {
  if (!message || typeof message !== 'object' || typeof message.title !== 'string' ||
      typeof message.trackId !== 'string' || message.trackId.length > 280) {
    mediaTrackMetadata = null;
    updateMediaNowPlayingUI();
    return;
  }
  const tabId = Number.isInteger(message.tabId) ? message.tabId : null;
  if (Number.isInteger(currentTabId) && Number.isInteger(tabId) && tabId !== currentTabId) return;
  mediaTrackMetadata = {
    tabId,
    trackId: message.trackId.slice(0, 280),
    title: message.title.trim().slice(0, 500),
    platform: ['youtube', 'spotify', 'soundcloud', 'tiktok', 'twitch', 'kick'].includes(message.platform) ? message.platform : '',
    artworkUrl: normalizeMediaArtworkUrl(message.artworkUrl)
  };
  updateMediaNowPlayingUI();
}

function updateMediaNowPlayingUI() {
  if (!mediaNowPlayingCard) return;
  const trackIsCurrent = Boolean(mediaTrackMetadata && Number.isInteger(currentTabId) &&
    (!Number.isInteger(mediaTrackMetadata.tabId) || mediaTrackMetadata.tabId === currentTabId));
  const trackTitle = (trackIsCurrent ? mediaTrackMetadata?.title : '') || autoGenreStatus?.trackTitle || '';
  const showGenreInfo = autoGenreEnabled && autoGenreStatus?.active === true;
  mediaNowPlayingCard.hidden = !trackIsCurrent && !trackTitle && !showGenreInfo;
  if (mediaTrackTitle) mediaTrackTitle.textContent = trackTitle || t('mediaTrackUnavailable');
  if (mediaTrackTitle) mediaTrackTitle.title = trackTitle;
  if (mediaTrackPlatformBadge) {
    const platformLabels = { youtube: 'YouTube', spotify: 'Spotify', soundcloud: 'SoundCloud', tiktok: 'TikTok', twitch: 'Twitch', kick: 'Kick' };
    const label = trackIsCurrent ? (platformLabels[mediaTrackMetadata.platform] || '') : '';
    mediaTrackPlatformBadge.textContent = label;
    mediaTrackPlatformBadge.hidden = !label;
  }
  if (mediaTrackArtwork) {
    mediaTrackArtwork.alt = t('mediaArtworkAlt');
    const artworkUrl = trackIsCurrent ? mediaTrackMetadata.artworkUrl : '';
    const currentSrc = mediaTrackArtwork.getAttribute('src') || '';
    if (artworkUrl) {
      if (currentSrc !== artworkUrl) mediaTrackArtwork.src = artworkUrl;
      mediaTrackArtwork.hidden = false;
      if (mediaTrackArtworkFallback) mediaTrackArtworkFallback.hidden = true;
    } else {
      mediaTrackArtwork.removeAttribute('src');
      mediaTrackArtwork.hidden = true;
      if (mediaTrackArtworkFallback) mediaTrackArtworkFallback.hidden = false;
    }
  }
}

if (mediaTrackArtwork) {
  mediaTrackArtwork.addEventListener('error', () => {
    mediaTrackArtwork.hidden = true;
    if (mediaTrackArtworkFallback) mediaTrackArtworkFallback.hidden = false;
  });
}

function updateAutoGenreStatusUI() {
  const setTextIfChanged = (element, value) => {
    if (element && element.textContent !== value) element.textContent = value;
  };
  if (autoGenreEnabledToggle) {
    autoGenreEnabledToggle.checked = autoGenreEnabled;
    autoGenreEnabledToggle.disabled = !settingsPreferencesReady;
    autoGenreEnabledToggle.setAttribute('aria-label', t('autoGenreLabel'));
  }
  updateBassUI();
  updateVoiceUI();
  // Keep quick toggles synchronized even if the status card is hidden or removed.
  // Синхронизируем быстрые переключатели, даже если карточка статуса скрыта или отсутствует.
  // Синхронізуємо швидкі перемикачі, навіть якщо картку стану приховано або видалено.
  if (quickAutoGenreToggle) {
    quickAutoGenreToggle.checked = autoGenreEnabled;
    quickAutoGenreToggle.disabled = !settingsPreferencesReady;
    quickAutoGenreToggle.setAttribute('aria-label', t('autoGenreLabel'));
  }
  if (quickRgbGlowToggle) {
    quickRgbGlowToggle.checked = rgbGlowEnabled;
    quickRgbGlowToggle.disabled = !settingsPreferencesReady;
    quickRgbGlowToggle.setAttribute('aria-label', t('rgbGlow'));
  }
  updateMediaNowPlayingUI();
  if (!autoGenreStatusCard || !autoGenreStatusTitle || !autoGenreStatusDescription || !autoGenreStatusBadge) return;
  // The genre card also communicates the active audio profile, so the master
  // message filter must not hide this persistent status surface.
  autoGenreStatusCard.hidden = !autoGenreEnabled;
  if (!autoGenreEnabled) {
    if (autoGenreProfileDetails) autoGenreProfileDetails.hidden = true;
    return;
  }
  const genre = typeof autoGenreStatus.genre === 'string' &&
    Object.prototype.hasOwnProperty.call(AUTO_GENRE_LABELS, autoGenreStatus.genre)
    ? autoGenreStatus.genre : null;
  if (!autoGenreStatus.active) {
    autoGenreStatusCard.dataset.state = 'waiting';
    setTextIfChanged(autoGenreStatusTitle, t('autoGenreCardTitle'));
    setTextIfChanged(autoGenreStatusDescription, t('autoGenreWaitingCapture'));
    setTextIfChanged(autoGenreStatusBadge, t('autoGenreStatusOn'));
  } else if (genre) {
    autoGenreStatusCard.dataset.state = 'detected';
    // Keep the genre itself as the compact heading (e.g. "Hip-Hop / рэп").
    // The description communicates how it was detected, while the badge stays a short AUTO marker.
    const genreLabel = t(AUTO_GENRE_LABELS[genre]);
    setTextIfChanged(autoGenreStatusTitle, genreLabel);
    // The visible heading already exposes the genre; avoid a native tooltip
    // that can appear outside the compact player card near the popup edge.
    autoGenreStatusTitle.removeAttribute('title');
    const detectedFromKey = autoGenreStatus.source === 'metadata'
      ? 'autoGenreDetectedFromMetadata'
      : (autoGenreStatus.source === 'title' ? 'autoGenreDetectedFromTitle' : 'autoGenreDetectedFromAudio');
    const confidenceValue = Number.isFinite(autoGenreStatus.confidence) ? Math.max(0, Math.min(100, Math.round(autoGenreStatus.confidence * 100))) : 0;
    setTextIfChanged(autoGenreStatusDescription, `${t(detectedFromKey)} ${t('autoGenreConfidenceValue', { value: confidenceValue })}`);
    setTextIfChanged(autoGenreStatusBadge, t('autoGenreStatusOn'));
  } else {
    autoGenreStatusCard.dataset.state = 'detecting';
    setTextIfChanged(autoGenreStatusTitle, t('autoGenreCardTitle'));
    setTextIfChanged(autoGenreStatusDescription, t('autoGenreAnalyzing'));
    setTextIfChanged(autoGenreStatusBadge, t('autoGenreStatusScan'));
  }
  const hasAppliedProfile = Boolean(genre && Number.isFinite(autoGenreStatus.bassBoostDb) &&
    Number.isFinite(autoGenreStatus.voiceBoostDb) && Number.isFinite(autoGenreStatus.volumeTrimDb));
  if (autoGenreProfileDetails) {
    autoGenreProfileDetails.hidden = !autoGenreStatus.active || !hasAppliedProfile;
    if (!autoGenreProfileDetails.hidden) {
      const formatDb = (value) => {
        const rounded = Math.round(value * 10) / 10;
        if (Math.abs(rounded) < 0.05) return '0';
        return `${rounded > 0 ? '+' : ''}${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}`;
      };
      const bass = autoGenreStatus.bassBoostEnabled ? autoGenreStatus.bassBoostDb : 0;
      const voice = autoGenreStatus.voiceBoostEnabled ? autoGenreStatus.voiceBoostDb : 0;
      setTextIfChanged(autoGenreProfileDetails, t('autoGenreAppliedProfileDetails', {
        bass: formatDb(bass), voice: formatDb(voice), volume: formatDb(autoGenreStatus.volumeTrimDb)
      }));
    }
  }
  const nextAccessibleLabel = `${autoGenreStatusTitle.textContent}. ${autoGenreStatusDescription.textContent}`;
  if (autoGenreStatusCard.getAttribute('aria-label') !== nextAccessibleLabel) {
    autoGenreStatusCard.setAttribute('aria-label', nextAccessibleLabel);
  }
}

// EN: Persists global genre analysis without changing the independent Bass/Voice AUTO/MANUAL choices.
// RU: Сохраняет общий режим определения жанра, не меняя независимые режимы Bass/Voice AUTO/РУЧНОЙ.
// UK: Зберігає загальний режим визначення жанру, не змінюючи незалежні режими Bass/Voice AUTO/РУЧНИЙ.
async function setAutoGenreEnabled(enabled) {
  const previous = autoGenreEnabled;
  const previousBassManual = autoGenreBassManualOverride;
  const previousVoiceManual = autoGenreVoiceManualOverride;
  autoGenreEnabled = enabled === true;
  // Global genre detection is independent from the per-effect AUTO/MANUAL choices.
  // Preserve each user's Bass and Voice preference when detection is paused/resumed.
  autoGenreStatus = {
    ...autoGenreStatus,
    bassManualOverride: autoGenreBassManualOverride,
    voiceManualOverride: autoGenreVoiceManualOverride
  };
  updateBassUI();
  updateVoiceUI();
  updateAutoGenreStatusUI();
  try {
    let settingsPersisted = true;
    try {
      await writeLocalSettings({
        autoGenreEnabled,
        autoGenreBassManualOverride,
        autoGenreVoiceManualOverride,
        genreParameterModeVersion: GENRE_PARAMETER_MODE_VERSION
      });
    } catch (storageError) {
      settingsPersisted = false;
      console.warn('Could not persist automatic genre setting; continuing with the live setting:', storageError?.message || storageError);
    }
    const result = await chrome.runtime.sendMessage({ type: 'AUTO_GENRE_SETTINGS', enabled: autoGenreEnabled });
    if (result && result.success === false) throw new Error(result.error || 'Could not apply automatic genre settings');
    if (result && result.storagePersisted === false) settingsPersisted = false;
    await sendVolume(Number.parseInt(slider.value, 10));
    showStatus(settingsPersisted
      ? t(autoGenreEnabled ? 'autoGenreEnabledStatus' : 'autoGenreDisabledStatus')
      : t('autoGenreAppliedNotSaved'), !settingsPersisted);
  } catch (error) {
    autoGenreEnabled = previous;
    autoGenreBassManualOverride = previousBassManual;
    autoGenreVoiceManualOverride = previousVoiceManual;
    autoGenreStatus = { ...autoGenreStatus, bassManualOverride: previousBassManual, voiceManualOverride: previousVoiceManual };
    await writeLocalSettings({
      autoGenreEnabled,
      autoGenreBassManualOverride: previousBassManual,
      autoGenreVoiceManualOverride: previousVoiceManual,
      genreParameterModeVersion: GENRE_PARAMETER_MODE_VERSION
    }).catch((storageError) => {
      console.warn('Could not persist automatic genre rollback:', storageError?.message || storageError);
    });
    // The service worker may have persisted/applied the new value before its response
    // was lost. Explicitly restore its state and reapply the old audio settings too.
    try {
      const rollbackResult = await chrome.runtime.sendMessage({
        type: 'AUTO_GENRE_SETTINGS',
        enabled: previous
      });
      if (rollbackResult && rollbackResult.success === false) {
        throw new Error(rollbackResult.error || 'Background rejected automatic genre rollback.');
      }
      await sendVolume(Number.parseInt(slider.value, 10));
    } catch (rollbackError) {
      console.warn('Could not restore the previous automatic genre state:', rollbackError?.message || rollbackError);
    }
    updateBassUI();
    updateVoiceUI();
    updateAutoGenreStatusUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Validates a status update from the audio engine and refreshes the genre card.
// RU: Проверяет статус от аудиодвижка и обновляет карточку жанра.
// UK: Перевіряє статус від аудіорушія та оновлює картку жанру.
function acceptAutoGenreStatus(message) {
  if (!message || typeof message.enabled !== 'boolean' || typeof message.active !== 'boolean') return;
  const updatedAt = Number.isFinite(message.updatedAt) ? message.updatedAt : Date.now();
  const currentUpdatedAt = Number.isFinite(autoGenreStatus.updatedAt) ? autoGenreStatus.updatedAt : 0;
  if (updatedAt < currentUpdatedAt) return;
  const genre = typeof message.genre === 'string' &&
    Object.prototype.hasOwnProperty.call(AUTO_GENRE_LABELS, message.genre) ? message.genre : null;
  autoGenreStatus = {
    enabled: message.enabled,
    active: message.active,
    genre,
    confidence: Number.isFinite(message.confidence) ? Math.max(0, Math.min(1, message.confidence)) : 0,
    source: message.source === 'metadata' ? 'metadata' : (message.source === 'title' ? 'title' : (message.source === 'audio' ? 'audio' : null)),
    trackId: typeof message.trackId === 'string' ? message.trackId.slice(0, 280) : '',
    trackTitle: typeof message.trackTitle === 'string' ? message.trackTitle.slice(0, 500) : '',
    bassBoostEnabled: typeof message.bassBoostEnabled === 'boolean' ? message.bassBoostEnabled : null,
    bassBoostDb: Number.isFinite(message.bassBoostDb) ? Math.max(0, Math.min(12, message.bassBoostDb)) : null,
    voiceBoostEnabled: typeof message.voiceBoostEnabled === 'boolean' ? message.voiceBoostEnabled : null,
    voiceBoostDb: Number.isFinite(message.voiceBoostDb) ? Math.max(0, Math.min(8, message.voiceBoostDb)) : null,
    volumeTrimDb: Number.isFinite(message.volumeTrimDb) ? Math.max(-2, Math.min(1, message.volumeTrimDb)) : null,
    graphicEqBands: Array.isArray(message.graphicEqBands) && message.graphicEqBands.length === 5 && message.graphicEqBands.every((value) => Number.isFinite(value))
      ? message.graphicEqBands.map((value) => Math.max(-6, Math.min(6, Math.round(value * 2) / 2))) : null,
    bassManualOverride: autoGenreBassManualOverride,
    voiceManualOverride: autoGenreVoiceManualOverride,
    state: typeof message.state === 'string' ? message.state : 'detecting',
    updatedAt
  };
  // Persisted UI mode preferences are the single source of truth. Offscreen status
  // can refresh genre/profile values but cannot change the selected AUTO/MANUAL mode.
  autoGenreStatus.bassManualOverride = autoGenreBassManualOverride;
  autoGenreStatus.voiceManualOverride = autoGenreVoiceManualOverride;
  updateAutoGenreStatusUI();
  updateGraphicEqUI();
}

// Apply live profile updates from either runtime messaging or session-storage changes.
// Storage events are the reliable fallback when the popup misses a direct offscreen message.
function queueAutoGenreStatusUpdate(message) {
  if (!message || typeof message.enabled !== 'boolean' || typeof message.active !== 'boolean') return;
  if (settingsPanel?.hidden === false || document.hidden) {
    const incomingAt = Number.isFinite(message.updatedAt) ? message.updatedAt : Date.now();
    const pendingAt = pendingLiveAutoGenreStatus && Number.isFinite(pendingLiveAutoGenreStatus.updatedAt)
      ? pendingLiveAutoGenreStatus.updatedAt : 0;
    if (!pendingLiveAutoGenreStatus || incomingAt >= pendingAt) pendingLiveAutoGenreStatus = { ...message };
    return;
  }
  if (!settingsPreferencesReady) {
    const incomingAt = Number.isFinite(message.updatedAt) ? message.updatedAt : Date.now();
    const pendingAt = pendingLiveAutoGenreStatus && Number.isFinite(pendingLiveAutoGenreStatus.updatedAt)
      ? pendingLiveAutoGenreStatus.updatedAt : 0;
    if (!pendingLiveAutoGenreStatus || incomingAt >= pendingAt) pendingLiveAutoGenreStatus = { ...message };
    return;
  }
  acceptAutoGenreStatus(message);
}

// EN: Accepts active protection data without letting an idle graph overwrite preferences.
// RU: Принимает актуальные данные защиты, не позволяя простаивающему графу менять настройки.
// UK: Приймає актуальні дані захисту, не дозволяючи неактивному графу змінювати налаштування.
function handleProtectionStatus(message) {
  if (!message || typeof message.active !== 'boolean' || typeof message.peakLimiterEnabled !== 'boolean' ||
      typeof message.clipping !== 'boolean' || typeof message.highGain !== 'boolean') return;
  protectionMonitorActive = message.active;
  acceptAudioWorkletStatus({
    truePeakLimiterStatus: message.truePeakLimiterStatus,
    voiceDynamicsStatus: message.voiceDynamicsStatus,
    samplePeakProtectionActive: message.samplePeakProtectionActive
  });
  const safeReduction = (value) => Number.isFinite(value) ? Math.max(0, Math.min(60, value)) : 0;
  latestGainReduction = {
    compressor: safeReduction(message.compressorReductionDb),
    night: safeReduction(message.nightModeReductionDb),
    limiter: safeReduction(message.limiterReductionDb),
    truePeak: safeReduction(message.truePeakReductionDb)
  };
  peakClippingDetected = message.active && message.clipping;
  // Avoid starting diagnostic scans or touching hidden dashboard controls while Settings is open.
  if (message.active && (message.clipping === true || message.highGain === true) &&
      settingsPanel?.hidden !== false && !document.hidden && typeof runAdvancedAudioDiagnostics === 'function') {
    void runAdvancedAudioDiagnostics(true);
  }
  // Only a live audio graph is authoritative for the currently applied limiter state.
  // An idle/offscreen status can be stale and must not undo a saved preference.
  if (message.active) peakLimiterEnabled = message.peakLimiterEnabled;
  if (settingsPanel?.hidden !== false && !document.hidden) updateProtectionUI();
}

// EN: Synchronizes the night-mode setting and its quick toggle.
// RU: Синхронизирует настройку ночного режима и быстрый переключатель.
// UK: Синхронізує налаштування нічного режиму та швидкий перемикач.
function updateNightModeUI() {
  if (nightModeToggle) {
    nightModeToggle.checked = nightModeEnabled;
    nightModeToggle.disabled = !settingsPreferencesReady;
    nightModeToggle.setAttribute('aria-label', t('nightModeLabel'));
  }
  if (nightModeToggle) nightModeToggle.disabled = !settingsPreferencesReady;
  if (quickNightModeToggle) {
    quickNightModeToggle.checked = nightModeEnabled;
    quickNightModeToggle.disabled = !settingsPreferencesReady;
    quickNightModeToggle.setAttribute('aria-label', t('nightModeLabel'));
  }
  if (typeof updateAdvancedControlModesUI === 'function') updateAdvancedControlModesUI();
}

// EN: Saves one current audio option to the active site profile or global preferences.
// RU: Сохраняет одну аудионастройку в активный профиль сайта или общие параметры.
// UK: Зберігає одне аудіоналаштування до активного профілю сайту або загальних параметрів.
async function persistCurrentAudioOption(key, value) {
  if (activePlatformProfileKey && serviceAudioProfiles[activePlatformProfileKey]?.enabled) {
    const profile = serviceAudioProfiles[activePlatformProfileKey];
    const previous = profile[key];
    profile[key] = value;
    try {
      await persistActiveServiceProfile(activePlatformProfileKey);
    } catch (error) {
      profile[key] = previous;
      syncServiceProfileUI();
      throw error;
    }
  } else {
    const hadPrevious = Object.prototype.hasOwnProperty.call(globalAudioSettings, key);
    const previous = globalAudioSettings[key];
    globalAudioSettings[key] = value;
    try {
      await writeLocalSettings({ [key]: value });
    } catch (error) {
      if (hadPrevious) globalAudioSettings[key] = previous;
      else delete globalAudioSettings[key];
      throw error;
    }
  }
}

// EN: Saves night mode and updates the active audio graph when one is running.
// RU: Сохраняет ночной режим и обновляет активный аудиограф, если он запущен.
// UK: Зберігає нічний режим та оновлює активний аудіограф, якщо він запущений.
async function setNightModeEnabled(enabled) {
  const previous = nightModeEnabled;
  nightModeEnabled = Boolean(enabled);
  updateNightModeUI();
  try {
    await persistCurrentAudioOption('nightModeEnabled', nightModeEnabled);
    const appliedLive = await sendVolume(Number.parseInt(slider.value, 10));
    if (appliedLive) {
      showStatus(t(nightModeEnabled ? 'nightModeEnabledStatus' : 'nightModeDisabledStatus'));
    } else {
      showStatus(t('nightModeSavedPendingAudio'));
    }
  } catch (error) {
    nightModeEnabled = previous;
    updateNightModeUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Saves peak-limiter state and updates the active graph or next-capture preference.
// RU: Сохраняет состояние ограничителя и применяет его к текущему или следующему захвату.
// UK: Зберігає стан обмежувача та застосовує його до поточного або наступного захоплення.
async function setProtectionMode(nextMode) {
  if (!['transparent', 'balanced', 'strong'].includes(nextMode)) return;
  const previous = protectionMode;
  protectionMode = nextMode;
  updateProtectionUI();
  try {
    await writeLocalSettings({ protectionMode });
    globalAudioSettings.protectionMode = protectionMode;
    const appliedLive = await sendVolume(Number.parseInt(slider.value, 10));
    showStatus(t(appliedLive ? 'protectionModeSaved' : 'audioSettingsSavedPendingCapture'));
  } catch (error) {
    protectionMode = previous;
    updateProtectionUI();
    showStatus(t('settingsSaveError'), true);
  }
}

async function setPeakLimiterEnabled(enabled) {
  const previous = peakLimiterEnabled;
  peakLimiterEnabled = Boolean(enabled);
  updateProtectionUI();
  try {
    await persistCurrentAudioOption('peakLimiterEnabled', peakLimiterEnabled);
    const appliedLive = await sendVolume(Number.parseInt(slider.value, 10));
    if (appliedLive) {
      if (peakLimiterEnabled || showClippingWarning) {
        showStatus(t(peakLimiterEnabled ? 'peakLimiterEnabledStatus' : 'peakLimiterDisabledStatus'));
      }
    } else {
      showStatus(t('peakLimiterSavedPendingAudio'));
    }
  } catch (error) {
    peakLimiterEnabled = previous;
    updateProtectionUI();
    showStatus(t('settingsSaveError'), true);
  }
}

// EN: Marks the current audio preset and disables preset controls only while preferences load.
// RU: Отмечает выбранный аудиопрофиль и блокирует пресеты только во время загрузки настроек.
// UK: Позначає вибраний аудіопрофіль і блокує пресети лише під час завантаження налаштувань.
function updateAudioPresetUI() {
  profilePresetBtns.forEach((button) => {
    const selected = button.dataset.profile === activeAudioPreset;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
    // Presets are saved preferences, so they remain selectable before capture starts.
    // Профили - это сохраняемые настройки, поэтому их можно выбрать до запуска захвата.
    // Профілі - це збережувані налаштування, тому їх можна вибирати до запуску захоплення.
    button.disabled = !settingsPreferencesReady;
  });
}

const SMART_SCENE_LABEL_KEYS = Object.freeze({
  music: 'smartSceneMusic', movies: 'smartSceneMovies', games: 'smartSceneGames', podcasts: 'smartScenePodcasts'
});

// EN: Render the automatic content-scene status without changing saved manual presets.
// RU: Показывает текущий автоматический сценарий, не изменяя сохранённые ручные аудиопрофили.
// UK: Показує поточний автоматичний сценарій, не змінюючи збережені ручні аудіопрофілі.
function updateSmartSceneStatusUI() {
  if (smartScenesEnabledToggle) smartScenesEnabledToggle.checked = smartScenesEnabled !== false;
  if (!smartSceneStatusText) return;
  const status = smartSceneStatus;
  if (!smartScenesEnabled) {
    smartSceneStatusText.textContent = t('smartSceneStatusDisabled');
    if (smartScenesCard) delete smartScenesCard.dataset.activeScene;
    return;
  }
  if (status && status.enabled === true && SMART_SCENE_LABEL_KEYS[status.scene]) {
    const sceneLabel = t(SMART_SCENE_LABEL_KEYS[status.scene]);
    const confidence = Math.round(Math.max(0, Math.min(1, Number(status.confidence) || 0)) * 100);
    smartSceneStatusText.textContent = t('smartSceneStatusActive', { scene: sceneLabel, confidence });
    if (smartScenesCard) smartScenesCard.dataset.activeScene = status.scene;
  } else if (status && status.reason === 'low-confidence') {
    smartSceneStatusText.textContent = t('smartSceneStatusUndetected');
    if (smartScenesCard) delete smartScenesCard.dataset.activeScene;
  } else if (status && status.reason === 'disabled') {
    smartSceneStatusText.textContent = t('smartSceneStatusDisabled');
    if (smartScenesCard) delete smartScenesCard.dataset.activeScene;
  } else {
    smartSceneStatusText.textContent = t('smartSceneStatusWaiting');
    if (smartScenesCard) delete smartScenesCard.dataset.activeScene;
  }
}

// EN: Save the scene automation preference through the worker, which also reapplies the live graph.
// RU: Сохраняет автоматические сценарии через background и повторно применяет настройки к активному аудиографу.
// UK: Зберігає автоматичні сценарії через background і повторно застосовує налаштування до активного аудіографа.
async function setSmartScenesEnabled(enabled) {
  const previous = smartScenesEnabled;
  smartScenesEnabled = enabled === true;
  updateSmartSceneStatusUI();
  try {
    const response = await chrome.runtime.sendMessage({ type: 'SMART_SCENES_SETTINGS', enabled: smartScenesEnabled });
    if (!response || response.success !== true) throw new Error(response && response.error ? response.error : 'Could not update automatic scenes.');
    showStatus(t(smartScenesEnabled ? 'smartScenesEnabledStatus' : 'smartScenesDisabledStatus'));
  } catch (error) {
    smartScenesEnabled = previous;
    updateSmartSceneStatusUI();
    showStatus(t('settingsSaveError'), true);
    console.warn('Could not update Smart Audio Scenes:', error?.message || error);
  }
}

// EN: Enables live-stream controls only when capture is active and keeps preferences available.
// RU: Разрешает регуляторы текущего потока только при захвате, сохраняя доступность настроек.
// UK: Дозволяє регулятори поточного потоку лише під час захоплення, зберігаючи доступність налаштувань.
function setAudioControlsReady(ready) {
  audioControlsReady = Boolean(ready);
  // Main-card volume/mute/Bass/Voice controls are gated on a live capture.
  // Settings and quick toggles remain available after storage loads and save preferences for the next capture.
  [slider, muteButton, bassBoostToggle, voiceBoostToggle].forEach((control) => {
    if (control) control.disabled = !audioControlsReady;
  });
  updateBassUI();
  updateVoiceUI();
  updateProtectionUI();
  updateNightModeUI();
  updateAudioPresetUI();
}

// EN: Persists the selected preset and restores its previous state if storage fails.
// RU: Сохраняет выбранный пресет и восстанавливает предыдущее состояние при ошибке записи.
// UK: Зберігає вибраний пресет і відновлює попередній стан у разі помилки запису.
async function saveAudioPresetSelection(presetId) {
  const previousPreset = activeAudioPreset;
  const profileKey = activePlatformProfileKey && serviceAudioProfiles[activePlatformProfileKey]?.enabled
    ? activePlatformProfileKey : null;
  const previousProfile = profileKey ? { ...serviceAudioProfiles[profileKey] } : null;
  const previousGlobalPreset = globalAudioSettings.activeAudioPreset;
  activeAudioPreset = presetId;
  updateAudioPresetUI();
  try {
    if (profileKey) {
      serviceAudioProfiles[profileKey].activeAudioPreset = presetId;
      await persistActiveServiceProfile(profileKey);
    } else {
      globalAudioSettings.activeAudioPreset = presetId;
      await writeLocalSettings({ activeAudioPreset });
    }
  } catch (error) {
    activeAudioPreset = previousPreset;
    if (profileKey && previousProfile) serviceAudioProfiles[profileKey] = previousProfile;
    globalAudioSettings.activeAudioPreset = previousGlobalPreset;
    syncServiceProfileUI();
    updateAudioPresetUI();
    showStatus(t('settingsSaveError'), true);
    console.warn('Could not save audio profile selection:', error);
  }
}

// EN: Applies and saves a named EQ preset to the active site profile or global settings.
// RU: Применяет и сохраняет именованный EQ-пресет в профиль сайта или общие настройки.
// UK: Застосовує та зберігає іменований EQ-пресет у профіль сайту або загальні налаштування.
async function applyAudioPreset(presetId) {
  const preset = AUDIO_PRESETS[presetId];
  if (!preset) return;
  const profileKey = activePlatformProfileKey && serviceAudioProfiles[activePlatformProfileKey]?.enabled
    ? activePlatformProfileKey : null;
  const previous = { bassBoostEnabled, bassBoostDb, voiceBoostEnabled, voiceBoostDb, activeAudioPreset };
  const previousProfile = profileKey ? { ...serviceAudioProfiles[profileKey] } : null;
  const previousGlobal = { ...globalAudioSettings };
  bassBoostEnabled = preset.bassBoostEnabled;
  bassBoostDb = preset.bassBoostDb;
  voiceBoostEnabled = preset.voiceBoostEnabled;
  voiceBoostDb = preset.voiceBoostDb;
  activeAudioPreset = presetId;
  updateBassUI();
  updateVoiceUI();
  updateAudioPresetUI();
  try {
    if (activePlatformProfileKey && serviceAudioProfiles[activePlatformProfileKey]?.enabled) {
      Object.assign(serviceAudioProfiles[activePlatformProfileKey], { activeAudioPreset, bassBoostEnabled, bassBoostDb, voiceBoostEnabled, voiceBoostDb });
      await persistActiveServiceProfile(activePlatformProfileKey);
    } else {
      Object.assign(globalAudioSettings, { activeAudioPreset, bassBoostEnabled, bassBoostDb, voiceBoostEnabled, voiceBoostDb, voiceDeEsserEnabled, voiceCompressionEnabled, voiceDetectorEnabled, voiceDynamicsMode, voiceDeEsserAmount, voiceCompressionAmount, voiceDetectorSensitivity });
      await writeLocalSettings({ activeAudioPreset, bassBoostEnabled, bassBoostDb, voiceBoostEnabled, voiceBoostDb, audioPresetTuningVersion: 3 });
    }
    const hadActiveCapture = currentTabHasCapture();
    const appliedLive = await sendVolume(Number.parseInt(slider.value, 10));
    if (appliedLive) {
      showStatus(t('presetApplied', { profile: t(preset.labelKey) }));
    } else if (!hadActiveCapture || !currentTabHasCapture()) {
      // No stream is a normal saved-for-later state, not an error.
      showStatus(t('presetSavedPendingAudio'));
    }
    // If a live stream was active and sendVolume failed, keep its own error message.
  } catch (error) {
    bassBoostEnabled = previous.bassBoostEnabled;
    bassBoostDb = previous.bassBoostDb;
    voiceBoostEnabled = previous.voiceBoostEnabled;
    voiceBoostDb = previous.voiceBoostDb;
    activeAudioPreset = previous.activeAudioPreset;
    if (profileKey && previousProfile) serviceAudioProfiles[profileKey] = previousProfile;
    globalAudioSettings = previousGlobal;
    syncServiceProfileUI();
    updateBassUI();
    updateVoiceUI();
    updateVoiceDynamicsUI();
    updateAudioPresetUI();
    showStatus(t('presetApplyFailed'), true);
  }
}

// EN: Marks the preset as Custom after a manual EQ change.
// RU: Переводит выбранный пресет в состояние Custom после ручного изменения EQ.
// UK: Позначає пресет як Custom після ручної зміни EQ.
async function markAudioPresetCustom() {
  await saveAudioPresetSelection('custom');
}

// EN: Builds a safe, balanced starter configuration while preserving the user's language and appearance choices.
// RU: Создаёт безопасный сбалансированный профиль, сохраняя язык и выбранное оформление пользователя.
// UK: Створює безпечний збалансований профіль, зберігаючи мову та вибране оформлення користувача.
function buildRecommendedSettings(preserved = {}) {
  const youtubeProfile = normalizeServiceAudioProfile(preserved.youtubeAudioProfile);
  const spotifyProfile = normalizeServiceAudioProfile(preserved.spotifyAudioProfile);
  // Keep per-site values intact, but disable their overrides so the recommended global profile is consistent.
  youtubeProfile.enabled = false;
  spotifyProfile.enabled = false;
  return {
    language: ['ru', 'en', 'uk'].includes(preserved.language) ? preserved.language : getDefaultUiLanguage(),
    themeMode: ['dark', 'light', 'system', 'schedule'].includes(preserved.themeMode) ? preserved.themeMode : 'system',
    gtaPalette: GTA6_PALETTE_IDS.includes(preserved.gtaPalette) ? preserved.gtaPalette : 'gta-21',
    gtaPaletteVersion: GTA6_PALETTE_VERSION,
    rgbGlow: true,
    showScrollbar: true,
    gtaPaletteGalleryExpanded: false,
    autoAudioDefaultsVersion: AUTO_AUDIO_DEFAULTS_VERSION,
    volume: 1,
    muted: false,
    lastBoostValue: 200,
    bassBoostEnabled: true,
    bassBoostDb: 3,
    voiceBoostEnabled: true,
    voiceBoostDb: 1,
    voiceDeEsserEnabled: true,
    voiceCompressionEnabled: true,
    voiceDetectorEnabled: true,
    voiceDynamicsMode: 'auto',
    voiceDeEsserAmount: 50,
    voiceCompressionAmount: 40,
    voiceDetectorSensitivity: 100,
    voiceDynamicsSettingsVersion: 2,
    deviceCalibrationTargetCurve: 'flat',
    activeAudioPreset: 'default',
    audioPresetTuningVersion: 3,
    peakLimiterEnabled: true,
    compressorEnabled: true,
    compressorStrength: 35,
    advancedControlModes: VCPManualAutoControls.normalize(VCPManualAutoControls.DEFAULTS),
    showClippingWarning: true,
    showLimiterOffWarning: false,
    nightModeEnabled: false,
    autoGenreEnabled: true,
    autoGenreBassManualOverride: false,
    autoGenreVoiceManualOverride: false,
    genreParameterModeVersion: GENRE_PARAMETER_MODE_VERSION,
    visualizerStyle: 'bars',
    visualizerPalette: 'gta',
    holidayVisualizerModeEnabled: false,
    visualizerGtaThemeVersion: VISUALIZER_GTA_THEME_VERSION,
    visualizerGlowEnabled: true,
    visualizerPeakHoldEnabled: true,
    visualizerMeterVisibility: { ...DEFAULT_VISUALIZER_METER_VISIBILITY },
    spectrogramGridEnabled: true,
    spectrogramSmoothingEnabled: true,
    spectrogramGlowEnabled: true,
    visualizerSensitivity: 100,
    visualizerBands: 48,
    spectrogramPalette: 'gta',
    spectrogramDuration: 4,
    visualizerAnimationEnabled: true,
    showFrequencyVisualizer: true,
    showSpectrogram: true,
    showVisualizerEffectButtons: true,
    showSpectrogramEffectButtons: true,
    showBassBoostPanel: true,
    showVoiceBoostPanel: true,
    hideInactiveEffects: false,
    showBoostModeValueLabels: true,
    showBassBoostModeStatus: true,
    showVoiceBoostModeStatus: true,
    showAllMessages: true,
    showCaptureStatusIndicator: true,
    showQuickSettings: true,
    quickSettingsExpanded: false,
    mainDashboardExpanded: true,
    showMediaControls: true,
    mediaControlsExpanded: true,
    graphicEqEnabled: true,
    graphicEqAuto: true,
    graphicEqBands: [0, 0, 0, 0, 0],
    parametricEqEnabled: true,
    parametricEqAuto: true,
    parametricEqMode: '20',
    parametricEqBands: VCPParametricEq.createDefaultBands(),
    parametricEqPreampDb: 0,
    deviceTuningMode: 'auto',
    deviceTuningProfile: 'neutral',
    deviceTuningStrength: 50,
    deviceCalibrationProfile: null,
    processedOutputBoostDb: DEFAULT_PROCESSED_OUTPUT_BOOST_DB,
    processedOutputBoostMode: 'auto',
    stereoWidth: 100,
    crossfeedEnabled: false,
    crossfeedAmount: 30,
    bassEnhancerEnabled: false,
    bassEnhancerAmount: 25,
    spatialEnabled: false,
    spatialAmount: 20,
    energySavingEnabled: true,
    energySavingMode: 'balanced',
    youtubeAudioProfile: youtubeProfile,
    spotifyAudioProfile: spotifyProfile,
    youtubeMusicAudioProfile: { ...serviceAudioProfiles.youtubeMusic },
    soundcloudAudioProfile: { ...serviceAudioProfiles.soundcloud },
    tiktokAudioProfile: { ...serviceAudioProfiles.tiktok },
    twitchAudioProfile: { ...serviceAudioProfiles.twitch },
    kickAudioProfile: { ...serviceAudioProfiles.kick },
    balancedSettingsProfileVersion: 2,
    boostCardsProfileVersion: 1
  };
}

// EN: Applies the recommended profile atomically, then synchronizes the live audio and visualizer pipelines.
// RU: Применяет рекомендуемый профиль целиком, затем синхронизирует работающий звук и визуализаторы.
// UK: Застосовує рекомендований профіль повністю, а потім синхронізує активний звук і візуалізатори.
async function applyRecommendedSettings() {
  if (!settingsPreferencesReady) return;
  const recommended = buildRecommendedSettings({
    language,
    themeMode,
    gtaPalette,
    youtubeAudioProfile: serviceAudioProfiles.youtube,
    spotifyAudioProfile: serviceAudioProfiles.spotify
  });

  try {
    // Persist first: storage failure must not leave half-updated runtime/UI state.
    await writeLocalSettings(recommended);

    bassBoostEnabled = recommended.bassBoostEnabled;
    bassBoostDb = recommended.bassBoostDb;
    voiceBoostEnabled = recommended.voiceBoostEnabled;
    voiceBoostDb = recommended.voiceBoostDb;
    voiceDeEsserEnabled = recommended.voiceDeEsserEnabled;
    voiceCompressionEnabled = recommended.voiceCompressionEnabled;
    voiceDetectorEnabled = recommended.voiceDetectorEnabled;
    voiceDynamicsMode = recommended.voiceDynamicsMode;
    voiceDeEsserAmount = recommended.voiceDeEsserAmount;
    voiceCompressionAmount = recommended.voiceCompressionAmount;
    voiceDetectorSensitivity = recommended.voiceDetectorSensitivity;
    deviceCalibrationTargetCurve = recommended.deviceCalibrationTargetCurve;
    peakLimiterEnabled = recommended.peakLimiterEnabled;
    compressorEnabled = recommended.compressorEnabled;
    compressorStrength = recommended.compressorStrength;
    advancedControlModes = VCPManualAutoControls.normalize(recommended.advancedControlModes);
    updateAdvancedControlModesUI();
    showClippingWarning = recommended.showClippingWarning;
    showLimiterOffWarning = recommended.showLimiterOffWarning;
    nightModeEnabled = recommended.nightModeEnabled;
    autoGenreEnabled = recommended.autoGenreEnabled;
    graphicEqEnabled = recommended.graphicEqEnabled !== false;
    graphicEqAuto = recommended.graphicEqAuto !== false;
    graphicEqBands = Array.isArray(recommended.graphicEqBands) ? [...recommended.graphicEqBands] : [0, 0, 0, 0, 0];
    parametricEqEnabled = recommended.parametricEqEnabled !== false;
    parametricEqAuto = recommended.parametricEqAuto !== false;
    parametricEqMode = VCPParametricEq.isValidMode(recommended.parametricEqMode) ? recommended.parametricEqMode : '20';
    parametricEqBands = VCPParametricEq.normalizeBands(recommended.parametricEqBands);
    parametricEqPreampDb = Number.isFinite(recommended.parametricEqPreampDb) ? recommended.parametricEqPreampDb : 0;
    deviceTuningMode = 'auto';
    deviceTuningProfile = VCPAudioDeviceProfiles.classifyOutputLabel(audioOutputDevice.label);
    deviceTuningStrength = recommended.deviceTuningStrength;
    deviceCalibrationProfile = null;
    processedOutputBoostDb = recommended.processedOutputBoostDb;
    processedOutputBoostMode = 'auto';
    stereoWidth = recommended.stereoWidth;
    crossfeedEnabled = recommended.crossfeedEnabled;
    crossfeedAmount = recommended.crossfeedAmount;
    bassEnhancerEnabled = recommended.bassEnhancerEnabled;
    bassEnhancerAmount = recommended.bassEnhancerAmount;
    spatialEnabled = recommended.spatialEnabled;
    spatialAmount = recommended.spatialAmount;
    updateProfessionalDspUI();
    autoGenreBassManualOverride = recommended.autoGenreBassManualOverride;
    autoGenreVoiceManualOverride = recommended.autoGenreVoiceManualOverride;
    autoGenreStatus = { ...autoGenreStatus, enabled: true, bassManualOverride: false, voiceManualOverride: false };
    activeAudioPreset = recommended.activeAudioPreset;
    isMuted = recommended.muted;
    lastBoostValue = recommended.lastBoostValue;
    serviceAudioProfiles = normalizeServiceAudioProfiles(recommended);
    serviceAudioProfileConfigured = Object.fromEntries(SERVICE_PROFILE_KEYS.map((key) => [key, true]));
    activePlatformProfileKey = null;
    globalAudioSettings = {
      volume: recommended.volume,
      muted: recommended.muted,
      bassBoostEnabled: recommended.bassBoostEnabled,
      bassBoostDb: recommended.bassBoostDb,
      voiceBoostEnabled: recommended.voiceBoostEnabled,
      voiceBoostDb: recommended.voiceBoostDb,
      voiceDeEsserEnabled: recommended.voiceDeEsserEnabled,
      voiceCompressionEnabled: recommended.voiceCompressionEnabled,
      voiceDetectorEnabled: recommended.voiceDetectorEnabled,
      voiceDynamicsMode: recommended.voiceDynamicsMode,
      voiceDeEsserAmount: recommended.voiceDeEsserAmount,
      voiceCompressionAmount: recommended.voiceCompressionAmount,
      voiceDetectorSensitivity: recommended.voiceDetectorSensitivity,
      deviceCalibrationTargetCurve: recommended.deviceCalibrationTargetCurve,
      peakLimiterEnabled: recommended.peakLimiterEnabled,
      nightModeEnabled: recommended.nightModeEnabled,
      compressorEnabled: recommended.compressorEnabled,
      compressorStrength: recommended.compressorStrength,
      advancedControlModes: VCPManualAutoControls.normalize(recommended.advancedControlModes),
      parametricEqEnabled, parametricEqAuto, parametricEqMode, parametricEqBands, parametricEqPreampDb,
      deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile,
      stereoWidth, crossfeedEnabled, crossfeedAmount, bassEnhancerEnabled, bassEnhancerAmount, spatialEnabled, spatialAmount,
      activeAudioPreset: recommended.activeAudioPreset,
      lastBoostValue: recommended.lastBoostValue
    };

    rgbGlowEnabled = recommended.rgbGlow;
    showScrollbar = recommended.showScrollbar;
    gtaPaletteGalleryExpanded = recommended.gtaPaletteGalleryExpanded;
    quickSettingsExpanded = recommended.quickSettingsExpanded;
    mainDashboardExpanded = recommended.mainDashboardExpanded !== false;
    updateMainDashboardExpandedUI();
    visualizerStyle = recommended.visualizerStyle;
    visualizerPaletteMode = recommended.visualizerPalette;
    holidayVisualizerModeEnabled = recommended.holidayVisualizerModeEnabled;
    visualizerGlowEnabled = recommended.visualizerGlowEnabled;
    visualizerPeakHoldEnabled = recommended.visualizerPeakHoldEnabled;
    visualizerMeterVisibility = normalizeVisualizerMeterVisibility(recommended.visualizerMeterVisibility);
    spectrogramGridEnabled = recommended.spectrogramGridEnabled;
    spectrogramSmoothingEnabled = recommended.spectrogramSmoothingEnabled;
    spectrogramGlowEnabled = recommended.spectrogramGlowEnabled;
    visualizerSensitivity = recommended.visualizerSensitivity;
    savedVisualizerSensitivity = recommended.visualizerSensitivity;
    visualizerBands = recommended.visualizerBands;
    spectrogramPaletteMode = recommended.spectrogramPalette;
    spectrogramDuration = recommended.spectrogramDuration;
    visualizerAnimationEnabled = recommended.visualizerAnimationEnabled;
    showFrequencyVisualizer = recommended.showFrequencyVisualizer;
    showSpectrogram = recommended.showSpectrogram;
    showVisualizerEffectButtons = recommended.showVisualizerEffectButtons !== false;
    showSpectrogramEffectButtons = recommended.showSpectrogramEffectButtons !== false;
    showBassBoostPanel = recommended.showBassBoostPanel;
    showVoiceBoostPanel = recommended.showVoiceBoostPanel;
    hideInactiveEffects = recommended.hideInactiveEffects;
    showBoostModeValueLabels = true;
    showBassBoostModeStatus = recommended.showBassBoostModeStatus;
    showVoiceBoostModeStatus = recommended.showVoiceBoostModeStatus;
    showAllMessages = recommended.showAllMessages;
    showCaptureStatusIndicator = recommended.showCaptureStatusIndicator;
    showQuickSettings = recommended.showQuickSettings;
    energySavingEnabled = recommended.energySavingEnabled;
    energySavingMode = recommended.energySavingMode;

    slider.value = '100';
    updateUI(100);
    updateMuteButton();
    updateBassUI();
    updateVoiceUI();
    updateVoiceDynamicsUI();
    updateAudioPresetUI();
    updateBoostModeValueLabelsUI();
    updateEnergySavingUI();
    updateNightModeUI();
    updateCompressorUI();
    updateClippingWarningSettingUI();
    updateProtectionUI();
    updateCaptureStatusIndicatorVisibilityUI();
    updateScreenshotToolsUI();
    updateAllMessagesVisibilityUI();
    updateQuickSettingsVisibilityUI();
    updateAudioPanelVisibilityUI();
    updateAutoGenreStatusUI();
    updateGraphicEqUI();
    updateParametricEqUI();
    updateDeviceTuningUI();
    updateProcessedOutputBoostUI();
    updateGtaPaletteGalleryDisclosure();
    updateScrollbarVisibilityUI();
    applyTheme(themeMode);
    syncServiceProfileUI();

    spectrogramState.maxRows = Math.max(1, Math.round((spectrogramDuration * 1000) / getEnergySavingProfile().sampleIntervalMs));
    spectrogramState.history = [];
    resizeSpectrumBuffers(visualizerBands);
    resizeSpectrumCanvas();
    resizeSpectrogramCanvas();
    updateVisualizerSettingsUI({ clearHistory: true, redraw: true });

    const autoGenreResult = await chrome.runtime.sendMessage({ type: 'AUTO_GENRE_SETTINGS', enabled: true }).catch(() => null);
    const visualizerSettingsSaved = await persistVisualizerOptionsToBackground();
    await applyProcessedOutputBoost(false);
    if (spectrumState.captureActive) {
      const visualizerResult = await chrome.runtime.sendMessage({ type: 'VISUALIZER_CONTROL', enabled: shouldSampleSpectrum() }).catch(() => null);
      if (!visualizerResult || visualizerResult.success !== true) {
        console.warn('Recommended profile saved, but visualizer sampling could not be refreshed.');
        acceptSpectrumMessage({ type: 'SPECTRUM_DATA', active: false, bins: [] });
        stopSpectrumRendering();
      } else if (shouldRenderFrequencySpectrum()) startSpectrumRendering();
      else stopSpectrumRendering();
    }

    let liveAudioApplied = true;
    if (currentTabHasCapture()) liveAudioApplied = await sendVolume(100);
    if (autoGenreResult && autoGenreResult.success === false) console.warn('Recommended profile saved, but auto-genre settings could not be refreshed.');
    if (!visualizerSettingsSaved) console.warn('Recommended profile saved, but visualizer settings could not be refreshed.');

    if (!currentTabHasCapture()) {
      showStatus(t('recommendedSettingsSavedPendingCapture'));
    } else if (liveAudioApplied) {
      showStatus(t('recommendedSettingsApplied'));
    } else {
      showStatus(t('recommendedSettingsSavedPendingAudio'), true);
    }
  } catch (error) {
    console.error('Could not apply recommended settings:', error);
    showStatus(t('recommendedSettingsFailed'), true);
  }
}

// EN: Factory reset writes the full defaults first, then updates all UI/runtime state together.
// RU: Сброс сначала сохраняет полный набор значений по умолчанию, затем обновляет интерфейс и runtime-состояние.
// UK: Скидання спочатку зберігає повний набір типових значень, а потім оновлює інтерфейс і runtime-стан.
async function resetFactorySettings() {
  const defaults = {
    uiMode: 'simple', showUiModeSelector: true, uiModeSelectorExpanded: true, language: getDefaultUiLanguage(), themeMode: 'system', themeDayStartTime: '07:00', themeNightStartTime: '19:00', gtaPalette: 'classic', gtaPaletteVersion: GTA6_PALETTE_VERSION, rgbGlow: true, showScrollbar: true, gtaPaletteGalleryExpanded: false, autoAudioDefaultsVersion: AUTO_AUDIO_DEFAULTS_VERSION,
    volume: 1, muted: false, lastBoostValue: 200, processedOutputBoostDb: DEFAULT_PROCESSED_OUTPUT_BOOST_DB, processedOutputBoostMode: DEFAULT_PROCESSED_OUTPUT_BOOST_MODE,
    favoriteSettingIds: [], settingsFavoritesOnly: false,
    bassBoostEnabled: true, bassBoostDb: 3, bassToneMode: 'balanced',
    voiceBoostEnabled: true, voiceBoostDb: 1, voiceToneMode: 'natural', voiceDeEsserEnabled: true, voiceCompressionEnabled: true, voiceDetectorEnabled: true, voiceDynamicsMode: 'auto', voiceDeEsserAmount: 50, voiceCompressionAmount: 40, voiceDetectorSensitivity: 100, voiceDynamicsSettingsVersion: 2, deviceCalibrationTargetCurve: 'flat',
    visualizerStyle: 'bars', visualizerPalette: 'gta', holidayVisualizerModeEnabled: false, visualizerGtaThemeVersion: VISUALIZER_GTA_THEME_VERSION, visualizerGlowEnabled: true, visualizerPeakHoldEnabled: true, visualizerMeterVisibility: { ...DEFAULT_VISUALIZER_METER_VISIBILITY },
    spectrogramGridEnabled: true, spectrogramSmoothingEnabled: true, spectrogramGlowEnabled: true,
    visualizerSensitivity: 100, visualizerBands: 48,
    spectrogramPalette: 'gta', spectrogramDuration: 4, visualizerAnimationEnabled: true,
    showFrequencyVisualizer: true, showSpectrogram: true, showVisualizerEffectButtons: true, showSpectrogramEffectButtons: true,
    showBassBoostPanel: true, showVoiceBoostPanel: true, hideInactiveEffects: false, showBoostModeValueLabels: true, showBassBoostModeStatus: true, showVoiceBoostModeStatus: true, showQuickSettings: true, quickSettingsExpanded: true, mainDashboardExpanded: true, showMediaControls: true, mediaControlsExpanded: true, graphicEqEnabled: true, graphicEqAuto: true, graphicEqBands: [0, 0, 0, 0, 0], parametricEqEnabled: true, parametricEqAuto: true, parametricEqMode: '20', parametricEqBands: VCPParametricEq.createDefaultBands(), parametricEqPreampDb: 0, protectionMode: 'balanced', stereoWidth: 100, crossfeedEnabled: false, crossfeedAmount: 30, bassEnhancerEnabled: false, bassEnhancerAmount: 25, spatialEnabled: false, spatialAmount: 20, meterDisplayOffsetDb: 0, volumeChangeHistory: [], recentSettingsChanges: [],
    deviceTuningMode: 'auto', deviceTuningProfile: 'neutral', deviceTuningStrength: 50, deviceCalibrationProfile: null, audioOutputDevice: { deviceId: 'default', label: '' }, audioDeviceProfiles: {},
    peakLimiterEnabled: true, compressorEnabled: true, compressorStrength: 35, advancedControlModes: VCPManualAutoControls.normalize(VCPManualAutoControls.DEFAULTS), showClippingWarning: true, showLimiterOffWarning: false, showAllMessages: true, showCaptureStatusIndicator: true, screenshotToolsEnabled: false, autoGenreEnabled: true, nightModeEnabled: false,
    energySavingEnabled: true, energySavingMode: 'balanced',
    activeAudioPreset: 'default', balancedSettingsProfileVersion: 2, boostCardsProfileVersion: 1, audioPresetTuningVersion: 3,
    autoGenreBassManualOverride: false, autoGenreVoiceManualOverride: false, genreParameterModeVersion: GENRE_PARAMETER_MODE_VERSION,
    ...serviceAudioProfileStorageEntries(createDefaultServiceAudioProfiles())
  };

  try {
    // Persist defaults before changing in-memory UI state; on storage failure leave the UI intact.
    await writeLocalSettings(defaults);
    serviceAudioProfiles = normalizeServiceAudioProfiles(defaults);
    serviceAudioProfileConfigured = Object.fromEntries(SERVICE_PROFILE_KEYS.map((key) => [key, true]));
    meterDisplayOffsetDb = 0;
    if (meterDisplayOffsetSlider) meterDisplayOffsetSlider.value = '0';
    if (meterDisplayOffsetValue) meterDisplayOffsetValue.textContent = '0.0 dB';
    recentSettingsChanges = [];
    favoriteSettingIds = [];
    settingsFavoritesOnly = false;
    renderSettingsFavorites();
    volumeChangeHistory = [];
    volumeHistoryReady = true;
    lastRecordedVolumePercent = 100;
    renderVolumeHistory();
    updateSpectrumLevelMeters();
    activePlatformProfileKey = null;
    globalAudioSettings = { volume: defaults.volume, muted: defaults.muted, bassBoostEnabled: defaults.bassBoostEnabled, bassBoostDb: defaults.bassBoostDb, bassToneMode: defaults.bassToneMode, voiceBoostEnabled: defaults.voiceBoostEnabled, voiceBoostDb: defaults.voiceBoostDb, voiceToneMode: defaults.voiceToneMode, voiceDeEsserEnabled: defaults.voiceDeEsserEnabled, voiceCompressionEnabled: defaults.voiceCompressionEnabled, voiceDetectorEnabled: defaults.voiceDetectorEnabled, voiceDynamicsMode: defaults.voiceDynamicsMode, voiceDeEsserAmount: defaults.voiceDeEsserAmount, voiceCompressionAmount: defaults.voiceCompressionAmount, voiceDetectorSensitivity: defaults.voiceDetectorSensitivity, peakLimiterEnabled: defaults.peakLimiterEnabled, nightModeEnabled: defaults.nightModeEnabled, compressorEnabled: defaults.compressorEnabled, compressorStrength: defaults.compressorStrength, advancedControlModes: VCPManualAutoControls.normalize(defaults.advancedControlModes), parametricEqEnabled: defaults.parametricEqEnabled, parametricEqAuto: defaults.parametricEqAuto, parametricEqMode: defaults.parametricEqMode, parametricEqBands: VCPParametricEq.normalizeBands(defaults.parametricEqBands), parametricEqPreampDb: defaults.parametricEqPreampDb, protectionMode: defaults.protectionMode, deviceTuningMode: defaults.deviceTuningMode, deviceTuningProfile: defaults.deviceTuningProfile, deviceTuningStrength: defaults.deviceTuningStrength, deviceCalibrationProfile: defaults.deviceCalibrationProfile, stereoWidth: defaults.stereoWidth, crossfeedEnabled: defaults.crossfeedEnabled, crossfeedAmount: defaults.crossfeedAmount, bassEnhancerEnabled: defaults.bassEnhancerEnabled, bassEnhancerAmount: defaults.bassEnhancerAmount, spatialEnabled: defaults.spatialEnabled, spatialAmount: defaults.spatialAmount, activeAudioPreset: defaults.activeAudioPreset, lastBoostValue: defaults.lastBoostValue };
    syncServiceProfileUI();
    slider.value = '100';
    isMuted = false;
    lastBoostValue = defaults.lastBoostValue;
    bassBoostEnabled = defaults.bassBoostEnabled;
    bassBoostDb = defaults.bassBoostDb;
    bassToneMode = defaults.bassToneMode;
    voiceBoostEnabled = defaults.voiceBoostEnabled;
    voiceBoostDb = defaults.voiceBoostDb;
    voiceToneMode = defaults.voiceToneMode;
    voiceDeEsserEnabled = defaults.voiceDeEsserEnabled;
    voiceCompressionEnabled = defaults.voiceCompressionEnabled;
    voiceDetectorEnabled = defaults.voiceDetectorEnabled;
    voiceDynamicsMode = defaults.voiceDynamicsMode;
    voiceDeEsserAmount = defaults.voiceDeEsserAmount;
    voiceCompressionAmount = defaults.voiceCompressionAmount;
    voiceDetectorSensitivity = defaults.voiceDetectorSensitivity;
    deviceCalibrationTargetCurve = defaults.deviceCalibrationTargetCurve;
    activeAudioPreset = defaults.activeAudioPreset;
    language = defaults.language;
    applyUiMode(defaults.uiMode);
    showUiModeSelector = defaults.showUiModeSelector;
    uiModeSelectorExpanded = defaults.uiModeSelectorExpanded;
    updateUiModeSelectorVisibilityUI();
    themeMode = defaults.themeMode;
    themeDayStartTime = defaults.themeDayStartTime;
    themeNightStartTime = defaults.themeNightStartTime;
    gtaPalette = defaults.gtaPalette;
    rgbGlowEnabled = defaults.rgbGlow;
    showScrollbar = defaults.showScrollbar;
    gtaPaletteGalleryExpanded = defaults.gtaPaletteGalleryExpanded;
    updateGtaPaletteGalleryDisclosure();
    updateScrollbarVisibilityUI();
    visualizerStyle = defaults.visualizerStyle;
    visualizerPaletteMode = defaults.visualizerPalette;
    holidayVisualizerModeEnabled = defaults.holidayVisualizerModeEnabled;
    visualizerGlowEnabled = defaults.visualizerGlowEnabled;
    visualizerPeakHoldEnabled = defaults.visualizerPeakHoldEnabled;
    visualizerMeterVisibility = normalizeVisualizerMeterVisibility(defaults.visualizerMeterVisibility);
    spectrogramGridEnabled = defaults.spectrogramGridEnabled;
    spectrogramSmoothingEnabled = defaults.spectrogramSmoothingEnabled;
    spectrogramGlowEnabled = defaults.spectrogramGlowEnabled;
    visualizerSensitivity = defaults.visualizerSensitivity;
    visualizerBands = defaults.visualizerBands;
    spectrogramPaletteMode = defaults.spectrogramPalette;
    spectrogramDuration = defaults.spectrogramDuration;
    visualizerAnimationEnabled = defaults.visualizerAnimationEnabled;
    showFrequencyVisualizer = defaults.showFrequencyVisualizer;
    showSpectrogram = defaults.showSpectrogram;
    showVisualizerEffectButtons = defaults.showVisualizerEffectButtons;
    showSpectrogramEffectButtons = defaults.showSpectrogramEffectButtons;
    showBassBoostPanel = defaults.showBassBoostPanel;
    showVoiceBoostPanel = defaults.showVoiceBoostPanel;
    hideInactiveEffects = defaults.hideInactiveEffects;
    showBoostModeValueLabels = defaults.showBoostModeValueLabels;
    showBassBoostModeStatus = defaults.showBassBoostModeStatus;
    showVoiceBoostModeStatus = defaults.showVoiceBoostModeStatus;
    peakLimiterEnabled = defaults.peakLimiterEnabled;
    compressorEnabled = defaults.compressorEnabled;
    compressorStrength = defaults.compressorStrength;
    advancedControlModes = VCPManualAutoControls.normalize(defaults.advancedControlModes);
    showClippingWarning = defaults.showClippingWarning;
    showLimiterOffWarning = defaults.showLimiterOffWarning;
    showAllMessages = defaults.showAllMessages;
    showCaptureStatusIndicator = defaults.showCaptureStatusIndicator;
    screenshotToolsEnabled = defaults.screenshotToolsEnabled;
    showQuickSettings = defaults.showQuickSettings;
    quickSettingsExpanded = defaults.quickSettingsExpanded;
    mainDashboardExpanded = defaults.mainDashboardExpanded;
    updateMainDashboardExpandedUI();
    showMediaControls = defaults.showMediaControls;
    mediaControlsExpanded = defaults.mediaControlsExpanded;
    graphicEqEnabled = defaults.graphicEqEnabled;
    graphicEqAuto = defaults.graphicEqAuto;
    graphicEqBands = [...defaults.graphicEqBands];
    parametricEqEnabled = defaults.parametricEqEnabled;
    parametricEqAuto = defaults.parametricEqAuto;
    parametricEqMode = defaults.parametricEqMode;
    parametricEqBands = VCPParametricEq.normalizeBands(defaults.parametricEqBands);
    parametricEqPreampDb = defaults.parametricEqPreampDb;
    protectionMode = defaults.protectionMode;
    stereoWidth = defaults.stereoWidth;
    crossfeedEnabled = defaults.crossfeedEnabled;
    crossfeedAmount = defaults.crossfeedAmount;
    bassEnhancerEnabled = defaults.bassEnhancerEnabled;
    bassEnhancerAmount = defaults.bassEnhancerAmount;
    spatialEnabled = defaults.spatialEnabled;
    spatialAmount = defaults.spatialAmount;
    deviceTuningMode = defaults.deviceTuningMode;
    deviceTuningProfile = defaults.deviceTuningProfile;
    deviceTuningStrength = defaults.deviceTuningStrength;
    deviceCalibrationProfile = defaults.deviceCalibrationProfile;
    audioOutputDevice = VCPAudioDeviceProfiles.normalizeSelectedOutput(defaults.audioOutputDevice);
    audioDeviceProfiles = {};
    audioOutputStatusKey = 'audioOutputHint';
    audioOutputStatusValues = {};
    await chrome.runtime.sendMessage({ type: 'SET_AUDIO_OUTPUT_DEVICE', deviceId: 'default', label: '' }).catch(() => null);
    updateDeviceTuningUI();
    deviceCalibrationProfile = defaults.deviceCalibrationProfile;
    deviceTuningStatusKey = 'deviceTuningAutoUnknown';
    updateDeviceTuningUI();
    autoGenreEnabled = defaults.autoGenreEnabled;
    autoGenreBassManualOverride = false;
    autoGenreVoiceManualOverride = false;
    autoGenreStatus = { enabled: true, active: false, genre: null, confidence: 0, source: null, trackId: '', trackTitle: '', bassManualOverride: false, voiceManualOverride: false, state: 'waiting-capture' };
    nightModeEnabled = defaults.nightModeEnabled;
    energySavingEnabled = defaults.energySavingEnabled;
    energySavingMode = defaults.energySavingMode;
    updateEnergySavingUI();
    updateNightModeUI();
    updateCompressorUI();
    updateClippingWarningSettingUI();
    updateScrollbarVisibilityUI();
    updateCaptureStatusIndicatorVisibilityUI();
    updateScreenshotToolsUI();
    updateAllMessagesVisibilityUI();
    updateQuickSettingsVisibilityUI();
    updateMediaControlsVisibilityUI();
    updateGraphicEqUI();
    processedOutputBoostDb = defaults.processedOutputBoostDb;
    processedOutputBoostMode = defaults.processedOutputBoostMode;
    updateProcessedOutputBoostUI();
    await applyProcessedOutputBoost(true);
    updateProfessionalDspUI();
    updateAutoGenreStatusUI();
    await chrome.runtime.sendMessage({ type: 'AUTO_GENRE_SETTINGS', enabled: autoGenreEnabled }).catch((error) => {
      console.debug('Could not apply automatic genre settings:', error?.message || error);
      return null;
    });
    peakClippingDetected = false;
    updateProtectionUI();
    updateVisualizerSettingsUI({ clearHistory: true, redraw: true });
    updateAudioPanelVisibilityUI();
    syncServiceProfileUI();
    await persistVisualizerOptionsToBackground();
    if (spectrumState.captureActive) {
      const visualizerResult = await chrome.runtime.sendMessage({ type: 'VISUALIZER_CONTROL', enabled: shouldSampleSpectrum() }).catch((error) => {
        console.debug('Could not apply visualizer sampling setting:', error?.message || error);
        return null;
      });
      if (!visualizerResult || visualizerResult.success !== true) {
        console.warn('Factory reset completed, but offscreen did not confirm visualizer settings.');
        acceptSpectrumMessage({ type: 'SPECTRUM_DATA', active: false, bins: [] });
        stopSpectrumRendering();
      } else if (shouldRenderFrequencySpectrum()) startSpectrumRendering();
      else stopSpectrumRendering();
    }

    await loadTranslations(language);
    applyTranslations();
    renderVolumeHistory();
    applyTheme(themeMode);
    updateMuteButton();
    updateBassUI();
    updateVoiceUI();
    updateBoostModeValueLabelsUI();
    updateAudioPresetUI();
    updateUI(100);
    const appliedLive = await sendVolume(100);
    setSettingsPanelOpen(false);
    if (appliedLive) showStatus(t('factoryResetDone'));
    else showStatus(t('factoryResetDonePendingAudio'), true);
  } catch (error) {
    showStatus(t('factoryResetFailed'), true);
  }
}

// EN: Shared own-property check keeps versioned backup validation concise and consistent.
// RU: Общая проверка собственных ключей делает проверку версий резервной копии короче и единообразнее.
// UK: Спільна перевірка власних ключів робить перевірку версій резервної копії коротшою та узгодженою.
function hasOwnSettingsKeys(value, keys) {
  return keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

// EN: Backup validation rejects malformed, oversized, out-of-range or future-schema configuration files.
// RU: Проверка резервной копии отклоняет повреждённые, слишком большие файлы, неверные значения и новые схемы.
// UK: Перевірка резервної копії відхиляє пошкоджені, завеликі файли, неправильні значення та нові схеми.
function validateSettingsConfig(config) {
  const invalid = () => {
    const error = new Error('Invalid settings config');
    error.code = 'invalid';
    return error;
  };
  const unsupportedSchema = (schemaVersion) => {
    const error = new Error('Unsupported settings config schema version');
    error.schemaVersion = schemaVersion;
    error.supportedSchemaVersion = SETTINGS_CONFIG_SCHEMA_VERSION;
    error.code = schemaVersion > SETTINGS_CONFIG_SCHEMA_VERSION ? 'newerSchema' : 'olderSchema';
    return error;
  };

  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      config.format !== SETTINGS_CONFIG_FORMAT || !Number.isInteger(config.schemaVersion) || config.schemaVersion < 1) {
    throw invalid();
  }
  if (config.schemaVersion > SETTINGS_CONFIG_SCHEMA_VERSION) throw unsupportedSchema(config.schemaVersion);
  // New profile IDs are gated by the schema that introduced them, while older presets remain importable.
  if (config.schemaVersion < 1) throw invalid();
  const value = config.settings;
  if (config.schemaVersion < 9 && value && ['audiobooks', 'series'].includes(value.activeAudioPreset)) throw invalid();
  if (config.schemaVersion < 10 && value && ['default', 'sports', 'broadcasts'].includes(value.activeAudioPreset)) throw invalid();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();

  const requiredKeys = [
    'language', 'themeMode', 'rgbGlow', 'volume', 'muted',
    'bassBoostEnabled', 'bassBoostDb', 'voiceBoostEnabled', 'voiceBoostDb',
    'activeAudioPreset', 'lastBoostValue'
  ];
  const visualizerKeys = ['visualizerStyle', 'visualizerSensitivity', 'visualizerBands', 'spectrogramPalette', 'spectrogramDuration', 'visualizerAnimationEnabled'];
  const visibilityKeys = ['showFrequencyVisualizer', 'showSpectrogram'];
  const audioPanelVisibilityKeys = ['showBassBoostPanel', 'showVoiceBoostPanel'];
  const protectionKeys = ['peakLimiterEnabled'];
  const clippingWarningKeys = ['showClippingWarning'];
  const captureStatusVisibilityKeys = ['showCaptureStatusIndicator'];
  const allMessagesKeys = ['showAllMessages'];
  const quickSettingsVisibilityKeys = ['showQuickSettings'];
  const autoGenreKeys = ['autoGenreEnabled'];
  const serviceProfileKeys = ['youtubeAudioProfile', 'spotifyAudioProfile'];
  const genreParameterModeKeys = ['bassBoostMode', 'voiceBoostMode'];
  const boostModeValueLabelKeys = ['showBoostModeValueLabels'];
  const boostModeStatusVisibilityKeys = ['showBassBoostModeStatus', 'showVoiceBoostModeStatus'];
  const v25DisplayPreferenceKeys = ['hideInactiveEffects', 'showLimiterOffWarning'];
  const v26AppearanceKeys = ['showScrollbar'];
  const v27AppearanceKeys = ['gtaPaletteGalleryExpanded'];
  const v28QuickSettingsKeys = ['quickSettingsExpanded'];
  const v29MediaPlayerKeys = ['showMediaControls', 'mediaControlsExpanded', 'graphicEqEnabled', 'graphicEqBands'];
  const v30AutoEqKeys = ['graphicEqAuto'];
  const v31MainDashboardKeys = ['mainDashboardExpanded'];
  const v32VisualizerEffectButtonKeys = ['showVisualizerEffectButtons', 'showSpectrogramEffectButtons'];
  const v33CompressorKeys = ['compressorEnabled', 'compressorStrength'];
  const v34ParametricEqKeys = ['parametricEqEnabled', 'parametricEqMode', 'parametricEqBands'];
  const v35ParametricEqKeys = ['parametricEqAuto'];
  const v36DeviceTuningKeys = ['deviceTuningMode', 'deviceTuningProfile', 'deviceTuningStrength'];
  const v37UiModeKeys = ['uiMode'];
  const v38ScreenshotToolsKeys = ['screenshotToolsEnabled'];
  const v39UiModeSelectorVisibilityKeys = ['showUiModeSelector'];
  const v40UiModeSelectorDisclosureKeys = ['uiModeSelectorExpanded'];
  const v41DeviceCalibrationKeys = ['deviceCalibrationProfile'];
  const v42AdvancedAudioKeys = ['parametricEqPreampDb', 'protectionMode'];
  const v43DeviceOutputKeys = ['audioOutputDevice', 'audioDeviceProfiles'];
  const v44SmartScenesKeys = ['smartScenesEnabled'];
  const v45ProfessionalDspKeys = ['stereoWidth', 'crossfeedEnabled', 'crossfeedAmount', 'bassEnhancerEnabled', 'bassEnhancerAmount', 'spatialEnabled', 'spatialAmount'];
  const v46MeterDisplayKeys = ['meterDisplayOffsetDb'];
  const v47MeterVisibilityKeys = ['visualizerMeterVisibility'];
  const v48ProVoicingKeys = ['bassToneMode', 'voiceToneMode'];
  const v49VoiceDynamicsAndTargetKeys = ['voiceDeEsserAmount', 'voiceCompressionAmount', 'voiceDetectorSensitivity', 'deviceCalibrationTargetCurve'];
  const v50VoiceDynamicsControlsKeys = ['voiceDeEsserEnabled', 'voiceCompressionEnabled', 'voiceDetectorEnabled', 'voiceDynamicsMode'];
  const v51AdvancedControlModesKeys = ['advancedControlModes'];
  const v52CustomAudioProfilesKeys = ['customAudioProfiles'];
  const v53ProcessedOutputBoostKeys = ['processedOutputBoostDb'];
  const v54ProcessedOutputBoostModeKeys = ['processedOutputBoostMode'];
  const v55ThemeScheduleKeys = ['themeDayStartTime', 'themeNightStartTime'];
  const v56HolidayVisualizerModeKeys = ['holidayVisualizerModeEnabled'];
  const v57ServiceProfileKeys = ['youtubeMusicAudioProfile', 'soundcloudAudioProfile', 'tiktokAudioProfile', 'twitchAudioProfile', 'kickAudioProfile'];
  const v58SettingsOrganizationKeys = ['favoriteSettingIds', 'settingsFavoritesOnly'];
  const nightModeKeys = ['nightModeEnabled'];
  const energySavingKeys = ['energySavingEnabled', 'energySavingMode'];
  const gtaPaletteKeys = ['gtaPalette'];
  const visualizerEffectsKeys = ['visualizerPalette', 'visualizerGlowEnabled', 'visualizerPeakHoldEnabled', 'spectrogramGridEnabled', 'spectrogramSmoothingEnabled', 'spectrogramGlowEnabled'];
  if (!hasOwnSettingsKeys(value, requiredKeys)) throw invalid();
  if (config.schemaVersion >= 2 && !hasOwnSettingsKeys(value, visualizerKeys)) throw invalid();
  if (config.schemaVersion >= 3 && !hasOwnSettingsKeys(value, visibilityKeys)) throw invalid();
  if (config.schemaVersion >= 4 && !hasOwnSettingsKeys(value, protectionKeys)) throw invalid();
  if (config.schemaVersion >= 5 && !hasOwnSettingsKeys(value, nightModeKeys)) throw invalid();
  if (config.schemaVersion >= 6 && !hasOwnSettingsKeys(value, energySavingKeys)) throw invalid();
  if (config.schemaVersion >= 7 && !hasOwnSettingsKeys(value, audioPanelVisibilityKeys)) throw invalid();
  if (config.schemaVersion >= 8 && !hasOwnSettingsKeys(value, clippingWarningKeys)) throw invalid();
  if (config.schemaVersion >= 11 && !hasOwnSettingsKeys(value, visualizerEffectsKeys)) throw invalid();
  if (config.schemaVersion >= 52 && !hasOwnSettingsKeys(value, v52CustomAudioProfilesKeys)) throw invalid();
  if (config.schemaVersion >= 53 && !hasOwnSettingsKeys(value, v53ProcessedOutputBoostKeys)) throw invalid();
  if (config.schemaVersion >= 54 && !hasOwnSettingsKeys(value, v54ProcessedOutputBoostModeKeys)) throw invalid();
  if (config.schemaVersion >= 55 && !hasOwnSettingsKeys(value, v55ThemeScheduleKeys)) throw invalid();
  if (config.schemaVersion >= 56 && !hasOwnSettingsKeys(value, v56HolidayVisualizerModeKeys)) throw invalid();
  if (config.schemaVersion >= 57 && !hasOwnSettingsKeys(value, v57ServiceProfileKeys)) throw invalid();
  if (config.schemaVersion >= 58 && !hasOwnSettingsKeys(value, v58SettingsOrganizationKeys)) throw invalid();
  if (config.schemaVersion >= 12 && !hasOwnSettingsKeys(value, captureStatusVisibilityKeys)) throw invalid();
  if (config.schemaVersion >= 13 && !hasOwnSettingsKeys(value, quickSettingsVisibilityKeys)) throw invalid();
  if (config.schemaVersion >= 14 && !hasOwnSettingsKeys(value, autoGenreKeys)) throw invalid();
  if (config.schemaVersion >= 15 && !hasOwnSettingsKeys(value, serviceProfileKeys)) throw invalid();
  if (config.schemaVersion >= 16 && !hasOwnSettingsKeys(value, genreParameterModeKeys)) throw invalid();
  if (config.schemaVersion >= 17 && !hasOwnSettingsKeys(value, allMessagesKeys)) throw invalid();
  if (config.schemaVersion >= 19 && !hasOwnSettingsKeys(value, gtaPaletteKeys)) throw invalid();
  if (config.schemaVersion >= 22 && !hasOwnSettingsKeys(value, boostModeValueLabelKeys)) throw invalid();
  if (config.schemaVersion >= 23 && !hasOwnSettingsKeys(value, boostModeStatusVisibilityKeys)) throw invalid();
  if (config.schemaVersion >= 25 && !hasOwnSettingsKeys(value, v25DisplayPreferenceKeys)) throw invalid();
  if (config.schemaVersion >= 26 && !hasOwnSettingsKeys(value, v26AppearanceKeys)) throw invalid();
  if (config.schemaVersion >= 27 && !hasOwnSettingsKeys(value, v27AppearanceKeys)) throw invalid();
  if (config.schemaVersion >= 28 && !hasOwnSettingsKeys(value, v28QuickSettingsKeys)) throw invalid();
  if (config.schemaVersion >= 29 && !hasOwnSettingsKeys(value, v29MediaPlayerKeys)) throw invalid();
  if (config.schemaVersion >= 30 && !hasOwnSettingsKeys(value, v30AutoEqKeys)) throw invalid();
  if (config.schemaVersion >= 31 && !hasOwnSettingsKeys(value, v31MainDashboardKeys)) throw invalid();
  if (config.schemaVersion >= 32 && !hasOwnSettingsKeys(value, v32VisualizerEffectButtonKeys)) throw invalid();
  if (config.schemaVersion >= 33 && !hasOwnSettingsKeys(value, v33CompressorKeys)) throw invalid();
  if (config.schemaVersion >= 34 && !hasOwnSettingsKeys(value, v34ParametricEqKeys)) throw invalid();
  if (config.schemaVersion >= 35 && !hasOwnSettingsKeys(value, v35ParametricEqKeys)) throw invalid();
  if (config.schemaVersion >= 36 && !hasOwnSettingsKeys(value, v36DeviceTuningKeys)) throw invalid();
  if (config.schemaVersion >= 37 && !hasOwnSettingsKeys(value, v37UiModeKeys)) throw invalid();
  if (config.schemaVersion >= 38 && !hasOwnSettingsKeys(value, v38ScreenshotToolsKeys)) throw invalid();
  if (config.schemaVersion >= 39 && !hasOwnSettingsKeys(value, v39UiModeSelectorVisibilityKeys)) throw invalid();
  if (config.schemaVersion >= 40 && !hasOwnSettingsKeys(value, v40UiModeSelectorDisclosureKeys)) throw invalid();
  if (config.schemaVersion >= 41 && !hasOwnSettingsKeys(value, v41DeviceCalibrationKeys)) throw invalid();
  if (config.schemaVersion >= 42 && !hasOwnSettingsKeys(value, v42AdvancedAudioKeys)) throw invalid();
  if (config.schemaVersion >= 43 && !hasOwnSettingsKeys(value, v43DeviceOutputKeys)) throw invalid();
  if (config.schemaVersion >= 44 && !hasOwnSettingsKeys(value, v44SmartScenesKeys)) throw invalid();
  if (config.schemaVersion >= 45 && !hasOwnSettingsKeys(value, v45ProfessionalDspKeys)) throw invalid();
  if (config.schemaVersion >= 46 && !hasOwnSettingsKeys(value, v46MeterDisplayKeys)) throw invalid();
  if (config.schemaVersion >= 47 && !hasOwnSettingsKeys(value, v47MeterVisibilityKeys)) throw invalid();
  if (config.schemaVersion >= 48 && !hasOwnSettingsKeys(value, v48ProVoicingKeys)) throw invalid();
  if (config.schemaVersion >= 49 && !hasOwnSettingsKeys(value, v49VoiceDynamicsAndTargetKeys)) throw invalid();
  if (config.schemaVersion >= 50 && !hasOwnSettingsKeys(value, v50VoiceDynamicsControlsKeys)) throw invalid();
  if (config.schemaVersion >= 51 && !hasOwnSettingsKeys(value, v51AdvancedControlModesKeys)) throw invalid();
  // Schema v19 (4.8.0) adds selectable GTA VI palettes; older backups import as classic.
  // Schema v20 (4.8.1) used the extended palette IDs; schema v21 (4.8.2) compacts the 10 retained palettes and migrates older IDs.
  // Schema v18 (4.7.85): no new required keys beyond v17. The obsolete showCaptureTabCircle
  // field is intentionally ignored; background.js removes it during extension update cleanup.
  const importedYoutubeProfile = config.schemaVersion >= 15 ? value.youtubeAudioProfile : createDefaultServiceAudioProfile(false);
  const importedSpotifyProfile = config.schemaVersion >= 15 ? value.spotifyAudioProfile : createDefaultServiceAudioProfile(false);
  const importedAdditionalServiceProfiles = config.schemaVersion >= 57
    ? Object.fromEntries(SERVICE_PROFILE_KEYS.filter((key) => !['youtube', 'spotify'].includes(key)).map((key) => [SERVICE_PROFILE_STORAGE_KEYS[key], value[SERVICE_PROFILE_STORAGE_KEYS[key]]]))
    : Object.fromEntries(SERVICE_PROFILE_KEYS.filter((key) => !['youtube', 'spotify'].includes(key)).map((key) => [SERVICE_PROFILE_STORAGE_KEYS[key], createDefaultServiceAudioProfile(false)]));
  const importedFavoriteSettingIds = config.schemaVersion >= 58
    ? VCPRuntimeResilience.normalizeFavoriteSettingIds(value.favoriteSettingIds) : [];
  const importedSettingsFavoritesOnly = config.schemaVersion >= 58 ? value.settingsFavoritesOnly : false;
  const vizDefaults = {
    visualizerStyle: 'bars', visualizerPalette: 'gta', holidayVisualizerModeEnabled: false, visualizerGlowEnabled: true, visualizerPeakHoldEnabled: true,
    spectrogramGridEnabled: true, spectrogramSmoothingEnabled: true, spectrogramGlowEnabled: true,
    visualizerSensitivity: 100, visualizerBands: 48,
    spectrogramPalette: 'gta', spectrogramDuration: 4, visualizerAnimationEnabled: true,
    showFrequencyVisualizer: true, showSpectrogram: true,
    showVisualizerEffectButtons: true, showSpectrogramEffectButtons: true,
    visualizerMeterVisibility: { ...DEFAULT_VISUALIZER_METER_VISIBILITY },
    showBassBoostPanel: true, showVoiceBoostPanel: true
  };
  const viz = config.schemaVersion === 1 ? { ...vizDefaults } : { ...vizDefaults, ...value };
  const legacyHolidayPaletteSelected = viz.visualizerPalette === 'holiday2027' || viz.spectrogramPalette === 'holiday2027';
  if (legacyHolidayPaletteSelected) {
    if (viz.visualizerPalette === 'holiday2027') viz.visualizerPalette = 'gta';
    if (viz.spectrogramPalette === 'holiday2027') viz.spectrogramPalette = 'gta';
    if (typeof value.holidayVisualizerModeEnabled !== 'boolean') viz.holidayVisualizerModeEnabled = false;
  }
  if (config.schemaVersion < 11) {
    Object.assign(viz, {
      visualizerPalette: 'gta', visualizerGlowEnabled: true, visualizerPeakHoldEnabled: true,
      spectrogramGridEnabled: true, spectrogramSmoothingEnabled: true, spectrogramGlowEnabled: true
    });
  }
  const limiterEnabled = config.schemaVersion >= 4 ? value.peakLimiterEnabled : true;
  const importedShowClippingWarning = config.schemaVersion >= 8 ? value.showClippingWarning : true;
  const importedShowCaptureStatusIndicator = config.schemaVersion >= 12 ? value.showCaptureStatusIndicator : true;
  const importedShowAllMessages = config.schemaVersion >= 17 ? value.showAllMessages : true;
  const importedShowQuickSettings = config.schemaVersion >= 13 ? value.showQuickSettings : true;
  const importedAutoGenreEnabled = config.schemaVersion >= 14 ? value.autoGenreEnabled : true;
  const importedBassBoostManualOverride = config.schemaVersion >= 16 ? value.bassBoostMode === 'manual' : false;
  const importedVoiceBoostManualOverride = config.schemaVersion >= 16 ? value.voiceBoostMode === 'manual' : false;
  const importedShowBoostModeValueLabels = true; // Legacy combined display key is retained for older backups.
  const importedShowBassBoostModeStatus = config.schemaVersion >= 23 ? value.showBassBoostModeStatus : true;
  const importedShowVoiceBoostModeStatus = config.schemaVersion >= 23 ? value.showVoiceBoostModeStatus : true;
  const importedHideInactiveEffects = config.schemaVersion >= 25 ? value.hideInactiveEffects : false;
  const importedShowLimiterOffWarning = config.schemaVersion >= 25 ? value.showLimiterOffWarning : false;
  const importedShowScrollbar = config.schemaVersion >= 26 ? value.showScrollbar : true;
  const importedGtaPaletteGalleryExpanded = config.schemaVersion >= 27 ? value.gtaPaletteGalleryExpanded : false;
  const importedQuickSettingsExpanded = config.schemaVersion >= 28 ? value.quickSettingsExpanded : false;
  const importedShowMediaControls = config.schemaVersion >= 29 ? value.showMediaControls : true;
  const importedMediaControlsExpanded = config.schemaVersion >= 29 ? value.mediaControlsExpanded : true;
  const importedGraphicEqEnabled = config.schemaVersion >= 29 ? value.graphicEqEnabled : true;
  const importedGraphicEqBands = config.schemaVersion >= 29 ? value.graphicEqBands : [0, 0, 0, 0, 0];
  const importedGraphicEqAuto = config.schemaVersion >= 30 ? value.graphicEqAuto : true;
  const importedMainDashboardExpanded = config.schemaVersion >= 31 ? value.mainDashboardExpanded : true;
  const importedNightModeEnabled = config.schemaVersion >= 5 ? value.nightModeEnabled : false;
  const importedCompressorEnabled = config.schemaVersion >= 33 ? value.compressorEnabled : true;
  const importedCompressorStrength = config.schemaVersion >= 33 ? value.compressorStrength : 35;
  const legacyDeviceCalibrationMode = ['headphones', 'speakers', 'neutral', 'custom'].includes(value.deviceTuningMode) ? 'manual' : 'auto';
  const importedAdvancedControlModes = config.schemaVersion >= 51
    ? VCPManualAutoControls.normalize(value.advancedControlModes)
    : VCPManualAutoControls.normalize({ ...VCPManualAutoControls.DEFAULTS, deviceCalibrationMode: legacyDeviceCalibrationMode,
        deviceCalibrationManualProfile: legacyDeviceCalibrationMode === 'manual' ? value.deviceTuningMode : 'neutral' });
  const importedCustomAudioProfiles = config.schemaVersion >= 52 && typeof normalizeStoredFeatureProfiles === 'function'
    ? normalizeStoredFeatureProfiles(value.customAudioProfiles)
    : (typeof normalizeStoredFeatureProfiles === 'function' ? normalizeStoredFeatureProfiles(customAudioProfiles) : []);
  const importedProcessedOutputBoostDb = config.schemaVersion >= 53 ? value.processedOutputBoostDb : DEFAULT_PROCESSED_OUTPUT_BOOST_DB;
  const importedProcessedOutputBoostMode = config.schemaVersion >= 54 ? value.processedOutputBoostMode : DEFAULT_PROCESSED_OUTPUT_BOOST_MODE;
  const importedParametricEqEnabled = config.schemaVersion >= 34 ? value.parametricEqEnabled : true;
  const importedParametricEqAuto = config.schemaVersion >= 35 ? value.parametricEqAuto : true;
  const importedParametricEqMode = config.schemaVersion >= 34 ? value.parametricEqMode : '20';
  const importedParametricEqBands = config.schemaVersion >= 34 ? value.parametricEqBands : VCPParametricEq.createDefaultBands();
  const importedDeviceTuningMode = config.schemaVersion >= 36 ? value.deviceTuningMode : 'auto';
  const importedDeviceTuningProfile = config.schemaVersion >= 36 ? value.deviceTuningProfile : 'neutral';
  const importedDeviceTuningStrength = config.schemaVersion >= 36 ? value.deviceTuningStrength : 50;
  const importedDeviceCalibrationProfile = config.schemaVersion >= 41 ? VCPDeviceCalibration.normalizeProfile(value.deviceCalibrationProfile) : null;
  const importedParametricEqPreampDb = config.schemaVersion >= 42 ? value.parametricEqPreampDb : 0;
  const importedProtectionMode = config.schemaVersion >= 42 ? value.protectionMode : 'balanced';
  const importedAudioOutputDevice = config.schemaVersion >= 43 ? VCPAudioDeviceProfiles.normalizeSelectedOutput(value.audioOutputDevice) : { deviceId: 'default', label: '' };
  const importedAudioDeviceProfiles = config.schemaVersion >= 43 ? VCPAudioDeviceProfiles.normalizeProfileStore(value.audioDeviceProfiles, 16) : {};
  const importedSmartScenesEnabled = config.schemaVersion >= 44 ? value.smartScenesEnabled : true;
  const importedMeterDisplayOffsetDb = config.schemaVersion >= 46 ? value.meterDisplayOffsetDb : 0;
  const importedBassToneMode = config.schemaVersion >= 48 && VCPProAudioVoicing.isBassMode(value.bassToneMode) ? value.bassToneMode : 'balanced';
  const importedVoiceToneMode = config.schemaVersion >= 48 && VCPProAudioVoicing.isVoiceMode(value.voiceToneMode) ? value.voiceToneMode : 'natural';
  const importedVoiceDeEsserAmount = config.schemaVersion >= 49 ? value.voiceDeEsserAmount : 42;
  const importedVoiceCompressionAmount = config.schemaVersion >= 49 ? value.voiceCompressionAmount : 35;
  const importedVoiceDetectorSensitivity = config.schemaVersion >= 49 ? value.voiceDetectorSensitivity : 100;
  const importedVoiceDeEsserEnabled = config.schemaVersion >= 50 ? value.voiceDeEsserEnabled : true;
  const importedVoiceCompressionEnabled = config.schemaVersion >= 50 ? value.voiceCompressionEnabled : true;
  const importedVoiceDetectorEnabled = config.schemaVersion >= 50 ? value.voiceDetectorEnabled : true;
  const importedVoiceDynamicsMode = config.schemaVersion >= 50 && value.voiceDynamicsMode === 'manual' ? 'manual' : 'auto';
  const importedDeviceCalibrationTargetCurve = config.schemaVersion >= 49 && ['flat', 'warm', 'bright'].includes(value.deviceCalibrationTargetCurve) ? value.deviceCalibrationTargetCurve : 'flat';
  const importedStereoWidth = config.schemaVersion >= 45 ? value.stereoWidth : 100;
  const importedCrossfeedEnabled = config.schemaVersion >= 45 ? value.crossfeedEnabled : false;
  const importedCrossfeedAmount = config.schemaVersion >= 45 ? value.crossfeedAmount : 30;
  const importedBassEnhancerEnabled = config.schemaVersion >= 45 ? value.bassEnhancerEnabled : false;
  const importedBassEnhancerAmount = config.schemaVersion >= 45 ? value.bassEnhancerAmount : 25;
  const importedSpatialEnabled = config.schemaVersion >= 45 ? value.spatialEnabled : false;
  const importedSpatialAmount = config.schemaVersion >= 45 ? value.spatialAmount : 20;
  const importedUiMode = config.schemaVersion >= 37 ? value.uiMode : 'simple';
  const importedScreenshotToolsEnabled = VCPScreenshotToolsPreference.fromBackup(config.schemaVersion, value);
  const importedShowUiModeSelector = config.schemaVersion >= 39 ? value.showUiModeSelector : true;
  const importedUiModeSelectorExpanded = config.schemaVersion >= 40 ? value.uiModeSelectorExpanded : true;
  const importedEnergySavingEnabled = config.schemaVersion >= 6 ? value.energySavingEnabled : false;
  const importedEnergySavingMode = config.schemaVersion >= 6 ? value.energySavingMode : 'balanced';
  const importedGtaPaletteRaw = config.schemaVersion >= 19 ? value.gtaPalette : 'classic';
  const importedGtaPalette = config.schemaVersion >= 21 ? importedGtaPaletteRaw : migrateLegacyGtaPaletteId(importedGtaPaletteRaw);
  const importedThemeDayStartTime = config.schemaVersion >= 55 ? value.themeDayStartTime : '07:00';
  const importedThemeNightStartTime = config.schemaVersion >= 55 ? value.themeNightStartTime : '19:00';

  // Keep validation in named groups: each mirrors a settings panel/domain while preserving the same schema rules.
  // Блоки ниже соответствуют разделам настроек; условия совместимости старых схем остаются без изменений.
  // Наведені нижче блоки відповідають розділам налаштувань; умови сумісності старих схем не змінюються.
  const validCoreAudioSettings =
    ['ru', 'en', 'uk'].includes(value.language) &&
    ['dark', 'light', 'system', 'schedule'].includes(value.themeMode) &&
    isValidThemeTime(importedThemeDayStartTime) && isValidThemeTime(importedThemeNightStartTime) && importedThemeDayStartTime !== importedThemeNightStartTime &&
    GTA6_PALETTE_IDS.includes(importedGtaPalette) &&
    typeof value.rgbGlow === 'boolean' &&
    typeof value.volume === 'number' && Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 6 &&
    typeof value.muted === 'boolean' &&
    typeof value.bassBoostEnabled === 'boolean' &&
    Number.isInteger(value.bassBoostDb) && value.bassBoostDb >= 0 && value.bassBoostDb <= 12 &&
    typeof value.voiceBoostEnabled === 'boolean' &&
    Number.isInteger(value.voiceBoostDb) && value.voiceBoostDb >= 0 && value.voiceBoostDb <= 8 &&
    Number.isInteger(importedVoiceDeEsserAmount) && importedVoiceDeEsserAmount >= 0 && importedVoiceDeEsserAmount <= 100 &&
    Number.isInteger(importedVoiceCompressionAmount) && importedVoiceCompressionAmount >= 0 && importedVoiceCompressionAmount <= 100 &&
    Number.isInteger(importedVoiceDetectorSensitivity) && importedVoiceDetectorSensitivity >= 0 && importedVoiceDetectorSensitivity <= 100 &&
    typeof importedVoiceDeEsserEnabled === 'boolean' && typeof importedVoiceCompressionEnabled === 'boolean' && typeof importedVoiceDetectorEnabled === 'boolean' && ['auto', 'manual'].includes(importedVoiceDynamicsMode) &&
    ['flat', 'warm', 'bright'].includes(importedDeviceCalibrationTargetCurve) &&
    ['default', 'podcasts', 'audiobooks', 'music', 'video', 'series', 'movies', 'games', 'sports', 'broadcasts', 'streams', 'custom'].includes(value.activeAudioPreset) &&
    Number.isInteger(value.lastBoostValue) && value.lastBoostValue >= 100 && value.lastBoostValue <= 600;
  const validProcessedOutputBoostSetting = Number.isFinite(importedProcessedOutputBoostDb) && importedProcessedOutputBoostDb >= 0 && importedProcessedOutputBoostDb <= MAX_PROCESSED_OUTPUT_BOOST_DB && Math.round(importedProcessedOutputBoostDb * 2) === importedProcessedOutputBoostDb * 2 && ['auto', 'manual'].includes(importedProcessedOutputBoostMode);

  const validVisualizerSettings =
    VISUALIZER_STYLES.includes(viz.visualizerStyle) &&
    typeof viz.holidayVisualizerModeEnabled === 'boolean' &&
    SPECTROGRAM_PALETTES.includes(viz.visualizerPalette) &&
    typeof viz.visualizerGlowEnabled === 'boolean' &&
    typeof viz.visualizerPeakHoldEnabled === 'boolean' &&
    typeof viz.spectrogramGridEnabled === 'boolean' &&
    typeof viz.spectrogramSmoothingEnabled === 'boolean' &&
    typeof viz.spectrogramGlowEnabled === 'boolean' &&
    Number.isInteger(viz.visualizerSensitivity) && viz.visualizerSensitivity >= 50 && viz.visualizerSensitivity <= 200 && viz.visualizerSensitivity % 25 === 0 &&
    VISUALIZER_BAND_OPTIONS.includes(viz.visualizerBands) &&
    SPECTROGRAM_PALETTES.includes(viz.spectrogramPalette) &&
    SPECTROGRAM_DURATIONS.includes(viz.spectrogramDuration) &&
    typeof viz.visualizerAnimationEnabled === 'boolean' &&
    typeof viz.showFrequencyVisualizer === 'boolean' &&
    typeof viz.showSpectrogram === 'boolean' &&
    typeof viz.showVisualizerEffectButtons === 'boolean' &&
    typeof viz.showSpectrogramEffectButtons === 'boolean' &&
    isValidVisualizerMeterVisibility(viz.visualizerMeterVisibility) &&
    typeof viz.showBassBoostPanel === 'boolean' &&
    typeof viz.showVoiceBoostPanel === 'boolean';

  const validProtectionAndDisplaySettings =
    typeof limiterEnabled === 'boolean' &&
    typeof importedShowClippingWarning === 'boolean' &&
    typeof importedShowCaptureStatusIndicator === 'boolean' &&
    typeof importedScreenshotToolsEnabled === 'boolean' &&
    typeof importedShowUiModeSelector === 'boolean' &&
    typeof importedUiModeSelectorExpanded === 'boolean' &&
    typeof importedShowAllMessages === 'boolean' &&
    typeof importedShowQuickSettings === 'boolean' &&
    typeof importedAutoGenreEnabled === 'boolean' &&
    typeof importedShowBoostModeValueLabels === 'boolean' &&
    typeof importedShowBassBoostModeStatus === 'boolean' &&
    typeof importedShowVoiceBoostModeStatus === 'boolean' &&
    typeof importedHideInactiveEffects === 'boolean' &&
    typeof importedShowLimiterOffWarning === 'boolean' &&
    typeof importedShowScrollbar === 'boolean' &&
    typeof importedGtaPaletteGalleryExpanded === 'boolean' &&
    typeof importedQuickSettingsExpanded === 'boolean' &&
    ['simple', 'advanced', 'pro'].includes(importedUiMode) &&
    typeof importedShowMediaControls === 'boolean' &&
    typeof importedMediaControlsExpanded === 'boolean' &&
    typeof importedMainDashboardExpanded === 'boolean' &&
    typeof importedGraphicEqEnabled === 'boolean' &&
    typeof importedGraphicEqAuto === 'boolean' &&
    Array.isArray(importedGraphicEqBands) && importedGraphicEqBands.length === 5 && importedGraphicEqBands.every((value) => Number.isInteger(value) && value >= -12 && value <= 12) &&
    (config.schemaVersion < 16 || (['auto', 'manual'].includes(value.bassBoostMode) && ['auto', 'manual'].includes(value.voiceBoostMode))) &&
    typeof importedNightModeEnabled === 'boolean' &&
    typeof importedCompressorEnabled === 'boolean' && Number.isInteger(importedCompressorStrength) && importedCompressorStrength >= 0 && importedCompressorStrength <= 100 &&
    (config.schemaVersion < 51 || VCPManualAutoControls.isValid(value.advancedControlModes)) &&
    (config.schemaVersion < 58 || (VCPRuntimeResilience.isValidFavoriteSettingIds(value.favoriteSettingIds) && typeof importedSettingsFavoritesOnly === 'boolean')) &&
    typeof importedParametricEqEnabled === 'boolean' && typeof importedParametricEqAuto === 'boolean' && VCPParametricEq.isValidMode(importedParametricEqMode) && VCPParametricEq.isValidBands(importedParametricEqBands) &&
    ['auto', 'headphones', 'speakers', 'neutral', 'custom'].includes(importedDeviceTuningMode) &&
    ['neutral', 'headphones', 'speakers', 'custom'].includes(importedDeviceTuningProfile) &&
    (importedDeviceCalibrationProfile === null || VCPDeviceCalibration.isValidProfile(importedDeviceCalibrationProfile)) &&
    Number.isFinite(importedParametricEqPreampDb) && importedParametricEqPreampDb >= -12 && importedParametricEqPreampDb <= 6 && Math.round(importedParametricEqPreampDb * 2) === importedParametricEqPreampDb * 2 &&
    ['transparent', 'balanced', 'strong'].includes(importedProtectionMode) &&
    Number.isInteger(importedStereoWidth) && importedStereoWidth >= 0 && importedStereoWidth <= 150 &&
    typeof importedCrossfeedEnabled === 'boolean' && Number.isInteger(importedCrossfeedAmount) && importedCrossfeedAmount >= 0 && importedCrossfeedAmount <= 100 &&
    typeof importedBassEnhancerEnabled === 'boolean' && Number.isInteger(importedBassEnhancerAmount) && importedBassEnhancerAmount >= 0 && importedBassEnhancerAmount <= 100 &&
    typeof importedSpatialEnabled === 'boolean' && Number.isInteger(importedSpatialAmount) && importedSpatialAmount >= 0 && importedSpatialAmount <= 100 &&
    Number.isFinite(importedMeterDisplayOffsetDb) && importedMeterDisplayOffsetDb >= -6 && importedMeterDisplayOffsetDb <= 6 && Math.round(importedMeterDisplayOffsetDb * 2) === importedMeterDisplayOffsetDb * 2 &&
    (config.schemaVersion < 43 || (value.audioOutputDevice && typeof value.audioOutputDevice === 'object' && !Array.isArray(value.audioOutputDevice) &&
      typeof value.audioOutputDevice.deviceId === 'string' && value.audioOutputDevice.deviceId.length > 0 && value.audioOutputDevice.deviceId.length <= 512 &&
      (value.audioOutputDevice.label === undefined || (typeof value.audioOutputDevice.label === 'string' && value.audioOutputDevice.label.length <= 120)) &&
      VCPAudioDeviceProfiles.isValidProfileStore(value.audioDeviceProfiles))) &&
    Number.isInteger(importedDeviceTuningStrength) && importedDeviceTuningStrength >= 0 && importedDeviceTuningStrength <= 100;

  const validProfilesAndPerformanceSettings =
    isValidServiceAudioProfile(importedYoutubeProfile) &&
    isValidServiceAudioProfile(importedSpotifyProfile) &&
    typeof importedEnergySavingEnabled === 'boolean' &&
    typeof importedSmartScenesEnabled === 'boolean' &&
    ENERGY_SAVING_MODES.includes(importedEnergySavingMode);

  const valid = validCoreAudioSettings && validProcessedOutputBoostSetting && validVisualizerSettings &&
    validProtectionAndDisplaySettings && validProfilesAndPerformanceSettings;
  if (!valid) throw invalid();

  // Popup sliders use whole-percent steps, so normalize exported/imported volume to that same precision.
  const normalized = {
    uiMode: importedUiMode,
    language: value.language,
    themeMode: value.themeMode,
    themeDayStartTime: importedThemeDayStartTime,
    themeNightStartTime: importedThemeNightStartTime,
    gtaPalette: importedGtaPalette,
    rgbGlow: value.rgbGlow,
    volume: Math.round(value.volume * 100) / 100,
    muted: value.muted,
    bassBoostEnabled: value.bassBoostEnabled,
    bassBoostDb: value.bassBoostDb,
    bassToneMode: importedBassToneMode,
    voiceBoostEnabled: value.voiceBoostEnabled,
    voiceBoostDb: value.voiceBoostDb,
    voiceToneMode: importedVoiceToneMode,
    voiceDeEsserEnabled: importedVoiceDeEsserEnabled,
    voiceCompressionEnabled: importedVoiceCompressionEnabled,
    voiceDetectorEnabled: importedVoiceDetectorEnabled,
    voiceDynamicsMode: importedVoiceDynamicsMode,
    voiceDeEsserAmount: importedVoiceDeEsserAmount,
    voiceCompressionAmount: importedVoiceCompressionAmount,
    voiceDetectorSensitivity: importedVoiceDetectorSensitivity,
    deviceCalibrationTargetCurve: importedDeviceCalibrationTargetCurve,
    activeAudioPreset: value.activeAudioPreset,
    lastBoostValue: value.lastBoostValue,
    visualizerStyle: viz.visualizerStyle,
    visualizerPalette: viz.visualizerPalette,
    holidayVisualizerModeEnabled: viz.holidayVisualizerModeEnabled,
    visualizerGlowEnabled: viz.visualizerGlowEnabled,
    visualizerPeakHoldEnabled: viz.visualizerPeakHoldEnabled,
    spectrogramGridEnabled: viz.spectrogramGridEnabled,
    spectrogramSmoothingEnabled: viz.spectrogramSmoothingEnabled,
    spectrogramGlowEnabled: viz.spectrogramGlowEnabled,
    visualizerSensitivity: viz.visualizerSensitivity,
    visualizerBands: viz.visualizerBands,
    spectrogramPalette: viz.spectrogramPalette,
    spectrogramDuration: viz.spectrogramDuration,
    visualizerAnimationEnabled: viz.visualizerAnimationEnabled,
    showFrequencyVisualizer: viz.showFrequencyVisualizer,
    showSpectrogram: viz.showSpectrogram,
    showVisualizerEffectButtons: viz.showVisualizerEffectButtons,
    showSpectrogramEffectButtons: viz.showSpectrogramEffectButtons,
    visualizerMeterVisibility: normalizeVisualizerMeterVisibility(viz.visualizerMeterVisibility),
    showBassBoostPanel: viz.showBassBoostPanel,
    showVoiceBoostPanel: viz.showVoiceBoostPanel,
    hideInactiveEffects: importedHideInactiveEffects,
    showScrollbar: importedShowScrollbar,
    gtaPaletteGalleryExpanded: importedGtaPaletteGalleryExpanded,
    quickSettingsExpanded: importedQuickSettingsExpanded,
    mainDashboardExpanded: importedMainDashboardExpanded,
    showMediaControls: importedShowMediaControls,
    mediaControlsExpanded: importedMediaControlsExpanded,
    graphicEqEnabled: importedGraphicEqEnabled,
    graphicEqAuto: importedGraphicEqAuto,
    graphicEqBands: [...importedGraphicEqBands],
    parametricEqEnabled: importedParametricEqEnabled,
    parametricEqAuto: importedParametricEqAuto,
    parametricEqMode: importedParametricEqMode,
    parametricEqBands: VCPParametricEq.normalizeBands(importedParametricEqBands),
    parametricEqPreampDb: importedParametricEqPreampDb,
    protectionMode: importedProtectionMode,
    stereoWidth: importedStereoWidth,
    crossfeedEnabled: importedCrossfeedEnabled,
    crossfeedAmount: importedCrossfeedAmount,
    bassEnhancerEnabled: importedBassEnhancerEnabled,
    bassEnhancerAmount: importedBassEnhancerAmount,
    spatialEnabled: importedSpatialEnabled,
    spatialAmount: importedSpatialAmount,
    meterDisplayOffsetDb: importedMeterDisplayOffsetDb,
    deviceTuningMode: importedDeviceTuningMode,
    deviceTuningProfile: importedDeviceTuningProfile,
    deviceTuningStrength: importedDeviceTuningStrength,
    deviceCalibrationProfile: importedDeviceCalibrationProfile,
    audioOutputDevice: importedAudioOutputDevice,
    audioDeviceProfiles: importedAudioDeviceProfiles,
    peakLimiterEnabled: limiterEnabled,
    showClippingWarning: importedShowClippingWarning,
    showLimiterOffWarning: importedShowLimiterOffWarning,
    showAllMessages: importedShowAllMessages,
    showCaptureStatusIndicator: importedShowCaptureStatusIndicator,
    screenshotToolsEnabled: importedScreenshotToolsEnabled,
    showUiModeSelector: importedShowUiModeSelector,
    uiModeSelectorExpanded: importedUiModeSelectorExpanded,
    showQuickSettings: importedShowQuickSettings,
    autoGenreEnabled: importedAutoGenreEnabled,
    smartScenesEnabled: importedSmartScenesEnabled,
    autoGenreBassManualOverride: importedBassBoostManualOverride,
    autoGenreVoiceManualOverride: importedVoiceBoostManualOverride,
    showBoostModeValueLabels: importedShowBoostModeValueLabels,
    showBassBoostModeStatus: importedShowBassBoostModeStatus,
    showVoiceBoostModeStatus: importedShowVoiceBoostModeStatus,
    nightModeEnabled: importedNightModeEnabled,
    compressorEnabled: importedCompressorEnabled,
    compressorStrength: importedCompressorStrength,
    advancedControlModes: importedAdvancedControlModes,
    energySavingEnabled: importedEnergySavingEnabled,
    energySavingMode: importedEnergySavingMode,
    youtubeAudioProfile: normalizeServiceAudioProfile(importedYoutubeProfile),
    spotifyAudioProfile: normalizeServiceAudioProfile(importedSpotifyProfile),
    ...Object.fromEntries(Object.entries(importedAdditionalServiceProfiles).map(([storageKey, profile]) => [storageKey, normalizeServiceAudioProfile(profile)])),
    customAudioProfiles: importedCustomAudioProfiles,
    favoriteSettingIds: importedFavoriteSettingIds,
    settingsFavoritesOnly: importedSettingsFavoritesOnly,
    processedOutputBoostDb: importedProcessedOutputBoostDb,
    processedOutputBoostMode: importedProcessedOutputBoostMode
  };

  // Upgrade old, unmodified named presets to the balanced 4.7.35 tuning on import.
  // Manually modified settings will not match the legacy fingerprint and remain untouched.
  if (config.schemaVersion < 11 && normalized.activeAudioPreset !== 'custom') {
    const legacyPreset = LEGACY_AUDIO_PRESETS[normalized.activeAudioPreset];
    const tunedPreset = AUDIO_PRESETS[normalized.activeAudioPreset];
    const matchesLegacyPreset = legacyPreset && tunedPreset &&
      normalized.bassBoostEnabled === legacyPreset.bassBoostEnabled &&
      normalized.bassBoostDb === legacyPreset.bassBoostDb &&
      normalized.voiceBoostEnabled === legacyPreset.voiceBoostEnabled &&
      normalized.voiceBoostDb === legacyPreset.voiceBoostDb;
    if (matchesLegacyPreset) {
      normalized.bassBoostEnabled = tunedPreset.bassBoostEnabled;
      normalized.bassBoostDb = tunedPreset.bassBoostDb;
      normalized.voiceBoostEnabled = tunedPreset.voiceBoostEnabled;
      normalized.voiceBoostDb = tunedPreset.voiceBoostDb;
    }
  }

  // Never display a named preset as active when its EQ values no longer match it.
  if (normalized.activeAudioPreset !== 'custom') {
    const preset = AUDIO_PRESETS[normalized.activeAudioPreset];
    const matchesPreset = preset &&
      preset.bassBoostEnabled === normalized.bassBoostEnabled &&
      preset.bassBoostDb === normalized.bassBoostDb &&
      preset.voiceBoostEnabled === normalized.voiceBoostEnabled &&
      preset.voiceBoostDb === normalized.voiceBoostDb;
    if (!matchesPreset) normalized.activeAudioPreset = 'custom';
  }
  return normalized;
}

// EN: Export snapshots global defaults and per-site profiles without confusing one for the other.
// RU: Снимок для экспорта сохраняет общие параметры и профили сайтов раздельно.
// UK: Знімок для експорту зберігає загальні параметри та профілі сайтів окремо.
function currentSettingsSnapshot() {
  const volumePercent = Math.min(600, Math.max(0, Number.parseInt(slider.value, 10) || 0));
  return {
    uiMode,
    language,
    themeMode,
    themeDayStartTime,
    themeNightStartTime,
    gtaPalette,
    rgbGlow: rgbGlowEnabled,
    volume: Number.isFinite(globalAudioSettings.volume) ? globalAudioSettings.volume : volumePercent / 100,
    muted: globalAudioSettings.muted === true,
    bassBoostEnabled: globalAudioSettings.bassBoostEnabled === true,
    bassBoostDb: globalAudioSettings.bassBoostDb,
    bassToneMode,
    voiceBoostEnabled: globalAudioSettings.voiceBoostEnabled === true,
    voiceBoostDb: globalAudioSettings.voiceBoostDb,
    voiceToneMode,
    voiceDeEsserEnabled,
    voiceCompressionEnabled,
    voiceDetectorEnabled,
    voiceDynamicsMode,
    voiceDeEsserAmount,
    voiceCompressionAmount,
    voiceDetectorSensitivity,
    deviceCalibrationTargetCurve,
    activeAudioPreset: globalAudioSettings.activeAudioPreset || 'default',
    lastBoostValue: Number.isInteger(globalAudioSettings.lastBoostValue) ? globalAudioSettings.lastBoostValue : (volumePercent > 100 ? volumePercent : Math.min(600, Math.max(100, lastBoostValue))),
    ...serviceAudioProfileStorageEntries(),
    customAudioProfiles: normalizeStoredFeatureProfiles(customAudioProfiles),
    favoriteSettingIds: typeof VCPRuntimeResilience !== 'undefined' ? VCPRuntimeResilience.normalizeFavoriteSettingIds(favoriteSettingIds) : [],
    settingsFavoritesOnly: settingsFavoritesOnly === true,
    processedOutputBoostDb,
    processedOutputBoostMode,
    visualizerStyle,
    visualizerPalette: visualizerPaletteMode,
    holidayVisualizerModeEnabled,
    visualizerGlowEnabled,
    visualizerPeakHoldEnabled,
    visualizerMeterVisibility: { ...visualizerMeterVisibility },
    spectrogramGridEnabled,
    spectrogramSmoothingEnabled,
    spectrogramGlowEnabled,
    visualizerSensitivity,
    visualizerBands,
    spectrogramPalette: spectrogramPaletteMode,
    spectrogramDuration,
    visualizerAnimationEnabled,
    showFrequencyVisualizer,
    showSpectrogram,
    showVisualizerEffectButtons,
    showSpectrogramEffectButtons,
    showBassBoostPanel,
    showVoiceBoostPanel,
    hideInactiveEffects,
    peakLimiterEnabled,
    compressorEnabled,
    compressorStrength,
    advancedControlModes: VCPManualAutoControls.normalize(advancedControlModes),
    showClippingWarning,
    showLimiterOffWarning,
    showAllMessages,
    showCaptureStatusIndicator,
    screenshotToolsEnabled,
    showUiModeSelector,
    uiModeSelectorExpanded,
    showQuickSettings,
    autoGenreEnabled,
    smartScenesEnabled,
    bassBoostMode: autoGenreBassManualOverride ? 'manual' : 'auto',
    voiceBoostMode: autoGenreVoiceManualOverride ? 'manual' : 'auto',
    showBoostModeValueLabels,
    showScrollbar,
    gtaPaletteGalleryExpanded,
    quickSettingsExpanded,
    mainDashboardExpanded,
    showBassBoostModeStatus,
    showVoiceBoostModeStatus,
    nightModeEnabled,
    energySavingEnabled,
    energySavingMode,
    showMediaControls,
    mediaControlsExpanded,
    graphicEqEnabled,
    graphicEqAuto,
    graphicEqBands: [...graphicEqBands],
    parametricEqEnabled,
    parametricEqAuto,
    parametricEqMode,
    parametricEqBands: VCPParametricEq.normalizeBands(parametricEqBands),
    parametricEqPreampDb,
    protectionMode,
    stereoWidth,
    crossfeedEnabled,
    crossfeedAmount,
    bassEnhancerEnabled,
    bassEnhancerAmount,
    spatialEnabled,
    spatialAmount,
    meterDisplayOffsetDb,
    deviceTuningMode,
    deviceTuningProfile,
    deviceTuningStrength,
    deviceCalibrationProfile,
    audioOutputDevice: VCPAudioDeviceProfiles.normalizeSelectedOutput(audioOutputDevice),
    audioDeviceProfiles: VCPAudioDeviceProfiles.normalizeProfileStore(audioDeviceProfiles, 16)
  };
}

// EN: Exports a validated snapshot of global settings and per-site profiles to a backup file.
// RU: Экспортирует проверенный снимок общих настроек и профилей сайтов в резервный файл.
// UK: Експортує перевірений знімок загальних налаштувань і профілів сайтів у резервний файл.
// EN: Track profiles snapshot the effective audio chain for one stable media identity.
// RU: Профили треков сохраняют действующую аудиоцепочку для одного стабильного ID медиа.
// UK: Профілі треків зберігають активний аудіоланцюг для одного стабільного ID медіа.
function getCurrentTrackAudioSettingsSnapshot() {
  return VCPTrackProfiles.normalizeAudioSettings(currentSettingsSnapshot());
}

async function refreshTrackProfileStore() {
  const stored = await chrome.storage.local.get(['trackAudioProfiles']).catch(() => ({}));
  trackProfileStore = VCPTrackProfiles.normalizeStore(stored.trackAudioProfiles);
  updateTrackProfileCardUI();
  return trackProfileStore;
}

function updateTrackProfileCardUI() {
  const context = currentTrackProfileContext;
  const profile = context ? VCPTrackProfiles.get(trackProfileStore, context.trackId) : null;
  currentTrackProfileMatch = profile;
  if (trackProfileCountValue) trackProfileCountValue.textContent = String(trackProfileStore.length);
  if (trackProfileCurrentTrackTitle) {
    trackProfileCurrentTrackTitle.textContent = context?.title || t('trackProfileNoTrack');
    trackProfileCurrentTrackTitle.title = context?.title || '';
  }
  if (trackProfileStatusText) {
    trackProfileStatusText.textContent = t(context && profile ? 'trackProfileStatusSaved' : 'trackProfileStatusNotSaved');
    trackProfileStatusText.classList.toggle('is-saved', Boolean(profile));
  }
  if (saveTrackProfileBtn) {
    saveTrackProfileBtn.disabled = !context || !settingsPreferencesReady;
    const labelKey = profile ? 'trackProfileUpdateButton' : 'trackProfileSaveButton';
    saveTrackProfileBtn.textContent = t(labelKey);
    saveTrackProfileBtn.dataset.i18n = labelKey;
  }
  if (deleteTrackProfileBtn) deleteTrackProfileBtn.hidden = !profile;
  const shouldSuggest = Boolean(profile && dismissedTrackProfileTrackId !== context?.trackId);
  if (trackProfileSuggestion) trackProfileSuggestion.hidden = !shouldSuggest;
  if (applyTrackProfileBtn) { applyTrackProfileBtn.hidden = !shouldSuggest; applyTrackProfileBtn.disabled = !settingsPreferencesReady; }
  if (dismissTrackProfileSuggestionBtn) { dismissTrackProfileSuggestionBtn.hidden = !shouldSuggest; dismissTrackProfileSuggestionBtn.disabled = !settingsPreferencesReady; }
  if (trackProfileDashboardSuggestion) trackProfileDashboardSuggestion.hidden = !shouldSuggest;
  if (applyTrackProfileDashboardBtn) applyTrackProfileDashboardBtn.disabled = !settingsPreferencesReady;
  if (dismissTrackProfileDashboardBtn) dismissTrackProfileDashboardBtn.disabled = !settingsPreferencesReady;
}

async function setCurrentTrackProfileContext(metadata, { suggest = true } = {}) {
  const trackId = typeof metadata?.trackId === 'string' ? metadata.trackId.trim().slice(0, 280) : '';
  const rawTitle = typeof metadata?.title === 'string' ? metadata.title.trim().slice(0, 500) : '';
  const title = rawTitle || trackId;
  const platform = ['youtube', 'spotify', 'soundcloud', 'tiktok', 'twitch', 'kick'].includes(metadata?.platform)
    ? metadata.platform : '';
  if (!trackId || !title || !platform || !trackId.startsWith(`${platform}:`)) return false;
  const changed = currentTrackProfileContext?.trackId !== trackId;
  currentTrackProfileContext = { trackId, title, platform };
  if (changed) dismissedTrackProfileTrackId = '';
  await refreshTrackProfileStore();
  if (!suggest && trackProfileSuggestion) trackProfileSuggestion.hidden = true;
  updateTrackProfileCardUI();
  return true;
}

async function saveCurrentTrackProfile() {
  if (!currentTrackProfileContext || !settingsPreferencesReady) return;
  try {
    const settings = getCurrentTrackAudioSettingsSnapshot();
    if (!settings) throw new Error('The current audio settings could not be normalized.');
    const wasSaved = Boolean(VCPTrackProfiles.get(trackProfileStore, currentTrackProfileContext.trackId));
    const result = VCPTrackProfiles.upsert(trackProfileStore, {
      ...currentTrackProfileContext, settings, createdAt: Date.now()
    });
    if (!result.saved) throw new Error('The track profile failed validation.');
    await writeLocalSettings({ trackAudioProfiles: result.profiles });
    trackProfileStore = result.profiles;
    dismissedTrackProfileTrackId = currentTrackProfileContext.trackId;
    updateTrackProfileCardUI();
    if (result.evicted) showStatus(t('trackProfileLimitNotice'));
    else showStatus(t(wasSaved ? 'trackProfileUpdatedToast' : 'trackProfileSavedToast', { title: currentTrackProfileContext.title }));
  } catch (error) {
    console.error('Could not save track profile:', error);
    showStatus(t('trackProfileSaveError'), true);
  }
}

async function deleteCurrentTrackProfile() {
  if (!currentTrackProfileContext || !currentTrackProfileMatch) return;
  if (!window.confirm(t('trackProfileDeleteConfirm', { title: currentTrackProfileContext.title }))) return;
  try {
    trackProfileStore = VCPTrackProfiles.remove(trackProfileStore, currentTrackProfileContext.trackId);
    await writeLocalSettings({ trackAudioProfiles: trackProfileStore });
    dismissedTrackProfileTrackId = currentTrackProfileContext.trackId;
    updateTrackProfileCardUI();
    showStatus(t('trackProfileDeletedToast'));
  } catch (error) {
    console.error('Could not delete track profile:', error);
    showStatus(t('trackProfileSaveError'), true);
  }
}

async function applyCurrentTrackProfile() {
  if (!currentTrackProfileContext) return;
  const profile = VCPTrackProfiles.get(trackProfileStore, currentTrackProfileContext.trackId);
  if (!profile) { updateTrackProfileCardUI(); return; }
  const settings = VCPTrackProfiles.normalizeAudioSettings(profile.settings);
  if (!settings) { showStatus(t('trackProfileApplyError'), true); return; }

  try {
    isMuted = settings.muted;
    bassBoostEnabled = settings.bassBoostEnabled;
    bassBoostDb = settings.bassBoostDb;
    bassToneMode = settings.bassToneMode;
    voiceBoostEnabled = settings.voiceBoostEnabled;
    voiceBoostDb = settings.voiceBoostDb;
    voiceToneMode = settings.voiceToneMode;
    voiceDeEsserEnabled = settings.voiceDeEsserEnabled;
    voiceCompressionEnabled = settings.voiceCompressionEnabled;
    voiceDetectorEnabled = settings.voiceDetectorEnabled;
    voiceDynamicsMode = settings.voiceDynamicsMode;
    voiceDeEsserAmount = settings.voiceDeEsserAmount;
    voiceCompressionAmount = settings.voiceCompressionAmount;
    voiceDetectorSensitivity = settings.voiceDetectorSensitivity;
    deviceCalibrationTargetCurve = settings.deviceCalibrationTargetCurve;
    activeAudioPreset = settings.activeAudioPreset;
    lastBoostValue = settings.lastBoostValue;
    processedOutputBoostDb = settings.processedOutputBoostDb;
    processedOutputBoostMode = settings.processedOutputBoostMode;
    peakLimiterEnabled = settings.peakLimiterEnabled;
    nightModeEnabled = settings.nightModeEnabled;
    compressorEnabled = settings.compressorEnabled;
    compressorStrength = settings.compressorStrength;
    graphicEqEnabled = settings.graphicEqEnabled;
    graphicEqAuto = settings.graphicEqAuto;
    graphicEqBands = [...settings.graphicEqBands];
    parametricEqEnabled = settings.parametricEqEnabled;
    parametricEqAuto = settings.parametricEqAuto;
    parametricEqMode = settings.parametricEqMode;
    parametricEqBands = VCPParametricEq.normalizeBands(settings.parametricEqBands);
    parametricEqPreampDb = settings.parametricEqPreampDb;
    protectionMode = settings.protectionMode;
    stereoWidth = settings.stereoWidth;
    crossfeedEnabled = settings.crossfeedEnabled;
    crossfeedAmount = settings.crossfeedAmount;
    bassEnhancerEnabled = settings.bassEnhancerEnabled;
    bassEnhancerAmount = settings.bassEnhancerAmount;
    spatialEnabled = settings.spatialEnabled;
    spatialAmount = settings.spatialAmount;
    deviceTuningMode = settings.deviceTuningMode;
    deviceTuningProfile = settings.deviceTuningProfile;
    deviceTuningStrength = settings.deviceTuningStrength;
    deviceCalibrationProfile = settings.deviceCalibrationProfile;
    advancedControlModes = VCPManualAutoControls.normalize(settings.advancedControlModes);
    autoGenreBassManualOverride = settings.bassBoostMode === 'manual';
    autoGenreVoiceManualOverride = settings.voiceBoostMode === 'manual';

    const volumePercent = Math.max(0, Math.min(600, Math.round(settings.volume * 100)));
    slider.value = String(volumePercent);
    globalAudioSettings = {
      ...globalAudioSettings,
      volume: settings.volume, muted: isMuted,
      bassBoostEnabled, bassBoostDb, bassToneMode,
      voiceBoostEnabled, voiceBoostDb, voiceToneMode,
      voiceDeEsserEnabled, voiceCompressionEnabled, voiceDetectorEnabled, voiceDynamicsMode,
      voiceDeEsserAmount, voiceCompressionAmount, voiceDetectorSensitivity,
      peakLimiterEnabled, nightModeEnabled, compressorEnabled, compressorStrength,
      advancedControlModes, parametricEqEnabled, parametricEqAuto, parametricEqMode,
      parametricEqBands, parametricEqPreampDb, protectionMode,
      deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile,
      stereoWidth, crossfeedEnabled, crossfeedAmount, bassEnhancerEnabled, bassEnhancerAmount,
      spatialEnabled, spatialAmount, activeAudioPreset, lastBoostValue
    };

    updateMuteButton();
    updateUI(volumePercent);
    updateBassUI();
    updateVoiceUI();
    updateVoiceDynamicsUI();
    updateAudioPresetUI();
    updateBoostModeValueLabelsUI();
    updateGraphicEqUI();
    updateParametricEqUI();
    updateAdvancedControlModesUI();
    updateDeviceTuningUI();
    updateProfessionalDspUI();
    updateCompressorUI();
    updateNightModeUI();
    updateProtectionUI();
    updateAutoGenreStatusUI();
    updateProcessedOutputBoostUI();

    // A track profile is a one-track override. Do not overwrite the user's per-service defaults.
    const previousServiceProfileKey = activePlatformProfileKey;
    activePlatformProfileKey = null;
    let audioApplied = false;
    try { audioApplied = await sendVolume(volumePercent); }
    finally {
      activePlatformProfileKey = previousServiceProfileKey;
      syncServiceProfileUI();
    }
    const boostApplied = await applyProcessedOutputBoost(true);
    if (!audioApplied && !currentTabHasCapture()) showStatus(t('trackProfileAppliedPending'), true);
    else if (!audioApplied || !boostApplied) showStatus(t('trackProfileApplyError'), true);
    else showStatus(t('trackProfileAppliedToast', { title: currentTrackProfileContext.title }));
    dismissedTrackProfileTrackId = currentTrackProfileContext.trackId;
    updateTrackProfileCardUI();
  } catch (error) {
    console.error('Could not apply track profile:', error);
    showStatus(t('trackProfileApplyError'), true);
  }
}

async function handleTrackProfileTrackChanged(message) {
  if (!message || !Number.isInteger(message.tabId) || message.tabId !== currentTabId || !currentTabHasCapture()) return;
  await setCurrentTrackProfileContext({ trackId: message.trackId, title: message.title, platform: message.platform });
}


function stableSettingsJson(value) {
  return VCPRuntimeResilience.stableJsonStringify(value);
}

async function calculateSettingsBackupChecksum(config) {
  const payload = { ...config };
  delete payload.integrity;
  return VCPRuntimeResilience.sha256Hex(stableSettingsJson(payload));
}

async function verifySettingsBackupIntegrity(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return false;
  if (config.integrity === undefined) return true; // Older schema-compatible backups remain importable.
  if (!config.integrity || config.integrity.algorithm !== 'SHA-256' || !/^[a-f0-9]{64}$/i.test(config.integrity.digest || '')) return false;
  const expected = await calculateSettingsBackupChecksum(config);
  return expected.toLowerCase() === config.integrity.digest.toLowerCase();
}

async function restoreSettingsImportSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw new Error('Invalid settings import rollback snapshot.');
  const current = await chrome.storage.local.get(null);
  const keysToRemove = Object.keys(current).filter((key) => key !== '__vcpSettingsImportJournal' && !Object.prototype.hasOwnProperty.call(snapshot, key));
  if (keysToRemove.length) await chrome.storage.local.remove(keysToRemove);
  await chrome.storage.local.set(snapshot);
  await chrome.storage.local.remove('__vcpSettingsImportJournal');
}

async function exportSettingsToCfg() {
  let objectUrl = null;
  try {
    const config = {
      format: SETTINGS_CONFIG_FORMAT,
      schemaVersion: SETTINGS_CONFIG_SCHEMA_VERSION,
      extension: 'Volume Controller Pro',
      extensionVersion: chrome.runtime.getManifest().version,
      exportedAt: new Date().toISOString(),
      settings: currentSettingsSnapshot()
    };
    config.integrity = { algorithm: 'SHA-256', digest: await calculateSettingsBackupChecksum(config) };
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json;charset=utf-8' });
    objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `volume-controller-settings-${new Date().toISOString().slice(0, 10)}.cfg`;
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    link.remove();
    showStatus(t('exportSettingsSuccess'));
  } catch (error) {
    console.error('Settings export failed:', error);
    showStatus(t('exportSettingsFailed'), true);
  } finally {
    if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

// EN: Validates a backup before persisting and applying the imported settings.
// RU: Проверяет резервный файл перед сохранением и применением импортированных настроек.
// UK: Перевіряє резервний файл перед збереженням і застосуванням імпортованих налаштувань.
async function importSettingsFromCfg(file) {
  if (!file) return;
  let importRollbackSnapshot = null;
  let importJournalWritten = false;
  try {
    if (!file.name || !file.name.toLowerCase().endsWith('.cfg') || file.size > SETTINGS_CONFIG_MAX_BYTES) {
      const error = new Error('Invalid settings file type or size');
      error.code = 'invalid';
      throw error;
    }
    if (!window.confirm(t('importSettingsConfirm'))) return;

    const parsed = JSON.parse(await file.text());
    if (!(await verifySettingsBackupIntegrity(parsed))) { const error = new Error('Backup checksum mismatch'); error.code = 'invalid'; throw error; }
    const imported = validateSettingsConfig(parsed);
    // Load required language resources before mutating settings, so a missing language file cannot half-apply an import.
    await readLanguageFile('ru');
    await readLanguageFile(imported.language);

    // Keep a durable rollback journal before the first write. If the popup/browser is
    // interrupted while the import applies, bootstrap restores this snapshot next time.
    importRollbackSnapshot = await chrome.storage.local.get(null);
    delete importRollbackSnapshot.__vcpSettingsImportJournal;
    await chrome.storage.local.set({ __vcpSettingsImportJournal: {
      state: 'applying', createdAt: Date.now(), snapshot: importRollbackSnapshot
    } });
    importJournalWritten = true;

    await writeLocalSettings({
      uiMode: imported.uiMode,
      language: imported.language,
      themeMode: imported.themeMode,
      themeDayStartTime: imported.themeDayStartTime,
      themeNightStartTime: imported.themeNightStartTime,
      gtaPalette: imported.gtaPalette,
      gtaPaletteVersion: GTA6_PALETTE_VERSION,
      rgbGlow: imported.rgbGlow,
      volume: imported.volume,
      muted: imported.muted,
      bassBoostEnabled: imported.bassBoostEnabled,
      bassBoostDb: imported.bassBoostDb,
      bassToneMode: imported.bassToneMode,
      voiceBoostEnabled: imported.voiceBoostEnabled,
      voiceBoostDb: imported.voiceBoostDb,
      voiceToneMode: imported.voiceToneMode,
      voiceDeEsserAmount: imported.voiceDeEsserAmount,
      voiceCompressionAmount: imported.voiceCompressionAmount,
      voiceDetectorSensitivity: imported.voiceDetectorSensitivity,
      deviceCalibrationTargetCurve: imported.deviceCalibrationTargetCurve,
      activeAudioPreset: imported.activeAudioPreset,
      audioPresetTuningVersion: 3,
      lastBoostValue: imported.lastBoostValue,
      visualizerStyle: imported.visualizerStyle,
      visualizerPalette: imported.visualizerPalette,
      holidayVisualizerModeEnabled: imported.holidayVisualizerModeEnabled,
      visualizerGtaThemeVersion: VISUALIZER_GTA_THEME_VERSION,
      visualizerGlowEnabled: imported.visualizerGlowEnabled,
      visualizerPeakHoldEnabled: imported.visualizerPeakHoldEnabled,
      visualizerMeterVisibility: { ...imported.visualizerMeterVisibility },
      spectrogramGridEnabled: imported.spectrogramGridEnabled,
      spectrogramSmoothingEnabled: imported.spectrogramSmoothingEnabled,
      spectrogramGlowEnabled: imported.spectrogramGlowEnabled,
      visualizerSensitivity: imported.visualizerSensitivity,
      visualizerBands: imported.visualizerBands,
      spectrogramPalette: imported.spectrogramPalette,
      spectrogramDuration: imported.spectrogramDuration,
      visualizerAnimationEnabled: imported.visualizerAnimationEnabled,
      showFrequencyVisualizer: imported.showFrequencyVisualizer,
      showSpectrogram: imported.showSpectrogram,
      showVisualizerEffectButtons: imported.showVisualizerEffectButtons,
      showSpectrogramEffectButtons: imported.showSpectrogramEffectButtons,
      showBassBoostPanel: imported.showBassBoostPanel,
      showVoiceBoostPanel: imported.showVoiceBoostPanel,
      hideInactiveEffects: imported.hideInactiveEffects,
      showScrollbar: imported.showScrollbar,
      favoriteSettingIds: imported.favoriteSettingIds,
      settingsFavoritesOnly: imported.settingsFavoritesOnly,
      gtaPaletteGalleryExpanded: imported.gtaPaletteGalleryExpanded,
      quickSettingsExpanded: imported.quickSettingsExpanded,
      mainDashboardExpanded: imported.mainDashboardExpanded,
      showMediaControls: imported.showMediaControls,
      mediaControlsExpanded: imported.mediaControlsExpanded,
      graphicEqEnabled: imported.graphicEqEnabled,
      graphicEqAuto: imported.graphicEqAuto,
      graphicEqBands: imported.graphicEqBands,
      parametricEqEnabled: imported.parametricEqEnabled,
      parametricEqAuto: imported.parametricEqAuto,
      parametricEqMode: imported.parametricEqMode,
      parametricEqBands: imported.parametricEqBands,
      parametricEqPreampDb: imported.parametricEqPreampDb,
      protectionMode: imported.protectionMode,
      stereoWidth: imported.stereoWidth,
      crossfeedEnabled: imported.crossfeedEnabled,
      crossfeedAmount: imported.crossfeedAmount,
      bassEnhancerEnabled: imported.bassEnhancerEnabled,
      bassEnhancerAmount: imported.bassEnhancerAmount,
      spatialEnabled: imported.spatialEnabled,
      spatialAmount: imported.spatialAmount,
      meterDisplayOffsetDb: imported.meterDisplayOffsetDb,
      deviceTuningMode: imported.deviceTuningMode,
      deviceTuningProfile: imported.deviceTuningProfile,
      deviceTuningStrength: imported.deviceTuningStrength,
      deviceCalibrationProfile: imported.deviceCalibrationProfile,
      audioOutputDevice: imported.audioOutputDevice,
      audioDeviceProfiles: imported.audioDeviceProfiles,
      peakLimiterEnabled: imported.peakLimiterEnabled,
      compressorEnabled: imported.compressorEnabled,
      compressorStrength: imported.compressorStrength,
      advancedControlModes: imported.advancedControlModes,
      showClippingWarning: imported.showClippingWarning,
      showLimiterOffWarning: imported.showLimiterOffWarning,
      showAllMessages: imported.showAllMessages,
      showCaptureStatusIndicator: imported.showCaptureStatusIndicator,
      screenshotToolsEnabled: imported.screenshotToolsEnabled,
      showUiModeSelector: imported.showUiModeSelector,
      uiModeSelectorExpanded: imported.uiModeSelectorExpanded,
      showQuickSettings: imported.showQuickSettings,
      autoGenreEnabled: imported.autoGenreEnabled,
      autoGenreBassManualOverride: imported.autoGenreBassManualOverride,
      autoGenreVoiceManualOverride: imported.autoGenreVoiceManualOverride,
      showBoostModeValueLabels: imported.showBoostModeValueLabels,
      showBassBoostModeStatus: imported.showBassBoostModeStatus,
      showVoiceBoostModeStatus: imported.showVoiceBoostModeStatus,
      genreParameterModeVersion: GENRE_PARAMETER_MODE_VERSION,
      nightModeEnabled: imported.nightModeEnabled,
      energySavingEnabled: imported.energySavingEnabled,
      energySavingMode: imported.energySavingMode,
      youtubeAudioProfile: imported.youtubeAudioProfile,
      spotifyAudioProfile: imported.spotifyAudioProfile,
      ...Object.fromEntries(SERVICE_PROFILE_KEYS.filter((key) => !['youtube', 'spotify'].includes(key)).map((key) => [SERVICE_PROFILE_STORAGE_KEYS[key], imported[SERVICE_PROFILE_STORAGE_KEYS[key]]])),
      vcpCustomAudioProfiles: normalizeStoredFeatureProfiles(imported.customAudioProfiles),
      processedOutputBoostDb: imported.processedOutputBoostDb,
      processedOutputBoostMode: imported.processedOutputBoostMode,
      balancedSettingsProfileVersion: 2,
      boostCardsProfileVersion: 1
    });

    applyUiMode(imported.uiMode);
    language = imported.language;
    themeMode = imported.themeMode;
    themeDayStartTime = imported.themeDayStartTime;
    themeNightStartTime = imported.themeNightStartTime;
    gtaPalette = imported.gtaPalette;
    rgbGlowEnabled = imported.rgbGlow;
    isMuted = imported.muted;
    bassBoostEnabled = imported.bassBoostEnabled;
    bassBoostDb = imported.bassBoostDb;
    bassToneMode = imported.bassToneMode;
    voiceBoostEnabled = imported.voiceBoostEnabled;
    voiceBoostDb = imported.voiceBoostDb;
    voiceToneMode = imported.voiceToneMode;
    voiceDeEsserEnabled = imported.voiceDeEsserEnabled;
    voiceCompressionEnabled = imported.voiceCompressionEnabled;
    voiceDetectorEnabled = imported.voiceDetectorEnabled;
    voiceDynamicsMode = imported.voiceDynamicsMode;
    voiceDeEsserAmount = imported.voiceDeEsserAmount;
    voiceCompressionAmount = imported.voiceCompressionAmount;
    voiceDetectorSensitivity = imported.voiceDetectorSensitivity;
    deviceCalibrationTargetCurve = imported.deviceCalibrationTargetCurve;
    activeAudioPreset = imported.activeAudioPreset;
    lastBoostValue = imported.lastBoostValue;
    visualizerStyle = imported.visualizerStyle;
    visualizerPaletteMode = imported.visualizerPalette;
    holidayVisualizerModeEnabled = imported.holidayVisualizerModeEnabled;
    visualizerGlowEnabled = imported.visualizerGlowEnabled;
    visualizerPeakHoldEnabled = imported.visualizerPeakHoldEnabled;
    visualizerMeterVisibility = normalizeVisualizerMeterVisibility(imported.visualizerMeterVisibility);
    spectrogramGridEnabled = imported.spectrogramGridEnabled;
    spectrogramSmoothingEnabled = imported.spectrogramSmoothingEnabled;
    spectrogramGlowEnabled = imported.spectrogramGlowEnabled;
    visualizerSensitivity = imported.visualizerSensitivity;
    visualizerBands = imported.visualizerBands;
    spectrogramPaletteMode = imported.spectrogramPalette;
    spectrogramDuration = imported.spectrogramDuration;
    visualizerAnimationEnabled = imported.visualizerAnimationEnabled;
    showFrequencyVisualizer = imported.showFrequencyVisualizer;
    showSpectrogram = imported.showSpectrogram;
    showVisualizerEffectButtons = imported.showVisualizerEffectButtons;
    showSpectrogramEffectButtons = imported.showSpectrogramEffectButtons;
    showBassBoostPanel = imported.showBassBoostPanel;
    showVoiceBoostPanel = imported.showVoiceBoostPanel;
    hideInactiveEffects = imported.hideInactiveEffects;
    favoriteSettingIds = typeof VCPRuntimeResilience !== 'undefined' ? VCPRuntimeResilience.normalizeFavoriteSettingIds(imported.favoriteSettingIds) : [];
    settingsFavoritesOnly = imported.settingsFavoritesOnly === true;
    renderSettingsFavorites();
    showScrollbar = imported.showScrollbar;
    gtaPaletteGalleryExpanded = imported.gtaPaletteGalleryExpanded;
    quickSettingsExpanded = imported.quickSettingsExpanded;
    mainDashboardExpanded = imported.mainDashboardExpanded;
    updateMainDashboardExpandedUI();
    showMediaControls = imported.showMediaControls;
    mediaControlsExpanded = imported.mediaControlsExpanded;
    graphicEqEnabled = imported.graphicEqEnabled;
    graphicEqAuto = imported.graphicEqAuto;
    graphicEqBands = [...imported.graphicEqBands];
    parametricEqEnabled = imported.parametricEqEnabled;
    parametricEqAuto = imported.parametricEqAuto;
    parametricEqMode = imported.parametricEqMode;
    parametricEqBands = VCPParametricEq.normalizeBands(imported.parametricEqBands);
    parametricEqPreampDb = imported.parametricEqPreampDb;
    protectionMode = imported.protectionMode;
    stereoWidth = imported.stereoWidth;
    crossfeedEnabled = imported.crossfeedEnabled;
    crossfeedAmount = imported.crossfeedAmount;
    bassEnhancerEnabled = imported.bassEnhancerEnabled;
    bassEnhancerAmount = imported.bassEnhancerAmount;
    spatialEnabled = imported.spatialEnabled;
    spatialAmount = imported.spatialAmount;
    meterDisplayOffsetDb = imported.meterDisplayOffsetDb;
    if (meterDisplayOffsetSlider) meterDisplayOffsetSlider.value = String(meterDisplayOffsetDb);
    if (meterDisplayOffsetValue) meterDisplayOffsetValue.textContent = `${meterDisplayOffsetDb.toFixed(1)} dB`;
    deviceTuningMode = imported.deviceTuningMode;
    deviceTuningProfile = imported.deviceTuningProfile;
    deviceTuningStrength = imported.deviceTuningStrength;
    deviceCalibrationProfile = imported.deviceCalibrationProfile;
    audioOutputDevice = VCPAudioDeviceProfiles.normalizeSelectedOutput(imported.audioOutputDevice);
    audioDeviceProfiles = VCPAudioDeviceProfiles.normalizeProfileStore(imported.audioDeviceProfiles, 16);
    deviceTuningStatusKey = deviceTuningMode === 'headphones' ? 'deviceTuningManualHeadphones' : deviceTuningMode === 'speakers' ? 'deviceTuningManualSpeakers' : deviceTuningMode === 'neutral' ? 'deviceTuningNeutralStatus' : deviceTuningMode === 'custom' ? 'deviceCalibrationActive' : 'deviceTuningAutoUnknown';
    updateDeviceTuningUI();
    await chrome.runtime.sendMessage({ type: 'SET_AUDIO_OUTPUT_DEVICE', deviceId: audioOutputDevice.deviceId, label: audioOutputDevice.label }).catch(() => null);
    updateParametricEqUI();
    updateProfessionalDspUI();
    updateProtectionUI();
    updateMediaControlsVisibilityUI();
    updateGraphicEqUI();
    updateGtaPaletteGalleryDisclosure();
    updateScrollbarVisibilityUI();
    showBoostModeValueLabels = imported.showBoostModeValueLabels;
    showBassBoostModeStatus = imported.showBassBoostModeStatus;
    showVoiceBoostModeStatus = imported.showVoiceBoostModeStatus;
    peakLimiterEnabled = imported.peakLimiterEnabled;
    compressorEnabled = imported.compressorEnabled;
    compressorStrength = imported.compressorStrength;
    advancedControlModes = VCPManualAutoControls.normalize(imported.advancedControlModes);
    parametricEqPreampDb = imported.parametricEqPreampDb;
    protectionMode = imported.protectionMode;
    showClippingWarning = imported.showClippingWarning;
    showLimiterOffWarning = imported.showLimiterOffWarning;
    showAllMessages = imported.showAllMessages;
    showCaptureStatusIndicator = imported.showCaptureStatusIndicator;
    screenshotToolsEnabled = imported.screenshotToolsEnabled;
    showUiModeSelector = imported.showUiModeSelector;
    uiModeSelectorExpanded = imported.uiModeSelectorExpanded;
    updateUiModeSelectorVisibilityUI();
    showQuickSettings = imported.showQuickSettings;
    autoGenreEnabled = imported.autoGenreEnabled;
    smartScenesEnabled = imported.smartScenesEnabled;
    updateSmartSceneStatusUI();
    autoGenreBassManualOverride = imported.autoGenreBassManualOverride;
    autoGenreVoiceManualOverride = imported.autoGenreVoiceManualOverride;
    autoGenreStatus = { ...autoGenreStatus, bassManualOverride: autoGenreBassManualOverride, voiceManualOverride: autoGenreVoiceManualOverride };
    nightModeEnabled = imported.nightModeEnabled;
    energySavingEnabled = imported.energySavingEnabled;
    energySavingMode = imported.energySavingMode;
    serviceAudioProfiles = normalizeServiceAudioProfiles(imported);
    customAudioProfiles = normalizeStoredFeatureProfiles(imported.customAudioProfiles);
    processedOutputBoostDb = normalizeProcessedOutputBoostDb(imported.processedOutputBoostDb);
    processedOutputBoostMode = imported.processedOutputBoostMode === 'manual' ? 'manual' : 'auto';
    updateProcessedOutputBoostUI();
    await applyProcessedOutputBoost(false);
    renderFeatureAudioProfileOptions();
    // Older backup schemas had no site-specific profiles; let first enable seed them from imported global settings.
    // В старых резервных файлах не было отдельных профилей сайтов: при первом включении заполним их импортированными общими настройками.
    // Старі резервні файли не містили окремих профілів сайтів: під час першого ввімкнення заповнимо їх імпортованими загальними налаштуваннями.
    const backupHadServiceProfiles = Number.isInteger(parsed.schemaVersion) && parsed.schemaVersion >= 15;
    serviceAudioProfileConfigured = Object.fromEntries(SERVICE_PROFILE_KEYS.map((key) => [key, key === 'youtube' || key === 'spotify' ? backupHadServiceProfiles : Number(parsed.schemaVersion) >= 57]));
    activePlatformProfileKey = null;
    globalAudioSettings = { volume: imported.volume, muted: imported.muted, bassBoostEnabled: imported.bassBoostEnabled, bassBoostDb: imported.bassBoostDb, bassToneMode: imported.bassToneMode, voiceBoostEnabled: imported.voiceBoostEnabled, voiceBoostDb: imported.voiceBoostDb, voiceToneMode: imported.voiceToneMode, voiceDeEsserEnabled: imported.voiceDeEsserEnabled, voiceCompressionEnabled: imported.voiceCompressionEnabled, voiceDetectorEnabled: imported.voiceDetectorEnabled, voiceDynamicsMode: imported.voiceDynamicsMode, voiceDeEsserAmount: imported.voiceDeEsserAmount, voiceCompressionAmount: imported.voiceCompressionAmount, voiceDetectorSensitivity: imported.voiceDetectorSensitivity, peakLimiterEnabled: imported.peakLimiterEnabled, nightModeEnabled: imported.nightModeEnabled, compressorEnabled: imported.compressorEnabled, compressorStrength: imported.compressorStrength, advancedControlModes: VCPManualAutoControls.normalize(imported.advancedControlModes), parametricEqEnabled: imported.parametricEqEnabled, parametricEqAuto: imported.parametricEqAuto, parametricEqMode: imported.parametricEqMode, parametricEqBands: VCPParametricEq.normalizeBands(imported.parametricEqBands), parametricEqPreampDb: imported.parametricEqPreampDb, protectionMode: imported.protectionMode, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile, stereoWidth, crossfeedEnabled, crossfeedAmount, bassEnhancerEnabled, bassEnhancerAmount, spatialEnabled, spatialAmount, activeAudioPreset: imported.activeAudioPreset, lastBoostValue: imported.lastBoostValue };
    activateServiceProfileForCurrentTab();
    syncServiceProfileUI();
    updateEnergySavingUI();
    updateNightModeUI();
    updateCompressorUI();
    updateClippingWarningSettingUI();
    updateCaptureStatusIndicatorVisibilityUI();
    updateScreenshotToolsUI();
    updateAllMessagesVisibilityUI();
    updateQuickSettingsVisibilityUI();
    updateAutoGenreStatusUI();
    await chrome.runtime.sendMessage({ type: 'AUTO_GENRE_SETTINGS', enabled: autoGenreEnabled }).catch((error) => {
      console.debug('Could not apply automatic genre settings:', error?.message || error);
      return null;
    });
    await chrome.runtime.sendMessage({ type: 'SMART_SCENES_SETTINGS', enabled: smartScenesEnabled }).catch((error) => {
      console.debug('Could not apply Smart Audio Scenes preference:', error?.message || error);
      return null;
    });
    updateProtectionUI();
    updateVisualizerSettingsUI({ clearHistory: true, redraw: true });
    updateAudioPanelVisibilityUI();
    updateBoostModeValueLabelsUI();
    await persistVisualizerOptionsToBackground();
    if (spectrumState.captureActive) {
      const visualizerResult = await chrome.runtime.sendMessage({ type: 'VISUALIZER_CONTROL', enabled: shouldSampleSpectrum() }).catch((error) => {
        console.debug('Could not apply visualizer sampling setting:', error?.message || error);
        return null;
      });
      if (!visualizerResult || visualizerResult.success !== true) {
        console.warn('Backup import completed, but offscreen did not confirm visualizer settings.');
        acceptSpectrumMessage({ type: 'SPECTRUM_DATA', active: false, bins: [] });
        stopSpectrumRendering();
      } else if (shouldRenderFrequencySpectrum()) startSpectrumRendering();
      else stopSpectrumRendering();
    }

    await loadTranslations(language);
    applyTranslations();
    applyTheme(themeMode);
    // Re-apply the active tab's imported per-service profile after localization/UI refresh.
    // Otherwise the global slider value would overwrite the imported service profile on sendVolume().
    activateServiceProfileForCurrentTab();
    updateMuteButton();
    updateBassUI();
    updateVoiceUI();
    updateVoiceDynamicsUI();
    updateAudioPresetUI();
    updateUI(Number(slider.value));
    // The import flow may be running in popup.html?settingsImportTab=1, while the
    // captured YouTube/Spotify tab remains in the background. Reapply from the
    // service worker so settings are sent to the real offscreen graph, not the
    // currently focused import tab.
    const reapplyResult = await chrome.runtime.sendMessage({ type: 'REAPPLY_SAVED_SETTINGS' }).catch((error) => {
      console.debug('Imported settings will apply on the next capture:', error?.message || error);
      return null;
    });
    await chrome.storage.local.set({ __vcpSettingsImportJournal: { state: 'committed', committedAt: Date.now() } });
    await chrome.storage.local.remove('__vcpSettingsImportJournal');
    importJournalWritten = false;
    if (reapplyResult && reapplyResult.success === true && reapplyResult.applied === true) {
      showStatus(t('importSettingsSuccess'));
    } else {
      showStatus(t('importSettingsSuccessPendingAudio'), true);
    }
  } catch (error) {
    if (importRollbackSnapshot && importJournalWritten) {
      try {
        await restoreSettingsImportSnapshot(importRollbackSnapshot);
        importJournalWritten = false;
        console.warn('Interrupted settings import was rolled back to the previous snapshot.');
      } catch (rollbackError) {
        console.error('Settings import rollback could not finish; the durable journal remains for next startup:', rollbackError);
      }
    }
    console.error('Settings import failed:', error);
    if (error && (error.code === 'newerSchema' || error.code === 'olderSchema')) {
      const key = error.code === 'newerSchema' ? 'importSettingsNewerSchema' : 'importSettingsOlderSchema';
      showStatus(t(key, {
        fileVersion: error.schemaVersion,
        supportedVersion: error.supportedSchemaVersion
      }), true);
    } else {
      const key = error && (error.code === 'invalid' || error instanceof SyntaxError)
        ? 'importSettingsInvalid'
        : 'importSettingsFailed';
      showStatus(t(key), true);
    }
  } finally {
    if (settingsImportFile) settingsImportFile.value = '';
  }
}

// EN: Central persistence/application point for volume and EQ; when no capture is active, save for next manual start.
// RU: Единая точка сохранения и применения громкости/EQ; без захвата значения сохраняются для следующего ручного запуска.
// UK: Єдина точка збереження й застосування гучності/EQ; без захоплення значення зберігаються для наступного ручного запуску.
async function sendVolume(value) {
  // Snapshot the capture owner before any asynchronous storage write. A live
  // volume preference must be committed by the worker's captureQueue, not by
  // this popup's independent storage queue, so STOP_CAPTURE always wins.
  const captureTabIdAtStart = Number.isInteger(currentTabId) && currentTabHasCapture() ? currentTabId : null;
  const captureWasActive = Number.isInteger(captureTabIdAtStart);
  const activeServiceProfileKey = activePlatformProfileKey && SERVICE_PROFILE_KEYS.includes(activePlatformProfileKey) &&
    serviceAudioProfiles[activePlatformProfileKey]?.enabled ? activePlatformProfileKey : null;
  let activeServiceProfileForPersistence = null;
  recordVolumeHistory(Number(value), 'control');
  const volumeLevel = Math.min(6, Math.max(0, Number(value) / 100));
  const settings = {
    volume: volumeLevel,
    muted: isMuted,
    bassBoostEnabled,
    bassBoostDb,
    bassToneMode,
    voiceBoostEnabled,
    voiceBoostDb,
    voiceToneMode,
    voiceDeEsserEnabled,
    voiceCompressionEnabled,
    voiceDetectorEnabled,
    voiceDynamicsMode,
    voiceDeEsserAmount,
    voiceCompressionAmount,
    voiceDetectorSensitivity,
    equalizerEnabled: graphicEqEnabled,
    equalizerAuto: graphicEqAuto,
    equalizerBands: [...graphicEqBands],
    graphicEqEnabled,
    graphicEqAuto,
    graphicEqBands: [...graphicEqBands],
    parametricEqEnabled,
    parametricEqAuto,
    parametricEqMode,
    parametricEqBands: VCPParametricEq.normalizeBands(parametricEqBands),
    parametricEqPreampDb,
    protectionMode,
    stereoWidth,
    crossfeedEnabled,
    crossfeedAmount,
    bassEnhancerEnabled,
    bassEnhancerAmount,
    spatialEnabled,
    spatialAmount,
    deviceTuningType: deviceTuningProfile,
    deviceTuningStrength,
    deviceCalibrationProfile,
    peakLimiterEnabled,
    nightModeEnabled,
    compressorEnabled,
    compressorStrength,
    advancedControlModes: VCPManualAutoControls.normalize(advancedControlModes),
    lastBoostValue
  };

  try {
    // Persist edits to the active service profile when one is enabled; otherwise save the global defaults.
    // Mute remains a global preference and is persisted independently.
    if (activeServiceProfileKey) {
      Object.assign(serviceAudioProfiles[activeServiceProfileKey], {
        volume: settings.volume,
        bassBoostEnabled: settings.bassBoostEnabled,
        bassBoostDb: settings.bassBoostDb,
        voiceBoostEnabled: settings.voiceBoostEnabled,
        voiceBoostDb: settings.voiceBoostDb,
        peakLimiterEnabled: settings.peakLimiterEnabled,
        nightModeEnabled: settings.nightModeEnabled,
        activeAudioPreset
      });
      activeServiceProfileForPersistence = { ...serviceAudioProfiles[activeServiceProfileKey] };
      globalAudioSettings.muted = isMuted;
      globalAudioSettings.compressorEnabled = compressorEnabled;
      globalAudioSettings.compressorStrength = compressorStrength;
      globalAudioSettings.advancedControlModes = VCPManualAutoControls.normalize(advancedControlModes);
      globalAudioSettings.parametricEqEnabled = parametricEqEnabled;
      globalAudioSettings.parametricEqAuto = parametricEqAuto;
      globalAudioSettings.parametricEqMode = parametricEqMode;
      globalAudioSettings.parametricEqBands = VCPParametricEq.normalizeBands(parametricEqBands);
      globalAudioSettings.parametricEqPreampDb = parametricEqPreampDb;
      globalAudioSettings.protectionMode = protectionMode;
      Object.assign(globalAudioSettings, { deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile, stereoWidth, crossfeedEnabled, crossfeedAmount, bassEnhancerEnabled, bassEnhancerAmount, spatialEnabled, spatialAmount });
      const profileStorageKey = getServiceProfileStorageKey(activeServiceProfileKey);
      const profilePersistenceValues = { [profileStorageKey]: serviceAudioProfiles[activeServiceProfileKey], bassToneMode, voiceToneMode, voiceDeEsserEnabled, voiceCompressionEnabled, voiceDetectorEnabled, voiceDynamicsMode, voiceDeEsserAmount, voiceCompressionAmount, voiceDetectorSensitivity, deviceCalibrationTargetCurve, muted: isMuted, compressorEnabled, compressorStrength, advancedControlModes: VCPManualAutoControls.normalize(advancedControlModes), graphicEqEnabled, graphicEqAuto, graphicEqBands: [...graphicEqBands], parametricEqEnabled, parametricEqAuto, parametricEqMode, parametricEqBands: VCPParametricEq.normalizeBands(parametricEqBands), parametricEqPreampDb, protectionMode, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile, stereoWidth, crossfeedEnabled, crossfeedAmount, bassEnhancerEnabled, bassEnhancerAmount, spatialEnabled, spatialAmount, autoGenreBassManualOverride, autoGenreVoiceManualOverride, genreParameterModeVersion: GENRE_PARAMETER_MODE_VERSION };
      // While capture is active, the profile's volume is persisted by the worker
      // in captureQueue. Persisting this whole profile here could race STOP_CAPTURE.
      if (captureWasActive) delete profilePersistenceValues[profileStorageKey];
      await writeLocalSettings(profilePersistenceValues);
    } else {
      globalAudioSettings = { ...globalAudioSettings, ...settings, bassToneMode, voiceToneMode, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile, activeAudioPreset, volume: settings.volume, lastBoostValue: Math.min(600, Math.max(100, Number(lastBoostValue) || 200)) };
      const globalPersistenceValues = { ...settings, deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile, deviceCalibrationTargetCurve, activeAudioPreset, audioPresetTuningVersion: 3, autoGenreBassManualOverride, autoGenreVoiceManualOverride, genreParameterModeVersion: GENRE_PARAMETER_MODE_VERSION };
      // Next-start preferences remain local; live volume is committed atomically
      // with SET_VOLUME/STOP_CAPTURE by the background worker.
      if (captureWasActive) delete globalPersistenceValues.volume;
      await writeLocalSettings(globalPersistenceValues);
    }
    // Persist a service-profile snapshot independently from the live SET_VOLUME
    // command. If STOP wins while the popup's local write is pending, the worker
    // still keeps non-volume profile edits while preserving STOP's unity volume.
    if (captureWasActive && activeServiceProfileKey && activeServiceProfileForPersistence) {
      const profileResult = await chrome.runtime.sendMessage({
        type: 'PERSIST_SERVICE_PROFILE',
        tabId: captureTabIdAtStart,
        serviceProfileStorageKey: getServiceProfileStorageKey(activeServiceProfileKey),
        serviceAudioProfile: activeServiceProfileForPersistence
      });
      if (!profileResult || profileResult.success !== true) {
        throw new Error(profileResult && profileResult.error ? profileResult.error : 'Service audio profile could not be saved.');
      }
    }
    syncServiceProfileUI();

    const targetCaptureTabId = captureWasActive
      ? (currentTabId === captureTabIdAtStart && currentTabHasCapture() ? captureTabIdAtStart : null)
      : (Number.isInteger(currentTabId) && currentTabHasCapture() ? currentTabId : null);
    if (!Number.isInteger(targetCaptureTabId)) {
      // A capture that ended while this popup write was pending owns the final
      // 100% reset. A non-capture edit is still saved for the next manual start.
      showStatus(t('audioSettingsSavedPendingCapture'));
      return false;
    }

    const liveVolumePersistence = captureWasActive && !activeServiceProfileKey
      ? { persistVolumePreference: true }
      : {};
    const result = await chrome.runtime.sendMessage({
      type: 'SET_VOLUME',
      tabId: targetCaptureTabId,
      ...settings,
      ...liveVolumePersistence,
      bassManualOverride: autoGenreBassManualOverride,
      voiceManualOverride: autoGenreVoiceManualOverride
    });
    if (!result || result.success !== true) {
      showStatus(t('volumeApplyError'), true);
      return false;
    }
    showStatus(t('volumeStatus', { volume: Math.round(value), bass: bassBoostEnabled ? `+${bassBoostDb} dB` : t('off'), voice: voiceBoostEnabled ? `+${voiceBoostDb} dB` : t('off') }));
    return true;
  } catch (error) {
    const detail = error && error.message ? error.message : String(error);
    showStatus(t('applyError', { detail }), true);
    return false;
  }
}

// EN: Displays a temporary success or persistent error message in the popup.
// RU: Показывает временное сообщение об успехе или сохраняющееся сообщение об ошибке.
// UK: Показує тимчасове повідомлення про успіх або повідомлення про помилку.
function showStatus(text, isError = false) {
  if (!showAllMessages && !isError) {
    clearTimeout(statusTimer);
    statusMessageElement.textContent = '';
    statusMessageElement.classList.remove('success', 'error');
    statusMessageElement.hidden = true;
    return;
  }
  statusMessageElement.hidden = false;
  statusMessageElement.textContent = text;
  statusMessageElement.classList.toggle('success', !isError);
  statusMessageElement.classList.toggle('error', isError);
  clearTimeout(statusTimer);

  // Error details remain visible until the next action; success notices auto-clear.
  if (!isError) {
    statusTimer = setTimeout(() => {
      statusMessageElement.textContent = '';
      statusMessageElement.classList.remove('success', 'error');
      statusMessageElement.hidden = true;
      statusTimer = null;
    }, 2600);
  }
}

// The offscreen document streams compact logarithmic spectrum bands only while
// the popup is open. This renderer interpolates them locally for a smooth 30 FPS UI.
const spectrumState = {
  target: new Array(48).fill(0),
  current: new Array(48).fill(0),
  peaks: new Array(48).fill(0),
  captureActive: false,
  quietFrames: 0,
  hasSignal: false,
  peakDb: -90,
  rmsDb: -90,
  momentaryLufs: null,
  shortTermLufs: null,
  integratedLufs: null,
  loudnessRange: null,
  truePeakDbtp: null,
  truePeakHoldDbtp: null,
  measurementDurationSeconds: 0,
  animationFrame: 0,
  animationTimeout: 0,
  lastFrame: 0,
  lastDrawAt: 0,
  context: null
};

// EN: Resizes reusable FFT/history buffers when the selected band count changes.
// RU: Меняет размер повторно используемых FFT-буферов при изменении количества полос.
// UK: Змінює розмір повторно використовуваних FFT-буферів під час зміни кількості смуг.
function resizeSpectrumBuffers(count) {
  const safeCount = VISUALIZER_BAND_OPTIONS.includes(count) ? count : 48;
  if (spectrumState.target.length === safeCount) return;
  const resize = (values) => Array.from({ length: safeCount }, (_, index) => {
    const mappedIndex = safeCount === 1 ? 0 : Math.round(index * (values.length - 1) / (safeCount - 1));
    return values[mappedIndex] || 0;
  });
  spectrumState.target = resize(spectrumState.target);
  spectrumState.current = resize(spectrumState.current);
  spectrumState.peaks = resize(spectrumState.peaks);
}

// EN: Matches the spectrum canvas resolution to its displayed size and device scale.
// RU: Подгоняет разрешение canvas спектра под размер отображения и масштаб устройства.
// UK: Узгоджує роздільність canvas спектра з розміром відображення та масштабом пристрою.
function resizeSpectrumCanvas() {
  if (!frequencyCanvas) return;
  const rect = frequencyCanvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, getEnergySavingProfile().canvasDpr);
  const width = Math.round(rect.width * dpr);
  const height = Math.round(rect.height * dpr);
  if (frequencyCanvas.width !== width || frequencyCanvas.height !== height) {
    frequencyCanvas.width = width;
    frequencyCanvas.height = height;
  }
  spectrumState.context = frequencyCanvas.getContext('2d');
  spectrumState.context.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const spectrogramState = {
  history: [],
  context: null,
  maxRows: 64,
  width: 0,
  height: 0,
  imageData: null,
  xSampleMap: null,
  xSampleMapWidth: 0,
  xSampleMapBands: 0,
  renderRaf: 0,
  renderGeneration: 0,
  rendering: false,
  renderDirty: false,
  frameRevision: 0,
  renderedRevision: 0,
  lastFrameAt: 0
};

// Heat-map palettes are user-selectable; the LUT keeps per-frame rendering cheap.
const SPECTROGRAM_PALETTE_MAP = {
  neon: [[7, 11, 27], [13, 22, 52], [22, 48, 112], [27, 109, 184], [14, 190, 205], [55, 222, 177], [174, 232, 113], [255, 183, 82], [255, 104, 160]],
  ocean: [[4, 10, 27], [7, 35, 76], [0, 80, 130], [0, 137, 171], [25, 195, 199], [111, 236, 226], [225, 252, 255]],
  fire: [[8, 5, 16], [48, 8, 28], [117, 16, 28], [205, 42, 20], [247, 102, 21], [255, 174, 48], [255, 234, 130], [255, 255, 245]],
  mono: [[5, 9, 20], [32, 42, 61], [73, 88, 111], [123, 139, 160], [187, 201, 218], [248, 251, 255]],
  aurora: [[4, 10, 24], [10, 35, 68], [17, 91, 112], [25, 158, 139], [88, 220, 160], [182, 245, 198], [223, 255, 232]],
  plasma: [[12, 5, 30], [55, 13, 92], [111, 24, 166], [184, 42, 191], [238, 74, 158], [255, 139, 111], [255, 218, 150]],
  ice: [[4, 12, 27], [12, 40, 74], [31, 94, 144], [65, 155, 204], [126, 205, 235], [194, 237, 250], [245, 253, 255]],
  matrix: [[1, 10, 5], [2, 35, 15], [4, 76, 25], [8, 132, 42], [20, 188, 62], [89, 236, 105], [202, 255, 185]],
  sunset: [[17, 9, 30], [68, 22, 70], [130, 38, 83], [194, 69, 83], [235, 111, 72], [255, 174, 92], [255, 226, 164]],
  candy: [[18, 9, 40], [61, 25, 112], [126, 54, 177], [207, 75, 171], [255, 113, 163], [255, 184, 205], [255, 235, 244]],
  toxic: [[3, 12, 9], [7, 56, 29], [25, 112, 37], [75, 176, 35], [150, 220, 35], [218, 255, 72], [245, 255, 194]],
  copper: [[20, 10, 8], [76, 33, 21], [132, 63, 35], [184, 103, 57], [220, 153, 91], [245, 198, 139], [255, 235, 204]],
  deep: [[2, 4, 18], [13, 18, 55], [37, 42, 105], [71, 72, 163], [113, 112, 212], [169, 174, 245], [225, 231, 255]],
  rose: [[24, 8, 22], [83, 25, 55], [145, 54, 91], [197, 91, 125], [229, 139, 163], [248, 190, 203], [255, 235, 240]],
  holo: [[5, 9, 27], [16, 30, 72], [31, 79, 128], [42, 177, 190], [100, 231, 218], [181, 157, 255], [245, 221, 255]],
  infrared: [[7, 5, 19], [35, 12, 67], [93, 20, 105], [164, 24, 91], [220, 43, 51], [255, 111, 27], [255, 226, 86]],
  synthwave: [[13, 7, 37], [47, 13, 87], [99, 30, 147], [181, 44, 175], [239, 69, 153], [255, 132, 177], [82, 213, 255]],
  arctic: [[3, 13, 34], [8, 42, 82], [15, 91, 142], [47, 153, 194], [106, 208, 229], [182, 239, 247], [246, 255, 255]],
  emerald: [[2, 14, 12], [5, 46, 35], [7, 91, 60], [15, 143, 80], [45, 194, 93], [135, 235, 111], [224, 255, 190]],
  garland: [[4, 13, 22], [8, 39, 34], [13, 82, 55], [28, 139, 76], [62, 183, 103], [169, 36, 49], [226, 61, 62], [248, 157, 66], [255, 213, 118], [255, 244, 218]],
  // Warm Christmas colors remain dedicated to the frequency visualizer.
  holiday2027: [[4, 15, 24], [9, 53, 46], [15, 112, 72], [43, 174, 101], [178, 35, 53], [220, 53, 59], [244, 147, 63], [255, 209, 102], [255, 244, 214]]
};
let spectrogramColorLut = new Uint8Array(256 * 3);

// EN: Builds the lookup table for the selected spectrogram color palette.
// RU: Создаёт таблицу цветов для выбранной палитры спектрограммы.
// UK: Створює таблицю кольорів для вибраної палітри спектрограми.
function rebuildSpectrogramColorLut() {
  const palette = getSpectrogramPalette();
  const lut = new Uint8Array(256 * 3);
  for (let sample = 0; sample < 256; sample += 1) {
    const value = sample / 255;
    const adjusted = Math.max(0, Math.min(1, (Math.pow(value, 0.78) - 0.035) / 0.965));
    const position = adjusted * (palette.length - 1);
    const left = Math.floor(position);
    const right = Math.min(palette.length - 1, left + 1);
    const blend = position - left;
    const a = palette[left];
    const b = palette[right];
    const offset = sample * 3;
    lut[offset] = Math.round(a[0] + (b[0] - a[0]) * blend);
    lut[offset + 1] = Math.round(a[1] + (b[1] - a[1]) * blend);
    lut[offset + 2] = Math.round(a[2] + (b[2] - a[2]) * blend);
  }
  spectrogramColorLut = lut;
}
rebuildSpectrogramColorLut();

// EN: Formats RGB channel values as a CSS color string.
// RU: Форматирует значения каналов RGB в строку CSS-цвета.
// UK: Форматує значення каналів RGB у рядок CSS-кольору.
function rgbString(color, alpha = 1) {
  return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
}

// EN: Draws an audio-reactive string of festive bulbs for the garland visualizer effects.
// RU: Отрисовывает гирлянду с лампочками, яркость которых реагирует на частоты аудио.
// UK: Малює гірлянду з лампочками, яскравість яких реагує на частоти аудіо.
const GARLAND_LIGHT_COLORS = Object.freeze([
  [246, 67, 82], [56, 218, 132], [255, 198, 74], [91, 181, 255], [207, 119, 255]
]);
function drawGarlandString(context, width, top, energyValues = [], timestamp = 0, scale = 1) {
  if (!context || !Number.isFinite(width) || width < 40) return;
  const energyCount = Number(energyValues?.length) || 0;
  const bulbCount = Math.max(8, Math.min(22, Math.round(width / 34)));
  const left = Math.max(8, width * 0.018);
  const usableWidth = Math.max(1, width - left * 2);
  const phase = (timestamp || performance.now()) * 0.001;
  const wireY = (progress) => top + 6 + Math.sin(progress * Math.PI) * Math.min(11, width * 0.02) + Math.sin(progress * Math.PI * 2) * 1.2;
  const pointAt = (progress) => ({ x: left + progress * usableWidth, y: wireY(progress) });
  // Both graph canvases now use a dark contrast surface in light and dark UI themes.
  // Keep the garland wire and sockets bright enough for that shared plotting surface.
  context.save();
  context.beginPath();
  for (let step = 0; step <= 64; step += 1) {
    const point = pointAt(step / 64);
    if (step === 0) context.moveTo(point.x, point.y);
    else context.lineTo(point.x, point.y);
  }
  context.strokeStyle = 'rgba(190, 211, 204, 0.86)';
  context.lineWidth = 1.35 * scale;
  context.shadowColor = 'rgba(12, 20, 18, 0.38)';
  context.shadowBlur = 2 * scale;
  context.stroke();
  context.shadowBlur = 0;

  for (let index = 0; index < bulbCount; index += 1) {
    const progress = bulbCount === 1 ? 0.5 : index / (bulbCount - 1);
    const point = pointAt(progress);
    const energyIndex = energyCount > 1 ? Math.min(energyCount - 1, Math.round(progress * (energyCount - 1))) : 0;
    const rawEnergy = energyCount ? Number(energyValues[energyIndex] || 0) : 0;
    const energy = Math.max(0, Math.min(1, Number.isFinite(rawEnergy) ? rawEnergy : 0));
    const pulse = Math.max(0.22, Math.min(1, 0.38 + (0.5 + 0.5 * Math.sin(phase * 2.35 + index * 1.71)) * 0.34 + energy * 0.28));
    const bulbColor = GARLAND_LIGHT_COLORS[index % GARLAND_LIGHT_COLORS.length];
    const radius = (2.7 + energy * 0.85) * scale;
    const bulbY = point.y + (4 + energy * 12) * scale;
    const glowRadius = (8 + energy * 5) * scale;

    context.strokeStyle = 'rgba(207, 220, 213, 0.9)';
    context.lineWidth = 1 * scale;
    context.beginPath();
    context.moveTo(point.x, point.y + scale);
    context.lineTo(point.x, bulbY - radius + scale);
    context.stroke();

    const glow = context.createRadialGradient(point.x, bulbY, 0, point.x, bulbY, glowRadius);
    glow.addColorStop(0, rgbString(bulbColor, 0.42 * pulse));
    glow.addColorStop(1, rgbString(bulbColor, 0));
    context.globalCompositeOperation = 'screen';
    context.fillStyle = glow;
    context.fillRect(point.x - glowRadius, bulbY - glowRadius, glowRadius * 2, glowRadius * 2);
    context.globalCompositeOperation = 'source-over';

    context.fillStyle = 'rgba(18, 31, 34, 0.98)';
    context.fillRect(point.x - 1.35 * scale, bulbY - radius - 2.2 * scale, 2.7 * scale, 3 * scale);
    context.shadowColor = rgbString(bulbColor, 0.95);
    context.shadowBlur = 7 * scale * pulse;
    context.fillStyle = rgbString(bulbColor, 0.58 + pulse * 0.4);
    context.beginPath();
    context.ellipse(point.x, bulbY, radius * 0.82, radius, 0, 0, Math.PI * 2);
    context.fill();
    context.shadowBlur = 0;
    context.fillStyle = `rgba(255,255,255,${0.28 + pulse * 0.36})`;
    context.beginPath();
    context.ellipse(point.x - radius * 0.24, bulbY - radius * 0.28, radius * 0.22, radius * 0.31, -0.35, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

// EN: Converts the selected GTA VI HEX palette into RGB stops for Canvas rendering.
// RU: Преобразует выбранную HEX-палитру GTA VI в RGB-точки для Canvas.
// UK: Перетворює вибрану HEX-палітру GTA VI на RGB-точки для Canvas.
function getSelectedGtaVisualizerColors() {
  const hexColors = GTA6_COLOR_PALETTES[gtaPalette] || DEFAULT_UI_GRADIENT;
  return hexColors.map((hex) => {
    const value = hex.replace('#', '');
    return [
      Number.parseInt(value.slice(0, 2), 16),
      Number.parseInt(value.slice(2, 4), 16),
      Number.parseInt(value.slice(4, 6), 16)
    ];
  });
}

// EN: Returns the active visualizer and spectrogram color stops.
// RU: Возвращает активные цветовые точки визуализатора и спектрограммы.
// UK: Повертає активні кольорові точки візуалізатора та спектрограми.
// EN: Lifts dark palette stops so the frequency visualizer stays vivid on the
//     dark plotting surface used by the light UI theme.
// RU: Осветляет тёмные точки палитры, чтобы частотный визуализатор оставался
//     насыщенным на тёмной области графика при светлой теме интерфейса.
// UK: Освітлює темні точки палітри, щоб частотний візуалізатор залишався
//     насиченим на темній області графіка у світлій темі інтерфейсу.
function boostVisualizerPaletteForLightTheme(palette, isLightTheme = false) {
  if (!isLightTheme || !Array.isArray(palette)) return palette;
  return palette.map((color) => {
    if (!Array.isArray(color) || color.length < 3) return color;
    const channels = color.slice(0, 3).map((channel) => Math.max(0, Math.min(255, Number(channel) || 0)));
    const peak = Math.max(...channels);
    const targetPeak = Math.min(255, Math.max(122, Math.round(70 + peak * 0.72)));
    const scale = targetPeak / Math.max(1, peak);
    return channels.map((channel) => Math.max(0, Math.min(255, Math.round(channel * scale))));
  });
}

let visualizerPaletteCacheKey = '';
let visualizerPaletteCache = null;
function getVisualizerPalette() {
  const isLightTheme = document.body?.dataset.theme === 'light';
  const holidayMode = isHolidayVisualizerModeActive();
  const cacheKey = `${visualizerPaletteMode}|${gtaPalette}|${isLightTheme ? 'light' : 'dark'}|${holidayMode ? 'holiday' : 'regular'}`;
  if (cacheKey === visualizerPaletteCacheKey && Array.isArray(visualizerPaletteCache)) {
    return visualizerPaletteCache;
  }
  const effectivePaletteMode = !holidayMode && visualizerPaletteMode === 'garland' ? 'gta' : visualizerPaletteMode;
  const palette = holidayMode
    ? SPECTROGRAM_PALETTE_MAP.holiday2027
    : (effectivePaletteMode === 'gta'
      ? getSelectedGtaVisualizerColors()
      : (SPECTROGRAM_PALETTE_MAP[effectivePaletteMode] || SPECTROGRAM_PALETTE_MAP.neon));
  visualizerPaletteCache = boostVisualizerPaletteForLightTheme(palette, isLightTheme);
  visualizerPaletteCacheKey = cacheKey;
  return visualizerPaletteCache;
}

function getSpectrogramPalette() {
  // Keep the selected spectrogram effect's own color palette, including while
  // New Year mode is active. The holiday mode adds its snow/glint overlay in
  // renderSpectrogram(), but must never replace every effect with one palette.
  const effectivePaletteMode = !isHolidayVisualizerModeActive() && spectrogramPaletteMode === 'garland' ? 'gta' : spectrogramPaletteMode;
  const palette = effectivePaletteMode === 'gta'
    ? [[7, 11, 27], ...getSelectedGtaVisualizerColors()]
    : (SPECTROGRAM_PALETTE_MAP[effectivePaletteMode] || SPECTROGRAM_PALETTE_MAP.neon);
  // Plot canvases use a dark, high-contrast surface in both UI themes, so preserve
  // the original saturated palette rather than washing its colors toward white.
  return palette;
}

// EN: Redraws both canvases when the shared GTA VI theme changes.
// RU: Перерисовывает оба canvas при смене общей темы GTA VI.
// UK: Перемальовує обидва canvas після зміни спільної теми GTA VI.
function updateGtaVisualizerPalette() {
  if (spectrogramPaletteMode === 'gta') {
    rebuildSpectrogramColorLut();
    renderSpectrogram({ chunked: true });
  }
  if (visualizerPaletteMode === 'gta' && showFrequencyVisualizer) {
    drawSpectrum(0, true);
  }
}

// EN: Creates a canvas gradient from a visualizer palette definition.
// RU: Создаёт градиент canvas по определению палитры визуализатора.
// UK: Створює градієнт canvas за визначенням палітри візуалізатора.
function createPaletteGradient(context, x1, y1, x2, y2, reverse = false, vivid = false, paletteOverride = null) {
  const gradient = context.createLinearGradient(x1, y1, x2, y2);
  const palette = Array.isArray(paletteOverride) ? paletteOverride : getVisualizerPalette();
  const visiblePalette = vivid ? palette.slice(Math.min(palette.length - 1, Math.floor(palette.length * 0.25))) : palette;
  const colors = reverse ? [...visiblePalette].reverse() : visiblePalette;
  colors.forEach((color, index) => gradient.addColorStop(colors.length > 1 ? index / (colors.length - 1) : 0, rgbString(color)));
  return gradient;
}

// EN: Sizes the spectrogram canvas and rebuilds dependent color/history buffers.
// RU: Изменяет размер canvas спектрограммы и пересоздаёт связанные буферы истории и цветов.
// UK: Змінює розмір canvas спектрограми та перебудовує пов’язані буфери історії й кольорів.
function resizeSpectrogramCanvas() {
  if (!spectrogramCanvas) return;
  const rect = spectrogramCanvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, getEnergySavingProfile().canvasDpr);
  const width = Math.max(1, Math.round(rect.width * dpr));
  const height = Math.max(1, Math.round(rect.height * dpr));
  const resized = spectrogramCanvas.width !== width || spectrogramCanvas.height !== height;
  if (resized) {
    spectrogramCanvas.width = width;
    spectrogramCanvas.height = height;
    spectrogramState.imageData = null;
  }
  spectrogramState.context = spectrogramCanvas.getContext('2d', { alpha: false });
  spectrogramState.width = width;
  spectrogramState.height = height;
  renderSpectrogram({ chunked: true });
}

// EN: Adds a restrained animated snow-glint overlay to the New Year spectrogram.
// RU: Добавляет сдержанные анимированные снежные искры поверх новогодней спектрограммы.
// UK: Додає стримані анімовані снігові іскри поверх новорічної спектрограми.
function drawHolidaySpectrogramSnow(context, width, height, timestamp = 0) {
  if (!context || width < 48 || height < 28) return;
  const nowSeconds = (Number.isFinite(timestamp) && timestamp > 0 ? timestamp : performance.now()) / 1000;
  const flakeCount = Math.max(10, Math.min(24, Math.round(width / 25)));
  // Spectrogram plotting surface is dark in both UI themes; use luminous snow
  // and gold glints consistently so the seasonal overlay remains visible.
  const snowColor = [229, 244, 255];
  const goldColor = [255, 213, 135];

  context.save();
  context.globalCompositeOperation = 'screen';
  for (let index = 0; index < flakeCount; index += 1) {
    const seed = (index * 0.61803398875 + 0.137) % 1;
    const speed = 4.5 + (index % 5) * 1.7;
    const sway = Math.sin(nowSeconds * 0.72 + index * 1.83) * (3 + (index % 3) * 1.6);
    const x = ((seed * (width + 18) + sway + 9) % (width + 18)) - 9;
    const y = ((seed * (height + 16) + nowSeconds * speed + 8) % (height + 16)) - 8;
    const pulse = 0.34 + (0.5 + 0.5 * Math.sin(nowSeconds * 1.65 + index * 2.1)) * 0.46;
    const color = index % 7 === 0 ? goldColor : snowColor;
    const radius = 0.85 + (index % 3) * 0.28;

    context.shadowColor = rgbString(color, pulse);
    context.shadowBlur = 3 + pulse * 4;
    context.fillStyle = rgbString(color, pulse * 0.78);
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();

    // A few flakes get a tiny four-point glint; keep the heat-map readable.
    if (index % 4 === 0) {
      const arm = 2.2 + pulse * 1.2;
      context.strokeStyle = rgbString(color, pulse * 0.68);
      context.lineWidth = 0.8;
      context.beginPath();
      context.moveTo(x - arm, y);
      context.lineTo(x + arm, y);
      context.moveTo(x, y - arm);
      context.lineTo(x, y + arm);
      context.stroke();
    }
  }
  context.restore();
}

// EN: Cancels pending waterfall work while its dashboard panel is hidden.
// RU: Отменяет отрисовку водопада, пока панель главного экрана скрыта.
// UK: Скасовує малювання водоспаду, поки панель головного екрана прихована.
function pauseSpectrogramRendering() {
  if (spectrogramState.renderRaf) cancelAnimationFrame(spectrogramState.renderRaf);
  spectrogramState.renderRaf = 0;
  spectrogramState.renderGeneration += 1;
  spectrogramState.rendering = false;
  spectrogramState.renderDirty = false;
}

// EN: Draws the stored frequency history using the active palette and grid options.
// RU: Отрисовывает историю частот с выбранной палитрой и параметрами сетки.
// UK: Малює історію частот із вибраною палітрою та параметрами сітки.
function renderSpectrogram({ chunked = false } = {}) {
  if (settingsPanel?.hidden === false || document.hidden) {
    pauseSpectrogramRendering();
    return;
  }
  if (!showSpectrogram) {
    if (spectrogramState.renderRaf) cancelAnimationFrame(spectrogramState.renderRaf);
    spectrogramState.renderRaf = 0;
    spectrogramState.renderGeneration += 1;
    spectrogramState.rendering = false;
    spectrogramState.renderDirty = false;
    return;
  }
  const context = spectrogramState.context;
  const width = spectrogramState.width;
  const height = spectrogramState.height;
  if (!context || !width || !height) return;

  // When new audio or a new palette arrives during a chunked render, coalesce
  // the request. The active frame finishes with its own snapshot, then one
  // latest render is queued. This avoids blocking the popup/video with a full
  // width x height recolor in a single event-loop task.
  if (chunked && (spectrogramState.rendering || spectrogramState.renderRaf)) {
    spectrogramState.renderDirty = true;
    return;
  }
  if (!chunked && spectrogramState.renderRaf) {
    cancelAnimationFrame(spectrogramState.renderRaf);
    spectrogramState.renderRaf = 0;
  }

  spectrogramState.renderGeneration += 1;
  const generation = spectrogramState.renderGeneration;
  // This render consumes all updates coalesced before its first slice.
  spectrogramState.renderDirty = false;
  if (!chunked) spectrogramState.rendering = false;

  if (!spectrogramState.imageData || spectrogramState.imageData.width !== width || spectrogramState.imageData.height !== height) {
    spectrogramState.imageData = context.createImageData(width, height);
  }
  const frame = spectrogramState.imageData;
  const pixels = frame.data;
  const activeColors = getSpectrogramPalette();
  const background = activeColors[0];
  const colorLut = spectrogramColorLut;
  const historySnapshot = spectrogramState.history.slice();
  const renderRevision = spectrogramState.frameRevision;
  const sampleCount = historySnapshot.length;
  const bandCount = Math.max(1, visualizerBands);
  const maxAge = Math.max(0, spectrogramState.maxRows - 1);
  const useSmoothing = spectrogramSmoothingEnabled;
  const sensitivity = visualizerSensitivity;
  const holidayMode = isHolidayVisualizerModeActive();
  const selectedPaletteMode = spectrogramPaletteMode;

  // Cache horizontal interpolation by canvas width and band count.
  if (!spectrogramState.xSampleMap || spectrogramState.xSampleMapWidth !== width || spectrogramState.xSampleMapBands !== bandCount) {
    const map = new Array(width);
    const denominator = Math.max(1, width - 1);
    for (let x = 0; x < width; x += 1) {
      const position = (x / denominator) * (bandCount - 1);
      const lower = Math.floor(position);
      map[x] = { lower, upper: Math.min(bandCount - 1, lower + 1), mix: position - lower };
    }
    spectrogramState.xSampleMap = map;
    spectrogramState.xSampleMapWidth = width;
    spectrogramState.xSampleMapBands = bandCount;
  }
  const xSampleMap = spectrogramState.xSampleMap;
  const heightDenominator = Math.max(1, height - 1);

  const renderRows = (startY, endY) => {
    for (let y = startY; y < endY; y += 1) {
      const agePosition = ((height - 1 - y) / heightDenominator) * maxAge;
      const ageLow = Math.floor(agePosition);
      const ageHigh = Math.min(maxAge, ageLow + 1);
      const ageMix = useSmoothing ? agePosition - ageLow : 0;
      const lowFrame = ageLow < sampleCount ? historySnapshot[ageLow] : null;
      const highFrame = ageHigh < sampleCount ? historySnapshot[ageHigh] : null;
      let offset = y * width * 4;
      if (lowFrame || (useSmoothing && highFrame)) {
        for (let x = 0; x < width; x += 1) {
          const column = xSampleMap[x];
          const lowValue = lowFrame
            ? (lowFrame[column.lower] || 0) * (1 - column.mix) + (lowFrame[column.upper] || 0) * column.mix
            : 0;
          const highValue = highFrame
            ? (highFrame[column.lower] || 0) * (1 - column.mix) + (highFrame[column.upper] || 0) * column.mix
            : 0;
          const rawValue = useSmoothing ? lowValue * (1 - ageMix) + highValue * ageMix : lowValue;
          const value = Math.min(1, Math.max(0, rawValue * sensitivity / 100));
          const lutOffset = Math.round(value * 255) * 3;
          pixels[offset] = colorLut[lutOffset];
          pixels[offset + 1] = colorLut[lutOffset + 1];
          pixels[offset + 2] = colorLut[lutOffset + 2];
          pixels[offset + 3] = 255;
          offset += 4;
        }
      } else {
        for (let x = 0; x < width; x += 1) {
          pixels[offset] = background[0];
          pixels[offset + 1] = background[1];
          pixels[offset + 2] = background[2];
          pixels[offset + 3] = 255;
          offset += 4;
        }
      }
    }
  };

  const finishRender = () => {
    if (generation !== spectrogramState.renderGeneration) return;
    context.putImageData(frame, 0, 0);
    spectrogramState.renderedRevision = Math.max(spectrogramState.renderedRevision, renderRevision);

    if (spectrogramGridEnabled) {
      context.save();
      context.lineWidth = 1;
      context.strokeStyle = 'rgba(200, 218, 255, 0.16)';
      [0.25, 0.5, 0.75].forEach((position) => {
        const x = Math.round(width * position) + 0.5;
        context.beginPath(); context.moveTo(x, 0); context.lineTo(x, height); context.stroke();
      });
      [0.25, 0.5, 0.75].forEach((position) => {
        const y = Math.round(height * position) + 0.5;
        context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke();
      });
      context.restore();
    }

    const baseline = Math.max(1, height - 2);
    const baselineGradient = context.createLinearGradient(0, 0, width, 0);
    const firstColor = activeColors[Math.min(1, activeColors.length - 1)];
    const middleColor = activeColors[Math.floor((activeColors.length - 1) / 2)];
    const lastColor = activeColors[activeColors.length - 1];
    baselineGradient.addColorStop(0, rgbString(firstColor, 0.92));
    baselineGradient.addColorStop(0.52, rgbString(middleColor, 0.88));
    baselineGradient.addColorStop(1, rgbString(lastColor, 0.92));
    context.save();
    context.strokeStyle = baselineGradient;
    context.globalAlpha = 0.72;
    context.lineWidth = spectrogramGlowEnabled ? 1.5 : 1;
    if (spectrogramGlowEnabled) {
      context.shadowColor = rgbString(middleColor, 0.9);
      context.shadowBlur = 7;
    }
    context.beginPath(); context.moveTo(0, baseline + 0.5); context.lineTo(width, baseline + 0.5); context.stroke();
    context.restore();

    if (holidayMode) drawHolidaySpectrogramSnow(context, width, height, performance.now());
    if (holidayMode && selectedPaletteMode === 'garland') {
      drawGarlandString(context, width, 1, historySnapshot[0] || [], performance.now(), 0.82);
    }

    spectrogramState.rendering = false;
    if (spectrogramState.renderDirty) {
      spectrogramState.renderDirty = false;
      spectrogramState.renderRaf = requestAnimationFrame(() => {
        spectrogramState.renderRaf = 0;
        renderSpectrogram({ chunked: true });
      });
    }
  };

  if (!chunked) {
    renderRows(0, height);
    finishRender();
    return;
  }

  spectrogramState.rendering = true;
  let currentY = 0;
  // Two slices keep palette changes responsive without letting a large canvas
  // recolor block media playback or input handling in one long task.
  const rowsPerChunk = Math.max(32, Math.ceil(height / 2));
  const drawChunk = () => {
    spectrogramState.renderRaf = 0;
    if (generation !== spectrogramState.renderGeneration) return;
    const endY = Math.min(height, currentY + rowsPerChunk);
    renderRows(currentY, endY);
    currentY = endY;
    if (currentY < height) {
      spectrogramState.renderRaf = requestAnimationFrame(drawChunk);
    } else {
      finishRender();
    }
  };
  spectrogramState.renderRaf = requestAnimationFrame(drawChunk);
}

// EN: Adds one time slice of frequency data to spectrogram history.
// RU: Добавляет один временной срез частотных данных в историю спектрограммы.
// UK: Додає один часовий зріз частотних даних до історії спектрограми.
function appendSpectrogramFrame(bands) {
  // Fixed-width typed rows avoid allocating boxed Number arrays for every FFT
  // frame. The history remains capped by maxRows, keeping memory bounded.
  const safeFrame = new Float32Array(visualizerBands);
  for (let index = 0; index < visualizerBands; index += 1) {
    const value = Number(bands?.[index] || 0);
    safeFrame[index] = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  }
  spectrogramState.history.unshift(safeFrame);
  spectrogramState.frameRevision += 1;
  spectrogramState.lastFrameAt = performance.now();
  if (spectrogramState.history.length > spectrogramState.maxRows) {
    spectrogramState.history.length = spectrogramState.maxRows;
  }
  renderSpectrogram({ chunked: true });
}

// EN: Clears the spectrogram history and redraws the empty state.
// RU: Очищает историю спектрограммы и перерисовывает пустое состояние.
// UK: Очищає історію спектрограми та перемальовує порожній стан.
function clearSpectrogram() {
  spectrogramState.history = [];
  spectrogramState.frameRevision += 1;
  spectrogramState.lastFrameAt = 0;
  renderSpectrogram({ chunked: true });
}

// EN: Renders the current FFT bins in the selected bar/line visualizer style.
// RU: Отрисовывает текущие FFT-данные в выбранном стиле визуализатора.
// UK: Малює поточні FFT-дані у вибраному стилі візуалізатора.
function drawSpectrum(timestamp = 0, oneShot = false) {
  const renderStyle = visualizerStyle === 'garland' && !isHolidayVisualizerModeActive() ? 'bars' : visualizerStyle;
  if ((!visualizerAnimationEnabled && !oneShot) || !showFrequencyVisualizer || !frequencyCanvas || !frequencyCanvas.isConnected) {
    if (!oneShot) spectrumState.animationFrame = 0;
    return;
  }
  if (!oneShot) {
    spectrumState.animationFrame = 0;
    scheduleSpectrumRender(getVisualizerFrameIntervalMs());
  }
  if (!showFrequencyVisualizer) return;
  if (!oneShot) spectrumState.lastDrawAt = timestamp;
  const context = spectrumState.context;
  if (!context) return;
  const rect = frequencyCanvas.getBoundingClientRect();
  const width = rect.width;
  const height = rect.height;
  if (width < 1 || height < 1) return;

  const elapsed = oneShot ? 16 : (spectrumState.lastFrame ? Math.min(40, timestamp - spectrumState.lastFrame) : 16);
  if (!oneShot) spectrumState.lastFrame = timestamp;
  context.clearRect(0, 0, width, height);

  if (renderStyle !== 'radial') {
  // The light UI uses a dark plotting surface, so use brighter guide lines there.
  const lightUiTheme = document.body?.dataset.theme === 'light';
  context.lineWidth = 1;
  context.strokeStyle = lightUiTheme ? 'rgba(199, 220, 247, 0.20)' : 'rgba(148, 163, 184, 0.105)';
  for (let line = 1; line <= 3; line += 1) {
    const y = Math.round((height - 8) * line / 4) + 0.5;
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }
  context.strokeStyle = lightUiTheme ? 'rgba(174, 203, 241, 0.16)' : 'rgba(165, 180, 252, 0.09)';
  [0.25, 0.5, 0.75].forEach((position) => {
    const x = Math.round(width * position) + 0.5;
    context.beginPath();
    context.moveTo(x, 4);
    context.lineTo(x, height - 4);
    context.stroke();
  });
  }

  const count = spectrumState.current.length;
  const sidePadding = 5;
  const usableWidth = Math.max(0, width - sidePadding * 2);
  const gap = ['bars', 'segments'].includes(renderStyle) ? Math.min(1.7, usableWidth / Math.max(1, count * 5)) : 0;
  const barWidth = Math.max(1, (usableWidth - gap * (count - 1)) / count);
  const baseY = height - 5;
  const maxHeight = height - 17;
  const motion = Math.min(1, elapsed / 16.67);
  const values = [];

  for (let i = 0; i < count; i += 1) {
    const target = Math.min(1, Math.max(0, (spectrumState.target[i] || 0) * visualizerSensitivity / 100));
    const current = spectrumState.current[i];
    spectrumState.current[i] = visualizerAnimationEnabled && !oneShot
      ? current + (target - current) * (target > current ? 0.36 * motion : 0.12 * motion)
      : target;
    if (spectrumState.current[i] > spectrumState.peaks[i]) {
      spectrumState.peaks[i] = spectrumState.current[i];
    } else {
      spectrumState.peaks[i] = Math.max(spectrumState.current[i], spectrumState.peaks[i] - 0.006 * motion);
    }
    values.push(Math.min(1, Math.pow(Math.max(0, spectrumState.current[i]), 0.78)));
  }

  // Resolve the selected palette once per frame. Previously this was rebuilt
  // repeatedly inside each band/peak loop, which created hundreds of short-lived
  // arrays and gradient objects per second with Neon and high band counts.
  const framePalette = getVisualizerPalette();
  const framePaletteLast = framePalette[framePalette.length - 1];
  const neonPaletteActive = visualizerPaletteMode === 'neon' && !isHolidayVisualizerModeActive();
  const frameGlowScale = !visualizerGlowEnabled ? 0
    : (neonPaletteActive ? (count >= 96 ? 0.42 : count >= 64 ? 0.50 : 0.62)
      : (count >= 96 ? 0.70 : count >= 64 ? 0.82 : 1));
  const frameShadowBlur = (baseBlur) => frameGlowScale === 0 ? 0 : baseBlur * frameGlowScale;
  const needsLineGradient = ['dots', 'line', 'wave', 'area', 'ribbon', 'mountain', 'dualwave'].includes(renderStyle);
  const needsBarGradient = ['bars', 'mirror'].includes(renderStyle);
  const lineGradient = needsLineGradient
    ? createPaletteGradient(context, 0, 0, width, 0, false, true, framePalette)
    : null;
  // One shared vertical gradient replaces one CanvasGradient per frequency bar.
  const barGradient = needsBarGradient
    ? createPaletteGradient(context, 0, 0, 0, baseY, true, false, framePalette)
    : null;
  const glowColor = rgbString(framePalette[Math.min(framePalette.length - 1, Math.floor(framePalette.length * 0.65))], 0.8);

  if (renderStyle === 'garland' && isHolidayVisualizerModeActive()) {
    // Three staggered strings fill the visualizer and react to separate frequency positions.
    drawGarlandString(context, width, 2, values, timestamp, 1.12);
    drawGarlandString(context, width, height * 0.29, values.slice().reverse(), timestamp + 260, 0.94);
    drawGarlandString(context, width, height * 0.58, values, timestamp + 520, 0.82);
  } else if (renderStyle === 'liquid') {
    // Layered organic liquid ribbons react to local frequency energy and slow phase motion.
    const palette = framePalette;
    const phase = (timestamp || performance.now()) * 0.00115;
    context.save();
    for (let layer = 0; layer < 3; layer += 1) {
      const points = [];
      const steps = Math.max(36, Math.min(72, count * 1.25));
      for (let step = 0; step <= steps; step += 1) {
        const progress = step / steps;
        const index = Math.min(count - 1, Math.floor(progress * (count - 1)));
        const energy = values[index] || 0;
        const secondary = values[Math.min(count - 1, index + 3)] || energy;
        const wave = Math.sin(progress * Math.PI * (3.2 + layer * 0.65) + phase * (0.85 + layer * 0.22)) * (height * (0.045 + energy * 0.09));
        const ripple = Math.sin(progress * Math.PI * 9 - phase * 1.25 + layer) * (height * 0.018);
        const y = height * (0.38 + layer * 0.19) + wave + ripple - energy * height * 0.12 - secondary * height * 0.035;
        points.push({ x: sidePadding + progress * usableWidth, y: Math.max(3, Math.min(height - 3, y)) });
      }
      const color = palette[(layer * 2 + 1) % palette.length];
      const fill = context.createLinearGradient(0, height * (0.18 + layer * 0.16), 0, height);
      fill.addColorStop(0, rgbString(color, 0.34 - layer * 0.055));
      fill.addColorStop(1, rgbString(palette[0], 0.015));
      context.beginPath(); context.moveTo(points[0].x, height);
      context.lineTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i += 1) {
        const midX = (points[i - 1].x + points[i].x) * 0.5;
        const midY = (points[i - 1].y + points[i].y) * 0.5;
        context.quadraticCurveTo(points[i - 1].x, points[i - 1].y, midX, midY);
      }
      context.lineTo(points.at(-1).x, points.at(-1).y); context.lineTo(points.at(-1).x, height); context.closePath();
      context.fillStyle = fill; context.fill();
      context.beginPath(); points.forEach((point, index) => index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
      context.strokeStyle = rgbString(palette[Math.min(palette.length - 1, layer * 2 + 2)], 0.82 - layer * 0.13);
      context.lineWidth = layer === 0 ? 2.1 : 1.35; context.lineJoin = 'round';
      context.shadowColor = rgbString(color, 0.7); context.shadowBlur = frameShadowBlur(8); context.stroke();
    }
    context.restore();
  } else if (renderStyle === 'nebula') {
    // Soft Gaussian-style light clouds form an audio-reactive nebula field.
    const palette = framePalette;
    const cx = width * 0.5; const cy = height * 0.51; const phase = (timestamp || performance.now()) * 0.00022;
    context.save(); context.globalCompositeOperation = 'screen';
    for (let cloud = 0; cloud < 7; cloud += 1) {
      const energy = values[(cloud * 7 + 2) % count] || 0;
      const angle = phase * (0.7 + cloud * 0.08) + cloud * 2.399;
      const orbit = Math.min(width, height) * (0.08 + (cloud % 3) * 0.12 + energy * 0.08);
      const x = cx + Math.cos(angle) * orbit * (width / Math.max(1, height)) * 0.42;
      const y = cy + Math.sin(angle * 1.13) * orbit * 0.52;
      const radius = Math.min(height * 0.44, 10 + energy * height * 0.27 + (cloud % 2) * 8);
      const color = palette[cloud % palette.length];
      const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, rgbString(color, 0.33 + energy * 0.24));
      gradient.addColorStop(0.38, rgbString(palette[(cloud + 2) % palette.length], 0.13));
      gradient.addColorStop(1, rgbString(color, 0));
      context.fillStyle = gradient; context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    for (let i = 0; i < 54; i += 1) {
      const energy = values[(i * 5) % count] || 0;
      const angle = i * 2.399 + phase * (0.6 + (i % 5) * 0.07);
      const radius = 6 + ((i * 37) % 100) / 100 * Math.min(width * 0.42, height * 0.46);
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle * 1.04) * radius * 0.56;
      const dot = 0.65 + energy * 2.2;
      context.fillStyle = rgbString(palette[i % palette.length], 0.28 + energy * 0.65);
      context.beginPath(); context.arc(x, y, dot, 0, Math.PI * 2); context.fill();
    }
    context.restore();
  } else if (renderStyle === 'vortex') {
    // Three rotating spiral arms use FFT energy to bend a luminous vortex.
    const palette = framePalette; const cx = width * 0.5; const cy = height * 0.5;
    const maxRadius = Math.max(14, Math.min(width * 0.47, height * 0.48)); const phase = (timestamp || performance.now()) * 0.00034;
    context.save(); context.lineCap = 'round';
    for (let arm = 0; arm < 3; arm += 1) {
      context.beginPath();
      const steps = 74;
      for (let step = 0; step <= steps; step += 1) {
        const progress = step / steps; const index = Math.min(count - 1, Math.floor(progress * (count - 1)));
        const energy = values[index] || 0;
        const angle = phase + arm * Math.PI * 2 / 3 + progress * Math.PI * 4.2;
        const radius = 3 + progress * maxRadius * (0.72 + energy * 0.24);
        const x = cx + Math.cos(angle) * radius;
        const y = cy + Math.sin(angle) * radius * 0.72;
        if (step === 0) context.moveTo(x, y); else context.lineTo(x, y);
      }
      context.strokeStyle = createPaletteGradient(context, cx - maxRadius, cy, cx + maxRadius, cy, arm % 2 === 1, false, framePalette);
      context.globalAlpha = 0.66 + arm * 0.12; context.lineWidth = 2.1 - arm * 0.35;
      context.shadowColor = rgbString(palette[(arm + 2) % palette.length], 0.9); context.shadowBlur = frameShadowBlur(9); context.stroke();
    }
    context.globalAlpha = 1; context.fillStyle = rgbString(palette.at(-1), 0.85); context.beginPath(); context.arc(cx, cy, 2 + (values[0] || 0) * 5, 0, Math.PI * 2); context.fill();
    context.restore();
  } else if (renderStyle === 'tunnel') {
    // Perspective tunnel rings pulse forward from a frequency-reactive vanishing point.
    const palette = framePalette; const cx = width * 0.5; const horizon = height * 0.48;
    const phase = (timestamp || performance.now()) * 0.00016; const bass = values.slice(0, Math.max(1, Math.floor(count * 0.18))).reduce((sum, value) => sum + value, 0) / Math.max(1, Math.floor(count * 0.18));
    context.save(); context.lineJoin = 'round';
    for (let ring = 0; ring < 9; ring += 1) {
      const z = ((ring / 9 + phase * 0.12) % 1);
      const scale = 0.12 + z * 0.92; const halfW = width * 0.48 * scale; const halfH = height * 0.44 * scale;
      const pulse = 1 + bass * 0.12 + Math.sin(phase * 5 - ring * 0.72) * 0.018;
      const x = halfW * pulse; const y = halfH * pulse;
      context.beginPath(); context.moveTo(cx, horizon - y * 0.72); context.lineTo(cx + x, horizon - y * 0.18); context.lineTo(cx + x * 0.72, horizon + y); context.lineTo(cx - x * 0.72, horizon + y); context.lineTo(cx - x, horizon - y * 0.18); context.closePath();
      context.strokeStyle = rgbString(palette[ring % palette.length], 0.24 + (1 - z) * 0.58); context.lineWidth = 0.9 + (1 - z) * 1.2;
      context.shadowColor = rgbString(palette[ring % palette.length]); context.shadowBlur = frameShadowBlur(5); context.stroke();
    }
    for (let ray = 0; ray < 12; ray += 1) {
      const angle = ray / 12 * Math.PI * 2 + phase * 0.025; const edgeX = cx + Math.cos(angle) * width * 0.52; const edgeY = horizon + Math.sin(angle) * height * 0.53;
      context.beginPath(); context.moveTo(cx, horizon); context.lineTo(edgeX, edgeY); context.strokeStyle = rgbString(palette[ray % palette.length], 0.16); context.lineWidth = 1; context.stroke();
    }
    context.restore();
  } else if (renderStyle === 'lasers') {
    // Thin laser rays sweep from a central stage point; each beam follows one FFT band.
    const palette = framePalette; const phase = (timestamp || performance.now()) * 0.00042; const originX = width * 0.5; const originY = height * 0.91;
    context.save(); context.lineCap = 'round'; context.globalCompositeOperation = 'screen';
    const beams = Math.min(48, Math.max(28, count));
    for (let i = 0; i < beams; i += 1) {
      const index = Math.floor(i / beams * count); const energy = values[index] || 0;
      const progress = i / Math.max(1, beams - 1); const spread = (progress - 0.5) * 1.55 + Math.sin(phase + i * 0.23) * 0.04;
      const length = height * (0.18 + energy * 0.76); const targetX = originX + Math.sin(spread) * width * 0.62; const targetY = originY - length;
      const color = palette[i % palette.length];
      context.beginPath(); context.moveTo(originX, originY); context.quadraticCurveTo(originX + (targetX - originX) * 0.28, targetY - height * 0.12, targetX, targetY);
      context.strokeStyle = rgbString(color, 0.18 + energy * 0.76); context.lineWidth = 0.7 + energy * 1.65; context.shadowColor = rgbString(color); context.shadowBlur = frameShadowBlur(7); context.stroke();
      if (energy > 0.18) { context.fillStyle = rgbString(color, 0.42 + energy * 0.5); context.beginPath(); context.arc(targetX, targetY, 0.8 + energy * 1.6, 0, Math.PI * 2); context.fill(); }
    }
    context.restore();
  } else if (renderStyle === 'constellation') {
    // A connected point cloud morphs as the spectral energy moves across frequency bands.
    const palette = framePalette; const phase = (timestamp || performance.now()) * 0.0003; const nodes = [];
    const nodeCount = Math.min(56, Math.max(28, count));
    for (let i = 0; i < nodeCount; i += 1) {
      const index = Math.floor(i / nodeCount * count); const energy = values[index] || 0;
      const x = sidePadding + i / Math.max(1, nodeCount - 1) * usableWidth;
      const y = height * (0.24 + (1 - energy) * 0.48) + Math.sin(phase * (1 + (i % 4) * 0.12) + i * 0.47) * (5 + energy * 10);
      nodes.push({ x, y, energy, color: palette[i % palette.length] });
    }
    context.save();
    for (let i = 0; i < nodes.length; i += 1) {
      for (let step = 1; step <= 3; step += 1) {
        const next = nodes[i + step]; if (!next) continue;
        const distance = Math.hypot(next.x - nodes[i].x, next.y - nodes[i].y);
        if (distance > width * 0.19) continue;
        context.beginPath(); context.moveTo(nodes[i].x, nodes[i].y); context.lineTo(next.x, next.y);
        context.strokeStyle = rgbString(nodes[i].color, Math.max(0.035, (0.22 - distance / width * 0.65) * (0.35 + nodes[i].energy + next.energy))); context.lineWidth = 0.7 + (nodes[i].energy + next.energy) * 0.5; context.stroke();
      }
      context.fillStyle = rgbString(nodes[i].color, 0.42 + nodes[i].energy * 0.55); context.shadowColor = rgbString(nodes[i].color); context.shadowBlur = frameShadowBlur(6);
      context.beginPath(); context.arc(nodes[i].x, nodes[i].y, 0.8 + nodes[i].energy * 2.3, 0, Math.PI * 2); context.fill();
    }
    context.restore();
  } else if (renderStyle === 'hologram') {
    // A perspective wire grid bends vertically according to each spectral column.
    const palette = framePalette; const phase = (timestamp || performance.now()) * 0.00055; const horizon = height * 0.18;
    context.save(); context.lineWidth = 0.9;
    for (let row = 0; row < 9; row += 1) {
      const depth = row / 8; const y = horizon + Math.pow(depth, 1.65) * (height - horizon);
      context.beginPath(); context.moveTo(0, y);
      for (let step = 0; step <= 48; step += 1) {
        const p = step / 48; const index = Math.min(count - 1, Math.floor(p * (count - 1))); const energy = values[index] || 0;
        const curveY = y - (energy * (1 - depth) * height * 0.16) + Math.sin(p * 8 + phase + row * 0.35) * (2 + depth * 2);
        context.lineTo(p * width, curveY);
      }
      context.strokeStyle = rgbString(palette[(row + 1) % palette.length], 0.14 + depth * 0.36); context.shadowColor = rgbString(palette[(row + 1) % palette.length]); context.shadowBlur = frameShadowBlur(4); context.stroke();
    }
    for (let col = 0; col < 17; col += 1) {
      const p = col / 16; context.beginPath();
      for (let step = 0; step <= 24; step += 1) {
        const depth = step / 24; const y = horizon + Math.pow(depth, 1.65) * (height - horizon); const x = width * (0.5 + (p - 0.5) * (0.16 + depth * 1.55));
        if (step === 0) context.moveTo(x, y); else context.lineTo(x, y);
      }
      context.strokeStyle = rgbString(palette[col % palette.length], 0.22); context.stroke();
    }
    context.restore();
  } else if (renderStyle === 'glitch') {
    // Controlled horizontal scan slices and chromatic offsets create a restrained CRT glitch.
    const palette = framePalette; const tick = Math.floor((timestamp || performance.now()) / 74);
    context.save(); context.globalCompositeOperation = 'screen';
    const slices = 18;
    for (let slice = 0; slice < slices; slice += 1) {
      const index = Math.floor(slice / slices * count); const energy = values[index] || 0; const y = slice / slices * height;
      const bandHeight = Math.max(2, height / slices * (0.24 + energy * 0.6));
      const offset = Math.sin(tick * 0.82 + slice * 2.17) * (1.2 + energy * 7.5);
      const color = palette[(slice + tick % palette.length) % palette.length];
      context.fillStyle = rgbString(color, 0.16 + energy * 0.34); context.fillRect(Math.max(0, offset), y, Math.max(2, width * (0.35 + energy * 0.65)), bandHeight);
      context.fillStyle = rgbString(palette[(slice + 2) % palette.length], 0.22 + energy * 0.28); context.fillRect(Math.max(0, width - width * (0.18 + energy * 0.28) - offset), y + bandHeight * 0.45, width * (0.12 + energy * 0.2), Math.max(1, bandHeight * 0.35));
    }
    context.globalCompositeOperation = 'source-over'; context.strokeStyle = 'rgba(210,235,255,.13)'; context.lineWidth = 0.7;
    for (let y = 2; y < height; y += 5) { context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke(); }
    context.restore();
  } else if (renderStyle === 'radial') {
    // Circular spectrum: every FFT band becomes a radial bar around a central ring.
    const palette = framePalette;
    const centerX = width * 0.5;
    const centerY = height * 0.5;
    const diameter = Math.max(24, Math.min(width, height) - 12);
    const innerRadius = diameter * 0.22;
    const maximumBarLength = diameter * 0.25;
    const radialLineWidth = Math.max(1.2, Math.min(4.2, (Math.PI * 2 * innerRadius / Math.max(1, count)) * 0.62));

    context.save();
    context.lineCap = 'round';
    context.beginPath();
    context.arc(centerX, centerY, innerRadius - 2.5, 0, Math.PI * 2);
    context.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    context.lineWidth = 1;
    context.stroke();

    for (let i = 0; i < count; i += 1) {
      const angle = -Math.PI / 2 + (i / Math.max(1, count)) * Math.PI * 2;
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      const startRadius = innerRadius;
      const endRadius = startRadius + 2 + values[i] * maximumBarLength;
      const paletteIndex = Math.min(palette.length - 1, Math.floor(i / Math.max(1, count) * palette.length));

      context.beginPath();
      context.moveTo(centerX + cosine * startRadius, centerY + sine * startRadius);
      context.lineTo(centerX + cosine * endRadius, centerY + sine * endRadius);
      context.strokeStyle = rgbString(palette[paletteIndex], 0.96);
      context.lineWidth = radialLineWidth;
      context.shadowColor = glowColor;
      context.shadowBlur = frameShadowBlur(6);
      context.stroke();

      if (visualizerPeakHoldEnabled) {
        const peakStrength = Math.min(1, Math.pow(Math.max(0, spectrumState.peaks[i] || 0), 0.78));
        const peakRadius = startRadius + 2 + peakStrength * maximumBarLength;
        context.beginPath();
        context.moveTo(centerX + cosine * (peakRadius - 1.5), centerY + sine * (peakRadius - 1.5));
        context.lineTo(centerX + cosine * (peakRadius + 1.5), centerY + sine * (peakRadius + 1.5));
        context.strokeStyle = rgbString(palette[palette.length - 1], 0.98);
        context.lineWidth = Math.max(1.2, radialLineWidth * 0.7);
        context.shadowBlur = frameShadowBlur(4);
        context.stroke();
      }
    }

    context.shadowBlur = 0;
    context.restore();
  } else if (renderStyle === 'mountain') {
    // Angular filled mountain silhouette with a fine contour and soft base reflection.
    const points = values.map((strength, i) => ({
      x: sidePadding + (count <= 1 ? 0 : i * usableWidth / (count - 1)),
      y: baseY - strength * maxHeight
    }));
    if (points.length) {
      const mountain = context.createLinearGradient(0, 6, 0, baseY);
      const palette = framePalette;
      mountain.addColorStop(0, rgbString(palette[palette.length - 1], 0.78));
      mountain.addColorStop(.48, rgbString(palette[Math.floor(palette.length / 2)], 0.42));
      mountain.addColorStop(1, rgbString(palette[0], 0.06));
      context.save();
      context.beginPath(); context.moveTo(points[0].x, baseY);
      points.forEach((point) => context.lineTo(point.x, point.y));
      context.lineTo(points[points.length - 1].x, baseY); context.closePath();
      context.fillStyle = mountain; context.fill();
      context.beginPath(); context.moveTo(points[0].x, points[0].y);
      points.forEach((point) => context.lineTo(point.x, point.y));
      context.strokeStyle = lineGradient; context.lineWidth = 1.8; context.lineJoin = 'round';
      context.shadowColor = glowColor; context.shadowBlur = frameShadowBlur(8); context.stroke();
      if (visualizerPeakHoldEnabled) {
        context.fillStyle = rgbString(palette[palette.length - 1]);
        points.forEach((point, i) => { if (i % 3 === 0) { context.beginPath(); context.arc(point.x, point.y, 1.15, 0, Math.PI * 2); context.fill(); } });
      }
      context.restore();
    }
  } else if (renderStyle === 'dualwave') {
    // Two opposing spectral curves create a balanced, mirrored wave field.
    const centerY = height * .5;
    const topPoints = values.map((value, i) => ({ x: sidePadding + i * usableWidth / Math.max(1, count - 1), y: centerY - value * (height * .42) }));
    const bottomPoints = values.map((value, i) => ({ x: sidePadding + i * usableWidth / Math.max(1, count - 1), y: centerY + Math.min(1, (values[(i + 2) % count] * .72 + value * .28)) * (height * .42) }));
    context.save();
    for (const [points, alpha, widthLine] of [[topPoints, .96, 2.1], [bottomPoints, .76, 1.7]]) {
      context.beginPath(); points.forEach((point, i) => i ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y));
      context.strokeStyle = lineGradient; context.globalAlpha = alpha; context.lineWidth = widthLine; context.lineJoin = 'round'; context.lineCap = 'round';
      context.shadowColor = glowColor; context.shadowBlur = frameShadowBlur(7); context.stroke();
    }
    context.globalAlpha = .18; context.strokeStyle = 'rgba(148,163,184,.8)'; context.setLineDash([3, 5]);
    context.beginPath(); context.moveTo(0, centerY); context.lineTo(width, centerY); context.stroke();
    context.restore();
  } else if (renderStyle === 'embers') {
    // Frequency-driven sparks float upward with stable per-band motion (no random flicker).
    const palette = framePalette;
    const phase = (timestamp || performance.now()) * .001;
    context.save(); context.lineCap = 'round';
    for (let i = 0; i < count; i += 1) {
      const strength = values[i];
      if (strength < .035) continue;
      const x = sidePadding + i * usableWidth / Math.max(1, count - 1);
      const particleCount = 1 + Math.floor(strength * 4);
      for (let particle = 0; particle < particleCount; particle += 1) {
        const drift = Math.sin(phase * (1.3 + particle * .19) + i * .71 + particle * 2.2) * (2 + particle * 1.4);
        const rise = (phase * (17 + particle * 9) + i * 13.7 + particle * 21) % Math.max(12, height - 8);
        const y = baseY - rise;
        const color = palette[(i + particle * 2) % palette.length];
        context.strokeStyle = rgbString(color, .7 + strength * .28); context.lineWidth = 1 + strength * 1.6;
        context.shadowColor = rgbString(color); context.shadowBlur = frameShadowBlur(6);
        context.beginPath(); context.moveTo(x + drift, y + 3 + strength * 7); context.lineTo(x + drift * .55, y); context.stroke();
        context.fillStyle = rgbString(palette[palette.length - 1], .75 + strength * .2);
        context.beginPath(); context.arc(x + drift * .55, y, 1 + strength * 1.6, 0, Math.PI * 2); context.fill();
      }
    }
    context.restore();
  } else if (renderStyle === 'orbit') {
    // Concentric orbit rings with frequency-reactive nodes moving around each track.
    const palette = framePalette; const cx = width * .5; const cy = height * .5;
    const maxRadius = Math.max(18, Math.min(width * .38, height * .46));
    const phase = (timestamp || performance.now()) * .00018;
    context.save();
    for (let ring = 0; ring < 4; ring += 1) {
      const radius = maxRadius * (.28 + ring * .19);
      context.beginPath(); context.arc(cx, cy, radius, 0, Math.PI * 2);
      context.strokeStyle = rgbString(palette[ring % palette.length], .18 + ring * .035); context.lineWidth = 1; context.stroke();
    }
    for (let i = 0; i < count; i += 1) {
      const angle = phase + (i / Math.max(1, count)) * Math.PI * 2;
      const radius = maxRadius * (.35 + (i % 4) * .17) + values[i] * maxRadius * .13;
      const x = cx + Math.cos(angle) * radius; const y = cy + Math.sin(angle) * radius * .72;
      const color = palette[i % palette.length]; const dot = 1.2 + values[i] * 3.2;
      context.fillStyle = rgbString(color, .62 + values[i] * .36); context.shadowColor = rgbString(color); context.shadowBlur = frameShadowBlur(8);
      context.beginPath(); context.arc(x, y, dot, 0, Math.PI * 2); context.fill();
    }
    context.restore();
  } else if (renderStyle === 'pulse') {
    // Rounded capsules pulse away from a central axis in both directions.
    const centerY = height * .5; const cell = usableWidth / Math.max(1, count); const capsuleWidth = Math.max(1.5, cell * .58);
    context.save();
    for (let i = 0; i < count; i += 1) {
      const strength = values[i]; const capsuleHeight = Math.max(2, strength * height * .42);
      const x = sidePadding + i * cell + (cell - capsuleWidth) * .5;
      const palette = framePalette; context.fillStyle = rgbString(palette[Math.min(palette.length - 1, Math.floor(i / Math.max(1, count) * palette.length))], .94);
      context.shadowColor = glowColor; context.shadowBlur = frameShadowBlur(6);
      const radius = capsuleWidth * .5;
      for (const y of [centerY - capsuleHeight, centerY + 2]) {
        context.beginPath();
        if (typeof context.roundRect === 'function') context.roundRect(x, y, capsuleWidth, capsuleHeight, radius);
        else context.rect(x, y, capsuleWidth, capsuleHeight);
        context.fill();
      }
      if (visualizerPeakHoldEnabled) {
        const peakY = centerY - Math.min(1, Math.pow(Math.max(0, spectrumState.peaks[i] || 0), .78)) * height * .42;
        context.fillStyle = rgbString(palette[palette.length - 1]); context.fillRect(x - .5, peakY, capsuleWidth + 1, 1.5);
      }
    }
    context.restore();
  } else if (renderStyle === 'line' || renderStyle === 'wave' || renderStyle === 'area' || renderStyle === 'ribbon') {
    context.beginPath();
    const points = values.map((strength, i) => ({
      x: sidePadding + (count <= 1 ? 0 : i * usableWidth / (count - 1)),
      y: baseY - strength * maxHeight
    }));
    if (points.length) {
      context.moveTo(points[0].x, points[0].y);
      if ((renderStyle === 'wave' || renderStyle === 'area' || renderStyle === 'ribbon') && points.length > 2) {
        for (let i = 1; i < points.length; i += 1) {
          const midpointX = (points[i - 1].x + points[i].x) / 2;
          const midpointY = (points[i - 1].y + points[i].y) / 2;
          context.quadraticCurveTo(points[i - 1].x, points[i - 1].y, midpointX, midpointY);
        }
        const last = points[points.length - 1];
        context.lineTo(last.x, last.y);
      } else {
        for (let i = 1; i < points.length; i += 1) context.lineTo(points[i].x, points[i].y);
      }
    }
    context.strokeStyle = lineGradient;
    context.lineWidth = renderStyle === 'wave' ? 2.6 : (renderStyle === 'area' ? 2.8 : (renderStyle === 'ribbon' ? 4.2 : 2));
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.shadowColor = glowColor;
    context.shadowBlur = frameShadowBlur((renderStyle === 'wave' || renderStyle === 'ribbon') ? 10 : 5);
    context.stroke();
    context.shadowBlur = 0;
    const lastX = sidePadding + usableWidth;
    context.lineTo(lastX, baseY);
    context.lineTo(sidePadding, baseY);
    context.closePath();
    const fillGradient = context.createLinearGradient(0, 0, 0, baseY);
    const palette = framePalette;
    const low = palette[0];
    const high = palette[palette.length - 1];
    fillGradient.addColorStop(0, rgbString(high, (renderStyle === 'area' || renderStyle === 'ribbon') ? 0.48 : 0.24));
    fillGradient.addColorStop(1, rgbString(low, (renderStyle === 'area' || renderStyle === 'ribbon') ? 0.20 : 0.025));
    context.fillStyle = fillGradient;
    context.fill();
    if (visualizerPeakHoldEnabled) {
      context.save();
      context.fillStyle = rgbString(framePaletteLast);
      context.shadowColor = glowColor;
      context.shadowBlur = frameShadowBlur(5);
      for (let i = 0; i < count; i += 1) {
        const x = sidePadding + (count <= 1 ? 0 : i * usableWidth / (count - 1));
        const peakStrength = Math.min(1, Math.pow(Math.max(0, spectrumState.peaks[i] || 0), 0.78));
        const y = baseY - peakStrength * maxHeight;
        context.beginPath();
        context.arc(x, y, 1.45, 0, Math.PI * 2);
        context.fill();
      }
      context.restore();
    }
  } else if (renderStyle === 'peakline') {
    // Fine spectral stems with bright peak caps, a lightweight oscilloscope-like effect.
    context.save();
    context.lineCap = 'round';
    for (let i = 0; i < count; i += 1) {
      const x = sidePadding + (count <= 1 ? 0 : i * usableWidth / (count - 1));
      const y = baseY - values[i] * maxHeight;
      context.beginPath(); context.moveTo(x, baseY); context.lineTo(x, y);
      context.strokeStyle = rgbString(framePalette[Math.min(framePalette.length - 1, Math.floor(i / Math.max(1, count) * framePalette.length))], 0.92);
      context.lineWidth = Math.max(1, Math.min(3, usableWidth / Math.max(1, count) * 0.55));
      context.shadowColor = glowColor; context.shadowBlur = frameShadowBlur(5); context.stroke();
      if (visualizerPeakHoldEnabled) {
        const peakY = baseY - Math.min(1, Math.pow(Math.max(0, spectrumState.peaks[i] || 0), 0.78)) * maxHeight;
        context.fillStyle = rgbString(framePalette.at(-1));
        context.beginPath(); context.arc(x, peakY, 1.5, 0, Math.PI * 2); context.fill();
      }
    }
    context.restore();
  } else {
    const centerY = Math.round(height * 0.5);
    for (let i = 0; i < count; i += 1) {
      const strength = values[i];
      const x = sidePadding + i * (barWidth + gap);
      let y;
      let barHeight;
      if (renderStyle === 'mirror') {
        barHeight = Math.max(1.5, strength * (height * 0.43));
        y = centerY - barHeight;
      } else {
        barHeight = Math.max(1.5, strength * maxHeight);
        y = baseY - barHeight;
      }
      context.globalAlpha = 0.92;
      context.shadowColor = glowColor;
      context.shadowBlur = frameShadowBlur(renderStyle === 'dots' ? 7 : 4);
      context.fillStyle = renderStyle === 'dots'
        ? lineGradient
        : barGradient;
      if (renderStyle === 'segments') {
        const segmentGap = 2;
        const totalSegments = 9;
        const segmentHeight = Math.max(2, (maxHeight - segmentGap * (totalSegments - 1)) / totalSegments);
        const litSegments = Math.max(0, Math.ceil((barHeight / maxHeight) * totalSegments));
        for (let segment = 0; segment < litSegments; segment += 1) {
          const segmentY = baseY - (segment + 1) * (segmentHeight + segmentGap) + segmentGap;
          const segmentPalette = framePalette[Math.min(framePalette.length - 1, Math.floor(segment / totalSegments * framePalette.length))];
          context.fillStyle = rgbString(segmentPalette, 0.96);
          context.shadowBlur = frameShadowBlur(4);
          context.fillRect(x, segmentY, barWidth, segmentHeight);
        }
      } else if (renderStyle === 'dots') {
        const radius = Math.max(1.15, Math.min(3.8, barWidth * 0.42));
        context.beginPath();
        context.arc(x + barWidth / 2, y, radius, 0, Math.PI * 2);
        context.fill();
        if (visualizerPeakHoldEnabled) {
          const peakStrength = Math.min(1, Math.pow(Math.max(0, spectrumState.peaks[i] || 0), 0.78));
          const peakY = baseY - peakStrength * maxHeight;
          context.globalAlpha = 0.85;
          context.shadowBlur = frameShadowBlur(3);
          context.fillStyle = rgbString(framePaletteLast);
          context.beginPath();
          context.arc(x + barWidth / 2, peakY, Math.max(1, radius * 0.45), 0, Math.PI * 2);
          context.fill();
          context.globalAlpha = 0.92;
        }
      } else {
        const roundedHeight = Math.min(barHeight, Math.max(2, barWidth));
        if (typeof context.roundRect === 'function') {
          context.beginPath();
          context.roundRect(x, y, barWidth, barHeight, roundedHeight / 2);
          context.fill();
        } else {
          context.fillRect(x, y, barWidth, barHeight);
        }
        if (renderStyle === 'mirror') {
          context.fillRect(x, Math.min(height, centerY + 1), barWidth, Math.max(1, Math.min(height - centerY - 1, barHeight)));
        }
      }
      if (visualizerPeakHoldEnabled && renderStyle !== 'dots') {
        const peakStrength = Math.min(1, Math.pow(Math.max(0, spectrumState.peaks[i] || 0), 0.78));
        const peakHeight = Math.max(2, peakStrength * (renderStyle === 'mirror' ? height * 0.43 : maxHeight));
        context.globalAlpha = 0.85;
        context.shadowBlur = frameShadowBlur(4);
        context.fillStyle = rgbString(framePaletteLast);
        if (renderStyle === 'mirror') {
          context.fillRect(x, Math.max(2, centerY - peakHeight - 1), barWidth, 1.5);
          context.fillRect(x, Math.min(height - 2, centerY + peakHeight), barWidth, 1.5);
        } else {
          context.fillRect(x, Math.max(3, baseY - peakHeight - 2), barWidth, 1.5);
        }
      }
      context.shadowBlur = 0;
    }
  }

  context.globalAlpha = 1;
  context.shadowBlur = 0;
}

// EN: Updates visualizer status text according to capture and sampling availability.
// RU: Обновляет статус визуализатора в зависимости от захвата и доступности выборок.
// UK: Оновлює стан візуалізатора залежно від захоплення та доступності вибірок.
function updateSpectrumLevelMeters() {
  const offset = Number.isFinite(meterDisplayOffsetDb) ? meterDisplayOffsetDb : 0;
  const rmsDb = Number.isFinite(spectrumState.rmsDb) ? Math.max(-90, Math.min(6, spectrumState.rmsDb + offset)) : -90;
  const peakDb = Number.isFinite(spectrumState.peakDb) ? Math.max(-90, Math.min(6, spectrumState.peakDb + offset)) : -90;
  const meterRatio = (value, min, max) => Math.max(0, Math.min(1, (value - min) / (max - min)));
  const setMeterLevel = (fill, level) => {
    if (!fill) return;
    const normalized = Math.max(0, Math.min(1, Number(level) || 0));
    fill.style.setProperty('--meter-level', normalized.toFixed(3));
    const meter = fill.closest ? fill.closest('.visualizer-level-meter') : null;
    if (meter) meter.classList.toggle('is-active', spectrumState.captureActive && normalized > 0.015);
  };
  setMeterLevel(visualizerRmsFill, meterRatio(rmsDb, -60, 6));
  setMeterLevel(visualizerPeakFill, meterRatio(peakDb, -60, 6));
  if (visualizerRmsValue) visualizerRmsValue.textContent = `${rmsDb.toFixed(1)} dBFS`;
  if (visualizerPeakValue) visualizerPeakValue.textContent = `${peakDb.toFixed(1)} dBFS`;

  const normalizeLufs = (value) => Number.isFinite(value) ? Math.max(-70, Math.min(6, value)) : null;
  const momentaryLufs = normalizeLufs(spectrumState.momentaryLufs);
  const shortTermLufs = normalizeLufs(spectrumState.shortTermLufs);
  const integratedLufs = normalizeLufs(spectrumState.integratedLufs);
  const lra = Number.isFinite(spectrumState.loudnessRange) ? Math.max(0, Math.min(50, spectrumState.loudnessRange)) : null;
  const truePeak = Number.isFinite(spectrumState.truePeakDbtp) ? Math.max(-100, Math.min(12, spectrumState.truePeakDbtp + offset)) : null;
  const truePeakHold = Number.isFinite(spectrumState.truePeakHoldDbtp) ? Math.max(-100, Math.min(12, spectrumState.truePeakHoldDbtp + offset)) : null;

  if (visualizerLufsMomentaryValue) visualizerLufsMomentaryValue.textContent = momentaryLufs === null ? '- LUFS' : `${momentaryLufs.toFixed(1)} LUFS`;
  if (visualizerLufsShortTermValue) visualizerLufsShortTermValue.textContent = shortTermLufs === null ? '- LUFS' : `${shortTermLufs.toFixed(1)} LUFS`;
  if (visualizerLufsIntegratedValue) visualizerLufsIntegratedValue.textContent = integratedLufs === null ? '- LUFS' : `${integratedLufs.toFixed(1)} LUFS`;
  if (visualizerLraValue) visualizerLraValue.textContent = lra === null ? '- LU' : `${lra.toFixed(1)} LU`;
  if (visualizerTruePeakValue) visualizerTruePeakValue.textContent = truePeak === null ? '- dBTP' : `${truePeak.toFixed(1)} dBTP${truePeakHold !== null ? ` · max ${truePeakHold.toFixed(1)}` : ''}`;
  setMeterLevel(visualizerLufsMomentaryFill, momentaryLufs === null ? 0 : meterRatio(momentaryLufs, -70, 6));
  setMeterLevel(visualizerLufsShortTermFill, shortTermLufs === null ? 0 : meterRatio(shortTermLufs, -70, 6));
  setMeterLevel(visualizerLufsIntegratedFill, integratedLufs === null ? 0 : meterRatio(integratedLufs, -70, 6));
  setMeterLevel(visualizerLraFill, lra === null ? 0 : meterRatio(lra, 0, 24));
  setMeterLevel(visualizerTruePeakFill, truePeak === null ? 0 : meterRatio(truePeak, -60, 12));

  if (visualizerMeasurementDuration) {
    const seconds = Math.max(0, Math.floor(Number(spectrumState.measurementDurationSeconds) || 0));
    if (!spectrumState.captureActive) visualizerMeasurementDuration.textContent = t('visualizerMeterWaiting');
    else if (seconds < 3) visualizerMeasurementDuration.textContent = t('visualizerMeterWarming', { seconds });
    else visualizerMeasurementDuration.textContent = t('visualizerMeterDuration', { minutes: String(Math.floor(seconds / 60)).padStart(2, '0'), seconds: String(seconds % 60).padStart(2, '0') });
  }
  if (resetPeakHoldBtn) resetPeakHoldBtn.disabled = !spectrumState.captureActive;
}

function updateVisualizerLiveStatus() {
  const running = spectrumState.captureActive && visualizerAnimationEnabled;
  const statusText = spectrumState.captureActive && !visualizerAnimationEnabled
    ? t('visualizerPaused')
    : (running ? t('visualizerLive') : t('visualizerIdle'));
  for (const [liveElement, textElement] of [[visualizerLive, visualizerLiveText], [spectrogramLive, spectrogramLiveText]]) {
    if (!liveElement || !textElement) continue;
    liveElement.classList.toggle('active', running);
    liveElement.classList.toggle('idle', !running);
    textElement.textContent = statusText;
  }
}

// EN: Visualization messages are normalized before they reach the canvas renderers.
// RU: Сообщения визуализации нормализуются перед передачей в отрисовку canvas.
// UK: Повідомлення візуалізації нормалізуються перед передаванням до відтворення canvas.
function acceptSpectrumMessage(message) {
  const wasCaptureActive = spectrumState.captureActive;
  const previouslyHadSignal = spectrumState.hasSignal;
  spectrumState.captureActive = message.active === true;
  spectrumState.peakDb = spectrumState.captureActive && Number.isFinite(message.peakDb) ? Math.max(-90, Math.min(0, message.peakDb)) : -90;
  spectrumState.rmsDb = spectrumState.captureActive && Number.isFinite(message.rmsDb) ? Math.max(-90, Math.min(0, message.rmsDb)) : -90;
  spectrumState.momentaryLufs = spectrumState.captureActive && Number.isFinite(message.momentaryLufs) ? Math.max(-70, Math.min(6, message.momentaryLufs)) : null;
  spectrumState.shortTermLufs = spectrumState.captureActive && Number.isFinite(message.shortTermLufs) ? Math.max(-70, Math.min(6, message.shortTermLufs)) : null;
  spectrumState.integratedLufs = spectrumState.captureActive && Number.isFinite(message.integratedLufs) ? Math.max(-70, Math.min(6, message.integratedLufs)) : null;
  spectrumState.loudnessRange = spectrumState.captureActive && Number.isFinite(message.loudnessRange) ? Math.max(0, Math.min(50, message.loudnessRange)) : null;
  spectrumState.truePeakDbtp = spectrumState.captureActive && Number.isFinite(message.truePeakDbtp) ? Math.max(-100, Math.min(12, message.truePeakDbtp)) : null;
  spectrumState.truePeakHoldDbtp = spectrumState.captureActive && Number.isFinite(message.truePeakHoldDbtp) ? Math.max(-100, Math.min(12, message.truePeakHoldDbtp)) : null;
  spectrumState.measurementDurationSeconds = spectrumState.captureActive && Number.isFinite(message.measurementDurationSeconds) ? Math.max(0, message.measurementDurationSeconds) : 0;
  // A few messages may already be in transit when Settings opens. Keep the small
  // capture-state snapshot, but do not update hidden meters, histories, or canvases.
  if (settingsPanel?.hidden === false || document.hidden) {
    if (wasCaptureActive !== spectrumState.captureActive) updateCaptureStatusIndicator();
    return;
  }
  updateSpectrumLevelMeters();
  // A frame already in transit may arrive after the user changes band count.
  // Ignore stale frames rather than letting them revert the selected resolution.
  if (spectrumState.captureActive && Array.isArray(message.bins) && message.bins.length > 0 && message.bins.length !== visualizerBands) {
    updateVisualizerLiveStatus();
    if (wasCaptureActive !== spectrumState.captureActive) updateCaptureStatusIndicator();
    return;
  }
  if (Array.isArray(message.bins)) {
    const length = spectrumState.target.length;
    for (let i = 0; i < length; i += 1) {
      const value = Number(message.bins[i] || 0);
      const finiteValue = Number.isFinite(value) ? value : 0;
      spectrumState.target[i] = Math.min(1, Math.max(0, finiteValue));
    }
    if (spectrumState.captureActive && showSpectrogram) appendSpectrogramFrame(spectrumState.target);
    else if (!spectrumState.captureActive) clearSpectrogram();
    const strongest = Math.max(0, ...spectrumState.target);
    if (spectrumState.captureActive && strongest > 0.045) {
      spectrumState.hasSignal = true;
      spectrumState.quietFrames = 0;
    } else {
      spectrumState.quietFrames += 1;
      if (!spectrumState.captureActive || spectrumState.quietFrames > 18) {
        spectrumState.hasSignal = false;
      }
    }
  } else if (!spectrumState.captureActive) {
    spectrumState.target.fill(0);
    spectrumState.hasSignal = false;
    clearSpectrogram();
  }
  updateGraphicEqReactiveMeters(spectrumState.target);
  spectrogramEmpty.classList.toggle('hidden', spectrumState.hasSignal);
  spectrogramEmpty.textContent = t('spectrogramWaiting');
  visualizerEmpty.classList.toggle('hidden', spectrumState.hasSignal);
  updateVisualizerLiveStatus();
  if (!visualizerAnimationEnabled && showFrequencyVisualizer) drawSpectrum(0, true);
  if (!spectrumState.captureActive) {
    spectrumState.hasSignal = false;
    visualizerEmpty.textContent = t('visualizerWaiting');
    visualizerEmpty.classList.remove('hidden');
  } else {
    visualizerEmpty.textContent = t('visualizerWaiting');
  }
  if (wasCaptureActive !== spectrumState.captureActive || previouslyHadSignal !== spectrumState.hasSignal) {
    updateCaptureStatusIndicator();
  }
}

function acceptLoudnessMessage(message) {
  const active = message && message.active === true;
  const finiteOrNull = (value, min, max) => active && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : null;
  spectrumState.momentaryLufs = finiteOrNull(message.momentaryLufs, -70, 6);
  spectrumState.shortTermLufs = finiteOrNull(message.shortTermLufs, -70, 6);
  spectrumState.integratedLufs = finiteOrNull(message.integratedLufs, -70, 6);
  spectrumState.loudnessRange = finiteOrNull(message.loudnessRange, 0, 50);
  spectrumState.truePeakDbtp = finiteOrNull(message.truePeakDbtp, -100, 12);
  spectrumState.truePeakHoldDbtp = finiteOrNull(message.truePeakHoldDbtp, -100, 12);
  spectrumState.measurementDurationSeconds = active && Number.isFinite(message.measurementDurationSeconds)
    ? Math.max(0, message.measurementDurationSeconds) : 0;
  if (active) {
    spectrumState.captureActive = true;
  } else if (message && message.active === false) {
    spectrumState.captureActive = false;
    spectrumState.hasSignal = false;
    spectrumState.rmsDb = -90;
    spectrumState.peakDb = -90;
  }
  if (settingsPanel?.hidden === false || document.hidden) return;
  updateSpectrumLevelMeters();
  if (message && message.active === false) updateCaptureStatusIndicator();
}

function getWaveformPeakDb(samples) {
  if (!Array.isArray(samples) || !samples.length) return null;
  let peak = 0;
  for (const sample of samples) {
    if (Number.isFinite(sample)) peak = Math.max(peak, Math.abs(sample));
  }
  return Math.max(-90, Math.min(0, 20 * Math.log10(Math.max(peak, 0.0000316))));
}

function drawAbWaveformCanvas(canvas, samples, sharedScale) {
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width || canvas.clientWidth || 520));
  const height = Math.max(1, Math.round(rect.height || canvas.clientHeight || 56));
  const pixelRatio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  const pixelWidth = Math.round(width * pixelRatio);
  const pixelHeight = Math.round(height * pixelRatio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.lineWidth = 1;
  context.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  context.setLineDash([2, 4]);
  for (let index = 0; index <= 8; index += 1) {
    const x = 0.5 + (width - 1) * index / 8;
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.stroke();
  }
  context.setLineDash([]);
  const centerY = height / 2;
  context.strokeStyle = 'rgba(148, 163, 184, 0.34)';
  context.beginPath();
  context.moveTo(0, centerY);
  context.lineTo(width, centerY);
  context.stroke();
  if (!Array.isArray(samples) || samples.length < 2) return;

  const computedStyle = window.getComputedStyle(canvas);
  const color = computedStyle.getPropertyValue('--ab-wave-color').trim() || '#38bdf8';
  const amplitude = Math.max(0.035, Math.min(1, sharedScale || 1));
  const verticalScale = (height * 0.43) / amplitude;
  const points = samples.length;
  context.beginPath();
  for (let index = 0; index < points; index += 1) {
    const sample = Number.isFinite(samples[index]) ? Math.max(-1, Math.min(1, samples[index])) : 0;
    const x = (width - 1) * index / (points - 1);
    const y = centerY - sample * verticalScale;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.strokeStyle = color;
  context.lineWidth = 1.8;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.shadowColor = color;
  context.shadowBlur = 5;
  context.stroke();
  context.shadowBlur = 0;
}

function updateAbWaveformUI() {
  const processedCanvas = document.getElementById('abWaveformProcessedCanvas');
  const originalCanvas = document.getElementById('abWaveformOriginalCanvas');
  const processedPeak = document.getElementById('abWaveformProcessedPeak');
  const originalPeak = document.getElementById('abWaveformOriginalPeak');
  const liveState = document.getElementById('abWaveformLiveState');
  const active = abWaveformState.active === true;
  const samples = [...abWaveformState.processed, ...abWaveformState.original].filter(Number.isFinite);
  const maxPeak = samples.reduce((maximum, value) => Math.max(maximum, Math.abs(value)), 0);
  // Both plots share one amplitude scale, so processing gain differences remain visible.
  const sharedScale = Math.max(0.025, maxPeak * 1.12);
  drawAbWaveformCanvas(processedCanvas, active ? abWaveformState.processed : [], sharedScale);
  drawAbWaveformCanvas(originalCanvas, active ? abWaveformState.original : [], sharedScale);
  const formatPeak = (values) => {
    const peak = getWaveformPeakDb(values);
    return peak === null ? 'Peak — dBFS' : `Peak ${peak.toFixed(1)} dBFS`;
  };
  if (processedPeak) processedPeak.textContent = formatPeak(active ? abWaveformState.processed : []);
  if (originalPeak) originalPeak.textContent = formatPeak(active ? abWaveformState.original : []);
  if (liveState) {
    liveState.dataset.state = active && maxPeak > 0.0005 ? 'active' : 'idle';
    liveState.textContent = t(active && maxPeak > 0.0005 ? 'abWaveformLive' : (active ? 'abWaveformNoSignal' : 'abWaveformWaiting'));
  }
}

function startShowcaseAbWaveformDemo() {
  if (!isSettingsShowcaseMode || showcaseAbWaveformDemoTimer !== null) return;
  let phase = 0;
  const updateDemo = () => {
    if (document.hidden) return;
    phase += 0.38;
    const sampleCount = globalThis.VCPAbWaveform?.SAMPLE_COUNT || 128;
    const original = new Array(sampleCount);
    const processed = new Array(sampleCount);
    for (let index = 0; index < sampleCount; index += 1) {
      const angle = (index / sampleCount) * Math.PI * 2;
      const source = 0.58 * Math.sin(angle * 2.1 + phase)
        + 0.22 * Math.sin(angle * 5.2 - phase * 0.7)
        + 0.08 * Math.sin(angle * 9.1 + phase * 1.3);
      original[index] = Math.max(-1, Math.min(1, source));
      processed[index] = Math.max(-1, Math.min(1,
        source * 0.68 + 0.09 * Math.sin(angle * 3.4 + phase * 0.55)));
    }
    abWaveformState.active = true;
    abWaveformState.original = original;
    abWaveformState.processed = processed;
    abWaveformState.timestamp = Date.now();
    updateAbWaveformUI();
  };
  updateDemo();
  showcaseAbWaveformDemoTimer = window.setInterval(updateDemo, 110);
}

function startShowcasePreviewAnimations() {
  if (!isShowcaseMode || showcasePreset === 'github-spectrogram' || showcasePreviewAnimationTimer !== null || spectrumState.captureActive) return;
  let phase = 0;
  const updateDemo = () => {
    if (document.hidden) return;
    phase += 0.24;
    globalThis.VCPShowcaseTools?.drawDemoFrequencyVisualizer(document, phase);
  };
  updateDemo();
  showcasePreviewAnimationTimer = window.setInterval(updateDemo, 140);
}

function acceptAbWaveformMessage(message) {
  const normalize = (values) => Array.isArray(values) && values.length === 128 &&
    values.every((value) => Number.isFinite(value))
      ? values.map((value) => Math.max(-1, Math.min(1, value))) : [];
  const original = normalize(message?.original);
  const processed = normalize(message?.processed);
  abWaveformState.active = message?.active === true && original.length === 128 && processed.length === 128;
  abWaveformState.original = abWaveformState.active ? original : [];
  abWaveformState.processed = abWaveformState.active ? processed : [];
  abWaveformState.timestamp = Number.isFinite(message?.timestamp) ? message.timestamp : Date.now();
  updateAbWaveformUI();
}

function syncAbWaveformSampling(enabled) {
  const shouldEnable = enabled === true && !document.hidden;
  if (abWaveformSamplingEnabled === shouldEnable) return;
  abWaveformSamplingEnabled = shouldEnable;
  chrome.runtime.sendMessage({ type: 'AB_WAVEFORM_CONTROL', enabled: shouldEnable }).then((result) => {
    if (shouldEnable && (!result || result.success !== true)) {
      abWaveformSamplingEnabled = false;
      console.debug('Could not enable A/B waveform sampling:', result?.error || 'No acknowledgement');
    }
  }).catch((error) => {
    if (shouldEnable) abWaveformSamplingEnabled = false;
    console.debug('Could not synchronize A/B waveform sampling:', error?.message || error);
  });
  if (!shouldEnable) {
    abWaveformState.active = false;
    abWaveformState.original = [];
    abWaveformState.processed = [];
    updateAbWaveformUI();
  }
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!sender || sender.id !== chrome.runtime.id) return;
  // Track metadata is a service-worker notification. It only updates the suggestion UI; it never applies a profile.
  if (message && message.type === 'TRACK_PROFILE_TRACK_CHANGED' && !sender.tab) {
    acceptMediaTrackMetadata(message);
    void handleTrackProfileTrackChanged(message);
    return;
  }
  // Live audio and loudness samples are accepted only from this extension's offscreen audio context.
  if (sender.url !== chrome.runtime.getURL('offscreen.html')) return;
  if (message && message.type === 'SPECTRUM_DATA') acceptSpectrumMessage(message);
  if (message && message.type === 'AB_WAVEFORM_DATA') acceptAbWaveformMessage(message);
  if (message && message.type === 'LOUDNESS_DATA') acceptLoudnessMessage(message);
  if (message && message.type === 'AUDIO_PROTECTION_STATUS') handleProtectionStatus(message);
  if (message && message.type === 'AUTO_GENRE_STATUS') queueAutoGenreStatusUpdate(message);
  if (message && message.type === 'AB_LEVEL_MATCH_STATUS' && Number.isInteger(currentTabId) && message.tabId === currentTabId) {
    setAudioCompareModeUI(activeAbMode, {
      enabled: message.enabled === true,
      ready: message.ready === true,
      db: Number.isFinite(message.db) ? message.db : null,
      limitDb: Number.isFinite(message.limitDb) ? message.limitDb : 9
    });
  }
});

// The service worker persists the validated offscreen status in storage.session.
// Listen for those changes as a second live channel so EQ/Bass/Voice values update
// while this popup remains open, even if a runtime message was missed.
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (!changes) return;
  if (areaName === 'local' && changes.volumeResetAt) {
    applyStoppedVolumeResetToPopup();
  }
  if (areaName === 'local' && changes.volumeChangeHistory) {
    volumeChangeHistory = normalizeVolumeHistory(changes.volumeChangeHistory.newValue);
    renderVolumeHistory();
  }
  if (areaName === 'local' && changes.meterDisplayOffsetDb && !meterDisplayOffsetSlider?.matches(':active')) {
    const nextOffset = Number(changes.meterDisplayOffsetDb.newValue);
    meterDisplayOffsetDb = Number.isFinite(nextOffset) ? Math.max(-6, Math.min(6, Math.round(nextOffset * 2) / 2)) : 0;
    if (meterDisplayOffsetSlider) meterDisplayOffsetSlider.value = String(meterDisplayOffsetDb);
    if (meterDisplayOffsetValue) meterDisplayOffsetValue.textContent = `${meterDisplayOffsetDb.toFixed(1)} dB`;
    updateSpectrumLevelMeters();
  }
  if (areaName === 'session' && changes.smartSceneStatus) {
    smartSceneStatus = changes.smartSceneStatus.newValue || null;
    updateSmartSceneStatusUI();
  }
  if (areaName === 'local' && changes.smartScenesEnabled) {
    smartScenesEnabled = changes.smartScenesEnabled.newValue !== false;
    updateSmartSceneStatusUI();
  }
  if (areaName === 'session' && changes.mediaTrackMetadata) {
    acceptMediaTrackMetadata(changes.mediaTrackMetadata.newValue);
  }
  if (areaName !== 'session' || !changes.autoGenreStatus) return;
  const nextStatus = changes.autoGenreStatus.newValue;
  if (nextStatus) queueAutoGenreStatusUpdate(nextStatus);
});

// EN: Confirms that the current popup tab is the one being captured.
// RU: Проверяет, что именно текущая вкладка захватывает аудио.
// UK: Перевіряє, що саме поточна вкладка захоплює аудіо.
function currentTabHasCapture() {
  return extensionCaptureActive && Number.isInteger(currentTabId) && capturedTabId === currentTabId;
}

// EN: Synchronizes enable/disable buttons with current capture state and page support.
// RU: Синхронизирует кнопки включения/выключения с состоянием захвата и поддержкой страницы.
// UK: Синхронізує кнопки ввімкнення/вимкнення зі станом захоплення та підтримкою сторінки.
function updateCaptureButtons() {
  const activeHere = currentTabHasCapture();
  if (enableExtensionBtn) {
    enableExtensionBtn.disabled = !currentTabSupportsCapture || activeHere || captureTransitionInProgress;
    enableExtensionBtn.classList.toggle('active', activeHere);
    enableExtensionBtn.setAttribute('aria-pressed', String(activeHere));
    const enableCaption = enableExtensionBtn.querySelector('.header-action-label');
    if (enableCaption) enableCaption.textContent = t(activeHere ? 'headerEnabled' : 'headerEnable');
  }
  if (disableExtensionBtn) {
    disableExtensionBtn.disabled = !extensionCaptureActive || captureTransitionInProgress;
    disableExtensionBtn.classList.toggle('active', extensionCaptureActive && !activeHere);
    disableExtensionBtn.setAttribute('aria-pressed', String(extensionCaptureActive));
  }
  updateCaptureStatusIndicator();
}

// EN: Updates local UI state from the active capture tab ID.
// RU: Обновляет состояние интерфейса по ID вкладки активного захвата.
// UK: Оновлює стан інтерфейсу за ID вкладки активного захоплення.
function applyCaptureState(active, tabId = null) {
  extensionCaptureActive = active === true && Number.isInteger(tabId);
  capturedTabId = extensionCaptureActive ? tabId : null;
  const activeHere = currentTabHasCapture();
  updateCaptureButtons();
  setAudioControlsReady(activeHere);
  updateAdvancedAudioToolsCaptureState(activeHere);
  if (!activeHere) {
    setAudioCompareModeUI('processed');
    setMediaInactiveState();
    stopSpectrumRendering();
    acceptSpectrumMessage({ type: 'SPECTRUM_DATA', active: false, bins: [] });
  }
  updateMediaTransportAvailability();
  return activeHere;
}

// EN: Explains why capture is inactive or belongs to another tab.
// RU: Объясняет, почему захват не активен или выполняется в другой вкладке.
// UK: Пояснює, чому захоплення неактивне або виконується в іншій вкладці.
function showInactiveCaptureStatus() {
  if (!currentTabSupportsCapture) {
    showStatus(t('siteNotSupported'));
  } else if (extensionCaptureActive) {
    showStatus(t('captureActiveOtherTab'));
  } else {
    showStatus(t('extensionDisabled'));
  }
}

// EN: Displays current capture, transition, error, and source status in the status card.
// RU: Показывает в карточке статус захвата, перехода, ошибки и источника.
// UK: Показує в картці стан захоплення, переходу, помилки та джерела.
function updateCaptureStatusIndicator() {
  if (!captureStatusIndicator || !captureStatusTitle || !captureStatusDescription || !captureSourceBadge) return;
  captureStatusIndicator.hidden = !showCaptureStatusIndicator;
  if (!showCaptureStatusIndicator) return;

  const activeHere = currentTabHasCapture();
  let state;
  let titleKey;
  let descriptionKey;

  if (captureIndicatorError) {
    state = 'error';
    titleKey = 'captureStatusErrorTitle';
    descriptionKey = 'captureStatusErrorDescription';
  } else if (captureTransitionInProgress) {
    state = captureTransitionStatus === 'stopping' ? 'stopping' : 'starting';
    titleKey = state === 'stopping' ? 'captureStatusStoppingTitle' : 'captureStatusStartingTitle';
    descriptionKey = state === 'stopping' ? 'captureStatusStoppingDescription' : 'captureStatusStartingDescription';
  } else if (activeHere) {
    if (typeof shouldSampleSpectrum === 'function' && shouldSampleSpectrum()) {
      state = spectrumState.hasSignal ? 'active' : 'waiting';
      titleKey = spectrumState.hasSignal ? 'captureStatusActiveTitle' : 'captureStatusWaitingTitle';
      descriptionKey = spectrumState.hasSignal ? 'captureStatusSignalDescription' : 'captureStatusWaitingDescription';
    } else {
      state = 'active';
      titleKey = 'captureStatusActiveTitle';
      descriptionKey = 'captureStatusActiveDescription';
    }
  } else if (extensionCaptureActive) {
    state = 'other-tab';
    titleKey = 'captureStatusOtherTabTitle';
    descriptionKey = 'captureStatusOtherTabDescription';
  } else if (!currentTabSupportsCapture) {
    state = 'unsupported';
    titleKey = 'captureStatusUnsupportedTitle';
    descriptionKey = 'captureStatusUnsupportedDescription';
  } else {
    state = 'ready';
    titleKey = 'captureStatusReadyTitle';
    descriptionKey = 'captureStatusReadyDescription';
  }

  const sourceKey = extensionCaptureActive && !activeHere
    ? 'captureStatusSourceOtherTab' : getCaptureSourceTranslationKey();

  captureStatusIndicator.dataset.state = state;
  captureStatusTitle.textContent = t(titleKey);
  captureStatusDescription.textContent = t(descriptionKey);
  captureSourceBadge.textContent = t(sourceKey);
  captureStatusIndicator.setAttribute('aria-label', `${t(titleKey)}. ${t(descriptionKey)} ${t(sourceKey)}`);
}

// EN: Requests the optional page volume indicator after the capture has been authorized.
// RU: Запрашивает необязательный индикатор громкости на странице после разрешённого запуска захвата.
// UK: Запитує необов’язковий індикатор гучності на сторінці після дозволеного запуску захоплення.
async function injectPageIndicator(tabId) {
  // Keep the shared site policy available even when an older content script is already present.
  // This must run before content.js reads YouTube metadata.
  await chrome.scripting.executeScript({ target: { tabId }, files: ['shared/site-policy.js'] });
  // Inject only after an explicit Enable click, and only on supported media sites.
  const [injectionState] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => ({ indicator: Boolean(window.volumeControllerInjected), tracker: Boolean(window.volumeControllerTrackWatcherInjected) })
  });
  const state = injectionState && injectionState.result ? injectionState.result : { indicator: false, tracker: false };
  if (!state.indicator) {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['styles.css'] });
  }
  if (!state.indicator || !state.tracker) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  }
  // The popup only injects content code. The trusted background starts the
  // metadata watcher after capture ownership is committed, so its first snapshot
  // cannot be rejected as a pre-capture message.
}

// EN: Starts capture only for a supported current tab after an explicit user action.
// RU: Запускает захват только на поддерживаемой вкладке после явного действия пользователя.
// UK: Запускає захоплення лише на підтримуваній вкладці після явної дії користувача.
async function enableCaptureForCurrentTab() {
  if (!currentTabSupportsCapture || !Number.isInteger(currentTabId) || captureTransitionInProgress) {
    if (!currentTabSupportsCapture) showStatus(t('siteNotSupported'), true);
    return;
  }
  if (currentTabHasCapture()) return;

  captureIndicatorError = false;
  captureTransitionStatus = 'starting';
  captureTransitionInProgress = true;
  updateCaptureButtons();
  setAudioControlsReady(false);
  showStatus(t('extensionStarting'));
  try {
    try {
      await injectPageIndicator(currentTabId);
    } catch (injectionError) {
      // The indicator is optional; an injection failure must not prevent audio capture.
      console.debug('Volume indicator unavailable on this tab:', injectionError && injectionError.message ? injectionError.message : injectionError);
    }
    const result = await chrome.runtime.sendMessage({ type: 'START_CAPTURE', tabId: currentTabId });
    if (!result || result.success !== true) {
      captureIndicatorError = true;
      const detail = result && result.error ? localizeErrorDetail(result.error, result.errorCode || '') : t('captureStartError');
      showStatus(detail ? t('captureError', { detail }) : t('captureStartError'), true);
      const latest = await chrome.runtime.sendMessage({ type: 'GET_CAPTURE_STATUS' }).catch(() => null);
      applyCaptureState(Boolean(latest && latest.active), latest && latest.tabId);
      void runAdvancedAudioDiagnostics(true);
      return;
    }

    applyCaptureState(true, currentTabId);
    await refreshMediaPlaybackState();
    await persistVisualizerOptionsToBackground();
    const visualizerResult = await chrome.runtime.sendMessage({ type: 'VISUALIZER_CONTROL', enabled: shouldSampleSpectrum() });
    if (!visualizerResult || visualizerResult.success !== true) {
      console.warn('Audio capture started, but offscreen did not confirm visualizer activation.');
      acceptSpectrumMessage({ type: 'SPECTRUM_DATA', active: false, bins: [] });
      stopSpectrumRendering();
    } else {
      acceptSpectrumMessage({ type: 'SPECTRUM_DATA', active: true, bins: new Array(visualizerBands).fill(0) });
      if (shouldRenderFrequencySpectrum()) startSpectrumRendering();
    }

    showStatus(t('siteConnected', { site: t(getCaptureSourceTranslationKey()) }));
  } catch (error) {
    captureIndicatorError = true;
    const detail = error && error.message ? localizeErrorDetail(error.message, error.code || 'captureStartError') : t('captureStartError');
    showStatus(t('captureError', { detail }), true);
    const latest = await chrome.runtime.sendMessage({ type: 'GET_CAPTURE_STATUS' }).catch(() => null);
    applyCaptureState(Boolean(latest && latest.active), latest && latest.tabId);
  } finally {
    captureTransitionInProgress = false;
    captureTransitionStatus = null;
    updateCaptureButtons();
    setAudioControlsReady(currentTabHasCapture());
  }
}

// EN: Reflects the default 100% master volume after capture is disabled without changing mute or DSP preferences.
// RU: Отображает исходные 100% после выключения захвата, не меняя mute и параметры DSP.
// UK: Відображає початкові 100% після вимкнення захоплення, не змінюючи mute і параметри DSP.
function applyStoppedVolumeResetToPopup() {
  slider.value = '100';
  lastRecordedVolumePercent = 100;
  globalAudioSettings = { ...globalAudioSettings, volume: 1 };
  for (const key of SERVICE_PROFILE_KEYS) {
    if (serviceAudioProfiles[key]) serviceAudioProfiles[key] = { ...serviceAudioProfiles[key], volume: 1 };
  }
  updateUI(100);
  syncServiceProfileUI();
}

// EN: Stops capture and clears the page indicator, visualization, and active-tab state.
// RU: Останавливает захват и очищает индикатор страницы, визуализацию и состояние вкладки.
// UK: Зупиняє захоплення та очищає індикатор сторінки, візуалізацію й стан вкладки.
async function disableCapture() {
  if (!extensionCaptureActive || captureTransitionInProgress) return;
  captureIndicatorError = false;
  captureTransitionStatus = 'stopping';
  captureTransitionInProgress = true;
  updateCaptureButtons();
  showStatus(t('extensionStopping'));
  stopSpectrumRendering();
  try {
    const result = await chrome.runtime.sendMessage({ type: 'STOP_CAPTURE' });
    if (!result || result.success !== true) {
      captureIndicatorError = true;
      showStatus(t('captureStopError'), true);
      return;
    }
    await chrome.runtime.sendMessage({ type: 'VISUALIZER_CONTROL', enabled: false }).catch((error) => {
      console.debug('Capture stopped, but visualizer shutdown acknowledgement failed:', error?.message || error);
    });
    applyCaptureState(false, null);
    applyStoppedVolumeResetToPopup();
    showInactiveCaptureStatus();
  } catch (error) {
    captureIndicatorError = true;
    showStatus(t('captureStopError'), true);
  } finally {
    captureTransitionInProgress = false;
    captureTransitionStatus = null;
    updateCaptureButtons();
    setAudioControlsReady(currentTabHasCapture());
  }
}

window.addEventListener('resize', () => { resizeSpectrumCanvas(); resizeSpectrogramCanvas(); updateAbWaveformUI(); }, { passive: true });
document.addEventListener('visibilitychange', () => {
  syncNewYearCountdownDisplay();
  if (document.hidden) {
    stopSpectrumRendering();
    syncAbWaveformSampling(false);
  } else {
    void syncSpectrumSampling();
    syncAbWaveformSampling(currentTabHasCapture());
  }
});
window.addEventListener('pagehide', () => {
  if (newYearCountdownIntervalId !== null) { window.clearInterval(newYearCountdownIntervalId); newYearCountdownIntervalId = null; }
  window.clearInterval(mediaPlaybackPollTimer);
  window.clearInterval(visualizerHeartbeatTimer);
  window.clearInterval(scheduledThemeRefreshTimer);
  stopSpectrumRendering();
  if (visualizerViewportObserver) { visualizerViewportObserver.disconnect(); visualizerViewportObserver = null; }
  // Do not send a stale OFF command while a capture is being handed to the
  // dedicated Showcase tab. The new page reclaims sampling and heartbeats it.
  if (!preserveVisualizerSamplingOnPageHide) {
    chrome.runtime.sendMessage({ type: 'VISUALIZER_CONTROL', enabled: false }).catch(() => {});
    chrome.runtime.sendMessage({ type: 'AB_WAVEFORM_CONTROL', enabled: false }).catch(() => {});
    abWaveformSamplingEnabled = false;
  }
  if (showcasePreviewAnimationTimer !== null) window.clearInterval(showcasePreviewAnimationTimer);
  if (showcaseAbWaveformDemoTimer !== null) window.clearInterval(showcaseAbWaveformDemoTimer);
  showcasePreviewAnimationTimer = null;
  showcaseAbWaveformDemoTimer = null;
});

// EN: Bootstrap: load persisted preferences first, then translations/audio settings, and finally inspect capture state.
// RU: Инициализация: сначала загружаются сохранённые параметры, затем переводы/аудионастройки и только потом состояние захвата.
// UK: Ініціалізація: спочатку завантажуються збережені параметри, потім переклади/аудіоналаштування і лише тоді стан захоплення.
document.addEventListener('DOMContentLoaded', async () => {
  // Keep preferences in the callback scope: initialization after the try/catch
  // also uses them when storage loading fails and fallback UI is rendered.
  let savedPreferences = {};
  try {
    // Recover any interrupted multi-setting import before reading preferences.
    const pendingImportJournal = await chrome.storage.local.get('__vcpSettingsImportJournal').catch(() => ({}));
    const importJournal = pendingImportJournal.__vcpSettingsImportJournal;
    if (importJournal && importJournal.state === 'applying' && importJournal.snapshot && typeof importJournal.snapshot === 'object' && !Array.isArray(importJournal.snapshot)) {
      try {
        await restoreSettingsImportSnapshot(importJournal.snapshot);
        console.warn('Recovered the previous settings snapshot after an interrupted import.');
      } catch (recoveryError) {
        console.error('Could not recover the interrupted settings import; keeping the recovery journal:', recoveryError);
      }
    } else if (importJournal && importJournal.state === 'committed') {
      await chrome.storage.local.remove('__vcpSettingsImportJournal').catch(() => {});
    }
    // Load persisted UI preferences first, falling back to safe defaults.
    savedPreferences = await chrome.storage.local.get([
    'vcpCustomAudioProfiles', 'vcpSoundPresets', 'vcpActiveSoundPresetId', 'trackAudioProfiles',
      'uiMode', 'showUiModeSelector', 'uiModeSelectorExpanded', 'language', 'themeMode', 'themeDayStartTime', 'themeNightStartTime', 'gtaPalette', 'gtaPaletteVersion', 'rgbGlow', 'showScrollbar', 'gtaPaletteGalleryExpanded', 'autoAudioDefaultsVersion', 'quickSettingsExpanded', 'mainDashboardExpanded', 'activeAudioPreset', 'showMediaControls', 'mediaControlsExpanded', 'graphicEqEnabled', 'graphicEqAuto', 'graphicEqBands', 'advancedControlModes', 'parametricEqEnabled', 'parametricEqAuto', 'parametricEqMode', 'parametricEqBands', 'parametricEqPreampDb', 'protectionMode',
      'stereoWidth', 'crossfeedEnabled', 'crossfeedAmount', 'bassEnhancerEnabled', 'bassEnhancerAmount', 'spatialEnabled', 'spatialAmount',
      'visualizerStyle', 'visualizerPalette', 'holidayVisualizerModeEnabled', 'holidaySeasonalDefaultVersion', 'visualizerGtaThemeVersion', 'visualizerGlowEnabled', 'visualizerPeakHoldEnabled', 'spectrogramGridEnabled', 'spectrogramSmoothingEnabled', 'spectrogramGlowEnabled', 'visualizerMeterVisibility',
      'visualizerSensitivity', 'visualizerBands', 'spectrogramPalette', 'spectrogramDuration', 'visualizerAnimationEnabled',
      'deviceTuningMode', 'deviceTuningProfile', 'deviceTuningStrength', 'deviceCalibrationProfile', 'deviceCalibrationTargetCurve', 'voiceDeEsserEnabled', 'voiceCompressionEnabled', 'voiceDetectorEnabled', 'voiceDynamicsMode', 'voiceDeEsserAmount', 'voiceCompressionAmount', 'voiceDetectorSensitivity', 'voiceDynamicsSettingsVersion', 'audioOutputDevice', 'audioDeviceProfiles', 'bassToneMode', 'voiceToneMode',
      'showFrequencyVisualizer', 'showSpectrogram', 'showVisualizerEffectButtons', 'showSpectrogramEffectButtons', 'showBassBoostPanel', 'showVoiceBoostPanel', 'hideInactiveEffects', 'showBoostModeValueLabels', 'showBassBoostModeStatus', 'showVoiceBoostModeStatus', 'showClippingWarning', 'showLimiterOffWarning', 'showAllMessages', 'showCaptureStatusIndicator', 'screenshotToolsEnabled', 'showQuickSettings', 'autoGenreEnabled', 'autoGenreBassManualOverride', 'autoGenreVoiceManualOverride', 'genreParameterModeVersion', 'smartScenesEnabled', 'energySavingEnabled', 'energySavingMode', 'youtubeAudioProfile', 'youtubeMusicAudioProfile', 'spotifyAudioProfile', 'soundcloudAudioProfile', 'tiktokAudioProfile', 'twitchAudioProfile', 'kickAudioProfile', 'audioQualityHistory', 'recentSettingsChanges', 'favoriteSettingIds', 'settingsFavoritesOnly', 'meterDisplayOffsetDb', 'volumeChangeHistory', 'processedOutputBoostDb', 'processedOutputBoostMode'
    ]);
    const needsAutoAudioDefaultsMigration = savedPreferences.autoAudioDefaultsVersion !== AUTO_AUDIO_DEFAULTS_VERSION;
    trackProfileStore = VCPTrackProfiles.normalizeStore(savedPreferences.trackAudioProfiles);
    updateTrackProfileCardUI();
    const sessionStatus = await chrome.storage.session.get(['autoGenreStatus', 'smartSceneStatus', 'mediaTrackMetadata']).catch(() => ({}));
    if (sessionStatus && sessionStatus.autoGenreStatus) savedPreferences.autoGenreStatus = sessionStatus.autoGenreStatus;
    if (sessionStatus && sessionStatus.smartSceneStatus) savedPreferences.smartSceneStatus = sessionStatus.smartSceneStatus;
    if (sessionStatus && sessionStatus.mediaTrackMetadata) acceptMediaTrackMetadata(sessionStatus.mediaTrackMetadata);
    recentSettingsChanges = Array.isArray(savedPreferences.recentSettingsChanges)
      ? savedPreferences.recentSettingsChanges.filter((item) => item && typeof item.id === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,100}$/.test(item.id) &&
          typeof item.category === 'string' && typeof item.label === 'string' && item.label.length <= 100 &&
          Number.isFinite(item.changedAt)).slice(0, 8)
      : [];
    renderRecentSettingsChanges();
    favoriteSettingIds = typeof VCPRuntimeResilience !== 'undefined' ? VCPRuntimeResilience.normalizeFavoriteSettingIds(savedPreferences.favoriteSettingIds) : [];
    settingsFavoritesOnly = savedPreferences.settingsFavoritesOnly === true;
    installSettingsFavoriteControls();
    observeVisualizerViewport();
    meterDisplayOffsetDb = Number.isFinite(savedPreferences.meterDisplayOffsetDb) ? Math.max(-6, Math.min(6, Math.round(savedPreferences.meterDisplayOffsetDb * 2) / 2)) : 0;
    if (meterDisplayOffsetSlider) meterDisplayOffsetSlider.value = String(meterDisplayOffsetDb);
    if (meterDisplayOffsetValue) meterDisplayOffsetValue.textContent = `${meterDisplayOffsetDb.toFixed(1)} dB`;
    volumeChangeHistory = normalizeVolumeHistory(savedPreferences.volumeChangeHistory);
    volumeHistoryReady = true;
    renderVolumeHistory();
    uiMode = VCPUiModes.normalizeMode(savedPreferences.uiMode);
    showUiModeSelector = VCPUiModeSelectorPreference.normalize(savedPreferences.showUiModeSelector);
    uiModeSelectorExpanded = VCPUiModeSelectorPreference.normalizeExpanded(savedPreferences.uiModeSelectorExpanded);
    language = ['ru', 'en', 'uk'].includes(savedPreferences.language) ? savedPreferences.language : getDefaultUiLanguage();
    themeMode = ['dark', 'light', 'system', 'schedule'].includes(savedPreferences.themeMode) ? savedPreferences.themeMode : 'system';
    themeDayStartTime = isValidThemeTime(savedPreferences.themeDayStartTime) ? savedPreferences.themeDayStartTime : '07:00';
    themeNightStartTime = isValidThemeTime(savedPreferences.themeNightStartTime) && savedPreferences.themeNightStartTime !== themeDayStartTime ? savedPreferences.themeNightStartTime : '19:00';
    gtaPalette = normalizeStoredGtaPaletteId(savedPreferences.gtaPalette, savedPreferences.gtaPaletteVersion);
    rgbGlowEnabled = typeof savedPreferences.rgbGlow === 'boolean' ? savedPreferences.rgbGlow : true;
    showScrollbar = typeof savedPreferences.showScrollbar === 'boolean' ? savedPreferences.showScrollbar : true;
    gtaPaletteGalleryExpanded = needsAutoAudioDefaultsMigration ? false : (typeof savedPreferences.gtaPaletteGalleryExpanded === 'boolean' ? savedPreferences.gtaPaletteGalleryExpanded : false);
    visualizerStyle = VISUALIZER_STYLES.includes(savedPreferences.visualizerStyle) ? savedPreferences.visualizerStyle : 'bars';
    const needsVisualizerGtaThemeMigration = savedPreferences.visualizerGtaThemeVersion !== VISUALIZER_GTA_THEME_VERSION;
    const legacyHolidayPaletteSelected = savedPreferences.visualizerPalette === 'holiday2027' || savedPreferences.spectrogramPalette === 'holiday2027';
    const needsHolidayDefaultMigration = savedPreferences.holidaySeasonalDefaultVersion !== HOLIDAY_SEASONAL_DEFAULT_VERSION;
    // Seasonal decorations are opt-in. This one-time migration turns off the old auto-enabled state,
    // while subsequent explicit user choices are preserved between popup launches.
    holidayVisualizerModeEnabled = needsHolidayDefaultMigration
      ? false
      : (typeof savedPreferences.holidayVisualizerModeEnabled === 'boolean' ? savedPreferences.holidayVisualizerModeEnabled : false);
    const storedVisualizerPalette = SPECTROGRAM_PALETTES.includes(savedPreferences.visualizerPalette) ? savedPreferences.visualizerPalette : 'gta';
    visualizerPaletteMode = needsVisualizerGtaThemeMigration && storedVisualizerPalette === 'neon' ? 'gta' : storedVisualizerPalette;
    visualizerGlowEnabled = savedPreferences.visualizerGlowEnabled !== false;
    visualizerPeakHoldEnabled = savedPreferences.visualizerPeakHoldEnabled !== false;
    visualizerMeterVisibility = normalizeVisualizerMeterVisibility(savedPreferences.visualizerMeterVisibility);
    spectrogramGridEnabled = savedPreferences.spectrogramGridEnabled !== false;
    spectrogramSmoothingEnabled = savedPreferences.spectrogramSmoothingEnabled !== false;
    spectrogramGlowEnabled = savedPreferences.spectrogramGlowEnabled !== false;
    visualizerSensitivity = Number.isInteger(savedPreferences.visualizerSensitivity) && savedPreferences.visualizerSensitivity >= 50 && savedPreferences.visualizerSensitivity <= 200 && savedPreferences.visualizerSensitivity % 25 === 0 ? savedPreferences.visualizerSensitivity : 100;
    savedVisualizerSensitivity = visualizerSensitivity;
    visualizerBands = VISUALIZER_BAND_OPTIONS.includes(savedPreferences.visualizerBands) ? savedPreferences.visualizerBands : 48;
    const storedSpectrogramPalette = SPECTROGRAM_PALETTES.includes(savedPreferences.spectrogramPalette) ? savedPreferences.spectrogramPalette : 'gta';
    spectrogramPaletteMode = needsVisualizerGtaThemeMigration && storedSpectrogramPalette === 'neon' ? 'gta' : storedSpectrogramPalette;
    spectrogramDuration = SPECTROGRAM_DURATIONS.includes(savedPreferences.spectrogramDuration) ? savedPreferences.spectrogramDuration : 4;
    visualizerAnimationEnabled = savedPreferences.visualizerAnimationEnabled !== false;
    deviceTuningMode = needsAutoAudioDefaultsMigration ? 'auto' : (['auto', 'headphones', 'speakers', 'neutral', 'custom'].includes(savedPreferences.deviceTuningMode) ? savedPreferences.deviceTuningMode : 'auto');
    deviceTuningProfile = ['neutral', 'headphones', 'speakers', 'custom'].includes(savedPreferences.deviceTuningProfile) ? savedPreferences.deviceTuningProfile : 'neutral';
    deviceCalibrationProfile = VCPDeviceCalibration.normalizeProfile(savedPreferences.deviceCalibrationProfile);
    bassToneMode = VCPProAudioVoicing.isBassMode(savedPreferences.bassToneMode) ? savedPreferences.bassToneMode : 'balanced';
    voiceToneMode = VCPProAudioVoicing.isVoiceMode(savedPreferences.voiceToneMode) ? savedPreferences.voiceToneMode : 'natural';
    const voiceDynamicsMigrationNeeded = savedPreferences.voiceDynamicsSettingsVersion !== 2;
    const hasLegacyFactoryDynamics =
      (savedPreferences.voiceDeEsserAmount === 100 && savedPreferences.voiceCompressionAmount === 100 && savedPreferences.voiceDetectorSensitivity === 100) ||
      (savedPreferences.voiceDeEsserAmount === 42 && savedPreferences.voiceCompressionAmount === 35 && savedPreferences.voiceDetectorSensitivity === 60);
    voiceDeEsserEnabled = typeof savedPreferences.voiceDeEsserEnabled === 'boolean' ? savedPreferences.voiceDeEsserEnabled : true;
    voiceCompressionEnabled = typeof savedPreferences.voiceCompressionEnabled === 'boolean' ? savedPreferences.voiceCompressionEnabled : true;
    voiceDetectorEnabled = typeof savedPreferences.voiceDetectorEnabled === 'boolean' ? savedPreferences.voiceDetectorEnabled : true;
    voiceDynamicsMode = needsAutoAudioDefaultsMigration ? 'auto' : (savedPreferences.voiceDynamicsMode === 'manual' ? 'manual' : 'auto');
    voiceDeEsserAmount = Number.isInteger(savedPreferences.voiceDeEsserAmount) && savedPreferences.voiceDeEsserAmount >= 0 && savedPreferences.voiceDeEsserAmount <= 100
      ? (voiceDynamicsMigrationNeeded && hasLegacyFactoryDynamics ? 50 : savedPreferences.voiceDeEsserAmount) : 50;
    voiceCompressionAmount = Number.isInteger(savedPreferences.voiceCompressionAmount) && savedPreferences.voiceCompressionAmount >= 0 && savedPreferences.voiceCompressionAmount <= 100
      ? (voiceDynamicsMigrationNeeded && hasLegacyFactoryDynamics ? 40 : savedPreferences.voiceCompressionAmount) : 40;
    voiceDetectorSensitivity = Number.isInteger(savedPreferences.voiceDetectorSensitivity) && savedPreferences.voiceDetectorSensitivity >= 0 && savedPreferences.voiceDetectorSensitivity <= 100
      ? (voiceDynamicsMigrationNeeded && hasLegacyFactoryDynamics ? 100 : savedPreferences.voiceDetectorSensitivity) : 100;
    deviceCalibrationTargetCurve = ['flat', 'warm', 'bright'].includes(savedPreferences.deviceCalibrationTargetCurve) ? savedPreferences.deviceCalibrationTargetCurve : 'flat';
    audioOutputDevice = VCPAudioDeviceProfiles.normalizeSelectedOutput(savedPreferences.audioOutputDevice);
    audioDeviceProfiles = VCPAudioDeviceProfiles.normalizeProfileStore(savedPreferences.audioDeviceProfiles, 16);
    deviceTuningStrength = Number.isInteger(savedPreferences.deviceTuningStrength) && savedPreferences.deviceTuningStrength >= 0 && savedPreferences.deviceTuningStrength <= 100 ? savedPreferences.deviceTuningStrength : 50;
    showFrequencyVisualizer = savedPreferences.showFrequencyVisualizer !== false;
    showSpectrogram = savedPreferences.showSpectrogram !== false;
    showVisualizerEffectButtons = savedPreferences.showVisualizerEffectButtons !== false;
    showSpectrogramEffectButtons = savedPreferences.showSpectrogramEffectButtons !== false;
    showBassBoostPanel = savedPreferences.showBassBoostPanel !== false;
    showVoiceBoostPanel = savedPreferences.showVoiceBoostPanel !== false;
    hideInactiveEffects = savedPreferences.hideInactiveEffects === true;
    showBoostModeValueLabels = true;
    showBassBoostModeStatus = savedPreferences.showBassBoostModeStatus !== false;
    showVoiceBoostModeStatus = savedPreferences.showVoiceBoostModeStatus !== false;
    showClippingWarning = savedPreferences.showClippingWarning !== false;
    showLimiterOffWarning = savedPreferences.showLimiterOffWarning === true;
    showAllMessages = savedPreferences.showAllMessages !== false;
    showCaptureStatusIndicator = savedPreferences.showCaptureStatusIndicator !== false;
    screenshotToolsEnabled = VCPScreenshotToolsPreference.normalize(savedPreferences.screenshotToolsEnabled);
    showQuickSettings = savedPreferences.showQuickSettings !== false;
    quickSettingsExpanded = savedPreferences.quickSettingsExpanded === true;
    mainDashboardExpanded = savedPreferences.mainDashboardExpanded !== false;
    updateMainDashboardExpandedUI();
    showMediaControls = savedPreferences.showMediaControls !== false;
    mediaControlsExpanded = savedPreferences.mediaControlsExpanded !== false;
    graphicEqEnabled = savedPreferences.graphicEqEnabled !== false;
    graphicEqAuto = needsAutoAudioDefaultsMigration ? true : (typeof savedPreferences.graphicEqAuto === 'boolean' ? savedPreferences.graphicEqAuto : true);
    graphicEqBands = Array.isArray(savedPreferences.graphicEqBands) && savedPreferences.graphicEqBands.length === 5 && savedPreferences.graphicEqBands.every((value) => Number.isInteger(value) && value >= -12 && value <= 12)
      ? [...savedPreferences.graphicEqBands] : [0, 0, 0, 0, 0];
    parametricEqEnabled = savedPreferences.parametricEqEnabled !== false;
    parametricEqAuto = needsAutoAudioDefaultsMigration ? true : savedPreferences.parametricEqAuto !== false;
    parametricEqMode = VCPParametricEq.isValidMode(savedPreferences.parametricEqMode) ? savedPreferences.parametricEqMode : '20';
    parametricEqBands = VCPParametricEq.normalizeBands(savedPreferences.parametricEqBands);
    parametricEqPreampDb = Number.isFinite(savedPreferences.parametricEqPreampDb) ? Math.max(-12, Math.min(6, Math.round(savedPreferences.parametricEqPreampDb * 2) / 2)) : 0;
    protectionMode = ['transparent', 'balanced', 'strong'].includes(savedPreferences.protectionMode) ? savedPreferences.protectionMode : 'balanced';
    stereoWidth = Number.isInteger(savedPreferences.stereoWidth) ? Math.max(0, Math.min(150, savedPreferences.stereoWidth)) : 100;
    crossfeedEnabled = savedPreferences.crossfeedEnabled === true;
    crossfeedAmount = Number.isInteger(savedPreferences.crossfeedAmount) ? Math.max(0, Math.min(100, savedPreferences.crossfeedAmount)) : 30;
    bassEnhancerEnabled = savedPreferences.bassEnhancerEnabled === true;
    bassEnhancerAmount = Number.isInteger(savedPreferences.bassEnhancerAmount) ? Math.max(0, Math.min(100, savedPreferences.bassEnhancerAmount)) : 25;
    spatialEnabled = savedPreferences.spatialEnabled === true;
    spatialAmount = Number.isInteger(savedPreferences.spatialAmount) ? Math.max(0, Math.min(100, savedPreferences.spatialAmount)) : 20;
    autoGenreEnabled = typeof savedPreferences.autoGenreEnabled === 'boolean' ? savedPreferences.autoGenreEnabled : true;
    smartScenesEnabled = savedPreferences.smartScenesEnabled !== false;
    smartSceneStatus = savedPreferences.smartSceneStatus || null;
    updateSmartSceneStatusUI();
    serviceAudioProfileConfigured = Object.fromEntries(SERVICE_PROFILE_KEYS.map((key) => [key, isValidServiceAudioProfile(savedPreferences[SERVICE_PROFILE_STORAGE_KEYS[key]])]));
    serviceAudioProfiles = normalizeServiceAudioProfiles(savedPreferences);
    audioQualityHistory = Array.isArray(savedPreferences.audioQualityHistory) ? normalizeAudioQualityHistory(savedPreferences.audioQualityHistory) : [];
    renderAudioQualityHistory();
    // One-time migration: previous builds stored mode bits inside transient genre status,
    // which could be stale after a track change/reopen. Start this version in AUTO, then
    // persist later user-selected modes independently from runtime status messages.
    const needsGenreModeMigration = savedPreferences.genreParameterModeVersion !== GENRE_PARAMETER_MODE_VERSION;
    autoGenreBassManualOverride = needsGenreModeMigration ? false : savedPreferences.autoGenreBassManualOverride === true;
    autoGenreVoiceManualOverride = needsGenreModeMigration ? false : savedPreferences.autoGenreVoiceManualOverride === true;
    globalAudioSettings.bassToneMode = bassToneMode;
    globalAudioSettings.voiceToneMode = voiceToneMode;
    globalAudioSettings.voiceDeEsserEnabled = voiceDeEsserEnabled;
    globalAudioSettings.voiceCompressionEnabled = voiceCompressionEnabled;
    globalAudioSettings.voiceDetectorEnabled = voiceDetectorEnabled;
    globalAudioSettings.voiceDynamicsMode = voiceDynamicsMode;
    globalAudioSettings.voiceDeEsserAmount = voiceDeEsserAmount;
    globalAudioSettings.voiceCompressionAmount = voiceCompressionAmount;
    globalAudioSettings.voiceDetectorSensitivity = voiceDetectorSensitivity;
    globalAudioSettings.advancedControlModes = VCPManualAutoControls.normalize(advancedControlModes);
    if (needsGenreModeMigration) {
      await writeLocalSettings({
        autoGenreBassManualOverride: false,
        autoGenreVoiceManualOverride: false,
        genreParameterModeVersion: GENRE_PARAMETER_MODE_VERSION
      });
    }
    if (voiceDynamicsMigrationNeeded) {
      await writeLocalSettings({
        voiceDeEsserEnabled, voiceCompressionEnabled, voiceDetectorEnabled, voiceDynamicsMode,
        voiceDeEsserAmount, voiceCompressionAmount, voiceDetectorSensitivity,
        voiceDynamicsSettingsVersion: 2
      });
    }
    if (savedPreferences.autoGenreStatus && typeof savedPreferences.autoGenreStatus === 'object') {
      autoGenreStatus = {
        ...autoGenreStatus,
        ...savedPreferences.autoGenreStatus,
        bassManualOverride: autoGenreBassManualOverride,
        voiceManualOverride: autoGenreVoiceManualOverride
      };
    } else {
      autoGenreStatus.bassManualOverride = autoGenreBassManualOverride;
      autoGenreStatus.voiceManualOverride = autoGenreVoiceManualOverride;
    }
    energySavingEnabled = savedPreferences.energySavingEnabled !== false;
    energySavingMode = ENERGY_SAVING_MODES.includes(savedPreferences.energySavingMode) ? savedPreferences.energySavingMode : 'balanced';
    const newDefaultPreferences = {};
    if (needsHolidayDefaultMigration || typeof savedPreferences.holidayVisualizerModeEnabled !== 'boolean') {
      newDefaultPreferences.holidayVisualizerModeEnabled = false;
    }
    if (needsHolidayDefaultMigration) newDefaultPreferences.holidaySeasonalDefaultVersion = HOLIDAY_SEASONAL_DEFAULT_VERSION;
    if (legacyHolidayPaletteSelected) {
      newDefaultPreferences.visualizerPalette = visualizerPaletteMode;
      newDefaultPreferences.spectrogramPalette = spectrogramPaletteMode;
    }
    const hasAdvancedControlModes = VCPManualAutoControls.isValid(savedPreferences.advancedControlModes);
    const legacyCalibrationMode = ['headphones', 'speakers', 'neutral', 'custom'].includes(savedPreferences.deviceTuningMode) ? 'manual' : 'auto';
    advancedControlModes = VCPManualAutoControls.normalize(hasAdvancedControlModes
      ? savedPreferences.advancedControlModes
      : { ...VCPManualAutoControls.DEFAULTS, deviceCalibrationMode: legacyCalibrationMode,
          deviceCalibrationManualProfile: legacyCalibrationMode === 'manual' ? savedPreferences.deviceTuningMode : 'neutral' });
    const needsSpatialModePreferenceMigration = Boolean(savedPreferences.advancedControlModes) &&
      (typeof savedPreferences.advancedControlModes.spatialEffectsModeCustomized !== 'boolean' ||
       savedPreferences.advancedControlModes.spatialEffectsMode !== advancedControlModes.spatialEffectsMode);
    if (!hasAdvancedControlModes || needsSpatialModePreferenceMigration) newDefaultPreferences.advancedControlModes = advancedControlModes;
    if (!['simple', 'advanced', 'pro'].includes(savedPreferences.uiMode)) newDefaultPreferences.uiMode = 'simple';
    if (!['dark', 'light', 'system', 'schedule'].includes(savedPreferences.themeMode)) newDefaultPreferences.themeMode = 'system';
    if (!isValidThemeTime(savedPreferences.themeDayStartTime)) newDefaultPreferences.themeDayStartTime = '07:00';
    if (!isValidThemeTime(savedPreferences.themeNightStartTime) || savedPreferences.themeNightStartTime === themeDayStartTime) newDefaultPreferences.themeNightStartTime = '19:00';
    if (typeof savedPreferences.showUiModeSelector !== 'boolean') newDefaultPreferences.showUiModeSelector = true;
    if (typeof savedPreferences.uiModeSelectorExpanded !== 'boolean') newDefaultPreferences.uiModeSelectorExpanded = true;
    if (needsVisualizerGtaThemeMigration) {
      newDefaultPreferences.visualizerGtaThemeVersion = VISUALIZER_GTA_THEME_VERSION;
      if (storedVisualizerPalette !== visualizerPaletteMode) newDefaultPreferences.visualizerPalette = visualizerPaletteMode;
      if (storedSpectrogramPalette !== spectrogramPaletteMode) newDefaultPreferences.spectrogramPalette = spectrogramPaletteMode;
    }
    if (typeof savedPreferences.rgbGlow !== 'boolean') newDefaultPreferences.rgbGlow = true;
    if (typeof savedPreferences.screenshotToolsEnabled !== 'boolean') newDefaultPreferences.screenshotToolsEnabled = false;
    if (typeof savedPreferences.energySavingEnabled !== 'boolean') newDefaultPreferences.energySavingEnabled = true;
    if (typeof savedPreferences.gtaPaletteGalleryExpanded !== 'boolean') newDefaultPreferences.gtaPaletteGalleryExpanded = false;
    if (typeof savedPreferences.quickSettingsExpanded !== 'boolean') newDefaultPreferences.quickSettingsExpanded = false;
    if (typeof savedPreferences.mainDashboardExpanded !== 'boolean') newDefaultPreferences.mainDashboardExpanded = true;
    if (typeof savedPreferences.showMediaControls !== 'boolean') newDefaultPreferences.showMediaControls = true;
    if (typeof savedPreferences.mediaControlsExpanded !== 'boolean') newDefaultPreferences.mediaControlsExpanded = true;
    if (typeof savedPreferences.graphicEqEnabled !== 'boolean') newDefaultPreferences.graphicEqEnabled = true;
    if (typeof savedPreferences.graphicEqAuto !== 'boolean') newDefaultPreferences.graphicEqAuto = true;
    if (!Array.isArray(savedPreferences.graphicEqBands) || savedPreferences.graphicEqBands.length !== 5 || !savedPreferences.graphicEqBands.every((value) => Number.isInteger(value) && value >= -12 && value <= 12)) newDefaultPreferences.graphicEqBands = [0, 0, 0, 0, 0];
    if (typeof savedPreferences.parametricEqEnabled !== 'boolean') newDefaultPreferences.parametricEqEnabled = true;
    if (typeof savedPreferences.parametricEqAuto !== 'boolean') newDefaultPreferences.parametricEqAuto = true;
    if (!['auto', 'headphones', 'speakers', 'neutral', 'custom'].includes(savedPreferences.deviceTuningMode)) newDefaultPreferences.deviceTuningMode = 'auto';
    if (!['neutral', 'headphones', 'speakers', 'custom'].includes(savedPreferences.deviceTuningProfile)) newDefaultPreferences.deviceTuningProfile = 'neutral';
    if (savedPreferences.deviceCalibrationProfile && !VCPDeviceCalibration.isValidProfile(savedPreferences.deviceCalibrationProfile)) newDefaultPreferences.deviceCalibrationProfile = null;
    if (!VCPProAudioVoicing.isBassMode(savedPreferences.bassToneMode)) newDefaultPreferences.bassToneMode = 'balanced';
    if (!VCPProAudioVoicing.isVoiceMode(savedPreferences.voiceToneMode)) newDefaultPreferences.voiceToneMode = 'natural';
    if (typeof savedPreferences.voiceDeEsserEnabled !== 'boolean') newDefaultPreferences.voiceDeEsserEnabled = true;
    if (typeof savedPreferences.voiceCompressionEnabled !== 'boolean') newDefaultPreferences.voiceCompressionEnabled = true;
    if (typeof savedPreferences.voiceDetectorEnabled !== 'boolean') newDefaultPreferences.voiceDetectorEnabled = true;
    if (!['auto', 'manual'].includes(savedPreferences.voiceDynamicsMode)) newDefaultPreferences.voiceDynamicsMode = 'auto';
    if (!Number.isInteger(savedPreferences.voiceDeEsserAmount) || savedPreferences.voiceDeEsserAmount < 0 || savedPreferences.voiceDeEsserAmount > 100) newDefaultPreferences.voiceDeEsserAmount = 50;
    if (!Number.isInteger(savedPreferences.voiceCompressionAmount) || savedPreferences.voiceCompressionAmount < 0 || savedPreferences.voiceCompressionAmount > 100) newDefaultPreferences.voiceCompressionAmount = 40;
    if (!Number.isInteger(savedPreferences.voiceDetectorSensitivity) || savedPreferences.voiceDetectorSensitivity < 0 || savedPreferences.voiceDetectorSensitivity > 100) newDefaultPreferences.voiceDetectorSensitivity = 100;
    if (savedPreferences.voiceDynamicsSettingsVersion !== 2) newDefaultPreferences.voiceDynamicsSettingsVersion = 2;
    if (!['flat', 'warm', 'bright'].includes(savedPreferences.deviceCalibrationTargetCurve)) newDefaultPreferences.deviceCalibrationTargetCurve = 'flat';
    if (!Number.isInteger(savedPreferences.deviceTuningStrength) || savedPreferences.deviceTuningStrength < 0 || savedPreferences.deviceTuningStrength > 100) newDefaultPreferences.deviceTuningStrength = 50;
    if (!VCPParametricEq.isValidMode(savedPreferences.parametricEqMode)) newDefaultPreferences.parametricEqMode = '20';
    if (!VCPParametricEq.isValidBands(savedPreferences.parametricEqBands)) newDefaultPreferences.parametricEqBands = VCPParametricEq.createDefaultBands();
    if (!Number.isFinite(savedPreferences.parametricEqPreampDb) || savedPreferences.parametricEqPreampDb < -12 || savedPreferences.parametricEqPreampDb > 6 || Math.round(savedPreferences.parametricEqPreampDb * 2) !== savedPreferences.parametricEqPreampDb * 2) newDefaultPreferences.parametricEqPreampDb = 0;
    if (!['transparent', 'balanced', 'strong'].includes(savedPreferences.protectionMode)) newDefaultPreferences.protectionMode = 'balanced';
    if (!Number.isInteger(savedPreferences.stereoWidth) || savedPreferences.stereoWidth < 0 || savedPreferences.stereoWidth > 150) newDefaultPreferences.stereoWidth = 100;
    if (typeof savedPreferences.crossfeedEnabled !== 'boolean') newDefaultPreferences.crossfeedEnabled = false;
    if (!Number.isInteger(savedPreferences.crossfeedAmount) || savedPreferences.crossfeedAmount < 0 || savedPreferences.crossfeedAmount > 100) newDefaultPreferences.crossfeedAmount = 30;
    if (typeof savedPreferences.bassEnhancerEnabled !== 'boolean') newDefaultPreferences.bassEnhancerEnabled = false;
    if (!Number.isInteger(savedPreferences.bassEnhancerAmount) || savedPreferences.bassEnhancerAmount < 0 || savedPreferences.bassEnhancerAmount > 100) newDefaultPreferences.bassEnhancerAmount = 25;
    if (typeof savedPreferences.spatialEnabled !== 'boolean') newDefaultPreferences.spatialEnabled = false;
    if (!Number.isInteger(savedPreferences.spatialAmount) || savedPreferences.spatialAmount < 0 || savedPreferences.spatialAmount > 100) newDefaultPreferences.spatialAmount = 20;
    if (savedPreferences.gtaPaletteVersion !== GTA6_PALETTE_VERSION || savedPreferences.gtaPalette !== gtaPalette) {
      newDefaultPreferences.gtaPalette = gtaPalette;
      newDefaultPreferences.gtaPaletteVersion = GTA6_PALETTE_VERSION;
    }
    if (typeof savedPreferences.autoGenreEnabled !== 'boolean') newDefaultPreferences.autoGenreEnabled = true;
    if (typeof savedPreferences.smartScenesEnabled !== 'boolean') newDefaultPreferences.smartScenesEnabled = true;
    const storedProcessedOutputBoostDb = savedPreferences.processedOutputBoostDb;
    const validProcessedOutputBoostDb = typeof storedProcessedOutputBoostDb === 'number' && Number.isFinite(storedProcessedOutputBoostDb) &&
      storedProcessedOutputBoostDb >= 0 && storedProcessedOutputBoostDb <= MAX_PROCESSED_OUTPUT_BOOST_DB &&
      Math.round(storedProcessedOutputBoostDb * 2) === storedProcessedOutputBoostDb * 2;
    processedOutputBoostDb = validProcessedOutputBoostDb ? storedProcessedOutputBoostDb : DEFAULT_PROCESSED_OUTPUT_BOOST_DB;
    if (!validProcessedOutputBoostDb) newDefaultPreferences.processedOutputBoostDb = processedOutputBoostDb;
    processedOutputBoostMode = needsAutoAudioDefaultsMigration ? 'auto' : (savedPreferences.processedOutputBoostMode === 'manual' ? 'manual' : 'auto');
    if (!['auto', 'manual'].includes(savedPreferences.processedOutputBoostMode)) newDefaultPreferences.processedOutputBoostMode = processedOutputBoostMode;

    if (needsAutoAudioDefaultsMigration) {
      // Respect the user's request for automatic tuning across the general settings.
      // Manual remains available as an explicit choice after this one-time migration.
      const normalizedModes = VCPManualAutoControls.normalize(advancedControlModes);
      advancedControlModes = VCPManualAutoControls.normalize({
        ...normalizedModes,
        compressorMode: 'auto',
        peakLimiterMode: 'auto',
        deviceCalibrationMode: 'auto',
        spatialEffectsMode: 'auto',
        spatialEffectsModeCustomized: true,
        loudnessNormalizationMode: 'auto'
      });
      graphicEqAuto = true;
      parametricEqAuto = true;
      voiceDynamicsMode = 'auto';
      deviceTuningMode = 'auto';
      deviceTuningProfile = VCPAudioDeviceProfiles.classifyOutputLabel(audioOutputDevice.label);
      processedOutputBoostMode = 'auto';
      gtaPaletteGalleryExpanded = false;
      autoGenreBassManualOverride = false;
      autoGenreVoiceManualOverride = false;

      // Convert remembered per-output modes to AUTO while retaining device labels,
      // calibration data and strength values for a future explicit Manual selection.
      audioDeviceProfiles = VCPAudioDeviceProfiles.normalizeProfileStore(Object.fromEntries(
        Object.entries(audioDeviceProfiles).map(([deviceId, profile]) => [deviceId, {
          ...profile,
          mode: 'auto',
          profile: VCPAudioDeviceProfiles.classifyOutputLabel(profile.label)
        }])
      ), 16);

      // New and existing per-track profiles should not silently switch the global
      // controls back to Manual when a profile is recalled. Preserve their numeric
      // curves and strengths so Manual can still be selected later.
      trackProfileStore = VCPTrackProfiles.normalizeStore(trackProfileStore.map((entry) => ({
        ...entry,
        settings: {
          ...entry.settings,
          graphicEqAuto: true,
          parametricEqAuto: true,
          voiceDynamicsMode: 'auto',
          processedOutputBoostMode: 'auto',
          deviceTuningMode: 'auto',
          bassBoostMode: 'auto',
          voiceBoostMode: 'auto',
          advancedControlModes: VCPManualAutoControls.normalize({
            ...entry.settings.advancedControlModes,
            compressorMode: 'auto',
            peakLimiterMode: 'auto',
            deviceCalibrationMode: 'auto',
            spatialEffectsMode: 'auto',
            spatialEffectsModeCustomized: true,
            loudnessNormalizationMode: 'auto'
          })
        }
      })));

      Object.assign(newDefaultPreferences, {
        autoAudioDefaultsVersion: AUTO_AUDIO_DEFAULTS_VERSION,
        gtaPaletteGalleryExpanded: false,
        graphicEqAuto: true,
        parametricEqAuto: true,
        voiceDynamicsMode: 'auto',
        advancedControlModes,
        deviceTuningMode: 'auto',
        deviceTuningProfile,
        audioDeviceProfiles,
        processedOutputBoostMode: 'auto',
        autoGenreBassManualOverride: false,
        autoGenreVoiceManualOverride: false,
        trackAudioProfiles: trackProfileStore
      });
      globalAudioSettings = {
        ...globalAudioSettings,
        voiceDynamicsMode: 'auto',
        parametricEqAuto: true,
        advancedControlModes: VCPManualAutoControls.normalize(advancedControlModes),
        deviceTuningMode: 'auto'
      };
      updateTrackProfileCardUI();
    }

    if (savedPreferences.showBoostModeValueLabels !== true) newDefaultPreferences.showBoostModeValueLabels = true;
    if (typeof savedPreferences.showBassBoostModeStatus !== 'boolean') newDefaultPreferences.showBassBoostModeStatus = true;
    if (typeof savedPreferences.showVoiceBoostModeStatus !== 'boolean') newDefaultPreferences.showVoiceBoostModeStatus = true;
    if (Object.keys(newDefaultPreferences).length) await writeLocalSettings(newDefaultPreferences);
    syncServiceProfileUI();
    activeAudioPreset = ['default', 'podcasts', 'audiobooks', 'music', 'video', 'series', 'movies', 'games', 'sports', 'broadcasts', 'streams', 'custom'].includes(savedPreferences.activeAudioPreset) ? savedPreferences.activeAudioPreset : 'default';

    // Showcase mode is a temporary presentation override. It expands the whole dashboard
    // without persisting any of these visibility choices to the user's normal preferences.
    if (isShowcaseMode || isSettingsShowcaseMode) uiMode = 'pro';
    if (isShowcaseMode) {
      quickSettingsExpanded = true;
      mainDashboardExpanded = true;
      showQuickSettings = true;
      showMediaControls = true;
      mediaControlsExpanded = true;
      graphicEqExpanded = true;
      parametricEqExpanded = true;
      showFrequencyVisualizer = true;
      showSpectrogram = true;
      showBassBoostPanel = true;
      showVoiceBoostPanel = true;
      hideInactiveEffects = false;
      visualizerAnimationEnabled = true;
      updateMainDashboardExpandedUI();
    }
    await loadTranslations(language);
  } catch (error) {
    language = getDefaultUiLanguage();
    themeMode = 'system';
    themeDayStartTime = '07:00';
    themeNightStartTime = '19:00';
    gtaPalette = 'classic';
    rgbGlowEnabled = true;
    energySavingEnabled = true;
    energySavingMode = 'balanced';
    autoGenreEnabled = true;
    autoGenreStatus = { enabled: true, active: false, genre: null, confidence: 0, source: null, trackId: '', trackTitle: '', bassManualOverride: false, voiceManualOverride: false, state: 'waiting-capture' };
    try {
      await loadTranslations(getDefaultUiLanguage());
    } catch (fallbackError) {
      console.error('Could not load fallback language file:', fallbackError);
    }
  }

  rebuildSpectrogramColorLut();
  applyTranslations();
  renderSettingsFavorites();
  initializeAdvancedAudioTools(savedPreferences.vcpCustomAudioProfiles || []);
  initializeSoundPresetLibrary(savedPreferences.vcpSoundPresets, savedPreferences.vcpActiveSoundPresetId);
  const startupPageParams = new URLSearchParams(window.location.search);
  const isSoundPresetImportTab = startupPageParams.get('soundPresetsImportTab') === '1';
  setProfileWorkspaceTab(isSoundPresetImportTab ? 'soundPresets' : 'profiles');
  if (isSoundPresetImportTab) {
    setSettingsPanelOpen(true);
    setSettingsCategory('profiles');
  }
  renderRecentSettingsChanges();
  renderVolumeHistory();
  updateSpectrumLevelMeters();
  applyUiMode(uiMode);
  updateUiModeSelectorVisibilityUI();
  if (isShowcaseMode) {
    document.body.classList.add('showcase-page');
    if (showcasePresetSelect) showcasePresetSelect.value = showcasePreset;
    // Showcase-only visibility overrides: do not write these temporary values to storage.
    // A GitHub capture must remain complete even when the user normally collapses the dashboard.
    mainDashboardExpanded = true;
    updateMainDashboardExpandedUI();
    if (showcasePreset === 'github-quick-settings') {
      showQuickSettings = true;
      quickSettingsExpanded = true;
      updateQuickSettingsVisibilityUI();
    }
    if (showcasePreset === 'github-graphic-eq') {
      showMediaControls = true;
      mediaControlsExpanded = true;
      graphicEqExpanded = true;
      updateMediaControlsVisibilityUI();
      updateGraphicEqUI();
    }
    if (showcasePreset === 'github-monitoring') {
      showFrequencyVisualizer = true;
      showSpectrogram = true;
      updateVisualizerSettingsUI();
    }
    if (showcasePreset === 'github-spectrogram') {
      showFrequencyVisualizer = false;
      showSpectrogram = true;
      spectrogramInViewport = true;
      updateVisualizerSettingsUI({ redraw: false });
      resizeSpectrogramCanvas();
      // The dedicated showcase captures the real panel and needs it in the
      // viewport so IntersectionObserver does not pause offscreen FFT sampling.
      spectrogramPanel?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    }
    startShowcasePreviewAnimations();
    if (showcaseToolbar) showcaseToolbar.hidden = false;
    const previewRibbon = document.getElementById('showcasePreviewRibbon');
    if (previewRibbon) previewRibbon.hidden = false;
    if (showcasePreset === 'github-spectrogram') {
      const previewDescription = previewRibbon?.querySelector('[data-i18n="showcasePreviewDescription"]');
      if (previewDescription) previewDescription.textContent = t('showcaseSpectrogramLiveDescription');
    }
    // The DEMO chip is shown only when the visualizer is using synthetic preview data.
    if (showcaseSettingsBtn) showcaseSettingsBtn.hidden = false;
    if (showcaseMainBtn) showcaseMainBtn.hidden = true;
    document.title = 'Volume Controller Pro - Showcase';
  }
  if (isSettingsShowcaseMode) {
    document.documentElement.classList.add('settings-showcase-page');
    if (showcasePresetSelect) showcasePresetSelect.value = showcasePreset;
    startShowcaseAbWaveformDemo();
    document.body.classList.add('showcase-page', 'settings-showcase-page');
    if (showcaseToolbar) showcaseToolbar.hidden = false;
    if (showcaseToolbarTitle) showcaseToolbarTitle.textContent = t('settingsShowcaseToolbarTitle');
    if (showcaseToolbarHint) showcaseToolbarHint.textContent = t('settingsShowcaseToolbarHint');
    if (showcaseCaptureBtn) showcaseCaptureBtn.textContent = t('showcaseSettingsCaptureButton');
    if (showcaseSettingsBtn) showcaseSettingsBtn.hidden = true;
    if (showcaseMainBtn) showcaseMainBtn.hidden = false;
    const previewRibbon = document.getElementById('showcasePreviewRibbon');
    if (previewRibbon) {
      previewRibbon.hidden = false;
      const previewLabel = previewRibbon.querySelector('.showcase-preview-chip');
      const previewDescription = previewRibbon.querySelector('[data-i18n="showcasePreviewDescription"]');
      if (previewLabel) previewLabel.textContent = 'SETTINGS SHOWCASE';
      if (previewDescription) previewDescription.textContent = t('settingsShowcasePreviewDescription');
    }
    settingsPanel.hidden = false;
    settingsPanel.classList.add('settings-showcase-open');
    settingsPanel.dataset.activeCategory = 'all';
    settingsCategoryTabs.forEach((tab) => {
      tab.setAttribute('aria-expanded', 'true');
      tab.classList.add('is-active');
    });
    settingsCategoryPanels.forEach((panel) => {
      panel.hidden = false;
      panel.classList.add('is-active');
      const category = panel.dataset.settingsCategoryPanel;
      const tab = Array.from(settingsCategoryTabs).find((candidate) => candidate.dataset.settingsCategory === category);
      const label = tab?.querySelector('.settings-category-label')?.textContent?.trim() || category;
      let heading = panel.querySelector(':scope > .settings-showcase-category-heading');
      if (!heading) {
        heading = document.createElement('div');
        heading.className = 'settings-showcase-category-heading';
        const icon = tab?.querySelector('.settings-category-icon')?.cloneNode(true);
        const title = document.createElement('h3');
        title.textContent = label;
        if (icon) heading.appendChild(icon);
        heading.appendChild(title);
        panel.prepend(heading);
      }
    });
    if (settingsShowcaseModeBtn) settingsShowcaseModeBtn.hidden = true;
    document.title = 'Volume Controller Pro - Settings';
  }
  applyTheme(themeMode);
  // Reveal the popup only after the saved theme (including scheduled mode) is applied.
  // This prevents the default dark CSS surface from flashing before the stored light theme loads.
  document.documentElement.dataset.vcpThemeReady = 'true';
  updateVisualizerSettingsUI({ clearHistory: true, redraw: true });
  updateAudioPanelVisibilityUI();
  updateClippingWarningSettingUI();
  updateAllMessagesVisibilityUI();
  updateProtectionUI();
  updateCompressorUI();
  updateAdvancedControlModesUI();
  setSettingsPreferencesReady(true);
  renderSoundPresetCards();
  if (pendingLiveAutoGenreStatus) {
    const pendingStatus = pendingLiveAutoGenreStatus;
    pendingLiveAutoGenreStatus = null;
    acceptAutoGenreStatus(pendingStatus);
  }
  updateCaptureStatusIndicatorVisibilityUI();
  updateQuickSettingsVisibilityUI();
  updateMediaControlsVisibilityUI();
  updateGraphicEqUI();
  updateAutoGenreStatusUI();
  resizeSpectrumBuffers(visualizerBands);
  resizeSpectrumCanvas();
  resizeSpectrogramCanvas();
  updateVisualizerSettingsUI({ clearHistory: false, redraw: true });

  // Load audio settings before the user can manually enable capture; this keeps
  // the first audio frame from receiving stale defaults.
  try {
    const data = await chrome.storage.local.get([
      'volume', 'muted', 'bassBoostEnabled', 'bassBoostDb', 'voiceBoostEnabled', 'voiceBoostDb', 'peakLimiterEnabled', 'nightModeEnabled', 'compressorEnabled', 'compressorStrength', 'activeAudioPreset', 'lastBoostValue', 'audioPresetTuningVersion', 'boostCardsProfileVersion', 'youtubeAudioProfile', 'youtubeMusicAudioProfile', 'spotifyAudioProfile', 'soundcloudAudioProfile', 'tiktokAudioProfile', 'twitchAudioProfile', 'kickAudioProfile', 'deviceTuningMode', 'deviceTuningProfile', 'deviceTuningStrength', 'processedOutputBoostDb', 'processedOutputBoostMode'
    ]);

    // Use the same idempotent balanced-defaults migration as the service worker.
    try {
      const boostDefaultsUpdate = await VCPSettingsMigrations.migrateBalancedBoostDefaults(chrome.storage.local);
      Object.assign(data, boostDefaultsUpdate);
      if (boostDefaultsUpdate.youtubeAudioProfile || boostDefaultsUpdate.spotifyAudioProfile) {
        serviceAudioProfiles = { ...serviceAudioProfiles, ...normalizeServiceAudioProfiles(data) };
        syncServiceProfileUI();
      }
    } catch (migrationError) {
      console.warn('Balanced Bass/Voice defaults migration could not be saved:', migrationError);
    }

    // One-time balanced preset migration. Preserve custom EQ and any non-matching values.
    if (data.audioPresetTuningVersion !== 3) {
      const legacy = LEGACY_AUDIO_PRESETS[data.activeAudioPreset];
      const tuned = AUDIO_PRESETS[data.activeAudioPreset];
      const matchesLegacy = Boolean(legacy && tuned &&
        data.bassBoostEnabled === legacy.bassBoostEnabled && Number(data.bassBoostDb) === legacy.bassBoostDb &&
        data.voiceBoostEnabled === legacy.voiceBoostEnabled && Number(data.voiceBoostDb) === legacy.voiceBoostDb);
      const migrationUpdate = { audioPresetTuningVersion: 3 };
      let globalPresetWasMigrated = false;
      if (matchesLegacy) {
        migrationUpdate.bassBoostEnabled = tuned.bassBoostEnabled;
        migrationUpdate.bassBoostDb = tuned.bassBoostDb;
        migrationUpdate.voiceBoostEnabled = tuned.voiceBoostEnabled;
        migrationUpdate.voiceBoostDb = tuned.voiceBoostDb;
        globalPresetWasMigrated = true;
      } else if (data.activeAudioPreset === 'music' && data.voiceBoostEnabled === false && Number(data.voiceBoostDb) === 0) {
        // EN: Previous Music presets deliberately disabled Voice Boost; keep it enabled in the balanced Music preset.
        // RU: Старый пресет «Музыка» отключал Voice Boost; в сбалансированном пресете оставляем лёгкое усиление голоса.
        // UK: Старий пресет «Музика» вимикав Voice Boost; у збалансованому пресеті залишаємо легке підсилення голосу.
        migrationUpdate.voiceBoostEnabled = true;
        migrationUpdate.voiceBoostDb = 1;
        globalPresetWasMigrated = true;
      }
      if (globalPresetWasMigrated) Object.assign(data, migrationUpdate);

      // Site-specific profiles may have their own saved Music preset and need the same one-time migration.
      // EN: Preserve each service's bass and volume, changing only Voice Boost for the old Music preset.
      // RU: Сохраняем бас и громкость каждого сервиса, меняя только Voice Boost у старого пресета «Музыка».
      // UK: Зберігаємо бас і гучність кожного сервісу, змінюючи лише Voice Boost у старому пресеті «Музика».
      for (const serviceKey of SERVICE_PROFILE_KEYS) {
        const serviceProfile = serviceAudioProfiles[serviceKey];
        if (serviceProfile && serviceProfile.activeAudioPreset === 'music' &&
            serviceProfile.voiceBoostEnabled === false && serviceProfile.voiceBoostDb === 0) {
          serviceProfile.voiceBoostEnabled = true;
          serviceProfile.voiceBoostDb = 1;
          migrationUpdate[getServiceProfileStorageKey(serviceKey)] = { ...serviceProfile };
        }
      }
      try {
        await writeLocalSettings(migrationUpdate);
      } catch (migrationError) {
        // Do not block the popup if storage migration fails; existing values remain usable.
        console.warn('Audio preset migration could not be saved:', migrationError);
      }
    }
    const rawVolume = data.volume !== undefined ? Number(data.volume) : 1;
    const savedVolume = Number.isFinite(rawVolume) ? Math.round(Math.min(6, Math.max(0, rawVolume)) * 100) : 100;
    lastBoostValue = Number.isInteger(data.lastBoostValue) && data.lastBoostValue >= 100 && data.lastBoostValue <= 600 ? data.lastBoostValue : 200;
    isMuted = data.muted === true;
    bassBoostEnabled = data.bassBoostEnabled === undefined ? true : data.bassBoostEnabled === true;
    bassBoostDb = data.bassBoostDb !== undefined && Number.isFinite(Number(data.bassBoostDb))
      ? Math.min(12, Math.max(0, Math.round(Number(data.bassBoostDb))))
      : 3;
    voiceBoostEnabled = data.voiceBoostEnabled === undefined ? true : data.voiceBoostEnabled === true;
    voiceBoostDb = data.voiceBoostDb !== undefined && Number.isFinite(Number(data.voiceBoostDb))
      ? Math.min(8, Math.max(0, Math.round(Number(data.voiceBoostDb))))
      : 1;
    peakLimiterEnabled = data.peakLimiterEnabled !== false;
    nightModeEnabled = data.nightModeEnabled === true;
    compressorEnabled = data.compressorEnabled !== false;
    compressorStrength = Number.isInteger(data.compressorStrength) && data.compressorStrength >= 0 && data.compressorStrength <= 100 ? data.compressorStrength : 35;
    updateNightModeUI();
    updateCompressorUI();
    updateAdvancedControlModesUI();
    updateProtectionUI();

    slider.value = String(savedVolume);
    lastRecordedVolumePercent = savedVolume;
    updateMuteButton();
    if (savedVolume > 100) lastBoostValue = savedVolume;
    if (['default', 'podcasts', 'audiobooks', 'music', 'video', 'series', 'movies', 'games', 'sports', 'broadcasts', 'streams'].includes(data.activeAudioPreset)) {
      activeAudioPreset = data.activeAudioPreset;
    } else {
      const matchedProfile = Object.entries(AUDIO_PRESETS).find(([, preset]) =>
        preset.bassBoostEnabled === bassBoostEnabled && preset.bassBoostDb === bassBoostDb &&
        preset.voiceBoostEnabled === voiceBoostEnabled && preset.voiceBoostDb === voiceBoostDb
      );
      activeAudioPreset = matchedProfile ? matchedProfile[0] : 'custom';
    }
    updateUI(savedVolume);
    globalAudioSettings = {
      volume: savedVolume / 100, muted: isMuted, bassBoostEnabled, bassBoostDb,
      voiceBoostEnabled, voiceBoostDb, peakLimiterEnabled, nightModeEnabled, compressorEnabled, compressorStrength,
      advancedControlModes: VCPManualAutoControls.normalize(advancedControlModes),
      parametricEqEnabled, parametricEqAuto, parametricEqMode, parametricEqBands: VCPParametricEq.normalizeBands(parametricEqBands), parametricEqPreampDb, protectionMode,
      deviceTuningMode, deviceTuningProfile, deviceTuningStrength, deviceCalibrationProfile,
      stereoWidth, crossfeedEnabled, crossfeedAmount, bassEnhancerEnabled, bassEnhancerAmount, spatialEnabled, spatialAmount,
      activeAudioPreset, lastBoostValue
    };
    syncServiceProfileUI();
  } catch (error) {
    showStatus(t('loadError'), true);
  }
  // Resolve the saved output route without requesting microphone permission.
  await refreshAudioOutputAvailability({ restoreProfile: true });
  if (!audioDeviceProfiles[audioOutputDevice.deviceId]) {
    audioDeviceProfiles = makeDeviceProfileStoreWithCurrent();
    await writeLocalSettings({ audioDeviceProfiles, audioOutputDevice });
  }
  if (deviceTuningMode === 'auto' && audioOutputConnected) {
    void detectAudioOutputProfile({ applyAudio: false, persist: true, showProgress: false, timeoutMs: 700 });
  }
  updateAudioOutputDeviceUI();

  // Import/export/reset must not run against placeholder defaults before storage resolves.
  setSettingsBackupReady(true);

  try {
    const pageParams = new URLSearchParams(window.location.search);
    const isExpandedWindow = pageParams.get('expanded') === '1';
    const isPresentationWindow = isShowcaseMode || isSettingsShowcaseMode;
    let tab = null;
    if (isPresentationWindow) {
      const requestedSourceTabId = Number(pageParams.get('sourceTabId'));
      if (Number.isInteger(requestedSourceTabId) && requestedSourceTabId > 0) {
        tab = await chrome.tabs.get(requestedSourceTabId).catch(() => null);
      }
      // Backward compatibility for an already-open showcase URL without sourceTabId:
      // resolve the actual captured player tab instead of treating the showcase tab as audio source.
      if (!tab) {
        const existingCapture = await chrome.runtime.sendMessage({ type: 'GET_CAPTURE_STATUS' }).catch(() => null);
        if (existingCapture?.active === true && Number.isInteger(existingCapture.tabId)) {
          tab = await chrome.tabs.get(existingCapture.tabId).catch(() => null);
        }
      }
    }
    if (!tab && isExpandedWindow) {
      const requestedTabId = Number(pageParams.get('targetTabId'));
      if (Number.isInteger(requestedTabId) && requestedTabId > 0) {
        tab = await chrome.tabs.get(requestedTabId).catch(() => null);
      }
    }
    if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab || !Number.isInteger(tab.id)) {
      captureIndicatorError = true;
      currentTabId = null;
      currentTabUrl = '';
      currentTabPlatform = '';
      currentTabSupportsCapture = false;
      updateMediaTransportAvailability();
      applyCaptureState(false, null);
      showStatus(t(isExpandedWindow ? 'mediaErrorOpenPlayer' : 'activeTabError'), true);
      return;
    }

    currentTabId = tab.id;
    if (mediaTrackMetadata && Number.isInteger(mediaTrackMetadata.tabId) && mediaTrackMetadata.tabId !== currentTabId) {
      mediaTrackMetadata = null;
    }
    updateMediaNowPlayingUI();
    currentTabUrl = typeof tab.url === 'string' ? tab.url : '';
    currentTabPlatform = getSupportedPlatformForUrl(currentTabUrl);
    currentTabIsSpotifyWebPlayer = currentTabPlatform === 'spotify';
    currentTabIsYouTubeVideo = currentTabPlatform === 'youtube' && isYouTubeVideoUrl(currentTabUrl);
    currentTabSupportsCapture = Boolean(currentTabPlatform);
    if (currentTabIsYouTubeVideo) {
      // Opening the popup seeds the current video using the temporary activeTab grant.
      // This records an already-open first video before the user moves to the next one.
      void chrome.runtime.sendMessage({ type: 'SEED_YOUTUBE_WATCH_HISTORY', tabId: currentTabId }).catch(() => {});
    }
    updateMediaTransportAvailability();
    if (isExpandedWindow && (!tab.active || !currentTabSupportsCapture)) {
      captureIndicatorError = true;
      currentTabId = null;
      currentTabUrl = '';
      currentTabPlatform = '';
      currentTabSupportsCapture = false;
      updateMediaTransportAvailability();
      applyCaptureState(false, null);
      showStatus(t('mediaErrorOpenPlayer'), true);
      return;
    }
    activateServiceProfileForCurrentTab();
    // Do not query or display page playback until we know this tab owns an active
    // extension capture session. Opening the popup must not imply extension playback.

    // Opening the popup only checks status. It must never start tab capture by itself.
    let captureStatus = await chrome.runtime.sendMessage({ type: 'GET_CAPTURE_STATUS' }).catch(() => null);
    if (!captureStatus || captureStatus.success !== true) captureStatus = { active: false, tabId: null };
    acceptAudioWorkletStatus(captureStatus);
    if (captureStatus.active !== true || !Number.isInteger(captureStatus.tabId)) {
      await resetStaleAutoGenreStatus();
    }

    // A stream should never survive if its own tab has navigated to a restricted page.
    if (!currentTabSupportsCapture && captureStatus.active === true && captureStatus.tabId === currentTabId) {
      await chrome.runtime.sendMessage({ type: 'STOP_CAPTURE' }).catch(() => null);
      captureStatus = { active: false, tabId: null };
    }

    if (captureStatus.abMode === 'original' || captureStatus.abMode === 'processed') {
      setAudioCompareModeUI(captureStatus.abMode, {
        enabled: captureStatus.abLevelMatchEnabled === true,
        ready: captureStatus.abLevelMatchReady === true,
        db: Number.isFinite(captureStatus.abLevelMatchDb) ? captureStatus.abLevelMatchDb : null,
        limitDb: Number.isFinite(captureStatus.abLevelMatchLimitDb) ? captureStatus.abLevelMatchLimitDb : 9
      });
    }
    const activeHere = applyCaptureState(captureStatus.active === true, captureStatus.tabId);
    if (activeHere) {
      if (typeof captureStatus.sourceTrackId === 'string' && captureStatus.sourceTrackId &&
          typeof captureStatus.sourceTitle === 'string' && captureStatus.sourceTitle) {
        await setCurrentTrackProfileContext({
          trackId: captureStatus.sourceTrackId,
          title: captureStatus.sourceTitle,
          platform: currentTabPlatform
        });
      }
      await refreshMediaPlaybackState();
      await sendVolume(Number.parseInt(slider.value, 10));
      await chrome.runtime.sendMessage({ type: 'AUTO_GENRE_SETTINGS', enabled: autoGenreEnabled }).catch((error) => {
      console.debug('Could not apply automatic genre settings:', error?.message || error);
      return null;
    });
      await persistVisualizerOptionsToBackground();
      const visualizerResult = await chrome.runtime.sendMessage({ type: 'VISUALIZER_CONTROL', enabled: shouldSampleSpectrum() }).catch((error) => {
        console.debug('Could not apply visualizer sampling setting:', error?.message || error);
        return null;
      });
      if (visualizerResult && visualizerResult.success === true) {
        acceptSpectrumMessage({ type: 'SPECTRUM_DATA', active: true, bins: new Array(visualizerBands).fill(0) });
        if (shouldRenderFrequencySpectrum()) startSpectrumRendering();
      } else {
        acceptSpectrumMessage({ type: 'SPECTRUM_DATA', active: false, bins: [] });
      }
      showStatus(t('siteConnected', { site: t(getCaptureSourceTranslationKey()) }));
    } else {
      showInactiveCaptureStatus();
    }
  } catch (error) {
    currentTabId = null;
    currentTabUrl = '';
    currentTabPlatform = '';
    currentTabSupportsCapture = false;
    updateMediaTransportAvailability();
    applyCaptureState(false, null);
    showStatus(t('activeTabError'), true);
  } finally {
    updateCaptureButtons();
    setAudioControlsReady(currentTabHasCapture());
    updateAdvancedAudioToolsCaptureState(currentTabHasCapture());
    void runAdvancedAudioDiagnostics(true);
    if (isShowcaseMode && !spectrumState.captureActive && showcasePreset !== 'github-spectrogram') {
      globalThis.VCPShowcaseTools?.drawDemoFrequencyVisualizer(document);
      const demoBadge = document.getElementById('showcaseDemoBadge');
      if (demoBadge) demoBadge.hidden = false;
      const liveText = document.getElementById('visualizerLiveText');
      if (liveText) liveText.textContent = t('showcaseDemoBadge');
      const live = document.getElementById('visualizerLive');
      if (live) live.classList.add('is-demo');
    }
  }
});

slider.addEventListener('input', (event) => {
  const value = Number.parseInt(event.target.value, 10);
  updateUI(value);
  if (value > 100) lastBoostValue = value;
});

slider.addEventListener('change', (event) => {
  sendVolume(Number.parseInt(event.target.value, 10));
});

presetBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const value = Number.parseInt(btn.dataset.value, 10);
    slider.value = String(value);
    if (value > 100) lastBoostValue = value;
    updateUI(value);
    sendVolume(value);
  });
});

muteButton.addEventListener('click', () => {
  isMuted = !isMuted;
  updateMuteButton();
  sendVolume(Number.parseInt(slider.value, 10));
});

// EN: Changes Bass Boost power without changing the AUTO/MANUAL mode.
// RU: Меняет включение Bass Boost, не меняя режим AUTO/РУЧНОЙ.
// UK: Змінює ввімкнення Bass Boost, не змінюючи режим AUTO/РУЧНИЙ.
async function setBassBoostEnabledFromControl(enabled) {
  // Power is independent of AUTO/MANUAL; preserve the selected source of EQ values.
  bassBoostEnabled = enabled === true;
  updateBassUI();
  await markAudioPresetCustom();
  // Await the same persistence/runtime path as the other quick switches so the
  // next queued click cannot overtake this audio-state update.
  await sendVolume(Number.parseInt(slider.value, 10));
}

bassBoostToggle.addEventListener('change', (event) => {
  setBassBoostEnabledFromControl(event.target.checked);
});
if (bassToneModeSelect) {
  bassToneModeSelect.addEventListener('change', async () => {
    const nextMode = bassToneModeSelect.value;
    if (!VCPProAudioVoicing.isBassMode(nextMode)) { updateBassUI(); return; }
    const previousMode = bassToneMode;
    bassToneMode = nextMode;
    updateBassUI();
    try {
      await writeLocalSettings({ bassToneMode });
      globalAudioSettings.bassToneMode = bassToneMode;
      markAudioPresetCustom();
      if (currentTabHasCapture()) await sendVolume(Number.parseInt(slider.value, 10));
      else showStatus(t('audioSettingsSavedPendingCapture'));
    } catch (error) {
      bassToneMode = previousMode;
      updateBassUI();
      showStatus(t('settingsSaveError'), true);
    }
  });
}
if (settingsBassBoostToggle) {
  settingsBassBoostToggle.addEventListener('change', (event) => {
    setBassBoostEnabledFromControl(event.target.checked);
  });
}
if (settingsBassModeStatusToggle) {
  settingsBassModeStatusToggle.addEventListener('change', (event) => {
    void setBoostModeStatusVisibility('bass', event.target.checked);
  });
}

bassBoostSlider.addEventListener('input', (event) => {
  // Moving the intensity slider explicitly switches only this EQ parameter to
  // manual mode. It never toggles the effect's separate power switch.
  if (autoGenreEnabled && autoGenreStatus.active) setGenreParameterOverride('bass', true, false);
  bassBoostDb = Math.min(12, Math.max(0, Number.parseInt(event.target.value, 10) || 0));
  updateBassUI();
});

bassBoostSlider.addEventListener('change', () => {
  markAudioPresetCustom();
  sendVolume(Number.parseInt(slider.value, 10));
});

// EN: Changes Voice Boost power without changing the AUTO/MANUAL mode.
// RU: Меняет включение Voice Boost, не меняя режим AUTO/РУЧНОЙ.
// UK: Змінює ввімкнення Voice Boost, не змінюючи режим AUTO/РУЧНИЙ.
async function setVoiceBoostEnabledFromControl(enabled) {
  // Power is independent of AUTO/MANUAL; preserve the selected source of EQ values.
  voiceBoostEnabled = enabled === true;
  updateVoiceUI();
  await markAudioPresetCustom();
  await sendVolume(Number.parseInt(slider.value, 10));
}

voiceBoostToggle.addEventListener('change', (event) => {
  setVoiceBoostEnabledFromControl(event.target.checked);
});
if (voiceToneModeSelect) {
  voiceToneModeSelect.addEventListener('change', async () => {
    const nextMode = voiceToneModeSelect.value;
    if (!VCPProAudioVoicing.isVoiceMode(nextMode)) { updateVoiceUI(); return; }
    const previousMode = voiceToneMode;
    voiceToneMode = nextMode;
    updateVoiceUI();
    try {
      await writeLocalSettings({ voiceToneMode });
      globalAudioSettings.voiceToneMode = voiceToneMode;
      markAudioPresetCustom();
      if (currentTabHasCapture()) await sendVolume(Number.parseInt(slider.value, 10));
      else showStatus(t('audioSettingsSavedPendingCapture'));
    } catch (error) {
      voiceToneMode = previousMode;
      updateVoiceUI();
      showStatus(t('settingsSaveError'), true);
    }
  });
}
if (settingsVoiceBoostToggle) {
  settingsVoiceBoostToggle.addEventListener('change', (event) => {
    setVoiceBoostEnabledFromControl(event.target.checked);
  });
}
if (settingsVoiceModeStatusToggle) {
  settingsVoiceModeStatusToggle.addEventListener('change', (event) => {
    void setBoostModeStatusVisibility('voice', event.target.checked);
  });
}
voiceBoostSlider.addEventListener('input', (event) => {
  // Moving the intensity slider explicitly switches only this EQ parameter to
  // manual mode. It never toggles the effect's separate power switch.
  if (autoGenreEnabled && autoGenreStatus.active) setGenreParameterOverride('voice', true, false);
  voiceBoostDb = Math.min(8, Math.max(0, Number.parseInt(event.target.value, 10) || 0));
  updateVoiceUI();
});

voiceBoostSlider.addEventListener('change', () => {
  markAudioPresetCustom();
  sendVolume(Number.parseInt(slider.value, 10));
});

async function persistVoiceDynamicsControl(key, value) {
  const state = {
    voiceDeEsserAmount: [() => voiceDeEsserAmount, (next) => { voiceDeEsserAmount = next; }],
    voiceCompressionAmount: [() => voiceCompressionAmount, (next) => { voiceCompressionAmount = next; }],
    voiceDetectorSensitivity: [() => voiceDetectorSensitivity, (next) => { voiceDetectorSensitivity = next; }],
    voiceDeEsserEnabled: [() => voiceDeEsserEnabled, (next) => { voiceDeEsserEnabled = next; }],
    voiceCompressionEnabled: [() => voiceCompressionEnabled, (next) => { voiceCompressionEnabled = next; }],
    voiceDetectorEnabled: [() => voiceDetectorEnabled, (next) => { voiceDetectorEnabled = next; }],
    voiceDynamicsMode: [() => voiceDynamicsMode, (next) => { voiceDynamicsMode = next; }]
  };
  const target = state[key];
  if (!target) return;
  const [getPrevious, setValue] = target;
  const previous = getPrevious();
  let next;
  if (key.endsWith('Enabled')) next = value === true;
  else if (key === 'voiceDynamicsMode') next = value === 'manual' ? 'manual' : 'auto';
  else next = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  setValue(next);
  updateVoiceDynamicsUI();
  try {
    await writeLocalSettings({ [key]: next });
    if (currentTabHasCapture()) {
      const applied = await sendVolume(Number.parseInt(slider.value, 10));
      if (!applied) showStatus(t('audioSettingsSavedPendingCapture'));
    } else {
      showStatus(t('audioSettingsSavedPendingCapture'));
    }
  } catch (error) {
    setValue(previous);
    updateVoiceDynamicsUI();
    showStatus(t('settingsSaveError'), true);
  }
}

for (const [input, key] of [
  [voiceDeEsserSlider, 'voiceDeEsserAmount'],
  [voiceCompressionSlider, 'voiceCompressionAmount'],
  [voiceDetectorSensitivitySlider, 'voiceDetectorSensitivity']
]) {
  if (!input) continue;
  input.addEventListener('input', () => {
    const next = Math.max(0, Math.min(100, Math.round(Number(input.value) || 0)));
    if (key === 'voiceDeEsserAmount') voiceDeEsserAmount = next;
    else if (key === 'voiceCompressionAmount') voiceCompressionAmount = next;
    else voiceDetectorSensitivity = next;
    updateVoiceDynamicsUI();
  });
  input.addEventListener('change', () => { void persistVoiceDynamicsControl(key, input.value); });
}
for (const [input, key] of [
  [voiceDeEsserEnabledToggle, 'voiceDeEsserEnabled'],
  [voiceCompressionEnabledToggle, 'voiceCompressionEnabled'],
  [voiceDetectorEnabledToggle, 'voiceDetectorEnabled']
]) {
  if (input) input.addEventListener('change', () => { void persistVoiceDynamicsControl(key, input.checked); });
}
if (voiceDynamicsModeSelect) {
  voiceDynamicsModeSelect.addEventListener('change', () => { void persistVoiceDynamicsControl('voiceDynamicsMode', voiceDynamicsModeSelect.value); });
}

if (bassBoostAutoBadge) bassBoostAutoBadge.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  void toggleGenreParameterMode('bass');
});
if (voiceBoostAutoBadge) voiceBoostAutoBadge.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  void toggleGenreParameterMode('voice');
});

// EN: Synchronizes visualization controls, active values, and accessibility labels.
// RU: Синхронизирует элементы визуализации, значения и доступные подписи.
// UK: Синхронізує елементи візуалізації, значення та доступні підписи.
const VISUALIZER_EFFECT_LABELS = {
  bars: 'visualizerStyleBars', line: 'visualizerStyleLine', wave: 'visualizerStyleWave', garland: 'visualizerStyleGarland',
  mirror: 'visualizerStyleMirror', dots: 'visualizerStyleDots', area: 'visualizerStyleArea',
  radial: 'visualizerStyleRadial', segments: 'visualizerStyleSegments',
  peakline: 'visualizerStylePeakline', ribbon: 'visualizerStyleRibbon', mountain: 'visualizerStyleMountain',
  embers: 'visualizerStyleEmbers', dualwave: 'visualizerStyleDualwave', orbit: 'visualizerStyleOrbit', pulse: 'visualizerStylePulse',
  liquid: 'visualizerStyleLiquid', nebula: 'visualizerStyleNebula', vortex: 'visualizerStyleVortex', tunnel: 'visualizerStyleTunnel',
  lasers: 'visualizerStyleLasers', constellation: 'visualizerStyleConstellation', hologram: 'visualizerStyleHologram', glitch: 'visualizerStyleGlitch'
};
const SPECTROGRAM_EFFECT_LABELS = {
  gta: 'paletteGta', neon: 'paletteNeon', ocean: 'paletteOcean', fire: 'paletteFire',
  mono: 'paletteMono', aurora: 'paletteAurora', plasma: 'palettePlasma', ice: 'paletteIce',
  matrix: 'paletteMatrix', sunset: 'paletteSunset', candy: 'paletteCandy', toxic: 'paletteToxic',
  copper: 'paletteCopper', deep: 'paletteDeepSpace', rose: 'paletteRose', holo: 'paletteHolographic', infrared: 'paletteInfrared',
  synthwave: 'paletteSynthwave', arctic: 'paletteArctic', emerald: 'paletteEmerald', garland: 'paletteGarland'
};
function cycleEffectValue(values, current, direction) {
  const index = Math.max(0, values.indexOf(current));
  return values[(index + direction + values.length) % values.length];
}
async function cycleVisualizerEffect(direction) {
  const previous = visualizerStyle;
  visualizerStyle = cycleEffectValue(VISUALIZER_STYLES, visualizerStyle, direction);
  updateVisualizerSettingsUI({ redraw: true, redrawSpectrogram: false });
  if (!(await persistVisualizerPreferences())) {
    visualizerStyle = previous;
    updateVisualizerSettingsUI({ redraw: true, redrawSpectrogram: false });
    showStatus(t('visualizerSettingsSaveError'), true);
  }
}
async function cycleSpectrogramEffect(direction) {
  const next = cycleEffectValue(SPECTROGRAM_PALETTES, spectrogramPaletteMode, direction);
  await setSpectrogramPaletteMode(next);
}

function updateVisualizerMeterVisibilityUI() {
  let visibleCount = 0;
  for (const key of VISUALIZER_METER_KEYS) {
    const visible = visualizerMeterVisibility[key] !== false;
    if (visible) visibleCount += 1;
    const meter = visualizerMeterElements.get(key);
    if (meter) meter.hidden = !visible;
    const toggle = visualizerMeterToggles[key];
    if (toggle) {
      toggle.checked = visible;
      toggle.disabled = !settingsPreferencesReady;
    }
  }
  if (visualizerLevelMeters) visualizerLevelMeters.hidden = visibleCount === 0;
  if (eqMeasurementsPanel) eqMeasurementsPanel.hidden = visibleCount === 0;
  if (visualizerMeterTools) visualizerMeterTools.hidden = visibleCount === 0;
  if (resetPeakHoldBtn) resetPeakHoldBtn.hidden = visualizerMeterVisibility.truePeak === false;
}

async function setVisualizerMeterVisibility(key, enabled) {
  if (!VISUALIZER_METER_KEYS.includes(key) || !settingsPreferencesReady) return;
  const next = Boolean(enabled);
  const previous = visualizerMeterVisibility[key] !== false;
  if (next === previous) return;
  visualizerMeterVisibility = { ...visualizerMeterVisibility, [key]: next };
  updateVisualizerMeterVisibilityUI();
  if (!(await persistVisualizerPreferences())) {
    visualizerMeterVisibility = { ...visualizerMeterVisibility, [key]: previous };
    updateVisualizerMeterVisibilityUI();
    return;
  }
  try {
    const result = await chrome.runtime.sendMessage({ type: 'METER_ANALYSIS_SETTINGS', flags: { ...visualizerMeterVisibility } });
    if (!result || result.success !== true) throw new Error(result?.error || 'Meter analysis update failed.');
  } catch (error) {
    visualizerMeterVisibility = { ...visualizerMeterVisibility, [key]: previous };
    updateVisualizerMeterVisibilityUI();
    await persistVisualizerPreferences();
    showStatus(t('meterAnalysisUpdateError'), true);
  }
}

function getNewYearCountdownParts(nowTimestamp = Date.now()) {
  // Always target the next January 1 in the local device timezone.
  // At midnight the target rolls forward automatically to the following year.
  const numericTimestamp = Number(nowTimestamp);
  const safeTimestamp = Number.isFinite(numericTimestamp) ? numericTimestamp : Date.now();
  const now = new Date(safeTimestamp);
  const targetYear = now.getFullYear() + 1;
  const targetTimestamp = new Date(targetYear, 0, 1, 0, 0, 0, 0).getTime();
  const remainingMilliseconds = Math.max(0, targetTimestamp - safeTimestamp);
  const totalSeconds = Math.floor(remainingMilliseconds / 1000);
  return {
    year: targetYear,
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60
  };
}

function updateNewYearCountdownValues() {
  if (!newYearCountdownDaysValue || !newYearCountdownHoursValue ||
      !newYearCountdownMinutesValue || !newYearCountdownSecondsValue) return;
  const parts = getNewYearCountdownParts();
  newYearCountdownDaysValue.textContent = String(parts.days).padStart(2, '0');
  newYearCountdownHoursValue.textContent = String(parts.hours).padStart(2, '0');
  newYearCountdownMinutesValue.textContent = String(parts.minutes).padStart(2, '0');
  newYearCountdownSecondsValue.textContent = String(parts.seconds).padStart(2, '0');
  if (newYearCountdownHeading) newYearCountdownHeading.textContent = t('newYearCountdownTitle', { year: parts.year });
  if (newYearCountdownYearValue) newYearCountdownYearValue.textContent = `${parts.year} ✦`;
  if (newYearCountdownTimer) newYearCountdownTimer.setAttribute('aria-label', t('newYearCountdownAriaLabel', { year: parts.year }));
  if (newYearCountdownMessage) newYearCountdownMessage.textContent = t('newYearCountdownMessage', { year: parts.year });
}

function syncNewYearCountdownDisplay() {
  const shouldShow = isHolidayVisualizerModeActive();
  if (newYearCountdownCard) newYearCountdownCard.hidden = !shouldShow;
  if (!shouldShow || document.hidden) {
    if (newYearCountdownIntervalId !== null) {
      window.clearInterval(newYearCountdownIntervalId);
      newYearCountdownIntervalId = null;
    }
    return;
  }
  updateNewYearCountdownValues();
  if (newYearCountdownIntervalId === null) {
    newYearCountdownIntervalId = window.setInterval(updateNewYearCountdownValues, 1000);
  }
}

function updateVisualizerSettingsUI({ clearHistory = false, redraw = false, redrawFrequency = true, redrawSpectrogram = true } = {}) {
  // The title garland and seasonal decorations follow the single saved seasonal-mode preference.
  document.body?.classList.toggle('holiday-visualizer-mode-enabled', isHolidayVisualizerModeActive());
  syncNewYearCountdownDisplay();
  const spectrogramSubtitle = document.querySelector('.spectrogram-subtitle');
  if (spectrogramSubtitle) spectrogramSubtitle.textContent = t('spectrogramSubtitle', { seconds: spectrogramDuration });
  const holidayModeActive = isHolidayVisualizerModeActive();
  const displayedVisualizerStyle = !holidayModeActive && visualizerStyle === 'garland' ? 'bars' : visualizerStyle;
  const displayedFrequencyPalette = !holidayModeActive && visualizerPaletteMode === 'garland' ? 'gta' : visualizerPaletteMode;
  const displayedSpectrogramPalette = !holidayModeActive && spectrogramPaletteMode === 'garland' ? 'gta' : spectrogramPaletteMode;
  if (visualizerStyleSelect) {
    visualizerStyleSelect.value = displayedVisualizerStyle;
    const garlandOption = visualizerStyleSelect.querySelector('option[value="garland"]');
    if (garlandOption) garlandOption.disabled = !holidayModeActive;
  }
  if (visualizerPaletteSelect) {
    visualizerPaletteSelect.value = displayedFrequencyPalette;
    const garlandOption = visualizerPaletteSelect.querySelector('option[value="garland"]');
    if (garlandOption) garlandOption.disabled = !holidayModeActive;
  }
  if (visualizerEffectName) visualizerEffectName.textContent = t(VISUALIZER_EFFECT_LABELS[displayedVisualizerStyle] || 'visualizerStyleBars');
  if (spectrogramEffectName) spectrogramEffectName.textContent = t(SPECTROGRAM_EFFECT_LABELS[displayedSpectrogramPalette] || 'paletteGta');
  const visualizerIndex = VISUALIZER_STYLES.indexOf(displayedVisualizerStyle) + 1;
  const spectrogramIndex = SPECTROGRAM_PALETTES.indexOf(displayedSpectrogramPalette) + 1;
  if (visualizerEffectIndex) visualizerEffectIndex.textContent = `${String(visualizerIndex).padStart(2, '0')} / ${String(VISUALIZER_STYLES.length).padStart(2, '0')}`;
  if (spectrogramEffectIndex) spectrogramEffectIndex.textContent = `${String(spectrogramIndex).padStart(2, '0')} / ${String(SPECTROGRAM_PALETTES.length).padStart(2, '0')}`;
  if (visualizerGlowToggle) visualizerGlowToggle.checked = visualizerGlowEnabled;
  if (visualizerPeakHoldToggle) visualizerPeakHoldToggle.checked = visualizerPeakHoldEnabled;
  if (spectrogramGridToggle) spectrogramGridToggle.checked = spectrogramGridEnabled;
  if (spectrogramSmoothingToggle) spectrogramSmoothingToggle.checked = spectrogramSmoothingEnabled;
  if (spectrogramGlowToggle) spectrogramGlowToggle.checked = spectrogramGlowEnabled;
  if (visualizerSensitivitySlider) visualizerSensitivitySlider.value = String(visualizerSensitivity);
  if (visualizerSensitivityValue) visualizerSensitivityValue.textContent = t('visualizerSensitivityValue', { value: visualizerSensitivity });
  if (visualizerBandsSelect) visualizerBandsSelect.value = String(visualizerBands);
  if (spectrogramPaletteSelect) {
    spectrogramPaletteSelect.value = displayedSpectrogramPalette;
    const garlandOption = spectrogramPaletteSelect.querySelector('option[value="garland"]');
    if (garlandOption) garlandOption.disabled = !holidayModeActive;
  }
  const holidayModeCard = holidayVisualizerModeToggle?.closest('.holiday-visualizer-preset-card');
  if (holidayModeCard) holidayModeCard.hidden = !SEASONAL_FEATURES_BUILD_ENABLED;
  document.querySelectorAll('[data-seasonal-feature="true"]').forEach((item) => {
    item.hidden = !SEASONAL_FEATURES_BUILD_ENABLED;
  });
  if (holidayVisualizerModeToggle) {
    const holidayModeActive = isHolidayVisualizerModeActive();
    holidayVisualizerModeToggle.disabled = !SEASONAL_FEATURES_BUILD_ENABLED || !settingsPreferencesReady;
    holidayVisualizerModeToggle.checked = holidayModeActive;
    holidayVisualizerModeToggle.setAttribute('aria-checked', String(holidayModeActive));
    holidayModeCard?.classList.toggle('is-active', holidayModeActive);
  }
  if (spectrogramDurationSelect) spectrogramDurationSelect.value = String(spectrogramDuration);
  if (visualizerAnimationToggle) visualizerAnimationToggle.checked = visualizerAnimationEnabled;
  if (showFrequencyVisualizerToggle) showFrequencyVisualizerToggle.checked = showFrequencyVisualizer;
  if (showSpectrogramToggle) showSpectrogramToggle.checked = showSpectrogram;
  if (showVisualizerEffectButtonsToggle) showVisualizerEffectButtonsToggle.checked = showVisualizerEffectButtons;
  if (showSpectrogramEffectButtonsToggle) showSpectrogramEffectButtonsToggle.checked = showSpectrogramEffectButtons;
  updateVisualizerMeterVisibilityUI();
  if (visualizerEffectSwitcher) visualizerEffectSwitcher.hidden = !showVisualizerEffectButtons;
  if (spectrogramEffectSwitcher) spectrogramEffectSwitcher.hidden = !showSpectrogramEffectButtons;
  if (visualizerPanel) visualizerPanel.hidden = !showFrequencyVisualizer;
  if (spectrogramPanel) spectrogramPanel.hidden = !showSpectrogram;
  resizeSpectrumBuffers(visualizerBands);
  // Keep the selected history duration accurate when sampling cadence changes.
  spectrogramState.maxRows = Math.max(1, Math.round((spectrogramDuration * 1000) / getEnergySavingProfile().sampleIntervalMs));
  if (spectrogramState.history.length > spectrogramState.maxRows) {
    spectrogramState.history.length = spectrogramState.maxRows;
  }
  if (clearHistory) spectrogramState.history = [];
  if (redraw) {
    // A frequency-palette change must not rebuild and repaint the full waterfall.
    // Keep the two canvas pipelines independent to avoid a UI hitch during playback.
    if (redrawSpectrogram) {
      rebuildSpectrogramColorLut();
      renderSpectrogram({ chunked: true });
    }
    if (redrawFrequency) {
      if (shouldRenderFrequencySpectrum() && spectrumState.captureActive) startSpectrumRendering();
      else {
        stopSpectrumRendering();
        if (showFrequencyVisualizer && !visualizerAnimationEnabled) drawSpectrum(0, true);
      }
    }
    updateVisualizerLiveStatus();
  }
}

// EN: Determines whether spectrum data should be sampled under current user preferences.
// RU: Определяет, нужно ли считывать спектр с учётом текущих настроек.
// UK: Визначає, чи потрібно зчитувати спектр з урахуванням поточних налаштувань.
let frequencyVisualizerInViewport = true;
let spectrogramInViewport = true;
let visualizerViewportObserver = null;
function observeVisualizerViewport() {
  if (typeof IntersectionObserver !== 'function' || visualizerViewportObserver) return;
  visualizerViewportObserver = new IntersectionObserver((entries) => {
    let changed = false;
    entries.forEach((entry) => {
      const visible = entry.isIntersecting && entry.intersectionRatio > 0.02;
      if (entry.target === visualizerPanel && frequencyVisualizerInViewport !== visible) { frequencyVisualizerInViewport = visible; changed = true; }
      if (entry.target === spectrogramPanel && spectrogramInViewport !== visible) { spectrogramInViewport = visible; changed = true; }
    });
    if (changed) void syncSpectrumSampling();
  }, { root: null, rootMargin: '80px 0px', threshold: [0, 0.02] });
  if (visualizerPanel) visualizerViewportObserver.observe(visualizerPanel);
  if (spectrogramPanel) visualizerViewportObserver.observe(spectrogramPanel);
}
function isAnyVisualizerInViewport() {
  return (showFrequencyVisualizer && frequencyVisualizerInViewport) || (showSpectrogram && spectrogramInViewport);
}
function shouldSampleSpectrum() {
  if (document.hidden || !Boolean(settingsPanel?.hidden)) return false;
  // The EQ measurement cards live inside graphicEqPanel, not inside either canvas.
  // Do not gate them on the visualizer/spectrogram viewport: those panels can be
  // disabled or scrolled out of view while the EQ and RMS/Peak meters stay visible.
  const frequencyVisible = showFrequencyVisualizer && frequencyVisualizerInViewport;
  const spectrogramVisible = showSpectrogram && spectrogramInViewport;
  return VCPUiModes.shouldSampleSpectrum(uiMode, {
    visualizerAnimationEnabled,
    showFrequencyVisualizer: frequencyVisible,
    showSpectrogram: spectrogramVisible,
    showMediaControls,
    mediaControlsExpanded,
    graphicEqExpanded,
    graphicEqPanelVisible: Boolean(graphicEqPanel && !graphicEqPanel.hidden)
  });
}

// Keep offscreen spectrum sampling alive only while this popup is actually open.
// A heartbeat timeout in offscreen.js covers cases where pagehide is not delivered.
const visualizerHeartbeatTimer = window.setInterval(() => {
  // The capture may be active before its first spectrum packet arrives. Use the
  // authoritative tab/capture state so an opened EQ can start sampling from idle.
  if (currentTabHasCapture() && shouldSampleSpectrum()) {
    chrome.runtime.sendMessage({ type: 'VISUALIZER_HEARTBEAT' }).catch(() => {});
  }
  if (abWaveformSamplingEnabled && currentTabHasCapture() && !document.hidden) {
    chrome.runtime.sendMessage({ type: 'AB_WAVEFORM_HEARTBEAT' }).catch(() => {});
  }
}, 900);

// EN: Determines whether the frequency canvas should currently be drawn.
// RU: Определяет, нужно ли сейчас отрисовывать частотный canvas.
// UK: Визначає, чи потрібно зараз малювати частотний canvas.
function shouldRenderFrequencySpectrum() {
  return !document.hidden && frequencyVisualizerInViewport && Boolean(settingsPanel?.hidden) && VCPUiModes.shouldRenderFrequencySpectrum(uiMode, {
    visualizerAnimationEnabled,
    showFrequencyVisualizer
  });
}

// EN: Coordinates background sampling and popup rendering after settings change.
// RU: Согласует фоновый сбор данных и отрисовку popup после изменения настроек.
// UK: Узгоджує фоновий збір даних і малювання popup після зміни налаштувань.
async function syncSpectrumSampling() {
  const shouldEnable = shouldSampleSpectrum();
  if (!shouldEnable) stopSpectrumRendering();
  // Do not gate the first VISUALIZER_CONTROL command on spectrumState.captureActive:
  // that flag is populated by SPECTRUM_DATA, which cannot arrive until sampling starts.
  // This avoids a deadlock when capture starts with the EQ panel collapsed and the
  // user expands it later.
  if (currentTabHasCapture()) {
    let result;
    try {
      result = await chrome.runtime.sendMessage({ type: 'VISUALIZER_CONTROL', enabled: shouldEnable });
    } catch (error) {
      console.debug('Could not synchronize spectrum sampling:', error?.message || error);
      return false;
    }
    if (!result || result.success !== true) return false;
  }
  if (shouldRenderFrequencySpectrum() && spectrumState.captureActive) startSpectrumRendering();
  else stopSpectrumRendering();
  updateVisualizerLiveStatus();
  return true;
}

// EN: Schedules one visualizer render while preventing redundant concurrent frames.
// RU: Планирует один кадр визуализатора и предотвращает дублирующиеся кадры.
// UK: Планує один кадр візуалізатора та запобігає дублюванню кадрів.
function scheduleSpectrumRender(delayMs = getEnergySavingProfile().frameIntervalMs) {
  if (spectrumState.animationFrame || spectrumState.animationTimeout || !shouldRenderFrequencySpectrum() || !spectrumState.captureActive) return;
  spectrumState.animationTimeout = window.setTimeout(() => {
    spectrumState.animationTimeout = 0;
    if (!shouldRenderFrequencySpectrum() || !spectrumState.captureActive) return;
    spectrumState.animationFrame = requestAnimationFrame((timestamp) => drawSpectrum(timestamp, false));
  }, Math.max(0, delayMs));
}

// EN: Starts the popup animation loop when rendering is enabled and the popup is visible.
// RU: Запускает цикл анимации popup, когда отрисовка разрешена и окно видно.
// UK: Запускає цикл анімації popup, коли малювання дозволено й вікно видиме.
function startSpectrumRendering() {
  if (!shouldRenderFrequencySpectrum() || spectrumState.animationFrame || spectrumState.animationTimeout || !spectrumState.captureActive) return;
  spectrumState.lastFrame = 0;
  scheduleSpectrumRender(0);
}

// EN: Stops animation callbacks and releases the visualizer render loop.
// RU: Останавливает callbacks анимации и освобождает цикл отрисовки.
// UK: Зупиняє callbacks анімації та звільняє цикл малювання.
function stopSpectrumRendering() {
  if (spectrumState.animationFrame) cancelAnimationFrame(spectrumState.animationFrame);
  if (spectrumState.animationTimeout) window.clearTimeout(spectrumState.animationTimeout);
  spectrumState.animationFrame = 0;
  spectrumState.animationTimeout = 0;
  // Keep the last rendered frame visible; the canvas stays frozen without a render loop.
}

// EN: Sends visualization sample settings to the background/offscreen pipeline.
// RU: Передаёт настройки выборки визуализации в фоновый/offscreen-конвейер.
// UK: Передає налаштування вибірки візуалізації до фонового/offscreen-конвеєра.
async function persistVisualizerOptionsToBackground() {
  try {
    const result = await chrome.runtime.sendMessage({ type: 'VISUALIZER_SETTINGS', bandCount: visualizerBands, sampleIntervalMs: getEnergySavingSampleIntervalMs() });
    return Boolean(result && result.success === true);
  } catch (error) {
    console.debug('Could not persist visualizer options to the background:', error?.message || error);
    return false;
  }
}

// Applies a frequency palette without running the full settings-panel refresh.
// This keeps palette selection isolated from audio capture and avoids restarting
// the sampler while media playback is active.
async function setFrequencyPaletteMode(nextPalette) {
  if (!SPECTROGRAM_PALETTES.includes(nextPalette) || nextPalette === visualizerPaletteMode) return;
  const previous = visualizerPaletteMode;
  visualizerPaletteMode = nextPalette;
  visualizerPaletteCacheKey = '';
  visualizerPaletteCache = null;
  if (visualizerPaletteSelect) visualizerPaletteSelect.value = nextPalette;

  // Let the currently scheduled frame pick up the new palette. If no loop is
  // running and the dashboard is visible, draw a single deferred preview frame.
  if (settingsPanel?.hidden && !document.hidden && showFrequencyVisualizer) {
    if (spectrumState.captureActive && visualizerAnimationEnabled) {
      if (!spectrumState.animationFrame && !spectrumState.animationTimeout) startSpectrumRendering();
    } else {
      requestAnimationFrame(() => drawSpectrum(0, true));
    }
  }
  try {
    await writeLocalSettings({ visualizerPalette: nextPalette });
    showStatus(t('visualizerSettingsSaved'));
  } catch (error) {
    visualizerPaletteMode = previous;
    visualizerPaletteCacheKey = '';
    visualizerPaletteCache = null;
    if (visualizerPaletteSelect) visualizerPaletteSelect.value = previous;
    if (settingsPanel?.hidden && !document.hidden && showFrequencyVisualizer) {
      requestAnimationFrame(() => drawSpectrum(0, true));
    }
    showStatus(t('visualizerSettingsSaveError'), true);
  }
}

// Applies a spectrogram palette with a chunked recolor. The image history is
// redrawn over two animation frames, and only the selected preference is saved.
async function setSpectrogramPaletteMode(nextPalette) {
  if (!SPECTROGRAM_PALETTES.includes(nextPalette) || nextPalette === spectrogramPaletteMode) return;
  const previous = spectrogramPaletteMode;
  spectrogramPaletteMode = nextPalette;
  if (spectrogramPaletteSelect) spectrogramPaletteSelect.value = nextPalette;
  if (spectrogramEffectName) spectrogramEffectName.textContent = t(SPECTROGRAM_EFFECT_LABELS[nextPalette] || 'paletteGta');
  if (spectrogramEffectIndex) {
    const index = SPECTROGRAM_PALETTES.indexOf(nextPalette) + 1;
    spectrogramEffectIndex.textContent = `${String(index).padStart(2, '0')} / ${String(SPECTROGRAM_PALETTES.length).padStart(2, '0')}`;
  }
  rebuildSpectrogramColorLut();
  renderSpectrogram({ chunked: true });
  try {
    await writeLocalSettings({ spectrogramPalette: nextPalette });
    showStatus(t('visualizerSettingsSaved'));
  } catch (error) {
    spectrogramPaletteMode = previous;
    if (spectrogramPaletteSelect) spectrogramPaletteSelect.value = previous;
    if (spectrogramEffectName) spectrogramEffectName.textContent = t(SPECTROGRAM_EFFECT_LABELS[previous] || 'paletteGta');
    if (spectrogramEffectIndex) {
      const index = SPECTROGRAM_PALETTES.indexOf(previous) + 1;
      spectrogramEffectIndex.textContent = `${String(index).padStart(2, '0')} / ${String(SPECTROGRAM_PALETTES.length).padStart(2, '0')}`;
    }
    rebuildSpectrogramColorLut();
    renderSpectrogram({ chunked: true });
    showStatus(t('visualizerSettingsSaveError'), true);
  }
}

// EN: Saves the current visualization and spectrogram settings.
// RU: Сохраняет текущие настройки визуализации и спектрограммы.
// UK: Зберігає поточні налаштування візуалізації та спектрограми.
async function persistVisualizerPreferences() {
  const settings = {
    visualizerStyle,
    visualizerPalette: visualizerPaletteMode,
    holidayVisualizerModeEnabled,
    visualizerGtaThemeVersion: VISUALIZER_GTA_THEME_VERSION,
    visualizerGlowEnabled,
    visualizerPeakHoldEnabled,
    visualizerMeterVisibility: { ...visualizerMeterVisibility },
    spectrogramGridEnabled,
    spectrogramSmoothingEnabled,
    spectrogramGlowEnabled,
    visualizerSensitivity,
    visualizerBands,
    spectrogramPalette: spectrogramPaletteMode,
    spectrogramDuration,
    visualizerAnimationEnabled,
    showFrequencyVisualizer,
    showSpectrogram,
    showVisualizerEffectButtons,
    showSpectrogramEffectButtons,
    energySavingEnabled,
    energySavingMode
  };
  try {
    await writeLocalSettings(settings);
    showStatus(t('visualizerSettingsSaved'));
    return true;
  } catch (error) {
    showStatus(t('visualizerSettingsSaveError'), true);
    return false;
  }
}

// EN: Shows or hides the effect navigation controls without stopping either visualization.
// RU: Показывает или скрывает кнопки переключения эффектов, не останавливая визуализации.
// UK: Показує або приховує кнопки перемикання ефектів, не зупиняючи візуалізації.
async function setVisualizerEffectButtonsVisibility(kind, enabled) {
  const isVisualizer = kind === 'visualizer';
  const current = isVisualizer ? showVisualizerEffectButtons : showSpectrogramEffectButtons;
  const next = Boolean(enabled);
  if (current === next) return;
  if (isVisualizer) showVisualizerEffectButtons = next;
  else showSpectrogramEffectButtons = next;
  updateVisualizerSettingsUI();
  if (!(await persistVisualizerPreferences())) {
    if (isVisualizer) showVisualizerEffectButtons = current;
    else showSpectrogramEffectButtons = current;
    updateVisualizerSettingsUI();
  }
}

// EN: Persists whether visualizer animations should run.
// RU: Сохраняет выбор запуска анимаций визуализатора.
// UK: Зберігає вибір запуску анімацій візуалізатора.
async function setVisualizerAnimation(enabled) {
  const previous = visualizerAnimationEnabled;
  visualizerAnimationEnabled = Boolean(enabled);
  updateVisualizerSettingsUI({ redraw: true });
  const runtimeApplied = await syncSpectrumSampling();
  if (!runtimeApplied) {
    visualizerAnimationEnabled = previous;
    updateVisualizerSettingsUI({ redraw: true });
    await syncSpectrumSampling();
    showStatus(t('visualizerSettingsSaveError'), true);
    return;
  }
  if (!(await persistVisualizerPreferences())) {
    visualizerAnimationEnabled = previous;
    updateVisualizerSettingsUI({ redraw: true });
    await syncSpectrumSampling();
  }
}

// EN: Shows or hides the spectrum/spectrogram sections and saves the choice.
// RU: Показывает или скрывает разделы спектра/спектрограммы и сохраняет выбор.
// UK: Показує або приховує розділи спектра/спектрограми та зберігає вибір.
async function setVisualizationVisibility(kind, enabled) {
  const isFrequency = kind === 'frequency';
  const current = isFrequency ? showFrequencyVisualizer : showSpectrogram;
  const next = Boolean(enabled);
  if (current === next) return;
  if (isFrequency) showFrequencyVisualizer = next;
  else showSpectrogram = next;

  if (kind === 'spectrogram' && next) spectrogramState.history = [];
  updateVisualizerSettingsUI({ redraw: true });
  requestAnimationFrame(() => {
    if (showFrequencyVisualizer) resizeSpectrumCanvas();
    if (showSpectrogram) resizeSpectrogramCanvas();
  });

  const runtimeApplied = await syncSpectrumSampling();
  if (!runtimeApplied) {
    if (isFrequency) showFrequencyVisualizer = current;
    else showSpectrogram = current;
    updateVisualizerSettingsUI({ redraw: true });
    await syncSpectrumSampling();
    showStatus(t('visualizerSettingsSaveError'), true);
    return;
  }
  if (!(await persistVisualizerPreferences())) {
    if (isFrequency) showFrequencyVisualizer = current;
    else showSpectrogram = current;
    updateVisualizerSettingsUI({ redraw: true });
    await syncSpectrumSampling();
    requestAnimationFrame(() => {
      if (showFrequencyVisualizer) resizeSpectrumCanvas();
      if (showSpectrogram) resizeSpectrogramCanvas();
    });
  }
}

// EN: UI event bindings connect controls to their settings handlers; related controls call the same shared function to avoid drift.
// RU: Обработчики связывают элементы интерфейса с настройками; дублирующие переключатели используют общие функции для синхронизации.
// UK: Обробники пов'язують елементи інтерфейсу з налаштуваннями; дубльовані перемикачі використовують спільні функції для синхронізації.
languageSelect.addEventListener('change', (event) => setLanguage(event.target.value));
themeSelect.addEventListener('change', (event) => setTheme(event.target.value));
if (themeDayStartTimeInput) themeDayStartTimeInput.addEventListener('change', (event) => { void setThemeScheduleTime('day', event.target.value); });
if (themeNightStartTimeInput) themeNightStartTimeInput.addEventListener('change', (event) => { void setThemeScheduleTime('night', event.target.value); });
if (gtaPaletteToggle) {
  gtaPaletteToggle.addEventListener('click', () => {
    void setGtaPaletteGalleryExpanded(!gtaPaletteGalleryExpanded);
  });
}
if (gtaPaletteGallery) {
  gtaPaletteGallery.addEventListener('click', (event) => {
    const button = event.target.closest('[data-gta-palette]');
    if (button && gtaPaletteGallery.contains(button)) void setGtaPalette(button.dataset.gtaPalette);
  });
  gtaPaletteGallery.addEventListener('keydown', (event) => {
    const buttons = [...gtaPaletteGallery.querySelectorAll('[data-gta-palette]')];
    const currentIndex = buttons.indexOf(event.target.closest('[data-gta-palette]'));
    if (currentIndex < 0 || !buttons.length) return;
    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % buttons.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = buttons.length - 1;
    else return;
    event.preventDefault();
    const nextButton = buttons[nextIndex];
    nextButton.focus();
    void setGtaPalette(nextButton.dataset.gtaPalette);
  });
}
rgbGlowToggle.addEventListener('change', (event) => setRgbGlow(event.target.checked));
if (showUiModeSelectorToggle) showUiModeSelectorToggle.addEventListener('change', (event) => { void setShowUiModeSelector(event.target.checked); });
if (uiModeSelectorDisclosure) uiModeSelectorDisclosure.addEventListener('click', () => { void setUiModeSelectorExpanded(!uiModeSelectorExpanded); });
if (showScrollbarToggle) showScrollbarToggle.addEventListener('change', (event) => { void setShowScrollbar(event.target.checked); });
bindQuickSettingToggle(quickRgbGlowToggle, setRgbGlow);
bindQuickSettingToggle(quickBassBoostToggle, setBassBoostEnabledFromControl);
bindQuickSettingToggle(quickVoiceBoostToggle, setVoiceBoostEnabledFromControl);
bindQuickSettingToggle(quickAutoGenreToggle, setAutoGenreEnabled);
bindServiceProfileControls();
const modeSelectBindings = [
  [compressorModeSelect, 'compressorMode'],
  [peakLimiterModeSelect, 'peakLimiterMode'],
  [spatialEffectsModeSelect, 'spatialEffectsMode'],
  [loudnessNormalizationModeSelect, 'loudnessNormalizationMode']
];
modeSelectBindings.forEach(([control, key]) => control?.addEventListener('change', (event) => { void setAdvancedControlModesPatch({ [key]: event.target.value }); }));
deviceCalibrationModeSelect?.addEventListener('change', (event) => { void setDeviceCalibrationControlMode(event.target.value); });
loudnessNormalizationEnabledToggle?.addEventListener('change', (event) => { void setAdvancedControlModesPatch({ loudnessNormalizationEnabled: event.target.checked }); });
suddenVolumeProtectionToggle?.addEventListener('change', (event) => { void setAdvancedControlModesPatch({ suddenVolumeProtectionEnabled: event.target.checked }); });
const advancedRangeBindings = [
  [compressorManualControls.threshold[0], 'compressorManualThresholdDb'],
  [compressorManualControls.ratio[0], 'compressorManualRatio'],
  [compressorManualControls.attack[0], 'compressorManualAttackMs'],
  [compressorManualControls.release[0], 'compressorManualReleaseMs'],
  [compressorManualControls.makeup[0], 'compressorManualMakeupDb'],
  [peakLimiterManualControls.ceiling[0], 'peakLimiterManualCeilingDb'],
  [peakLimiterManualControls.attack[0], 'peakLimiterManualAttackMs'],
  [peakLimiterManualControls.release[0], 'peakLimiterManualReleaseMs'],
  [loudnessNormalizationTargetSlider, 'loudnessNormalizationTargetLufs'],
  [loudnessNormalizationMaxGainSlider, 'loudnessNormalizationMaxGainDb']
];
advancedRangeBindings.forEach(([control, key]) => {
  if (!control) return;
  control.addEventListener('input', () => {
    const preview = VCPManualAutoControls.normalize({ ...advancedControlModes, [key]: Number(control.value) });
    const output = control.parentElement?.querySelector('output');
    if (!output) return;
    const value = preview[key];
    if (key === 'compressorManualRatio') output.textContent = `${value}:1`;
    else if (key === 'compressorManualMakeupDb') output.textContent = `${value > 0 ? '+' : ''}${value} dB`;
    else if (key === 'peakLimiterManualCeilingDb') output.textContent = `${value.toFixed(1)} dBFS`;
    else if (key === 'loudnessNormalizationTargetLufs') output.textContent = `${value} LUFS`;
    else if (key === 'loudnessNormalizationMaxGainDb') output.textContent = `±${value} dB`;
    else if (key.endsWith('Db')) output.textContent = `${value} dB`;
    else output.textContent = `${value} ms`;
  });
  control.addEventListener('change', () => { void setAdvancedControlModesPatch({ [key]: Number(control.value) }); });
});
compressorToggle.addEventListener('change', (event) => { void setCompressorPreferences(event.target.checked, compressorStrength); });
bindQuickSettingToggle(quickCompressorToggle, (enabled) => setCompressorPreferences(enabled, compressorStrength));
if (compressorStrengthSlider) {
  compressorStrengthSlider.addEventListener('input', () => {
    compressorStrengthValue.textContent = `${compressorStrengthSlider.value}%`;
    compressorStrengthSlider.setAttribute('aria-valuetext', `${compressorStrengthSlider.value}%`);
  });
  compressorStrengthSlider.addEventListener('change', () => { void setCompressorPreferences(compressorEnabled, Number.parseInt(compressorStrengthSlider.value, 10)); });
}
peakLimiterToggle.addEventListener('change', (event) => { void setPeakLimiterEnabled(event.target.checked); });
if (protectionModeSelect) protectionModeSelect.addEventListener('change', (event) => { void setProtectionMode(event.target.value); });
if (parametricEqPreampSlider) {
  parametricEqPreampSlider.addEventListener('input', () => {
    const preview = Number.parseFloat(parametricEqPreampSlider.value);
    if (parametricEqPreampValue && Number.isFinite(preview)) parametricEqPreampValue.textContent = `${preview > 0 ? '+' : ''}${preview.toFixed(1)} dB`;
  });
  parametricEqPreampSlider.addEventListener('change', () => { void setParametricEqPreampDb(parametricEqPreampSlider.value); });
}
bindQuickSettingToggle(quickPeakLimiterToggle, setPeakLimiterEnabled);
showClippingWarningToggle.addEventListener('change', (event) => { void setShowClippingWarning(event.target.checked); });
if (showLimiterOffWarningToggle) showLimiterOffWarningToggle.addEventListener('change', (event) => { void setShowLimiterOffWarning(event.target.checked); });
if (hideInactiveEffectsToggle) hideInactiveEffectsToggle.addEventListener('change', (event) => { void setHideInactiveEffects(event.target.checked); });
showAllMessagesToggle.addEventListener('change', (event) => { void setShowAllMessages(event.target.checked); });
showCaptureStatusIndicatorToggle.addEventListener('change', (event) => { void setShowCaptureStatusIndicator(event.target.checked); });
if (screenshotToolsEnabledToggle) screenshotToolsEnabledToggle.addEventListener('change', (event) => { void setScreenshotToolsEnabled(event.target.checked); });
showQuickSettingsToggle.addEventListener('change', (event) => { void setShowQuickSettings(event.target.checked); });
if (quickSettingsExpandToggle) quickSettingsExpandToggle.addEventListener('click', () => { void setQuickSettingsExpanded(!quickSettingsExpanded); });
if (quickSettingsGrid) {
  quickSettingsGrid.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('.quick-setting-toggle, button, input, select, a')) return;
    const card = target.closest('.quick-setting-card');
    if (!card || !quickSettingsGrid.contains(card)) return;
    const control = card.querySelector('.quick-setting-toggle input[type="checkbox"]');
    if (!control || control.disabled) return;
    event.preventDefault();
    control.click();
  });
}
if (mainDashboardExpandToggle) mainDashboardExpandToggle.addEventListener('click', () => { void setMainDashboardExpanded(!mainDashboardExpanded); });
if (showMediaControlsToggle) showMediaControlsToggle.addEventListener('change', (event) => { void setShowMediaControls(event.target.checked); });
if (mediaControlsExpandToggle) mediaControlsExpandToggle.addEventListener('click', () => { void setMediaControlsExpanded(!mediaControlsExpanded); });
if (graphicEqDisclosure) graphicEqDisclosure.addEventListener('click', () => { graphicEqExpanded = !graphicEqExpanded; updateGraphicEqUI(); void syncSpectrumSampling(); });
if (graphicEqEnabledToggle) graphicEqEnabledToggle.addEventListener('change', (event) => { void setGraphicEqEnabled(event.target.checked); });
if (graphicEqAutoToggle) graphicEqAutoToggle.addEventListener('click', () => { void setGraphicEqAuto(!graphicEqAuto); });
if (graphicEqResetBtn) graphicEqResetBtn.addEventListener('click', () => { void resetGraphicEq(); });
if (parametricEqDisclosure) parametricEqDisclosure.addEventListener('click', () => { parametricEqExpanded = !parametricEqExpanded; updateParametricEqUI(); });
if (parametricEqEnabledToggle) parametricEqEnabledToggle.addEventListener('change', (event) => { void setParametricEqEnabled(event.target.checked); });
if (parametricEqAutoModeSelect) parametricEqAutoModeSelect.addEventListener('change', (event) => { void setParametricEqAuto(event.target.value === 'auto'); });
if (parametricEqModeSelect) parametricEqModeSelect.addEventListener('change', (event) => { void setParametricEqMode(event.target.value); });
if (parametricEqResetBtn) parametricEqResetBtn.addEventListener('click', () => { void resetParametricEq(); });
if (graphicEqPresetSelect) graphicEqPresetSelect.addEventListener('change', (event) => { void applyGraphicEqPreset(event.target.value); });
graphicEqBandInputs.forEach((input, index) => {
  if (!input) return;
  input.addEventListener('input', () => {
    const value = Math.max(-12, Math.min(12, Math.round((Number(input.value) || 0) * 2) / 2));
    const formattedValue = Number.isInteger(value) ? String(value) : value.toFixed(1);
    if (graphicEqBandValues[index]) graphicEqBandValues[index].textContent = `${value > 0 ? '+' : ''}${formattedValue} dB`;
    input.setAttribute('aria-valuetext', `${formattedValue} dB`);
  });
  input.addEventListener('change', () => { void setGraphicEqBand(index, input.value); });
});
const mediaPreviousBtn = document.getElementById('mediaPreviousBtn');
const mediaNextBtn = document.getElementById('mediaNextBtn');
const mediaSeekBackBtn = document.getElementById('mediaSeekBackBtn');
const mediaSeekForwardBtn = document.getElementById('mediaSeekForwardBtn');
// The existing Previous button opens the prior watched YouTube video.
if (mediaPreviousBtn) mediaPreviousBtn.addEventListener('click', () => { void runMediaControl('previous'); });
if (mediaSeekBackBtn) mediaSeekBackBtn.addEventListener('click', () => { void runMediaControl('seekBackward'); });
if (mediaSeekBar) {
  mediaSeekBar.addEventListener('input', () => {
    mediaSeekDragging = true;
    const start = Number(mediaSeekBar.min) || 0;
    const value = Number(mediaSeekBar.value);
    const live = lastMediaTimeline?.live === true;
    if (mediaSeekCurrentTime) mediaSeekCurrentTime.textContent = formatMediaTime(live ? value - start : value);
    const end = Number(mediaSeekBar.max);
    const percent = Number.isFinite(value) && Number.isFinite(end) && end > start
      ? Math.max(0, Math.min(100, ((value - start) / (end - start)) * 100)) : 0;
    mediaSeekBar.style.setProperty('--media-seek-progress', `${percent}%`);
  });
  mediaSeekBar.addEventListener('change', () => {
    const target = Number(mediaSeekBar.value);
    mediaSeekDragging = false;
    if (Number.isFinite(target)) void runMediaControl('seekTo', { seekTargetTime: target });
  });
  mediaSeekBar.addEventListener('blur', () => { mediaSeekDragging = false; });
}
if (mediaPlayPauseBtn) mediaPlayPauseBtn.addEventListener('click', () => { void runMediaControl('toggle'); });
if (mediaSeekForwardBtn) mediaSeekForwardBtn.addEventListener('click', () => { void runMediaControl('seekForward'); });
if (mediaNextBtn) mediaNextBtn.addEventListener('click', () => { void runMediaControl('next'); });
if (mediaShuffleBtn) mediaShuffleBtn.addEventListener('click', () => { void runMediaControl('shuffle'); });
if (mediaRepeatBtn) mediaRepeatBtn.addEventListener('click', () => { void runMediaControl('repeat'); });
const mediaPlaybackPollTimer = window.setInterval(() => {
  if (shouldPollMediaPlaybackState()) void refreshMediaPlaybackState();
}, vcpLowEndDevice ? 2200 : 1500);
// Refresh only the visible clock between slower site-status snapshots.
const mediaSeekDisplayTimer = window.setInterval(() => {
  if (shouldPollMediaPlaybackState() && lastMediaTimeline && !mediaSeekDragging) {
    updateMediaSeekBar(null);
  }
}, vcpLowEndDevice ? 650 : 500);
autoGenreEnabledToggle.addEventListener('change', (event) => { void setAutoGenreEnabled(event.target.checked); });
if (deviceTuningModeSelect) deviceTuningModeSelect.addEventListener('change', (event) => { void setDeviceTuningMode(event.target.value); });
if (deviceTuningHeadphonesBtn) deviceTuningHeadphonesBtn.addEventListener('click', () => { void setDeviceTuningMode('headphones'); });
if (deviceTuningSpeakersBtn) deviceTuningSpeakersBtn.addEventListener('click', () => { void setDeviceTuningMode('speakers'); });
if (audioOutputChooseBtn) audioOutputChooseBtn.addEventListener('click', () => { void chooseAudioOutputDevice(); });
if (audioOutputDeviceSelect) audioOutputDeviceSelect.addEventListener('change', (event) => { void applyEnumeratedAudioOutputDevice(event.target.value); });
if (audioOutputDefaultBtn) audioOutputDefaultBtn.addEventListener('click', () => { void useSystemDefaultAudioOutput(); });
if (deviceTuningDetectButton) deviceTuningDetectButton.addEventListener('click', () => { void detectAudioOutputProfile({ applyAudio: true, persist: true, showProgress: true, timeoutMs: 1300 }); });
if (deviceCalibrationTargetCurveSelect) {
  deviceCalibrationTargetCurveSelect.addEventListener('change', async () => {
    const previous = deviceCalibrationTargetCurve;
    const next = ['flat', 'warm', 'bright'].includes(deviceCalibrationTargetCurveSelect.value) ? deviceCalibrationTargetCurveSelect.value : 'flat';
    deviceCalibrationTargetCurve = next;
    try { await writeLocalSettings({ deviceCalibrationTargetCurve }); updateDeviceTuningUI(); }
    catch (_) { deviceCalibrationTargetCurve = previous; updateDeviceTuningUI(); showStatus(t('settingsSaveError'), true); }
  });
}
if (deviceCalibrationImportBtn) deviceCalibrationImportBtn.addEventListener('click', () => deviceCalibrationFile?.click());
if (deviceCalibrationFile) deviceCalibrationFile.addEventListener('change', (event) => { void importDeviceCalibration(event.target.files?.[0]); });
if (deviceCalibrationExportBtn) deviceCalibrationExportBtn.addEventListener('click', exportDeviceCalibration);
if (deviceTuningStrengthSlider) {
  deviceTuningStrengthSlider.addEventListener('input', (event) => {
    const next = Number.parseInt(event.target.value, 10);
    if (Number.isInteger(next) && next >= 0 && next <= 100) {
      deviceTuningStrength = next;
      updateDeviceTuningUI();
    }
  });
  deviceTuningStrengthSlider.addEventListener('change', (event) => { void saveDeviceTuningStrength(Number.parseInt(event.target.value, 10)); });
}
if (navigator.mediaDevices && typeof navigator.mediaDevices.addEventListener === 'function') {
  navigator.mediaDevices.addEventListener('devicechange', () => {
    if (!settingsPreferencesReady) return;
    void (async () => {
      const state = await refreshAudioOutputAvailability({ handleReconnect: true });
      if (state.connected && deviceTuningMode === 'auto') {
        await detectAudioOutputProfile({ applyAudio: true, persist: true, showProgress: false, timeoutMs: 700 });
      } else if (currentTabHasCapture()) {
        await sendVolume(Number.parseInt(slider.value, 10));
      }
    })().catch((error) => console.debug('Audio device-change recovery failed:', error?.message || error));
  });
}
nightModeToggle.addEventListener('change', (event) => { void setNightModeEnabled(event.target.checked); });
bindQuickSettingToggle(quickNightModeToggle, setNightModeEnabled);
if (visualizerEffectPrev) visualizerEffectPrev.addEventListener('click', () => { void cycleVisualizerEffect(-1); });
if (visualizerEffectNext) visualizerEffectNext.addEventListener('click', () => { void cycleVisualizerEffect(1); });
if (spectrogramEffectPrev) spectrogramEffectPrev.addEventListener('click', () => { void cycleSpectrogramEffect(-1); });
if (spectrogramEffectNext) spectrogramEffectNext.addEventListener('click', () => { void cycleSpectrogramEffect(1); });
visualizerStyleSelect.addEventListener('change', async (event) => {
  const next = event.target.value;
  if (!VISUALIZER_STYLES.includes(next)) return;
  const previous = visualizerStyle;
  visualizerStyle = next;
  updateVisualizerSettingsUI({ redraw: true, redrawSpectrogram: false });
  if (!(await persistVisualizerPreferences())) {
    visualizerStyle = previous;
    updateVisualizerSettingsUI({ redraw: true, redrawSpectrogram: false });
  }
});
visualizerPaletteSelect.addEventListener('change', (event) => {
  void setFrequencyPaletteMode(event.target.value);
});
// EN: Persists a single visual effect option and redraws the affected visualization.
// RU: Сохраняет один параметр визуального эффекта и перерисовывает нужную область.
// UK: Зберігає один параметр візуального ефекту та перемальовує відповідну область.
async function setVisualizerEffectToggle(key, nextValue) {
  const options = {
    visualizerGlowEnabled: { get: () => visualizerGlowEnabled, set: (value) => { visualizerGlowEnabled = value; } },
    visualizerPeakHoldEnabled: { get: () => visualizerPeakHoldEnabled, set: (value) => { visualizerPeakHoldEnabled = value; } },
    spectrogramGridEnabled: { get: () => spectrogramGridEnabled, set: (value) => { spectrogramGridEnabled = value; } },
    spectrogramSmoothingEnabled: { get: () => spectrogramSmoothingEnabled, set: (value) => { spectrogramSmoothingEnabled = value; } },
    spectrogramGlowEnabled: { get: () => spectrogramGlowEnabled, set: (value) => { spectrogramGlowEnabled = value; } }
  };
  const option = options[key];
  if (!option) return;
  const previous = option.get();
  option.set(Boolean(nextValue));
  const isFrequencyEffect = key.startsWith('visualizer');
  const redrawOptions = { redraw: true, redrawFrequency: isFrequencyEffect, redrawSpectrogram: !isFrequencyEffect };
  updateVisualizerSettingsUI(redrawOptions);
  if (!(await persistVisualizerPreferences())) {
    option.set(previous);
    updateVisualizerSettingsUI(redrawOptions);
  }
}
visualizerGlowToggle.addEventListener('change', (event) => { void setVisualizerEffectToggle('visualizerGlowEnabled', event.target.checked); });
visualizerPeakHoldToggle.addEventListener('change', (event) => { void setVisualizerEffectToggle('visualizerPeakHoldEnabled', event.target.checked); });
Object.entries(visualizerMeterToggles).forEach(([key, toggle]) => {
  if (toggle) toggle.addEventListener('change', (event) => { void setVisualizerMeterVisibility(key, event.target.checked); });
});
spectrogramGridToggle.addEventListener('change', (event) => { void setVisualizerEffectToggle('spectrogramGridEnabled', event.target.checked); });
spectrogramSmoothingToggle.addEventListener('change', (event) => { void setVisualizerEffectToggle('spectrogramSmoothingEnabled', event.target.checked); });
spectrogramGlowToggle.addEventListener('change', (event) => { void setVisualizerEffectToggle('spectrogramGlowEnabled', event.target.checked); });
visualizerSensitivitySlider.addEventListener('input', (event) => {
  const value = Number.parseInt(event.target.value, 10);
  if (!Number.isInteger(value) || value < 50 || value > 200 || value % 25 !== 0) return;
  visualizerSensitivity = value;
  updateVisualizerSettingsUI({ redraw: true });
});
visualizerSensitivitySlider.addEventListener('change', async () => {
  if (!(await persistVisualizerPreferences())) {
    visualizerSensitivity = savedVisualizerSensitivity;
    updateVisualizerSettingsUI({ redraw: true });
  } else {
    savedVisualizerSensitivity = visualizerSensitivity;
  }
});
visualizerBandsSelect.addEventListener('change', async (event) => {
  const next = Number.parseInt(event.target.value, 10);
  if (!VISUALIZER_BAND_OPTIONS.includes(next)) return;
  const previous = visualizerBands;
  visualizerBands = next;
  resizeSpectrumBuffers(next);
  spectrogramState.history = [];
  updateVisualizerSettingsUI({ clearHistory: true, redraw: true });
  if (!(await persistVisualizerPreferences())) {
    visualizerBands = previous;
    resizeSpectrumBuffers(previous);
    updateVisualizerSettingsUI({ clearHistory: true, redraw: true });
    return;
  }
  const processorUpdated = await persistVisualizerOptionsToBackground();
  if (!processorUpdated && spectrumState.captureActive) {
    visualizerBands = previous;
    resizeSpectrumBuffers(previous);
    updateVisualizerSettingsUI({ clearHistory: true, redraw: true });
    await writeLocalSettings({ visualizerBands: previous }).catch(() => {});
    await persistVisualizerOptionsToBackground();
    showStatus(t('visualizerSettingsSaveError'), true);
  }
});
if (saveTrackProfileBtn) saveTrackProfileBtn.addEventListener('click', () => { void saveCurrentTrackProfile(); });
if (applyTrackProfileBtn) applyTrackProfileBtn.addEventListener('click', () => { void applyCurrentTrackProfile(); });
if (dismissTrackProfileSuggestionBtn) dismissTrackProfileSuggestionBtn.addEventListener('click', () => {
  if (currentTrackProfileContext) dismissedTrackProfileTrackId = currentTrackProfileContext.trackId;
  updateTrackProfileCardUI();
});
if (applyTrackProfileDashboardBtn) applyTrackProfileDashboardBtn.addEventListener('click', () => { void applyCurrentTrackProfile(); });
if (dismissTrackProfileDashboardBtn) dismissTrackProfileDashboardBtn.addEventListener('click', () => {
  if (currentTrackProfileContext) dismissedTrackProfileTrackId = currentTrackProfileContext.trackId;
  updateTrackProfileCardUI();
});
if (deleteTrackProfileBtn) deleteTrackProfileBtn.addEventListener('click', () => { void deleteCurrentTrackProfile(); });

if (holidayVisualizerModeToggle) {
  holidayVisualizerModeToggle.addEventListener('change', async () => {
    if (!SEASONAL_FEATURES_BUILD_ENABLED) {
      holidayVisualizerModeToggle.checked = false;
      return;
    }
    const previousHolidayMode = holidayVisualizerModeEnabled;
    const nextHolidayMode = holidayVisualizerModeToggle.checked === true;

    // Persist this preference immediately and independently from the general
    // settings write queue. The popup may be dismissed as soon as the user
    // clicks outside it, so this small write must be submitted straight away.
    const holidayModeWrite = chrome.storage.local.set({ holidayVisualizerModeEnabled: nextHolidayMode });
    holidayVisualizerModeEnabled = nextHolidayMode;
    updateVisualizerSettingsUI({ redraw: true });

    try {
      await holidayModeWrite;
      showStatus(t(holidayVisualizerModeEnabled ? 'holidayVisualizerModeApplied' : 'holidayVisualizerModeDisabled'));
    } catch (error) {
      holidayVisualizerModeEnabled = previousHolidayMode;
      updateVisualizerSettingsUI({ redraw: true });
      showStatus(t('visualizerSettingsSaveError'), true);
      console.warn('Could not persist seasonal mode:', error?.message || error);
    }
  });
}

// Keep multiple extension windows in sync if the preference changes elsewhere.
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !Object.prototype.hasOwnProperty.call(changes, 'holidayVisualizerModeEnabled')) return;
  const nextHolidayMode = changes.holidayVisualizerModeEnabled.newValue === true;
  if (nextHolidayMode === holidayVisualizerModeEnabled) return;
  holidayVisualizerModeEnabled = nextHolidayMode;
  updateVisualizerSettingsUI({ redraw: true });
});
spectrogramPaletteSelect.addEventListener('change', (event) => {
  void setSpectrogramPaletteMode(event.target.value);
});
spectrogramDurationSelect.addEventListener('change', async (event) => {
  const next = Number.parseInt(event.target.value, 10);
  if (!SPECTROGRAM_DURATIONS.includes(next)) return;
  const previous = spectrogramDuration;
  spectrogramDuration = next;
  updateVisualizerSettingsUI({ redraw: true });
  if (!(await persistVisualizerPreferences())) {
    spectrogramDuration = previous;
    updateVisualizerSettingsUI({ redraw: true });
  }
});
visualizerAnimationToggle.addEventListener('change', (event) => { void setVisualizerAnimation(event.target.checked); });
showFrequencyVisualizerToggle.addEventListener('change', (event) => { void setVisualizationVisibility('frequency', event.target.checked); });
showSpectrogramToggle.addEventListener('change', (event) => { void setVisualizationVisibility('spectrogram', event.target.checked); });
showVisualizerEffectButtonsToggle.addEventListener('change', (event) => { void setVisualizerEffectButtonsVisibility('visualizer', event.target.checked); });
showSpectrogramEffectButtonsToggle.addEventListener('change', (event) => { void setVisualizerEffectButtonsVisibility('spectrogram', event.target.checked); });
showBassBoostPanelToggle.addEventListener('change', (event) => { void setAudioPanelVisibility('bass', event.target.checked); });
showVoiceBoostPanelToggle.addEventListener('change', (event) => { void setAudioPanelVisibility('voice', event.target.checked); });
energySavingToggle.addEventListener('change', (event) => { void setEnergySavingPreferences(event.target.checked, energySavingMode); });
energySavingModeSelect.addEventListener('change', (event) => { void setEnergySavingPreferences(energySavingEnabled, event.target.value); });
settingsBtn.addEventListener('click', () => setSettingsPanelOpen(settingsPanel.hidden));

// Open the complete app in a dedicated 620 × 760 window.
// The action popup is styled at 800 px wide and capped at 600 px high; the expanded window has extra vertical room.
async function openExpandedAppWindow() {
  let targetTabId = currentTabId;
  // The action popup can be clicked before its asynchronous startup finishes.
  // Resolve the originating player tab here as a safe fallback before the popup closes.
  if (!Number.isInteger(targetTabId)) {
    const [sourceTab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    if (sourceTab && Number.isInteger(sourceTab.id) && getSupportedPlatformForUrl(sourceTab.url)) {
      targetTabId = sourceTab.id;
      currentTabId = sourceTab.id;
    }
  }
  const targetTabPart = Number.isInteger(targetTabId) ? `&targetTabId=${encodeURIComponent(targetTabId)}` : '';
  const url = `${chrome.runtime.getURL('popup.html')}?expanded=1${targetTabPart}`;
  try {
    await chrome.windows.create({
      url,
      type: 'popup',
      width: 620,
      height: 760,
      focused: true
    });
    window.close();
  } catch (error) {
    console.warn('Could not create the expanded app window; opening a tab instead:', error?.message || error);
    try {
      await chrome.tabs.create({ url, active: true });
      window.close();
    } catch (fallbackError) {
      console.error('Could not open the expanded app view:', fallbackError);
      showStatus(t('expandWindowError'), true);
    }
  }
}

expandWindowBtn?.addEventListener('click', () => { void openExpandedAppWindow(); });

// Full-panel presentation is opened in a normal extension tab so the layout can grow
// beyond the Chrome action-popup height. Its temporary UI overrides are never persisted.
function isSettingsCapturePreset(preset) {
  return ['github-settings', 'github-ab-oscilloscope', 'github-audio-tools'].includes(preset);
}

async function resolveShowcaseSourceTabId() {
  // Prefer the tab that actually owns the live tabCapture stream. The active
  // browser tab may be a different supported player and must not steal the
  // showcase's spectrum source.
  const status = await chrome.runtime.sendMessage({ type: 'GET_CAPTURE_STATUS' }).catch(() => null);
  if (status?.active === true && Number.isInteger(status.tabId)) {
    const capturedTab = await chrome.tabs.get(status.tabId).catch(() => null);
    if (capturedTab && getSupportedPlatformForUrl(capturedTab.url)) return capturedTab.id;
  }
  if (Number.isInteger(currentTabId) && currentTabSupportsCapture) return currentTabId;
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  if (activeTab && Number.isInteger(activeTab.id) && getSupportedPlatformForUrl(activeTab.url)) return activeTab.id;
  return null;
}

async function navigateToShowcasePreset(preset) {
  const allowedPresets = new Set([
    'github-main', 'github-settings', 'github-ab-oscilloscope', 'github-audio-tools',
    'github-graphic-eq', 'github-quick-settings', 'github-monitoring', 'github-spectrogram'
  ]);
  if (!allowedPresets.has(preset)) return;
  const settingsMode = isSettingsCapturePreset(preset);
  const modeParam = settingsMode ? 'settingsShowcase=1' : 'showcase=1';
  const params = new URLSearchParams(window.location.search);
  const sourceTabId = Number(params.get('sourceTabId')) || (currentTabSupportsCapture ? currentTabId : null);
  const sourcePart = Number.isInteger(sourceTabId) && sourceTabId > 0 ? `&sourceTabId=${encodeURIComponent(sourceTabId)}` : '';
  const url = `${chrome.runtime.getURL('popup.html')}?${modeParam}&preset=${encodeURIComponent(preset)}${sourcePart}`;
  preserveVisualizerSamplingOnPageHide = currentTabHasCapture() && Number.isInteger(sourceTabId) && capturedTabId === sourceTabId;
  if (preserveVisualizerSamplingOnPageHide) {
    await chrome.runtime.sendMessage({ type: 'VISUALIZER_HANDOFF' }).catch(() => null);
  }
  window.location.href = url;
}

async function openShowcaseMode(preset = 'github-main') {
  try {
    const sourceTabId = await resolveShowcaseSourceTabId();
    const sourcePart = Number.isInteger(sourceTabId) ? `&sourceTabId=${encodeURIComponent(sourceTabId)}` : '';
    const url = `${chrome.runtime.getURL('popup.html')}?showcase=1&preset=${encodeURIComponent(preset)}${sourcePart}`;
    preserveVisualizerSamplingOnPageHide = Number.isInteger(sourceTabId) && extensionCaptureActive && capturedTabId === sourceTabId;
    if (preserveVisualizerSamplingOnPageHide) {
      await chrome.runtime.sendMessage({ type: 'VISUALIZER_HANDOFF' }).catch(() => null);
    }
    await chrome.tabs.create({ url, active: true });
  } catch (error) {
    preserveVisualizerSamplingOnPageHide = false;
    console.warn('Could not open showcase mode:', error?.message || error);
    showStatus(t('showcaseOpenError'), true);
  }
}

async function openSettingsShowcaseMode(preset = 'github-settings') {
  try {
    const sourceTabId = await resolveShowcaseSourceTabId();
    const sourcePart = Number.isInteger(sourceTabId) ? `&sourceTabId=${encodeURIComponent(sourceTabId)}` : '';
    const url = `${chrome.runtime.getURL('popup.html')}?settingsShowcase=1&preset=${encodeURIComponent(preset)}${sourcePart}`;
    preserveVisualizerSamplingOnPageHide = Number.isInteger(sourceTabId) && extensionCaptureActive && capturedTabId === sourceTabId;
    if (preserveVisualizerSamplingOnPageHide) {
      await chrome.runtime.sendMessage({ type: 'VISUALIZER_HANDOFF' }).catch(() => null);
    }
    await chrome.tabs.create({ url, active: true });
  } catch (error) {
    preserveVisualizerSamplingOnPageHide = false;
    console.warn('Could not open settings showcase mode:', error?.message || error);
    showStatus(t('showcaseOpenError'), true);
  }
}

async function openMainShowcaseFromSettings() {
  await openShowcaseMode('github-main');
}

function getShowcaseCaptureConfig(preset) {
  const configs = {
    'github-main': { selector: '.app', file: 'github-main-dashboard', titleKey: null, subtitleKey: null, branding: false },
    'github-settings': { selector: '#settingsPanel', file: 'github-settings', titleKey: 'settingsShowcaseToolbarTitle', subtitleKey: 'settingsShowcaseToolbarHint', branding: true },
    'github-ab-oscilloscope': { selector: '.ab-waveform-panel', file: 'github-ab-oscilloscope', titleKey: 'abWaveformTitle', subtitleKey: 'abWaveformDescription', branding: true },
    'github-audio-tools': { selector: '#settingsCategoryAdvancedTools', file: 'github-audio-tools', titleKey: 'audioToolsTitle', subtitleKey: 'audioToolsDescription', branding: true },
    'github-graphic-eq': { selector: '#graphicEqPanel', file: 'github-graphic-equalizer', titleKey: 'mediaEqualizerTitle', subtitleKey: 'mediaEqualizerHint', branding: true },
    'github-quick-settings': { selector: '#quickSettingsPanel', file: 'github-quick-settings', titleKey: 'quickSettingsTitle', subtitleKey: 'quickSettingsDescription', branding: true },
    'github-monitoring': { selector: '.main-monitoring-section', file: 'github-audio-monitoring', titleKey: 'monitoringSection', subtitleKey: 'visualizerSubtitle', branding: true },
    'github-spectrogram': { selector: '.spectrogram-panel', file: 'github-spectrogram', titleKey: 'spectrogramTitle', subtitleKey: 'spectrogramSubtitle', branding: true }
  };
  return configs[preset] || configs[isSettingsShowcaseMode ? 'github-settings' : 'github-main'];
}

function updateShowcaseCaptureFormatUI() {
  if (!showcaseCaptureBtn) return;
  const isGif = showcaseCaptureFormatSelect?.value === 'gif';
  showcaseCaptureBtn.textContent = t(isGif ? 'showcaseCaptureGifButton' : (isSettingsShowcaseMode ? 'showcaseSettingsCaptureButton' : 'showcaseCaptureButton'));
}

async function waitForRenderedSpectrogramRevision(afterRevision, timeoutMs) {
  const deadline = performance.now() + Math.max(300, Math.min(4000, Number(timeoutMs) || 1200));
  while (spectrogramState.renderedRevision <= afterRevision && performance.now() < deadline) {
    await new Promise((resolve) => window.setTimeout(resolve, 20));
  }
  return spectrogramState.renderedRevision > afterRevision;
}

function isLiveSpectrogramAvailable() {
  const freshnessMs = Math.max(1500, getEnergySavingSampleIntervalMs() * 6);
  const recentHistory = spectrogramState.history.slice(0, 6);
  const containsLiveEnergy = recentHistory.some((frame) =>
    Array.isArray(frame) && frame.some((value) => Number.isFinite(value) && value > 0.001)
  );
  return currentTabHasCapture() && spectrumState.captureActive === true && spectrumState.hasSignal === true &&
    containsLiveEnergy && spectrogramState.frameRevision > 0 &&
    spectrogramState.lastFrameAt > 0 && performance.now() - spectrogramState.lastFrameAt <= freshnessMs;
}

async function waitForLiveSpectrogram(timeoutMs = 6500) {
  const deadline = performance.now() + Math.max(1000, Math.min(10000, Number(timeoutMs) || 6500));
  while (performance.now() < deadline) {
    const hasRenderedCurrentFrame = spectrogramState.renderedRevision >= spectrogramState.frameRevision;
    if (isLiveSpectrogramAvailable() && hasRenderedCurrentFrame && spectrogramCanvas?.width > 1 && spectrogramCanvas?.height > 1) {
      return true;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 40));
  }
  return false;
}

async function downloadShowcaseScreenshot() {
  if ((!isShowcaseMode && !isSettingsShowcaseMode) || !globalThis.VCPShowcaseTools || !showcaseCaptureBtn) return;
  const preset = showcasePresetSelect?.value || showcasePreset;
  const isSpectrogramPreset = preset === 'github-spectrogram';
  const config = getShowcaseCaptureConfig(preset);
  const root = document.querySelector(config.selector);
  if (!root) {
    if (showcaseCaptureStatus) showcaseCaptureStatus.textContent = t('showcaseCaptureError');
    return;
  }
  const format = showcaseCaptureFormatSelect?.value === 'gif' ? 'gif' : 'png';
  const date = new Date().toISOString().slice(0, 10);
  const version = chrome.runtime.getManifest().version;
  let lastCapturedSpectrogramRevision = spectrogramState.renderedRevision;

  if (isSpectrogramPreset) {
    if (!showSpectrogram || spectrogramPanel?.hidden) {
      showSpectrogram = true;
      updateVisualizerSettingsUI({ redraw: false });
    }
    spectrogramInViewport = true;
    spectrogramPanel?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    resizeSpectrogramCanvas();
    // Reclaim the real analyser explicitly after the popup-to-showcase handoff.
    // Then wait for fresh FFT packets and the existing canvas renderer to commit them.
    const samplingStarted = await syncSpectrumSampling();
    const liveFrameReady = samplingStarted && await waitForLiveSpectrogram(7500);
    if (!liveFrameReady) {
      if (showcaseCaptureStatus) showcaseCaptureStatus.textContent = t('showcaseSpectrogramNoLiveData');
      return;
    }
    lastCapturedSpectrogramRevision = spectrogramState.renderedRevision;
  }

  const refreshShowcaseFrame = async (frameIndex) => {
    if (!isSpectrogramPreset || format !== 'gif' || frameIndex === 0) return;
    const timeoutMs = Math.max(900, Math.min(2400, getEnergySavingSampleIntervalMs() * 8));
    const hasNewLiveRender = await waitForRenderedSpectrogramRevision(lastCapturedSpectrogramRevision, timeoutMs);
    if (!hasNewLiveRender || !isLiveSpectrogramAvailable()) {
      const error = new Error('The live spectrogram stopped receiving new audio frames during GIF capture.');
      error.code = 'NO_LIVE_SPECTROGRAM_DATA';
      throw error;
    }
    lastCapturedSpectrogramRevision = spectrogramState.renderedRevision;
  };
  const captureOptions = {
    filename: `volume-controller-pro-${version}-${config.file}-${date}`,
    scale: format === 'gif' ? 1.4 : 2,
    maxFramePixels: 3_500_000,
    beforeFrame: refreshShowcaseFrame,
    title: config.branding ? t(config.titleKey) : undefined,
    subtitle: config.branding ? t(config.subtitleKey) : undefined,
    version: config.branding ? version : undefined
  };
  showcaseCaptureBtn.disabled = true;
  if (showcaseCaptureStatus) showcaseCaptureStatus.textContent = t('showcaseCaptureWorking');
  try {
    const result = format === 'gif'
      ? await globalThis.VCPShowcaseTools.captureElementToGif(root, {
        ...captureOptions,
        frameCount: isSpectrogramPreset ? 16 : 20,
        frameDelayMs: isSpectrogramPreset ? 120 : 100,
        onProgress: (current, total) => {
          if (showcaseCaptureStatus) showcaseCaptureStatus.textContent = t('showcaseCaptureGifProgress', { current, total });
        }
      })
      : await globalThis.VCPShowcaseTools.captureElementToPng(root, captureOptions);
    if (showcaseCaptureStatus) {
      const warningText = result.warnings && result.warnings.length
        ? ` · ${t('showcaseCaptureWarnings', { count: result.warnings.length })} · ${t('showcaseCaptureWarningDetails')}`
        : '';
      const resultText = format === 'gif'
        ? `${t('showcaseCaptureGifSuccess')} · ${result.frameCount} frames · ${result.width}×${result.height}`
        : `${t('showcaseCaptureSuccess')} · ${result.width}×${result.height}`;
      showcaseCaptureStatus.textContent = `${resultText}${warningText}`;
      if (result.warnings && result.warnings.length) console.warn('Showcase capture completed with asset warnings:', result.warnings);
    }
  } catch (error) {
    console.error('Showcase screenshot failed:', error);
    if (showcaseCaptureStatus) {
      showcaseCaptureStatus.textContent = error?.code === 'NO_LIVE_SPECTROGRAM_DATA'
        ? t('showcaseSpectrogramNoLiveData')
        : t(format === 'gif' ? 'showcaseCaptureGifError' : 'showcaseCaptureError');
    }
  } finally {
    showcaseCaptureBtn.disabled = false;
    updateShowcaseCaptureFormatUI();
  }
}

async function downloadOrdinaryViewScreenshot() {
  if (!globalThis.VCPShowcaseTools || !viewCaptureModeBtn) return;
  viewCaptureModeBtn.disabled = true;
  try {
    const root = document.querySelector('.app');
    if (!root) throw new Error('The main application panel is unavailable');
    const date = new Date().toISOString().slice(0, 10);
    const result = await globalThis.VCPShowcaseTools.captureElementToPng(root, {
      filename: `volume-controller-pro-${chrome.runtime.getManifest().version}-ordinary-view-${date}`,
      scale: 2
    });
    const warningText = result.warnings && result.warnings.length
      ? ` · ${t('showcaseCaptureWarnings', { count: result.warnings.length })} · ${t('showcaseCaptureWarningDetails')}`
      : '';
    showStatus(`${t('viewCaptureSuccess')} · ${result.width}×${result.height}${warningText}`, Boolean(warningText));
    if (result.warnings && result.warnings.length) console.warn('Ordinary-view PNG completed with asset warnings:', result.warnings);
  } catch (error) {
    console.error('Ordinary-view screenshot failed:', error);
    showStatus(t('viewCaptureError'), true);
  } finally {
    viewCaptureModeBtn.disabled = false;
  }
}

if (showcaseModeBtn) showcaseModeBtn.addEventListener('click', () => { void openShowcaseMode(); });
if (viewCaptureModeBtn) viewCaptureModeBtn.addEventListener('click', () => { void downloadOrdinaryViewScreenshot(); });
if (settingsShowcaseModeBtn) settingsShowcaseModeBtn.addEventListener('click', () => { void openSettingsShowcaseMode(); });
if (showcaseSettingsBtn) showcaseSettingsBtn.addEventListener('click', () => { void openSettingsShowcaseMode(); });
if (showcaseMainBtn) showcaseMainBtn.addEventListener('click', () => { void openMainShowcaseFromSettings(); });
if (showcaseCaptureBtn) showcaseCaptureBtn.addEventListener('click', () => { void downloadShowcaseScreenshot(); });
if (showcasePresetSelect) showcasePresetSelect.addEventListener('change', () => { void navigateToShowcasePreset(showcasePresetSelect.value); });
if (showcaseCaptureFormatSelect) showcaseCaptureFormatSelect.addEventListener('change', updateShowcaseCaptureFormatUI);
if (showcasePresetSelect) showcasePresetSelect.value = showcasePreset;
if (showcaseCaptureFormatSelect) showcaseCaptureFormatSelect.value = showcasePreset === 'github-spectrogram' ? 'gif' : 'png';
updateShowcaseCaptureFormatUI();
if (showcaseExitBtn) showcaseExitBtn.addEventListener('click', () => {
  window.location.href = chrome.runtime.getURL('popup.html');
});

// All controls apply immediately; Done simply closes the popup when the user finishes.
doneButton?.addEventListener('click', () => window.close());
if (enableExtensionBtn) enableExtensionBtn.addEventListener('click', () => { void enableCaptureForCurrentTab(); });
if (disableExtensionBtn) disableExtensionBtn.addEventListener('click', () => { void disableCapture(); });
settingsCloseBtn.addEventListener('click', () => setSettingsPanelOpen(false));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !settingsPanel.hidden) setSettingsPanelOpen(false);
});
systemThemeQuery.addEventListener?.('change', () => {
  if (themeMode === 'system') applyTheme('system');
});
const scheduledThemeRefreshTimer = window.setInterval(() => {
  if (themeMode !== 'schedule') return;
  const desiredTheme = getScheduledTheme();
  if (document.body.dataset.theme !== desiredTheme) applyTheme('schedule');
}, 30_000);

profilePresetBtns.forEach((button) => {
  button.addEventListener('click', () => applyAudioPreset(button.dataset.profile));
});

audioProfilesWorkspaceTab?.addEventListener('click', () => setProfileWorkspaceTab('profiles'));
soundPresetsWorkspaceTab?.addEventListener('click', () => setProfileWorkspaceTab('soundPresets'));
[audioProfilesWorkspaceTab, soundPresetsWorkspaceTab].filter(Boolean).forEach((tab) => {
  tab.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const nextTab = event.key === 'Home' || event.key === 'ArrowLeft'
      ? audioProfilesWorkspaceTab : soundPresetsWorkspaceTab;
    const chosenTab = event.key === 'End' ? soundPresetsWorkspaceTab : nextTab;
    setProfileWorkspaceTab(chosenTab === soundPresetsWorkspaceTab ? 'soundPresets' : 'profiles');
    chosenTab?.focus();
  });
});

exportSoundPresetsBtn?.addEventListener('click', () => exportSoundPresetLibrary());
function openSoundPresetsImportFlow() {
  const isStandaloneImportTab = new URLSearchParams(window.location.search).get('soundPresetsImportTab') === '1';
  if (isStandaloneImportTab) {
    soundPresetsImportFile?.click();
    return 'picker';
  }
  const importTabUrl = `${chrome.runtime.getURL('popup.html')}?soundPresetsImportTab=1`;
  chrome.tabs.create({ url: importTabUrl }).catch((error) => {
    console.warn('Could not open the standalone sound preset import tab:', error?.message || error);
    soundPresetsImportFile?.click();
  });
  return 'tab';
}
importSoundPresetsBtn?.addEventListener('click', openSoundPresetsImportFlow);
soundPresetsImportFile?.addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  void importSoundPresetLibrary(file);
});

if (smartScenesEnabledToggle) {
  smartScenesEnabledToggle.addEventListener('change', (event) => {
    void setSmartScenesEnabled(event.target.checked);
  });
}

stereoWidthSlider?.addEventListener('input', (event) => {
  const value = Number.parseInt(event.target.value, 10);
  stereoWidth = Number.isInteger(value) ? Math.max(0, Math.min(150, value)) : 100;
  updateProfessionalDspUI();
});
stereoWidthSlider?.addEventListener('change', (event) => { void setProfessionalDspOption('stereoWidth', Number.parseInt(event.target.value, 10)); });
crossfeedToggle?.addEventListener('change', (event) => { void setProfessionalDspOption('crossfeedEnabled', event.target.checked); });
crossfeedAmountSlider?.addEventListener('input', (event) => { crossfeedAmount = Math.max(0, Math.min(100, Number.parseInt(event.target.value, 10) || 0)); updateProfessionalDspUI(); });
crossfeedAmountSlider?.addEventListener('change', (event) => { void setProfessionalDspOption('crossfeedAmount', Number.parseInt(event.target.value, 10)); });
bassEnhancerToggle?.addEventListener('change', (event) => { void setProfessionalDspOption('bassEnhancerEnabled', event.target.checked); });
bassEnhancerAmountSlider?.addEventListener('input', (event) => { bassEnhancerAmount = Math.max(0, Math.min(100, Number.parseInt(event.target.value, 10) || 0)); updateProfessionalDspUI(); });
bassEnhancerAmountSlider?.addEventListener('change', (event) => { void setProfessionalDspOption('bassEnhancerAmount', Number.parseInt(event.target.value, 10)); });
spatialToggle?.addEventListener('change', (event) => { void setProfessionalDspOption('spatialEnabled', event.target.checked); });
spatialAmountSlider?.addEventListener('input', (event) => { spatialAmount = Math.max(0, Math.min(100, Number.parseInt(event.target.value, 10) || 0)); updateProfessionalDspUI(); });
spatialAmountSlider?.addEventListener('change', (event) => { void setProfessionalDspOption('spatialAmount', Number.parseInt(event.target.value, 10)); });

applyRecommendedSettingsBtn?.addEventListener('click', () => {
  if (window.confirm(t('recommendedSettingsConfirm'))) void applyRecommendedSettings();
});

factoryResetBtn.addEventListener('click', () => {
  if (window.confirm(t('factoryResetConfirm'))) resetFactorySettings();
});
exportSettingsBtn.addEventListener('click', () => { void exportSettingsToCfg(); });
function openSettingsImportFlow() {
  // The action popup may be dismissed by the native file chooser on some OSes.
  // Open the same extension UI as a normal tab; there the chooser does not depend
  // on the transient action-popup lifetime. The user clicks Import once more there.
  const isStandaloneImportTab = new URLSearchParams(window.location.search).get('settingsImportTab') === '1';
  if (isStandaloneImportTab) {
    settingsImportFile.click();
    return 'picker';
  }
  const importTabUrl = `${chrome.runtime.getURL('popup.html')}?settingsImportTab=1`;
  chrome.tabs.create({ url: importTabUrl }).catch((error) => {
    console.warn('Could not open the standalone import tab:', error?.message || error);
    settingsImportFile.click();
  });
  return 'tab';
}
importSettingsBtn.addEventListener('click', openSettingsImportFlow);
settingsImportFile.addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  void importSettingsFromCfg(file);
});


/* Advanced Audio Tools 5.2.0 controller */
const audioCompareAButton = document.getElementById('audioCompareAButton');
const audioCompareBButton = document.getElementById('audioCompareBButton');
const audioBypassButton = document.getElementById('audioBypassButton');
const audioCompareStatus = document.getElementById('audioCompareStatus');
const audioToolsStateBadge = document.getElementById('audioToolsStateBadge');
const customAudioProfileSelect = document.getElementById('customAudioProfileSelect');
const customAudioProfileName = document.getElementById('customAudioProfileName');
const applyCustomAudioProfileBtn = document.getElementById('applyCustomAudioProfileBtn');
const saveCustomAudioProfileBtn = document.getElementById('saveCustomAudioProfileBtn');
const deleteCustomAudioProfileBtn = document.getElementById('deleteCustomAudioProfileBtn');
const customAudioProfileStatus = document.getElementById('customAudioProfileStatus');
const runAudioDiagnosticsBtn = document.getElementById('runAudioDiagnosticsBtn');
const audioDiagnosticsSummary = document.getElementById('audioDiagnosticsSummary');
const audioDiagnosticsMetrics = document.getElementById('audioDiagnosticsMetrics');
const audioDiagnosticsFindings = document.getElementById('audioDiagnosticsFindings');

const FEATURE_PROFILE_LIMIT = 20;
const SOUND_PRESET_LIBRARY_LIMIT = 32;
const SOUND_PRESET_IMPORT_MAX_BYTES = 256 * 1024;
let customSoundPresets = [];
let activeSoundPresetId = null;
let soundPresetApplyInProgress = false;
let activeProfileWorkspaceTab = 'profiles';
const FEATURE_AUDIO_PROFILE_KEYS = Object.freeze([
  'volume', 'muted', 'bassBoostEnabled', 'bassBoostDb', 'voiceBoostEnabled', 'voiceBoostDb',
  'graphicEqEnabled', 'graphicEqAuto', 'graphicEqBands', 'parametricEqEnabled', 'parametricEqAuto',
  'parametricEqMode', 'parametricEqBands', 'parametricEqPreampDb', 'compressorEnabled',
  'compressorStrength', 'compressorMode', 'peakLimiterEnabled', 'peakLimiterMode', 'protectionMode',
  'spatialEffectsMode', 'spatialEffectsModeCustomized', 'nightModeEnabled', 'stereoWidth',
  'crossfeedEnabled', 'crossfeedAmount', 'bassEnhancerEnabled', 'bassEnhancerAmount',
  'spatialEnabled', 'spatialAmount'
]);

function normalizeFeatureAudioSettings(raw) {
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
  const fallbackModes = VCPManualAutoControls.normalize(advancedControlModes);
  const hasSpatialMode = typeof raw.spatialEffectsMode === 'string' || typeof raw.spatialEffectsModeCustomized === 'boolean';
  const rawSpatialCustomized = typeof raw.spatialEffectsModeCustomized === 'boolean'
    ? raw.spatialEffectsModeCustomized : fallbackModes.spatialEffectsModeCustomized;
  const normalizedSpatialMode = hasSpatialMode
    ? (rawSpatialCustomized === true && raw.spatialEffectsMode === 'manual' ? 'manual' : 'auto')
    : fallbackModes.spatialEffectsMode;
  const graphicBands = Array.isArray(raw.graphicEqBands) && raw.graphicEqBands.length === 5
    ? raw.graphicEqBands.map((value) => Math.max(-12, Math.min(12, Math.round(Number(value) || 0))))
    : [0, 0, 0, 0, 0];
  const settings = {
    volume: numberOr('volume', 1, 0, 6, false, 2),
    muted: booleanOr('muted', false),
    bassBoostEnabled: booleanOr('bassBoostEnabled', true),
    bassBoostDb: numberOr('bassBoostDb', 3, 0, 12),
    voiceBoostEnabled: booleanOr('voiceBoostEnabled', true),
    voiceBoostDb: numberOr('voiceBoostDb', 1, 0, 8),
    graphicEqEnabled: booleanOr('graphicEqEnabled', true),
    graphicEqAuto: booleanOr('graphicEqAuto', true),
    graphicEqBands: graphicBands,
    parametricEqEnabled: booleanOr('parametricEqEnabled', true),
    parametricEqAuto: booleanOr('parametricEqAuto', true),
    parametricEqMode: raw.parametricEqMode === '10' ? '10' : '20',
    parametricEqBands: VCPParametricEq.normalizeBands(raw.parametricEqBands),
    parametricEqPreampDb: numberOr('parametricEqPreampDb', 0, -12, 6, false),
    compressorEnabled: booleanOr('compressorEnabled', true),
    compressorStrength: numberOr('compressorStrength', 35, 0, 100),
    compressorMode: raw.compressorMode === 'auto' || raw.compressorMode === 'manual' ? raw.compressorMode : fallbackModes.compressorMode,
    peakLimiterEnabled: booleanOr('peakLimiterEnabled', true),
    peakLimiterMode: raw.peakLimiterMode === 'auto' || raw.peakLimiterMode === 'manual' ? raw.peakLimiterMode : fallbackModes.peakLimiterMode,
    protectionMode: ['transparent', 'balanced', 'strong'].includes(raw.protectionMode) ? raw.protectionMode : protectionMode,
    spatialEffectsMode: normalizedSpatialMode,
    spatialEffectsModeCustomized: rawSpatialCustomized,
    nightModeEnabled: booleanOr('nightModeEnabled', false),
    stereoWidth: numberOr('stereoWidth', 100, 0, 150),
    crossfeedEnabled: booleanOr('crossfeedEnabled', false),
    crossfeedAmount: numberOr('crossfeedAmount', 30, 0, 100),
    bassEnhancerEnabled: booleanOr('bassEnhancerEnabled', false),
    bassEnhancerAmount: numberOr('bassEnhancerAmount', 25, 0, 100),
    spatialEnabled: booleanOr('spatialEnabled', false),
    spatialAmount: numberOr('spatialAmount', 20, 0, 100),
    autoGenreBassManualOverride: booleanOr('autoGenreBassManualOverride', false),
    autoGenreVoiceManualOverride: booleanOr('autoGenreVoiceManualOverride', false)
  };
  return settings;
}

function getCurrentFeatureAudioSettings() {
  return normalizeFeatureAudioSettings({
    volume: Number(slider.value) / 100,
    muted: isMuted === true,
    bassBoostEnabled, bassBoostDb, voiceBoostEnabled, voiceBoostDb,
    graphicEqEnabled, graphicEqAuto, graphicEqBands,
    parametricEqEnabled, parametricEqAuto, parametricEqMode, parametricEqBands, parametricEqPreampDb,
    compressorEnabled, compressorStrength, compressorMode: advancedControlModes.compressorMode,
    peakLimiterEnabled, peakLimiterMode: advancedControlModes.peakLimiterMode, protectionMode,
    spatialEffectsMode: advancedControlModes.spatialEffectsMode,
    spatialEffectsModeCustomized: advancedControlModes.spatialEffectsModeCustomized, nightModeEnabled,
    stereoWidth, crossfeedEnabled, crossfeedAmount, bassEnhancerEnabled, bassEnhancerAmount,
    spatialEnabled, spatialAmount,
    autoGenreBassManualOverride, autoGenreVoiceManualOverride
  });
}

function getBuiltInFeatureAudioProfiles() {
  const currentVolumePercent = Number(slider.value);
  const base = {
    volume: Number.isFinite(currentVolumePercent) ? Math.min(6, Math.max(0, currentVolumePercent / 100)) : 1, muted: isMuted === true,
    graphicEqEnabled: true, graphicEqAuto: false, graphicEqBands: [0, 0, 0, 0, 0],
    parametricEqEnabled: true, parametricEqAuto: false, parametricEqMode: '20', parametricEqBands,
    parametricEqPreampDb: 0, compressorEnabled: false, compressorStrength: 35,
    peakLimiterEnabled: true, nightModeEnabled: false, stereoWidth: 100,
    crossfeedEnabled: false, crossfeedAmount: 30, bassEnhancerEnabled: false, bassEnhancerAmount: 25,
    spatialEnabled: false, spatialAmount: 20
  };
  return [
    { id: 'builtin:headphones', labelKey: 'profileMyHeadphones', settings: { ...base, bassBoostEnabled: true, bassBoostDb: 2, voiceBoostEnabled: true, voiceBoostDb: 1, graphicEqBands: [1, 0, 0, 0, 1], crossfeedEnabled: true, crossfeedAmount: 18 } },
    { id: 'builtin:gaming', labelKey: 'profileGamingHeadphones', settings: { ...base, bassBoostEnabled: true, bassBoostDb: 1, voiceBoostEnabled: true, voiceBoostDb: 2, graphicEqBands: [-1, 0, 1, 2, 1], stereoWidth: 110 } },
    { id: 'builtin:studio', labelKey: 'profileStudio', settings: { ...base, bassBoostEnabled: false, bassBoostDb: 0, voiceBoostEnabled: false, voiceBoostDb: 0, graphicEqBands: [0, 0, 0, 0, 0], parametricEqPreampDb: -1 } },
    { id: 'builtin:cinema', labelKey: 'profileCinema', settings: { ...base, bassBoostEnabled: true, bassBoostDb: 2, voiceBoostEnabled: true, voiceBoostDb: 2, graphicEqBands: [1, 1, 0, 1, 1], compressorEnabled: true, compressorStrength: 42, stereoWidth: 110, spatialEnabled: true, spatialAmount: 18 } },
    { id: 'builtin:bass-heavy', labelKey: 'profileBassHeavy', settings: { ...base, bassBoostEnabled: true, bassBoostDb: 5, voiceBoostEnabled: true, voiceBoostDb: 1, graphicEqBands: [2, 1, 0, 0, 1], bassEnhancerEnabled: true, bassEnhancerAmount: 32 } }
  ];
}

function normalizeStoredFeatureProfiles(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  return raw.slice(0, FEATURE_PROFILE_LIMIT).map((item) => {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' ||
        !/^user-[a-z0-9-]{8,80}$/i.test(item.id) || typeof item.name !== 'string') return null;
    const name = item.name.trim().replace(/[<>\u0000-\u001f]/g, '').slice(0, 40);
    if (!name || seen.has(name.toLocaleLowerCase())) return null;
    const settings = normalizeFeatureAudioSettings(item.settings);
    if (!settings) return null;
    seen.add(name.toLocaleLowerCase());
    return { id: item.id, name, settings };
  }).filter(Boolean);
}

function renderFeatureAudioProfileOptions() {
  if (!customAudioProfileSelect) return;
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = t('customAudioProfileSelectPlaceholder');
  const fragment = document.createDocumentFragment();
  fragment.appendChild(placeholder);
  const builtInGroup = document.createElement('optgroup');
  builtInGroup.label = t('customAudioProfilesBuiltIn');
  for (const profile of getBuiltInFeatureAudioProfiles()) {
    const option = document.createElement('option');
    option.value = profile.id;
    option.textContent = t(profile.labelKey);
    builtInGroup.appendChild(option);
  }
  fragment.appendChild(builtInGroup);
  if (customAudioProfiles.length) {
    const customGroup = document.createElement('optgroup');
    customGroup.label = t('customAudioProfilesSaved');
    for (const profile of customAudioProfiles) {
      const option = document.createElement('option');
      option.value = `custom:${profile.id}`;
      option.textContent = profile.name;
      customGroup.appendChild(option);
    }
    fragment.appendChild(customGroup);
  }
  customAudioProfileSelect.replaceChildren(fragment);
  updateFeatureAudioProfileButtons();
}

function updateFeatureAudioProfileButtons() {
  if (!customAudioProfileSelect) return;
  const isCustom = customAudioProfileSelect.value.startsWith('custom:');
  const selectedId = customAudioProfileSelect.value.slice('custom:'.length);
  const selected = customAudioProfiles.find((profile) => profile.id === selectedId);
  if (deleteCustomAudioProfileBtn) deleteCustomAudioProfileBtn.disabled = !isCustom || !selected;
  if (customAudioProfileName && selected && !customAudioProfileName.value.trim()) customAudioProfileName.value = selected.name;
}

function normalizeProcessedOutputBoostDb(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_PROCESSED_OUTPUT_BOOST_DB;
  return Math.max(0, Math.min(MAX_PROCESSED_OUTPUT_BOOST_DB, Math.round(parsed * 2) / 2));
}

function normalizeProcessedOutputBoostMode(value) {
  return value === 'manual' ? 'manual' : 'auto';
}

function updateProcessedOutputBoostUI() {
  processedOutputBoostDb = normalizeProcessedOutputBoostDb(processedOutputBoostDb);
  processedOutputBoostMode = normalizeProcessedOutputBoostMode(processedOutputBoostMode);
  if (processedOutputBoostSlider) {
    processedOutputBoostSlider.value = String(processedOutputBoostDb);
    processedOutputBoostSlider.disabled = !settingsPreferencesReady || processedOutputBoostMode === 'auto';
  }
  if (processedOutputBoostValue) processedOutputBoostValue.textContent = `+${processedOutputBoostDb.toFixed(1)} dB`;
  if (processedOutputBoostModeSelect) {
    processedOutputBoostModeSelect.value = processedOutputBoostMode;
    processedOutputBoostModeSelect.disabled = !settingsPreferencesReady;
  }
  if (processedOutputBoostResetBtn) processedOutputBoostResetBtn.disabled = !settingsPreferencesReady;
  if (processedOutputBoostModeHint) {
    const key = processedOutputBoostMode === 'auto' ? 'processedOutputBoostAutoHint' : 'processedOutputBoostManualHint';
    processedOutputBoostModeHint.textContent = t(key);
    processedOutputBoostModeHint.dataset.i18n = key;
  }
}

async function applyProcessedOutputBoost(persist = false) {
  const nextDb = normalizeProcessedOutputBoostDb(processedOutputBoostSlider ? processedOutputBoostSlider.value : processedOutputBoostDb);
  const nextMode = normalizeProcessedOutputBoostMode(processedOutputBoostModeSelect ? processedOutputBoostModeSelect.value : processedOutputBoostMode);
  processedOutputBoostDb = nextDb;
  processedOutputBoostMode = nextMode;
  updateProcessedOutputBoostUI();
  try {
    const result = await chrome.runtime.sendMessage({
      type: 'SET_PROCESSED_OUTPUT_BOOST',
      boostDb: nextDb,
      mode: nextMode,
      persist: persist === true
    });
    if (!result || result.success !== true) throw new Error(result?.error || 'The audio engine did not confirm processed output boost.');
    if (persist) showStatus(t(result.deferred ? 'processedOutputBoostPending' : 'processedOutputBoostSaved', { db: nextDb.toFixed(1), mode: t(nextMode === 'auto' ? 'processedOutputBoostAuto' : 'processedOutputBoostManual') }));
    return true;
  } catch (error) {
    console.warn('Could not apply processed output boost:', error?.message || error);
    if (persist) showStatus(t('processedOutputBoostApplyError'), true);
    return false;
  }
}

async function resetProcessedOutputBoost() {
  if (processedOutputBoostApplyTimer) clearTimeout(processedOutputBoostApplyTimer);
  processedOutputBoostApplyTimer = null;
  processedOutputBoostDb = DEFAULT_PROCESSED_OUTPUT_BOOST_DB;
  processedOutputBoostMode = DEFAULT_PROCESSED_OUTPUT_BOOST_MODE;
  updateProcessedOutputBoostUI();
  return applyProcessedOutputBoost(true);
}

function initializeAdvancedAudioTools(savedProfiles) {
  customAudioProfiles = normalizeStoredFeatureProfiles(savedProfiles);
  updateProcessedOutputBoostUI();
  renderFeatureAudioProfileOptions();
  setAudioCompareModeUI('processed');
  updateAdvancedAudioToolsCaptureState(currentTabHasCapture());
}

function setAudioCompareModeUI(mode, levelMatchState = null) {
  activeAbMode = mode === 'original' ? 'original' : 'processed';
  if (levelMatchState && typeof levelMatchState === 'object') {
    activeAbLevelMatchState = {
      enabled: levelMatchState.enabled === true,
      ready: levelMatchState.ready === true,
      db: Number.isFinite(levelMatchState.db) ? levelMatchState.db : null,
      limitDb: Number.isFinite(levelMatchState.limitDb) ? levelMatchState.limitDb : 9
    };
  }
  const isOriginal = activeAbMode === 'original';
  if (audioCompareAButton) {
    audioCompareAButton.classList.toggle('is-active', !isOriginal);
    audioCompareAButton.setAttribute('aria-pressed', String(!isOriginal));
  }
  if (audioCompareBButton) {
    audioCompareBButton.classList.toggle('is-active', isOriginal);
    audioCompareBButton.setAttribute('aria-pressed', String(isOriginal));
  }
  if (audioBypassButton) {
    audioBypassButton.setAttribute('aria-pressed', String(isOriginal));
    audioBypassButton.textContent = t(isOriginal ? 'audioBypassReturn' : 'audioBypassEnable');
  }
  if (audioCompareStatus) {
    let statusKey = isOriginal ? 'audioCompareOriginalActive' : 'audioCompareProcessedActive';
    if (activeAbLevelMatchState.enabled) {
      statusKey = activeAbLevelMatchState.ready
        ? (isOriginal ? 'audioCompareOriginalMatched' : 'audioCompareProcessedMatched')
        : (isOriginal ? 'audioCompareOriginalMatching' : 'audioCompareProcessedMatching');
    }
    audioCompareStatus.textContent = t(statusKey);
  }
}

function updateAdvancedAudioToolsCaptureState(active) {
  const isActive = active === true;
  if (!isActive) activeAbLevelMatchState = { enabled: false, ready: false, db: null, limitDb: 9 };
  syncAbWaveformSampling(isActive);
  for (const button of [audioCompareAButton, audioCompareBButton, audioBypassButton]) {
    if (button) button.disabled = !isActive;
  }
  if (audioToolsStateBadge) {
    audioToolsStateBadge.dataset.state = isActive ? 'active' : 'idle';
    audioToolsStateBadge.textContent = t(isActive ? 'audioToolsCaptureActive' : 'audioToolsIdle');
  }
  if (!isActive && audioCompareStatus) audioCompareStatus.textContent = t('audioCompareNeedsCapture');
  if (runAudioDiagnosticsBtn) runAudioDiagnosticsBtn.disabled = false;
}

async function applyAudioCompareMode(mode) {
  if (!currentTabHasCapture()) {
    showStatus(t('audioCompareNeedsCapture'), true);
    return false;
  }
  const nextMode = mode === 'original' ? 'original' : 'processed';
  const previousMode = activeAbMode;
  if (audioCompareAButton) audioCompareAButton.disabled = true;
  if (audioCompareBButton) audioCompareBButton.disabled = true;
  if (audioBypassButton) audioBypassButton.disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({ type: 'SET_AB_MODE', mode: nextMode });
    if (!result || result.success !== true) throw new Error(result?.error || 'A/B switch was not accepted.');
    setAudioCompareModeUI(result.mode || nextMode, {
      enabled: result.levelMatchEnabled === true,
      ready: result.levelMatchReady === true,
      db: Number.isFinite(result.levelMatchDb) ? result.levelMatchDb : null,
      limitDb: Number.isFinite(result.levelMatchLimitDb) ? result.levelMatchLimitDb : 9
    });
    return true;
  } catch (error) {
    setAudioCompareModeUI(previousMode);
    showStatus(t('audioCompareApplyError'), true);
    console.warn('A/B audio comparison failed:', error?.message || error);
    return false;
  } finally {
    updateAdvancedAudioToolsCaptureState(currentTabHasCapture());
  }
}

async function applyFeatureAudioProfileSettings(rawSettings, options = {}) {
  const profileCaptureTabIdAtStart = extensionCaptureActive === true && Number.isInteger(capturedTabId) ? capturedTabId : null;
  const settings = normalizeFeatureAudioSettings(rawSettings);
  if (!settings) throw new Error('Invalid audio profile settings.');
  const activeServiceKey = activePlatformProfileKey && serviceAudioProfiles[activePlatformProfileKey]?.enabled
    ? activePlatformProfileKey : null;
  const previousServiceProfile = activeServiceKey ? { ...serviceAudioProfiles[activeServiceKey] } : null;
  const nextAdvancedControlModes = VCPManualAutoControls.normalize({
    ...advancedControlModes,
    compressorMode: settings.compressorMode,
    peakLimiterMode: settings.peakLimiterMode,
    spatialEffectsMode: settings.spatialEffectsMode,
    spatialEffectsModeCustomized: settings.spatialEffectsModeCustomized
  });
  const persistedSettings = { ...settings, advancedControlModes: nextAdvancedControlModes };
  // During active capture, live volume must be committed only through
  // sendVolume() and the background capture queue so STOP cannot be undone
  // by a slower popup storage write. Keep the volume preference local when
  // no capture session owns the live volume.
  if (Number.isInteger(profileCaptureTabIdAtStart)) delete persistedSettings.volume;
  if (activeServiceKey) {
    Object.assign(serviceAudioProfiles[activeServiceKey], {
      volume: settings.volume,
      bassBoostEnabled: settings.bassBoostEnabled,
      bassBoostDb: settings.bassBoostDb,
      voiceBoostEnabled: settings.voiceBoostEnabled,
      voiceBoostDb: settings.voiceBoostDb,
      peakLimiterEnabled: settings.peakLimiterEnabled,
      nightModeEnabled: settings.nightModeEnabled
    });
    // The full service profile is persisted through the worker queue below;
    // do not include it in an independent popup storage write.
  }
  try {
    await writeLocalSettings(persistedSettings);
    if (activeServiceKey) {
      await persistActiveServiceProfile(activeServiceKey, { captureTabIdAtStart: profileCaptureTabIdAtStart });
    }
  } catch (error) {
    if (activeServiceKey && previousServiceProfile) serviceAudioProfiles[activeServiceKey] = previousServiceProfile;
    throw error;
  }
  advancedControlModes = nextAdvancedControlModes;
  protectionMode = settings.protectionMode;
  globalAudioSettings = { ...globalAudioSettings, ...settings, advancedControlModes: VCPManualAutoControls.normalize(advancedControlModes) };
  syncServiceProfileUI();
  bassBoostEnabled = settings.bassBoostEnabled;
  bassBoostDb = settings.bassBoostDb;
  voiceBoostEnabled = settings.voiceBoostEnabled;
  voiceBoostDb = settings.voiceBoostDb;
  graphicEqEnabled = settings.graphicEqEnabled;
  graphicEqAuto = settings.graphicEqAuto;
  graphicEqBands = [...settings.graphicEqBands];
  parametricEqEnabled = settings.parametricEqEnabled;
  parametricEqAuto = settings.parametricEqAuto;
  parametricEqMode = settings.parametricEqMode;
  parametricEqBands = VCPParametricEq.normalizeBands(settings.parametricEqBands);
  parametricEqPreampDb = settings.parametricEqPreampDb;
  compressorEnabled = settings.compressorEnabled;
  compressorStrength = settings.compressorStrength;
  peakLimiterEnabled = settings.peakLimiterEnabled;
  nightModeEnabled = settings.nightModeEnabled;
  stereoWidth = settings.stereoWidth;
  crossfeedEnabled = settings.crossfeedEnabled;
  crossfeedAmount = settings.crossfeedAmount;
  bassEnhancerEnabled = settings.bassEnhancerEnabled;
  bassEnhancerAmount = settings.bassEnhancerAmount;
  spatialEnabled = settings.spatialEnabled;
  spatialAmount = settings.spatialAmount;
  isMuted = settings.muted === true;
  autoGenreBassManualOverride = true;
  autoGenreVoiceManualOverride = true;
  slider.value = String(Math.round(settings.volume * 100));
  updateUI(Math.round(settings.volume * 100));
  updateMuteButton();
  updateBassUI();
  updateVoiceUI();
  updateGraphicEqUI();
  updateParametricEqUI();
  updateCompressorUI();
  updateProtectionUI();
  updateAdvancedControlModesUI();
  updateProfessionalDspUI();
  if (currentTabHasCapture() && options.skipLiveApply !== true) {
    const applied = await sendVolume(Math.round(settings.volume * 100));
    if (!applied) throw new Error('Audio engine did not confirm the selected profile.');
  }
}

async function applySelectedFeatureAudioProfile() {
  const selectedId = customAudioProfileSelect?.value || '';
  if (!selectedId) {
    if (customAudioProfileStatus) customAudioProfileStatus.textContent = t('customAudioProfileSelectRequired');
    return;
  }
  let selected = null;
  if (selectedId.startsWith('builtin:')) {
    selected = getBuiltInFeatureAudioProfiles().find((profile) => profile.id === selectedId);
  } else if (selectedId.startsWith('custom:')) {
    selected = customAudioProfiles.find((profile) => `custom:${profile.id}` === selectedId);
  }
  if (!selected) {
    if (customAudioProfileStatus) customAudioProfileStatus.textContent = t('customAudioProfileNotFound');
    return;
  }
  if (applyCustomAudioProfileBtn) applyCustomAudioProfileBtn.disabled = true;
  try {
    await applyFeatureAudioProfileSettings(selected.settings);
    if (customAudioProfileStatus) customAudioProfileStatus.textContent = t(currentTabHasCapture() ? 'customAudioProfileApplied' : 'customAudioProfileSavedPending');
    showStatus(t('customAudioProfileApplied'));
  } catch (error) {
    console.error('Could not apply audio profile:', error);
    if (customAudioProfileStatus) customAudioProfileStatus.textContent = t('customAudioProfileApplyError');
    showStatus(t('customAudioProfileApplyError'), true);
  } finally {
    if (applyCustomAudioProfileBtn) applyCustomAudioProfileBtn.disabled = false;
  }
}

async function saveCurrentFeatureAudioProfile() {
  const name = String(customAudioProfileName?.value || '').trim().replace(/[<>\u0000-\u001f]/g, '').slice(0, 40);
  if (!name) {
    if (customAudioProfileStatus) customAudioProfileStatus.textContent = t('customAudioProfileNameRequired');
    customAudioProfileName?.focus();
    return;
  }
  const existingIndex = customAudioProfiles.findIndex((profile) => profile.name.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (existingIndex < 0 && customAudioProfiles.length >= FEATURE_PROFILE_LIMIT) {
    if (customAudioProfileStatus) customAudioProfileStatus.textContent = t('customAudioProfileLimit');
    return;
  }
  const id = existingIndex >= 0 ? customAudioProfiles[existingIndex].id : `user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const profile = { id, name, settings: getCurrentFeatureAudioSettings() };
  const nextProfiles = [...customAudioProfiles];
  if (existingIndex >= 0) nextProfiles[existingIndex] = profile;
  else nextProfiles.push(profile);
  try {
    const normalized = normalizeStoredFeatureProfiles(nextProfiles);
    await chrome.storage.local.set({ vcpCustomAudioProfiles: normalized });
    customAudioProfiles = normalized;
    renderFeatureAudioProfileOptions();
    customAudioProfileSelect.value = `custom:${id}`;
    if (customAudioProfileStatus) customAudioProfileStatus.textContent = t('customAudioProfileSaved');
  } catch (error) {
    console.error('Could not save custom audio profile:', error);
    if (customAudioProfileStatus) customAudioProfileStatus.textContent = t('customAudioProfileSaveError');
  }
}

async function deleteSelectedFeatureAudioProfile() {
  const selectedId = customAudioProfileSelect?.value || '';
  if (!selectedId.startsWith('custom:')) return;
  const id = selectedId.slice('custom:'.length);
  const nextProfiles = customAudioProfiles.filter((profile) => profile.id !== id);
  try {
    await chrome.storage.local.set({ vcpCustomAudioProfiles: nextProfiles });
    customAudioProfiles = nextProfiles;
    renderFeatureAudioProfileOptions();
    if (customAudioProfileName) customAudioProfileName.value = '';
    if (customAudioProfileStatus) customAudioProfileStatus.textContent = t('customAudioProfileDeleted');
  } catch (error) {
    console.error('Could not delete custom audio profile:', error);
    if (customAudioProfileStatus) customAudioProfileStatus.textContent = t('customAudioProfileDeleteError');
  }
}

function setProfileWorkspaceTab(tabName) {
  const showSoundPresets = tabName === 'soundPresets';
  activeProfileWorkspaceTab = showSoundPresets ? 'soundPresets' : 'profiles';
  if (audioProfilesWorkspaceTab) {
    audioProfilesWorkspaceTab.classList.toggle('is-active', !showSoundPresets);
    audioProfilesWorkspaceTab.setAttribute('aria-selected', String(!showSoundPresets));
    audioProfilesWorkspaceTab.tabIndex = showSoundPresets ? -1 : 0;
  }
  if (soundPresetsWorkspaceTab) {
    soundPresetsWorkspaceTab.classList.toggle('is-active', showSoundPresets);
    soundPresetsWorkspaceTab.setAttribute('aria-selected', String(showSoundPresets));
    soundPresetsWorkspaceTab.tabIndex = showSoundPresets ? 0 : -1;
  }
  if (audioProfilesWorkspacePanel) audioProfilesWorkspacePanel.hidden = showSoundPresets;
  if (soundPresetsWorkspacePanel) soundPresetsWorkspacePanel.hidden = !showSoundPresets;
  return activeProfileWorkspaceTab;
}

function createSoundPresetId() {
  return `user-sound-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getAllSoundPresets() {
  const builtIns = VCPSoundPresets.BUILT_INS.map((preset) => ({
    id: preset.id,
    name: t(preset.labelKey),
    description: t(preset.descriptionKey),
    icon: preset.icon,
    settings: VCPSoundPresets.normalizeSettings(preset.settings),
    isBuiltin: true
  }));
  return [...builtIns, ...customSoundPresets.map((preset) => ({ ...preset, isBuiltin: false }))];
}

function initializeSoundPresetLibrary(savedPresets, savedActiveId) {
  customSoundPresets = VCPSoundPresets.normalizeCustomPresets(savedPresets);
  const allIds = new Set([...VCPSoundPresets.BUILT_INS.map((preset) => preset.id), ...customSoundPresets.map((preset) => preset.id)]);
  activeSoundPresetId = typeof savedActiveId === 'string' && allIds.has(savedActiveId) ? savedActiveId : null;
  renderSoundPresetCards();
}

function renderSoundPresetCards() {
  if (!soundPresetsGrid || typeof VCPSoundPresets === 'undefined') return;
  const fragment = document.createDocumentFragment();
  const presets = getAllSoundPresets();
  presets.forEach((preset) => {
    const card = document.createElement('article');
    card.className = 'sound-preset-card-wrap';
    const applyButton = document.createElement('button');
    applyButton.type = 'button';
    applyButton.className = 'sound-preset-card';
    applyButton.setAttribute('aria-pressed', String(activeSoundPresetId === preset.id));
    applyButton.disabled = !settingsPreferencesReady || soundPresetApplyInProgress;
    applyButton.title = preset.name;
    applyButton.addEventListener('click', () => { void applySoundPreset(preset.id); });

    const icon = document.createElement('span');
    icon.className = 'sound-preset-card-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = preset.icon;
    const copy = document.createElement('span');
    copy.className = 'sound-preset-card-copy';
    const name = document.createElement('strong');
    name.textContent = preset.name;
    const description = document.createElement('small');
    description.textContent = preset.description;
    copy.append(name, description);
    const footer = document.createElement('span');
    footer.className = 'sound-preset-card-footer';
    const state = document.createElement('span');
    state.className = 'sound-preset-card-state';
    state.textContent = activeSoundPresetId === preset.id ? t('soundPresetActive') : t('soundPresetApplyAction');
    const kind = document.createElement('span');
    kind.className = 'sound-preset-card-kind';
    kind.textContent = preset.isBuiltin ? t('soundPresetBuiltIn') : t('soundPresetImported');
    footer.append(state, kind);
    applyButton.append(icon, copy, footer);
    card.appendChild(applyButton);

    if (!preset.isBuiltin) {
      const removeButton = document.createElement('button');
      removeButton.type = 'button';
      removeButton.className = 'sound-preset-remove';
      removeButton.textContent = '×';
      removeButton.title = t('soundPresetDeleteLabel', { name: preset.name });
      removeButton.setAttribute('aria-label', removeButton.title);
      removeButton.disabled = soundPresetApplyInProgress;
      removeButton.addEventListener('click', () => { void deleteImportedSoundPreset(preset.id); });
      card.appendChild(removeButton);
    }
    fragment.appendChild(card);
  });
  soundPresetsGrid.replaceChildren(fragment);
  if (exportSoundPresetsBtn) exportSoundPresetsBtn.disabled = !settingsPreferencesReady;
  if (importSoundPresetsBtn) importSoundPresetsBtn.disabled = !settingsPreferencesReady;
}

function setSoundPresetStatus(key, values = {}, isError = false) {
  const message = t(key, values);
  if (soundPresetsStatus) soundPresetsStatus.textContent = message;
  if (isError) showStatus(message, true);
  else showStatus(message);
}

async function applySoundPreset(presetId) {
  const preset = getAllSoundPresets().find((item) => item.id === presetId);
  if (!preset || soundPresetApplyInProgress) return false;
  const previousActiveId = activeSoundPresetId;
  const previousSettings = getCurrentFeatureAudioSettings();
  soundPresetApplyInProgress = true;
  renderSoundPresetCards();
  try {
    await applyFeatureAudioProfileSettings(preset.settings);
    activeSoundPresetId = preset.id;
    let activeStateSaved = true;
    try {
      await chrome.storage.local.set({ vcpActiveSoundPresetId: activeSoundPresetId });
    } catch (activeStateError) {
      activeStateSaved = false;
      console.warn('Preset audio was applied, but the active-card marker could not be saved:', activeStateError?.message || activeStateError);
    }
    renderSoundPresetCards();
    const statusKey = !activeStateSaved
      ? 'soundPresetAppliedUnsavedStatus'
      : (currentTabHasCapture() ? 'soundPresetAppliedStatus' : 'soundPresetSavedPendingStatus');
    setSoundPresetStatus(statusKey, { name: preset.name });
    return true;
  } catch (error) {
    activeSoundPresetId = previousActiveId;
    let restored = false;
    try {
      if (previousSettings) {
        await applyFeatureAudioProfileSettings(previousSettings, { skipLiveApply: true });
        restored = true;
      }
    } catch (restoreError) {
      console.error('Could not restore previous sound settings after preset failure:', restoreError?.message || restoreError);
    }
    renderSoundPresetCards();
    console.error('Could not apply full-chain sound preset:', error?.message || error);
    setSoundPresetStatus(restored ? 'soundPresetApplyError' : 'soundPresetApplyRollbackError', {}, true);
    return false;
  } finally {
    soundPresetApplyInProgress = false;
    renderSoundPresetCards();
  }
}

function downloadSoundPresetJson(payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `volume-controller-pro-sound-presets-${new Date().toISOString().slice(0, 10)}.json`;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

function exportSoundPresetLibrary() {
  try {
    const payload = VCPSoundPresets.createExportPayload(getAllSoundPresets());
    if (!payload.presets.length || payload.presets.some((preset) => !preset.settings)) throw new Error('invalid-export');
    downloadSoundPresetJson(payload);
    setSoundPresetStatus('soundPresetsExportSuccessStatus', { count: payload.presets.length });
  } catch (error) {
    console.error('Could not export sound presets:', error?.message || error);
    setSoundPresetStatus('soundPresetsExportErrorStatus', {}, true);
  }
}

function getUniqueImportedSoundPresetName(name, presets, ignoreId = '') {
  const base = String(name || '').trim().slice(0, 40) || t('soundPresetImportedFallbackName');
  const exists = (candidate) => presets.some((preset) => preset.id !== ignoreId && preset.name.toLocaleLowerCase() === candidate.toLocaleLowerCase());
  if (!exists(base)) return base;
  const suffix = ` (${t('soundPresetImportedSuffix')})`;
  const shortened = `${base.slice(0, Math.max(1, 40 - suffix.length)).trim()}${suffix}`;
  if (!exists(shortened)) return shortened;
  for (let index = 2; index < 100; index += 1) {
    const numberedSuffix = ` (${index})`;
    const candidate = `${base.slice(0, Math.max(1, 40 - numberedSuffix.length)).trim()}${numberedSuffix}`;
    if (!exists(candidate)) return candidate;
  }
  return `${base.slice(0, 30)}-${Date.now().toString(36)}`.slice(0, 40);
}

async function importSoundPresetLibrary(file) {
  if (!file) return false;
  try {
    if (!file.name || !file.name.toLowerCase().endsWith('.json') || file.size > SOUND_PRESET_IMPORT_MAX_BYTES) {
      setSoundPresetStatus('soundPresetsImportTooLargeStatus', {}, true);
      return false;
    }
    const payload = JSON.parse(await file.text());
    const imported = VCPSoundPresets.parseImportPayload(payload);
    const nextPresets = [...customSoundPresets];
    let importedCount = 0;
    let skippedCount = 0;

    for (const item of imported) {
      const builtin = VCPSoundPresets.BUILT_INS.find((preset) => preset.id === item.sourceId);
      if (builtin && JSON.stringify(VCPSoundPresets.normalizeSettings(builtin.settings)) === JSON.stringify(item.settings)) {
        skippedCount += 1;
        continue;
      }

      const customId = /^user-sound-[a-z0-9-]{8,80}$/i.test(item.sourceId) ? item.sourceId.toLowerCase() : '';
      const existingIndex = customId ? nextPresets.findIndex((preset) => preset.id === customId) : -1;
      if (!customId && nextPresets.length >= SOUND_PRESET_LIBRARY_LIMIT) {
        skippedCount += 1;
        continue;
      }
      if (existingIndex < 0 && nextPresets.length >= SOUND_PRESET_LIBRARY_LIMIT) {
        skippedCount += 1;
        continue;
      }
      const id = existingIndex >= 0 ? customId : (customId && !nextPresets.some((preset) => preset.id === customId) ? customId : createSoundPresetId());
      const occupiedNames = [
        ...VCPSoundPresets.BUILT_INS.map((preset) => ({ id: preset.id, name: t(preset.labelKey) })),
        ...nextPresets
      ];
      const name = getUniqueImportedSoundPresetName(item.name, occupiedNames, existingIndex >= 0 ? id : '');
      const entry = { id, name, description: item.description, icon: item.icon, settings: item.settings };
      if (existingIndex >= 0) nextPresets[existingIndex] = entry;
      else nextPresets.push(entry);
      importedCount += 1;
    }

    const normalizedPresets = VCPSoundPresets.normalizeCustomPresets(nextPresets);
    const validPresetIds = new Set([...VCPSoundPresets.BUILT_INS.map((preset) => preset.id), ...normalizedPresets.map((preset) => preset.id)]);
    const nextActivePresetId = activeSoundPresetId && validPresetIds.has(activeSoundPresetId) ? activeSoundPresetId : null;
    await chrome.storage.local.set({
      vcpSoundPresets: normalizedPresets,
      vcpActiveSoundPresetId: nextActivePresetId
    });
    customSoundPresets = normalizedPresets;
    activeSoundPresetId = nextActivePresetId;
    renderSoundPresetCards();
    setSoundPresetStatus('soundPresetsImportSuccessStatus', { imported: importedCount, skipped: skippedCount });
    return true;
  } catch (error) {
    console.warn('Sound preset import failed:', error?.message || error);
    const statusKey = error?.message === 'invalid-format' || error instanceof SyntaxError
      ? 'soundPresetsImportInvalidStatus' : 'soundPresetsImportErrorStatus';
    setSoundPresetStatus(statusKey, {}, true);
    return false;
  } finally {
    if (soundPresetsImportFile) soundPresetsImportFile.value = '';
  }
}

async function deleteImportedSoundPreset(presetId) {
  const nextPresets = customSoundPresets.filter((preset) => preset.id !== presetId);
  if (nextPresets.length === customSoundPresets.length) return;
  const nextActiveId = activeSoundPresetId === presetId ? null : activeSoundPresetId;
  try {
    await chrome.storage.local.set({ vcpSoundPresets: nextPresets, vcpActiveSoundPresetId: nextActiveId });
    customSoundPresets = nextPresets;
    activeSoundPresetId = nextActiveId;
    renderSoundPresetCards();
    setSoundPresetStatus('soundPresetDeletedStatus');
  } catch (error) {
    console.warn('Could not delete imported sound preset:', error?.message || error);
    setSoundPresetStatus('soundPresetDeleteErrorStatus', {}, true);
  }
}

const AUDIO_QUALITY_HISTORY_LIMIT = 180;
let audioQualityHistory = [];
function normalizeAudioQualityHistory(items) {
  if (!Array.isArray(items)) return [];
  return items.slice(-AUDIO_QUALITY_HISTORY_LIMIT).map((item) => ({
    timestamp: Number.isFinite(item?.timestamp) ? Math.max(0, Math.floor(item.timestamp)) : Date.now(),
    rmsDb: Number.isFinite(item?.rmsDb) ? Math.max(-100, Math.min(6, item.rmsDb)) : null,
    peakDb: Number.isFinite(item?.peakDb) ? Math.max(-100, Math.min(12, item.peakDb)) : null,
    shortTermLufs: Number.isFinite(item?.shortTermLufs) ? Math.max(-70, Math.min(6, item.shortTermLufs)) : null,
    truePeakDbtp: Number.isFinite(item?.truePeakDbtp) ? Math.max(-100, Math.min(12, item.truePeakDbtp)) : null,
    clipping: item?.clipping === true
  })).filter((item) => item.rmsDb !== null || item.peakDb !== null);
}
function renderAudioQualityHistory() {
  if (!audioQualityHistorySummary || !audioQualityHistoryChart) return;
  const samples = normalizeAudioQualityHistory(audioQualityHistory);
  audioQualityHistory = samples;
  audioQualityHistoryChart.replaceChildren();
  if (!samples.length) {
    audioQualityHistorySummary.textContent = t('audioQualityHistoryEmpty');
    return;
  }
  const recent = samples.slice(-60);
  const rmsValues = recent.map((sample) => sample.rmsDb).filter(Number.isFinite);
  const peakValues = recent.map((sample) => sample.peakDb).filter(Number.isFinite);
  const avgRms = rmsValues.length ? rmsValues.reduce((sum, value) => sum + value, 0) / rmsValues.length : null;
  const maxPeak = peakValues.length ? Math.max(...peakValues) : null;
  const clips = samples.filter((sample) => sample.clipping || (Number.isFinite(sample.truePeakDbtp) && sample.truePeakDbtp >= -1)).length;
  const start = samples[0].timestamp;
  const spanMinutes = Math.max(1, Math.round((samples[samples.length - 1].timestamp - start) / 60000));
  audioQualityHistorySummary.textContent = t('audioQualityHistorySummary', {
    rms: avgRms === null ? '-' : avgRms.toFixed(1),
    peak: maxPeak === null ? '-' : maxPeak.toFixed(1), clips
  }) + ` · ${t(samples.length === 1 ? 'audioQualityHistorySampleOne' : 'audioQualityHistorySamples', { count: samples.length, minutes: spanMinutes })}`;
  for (const sample of recent) {
    const bar = document.createElement('span');
    bar.className = 'audio-quality-history-bar';
    const peak = Number.isFinite(sample.peakDb) ? sample.peakDb : -60;
    const rms = Number.isFinite(sample.rmsDb) ? sample.rmsDb : -60;
    bar.style.setProperty('--peak-height', `${Math.max(2, Math.min(100, ((peak + 60) / 60) * 100))}%`);
    bar.style.setProperty('--rms-height', `${Math.max(2, Math.min(100, ((rms + 60) / 60) * 100))}%`);
    if (sample.clipping || (Number.isFinite(sample.truePeakDbtp) && sample.truePeakDbtp >= -1)) bar.classList.add('is-clipping');
    const time = new Date(sample.timestamp).toLocaleTimeString();
    bar.title = `${time} · RMS ${Number.isFinite(sample.rmsDb) ? sample.rmsDb.toFixed(1) : '-'} dBFS · Peak ${Number.isFinite(sample.peakDb) ? sample.peakDb.toFixed(1) : '-'} dBFS · LUFS-S ${Number.isFinite(sample.shortTermLufs) ? sample.shortTermLufs.toFixed(1) : '-'} · True Peak ${Number.isFinite(sample.truePeakDbtp) ? sample.truePeakDbtp.toFixed(1) : '-'} dBTP`;
    audioQualityHistoryChart.appendChild(bar);
  }
}
async function refreshAudioQualityHistory() {
  try {
    const stored = await chrome.storage.local.get('audioQualityHistory');
    audioQualityHistory = normalizeAudioQualityHistory(stored.audioQualityHistory);
    renderAudioQualityHistory();
  } catch (error) {
    console.warn('Could not load audio quality history:', error?.message || error);
  }
}
async function clearAudioQualityHistory() {
  try {
    await chrome.storage.local.set({ audioQualityHistory: [] });
    audioQualityHistory = [];
    renderAudioQualityHistory();
    if (audioQualityHistorySummary) audioQualityHistorySummary.textContent = t('audioQualityHistoryCleared');
  } catch (error) {
    showStatus(t('settingsSaveError'), true);
  }
}
refreshAudioQualityHistoryBtn?.addEventListener('click', () => { void refreshAudioQualityHistory(); });
clearAudioQualityHistoryBtn?.addEventListener('click', () => { void clearAudioQualityHistory(); });
chrome.storage.onChanged?.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes.audioQualityHistory) return;
  audioQualityHistory = normalizeAudioQualityHistory(changes.audioQualityHistory.newValue);
  renderAudioQualityHistory();
});

async function runActiveGraphCalibrationFromPopup() {
  const button = activeGraphCalibrationControls.run;
  const status = activeGraphCalibrationControls.status;
  if (!button || button.disabled) return;
  button.disabled = true;
  if (status) status.textContent = t('activeGraphCalibrationRunning');
  try {
    const result = await chrome.runtime.sendMessage({ type: 'RUN_ACTIVE_GRAPH_SELF_CALIBRATION' });
    if (!result || result.success !== true) {
      if (status) status.textContent = result?.error || t('activeGraphCalibrationFailed');
      return;
    }
    const signed = (value) => `${value >= 0 ? '+' : ''}${value.toFixed(1)} dBFS`;
    const delta = `${result.gainDeltaDb >= 0 ? '+' : ''}${result.gainDeltaDb.toFixed(1)} dB`;
    const peak = signed(result.outputPeakDbfs);
    if (status) status.textContent = `${t('activeGraphCalibrationResult')}: RMS ${signed(result.outputRmsDbfs)} · Δ ${delta} · Sample peak ${peak} · ${result.sampleRate} Hz`;
  } catch (error) {
    if (status) status.textContent = error?.message || t('activeGraphCalibrationFailed');
  } finally {
    button.disabled = false;
  }
}
activeGraphCalibrationControls.run?.addEventListener('click', () => { void runActiveGraphCalibrationFromPopup(); });

let headphoneTestContext = null;
let headphoneTestOscillator = null;
function setHeadphoneTestStatus(key) {
  if (headphoneTestControls.status) headphoneTestControls.status.textContent = t(key);
}
async function stopHeadphoneTest() {
  const oscillator = headphoneTestOscillator;
  const context = headphoneTestContext;
  headphoneTestOscillator = null;
  headphoneTestContext = null;
  if (oscillator) {
    try { oscillator.onended = null; oscillator.stop(); } catch (_) {}
    try { oscillator.disconnect(); } catch (_) {}
  }
  if (context && context.state !== 'closed') await context.close().catch(() => {});
  if (headphoneTestControls.stop) headphoneTestControls.stop.disabled = true;
  setHeadphoneTestStatus('headphoneTestReady');
}
async function playHeadphoneTest(mode) {
  await stopHeadphoneTest();
  const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
  if (typeof AudioContextCtor !== 'function') {
    setHeadphoneTestStatus('headphoneTestUnavailable');
    return;
  }
  let context;
  try {
    context = new AudioContextCtor({ latencyHint: 'interactive' });
    headphoneTestContext = context;
    if (context.state === 'suspended') await context.resume();
    const oscillator = context.createOscillator();
    const panner = typeof context.createStereoPanner === 'function' ? context.createStereoPanner() : null;
    if ((mode === 'left' || mode === 'right') && !panner) {
      setHeadphoneTestStatus('headphoneTestStereoUnavailable');
      await context.close().catch(() => {});
      headphoneTestContext = null;
      return;
    }
    const gain = context.createGain();
    headphoneTestOscillator = oscillator;
    oscillator.type = 'sine';
    const now = context.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    const sweep = mode === 'sweep';
    gain.gain.linearRampToValueAtTime(sweep ? 0.012 : 0.025, now + 0.06);
    gain.gain.setValueAtTime(sweep ? 0.012 : 0.025, now + (sweep ? 2.45 : 0.62));
    gain.gain.linearRampToValueAtTime(0.0001, now + (sweep ? 2.65 : 0.78));
    if (sweep) {
      oscillator.frequency.setValueAtTime(100, now);
      oscillator.frequency.exponentialRampToValueAtTime(8000, now + 2.5);
    } else {
      oscillator.frequency.value = 440;
    }
    if (panner) {
      panner.pan.value = mode === 'left' ? -1 : mode === 'right' ? 1 : 0;
      oscillator.connect(panner);
      panner.connect(gain);
    } else {
      oscillator.connect(gain);
    }
    gain.connect(context.destination);
    oscillator.onended = () => { void stopHeadphoneTest().then(() => setHeadphoneTestStatus('headphoneTestComplete')); };
    oscillator.start(now);
    oscillator.stop(now + (sweep ? 2.7 : 0.82));
    if (headphoneTestControls.stop) headphoneTestControls.stop.disabled = false;
    setHeadphoneTestStatus(mode === 'left' ? 'headphoneTestPlayingLeft' : mode === 'right' ? 'headphoneTestPlayingRight' : mode === 'sweep' ? 'headphoneTestPlayingSweep' : 'headphoneTestPlayingCenter');
  } catch (error) {
    console.warn('Headphone test could not start:', error?.message || error);
    if (context && context.state !== 'closed') await context.close().catch(() => {});
    headphoneTestContext = null;
    headphoneTestOscillator = null;
    if (headphoneTestControls.stop) headphoneTestControls.stop.disabled = true;
    setHeadphoneTestStatus('headphoneTestUnavailable');
  }
}
headphoneTestControls.left?.addEventListener('click', () => { void playHeadphoneTest('left'); });
headphoneTestControls.right?.addEventListener('click', () => { void playHeadphoneTest('right'); });
headphoneTestControls.center?.addEventListener('click', () => { void playHeadphoneTest('center'); });
headphoneTestControls.sweep?.addEventListener('click', () => { void playHeadphoneTest('sweep'); });
headphoneTestControls.stop?.addEventListener('click', () => { void stopHeadphoneTest(); });
window.addEventListener('pagehide', () => { void stopHeadphoneTest(); }, { once: true });

function renderAdvancedDiagnostics(report) {
  if (!audioDiagnosticsSummary || !audioDiagnosticsMetrics || !audioDiagnosticsFindings) return;
  const findings = [];
  let fatal = 0;
  let warnings = 0;
  const addFinding = (level, title, solution = '') => {
    if (level === 'fail') fatal += 1;
    else if (level === 'warn') warnings += 1;
    findings.push({ level, text: solution ? `${title} ${solution}` : title });
  };
  if (!report || report.success !== true) {
    addFinding('fail', t('audioDiagRequestFailed'), t('audioDiagReloadAdvice'));
  } else {
    if (report.diagnosticTabSupported === false) addFinding('info', t('audioDiagUnsupportedPage'), t('audioDiagOpenSupportedPlayerAdvice'));
    if (report.diagnosticTabSupported === true && report.pageCompatibility) {
      if (report.pageCompatibility.readyState !== 'complete' && report.pageCompatibility.readyState !== 'interactive') addFinding('warn', t('siteCompatibilityPageLoading'), '');
      if (!report.pageCompatibility.mediaCount) addFinding('warn', t('siteCompatibilityNoMedia'), t('audioDiagCheckPlaybackAdvice'));
      else if (!report.pageCompatibility.seekableMediaCount) addFinding('info', t('siteCompatibilityNoSeekableMedia'), t('audioDiagCheckPlaybackAdvice'));
    }
    if (Array.isArray(report.missingExtensionApis) && report.missingExtensionApis.length) {
      addFinding('fail', t('audioDiagMissingApis', { apis: report.missingExtensionApis.join(', ') }), t('audioDiagBrowserUpdateAdvice'));
    }
    if (!report.requiredPermissionsPresent) addFinding('fail', t('audioDiagPermissionsMissing'), t('audioDiagReloadAdvice'));
    if (!report.storageHealth?.healthy) addFinding('fail', t('audioDiagStorageIssue'), t('audioDiagStorageAdvice'));
    if (!report.offscreenReady && report.captureActive) addFinding('fail', t('audioDiagOffscreenMissing'), t('audioDiagReloadAdvice'));
    if (report.captureActive) {
      if (report.audioContextState !== 'running') addFinding('warn', t('audioDiagContextSuspended', { state: report.audioContextState || 'unknown' }), t('audioDiagResumeAdvice'));
      if (report.liveAudioTrackCount < 1) addFinding('fail', t('audioDiagNoLiveTrack'), t('audioDiagRestartCaptureAdvice'));
      if (report.mutedAudioTrackCount > 0) addFinding('warn', t('audioDiagMutedTrack'), t('audioDiagCheckPlayerAdvice'));
      if (report.clippingActive) addFinding('warn', t('audioDiagClippingDetected'), t('audioDiagReduceGainAdvice'));
      if (report.highGainRisk) addFinding('warn', t('audioDiagHighGainRisk'), t('audioDiagHighGainAdvice'));
      if (report.audioSignalChecked && !report.audioSignalActive) {
        if (report.masterMuted) addFinding('warn', t('audioDiagMasterMuted'), t('audioDiagUnmuteMasterAdvice'));
        else addFinding('warn', t('audioDiagNoSignal'), t('audioDiagCheckPlaybackAdvice'));
      }
      if (report.audioOutputFallbackActive) addFinding('warn', t('audioDiagOutputFallback'), t('audioDiagChooseOutputAdvice'));
      const graph = report.audioGraph || {};
      if (!graph.source || !graph.masterGain || !graph.abProcessedBranch || !graph.abOriginalBranch || !graph.abLevelMatchGain || !graph.abProcessedAnalyser) {
        addFinding('fail', t('audioDiagGraphIncomplete'), t('audioDiagRestartCaptureAdvice'));
      }
    } else {
      addFinding('info', t('audioDiagCaptureIdle'), t('audioDiagStartCaptureAdvice'));
    }
    if (report.audioOutputDeviceSupported === false) addFinding('info', t('audioDiagOutputApiInfo'));
  }

  const summaryState = fatal ? 'fail' : warnings ? 'warn' : 'pass';
  audioDiagnosticsSummary.dataset.state = summaryState;
  audioDiagnosticsSummary.textContent = fatal
    ? t('audioDiagSummaryFail', { count: fatal, warnings })
    : warnings ? t('audioDiagSummaryWarn', { count: warnings }) : t('audioDiagSummaryPass');

  const metrics = [];
  const addMetric = (label, value) => metrics.push({ label, value: String(value) });
  addMetric(t('audioDiagCaptureMetric'), report?.captureActive ? t('audioDiagActive') : t('audioDiagInactive'));
  const siteCompatibility = report?.pageCompatibility;
  addMetric(t('siteCompatibilityLabel'), siteCompatibility ? `${siteCompatibility.mediaCount} media · ${siteCompatibility.seekableMediaCount} seekable` : (report?.diagnosticTabSupported ? t('siteCompatibilityUnavailable') : '-'));
  addMetric(t('audioDiagContextMetric'), report?.audioContextState || '-');
  addMetric(t('audioDiagSampleRateMetric'), Number.isFinite(report?.sampleRate) ? `${report.sampleRate.toLocaleString()} Hz` : '-');
  addMetric(t('audioDiagLatencyMetric'), Number.isFinite(report?.processingLatencyMs) ? `${report.processingLatencyMs.toFixed(1)} ms` : '-');
  const outputState = report?.audioOutputFallbackActive
    ? t('audioDiagFallbackOutput')
    : report?.preferredAudioOutputDeviceId === 'default'
      ? t('audioDiagSystemOutput')
      : t('audioDiagSelectedOutput');
  const graph = report?.audioGraph || {};
  const graphActive = Boolean(report?.captureActive && graph.source && graph.masterGain && graph.abProcessedBranch && graph.abOriginalBranch);
  addMetric(t('audioDiagOutputMetric'), outputState);
  addMetric(t('audioDiagGraphMetric'), graphActive ? t('audioDiagGraphActive') : t('audioDiagGraphInactive'));
  addMetric(t('audioDiagClippingMetric'), report?.clippingActive ? t('audioDiagClippingDetectedShort') : t('audioDiagNoClipping'));
  addMetric(t('audioDiagSignalMetric'), report?.audioSignalChecked ? (report.audioSignalActive ? t('audioDiagSignalPresent') : t('audioDiagNoSignalShort')) : t('audioDiagSignalNotChecked'));
  addMetric(t('audioDiagABMetric'), report?.abMode === 'original' ? 'B · Original' : 'A · Processed');
  const matchStatus = report?.abLevelMatchEnabled === true
    ? (report.abLevelMatchReady === true
      ? `${report.abLevelMatchDb >= 0 ? '+' : ''}${Number(report.abLevelMatchDb).toFixed(1)} dB`
      : t('audioDiagABMatchMeasuring'))
    : t('audioDiagABMatchInactive');
  addMetric(t('audioDiagABMatchMetric'), matchStatus);
  audioDiagnosticsMetrics.replaceChildren();
  for (const metric of metrics) {
    const wrapper = document.createElement('div');
    const dt = document.createElement('dt'); dt.textContent = metric.label;
    const dd = document.createElement('dd'); dd.textContent = metric.value;
    wrapper.append(dt, dd); audioDiagnosticsMetrics.appendChild(wrapper);
  }
  audioDiagnosticsMetrics.hidden = false;
  audioDiagnosticsFindings.replaceChildren();
  for (const finding of findings) {
    const item = document.createElement('li');
    item.dataset.level = finding.level === 'fail' || finding.level === 'warn' ? finding.level : 'info';
    item.textContent = finding.text;
    audioDiagnosticsFindings.appendChild(item);
  }
  audioDiagnosticsFindings.hidden = findings.length === 0;
}

async function runAdvancedAudioDiagnostics(silent = false) {
  if (runAudioDiagnosticsBtn) {
    runAudioDiagnosticsBtn.disabled = true;
    if (!silent) runAudioDiagnosticsBtn.textContent = t('audioDiagRunning');
  }
  if (audioDiagnosticsSummary && !silent) {
    audioDiagnosticsSummary.dataset.state = 'idle';
    audioDiagnosticsSummary.textContent = t('audioDiagChecking');
  }
  try {
    const report = await chrome.runtime.sendMessage({ type: 'RUN_DIAGNOSTICS', tabId: Number.isInteger(currentTabId) ? currentTabId : null });
    renderAdvancedDiagnostics(report);
    return report;
  } catch (error) {
    console.warn('Advanced audio diagnostics request failed:', error?.message || error);
    renderAdvancedDiagnostics({ success: false, error: error?.message || String(error) });
    return null;
  } finally {
    if (runAudioDiagnosticsBtn) {
      runAudioDiagnosticsBtn.disabled = false;
      runAudioDiagnosticsBtn.textContent = t('audioDiagnosticsRun');
    }
  }
}

audioCompareAButton?.addEventListener('click', () => { void applyAudioCompareMode('processed'); });
audioCompareBButton?.addEventListener('click', () => { void applyAudioCompareMode('original'); });
processedOutputBoostSlider?.addEventListener('input', () => {
  processedOutputBoostDb = normalizeProcessedOutputBoostDb(processedOutputBoostSlider.value);
  updateProcessedOutputBoostUI();
  if (processedOutputBoostApplyTimer) clearTimeout(processedOutputBoostApplyTimer);
  processedOutputBoostApplyTimer = window.setTimeout(() => {
    processedOutputBoostApplyTimer = null;
    void applyProcessedOutputBoost(false);
  }, 100);
});
processedOutputBoostSlider?.addEventListener('change', () => {
  if (processedOutputBoostApplyTimer) clearTimeout(processedOutputBoostApplyTimer);
  processedOutputBoostApplyTimer = null;
  void applyProcessedOutputBoost(true);
});
processedOutputBoostModeSelect?.addEventListener('change', () => { void applyProcessedOutputBoost(true); });
processedOutputBoostResetBtn?.addEventListener('click', () => { void resetProcessedOutputBoost(); });
audioBypassButton?.addEventListener('click', () => { void applyAudioCompareMode(activeAbMode === 'original' ? 'processed' : 'original'); });
customAudioProfileSelect?.addEventListener('change', updateFeatureAudioProfileButtons);
applyCustomAudioProfileBtn?.addEventListener('click', () => { void applySelectedFeatureAudioProfile(); });
saveCustomAudioProfileBtn?.addEventListener('click', () => { void saveCurrentFeatureAudioProfile(); });
deleteCustomAudioProfileBtn?.addEventListener('click', () => { void deleteSelectedFeatureAudioProfile(); });
runAudioDiagnosticsBtn?.addEventListener('click', () => { void runAdvancedAudioDiagnostics(false); });
