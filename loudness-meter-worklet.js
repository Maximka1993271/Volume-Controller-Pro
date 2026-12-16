/*
 * Volume Controller Pro - live loudness and inter-sample peak meter.
 *
 * Momentary: 400 ms K-weighted estimate.
 * Short-term: 3 s K-weighted estimate.
 * Integrated: rolling 10-minute BS.1770-style absolute/relative gated estimate (400 ms windows, 100 ms hop; displayed value refreshes once per second).
 * LRA: EBU Tech 3342 short-term loudness range; 3 s windows sampled every 100 ms with a 10-minute history.
 * True Peak: polyphase FIR oversampling based on the coefficient set in ITU-R BS.1770-5 Annex 2.
 *
 * The worklet is intentionally analysis-only: it emits silence on its output.
 */
const VCP_INTEGRATED_HISTORY_SAMPLES = 10 * 60 * 10; // Integrated: overlapping 400 ms windows every 100 ms for 10 minutes.
const VCP_LRA_HISTORY_SAMPLES = 10 * 60 * 10; // LRA: 3 s short-term windows sampled at 10 Hz for 10 minutes.

function vcpBiquadCoefficients(type, frequency, q, gainDb, rate) {
  const w0 = 2 * Math.PI * frequency / rate;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  const alpha = s / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'highshelf') {
    const A = Math.pow(10, gainDb / 40);
    const rootA = Math.sqrt(A);
    b0 = A * ((A + 1) + (A - 1) * c + 2 * rootA * alpha);
    b1 = -2 * A * ((A - 1) + (A + 1) * c);
    b2 = A * ((A + 1) + (A - 1) * c - 2 * rootA * alpha);
    a0 = (A + 1) - (A - 1) * c + 2 * rootA * alpha;
    a1 = 2 * ((A - 1) - (A + 1) * c);
    a2 = (A + 1) - (A - 1) * c - 2 * rootA * alpha;
  } else {
    b0 = (1 + c) / 2;
    b1 = -(1 + c);
    b2 = (1 + c) / 2;
    a0 = 1 + alpha;
    a1 = -2 * c;
    a2 = 1 - alpha;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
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
    this.integratedWindows = [];
    this.integratedWindowWriteIndex = 0;
    this.shortTermHistory = [];
    this.shortTermHistoryWriteIndex = 0;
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
            this.shortTermHistory.length = 0;
            this.shortTermHistoryWriteIndex = 0;
            this.loudnessRange = null;
            this.blocksSinceLraCalculation = 0;
          }
          if (!this.meterFlags.lufsI && !this.meterFlags.lra) {
            this.integratedWindows.length = 0;
            this.integratedWindowWriteIndex = 0;
            this.integratedLufs = null;
            this.blocksSinceIntegratedUpdate = 0;
          }
        }
        if (!this.meterFlags.truePeak) {
          this.blockTruePeak = 0;
          this.truePeakHoldDbtp = -100;
          this.truePeakHistory = this.truePeakHistory.map(() => ({ samples: 0, pos: 0, buffer: new Float64Array(24) }));
        }
      }
    };
  }

  resetLoudnessState() {
    this.blockSamples = 0;
    this.blockEnergy = 0;
    this.blockEnergies.length = 0;
    this.integratedWindows.length = 0;
    this.integratedWindowWriteIndex = 0;
    this.shortTermHistory.length = 0;
    this.shortTermHistoryWriteIndex = 0;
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
    this.integratedWindows.length = 0;
    this.integratedWindowWriteIndex = 0;
    this.shortTermHistory.length = 0;
    this.shortTermHistoryWriteIndex = 0;
    this.blocksSinceIntegratedUpdate = 0;
    this.blocksSinceLraCalculation = 0;
    this.elapsedBlocks = 0;
    this.integratedLufs = null;
    this.loudnessRange = null;
    this.truePeakHoldDbtp = -100;
    this.truePeakHistory = this.truePeakHistory.map(() => ({ samples: 0, pos: 0, buffer: new Float64Array(24) }));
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
    this.truePeakHistory = Array.from({ length: safeCount }, () => ({ samples: 0, pos: 0, buffer: new Float64Array(24) }));
    this.channelCount = safeCount;
    this.blockSamples = 0;
    this.blockEnergy = 0;
    this.blockTruePeak = 0;
    this.blockEnergies.length = 0;
    this.integratedWindows.length = 0;
    this.integratedWindowWriteIndex = 0;
    this.shortTermHistory.length = 0;
    this.shortTermHistoryWriteIndex = 0;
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
    if (!Number.isFinite(energy) || energy < 0) return;
    if (this.integratedWindows.length < VCP_INTEGRATED_HISTORY_SAMPLES) {
      this.integratedWindows.push(energy);
      if (this.integratedWindows.length === VCP_INTEGRATED_HISTORY_SAMPLES) this.integratedWindowWriteIndex = 0;
      return;
    }
    this.integratedWindows[this.integratedWindowWriteIndex] = energy;
    this.integratedWindowWriteIndex = (this.integratedWindowWriteIndex + 1) % VCP_INTEGRATED_HISTORY_SAMPLES;
  }

  recordShortTermLraSample(lufs) {
    if (!Number.isFinite(lufs)) return;
    if (this.shortTermHistory.length < VCP_LRA_HISTORY_SAMPLES) {
      this.shortTermHistory.push(lufs);
      if (this.shortTermHistory.length === VCP_LRA_HISTORY_SAMPLES) this.shortTermHistoryWriteIndex = 0;
      return;
    }
    this.shortTermHistory[this.shortTermHistoryWriteIndex] = lufs;
    this.shortTermHistoryWriteIndex = (this.shortTermHistoryWriteIndex + 1) % VCP_LRA_HISTORY_SAMPLES;
  }

  calculateIntegratedLufs() {
    const absoluteGated = this.integratedWindows.filter((energy) => energy > 1e-12 && this.energyToLufs(energy) >= -70);
    if (!absoluteGated.length) return null;
    const ungatedMean = absoluteGated.reduce((sum, energy) => sum + energy, 0) / absoluteGated.length;
    const relativeGateLufs = this.energyToLufs(ungatedMean) - 10;
    const gated = absoluteGated.filter((energy) => this.energyToLufs(energy) >= Math.max(-70, relativeGateLufs));
    if (!gated.length) return null;
    const mean = gated.reduce((sum, energy) => sum + energy, 0) / gated.length;
    return this.energyToLufs(mean);
  }

  percentile(values, percentile) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    // EBU Tech 3342 reference percentile uses the nearest ranked element.
    const index = Math.max(0, Math.min(sorted.length - 1, Math.round((sorted.length - 1) * percentile)));
    return sorted[index];
  }

  calculateLra() {
    if (this.shortTermHistory.length < 10) return null;
    const absoluteGated = this.shortTermHistory.filter((value) => Number.isFinite(value) && value >= -70);
    if (absoluteGated.length < 10) return null;
    const meanEnergy = absoluteGated.reduce((sum, value) => sum + Math.pow(10, (value + 0.691) / 10), 0) / absoluteGated.length;
    const relativeGate = Math.max(-70, this.energyToLufs(meanEnergy) - 20);
    const gated = absoluteGated.filter((value) => value >= relativeGate);
    if (gated.length < 10) return null;
    const p10 = this.percentile(gated, 0.10);
    const p95 = this.percentile(gated, 0.95);
    if (!Number.isFinite(p10) || !Number.isFinite(p95)) return null;
    return Math.max(0, Math.min(50, p95 - p10));
  }

  // Coefficients from the four-phase polyphase FIR table in ITU-R BS.1770-5 Annex 2.
  // The table specifies 4x oversampling at 48 kHz and uses alternate phases for 2x at 96 kHz.
  static get TRUE_PEAK_PHASES() {
    return [
      [0.001708984375, 0.010986328125, -0.0196533203125, 0.033203125, -0.0594482421875, 0.1373291015625, 0.97216796875, -0.102294921875, 0.047607421875, -0.026611328125, 0.014892578125, -0.00830078125],
      [-0.0291748046875, 0.029296875, -0.0517578125, 0.089111328125, -0.16650390625, 0.465087890625, 0.77978515625, -0.2003173828125, 0.1015625, -0.0582275390625, 0.0330810546875, -0.0189208984375],
      [-0.0189208984375, 0.0330810546875, -0.0582275390625, 0.1015625, -0.2003173828125, 0.77978515625, 0.465087890625, -0.16650390625, 0.089111328125, -0.0517578125, 0.029296875, -0.0291748046875],
      [-0.00830078125, 0.014892578125, -0.026611328125, 0.047607421875, -0.102294921875, 0.97216796875, 0.1373291015625, -0.0594482421875, 0.033203125, -0.0196533203125, 0.010986328125, 0.001708984375]
    ];
  }

  interpolateTruePeak(history, current) {
    // Double-length ring buffer keeps the newest 12 samples contiguous without copyWithin.
    // It is numerically equivalent to the former shift-array implementation.
    const buffer = history.buffer;
    const position = history.pos;
    buffer[position] = current;
    buffer[position + 12] = current;
    history.pos = (position + 1) % 12;
    history.samples += 1;

    let maximum = Math.abs(current);
    if (history.samples < 12) return maximum;
    const phases = VCPKWeightedLoudnessProcessor.TRUE_PEAK_PHASES;
    const twoPhase = this.sampleRate >= 96000;
    const base = history.pos + 11; // newest sample; tap 0 multiplies this value.
    let phase0 = 0;
    let phase2 = 0;
    let phase1 = 0;
    let phase3 = 0;
    for (let tap = 0; tap < 12; tap += 1) {
      const sample = buffer[base - tap];
      phase0 += phases[0][tap] * sample;
      phase2 += phases[2][tap] * sample;
      if (!twoPhase) {
        phase1 += phases[1][tap] * sample;
        phase3 += phases[3][tap] * sample;
      }
    }
    maximum = Math.max(maximum, Math.abs(phase0), Math.abs(phase2));
    if (!twoPhase) maximum = Math.max(maximum, Math.abs(phase1), Math.abs(phase3));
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
        measurementDurationSeconds: needsLoudness ? Math.min(600, this.elapsedBlocks * this.blockSize / this.sampleRate) : 0
      });
    }
    return true;
  }
}

registerProcessor('vcp-k-weighted-loudness', VCPKWeightedLoudnessProcessor);
