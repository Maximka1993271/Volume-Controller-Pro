/* Shared, conservative tone-shaping profiles for the professional Bass/Voice stages. */
(function (root) {
  'use strict';

  const BASS_PROFILES = Object.freeze({
    balanced: Object.freeze({
      label: 'Balanced', main: Object.freeze({ type: 'lowshelf', frequency: 95, q: 0.707, scale: 1 }),
      contour: Object.freeze({ type: 'peaking', frequency: 64, q: 0.85, scale: 0.16 })
    }),
    deep: Object.freeze({
      label: 'Deep', main: Object.freeze({ type: 'lowshelf', frequency: 58, q: 0.707, scale: 0.88 }),
      contour: Object.freeze({ type: 'peaking', frequency: 42, q: 0.8, scale: 0.28 })
    }),
    punch: Object.freeze({
      label: 'Punch', main: Object.freeze({ type: 'peaking', frequency: 98, q: 0.92, scale: 0.9 }),
      contour: Object.freeze({ type: 'lowshelf', frequency: 58, q: 0.707, scale: 0.22 })
    }),
    warm: Object.freeze({
      label: 'Warm', main: Object.freeze({ type: 'lowshelf', frequency: 118, q: 0.707, scale: 0.82 }),
      contour: Object.freeze({ type: 'peaking', frequency: 185, q: 0.76, scale: 0.18 })
    })
  });

  const VOICE_PROFILES = Object.freeze({
    natural: Object.freeze({
      label: 'Natural', bodyFrequency: 1250, bodyQ: 0.85, bodyScale: 0.30,
      presenceFrequency: 2800, presenceQ: 0.95, presenceScale: 1,
      sibilanceFrequency: 7200, sibilanceQ: 1.1, sibilanceScale: -0.10
    }),
    dialogue: Object.freeze({
      label: 'Dialogue', bodyFrequency: 850, bodyQ: 0.88, bodyScale: 0.24,
      presenceFrequency: 2700, presenceQ: 0.9, presenceScale: 0.92,
      sibilanceFrequency: 6500, sibilanceQ: 1.15, sibilanceScale: -0.15
    }),
    podcast: Object.freeze({
      label: 'Podcast', bodyFrequency: 240, bodyQ: 0.82, bodyScale: 0.20,
      presenceFrequency: 3200, presenceQ: 0.95, presenceScale: 0.84,
      sibilanceFrequency: 7000, sibilanceQ: 1.2, sibilanceScale: -0.18
    })
  });

  function isBassMode(value) { return Object.prototype.hasOwnProperty.call(BASS_PROFILES, value); }
  function isVoiceMode(value) { return Object.prototype.hasOwnProperty.call(VOICE_PROFILES, value); }
  function getBassProfile(value) { return BASS_PROFILES[isBassMode(value) ? value : 'balanced']; }
  function getVoiceProfile(value) { return VOICE_PROFILES[isVoiceMode(value) ? value : 'natural']; }

  root.VCPProAudioVoicing = Object.freeze({
    BASS_PROFILES, VOICE_PROFILES, isBassMode, isVoiceMode, getBassProfile, getVoiceProfile,
    DEFAULT_BASS_MODE: 'balanced', DEFAULT_VOICE_MODE: 'natural'
  });
})(globalThis);
