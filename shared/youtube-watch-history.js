/*
 * EN: Tab-scoped YouTube watch history used by the existing Previous transport button on regular YouTube.
 * RU: История просмотренных видео YouTube в рамках вкладки; используется существующей кнопкой «Предыдущий» на обычном YouTube.
 * UK: Історія переглянутих відео YouTube у межах вкладки; використовується наявною кнопкою «Попередній» на звичайному YouTube.
 */
(function attachVCPYouTubeWatchHistory(root) {
  'use strict';
  const MAX_ENTRIES = 50;
  const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;
  const ALLOWED_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);

  function parseVideoId(value) {
    const match = String(value || '').match(/^youtube:([A-Za-z0-9_-]{6,20})$/);
    return match ? match[1] : '';
  }

  function createEntry(urlValue, title = '', trackId = '') {
    let url;
    try { url = new URL(String(urlValue || '')); } catch (_) { return null; }
    const host = String(url.hostname || '').toLowerCase();
    if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(host) || url.username || url.password || url.port) return null;
    let videoId = parseVideoId(trackId) || url.searchParams.get('v') || '';
    let route = 'watch';
    const routeMatch = url.pathname.match(/^\/(shorts|live|embed)\/([A-Za-z0-9_-]{6,20})\/?$/i);
    if (routeMatch) {
      if (!videoId) videoId = routeMatch[2];
      route = routeMatch[1].toLowerCase();
    }
    if (!VIDEO_ID_RE.test(videoId)) return null;
    const canonicalUrl = route === 'shorts'
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`;
    const safeTitle = String(title || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
    return { videoId, url: canonicalUrl, title: safeTitle, visitedAt: Date.now() };
  }

  function normalizeHistory(value) {
    const source = value && typeof value === 'object' ? value : {};
    const entries = [];
    for (const raw of Array.isArray(source.entries) ? source.entries : []) {
      if (!raw || typeof raw !== 'object') continue;
      const entry = createEntry(raw.url, raw.title, `youtube:${String(raw.videoId || '')}`);
      if (!entry) continue;
      entry.visitedAt = Number.isFinite(raw.visitedAt) ? Math.max(0, Math.floor(raw.visitedAt)) : Date.now();
      const last = entries[entries.length - 1];
      if (last && last.videoId === entry.videoId) {
        if (entry.title) last.title = entry.title;
        last.visitedAt = Math.max(last.visitedAt, entry.visitedAt);
      } else entries.push(entry);
    }
    const trimmed = entries.slice(-MAX_ENTRIES);
    const removed = entries.length - trimmed.length;
    const requestedIndex = Number.isInteger(source.index) ? source.index : trimmed.length - 1;
    const index = trimmed.length ? Math.max(0, Math.min(trimmed.length - 1, requestedIndex - removed)) : -1;
    return { version: 1, entries: trimmed, index };
  }

  function recordVisit(historyValue, entryValue) {
    const history = normalizeHistory(historyValue);
    const entry = entryValue && createEntry(entryValue.url, entryValue.title, `youtube:${entryValue.videoId || ''}`);
    if (!entry) return history;
    const current = history.entries[history.index];
    if (current && current.videoId === entry.videoId) {
      current.title = entry.title || current.title;
      current.visitedAt = entry.visitedAt;
      return history;
    }
    const previous = history.entries[history.index - 1];
    if (previous && previous.videoId === entry.videoId) {
      history.index -= 1;
      previous.title = entry.title || previous.title;
      previous.visitedAt = entry.visitedAt;
      return history;
    }
    const next = history.entries[history.index + 1];
    if (next && next.videoId === entry.videoId) {
      history.index += 1;
      next.title = entry.title || next.title;
      next.visitedAt = entry.visitedAt;
      return history;
    }
    history.entries = history.entries.slice(0, history.index + 1);
    history.entries.push(entry);
    if (history.entries.length > MAX_ENTRIES) history.entries.shift();
    history.index = history.entries.length - 1;
    return history;
  }

  // Find the current video in the whole stack, not only next to the saved
  // pointer. The pointer can be stale after a YouTube SPA transition or when
  // browser navigation and content-script notifications arrive in a different
  // order. Search from the end so the newest matching visit wins.
  function findEntryIndex(entries, videoId) {
    if (!Array.isArray(entries) || !videoId) return -1;
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      if (entries[index] && entries[index].videoId === videoId) return index;
    }
    return -1;
  }

  function stepPrevious(historyValue, currentEntry) {
    const history = normalizeHistory(historyValue);
    const currentVideoId = currentEntry && (currentEntry.videoId || parseVideoId(currentEntry.trackId)) || '';

    if (currentVideoId) {
      const foundIndex = findEntryIndex(history.entries, currentVideoId);
      if (foundIndex >= 0) {
        // Re-anchor the stack to the actual tab URL before stepping back.
        history.index = foundIndex;
      } else if (history.entries.length) {
        const updated = recordVisit(history, currentEntry);
        history.entries = updated.entries;
        history.index = updated.index;
      } else {
        // Seed the currently open video so the next transition can become a
        // valid Previous target even if no earlier navigation was observed.
        const updated = recordVisit(history, currentEntry);
        history.entries = updated.entries;
        history.index = updated.index;
      }
    }

    if (!history.entries.length || history.index <= 0) {
      return { success: false, history, entry: null };
    }

    history.index -= 1;
    return { success: true, history, entry: { ...history.entries[history.index] } };
  }

  root.VCPYouTubeWatchHistory = Object.freeze({ MAX_ENTRIES, createEntry, normalizeHistory, recordVisit, findEntryIndex, stepPrevious, parseVideoId });
})(globalThis);
