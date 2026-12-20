/*
 * Volume Controller Pro - live loudness and inter-sample peak meter.
 *
 * Momentary: 400 ms K-weighted estimate.
 * Short-term: 3 s K-weighted estimate.
 * Integrated: programme-to-date BS.1770 absolute/relative gated estimate (400 ms windows, 100 ms hop; displayed value refreshes once per second).
 * LRA: EBU Tech 3342 short-term loudness range; 3 s windows sampled every 100 ms for the full measurement interval.
 * True Peak: 33-tap Kaiser-sinc 4x polyphase interpolation with sub-sample peak refinement.
 *
 * The worklet is intentionally analysis-only: it emits silence on its output.
 */
const VCP_INTEGRATED_MIN_LUFS = -70;
const VCP_INTEGRATED_MAX_LUFS = 20;
const VCP_INTEGRATED_BIN_WIDTH = 0.01;
const VCP_INTEGRATED_BIN_COUNT = Math.round((VCP_INTEGRATED_MAX_LUFS - VCP_INTEGRATED_MIN_LUFS) / VCP_INTEGRATED_BIN_WIDTH) + 1;
const VCP_LRA_MIN_LUFS = -70;
const VCP_LRA_MAX_LUFS = 20;
const VCP_LRA_BIN_WIDTH = 0.1;
const VCP_LRA_BIN_COUNT = Math.round((VCP_LRA_MAX_LUFS - VCP_LRA_MIN_LUFS) / VCP_LRA_BIN_WIDTH) + 1;


function vcpLoudnessBesselI0(value) {
  let sum = 1;
  let term = 1;
  const quarter = value * value / 4;
  for (let index = 1; index < 40; index += 1) {
    term *= quarter / (index * index);
    sum += term;
    if (term < sum * 1e-16) break;
  }
  return sum;
}

function vcpCreateLoudnessTruePeakPhases() {
  const phaseCount = 4;
  const tapCount = 33;
  const halfTaps = 16;
  const beta = 10.5;
  const windowDenominator = vcpLoudnessBesselI0(beta);
  const phases = [];
  for (let phase = 0; phase < phaseCount; phase += 1) {
    const targetLag = halfTaps - phase / phaseCount;
    const coefficients = new Float64Array(tapCount);
    let coefficientSum = 0;
    for (let tap = 0; tap < tapCount; tap += 1) {
      const distance = tap - targetLag;
      const sinc = Math.abs(distance) < 1e-12 ? 1 : Math.sin(Math.PI * distance) / (Math.PI * distance);
      const normalized = (tap - halfTaps) / (halfTaps + 1);
      const window = vcpLoudnessBesselI0(beta * Math.sqrt(Math.max(0, 1 - normalized * normalized))) / windowDenominator;
      coefficients[tap] = sinc * window;
      coefficientSum += coefficients[tap];
    }
    for (let tap = 0; tap < tapCount; tap += 1) coefficients[tap] /= coefficientSum;
    phases.push(coefficients);
  }
  return Object.freeze(phases);
}

// Prepare the True Peak filter at worklet load time, not inside the realtime sample loop.
const VCP_LOUDNESS_TRUE_PEAK_PHASES = vcpCreateLoudnessTruePeakPhases();

function vcpBiquadCoefficients(type, frequency, q, gainDb, rate) {
  // ITU-R BS.1770 K-weighting filter coefficients using the DeMan bilinear
  // transform form. The RBJ shelf approximation is close, but misses the
  // EBU -18 LUFS / -18 dBFS 1 kHz stereo calibration by about 0.25 dB.
  const K = Math.tan(Math.PI * frequency / rate);
  const K2 = K * K;
  const denominator = 1 + K / q + K2;
  let b0, b1, b2, a1, a2;
  if (type === 'highshelf') {
    const Vh = Math.pow(10, gainDb / 20);
    const Vb = Math.pow(Vh, 0.499666774155);
    b0 = (Vh + Vb * K / q + K2) / denominator;
    b1 = 2 * (K2 - Vh) / denominator;
    b2 = (Vh - Vb * K / q + K2) / denominator;
  } else {
    // DeMan high-pass form; a0 is normalized to 1.
    b0 = 1;
    b1 = -2;
    b2 = 1;
  }
  a1 = 2 * (K2 - 1) / denominator;
  a2 = (1 - K / q + K2) / denominator;
  return { b0, b1, b2, a1, a2 };
}

