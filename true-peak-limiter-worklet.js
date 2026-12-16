/*
 * Volume Controller Pro - look-ahead linked-channel True Peak limiter.
 * Uses the same four-phase FIR coefficient set as loudness-meter-worklet.js.
 * A short delay lets the detector attenuate transients before they reach output.
 */
const VCP_TRUE_PEAK_PHASES = Object.freeze([
  Object.freeze([0.001708984375, 0.010986328125, -0.0196533203125, 0.033203125, -0.0594482421875, 0.1373291015625, 0.97216796875, -0.102294921875, 0.047607421875, -0.026611328125, 0.014892578125, -0.00830078125]),
  Object.freeze([-0.0291748046875, 0.029296875, -0.0517578125, 0.089111328125, -0.16650390625, 0.465087890625, 0.77978515625, -0.2003173828125, 0.1015625, -0.0582275390625, 0.0330810546875, -0.0189208984375]),
  Object.freeze([-0.0189208984375, 0.0330810546875, -0.0582275390625, 0.1015625, -0.2003173828125, 0.77978515625, 0.465087890625, -0.16650390625, 0.089111328125, -0.0517578125, 0.029296875, -0.0291748046875]),
  Object.freeze([-0.00830078125, 0.014892578125, -0.026611328125, 0.047607421875, -0.102294921875, 0.97216796875, 0.1373291015625, -0.0594482421875, 0.033203125, -0.0196533203125, 0.010986328125, 0.001708984375])
]);

class VCPTruePeakLimiterProcessor extends AudioWorkletProcessor {
  constructor(options = {}) {
    super();
    const processorOptions = options.processorOptions || {};
    this.lookaheadFrames = Math.max(2, Math.min(Math.round(sampleRate * 0.006), Math.round(sampleRate * 0.003)));
    this.delayCapacity = this.lookaheadFrames;
    this.delayBuffers = [];
    this.truePeakHistory = [];
    this.currentSamples = new Float32Array(1);
    this.delayedSamples = new Float32Array(1);
    this.channelCount = 0;
    this.writeIndex = 0;
    this.framesSeen = 0;
    this.frameIndex = 0;
    this.ceilingDbtp = Number.isFinite(processorOptions.ceilingDbtp)
      ? Math.max(-6, Math.min(-0.5, processorOptions.ceilingDbtp)) : -1.2;
    this.ceilingLinear = Math.pow(10, this.ceilingDbtp / 20);
    this.gain = 1;
    this.releaseAlpha = 1 - Math.exp(-1 / (sampleRate * 0.060));
    this.attackAlpha = 1 - Math.exp(-1 / (sampleRate * 0.00020));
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
        this.ceilingLinear = Math.pow(10, this.ceilingDbtp / 20);
      }
      if (data.type === 'RESET') this.resetState();
    };
  }

  ensureChannels(channelCount) {
    const count = Math.max(1, Math.min(32, Number(channelCount) || 1));
    if (count <= this.channelCount) return;
    for (let index = this.channelCount; index < count; index += 1) {
      this.delayBuffers[index] = new Float32Array(this.delayCapacity);
      this.truePeakHistory[index] = { samples: 0, pos: 0, buffer: new Float64Array(24) };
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
    });
    this.writeIndex = 0;
    this.framesSeen = 0;
    this.frameIndex = 0;
    this.gain = 1;
    this.queueHead = 0;
    this.queueCount = 0;
  }

  getChannelTruePeak(history, sample) {
    const buffer = history.buffer;
    const position = history.pos;
    buffer[position] = sample;
    buffer[position + 12] = sample;
    history.pos = (position + 1) % 12;
    history.samples += 1;
    let maximum = Math.abs(sample);
    if (history.samples < 12) return maximum;
    const phases = VCP_TRUE_PEAK_PHASES;
    const base = history.pos + 11;
    let phase0 = 0;
    let phase1 = 0;
    let phase2 = 0;
    let phase3 = 0;
    for (let tap = 0; tap < 12; tap += 1) {
      const value = buffer[base - tap];
      phase0 += phases[0][tap] * value;
      phase1 += phases[1][tap] * value;
      phase2 += phases[2][tap] * value;
      phase3 += phases[3][tap] * value;
    }
    return Math.max(maximum, Math.abs(phase0), Math.abs(phase1), Math.abs(phase2), Math.abs(phase3));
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
      const targetGain = lookaheadPeak > this.ceilingLinear
        ? this.ceilingLinear / Math.max(1e-12, lookaheadPeak) : 1;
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
