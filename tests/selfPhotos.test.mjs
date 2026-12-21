import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export { createElement } from "react";
    export { renderToStaticMarkup } from "react-dom/server.browser";
    export { layer, keepAboveBackground, hit, layerOrder, moveLayer } from "./src/self/art";
    export { posterize } from "./src/self/poster";
    export { CameraCapture } from "./src/self/CameraCapture";
    export { PhotoStrip } from "./src/self/PhotoTools";
  ` },
  bundle: true, write: false, format: "esm", jsx: "automatic",
  loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' },
});
const { createElement, renderToStaticMarkup, layer, keepAboveBackground, hit, layerOrder, moveLayer, posterize, CameraCapture, PhotoStrip } =
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

test("paint order crosses the camera layer without changing photo or prompt indices", () => {
  const original = [layer("image","first"),layer("text","second"),layer("sticker","third")];
  assert.deepEqual(layerOrder(original), ["photos",0,1,2]);
  assert.equal(moveLayer(original,2,1),original);
  const middle = moveLayer(original,2,-1);
  assert.deepEqual(layerOrder(middle), ["photos",0,2,1]);
  const behind = moveLayer(middle,2,"acrossPhotos");
  assert.deepEqual(layerOrder(behind), [2,"photos",0,1]);
  assert.equal(moveLayer(behind,2,-1),behind);
  assert.deepEqual(layerOrder(moveLayer(behind,2,1)),["photos",2,0,1]);
  assert.deepEqual(layerOrder(moveLayer(behind,0,-1)),[2,0,"photos",1]);
  assert.deepEqual(layerOrder(moveLayer(behind,2,"acrossPhotos")),["photos",2,0,1]);
  assert.deepEqual(behind.map(l=>l.value),["first","second","third"]);
  assert.deepEqual(layerOrder(original),["photos",0,1,2]);
  assert.deepEqual(layerOrder([...JSON.parse(JSON.stringify(behind)),layer("image","new")]),[2,"photos",0,1,3]);
  assert.deepEqual(layerOrder(behind.filter(l=>l.kind!=="image")),[1,"photos",0]);
});

test("a hidden decoration is selectable at visible margins or draggable after explicit selection", () => {
  const box={w:80,h:80};
  const item=layer("sticker","star",80,10,50);
  const [back]=moveLayer([item],0,-1);
  assert.equal(hit(item,box,25,50),true);
  assert.equal(hit(back,box,25,50),false);
  assert.equal(hit(back,box,25,50,true),true);
  assert.equal(hit(back,box,5,50),true);
  assert.equal(keepAboveBackground({...back,y:365},box),true);
  assert.deepEqual(layerOrder(moveLayer([back],0,1)),["photos",0]);
});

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
