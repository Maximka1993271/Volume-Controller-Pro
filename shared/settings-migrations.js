/* Shared, idempotent storage migrations used by the service worker and popup. */
var VCPSettingsMigrations = (() => {
  async function migrateBalancedBoostDefaults(storageArea) {
    if (!storageArea || typeof storageArea.get !== 'function' || typeof storageArea.set !== 'function') {
      throw new TypeError('A Chrome storage area is required for settings migration.');
    }
    const data = await storageArea.get([
      'boostCardsProfileVersion', 'activeAudioPreset', 'bassBoostEnabled', 'bassBoostDb',
      'voiceBoostEnabled', 'voiceBoostDb', 'youtubeAudioProfile', 'spotifyAudioProfile'
    ]);
    if (data.boostCardsProfileVersion === 1) return {};

    const isOldFactoryDefault =
      (data.activeAudioPreset === undefined || data.activeAudioPreset === 'default') &&
      data.bassBoostEnabled !== false && data.voiceBoostEnabled !== false &&
      (data.bassBoostDb === undefined || Number(data.bassBoostDb) === 4) &&
      (data.voiceBoostDb === undefined || Number(data.voiceBoostDb) === 2);

    const update = { boostCardsProfileVersion: 1 };
    if (isOldFactoryDefault) {
      update.bassBoostDb = 3;
      update.voiceBoostDb = 1;
    }

    // Refresh only disabled, untouched site-profile templates. Enabled site profiles are user choices.
    for (const key of ['youtubeAudioProfile', 'spotifyAudioProfile']) {
      const profile = data[key];
      if (profile && profile.enabled === false &&
          (profile.activeAudioPreset === undefined || profile.activeAudioPreset === 'default') &&
          profile.bassBoostEnabled !== false && profile.voiceBoostEnabled !== false &&
          Number(profile.bassBoostDb) === 4 && Number(profile.voiceBoostDb) === 2) {
        update[key] = { ...profile, bassBoostDb: 3, voiceBoostDb: 1 };
      }
    }
    await storageArea.set(update);
    return update;
  }

  return Object.freeze({ migrateBalancedBoostDefaults });
})();
