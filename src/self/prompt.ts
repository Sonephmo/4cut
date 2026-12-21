import type { Layer } from "./art";

export type PromptAsset = {
  id:string; label:string; src:string; type:"original"|"reference"|"text"|"local";
};
export const referenceLimit = 5;
export const promptLimit = 400;
export function promptAssets(layers:Layer[], target:number, uploads:string[]):PromptAsset[] {
  const photos:PromptAsset[] = [];
  let image=0, sticker=0;
  layers.forEach((l,i)=>{
    if(l.kind==="text" && !l.value.trim())return;
    const original=i===target && l.kind==="image" && !l.source;
    const type=l.source ? "local" : original ? "original" : l.kind==="text" ? "text" : "reference";
    const label=l.kind==="image" ? "사진 "+(++image) : l.kind==="sticker" ? "스티커 "+(++sticker) : l.value;
    photos.push({id:"l"+i, type, label:original?"원본":label, src:l.value});
  });
  return [...uploads.map((src,i)=>({id:"u"+i, type:"reference" as const, label:"첨부 "+(i+1), src})),...photos];
}

export type PromptPart = string | PromptAsset;

// Number by position in the sentence. Using an asset twice costs one image input.
export function describePrompt(parts:PromptPart[]) {
  const references:string[]=[];
  const labels=new Map<string,string>();
  let words="",prompt="";
  for(const part of parts) {
    if(typeof part==="string") {
      const value=part.replace(/\u200b/g,"");
      words+=value;
      prompt+=value;
    } else if(part.type==="text") {
      prompt+="“"+part.src+"”";
    } else if(part.type==="original") {
      labels.set(part.id,"원본");
      prompt+="[원본]";
    } else if(part.type==="reference") {
      let index=references.indexOf(part.src);
      if(index<0)index=references.push(part.src)-1;
      labels.set(part.id,"참고 "+(index+1));
      prompt+="[참고 "+(index+1)+"]";
    }
  }
  const text=prompt.trim();
  const error=references.length>referenceLimit ? "참고 이미지는 한 번에 5장까지 넣을 수 있어요." :
    text.length>promptLimit ? "요청 문장을 400자 이내로 줄여 주세요." : "";
  return {text,references,labels,error,ready:!!words.trim() && !error};
}
