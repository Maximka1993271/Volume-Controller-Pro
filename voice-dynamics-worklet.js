/*
 * Voice Boost dynamics: adaptive speech-level compression and restrained de-essing.
 * The slow level tracker prevents sustained music from being treated as a constant
 * over-threshold speech signal. A recognized music scene bypasses this optional stage.
 */
class VCPVoiceDynamicsProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.enabled = true;
    this.deEsserEnabled = true;
    this.compressionEnabled = true;
    this.detectorEnabled = true;
    this.mode = 'auto';
    this.scene = '';
    this.deEsserAmount = 50;
    this.compressionAmount = 40;
    this.detectorSensitivity = 100;
    this.speechEnvelope = 0;
    this.sibilanceEnvelope = 0;
    this.noiseFloorDb = -60;
    this.slowSpeechDb = -40;
    this.slowSpeechInitialized = false;
    this.speechTrackerWarmupRemaining = 0;
    this.deEsserGain = 1;
    this.compressorGain = 1;
    this.speechState = false;
    this.channelCapacity = 2;
    this.sibilanceScratch = new Float32Array(this.channelCapacity);
    // Lightweight VAD front-end: an 8 kHz mono analysis stream, 64 ms pitch
    // history, 16 ms spectral windows, and a short speech hold for unvoiced
    // consonants. It never changes the programme audio by itself; it only gates
    // the existing speech compressor/de-esser.
    this.vadDecimation = Math.max(1, Math.round(sampleRate / 8000));
    this.vadSampleRate = sampleRate / this.vadDecimation;
    this.vadDecimationCount = 0;
    this.vadDecimationSum = 0;
    this.vadRing = new Float32Array(512);
    this.vadRingWriteIndex = 0;
    this.vadRingSamples = 0;
    this.vadFrame = new Float32Array(128);
    this.vadFrameWriteIndex = 0;
    this.vadFrameSpeechEnergy = 0;
    this.vadFrameTotalEnergy = 0;
    this.vadLow300 = 0;
    this.vadHigh3400 = 0;
    this.vadLow300Alpha = 1 - Math.exp(-2 * Math.PI * 300 / this.vadSampleRate);
    this.vadHigh3400Alpha = 1 - Math.exp(-2 * Math.PI * 3400 / this.vadSampleRate);
    this.vadFrameCount = 0;
    this.vadSpectrumPrevious = new Float32Array(8);
    this.vadSpectrumPower = new Float32Array(8);
    // These eight targets cover the speech band. The integer Goertzel bins are
    // recalculated from the actual post-decimation sample rate (which can be
    // 7.35 kHz at a 44.1 kHz AudioContext, rather than exactly 8 kHz).
    this.vadSpectrumTargetHz = [375, 500, 750, 1000, 1375, 1875, 2500, 3187.5];
    this.vadSpectrumBins = this.createVadSpectrumBins();
    this.vadSpectrumBinFrequenciesHz = this.vadSpectrumBins.map((bin) =>
      bin * this.vadSampleRate / this.vadFrame.length
    );
    this.vadPeriodicity = 0;
    this.vadPitchHz = 0;
    this.vadSpectralFlux = 0;
    this.vadSpeechBandRatio = 0;
    this.vadConfidence = 0;
    this.vadReady = false;
    this.vadSpeechHoldFrames = 0;
    this.vadSpeech = false;
    this.vadFramesSincePitch = 0;
    this.port.onmessage = (event) => {
      const data = event.data || {};
      if (data.type !== 'SETTINGS') return;
      this.enabled = data.enabled === true;
      this.deEsserEnabled = data.deEsserEnabled !== false;
      this.compressionEnabled = data.compressionEnabled !== false;
      this.detectorEnabled = data.detectorEnabled !== false;
      this.mode = data.mode === 'manual' ? 'manual' : 'auto';
      const nextScene = ['music', 'movies', 'games', 'podcasts'].includes(data.scene) ? data.scene : '';
      const enteringMusic = nextScene === 'music' && this.scene !== 'music';
      this.scene = nextScene;
      this.deEsserAmount = this.clamp(data.deEsserAmount, 0, 100, 50);
      this.compressionAmount = this.clamp(data.compressionAmount, 0, 100, 40);
      this.detectorSensitivity = this.clamp(data.detectorSensitivity, 0, 100, 100);
      if (enteringMusic) {
        // Music bypasses the speech stage. Clear its analysis history at the
        // transition so a later return to speech cannot reuse a stale VAD hold,
        // spectrum history, pitch estimate, or speech-ring window.
        this.resetVadState();
        this.resetSpeechTrackingState();
      }
    };
    this.updateCoefficients();
  }

  clamp(value, min, max, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
  }

  createVadSpectrumBins() {
    const frameLength = this.vadFrame.length;
    const maximumBin = Math.max(1, Math.floor(frameLength / 2) - 1);
    return this.vadSpectrumTargetHz.map((frequency) => Math.max(1, Math.min(
      maximumBin,
      Math.round(frequency * frameLength / this.vadSampleRate)
    )));
  }

  resetVadState() {
    this.vadDecimationCount = 0;
    this.vadDecimationSum = 0;
    this.vadRing.fill(0);
    this.vadRingWriteIndex = 0;
    this.vadRingSamples = 0;
    this.vadFrame.fill(0);
    this.vadFrameWriteIndex = 0;
    this.vadFrameSpeechEnergy = 0;
    this.vadFrameTotalEnergy = 0;
    this.vadLow300 = 0;
    this.vadHigh3400 = 0;
    this.vadFrameCount = 0;
    this.vadSpectrumPrevious.fill(0);
    this.vadSpectrumPower.fill(0);
    this.vadPeriodicity = 0;
    this.vadPitchHz = 0;
    this.vadSpectralFlux = 0;
    this.vadSpeechBandRatio = 0;
    this.vadConfidence = 0;
    this.vadReady = false;
    this.vadSpeechHoldFrames = 0;
    this.vadSpeech = false;
    this.vadFramesSincePitch = 0;
  }

  resetSpeechTrackingState() {
    // Clear the legacy detector and filter memories too. During the first VAD
    // window after returning from music, the compatibility gate is allowed to
    // use the legacy speech envelope; that envelope must not belong to the prior track.
    this.speechEnvelope = 0;
    this.sibilanceEnvelope = 0;
    this.noiseFloorDb = -60;
    this.slowSpeechDb = -40;
    this.slowSpeechInitialized = false;
    this.speechTrackerWarmupRemaining = 0;
    this.speechState1.fill(0);
    this.speechState2.fill(0);
    this.sibilanceState1.fill(0);
    this.sibilanceState2.fill(0);
    this.deEsserGain = 1;
    this.compressorGain = 1;
    this.speechState = false;
  }

  updateCoefficients() {
    const rate = sampleRate;
    this.speechAlpha = 1 - Math.exp(-1 / (rate * 0.018));
    this.noiseFloorAlpha = 1 - Math.exp(-1 / (rate * 0.42));
    this.slowSpeechAlpha = 1 - Math.exp(-1 / (rate * 1.5));
    this.slowSpeechWarmupAlpha = 1 - Math.exp(-1 / (rate * 0.08));
    this.sibilanceAttack = 1 - Math.exp(-1 / (rate * 0.004));
    this.sibilanceRelease = 1 - Math.exp(-1 / (rate * 0.080));
    this.gainAttack = 1 - Math.exp(-1 / (rate * 0.012));
    this.gainRelease = 1 - Math.exp(-1 / (rate * 0.120));
    this.speechState1 = new Float32Array(this.channelCapacity);
    this.speechState2 = new Float32Array(this.channelCapacity);
    this.sibilanceState1 = new Float32Array(this.channelCapacity);
    this.sibilanceState2 = new Float32Array(this.channelCapacity);
  }

  updateVadPitch() {
    if (this.vadRingSamples < this.vadRing.length) return;
    const ring = this.vadRing;
    const start = this.vadRingWriteIndex;
    const size = ring.length;
    let mean = 0;
    for (let i = 0; i < size; i += 1) mean += ring[(start + i) % size];
    mean /= size;
    const minimumLag = Math.max(1, Math.floor(this.vadSampleRate / 300));
    const maximumLag = Math.min(size - 8, Math.ceil(this.vadSampleRate / 80));
    let bestCorrelation = 0;
    let bestLag = 0;
    for (let lag = minimumLag; lag <= maximumLag; lag += 1) {
      let cross = 0;
      let energyA = 0;
      let energyB = 0;
      const length = size - lag;
      for (let i = 0; i < length; i += 1) {
        const a = ring[(start + i) % size] - mean;
        const b = ring[(start + i + lag) % size] - mean;
        cross += a * b;
        energyA += a * a;
        energyB += b * b;
      }
      const denominator = Math.sqrt(energyA * energyB);
      const correlation = denominator > 1e-10 ? cross / denominator : 0;
      if (correlation > bestCorrelation) {
        bestCorrelation = correlation;
        bestLag = lag;
      }
    }
    this.vadPeriodicity = Math.max(0, Math.min(1, bestCorrelation));
    // F0 is retained as an internal diagnostic estimate only. It does not
    // contribute to vadConfidence or open/close the speech gate.
    this.vadPitchHz = bestLag > 0 ? this.vadSampleRate / bestLag : 0;
  }

  calculateVadSpectrum() {
    // This is a deliberately narrow spectral-flux estimate: positive changes
    // across eight Goertzel bins in the 300-3400 Hz speech band, not full-spectrum
    // flux. Bin indices are derived from vadSampleRate so their physical
    // frequencies remain as close as possible to the target frequencies at 44.1,
    // 48, 88.2, 96 and 192 kHz AudioContext rates.
    const bins = this.vadSpectrumBins;
    const frame = this.vadFrame;
    let totalBandPower = 1e-12;
    const powers = this.vadSpectrumPower;
    for (let band = 0; band < bins.length; band += 1) {
      const omega = 2 * Math.PI * bins[band] / frame.length;
      const coefficient = 2 * Math.cos(omega);
      let s1 = 0;
      let s2 = 0;
      for (let i = 0; i < frame.length; i += 1) {
        const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (frame.length - 1));
        const value = frame[i] * window + coefficient * s1 - s2;
        s2 = s1;
        s1 = value;
      }
      const power = Math.max(0, s1 * s1 + s2 * s2 - coefficient * s1 * s2);
      powers[band] = power;
      totalBandPower += power;
    }
    let flux = 0;
    for (let band = 0; band < powers.length; band += 1) {
      const normalized = powers[band] / totalBandPower;
      flux += Math.max(0, normalized - this.vadSpectrumPrevious[band]);
      this.vadSpectrumPrevious[band] = normalized;
    }
    this.vadSpectralFlux = this.vadSpectralFlux * 0.65 + Math.min(1, flux) * 0.35;
  }

  updateVadSample(sample) {
    this.vadDecimationSum += sample;
    this.vadDecimationCount += 1;
    if (this.vadDecimationCount < this.vadDecimation) return;
    const downsampled = this.vadDecimationSum / this.vadDecimationCount;
    this.vadDecimationCount = 0;
    this.vadDecimationSum = 0;

    this.vadRing[this.vadRingWriteIndex] = downsampled;
    this.vadRingWriteIndex = (this.vadRingWriteIndex + 1) % this.vadRing.length;
    this.vadRingSamples = Math.min(this.vadRing.length, this.vadRingSamples + 1);

    this.vadLow300 += this.vadLow300Alpha * (downsampled - this.vadLow300);
    const highPassed = downsampled - this.vadLow300;
    this.vadHigh3400 += this.vadHigh3400Alpha * (highPassed - this.vadHigh3400);
    this.vadFrameSpeechEnergy += this.vadHigh3400 * this.vadHigh3400;
    this.vadFrameTotalEnergy += downsampled * downsampled;
    this.vadFrame[this.vadFrameWriteIndex] = downsampled;
    this.vadFrameWriteIndex += 1;
    if (this.vadFrameWriteIndex < this.vadFrame.length) return;

    this.vadFrameWriteIndex = 0;
    this.vadSpeechBandRatio = this.vadFrameTotalEnergy > 1e-12
      ? Math.max(0, Math.min(1, this.vadFrameSpeechEnergy / this.vadFrameTotalEnergy)) : 0;
    this.vadFrameSpeechEnergy = 0;
    this.vadFrameTotalEnergy = 0;
    this.calculateVadSpectrum();
    this.vadFramesSincePitch += 1;
    if (this.vadFramesSincePitch >= 4) {
      this.updateVadPitch();
      this.vadFramesSincePitch = 0;
    }
    this.vadReady = this.vadRingSamples >= this.vadRing.length;

    const bandScore = this.clamp((this.vadSpeechBandRatio - 0.08) / 0.32, 0, 1, 0);
    const harmonicScore = this.clamp((this.vadPeriodicity - 0.22) / 0.58, 0, 1, 0);
    const fluxScore = this.clamp((this.vadSpectralFlux - 0.005) / 0.05, 0, 1, 0);
    // Confidence uses speech-band ratio, periodicity and 8-bin speech-band flux.
    // vadPitchHz is diagnostic only and intentionally does not gate speech.
    // Harmonicity identifies voiced syllables while spectral flux weighs changing
    // syllables/consonants more heavily than stationary tones; the band ratio rejects
    // sub-bass rumble and very high-frequency-only programme material.
    this.vadConfidence = bandScore * (0.40 * harmonicScore + 0.60 * fluxScore);
    const speechCandidate = this.vadReady && this.vadSpeechBandRatio >= 0.16 && this.vadConfidence >= 0.42;
    if (speechCandidate) this.vadSpeechHoldFrames = 12; // ~192 ms at 8 kHz / 128-sample frames.
    else this.vadSpeechHoldFrames = Math.max(0, this.vadSpeechHoldFrames - 1);
    this.vadSpeech = this.vadSpeechHoldFrames > 0;
  }

  ensureChannelCapacity(channelCount) {
    const required = Math.max(2, Math.min(32, Number(channelCount) || 1));
    if (required <= this.channelCapacity) return;
    const grow = (previous) => {
      const next = new Float32Array(required);
      next.set(previous);
      return next;
    };
    this.speechState1 = grow(this.speechState1);
    this.speechState2 = grow(this.speechState2);
    this.sibilanceState1 = grow(this.sibilanceState1);
    this.sibilanceState2 = grow(this.sibilanceState2);
    this.sibilanceScratch = grow(this.sibilanceScratch);
    this.channelCapacity = required;
  }

  bandPass(input, channel, center, q, state1, state2, normalizeAtCenter = false) {
    const omega = 2 * Math.PI * center / sampleRate;
    const sinOmega = Math.sin(omega);
    const r = Math.exp(-Math.PI * center / (q * sampleRate));
    // The resonator has a frequency-dependent peak gain. Normalize only the
    // de-esser detector so its amount does not vary unpredictably with sample rate.
    const normalization = normalizeAtCenter
      ? Math.sqrt(Math.max(1e-12, 1 + r * r - 2 * r * Math.cos(2 * omega))) / Math.max(1e-8, Math.abs(sinOmega))
      : 1;
    const output = (1 - r) * sinOmega * normalization * input +
      2 * r * Math.cos(omega) * state1[channel] - r * r * state2[channel];
    state2[channel] = state1[channel];
    state1[channel] = Number.isFinite(output) ? output : 0;
    return state1[channel];
  }

  process(inputs, outputs) {
    const input = inputs[0] || [];
    const output = outputs[0] || [];
    if (!input.length || !output.length) return true;

    const inputChannels = Math.min(32, input.length);
    const outputChannels = Math.min(32, output.length);
    this.ensureChannelCapacity(Math.max(inputChannels, outputChannels));

    // YouTube Music/Spotify/etc. scenes classified as music do not run speech
    // compression or de-essing. Static Voice Boost EQ remains in the main graph.
    const musicScene = this.scene === 'music';
    const useDeEsser = this.enabled && !musicScene && this.deEsserEnabled && this.deEsserAmount > 0;
    const useCompressor = this.enabled && !musicScene && this.compressionEnabled && this.compressionAmount > 0;

    if (!useDeEsser && !useCompressor) {
      for (let channel = 0; channel < outputChannels; channel += 1) {
        const sourceChannel = inputChannels === 1 ? 0 : channel;
        if (sourceChannel < inputChannels) output[channel].set(input[sourceChannel]);
        else output[channel].fill(0);
      }
      this.deEsserGain = 1;
      this.compressorGain = 1;
      this.speechState = false;
      return true;
    }

    const needsSpeechBand = this.detectorEnabled || useDeEsser;
    const frames = input[0].length;
    for (let i = 0; i < frames; i += 1) {
      let speechPower = 0;
      let sibPower = 0;
      let inputPower = 0;
      let monoSample = 0;

      // Analyze each physical input channel exactly once. Mono is duplicated only
      // when writing to a wider output; multi-channel inputs keep independent state.
      for (let channel = 0; channel < inputChannels; channel += 1) {
        const sample = Number.isFinite(input[channel][i]) ? input[channel][i] : 0;
        const speech = needsSpeechBand
          ? this.bandPass(sample, channel, 1900, 0.62, this.speechState1, this.speechState2)
          : 0;
        const sib = useDeEsser
          ? this.bandPass(sample, channel, 7200, 1.9, this.sibilanceState1, this.sibilanceState2, true)
          : 0;
        this.sibilanceScratch[channel] = sib;
        speechPower += speech * speech;
        sibPower += sib * sib;
        inputPower += sample * sample;
        monoSample += sample;
      }

      this.updateVadSample(monoSample / inputChannels);
      speechPower /= inputChannels;
      sibPower /= inputChannels;
      inputPower /= inputChannels;
      const speechLevel = needsSpeechBand ? Math.sqrt(speechPower + 1e-12) : 0;
      const sibLevel = useDeEsser ? Math.sqrt(sibPower + 1e-12) : 0;
      const inputLevel = Math.sqrt(inputPower + 1e-12);
      const inputDb = 20 * Math.log10(Math.max(inputLevel, 1e-6));
      if (needsSpeechBand) this.speechEnvelope += this.speechAlpha * (speechLevel - this.speechEnvelope);
      if (useDeEsser) {
        const sibCoefficient = sibLevel > this.sibilanceEnvelope ? this.sibilanceAttack : this.sibilanceRelease;
        this.sibilanceEnvelope += sibCoefficient * (sibLevel - this.sibilanceEnvelope);
      }

      const speechDb = needsSpeechBand
        ? 20 * Math.log10(Math.max(this.speechEnvelope, 1e-6))
        : inputDb;

      // Learn the initial programme level quickly before compression is allowed to
      // act. Thereafter the 1.5 s tracker follows average speech-band level, so a
      // constant music bed is not held 8 dB below its original level.
      if (speechDb > -72) {
        if (!this.slowSpeechInitialized) {
          this.slowSpeechDb = speechDb;
          this.slowSpeechInitialized = true;
          this.speechTrackerWarmupRemaining = Math.round(sampleRate * 0.30);
        } else if (this.speechTrackerWarmupRemaining > 0) {
          this.slowSpeechDb += this.slowSpeechWarmupAlpha * (speechDb - this.slowSpeechDb);
          this.speechTrackerWarmupRemaining -= 1;
        } else if (speechDb > this.slowSpeechDb + 12) {
          // A clearly new/louder programme should not inherit the previous track's threshold.
          this.slowSpeechDb = speechDb - 3;
        } else {
          const slowTargetDb = this.clamp(speechDb, -84, -24, speechDb);
          this.slowSpeechDb += this.slowSpeechAlpha * (slowTargetDb - this.slowSpeechDb);
        }
      }

      let sensitivityThreshold;
      if (this.mode === 'auto') {
        // Adapt the noise floor only while the speech-band level is safely below
        // the current gate. Sustained speech/music must not pull it upward.
        const provisionalThreshold = this.clamp(this.noiseFloorDb + 12 - this.detectorSensitivity * 0.035, -54, -30, -48);
        if (speechDb < provisionalThreshold - 4) {
          const floorTarget = Math.max(-84, Math.min(-24, speechDb));
          this.noiseFloorDb += this.noiseFloorAlpha * (floorTarget - this.noiseFloorDb);
        }
        sensitivityThreshold = this.clamp(this.noiseFloorDb + 12 - this.detectorSensitivity * 0.035, -54, -30, -48);
      } else {
        sensitivityThreshold = -46 + (100 - this.detectorSensitivity) * 0.18;
      }

      const speechContrastDb = speechDb - inputDb;
      const speechConfidence = this.clamp((speechDb - sensitivityThreshold + 2) / 16, 0, 1, 0);
      const legacySpeechGate = speechDb > sensitivityThreshold && speechContrastDb > -20;
      // Keep the original adaptive gate during the VAD's initial 64 ms fill; once
      // ready, require harmonicity/spectral-flow evidence as well. Music scenes are
      // bypassed before this path and never enter the VAD-driven speech dynamics.
      const vadSpeechGate = !this.vadReady || this.vadSpeech;
      this.speechState = !this.detectorEnabled || (legacySpeechGate && vadSpeechGate);
      const gateOpen = this.speechState;

      let targetDeEssGain = 1;
      if (useDeEsser && gateOpen) {
        const sibDb = 20 * Math.log10(Math.max(this.sibilanceEnvelope, 1e-6));
        const sibAboveSpeech = sibDb - speechDb;
        const autoDrive = this.mode === 'auto' ? this.clamp(0.65 + speechConfidence * 0.35, 0.65, 1, 1) : 1;
        const deEssStrength = (this.deEsserAmount / 100) * autoDrive;
        // A narrower, normalized detector and 40% maximum subtraction reduce
        // cymbal/high-hat damage while retaining useful sibilant control.
        const reduction = Math.max(0, Math.min(0.40, (sibAboveSpeech - 2) * 0.055 * deEssStrength));
        targetDeEssGain = 1 - reduction;
      }
      const deEssCoefficient = targetDeEssGain < this.deEsserGain ? this.sibilanceAttack : this.sibilanceRelease;
      this.deEsserGain += deEssCoefficient * (targetDeEssGain - this.deEsserGain);

      let targetCompressorGain = 1;
      if (useCompressor && gateOpen && this.speechTrackerWarmupRemaining <= 0) {
        const detectorDb = this.detectorEnabled ? speechDb : inputDb;
        const thresholdDb = this.slowSpeechInitialized
          ? Math.max(sensitivityThreshold + 7, this.slowSpeechDb + 3)
          : sensitivityThreshold + 7;
        const overDb = Math.max(0, detectorDb - thresholdDb);
        const autoDrive = this.mode === 'auto' ? this.clamp(0.72 + speechConfidence * 0.28, 0.72, 1, 1) : 1;
        const compStrength = (this.compressionAmount / 100) * autoDrive;
        const ratio = 1 + 4 * compStrength;
        const reductionDb = Math.min(4 * compStrength, overDb * (1 - 1 / ratio));
        targetCompressorGain = Math.pow(10, -reductionDb / 20);
      }
      const compressorCoefficient = targetCompressorGain < this.compressorGain ? this.gainAttack : this.gainRelease;
      this.compressorGain += compressorCoefficient * (targetCompressorGain - this.compressorGain);

      for (let channel = 0; channel < outputChannels; channel += 1) {
        const sourceChannel = inputChannels === 1 ? 0 : channel;
        if (sourceChannel >= inputChannels) {
          output[channel][i] = 0;
          continue;
        }
        const sample = Number.isFinite(input[sourceChannel][i]) ? input[sourceChannel][i] : 0;
        const deEssAmount = useDeEsser ? 1 - this.deEsserGain : 0;
        const result = (sample - this.sibilanceScratch[sourceChannel] * deEssAmount) *
          (useCompressor ? this.compressorGain : 1);
        output[channel][i] = Number.isFinite(result) ? result : 0;
      }
    }
    return true;
  }
}
registerProcessor('vcp-voice-dynamics', VCPVoiceDynamicsProcessor);
