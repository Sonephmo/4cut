import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { createElement } from "react";
    export { renderToStaticMarkup } from "react-dom/server.browser";
    export { layer, keepAboveBackground } from "./src/self/art";
    export { posterize } from "./src/self/poster";
    export { CameraCapture } from "./src/self/CameraCapture";
    export { PhotoStrip } from "./src/self/PhotoTools";
  ` },
  bundle: true, write: false, format: "esm", jsx: "automatic",
  loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' },
});
const { createElement, renderToStaticMarkup, layer, keepAboveBackground, posterize, CameraCapture, PhotoStrip } =
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

test("photo picker targets every image in a mixed stack, including duplicates", () => {
  const layers = [
    layer("text","word"), layer("image","same"), layer("sticker","logo"),
    layer("image","same"), {...layer("image","found"), source:"naver"}
  ];
  const html = renderToStaticMarkup(createElement(PhotoStrip,{layers,selected:3,pick:()=>{}}));
  assert.equal(html.match(/<button/g)?.length, 3);
  assert.equal(html.match(/src="same"/g)?.length, 2);
  assert.match(html, /aria-pressed="true" aria-label="이미지 2"/);
  assert.match(html, /이미지 3 \(네이버\)/);
});

test("frame AI keeps photos separate in the footer and across openings", () => {
  const box = {w:32,h:32};
  const photo = layer("image","photo",32);
  assert.equal(keepAboveBackground(photo,box),true);
  assert.equal(keepAboveBackground({...photo,source:"naver"},box),true);
  assert.equal(keepAboveBackground({...photo,y:70},box),true);
  assert.equal(keepAboveBackground(layer("text","footer"),box),false);
  assert.equal(keepAboveBackground(layer("sticker","logo",32,50,100),box),true);
});

test("camera starts with silent inline video, a disabled shutter and a capture fallback", () => {
  const html = renderToStaticMarkup(createElement(CameraCapture,{close:()=>{},add:()=>{}}));
  assert.match(html, /<video[^>]*muted=""[^>]*playsInline=""/i);
  assert.match(html, /disabled="" aria-label="사진 찍기"/);
  assert.match(html, /type="file"[^>]*capture="user"/);
});

test("poster colors are deterministic and preserve the original alpha channel", () => {
  const pixels = Uint8ClampedArray.from({length:1024}, (_,i)=>Math.floor(i/4));
  const other = pixels.slice();
  const alpha = pixels.filter((v,i)=>i%4===3);
  posterize(pixels);
  posterize(other);
  assert.deepEqual(pixels,other);
  assert.deepEqual(pixels.filter((v,i)=>i%4===3),alpha);
  const palette = new Set();
  for(let i=4;i<pixels.length;i+=4)palette.add(pixels.slice(i,i+3).join(","));
  assert.ok(palette.size>1 && palette.size<=10);
});
