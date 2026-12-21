import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints:["src/self/prompt.ts"], bundle:true, write:false, format:"esm",
});
const {describePrompt,promptAssets}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));
const layers=[
  {kind:"image",value:"myPhoto"}, {kind:"image",value:"search",source:"naver"},
  {kind:"sticker",value:"mascot"}, {kind:"image",value:"hat"}, {kind:"text",value:"안녕"},
];

test("only referenced assets are numbered, in first occurrence order including duplicates",()=>{
  const [upload,original,search,mascot,hat]=promptAssets(layers,0,["unused"]);
  const a=describePrompt([original,"에 ",hat,"을 씌우고 ",mascot,"도 ",hat,"을 쓰게 해 줘"]);
  assert.equal(a.text,"[원본]에 [참고 1]을 씌우고 [참고 2]도 [참고 1]을 쓰게 해 줘");
  assert.deepEqual(a.references,["hat","mascot"]);
  assert.equal(a.ready,true);
  assert.equal(a.labels.has(upload.id),false);
  assert.equal(a.labels.has(search.id),false);
  const b=describePrompt([original,"에 ",mascot," 추가"]);
  assert.equal(b.labels.get(mascot.id),"참고 1");
});

test("a search photo can be the edit target without being sent twice as a reference",()=>{
  const [photo,search,sticker]=promptAssets(layers,1,[]);
  assert.equal(search.type,"original");
  const draft=describePrompt([search,"에 ",photo,"와 ",sticker,"를 넣어 줘"]);
  assert.equal(draft.text,"[원본]에 [참고 1]와 [참고 2]를 넣어 줘");
  assert.deepEqual(draft.references,["myPhoto","mascot"]);
});

test("image edits and frame designs include search references only when inserted",()=>{
  for(const target of [-1,0]){
    const [,search,sticker,,caption]=promptAssets(layers,target,[]);
    assert.equal(search.type,"reference");
    assert.equal(search.label,"네이버 사진 2");
    assert.deepEqual(describePrompt(["여기에 ",sticker," 넣기"]).references,["mascot"]);
    const draft=describePrompt(["\u200b",search,sticker,search,"에게 ",caption,"이라고 말해"]);
    assert.equal(draft.text,"[참고 1][참고 2][참고 1]에게 “안녕”이라고 말해");
    assert.deepEqual(draft.references,["search","mascot"]);
  }
});

test("requests need instructions, up to five different references and 400 characters",()=>{
  const assets=promptAssets([],-1,["1","2","3","4","5","6"]);
  assert.equal(describePrompt(assets.slice(0,4)).ready,false);
  assert.equal(describePrompt([...assets.slice(0,5),assets[0]," 추가"]).ready,true);
  assert.equal(describePrompt([...assets," 추가"]).ready,false);
  assert.equal(describePrompt(["한".repeat(400)]).ready,true);
  assert.equal(describePrompt([assets[0],"한".repeat(400)]).ready,false);
});
