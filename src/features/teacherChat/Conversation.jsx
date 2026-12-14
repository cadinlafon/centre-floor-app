import { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import ChatRoom from '../../components/ChatRoom';
import { directChannel } from '../../lib/chatChannels';

/** One private conversation, drawn exactly like Class Chat. */
export default function Conversation({ userProfile, teacher, studentUid, onBack, embedded }) {
  const me = userProfile?.uid;
  const amTeacher = me === teacher.uid;
  const peerUid = amTeacher ? studentUid : teacher.uid;
  const [peer, setPeer] = useState(null);

  useEffect(() => onSnapshot(
    doc(db, 'users', peerUid),
    s => setPeer(s.exists() ? { uid: peerUid, ...s.data() } : { uid: peerUid }),
    () => setPeer({ uid: peerUid }),
  ), [peerUid]);

  const peerName = (peer?.uid === peerUid && peer.name) || (amTeacher ? 'Student' : teacher.name);
  const studentName = amTeacher ? peerName : userProfile?.name;
  const channel = useMemo(
    () => directChannel({ teacherId: teacher.uid, studentId: studentUid, studentName, me }),
    [teacher.uid, studentUid, studentName, me],
  );
  const person = useMemo(
    () => ({ uid: peerUid, name: peerName, photoURL: peer?.uid === peerUid ? peer.photoURL : null }),
    [peerUid, peerName, peer],
  );

  return (
    <ChatRoom
      key={channel.key}
      channel={channel}
      peer={person}
      onBack={onBack}
      embedded={embedded}
      icon={amTeacher ? '' : '🎓'}
      title={amTeacher ? peerName : 'Teacher Chat'}
      userProfile={userProfile}
    />
  );
}
