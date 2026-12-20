/*
 * EN: Content script. It renders the optional page volume badge and reads media title, track identity, artwork and optional page-published genre tags for synchronization.
 * RU: Контент-скрипт. Он показывает необязательный индикатор громкости и читает название/ID трека и доступные жанровые теги страницы для синхронизации.
 * UK: Контент-скрипт. Він показує необов'язковий індикатор гучності та читає назву/ID треку й доступні жанрові теги сторінки для синхронізації.
 */

(function vcpContentScriptMain() {
  'use strict';

  // EN: Clean up only the obsolete green dot from older builds; this version never renders it.
  // RU: Удаляем только устаревший зелёный кружок прошлых сборок; эта версия его не создаёт.
  // UK: Видаляємо лише застарілий зелений кружок попередніх збірок; ця версія його не створює.
  try { document.getElementById('vc-capture-circle')?.remove(); } catch (_) {}

/*
 * EN: Cache extension identity while the isolated world is alive. After an extension reload,
 *     existing page scripts may outlive the extension context; API access must then fail closed.
 * RU: Сохраняем идентификатор расширения, пока контекст активен. После перезагрузки расширения
 *     скрипт на уже открытой странице может остаться без контекста, поэтому вызовы API нужно безопасно прекращать.
 * UK: Зберігаємо ідентифікатор розширення, поки контекст активний. Після перезавантаження розширення
 *     скрипт на вже відкритій сторінці може залишитися без контексту, тому виклики API потрібно безпечно зупиняти.
 */
let vcpExtensionContextActive = true;
let vcpExtensionId = '';
let vcpBackgroundUrl = '';
const vcpContextCleanupCallbacks = new Set();

try {
  const runtime = globalThis.chrome && globalThis.chrome.runtime;
  vcpExtensionId = runtime && runtime.id ? runtime.id : '';
  vcpBackgroundUrl = runtime && typeof runtime.getURL === 'function' ? runtime.getURL('background.js') : '';
  if (!vcpExtensionId || !vcpBackgroundUrl) vcpExtensionContextActive = false;
} catch (_) {
  vcpExtensionContextActive = false;
}

// EN: Distinguish context invalidation from ordinary messaging errors such as no receiver.
// RU: Отличаем уничтожение контекста от обычных ошибок отправки, например отсутствия получателя.
// UK: Відрізняємо втрату контексту від звичайних помилок надсилання, наприклад відсутності одержувача.
function vcpIsContextInvalidated(error) {
  const text = String((error && error.message) || error || '');
  return /extension context invalidated|context invalidated|extension context.*invalid/i.test(text);
}

// EN: Run local cleanup once the browser invalidates this extension context, and stop future polling.
// RU: Один раз очищаем локальные индикаторы и таймеры, когда браузер уничтожает контекст расширения.
// UK: Один раз очищуємо локальні індикатори й таймери, коли браузер знищує контекст розширення.
function vcpMarkContextInvalidated() {
  if (!vcpExtensionContextActive) return;
  vcpExtensionContextActive = false;
  for (const cleanup of Array.from(vcpContextCleanupCallbacks)) {
    try { cleanup(); } catch (_) {}
  }
  vcpContextCleanupCallbacks.clear();
  try {
    window.volumeControllerInjected = false;
    window.volumeControllerTrackWatcherInjected = false;
  } catch (_) {}
}

// EN: Register cleanup for local DOM/timer resources owned by this script.
// RU: Регистрируем очистку DOM-элементов и таймеров, которыми владеет этот скрипт.
// UK: Реєструємо очищення DOM-елементів і таймерів, якими володіє цей скрипт.
function vcpRegisterContextCleanup(cleanup) {
  if (typeof cleanup !== 'function') return;
  if (!vcpExtensionContextActive) {
    try { cleanup(); } catch (_) {}
    return;
  }
  vcpContextCleanupCallbacks.add(cleanup);
}

// EN: Periodically probe the extension context inside a guarded block so a stale tab can stop its watcher without throwing.
// RU: Периодически проверяем контекст внутри try/catch, чтобы старая вкладка останавливала watcher без исключений.
// UK: Періодично перевіряємо контекст усередині try/catch, щоб стара вкладка зупиняла watcher без винятків.
function vcpCheckExtensionContext() {
  if (!vcpExtensionContextActive) return false;
  try {
    const runtime = globalThis.chrome && globalThis.chrome.runtime;
    if (!runtime || !runtime.id || runtime.id !== vcpExtensionId ||
        typeof runtime.getURL !== 'function' || runtime.getURL('background.js') !== vcpBackgroundUrl) {
      vcpMarkContextInvalidated();
      return false;
    }
    return true;
  } catch (_) {
    // Any runtime access failure in this probe means this injected context is no longer usable.
    vcpMarkContextInvalidated();
    return false;
  }
}

// EN: Send a runtime message only while the extension context is valid; suppress stale-world errors safely.
// RU: Отправляем сообщение только при действующем контексте; ошибки устаревшего контекста обрабатываем безопасно.
// UK: Надсилаємо повідомлення лише за активного контексту; помилки застарілого контексту обробляємо безпечно.
function vcpSafeSendMessage(message, onContextLost) {
  if (!vcpExtensionContextActive) {
    if (typeof onContextLost === 'function') { try { onContextLost(); } catch (_) {} }
    return null;
  }
  try {
    const runtime = globalThis.chrome && globalThis.chrome.runtime;
    if (!runtime || !runtime.id || typeof runtime.sendMessage !== 'function') {
      vcpMarkContextInvalidated();
      if (typeof onContextLost === 'function') { try { onContextLost(); } catch (_) {} }
      return null;
    }
    const pending = runtime.sendMessage(message);
    if (pending && typeof pending.catch === 'function') {
      pending.catch((error) => {
        if (!vcpIsContextInvalidated(error)) return;
        vcpMarkContextInvalidated();
        if (typeof onContextLost === 'function') { try { onContextLost(); } catch (_) {} }
      });
    }
    return pending;
  } catch (error) {
    if (vcpIsContextInvalidated(error) || /context invalidated/i.test(String(error))) {
      vcpMarkContextInvalidated();
      if (typeof onContextLost === 'function') { try { onContextLost(); } catch (_) {} }
    }
    return null;
  }
}

// EN: Compare the sender with cached identity; never call getURL() from a possibly stale listener.
// RU: Сверяем отправителя с кэшированными данными и не вызываем getURL() внутри устаревшего обработчика.
// UK: Зіставляємо відправника з кешованими даними й не викликаємо getURL() у застарілому обробнику.
function vcpIsTrustedBackgroundSender(sender) {
  return vcpExtensionContextActive && Boolean(sender && sender.id === vcpExtensionId && sender.url === vcpBackgroundUrl);
}

// EN: Repeated executeScript() calls reuse the same isolated world. Dispose the previous
//     controller before registering listeners/timers again, and keep the file re-entrant.
// RU: Повторные executeScript() используют тот же изолированный мир. Очищаем предыдущий
//     контроллер перед повторной регистрацией обработчиков и таймеров.
// UK: Повторні executeScript() використовують той самий ізольований світ. Очищуємо попередній
//     контролер перед повторною реєстрацією обробників і таймерів.
try {
  const previousController = window.__vcpContentScriptController;
  if (previousController && typeof previousController.dispose === 'function') {
    try { previousController.dispose(); } catch (_) {}
  }
} catch (_) {}

// A legacy instance (pre-singleton build) may leave these flags and the old badge behind.
// Стара версія без singleton-маркера могла залишити прапорці та індикатор на сторінці.
try {
  window.volumeControllerInjected = false;
  window.volumeControllerTrackWatcherInjected = false;
  document.getElementById('vc-floating-indicator')?.remove();
} catch (_) {}

if (vcpExtensionContextActive) {
  window.__vcpContentScriptController = { dispose: vcpMarkContextInvalidated };
  vcpRegisterContextCleanup(() => {
    try {
      if (window.__vcpContentScriptController &&
          window.__vcpContentScriptController.dispose === vcpMarkContextInvalidated) {
        delete window.__vcpContentScriptController;
      }
    } catch (_) {}
  });
}

// The offscreen document is the single audio-processing path for tab capture.
// This content script only displays the floating volume indicator; it must not
// create another Web Audio gain chain, otherwise the requested gain is applied twice.
if (vcpExtensionContextActive && !window.volumeControllerInjected) {
  window.volumeControllerInjected = true;

  let currentVolume = 1;
  let isMuted = false;
  const getDefaultUiLanguage = () => {
    let locale = 'en';
    try { locale = String(chrome.i18n?.getUILanguage?.() || navigator.language || 'en').toLowerCase(); } catch (_) {}
    return locale.startsWith('ru') ? 'ru' : locale.startsWith('uk') ? 'uk' : 'en';
  };
  let currentLanguage = getDefaultUiLanguage();
  let showAllMessages = true;
  const indicatorLabels = {
    ru: { volume: 'Текущая громкость', muted: 'Звук отключён' },
    en: { volume: 'Current volume', muted: 'Sound muted' },
    uk: { volume: 'Поточна гучність', muted: 'Звук вимкнено' }
  };

  // EN: Updates the accessible label for the current volume/mute state.
  // RU: Обновляет доступную подпись индикатора для текущего состояния громкости или mute.
  // UK: Оновлює доступний підпис індикатора для поточного стану гучності або mute.
  function updateIndicatorLabel(muted = isMuted) {
    if (!floatingIndicator) return;
    const labels = indicatorLabels[currentLanguage] || indicatorLabels.en;
    floatingIndicator.setAttribute('aria-label', muted ? labels.muted : labels.volume);
  }
  let floatingIndicator = null;

  vcpRegisterContextCleanup(() => {
    // EN: Guard cleanup operations independently; a stale DOM wrapper must not block timer and node cleanup.
    // RU: Защищаем каждое действие очистки отдельно: устаревшая DOM-ссылка не должна мешать очистке таймера и узла.
    // UK: Захищаємо кожну дію очищення окремо: застаріле DOM-посилання не повинно заважати очищенню таймера й вузла.
    try { if (floatingIndicator) floatingIndicator.remove(); } catch (_) {}
    floatingIndicator = null;
    try { document.getElementById('vc-floating-indicator')?.remove(); } catch (_) {}
  });

  // EN: Creates or reconnects the temporary volume badge inside the current page.
  // RU: Создаёт или повторно подключает временный индикатор громкости на странице.
  // UK: Створює або повторно під’єднує тимчасовий індикатор гучності на сторінці.
  function removeFloatingIndicator() {
    try { if (floatingIndicator) floatingIndicator.remove(); } catch (_) {}
    floatingIndicator = null;
    try { document.getElementById('vc-floating-indicator')?.remove(); } catch (_) {}
  }

  function createFloatingIndicator() {
    const existing = document.getElementById('vc-floating-indicator');
    if (existing) {
      floatingIndicator = existing;
      updateIndicatorLabel();
      return;
    }

    const parent = document.body || document.documentElement;
    if (!parent) return;

    floatingIndicator = document.createElement('div');
    floatingIndicator.id = 'vc-floating-indicator';
    floatingIndicator.setAttribute('aria-live', 'polite');
    floatingIndicator.textContent = '100';
    updateIndicatorLabel();
    parent.appendChild(floatingIndicator);
  }

  // EN: Show a short-lived accessible volume badge; never touches the page's audio stream.
  // RU: Показывает кратковременный доступный индикатор громкости; не меняет аудиопоток страницы.
  // UK: Показує короткочасний доступний індикатор гучності; не змінює аудіопотік сторінки.
  function showIndicator(volume, muted) {
    // EN: Refuse to touch extension-owned DOM if the extension context has gone stale.
    // RU: Не обращаемся к DOM индикатора, если контекст расширения уже устарел.
    // UK: Не звертаємося до DOM індикатора, якщо контекст розширення вже застарів.
    if (!vcpCheckExtensionContext()) return;
    if (!showAllMessages) {
      removeFloatingIndicator();
      return;
    }

    try {
      createFloatingIndicator();
      if (!floatingIndicator || !floatingIndicator.isConnected) return;

      floatingIndicator.textContent = muted ? 'M' : `${Math.round(volume * 100)}`;
      updateIndicatorLabel(muted);
      floatingIndicator.classList.toggle('boosted', volume > 1);

      // EN: Restart a CSS-only fade animation; no delayed JS callback remains alive after an extension reload.
      // RU: Перезапускаем CSS-анимацию затухания без отложенного JS-callback, который мог бы сработать после перезагрузки расширения.
      // UK: Перезапускаємо CSS-анімацію згасання без відкладеного JS-callback, який міг би спрацювати після перезавантаження розширення.
      floatingIndicator.classList.remove('visible');
      void floatingIndicator.offsetWidth;
      floatingIndicator.classList.add('visible');
    } catch (error) {
      if (vcpIsContextInvalidated(error)) {
        vcpMarkContextInvalidated();
        return;
      }
      throw error;
    }
  }

  // EN: Normalizes volume and mute state before updating the visible page badge.
  // RU: Нормализует громкость и состояние mute перед обновлением индикатора страницы.
  // UK: Нормалізує гучність і стан mute перед оновленням індикатора сторінки.
  function updateIndicator(volume, muted) {
    const parsedVolume = Number(volume);
    currentVolume = Number.isFinite(parsedVolume)
      ? Math.min(6, Math.max(0, parsedVolume))
      : 1;
    isMuted = muted === true;
    showIndicator(currentVolume, isMuted);
  }

  try {
    const handleIndicatorRuntimeMessage = (message, sender, sendResponse) => {
      try {
        if (!vcpIsTrustedBackgroundSender(sender)) return false;
        if (!message || typeof message.type !== 'string') return false;

        if (message.type === 'HIDE_INDICATOR') {
          removeFloatingIndicator();
          sendResponse({ success: true });
          return false;
        }

        if (message.type !== 'SET_VOLUME') return false;
        updateIndicator(message.volume, message.muted);
        sendResponse({ success: true });
      } catch (error) {
        if (vcpIsContextInvalidated(error)) vcpMarkContextInvalidated();
      }
      return false;
    };
    chrome.runtime.onMessage.addListener(handleIndicatorRuntimeMessage);
    vcpRegisterContextCleanup(() => {
      try { chrome.runtime.onMessage.removeListener(handleIndicatorRuntimeMessage); } catch (_) {}
    });
  } catch (error) {
    if (vcpIsContextInvalidated(error)) vcpMarkContextInvalidated();
  }

  // Keep the indicator's accessible label in sync with the selected interface language.
  try {
    chrome.storage.local.get(['volume', 'muted', 'language', 'showAllMessages'], (data) => {
      // EN: Storage callbacks can arrive after the extension has been reloaded; do not touch stale APIs or DOM wrappers.
      // RU: Callback хранилища может прийти после перезагрузки расширения; не трогаем устаревшие API или DOM-ссылки.
      // UK: Callback сховища може надійти після перезавантаження розширення; не використовуємо застарілі API або DOM-посилання.
      if (!vcpCheckExtensionContext()) return;
      try {
        currentLanguage = ['ru', 'en', 'uk'].includes(data.language) ? data.language : getDefaultUiLanguage();
        showAllMessages = data.showAllMessages !== false;
        const savedVolume = data.volume === undefined ? 1 : Number(data.volume);
        const savedMuted = data.muted === true;
        const safeVolume = Number.isFinite(savedVolume)
          ? Math.min(6, Math.max(0, savedVolume))
          : 1;

        currentVolume = safeVolume;
        isMuted = savedMuted;
        updateIndicatorLabel();
        // The async storage read may finish after a volume message; enforce the saved master preference either way.
        if (!showAllMessages) removeFloatingIndicator();
        else if (currentVolume !== 1 || isMuted) showIndicator(currentVolume, isMuted);
      } catch (error) {
        if (vcpIsContextInvalidated(error)) vcpMarkContextInvalidated();
        else throw error;
      }
    });
  } catch (error) {
    if (vcpIsContextInvalidated(error)) vcpMarkContextInvalidated();
  }

  try {
    const handleStorageChange = (changes, areaName) => {
      if (!vcpCheckExtensionContext() || areaName !== 'local') return;
      try {
        if (changes.showAllMessages) {
          showAllMessages = changes.showAllMessages.newValue !== false;
          if (!showAllMessages) {
            removeFloatingIndicator();
          } else if (currentVolume !== 1 || isMuted) {
            showIndicator(currentVolume, isMuted);
          }
        }
        if (changes.language) {
          const nextLanguage = changes.language.newValue;
          currentLanguage = ['ru', 'en', 'uk'].includes(nextLanguage) ? nextLanguage : getDefaultUiLanguage();
          updateIndicatorLabel();
        }
      } catch (error) {
        if (vcpIsContextInvalidated(error)) vcpMarkContextInvalidated();
        else throw error;
      }
    };
    chrome.storage.onChanged?.addListener?.(handleStorageChange);
    vcpRegisterContextCleanup(() => {
      try { chrome.storage.onChanged?.removeListener?.(handleStorageChange); } catch (_) {}
    });
  } catch (error) {
    if (vcpIsContextInvalidated(error)) vcpMarkContextInvalidated();
  }

  // Keep the page idle until the user actually changes volume. The indicator is
  // created on demand by showIndicator(), avoiding a permanent DOM node and observer.
}


// Track-aware metadata watcher. It runs in the extension content-script world and
// reports only the active media title/identity to the service worker. It does not
// read page audio or modify playback.
if (vcpExtensionContextActive && !window.volumeControllerTrackWatcherInjected) {
  window.volumeControllerTrackWatcherInjected = true;
  let trackWatcherTimer = null;
  let trackWatcherActive = false;
  let navigationDebounceTimer = null;
  // YouTube visit history is a separate channel from audio metadata. It must keep
  // recording SPA video changes even when MEDIA_TRACK_CHANGED is rejected/retried.
  let youtubeHistoryPollTimer = null;
  let youtubeHistoryRetryTimer = null;
  let youtubeHistoryPublishInFlight = false;
  let youtubeHistoryPublishQueued = false;
  let lastAcknowledgedYouTubeVideoId = '';
  const YOUTUBE_HISTORY_POLL_VISIBLE_MS = 1200;
  const YOUTUBE_HISTORY_POLL_HIDDEN_MS = 2500;
  let lastTrackSnapshotKey = '';
  let trackSnapshotPublishInFlight = false;
  let trackSnapshotPublishQueued = false;
  let trackSnapshotRetryTimer = null;
  const TRACK_WATCHER_VISIBLE_INTERVAL_MS = 1200;
  const TRACK_WATCHER_HIDDEN_INTERVAL_MS = 4000;
  let cachedGenreHintsIdentity = '';
  let cachedGenreHints = [];
  let cachedGenreHintsAt = 0;
  const PAGE_GENRE_HINTS_CACHE_TTL_MS = 12000;

  // EN: Resolve Spotify's stable current-track ID from now-playing links/URIs before using localized text as a last resort.
  // RU: Сначала получает стабильный ID текущего трека Spotify из ссылок/URI плеера и лишь затем допускает текстовый fallback.
  // UK: Спочатку отримує стабільний ID поточного треку Spotify з посилань/URI плеєра й лише потім використовує текстовий fallback.
  function getSpotifyTrackIdFromDom() {
    const trackLink = document.querySelector([
      '#now-playing-bar a[href*="/track/"]',
      '[data-testid="now-playing-widget"] a[href*="/track/"]',
      '[data-testid="context-item-info-title"] a[href*="/track/"]',
      'a[data-testid="context-item-link"][href*="/track/"]',
      '[data-testid="nowplaying-track-link"][href*="/track/"]'
    ].join(', '));
    const hrefValue = trackLink && (trackLink.href || (typeof trackLink.getAttribute === 'function' && trackLink.getAttribute('href')));
    const hrefMatch = String(hrefValue || '').match(/\/track\/([A-Za-z0-9]+)/);
    if (hrefMatch) return hrefMatch[1];

    const trackUriNode = document.querySelector([
      '#now-playing-bar [data-uri^="spotify:track:"]',
      '[data-testid="now-playing-widget"] [data-uri^="spotify:track:"]',
      '[data-testid="now-playing-widget"][data-uri^="spotify:track:"]',
      '[data-testid="nowplaying-track-link"][data-uri^="spotify:track:"]'
    ].join(', '));
    const uriValue = trackUriNode && typeof trackUriNode.getAttribute === 'function'
      ? trackUriNode.getAttribute('data-uri') : '';
    const uriMatch = String(uriValue || '').match(/^spotify:track:([A-Za-z0-9]+)/);
    return uriMatch ? uriMatch[1] : '';
  }

  // EN: Collect only explicit genre/tag metadata exposed by the player page. This is
  //     optional evidence; the extension never calls a paid or private music API.
  // RU: Собираем только явные жанровые теги, опубликованные самой страницей плеера.
  //     Это дополнительная подсказка; платные и закрытые музыкальные API не вызываются.
  // UK: Збираємо лише явні жанрові теги, оприлюднені самою сторінкою плеєра.
  //     Це додаткова підказка; платні та закриті музичні API не викликаються.
  function getPageGenreHints() {
    const values = [];
    const add = (value) => {
      if (typeof value !== 'string') return;
      const cleaned = value.replace(/\s+/g, ' ').trim().slice(0, 100);
      if (!cleaned || values.length >= 24 || values.includes(cleaned)) return;
      values.push(cleaned);
    };
    try {
      const metaNodes = document.querySelectorAll([
        'meta[name="keywords"]',
        'meta[name="genre"]',
        'meta[name="category"]',
        'meta[itemprop="genre"]',
        'meta[property="og:video:category"]',
        'meta[property="music:genre"]',
        'meta[property="og:video:tag"]'
      ].join(','));
      for (const node of Array.from(metaNodes || [])) {
        const content = node && typeof node.getAttribute === 'function' ? node.getAttribute('content') : '';
        if (!content) continue;
        // The keywords field is comma-delimited on YouTube; metadata genre tags may be singular.
        for (const part of String(content).split(/[,;|]/)) add(part);
      }
    } catch (_) {}
    return values;
  }

  // Cache static page genre metadata per track identity instead of rescanning all meta tags on every poll.
  function getCachedPageGenreHints(identity) {
    const key = String(identity || '');
    const now = Date.now();
    if (key !== cachedGenreHintsIdentity || now - cachedGenreHintsAt >= PAGE_GENRE_HINTS_CACHE_TTL_MS) {
      cachedGenreHintsIdentity = key;
      cachedGenreHints = getPageGenreHints();
      cachedGenreHintsAt = now;
    }
    return cachedGenreHints.slice(0, 24);
  }

  // EN: Resolve public album/video artwork from the supported player's own DOM and Open Graph metadata.
  // RU: Получает публичную обложку альбома/видео из DOM подключённого плеера и Open Graph-метаданных.
  // UK: Отримує публічну обкладинку альбому/відео з DOM підключеного плеєра та Open Graph-метаданих.
  function normalizeArtworkUrl(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 4096) return '';
    try {
      const parsed = new URL(value.trim(), location.href);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
      return parsed.href.slice(0, 2048);
    } catch (_) {
      return '';
    }
  }

  function getArtworkUrlFromNode(node) {
    if (!node || typeof node.getAttribute !== 'function') return '';
    const tagName = String(node.tagName || '').toLowerCase();
    const values = [];
    if (tagName === 'meta' || tagName === 'link') values.push(node.getAttribute('content'), node.getAttribute('href'));
    if (tagName === 'img') {
      values.push(node.currentSrc, node.getAttribute('src'), node.getAttribute('data-src'), node.getAttribute('data-lazy-src'));
      const srcset = node.getAttribute('srcset') || node.getAttribute('data-srcset') || '';
      if (srcset) {
        const candidates = srcset.split(',').map((entry) => entry.trim().split(/\s+/)[0]).filter(Boolean);
        values.unshift(...candidates.reverse());
      }
    }
    if (tagName === 'video') values.push(node.getAttribute('poster'));
    for (const value of values) {
      const safe = normalizeArtworkUrl(value);
      if (safe) return safe;
    }
    try {
      const style = node.ownerDocument?.defaultView?.getComputedStyle(node);
      const backgroundMatch = String(style?.backgroundImage || '').match(/url\([\"']?(.*?)[\"']?\)/i);
      const safeBackground = normalizeArtworkUrl(backgroundMatch && backgroundMatch[1]);
      if (safeBackground) return safeBackground;
    } catch (_) {}
    return '';
  }

  function getPageArtworkUrl(platform, videoId = '') {
    const selectorsByPlatform = {
      youtube: [
        'ytmusic-player-bar img', 'ytmusic-player-bar .image', 'ytmusic-player-page img', 'ytmusic-player-page .image', 'ytmusic-player img',
        'meta[property="og:image"]', 'meta[name="twitter:image"]', 'ytd-player video[poster]'
      ],
      spotify: [
        '[data-testid="now-playing-widget"] img', '#now-playing-bar img',
        '[data-testid="cover-art-image"]', '[data-testid="cover-art-image"] img',
        '[data-testid="track-info-artwork"] img', 'meta[property="og:image"]'
      ],
      soundcloud: [
        '.playbackSoundBadge__avatar img', '.playbackSoundBadge__avatar',
        '.playControls__inner img', '.playbackSoundBadge img', 'meta[property="og:image"]'
      ],
      tiktok: ['meta[property="og:image"]', 'meta[name="twitter:image"]', 'video[poster]'],
      twitch: ['meta[property="og:image"]', 'meta[name="twitter:image"]', 'video[poster]'],
      kick: ['meta[property="og:image"]', 'meta[name="twitter:image"]', 'video[poster]']
    };
    const selectors = selectorsByPlatform[platform] || [];
    for (const selector of selectors) {
      try {
        const node = document.querySelector(selector);
        const artwork = getArtworkUrlFromNode(node);
        if (artwork) return artwork;
      } catch (_) {}
    }
    // Generic metadata fallback handles redesigned player layouts while remaining page-local.
    for (const selector of [
      'meta[property="og:image"]', 'meta[name="twitter:image"]',
      'meta[property="twitter:image"]', 'meta[name="twitter:image:src"]', 'meta[name="thumbnail"]',
      'meta[itemprop="thumbnailUrl"]', 'link[rel="image_src"]'
    ]) {
      try {
        const artwork = getArtworkUrlFromNode(document.querySelector(selector));
        if (artwork) return artwork;
      } catch (_) {}
    }
    // YouTube publishes deterministic thumbnail URLs even when its player metadata is not mounted yet.
    if (platform === 'youtube' && /^[A-Za-z0-9_-]{6,20}$/.test(String(videoId || ''))) {
      return normalizeArtworkUrl(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
    }
    return '';
  }

  // EN: Read current player metadata from supported DOM selectors; return no result until a real title/identity exists.
  // RU: Читает метаданные текущего плеера через поддерживаемые DOM-селекторы; возвращает пустой результат, пока данных нет.
  // UK: Читає метадані поточного плеєра через підтримувані DOM-селектори; повертає порожній результат, доки даних немає.
  function getTrackSnapshot() {
    const hostname = String(location.hostname || '').toLowerCase();
    const href = String(location.href || '');
    let pageUrl;
    try { pageUrl = new URL(href); } catch (_) { return null; }

    const youtubeHostnames = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'];
    if (youtubeHostnames.includes(hostname) && typeof VCPSitePolicy === 'undefined') {
      console.warn('[Volume Controller Pro] shared/site-policy.js is missing; YouTube track metadata is unavailable until the content script is reinjected.');
      return null;
    }
    if (typeof VCPSitePolicy !== 'undefined' && VCPSitePolicy.isYouTubeHost(location.href)) {
      let videoId = pageUrl.searchParams.get('v') || '';
      if (!videoId) {
        const routeMatch = pageUrl.pathname.match(/^\/(?:shorts|live|embed)\/([^/?#]+)/i);
        if (routeMatch) videoId = routeMatch[1];
      }
      if (!videoId && hostname === 'music.youtube.com') {
        videoId = pageUrl.searchParams.get('list') || pageUrl.pathname.replace(/^\/+|\/+$/g, '') || 'player';
      }
      if (!videoId) return null;
      const titleNode = (hostname === 'music.youtube.com'
        ? document.querySelector('ytmusic-player-bar .title') || document.querySelector('ytmusic-player-bar yt-formatted-string.title')
        : null) || document.querySelector('ytd-watch-metadata h1 yt-formatted-string') ||
        document.querySelector('h1.ytd-watch-metadata') ||
        document.querySelector('meta[name="title"]') ||
        document.querySelector('meta[property="og:title"]');
      let title = titleNode ? (titleNode.content || titleNode.innerText || titleNode.textContent || '') : '';
      if (!title || !title.trim()) title = String(document.title || '').replace(/\s*[-|•]\s*YouTube\s*$/i, '');
      title = title.replace(/\s*[-|•]\s*YouTube\s*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 450);
      // A YouTube SPA can update its URL before the title node is ready.
      // Keep the stable video ID so watch history can still record the transition.
      if (!title) title = 'YouTube video';
      const trackId = `youtube:${videoId.slice(0, 160)}`;
      return { trackId, title, platform: 'youtube', artworkUrl: getPageArtworkUrl('youtube', videoId), genreHints: getCachedPageGenreHints(`${trackId}\n${title}`) };
    }

    if (hostname === 'open.spotify.com') {
      const titleSelectors = [
        '[data-testid="context-item-info-title"]',
        '[data-testid="track-info-name"]',
        '[data-testid="nowplaying-track-link"]',
        '#now-playing-bar [data-testid="context-item-link"]'
      ];
      let title = '';
      for (const selector of titleSelectors) {
        const node = document.querySelector(selector);
        const text = node ? String(node.innerText || node.textContent || '').trim() : '';
        if (text && text.toLowerCase() !== 'spotify') { title = text; break; }
      }
      let artist = '';
      for (const selector of [
        '[data-testid="context-item-info-artist"]',
        '[data-testid="context-item-info-artists"]',
        '[data-testid="track-info-artists"]'
      ]) {
        const node = document.querySelector(selector);
        const text = node ? String(node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim() : '';
        if (text) { artist = text.slice(0, 200); break; }
      }
      const pageMatch = pageUrl.pathname.match(/\/track\/([A-Za-z0-9]+)/);
      const episodePageMatch = pageUrl.pathname.match(/\/episode\/([A-Za-z0-9]+)/);
      // The now-playing link/URI is more stable across Spotify UI-language changes than title/artist text.
      // Episode IDs are kept distinct from track IDs so podcast profiles cannot collide with music tracks.
      let episodeId = (episodePageMatch && episodePageMatch[1]) || '';
      if (!episodeId) {
        try {
          const episodeNode = document.querySelector([
            '#now-playing-bar [data-uri^="spotify:episode:"]',
            '[data-testid="now-playing-widget"] [data-uri^="spotify:episode:"]',
            '[data-testid="now-playing-widget"][data-uri^="spotify:episode:"]',
            '[data-testid="nowplaying-track-link"][href*="/episode/"]',
            '#now-playing-bar a[href*="/episode/"]'
          ].join(', '));
          const episodeUri = episodeNode && typeof episodeNode.getAttribute === 'function' ? episodeNode.getAttribute('data-uri') : '';
          const episodeHref = episodeNode && (episodeNode.href || (typeof episodeNode.getAttribute === 'function' ? episodeNode.getAttribute('href') : ''));
          episodeId = String(episodeUri || '').match(/^spotify:episode:([A-Za-z0-9]+)/)?.[1] ||
            String(episodeHref || '').match(/\/episode\/([A-Za-z0-9]+)/)?.[1] || '';
        } catch (_) {}
      }
      const spotifyEpisode = Boolean(episodeId || /\/episode\//i.test(pageUrl.pathname));
      const id = spotifyEpisode ? episodeId : (getSpotifyTrackIdFromDom() || (pageMatch && pageMatch[1]) || '');
      if (!title) {
        title = String(document.title || '').replace(/\s*[|•-]\s*Spotify\s*$/i, '').trim();
      }
      title = title.replace(/\s+/g, ' ').trim().slice(0, 400);
      if (!title || title.toLowerCase() === 'spotify') return null;
      const fullTitle = artist && !title.toLowerCase().includes(artist.toLowerCase())
        ? `${title} - ${artist}` : title;
      const identity = id ? (spotifyEpisode ? `spotify:episode:${id}` : `spotify:${id}`)
        : `spotify:${title.toLowerCase()}|${artist.toLowerCase()}`;
      const genreHints = getCachedPageGenreHints(`${identity}\n${fullTitle}`);
      // Spotify podcasts use /episode/ pages (or a spotify:episode media URI) rather than track URIs.
      // Add an explicit hint so Smart Audio Scenes can distinguish episodes from music reliably.
      // spotifyEpisode was resolved above from either the canonical URL or explicit player metadata.
      if (spotifyEpisode && !genreHints.includes('podcast episode')) genreHints.unshift('podcast episode');
      return { trackId: identity.slice(0, 280), title: fullTitle.slice(0, 500), platform: 'spotify', artworkUrl: getPageArtworkUrl('spotify'), genreHints: genreHints.slice(0, 24) };
    }

    // Generic metadata bridge for supported stream/music services. It reads only public
    // page metadata and visible headings; audio itself is still captured by tabCapture.
    const platform = typeof VCPSitePolicy !== 'undefined' ? VCPSitePolicy.getPlatform(href) : '';
    if (['soundcloud', 'tiktok', 'twitch', 'kick'].includes(platform)) {
      const selectorsByPlatform = {
        soundcloud: [
          '.playbackSoundBadge__titleLink', '.playbackSoundBadge__title',
          '[data-testid="trackTitle"]', 'meta[property="og:title"]'
        ],
        tiktok: [
          'h1[data-e2e="browse-video-desc"]', '[data-e2e="browse-video-desc"]',
          'meta[property="og:title"]', 'meta[name="title"]'
        ],
        twitch: [
          '[data-a-target="stream-title"]', 'h1[data-a-target="stream-title"]',
          'meta[property="og:title"]', 'meta[name="title"]'
        ],
        kick: [
          '[data-testid="stream-title"]', 'h1', 'meta[property="og:title"]', 'meta[name="title"]'
        ]
      };
      let title = '';
      for (const selector of selectorsByPlatform[platform] || []) {
        let node = null;
        try { node = document.querySelector(selector); } catch (_) {}
        const value = node ? (node.content || node.innerText || node.textContent || node.getAttribute?.('content') || '') : '';
        const cleaned = String(value).replace(/\s+/g, ' ').trim();
        if (cleaned) { title = cleaned; break; }
      }
      if (!title) title = String(document.title || '').trim();
      title = title
        .replace(/\s*[|•–-]\s*(SoundCloud|TikTok|Twitch|Kick)(?:\s*[-|•].*)?$/i, '')
        .replace(/\s+/g, ' ').trim().slice(0, 450);
      if (!title || /^(SoundCloud|TikTok|Twitch|Kick)$/i.test(title)) return null;
      const pathKey = (pageUrl.pathname || '/').replace(/\/+/g, '/').replace(/\/$/, '') || '/';
      return {
        trackId: `${platform}:${pathKey}`.slice(0, 280),
        title,
        platform,
        artworkUrl: getPageArtworkUrl(platform),
        genreHints: getCachedPageGenreHints(`${platform}:${pathKey}\n${title}`)
      };
    }
    return null;
  }

  // EN: Notify the background only when the active track title/ID changes, avoiding continuous redundant messages.
  // RU: Сообщает фоновому процессу только при смене названия/ID трека, не создавая постоянный поток одинаковых сообщений.
  // UK: Повідомляє фоновий процес лише під час зміни назви/ID треку, не створюючи постійний потік однакових повідомлень.
  function scheduleTrackSnapshotRetry(delayMs = 650) {
    if (!trackWatcherActive || trackSnapshotRetryTimer) return;
    trackSnapshotRetryTimer = setTimeout(() => {
      trackSnapshotRetryTimer = null;
      publishTrackSnapshot(true);
    }, Math.max(250, Math.min(3000, Number(delayMs) || 650)));
  }

  function publishTrackSnapshot(force = false) {
    if (!vcpCheckExtensionContext()) {
      stopTrackWatcher();
      return;
    }
    const snapshot = getTrackSnapshot();
    if (!snapshot) return;
    const genreHints = Array.isArray(snapshot.genreHints) ? snapshot.genreHints.slice(0, 24) : [];
    const artworkUrl = normalizeArtworkUrl(snapshot.artworkUrl || '');
    const key = `${snapshot.trackId}\n${snapshot.title}\n${artworkUrl}\n${genreHints.join('|')}`;
    if (!force && key === lastTrackSnapshotKey) return;
    if (trackSnapshotPublishInFlight) {
      trackSnapshotPublishQueued = true;
      return;
    }

    trackSnapshotPublishInFlight = true;
    let snapshotAccepted = false;
    let retryScheduledForSnapshot = false;
    const pending = vcpSafeSendMessage({
      type: 'MEDIA_TRACK_CHANGED',
      trackId: snapshot.trackId,
      title: snapshot.title,
      platform: snapshot.platform,
      artworkUrl,
      genreHints
    }, stopTrackWatcher);

    if (!pending || typeof pending.then !== 'function') {
      trackSnapshotPublishInFlight = false;
      scheduleTrackSnapshotRetry(900);
      return;
    }

    Promise.resolve(pending).then((response) => {
      // Only mark a snapshot as delivered after the background confirms that it
      // accepted and persisted the current track. A stale-tab race must be retried.
      if (response && response.success === true && response.trackId === snapshot.trackId) {
        snapshotAccepted = true;
        lastTrackSnapshotKey = key;
        return;
      }
      if (!response || response.retry === true) {
        retryScheduledForSnapshot = true;
        scheduleTrackSnapshotRetry(response && response.retryAfterMs);
      }
    }).catch((error) => {
      if (!vcpIsContextInvalidated(error)) {
        console.debug('Track metadata send failed; will retry:', error?.message || error);
        retryScheduledForSnapshot = true;
        scheduleTrackSnapshotRetry(900);
      }
    }).finally(() => {
      trackSnapshotPublishInFlight = false;
      if (!trackWatcherActive) {
        trackSnapshotPublishQueued = false;
        return;
      }
      if (trackSnapshotPublishQueued) {
        trackSnapshotPublishQueued = false;
        if (retryScheduledForSnapshot) scheduleTrackSnapshotRetry(500);
        else if (snapshotAccepted) publishTrackSnapshot(true);
        return;
      }
      // If navigation happened while the previous message was being processed,
      // immediately publish the latest URL instead of waiting for the next poll.
      const latest = (!snapshotAccepted || retryScheduledForSnapshot) ? null : getTrackSnapshot();
      if (latest) {
        const latestHints = Array.isArray(latest.genreHints) ? latest.genreHints.slice(0, 24) : [];
        const latestArtwork = normalizeArtworkUrl(latest.artworkUrl || '');
        const latestKey = `${latest.trackId}\n${latest.title}\n${latestArtwork}\n${latestHints.join('|')}`;
        if (latestKey !== lastTrackSnapshotKey) publishTrackSnapshot(true);
      }
    });
  }

  // EN: Starts watching media metadata so the active track title and ID stay current.
  // RU: Запускает отслеживание метаданных медиа, чтобы название и ID трека оставались актуальными.
  // UK: Запускає відстеження метаданих медіа, щоб назва та ID треку залишалися актуальними.
  function scheduleTrackWatcherTimer() {
    if (!trackWatcherActive) return;
    if (trackWatcherTimer) clearInterval(trackWatcherTimer);
    const intervalMs = document.hidden ? TRACK_WATCHER_HIDDEN_INTERVAL_MS : TRACK_WATCHER_VISIBLE_INTERVAL_MS;
    trackWatcherTimer = setInterval(() => publishTrackSnapshot(false), intervalMs);
  }

  function startTrackWatcher() {
    if (trackWatcherActive) {
      // Explicit START requests happen after capture is confirmed. Force a new
      // snapshot even if the first pre-capture publish was rejected by background.
      publishTrackSnapshot(true);
      if (!trackWatcherTimer) scheduleTrackWatcherTimer();
      return;
    }
    trackWatcherActive = true;
    publishTrackSnapshot(true);
    scheduleTrackWatcherTimer();
  }

  // Refresh immediately on return to a visible tab, and slow passive polling while hidden.
  function handleTrackWatcherVisibilityChange() {
    if (!trackWatcherActive) return;
    if (!document.hidden) publishTrackSnapshot(true);
    scheduleTrackWatcherTimer();
  }

  // EN: Stops media metadata polling and releases its timer.
  // RU: Останавливает опрос метаданных медиа и освобождает таймер.
  // UK: Зупиняє опитування метаданих медіа та звільняє таймер.
  function stopTrackWatcher() {
    trackWatcherActive = false;
    if (trackWatcherTimer) clearInterval(trackWatcherTimer);
    if (trackSnapshotRetryTimer) clearTimeout(trackSnapshotRetryTimer);
    trackWatcherTimer = null;
    trackSnapshotRetryTimer = null;
    trackSnapshotPublishQueued = false;
  }

  document.addEventListener('visibilitychange', handleTrackWatcherVisibilityChange);
  vcpRegisterContextCleanup(() => {
    stopTrackWatcher();
    document.removeEventListener('visibilitychange', handleTrackWatcherVisibilityChange);
  });

  try {
    const handleTrackRuntimeMessage = (message, sender, sendResponse) => {
      try {
        if (!vcpIsTrustedBackgroundSender(sender)) return false;
        if (!message || typeof message.type !== 'string') return false;
        if (message.type === 'GET_MEDIA_TRACK_METADATA') {
          sendResponse(getTrackSnapshot() || null);
          return false;
        }
        if (message.type === 'START_TRACK_WATCHER') {
          startTrackWatcher();
          sendResponse({ success: true });
          return false;
        }
        if (message.type === 'HIDE_INDICATOR') {
          stopTrackWatcher();
        }
      } catch (error) {
        if (vcpIsContextInvalidated(error)) vcpMarkContextInvalidated();
      }
      return false;
    };
    chrome.runtime.onMessage.addListener(handleTrackRuntimeMessage);
    vcpRegisterContextCleanup(() => {
      try { chrome.runtime.onMessage.removeListener(handleTrackRuntimeMessage); } catch (_) {}
    });
  } catch (error) {
    if (vcpIsContextInvalidated(error)) vcpMarkContextInvalidated();
  }

  function getYouTubeHistoryVisitSnapshot() {
    let pageUrl;
    try { pageUrl = new URL(String(location.href || '')); } catch (_) { return null; }
    if (pageUrl.protocol !== 'https:' || !['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(pageUrl.hostname.toLowerCase())) return null;
    let videoId = '';
    let canonicalUrl = '';
    if (pageUrl.pathname === '/watch') {
      videoId = pageUrl.searchParams.get('v') || '';
      if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return null;
      canonicalUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    } else {
      const match = pageUrl.pathname.match(/^\/(shorts|live)\/([A-Za-z0-9_-]{6,20})\/?$/i);
      if (!match) return null;
      videoId = match[2];
      canonicalUrl = match[1].toLowerCase() === 'shorts'
        ? `https://www.youtube.com/shorts/${encodeURIComponent(videoId)}`
        : `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    }
    const title = String(document.title || '').replace(/\s*[-|•]\s*YouTube\s*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 240);
    return { videoId, url: canonicalUrl, title };
  }

  function scheduleYouTubeHistoryRetry(delayMs = 700) {
    if (youtubeHistoryRetryTimer || !vcpExtensionContextActive) return;
    youtubeHistoryRetryTimer = setTimeout(() => {
      youtubeHistoryRetryTimer = null;
      publishYouTubeHistoryVisit();
    }, Math.max(300, Math.min(2500, Number(delayMs) || 700)));
  }

  function publishYouTubeHistoryVisit() {
    if (!vcpCheckExtensionContext()) return;
    const snapshot = getYouTubeHistoryVisitSnapshot();
    if (!snapshot) return;
    if (snapshot.videoId === lastAcknowledgedYouTubeVideoId) return;
    if (youtubeHistoryPublishInFlight) {
      youtubeHistoryPublishQueued = true;
      return;
    }
    youtubeHistoryPublishInFlight = true;
    const pending = vcpSafeSendMessage({
      type: 'YT_VIDEO_SEEN',
      url: snapshot.url,
      title: snapshot.title
    }, () => {
      youtubeHistoryPublishInFlight = false;
      youtubeHistoryPublishQueued = false;
    });
    if (!pending || typeof pending.then !== 'function') {
      youtubeHistoryPublishInFlight = false;
      scheduleYouTubeHistoryRetry(900);
      return;
    }
    Promise.resolve(pending).then((response) => {
      if (response && response.success === true && response.videoId === snapshot.videoId) {
        lastAcknowledgedYouTubeVideoId = snapshot.videoId;
      } else {
        scheduleYouTubeHistoryRetry(700);
      }
    }).catch(() => {
      scheduleYouTubeHistoryRetry(900);
    }).finally(() => {
      youtubeHistoryPublishInFlight = false;
      if (youtubeHistoryPublishQueued) {
        youtubeHistoryPublishQueued = false;
        // Re-read location after the in-flight message; never send a stale URL snapshot.
        publishYouTubeHistoryVisit();
      } else {
        const latest = getYouTubeHistoryVisitSnapshot();
        if (latest && latest.videoId !== lastAcknowledgedYouTubeVideoId) scheduleYouTubeHistoryRetry(250);
      }
    });
  }

  const scheduleYouTubeHistoryPoll = () => {
    if (youtubeHistoryPollTimer) clearInterval(youtubeHistoryPollTimer);
    youtubeHistoryPollTimer = null;
    // Do not run a timer on Spotify/other supported sites; this watcher is YouTube-only.
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(String(location.hostname || '').toLowerCase())) return;
    youtubeHistoryPollTimer = setInterval(publishYouTubeHistoryVisit,
      document.hidden ? YOUTUBE_HISTORY_POLL_HIDDEN_MS : YOUTUBE_HISTORY_POLL_VISIBLE_MS);
  };

  const handleYouTubeNavigation = () => {
    if (navigationDebounceTimer) clearTimeout(navigationDebounceTimer);
    navigationDebounceTimer = setTimeout(() => {
      navigationDebounceTimer = null;
      publishYouTubeHistoryVisit();
      publishTrackSnapshot(true);
    }, 180);
  };
  const handleHistoryNavigation = () => {
    publishYouTubeHistoryVisit();
    publishTrackSnapshot(true);
  };
  const handleYouTubeHistoryVisibilityChange = () => {
    if (!document.hidden) publishYouTubeHistoryVisit();
    scheduleYouTubeHistoryPoll();
  };

  document.addEventListener('yt-navigate-finish', handleYouTubeNavigation, true);
  document.addEventListener('yt-page-data-updated', handleYouTubeNavigation, true);
  window.addEventListener('popstate', handleHistoryNavigation, { passive: true });
  document.addEventListener('visibilitychange', handleYouTubeHistoryVisibilityChange);
  vcpRegisterContextCleanup(() => {
    document.removeEventListener('yt-navigate-finish', handleYouTubeNavigation, true);
    document.removeEventListener('yt-page-data-updated', handleYouTubeNavigation, true);
    window.removeEventListener('popstate', handleHistoryNavigation, { passive: true });
    document.removeEventListener('visibilitychange', handleYouTubeHistoryVisibilityChange);
    if (navigationDebounceTimer) clearTimeout(navigationDebounceTimer);
    if (youtubeHistoryPollTimer) clearInterval(youtubeHistoryPollTimer);
    if (youtubeHistoryRetryTimer) clearTimeout(youtubeHistoryRetryTimer);
    navigationDebounceTimer = null;
    youtubeHistoryPollTimer = null;
    youtubeHistoryRetryTimer = null;
    youtubeHistoryPublishQueued = false;
  });
  // Seed the currently open video immediately. Later SPA transitions are caught by
  // YouTube events and a low-frequency location poll as a compatibility fallback.
  publishYouTubeHistoryVisit();
  scheduleYouTubeHistoryPoll();
  startTrackWatcher();
}

})(); // vcpContentScriptMain
