/* EN: Helpers for transient Spotify Shuffle state stored by tab ID.
 * RU: Допоміжні функції для тимчасового стану Spotify Shuffle, прив'язаного до ID вкладки.
 * UK: Допоміжні функції для тимчасового стану Spotify Shuffle, прив’язаного до ID вкладки.
 */
(function (root) {
  'use strict';
  const PREFIX = 'vcpSpotifyShuffleMode:';
  async function clearLegacyKeys(storageArea) {
    if (!storageArea || typeof storageArea.get !== 'function' || typeof storageArea.remove !== 'function') {
      throw new TypeError('A Chrome storage area is required');
    }
    const allValues = await storageArea.get(null);
    const staleKeys = Object.keys(allValues || {}).filter((key) => key.startsWith(PREFIX));
    if (staleKeys.length) await storageArea.remove(staleKeys);
    return staleKeys.length;
  }
  root.VCPSpotifyShuffleStorage = Object.freeze({ PREFIX, clearLegacyKeys });
})(globalThis);
