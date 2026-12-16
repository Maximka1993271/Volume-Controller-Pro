/* Conservative scene detection and safe scene presets for supported media players. */
(function (root) {
  'use strict';

  const SCENES = Object.freeze({
    music: Object.freeze({
      presetId: 'music', graphicEqBands: Object.freeze([2, 1, 0, 2, 1]),
      bassBoostEnabled: true, bassBoostDb: 4,
      voiceBoostEnabled: true, voiceBoostDb: 1, compressorStrength: 30,
      nightModeEnabled: false, protectionMode: 'balanced'
    }),
    movies: Object.freeze({
      presetId: 'movies', graphicEqBands: Object.freeze([2, 1, 1, 2, 0]),
      bassBoostEnabled: true, bassBoostDb: 4,
      voiceBoostEnabled: true, voiceBoostDb: 2, compressorStrength: 42,
      nightModeEnabled: false, protectionMode: 'balanced'
    }),
    games: Object.freeze({
      presetId: 'games', graphicEqBands: Object.freeze([1, 0, 0, 2, 1]),
      bassBoostEnabled: true, bassBoostDb: 2,
      voiceBoostEnabled: true, voiceBoostDb: 1, compressorStrength: 22,
      nightModeEnabled: false, protectionMode: 'transparent'
    }),
    podcasts: Object.freeze({
      presetId: 'podcasts', graphicEqBands: Object.freeze([-2, 0, 3, 2, 1]),
      bassBoostEnabled: true, bassBoostDb: 2,
      voiceBoostEnabled: true, voiceBoostDb: 3, compressorStrength: 52,
      nightModeEnabled: false, protectionMode: 'balanced'
    })
  });

  const RULES = Object.freeze([
    {
      scene: 'games', phrases: [
        'gameplay', 'walkthrough', 'playthrough', "let's play", 'lets play', 'speedrun',
        'gaming', 'game review', 'video game', 'игровой процесс', 'геймплей',
        'прохождение игры', 'прохождение', 'летсплей', 'игровой стрим', 'обзор игры',
        'ігровий процес', 'проходження гри', 'проходження', 'ігровий стрім',
        'minecraft', 'fortnite', 'counter strike', 'valorant', 'dota 2'
      ]
    },
    {
      scene: 'podcasts', phrases: [
        'podcast', 'podcasts', 'podcast episode', 'talk show', 'interview',
        'the joe rogan experience', 'ted talks', 'daily podcast',
        'подкаст', 'подкасты', 'интервью', 'разговорное шоу', 'выпуск подкаста',
        'подкасти', 'інтерв ю', 'розмова',
        'випуск подкасту', 'епізод подкасту'
      ]
    },
    {
      scene: 'movies', phrases: [
        'full movie', 'feature film', 'movie trailer', 'film trailer', 'official trailer',
        'movie clip', 'film clip', 'cinematic scene', 'behind the scenes film',
        'полный фильм', 'художественный фильм', 'сцена из фильма', 'трейлер фильма',
        'кинофильм', 'фильм', 'кино', 'трейлер', 'повний фільм', 'сцена з фільму',
        'трейлер фільму', 'кіно'
      ]
    },
    {
      scene: 'music', phrases: [
        'official music video', 'music video', 'official video', 'official audio', 'audio',
        'lyric video', 'lyrics video', 'lyrics', 'official visualizer', 'visualizer',
        'live performance', 'live concert', 'song', 'music mix', 'music playlist',
        'remix', 'cover song', 'instrumental',
        'музыкальный клип', 'официальное аудио', 'текст песни', 'песня', 'музыка',
        'музыкальный альбом', 'концерт', 'клип', 'ремикс', 'інструментал',
        'музичний кліп', 'текст пісні', 'пісня', 'музика', 'альбом', 'ремікс'
      ]
    }
  ]);

  function normalize(value) {
    return String(value || '').toLowerCase().normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[’'`]/g, ' ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  function containsPhrase(text, phrase) {
    const normalizedPhrase = normalize(phrase);
    if (!normalizedPhrase || !text) return false;
    return (` ${text} `).includes(` ${normalizedPhrase} `);
  }

  function detectScene(platform, title, hints = []) {
    const supportedPlatforms = ['spotify', 'youtube', 'soundcloud', 'tiktok', 'twitch', 'kick'];
    const safePlatform = supportedPlatforms.includes(platform) ? platform : '';
    const safeTitle = typeof title === 'string' ? title.slice(0, 500) : '';
    const safeHints = Array.isArray(hints)
      ? hints.filter((item) => typeof item === 'string').slice(0, 24).map((item) => item.slice(0, 100))
      : [];

    const titleText = normalize(safeTitle);
    const hintText = normalize(safeHints.join(' '));

    // Spotify is normally music, but explicit podcast/episode metadata wins.
    // The content script adds an `episode` hint only when the active item is a Spotify episode.
    if (safePlatform === 'spotify') {
      const podcastRule = RULES.find((rule) => rule.scene === 'podcasts');
      const explicitPodcast = Boolean(podcastRule && podcastRule.phrases.some((phrase) =>
        containsPhrase(hintText, phrase) || containsPhrase(titleText, phrase)));
      if (explicitPodcast) {
        return Object.freeze({ scene: 'podcasts', confidence: hintText ? 0.98 : 0.91,
          source: hintText ? 'platform+metadata' : 'platform+title', reason: 'spotify-podcast' });
      }
      return Object.freeze({ scene: 'music', confidence: 0.99, source: 'platform', reason: 'spotify-player' });
    }
    if (!safePlatform) {
      return Object.freeze({ scene: null, confidence: 0, source: null, reason: 'unsupported-source' });
    }
    const scores = [];
    for (const rule of RULES) {
      let hintHits = 0;
      let titleHits = 0;
      let strongTitleHits = 0;
      const highPrecisionTitleCues = new Set([
        'official music video', 'music video', 'official video', 'official audio', 'lyrics',
        'lyric video', 'lyrics video', 'visualizer', 'official visualizer', 'live performance',
        'counter strike', 'minecraft', 'fortnite', 'valorant', 'dota 2', 'клип',
        'podcast', 'podcasts', 'podcast episode', 'talk show', 'interview',
        'подкаст', 'подкасты', 'интервью', 'выпуск подкаста',
        'випуск подкасту', 'епізод подкасту'
      ]);
      for (const phrase of rule.phrases) {
        if (hintText && containsPhrase(hintText, phrase)) hintHits += 1;
        if (titleText && containsPhrase(titleText, phrase)) {
          titleHits += 1;
          if (highPrecisionTitleCues.has(normalize(phrase))) strongTitleHits += 1;
        }
      }
      if (!hintHits && !titleHits) continue;
      // Explicit page metadata is stronger than title heuristics. Exact music/video
      // labels and named game titles get a small precision bonus; generic title words
      // must accumulate evidence before an automatic scene is applied.
      const confidence = Math.min(0.97, 0.70 + (hintHits ? 0.17 : 0) + Math.min(0.10, Math.max(0, hintHits - 1) * 0.035) +
        (titleHits ? 0.08 : 0) + Math.min(0.04, Math.max(0, titleHits - 1) * 0.015) + (strongTitleHits ? 0.04 : 0));
      scores.push({ scene: rule.scene, confidence, source: hintHits ? (titleHits ? 'metadata+title' : 'metadata') : 'title', hintHits, titleHits, strongTitleHits });
    }
    scores.sort((a, b) => b.confidence - a.confidence);
    const best = scores[0];
    const second = scores[1];
    if (!best || best.confidence < (best.source === 'title' ? 0.80 : 0.76) || (second && best.confidence - second.confidence < 0.08)) {
      return Object.freeze({ scene: null, confidence: best ? best.confidence : 0, source: best ? best.source : null, reason: 'low-confidence' });
    }
    return Object.freeze({ scene: best.scene, confidence: best.confidence, source: best.source, reason: 'matched' });
  }

  function getPreset(scene) {
    return Object.prototype.hasOwnProperty.call(SCENES, scene) ? SCENES[scene] : null;
  }

  // Apply a temporary scene over resolved global/site settings. Explicit user
  // MANUAL choices for Bass and Voice keep priority; otherwise the scene values
  // temporarily suspend genre-AUTO for those two controls until the scene ends.
  function applyPresetToSettings(baseSettings, scene, manualOverrides = {}) {
    if (!baseSettings || typeof baseSettings !== 'object' || Array.isArray(baseSettings)) return null;
    const preset = getPreset(scene);
    if (!preset) return null;
    const overrides = manualOverrides && typeof manualOverrides === 'object' && !Array.isArray(manualOverrides)
      ? manualOverrides : {};
    const next = { ...baseSettings };
    if (overrides.bass !== true) {
      next.bassBoostEnabled = preset.bassBoostEnabled;
      next.bassBoostDb = preset.bassBoostDb;
    }
    if (overrides.voice !== true) {
      next.voiceBoostEnabled = preset.voiceBoostEnabled;
      next.voiceBoostDb = preset.voiceBoostDb;
    }
    next.compressorStrength = preset.compressorStrength;
    next.nightModeEnabled = preset.nightModeEnabled;
    next.protectionMode = preset.protectionMode;
    if (Array.isArray(preset.graphicEqBands) && preset.graphicEqBands.length === 5 &&
        preset.graphicEqBands.every((value) => Number.isInteger(value) && value >= -12 && value <= 12)) {
      next.equalizerAuto = false;
      next.equalizerBands = [...preset.graphicEqBands];
    }
    return next;
  }

  root.VCPSmartAudioScenes = Object.freeze({
    sceneIds: Object.freeze(Object.keys(SCENES)),
    detectScene,
    getPreset,
    applyPresetToSettings,
    normalizeText: normalize
  });
})(globalThis);
