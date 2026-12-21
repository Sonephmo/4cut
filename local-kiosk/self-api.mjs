import { createHmac, timingSafeEqual } from 'node:crypto';
import { PNG } from './fal-runtime.bundle.mjs';
import { runSelfAI, SELF_MAX_BYTES, unpackSelfAIImages, validateBoothPng } from './self-ai.mjs';
import { boothPrompts } from './booth-prompts.mjs';
import { createNaverSearch, verifyNaverTicket } from './self-naver.mjs';
import { fetchPublicPhoto } from './self-photo.mjs';

const boothOrigin = 'https://haesol-4cut.vercel.app';

export function studioAddress(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.password || url.username) throw new Error('SELF_STUDIO_URL_INVALID');
  return url.origin + '/self/';
}

async function read(request, limit = SELF_MAX_BYTES) {
  if (+request.headers['content-length'] > limit) throw new Error('SIZE');
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > limit) throw new Error('SIZE');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

let mask;
export function photoMask() {
  if (mask) return mask;
  const data = Buffer.alloc(1148 * 1728 * 4, 255);
  for (const x of [10, 148]) {
    for (const [top, bottom] of [[9, 149], [158, 297]]) {
      for (let y = top * 4; y < bottom * 4; y++) {
        const i = (y * 1148 + x * 4) * 4;
        data.fill(Buffer.from([0,0,0,255]), i, i + 129 * 16);
      }
    }
  }
  mask = PNG.sync.write({ data, width:1148, height:1728 });
  return mask;
}

function allowed(password, body, hash) {
  if (hash) {
    if (!/^[a-f0-9]{64}$/.test(password || '') || !Number.isSafeInteger(body.time) ||
        Math.abs(Date.now() - body.time) > 60000 || !/^[a-f0-9]{64}$/.test(body.signature || '')) return false;
    const auth = createHmac('sha256', Buffer.from(password, 'hex'))
      .update(JSON.stringify([body.confirm, body.onlyId ?? null, body.time])).digest();
    return timingSafeEqual(auth, Buffer.from(body.signature, 'hex'));
  }
  const candidate = body.password;
  if (!password || typeof candidate !== 'string') return false;
  const a = Buffer.from(password), b = Buffer.from(candidate);
  return a.length === b.length && timingSafeEqual(a, b);
}

const failures = {
  SIZE: [413, '이미지가 너무 커요. 더 작은 이미지로 시도해 주세요.'],
  SELF_FRAME_INVALID: [400, '프레임 규격을 확인하고 사진 칸이 완전히 가려지지 않도록 장식을 옮겨 주세요.'],
  SELF_FRAME_NAME_INVALID: [400, '프레임 이름을 1~30자로 입력해 주세요.'],
  SELF_FRAME_FULL: [507, '게시판이 가득 찼어요. 운영자에게 알려 주세요.'],
  SELF_AI_INVALID_INPUT: [400, '이미지나 요청 문장을 다시 확인해 주세요.'],
  SELF_AI_RESULT_TOO_LARGE: [413, 'AI 결과가 너무 커요. 이미지를 단순하게 바꿔 보세요.'],
  SELF_AI_NOT_CONFIGURED: [503, '운영자가 AI를 열면 사용할 수 있어요.'],
  SELF_AI_CREDIT: [503, 'AI 이용 잔액이 부족해요. 운영자에게 알려 주세요. 기기에서 사진 효과는 계속 쓸 수 있어요.'],
  SELF_AI_TIMEOUT: [504, 'AI 응답 시간이 길어졌어요. 요청이 처리 중일 수 있어요.'],
  SELF_AI_FAILED: [502, 'AI가 이미지를 만들지 못했어요. 요청 내용을 확인해 주세요.'],
  SELF_AI_RESULT_INVALID: [502, 'AI 결과를 사용할 수 없어요. 이미지를 바꿔 보세요.'],
  SELF_AI_LIMIT: [429, '오늘 사용 가능한 AI 횟수를 모두 썼어요.'],
  NAVER_INVALID: [400, '검색어를 1~80자로 입력해 주세요.'],
  NAVER_BLOCKED: [400, '학생용 검색에서 사용할 수 없는 검색어예요. 다른 단어를 입력해 주세요.'],
  NAVER_FAILED: [502, '네이버 검색에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'],
  NAVER_LIMIT: [429, '검색 한도에 도달했어요. 잠시 후 다시 시도해 주세요.'],
  NAVER_TIMEOUT: [504, '검색 시간이 길어졌어요. 다시 검색해 주세요.'],
  NAVER_CONFIG: [503, '운영자가 네이버 검색 설정을 확인해야 해요.'],
  PHOTO_UNAVAILABLE: [502, '이 사이트에서는 원본을 불러올 수 없어요. 다른 사진을 골라 주세요.'],
  PHOTO_SIZE: [413, '원본이 너무 커요. 더 작은 사진을 골라 주세요.'],
  PHOTO_FORMAT: [415, 'JPG, PNG, WebP 이미지만 불러올 수 있어요.'],
};

