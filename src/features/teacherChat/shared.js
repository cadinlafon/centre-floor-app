// Teacher Chat rules shared by the app, the media function, the notifications Worker and tests.
// A conversation is always one teacher and one student; its id is "<teacherUid>__<studentUid>".

export const threadId = (teacherId, studentId) => `${teacherId}__${studentId}`;

/** { teacherId, studentId } or null if the id isn't a conversation id. */
export function parseThreadId(id) {
  const parts = String(id || '').split('__');
  if (parts.length !== 2 || !parts[0] || !parts[1] || parts[0] === parts[1] || String(id).includes('/')) return null;
  return { teacherId: parts[0], studentId: parts[1] };
}

export const inThread = (id, uid) => {
  const t = parseThreadId(id);
  return Boolean(t && uid && (t.teacherId === uid || t.studentId === uid));
};

const ms = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : typeof v === 'number' ? v : 0);

/** Has the other person written something this side hasn't read? */
export function hasUnread(thread, side) {
  if (!thread || !thread.lastSenderId) return false;
  const mine = side === 'teacher' ? thread.teacherId : thread.studentId;
  if (thread.lastSenderId === mine) return false;
  return (thread[`${side}Unread`] || 0) > 0;
}

/**
 * The teacher's list: unread conversations first (newest message on top), then everyone else by
 * their newest message, so whoever has been quiet longest sinks to the bottom. People with no
 * messages yet come last, by name.
 */
export function sortStudents(students, threads) {
  const byStudent = new Map(threads.map(t => [t.studentId, t]));
  return students
    .map(s => {
      const thread = byStudent.get(s.uid) || null;
      return { ...s, thread, unread: hasUnread(thread, 'teacher'), at: ms(thread?.lastMessageAt) };
    })
    .sort((a, b) => Number(b.unread) - Number(a.unread) || b.at - a.at || String(a.name || '').localeCompare(String(b.name || '')));
}

export const preview = (text, attachments = []) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const out = t || (attachments.length ? `📎 ${attachments[0].name}` : '');
  return out.length > 120 ? `${out.slice(0, 119)}…` : out;
};
