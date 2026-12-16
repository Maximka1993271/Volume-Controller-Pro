/*
 * EN: Normalizes the optional screenshot-tools preference and applies it to launcher buttons.
 * RU: Нормализует настройку инструментов снимков и управляет видимостью кнопок запуска.
 * UK: Нормалізує налаштування інструментів знімків і керує видимістю кнопок запуску.
 */
(() => {
  'use strict';

  function normalize(value) {
    return value === true;
  }

  function applyVisibility(enabled, elements) {
    const visible = normalize(enabled);
    for (const element of elements || []) {
      if (element && typeof element === 'object') element.hidden = !visible;
    }
    return visible;
  }

  function fromBackup(schemaVersion, settings) {
    if (!Number.isInteger(schemaVersion) || schemaVersion < 38) return false;
    return settings && typeof settings === 'object' ? settings.screenshotToolsEnabled : undefined;
  }

  globalThis.VCPScreenshotToolsPreference = Object.freeze({ normalize, applyVisibility, fromBackup });
})();