class VCPBiquadState {
  constructor(coefficients) {
    this.c = coefficients;
    this.z1 = 0;
    this.z2 = 0;
  }
  process(input) {
    const c = this.c;
    const output = c.b0 * input + this.z1;
    this.z1 = c.b1 * input - c.a1 * output + this.z2;
    this.z2 = c.b2 * input - c.a2 * output;
    return Number.isFinite(output) ? output : 0;
  }
}

class VCPKWeightedLoudnessProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sampleRate = sampleRate;
    // Exact 100 ms analysis hop. process() splits the normal 128-frame render quantum
    // at this sample boundary so 3 s LRA windows are not shortened by quantum rounding.
    this.blockSize = Math.max(1, Math.round(sampleRate * 0.1));
    this.blockSamples = 0;
    this.blockEnergy = 0;
    this.blockTruePeak = 0;
    this.blockEnergies = [];
    this.integratedBinCounts = new Float64Array(VCP_INTEGRATED_BIN_COUNT);
    this.integratedBinEnergySums = new Float64Array(VCP_INTEGRATED_BIN_COUNT);
    this.integratedAbsoluteCount = 0;
    this.integratedAbsoluteEnergySum = 0;
    this.shortTermBinCounts = new Float64Array(VCP_LRA_BIN_COUNT);
    this.shortTermBinEnergySums = new Float64Array(VCP_LRA_BIN_COUNT);
    this.shortTermAbsoluteCount = 0;
    this.shortTermAbsoluteEnergySum = 0;
    this.channelFilters = [];
    this.truePeakHistory = [];
    this.channelCount = 0;
    this.meterFlags = { lufs: true, truePeak: true, lufsM: true, lufsS: true, lufsI: true, lra: true };
    this.blocksSinceIntegratedUpdate = 0;
    this.blocksSinceLraCalculation = 0;
    this.elapsedBlocks = 0;
    this.integratedLufs = null;
    this.loudnessRange = null;
    this.truePeakHoldDbtp = -100;
    this.lastMessageAt = 0;
    this.port.onmessage = (event) => {
      if (!event.data) return;
      if (event.data.type === 'RESET') this.resetMeters();
      if (event.data.type === 'RESET_PEAK_HOLD') this.truePeakHoldDbtp = -100;
      if (event.data.type === 'SET_METERS') {
        const flags = event.data.flags || {};
        this.meterFlags = {
          lufs: flags.lufs === true,
          truePeak: flags.truePeak === true,
          lufsM: flags.lufsM === true,
          lufsS: flags.lufsS === true,
          lufsI: flags.lufsI === true,
          lra: flags.lra === true
        };
        if (!this.meterFlags.lufs) {
          this.resetLoudnessState();
        } else {
          // Drop histories for indicators that were turned off; other loudness meters retain theirs.
          if (!this.meterFlags.lra) {
            this.shortTermBinCounts.fill(0);
            this.shortTermBinEnergySums.fill(0);
            this.shortTermAbsoluteCount = 0;
            this.shortTermAbsoluteEnergySum = 0;
            this.loudnessRange = null;
            this.blocksSinceLraCalculation = 0;
          }
          if (!this.meterFlags.lufsI && !this.meterFlags.lra) {
            this.integratedBinCounts.fill(0);
            this.integratedBinEnergySums.fill(0);
            this.integratedAbsoluteCount = 0;
            this.integratedAbsoluteEnergySum = 0;
            this.integratedLufs = null;
            this.blocksSinceIntegratedUpdate = 0;
          }
        }
        if (!this.meterFlags.truePeak) {
          this.blockTruePeak = 0;
          this.truePeakHoldDbtp = -100;
          this.truePeakHistory = this.truePeakHistory.map(() => ({ samples: 0, pos: 0, buffer: new Float64Array(66), subsamplePrevious2: 0, subsamplePrevious: 0, subsampleCount: 0 }));
        }
      }
    };
  }

  resetLoudnessState() {
    this.blockSamples = 0;
    this.blockEnergy = 0;
    this.blockEnergies.length = 0;
    this.integratedBinCounts.fill(0);
    this.integratedBinEnergySums.fill(0);
    this.integratedAbsoluteCount = 0;
    this.integratedAbsoluteEnergySum = 0;
    this.shortTermBinCounts.fill(0);
    this.shortTermBinEnergySums.fill(0);
    this.shortTermAbsoluteCount = 0;
    this.shortTermAbsoluteEnergySum = 0;
    this.blocksSinceIntegratedUpdate = 0;
    this.blocksSinceLraCalculation = 0;
    this.elapsedBlocks = 0;
    this.integratedLufs = null;
    this.loudnessRange = null;
  }

  resetMeters() {
    this.blockSamples = 0;
    this.blockEnergy = 0;
    this.blockTruePeak = 0;
    this.blockEnergies.length = 0;
    this.integratedBinCounts.fill(0);
    this.integratedBinEnergySums.fill(0);
    this.integratedAbsoluteCount = 0;
    this.integratedAbsoluteEnergySum = 0;
    this.shortTermBinCounts.fill(0);
    this.shortTermBinEnergySums.fill(0);
    this.shortTermAbsoluteCount = 0;
    this.shortTermAbsoluteEnergySum = 0;
    this.blocksSinceIntegratedUpdate = 0;
    this.blocksSinceLraCalculation = 0;
    this.elapsedBlocks = 0;
    this.integratedLufs = null;
    this.loudnessRange = null;
    this.truePeakHoldDbtp = -100;
    this.truePeakHistory = this.truePeakHistory.map(() => ({ samples: 0, pos: 0, buffer: new Float64Array(66), subsamplePrevious2: 0, subsamplePrevious: 0, subsampleCount: 0 }));
  }

  ensureChannels(count) {
    const safeCount = Math.max(1, Math.min(2, count));
    if (safeCount === this.channelCount) return;
    const shelf = vcpBiquadCoefficients('highshelf', 1681.974, 0.707175, 3.99984, this.sampleRate);
    const highpass = vcpBiquadCoefficients('highpass', 38.1355, 0.500327, 0, this.sampleRate);
    this.channelFilters = Array.from({ length: safeCount }, () => ({
      shelf: new VCPBiquadState(shelf),
      highpass: new VCPBiquadState(highpass)
    }));
    this.truePeakHistory = Array.from({ length: safeCount }, () => ({ samples: 0, pos: 0, buffer: new Float64Array(66), subsamplePrevious2: 0, subsamplePrevious: 0, subsampleCount: 0 }));
    this.channelCount = safeCount;
    this.blockSamples = 0;
    this.blockEnergy = 0;
    this.blockTruePeak = 0;
    this.blockEnergies.length = 0;
    this.integratedBinCounts.fill(0);
    this.integratedBinEnergySums.fill(0);
    this.integratedAbsoluteCount = 0;
    this.integratedAbsoluteEnergySum = 0;
    this.shortTermBinCounts.fill(0);
    this.shortTermBinEnergySums.fill(0);
    this.shortTermAbsoluteCount = 0;
    this.shortTermAbsoluteEnergySum = 0;
    this.blocksSinceIntegratedUpdate = 0;
    this.blocksSinceLraCalculation = 0;
    this.elapsedBlocks = 0;
    this.integratedLufs = null;
    this.loudnessRange = null;
  }

  energyToLufs(energy) {
    if (!Number.isFinite(energy) || energy <= 1e-12) return Number.NEGATIVE_INFINITY;
    return -0.691 + 10 * Math.log10(energy);
  }

  toLufs(energies, count) {
    if (!energies.length) return null;
    const recent = energies.slice(-count);
    const meanEnergy = recent.reduce((sum, value) => sum + value, 0) / Math.max(1, recent.length);
    const value = this.energyToLufs(meanEnergy);
    return Number.isFinite(value) ? Math.max(-70, Math.min(6, value)) : -70;
  }

  recordIntegratedWindow(energy) {
    if (!Number.isFinite(energy) || energy <= 0) return;
    const lufs = this.energyToLufs(energy);
    if (!Number.isFinite(lufs) || lufs < VCP_INTEGRATED_MIN_LUFS) return;
    const bounded = Math.min(VCP_INTEGRATED_MAX_LUFS, lufs);
    const index = Math.max(0, Math.min(VCP_INTEGRATED_BIN_COUNT - 1,
      Math.round((bounded - VCP_INTEGRATED_MIN_LUFS) / VCP_INTEGRATED_BIN_WIDTH)));
    this.integratedBinCounts[index] += 1;
    this.integratedBinEnergySums[index] += energy;
    this.integratedAbsoluteCount += 1;
    this.integratedAbsoluteEnergySum += energy;
  }

  recordShortTermLraSample(lufs) {
    if (!Number.isFinite(lufs) || lufs < VCP_LRA_MIN_LUFS) return;
    const bounded = Math.min(VCP_LRA_MAX_LUFS, lufs);
    const index = Math.max(0, Math.min(VCP_LRA_BIN_COUNT - 1,
      Math.round((bounded - VCP_LRA_MIN_LUFS) / VCP_LRA_BIN_WIDTH)));
    const energy = Math.pow(10, (lufs + 0.691) / 10);
    this.shortTermBinCounts[index] += 1;
    this.shortTermBinEnergySums[index] += energy;
    this.shortTermAbsoluteCount += 1;
    this.shortTermAbsoluteEnergySum += energy;
  }

  calculateIntegratedLufs() {
    if (!this.integratedAbsoluteCount || !Number.isFinite(this.integratedAbsoluteEnergySum)) return null;
    const absoluteMean = this.integratedAbsoluteEnergySum / this.integratedAbsoluteCount;
    const relativeGateLufs = this.energyToLufs(absoluteMean) - 10;
    const firstBin = Math.max(0, Math.min(VCP_INTEGRATED_BIN_COUNT,
      Math.ceil((relativeGateLufs - VCP_INTEGRATED_MIN_LUFS) / VCP_INTEGRATED_BIN_WIDTH)));
    let count = 0;
    let energySum = 0;
    for (let index = firstBin; index < VCP_INTEGRATED_BIN_COUNT; index += 1) {
      count += this.integratedBinCounts[index];
      energySum += this.integratedBinEnergySums[index];
    }
    if (!count || !Number.isFinite(energySum)) return null;
    const result = this.energyToLufs(energySum / count);
    return Number.isFinite(result) ? result : null;
  }

  calculateLra() {
    if (this.shortTermAbsoluteCount < 10 || !Number.isFinite(this.shortTermAbsoluteEnergySum)) return null;
    const meanEnergy = this.shortTermAbsoluteEnergySum / this.shortTermAbsoluteCount;
    const relativeGate = Math.max(VCP_LRA_MIN_LUFS, this.energyToLufs(meanEnergy) - 20);
    const firstBin = Math.max(0, Math.min(VCP_LRA_BIN_COUNT,
      Math.ceil((relativeGate - VCP_LRA_MIN_LUFS) / VCP_LRA_BIN_WIDTH)));
    let gatedCount = 0;
    for (let index = firstBin; index < VCP_LRA_BIN_COUNT; index += 1) gatedCount += this.shortTermBinCounts[index];
    if (gatedCount < 10) return null;
    const percentileAt = (fraction) => {
      const rank = Math.max(0, Math.ceil(fraction * gatedCount) - 1);
      let cumulative = 0;
      for (let index = firstBin; index < VCP_LRA_BIN_COUNT; index += 1) {
        cumulative += this.shortTermBinCounts[index];
        if (cumulative > rank) return VCP_LRA_MIN_LUFS + index * VCP_LRA_BIN_WIDTH;
      }
      return null;
    };
    const p10 = percentileAt(0.10);
    const p95 = percentileAt(0.95);
    if (!Number.isFinite(p10) || !Number.isFinite(p95)) return null;
    return Math.max(0, Math.min(50, p95 - p10));
  }


  addTruePeakSubsample(history, magnitude, maximum) {
    if (history.subsampleCount >= 2) {
      const left = history.subsamplePrevious2;
      const center = history.subsamplePrevious;
      const right = magnitude;
      if (center >= left && center >= right) {
        const denominator = left - 2 * center + right;
        if (denominator < -1e-12) {
          const offset = 0.5 * (left - right) / denominator;
          if (Math.abs(offset) <= 1) {
            const estimate = center - ((right - left) * (right - left)) / (8 * denominator);
            if (Number.isFinite(estimate)) maximum = Math.max(maximum, estimate);
          }
        }
      }
    }
    history.subsamplePrevious2 = history.subsamplePrevious;
    history.subsamplePrevious = magnitude;
    history.subsampleCount = Math.min(2, history.subsampleCount + 1);
    return maximum;
  }

  interpolateTruePeak(history, current) {
    const buffer = history.buffer;
    const position = history.pos;
    buffer[position] = current;
    buffer[position + 33] = current;
    history.pos = (position + 1) % 33;
    history.samples += 1;

    let maximum = Math.abs(current);
    if (history.samples < 33) return maximum;
    const phases = VCP_LOUDNESS_TRUE_PEAK_PHASES;
    const phaseIndexes = [0, 1, 2, 3];
    const base = history.pos + 32;
    for (const phaseIndex of phaseIndexes) {
      const coefficients = phases[phaseIndex];
      let value = 0;
      for (let tap = 0; tap < 33; tap += 1) value += coefficients[tap] * buffer[base - tap];
      const magnitude = Math.abs(value);
      maximum = Math.max(maximum, magnitude);
      maximum = this.addTruePeakSubsample(history, magnitude, maximum);
    }
    return maximum;
  }

  dbtp(amplitude) {
    if (!Number.isFinite(amplitude) || amplitude <= 1e-9) return -100;
    return Math.max(-100, Math.min(12, 20 * Math.log10(amplitude)));
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (output) for (const channel of output) channel.fill(0);
    const input = inputs[0];
    if (!input || !input.length || !input[0] || !input[0].length) return true;
    // A disconnected meter or an all-disabled configuration must do no sample-loop work.
    if (!this.meterFlags.lufs && !this.meterFlags.truePeak) return true;

    const channelCount = Math.min(2, input.length);
    this.ensureChannels(channelCount);
    const frames = input[0].length;
    const needsLoudness = this.meterFlags.lufs;
    const needsTruePeak = this.meterFlags.truePeak;

    // Render callbacks normally contain 128 frames. Segment the callback at the exact
    // 100 ms sample boundary; this preserves exact 400 ms and 3 s windows at common rates.
    for (let frame = 0; frame < frames; frame += 1) {
      let frameEnergy = 0;
      for (let channelIndex = 0; channelIndex < channelCount; channelIndex += 1) {
        const samples = input[channelIndex];
        const source = samples && Number.isFinite(samples[frame]) ? samples[frame] : 0;
        if (needsLoudness) {
          const filters = this.channelFilters[channelIndex];
          const weighted = filters.highpass.process(filters.shelf.process(source));
          frameEnergy += weighted * weighted;
        }
        if (needsTruePeak) {
          const peakHistory = this.truePeakHistory[channelIndex];
          this.blockTruePeak = Math.max(this.blockTruePeak, this.interpolateTruePeak(peakHistory, source));
        }
      }

      if (needsLoudness) this.blockEnergy += frameEnergy;
      this.blockSamples += 1;
      if (this.blockSamples < this.blockSize) continue;

      let momentaryLufs = null;
      let shortTermLufs = null;
      if (needsLoudness) {
        const needsMomentary = this.meterFlags.lufsM;
        const needsShortTerm = this.meterFlags.lufsS || this.meterFlags.lra;
        const needsIntegrated = this.meterFlags.lufsI || this.meterFlags.lra;
        const energy = this.blockEnergy / Math.max(1, this.blockSamples);
        const safeEnergy = Number.isFinite(energy) ? Math.max(0, energy) : 0;
        this.blockEnergies.push(safeEnergy);
        const maxHistory = needsShortTerm ? 30 : 4;
        if (this.blockEnergies.length > maxHistory) this.blockEnergies.shift();
        if (needsMomentary && this.blockEnergies.length >= 4) momentaryLufs = this.toLufs(this.blockEnergies, 4);
        if (needsShortTerm && this.blockEnergies.length >= 30) shortTermLufs = this.toLufs(this.blockEnergies, 30);

        if (needsIntegrated && this.blockEnergies.length >= 4) {
          const window = this.blockEnergies.slice(-4);
          this.recordIntegratedWindow(window.reduce((sum, value) => sum + value, 0) / 4);
          this.blocksSinceIntegratedUpdate += 1;
          if (this.blocksSinceIntegratedUpdate >= 10) {
            this.integratedLufs = this.calculateIntegratedLufs();
            this.blocksSinceIntegratedUpdate = 0;
          }
        }
        if (needsShortTerm && this.meterFlags.lra && Number.isFinite(shortTermLufs)) {
          // EBU Tech 3342: exact 3 s short-term values, sampled at an exact 100 ms hop.
          this.recordShortTermLraSample(shortTermLufs);
          this.blocksSinceLraCalculation += 1;
          // Refresh the displayed distribution once per second; retain all 10 Hz samples.
          if (this.blocksSinceLraCalculation >= 10) {
            this.loudnessRange = this.calculateLra();
            this.blocksSinceLraCalculation = 0;
          }
        }
        this.elapsedBlocks += 1;
      }

      const blockTruePeakDbtp = needsTruePeak ? this.dbtp(this.blockTruePeak) : null;
      if (needsTruePeak) this.truePeakHoldDbtp = Math.max(this.truePeakHoldDbtp, blockTruePeakDbtp);
      this.blockSamples = 0;
      this.blockEnergy = 0;
      this.blockTruePeak = 0;
      this.port.postMessage({
        type: 'VCP_LOUDNESS',
        integratedLufs: this.meterFlags.lufsI ? this.integratedLufs : null,
        loudnessRange: this.meterFlags.lra ? this.loudnessRange : null,
        momentaryLufs: this.meterFlags.lufsM ? momentaryLufs : null,
        shortTermLufs: this.meterFlags.lufsS ? shortTermLufs : null,
        truePeakDbtp: needsTruePeak ? blockTruePeakDbtp : null,
        truePeakHoldDbtp: needsTruePeak ? this.truePeakHoldDbtp : null,
        measurementDurationSeconds: needsLoudness ? this.elapsedBlocks * this.blockSize / this.sampleRate : 0
      });
    }
    return true;
  }
}

registerProcessor('vcp-k-weighted-loudness', VCPKWeightedLoudnessProcessor);
