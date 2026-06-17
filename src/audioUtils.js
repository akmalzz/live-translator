export async function setupAudioCapture(stream, onAudioChunk) {
  const audioContext = new (window.AudioContext || window.webkitAudioContext)({
    sampleRate: 16000,
  });
  
  // Create an audio stream that ONLY contains the audio track, no video
  const audioStream = new MediaStream(stream.getAudioTracks());
  const source = audioContext.createMediaStreamSource(audioStream);
  
  // Use a small buffer (4096 frames = 256ms at 16kHz) for ultra low latency
  const processor = audioContext.createScriptProcessor(4096, 1, 1);
  
  source.connect(processor);
  
  // To keep audio flowing without causing an echo, we connect to a muted gain node
  const gainNode = audioContext.createGain();
  gainNode.gain.value = 0;
  processor.connect(gainNode);
  gainNode.connect(audioContext.destination);

  processor.onaudioprocess = (e) => {
    const inputData = e.inputBuffer.getChannelData(0);
    
    // Convert Float32 (Web Audio API default) to Int16 (required by Gemini Live API)
    const pcm16 = new Int16Array(inputData.length);
    for (let i = 0; i < inputData.length; i++) {
      let s = Math.max(-1, Math.min(1, inputData[i]));
      pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    
    onAudioChunk(pcm16);
  };
  
  return () => {
    processor.disconnect();
    source.disconnect();
    gainNode.disconnect();
    audioContext.close();
  };
}

export function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}
