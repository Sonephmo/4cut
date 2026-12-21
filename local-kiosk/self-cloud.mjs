import { put, get } from '@vercel/blob';
import { BlobFrameStore } from './self-blob.mjs';
import { createSelfApi, naverConfig } from './self-api.mjs';

// Claim a slot before submitting a paid job. Failed requests are not retried.
async function reserve(day, limit) {
  const path = 'self-ai/' + day + '.txt';
  for (let attempt = 0; attempt < 6; attempt++) {
    const before = await get(path, { access:'private', useCache:false });
    const count = before ? Number(await new Response(before.stream).text()) : 0;
    if (!Number.isSafeInteger(count) || count >= limit) throw new Error('SELF_AI_LIMIT');
    try {
      await put(path, String(count + 1), { access:'private', addRandomSuffix:false,
        ...(before ? { ifMatch: before.blob.etag } : { allowOverwrite:false }) });
      return;
    } catch (error) { if (attempt === 5) throw error; }
  }
}

export default createSelfApi({
  cloud:true, store:new BlobFrameStore(), hash:true, password:process.env.SELF_ADMIN_SHA256?.trim(),
  key:process.env.SELF_FAL_KEY, dailyLimit:Number(process.env.SELF_AI_LIMIT), reserve,
  naver:naverConfig(process.env),
});
