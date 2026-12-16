import { useEffect, useMemo, useState } from 'react';
import { collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, where, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { toDate } from '../utils/dates';
import {
  getAnnouncementState, getChatReadAt, markAnnouncementsRead, setChatReadAt, subscribeReadState,
} from '../utils/readState';
import { visibleNotices } from '../features/messaging/notices';
import { stripRichText } from '../features/messaging/richTextFormat';
import { NotificationsContext } from '../hooks/notificationsContext';
import { refreshPush } from '../lib/push';
import { linkTarget } from '../lib/adminSite';

const CATEGORY_ICON = { chat: '💬', mention: '💬', direct: '🎓', video: '🎬', thread: '🧵', notice: '📌', class: '🗓️', liveSoon: '⏰', liveStarted: '🔴', general: '📣', admin: '🛡️' };
// Links from the Worker are absolute; keep in-app ones as router paths.
const toPath = (link) => { const t = linkTarget(link); return t.path || t.href; };

const CHAT_ROOM = 'class-chat';

const ms = (ts) => toDate(ts)?.getTime() ?? Date.now();

/**
 * One shared source of truth for unread announcements and chat messages, so
 * the profile dot, the notifications list and the bottom-nav dot always agree.
 * Mounted once above the router — per-route layouts remount, this doesn't.
 */
export default function NotificationsProvider({ uid, children }) {
  const [announcements, setAnnouncements] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [version, setVersion] = useState(0);
  const [inbox, setInbox] = useState([]);       // server-side notifications (notifications/{uid}/items)

  // Push on this device: keep the token fresh. Tapping a push for an already-open window lands here.
  useEffect(() => {
    if (!uid) return undefined;
    refreshPush();
    const onMsg = (e) => { if (e.data?.type === 'elan-open' && e.data.link) window.location.assign(e.data.link); };   // may be a /studio page
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
  }, [uid]);

  useEffect(() => {
    if (!uid) return undefined;
    return onSnapshot(
      query(collection(db, 'notifications', uid, 'items'), orderBy('createdAt', 'desc'), limit(100)),
      snap => setInbox(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => console.error('Inbox listener failed', err),
    );
  }, [uid]);

  useEffect(() => subscribeReadState(() => setVersion(v => v + 1)), []);

  useEffect(() => {
    if (!uid) return undefined;
    // New notices (Admin → Notices) show up here; their read state reuses the old announcement storage.
    return onSnapshot(
      collection(db, 'notices'),
      snap => setAnnouncements(visibleNotices(snap.docs.map(d => ({ id: d.id, ...d.data() })), { user: { uid } })),
      err => console.error('Notices listener failed', err),
    );
  }, [uid]);

  useEffect(() => {
    if (!uid) return undefined;
    const q = query(
      collection(db, 'messages'),
      where('room', '==', CHAT_ROOM),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    return onSnapshot(
      q,
      snap => setChatMessages(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => console.error('Chat unread listener failed', err),
    );
  }, [uid]);

  const value = useMemo(() => {
    if (!uid) {
      return { items: [], inbox: [], unreadCount: 0, unreadAnnouncements: 0, markAllRead: () => {}, markItemRead: () => {}, markAnnouncementsRead: () => {}, setInboxRead: () => {}, removeInboxItem: () => {} };
    }
    const { baseline, read } = getAnnouncementState(uid);
    const unreadAnnouncements = announcements.filter(
      a => ms(a.createdAt) > baseline && !read.includes(a.id) && a.authorId !== uid,
    );

    const chatReadAt = getChatReadAt(uid, CHAT_ROOM);
    const unreadChat = chatMessages.filter(m => m.senderId !== uid && ms(m.createdAt) > chatReadAt);

    // Server timestamps can run slightly ahead of this device's clock.
    const latestChatMs = () => Math.max(Date.now(), ...chatMessages.map(m => ms(m.createdAt)));

    const items = [
      ...unreadAnnouncements.map(a => ({
        id: `announcement:${a.id}`,
        kind: 'announcement',
        icon: '📌',
        title: stripRichText(a.title || '') || 'New notice',
        body: stripRichText(a.details || '').slice(0, 160),
        time: ms(a.createdAt),
        path: '/home',
      })),
      ...(unreadChat.length ? [{
        id: `chat:${CHAT_ROOM}`,
        kind: 'chat',
        icon: '💬',
        title: 'Class Chat',
        body: `${unreadChat.length >= 50 ? '50+' : unreadChat.length} new message${unreadChat.length === 1 ? '' : 's'} · latest from ${unreadChat[0].senderName || 'a student'}`,
        time: ms(unreadChat[0].createdAt),
        path: '/class-chat',
      }] : []),
      // From the notifications service (live reminders, thread replies, admin alerts…).
      // Notices are already listed above, so their server copy isn't shown twice.
      ...inbox.filter(n => !n.read && !(n.data?.noticeId && announcements.some(a => a.id === n.data.noticeId))).map(n => ({
        id: `inbox:${n.id}`,
        kind: 'inbox',
        inboxId: n.id,
        icon: CATEGORY_ICON[n.category] || '🔔',
        title: n.title || 'Notification',
        body: n.body || '',
        time: ms(n.createdAt),
        path: toPath(n.link || '/home'),
      })),
    ].sort((a, b) => b.time - a.time);

    const setInboxRead = (ids, read = true) => {
      if (!ids.length) return;
      const batch = writeBatch(db);
      ids.forEach(id => batch.update(doc(db, 'notifications', uid, 'items', id), { read, readAt: read ? new Date() : null }));
      batch.commit().catch(err => console.error('Couldn’t update notifications', err));
    };
    const inboxFor = (noticeIds) => inbox.filter(n => !n.read && noticeIds.includes(n.data?.noticeId)).map(n => n.id);

    function markItemRead(item) {
      if (item.kind === 'announcement') {
        const id = item.id.slice('announcement:'.length);
        markAnnouncementsRead(uid, [id]);
        setInboxRead(inboxFor([id]));
      } else if (item.kind === 'chat') setChatReadAt(uid, CHAT_ROOM, latestChatMs());
      else if (item.kind === 'inbox') setInboxRead([item.inboxId]);
    }

    return {
      items,
      unreadCount: items.length,
      unreadAnnouncements: unreadAnnouncements.length,
      markItemRead,
      inbox,
      setInboxRead,
      removeInboxItem: (id) => deleteDoc(doc(db, 'notifications', uid, 'items', id)).catch(err => console.error('Couldn’t delete notification', err)),
      markAllRead: () => {
        markAnnouncementsRead(uid, announcements.map(a => a.id));
        setChatReadAt(uid, CHAT_ROOM, latestChatMs());
        setInboxRead(inbox.filter(n => !n.read).map(n => n.id));
      },
      markAnnouncementsRead: () => markAnnouncementsRead(uid, announcements.map(a => a.id)),
    };
    // `version` bumps whenever read state changes, forcing a recompute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, announcements, chatMessages, inbox, version]);

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}
