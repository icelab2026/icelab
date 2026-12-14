import {connect, publish} from "./publisher.js";
import {repository, branch} from "./site-config.js";

const sections = ["新闻动态", "研究成果", "研究成员", "在研课题", "课程教学", "研讨会议", "工具资源", "关于我们", "工作简报", "实验室相册", "联系我们", "友情链接"];
const nouns = ["新闻", "成果", "成员", "课题", "课程", "会议", "资源", "介绍", "简报", "相册", "联系方式", "友情链接"];
const byId = id => document.getElementById(id);
const form = byId("form");
const frame = byId("page");
const dialog = byId("dialog");
const key = new URL(".", location.href).pathname;
const copy = value => structuredClone(value);
const hasChanges = () => !!draft && draft.workingHash !== draft.baseHash;

let db = null, revision = 0, draft = null, publishedRows = null;
let token = "", remoteConflict = false, storageWarning = "", mode = "edit";
let work = null, previewForm = false, frameReady = false, busy = false, previewTimer;
let route = {section:-1, sub:"", item:null}, beforeEdit = null;
let uncommitted = false;
const status = message => { byId("status").textContent = [message, storageWarning].filter(Boolean).join(" "); };
function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(label, fn, cls) {
  const node = element("button", label, cls);
  node.type = "button";
  node.addEventListener("click", fn);
  return node;
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]));
  return value;
}
async function digest(rows) {
  const bytes = new TextEncoder().encode(JSON.stringify(stable(rows)));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, b => b.toString(16).padStart(2, "0")).join("");
}
function openStore() {
  return new Promise((resolve,reject) => {
    const req = indexedDB.open("ice-lab-content-editor-v1",1);
    req.onupgradeneeded = () => req.result.createObjectStore("drafts");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("请关闭其他版本的编辑页后重试。"));
  });
}
function readStore() {
  if (!db) return Promise.resolve(null);
  return new Promise((resolve,reject) => {
    const req = db.transaction("drafts").objectStore("drafts").get(key);
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
}
function writeStore(next) {
  if (!db) return Promise.resolve();
  return new Promise((resolve,reject) => {
    const tx = db.transaction("drafts","readwrite"), store = tx.objectStore("drafts");
    let collision = false;
    const read = store.get(key);
    read.onsuccess = () => {
      if ((read.result?.revision || 0) !== revision) {collision=true;tx.abort();return;}
      store.put({...next, revision:revision+1}, key);
    };
    tx.oncomplete = () => {revision++;resolve();};
    tx.onabort = () => reject(new Error(collision
      ? "另一个标签页已更新草稿。请先复制当前未保存的内容，再刷新本页。"
      : "设备未能保存草稿。请检查浏览器存储空间，或减少照片数量。"));
  });
}
async function apply(next) {
  next.workingHash = await digest(next.rows);
  await writeStore(next);
  draft = next;
}
async function fetchSite() {
  const r = await fetch("./content/site.json",{cache:"no-store"});
  if (!r.ok) throw new Error("官网内容暂时无法读取，请刷新重试。");
  const rows = await r.json();
  if (!Array.isArray(rows)) throw new Error("官网内容格式异常。");
  return rows;
}
async function restoreCleanDraft(saved) {
  if (!publishedRows || saved.workingHash!==saved.baseHash) return saved;
  const hash=await digest(publishedRows);
  if (hash===saved.baseHash) return saved;
  if (saved.baseSha) {
    // Pages can temporarily serve an earlier deployment after a successful publish.
    // Only accept its different contents once they also match the repository.
    try {
      const response=await fetch("https://api.github.com/repos/"+repository+"/contents/content/site.json?ref="+encodeURIComponent(branch),{
        headers:{Accept:"application/vnd.github.raw+json"}, cache:"no-store", credentials:"omit", redirect:"error",
        referrerPolicy:"no-referrer", signal:globalThis.AbortSignal?.timeout?.(6000)
      });
      if (!response.ok || await digest(await response.json())!==hash) return saved;
    } catch { return saved; }
  }
  return {...saved,rows:copy(publishedRows),workingHash:hash,baseHash:hash,baseSha:null};
}
async function initialize() {
  let saved = null;
  try {db = await openStore(); saved = await readStore();} catch {db = null; storageWarning = "此浏览器只在当前标签页保留草稿。";}
  try {publishedRows = await fetchSite();} catch (error) {if (!saved) throw error;}
  if (saved) {draft=await restoreCleanDraft(saved); revision=saved.revision;}
  else {
    const hash = await digest(publishedRows);
    draft = {rows:copy(publishedRows), trash:[], baseHash:hash, workingHash:hash, baseSha:null};
  }
  frame.src="./index.html?preview=1&v=details1";
  draw();
  status(saved && hasChanges() ? "已恢复本机草稿。" : "点栏目旁的新增，或点条目旁的编辑。");
}
function workingRows() {
  if (!work) return draft.rows;
  const list = draft.rows.slice(), index = list.findIndex(r => r.id === work.id);
  if (index < 0) list.unshift(work); else list[index] = work;
  return list;
}
function sendPage() {
  if (!draft || !frameReady) return;
  const rows = mode==="live" ? (publishedRows || []) : workingRows();
  frame.contentWindow.postMessage({type:"icelab-preview", rows, ...route, editing:mode==="edit"&&!work&&!busy}, location.origin);
}
function draw() {
  byId("editor").hidden = !work||previewForm;
  byId("previewActions").hidden = !(work&&previewForm);
  byId("dirty").textContent = work ? "正在编辑 · 尚未保存" : hasChanges() ? "有待发布的更改" : "";
  for (const node of byId("modes").querySelectorAll("button")) {
    node.disabled=!!work||busy||!draft||(node.dataset.mode==="live"&&!publishedRows);
    node.setAttribute("aria-pressed",String(mode===node.dataset.mode));
  }
  byId("account").textContent = token?"GitHub 连接":"连接 GitHub";
  byId("account").disabled=busy||!!work||!draft;
  byId("publish").disabled=busy||!!work||!hasChanges()||remoteConflict;
  byId("bin").textContent = "回收站"+(draft?.trash.length?"（"+draft.trash.length+"）":"");
  byId("bin").disabled=busy||!!work||!draft;
  form.inert=busy;
  byId("resume").disabled=busy;
  byId("savePreview").disabled=busy;
  sendPage();
}
function schedulePreview() {clearTimeout(previewTimer);previewTimer=setTimeout(sendPage,240);}
async function run(fn) {
  if (busy) return;
  busy=true;draw();
  try {await fn();}
  catch (error) {
    const message=error?.message||"操作失败，请重试。";
    const err=dialog.open && byId("dialogBody").querySelector("[role=alert]");
    if(err)err.textContent=message;
    status(message);
  } finally {busy=false;draw();}
}
function renderDialog(title, build) {
  if(dialog.open) dialog.close();
  byId("dialogTitle").textContent=title;
  const body=byId("dialogBody");body.replaceChildren();
  const err=element("p","","dialog-error");err.setAttribute("role","alert");
  build(body);body.append(err);dialog.showModal();
}
function confirmAction(title, message, action, callback, danger=false) {
  renderDialog(title, body=>{
    body.append(element("p",message));
    const ops=element("div",undefined,"toolbar");
    ops.append(button("取消",()=>dialog.close()),button(action,()=>{dialog.close();run(callback);},danger?"danger":"primary"));
    body.append(ops);
  });
}
function inputField(parent, label, val, assign, opts={}) {
  const wrapper=element("label",label,"field");
  let field;
  if(opts.options) {
    field=element("select");
    for(const name of opts.options) {const option=element("option",name||"未分类");option.value=name;field.append(option);}
  } else {field=element(opts.area?"textarea":"input");if(!opts.area)field.type=opts.type||"text";}
  field.value=val??""; field.required=!!opts.required;
  if(opts.max)field.maxLength=opts.max;
  if(opts.pattern)field.pattern=opts.pattern;
  if(opts.placeholder)field.placeholder=opts.placeholder;
  field.addEventListener("input",()=>{
    field.setCustomValidity("");
    if(opts.validate&&field.value&&!opts.validate(field.value))field.setCustomValidity(opts.validationMessage||"请填写有效值。");
    assign(field.value);uncommitted=true;schedulePreview();
  });
  wrapper.append(field);parent.append(wrapper);return field;
}
function safeURL(value, image=false) {
  if(typeof value!=="string" || !value.trim())return false;
  if(image && /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value))return true;
  const text=value.trim();
  if(/[\\\u0000-\u001f]/.test(text)||text.startsWith("//"))return false;
  if(!image && /^(?:mailto:[^\s@?#]+@[^\s@?#]+|tel:\+?[\d() .-]+)$/i.test(text))return true;
  if(!image && text.startsWith("?")){
    const query=new URLSearchParams(text),id=query.get("item"),section=query.get("section");
    return [...query.keys()].every(k=>["item","section","sub","page"].includes(k)) &&
      (!id || /^[\w-]+$/.test(id)) && (section===null || /^-?\d+$/.test(section) && Number(section)>=-3 && Number(section)<sections.length) && !!(id||section);
  }
  try {
    const url=new URL(text,new URL(".",location.href));
    if(url.username||url.password||!["http:","https:"].includes(url.protocol))return false;
    return /^https?:\/\//i.test(text) || (!text.includes(":") && !text.startsWith("#") && !text.startsWith("?"));
  }catch{return false;}
}
function previewImage(parent,src) {
  if(!safeURL(src,true))return;
  const img=element("img",undefined,"thumbnail");img.alt="当前图片";img.src=src;img.loading="lazy";parent.append(img);
}
function actionRow(parent, ...buttons) {
  const ops=element("div",undefined,"mini-actions");ops.append(...buttons);parent.append(ops);
}
function sectionGroup(parent,name) {
  const group=element("section",undefined,"group");group.append(element("h3",name));parent.append(group);return group;
}
function markChanged() {uncommitted=true;renderFields();schedulePreview();}
async function resizeImage(file) {
  if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw new Error("请选择 JPG、PNG 或 WebP 图片。");
  if(file.size>20*1024*1024)throw new Error("单张照片请小于 20 MB。");
  const source=URL.createObjectURL(file);
  try {
    const image=new Image();image.src=source;await image.decode();
    const k=Math.min(1,1440/Math.max(image.naturalWidth,image.naturalHeight));
    const c=document.createElement("canvas");c.width=Math.max(1,Math.round(image.naturalWidth*k));c.height=Math.max(1,Math.round(image.naturalHeight*k));
    const ctx=c.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);
    return c.toDataURL("image/jpeg",0.77);
  } finally {URL.revokeObjectURL(source);}
}
function picker(parent,title,multiple,done) {
  const wrap=element("label",title,"field");const f=element("input");f.type="file";f.accept="image/jpeg,image/png,image/webp";f.multiple=multiple;
  f.addEventListener("change",()=>{const files=Array.from(f.files||[]);if(!files.length)return;run(async()=>{
    const images=[];for(const file of files)images.push(await resizeImage(file));
    done(images);markChanged();status("图片已加入当前稿件。");
  });});wrap.append(f);parent.append(wrap);
}
function editablePhotos(parent,r) {
  const group=sectionGroup(parent,"相册照片");
  picker(group,"添加照片（可多选）",true,images=>{
    r.photos=[...(r.photos||[]),...images.map(src=>({src,caption:""}))];
    r.photo="";
  });
  group.append(button("通过链接添加照片",()=>{
    (r.photos??=[]).push({src:"",caption:""});r.photo="";markChanged();
  }));
  (r.photos||[]).forEach((photo,index)=>{
    const box=element("div",undefined,"entry");previewImage(box,photo.src);
    if(!String(photo.src||"").startsWith("data:")){
      inputField(box,"照片网址或站内路径",photo.src,v=>photo.src=v,{required:true,validate:v=>safeURL(v,true)});
    }
    inputField(box,"图注",photo.caption,v=>photo.caption=v,{max:600});
    actionRow(box,button("移除照片",()=>{r.photos.splice(index,1);r.photo="";markChanged();}));
    group.append(box);
  });
}
function materials(parent,r) {
  const group=sectionGroup(parent,r.section===4?"课程资料":"资料下载");
  (r.materials||[]).forEach((item,i)=>{
    const box=element("div",undefined,"entry");
    inputField(box,"资料名称",item.name,v=>item.name=v,{required:true,max:300});
    inputField(box,"资料网址或站内路径",item.url,v=>item.url=v,{required:true,validate:safeURL});
    actionRow(box,button("移除这份资料",()=>{r.materials.splice(i,1);markChanged();}));group.append(box);
  });
  group.append(button("添加资料链接",()=>{(r.materials??=[]).push({name:"",url:""});markChanged();}));
}
function textFields(parent,part,label,{required=true,changed}={}) {
  const update=text=>{part.text=text;changed?.();};
  if (!part.runs?.length) {
    inputField(parent,label,part.text,update,{area:true,required});
    return;
  }
  for (const run of part.runs) {
    inputField(parent,run.url?"链接文字":label,run.text,v=>{
      run.text=v;update(part.runs.map(span=>span.text).join(""));
    },{area:true});
    if ("url" in run) inputField(parent,"链接网址或站内路径",run.url,v=>run.url=v,{validate:safeURL});
  }
}
function listFields(parent,list) {
  inputField(parent,"列表样式",list.ordered?"编号":"项目符号",v=>{
    list.ordered=v==="编号";markChanged();
  },{options:["编号","项目符号"]});
  if(list.ordered)inputField(parent,"起始编号",list.start??1,v=>list.start=Number(v),{required:true,pattern:"-?[0-9]+"});
  list.items.forEach((item,i)=>{
    textFields(parent,item,"列表第 "+(i+1)+" 项");
    const move=step=>{[list.items[i],list.items[i+step]]=[list.items[i+step],list.items[i]];markChanged();};
    const up=button("此项上移",()=>move(-1)),down=button("此项下移",()=>move(1));
    up.disabled=i===0;down.disabled=i===list.items.length-1;
    actionRow(parent,up,down,button("移除此项",()=>{list.items.splice(i,1);markChanged();}));
  });
  parent.append(button("添加列表项",()=>{list.items.push({text:""});markChanged();}));
}
function tableFields(parent,table) {
  const refresh=()=>{table.text=table.rows.map(row=>row.map(cell=>cell.text).join("\t")).join("\n");};
  table.rows.forEach((row,index)=>{
    const fields=element("details",undefined,"entry");
    fields.append(element("summary","表格第 "+(index+1)+" 行"));
    row.forEach((cell,i)=>{
      const label=[(cell.header?"表头 ":"单元格 ")+(i+1)];
      if(cell.rowspan>1)label.push("跨 "+cell.rowspan+" 行");
      if(cell.colspan>1)label.push("跨 "+cell.colspan+" 列");
      textFields(fields,cell,label.join(" · "),{required:false,changed:refresh});
    });
    parent.append(fields);
  });
}
function contentBlocks(parent,r) {
  const group=sectionGroup(parent,"正文内容");
  (r.blocks||[]).forEach((b,i)=>{
    const box=element("div",undefined,"entry");
    if (b.type==="p")textFields(box,b,"段落");
    else if (b.type==="list")listFields(box,b);
    else if (b.type==="table")tableFields(box,b);
    else if(b.type==="image"){
      previewImage(box,b.src);
      if(!String(b.src||"").startsWith("data:"))inputField(box,"图片网址或站内路径",b.src,v=>b.src=v,{validate:v=>safeURL(v,true)});
      picker(box,"选择替换图片",false,images=>b.src=images[0]);
      inputField(box,"图片说明",b.caption,v=>b.caption=v);
      inputField(box,"点击图片打开的链接（可选）",b.url,v=>b.url=v,{validate:safeURL});
    }else if (b.type==="link") {
      inputField(box,"链接文字",b.text,v=>b.text=v,{required:true});
      inputField(box,"链接网址或站内路径",b.url,v=>b.url=v,{required:true,validate:safeURL});
    }else box.append(element("p","此内容段按原样保留。","help"));
    const move=step=>{const j=i+step;if(j>=0&&j<r.blocks.length){[r.blocks[i],r.blocks[j]]=[r.blocks[j],r.blocks[i]];markChanged();}};
    const up=button("上移",()=>move(-1)),down=button("下移",()=>move(1));up.disabled=i===0;down.disabled=i===r.blocks.length-1;
    actionRow(box,up,down,button("移除段落",()=>{r.blocks.splice(i,1);markChanged();}));group.append(box);
  });
  actionRow(group,...[["段落",{type:"p",text:""}],["列表",{type:"list",ordered:false,items:[{text:""}]}],["图片",{type:"image",src:"",caption:""}],["链接",{type:"link",text:"",url:""}]].map(([label,item])=>button("添加"+label,()=>{(r.blocks??=[]).push(item);markChanged();})));
}
function renderFields() {
  const r=work;if(!r)return;
  const fields=byId("fields");fields.replaceChildren();
  byId("sectionName").textContent=sections[r.section];
  byId("editTitle").textContent=(draft.rows.some(x=>x.id===r.id)?"编辑":"新增")+nouns[r.section];
  inputField(fields,r.section===9?"相册名称":r.section===4?"课程名称":r.section===11?"链接名称":"标题",r.title,v=>r.title=v,{required:true,max:240});
  if(r.section===2){
    const choices=Array.from(new Set(["","实验室负责人","合作学者","实验室学生",...draft.rows.filter(x=>x.section===2&&!x.hiddenFromList&&x.sub).map(x=>x.sub),r.sub||""]));
    inputField(fields,"成员分类",r.sub,v=>r.sub=v,{options:choices});
  }
  if([8,9].includes(r.section))inputField(fields,"归档年份",r.sub,v=>r.sub=v,{pattern:"[0-9]{4}年?",placeholder:"例如 2026年"});
  if(r.section!==11)inputField(fields,"显示日期",r.date,v=>r.date=v,{type:"date"});
  if(r.section===11){
    inputField(fields,"链接网址",r.url,v=>r.url=v,{required:true,validate:safeURL});
    return;
  }
  if(r.section===4){
    inputField(fields,"任课教师",r.teacher,v=>r.teacher=v,{max:160});
    inputField(fields,"开课学期",r.term,v=>r.term=v,{max:100});
  }
  if("summary" in r || [5,10].includes(r.section))inputField(fields,"栏目摘要",r.summary,v=>r.summary=v,{area:true});
  if(!r.blocks?.length || r.body)inputField(fields,r.section===4?"课程介绍":r.section===9?"相册说明":"正文",r.body,v=>r.body=v,{area:true});
  if(r.section===9)editablePhotos(fields,r);
  else {
    const group=sectionGroup(fields,"封面");
    previewImage(group,r.photo);picker(group,r.photo?"更换封面图片":"选择封面图片",false,images=>r.photo=images[0]);
    if(r.photo){
      inputField(group,"详情页顶部封面",r.showDetailCover===false?"隐藏":"显示",
        v=>r.showDetailCover=v==="显示",{options:["显示","隐藏"]});
      group.append(button("移除封面",()=>{r.photo="";markChanged();}));
    }
  }
  if(r.section===4 || r.materials?.length)materials(fields,r);
  if(r.section!==9 || r.blocks?.length)contentBlocks(fields,r);
}
function validateWork(){
  if(!form.reportValidity())return false;
  const r=work;
  if(!r.title?.trim()){status("请填写标题。");return false;}
  if(r.section===11&&!safeURL(r.url)){status("请填写有效的链接网址。");return false;}
  if(r.materials?.some(m=>!m.name?.trim()||!safeURL(m.url))){status("请填写每份课件的名称和有效链接。");return false;}
  if(r.photos?.some(p=>!safeURL(p.src,true))){status("请填写有效的照片链接，或移除空白照片。");return false;}
  for(const b of r.blocks||[]){
    const parts=b.type==="p"?[b]:b.type==="list"?b.items:[];
    if(b.type==="list" && (!parts.length || b.ordered && b.start!=null && !Number.isSafeInteger(b.start))){status("请检查列表内容和起始编号。");return false;}
    if(parts.some(part=>!part.text?.trim())||(b.type==="image"&&!safeURL(b.src,true))||(b.type==="link"&&(!b.text?.trim()||!safeURL(b.url)))){status("请补全正文段落、列表、图片或链接。");return false;}
    const linkedParts=b.type==="table"?b.rows.flat():parts;
    if(linkedParts.some(part=>part.runs?.some(run=>run.url && (!safeURL(run.url)||!run.text?.trim()))) ||
       (b.type==="image" && b.url && !safeURL(b.url))){status("请检查正文中的链接。");return false;}
  }
  r.title=r.title.trim();
  if([8,9].includes(r.section)&&/^\d{4}$/.test(r.sub||""))r.sub+="年";
  return true;
}
function editRecord(section,sub,row) {
  if(work||mode!=="edit"||!draft||busy||!Number.isInteger(section)||!sections[section])return;
  beforeEdit={...route};
  const today=new Date();
  const date=[today.getFullYear(),String(today.getMonth()+1).padStart(2,"0"),String(today.getDate()).padStart(2,"0")].join("-");
  work=row?copy(row):{id:"item-"+crypto.randomUUID(),section,sub:sub||"",date,title:"",body:"",photo:""};
  if(work.section===9&&!Array.isArray(work.photos))work.photos=work.photo&&work.showDetailCover!==false?[{src:work.photo,caption:""}]:[];
  uncommitted=false;previewForm=false;
  route={section,sub:work.sub||"",item:work.id};
  renderFields();draw();status("正在编辑"+nouns[section]+"。");
  byId("fields").querySelector("input")?.focus();
}
function closeWork(target) {
  work=null;uncommitted=false;previewForm=false;route=target;beforeEdit=null;
  clearTimeout(previewTimer);byId("fields").replaceChildren();draw();
}
function cancelWork() {
  if(!work)return;
  const close=()=>{closeWork(beforeEdit||{section:-1,sub:"",item:null});status("已返回原页面。");};
  if(uncommitted)confirmAction("放弃当前输入？","此稿件上一次保存之后输入的内容将被放弃。","放弃输入",close,true);
  else close();
}
async function saveWork() {
  if(!work)return;
  const rows=workingRows(),r=work;
  await apply({...draft,rows});
  closeWork({section:r.section,sub:r.sub||"",item:r.id});mode="edit";
  status("草稿已保存。");
}
function saveFromForm() {
  if(validateWork())run(saveWork);
}
function openTrash() {
  renderDialog("回收站",body=>{
    if(!draft.trash.length)body.append(element("p","回收站是空的。","help"));
    draft.trash.slice().reverse().forEach(entry=>{
      const row=element("div",undefined,"dialog-row");
      row.append(element("span",sections[entry.row.section]+" · "+entry.row.title),button("恢复",()=>run(async()=>{
        const current=draft.trash.find(e=>e.row.id===entry.row.id);
        if(!current||draft.rows.some(r=>r.id===entry.row.id))return;
        const rows=draft.rows.slice(), next=rows.findIndex(r=>r.id===current.after),prev=rows.findIndex(r=>r.id===current.before);
        rows.splice(next>=0?next:prev>=0?prev+1:Math.min(current.index,rows.length),0,current.row);
        await apply({...draft,rows,trash:draft.trash.filter(e=>e!==current)});dialog.close();
        route={section:current.row.section,sub:current.row.sub||"",item:current.row.id};mode="edit";status("已从回收站恢复到草稿。");
      })));body.append(row);
    });
  });
}
function deleteRow(r) {
  confirmAction("删除"+nouns[r.section]+"？","将「"+r.title+"」移入回收站。发布更改后，访客页面才会移除这项内容。","确认删除",async()=>{
    const index=draft.rows.findIndex(x=>x.id===r.id);if(index<0)return;
    const entry={row:r,index,after:draft.rows[index+1]?.id||null,before:draft.rows[index-1]?.id||null};
    const rows=draft.rows.filter(x=>x.id!==r.id);
    await apply({...draft,rows,trash:[...draft.trash,entry]});
    if(route.item===r.id)route.item=null;
    if(route.sub&&!rows.some(x=>x.section===route.section&&x.sub===route.sub))route.sub="";
    status("已移入回收站，可在发布前或发布后恢复。");
  },true);
}
async function shiftRow(r,step,sub) {
  if(r.hiddenFromList)return;
  const rows=draft.rows.slice(),group=rows.filter(x=>!x.hiddenFromList&&x.section===r.section&&(!sub||x.sub===sub));
  const target=group[group.findIndex(x=>x.id===r.id)+step];if(!target)return;
  const i=rows.findIndex(row=>row.id===r.id),j=rows.indexOf(target);
  if(i<0||j<0)return;
  [rows[i],rows[j]]=[rows[j],rows[i]];
  await apply({...draft,rows});status("栏目顺序已存为草稿。");
}
window.addEventListener("message",e=>{
  if(e.source!==frame.contentWindow||e.origin!==location.origin||!e.data||typeof e.data!=="object")return;
  const m=e.data;
  if(m.type==="icelab-ready"){frameReady=true;sendPage();return;}
  if(m.type==="icelab-route"){
    if(Number.isInteger(m.section))route={section:m.section,sub:typeof m.sub==="string"?m.sub:"",item:typeof m.item==="string"?m.item:null};
    return;
  }
  if(m.type!=="icelab-action"||!draft||busy||work||mode!=="edit")return;
  if(m.action==="add"){editRecord(m.section,typeof m.sub==="string"?m.sub:"");return;}
  const r=draft.rows.find(x=>x.id===m.id);if(!r)return;
  if(m.action==="edit")editRecord(r.section,r.sub,r);
  else if(m.action==="delete")deleteRow(r);
  else if(m.action==="up"||m.action==="down")run(()=>shiftRow(r,m.action==="up"?-1:1,typeof m.sub==="string"?m.sub:""));
});
function exportDraft() {
  const blob=new Blob([JSON.stringify(draft.rows,null,2)+"\n"],{type:"application/json"});
  const url=URL.createObjectURL(blob), link=element("a");
  link.href=url;link.download="icelab-draft-"+new Date().toISOString().slice(0,10)+".json";
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function acceptRemote(snapshot) {
  const hash=await digest(snapshot.rows);
  if(!hasChanges()||hash===draft.workingHash){
    await apply({...draft,rows:copy(snapshot.rows),baseHash:hash,baseSha:snapshot.sha});
    remoteConflict=false;
  }else if(hash===draft.baseHash){
    await apply({...draft,baseSha:snapshot.sha});
    remoteConflict=false;
  }else remoteConflict=true;
  publishedRows=copy(snapshot.rows);
}
function openAccount() {
  renderDialog(token?"GitHub 发布连接":"连接 GitHub",body=>{
    if(!token){
      if(location.protocol!=="https:"){
        body.append(element("p","请通过 HTTPS 打开官网后台后再连接 GitHub。","help"));return;
      }
      const text=element("p","请使用对此仓库有写入权限的 GitHub 账号生成细粒度令牌，只选本网站仓库，将 Contents 设为 Read and write。令牌只在本页临时使用，关闭页面后需重新连接。","help");
      const guide=element("a","在 GitHub 创建细粒度令牌");guide.href="https://github.com/settings/personal-access-tokens/new";guide.target="_blank";guide.rel="noopener noreferrer";
      const auth=element("form"),wrap=element("label","GitHub 访问令牌","field"),input=element("input");
      input.type="password";input.autocomplete="off";input.spellcheck=false;input.required=true;wrap.append(input);
      const go=element("button","连接","primary");go.type="submit";auth.append(wrap,go);body.append(text,guide,auth);
      auth.addEventListener("submit",e=>{
        e.preventDefault();if(location.protocol!=="https:"||!input.value.trim()||busy)return;
        const value=input.value.trim();input.value="";
        run(async()=>{
          const snapshot=await connect(value);
          await acceptRemote(snapshot);token=value;dialog.close();
          if(remoteConflict){status("远端内容已更新，本地草稿已保留。");openAccount();}
          else status("已连接 GitHub。可以预览草稿后发布。");
        });
      });
    }else{
      body.append(element("p",remoteConflict?"其他人已修改网站，当前草稿仍在本机。可以先导出草稿留存，再载入最新版本；之后可在最新内容上重新编辑。":"已连接 GitHub。发布时将提交到此网站仓库。","help"));
      const ops=element("div",undefined,"toolbar");
      ops.append(button("导出本机草稿",exportDraft));
      ops.append(button("载入远端最新内容",()=>{
        confirmAction("载入远端最新内容？","这会用 GitHub 版本替换本机草稿并清空本机回收站。如需保留，请先导出草稿。","替换本机草稿",async()=>{
          const snapshot=await connect(token);const hash=await digest(snapshot.rows);
          await apply({rows:copy(snapshot.rows),trash:[],baseHash:hash,workingHash:hash,baseSha:snapshot.sha});
          publishedRows=copy(snapshot.rows);remoteConflict=false;route={section:-1,sub:"",item:null};status("已载入 GitHub 最新内容。");
        },true);
      }));
      ops.append(button("断开连接",()=>{token="";remoteConflict=false;dialog.close();draw();status("已断开 GitHub，草稿仍在本机。");}));
      body.append(ops);
    }
  });
}
function startPublish() {
  if(busy||!draft||work||!hasChanges())return;
  if(!token||remoteConflict){openAccount();return;}
  confirmAction("发布本次更改？","当前草稿中的新增、编辑、删除和排序都将提交至 GitHub。GitHub Pages 部署完成后，访客可以看到新内容。","确认发布",async()=>{
    if(remoteConflict||!token||!draft.baseSha)throw new Error("请先重新连接 GitHub，核对当前内容版本。");
    status("正在提交到 GitHub…");
    let result;
    try {result=await publish(token,draft.rows,draft.baseSha);}
    catch(error){
      if(["CONFLICT","UNKNOWN_RESULT"].includes(error.code)){
        let reconciled=false;
        try {
          const latest=await connect(token);
          await acceptRemote(latest);reconciled=true;
          if(!hasChanges()){status("已核对 GitHub，当前稿件已提交，网站正在等待部署。");return;}
        }catch{/* Keep the local draft until the remote result can be checked. */}
        if(!reconciled)remoteConflict=true;
      }
      throw error;
    }
    publishedRows=copy(draft.rows);
    const next={...draft,baseSha:result.sha,baseHash:draft.workingHash};
    try {await apply(next);}
    catch{draft=next;storageWarning="GitHub 已接收此版本，本机状态未能同步。";}
    remoteConflict=false;mode="live";status("GitHub 已接收发布提交，访客页面将在 Pages 部署完成后更新。");
  });
}
byId("modes").addEventListener("click",e=>{
  const node=e.target.closest("button[data-mode]");if(!node||node.disabled||work)return;
  mode=node.dataset.mode;
  const rows=mode==="live"?publishedRows:draft.rows;
  if(!rows?.some(r=>r.id===route.item))route.item=null;
  if(route.sub&&!rows?.some(r=>r.section===route.section&&r.sub===route.sub))route.sub="";
  draw();status(mode==="live"?"已提交版本 · 访客可见时间取决于 Pages 部署进度。":mode==="preview"?"草稿预览":"点击页面上的编辑按钮即可修改。");
});
byId("closeDialog").addEventListener("click",()=>{if(!busy)dialog.close();});
dialog.addEventListener("close",()=>{if(!dialog.open)byId("dialogBody").replaceChildren();});
dialog.addEventListener("cancel",e=>{if(busy)e.preventDefault();});
form.addEventListener("submit",e=>{e.preventDefault();if(!busy)saveFromForm();});
byId("look").addEventListener("click",()=>{
  if(busy||!work||!validateWork())return;
  previewForm=true;route={section:work.section,sub:work.sub||"",item:work.id};
  draw();status("可用官网导航检查当前稿件在列表和详情页的效果。");
});
byId("resume").addEventListener("click",()=>{previewForm=false;route={section:work.section,sub:work.sub||"",item:work.id};renderFields();draw();status("继续编辑当前稿件。");});
byId("savePreview").addEventListener("click",()=>{if(!busy&&work&&previewForm)run(saveWork);});
byId("cancel").addEventListener("click",cancelWork);
byId("account").addEventListener("click",openAccount);
byId("bin").addEventListener("click",openTrash);
byId("publish").addEventListener("click",startPublish);
window.addEventListener("beforeunload",e=>{if(uncommitted||busy||(hasChanges()&&storageWarning)){e.preventDefault();e.returnValue="";}});
initialize().catch(err=>{draw();status(err.message||"无法读取官网。");});
