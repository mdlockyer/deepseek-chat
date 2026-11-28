/** Browser audio and microphone ports, injected so the slice runs cleanly against fakes in tests. */

export type SpectrumAnalyser = {
  readonly frequencyBinCount: number
  readonly fftSize: number
  readonly context: { readonly sampleRate: number }
  getFloatFrequencyData(array: Float32Array<ArrayBuffer>): void
}

export type PcmPlaybackSink = {
  readonly currentTime: number
  /** Schedules one mono PCM chunk at `at` (seconds) and returns its duration (seconds). */
  schedule(samples: Float32Array<ArrayBuffer>, at: number, onEnded: () => void): number
  close(): Promise<void>
}

export type MicCapture = {
  readonly analyser: SpectrumAnalyser
  /** Releases audio nodes, microphone tracks, and AudioContext (idempotent). */
  stop(): void
}

export type VoiceAudio = {
  /** Opens a PCM playback sink at `sampleRate`. Must be called synchronously from a user gesture. */
  createPlayer(sampleRate: number): PcmPlaybackSink
  /** Captures mono PCM frames from the microphone at `sampleRate`. */
  captureMicrophone(
    sampleRate: number,
    bufferSize: number,
    onFrame: (samples: Float32Array) => void
  ): Promise<MicCapture>
  /** Recording needs a secure context (HTTPS, localhost, file://). */
  readonly secureContext: boolean
}

export const browserAudio = (): VoiceAudio => ({
  createPlayer: (sampleRate) => {
    const context = new AudioContext({ sampleRate })
    return {
      get currentTime() {
        return context.currentTime
      },
      schedule: (samples, at, onEnded) => {
        const buffer = context.createBuffer(1, samples.length, sampleRate)
        buffer.copyToChannel(samples, 0)
        const source = context.createBufferSource()
        source.buffer = buffer
        source.connect(context.destination)
        source.onended = onEnded
        source.start(at)
        return buffer.duration
      },
      close: () => context.close(),
    }
  },
  captureMicrophone: async (sampleRate, bufferSize, onFrame) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    })
    let context: AudioContext | undefined
    let source: MediaStreamAudioSourceNode | undefined
    let processor: ScriptProcessorNode | undefined
    let analyser: AnalyserNode | undefined
    let released = false

    const stop = () => {
      if (released) {
        return
      }
      released = true
      if (processor) {
        processor.onaudioprocess = null
      }
      // 初始化可能只完成了一部分；单个节点断开失败也不能阻止麦克风释放。
      for (const node of [processor, analyser, source]) {
        try {
          node?.disconnect()
        } catch {
          // 继续释放其余资源。
        }
      }
      for (const track of stream.getTracks()) {
        track.stop()
      }
      void context?.close().catch(() => {})
    }

    try {
      context = new AudioContext({ sampleRate })
      source = context.createMediaStreamSource(stream)
      processor = context.createScriptProcessor(bufferSize, 1, 1)
      // 频谱分析用：串在录音链路中间（原样透传），WebKit 不会处理未连到输出的分析节点
      analyser = context.createAnalyser()
      analyser.fftSize = 512
      analyser.smoothingTimeConstant = 0.2
      processor.onaudioprocess = (event) => {
        onFrame(event.inputBuffer.getChannelData(0))
      }
      source.connect(analyser)
      analyser.connect(processor)
      // ScriptProcessorNode 只有连到输出才会持续回调；输出缓冲保持静音
      processor.connect(context.destination)
      // 在 await getUserMedia 之后创建，iOS 上可能处于 suspended
      if (context.state === 'suspended') {
        void context.resume().catch(() => {})
      }
      return { analyser, stop }
    } catch (error) {
      stop()
      throw error
    }
  },
  secureContext: typeof window === 'undefined' || window.isSecureContext,
})
