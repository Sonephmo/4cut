import { createHmac, timingSafeEqual } from 'node:crypto';

const endpoint = 'https://naverapihub.apigw.ntruss.com/search/v1/';
const pageSize = 20;
const lastPage = 50;
const lifetime = 10 * 60 * 1000;

function credential(value) {
  return typeof value === 'string' && /^[!-~]+$/.test(value.trim()) ? value.trim() : '';
}

function webURL(value) {
  if (typeof value !== 'string' || value.length > 8192 || !/^https?:\/\//i.test(value) ||
      /[\x00-\x1f\x7f\\]/.test(value) || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.username || url.password || url.port ? null : url;
}

// Bind the exact original link to a short-lived selection. The image reader
// still has to check the public network destination and file type separately.
function sign(link, expires, secret) {
  return createHmac('sha256', secret).update('haesol/naver/image/v1\n' + expires + '\n' + link).digest();
}

export function verifyNaverTicket(link, ticket, clientSecret) {
  const secret = credential(clientSecret);
  if (!secret || typeof ticket !== 'string' || !/^\d{13}\.[0-9a-f]{64}$/.test(ticket) ||
      webURL(link)?.protocol !== 'https:') return false;
  const [expires, mac] = ticket.split('.');
  const now = Date.now();
  if (+expires <= now || +expires > now + lifetime) return false;
  return timingSafeEqual(sign(link, expires, secret), Buffer.from(mac, 'hex'));
}

export function createNaverSearch({ clientId, clientSecret, fetchImpl = fetch } = {}) {
  const id = credential(clientId);
  const secret = credential(clientSecret);
  if (!id || !secret) return undefined;
  const headers = { 'X-NCP-APIGW-API-KEY-ID': id, 'X-NCP-APIGW-API-KEY': secret };

  async function request(path, params, signal) {
    const url = new URL(path, endpoint);
    url.search = new URLSearchParams({ ...params, format: 'json' });
    let response;
    try {
      response = await fetchImpl(url, { headers, signal, redirect: 'error', cache: 'no-store' });
      if (response.ok) return await response.json();
    } catch (error) {
      if (signal.aborted || error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new Error('NAVER_TIMEOUT');
      }
      throw new Error('NAVER_FAILED');
    }
    await response.body?.cancel().catch(() => {});
    if (response.status === 429) throw new Error('NAVER_LIMIT');
    if (response.status === 401 || response.status === 403) throw new Error('NAVER_CONFIG');
    throw new Error('NAVER_FAILED');
  }

  return async function search(input) {
    const query = typeof input?.query === 'string' ? input.query.trim() : '';
    const page = input?.page === undefined ? 1 : input.page;
    if (!query || query.length > 80 || /[\x00-\x1f\x7f]/.test(query) ||
        !Number.isInteger(page) || page < 1 || page > lastPage) throw new Error('NAVER_INVALID');

    // A missing or unrecognized verdict must never start an image search.
    const signal = AbortSignal.timeout(10_000);
    const verdict = await request('adult', { query }, signal);
    if (verdict?.adult === '1') throw new Error('NAVER_BLOCKED');
    if (verdict?.adult !== '0') throw new Error('NAVER_FAILED');
    const start = (page - 1) * pageSize + 1;
    const data = await request('image', { query, start, display: pageSize, sort: 'sim', filter: 'all' }, signal);
    if (!Array.isArray(data?.items) || data.items.length > pageSize ||
        !Number.isSafeInteger(data.total) || data.total < 0) throw new Error('NAVER_FAILED');

    const expires = Date.now() + lifetime;
    const items = data.items.map(item => {
      const { title, link, thumbnail } = item ?? {};
      const source = webURL(link);
      const preview = webURL(thumbnail);
      if (typeof title !== 'string' || title.length > 4096 || !source ||
          preview?.protocol !== 'https:' || !preview.hostname.endsWith('.pstatic.net')) {
        throw new Error('NAVER_FAILED');
      }
      const ticket = source.protocol === 'https:' ? expires + '.' + sign(link, expires, secret).toString('hex') : '';
      return { title, link, thumbnail, ticket };
    });
    return { items, more: page < lastPage && items.length === pageSize && data.total > start - 1 + items.length };
  };
}
