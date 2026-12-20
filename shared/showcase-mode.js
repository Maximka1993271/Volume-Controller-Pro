/*
 * EN: Detects standalone showcase pages and the selected GitHub capture preset before layout paint.
 * RU: Определяет страницу презентации и выбранный вариант снимка GitHub до первой отрисовки.
 * UK: Визначає сторінку презентації та вибраний варіант знімка GitHub до першого малювання.
 */
(() => {
  'use strict';
  const params = new URLSearchParams(window.location.search);
  const isShowcaseMode = params.get('showcase') === '1';
  const isSettingsShowcaseMode = params.get('settingsShowcase') === '1';
  const knownPresets = new Set([
    'github-main', 'github-settings', 'github-ab-oscilloscope', 'github-audio-tools',
    'github-graphic-eq', 'github-quick-settings', 'github-monitoring', 'github-spectrogram'
  ]);
  const requestedPreset = params.get('preset');
  const preset = knownPresets.has(requestedPreset)
    ? requestedPreset
    : (isSettingsShowcaseMode ? 'github-settings' : 'github-main');
  if (isShowcaseMode || isSettingsShowcaseMode) {
    document.documentElement.classList.add('showcase-page');
    document.documentElement.dataset.showcasePreset = preset;
  }
  if (isSettingsShowcaseMode) {
    document.documentElement.classList.add('settings-showcase-page');
  }
  globalThis.VCPShowcaseMode = Object.freeze({
    isActive: isShowcaseMode,
    isSettingsActive: isSettingsShowcaseMode,
    preset
  });
})();
