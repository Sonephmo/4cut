import { describePrompt, type PromptAsset, type PromptPart } from "./prompt";

// Leave the editable DOM to the browser so an active Korean IME stays intact.
export function readPrompt(editor:HTMLElement, assets:Map<string,PromptAsset>) {
  const parts:PromptPart[]=[];
  function visit(node:Node) {
    if (node.nodeType===Node.TEXT_NODE) {parts.push(node.textContent || "");return;}
    if (!(node instanceof HTMLElement))return;
    if (node.dataset.asset) {
      const asset=assets.get(node.dataset.asset);
      if(asset)parts.push(asset);
      return;
    }
    if(node.tagName==="BR" || (node!==editor && /^(DIV|P)$/.test(node.tagName) && parts.length))parts.push("\n");
    node.childNodes.forEach(visit);
  }
  visit(editor);
  const draft=describePrompt(parts);
  editor.querySelectorAll<HTMLElement>("[data-asset]").forEach(chip=>{
    const number=draft.labels.get(chip.dataset.asset!);
    const title=chip.querySelector("b");
    if(number && title && title.textContent!==number)title.textContent=number;
    const remove=chip.querySelector("button");
    if(remove)remove.setAttribute("aria-label",(number || "요소")+" 삭제");
  });
  return draft;
}

function token(node:Node) {
  return (node instanceof HTMLElement?node:node.parentElement)?.closest<HTMLElement>("[data-asset]");
}

export function promptRange(editor:HTMLElement, saved?:Range|null) {
  if(saved && editor.contains(saved.commonAncestorContainer) && !token(saved.startContainer))return saved.cloneRange();
  const end=document.createRange();
  end.selectNodeContents(editor);end.collapse(false);
  return end;
}

export function dropRange(editor:HTMLElement,x:number,y:number) {
  const doc=document as Document & {
    caretPositionFromPoint?:(x:number,y:number)=>{offsetNode:Node;offset:number}|null;
  };
  const point=doc.caretPositionFromPoint?.(x,y);
  let range:Range|null=null;
  if(point) {range=document.createRange();range.setStart(point.offsetNode,point.offset);range.collapse(true);}
  else range=document.caretRangeFromPoint?.(x,y) ?? null;
  const chip=document.elementFromPoint(x,y)?.closest<HTMLElement>("[data-asset]") ||
    (range && token(range.startContainer));
  if(chip && editor.contains(chip)){
    range=document.createRange();
    const rect=chip.getBoundingClientRect();
    if(x<rect.x+rect.width/2)range.setStartBefore(chip);
    else range.setStartAfter(chip);
    range.collapse(true);
  }
  return promptRange(editor,range);
}

export function setCaret(range:Range) {
  const selection=window.getSelection();
  selection?.removeAllRanges();selection?.addRange(range);
}

export function insertPromptPart(editor:HTMLElement, part:PromptAsset|string, saved:Range|null) {
  const range=promptRange(editor,saved);
  range.deleteContents();
  const image=typeof part!=="string" && part.type!=="text";
  const trailing=document.createTextNode(typeof part==="string" ? part : image ? "\u200b" : "“"+part.src+"”");
  const fragment=document.createDocumentFragment();
  if(image) {
    const chip=document.createElement("span");
    chip.contentEditable="false";chip.className="ai-token";chip.dataset.asset=part.id;
    const img=document.createElement("img");
    img.src=part.src;img.alt=part.label;img.draggable=false;
    const close=document.createElement("button");
    close.type="button";close.textContent="×";
    chip.append(img,document.createElement("b"),close);
    fragment.append(chip);
  }
  fragment.append(trailing);
  range.insertNode(fragment);
  range.setStart(trailing,trailing.length);range.collapse(true);
  editor.focus({preventScroll:true});
  setCaret(range);
  const rect=range.getBoundingClientRect(), box=editor.getBoundingClientRect();
  if(rect.height && rect.bottom>box.bottom-6)editor.scrollTop+=rect.bottom-box.bottom+10;
  return range;
}

export function deleteChip(chip:HTMLElement) {
  const range=document.createRange();
  range.setStartBefore(chip);range.collapse(true);
  chip.remove();
  setCaret(range);
  return range;
}

// Chrome leaves a zero-width caret stop after each chip. Backspace removes
// the chip in one gesture even when the keyboard reports only beforeinput.
export function backspaceChip(editor:HTMLElement) {
  const selection=window.getSelection();
  if(!selection?.rangeCount || !selection.isCollapsed)return;
  const range=selection.getRangeAt(0);
  let node:Node|null=range.startContainer;
  if(!editor.contains(node))return;
  if(node.nodeType===Node.TEXT_NODE) {
    if(node.textContent?.slice(0,range.startOffset).replace(/\u200b/g,""))return;
    node=node.previousSibling;
  } else node=node.childNodes[range.startOffset-1];
  while(node?.nodeType===Node.TEXT_NODE && !node.textContent?.replace(/\u200b/g,""))node=node.previousSibling;
  if(node instanceof HTMLElement && node.dataset.asset)return node;
}
