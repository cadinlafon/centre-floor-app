// Synthetic camera + microphone for end-to-end tests on machines with no camera.
// Only reachable when the app is built/served with VITE_TEST_MEDIA=1 — never in production.
import { LocalVideoTrack } from 'livekit-client';

export const testMedia = {
  async createVideoTrack({ width, height, fps }) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(width, 640); canvas.height = Math.min(height, 360);
    const ctx = canvas.getContext('2d');
    let n = 0;
    const draw = () => {
      n += 1;
      ctx.fillStyle = `hsl(${(n * 3) % 360} 60% 35%)`; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#fff'; ctx.font = '40px sans-serif'; ctx.fillText(`TEST CLASS ${n}`, 24, canvas.height / 2);
    };
    draw(); setInterval(draw, 1000 / Math.min(fps || 24, 24));
    const stream = canvas.captureStream(Math.min(fps || 24, 24));
    return new LocalVideoTrack(stream.getVideoTracks()[0]);
  },
  async getAudioStream() {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator(); osc.frequency.value = 330;
    const gain = ctx.createGain(); gain.gain.value = 0.2;
    const dest = ctx.createMediaStreamDestination();
    osc.connect(gain).connect(dest); osc.start();
    return dest.stream;
  },
  enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'fake-cam', label: 'Test camera' }, { kind: 'audioinput', deviceId: 'fake-mic', label: 'Test microphone' }],
  createAudioContext: () => new AudioContext(),
};
