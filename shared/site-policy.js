/* Shared, strict URL policy for every extension context. */
(function (root) {
  'use strict';

  const YOUTUBE_HOSTS = Object.freeze(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);
  const SPOTIFY_HOSTS = Object.freeze(['open.spotify.com']);
  const SOUNDCLOUD_HOSTS = Object.freeze(['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com']);
  const TIKTOK_HOSTS = Object.freeze(['tiktok.com', 'www.tiktok.com', 'm.tiktok.com']);
  const TWITCH_HOSTS = Object.freeze(['twitch.tv', 'www.twitch.tv', 'm.twitch.tv']);
  const KICK_HOSTS = Object.freeze(['kick.com', 'www.kick.com']);
  const ALL_SUPPORTED_HOSTS = Object.freeze([
    ...YOUTUBE_HOSTS, ...SPOTIFY_HOSTS, ...SOUNDCLOUD_HOSTS,
    ...TIKTOK_HOSTS, ...TWITCH_HOSTS, ...KICK_HOSTS
  ]);
  const VALID_VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;
  const VALID_PLAYLIST_ID = /^[A-Za-z0-9_-]{10,80}$/;
  const VALID_CHANNEL = /^[A-Za-z0-9_]{2,40}$/;

  function parseHttpsUrl(value) {
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password ||
          (parsed.port && parsed.port !== '443')) return null;
      return parsed;
    } catch (_) { return null; }
  }

  function getPlatform(value) {
    const parsed = parseHttpsUrl(value);
    if (!parsed) return '';
    const host = parsed.hostname.toLowerCase();
    if (YOUTUBE_HOSTS.includes(host)) return 'youtube';
    if (SPOTIFY_HOSTS.includes(host)) return 'spotify';
    if (SOUNDCLOUD_HOSTS.includes(host)) return 'soundcloud';
    if (TIKTOK_HOSTS.includes(host)) return 'tiktok';
    if (TWITCH_HOSTS.includes(host)) return 'twitch';
    if (KICK_HOSTS.includes(host)) return 'kick';
    return '';
  }

  function isSupportedHostUrl(value) {
    const parsed = parseHttpsUrl(value);
    return Boolean(parsed && ALL_SUPPORTED_HOSTS.includes(parsed.hostname.toLowerCase()));
  }

  function isYouTubeHost(value) {
    const parsed = parseHttpsUrl(value);
    return Boolean(parsed && YOUTUBE_HOSTS.includes(parsed.hostname.toLowerCase()));
  }

  // YouTube Music is a single-page application: playback can continue while
  // the user moves between search, library, charts, explore and other sections.
  // Keep strict HTTPS/exact-host/credential/port validation, but accept every
  // path on this one exact host so an SPA route change cannot terminate capture.
  function isYouTubeMusicSpaUrl(value) {
    const parsed = parseHttpsUrl(value);
    return Boolean(parsed && parsed.hostname.toLowerCase() === 'music.youtube.com');
  }

  function isYouTubeVideoUrl(value) {
    const parsed = parseHttpsUrl(value);
    if (!parsed || !YOUTUBE_HOSTS.includes(parsed.hostname.toLowerCase())) return false;
    if (parsed.hostname.toLowerCase() === 'music.youtube.com') return true;
    if (parsed.pathname === '/watch') return VALID_VIDEO_ID.test(parsed.searchParams.get('v') || '');
    const route = parsed.pathname.match(/^\/(shorts|live|embed)\/([^/?#]+)\/?$/i);
    return Boolean(route && VALID_VIDEO_ID.test(route[2]));
  }

  function isSpotifyPlayerUrl(value) {
    const parsed = parseHttpsUrl(value);
    return Boolean(parsed && SPOTIFY_HOSTS.includes(parsed.hostname.toLowerCase()));
  }

  function isSoundCloudPlayerUrl(value) {
    const parsed = parseHttpsUrl(value);
    if (!parsed || !SOUNDCLOUD_HOSTS.includes(parsed.hostname.toLowerCase())) return false;
    return !/^\/(?:login|signin|signup|settings|terms|privacy)(?:\/|$)/i.test(parsed.pathname);
  }

  function isTikTokPlayerUrl(value) {
    const parsed = parseHttpsUrl(value);
    if (!parsed || !TIKTOK_HOSTS.includes(parsed.hostname.toLowerCase())) return false;

    // TikTok frequently redirects the desktop home page to /foryou. A user can
    // also start playback from Following, Explore, search, a creator profile,
    // a hashtag/music feed or a short-link landing page. Tab capture operates
    // on the whole browser tab, so these content routes are valid even when
    // the current video is selected dynamically by TikTok's SPA.
    let pathname = String(parsed.pathname || '/').replace(/\/{2,}/g, '/').replace(/\/+$|^$/g, '') || '/';
    const firstSegment = (pathname.split('/').filter(Boolean)[0] || '').toLowerCase();

    // Do not enable capture on authentication, account settings or legal/service
    // pages that are not media surfaces. The hostname is still checked exactly
    // against TIKTOK_HOSTS above; this is not a wildcard domain allowance.
    const blockedRoutes = new Set([
      'login', 'signup', 'settings', 'setting', 'passport', 'legal', 'privacy',
      'terms', 'about', 'business', 'developers', 'feedback', 'report'
    ]);
    if (blockedRoutes.has(firstSegment)) return false;

    // TikTok may prepend a locale segment to the content route.
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length && /^[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[0])) {
      pathname = '/' + segments.slice(1).join('/');
    }

    if (pathname === '/' || /^\/(?:foryou|following|explore|discover|search|live)(?:\/|$)/i.test(pathname)) return true;
    if (/^\/@[A-Za-z0-9._-]+(?:\/(?:video\/\d+|live))?\/?$/i.test(pathname)) return true;
    if (/^\/(?:tag|music|t)\/[^/?#]+(?:\/.*)?$/i.test(pathname)) return true;
    if (/^\/player\/v1\/\d+\/?$/i.test(pathname)) return true;
    return false;
  }

  function isTwitchPlayerUrl(value) {
    const parsed = parseHttpsUrl(value);
    if (!parsed || !TWITCH_HOSTS.includes(parsed.hostname.toLowerCase())) return false;
    const first = parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (!first) return true;
    const segment = first.toLowerCase();
    const blocked = new Set(['downloads', 'jobs', 'settings', 'login', 'signup', 'wallet', 'inventory', 'subscriptions', 'p', 'turbo', 'store']);
    const mediaDirectories = new Set(['directory', 'videos', 'clip', 'collections', 'category']);
    return !blocked.has(segment) && (mediaDirectories.has(segment) || VALID_CHANNEL.test(first));
  }

  function isKickPlayerUrl(value) {
    const parsed = parseHttpsUrl(value);
    if (!parsed || !KICK_HOSTS.includes(parsed.hostname.toLowerCase())) return false;
    const first = parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (!first) return true;
    const segment = first.toLowerCase();
    const blocked = new Set(['terms', 'privacy', 'login', 'signup', 'settings']);
    const mediaDirectories = new Set(['categories', 'category', 'video', 'videos', 'live', 'browse', 'search', 'clips', 'clip']);
    // Kick channel URLs use slugs with letters, digits, underscores and hyphens.
    // A hyphenated channel path (for example /my-channel) must remain supported;
    // otherwise the navigation guard can stop an otherwise healthy tab capture
    // as soon as Kick finishes routing from Home to that channel.
    // Keep exact-host HTTPS validation above and reject known account/service routes.
    const validKickChannel = /^[A-Za-z0-9_-]{1,64}$/.test(first);
    return !blocked.has(segment) && (mediaDirectories.has(segment) || validKickChannel);
  }

  function isSupportedCaptureUrl(value) {
    const platform = getPlatform(value);
    if (!platform) return false;
    if (platform === 'youtube') return isYouTubeVideoUrl(value);
    if (platform === 'spotify') return isSpotifyPlayerUrl(value);
    if (platform === 'soundcloud') return isSoundCloudPlayerUrl(value);
    if (platform === 'tiktok') return isTikTokPlayerUrl(value);
    if (platform === 'twitch') return isTwitchPlayerUrl(value);
    if (platform === 'kick') return isKickPlayerUrl(value);
    return false;
  }

  // Navigation guard policy is deliberately separate from initial capture
  // validation: YouTube Music keeps the same tab audio stream across SPA routes.
  function shouldStopCaptureForNavigation(value) {
    if (isYouTubeMusicSpaUrl(value)) return false;
    return !isSupportedCaptureUrl(value);
  }

  root.VCPSitePolicy = Object.freeze({
    youtubeHosts: YOUTUBE_HOSTS,
    spotifyHosts: SPOTIFY_HOSTS,
    soundcloudHosts: SOUNDCLOUD_HOSTS,
    tiktokHosts: TIKTOK_HOSTS,
    twitchHosts: TWITCH_HOSTS,
    kickHosts: KICK_HOSTS,
    allSupportedHosts: ALL_SUPPORTED_HOSTS,
    isSupportedHostUrl,
    isYouTubeHost,
    isYouTubeVideoUrl,
    isYouTubeMusicSpaUrl,
    isSupportedCaptureUrl,
    shouldStopCaptureForNavigation,
    getPlatform
  });
})(globalThis);
