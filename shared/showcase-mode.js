/*
 * EN: Detects standalone showcase pages before the popup layout is painted.
 * RU: Определяет отдельные презентационные страницы до первой отрисовки popup.
 * UK: Визначає окремі презентаційні сторінки до першого малювання popup.
 */
(() => {
  'use strict';
  const params = new URLSearchParams(window.location.search);
  const isShowcaseMode = params.get('showcase') === '1';
  const isSettingsShowcaseMode = params.get('settingsShowcase') === '1';
  if (isShowcaseMode || isSettingsShowcaseMode) {
    document.documentElement.classList.add('showcase-page');
  }
  if (isSettingsShowcaseMode) {
    document.documentElement.classList.add('settings-showcase-page');
  }
  globalThis.VCPShowcaseMode = Object.freeze({ isActive: isShowcaseMode, isSettingsActive: isSettingsShowcaseMode });
})();
