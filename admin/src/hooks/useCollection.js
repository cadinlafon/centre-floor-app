import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';

/**
 * Live-updating list for a Firestore query. `build` returns the query (or null to
 * skip) and must only depend on `deps`. Rows come back as { id, ...data } with
 * timestamps left as Firestore Timestamps (use toMs() to read them).
 */
export function useCollection(build, deps, { enabled = true } = {}) {
  const [state, setState] = useState({ rows: [], loading: true, error: null });
  useEffect(() => {
    // A paused or empty query simply reports "nothing here".
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!enabled) { setState({ rows: [], loading: false, error: null }); return undefined; }
    const q = build();
    if (!q) { setState({ rows: [], loading: false, error: null }); return undefined; }
    return onSnapshot(
      q,
      snap => setState({ rows: snap.docs.map(d => ({ id: d.id, ...d.data() })), loading: false, error: null }),
      error => { console.error('Listener failed', error); setState({ rows: [], loading: false, error }); },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);
  return state;
}

/** Live-updating single document. */
export function useDocument(build, deps, { enabled = true } = {}) {
  const [state, setState] = useState({ data: null, exists: false, loading: true, error: null });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!enabled) { setState({ data: null, exists: false, loading: false, error: null }); return undefined; }
    const ref = build();
    if (!ref) { setState({ data: null, exists: false, loading: false, error: null }); return undefined; }
    return onSnapshot(
      ref,
      snap => setState({ data: snap.exists() ? { id: snap.id, ...snap.data() } : null, exists: snap.exists(), loading: false, error: null }),
      error => setState({ data: null, exists: false, loading: false, error }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);
  return state;
}
