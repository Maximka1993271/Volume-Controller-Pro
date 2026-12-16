/*
 * EN: Resolve the persisted theme before the popup's first visible paint.
 * RU: Определяет сохранённую тему до первого отображения окна расширения.
 * UK: Визначає збережену тему до першого показу вікна розширення.
 */
(() => {
  'use strict';

  const root = document.documentElement;
  root.dataset.vcpThemeReady = 'false';

  const isValidTime = (value) => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  const systemTheme = () => {
    try {
      return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    } catch (_) {
      return 'dark';
    }
  };
  const resolveTheme = (settings) => {
    const mode = ['dark', 'light', 'system', 'schedule'].includes(settings?.themeMode) ? settings.themeMode : 'system';
    if (mode === 'light' || mode === 'dark') return mode;
    if (mode === 'system') return systemTheme();

    const dayStartText = isValidTime(settings?.themeDayStartTime) ? settings.themeDayStartTime : '07:00';
    const nightStartText = isValidTime(settings?.themeNightStartTime) && settings.themeNightStartTime !== dayStartText
      ? settings.themeNightStartTime
      : '19:00';
    const toMinutes = (value) => {
      const [hours, minutes] = value.split(':').map(Number);
      return hours * 60 + minutes;
    };
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const dayStart = toMinutes(dayStartText);
    const nightStart = toMinutes(nightStartText);
    const isDaytime = dayStart < nightStart
      ? currentMinutes >= dayStart && currentMinutes < nightStart
      : currentMinutes >= dayStart || currentMinutes < nightStart;
    return isDaytime ? 'light' : 'dark';
  };

  const applyInitialScrollbar = (settings) => {
    const isShown = typeof settings?.showScrollbar === 'boolean' ? settings.showScrollbar : true;
    const visibility = isShown ? 'true' : 'false';
    // Chromium can expose the document viewport scrollbar on html instead of body.
    root.dataset.showScrollbar = visibility;
    const applyToBody = () => {
      if (document.body) document.body.dataset.showScrollbar = visibility;
    };
    if (document.body) applyToBody();
    else document.addEventListener('DOMContentLoaded', applyToBody, { once: true });
  };

  const applyInitialTheme = (settings) => {
    // The full popup initializer may already have applied the saved theme and revealed the UI.
    if (root.dataset.vcpThemeReady === 'true') return;
    const effectiveTheme = resolveTheme(settings || {});
    root.dataset.vcpInitialTheme = effectiveTheme;
    const applyToBody = () => {
      if (root.dataset.vcpThemeReady === 'true') return;
      if (!document.body) return;
      document.body.dataset.theme = effectiveTheme;
      root.dataset.vcpThemeBootstrapped = 'true';
    };
    if (document.body) applyToBody();
    else document.addEventListener('DOMContentLoaded', applyToBody, { once: true });
  };

  try {
    const storage = globalThis.chrome?.storage?.local;
    if (!storage?.get) {
      applyInitialScrollbar({});
      applyInitialTheme({ themeMode: 'system' });
      return;
    }
    storage.get(['themeMode', 'themeDayStartTime', 'themeNightStartTime', 'showScrollbar'], (settings) => {
      if (globalThis.chrome?.runtime?.lastError) {
        applyInitialScrollbar({});
        applyInitialTheme({ themeMode: 'system' });
        return;
      }
      applyInitialScrollbar(settings || {});
      applyInitialTheme(settings || {});
    });
  } catch (_) {
    applyInitialScrollbar({});
    applyInitialTheme({ themeMode: 'system' });
  }
})();
