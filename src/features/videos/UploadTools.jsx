import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';

// Drag-and-drop file picking, and grabbing a thumbnail from a frame of the video.

const Zone = styled.label`
  && { display: flex; flex-direction: column; align-items: center; gap: 0.3rem; text-align: center; cursor: pointer; margin: 0;
    padding: 1.3rem 1rem; border-radius: 14px; text-transform: none; letter-spacing: 0; font-weight: 500; font-size: 0.86rem; color: var(--text-secondary);
    border: 2px dashed ${p => (p.$over ? 'var(--amber)' : 'var(--border)')}; background: ${p => (p.$over ? 'var(--warning-bg)' : 'var(--bg-secondary)')};
    transition: border-color 0.18s, background 0.18s, transform 0.18s; transform: ${p => (p.$over ? 'scale(1.015)' : 'none')}; }
  input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .i { font-size: 1.6rem; } b { color: var(--text-primary); overflow-wrap: anywhere; }
  &:focus-within { border-color: var(--amber); }
`;

export function DropZone({ file, onFile, disabled, detail }) {
  const [over, setOver] = useState(false);
  return (
    <Zone
      $over={over}
      onDragOver={e => { e.preventDefault(); if (!disabled) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); if (!disabled && e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]); }}
    >
      <span className="i" aria-hidden="true">{file ? '✅' : '⬆️'}</span>
      <b>{file ? file.name : 'Drop a video or audio file here'}</b>
      <span>{file ? detail : 'or click to choose · up to 2 GB'}</span>
      <input id="vid-file" type="file" accept="audio/*,video/*" disabled={disabled} onChange={e => { onFile(e.target.files?.[0] || null); e.target.value = ''; }} />
    </Zone>
  );
}

const Grab = styled.div`
  margin-top: 0.6rem;
  video { width: 100%; max-height: 200px; background: #000; border-radius: 10px; display: block; }
  button { margin-top: 0.4rem; border: 1.5px solid var(--border); background: var(--bg-secondary); color: var(--text-primary); border-radius: 9px; padding: 0.4rem 0.8rem; font-weight: 600; font-size: 0.8rem; cursor: pointer; }
`;

/** Preview the chosen file, read its length, and use the current frame as the thumbnail. */
export function FrameGrabber({ file, onDuration, onFrame, disabled }) {
  const ref = useRef(null);
  const [url, setUrl] = useState('');
  const [isVideo, setIsVideo] = useState(false);

  useEffect(() => {
    const next = URL.createObjectURL(file);
    // The object URL lives exactly as long as the chosen file.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  async function grab() {
    const v = ref.current;
    if (!v?.videoWidth) return;
    // Until a frame has actually been decoded and shown, drawing the video gives a black picture.
    if (v.readyState < 2 || v.seeking) await new Promise(r => v.addEventListener(v.seeking ? 'seeked' : 'loadeddata', r, { once: true }));
    if (v.requestVideoFrameCallback && v.paused && v.currentTime === 0) {
      await new Promise(r => { v.addEventListener('seeked', r, { once: true }); v.currentTime = Math.min(0.1, (v.duration || 1) / 2); });
    }
    const scale = Math.min(1, 1280 / v.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => blob && onFrame(new File([blob], 'thumbnail.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.85);
  }

  if (!url) return null;
  return (
    <Grab>
      <video
        ref={ref} src={url} controls={isVideo} muted playsInline preload="auto"
        style={isVideo ? undefined : { display: 'none' }}
        onLoadedMetadata={e => { const v = e.currentTarget; if (Number.isFinite(v.duration)) onDuration(v.duration); setIsVideo(v.videoWidth > 0); }}
      />
      {isVideo && <button type="button" onClick={grab} disabled={disabled}>📸 Use this frame as the thumbnail</button>}
    </Grab>
  );
}
