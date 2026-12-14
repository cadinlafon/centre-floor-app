import { useNavigate, useParams } from 'react-router-dom';
import styled from 'styled-components';
import { useTeacher } from '../lib/teacherChat';
import StudentList from '../features/teacherChat/StudentList';
import Conversation from '../features/teacherChat/Conversation';

const Note = styled.div`display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 0.5rem; padding: 4rem 1.5rem; color: var(--text-muted);
  .i { font-size: 2.8rem; } h2 { font-family: var(--font-display, Georgia, serif); color: var(--brown-dark); margin: 0; font-size: 1.2rem; } p { margin: 0; max-width: 340px; font-size: 0.9rem; line-height: 1.5; }`;

/**
 * The same page for both sides: the teacher picked on Admin → Users gets "Student Chat" (a list,
 * then a conversation); everyone else goes straight into their chat with the teacher.
 */
export default function TeacherChat({ userProfile, base = '/teacher-chat', embedded }) {
  const teacher = useTeacher(Boolean(userProfile?.uid));
  const { studentId } = useParams();
  const navigate = useNavigate();

  if (teacher === undefined) return <Note>Loading…</Note>;
  if (!teacher) {
    return <Note><span className="i">🎓</span><h2>No teacher chosen yet</h2><p>An admin picks the teacher on Élan Admin → Users. The chat opens here as soon as they do.</p></Note>;
  }
  if (userProfile.uid !== teacher.uid) {
    return <Conversation userProfile={userProfile} teacher={teacher} studentUid={userProfile.uid} embedded={embedded} />;
  }
  if (!studentId) return <StudentList teacherUid={teacher.uid} onOpen={uid => navigate(`${base}/${uid}`)} />;
  return <Conversation userProfile={userProfile} teacher={teacher} studentUid={studentId} onBack={() => navigate(base)} embedded={embedded} />;
}
