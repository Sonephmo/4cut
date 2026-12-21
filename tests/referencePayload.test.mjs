import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints:["src/self/api.ts"], bundle:true, write:false, format:"esm",
});
const { editAI } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const source = new Blob([Buffer.from([1,2,3])], {type:"image/png"});
const references = [5,4,3,2,1].map(id => "data:image/png;base64," + Buffer.from([id]).toString("base64"));

// Simulate incompressible 1024px images with distinct bytes per reference.
// A frame source must never enter the decoder.
function mockCanvas(t) {
  globalThis.Image = class {
    naturalWidth = 1024;
    naturalHeight = 1024;
    async decode() { this.id = this.src.startsWith("blob:") ? 6 : atob(this.src.split(",")[1]).charCodeAt(0); }
  };
  globalThis.document = { createElement() {
    let id;
    return {
      getContext() { return { drawImage(image) { id = image.id; } }; },
      toBlob(done,type) { done(new Blob([Buffer.alloc(this.width*this.height*4,id)], {type})); },
    };
  } };
  t.after(() => { delete globalThis.Image; delete globalThis.document; });
}

async function unpack(body) {
  assert.ok(body.size <= 4_350_000);
  const bytes = Buffer.from(await body.arrayBuffer()), parts = [];
  for (let i=0; i<bytes.length;) {
    const length = bytes.readUInt32BE(i);
    i += 4;
    assert.ok(length > 0 && length <= bytes.length - i);
    parts.push(bytes.subarray(i,i+length));
    i += length;
  }
  return parts;
}

test("plain edits post the unchanged PNG only on an explicit studio request", async t => {
  const post = t.mock.method(globalThis, "fetch", async () => new Response("ok"));
  await editAI("image", "웃는 표정", source);
  const [url,{headers,body}] = post.mock.calls[0].arguments;
  assert.equal(url, "/api/self?action=ai&kind=image");
  assert.equal(body, source);
  assert.equal(headers["X-Self-Request"], "1");
  assert.equal(headers["Content-Type"], "image/png");
  assert.equal(headers["X-Self-Consent"], undefined);
  assert.equal(decodeURIComponent(headers["X-Self-Prompt"]), "웃는 표정");
});

test("five references shrink to fit in prompt order after the unmodified frame", async t => {
  mockCanvas(t);
  const post = t.mock.method(globalThis, "fetch", async () => new Response("ok"));
  const prompt = "[참고 1]부터 [참고 5]까지 넣어 줘";
  await editAI("frame", prompt, source, references);
  assert.equal(post.mock.callCount(), 1);
  const [url,{headers,body}] = post.mock.calls[0].arguments;
  assert.equal(url, "/api/self?action=ai&kind=frame");
  assert.equal(headers["Content-Type"], "application/octet-stream");
  assert.equal(headers["X-Self-Consent"], undefined);
  assert.equal(headers["X-Self-Request"], "1");
  assert.equal(decodeURIComponent(headers["X-Self-Prompt"]), prompt);
  const [frame,...refs] = await unpack(body);
  assert.deepEqual(frame, Buffer.from(await source.arrayBuffer()));
  assert.deepEqual(refs.map(bytes => bytes[0]), [5,4,3,2,1]);
  assert.ok(refs.every(bytes => bytes.length < 768*768*4));
});

test("an edit that fits preserves the source photo and full reference detail", async t => {
  mockCanvas(t);
  const post = t.mock.method(globalThis, "fetch", async () => new Response("ok"));
  await editAI("image", "[참고 1]처럼", source, references.slice(0,1));
  const [photo,ref] = await unpack(post.mock.calls[0].arguments[1].body);
  assert.deepEqual(photo, Buffer.from(await source.arrayBuffer()));
  assert.equal(ref.length, 768*768*4);
});

test("near the request limit only a photo source can shrink", async t => {
  mockCanvas(t);
  const post = t.mock.method(globalThis, "fetch", async () => new Response("ok"));
  const large = new Blob([Buffer.alloc(4_340_000)]);
  await assert.rejects(editAI("frame", "편집", large, references), /용량/);
  await editAI("image", "편집", large, references);
  assert.equal(post.mock.callCount(), 1);
  const [photo,...refs] = await unpack(post.mock.calls[0].arguments[1].body);
  assert.equal(photo[0], 6);
  assert.ok(photo.length < large.size);
  assert.equal(refs.length, 5);
});

test("unsupported paths and more than five references are rejected before loading", async t => {
  const request = t.mock.method(globalThis, "fetch", async () => new Response("unexpected"));
  for (const src of ["https://example.org/photo.png","/design-assets/haesol/unknown.svg","data:image/svg+xml,a"]) {
    await assert.rejects(editAI("image","편집",source,[src]), /참고 이미지/);
  }
  await assert.rejects(editAI("image","편집",source,[...references,references[0]]), /5장/);
  assert.equal(request.mock.callCount(), 0);
});

test("an unavailable local sticker fails without posting or following a redirect", async t => {
  const request = t.mock.method(globalThis, "fetch", async () => new Response("", { status:404 }));
  const path = "/design-assets/haesol/AI_1.svg";
  await assert.rejects(editAI("image","편집",source,[path]), /참고 이미지/);
  assert.equal(request.mock.callCount(), 1);
  const [url,options] = request.mock.calls[0].arguments;
  assert.equal(url, path);
  assert.equal(options.mode, "same-origin");
  assert.equal(options.redirect, "error");
});
