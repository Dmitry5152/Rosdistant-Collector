// ==UserScript==
// @name         Росдистант — сборщик учебных заданий
// @namespace    local.rosdistant.collector
// @version      1.1.0
// @description  Чтение курсов, заданий и оценок; локальный экспорт JSON без отправки данных.
// @match        https://edu.rosdistant.ru/*
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/Dmitry5152/Rosdistant-Collector/main/Rosdistant_Collector.user.js
// @downloadURL  https://raw.githubusercontent.com/Dmitry5152/Rosdistant-Collector/main/Rosdistant_Collector.user.js
// @grant        none
// ==/UserScript==
(() => {
  'use strict';
  if (window.top !== window.self || !location.pathname.startsWith('/my/study')) return;
  if (document.getElementById('rdc-panel')) return;
  const ORIGIN = location.origin, VERSION = '1.1.0';
  const TYPES = new Set(['assign','assignment','quiz','workshop','lesson','page','book','resource','folder','url','choice','feedback','scorm','h5pactivity','data','forum','lti','wiki','glossary','survey','chat','journal','attendance']);
  const DETAIL = new Set(['assign','assignment','quiz','workshop','folder','choice','feedback','attendance']);
  const LIMIT = 300;
  let controller = null, report = null, running = false, done = 0, archive = null;
  const clean = s => String(s || '').replace(/\u00a0/g,' ').replace(/[\t ]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').replace(/[\w.+-]+@[\w.-]+\.[a-zа-я]{2,}/gi,'[email скрыт]').trim();
  function urlOf(s, base = location.href) { try { const u = new URL(s,base); return u.origin === ORIGIN && /^https:$/.test(u.protocol) ? u : null; } catch { return null; } }
  function idOf(u) { const i = u?.searchParams.get('id'); return /^\d+$/.test(i || '') ? i : null; }
  function canonical(u) { return `${ORIGIN}${u.pathname}?id=${idOf(u)}`; }
  function area(doc) { return doc.querySelector('#region-main, [role="main"], main, #page-content') || doc.body; }
  function textOf(el, limit=50000) {
    if (!el) return '';
    const c = el.cloneNode(true);
    c.querySelectorAll('script,style,noscript,svg,iframe,canvas,nav,header,footer,aside,input,textarea,select,button,#rdc-panel,.usermenu,.logininfo,.breadcrumb,[hidden],[aria-hidden="true"]').forEach(x=>x.remove());
    c.querySelectorAll('br, p, div, li, tr, h1,h2,h3,h4,h5,h6,section,article,dt,dd').forEach(x=>x.append('\n'));
    c.querySelectorAll('td,th').forEach(x=>x.append(' | '));
    return clean(c.textContent).slice(0,limit);
  }
  function safeLink(u) {
    if (!u) return null;
    const copy = new URL(u.href); copy.hash='';
    for (const k of [...copy.searchParams.keys()]) if (!['id','chapterid','forcedownload'].includes(k)) copy.searchParams.delete(k);
    return copy.href;
  }
  function attachments(el,base) {
    const out = new Map();
    for (const a of el.querySelectorAll('a[href]')) {
      const u=urlOf(a.getAttribute('href'),base); if (!u) continue;
      if (!/\/(?:pluginfile|draftfile|file)\.php(?:\/|$)/i.test(u.pathname) && !/\.(?:pdf|docx?|xlsx?|pptx?|zip|rar|7z|txt|csv|odt|rtf|ipynb|py|java|cpp|sql|png|jpe?g)$/i.test(u.pathname)) continue;
      if (/\/draftfile\.php|\/user\/|\/private\//i.test(u.pathname)) continue;
      const link=safeLink(u); out.set(link,{name:clean(a.textContent || a.getAttribute('title') || u.pathname.split('/').pop()),url:link});
    }
    return [...out.values()];
  }
  function courseContext(a) {
    let best = clean(a.textContent); let p=a.parentElement;
    for (let i=0;p && i<6;i++,p=p.parentElement) {
      const t=textOf(p,2200); const ids=new Set([...p.querySelectorAll('a[href]')].map(x=>urlOf(x.getAttribute('href'))).filter(u=>u?.pathname==='/course/view.php' && idOf(u)).map(idOf));
      if (ids.size>1 || t.length>1800 || p.matches('body,main,#region-main,#page-content')) break;
      if (t.length>best.length) best=t;
      if (/сдано заданий|набрано баллов/i.test(t)) break;
    }
    return best;
  }
  function courses() {
    const found=new Map();
    for (const a of area(document).querySelectorAll('a[href], [data-href], [data-url], [onclick]')) {
      const candidates=[a.getAttribute('href'),a.getAttribute('data-href'),a.getAttribute('data-url'),(a.getAttribute('onclick')||'').match(/(?:https:\/\/edu\.rosdistant\.ru)?\/course\/view\.php\?id=\d+/)?.[0]];
      const u=candidates.map(x=>urlOf(x)).find(x=>x?.pathname==='/course/view.php' && idOf(x)); const id=idOf(u); if (!id || u.pathname!=='/course/view.php') continue;
      const name=clean(a.textContent || a.getAttribute('title') || a.getAttribute('aria-label'));
      const ctx=courseContext(a); const old=found.get(id);
      if (!old || (name.length>old.name.length && name.length<300) || ctx.length>old.dashboardText.length) found.set(id,{id,name:name.length && name.length<300?name:(old?.name||`Курс ${id}`),url:canonical(u),dashboardText:ctx});
    }
    return [...found.values()];
  }
  function activityList(doc,base) {
    const found=new Map(); const el=area(doc);
    for (const a of el.querySelectorAll('a[href]')) {
      const u=urlOf(a.getAttribute('href'),base); const id=idOf(u); const type=u?.pathname.match(/^\/mod\/([a-z0-9_]+)\/view\.php$/)?.[1];
      if (!id || !type || !TYPES.has(type)) continue;
      const link=canonical(u), block=a.closest('li.activity,.activity,.activity-item,[data-activityname],.mod-indent-outer,tr');
      const title=clean(a.querySelector('.instancename')?.textContent || a.textContent || a.title || `Задание ${id}`);
      const ctx=textOf(block || a.parentElement,10000);
      const section=block?.closest('li.section,.course-section,[id^="section-"]');
      const item={id,type,title,url:link,section:clean(section?.querySelector('.sectionname,.section-title,h3,h2')?.textContent),courseContext:ctx};
      if (!found.has(link) || ctx.length>found.get(link).courseContext.length) found.set(link,item);
    }
    // Also record restricted activities without hyperlinks, so locked tasks are visible.
    const restricted=[...el.querySelectorAll('li.activity,.activity-item')].filter(x=>!x.querySelector('a[href*="/mod/"]')).map(x=>textOf(x,5000)).filter(Boolean);
    return {activities:[...found.values()],restricted:[...new Set(restricted)]};
  }
  function tableData(el) {
    return [...el.querySelectorAll('table')].slice(0,25).map(t=>[...t.querySelectorAll('tr')].slice(0,350).map(r=>[...r.querySelectorAll('th,td')].map(c=>textOf(c,3500)))).filter(t=>t.length);
  }
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  async function get(url) {
    if (controller.signal.aborted) throw new Error('Остановлено');
    // Only explicit read-only page routes, never action/attempt/submission URLs.
    const u=urlOf(url);
    if (!u || !idOf(u) || !(/^\/course\/view\.php$|^\/grade\/report\/user\/index\.php$/.test(u.pathname) || (DETAIL.has(u.pathname.match(/^\/mod\/([a-z0-9_]+)\/view\.php$/)?.[1])))) throw new Error('Маршрут не разрешён');
    if (++done>LIMIT) throw new Error('Достигнут лимит запросов');
    const local=new AbortController(); const abort=()=>local.abort(); controller.signal.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,25000);
    try {
      const r=await fetch(url,{credentials:'same-origin',signal:local.signal,redirect:'follow',cache:'no-store',headers:{Accept:'text/html'}});
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const final=urlOf(r.url); if (!final || /\/login\//.test(final.pathname)) throw new Error('Требуется повторный вход');
      if (!/^text\/html|application\/xhtml\+xml/i.test(r.headers.get('content-type')||'')) throw new Error('Ответ не является HTML');
      const html=await r.text(); const doc=new DOMParser().parseFromString(html,'text/html');
      if (doc.querySelector('form#login,form[action*="/login/index.php"] input[name="password"]')) throw new Error('Требуется повторный вход');
      if (doc.querySelector('.errorbox,.alert-danger') && !doc.querySelector('.course-content,.activity-header,.submissionstatustable,.gradereport-user')) throw new Error(textOf(doc.querySelector('.errorbox,.alert-danger'),400)||'Ошибка доступа');
      return {doc,base:r.url};
    } finally {clearTimeout(timer);controller.signal.removeEventListener('abort',abort);}
  }
  async function pool(items,n,fn) {
    let i=0; await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{while(i<items.length && !controller.signal.aborted && done<LIMIT){const item=items[i++]; await fn(item); await sleep(350);}}));
  }
  function issue(url,e) { report.errors.push({url,error:clean(e.message||e)}); }
  const panel=document.createElement('div'); panel.id='rdc-panel';
  panel.style.cssText='position:fixed;right:16px;bottom:16px;z-index:2147483647;width:310px;max-width:90vw;background:#142236;color:#fff;border:1px solid #53677e;border-radius:12px;padding:14px;box-shadow:0 6px 24px #0005;font:14px/1.45 Arial,sans-serif;';
  panel.innerHTML='<div style="font-weight:700;font-size:16px;margin-bottom:8px">Росдистант — выгрузка v1.1.0</div><div id="rdc-status" style="white-space:pre-wrap;margin:8px 0">Готово к сбору данных</div><label style="display:block;margin-bottom:10px;color:#dce7f3"><input type="checkbox" id="rdc-deep" checked> Читать условия заданий и оценки</label><label style="display:block;margin-bottom:10px;color:#dce7f3"><input type="checkbox" id="rdc-files" checked> Скачать документы в ZIP</label><div style="display:flex;gap:6px;flex-wrap:wrap"><button id="rdc-start">Собрать</button><button id="rdc-stop" disabled>Стоп</button><button id="rdc-save" disabled>Скачать отчёт</button></div><div style="font-size:11px;color:#c3d2e0;margin-top:8px">Без отправки работ и запуска тестов. Сайт может учитывать просмотры. Данные остаются у тебя.</div>';
  document.body.append(panel);
  for(const b of panel.querySelectorAll('button')) b.style.cssText='cursor:pointer;border:0;border-radius:6px;padding:7px 10px;background:#dce7f3;color:#142236;font:600 12px Arial;';
  const $=id=>panel.querySelector('#rdc-'+id), status=t=>{$('status').textContent=t;};
  // ZIP32, store mode (no external library or remote code), UTF-8 filenames.
  const encoder = new TextEncoder();
  const crcTable = Uint32Array.from({length:256},(_,i)=>{
    let v=i;for(let j=0;j<8;j++)v=(v>>>1)^((v&1)?0xedb88320:0);return v>>>0;
  });
  function crc32(bytes){let v=0xffffffff;for(const b of bytes)v=(v>>>8)^crcTable[(v^b)&255];return (v^0xffffffff)>>>0;}
  function zipParts(entries) {
    const parts=[],central=[];let offset=0,centralSize=0;
    for(const entry of entries){
      const name=encoder.encode(entry.path),data=entry.bytes,crc=crc32(data);
      const local=new Uint8Array(30),l=new DataView(local.buffer);
      l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);
      l.setUint32(14,crc,true);l.setUint32(18,data.length,true);l.setUint32(22,data.length,true);l.setUint16(26,name.length,true);
      const head=new Uint8Array(46),h=new DataView(head.buffer);
      h.setUint32(0,0x02014b50,true);h.setUint16(4,20,true);h.setUint16(6,20,true);h.setUint16(8,0x800,true);h.setUint16(14,33,true);
      h.setUint32(16,crc,true);h.setUint32(20,data.length,true);h.setUint32(24,data.length,true);h.setUint16(28,name.length,true);h.setUint32(42,offset,true);
      parts.push(local,name,data);central.push(head,name);offset+=local.length+name.length+data.length;centralSize+=head.length+name.length;
    }
    const end=new Uint8Array(22),e=new DataView(end.buffer);
    e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
    return [...parts,...central,end];
  }
  const FILE_LIMIT=25*1024*1024, TOTAL_LIMIT=150*1024*1024, MAX_FILES=200;
  function fileRoute(u){
    return u && (/^\/manual_files\/[^/]+$/i.test(u.pathname) || /^\/pluginfile\.php\/\d+\/(?:mod_assign\/intro|mod_folder\/content|mod_resource\/content|mod_page\/intro|mod_page\/content|course\/section)\//i.test(u.pathname))
      && /\.(?:pdf|docx?|xlsx?|pptx?|zip|rar|7z|txt|csv|odt|ods|rtf|ipynb|py|java|cpp|sql|png|jpe?g|webp|gif|html?|css|js)$/i.test(u.pathname);
  }
  function safePart(value,max=70){
    let s=String(value||'Файл').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim().replace(/^[. ]+|[. ]+$/g,'');
    if(!s)s='Файл';if(/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(s))s='_'+s;
    return Array.from(s).slice(0,max).join('').replace(/[. ]+$/g,'')||'Файл';
  }
  function planFiles(){
    const jobs=new Map(),used=new Set();
    function add(a,course,activity){
      const u=urlOf(a.url);if(!fileRoute(u)){a.downloadStatus='skipped: unsupported route or extension';return;}
      u.search='';u.hash='';const key=u.href;
      if(jobs.has(key)){jobs.get(key).refs.push(a);return;}
      let base;try{base=decodeURIComponent(u.pathname.split('/').pop());}catch{base=u.pathname.split('/').pop();}
      const m=base.match(/(\.[a-z0-9]+)$/i),ext=m?m[1]:'',stem=safePart(ext?base.slice(0,-ext.length):base,75);
      const folder=u.pathname.startsWith('/manual_files/')?'Общие шаблоны':safePart(course.name,52)+'_'+course.id+'/'+(activity?safePart(activity.title,48)+'_'+activity.id:'Материалы курса');
      let path=folder+'/'+stem+ext,n=2;while(used.has(path.toLowerCase()))path=folder+'/'+stem+'_'+n+++ext;
      used.add(path.toLowerCase());jobs.set(key,{url:key,path,refs:[a]});
    }
    for(const c of report.courses){for(const a of c.attachments||[])add(a,c,null);for(const act of c.activities||[])for(const a of act.details?.attachments||[])add(a,c,act);}
    return [...jobs.values()];
  }
  async function getFile(job,maxBytes){
    if(controller.signal.aborted)throw Error('Остановлено');
    const u=urlOf(job.url);if(!fileRoute(u))throw Error('Недопустимый адрес файла');
    const local=new AbortController(),abort=()=>local.abort();
    controller.signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,60000);
    try{
      const r=await fetch(u.href,{credentials:'same-origin',signal:local.signal,redirect:'error',cache:'no-store'});
      if(!r.ok)throw Error('HTTP '+r.status);
      const type=r.headers.get('content-type')||'';
      if(/text\/html|application\/xhtml|application\/json/i.test(type))throw Error('Вместо документа получена веб-страница или JSON');
      if(Number(r.headers.get('content-length'))>maxBytes)throw Error('Превышен лимит размера');
      if(!r.body)throw Error('Пустой ответ');
      const reader=r.body.getReader(),chunks=[];let size=0;
      try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes){await reader.cancel();throw Error('Превышен лимит размера');}chunks.push(value);}}
      finally{reader.releaseLock();}
      if(!size)throw Error('Пустой файл');
      const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
      const ext=u.pathname.split('.').pop().toLowerCase();
      if(['docx','xlsx','pptx','odt','ods','zip','ipynb'].includes(ext)&&ext!=='ipynb'&&!(bytes[0]===80&&bytes[1]===75))throw Error('Файл не соответствует формату ZIP/Office');
      if(ext==='pdf'&&!(bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70))throw Error('Файл не соответствует формату PDF');
      if(/^\s*(?:<!doctype html|<html|<form)/i.test(new TextDecoder().decode(bytes.slice(0,300))))throw Error('Вместо файла получена страница сайта');
      return bytes;
    }finally{clearTimeout(timer);controller.signal.removeEventListener('abort',abort);}
  }
  async function collectFiles(){
    const jobs=planFiles(),entries=[],manifest=[];let total=0;
    report.documents={planned:jobs.length,downloaded:0,bytes:0,complete:false,files:manifest};
    for(let i=0;i<jobs.length;i++){
      const job=jobs[i],item={url:job.url,path:job.path};
      manifest.push(item);
      try{
        if(controller.signal.aborted)throw Error('Остановлено');
        if(i>=MAX_FILES||total>=TOTAL_LIMIT)throw Error('Достигнут лимит архива');
        status('Скачивание документов: '+(i+1)+'/'+jobs.length+'\n'+job.path+'\nПолучено: '+(total/1048576).toFixed(1)+' МБ');
        const bytes=await getFile(job,Math.min(FILE_LIMIT,TOTAL_LIMIT-total));
        entries.push({path:job.path,bytes});total+=bytes.length;item.status='downloaded';item.bytes=bytes.length;
        for(const a of job.refs){a.archivePath=job.path;a.downloadStatus='downloaded';}
        await sleep(200);
      }catch(e){item.status='failed';item.error=clean(e.message||e);for(const a of job.refs){a.downloadStatus='failed';a.downloadError=item.error;}}
    }
    Object.assign(report.documents,{downloaded:entries.length,bytes:total,complete:entries.length===jobs.length&&!controller.signal.aborted});
    return entries;
  }
  function save() {
    if(!report) return;
    const blob=archive||new Blob([JSON.stringify(report,null,2)],{type:'application/json;charset=utf-8'}); const href=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=href;a.download=`Rosdistant_${new Date().toISOString().replace(/[:.]/g,'-')}.${archive?'zip':'json'}`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),30000);
  }
  async function start() {
    if(running) return; running=true;archive=null;done=0;controller=new AbortController();$('start').disabled=true;$('stop').disabled=false;$('save').disabled=true;
    const withFiles=$('files').checked; const deep=$('deep').checked||withFiles; const list=courses();
    report={version:VERSION,collectedAt:new Date().toISOString(),source:ORIGIN+location.pathname,deep,complete:false,requestLimit:LIMIT,dashboardText:textOf(area(document),40000),courses:list,errors:[],dashboardLinks:[...new Map([...area(document).querySelectorAll('a[href]')].map(a=>{const u=urlOf(a.getAttribute('href'));if(!u || !/\/(course|my|mod|grade)\//.test(u.pathname) || /attempt|submit|edit|delete|action|logout/i.test(u.pathname))return null;return [safeLink(u),{name:clean(a.textContent).slice(0,250),url:safeLink(u)}];}).filter(Boolean)).values()].slice(0,300)};
    try {
      if (!list.length) { report.errors.push({error:'Не обнаружены стандартные ссылки на курсы. Откройте/разверните список дисциплин и попробуйте снова.'}); status('Курсы не найдены. Диагностический Отчёт будет скачан автоматически.');return; }
      let ci=0; const detailJobs=[];
      await pool(list,2,async c=>{
        status(`Курсы: ${ci}/${list.length}\n${c.name}\nЗапросов: ${done}`);
        try {
          const {doc,base}=await get(c.url);const el=area(doc); const result=activityList(doc,base);Object.assign(c,result,{pageTitle:clean(doc.querySelector('h1')?.textContent||doc.title),courseText:textOf(el,75000),attachments:attachments(el,base)});
          if(deep){for(const a of c.activities) if(DETAIL.has(a.type)) detailJobs.push(a);detailJobs.push({gradeFor:c,url:`${ORIGIN}/grade/report/user/index.php?id=${c.id}`});}
        }catch(e){issue(c.url,e);c.error=clean(e.message);}
        ci++;
      });
      let ai=0;
      await pool(detailJobs,3,async a=>{
        status(`Курсы: ${ci}/${list.length}\nЗадания и оценки: ${ai}/${detailJobs.length}\nЗапросов: ${done}`);
        try{const {doc,base}=await get(a.url);const el=area(doc);const page={title:clean(doc.querySelector('h1')?.textContent||doc.title),text:textOf(el,100000),tables:tableData(el),attachments:attachments(el,base)};
          if(a.gradeFor) a.gradeFor.grades=page; else a.details=page;
        }catch(e){issue(a.url,e);if(a.gradeFor)a.gradeFor.gradesError=clean(e.message);else a.error=clean(e.message);}
        ai++;
      });
      report.summary={courses:list.length,coursesRead:list.filter(c=>c.activities).length,activities:list.reduce((s,c)=>s+(c.activities?.length||0),0),detailPagesPlanned:detailJobs.length,detailPagesProcessed:ai,detailPagesRead:list.reduce((s,c)=>s+(c.grades?1:0)+(c.activities||[]).filter(a=>a.details).length,0),requests:done,errors:report.errors.length};
      report.complete=!controller.signal.aborted && ci===list.length && ai===detailJobs.length && !report.errors.length;
      status(`${controller.signal.aborted?'Остановлено':report.complete?'Сбор завершён':'Сбор завершён частично'}\nКурсов: ${list.length}\nЭлементов: ${report.summary.activities}\nОшибок: ${report.errors.length}\nJSON будет скачан автоматически.`);
    }catch(e){issue(location.href,e);status('Ошибка: '+clean(e.message)+'\nЧастичный JSON будет скачан автоматически.');}
    finally{
      let entries=null;
      try{
        if(withFiles)entries=await collectFiles();
        report.finishedAt=new Date().toISOString();
        if(entries!==null){
          status('Формирование ZIP…');
          const json=encoder.encode(JSON.stringify(report,null,2));
          archive=new Blob(zipParts([{path:'report.json',bytes:json},...entries]),{type:'application/zip'});
        }
      }catch(e){report.archiveError=clean(e.message||e);archive=null;report.finishedAt=new Date().toISOString();}
      running=false;$('start').disabled=false;$('stop').disabled=true;$('save').disabled=false;
      const d=report.documents;
      status((report.complete?'Сбор страниц завершён':'Частичный отчёт')+'\nКурсов: '+report.courses.length+(d?'\nДокументов: '+d.downloaded+'/'+d.planned:'')+(report.archiveError?'\nОшибка ZIP: '+report.archiveError:''));
      try{save();status($('status').textContent+'\nЗапущено скачивание '+(archive?'ZIP':'JSON')+'. Если файл не появился, нажми «Скачать отчёт».');}
      catch(e){status($('status').textContent+'\nАвтоскачивание не удалось: '+clean(e.message)+'\nНажми «Скачать отчёт».');}
    }
  }
  $('start').onclick=start;$('stop').onclick=()=>{controller?.abort();status('Остановка запросов…');};$('save').onclick=save;
})();
