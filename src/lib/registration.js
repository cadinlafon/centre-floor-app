import { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { normalizeRegistration } from '../features/registration/shared';

export const registrationRef = () => doc(db, 'registrationSettings', 'public');

/** registrationSettings/public, live, with defaults filled in. */
export function useRegistrationSettings() {
  const [data, setData] = useState(null);
  useEffect(() => onSnapshot(registrationRef(), snap => setData(snap.exists() ? snap.data() : {}), () => setData({})), []);
  return useMemo(() => ({ loading: data === null, exists: Boolean(data && Object.keys(data).length), settings: normalizeRegistration(data) }), [data]);
}
