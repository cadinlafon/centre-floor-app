import { useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';

/**
 * useAuth — returns the current Firebase user + their profile from Firestore.
 * Profile updates in real-time (e.g. if admin changes their class or role).
 *
 * `loading` stays true until BOTH the auth state and that user's profile have
 * resolved. Ending it as soon as auth answers (before the profile arrives)
 * made every route render once with a null profile — admins got bounced to
 * /home, chat flashed as locked, and the whole app visibly "loaded twice".
 */
export function useAuth() {
  const [user, setUser] = useState(undefined); // undefined = auth not resolved yet
  // Tagged with the uid it belongs to, so a stale profile from the previous
  // user can never be mistaken for the current one's.
  const [profileState, setProfileState] = useState({ uid: null, profile: null });

  useEffect(() => {
    let profileUnsubscribe = null;

    const authUnsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);

      if (profileUnsubscribe) {
        profileUnsubscribe();
        profileUnsubscribe = null;
      }

      if (!firebaseUser) {
        setProfileState({ uid: null, profile: null });
        return;
      }

      profileUnsubscribe = onSnapshot(
        doc(db, 'users', firebaseUser.uid),
        (snap) => {
          setProfileState({
            uid: firebaseUser.uid,
            profile: snap.exists() ? { uid: snap.id, ...snap.data() } : null,
          });
        },
        (err) => {
          console.error('Failed to load user profile:', err);
          setProfileState({ uid: firebaseUser.uid, profile: null });
        }
      );
    });

    return () => {
      authUnsubscribe();
      if (profileUnsubscribe) profileUnsubscribe();
    };
  }, []);

  const profileResolved = !user || profileState.uid === user.uid;
  const loading = user === undefined || !profileResolved;
  const userProfile = user && profileState.uid === user.uid ? profileState.profile : null;
  const isAdmin = ['admin', 'superadmin'].includes(userProfile?.role);

  const chatAccess = {
    classChat: !!userProfile,
  };

  return { user, userProfile, loading, isAdmin, chatAccess };
}
