import { useEffect, useState } from 'react';
import { Timestamp, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { announce } from './notify';

// "Can't make it" — a member tells the instructor they'll miss a class on the calendar.
// absences/{eventId}_{uid}: one per class per person. Admins see them in Élan Admin and get a push.

export const INSTRUCTOR_NAME = import.meta.env.VITE_INSTRUCTOR_NAME || 'Jordyn';

export const REASONS = [
  { id: 'sick', icon: '🤒', label: 'Not feeling well' },
  { id: 'travel', icon: '✈️', label: 'Travelling' },
  { id: 'work', icon: '💼', label: 'Work' },
  { id: 'family', icon: '👨‍👩‍👧', label: 'Family' },
  { id: 'other', icon: '💬', label: 'Something else' },
];
export const reasonOf = (id) => REASONS.find(r => r.id === id) || REASONS[REASONS.length - 1];

// Calendar event ids can contain characters Firestore ids can't.
const safeId = (s) => String(s).replace(/[/\s]/g, '_').slice(0, 180);
export const eventKey = safeId;
export const absenceId = (eventId, uid) => `${safeId(eventId)}_${uid}`;

/** My "can't make it" notes, keyed by calendar event id. */
export function useMyAbsences(uid) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!uid) return undefined;
    return onSnapshot(query(collection(db, 'absences'), where('authorId', '==', uid)),
      s => setRows(Object.fromEntries(s.docs.map(d => [d.data().eventId, { id: d.id, ...d.data() }]))),
      () => setRows({}));
  }, [uid]);
  return rows;
}

/** Tell the instructor about one or more classes. Each one also sends the admins a push. */
export async function sendAbsences(profile, classes, { reason, note }) {
  const uid = profile.uid;
  for (const c of classes) {
    const eventId = safeId(c.id);
    const id = absenceId(c.id, uid);
    await setDoc(doc(db, 'absences', id), {
      authorId: uid, authorName: String(profile.name || 'Member').slice(0, 80),
      eventId, eventTitle: String(c.summary || 'Class').slice(0, 120),
      classStart: Timestamp.fromDate(new Date(c.start.dateTime || c.start.date)),
      reason, note: String(note || '').trim().slice(0, 300), createdAt: serverTimestamp(),
    });
    announce('/admin-event', { type: 'absence', id });
  }
}

export const cancelAbsence = (id) => deleteDoc(doc(db, 'absences', id));
