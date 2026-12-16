/*
 * EN: Flags the standalone wide application window before styles are loaded.
 * RU: Определяет отдельное широкое окно приложения до загрузки стилей.
 * UK: Визначає окреме широке вікно застосунку до завантаження стилів.
 */
(() => {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('expanded') === '1') {
      document.documentElement.classList.add('expanded-window');
    }
  } catch (_) {
    // The normal extension popup remains usable if query parsing is unavailable.
  }
})();
