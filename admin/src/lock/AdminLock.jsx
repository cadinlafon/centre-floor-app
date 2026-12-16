import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import styled from 'styled-components';
import { deleteField, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '@shared/lib/firebase';
import { signOutAndForgetDevice } from '@shared/lib/push';
import LoadingScreen from '@shared/components/LoadingScreen';
import { Btn, Modal } from '../ui';
import { useDocument } from '../hooks/useCollection';
import { IN_MEMBER_APP } from '../config';
import { AdminLockContext } from './context';
import LockForm from './LockForm';
import { clearUnlock, createPasskey, deviceName, hashPin, hasUnlock, recordUnlock, securitySettings, timedOut, touch } from './lockLogic';

const Screen = styled.div`
  position: fixed; inset: 0; z-index: 3000; overflow-y: auto; display: flex; background: var(--bg-primary);
  padding: calc(1rem + env(safe-area-inset-top)) 1rem calc(1rem + env(safe-area-inset-bottom));
`;
const Card = styled.div`
  width: 100%; max-width: 360px; margin: auto; padding: 1.8rem 1.5rem; text-align: center;
  background: var(--bg-card); border: 1px solid var(--border); border-radius: 18px; box-shadow: 0 4px 24px var(--shadow);
  h1 { font-family: Georgia, serif; font-size: 1.35rem; color: var(--brown-dark); margin: 0.3rem 0 0.2rem; }
  .sub { color: var(--text-muted); font-size: 0.85rem; margin: 0 0 1.1rem; line-height: 1.45; }
  .foot { display: flex; gap: 0.5rem; justify-content: center; margin-top: 1.2rem; flex-wrap: wrap; }
`;

/** Puts the lock screen in front of Élan Admin, and re-locks it after inactivity. */
export default function AdminLock({ profile, children }) {
  const user = auth.currentUser;
  const settingsDoc = useDocument(() => doc(db, 'adminSecurity', 'settings'), []);
  const keysDoc = useDocument(() => doc(db, 'adminKeys', user.uid), [user.uid]);
  const settings = securitySettings(settingsDoc.data);
  const keys = keysDoc.data;
  const loaded = !settingsDoc.loading && !keysDoc.loading;

  const [unlocked, setUnlocked] = useState(() => hasUnlock(user.uid));
  const [why, setWhy] = useState('');             // '', 'timeout' or 'manual'
  const [opened, setOpened] = useState(false);      // pages only load after the first unlock
  const [confirming, setConfirming] = useState(null);
  const locked = loaded && settings.enabled && !unlocked;
  if (loaded && !locked && !opened) setOpened(true);

  const unlock = useCallback(() => { recordUnlock(user.uid); setUnlocked(true); setWhy(''); }, [user.uid]);
  const lock = useCallback((reason) => {
    clearUnlock(); setUnlocked(false); setWhy(reason);
    setConfirming(open => { open?.(false); return null; });
  }, []);

  // The timeout. Checked before the first paint, every few seconds, on coming back, and before
  // any tap or key counts as activity (so a sleeping computer can't be woken straight in).
  const { enabled, timeoutEnabled, timeoutMinutes } = settings;
  useLayoutEffect(() => {
    if (!loaded || !enabled || !timeoutEnabled || !unlocked) return undefined;
    const limits = { timeoutEnabled, timeoutMinutes };
    const check = () => { if (timedOut(limits)) { lock('timeout'); return true; } return false; };
    let last = 0;
    const active = () => { if (Date.now() - last < 2000) return; if (!check()) { last = Date.now(); touch(); } };
    check();
    const timer = setInterval(check, 5000);
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'];
    events.forEach(e => window.addEventListener(e, active, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      events.forEach(e => window.removeEventListener(e, active, { capture: true }));
      document.removeEventListener('visibilitychange', check);
    };
  }, [loaded, enabled, timeoutEnabled, timeoutMinutes, unlocked, lock]);

  // Turning the lock off and on again shouldn't lock out the person doing it.
  useEffect(() => { if (loaded && !enabled) touch(); }, [loaded, enabled]);

  const saveKeys = (patch) => setDoc(doc(db, 'adminKeys', user.uid), { ...patch, updatedAt: serverTimestamp() }, { merge: true });
  const host = window.location.hostname;
  const value = {
    settings, keys, host, isSuper: profile?.role === 'superadmin',
    lockNow: () => lock('manual'),
    /** Ask again before changing anything about security. */
    confirmIdentity: () => new Promise(resolve => { if (!enabled) resolve(true); else setConfirming(() => resolve); }),
    async addPasskey() {
      const list = keys?.passkeys || [];
      const id = await createPasskey({ uid: user.uid, email: user.email, name: profile?.name, exclude: list.filter(p => p.host === host).map(p => p.id) });
      await saveKeys({ passkeys: [...list.filter(p => p.id !== id), { id, host, label: deviceName(), createdAt: Date.now() }].slice(-10) });
    },
    removePasskey: (id) => saveKeys({ passkeys: (keys?.passkeys || []).filter(p => p.id !== id) }),
    setPin: async (pin) => saveKeys({ pin: await hashPin(pin) }),
    removePin: () => saveKeys({ pin: deleteField() }),
    async saveSettings(next) {
      recordUnlock(user.uid); setUnlocked(true);
      await setDoc(doc(db, 'adminSecurity', 'settings'), { ...securitySettings(next), updatedAt: serverTimestamp(), updatedBy: user.uid });
    },
  };

  if (!loaded) return <LoadingScreen />;
  const answer = (ok) => { confirming?.(ok); setConfirming(null); };

  return (
    <AdminLockContext.Provider value={value}>
      {opened && <div inert={locked}>{children}</div>}
      {locked && (
        <Screen role="dialog" aria-modal="true" aria-labelledby="lock-title">
          <Card>
            <div style={{ fontSize: '2rem' }} aria-hidden="true">🔒</div>
            <h1 id="lock-title">Élan Admin is locked</h1>
            <p className="sub">{why === 'timeout' ? `Locked after ${timeoutMinutes} minute${timeoutMinutes === 1 ? '' : 's'} without activity.` : `Hi ${profile?.name?.split(' ')[0] || 'there'}, confirm it’s you.`}</p>
            <LockForm settings={settings} keys={keys} auto={!why} onUnlocked={unlock} />
            <div className="foot">
              {IN_MEMBER_APP && <Btn $sm type="button" onClick={() => window.location.assign('/home')}>Member app</Btn>}
              <Btn $sm type="button" onClick={() => { clearUnlock(); signOutAndForgetDevice(); }}>Sign out</Btn>
            </div>
          </Card>
        </Screen>
      )}
      {confirming && !locked && (
        <Modal title="Confirm it’s you" width="380px" onClose={() => answer(false)}>
          <LockForm settings={settings} keys={keys} auto onUnlocked={() => { unlock(); answer(true); }} />
          <Btn type="button" style={{ width: '100%', marginTop: '0.5rem' }} onClick={() => answer(false)}>Cancel</Btn>
        </Modal>
      )}
    </AdminLockContext.Provider>
  );
}
