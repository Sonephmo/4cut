import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { renderToStaticMarkup } from "react-dom/server";
import { readdir, readFile } from "node:fs/promises";

// Exercise the production TypeScript rules without starting a camera or a web server.
const { outputFiles } = await build({
  entryPoints: ["src/shared/flow.ts"], bundle: true, write: false, format: "esm",
});
const flow = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

test("only the five active frames are offered", () => {
  assert.deepEqual(flow.MODES.map(mode => mode.theme), ["haesol", "basic", "bio", "forest", "chiikawa"]);
  for (const retired of ["designed_ai", "designed_경영", "pocheon_1", "homecoming_1"])
    assert.throws(() => flow.initialStep(retired));
});

test("Haesol and Forest go directly to quantity and back to home", () => {
  for (const id of ["designed_001", "ac_동숲"]) {
    assert.equal(flow.initialStep(id), "QUANTITY");
    assert.equal(flow.previousFromQuantity(id), "MAIN");
  }
});

test("back from quantity returns to the active color or character picker", () => {
  for (const id of ["basic_black", "basic_white", "bh_bio_black", "bh_bio_pink"])
    assert.equal(flow.previousFromQuantity(id), "FRAME_CONFIRM");
  assert.equal(flow.previousFromQuantity("chiikawa"), "CHIIKAWA_STYLE_SELECT");
});

test("runtime assets contain all stickers and no retired categories", async () => {
  const root = "public/design-assets";
  const files = await readdir(root);
  for (const name of ["pocheon", "homecoming", "designed-frame", "frame-icons"])
    assert.equal(files.includes(name), false);
  const manifest = JSON.parse(await readFile("design/optimized-haesol/manifest.json", "utf8"));
  assert.equal(manifest.length, 35);
  assert.deepEqual((await readdir(root + "/haesol")).sort(), manifest.map(i => i.file).sort());
});

test("menu examples do not fill any real or empty photo slots", async () => {
  const { outputFiles } = await build({
    entryPoints: ["src/FramePreview.tsx"], bundle: true, write: false, format: "esm",
    jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  });
  const { FramePreview } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  for (const frameId of ["basic_black", "basic_white", "bh_bio_pink", "bh_bio_black"]) {
    const markup = props => renderToStaticMarkup(FramePreview({ frameId, ...props }));
    const example = markup({ sampleSheet: "/studio-sample.png" });
    assert.equal(example.match(/studio-sample.png/g)?.length, 4);
    assert.doesNotMatch(markup({}), /studio-sample/);
    const selected = markup({ selectedShots: [{ previewUrl: "blob:my-shot" }] });
    assert.match(selected, /blob:my-shot/);
    assert.doesNotMatch(selected, /studio-sample/);
  }
});
