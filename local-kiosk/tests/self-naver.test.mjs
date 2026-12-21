import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNaverSearch, verifyNaverTicket } from '../self-naver.mjs';

const clientId = 'test-id';
const clientSecret = 'test-secret';
const query = '하츠투하츠 이안';
const allowed = { adult: '0' };
const result = {
  title: '이안 &amp; 멤버들', link: 'https://photos.example/a.png?album=1&n=2',
  thumbnail: 'https://search.pstatic.net/common/?src=example',
};

function fixture(...replies) {
  const calls = [];
  const search = createNaverSearch({ clientId, clientSecret, fetchImpl: async (url, init) => {
    calls.push({ url, init });
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply instanceof Response ? reply : Response.json(reply);
  } });
  return { calls, search };
}

test('Naver search stays disabled without both server keys', () => {
  assert.equal(createNaverSearch(), undefined);
  assert.equal(createNaverSearch({ clientId, clientSecret: '  ' }), undefined);
  assert.equal(createNaverSearch({ clientSecret }), undefined);
});

test('screen the query, then request the correct page in order without caching or exposing credentials', async () => {
  const http = { ...result, title: '다른 사진', link: 'http://photos.example/b.jpg' };
  const items = [result, http, ...Array(18).fill(result)];
  const { calls, search } = fixture(allowed, { items, total: 41 });
  const page = await search({ query: '  ' + query + '  ', page: 2 });
  assert.deepEqual(calls.map(c => c.url.pathname), ['/search/v1/adult', '/search/v1/image']);
  for (const { url, init } of calls) {
    assert.equal(url.origin, 'https://naverapihub.apigw.ntruss.com');
    assert.equal(init.headers['X-NCP-APIGW-API-KEY-ID'], clientId);
    assert.equal(init.headers['X-NCP-APIGW-API-KEY'], clientSecret);
    assert.equal(init.cache, 'no-store');
    assert.equal(init.redirect, 'error');
    assert.equal(init.signal, calls[0].init.signal);
    assert.equal(url.searchParams.get('query'), query);
    assert.equal(url.searchParams.get('format'), 'json');
    assert.ok(!url.href.includes(clientSecret));
  }
  assert.deepEqual(Object.fromEntries(calls[1].url.searchParams), {
    query, start: '21', display: '20', sort: 'sim', filter: 'all', format: 'json',
  });
  assert.equal(page.more, true);
  assert.deepEqual(page.items.map(({ ticket, ...rest }) => rest), items);
  assert.ok(verifyNaverTicket(http.link, page.items[1].ticket, clientSecret));
  assert.equal(verifyNaverTicket(http.link.replace('http:', 'https:'), page.items[1].ticket, clientSecret), false);
  assert.ok(!JSON.stringify(page).includes(clientSecret));
});

test('tickets are bound to the exact HTTPS link and expire after ten minutes', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { search } = fixture(allowed, { items: [result], total: 1 });
  const { items: [{ link, ticket }] } = await search({ query });
  assert.ok(verifyNaverTicket(link, ticket, clientSecret));
  for (const other of [link + '#', link.toUpperCase(), link.replace('https:', 'http:'), null]) {
    assert.equal(verifyNaverTicket(other, ticket, clientSecret), false);
  }
  for (const bad of [null, '', {}, ticket + 'x', ticket.slice(0, -1) + (ticket.endsWith('0') ? '1' : '0')]) {
    assert.equal(verifyNaverTicket(link, bad, clientSecret), false);
  }
  assert.equal(verifyNaverTicket(link, ticket, 'other-secret'), false);
  t.mock.timers.tick(600_000);
  assert.equal(verifyNaverTicket(link, ticket, clientSecret), false);
});

test('invalid queries and out-of-range pages do not call Naver', async () => {
  const { calls, search } = fixture();
  for (const input of [null, {}, { query: ' ' }, { query: '가'.repeat(81) }, { query: 'a\nb' },
    ...[null, 0, 1.5, '1', 51].map(page => ({ query, page }))]) {
    await assert.rejects(search(input), { message: 'NAVER_INVALID' });
  }
  assert.equal(calls.length, 0);
});

test('adult, unknown, malformed and failed verdicts never start the image request', async () => {
  for (const [reply, code] of [
    [{ adult: '1' }, 'NAVER_BLOCKED'], [{}, 'NAVER_FAILED'], [{ adult: 0 }, 'NAVER_FAILED'],
    [new Response('<html>'), 'NAVER_FAILED'], [new Response('', {status: 403}), 'NAVER_CONFIG'],
    [new Response('', {status: 429}), 'NAVER_LIMIT'], [new Error(clientSecret), 'NAVER_FAILED'],
    [new DOMException(clientSecret, 'TimeoutError'), 'NAVER_TIMEOUT'],
  ]) {
    const { search, calls } = fixture(reply);
    await assert.rejects(search({ query }), { message: code });
    assert.equal(calls.length, 1);
  }
});

test('reject invalid image data, unsafe links and unrelated thumbnail hosts', async () => {
  for (const entry of [null, {}, { ...result, link: 'javascript:alert(1)' },
    { ...result, link: 'https://user@example.org' }, { ...result, thumbnail: 'https://notpstatic.net/a' },
    { ...result, thumbnail: 'http://search.pstatic.net/a' }]) {
    const { search } = fixture(allowed, { items: [entry], total: 1 });
    await assert.rejects(search({ query }), { message: 'NAVER_FAILED' });
  }
});

test('stop after empty, exact last, or final supported page', async () => {
  for (const [page, total] of [[1, 0], [2, 40], [50, 20000]]) {
    const items = Array(total ? 20 : 0).fill(result);
    const { search } = fixture(allowed, { items, total });
    assert.equal((await search({ query, page })).more, false);
  }
});
