// Run with:  npm run test:chat
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignHandles, findUrls, handleFromName, isActive, mentionedHandles, tokenize, validHandle } from '../src/features/chat/text.js';

test('links: http(s) and www., trailing punctuation dropped, brackets kept when they belong', () => {
  assert.deepEqual(findUrls('see https://example.com/a?b=1, and www.youtube.com/watch?v=x.'), ['https://example.com/a?b=1', 'https://www.youtube.com/watch?v=x']);
  assert.deepEqual(findUrls('(https://en.wikipedia.org/wiki/Foo_(bar))'), ['https://en.wikipedia.org/wiki/Foo_(bar)']);
  assert.deepEqual(findUrls('no links here, just a.b and mail@x.com'), []);
  assert.deepEqual(findUrls('javascript:alert(1) ftp://x.com'), []);
});

test('tokenize: text, links and only real @mentions; never a mention inside a link or an email', () => {
  const parts = tokenize('Hi @jordyn and @nobody — https://x.co/@jordyn ok, mail a@jordyn.com', new Set(['jordyn']));
  assert.deepEqual(parts.filter(p => p.type !== 'text').map(p => [p.type, p.value]), [['mention', '@jordyn'], ['link', 'https://x.co/@jordyn']]);
  assert.equal(parts.map(p => p.value).join(''), 'Hi @jordyn and @nobody — https://x.co/@jordyn ok, mail a@jordyn.com');
  assert.deepEqual(mentionedHandles('@Sam. hello @sam @ana_b'), ['sam', 'ana_b']);
});

test('handles: no spaces, unique, existing ones kept, oldest wins', () => {
  assert.equal(handleFromName('Jordyn La Fon'), 'jordynlafon');
  assert.equal(handleFromName('Zoë Ñúñez'), 'zoenunez');
  assert.equal(handleFromName('李'), 'member');
  const h = assignHandles([{ id: 'a', name: 'Sam Lee', handle: 'samlee' }, { id: 'b', name: 'Sam Lee' }, { id: 'c', name: 'Sam  Lee' }, { id: 'd', name: 'X', handle: 'samlee' }]);
  assert.deepEqual(h, { a: 'samlee', b: 'samlee2', c: 'samlee3', d: 'member' + 'x' });
  assert.ok(Object.values(h).every(validHandle));
  assert.equal(validHandle('has space'), false);
});

test('presence: active only when recently in front', () => {
  const now = 1_000_000_000;
  assert.equal(isActive({ state: 'active', at: now - 30_000 }, now), true);
  assert.equal(isActive({ state: 'active', at: now - 10 * 60_000 }, now), false);
  assert.equal(isActive({ state: 'away', at: now }, now), false);
  assert.equal(isActive(null, now), false);
});