export function naverConfig(env) {
  return {
    clientId: env.SELF_NAVER_CLIENT_ID?.trim(), clientSecret: env.SELF_NAVER_CLIENT_SECRET?.trim(),
    allowImport: env.SELF_NAVER_IMPORT === '1',
  };
}

export function createSelfApi({ store, password, hash = false, studioUrl = null, cloud = false, key, dailyLimit = 0,
  reserve, generate = runSelfAI, naver = {}, getPhoto = fetchPublicPhoto }) {
  const unlimited = dailyLimit === 'unlimited';
  const limit = Number(dailyLimit);
  const ai = Boolean(key?.trim() && (unlimited || (Number.isSafeInteger(limit) && limit > 0)));
  const search = !studioUrl && createNaverSearch(naver);
  const allowImport = naver.allowImport === true;
  const buckets = new Map();
  function take(id, limit, interval) {
    const now = Date.now();
    if (buckets.size > 2000) {
      for (const [k, value] of buckets) if (value.end <= now) buckets.delete(k);
      if (buckets.size > 2000) return false;
    }
    const b = buckets.get(id);
    if (!b || b.end <= now) { buckets.set(id, { count:1, end:now+interval }); return true; }
    return ++b.count <= limit;
  }

  return async function handle(request, response) {
    const { method, headers } = request;
    const params = new URL(request.url, 'http://localhost').searchParams;
    const action = params.get('action');
    const booth = action === 'booth';
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (cloud && method === 'GET' && !booth) response.setHeader('Access-Control-Allow-Origin', '*');
    function send(status, data) {
      response.statusCode = status;
      const image = Buffer.isBuffer(data);
      response.setHeader('Content-Type', image ? 'image/png' : 'application/json; charset=utf-8');
      response.end(image ? data : JSON.stringify(typeof data === 'string' ? {error:data} : data));
    }
    try {
      // Only the three booth transforms accept cross-origin writes. All studio
      // actions (including admin, publishing and free-form AI) stay same-origin.
      if (booth) {
        response.setHeader('Vary', 'Origin');
        if (!cloud || headers.origin !== boothOrigin) return send(403, '해솔네컷 촬영 화면에서 다시 시도해 주세요.');
        response.setHeader('Access-Control-Allow-Origin', boothOrigin);
        if (method === 'OPTIONS') {
          if (headers['access-control-request-method'] !== 'POST') return send(405, '지원하지 않는 요청이에요.');
          response.setHeader('Access-Control-Allow-Methods', 'POST');
          response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Self-Request');
          response.statusCode = 204;
          return response.end();
        }
      }
      if (method === 'GET' && action === 'config') {
        return send(200, { studioUrl: cloud ? studioAddress('https://' + headers.host) : studioUrl, ai,
          naver: search ? (allowImport ? 'import' : 'view') : undefined });
      }
      if (!store || (studioUrl && !cloud)) return send(503, '온라인 게시판에 연결해 주세요.');
      if (method === 'GET' && action === 'admin-time') return send(200, { signed:hash, time:Date.now() });
      if (method === 'GET' && action === 'list') {
        return send(200, await store.list((params.get('q') || '').slice(0,100), Number(params.get('page'))));
      }
      if (method === 'GET' && (action === 'thumb' || action === 'frame')) {
        const id = params.get('id') || '';
        const bytes = /^[a-f0-9-]{36}$/.test(id) && await store.lookup(id, action === 'thumb');
        return bytes ? send(200, bytes) : send(404, '프레임이 없어요. 게시판을 새로고침해 주세요.');
      }
      if (method !== 'POST') return send(404, '지원하지 않는 요청이에요.');
      if (headers['x-self-request'] !== '1' || (cloud && !booth && headers.origin !== 'https://' + headers.host)) {
        return send(403, '셀프 프레임 사이트에서 다시 시도해 주세요.');
      }
      const ip = cloud ? headers['x-vercel-forwarded-for'] || headers['x-real-ip'] || 'public' : 'local';
      if (action === 'naver' || action === 'naver-photo') {
        if (!search) throw new Error('NAVER_CONFIG');
        if (headers['content-type']?.split(';')[0] !== 'application/json') return send(415, '잘못된 요청이에요.');
        if (!take(action+ip, action === 'naver' ? 20 : 12, 60000)) throw new Error('NAVER_LIMIT');
        const body = JSON.parse((await read(request, action === 'naver' ? 1024 : 12288)).toString('utf8'));
        if (!body || Array.isArray(body) || typeof body !== 'object') return send(400, '잘못된 요청이에요.');
        if (action === 'naver') {
          const page = await search({ query: body.query, page: body.page });
          if (!allowImport) for (const item of page.items) delete item.ticket;
          return send(200, page);
        }
        if (!allowImport || !verifyNaverTicket(body.link, body.ticket, naver.clientSecret))
          return send(403, '사진을 불러오려면 다시 검색해 주세요.');
        // Some Naver News results still advertise HTTP. Keep the original
        // search URL and ticket intact, but only ever request the TLS version.
        const photo = new URL(body.link);
        photo.protocol = 'https:';
        const { bytes, type } = await getPhoto(photo.href);
        response.setHeader('Content-Type', type);
        response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        return response.end(bytes);
      }
      if (action === 'clear') {
        if (!take('admin'+ip, 6, 60000)) return send(429, '1분 뒤 다시 시도해 주세요.');
        const body = JSON.parse((await read(request, 2048)).toString('utf8'));
        const bulk = body.confirm === 'CLEAR_SELF_FRAMES' && body.onlyId === undefined;
        const single = body.confirm === 'DELETE_ONE_FRAME' && typeof body.onlyId === 'string' && /^[a-f0-9-]{36}$/.test(body.onlyId);
        if ((!bulk && !single) || !allowed(password, body, hash))
          return send(403, '운영자 비밀번호를 확인해 주세요.');
        return send(200, { count: await store.clear(body.onlyId) });
      }
      const packed = action === 'ai' && headers['content-type'] === 'application/octet-stream';
      if (!packed && headers['content-type'] !== 'image/png') return send(415, 'PNG 파일만 올릴 수 있어요.');
      if (action === 'save') {
        if (!take('save'+ip, 45, 60000)) return send(429, '잠시 후 다시 저장해 주세요.');
        if (cloud && !password) return send(503, '게시판 운영자 설정을 확인해 주세요.');
        const name = decodeURIComponent(headers['x-self-name'] || '');
        return send(201, await store.save(await read(request), name));
      }
      if (action === 'ai' || booth) {
        if (!ai) return send(503, '운영자가 AI 사용을 열면 이용할 수 있어요.');
        const style = params.get('style');
        if (booth && (!Object.hasOwn(boothPrompts, style) || params.getAll('style').length !== 1 ||
            headers['x-self-prompt'] !== undefined || params.has('kind')))
          return send(400, '촬영 프레임을 다시 골라 주세요.');
        const kind = booth ? 'image' : params.get('kind');
        const prompt = booth ? boothPrompts[style] : decodeURIComponent(headers['x-self-prompt'] || '').trim();
        if (!['image','frame'].includes(kind) || !prompt || (!booth && prompt.length > 400))
          return send(400, '편집할 대상과 400자 이내의 요청 문장을 확인해 주세요.');
        const body = await read(request);
        if (booth) validateBoothPng(body);
        const images = packed ? unpackSelfAIImages(body) : { image: body };
        if (!take('ai'+ip, 10, 60000)) return send(429, '1분 뒤 다시 시도해 주세요.');
        if (!unlimited) {
          const day = new Date().toISOString().slice(0,10);
          if (reserve) await reserve(day, limit);
          else if (!take('daily'+day, limit, 86400000)) throw new Error('SELF_AI_LIMIT');
        }
        const result = await generate({ kind, prompt, ...images, key, ...(booth ? { booth:true } : {}),
          mask:kind === 'frame' ? photoMask() : undefined });
        return send(200, result);
      }
      return send(404, '지원하지 않는 요청이에요.');
    } catch (error) {
      if (error instanceof URIError || error instanceof SyntaxError) return send(400, '요청 형식을 확인해 주세요.');
      const [status, message] = failures[error.message] || [503,'서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'];
      return send(status, message);
    }
  };
}
