// Élan Admin → Data: everything that can be deleted, and exactly what each option includes.
// Shared by the admin page (what it shows) and the `data` Netlify function (what it deletes).
// Pure data — no Firebase.

export const DATA_GROUPS = [
  { id: 'notifications', label: 'Notifications' },
  { id: 'chat', label: 'Chats' },
  { id: 'people', label: 'People & sign-ups' },
  { id: 'billing', label: 'Billing' },
  { id: 'live', label: 'Live classes & videos' },
  { id: 'content', label: 'Notices, popups & feedback' },
];

export const DATA_SETS = [
  // ── notifications ─────────────────────────────────────────────────────────
  { id: 'notification-inbox', group: 'notifications', label: 'Delete all notifications',
    includes: ['Every item in everyone’s 🔔 Notifications list (announcements, mentions, reminders, admin alerts)'] },
  { id: 'chat-notifications', group: 'notifications', label: 'Delete all Class Chat notifications',
    includes: ['Mention and thread-reply items in everyone’s notifications', 'Class Chat entries in the delivery history'] },
  { id: 'notification-history', group: 'notifications', label: 'Delete notification history',
    includes: ['Delivery history (Admin → Notifications → History)', 'Pushes waiting to be sent'] },
  { id: 'notification-devices', group: 'notifications', label: 'Delete push sign-ups',
    includes: ['Every phone and computer that turned on notifications'],
    warning: 'Everyone will have to press “Turn on notifications” again to get pushes.' },

  // ── class chat ────────────────────────────────────────────────────────────
  { id: 'chat-messages', group: 'chat', label: 'Delete all Class Chat messages',
    includes: ['Every message, including pinned ones (so the Board empties too)', 'Files and photos sent in the chat (removed from storage)', 'Reactions, seen counts and “typing…”', 'Saved messages'] },
  { id: 'chat-threads', group: 'chat', label: 'Delete all threads',
    includes: ['Every thread and all replies'] },
  { id: 'chat-shared', group: 'chat', label: 'Delete everything in Shared',
    includes: ['Every shared link and file (files removed from storage)'] },
  { id: 'chat-board', group: 'chat', label: 'Clear the Board',
    includes: ['Unpins every message', 'Removes the “📌 … pinned a message” lines'], keeps: ['The messages themselves'] },

  { id: 'scheduled-notifications', group: 'chat', label: 'Delete scheduled and saved notifications',
    includes: ['Notifications waiting to be sent', 'Saved notification templates'], keeps: ['Delivery history'] },
  { id: 'teacher-chats', group: 'chat', label: 'Delete all Teacher Chat conversations',
    includes: ['Every private student–teacher message (files removed from storage)', 'Teacher Chat notifications'], keeps: ['Which admin is the teacher'] },

  // ── people ────────────────────────────────────────────────────────────────
  { id: 'members', group: 'people', label: 'Remove all users',
    includes: ['Every non-admin account — they can’t sign in any more', 'Their profiles, session balances and billing records', 'Their notification settings, inbox and devices', 'Their live-class notes and “active now” status'],
    keeps: ['Admin accounts (including yours)', 'Messages they wrote (still shown with their name)', 'Payment history (delete it separately)'],
    warning: 'People will need a new invitation to come back.' },
  { id: 'access-requests', group: 'people', label: 'Delete access requests & join links',
    includes: ['All access requests (pending, approved and denied)', 'All join links — any not used yet stop working'] },
  { id: 'absences', group: 'people', label: 'Delete “Can’t make it” notes',
    includes: ['Every “can’t make it” a member has sent'] },

  // ── billing ───────────────────────────────────────────────────────────────
  { id: 'plans', group: 'billing', label: 'Delete all plans',
    includes: ['Every session pack and subscription plan (online and studio)'], keeps: ['What members already bought'] },
  { id: 'payments', group: 'billing', label: 'Delete payments & session balances',
    includes: ['Every payment record', 'Every member’s session balance, subscription and saved-card details', 'Session usage history'],
    warning: 'Online members will have 0 sessions afterwards.' },

  // ── live & videos ─────────────────────────────────────────────────────────
  { id: 'recordings', group: 'live', label: 'Delete all recordings',
    includes: ['Every live-class recording, including merged ones (files removed from storage)', 'Recordings published to the video library'], keeps: ['A recording that’s still recording right now'] },
  { id: 'live-classes', group: 'live', label: 'Delete live class history',
    includes: ['Every live class, past and scheduled', 'Attendance, chat, questions, polls, feedback and stats from them', 'Live activity log and stream health history'], keeps: ['A class that’s live right now', 'Recordings (delete them separately)'] },
  { id: 'videos', group: 'live', label: 'Delete the video library',
    includes: ['Every video and its thumbnail (uploaded files removed from storage)', 'Watch stats for those videos'],
    keeps: ['Recordings — published ones go back to “ready to review”'] },
  { id: 'video-stats', group: 'live', label: 'Delete video watch stats',
    includes: ['Who watched what and for how long'], keeps: ['The videos'] },

  // ── content ───────────────────────────────────────────────────────────────
  { id: 'notices', group: 'content', label: 'Delete all notices',
    includes: ['Every notice and announcement on Home', 'Answers people sent through notices'] },
  { id: 'popups', group: 'content', label: 'Delete all popups',
    includes: ['Every popup', 'Answers people sent through popups', 'View and click stats'] },
  { id: 'feedback', group: 'content', label: 'Delete feedback & requests',
    includes: ['Bug reports and suggestions (with their comments)', 'Contact form messages', 'Class change and account removal requests'] },
];

export const DATA_SET_IDS = DATA_SETS.map(d => d.id);
export const dataSet = (id) => DATA_SETS.find(d => d.id === id);

/** "Delete everything" runs these, in this order. */
export const EVERYTHING = ['chat-messages', 'chat-threads', 'chat-shared', 'teacher-chats', 'scheduled-notifications', 'notification-inbox', 'notification-history', 'notification-devices',
  'absences', 'access-requests', 'payments', 'plans', 'recordings', 'videos', 'video-stats', 'live-classes', 'notices', 'popups', 'feedback', 'members'];
export const EVERYTHING_KEEPS = ['Admin accounts (including yours)', 'All settings (registration, billing, live, notifications, popups)', 'Instructor profiles'];

export const CONFIRM_ONE = 'DELETE';
export const CONFIRM_ALL = 'DELETE EVERYTHING';
