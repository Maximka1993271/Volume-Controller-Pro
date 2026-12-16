/*
 * EN: Small shared policy for the three progressively disclosed popup layouts.
 * RU: Общая политика трёх уровней интерфейса со ступенчатым раскрытием функций.
 * UK: Спільна політика трьох рівнів інтерфейсу з поступовим відкриттям функцій.
 */
(() => {
  const MODE_RANK = Object.freeze({ simple: 0, advanced: 1, pro: 2 });

  function normalizeMode(value) {
    return Object.prototype.hasOwnProperty.call(MODE_RANK, value) ? value : 'simple';
  }

  function isLevelAvailable(mode, requiredLevel = 'simple') {
    const current = MODE_RANK[normalizeMode(mode)];
    const required = Object.prototype.hasOwnProperty.call(MODE_RANK, requiredLevel)
      ? MODE_RANK[requiredLevel]
      : MODE_RANK.simple;
    return current >= required;
  }

  // Decide whether the offscreen FFT sampler is useful for the currently visible UI.
  // Hidden PRO visualizers must not keep polling in Simple/Advanced modes; Advanced
  // still samples when its live graphic EQ panel is actually open.
  function shouldSampleSpectrum(mode, state = {}) {
    const normalizedMode = normalizeMode(mode);
    const visualizerVisible = normalizedMode === 'pro' &&
      state.visualizerAnimationEnabled === true &&
      (state.showFrequencyVisualizer === true || state.showSpectrogram === true);
    const graphicEqVisible = isLevelAvailable(normalizedMode, 'advanced') &&
      state.showMediaControls === true &&
      state.mediaControlsExpanded === true &&
      state.graphicEqExpanded === true &&
      state.graphicEqPanelVisible === true;
    return visualizerVisible || graphicEqVisible;
  }

  function shouldRenderFrequencySpectrum(mode, state = {}) {
    return normalizeMode(mode) === 'pro' &&
      state.visualizerAnimationEnabled === true &&
      state.showFrequencyVisualizer === true;
  }

  // This is the exact DOM policy used by popup.js and can be exercised without Chrome.
  function applyToPopup(root, buttons, requestedMode, afterApply) {
    const mode = normalizeMode(requestedMode);
    if (root && root.dataset) root.dataset.uiMode = mode;
    (Array.isArray(buttons) ? buttons : []).forEach((button) => {
      if (!button || !button.dataset) return;
      const active = button.dataset.uiModeSelect === mode;
      if (typeof button.setAttribute === 'function') button.setAttribute('aria-pressed', String(active));
      if (button.classList && typeof button.classList.toggle === 'function') button.classList.toggle('is-active', active);
    });
    if (typeof afterApply === 'function') afterApply(mode);
    return mode;
  }

  globalThis.VCPUiModes = Object.freeze({
    modes: Object.freeze(['simple', 'advanced', 'pro']),
    normalizeMode,
    isLevelAvailable,
    shouldSampleSpectrum,
    shouldRenderFrequencySpectrum,
    applyToPopup
  });
})();
