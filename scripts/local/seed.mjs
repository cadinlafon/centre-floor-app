// Sample accounts and content for `npm run local`. LOCAL EMULATORS ONLY — this refuses to
// run against a real project. Sign in with any email below and the password LOCAL_PASSWORD.
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

export const LOCAL_PASSWORD = 'local-test-1234';
export const ACCOUNTS = [
  { uid: 'jordyn', email: 'jordyn@elan.test', name: 'Jordyn LaFon', role: 'superadmin' },
  { uid: 'alex', email: 'alex@elan.test', name: 'Alex Admin', role: 'admin' },
  { uid: 'mia', email: 'mia@elan.test', name: 'Mia Chen', role: 'student', class: 'monwed' },
  { uid: 'noah', email: 'noah@elan.test', name: 'Noah Brooks', role: 'student', class: 'tuethu' },
  { uid: 'ava', email: 'ava@elan.test', name: 'Ava Patel', role: 'student', class: 'both' },
  { uid: 'liam', email: 'liam@elan.test', name: 'Liam Ortiz', role: 'student', class: 'online' },
];

export async function seed() {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Refusing to seed: the Firebase emulators aren’t configured.');
  }
  const db = getFirestore();
  const auth = getAuth();
  const ago = (minutes) => Timestamp.fromMillis(Date.now() - minutes * 60_000);
  const batch = db.batch();
  const put = (path, data) => batch.set(db.doc(path), data);

  for (const a of ACCOUNTS) {
    await auth.createUser({ uid: a.uid, email: a.email, password: LOCAL_PASSWORD, displayName: a.name })
      .catch((e) => { if (e.code !== 'auth/uid-already-exists') throw e; });
    put(`users/${a.uid}`, { name: a.name, email: a.email, role: a.role, status: 'approved', ...(a.class ? { class: a.class } : {}) });
  }

  put('messages/seed-1', { room: 'class-chat', senderId: 'jordyn', senderName: 'Jordyn LaFon', text: 'Welcome to Class Chat! Bring water tonight 💧', edited: false, createdAt: ago(180), attachments: [] });
  put('messages/seed-2', { room: 'class-chat', senderId: 'mia', senderName: 'Mia Chen', text: 'Can’t wait — see you at 6!', edited: false, createdAt: ago(120), attachments: [] });

  put('videos/seed-yt', {
    title: 'Morning Stretch (sample YouTube video)', description: 'A YouTube video added by link.', instructor: 'Jordyn LaFon',
    date: new Date().toISOString().slice(0, 10), visibleTo: ['all'], tags: ['stretch'], category: 'Recorded Classes',
    storage: 'youtube', youtubeId: 'aqz-KE-bpKQ', mediaType: 'video', thumbnailKey: null, featured: false, pinned: false,
    createdBy: 'jordyn', createdAt: ago(2000), series: 'Mobility', level: 'Beginner', draft: false, publishAt: null,
    chapters: [{ t: 0, title: 'Warm up' }, { t: 90, title: 'Hips and hamstrings' }, { t: 240, title: 'Cool down' }],
  });
  put('videos/seed-draft', {
    title: 'Core Blast (draft)', description: 'Only admins can see this until it is published.', instructor: 'Jordyn LaFon',
    date: new Date().toISOString().slice(0, 10), visibleTo: ['all'], tags: [], category: 'Recorded Classes',
    storage: 'youtube', youtubeId: 'aqz-KE-bpKQ', mediaType: 'video', thumbnailKey: null, featured: false, pinned: false,
    createdBy: 'jordyn', createdAt: ago(3000), series: 'Core month', level: 'Intermediate', draft: true, publishAt: null, chapters: [],
  });
  put('notificationTemplates/seed-closed', { name: 'Studio closed', title: 'Studio closed today', body: 'No classes today. See you soon! 💪', category: 'class', audience: ['all'], link: '/schedule', createdBy: 'jordyn', createdAt: ago(500) });

  put('notices/seed-notice', { title: 'Holiday schedule', details: 'No classes on **December 25**. See you the week after!', buttons: [], active: true, pinned: true, audience: 'all', kind: 'schedule', createdAt: ago(1000) });
  // Jordyn is the teacher; Mia and Noah are waiting for replies.
  put('chatSettings/teacher', { teacherId: 'jordyn', teacherName: 'Jordyn LaFon', updatedAt: ago(5000), updatedBy: 'jordyn' });
  const chat = (studentId, studentName, lines) => {
    lines.forEach(([senderId, text, minutes], i) => put(`teacherChats/jordyn__${studentId}/messages/seed-${i}`, {
      senderId, senderName: senderId === 'jordyn' ? 'Jordyn LaFon' : studentName, text, edited: false, createdAt: ago(minutes), attachments: [],
    }));
    const [lastSenderId, lastMessageText, minutes] = lines.at(-1);
    const waiting = lastSenderId !== 'jordyn';
    put(`teacherChats/jordyn__${studentId}`, {
      teacherId: 'jordyn', studentId, studentName, lastSenderId, lastMessageText, lastMessageAt: ago(minutes),
      teacherReadAt: waiting ? Date.now() - (minutes + 1) * 60_000 : Date.now(), studentReadAt: Date.now() - (minutes - 1) * 60_000,
      teacherUnread: waiting ? 1 : 0, studentUnread: 0,
    });
  };
  chat('mia', 'Mia Chen', [['jordyn', 'Great work today, Mia!', 300], ['mia', 'Thank you! Could we talk about my squat form?', 25]]);
  chat('noah', 'Noah Brooks', [['noah', 'Is the Thursday class still on?', 90]]);
  chat('ava', 'Ava Patel', [['ava', 'Loved the new routine', 1500], ['jordyn', 'So glad to hear it 🙌', 1400]]);

  await batch.commit();
}
