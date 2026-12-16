/*
 * Shared graphic-EQ preset catalogue for the popup and offscreen audio engine.
 * Each curve follows the five EQ bands: 60 Hz, 250 Hz, 1 kHz, 4 kHz and 12 kHz.
 * Values are conservative starting points, not room/headphone calibration.
 */
var VCPEqPresets = (() => {
  const source = [
    ['alternative', 'eqPresetAlternative', [2, 1, -1, 2, 1]],
    ['ballad', 'eqPresetBallad', [1, 1, 0, 1, 1]],
    ['classic', 'eqPresetClassic', [0, 1, 0, 1, 0]],
    ['club', 'eqPresetClub', [3, 2, -1, 2, 3]],
    ['dance', 'eqPresetDance', [2, 1, 0, 2, 2]],
    ['fullBass', 'eqPresetFullBass', [4, 2, 0, -1, -1]],
    ['fullBassTreble', 'eqPresetFullBassTreble', [3, 1, -1, 2, 3]],
    ['fullTreble', 'eqPresetFullTreble', [-2, -1, 0, 3, 4]],
    ['headphones', 'eqPresetHeadphones', [1, 0, 1, 2, 1]],
    ['heavyMetal', 'eqPresetHeavyMetal', [3, 1, -1, 3, 2]],
    ['hipHop', 'eqPresetHipHop', [4, 2, -1, 1, 2]],
    ['industrial', 'eqPresetIndustrial', [3, 1, -2, 3, 1]],
    ['jazz', 'eqPresetJazz', [1, 1, 0, 2, 2]],
    ['largeHall', 'eqPresetLargeHall', [1, 0, 1, 1, 2]],
    ['live', 'eqPresetLive', [2, 0, 1, 2, 2]],
    ['party', 'eqPresetParty', [4, 2, 0, 2, 3]],
    ['pop', 'eqPresetPop', [2, 1, 0, 2, 1]],
    ['rap', 'eqPresetRap', [4, 2, -1, 1, 2]],
    ['reggae', 'eqPresetReggae', [3, 2, 0, 1, 2]],
    ['rock', 'eqPresetRock', [3, 1, -1, 2, 2]],
    ['ska', 'eqPresetSka', [2, 1, 0, 3, 2]],
    ['soft', 'eqPresetSoft', [-1, 0, 1, 1, 0]],
    ['softRock', 'eqPresetSoftRock', [2, 1, 0, 1, 1]],
    ['techno', 'eqPresetTechno', [3, 0, -1, 3, 3]],
    ['vocal', 'eqPresetVocal', [-2, 0, 3, 2, 1]]
  ];
  const catalog = Object.freeze(source.map(([id, labelKey, bands]) => Object.freeze({
    id,
    labelKey,
    bands: Object.freeze([...bands])
  })));
  const byId = Object.freeze(Object.fromEntries(catalog.map((preset) => [preset.id, preset])));
  function get(id) {
    return Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : null;
  }
  function findMatching(bands, toleranceDb = 0.5) {
    if (!Array.isArray(bands) || bands.length !== 5 || !bands.every(Number.isFinite)) return null;
    const tolerance = Number.isFinite(toleranceDb) ? Math.max(0, Math.min(1, toleranceDb)) : 0.5;
    const exact = catalog.find((preset) => preset.bands.every((value, index) => value === bands[index]));
    if (exact) return exact.id;
    let best = null;
    let bestScore = Infinity;
    let ambiguous = false;
    for (const preset of catalog) {
      const differences = preset.bands.map((value, index) => Math.abs(value - bands[index]));
      if (differences.some((difference) => difference > tolerance + 1e-9)) continue;
      const score = differences.reduce((sum, difference) => sum + difference * difference, 0);
      if (score < bestScore - 1e-9) {
        best = preset;
        bestScore = score;
        ambiguous = false;
      } else if (Math.abs(score - bestScore) <= 1e-9) {
        ambiguous = true;
      }
    }
    return best && !ambiguous ? best.id : null;
  }
  return Object.freeze({ catalog, get, findMatching });
})();
