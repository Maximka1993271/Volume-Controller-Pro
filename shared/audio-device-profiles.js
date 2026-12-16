/* Safe output-profile detection. No microphone permission is requested. */
(function (root) {
  'use strict';

  function classifyOutputLabel(label) {
    if (typeof label !== 'string') return 'neutral';
    if (/headphones?|headset|earphones?|earbuds?|airpods|\bbuds\b|гарнитур|наушник|навушник/i.test(label)) return 'headphones';
    if (/speakers?|loudspeaker|sound ?bar|monitor audio|динамик|колонк|гучномов/i.test(label)) return 'speakers';
    return 'neutral';
  }

  function resolveOutputProfile(outputs, preferredDeviceId = 'default') {
    const available = Array.isArray(outputs)
      ? outputs.filter((device) => device && device.kind === 'audiooutput' && typeof device.deviceId === 'string')
      : [];
    const selected = available.find((device) => device.deviceId === preferredDeviceId) ||
      (preferredDeviceId === 'default' ? available.find((device) => device.deviceId === 'default') : null) ||
      (preferredDeviceId === 'default' && available.length === 1 ? available[0] : null);
    const label = selected && typeof selected.label === 'string' ? selected.label.trim().slice(0, 120) : '';
    if (!selected || !label) return Object.freeze({ profile: 'neutral', label: '', deviceId: '', reason: 'unavailable-or-ambiguous' });
    const profile = classifyOutputLabel(label);
    return Object.freeze({ profile, label, deviceId: selected.deviceId, reason: profile === 'neutral' ? 'unrecognized-label' : 'detected' });
  }

  function normalizeSelectedOutput(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return Object.freeze({ deviceId: 'default', label: '' });
    const deviceId = typeof raw.deviceId === 'string' && raw.deviceId.length > 0 && raw.deviceId.length <= 512 ? raw.deviceId : 'default';
    const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 120) : '';
    return Object.freeze({ deviceId, label });
  }

  function normalizeTuningProfile(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const mode = ['auto', 'headphones', 'speakers', 'neutral', 'custom'].includes(raw.mode) ? raw.mode : null;
    const profile = ['neutral', 'headphones', 'speakers', 'custom'].includes(raw.profile) ? raw.profile : null;
    const strength = Number(raw.strength);
    const calibration = raw.calibrationProfile == null
      ? null
      : (root.VCPDeviceCalibration && root.VCPDeviceCalibration.normalizeProfile(raw.calibrationProfile));
    if (!mode || !profile || !Number.isInteger(strength) || strength < 0 || strength > 100 ||
        (raw.calibrationProfile != null && !calibration) || (mode === 'custom' && !calibration)) return null;
    return Object.freeze({ mode, profile, strength, calibrationProfile: calibration });
  }

  function normalizeProfileStore(raw, maxProfiles = 16) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return Object.freeze({});
    const result = Object.create(null);
    const entries = Object.entries(raw).slice(0, 64);
    for (const [deviceId, item] of entries) {
      // Device IDs are opaque browser values. Reject dangerous object keys from imported backups.
      if (!deviceId || deviceId.length > 512 || ['__proto__', 'prototype', 'constructor'].includes(deviceId) ||
          !item || typeof item !== 'object' || Array.isArray(item)) continue;
      const tuning = normalizeTuningProfile(item.tuning || item);
      if (!tuning) continue;
      const label = typeof item.label === 'string' ? item.label.trim().slice(0, 120) : '';
      const updatedAt = Number.isFinite(item.updatedAt) ? Math.max(0, Math.min(Date.now() + 86400000, item.updatedAt)) : 0;
      result[deviceId] = Object.freeze({ ...tuning, label, updatedAt });
    }
    const ordered = Object.entries(result).sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, Math.max(1, Math.min(32, maxProfiles)));
    return Object.freeze(Object.fromEntries(ordered));
  }

  function isValidProfileStore(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const entries = Object.entries(raw);
    if (entries.length > 16) return false;
    return entries.every(([deviceId, item]) => Boolean(deviceId && deviceId.length <= 512 &&
      !['__proto__', 'prototype', 'constructor'].includes(deviceId) && item &&
      typeof item === 'object' && !Array.isArray(item) && normalizeTuningProfile(item)) &&
      (item.label === undefined || (typeof item.label === 'string' && item.label.length <= 120)) &&
      (item.updatedAt === undefined || (Number.isFinite(item.updatedAt) && item.updatedAt >= 0)));
  }

  root.VCPAudioDeviceProfiles = Object.freeze({
    classifyOutputLabel, resolveOutputProfile, normalizeSelectedOutput,
    normalizeTuningProfile, normalizeProfileStore, isValidProfileStore
  });
})(globalThis);
