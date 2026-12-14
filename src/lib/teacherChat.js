import { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { auth, db } from './firebase';
import { hasUnread, threadId } from '../features/teacherChat/shared';

const teacherRef = () => doc(db, 'chatSettings', 'teacher');

/** The teacher picked on Admin → Users: undefined while loading, null if nobody is picked. */
export function useTeacher(enabled = true) {
  const [teacher, setTeacher] = useState(undefined);
  useEffect(() => {
    if (!enabled) return undefined;
    return onSnapshot(
      teacherRef(),
      s => setTeacher(s.exists() ? { uid: s.data().teacherId, name: s.data().teacherName || 'Your teacher' } : null),
      () => setTeacher(null),
    );
  }, [enabled]);
  return teacher;
}

export function chooseTeacher(user) {
  if (!user) return deleteDoc(teacherRef());
  return setDoc(teacherRef(), {
    teacherId: user.uid, teacherName: String(user.name || 'Teacher').slice(0, 120),
    updatedAt: serverTimestamp(), updatedBy: auth.currentUser?.uid || null,
  });
}

/** Every conversation this teacher has (for their list). */
export function useTeacherThreads(uid, enabled) {
  const [threads, setThreads] = useState([]);
  useEffect(() => {
    if (!uid || !enabled) return undefined;
    return onSnapshot(
      query(collection(db, 'teacherChats'), where('teacherId', '==', uid)),
      s => setThreads(s.docs.map(d => d.data())),
      err => console.error('Teacher chat list failed', err),
    );
  }, [uid, enabled]);
  return threads;
}

/** Whether to show the dot on the Teacher Chat / Student Chat tab. */
export function useTeacherChatBadge(uid) {
  const teacher = useTeacher(Boolean(uid));
  const isTeacher = Boolean(uid) && teacher?.uid === uid;
  const threads = useTeacherThreads(uid, isTeacher);
  const [mine, setMine] = useState(null);
  const teacherId = teacher?.uid;
  useEffect(() => {
    if (!uid || !teacherId || teacherId === uid) return undefined;
    return onSnapshot(doc(db, 'teacherChats', threadId(teacherId, uid)), s => setMine(s.data() || null), () => setMine(null));
  }, [uid, teacherId]);
  return { isTeacher, unread: isTeacher ? threads.filter(t => hasUnread(t, 'teacher')).length : Number(hasUnread(mine, 'student')) };
}
