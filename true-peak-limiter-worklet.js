/*
 * Volume Controller Pro - look-ahead linked-channel True Peak limiter.
 * Uses 33-tap Kaiser-windowed sinc reconstruction at 4x for every supported sample rate.
 * A short delay lets the detector attenuate transients before they reach output.
 */
function vcpBesselI0(value) {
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

function vcpCreateTruePeakPhases() {
  // 4x oversampling with a longer Kaiser-windowed sinc kernel. The old 17-tap
  // kernel under-estimated inter-sample peaks on broadband, noise-like input.
  const phaseCount = 4;
  const tapCount = 33;
  const halfTaps = 16;
  const beta = 10.5;
  const windowDenominator = vcpBesselI0(beta);
  const phases = [];
  for (let phase = 0; phase < phaseCount; phase += 1) {
    const targetLag = halfTaps - phase / phaseCount;
    const coefficients = new Float64Array(tapCount);
    let coefficientSum = 0;
    for (let tap = 0; tap < tapCount; tap += 1) {
      const distance = tap - targetLag;
      const sinc = Math.abs(distance) < 1e-12 ? 1 : Math.sin(Math.PI * distance) / (Math.PI * distance);
      const normalized = (tap - halfTaps) / (halfTaps + 1);
      const window = vcpBesselI0(beta * Math.sqrt(Math.max(0, 1 - normalized * normalized))) / windowDenominator;
      const coefficient = sinc * window;
      coefficients[tap] = coefficient;
      coefficientSum += coefficient;
    }
    for (let tap = 0; tap < tapCount; tap += 1) coefficients[tap] /= coefficientSum;
    phases.push(coefficients);
  }
  return Object.freeze(phases);
}

const VCP_TRUE_PEAK_PHASES = vcpCreateTruePeakPhases();

class VCPTruePeakLimiterProcessor extends AudioWorkletProcessor {
  constructor(options = {}) {
    super();
    const processorOptions = options.processorOptions || {};
    this.lookaheadFrames = Math.max(2, Math.round(sampleRate * 0.003));
    this.delayCapacity = this.lookaheadFrames;
    this.delayBuffers = [];
    this.truePeakHistory = [];
    this.truePeakPhaseIndexes = [0, 1, 2, 3];
    this.currentSamples = new Float32Array(1);
    this.delayedSamples = new Float32Array(1);
    this.channelCount = 0;
    this.writeIndex = 0;
    this.framesSeen = 0;
    this.frameIndex = 0;
    this.ceilingDbtp = Number.isFinite(processorOptions.ceilingDbtp)
      ? Math.max(-6, Math.min(-0.5, processorOptions.ceilingDbtp)) : -1.2;
    // A small 0.2 dB safety margin covers residual interpolation error between
    // the 4x reconstructed points, including broadband transient material.
    this.detectorCeilingLinear = Math.pow(10, (this.ceilingDbtp - 0.2) / 20);
    this.gain = 1;
    this.releaseAlpha = 1 - Math.exp(-1 / (sampleRate * 0.060));
    this.queueCapacity = this.lookaheadFrames + 4;
    this.peakQueueValues = new Float32Array(this.queueCapacity);
    this.peakQueueIndices = new Float64Array(this.queueCapacity);
    this.queueHead = 0;
    this.queueCount = 0;
    this.lastReportFrame = 0;
    this.port.onmessage = (event) => {
      const data = event.data || {};
      if (data.type === 'SET_CEILING' && Number.isFinite(data.ceilingDbtp)) {
        this.ceilingDbtp = Math.max(-6, Math.min(-0.5, data.ceilingDbtp));
        this.detectorCeilingLinear = Math.pow(10, (this.ceilingDbtp - 0.2) / 20);
      }
      if (data.type === 'RESET') this.resetState();
    };
  }

  ensureChannels(channelCount) {
    const count = Math.max(1, Math.min(32, Number(channelCount) || 1));
    if (count <= this.channelCount) return;
    for (let index = this.channelCount; index < count; index += 1) {
      this.delayBuffers[index] = new Float32Array(this.delayCapacity);
      this.truePeakHistory[index] = { samples: 0, pos: 0, buffer: new Float64Array(66), subsamplePrevious2: 0, subsamplePrevious: 0, subsampleCount: 0 };
    }
    this.currentSamples = new Float32Array(count);
    this.delayedSamples = new Float32Array(count);
    this.channelCount = count;
  }

  resetState() {
    this.delayBuffers.forEach((buffer) => buffer.fill(0));
    this.truePeakHistory.forEach((history) => {
      history.samples = 0;
      history.pos = 0;
      history.buffer.fill(0);
      history.subsamplePrevious2 = 0;
      history.subsamplePrevious = 0;
      history.subsampleCount = 0;
    });
    this.writeIndex = 0;
    this.framesSeen = 0;
    this.frameIndex = 0;
    this.gain = 1;
    this.queueHead = 0;
    this.queueCount = 0;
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

  getChannelTruePeak(history, sample) {
    const buffer = history.buffer;
    const position = history.pos;
    buffer[position] = sample;
    buffer[position + 33] = sample;
    history.pos = (position + 1) % 33;
    history.samples += 1;
    let maximum = Math.abs(sample);
    if (history.samples < 33) return maximum;
    const base = history.pos + 32;
    for (const phaseIndex of this.truePeakPhaseIndexes) {
      const coefficients = VCP_TRUE_PEAK_PHASES[phaseIndex];
      let value = 0;
      for (let tap = 0; tap < 33; tap += 1) value += coefficients[tap] * buffer[base - tap];
      const magnitude = Math.abs(value);
      maximum = Math.max(maximum, magnitude);
      maximum = this.addTruePeakSubsample(history, magnitude, maximum);
    }
    return maximum;
  }

  pushPeak(peak) {
    // Monotonic deque: retain the maximum TP estimate in the look-ahead window.
    while (this.queueCount > 0) {
      const last = (this.queueHead + this.queueCount - 1) % this.queueCapacity;
      if (this.peakQueueValues[last] > peak) break;
      this.queueCount -= 1;
    }
    const insertAt = (this.queueHead + this.queueCount) % this.queueCapacity;
    this.peakQueueValues[insertAt] = peak;
    this.peakQueueIndices[insertAt] = this.frameIndex;
    this.queueCount += 1;
    const oldestAllowed = this.frameIndex - this.lookaheadFrames;
    while (this.queueCount > 0 && this.peakQueueIndices[this.queueHead] < oldestAllowed) {
      this.queueHead = (this.queueHead + 1) % this.queueCapacity;
      this.queueCount -= 1;
    }
  }

  process(inputs, outputs) {
    const input = inputs[0] || [];
    const output = outputs[0] || [];
    if (!output.length) return true;
    if (!input.length || !input[0]?.length) {
      for (const channel of output) channel.fill(0);
      return true;
    }

    const inputChannels = Math.min(32, input.length);
    const outputChannels = Math.min(32, output.length);
    this.ensureChannels(Math.max(inputChannels, outputChannels));
    const frames = output[0].length;
    const currentSamples = this.currentSamples;
    const delayedSamples = this.delayedSamples;

    for (let frame = 0; frame < frames; frame += 1) {
      let linkedPeak = 0;
      for (let channel = 0; channel < inputChannels; channel += 1) {
        const raw = Number.isFinite(input[channel][frame]) ? input[channel][frame] : 0;
        currentSamples[channel] = raw;
        linkedPeak = Math.max(linkedPeak, this.getChannelTruePeak(this.truePeakHistory[channel], raw));
      }
      this.pushPeak(linkedPeak);
      const lookaheadPeak = this.queueCount > 0 ? this.peakQueueValues[this.queueHead] : linkedPeak;
      const targetGain = lookaheadPeak > this.detectorCeilingLinear
        ? this.detectorCeilingLinear / Math.max(1e-12, lookaheadPeak) : 1;
      // The look-ahead window provides attack time, so gain reduction can be immediate
      // without audible attack lag. Only recovery is smoothed to avoid pumping.
      if (targetGain < this.gain) this.gain = targetGain;
      else this.gain += this.releaseAlpha * (targetGain - this.gain);

      const hasDelayedSample = this.framesSeen >= this.lookaheadFrames;
      for (let channel = 0; channel < inputChannels; channel += 1) {
        delayedSamples[channel] = hasDelayedSample ? this.delayBuffers[channel][this.writeIndex] : 0;
        this.delayBuffers[channel][this.writeIndex] = currentSamples[channel];
      }
      for (let channel = 0; channel < outputChannels; channel += 1) {
        const sourceChannel = inputChannels === 1 ? 0 : channel;
        const delayed = sourceChannel < inputChannels ? delayedSamples[sourceChannel] : 0;
        output[channel][frame] = Number.isFinite(delayed * this.gain) ? delayed * this.gain : 0;
      }
      this.writeIndex = (this.writeIndex + 1) % this.delayCapacity;
      this.framesSeen += 1;
      this.frameIndex += 1;
    }

    if (this.frameIndex - this.lastReportFrame >= Math.max(1, Math.round(sampleRate * 0.1))) {
      this.lastReportFrame = this.frameIndex;
      const reductionDb = this.gain > 0 ? Math.max(0, -20 * Math.log10(this.gain)) : 120;
      this.port.postMessage({ type: 'GAIN_REDUCTION', reductionDb, ceilingDbtp: this.ceilingDbtp });
    }
    return true;
  }
}

registerProcessor('vcp-true-peak-limiter', VCPTruePeakLimiterProcessor);
