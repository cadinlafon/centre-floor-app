import { useMemo } from 'react';
import { VIEWER_FRESH_MS } from '@shared/features/live/shared/constants.js';
import { viewerConnectionLevel } from '@shared/features/live/shared/health.js';
import { toMs } from '../ui';

/** Merges the three sources about a viewer: the server's attendance record, LiveKit's live
 * connection list, and the viewer's own playback heartbeat. */
export function useViewerRows({ attendees, viewers, participants, now }) {
  return useMemo(() => {
    const here = new Map((participants || []).map(p => [p.id, p]));
    const beats = new Map(viewers.map(v => [v.id, v]));
    return attendees.map(a => {
      const beat = beats.get(a.id);
      const fresh = beat && toMs(beat.lastSeen) && now - toMs(beat.lastSeen) < VIEWER_FRESH_MS;
      const level = fresh ? viewerConnectionLevel({ state: beat.state, quality: beat.quality, bufferCount: beat.bufferCount }) : null;
      return { id: a.id, name: a.name, isAdmin: a.isAdmin, joinedAt: toMs(a.joinedAt), lastLeftAt: toMs(a.lastLeftAt), joins: a.joins || 1, watchMs: a.watchMs || 0, here: here.has(a.id), beat: fresh ? beat : null, level };
    }).sort((x, y) => Number(y.here) - Number(x.here) || (x.joinedAt || 0) - (y.joinedAt || 0));
  }, [attendees, viewers, participants, now]);
}

