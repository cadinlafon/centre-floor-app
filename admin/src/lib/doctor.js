import { callLive } from '@shared/lib/live';
import { BROADCAST_PRESETS } from '@shared/features/live/shared/constants.js';

// The browser half of the Stream Doctor: checks what this device and connection can do.
// Each result is { id, label, status: 'pass' | 'warn' | 'fail' | 'info', detail, fix }.

const result = (id, label, status, detail = '', fix = '') => ({ id, label, status, detail, fix });

async function tryMedia(kind) {
  if (!navigator.mediaDevices?.getUserMedia) return { ok: false, name: 'Unsupported' };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ [kind]: true });
    stream.getTracks().forEach(t => t.stop());
    return { ok: true };
  } catch (err) { return { ok: false, name: err.name }; }
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** Which broadcast preset the measured upload speed can comfortably carry (simulcast needs ~1.4× the main bitrate, plus headroom). */
export function recommendPreset(uploadMbps) {
  const usableKbps = uploadMbps * 1000 * 0.6;
  const fit = [...BROADCAST_PRESETS].reverse().find(p => p.kbps * 1.4 <= usableKbps);
  return fit || BROADCAST_PRESETS[0];
}

export async function runLocalChecks(onProgress = () => {}) {
  const out = [];
  const add = (r) => { out.push(r); onProgress(r); };

  add(result('secure', 'Secure connection (https)', window.isSecureContext ? 'pass' : 'fail', window.isSecureContext ? location.origin : 'This page isn’t on https', 'Cameras only work on https or localhost. Open the deployed site, not a plain-http address.'));
  add(result('webrtc', 'Live video support (WebRTC)', typeof RTCPeerConnection !== 'undefined' ? 'pass' : 'fail', typeof RTCPeerConnection !== 'undefined' ? 'Supported' : 'Missing', 'Use a current version of Safari, Chrome, Edge or Firefox.'));

  const conn = navigator.connection;
  add(result('online', 'Internet connection', navigator.onLine ? 'pass' : 'fail',
    navigator.onLine ? [conn?.effectiveType && `type ${conn.effectiveType}`, conn?.downlink && `~${conn.downlink} Mbps down`, conn?.saveData && 'data saver on'].filter(Boolean).join(' · ') || 'Online' : 'Offline',
    'Reconnect to Wi-Fi or mobile data.'));

  const cam = await tryMedia('video');
  const devices = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) || [];
  const camCount = devices.filter(d => d.kind === 'videoinput').length;
  add(result('camera', 'Camera', cam.ok ? 'pass' : 'fail', cam.ok ? `${camCount} camera${camCount === 1 ? '' : 's'} found, access allowed` : `Can’t use the camera (${cam.name})`,
    cam.name === 'NotAllowedError' ? 'Allow camera access: iPhone → Settings → Safari → Camera, or tap “aA” → Website Settings.' : cam.name === 'NotReadableError' ? 'Another app is using the camera. Close it and run this again.' : 'Make sure a camera is connected and not blocked.'));

  const mic = await tryMedia('audio');
  add(result('mic', 'Microphone', mic.ok ? 'pass' : 'fail', mic.ok ? 'Access allowed' : `Can’t use the microphone (${mic.name})`,
    mic.name === 'NotAllowedError' ? 'Allow microphone access in your browser’s site settings.' : 'Make sure a microphone is connected and not used by another app.'));

  add(result('wake', 'Keep-screen-awake', 'wakeLock' in navigator ? 'pass' : 'warn', 'wakeLock' in navigator ? 'Supported' : 'Not supported here', 'Without it the screen may sleep mid-class. Turn off auto-lock and keep the device plugged in.'));
  add(result('speech', 'Live captions', window.SpeechRecognition || window.webkitSpeechRecognition ? 'info' : 'info', window.SpeechRecognition || window.webkitSpeechRecognition ? 'Speech recognition available' : 'Not available in this browser (captions will be off)'));

  // Round trip to the Élan server, three small requests.
  const times = [];
  try {
    for (let i = 0; i < 3; i++) { const t0 = performance.now(); await callLive('ping', { payload: '' }); times.push(performance.now() - t0); }
    const m = Math.round(median(times));
    add(result('latency', 'Speed to the Élan server', m < 250 ? 'pass' : m < 600 ? 'warn' : 'fail', `${m} ms round trip`, m >= 250 ? 'A slow response can mean weak Wi-Fi. Move closer to the router or use a wired/5 GHz connection.' : ''));
  } catch (err) {
    add(result('latency', 'Speed to the Élan server', 'fail', err.message, 'Check your internet connection and that you’re signed in.'));
  }

  // Upload speed matters most — the broadcast IS an upload.
  let upload = null;
  try {
    const payload = 'x'.repeat(400_000);
    const t0 = performance.now();
    await callLive('ping', { payload });
    const secs = (performance.now() - t0) / 1000;
    upload = (400_000 * 8) / 1e6 / secs;                 // a rough floor: includes the round trip
    const preset = recommendPreset(upload);
    add(result('upload', 'Upload speed (approximate)', upload >= 3 ? 'pass' : upload >= 1.5 ? 'warn' : 'fail', `≈ ${upload.toFixed(1)} Mbps · suggested quality: ${preset.label}`,
      upload >= 3 ? '' : `Your upload is limited. Use “${preset.label}” in the Studio, move closer to Wi-Fi, or switch to a stronger network.`));
  } catch (err) {
    add(result('upload', 'Upload speed (approximate)', 'warn', `Couldn’t measure: ${err.message}`));
  }

  return { checks: out, uploadMbps: upload, suggestedPreset: upload ? recommendPreset(upload).id : null };
}

export const verdict = (checks) => (checks.some(c => c.status === 'fail') ? 'fail' : checks.some(c => c.status === 'warn') ? 'warn' : 'pass');
