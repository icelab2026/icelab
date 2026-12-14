(() => {
  "use strict";

  const groups = ["新闻动态", "研究成果", "研究成员", "在研课题", "课程教学", "研讨会议", "工具资源", "关于我们", "工作简报", "实验室相册", "联系我们", "友情链接"];
  const english = ["NEWS", "PUBLICATIONS", "Members", "PROJECTS", "COURSES", "SEMINAR", "RESOURCES", "About us", "News_letter", "Gallery", "CONTACT US", "LINKS"];
  const nouns = ["新闻", "成果", "成员", "课题", "课程", "会议", "资源", "介绍", "简报", "相册", "联系方式", "链接"];
  const subgroups = {2:["实验室负责人", "合作学者", "实验室学生"], 8:["2022年", "2023年"], 9:["2023年"]};
  const topSections = [7, 2, 8, 9, 10, -2];
  const moreSections = [1, 3, 4, 5, 6];
  const onHome = [0, 1, 3, 4, 5, 6];
  const pageSize = 18;
  const oldBulletins = new Map([["brief103","brief102"],["brief85","brief84"],["brief80","brief79"]]);
  const main = document.getElementById("main");
  const nav = document.getElementById("nav");
  const footer = document.getElementById("footer");
  const menuButton = document.getElementById("mobile-trigger");
  const framed = window.parent !== window && location.origin !== "null";
  const base = new URL("./", location.href);
  const params = new URLSearchParams(location.search);
  let rows = [];
  let preview = false;
  let editing = false;
  let ready = false;
  let route = readRoute();
  let stopCarousel;

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[char]);
  }
  function allowedURL(value, image = false) {
    if (typeof value !== "string" || !value.trim()) return "";
    const raw = value.trim();
    if (image && /^data:image\/(png|jpe?g|webp|gif);base64,[a-z\d+/=\s]+$/i.test(raw)) return raw;
    if (/[\x00-\x1f\\]/.test(raw) || raw.startsWith("//")) return "";
    if (!image && /^(?:mailto:[^\s@?#]+@[^\s@?#]+|tel:\+?[\d() .-]+)$/i.test(raw)) return raw;
    try {
      const u = new URL(raw, base);
      if (u.username || u.password || !["http:", "https:"].includes(u.protocol)) return "";
      if (!/^[a-z][a-z\d+.-]*:/i.test(raw) && u.origin !== base.origin) return "";
      return u.href;
    } catch { return ""; }
  }
  function normalRows(values) {
    return Array.isArray(values) ? values.filter(row => row && typeof row.id === "string" && typeof row.title === "string" && Number.isInteger(row.section) && groups[row.section]) : [];
  }
  function readRoute(search = location.search) {
    const p = new URLSearchParams(search);
    const section = p.get("section");
    const n = section && /^-?\d+$/.test(section) ? Number(section) : -1;
    const id = p.get("item");
    const item = oldBulletins.has(id) && !rows.some(r=>r.id===id) ? oldBulletins.get(id) : id;
    return {section: n >= -3 && n < groups.length ? n : -1, sub:p.get("sub") || "", item:item || null, page:Math.max(1, Number.parseInt(p.get("page"), 10) || 1)};
  }
  function urlFor({section = -1, sub = "", item = null, page = 1}) {
    const u = new URL(base);
    if (section !== -1) u.searchParams.set("section", String(section));
    if (sub) u.searchParams.set("sub", sub);
    if (item) u.searchParams.set("item", item);
    if (page > 1) u.searchParams.set("page", String(page));
    if (framed && (preview || params.has("preview"))) u.searchParams.set("preview", "1");
    return u.pathname + u.search;
  }
  function link(text, target, className = "", current = false) {
    return '<a data-route href="' + escapeHTML(urlFor(target)) + '"' + (className ? ' class="'+className+'"' : '') + (current ? ' aria-current="page"' : '') + '>' + escapeHTML(text) + '</a>';
  }
  function external(label, raw, className = "") {
    const url = allowedURL(raw);
    return url ? '<a' + (className ? ' class="'+className+'"' : '') + ' href="'+escapeHTML(url)+'" target="_blank" rel="noopener noreferrer">'+escapeHTML(label)+'</a>' : '';
  }
  function contentLink(html, raw) {
    const url = allowedURL(raw);
    if (!url) return html;
    const target = new URL(url);
    if (target.origin===base.origin && [base.pathname,base.pathname+"index.html"].includes(target.pathname) &&
        (target.searchParams.has("item") || target.searchParams.has("section"))) {
      let destination=readRoute(target.search);
      if (destination.item) {
        const row=rows.find(r=>r.id===destination.item);
        if(!row)return html;
        destination={section:row.section,sub:row.sub,item:row.id};
      }
      return '<a data-route href="'+escapeHTML(urlFor(destination))+'">'+html+'</a>';
    }
    if (["mailto:","tel:"].includes(target.protocol)) return '<a href="'+escapeHTML(url)+'">'+html+'</a>';
    return '<a href="'+escapeHTML(url)+'" target="_blank" rel="noopener noreferrer">'+html+'</a>';
  }
  function pic(raw, alt, className = "", lazy = true) {
    const src = allowedURL(raw, true);
    return src ? '<img src="'+escapeHTML(src)+'" alt="'+escapeHTML(alt)+'"'+(className?' class="'+className+'"':'')+(lazy?' loading="lazy"':'')+' decoding="async">' : "";
  }
  function inlineText(part) {
    return Array.isArray(part.runs) && part.runs.length
      ? part.runs.map(run=>contentLink(escapeHTML(run.text),run.url)).join("") : escapeHTML(part.text);
  }
  function choices(section) {
    if (!Object.hasOwn(subgroups, section)) return [];
    return [...new Set([...subgroups[section], ...available(section).filter(r=>r.sub).map(r=>r.sub)])];
  }
  function pageLabel(section) {
    return section===-1 ? "首页" : section===-2 ? "更多" : section===-3 ? "网站地图" : groups[section];
  }
  function available(section, sub = "") {
    return rows.filter(row=>row.section===section && !row.hiddenFromList && (!sub || row.sub===sub));
  }
  function send(type, data = {}) {
    if (framed) window.parent.postMessage({type, ...data}, location.origin);
  }
  function tidyRoute() {
    if (route.item && !rows.some(r=>r.id===route.item)) route.item = null;
    if (route.sub && !choices(route.section).includes(route.sub)) route.sub = "";
    if (route.section >= 0) route.page = Math.min(route.page, Math.max(1, Math.ceil(available(route.section,route.sub).length/pageSize)));
  }
  function editButton(action, title, section, sub = "", id = "", disabled = false) {
    const name = {add:"＋ 新增"+nouns[section], edit:"编辑", delete:"删除", up:"上移", down:"下移"}[action];
    return '<button type="button" data-action="'+action+'" data-section="'+section+'" data-sub="'+escapeHTML(sub)+'" data-id="'+escapeHTML(id)+'" aria-label="'+escapeHTML(name+(title?" · "+title:""))+'"'+(action==="add"?' class="add-button"':action==="delete"?' class="remove"':'')+(disabled?' disabled':'')+'>'+escapeHTML(name)+'</button>';
  }
  function rowTools(row, scope, allowOrdering = true) {
    if (!editing) return "";
    const act = a=>editButton(a,row.title,row.section,scope,row.id);
    const siblings = available(row.section, scope);
    const index = siblings.findIndex(x=>x.id===row.id);
    const ordering = allowOrdering && siblings.length > 1
      ? editButton("up",row.title,row.section,scope,row.id,index<=0) + editButton("down",row.title,row.section,scope,row.id,index>=siblings.length-1) : "";
    return '<div class="edit-tools">'+act("edit")+act("delete")+ordering+'</div>';
  }
  function add(section, sub = "") {
    return editing ? editButton("add","",section,sub) : "";
  }
  function heading(section, withMore = false) {
    return '<div class="group-heading"><h2>'+link(groups[section]+"/"+english[section],{section})+'</h2><div class="heading-end">'+(withMore ? link("查看全部",{section},"group-more") : "")+add(section)+'</div></div>';
  }
  function entryLink(row, html, className) {
    const s = route.section === -1 && !route.item ? -1 : route.section;
    return '<a data-route class="'+className+'" href="'+escapeHTML(urlFor({section:s, sub:route.sub, item:row.id, page:route.page}))+'">'+html+'</a>';
  }
  function meta(row, album = false) {
    const values = [row.date, row.sub, row.section===4?row.teacher:"", row.section===4?row.term:"", album ? ((row.photos?.length || (row.photo?1:0))+" 张照片") : ""].filter(Boolean);
    return values.length ? '<p class="meta">'+values.map(x=>'<span>'+escapeHTML(x)+'</span>').join("")+'</p>' : "";
  }
  function newsCard(row, i, scope = "") {
    const photo = pic(row.photo, "", "news-cover", i>1);
    const image = photo ? '<span class="news-frame">'+photo+'</span>' : "";
    return '<article class="news-card'+(photo?'':' no-img')+'">'+entryLink(row, image+'<span class="news-title">'+escapeHTML(row.title)+'</span>',"news-opener")+rowTools(row, scope)+'</article>';
  }
  function itemRow(row, scope = "", brief = false) {
    const excerpt = row.summary || row.body || "";
    const teaser = row.section===2 || excerpt.length<=135 ? excerpt : excerpt.slice(0,135)+"…";
    const summary = brief && teaser ? '<p class="brief">'+escapeHTML(teaser)+'</p>' : "";
    const primary = row.section===11 && !editing ? external(row.title,row.url,"item-title") : "";
    const portrait = row.section===2 ? pic(row.photo,"","member-photo") : "";
    return '<article class="item"><div class="item-content'+(portrait?' member-entry':'')+'">'+(primary||entryLink(row, portrait+escapeHTML(row.title),"item-title"))+meta(row)+summary+'</div>'+rowTools(row,scope)+'</article>';
  }
  function albumTile(row, scope) {
    const cover = row.photos?.[0]?.src || row.photo;
    return '<article class="album-tile">'+entryLink(row, pic(cover, "")+'<span class="item-title">'+escapeHTML(row.title)+'</span>',"album-opener")+meta(row,true)+rowTools(row,scope)+'</article>';
  }
  function empty() {return '<p class="empty">此栏目暂无已发布内容。</p>';}
  function homeItem(row) {
    const title = entryLink(row, escapeHTML(row.title), "item-title");
    const excerpt = row.summary || row.body;
    const info = row.section === 5
      ? (excerpt ? '<p class="brief">'+escapeHTML(excerpt)+'</p>' : "")
      : (row.date ? '<p class="meta">'+escapeHTML(row.date)+'</p>' : "");
    return '<article class="item"><div class="item-content">'+title+info+'</div>'+rowTools(row,"")+'</article>';
  }
  function home() {
    const allNews = available(0);
    const news = allNews.slice(0,10);
    const strip = news.length ? '<div class="news-carousel" role="region" aria-label="新闻动态"><div class="news-strip">'+news.map((r,i)=>newsCard(r,i)).join("")+'</div></div>' : empty();
    return '<section class="home-news">'+heading(0,allNews.length>news.length)+strip+'</section><div class="home-columns">'+onHome.slice(1).map(g=>{
      const list = available(g);
      return '<section class="group">'+heading(g,list.length>6)+(list.slice(0,6).map(homeItem).join("")||empty())+'</section>';
    }).join("")+'</div>';
  }
  function crumbs(parts) {
    const crumbs = [link("首页",{section:-1}), ...parts];
    return '<nav class="crumb" aria-label="当前位置">'+crumbs.join('<span class="separator" aria-hidden="true">/</span>')+'</nav>';
  }
  function pageTitle(g) {return '<h1 class="page-title">'+escapeHTML(groups[g])+' <small>'+escapeHTML(english[g])+'</small></h1>';}
  function filters(g) {
    const options = choices(g);
    return options.length ? '<nav class="filters" aria-label="子栏目">'+link("全部",{section:g},"",!route.sub)+options.map(s=>link(s,{section:g,sub:s},"",route.sub===s)).join("")+'</nav>' : "";
  }
  function pagination(total) {
    const pages = Math.ceil(total/pageSize);
    if (pages < 2) return "";
    const around = new Set([1,Math.max(1,route.page-1),route.page,Math.min(pages,route.page+1),pages]);
    return '<nav class="pager" aria-label="翻页">'+[...around].sort((a,b)=>a-b).map(n=>link("第 "+n+" 页",{...route,page:n},"",n===route.page)).join("")+'</nav>';
  }
  function sectionView(g) {
    const list = available(g,route.sub);
    if ((g===7 || g===10) && list.length===1) return detail(list[0],true);
    const entries = list.slice((route.page-1)*pageSize,route.page*pageSize);
    const content = groups[g] && (g===0 ? '<div class="section-news">'+entries.map((r,i)=>newsCard(r,i,route.sub)).join("")+'</div>' : g===9 ? '<div class="album-grid">'+entries.map(r=>albumTile(r,route.sub)).join("")+'</div>' : entries.map(r=>itemRow(r,route.sub,[2,5,7,10].includes(g) || (g===4 && r.summary))).join(""));
    const intro = !route.sub && route.page===1 && rows.find(r=>r.section===g && r.sectionIntro);
    const introduction = intro ? '<section class="section-intro article-content" aria-label="栏目介绍">'+articleBody(intro)+rowTools(intro,"",false)+'</section>' : "";
    return crumbs([escapeHTML(groups[g])])+'<div class="category-header">'+pageTitle(g)+add(g,route.sub)+'</div>'+filters(g)+introduction+(entries.length?content:empty())+pagination(list.length);
  }
  function directory(moreOnly) {
    const title = moreOnly ? "更多" : "网站地图";
    const sections = moreOnly ? moreSections : [...new Set([...topSections.filter(x=>x>=0),...onHome,10,11])];
    return crumbs([title])+'<h1 class="page-title">'+title+'</h1>'+sections.map(g=>'<section class="directory-group"><h2>'+link(moreOnly&&g===6?"数据资源":groups[g],{section:g})+'</h2>'+choices(g).map(s=>link(s,{section:g,sub:s})).join("")+'</section>').join("");
  }
  function articleBody(row) {
    const blocks = Array.isArray(row.blocks) ? row.blocks : [];
    const text = typeof row.body === "string" ? row.body.trim().split(/\n\s*\n/).filter(Boolean).map(p=>'<p>'+escapeHTML(p)+'</p>').join("") : "";
    return text + blocks.map(b=>{
      if(!b||typeof b!=="object") return "";
      if(b.type==="p") {
        const prose = inlineText(b);
        return prose ? '<p>'+prose+'</p>' : "";
      }
      if(b.type==="list" && Array.isArray(b.items)) {
        const tag=b.ordered?"ol":"ul";
        const start=b.ordered && Number.isSafeInteger(b.start) ? ' start="'+b.start+'"' : "";
        return '<'+tag+start+'>'+b.items.map(item=>'<li>'+inlineText(item)+'</li>').join("")+'</'+tag+'>';
      }
      if(b.type==="table" && Array.isArray(b.rows)) {
        const tableRows=b.rows.map(cells=>'<tr>'+cells.map(cell=>{
          const tag=cell.header?"th":"td";
          const spans=["rowspan","colspan"].filter(key=>Number.isInteger(cell[key]) && cell[key]>1)
            .map(key=>' '+key+'="'+cell[key]+'"').join("");
          return '<'+tag+spans+'>'+inlineText(cell)+'</'+tag+'>';
        }).join("")+'</tr>').join("");
        return '<div class="article-table" tabindex="0" role="region" aria-label="正文表格"><table><tbody>'+tableRows+'</tbody></table></div>';
      }
      if(b.type==="image"){const image=pic(b.src,b.caption||"");return image?'<figure>'+contentLink(image,b.url)+(b.caption?'<figcaption>'+escapeHTML(b.caption)+'</figcaption>':"")+'</figure>':"";}
      if(b.type==="link") return '<p>'+contentLink(escapeHTML(b.text||b.url),b.url)+'</p>';
      return "";
    }).join("");
  }
  function detail(row, sectionLanding = false) {
    const g = row.section;
    const scope = route.section===g ? route.sub : "";
    const parts = [link(groups[g],{section:g})];
    if(row.sub) parts.push(link(row.sub,{section:g,sub:row.sub}));
    const blocks = Array.isArray(row.blocks) ? row.blocks : [];
    const hasInlineCover = blocks.some(b=>b?.type==="image"&&b.src===row.photo);
    const cover = row.showDetailCover===false || g===9 || hasInlineCover ? "" : pic(row.photo,"");
    const inlineImages = new Set(blocks.filter(b=>b?.type==="image").map(b=>b.src));
    const photos = g===9 ? (Array.isArray(row.photos)&&row.photos.length ? row.photos : row.photo && row.showDetailCover!==false?[{src:row.photo,caption:""}]:[]).filter(p=>!inlineImages.has(p.src)) : [];
    const photoGrid = photos.length ? '<div class="photos">'+photos.map((p,i)=>'<figure>'+pic(p.src,p.caption||row.title+" · "+(i+1))+(p.caption?'<figcaption>'+escapeHTML(p.caption)+'</figcaption>':"")+'</figure>').join("")+'</div>' : "";
    const materials = (Array.isArray(row.materials)?row.materials:[]).map(m=>m&&external(m.name||m.url,m.url)).filter(Boolean);
    const links = materials.length?'<section class="material"><h2>'+(g===4?"课程资料":"资料下载")+'</h2><ul>'+materials.map(a=>'<li>'+a+'</li>').join("")+'</ul></section>':"";
    return '<article class="article">'+crumbs(sectionLanding?[escapeHTML(groups[g])]:parts)+'<header class="article-top"><h1>'+escapeHTML(row.title)+'</h1>'+meta(row)+(sectionLanding?add(g):"")+rowTools(row,scope,false)+'</header><div class="article-content">'+cover+articleBody(row)+photoGrid+links+(g===11?'<p>'+external(row.url,row.url)+'</p>':"")+'</div>'+(sectionLanding?'':link("返回"+(route.sub||pageLabel(route.section)),{section:route.section,sub:route.sub,page:route.page},"return-link"))+'</article>';
  }
  function renderNav() {
    const active = rows.find(r=>r.id===route.item)?.section ?? route.section;
    nav.innerHTML = topSections.map(g=>{
      const names = g===-2 ? moreSections.map(n=>({label:n===6?"数据资源":groups[n],section:n})) : choices(g).map(s=>({label:s,section:g,sub:s}));
      const selected = active===g || (g===-2 && moreSections.includes(active));
      const label=pageLabel(g), en=g===-2?"More":english[g], id="submenu-"+(g<0?"more":g);
      return '<div class="nav-unit"><div class="nav-main"><a class="nav-title" data-route href="'+escapeHTML(urlFor({section:g}))+'"'+(selected?' aria-current="page"':'')+'><span>'+escapeHTML(label)+'</span><small>'+escapeHTML(en)+'</small></a>'+
        (names.length?'<button class="disclose" type="button" aria-label="'+escapeHTML(label+'子菜单')+'" aria-controls="'+id+'" aria-expanded="false"></button>':'')+'</div>'+
        (names.length?'<div class="sub-menu" id="'+id+'" hidden>'+names.map(n=>link(n.label,n)).join("")+'</div>':'')+'</div>';
    }).join("");
  }
  function renderFooter() {
    const cols = [10,11].map(g=>{
      const entries = available(g);
      return '<section class="footer-col">'+heading(g)+entries.map(row=>{
        if(g===11) return itemRow(row);
        const excerpt = row.summary || row.body;
        const line = excerpt?'<p class="brief">'+escapeHTML(excerpt)+'</p>':"";
        return '<div class="item"><div class="item-content">'+(line||entryLink(row,escapeHTML(row.title),"item-title"))+'</div>'+rowTools(row,"")+'</div>';
      }).join("")+'</section>';
    }).join("");
    footer.innerHTML='<div class="footer-inner"><div class="footer-columns">'+cols+'</div><div class="footline"><span>© '+(new Date()).getFullYear()+' 数字城市与人居环境实验室</span><div class="links">'+link("网站地图",{section:-3})+(preview?"":'<a href="./admin.html">网站管理</a>')+'</div></div></div>';
  }
  function draw() {
    if (!ready) return;
    stopCarousel?.();
    stopCarousel = undefined;
    tidyRoute();
    const row = route.item && rows.find(r=>r.id===route.item);
    const isHome = !row && route.section === -1;
    document.body.classList.toggle("home-view",isHome);
    renderNav();
    main.innerHTML = row ? detail(row) : route.section===-1 ? home() : route.section<0 ? directory(route.section===-2) : sectionView(route.section);
    renderFooter();
    if (isHome) {
      const strip = main.querySelector(".news-strip");
      if (strip) stopCarousel = window.mountNewsCarousel(strip,{editing});
    }
    document.title=(row?row.title+" · ":route.section===-1?"":pageLabel(route.section)+" · ")+"数字城市与人居环境实验室";
  }
  function announceRoute() {
    send("icelab-route",{section:route.section,sub:route.sub,item:route.item,page:route.page});
  }
  function closeMenus() {
    nav.querySelectorAll(".disclose[aria-expanded=true]").forEach(button=>{
      button.setAttribute("aria-expanded","false");
      document.getElementById(button.getAttribute("aria-controls")).hidden=true;
    });
  }
  function closeMobile() {
    nav.classList.remove("open");
    menuButton.setAttribute("aria-expanded","false");
    menuButton.setAttribute("aria-label","展开栏目菜单");
  }
  menuButton.addEventListener("click",()=>{
    const open = nav.classList.toggle("open");
    menuButton.setAttribute("aria-expanded",String(open));
    menuButton.setAttribute("aria-label",open?"收起栏目菜单":"展开栏目菜单");
  });
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape") return;
    const focusedMenu = nav.querySelector(".disclose[aria-expanded=true]");
    if(focusedMenu){closeMenus();focusedMenu.focus();}
    else if(nav.classList.contains("open")){closeMobile();menuButton.focus();}
  });
  document.addEventListener("click",event=>{
    const target=event.target instanceof Element?event.target:null;
    if(!target) return;
    const toggle = target.closest(".disclose");
    if(toggle){
      const open=toggle.getAttribute("aria-expanded")!=="true";
      closeMenus();
      toggle.setAttribute("aria-expanded",String(open));
      document.getElementById(toggle.getAttribute("aria-controls")).hidden=!open;
      return;
    }
    if(!nav.contains(target)) closeMenus();
    const action = target.closest("button[data-action]");
    if(action && editing && !action.disabled) {
      const d=action.dataset;
      send("icelab-action",{action:d.action,id:d.id||null,section:Number(d.section),sub:d.sub||""});
      return;
    }
    const anchor=target.closest("a[data-route]");
    if(!anchor || event.defaultPrevented || event.button!==0 || event.metaKey||event.ctrlKey||event.altKey||event.shiftKey) return;
    const u=new URL(anchor.href,location.href);
    if(u.origin!==location.origin) return;
    event.preventDefault();
    if(preview) history.replaceState(null,"",u.href);
    else if(u.href!==location.href) history.pushState(null,"",u.href);
    route=readRoute();
    closeMobile();
    draw();
    window.scrollTo(0,0);
    if(preview) announceRoute();
  });
  window.addEventListener("popstate",()=>{route=readRoute();closeMobile();draw();if(preview)announceRoute();});
  window.addEventListener("message",event=>{
    if(!framed||event.origin!==location.origin||event.source!==window.parent||event.data?.type!=="icelab-preview") return;
    const data=event.data.payload||event.data;
    if(!Array.isArray(data.rows)) return;
    const next={...route};
    if(Number.isInteger(data.section) && data.section>=-3 && data.section<groups.length) next.section=data.section;
    if(typeof data.sub==="string") next.sub=data.sub;
    if(data.item===null || typeof data.item==="string") next.item=data.item||null;
    if(next.section!==route.section||next.sub!==route.sub)next.page=1;
    if(Number.isInteger(data.page)&&data.page>0)next.page=data.page;
    preview=true;ready=true;editing=data.editing===true;
    rows=normalRows(data.rows);route=next;
    draw();
    history.replaceState(null,"",urlFor(route));
  });
  if(framed) send("icelab-ready");
  fetch(new URL("content/site.json",base),{cache:"no-cache"}).then(response=>{
    if(!response.ok) throw new Error("Content unavailable");
    return response.json();
  }).then(data=>{
    if(preview)return;
    if(!Array.isArray(data))throw new Error("Invalid content");
    rows=normalRows(data);ready=true;
    draw();
  }).catch(()=>{
    if(preview)return;
    main.innerHTML='<p class="notice" role="alert">网站内容加载失败，请刷新页面重试。</p>';
    renderNav();
    renderFooter();
  });
})();
