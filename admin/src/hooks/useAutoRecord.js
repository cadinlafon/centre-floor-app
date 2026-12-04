import { useEffect, useRef } from 'react';
import { callLive } from '@shared/lib/live';

/** The "automatic recording" rule: start recording once, as soon as video is flowing. */
export function useAutoRecord(session, flowing) {
  const done = useRef(new Set());
  useEffect(() => {
    if (!session || !flowing || session.recordingMode !== 'auto' || done.current.has(session.id)) return;
    done.current.add(session.id);
    callLive('recording-start', { sessionId: session.id }).catch(() => {}); // the scheduler retries and reports failures
  }, [session, flowing]);
}
