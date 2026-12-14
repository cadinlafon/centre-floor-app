// Run with:  npm run test:features
// Video links, publishing and chapters; the teacher's chat list; notice timing; chat upload limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatClock, parseChapters, parseYouTubeId, videoExtras, videoState } from '../src/features/videos/shared.js';
import { inThread, parseThreadId, sortStudents } from '../src/features/teacherChat/shared.js';
import { noticeState, visibleNotices } from '../src/features/messaging/notices.js';
import { chatUploadError, mediaTypeFor } from '../src/utils/chatFiles.js';

test('YouTube links of every usual shape, and nothing else', () => {
  const id = 'aqz-KE-bpKQ';
  for (const link of [id, `https://youtu.be/${id}?si=x`, `https://www.youtube.com/watch?v=${id}&t=3`, `youtube.com/shorts/${id}`, `https://m.youtube.com/live/${id}`, `https://www.youtube-nocookie.com/embed/${id}`]) assert.equal(parseYouTubeId(link), id, link);
  for (const link of ['', 'https://vimeo.com/123', 'https://youtube.com.evil.test/watch?v=aqz-KE-bpKQ', 'https://evil.test/aqz-KE-bpKQ', 'https://youtu.be/short', 'javascript:alert(1)']) assert.equal(parseYouTubeId(link), '', link);
});

test('video publishing state and tidied extras', () => {
  assert.equal(videoState({}), 'published');
  assert.equal(videoState({ draft: true }), 'draft');
  assert.equal(videoState({ publishAt: { seconds: Date.now() / 1000 + 60 } }), 'scheduled');
  assert.equal(videoState({ publishAt: { seconds: Date.now() / 1000 - 60 } }), 'published');
  const x = videoExtras({ level: 'Expert', pinned: 'yes', chapters: [{ t: '90', title: 'A' }, { title: 'no time' }], publishAt: 'nonsense' });
  assert.deepEqual([x.level, x.pinned, x.chapters, x.publishAt], ['', false, [{ t: 90, title: 'A' }], null]);
});

test('chapters', () => {
  assert.deepEqual(parseChapters('5:30 Main set\nnot a chapter\n0:00 - Warm up\n1:02:03 Stretch'), [{ t: 0, title: 'Warm up' }, { t: 330, title: 'Main set' }, { t: 3723, title: 'Stretch' }]);
  assert.equal(formatClock(3723), '1:02:03');
});

test('teacher’s list: unread on top (newest first), then by last message, never-messaged last', () => {
  const people = ['old', 'new', 'unreadOld', 'unreadNew', 'zed', 'amy'].map(uid => ({ uid, name: uid }));
  const th = (studentId, at, unread) => ({ teacherId: 't', studentId, lastMessageAt: at, lastSenderId: unread ? studentId : 't', teacherUnread: unread ? 1 : 0 });
  const rows = sortStudents(people, [th('old', 1), th('new', 100), th('unreadOld', 2, true), th('unreadNew', 50, true)]);
  assert.deepEqual(rows.map(r => r.uid), ['unreadNew', 'unreadOld', 'new', 'old', 'amy', 'zed']);
});

test('conversation ids', () => {
  assert.deepEqual(parseThreadId('t__s'), { teacherId: 't', studentId: 's' });
  for (const bad of ['', 't', 't__t', 'a__b__c', 't__a/b', '__s']) assert.equal(parseThreadId(bad), null, bad);
  assert.equal(inThread('t__s', 's'), true);
  assert.equal(inThread('t__s', 'x'), false);
});

test('notices wait for their publish time and drop off when they end', () => {
  const at = (ms) => ({ seconds: (Date.now() + ms) / 1000 });
  const list = [{ id: 'live' }, { id: 'later', publishAt: at(60_000) }, { id: 'gone', expiresAt: at(-60_000) }, { id: 'off', active: false }];
  assert.deepEqual(visibleNotices(list, { user: true }).map(n => n.id), ['live']);
  assert.deepEqual(list.map(n => noticeState(n)), ['live', 'scheduled', 'expired', 'off']);
});

test('class chat files: admins can send big videos; students keep the old limits', () => {
  const mb = 1024 * 1024;
  assert.equal(chatUploadError({ name: 'class.mp4', contentType: 'video/mp4', size: 300 * mb, isAdmin: true }), null);
  assert.ok(chatUploadError({ name: 'class.mp4', contentType: 'video/mp4', size: 300 * mb, isAdmin: false }));
  assert.ok(chatUploadError({ name: 'huge.mp4', contentType: 'video/mp4', size: 600 * mb, isAdmin: true }));
  assert.ok(chatUploadError({ name: 'page.html', contentType: 'text/html', size: 10, isAdmin: true }));
  assert.equal(mediaTypeFor('a.MOV'), 'video/quicktime');
  assert.equal(mediaTypeFor('a.html'), '');
});
