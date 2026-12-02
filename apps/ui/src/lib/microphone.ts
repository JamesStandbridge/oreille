/**
 * Microphone capture (SCOPE §1): every browser processing switched off, checked with
 * getSettings(), frames of 1024 samples from an AudioWorklet. Nothing is recorded.
 */
export type Microphone = {
  readonly sampleRate: number;
  readonly label: string;
  /** Processing the browser kept despite the constraints, in French. */
  readonly warnings: readonly string[];
  stop(): void;
};

const PROCESSING: readonly { key: 'echoCancellation' | 'noiseSuppression' | 'autoGainControl'; label: string }[] = [
  { key: 'echoCancellation', label: 'annulation d’écho' },
  { key: 'noiseSuppression', label: 'réduction de bruit' },
  { key: 'autoGainControl', label: 'gain automatique' },
];

export async function startMicrophone(onFrame: (frame: Float32Array) => void): Promise<Microphone> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1, sampleRate: 48_000 },
    video: false,
  });
  const track = stream.getAudioTracks()[0];
  if (!track) throw new Error('Aucune piste audio');
  const settings = track.getSettings();
  const warnings = PROCESSING.filter(({ key }) => settings[key] === true).map(({ label }) => `${label} encore active`);

  const context = new AudioContext({ sampleRate: 48_000, latencyHint: 'interactive' });
  await context.audioWorklet.addModule('/capture-worklet.js');
  const source = context.createMediaStreamSource(stream);
  // No output: the node is pulled as a sink, and nothing is ever played.
  const capture = new AudioWorkletNode(context, 'oreille-capture', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1 });
  capture.port.onmessage = (event: MessageEvent<Float32Array>) => onFrame(event.data);
  source.connect(capture);

  return {
    sampleRate: context.sampleRate,
    label: track.label,
    warnings,
    stop() {
      source.disconnect();
      capture.port.onmessage = null;
      for (const t of stream.getTracks()) t.stop();
      void context.close();
    },
  };
}
