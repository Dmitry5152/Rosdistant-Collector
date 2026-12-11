// ==UserScript==
// @name         Росдистант — сборщик учебных заданий
// @namespace    local.rosdistant.collector
// @version      1.5.94
// @description  Курсы, оценки, учебные материалы, аудио, диагностика SCORM и локальная выгрузка Проективы.
// @match        https://edu.rosdistant.ru/*
// @match        https://proektiva.tltsu.ru/*
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/Dmitry5152/Rosdistant-Collector/feature/all-quiz-answers-v152/Rosdistant_Collector.user.js
// @downloadURL  https://raw.githubusercontent.com/Dmitry5152/Rosdistant-Collector/feature/all-quiz-answers-v152/Rosdistant_Collector.user.js
// @grant        none
// ==/UserScript==



/* Visible Rise matching review; no raw application state or grade writes. */
const RDCMatchReview=(()=>{
  const norm=x=>String(x??'').replace(/\s+/g,' ').trim();
  function visual(e){
    if(!e?.isConnected||!e.getClientRects().length)return false;
    const w=e.ownerDocument.defaultView;
    for(let n=e;n?.nodeType===1;n=n.parentElement){const c=w.getComputedStyle(n);if(n.hidden||c.display==='none'||c.visibility==='hidden'||c.visibility==='collapse'||c.opacity==='0')return false;}
    return true;
  }
  function lists(block){
    const match=block?.querySelector('.quiz-match');if(!match)return null;
    const all=Array.from(match.querySelectorAll('.quiz-match__list:not(.quiz-match__list--results)'));if(all.length!==2)return null;
    const left=Array.from(all[0].querySelectorAll('li.quiz-match__item--draggable')).filter(visual);
    const right=Array.from(all[1].querySelectorAll('li')).filter(visual);
    return {match,left,right,words:left.map(e=>norm(e.innerText)),definitions:right.map(e=>norm(e.innerText))};
  }
  function permutation(words,positions){
    const n=words.length;return n>0&&positions.length===n&&words.every(Boolean)&&new Set(words).size===n&&positions.every(p=>Number.isInteger(p)&&p>=1&&p<=n)&&new Set(positions).size===n;
  }
  function read(block){
    const v=lists(block);if(!v||!v.match.classList.contains('quiz-match--completed'))return null;
    const rows=Array.from(v.match.querySelectorAll('.quiz-match__list--results .quiz-match__item-feedback')).filter(visual);
    if(rows.length!==v.words.length)return null;
    const positions=rows.map((row,i)=>{
      const bubble=row.querySelector('.quiz-match__item-feedback-bubble');
      if(bubble){const t=norm(bubble.innerText||bubble.textContent);return /^\d+$/.test(t)?Number(t):0;}
      return !norm(row.innerText)&&row.querySelector('span,svg')?i+1:0;
    });
    if(!permutation(v.words,positions))return null;
    return {words:v.words,definitions:v.definitions,positions,desired:v.words.slice().sort((a,b)=>positions[v.words.indexOf(a)]-positions[v.words.indexOf(b)]),rows:v.words.map((word,i)=>({word,current:i+1,target:positions[i],correct:positions[i]===i+1}))};
  }
  function popupMatches(g,win=window){
    const expected={'228600':['1654','3512'],'228601':['1655','3514'],'228602':['1656','3516'],'228605':['1657','3518'],'228606':['1658','3520'],'228607':['1659','3522'],'228610':['1660','3524'],'228611':['1661','3526'],'228612':['1662','3528']}[g?.id];
    if(!expected||!g?.startedAt||g.until<=Date.now())return false;
    try{const u=new URL(win.location.href);return u.origin==='https://edu.rosdistant.ru'&&u.pathname==='/mod/scorm/player.php'&&u.searchParams.get('a')===expected[0]&&u.searchParams.get('scoid')===expected[1]&&win.performance.timeOrigin>=g.startedAt-1000;}catch{return false;}
  }
  return {visual,lists,read,permutation,popupMatches};
})();

/* Read-only diagnostics: actual visible restrictions and graded question feedback. */
const RDCReviewAudit=(()=>{
  'use strict';
  const origin='https://edu.rosdistant.ru';
  const flat=x=>String(x??'').replace(/\s+/g,' ').trim();
  function text(el){if(!el)return '';const c=el.cloneNode(true);c.querySelectorAll('script,style,input,button,.accesshide,.sr-only,.visually-hidden,[hidden]').forEach(x=>x.remove());c.querySelectorAll('br,p,li,div').forEach(x=>x.append(' '));return flat(c.textContent).slice(0,12000);}
  function link(a,base){try{const u=new URL(a?.getAttribute('href')||a?.getAttribute('data-rdc-href')||'',base);if(u.origin!==origin||!/^\/mod\/[a-z0-9_]+\/view\.php$/.test(u.pathname)||!/^[1-9]\d*$/.test(u.searchParams.get('id')||''))return null;return origin+u.pathname+'?id='+u.searchParams.get('id');}catch{return null;}}
  const titleOf=e=>text(e.querySelector('.instancename,.activityname,.activity-name,.sectionname,.section-title'))||flat(e.getAttribute('data-activityname'))||'Без названия';
  const key=x=>flat(x).toLowerCase().replace(/ё/g,'е');
  function restrictions(doc,base){
    const root=doc.querySelector('#region-main,.course-content')||doc.body;if(!root)return [];
    const elements=[...root.querySelectorAll('li.activity,.activity-item,li.section,.course-section')].filter(e=>!e.matches('.activity-item')||!e.closest('li.activity'));
    const index=elements.map(e=>{
      const section=e.matches('li.section,.course-section'),title=titleOf(e),id=(e.id||'').match(/^module-(\d+)$/)?.[1]||e.getAttribute('data-cmid')||null;
      const type=section?'section':String(e.className||'').match(/\bmodtype_([a-z0-9_]+)\b/)?.[1]||'activity';
      const a=e.querySelector('.activityinstance a[href],.activityname a[href],a.aalink[href],.activityinstance a[data-rdc-href]');
      const url=section?null:link(a,base);
      const blocks=[...e.querySelectorAll(section?'.section_availability,.availabilityinfo.isrestricted':'.availabilityinfo,.availability-info,.availabilityinfo-container,[data-region="availabilityinfo"]')].filter(x=>x.closest('li.activity,.activity-item,li.section,.course-section')===e&&/ограничено|недоступно|restricted|not available/i.test(text(x)));
      const conditions=blocks.map(b=>text(b)).filter(Boolean);
      return {e,id,type,title,url,blocks,conditions};
    });
    const output=[];
    for(const x of index.filter(v=>v.conditions.length)){
      const refs=[];
      for(const b of x.blocks){
        const nodes=[...b.querySelectorAll('strong,b,a[href],a[data-rdc-href]')].filter(n=>!n.parentElement?.closest('strong,b'));
        for(const n of nodes){
          const name=text(n);if(!name||name.length>500)continue;
          const a=n.matches('a')?n:n.querySelector('a');
          const url=link(a,base);
          const matches=index.filter(z=>url?z.url===url:key(z.title)===key(name));
          const target=matches.length===1?matches[0]:null;
          refs.push({title:name,url:target?.url||url||null,id:target?.id||null,restricted:target?!!target.conditions.length:null,match:target?'unique':matches.length>1?'ambiguous':'unresolved'});
        }
      }
      const unique=[...new Map(refs.map(v=>[(v.id||v.url||v.title),v])).values()];
      output.push({id:x.id,type:x.type,title:x.title,url:x.url,section:text(x.e.closest('li.section,.course-section')?.querySelector('.sectionname,.section-title')),state:'locked',reason:x.conditions.join('\n'),prerequisites:unique,conditionLogic:'raw_text_authoritative'});
    }
    const byId=new Map(output.filter(x=>x.id).map(x=>[x.id,x]));
    function trace(x,seen=new Set()){
      if(x.id&&seen.has(x.id))return [{title:x.title,id:x.id,url:null,reason:'Циклическая зависимость — проверить вручную'}];
      const next=new Set(seen);if(x.id)next.add(x.id);
      if(!x.prerequisites.length)return [{title:x.title,id:x.id,url:null,reason:x.reason}];
      return x.prerequisites.flatMap(p=>p.id&&byId.has(p.id)?trace(byId.get(p.id),next):[{title:p.title,id:p.id,url:p.url,reason:p.match==='unique'?'Проверить и выполнить указанное условие':'Проверить точное условие вручную'}]);
    }
    for(const x of output)x.firstSteps=[...new Map(trace(x).map(p=>[(p.id||p.url||p.title),p])).values()];
    return output;
  }
  function review(doc,rawUrl){
    const u=new URL(rawUrl,origin),attempt=u.searchParams.get('attempt');if(u.origin!==origin||u.pathname!=='/mod/quiz/review.php'||!/^[1-9]\d*$/.test(attempt||''))throw Error('Неверный адрес просмотра');
    const root=doc.querySelector('#region-main')||doc.body;
    if(!root)throw Error('Нет области просмотра');
    const summary=[...root.querySelectorAll('table.quizreviewsummary tr,table.quizreviewsummarytable tr')].map(r=>[...r.cells].map(c=>text(c))).filter(r=>r.length>=2).map(([label,value])=>({label,value}));
    const questions=[];
    for(const q of root.querySelectorAll('.que')){
      const classes=[...q.classList];const state=['incorrect','partiallycorrect','notanswered','gaveup','correct','complete','requiresgrading'].find(k=>classes.includes(k))||'unknown';
      const prompt=q.querySelector('.qtext'),number=flat(q.querySelector('.qno')?.textContent)||null;
      const options=[];
      for(const input of q.querySelectorAll('.answer input[type="radio"],.answer input[type="checkbox"]')){
        const row=input.closest('.r0,.r1')||input.parentElement, label=[...row.querySelectorAll('[data-region="answer-label"],label')].find(x=>x.getAttribute('for')===input.id||x.id===input.id+'_label')||row.querySelector('[data-region="answer-label"],label');
        const verdict=row.classList.contains('incorrect')?'incorrect':row.classList.contains('partiallycorrect')?'partiallycorrect':row.classList.contains('correct')?'correct':null;
        options.push({key:input.name||null,text:text(label||row),selected:!!input.checked,verdict,feedbackIcons:[...row.querySelectorAll('img[alt]')].map(i=>flat(i.alt)).filter(Boolean)});
      }
      for(const input of q.querySelectorAll('.answer input[type="text"],.answer input[type="number"],.answer textarea,.answer select')){
        options.push({key:input.name||null,text:text(input.parentElement.querySelector('label')),selectedValue:input.tagName==='SELECT'?flat(input.selectedOptions?.[0]?.textContent):String(input.value||'').slice(0,4000),verdict:null});
      }
      questions.push({id:q.id||null,number,state,prompt:text(prompt),marks:text(q.querySelector('.grade')),statusText:text(q.querySelector('.state')),options,feedback:[...q.querySelectorAll('.outcome,.specificfeedback,.generalfeedback,.rightanswer')].map(text).filter(Boolean),images:[...prompt?.querySelectorAll('img')||[]].map(i=>({alt:flat(i.alt),present:true})),hasImage:!!prompt?.querySelector('img')});
    }
    const nav=[...doc.querySelectorAll('.qnbutton[id^="quiznavbutton"]')].map(a=>({slot:a.id.replace('quiznavbutton',''),state:['incorrect','partiallycorrect','notanswered','gaveup','correct','requiresgrading'].find(k=>a.classList.contains(k))||'unknown',label:text(a)}));
    const courseId=[...doc.body.classList].map(c=>c.match(/^course-([1-9]\d*)$/)?.[1]).find(Boolean)||null;
    const quizId=u.searchParams.get('cmid')||[...doc.body.classList].map(c=>c.match(/^cmid-([1-9]\d*)$/)?.[1]).find(Boolean)||null;
    const bad=questions.filter(q=>['incorrect','partiallycorrect','notanswered','gaveup'].includes(q.state));
    return {courseId,quizId,attempt,title:flat(doc.title),summary,questions,errors:bad,nav,coverage:{read:questions.length,expected:nav.length||null,complete:nav.length?questions.length===nav.length:null},limitations:['Вердикты вариантов считываются только если показаны Moodle. Отсутствие отметки не означает правильность или неправильность.','Скрытый ключ не извлекается. Изображения только отмечаются, без скачивания.']};
  }
  function download(name,data){const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download=name+'_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);}
  function reviewLinks(doc,base){
    const out=new Map();for(const a of doc.querySelectorAll('table.quizattemptsummary a[href]')){
      try{const u=new URL(a.getAttribute('href'),base);if(u.origin!==origin||u.pathname!=='/mod/quiz/review.php'||!/^[1-9]\d*$/.test(u.searchParams.get('attempt')||''))continue;
      const row=a.closest('tr');if(!row||!/заверш[её]н|finished|закончена/i.test(text(row)))continue;
      const id=u.searchParams.get('attempt');const q=new URL(origin+'/mod/quiz/review.php');q.searchParams.set('attempt',id);const cmid=u.searchParams.get('cmid')||new URL(base).searchParams.get('id');if(/^[1-9]\d*$/.test(cmid||''))q.searchParams.set('cmid',cmid);q.searchParams.set('showall','1');out.set(id,q.href);
      }catch{}
    }return [...out.values()];
  }
  return {restrictions,review,reviewLinks,download};
})();

/* Compact, local-only diagnostic snapshot. No raw scripts, form values or session storage. */
(() => {
  'use strict';
  if(window.top!==window.self||!['https://edu.rosdistant.ru','https://proektiva.tltsu.ru'].includes(location.origin)||document.getElementById('rdc-diagnostic'))return;
  const VERSION='1.5.94', MAX_NODES=1800, MAX_CONTROLS=350, MAX_HTML=150000;
  const skip='script,style,noscript,svg,canvas,iframe,frame,object,embed,template,header,footer,.usermenu,.logininfo,.profileblock,[data-region="message-drawer"],[data-region="popover-region"],#rdc-panel,#rdc-quiz,#rdc-course-quiz,#rdc-quiz-ready,#rdc-quiz-finish,#rdc-diagnostic,#rdc-ui-diagnostic,#rdc-ui-dock,#rdc-assign-upload,#rdc-debt-audit,#rdc-all-quiz-archive,#rdc-all-answers,.rdc-ui-toolbar';
  const norm=s=>String(s??'').replace(/\s+/g,' ').trim();
  function redact(s,limit=300){
    return norm(s).replace(/[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/gu,'[email]')
      .replace(/(?:\+7|8)[\s()-]*\d{3}[\s()-]*\d{3}[\s()-]*\d{2}[\s()-]*\d{2}(?!\d)/g,'[phone]')
      .replace(/\b(?:sesskey|csrf(?:token)?|token|password|authorization|apikey|sessionid|access_token|refresh_token)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi,'[redacted]')
      .replace(/\bBearer\s+[A-Za-z0-9._~+\/=-]+/gi,'[redacted]')
      .replace(/\b[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\b/g,'[redacted]')
      .slice(0,limit);
  }
  function safeURL(raw,base=location.href){
    if(!raw)return null;
    try{
      const u=new URL(raw,base);
      if(!['https:','http:'].includes(u.protocol)||u.username||u.password)return null;
      if(u.origin!==location.origin)return {origin:u.origin,external:true};
      if(/\/(?:login|logout|user|message|private|draftfile|oauth|sso|token|password|profile|auth)(?:\/|\.php|$)/i.test(u.pathname))return {path:'[private route]'};
      // Keep public activity routes and IDs only; never export arbitrary query strings or fragments.
      const out={path:u.pathname};
      if(/^\/(?:course\/view|mod\/[a-z0-9_]+\/(?:view|attempt|review|startattempt)|grade\/report\/user\/index)\.php$/.test(u.pathname)){
        const q={};
        for(const k of ['id','cmid','attempt','page','section','chapterid']){const v=u.searchParams.get(k);if(/^\d{1,12}$/.test(v||''))q[k]=v;}
        if(Object.keys(q).length)out.query=q;
      }
      return out;
    }catch{return null;}
  }
  function safeIdent(value,limit=140){
    const t=String(value||'');
    return /^[\w:.\- ]{1,140}$/.test(t)&&!/(?:sesskey|csrf|password|token|authorization|cookie|secret|apikey)/i.test(t)?t.slice(0,limit):null;
  }
  function visible(e){
    if(e.closest('[hidden],[aria-hidden="true"]'))return false;
    const w=e.ownerDocument.defaultView;if(!w||!e.getClientRects().length)return false;for(let n=e;n&&n.nodeType===1;n=n.parentElement){const c=w.getComputedStyle(n);if(c.display==='none'||c.visibility==='hidden'||c.opacity==='0')return false;}return true;
  }
  function attributes(e){
    const out={};
    for(const k of ['id','class','name','type','role','data-action','data-region','data-for','data-type','data-toggle','data-target','aria-controls','aria-expanded','aria-disabled','aria-hidden','method','for']){
      const v=safeIdent(e.getAttribute(k),140);if(v)out[k]=v;
    }
    for(const k of ['href','action','src','formaction']){
      const v=safeURL(e.getAttribute(k),e.ownerDocument.location.href);if(v)out[k]=v;
    }
    if(e.disabled)out.disabled=true;if(e.required)out.required=true;
    return out;
  }
  function label(e){
    if(e.matches('input:not([type="submit"]):not([type="button"]):not([type="reset"]),textarea,select')){
      return redact(e.getAttribute('aria-label')||e.labels?.[0]?.textContent||e.getAttribute('placeholder')||'',160);
    }
    return redact(e.getAttribute('aria-label')||e.getAttribute('title')||(e.matches('input[type="submit"],input[type="button"],input[type="reset"]')?e.value:e.textContent),180);
  }
  function describe(e){
    const out={tag:e.localName,attributes:attributes(e),visible:visible(e),label:label(e)};
    const events=Array.from(e.attributes).filter(a=>/^on[a-z]+$/i.test(a.name)).map(a=>a.name);
    if(events.length)out.inlineEvents=events;
    if(e.tagName==='SELECT')out.options=Array.from(e.options).slice(0,50).map(o=>redact(o.textContent,160));
    if(e.form)out.form={action:safeURL(e.form.getAttribute('action')),method:e.form.method,id:safeIdent(e.form.id)};
    return out;
  }
  function htmlSnapshot(root,options={}){
    // Construct new inert HTML: no scripts, styles, handlers, hidden fields or editable values.
    const host=document.createElement('div');let count=0,truncated=false;
    const tags=new Set('main section article div span p h1 h2 h3 h4 h5 h6 ul ol li table thead tbody tr th td form button input select option textarea label a details summary fieldset legend br img nav aside strong em b i code pre dl dt dd'.split(' '));
    function walk(node,parent,depth){
      if(count>=(options.maxNodes||MAX_NODES)||depth>45){truncated=true;return;}
      if(node.nodeType===3){
        if(parent.closest('textarea,[contenteditable="true"]'))return;
        const t=redact(node.textContent,options.learning?2000:240);if(t){parent.append(document.createTextNode(t+' '));count++;}return;
      }
      if(node.nodeType!==1||node.matches(skip)||node.matches('input[type="hidden"],input[type="password"],[contenteditable="true"]')||node.closest('[data-region="message-drawer"]'))return;
      const matchVisible=options.learning&&node.closest('.quiz-match__list')&&RDCMatchReview.visual(node);
      if(!matchVisible&&(node.matches('[hidden],[aria-hidden="true"]')||options.learning&&!visible(node)))return;
      const tag=tags.has(node.localName)?node.localName:'div';
      const n=document.createElement(tag),a=attributes(node);
      for(const [k,v] of Object.entries(a)){
        if(typeof v==='string'&&!['href','src','action','formaction'].includes(k))n.setAttribute(k,v);
        else if(v===true)n.setAttribute(k,'');
        else if(v&&typeof v==='object'&&v.path&&v.path!=='[private route]'){
          const q=v.query?new URLSearchParams(v.query).toString():'';
          n.setAttribute('data-rdc-'+k,v.path+(q?'?'+q:''));
        }
      }
      if(node.matches('input[type="submit"],input[type="button"],input[type="reset"]'))n.setAttribute('data-rdc-label',label(node));
      if(node.matches('img')&&node.alt)n.setAttribute('alt',redact(node.alt,100));
      if(options.learning){for(const k of ['aria-label','aria-checked','aria-selected','aria-pressed','title','draggable','tabindex']){if(node.hasAttribute(k))n.setAttribute(k,redact(node.getAttribute(k),250));}}
      parent.append(n);count++;
      for(const child of node.childNodes)walk(child,n,depth+1);
    }
    walk(root,host,0);let html=host.innerHTML;
    const max=options.maxHtml||MAX_HTML;if(html.length>max){html=html.slice(0,max);truncated=true;}
    return {html,nodes:count,truncated};
  }
  function jsInfo(doc=document){
    const scripts=Array.from(doc.scripts),external=[],inline=[];
    for(const script of scripts.slice(0,350)){
      if(script.hasAttribute('src')){
        const src=safeURL(script.getAttribute('src'),doc.location.href);
        if(src)external.push({src,type:safeIdent(script.type),async:script.async,defer:script.defer});
        continue;
      }
      const code=script.textContent||'';
      // Report only recognized API/module names, never literal JS or values.
      const modules=new Set(),hooks=new Set();
      for(const m of code.matchAll(/['"]((?:core|mod_quiz|mod_assign|theme_lambda|local_[a-z0-9_]+|block_[a-z0-9_]+|filter_[a-z0-9_]+)\/[a-z0-9_\/-]{1,80})['"]/gi)){modules.add(m[1]);if(modules.size>=30)break;}
      for(const m of code.matchAll(/\b(M\.(?:mod_quiz|util|theme_lambda|core)[a-zA-Z0-9_.]{0,80}|(?:document|window)\.(?:addEventListener|querySelector(?:All)?|getElementById)|require|define|fetch|XMLHttpRequest|MutationObserver|requestSubmit|submit)\s*\(/g)){hooks.add(m[1]);if(hooks.size>=30)break;}
      if(modules.size||hooks.size)inline.push({length:code.length,modules:[...modules],hooks:[...hooks]});
    }
    return {scriptCount:scripts.length,external,inline,rawSourceIncluded:false};
  }

  function learningFrames(){
    const out=[],tree=[],seen=new Set();
    function walk(d,depth,chain){
      if(!d||depth>8||seen.has(d)||tree.length>=40)return;
      seen.add(d);
      let p;try{if(d.location.origin!==location.origin)return;p=d.location.pathname;}catch{return;}
      tree.push({path:p,depth,chain,readyState:d.readyState});
      if(/^\/pluginfile\.php\/\d+\/mod_scorm\/content\//.test(p)&&(/\/scormcontent\//.test(p)||d.querySelector('.quiz-card__main,[aria-label^="Knowledge check"]'))&&d.body){
        const root=d.querySelector('main.lesson-main,main,[role="main"]')||d.body;
        const exercises=Array.from(d.querySelectorAll('.quiz-card__main,[aria-label^="Knowledge check"]')).filter(visible).filter((e,i,arr)=>!arr.some(x=>x!==e&&e.contains(x)&&x.matches('.quiz-card__main'))).slice(-40).map(e=>({
          text:redact(e.innerText,15000),matching:RDCMatchReview.read(e),html:htmlSnapshot(e,{learning:true,maxNodes:3500,maxHtml:350000}),
          controls:Array.from(e.querySelectorAll('button,[role="radio"],[role="checkbox"],[draggable],.quiz-match__item-wrapper,[class*="feedback"],[class*="result"]')).filter(visible).slice(0,180).map(n=>({tag:n.localName,className:redact(n.getAttribute('class'),250),label:redact(n.getAttribute('aria-label')||n.innerText,1500),disabled:!!n.disabled||n.getAttribute('aria-disabled')==='true'}))
        }));
        out.push({path:p,title:redact(d.title,250),depth,chain,text:redact(root.innerText,60000),html:htmlSnapshot(root,{learning:true,maxNodes:9000,maxHtml:900000}),exercises,js:jsInfo(d)});
      }
      Array.from(d.querySelectorAll('iframe,frame')).slice(0,30).forEach((f,i)=>{
        const id=safeIdent(f.id)||'frame-'+i;
        try{const c=f.contentDocument;if(c)walk(c,depth+1,[...chain,id]);else tree.push({depth:depth+1,chain:[...chain,id],status:'unavailable'});}catch{tree.push({depth:depth+1,chain:[...chain,id],status:'inaccessible'});}
      });
    }
    walk(document,0,[]);return {tree,frames:out};
  }

  const b=document.createElement('button');b.id='rdc-diagnostic';b.type='button';b.textContent='Диагностика страницы';b.title='Скачать компактный JSON: структура HTML, элементы управления и сведения о JS';
  b.style.cssText='position:fixed;top:12px;right:12px;z-index:2147483647;padding:7px 10px;border:1px solid #53677e;border-radius:7px;background:#142236;color:white;font:600 12px Arial;cursor:pointer;box-shadow:0 2px 6px #0003';
  b.onclick=()=>{
    b.disabled=true;
    try{
      const root=document.querySelector('#region-main,[role="main"],main,#page-content')||document.body;
      const dialogs=Array.from(document.querySelectorAll('.moodle-dialogue,.moodle-dialogue-base,.moodle-dialogue-wrap,.moodle-dialogue-confirm,.confirmation-dialogue,.yui3-widget-modal,.yui3-panel,[role="dialog"],[role="alertdialog"],.modal.show,.modal.in')).filter(e=>visible(e)&&!e.closest(skip));
      const controlSelector='button,input,textarea,select,a[href],[role="button"],[role="tab"],[data-action]';
      const controls=Array.from(new Set([root,...dialogs].flatMap(e=>Array.from(e.querySelectorAll(controlSelector))))).filter(e=>!e.closest(skip)&&!e.matches('input[type="hidden"],input[type="password"]')&&visible(e));
      const forms=Array.from(root.querySelectorAll('form')).filter(e=>!e.closest(skip)&&visible(e)).slice(0,80).map(f=>({
        attributes:attributes(f),
        controls:Array.from(f.elements).filter(e=>!e.matches('input[type="hidden"],input[type="password"]')&&visible(e)).slice(0,80).map(describe),
        hiddenFields:Array.from(f.querySelectorAll('input[type="hidden"]')).length
      }));
      const snapshot=htmlSnapshot(root);
      const learning=location.pathname==='/mod/scorm/player.php'?learningFrames():null;
      const data={schema:'rdc-page-diagnostic-v2',learning,version:VERSION,capturedAt:new Date().toISOString(),page:safeURL(location.href),
        title:redact(root.querySelector('h1,h2')?.textContent||document.title,250),readyState:document.readyState,
        viewport:{width:innerWidth,height:innerHeight},root:attributes(root),controlsFound:controls.length,
        controls:controls.slice(0,MAX_CONTROLS).map(describe),forms,html:snapshot,dialogs:dialogs.slice(0,8).map(e=>({attributes:attributes(e),text:redact(e.innerText,1500),html:htmlSnapshot(e)})),js:jsInfo(),
        limitations:['Снимок DOM, а не оригинальный исходник.','Значения полей, скрытые поля, JS-код, стили, cookies и хранилища не экспортируются.','Внешние JS-ресурсы не скачиваются.','Видимый текст может содержать личные данные; проверь файл перед передачей.']};
      const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');
      a.href=url;a.download='RDC_Diagnostic_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);b.textContent=learning?'Учебных фреймов: '+learning.frames.length:'Диагностика скачана';
    }catch(e){b.textContent='Ошибка диагностики';b.title=redact(e.message||e,200);}
    finally{setTimeout(()=>{b.disabled=false;b.textContent='Диагностика страницы';},1800);}
  };
  document.body.append(b);
})();


/* Quiz modules: course inventory and existing attempt export. */
(() => {
  'use strict';
  function quizCollector(batch=null) {
  if(window.top!==window.self || location.origin!=='https://edu.rosdistant.ru' ||
     !/^\/mod\/quiz\/(?:attempt|review)\.php$/.test(batch?new URL(batch.url).pathname:location.pathname)) return;
  const here=new URL(batch?.url||location.href), attempt=here.searchParams.get('attempt');
  const initialDoc=batch?.doc||document;
  if(!/^[1-9]\d*$/.test(attempt||'') || (!batch&&document.getElementById('rdc-quiz')))return;
  const review=here.pathname.endsWith('/review.php'), route=here.pathname;
  const storageKey='rdc-quiz-plan-v1:'+attempt, schema='rdc-quiz-answers-v1';
  const pageOf=u=>{const n=u.searchParams.get('page')||'0';return /^\d{1,4}$/.test(n)?Number(n):null;};
  const page=pageOf(here); if(page===null)return;
  const norm=s=>String(s??'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
  const panel=document.createElement('div');panel.id='rdc-quiz';
  panel.style.cssText='position:fixed;right:12px;bottom:12px;z-index:2147483640;background:#fff;color:#222;border:1px solid #aaa;border-radius:8px;box-shadow:0 2px 12px #0003;padding:10px;width:min(330px,90vw);font:13px Arial,sans-serif';
  const title=document.createElement('strong');title.textContent='Rosdistant Collector 1.5.31 — тест';panel.append(title);
  const controls=document.createElement('div');controls.style.cssText='display:flex;flex-wrap:wrap;gap:6px;margin:8px 0';panel.append(controls);
  const button=label=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='padding:5px 8px;cursor:pointer';controls.append(b);return b;};
  const collect=button('Собрать тест'), load=button('Импорт ответов'), stop=button('Стоп');
  if(review&&!batch){const errors=button('Скачать ошибки теста');errors.onclick=async()=>{errors.disabled=true;try{const u=new URL(location.href);u.searchParams.set('showall','1');const res=await fetch(u.href,{credentials:'same-origin',cache:'no-store',redirect:'error'});if(!res.ok)throw Error('HTTP '+res.status);const actual=new URL(res.url);if(actual.origin!==here.origin||actual.pathname!==here.pathname||actual.searchParams.get('attempt')!==attempt)throw Error('Адрес просмотра изменился');const data=RDCReviewAudit.review(new DOMParser().parseFromString(await res.text(),'text/html'),actual.href);RDCReviewAudit.download('Rosdistant_Quiz_Review',{schema:'rdc-quiz-review-v1',version:'1.5.31',...data});msg('Просмотрено вопросов: '+data.questions.length+'; неверных/неполных: '+data.errors.length+(data.coverage.complete===false?' — частичный отчёт':'')+'.');}catch(e){const data=RDCReviewAudit.review(document,here.href);RDCReviewAudit.download('Rosdistant_Quiz_Review_Partial',{schema:'rdc-quiz-review-v1',version:'1.5.31',...data,partial:true,readError:String(e.message||e)});msg('Частичный отчёт текущей страницы: '+String(e.message||e));}finally{errors.disabled=false;}};}
  const status=document.createElement('div');status.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:150px;overflow:auto';panel.append(status);
  const file=document.createElement('input');file.type='file';file.accept='.json,application/json';file.hidden=true;panel.append(file);
  if(!batch)document.body.append(panel);
  const msg=s=>{status.textContent=s;if(batch)batch.progress?.(s);};
  let cancelled=false,busy=false,advanceTimer=null;
  function clearPlan(){try{sessionStorage.removeItem(storageKey);}catch{}}
  function pause(s){clearPlan();try{sessionStorage.removeItem('rdc-quiz-finish-v1');}catch{}clearTimeout(advanceTimer);msg(s);}
  function setBusy(b){busy=b;collect.disabled=b;load.disabled=b||review;}
  function visibleContent(node){
    if(!node)return '';
    const c=node.cloneNode(true);
    c.querySelectorAll('script,style,noscript,button,input,textarea,select,iframe,.accesshide,.sr-only,.visually-hidden,[hidden],[aria-hidden="true"]').forEach(x=>x.remove());
    c.querySelectorAll('img').forEach(x=>x.replaceWith(' '+(x.alt||'[изображение]')+' '));
    c.querySelectorAll('br,p,li,tr,div,td,th').forEach(x=>x.append(' '));
    return norm(c.textContent);
  }
  function formulas(node){
    return [...new Set([...node.querySelectorAll('script[type^="math/tex"],annotation[encoding="application/x-tex"]')].map(e=>norm(e.textContent)).filter(Boolean))];
  }
  function optionLabel(el,q){
    const labels=el.labels?Array.from(el.labels):[];
    const l=labels.find(x=>q.contains(x))||el.closest('label');
    if(l)return visibleContent(l);
    const wrap=el.closest('.r0,.r1,.answeroption,[data-region="answer-label"]');
    return wrap?visibleContent(wrap):'';
  }
  function questions(doc,p){
    const root=doc.querySelector('#responseform')||doc.querySelector('#region-main')||doc;
    return Array.from(root.querySelectorAll('.que')).map((q,i)=>{
      const stem=q.querySelector('.qtext')||q.querySelector('.formulation');
      const id=q.id||'', prompt=visibleContent(stem);
      const fields=[], nodes=new Map(), unsupported=[];
      if(!id)unsupported.push('Нет устойчивого идентификатора вопроса');
      if(!stem)unsupported.push('Не найден текст вопроса');
      const isInfo=q.classList.contains('description');
      if(q.matches('.ddimageortext,.ddwtos,.ddmarker,.ordering,.essay'))unsupported.push('Специальный тип: нужен ручной ввод');
      const container=q.querySelector('.formulation')||q;
      const inputs=Array.from(container.querySelectorAll('input[type="radio"],input[type="checkbox"],input[type="text"],input[type="number"],input:not([type]),textarea,select')).filter(el=>
        /^q\d+:\d+_/.test(el.name||'')&&!el.closest('[hidden],[aria-hidden="true"],.feedback,.outcome,.im-controls')&&
        (review||!el.disabled));
      const seen=new Set();
      for(const el of inputs){
        const type=el.tagName==='SELECT'?'select':el.tagName==='TEXTAREA'?'text':(el.type||'text');
        const key=el.name;
        if(seen.has(key)){if(type!=='radio')unsupported.push('Повторяющееся поле '+key);continue;}
        seen.add(key);
        if(type==='radio'){
          const group=inputs.filter(n=>n.name===key&&n.type==='radio');
          const options=group.map(n=>optionLabel(n,q));
          if(options.some(x=>!x)||new Set(options).size!==options.length)unsupported.push('Неоднозначные варианты '+key);
          fields.push({key,type,options});nodes.set(key,group);
        }else if(type==='checkbox'){
          const label=optionLabel(el,q);
          if(!label)unsupported.push('Нет подписи '+key);
          fields.push({key,type,label});nodes.set(key,[el]);
        }else if(type==='select'){
          const opts=Array.from(el.options).filter(o=>!o.disabled&&o.value!=='');
          const options=opts.map(o=>norm(o.textContent));
          if(el.multiple||options.some(x=>!x)||new Set(options).size!==options.length)unsupported.push('Неоднозначный список '+key);
          fields.push({key,type,options,label:optionLabel(el,q)||''});nodes.set(key,[el]);
        }else{
          fields.push({key,type:'text',label:optionLabel(el,q)||'',inputType:type});nodes.set(key,[el]);
          if(el.closest('.editor_atto,.tox,.editor_tiny'))unsupported.push('Визуальный редактор '+key);
        }
      }
      if(!fields.length&&!isInfo)unsupported.push('Нет поддерживаемых полей');
      const body=q.querySelector('.formulation')||q;
      return {data:{id,page:p,number:norm(q.querySelector('.qno')?.textContent)||String(i+1),prompt,
        type:Array.from(q.classList).filter(x=>x!=='que').join(' '),formulas:formulas(body),
        tables:Array.from(body.querySelectorAll('table')).map(t=>Array.from(t.rows).map(row=>Array.from(row.cells).map(visibleContent))),
        fields,informational:isInfo,unsupported:[...new Set(unsupported)]},nodes,body};
    });
  }
  function links(doc,base){
    const result=new Map();
    for(const a of doc.querySelectorAll('a.qnbutton[href],#mod_quiz_navblock a[href],.qn_buttons a[href],.quizattemptsummary a[href]')){
      let u;try{u=new URL(a.getAttribute('href'),base);}catch{continue;}
      if(u.origin!==location.origin||u.pathname!==route||u.searchParams.get('attempt')!==attempt)continue;
      if(u.searchParams.has('cmid')&&here.searchParams.has('cmid')&&u.searchParams.get('cmid')!==here.searchParams.get('cmid'))continue;
      const p=pageOf(u);if(p===null)continue;
      const safe=new URL(route,location.origin);safe.searchParams.set('attempt',attempt);
      const cmid=here.searchParams.get('cmid')||u.searchParams.get('cmid');
      if(/^\d+$/.test(cmid||''))safe.searchParams.set('cmid',cmid);
      if(p)safe.searchParams.set('page',String(p));
      if(review&&u.searchParams.get('showall')==='1')continue;
      result.set(p,safe.href);
    }
    return result;
  }
  async function get(url){
    const c=new AbortController(),timer=setTimeout(()=>c.abort(),12000);
    try{
      const response=await fetch(url,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:c.signal});
      if(!response.ok)throw Error('HTTP '+response.status);
      const u=new URL(response.url);
      if(u.origin!==location.origin||u.pathname!==route||u.searchParams.get('attempt')!==attempt)throw Error('Неожиданный маршрут');
      const doc=new DOMParser().parseFromString(await response.text(),'text/html');
      if(!doc.querySelector('.que'))throw Error('Вопросы не найдены; возможно, закончилась сессия');
      return doc;
    }finally{clearTimeout(timer);}
  }
  let imageBudget=0;
  async function captureImages(node,base){
    const out=[];
    for(const img of node.querySelectorAll('img')){
      if(cancelled||batch?.cancelled?.())break;
      const raw=img.getAttribute('src');if(!raw)continue;
      const item={alt:img.alt||'',context:visibleContent(img.closest('label,.r0,.r1,.qtext')||img.parentElement).slice(0,300)};
      try{
        const u=new URL(raw,base);
        if(u.protocol==='data:'&&/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(raw)&&raw.length<=1400000&&imageBudget+raw.length<=12000000){
          item.data=raw;imageBudget+=raw.length;
        }else if(u.origin===location.origin&&u.protocol==='https:'&&/\/(?:pluginfile|draftfile|file)\.php(?:\/|$)/.test(u.pathname)&&imageBudget<12000000){
          const c=new AbortController(),timer=setTimeout(()=>c.abort(),5000);
          try{
            const res=await fetch(u.href,{credentials:'same-origin',redirect:'error',signal:c.signal});
            if(!res.ok)throw Error('HTTP '+res.status);
            const blob=await res.blob();
            if(!/^image\/(?:png|jpeg|gif|webp|bmp|svg\+xml)$/i.test(blob.type)||blob.size>1000000)throw Error('Неподдерживаемый тип или размер изображения');
            const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Чтение изображения'));reader.readAsDataURL(blob);});
            if(imageBudget+data.length>12000000)throw Error('Лимит изображений');
            item.data=data;imageBudget+=data.length;
          }finally{clearTimeout(timer);}
        }else{item.note='Изображение не встроено: внешний адрес, маршрут или лимит';}
      }catch(e){item.note=String(e.message||e);}
      out.push(item);
    }
    return out;
  }
  function download(name,data){
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  collect.onclick=async()=>{
    if(busy)return;cancelled=false;setBusy(true);imageBudget=0;
    const queue=links(initialDoc,here.href),done=new Set(),all=new Map(),errors=[];
    queue.set(page,here.href);
    try{
      while(!cancelled&&!batch?.cancelled?.()&&done.size<100){
        const item=Array.from(queue.entries()).sort((a,b)=>a[0]-b[0]).find(([p])=>!done.has(p));
        if(!item)break;
        const [p,url]=item;done.add(p);msg('Сбор страницы '+(p+1)+'; вопросов: '+all.size);
        try{
          const doc=p===page?initialDoc:await get(url);
          for(const [k,v] of links(doc,url))if(!queue.has(k))queue.set(k,v);
          const qs=questions(doc,p);
          if(!qs.length)throw Error('Не найдены блоки вопросов');
          for(const q of qs){
            if(cancelled||batch?.cancelled?.())break;
            if(!q.data.id)q.data.id='unidentified-'+p+'-'+q.data.number;
            q.data.images=await captureImages(q.body,url);
            if(!all.has(q.data.id))all.set(q.data.id,q.data);
          }
        }catch(e){errors.push({page:p,error:String(e.message||e)});}
      }
      const qs=Array.from(all.values()).sort((a,b)=>a.page-b.page||Number(a.number)-Number(b.number));
      const expected=Array.from(queue.keys()).sort((a,b)=>a-b);
      const navCount=new Set(Array.from(initialDoc.querySelectorAll('a.qnbutton,[id^="quiznavbutton"]')).map(e=>e.id||norm(e.textContent)).filter(Boolean)).size;
      const partial=cancelled||!!batch?.cancelled?.()||errors.length>0||done.size<queue.size||(navCount>qs.length)||!qs.length;
      const answerTemplate={schema,attempt,questions:qs.filter(q=>!q.informational&&!q.unsupported.length).map(q=>({id:q.id,page:q.page,prompt:q.prompt,fields:q.fields.map(f=>({key:f.key,value:null}))}))};
      const payload={schema:'rdc-quiz-export-v1',version:'1.5.31',attempt,mode:review?'review':'attempt',
        title:norm(initialDoc.querySelector('h1')?.textContent||initialDoc.title),capturedAt:new Date().toISOString(),pagesDiscovered:expected,
        pagesRead:Array.from(done).filter(p=>!errors.some(e=>e.page===p)),navigationQuestionCount:navCount||null,partial,errors,questions:qs,answerTemplate,
        instructions:'Заполните answerTemplate.fields.value: radio/select — точный текст варианта, checkbox — true/false, text — строка. Не меняйте attempt/id/page/prompt/key. Сохраните только answerTemplate отдельным JSON. Неподдерживаемые вопросы заполняются вручную.'};
      if(batch)return payload;
      download('Rosdistant_Quiz_'+attempt+'.json',payload);
      msg('Вопросов: '+qs.length+'; страниц: '+done.size+'; ошибок: '+errors.length+(partial?'\nВыгрузка может быть неполной.':'\nСобраны найденные страницы.')+'\nJSON скачан.');
    }catch(e){if(batch)throw e;msg('Ошибка: '+String(e.message||e));}finally{setBusy(false);}
  };
  if(batch)return collect.onclick();
  function parsePlan(raw,allowPartial=false){
    const candidate=raw?.schema==='rdc-course-quiz-answers-v1'&&Array.isArray(raw.quizzes)?raw.quizzes.filter(x=>x?.plan?.attempt===attempt):null;
    const plan=candidate?candidate.length===1?candidate[0].plan:null:raw?.schema===schema?raw:raw?.answerTemplate;
    if(!plan||plan.schema!==schema||plan.attempt!==attempt||!Array.isArray(plan.questions)||plan.questions.length>3000)throw Error('Неверный формат или другая попытка');
    const ids=new Set();
    for(const q of plan.questions){
      if(typeof q.id!=='string'||ids.has(q.id)||!Number.isInteger(q.page)||q.page<0||typeof q.prompt!=='string'||!Array.isArray(q.fields))throw Error('Неверный или повторяющийся вопрос');
      ids.add(q.id);const keys=new Set();
      for(const f of q.fields){if(typeof f.key!=='string'||keys.has(f.key)||!(['string','boolean'].includes(typeof f.value)||(allowPartial&&f.value===null)))throw Error('Не заполнено или повторяется поле '+f.key);keys.add(f.key);}
    }
    return plan;
  }
  function desired(f,nodes,value){
    if(f.type==='radio'){
      if(typeof value!=='string')throw Error('Нужен текст варианта');
      const matches=f.options.map((o,i)=>o===value?i:-1).filter(i=>i>=0);
      if(matches.length!==1)throw Error('Вариант не найден однозначно: '+value);
      return {apply:()=>{const el=nodes[matches[0]];if(!el.checked)el.click();},ok:()=>nodes[matches[0]].checked};
    }
    const el=nodes[0];
    if(f.type==='checkbox'){
      if(typeof value!=='boolean')throw Error('Для флажка нужен true/false');
      return {apply:()=>{if(el.checked!==value)el.click();},ok:()=>el.checked===value};
    }
    if(typeof value!=='string')throw Error('Нужна строка');
    let target=value;
    if(f.type==='select'){
      const opts=Array.from(el.options).filter(o=>!o.disabled&&o.value!==''&&norm(o.textContent)===value);
      if(opts.length!==1)throw Error('Не найден пункт списка: '+value);
      target=opts[0].value;
    }else if(f.inputType==='number'&&!Number.isFinite(Number(value)))throw Error('Некорректное число');
    return {apply:()=>{el.value=target;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},ok:()=>el.value===target};
  }
  function applyPlan(plan,auto,session=null){
    if(review)return pause('Просмотр завершённого теста: заполнение недоступно.');
    try{
      if(session?.queue&&sessionStorage.getItem('rdc-answer-queue-v1')!==session.queue)throw Error('Очередь отменена');
      if(session?.dashboard){
        if(!session.queue||!document.body.classList.contains('course-'+session.courseId)||!document.body.classList.contains('cmid-'+session.quizId)||(here.searchParams.has('cmid')&&here.searchParams.get('cmid')!==session.quizId))throw Error('Дисциплина или тест не совпадает с пакетом');
        if(session.allowPartial&&session.autoSubmit)throw Error('Неполный пакет нельзя отправлять автоматически');
      }
      const live=questions(document,page),byId=new Map(plan.questions.map(q=>[q.id,q])),actions=[];
      let unresolved=0;
      if(!live.length)throw Error('Вопросы не найдены');
      let count=0;
      for(const q of live){
        if(q.data.informational)continue;
        if(q.data.unsupported.length)throw Error('Вопрос '+q.data.number+': '+q.data.unsupported.join('; '));
        const ans=byId.get(q.data.id);
        if(!ans||ans.page!==page||ans.prompt!==q.data.prompt||ans.fields.length!==q.data.fields.length)throw Error('Вопрос '+q.data.number+': текст, страница или поля не совпадают');
        const fields=new Map(ans.fields.map(f=>[f.key,f.value]));
        for(const f of q.data.fields){
          if(!fields.has(f.key))throw Error('Нет поля '+f.key);
          if(session?.dashboard&&session.allowPartial&&!session.autoSubmit&&fields.get(f.key)===null){unresolved++;continue;}
          actions.push(desired(f,q.nodes.get(f.key),fields.get(f.key)));
        }
        count++;
      }
      if(count!==plan.questions.filter(q=>q.page===page).length)throw Error('Не все вопросы страницы совпадают с пакетом');
      for(const a of actions)a.apply();
      if(!actions.every(a=>a.ok()))throw Error('Не все значения приняты интерфейсом');
      msg(unresolved?'Проверено '+count+' вопросов на странице '+(page+1)+'. Неизвестных полей оставлено без изменения: '+unresolved+'. Требуется ручная проверка.':'Заполнено и проверено: '+count+' вопросов на странице '+(page+1)+'.');
      const pages=Array.from(new Set(plan.questions.map(q=>q.page)));
      if(auto&&session){session.visited=[...new Set([...(session.visited||[]),page])];sessionStorage.setItem(storageKey,JSON.stringify(session));}
      const nextKnown=pages.includes(page+1)&&links(document,here.href).has(page+1);
      const form=document.querySelector('#responseform');
      const next=form?.querySelector('input[type="submit"][name="next"],button[type="submit"][name="next"]');
      const label=norm(next?.value||next?.textContent);
      // The native POST saves the current answers; no fixed wait for Moodle autosave is necessary.
      const canAdvance=()=>{
        if(cancelled)return false;
        if(session?.queue&&sessionStorage.getItem('rdc-answer-queue-v1')!==session.queue){pause('Остановка: очередь отменена.');return false;}
        if(!next?.isConnected||next.disabled||!actions.every(a=>a.ok())){pause('Переход остановлен: кнопка или ответы изменились.');return false;}
        try{
          const target=new URL(form.action,location.href);
          if(target.origin!==location.origin||target.pathname!=='/mod/quiz/processattempt.php'||form.method.toLowerCase()!=='post')throw Error('Неожиданный маршрут формы');
          if(form.querySelector('input[name="attempt"]')?.value!==attempt)throw Error('Идентификатор попытки не совпадает');
          const error=document.getElementById('connection-error');
          if(error&&error.getClientRects().length&&getComputedStyle(error).visibility!=='hidden')throw Error('Сайт сообщает об ошибке соединения');
          return true;
        }catch(e){pause('Переход остановлен: '+String(e.message||e));return false;}
      };
      if(auto&&nextKnown&&next&&!next.disabled&&/^(следующая(?: страница)?|далее|next(?: page)?)[\s»›→]*$/i.test(label)){
        msg(status.textContent+'\nПереход на следующую страницу через обычную кнопку. Стоп отменяет переход.');
        advanceTimer=setTimeout(()=>{if(canAdvance())next.click();},200);
      }else if(auto&&pages.some(p=>p>page)){
        msg(status.textContent+'\nАвтопереход не подтверждён. Нажми «Следующая страница» вручную; заполнение продолжится.');
      }else if(auto&&next&&!next.disabled&&/^(закончить попытку|завершить попытку|finish attempt)[.!…\s]*$/i.test(label)&&!pages.some(p=>p>page)){
        const action=new URL(form.action,location.href);
        if(action.origin!==location.origin||action.pathname!=='/mod/quiz/processattempt.php'||form.method.toLowerCase()!=='post')throw Error('Неожиданный маршрут формы завершения');
        if(session?.autoSubmit){
          if(!pages.every(p=>session.visited?.includes(p)))throw Error('Не все страницы проверены в этой сессии');
          session.stage='summary';sessionStorage.setItem(storageKey,JSON.stringify(session));
          sessionStorage.setItem('rdc-quiz-finish-v1',JSON.stringify({attempt,quizId:session.quizId,questionIds:plan.questions.map(q=>q.id),expires:session.expires,queue:session.queue||null,stage:'summary'}));
        }
        msg(status.textContent+'\nПереход к итогам через штатную кнопку. Стоп отменяет переход.');
        advanceTimer=setTimeout(()=>{if(canAdvance()){if(!session?.autoSubmit)clearPlan();next.click();}},300);
      }else{
        clearPlan();msg(status.textContent+'\nАвтозаполнение остановлено. Проверь ответы и заверши попытку самостоятельно.');
      }
    }catch(e){pause('Остановка: '+String(e.message||e)+'\nПроверь вопрос вручную. Итог не отправлен.');}
  }
  load.onclick=()=>{if(!busy&&!review){file.value='';file.click();}};
  file.onchange=async()=>{
    const f=file.files?.[0];if(!f)return;
    try{
      if(f.size>20*1024*1024)throw Error('Слишком большой файл');
      const plan=parsePlan(JSON.parse(await f.text()));
      if(!plan.questions.length)throw Error('Нет ответов');
      if(!confirm('Заполнить ответы этой попытки и автоматически переходить на следующие страницы, если кнопка однозначно распознана? Окончательная отправка не выполняется.'))return;
      cancelled=false;clearTimeout(advanceTimer);clearPlan();
      const session={plan,expires:Date.now()+60*60*1000};
      try{sessionStorage.setItem(storageKey,JSON.stringify(session));}catch{msg('Не удалось сохранить план между страницами');applyPlan(plan,false);return;}
      applyPlan(plan,true,session);
    }catch(e){pause('Ошибка импорта: '+String(e.message||e));}
  };
  stop.onclick=()=>{cancelled=true;pause('Остановлено. Уже введённые ответы не удалены.');};
  load.disabled=review;
  msg(review?'Просмотр: доступен только сбор.':'Открой первую страницу теста. Собери вопросы, затем импортируй JSON с ответами.');
  if(!review){
    try{
      const raw=sessionStorage.getItem(storageKey);
      if(raw){const saved=JSON.parse(raw);if(saved.expires>Date.now()){applyPlan(parsePlan(saved.plan,!!(saved.dashboard&&saved.allowPartial&&!saved.autoSubmit&&saved.queue)),true,saved);}else clearPlan();}
    }catch(e){pause('Не удалось восстановить план: '+String(e.message||e));}
  }
  }

  // A queue is scoped to this tab. A user starts any new attempt on Moodle itself.
  const encoder=new TextEncoder();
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

  const pendingKey='rdc-course-quiz-pending-v1';
  function readPending(){try{return JSON.parse(sessionStorage.getItem(pendingKey)||'null');}catch{return null;}}
  function removePending(){try{sessionStorage.removeItem(pendingKey);}catch{}}
  function batchLink(p){
    if(!p||!/^[a-f0-9]{32}$/.test(p.batch||'')||!/^\d{1,4}$/.test(p.task||''))return null;
    const c=new BroadcastChannel('rdc-quiz-archive-'+p.batch);
    let stopped=false;
    c.onmessage=e=>{const d=e.data;if(d?.kind==='cancel'&&d.cmid===p.cmid&&d.task===p.task){stopped=true;removePending();}};
    return {cancelled:()=>stopped,send:(kind,extra={})=>c.postMessage({kind,cmid:p.cmid,task:p.task,...extra}),close:()=>c.close()};
  }

  function finishQuizSummary(){
    const key='rdc-quiz-finish-v1';let ticket=null;
    try{
      ticket=JSON.parse(sessionStorage.getItem(key)||'null');
      if(!ticket||ticket.stage!=='summary'||ticket.expires<=Date.now()){
        const ids=new Set([...document.querySelectorAll('table.quizsummaryofattempt tbody a[href]')].map(a=>new URL(a.href,location.href).searchParams.get('attempt')).filter(Boolean));
        const id=ids.size===1?[...ids][0]:null;
        const saved=id?JSON.parse(sessionStorage.getItem('rdc-quiz-plan-v1:'+id)||'null'):null;
        if(saved?.autoSubmit&&saved.stage==='summary'&&saved.expires>Date.now()&&saved.plan?.attempt===id&&saved.plan.questions.every(q=>saved.visited?.includes(q.page))){
          ticket={attempt:id,quizId:saved.quizId,questionIds:saved.plan.questions.map(q=>q.id),expires:saved.expires,queue:saved.queue||null,stage:'summary'};
        }
      }
    }catch{}
    const norm=t=>String(t||'').trim().replace(/\s+/g,' ');
    const visible=e=>!!e&&!e.disabled&&!e.closest('[hidden],[aria-hidden="true"]')&&!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
    const title=e=>norm(e.value||e.textContent||e.getAttribute('aria-label'));
    const submitLabel=/^(?:отправить вс[её] и завершить (?:тест|попытку)|submit all and finish)[.!…]*$/i;
    const dialogSelector='.moodle-dialogue,.moodle-dialogue-base,.moodle-dialogue-wrap,.moodle-dialogue-confirm,.confirmation-dialogue,.yui3-widget-modal,.yui3-panel,[role="dialog"],[role="alertdialog"],.modal.show,.modal.in';
    const box=document.createElement('div');box.id='rdc-quiz-finish';
    box.style.cssText='position:fixed;right:12px;bottom:12px;z-index:2147483640;width:min(350px,90vw);background:white;color:#222;border:1px solid #999;border-radius:8px;padding:10px;font:13px Arial;white-space:pre-wrap';
    const status=document.createElement('div'),start=document.createElement('button'),stop=document.createElement('button');
    start.type=stop.type='button';start.textContent='Отправить сохранённый тест';stop.textContent='Стоп';stop.disabled=true;box.append(status,start,stop);document.body.append(box);
    let stopped=false,running=false,clicked=false;
    const tell=t=>{status.textContent='Collector: '+t;};
    function consume(){try{sessionStorage.removeItem(key);if(ticket?.attempt)sessionStorage.removeItem('rdc-quiz-plan-v1:'+ticket.attempt);}catch{}}
    stop.onclick=()=>{stopped=true;consume();stop.disabled=true;tell('Остановлено. Если окно уже открыто, закрой его или проверь вручную.');};
    const fail=t=>{stopped=true;running=false;consume();stop.disabled=true;start.disabled=clicked;tell(t+' Если нужно, пришли диагностику страницы.');};
    function verify(auth){
      if(auth?.queue&&sessionStorage.getItem('rdc-answer-queue-v1')!==auth.queue)throw Error('Очередь отменена.');
      const root=document.querySelector('#region-main'),table=root?.querySelector('table.quizsummaryofattempt');
      const rows=[...table?.querySelectorAll('tbody tr')||[]];
      if(!rows.length)throw Error('Таблица итогов не найдена.');
      const slots=new Set(),attempts=new Set(),courses=new Set();
      const bodyCmids=[...document.body.classList].map(c=>c.match(/^cmid-([1-9]\d*)$/)?.[1]).filter(Boolean);
      if(bodyCmids.length>1)throw Error('Несколько идентификаторов теста на итоговой странице.');
      const bodyCmid=bodyCmids[0]||null;
      for(const row of rows){
        const slot=[...row.classList].map(c=>c.match(/^quizsummary(\d+)$/)?.[1]).find(Boolean);
        if(!slot||slots.has(slot))throw Error('Не удалось однозначно определить номера вопросов.');
        if(!row.classList.contains('answersaved'))throw Error('Не все ответы сохранены: вопрос '+(norm(row.cells?.[0]?.textContent)||slot)+'.');
        const link=row.querySelector('a[href]');if(!link)throw Error('Не найдена ссылка на вопрос.');
        const u=new URL(link.href,location.href),attempt=u.searchParams.get('attempt'),cmid=u.searchParams.get('cmid');
        if(u.origin!==location.origin||u.pathname!=='/mod/quiz/attempt.php'||!/^[1-9]\d*$/.test(attempt||'')||(u.searchParams.has('cmid')&&!/^[1-9]\d*$/.test(cmid||''))||(cmid&&bodyCmid&&cmid!==bodyCmid))throw Error('Ссылка на вопрос не соответствует попытке.');
        const verifiedCmid=cmid||bodyCmid;
        if(!verifiedCmid)throw Error('Не подтверждён идентификатор теста в ссылке или на странице.');
        slots.add(slot);attempts.add(attempt);courses.add(verifiedCmid);
      }
      if(attempts.size!==1||courses.size!==1)throw Error('В таблице найдены разные попытки.');
      const attempt=[...attempts][0],quizId=[...courses][0],urlAttempt=new URL(location.href).searchParams.get('attempt');
      if(urlAttempt&&urlAttempt!==attempt)throw Error('Попытка в адресе не совпадает с таблицей.');
      if(auth){
        if(auth.attempt!==attempt||auth.quizId!==quizId||!Array.isArray(auth.questionIds)||auth.questionIds.length!==rows.length)throw Error('Пакет ответов не совпадает с итоговой таблицей.');
        const expected=new Set(auth.questionIds.map(id=>String(id).match(/^question-\d+-(\d+)$/)?.[1]));
        if(expected.size!==slots.size||[...slots].some(id=>!expected.has(id)))throw Error('Номера вопросов не совпадают с пакетом.');
      }
      const buttons=[...root.querySelectorAll('form button,form input[type="submit"]')].filter(e=>{
        if(!visible(e)||!submitLabel.test(title(e))||!e.form||e.type!=='submit')return false;
        const u=new URL(e.form.action,location.href);
        if(u.origin!==location.origin||u.pathname!=='/mod/quiz/processattempt.php'||e.form.method.toLowerCase()!=='post')return false;
        const ids=[u.searchParams.get('attempt'),...Array.from(e.form.querySelectorAll('input[name="attempt"]')).map(x=>x.value)].filter(Boolean);
        // The summary's unique native form and every table link must identify the authorized attempt. Reject any conflicting form/URL IDs.
        return ids.length?ids.every(id=>id===attempt):urlAttempt===attempt||!!(auth&&auth.attempt===attempt&&auth.quizId===quizId);
      });
      if(buttons.length!==1)throw Error('Не подтверждена единственная кнопка отправки или идентификатор её формы.');
      return {attempt,quizId,count:rows.length,button:buttons[0]};
    }
    function run(auth,manual=false){
      if(running||clicked)return;
      let info;try{info=verify(auth);}catch(e){fail(String(e.message||e));return;}
      if(manual&&!confirm('Отправить текущую попытку '+info.attempt+'? Сайт подтверждает сохранение '+info.count+' ответов. Отправка необратима.'))return;
      stopped=false;running=true;start.disabled=true;stop.disabled=false;
      tell('Сохранено '+info.count+' из '+info.count+' ответов. Автоматическая отправка…');
      setTimeout(()=>{
        if(stopped)return;
        try{info=verify(auth);}catch(e){fail(String(e.message||e));return;}
        // Observe the actual native dialog; never submit a synthetic POST or generic confirmation.
        const existing=new Set([...document.querySelectorAll('button,input[type="button"],input[type="submit"],[role="button"]')].filter(visible));
        // Consume before irreversible native action. No duplicate submit after refresh/back.
        consume();clicked=true;
        const deadline=Date.now()+15000;
        const poll=()=>{
          if(stopped||location.pathname!=='/mod/quiz/summary.php')return;
          if(auth?.queue&&sessionStorage.getItem('rdc-answer-queue-v1')!==auth.queue){fail('Очередь отменена.');return;}
          const dialogs=[...document.querySelectorAll(dialogSelector)].filter(visible);
          const buttons=new Set();
          for(const d of dialogs){
            const text=norm(d.innerText||d.textContent);
            const controls=[...d.querySelectorAll('button,input[type="button"],input[type="submit"],[role="button"]')].filter(visible);
            const hasCancel=controls.some(b=>/^(отмена|отменить|нет|cancel|no)$/i.test(title(b)));
            if(!hasCancel||!/отправ|заверш|submit|finish/i.test(text))continue;
            for(const b of controls){
              if(!existing.has(b)&&(submitLabel.test(title(b))||(/^(да|подтвердить|yes|confirm)$/i.test(title(b))&&/отправить вс[её]|завершить (?:тест|попытку)|submit all|finish (?:the )?attempt/i.test(text))))buttons.add(b);
            }
          }
          if(buttons.size===1){tell('Нажато итоговое подтверждение. Ожидается результат сайта.');stop.disabled=true;[...buttons][0].click();return;}
          if(buttons.size>1){fail('Несколько кнопок итогового подтверждения.');return;}
          if(Date.now()>deadline){fail('Окно итогового подтверждения не распознано.');return;}
          setTimeout(poll,100);
        };
        info.button.click();poll();
      },400);
    }
    start.onclick=()=>run(null,true);
    if(ticket?.stage==='summary'&&ticket.expires>Date.now()){start.hidden=true;run(ticket);return;}
    try{const info=verify(null);tell('Сайт подтверждает '+info.count+' сохранённых ответов. Нет действующего разрешения на автоотправку. Нажми кнопку ниже, повторно заполнять тест не нужно.');}
    catch(e){tell(String(e.message||e));start.disabled=true;}
  }


  // Dashboard collection reuses the established native quiz worker.
  function allQuizInventory(audit){
    if(audit?.schema!=='rdc-all-debts-v1'||!Array.isArray(audit.courses)||audit.courses.length>200)throw Error('Нужен JSON Rosdistant_All_Debts');
    const seen=new Set(),out=[];
    const restricted=/ограничени[ея]\s+(?:по\s+)?времени|ограничени[ея]\s+на\s+количество\s+попыток|лимит\s+времени|количество\s+попыток|разрешено\s+попыток|оставш[иея]+\s+попыт|доступно\s+попыток|тест\s+с\s+ограничением|время\s+на\s+тест\s+ограничено|time\s*limit|attempts\s+allowed/i;
    for(const c of audit.courses){
      if(!/^[1-9]\d*$/.test(c?.id||'')||!Array.isArray(c.items))continue;
      for(const q of c.items){
        if(q?.type!=='quiz')continue;
        const id=String(q.id||''),title=String(q.title||'Тест').slice(0,350),courseId=String(c.id);
        const k=courseId+':'+(id||title);if(seen.has(k))continue;seen.add(k);
        const expected='https://edu.rosdistant.ru/mod/quiz/view.php?id='+id;
        const url=/^[1-9]\d*$/.test(id)&&q.url===expected?expected:null;
        const quizKind=/итогов|экзамен|final\s*(?:test|exam|quiz)/i.test(title)?'final':'intermediate';
        let reason='';
        const scored=q.grade?.earned!==null&&q.grade?.earned!==undefined&&!q.grade?.missing;
        if(scored||['maximum','partial_grade','zero_grade','graded'].includes(q.state))reason='Уже оценено';
        else if(quizKind==='final')reason='Итоговый тест — отдельно';
        else if(restricted.test((q.conditions||[]).join(' ')))reason='Ограничение времени или попыток';
        else if(!url)reason='Нет доступной ссылки';
        else if(!['not_started','in_progress'].includes(q.state))reason='Состояние требует проверки: '+String(q.state||'unknown');
        else if((q.attemptStates||[]).some(t=>/завершен[ыао]?|завершён|отправлено|finished/i.test(t))&&q.state!=='in_progress')reason='Есть завершённая попытка';
        else if(!(q.actions||[]).some(t=>/^(?:начать(?: тест| попытку)?|продолжить(?: .+)?|возобновить(?: .+)?|start(?: quiz| attempt)?|continue(?: .+)?|attempt quiz now)$/i.test(String(t).trim())))reason='Не подтверждена доступность начала/продолжения';
        out.push({courseId,course:String(c.name||courseId).slice(0,300),quizId:id||null,title,url,quizKind,grade:q.grade||null,sourceState:q.state,conditions:q.conditions||[],state:reason?'excluded':'ready',reason});
      }
    }
    return out;
  }

  // A single dashboard queue for existing attempts from several courses.
  function parseAllAnswers(raw){
    if(raw?.schema!=='rdc-all-quiz-answers-v1'||!Array.isArray(raw.courses)||!raw.courses.length||raw.courses.length>100)throw Error('Нужен общий файл All_Quiz_Answers.json');
    const courses=new Set(),ids=new Set(),attempts=new Set(),out=[];
    for(const c of raw.courses){
      if(c?.schema!=='rdc-course-quiz-answers-v1'||typeof c.courseId!=='string'||!/^[1-9]\d*$/.test(c.courseId)||courses.has(c.courseId)||!Array.isArray(c.quizzes)||!c.quizzes.length)throw Error('Некорректная дисциплина');
      courses.add(c.courseId);
      for(const e of c.quizzes){
        const p=e?.plan,id=e?.quizId;
        if(typeof id!=='string'||!/^[1-9]\d*$/.test(id)||ids.has(id)||p?.schema!=='rdc-quiz-answers-v1'||typeof p.attempt!=='string'||!/^[1-9]\d*$/.test(p.attempt)||attempts.has(p.attempt)||!Array.isArray(p.questions)||!p.questions.length||p.questions.length>3000)throw Error('Некорректная или повторная попытка: '+String(id||''));
        ids.add(id);attempts.add(p.attempt);
        const qids=new Set(),keys=new Set(),missing=[];let fields=0,unknown=0;
        for(const [index,q] of p.questions.entries()){
          if(typeof q.id!=='string'||qids.has(q.id)||!Number.isInteger(q.page)||q.page<0||q.page>1000||typeof q.prompt!=='string'||!Array.isArray(q.fields)||!q.fields.length)throw Error('Некорректный вопрос '+(index+1)+' в тесте '+id);
          qids.add(q.id);let absent=0;
          for(const f of q.fields){
            if(typeof f.key!=='string'||keys.has(f.key)||!(f.value===null||['string','boolean'].includes(typeof f.value)))throw Error('Некорректное поле в тесте '+id);
            keys.add(f.key);fields++;if(f.value===null){unknown++;absent++;}
          }
          if(absent)missing.push({number:index+1,page:q.page,fields:absent});
        }
        if(!p.questions.some(q=>q.page===0))throw Error('Нет первой страницы: '+id);
        out.push({courseId:c.courseId,quizId:id,plan:p,fields,unknown,missing});
      }
    }
    if(out.length>200)throw Error('Слишком много попыток');
    return out;
  }
  function allAnswerMode(entry,auto){
    return {allowPartial:entry.unknown>0,autoSubmit:!!auto&&entry.unknown===0};
  }
  function setupAllAnswerQueue(){
    if(!/^\/my\/study\/?$/.test(location.pathname)||document.getElementById('rdc-all-answers'))return;
    const panel=document.createElement('section');panel.id='rdc-all-answers';
    panel.style.cssText='position:fixed;right:12px;top:90px;z-index:2147483640;width:min(420px,90vw);max-height:70vh;overflow:auto;background:white;color:#222;border:1px solid #aaa;border-radius:8px;box-shadow:0 2px 12px #0003;padding:10px;font:13px Arial,sans-serif';
    const title=document.createElement('strong');title.textContent='Все дисциплины — ответы на тесты';
    const controls=document.createElement('div');controls.style.cssText='display:flex;flex-wrap:wrap;gap:6px;margin:8px 0';
    const pick=document.createElement('input');pick.type='file';pick.accept='.json,application/json';pick.hidden=true;
    function btn(t,fn){const b=document.createElement('button');b.type='button';b.textContent=t;b.onclick=fn;controls.append(b);return b;}
    const load=btn('Импорт общего JSON',()=>{pick.value='';pick.click();});
    const run=btn('Пройти выбранные тесты',runQueue),stop=btn('Стоп',()=>{stopped=true;cancelTask?.();}),save=btn('Скачать отчёт',download);
    run.disabled=stop.disabled=save.disabled=true;
    const fullOnly=btn('Только полностью заполненные',()=>selectTests('full'));
    const all=btn('Выбрать все',()=>selectTests('all'));
    const none=btn('Снять все',()=>selectTests('none'));
    fullOnly.disabled=all.disabled=none.disabled=true;
    const selected=document.createElement('div');selected.style.cssText='font-weight:bold;margin:6px 0';
    const mode=document.createElement('label'),auto=document.createElement('input');auto.type='checkbox';auto.checked=true;
    mode.style.display='block';mode.append(auto,document.createTextNode(' Автоотправка только полностью заполненных тестов'));
    const note=document.createElement('div');note.textContent='Неполные тесты: известные поля сохраняются, неизвестные не меняются. Отправка вручную. Новые попытки не создаются.';
    note.style.cssText='color:#444;margin:6px 0';
    const list=document.createElement('div'),stat=document.createElement('div');stat.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px';
    panel.append(title,controls,pick,mode,note,selected,list,stat);document.body.append(panel);
    let entries=[],boxes=new Map(),runId=null,worker=null,busy=false,stopped=false,cancelTask=null,last=null;
    const tell=t=>stat.textContent=t;
    function updateSelection(){
      const chosen=entries.filter(e=>boxes.get(e.quizId)?.checked);
      selected.textContent='Выбрано: '+chosen.length+'/'+entries.length+' · вопросов: '+chosen.reduce((n,e)=>n+e.plan.questions.length,0)+' · неполных тестов: '+chosen.filter(e=>e.unknown>0).length;
      run.disabled=busy||!chosen.length;
      fullOnly.disabled=busy||!entries.some(e=>e.unknown===0);
      all.disabled=none.disabled=busy||!entries.length;
    }
    function selectTests(kind){if(busy)return;for(const e of entries){const box=boxes.get(e.quizId);if(box)box.checked=kind==='all'||(kind==='full'&&e.unknown===0);}updateSelection();}
    const names=new Map([['9728','Функциональное программирование'],['11213','Основы программирования'],['12869','Профессиональная этика'],['1897','Предпринимательство'],['11446','Философия'],['9662','Введение в программную инженерию']]);
    function label(e){return (names.get(e.courseId)||('Курс '+e.courseId))+' / '+e.quizId;}
    pick.onchange=async()=>{
      if(busy)return;
      try{
        const f=pick.files?.[0];if(!f||f.size>20*1024*1024)throw Error('Файл отсутствует или больше 20 МБ');
        const raw=JSON.parse((await f.text()).replace(/^\uFEFF/,''));entries=parseAllAnswers(raw);runId=String(raw.runId||'').slice(0,120);
        boxes=new Map();list.replaceChildren();last=null;save.disabled=true;
        for(const e of entries){
          const line=document.createElement('label'),box=document.createElement('input');box.type='checkbox';box.checked=e.unknown===0;box.onchange=updateSelection;
          line.style.cssText='display:block;border-top:1px solid #ddd;padding:5px 0';
          line.append(box,document.createTextNode(' '+label(e)+' — '+(e.plan.questions.length-e.missing.length)+'/'+e.plan.questions.length+(e.unknown?' (уточнить № '+e.missing.map(x=>x.number).join(', ')+')':' (все поля заполнены)')));
          boxes.set(e.quizId,box);list.append(line);
        }
        updateSelection();tell('Импортировано '+entries.length+' тестов; полностью заполнены '+entries.filter(e=>!e.unknown).length+'. Неизвестных полей: '+entries.reduce((n,e)=>n+e.unknown,0)+'. Автоотправка '+(auto.checked?'включена':'выключена')+' для полностью заполненных тестов.');
      }catch(e){entries=[];boxes.clear();list.replaceChildren();updateSelection();tell('Ошибка импорта: '+String(e.message||e));}
    };
    function download(){
      if(!last)return;
      const a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify(last,null,2)],{type:'application/json'}));
      a.href=u;a.download='Rosdistant_All_Quiz_Run_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);
    }
    async function runQueue(){
      if(busy)return;
      const targets=entries.filter(e=>boxes.get(e.quizId)?.checked).sort((a,b)=>Number(!!a.unknown)-Number(!!b.unknown));
      if(!targets.length){tell('Нет выбранных тестов');return;}
      const automatic=auto.checked,full=targets.filter(e=>!e.unknown).length,partial=targets.length-full;
      if(!confirm('Обработать '+targets.length+' существующих попыток в одной вкладке? '+(automatic?'Автоотправка '+full+' полностью заполненных тестов после проверки интерфейса. Отправка необратима.':'Все '+targets.length+' тестов требуют твоего подтверждения отправки.')+' '+partial+' неполных тестов будут ожидать ручной проверки и отправки. Правильность преподавательского ключа не гарантируется. Новые попытки не создаются.'))return;
      const queueKey='rdc-answer-queue-v1',job=crypto.randomUUID();
      try{
        worker=window.open('about:blank','_blank');if(!worker)throw Error('Разреши всплывающие окна');
        const storage=worker.sessionStorage;
        for(const k of Object.keys(storage))if(k.startsWith('rdc-quiz-plan-v1:')||[queueKey,pendingKey,'rdc-quiz-finish-v1','rdc-all-quiz-job-v1'].includes(k))storage.removeItem(k);
        worker.opener=null;
      }catch(e){try{worker?.close();}catch{}tell(String(e.message||e));return;}
      busy=true;stopped=false;last=null;load.disabled=run.disabled=save.disabled=auto.disabled=true;stop.disabled=false;
      for(const b of boxes.values())b.disabled=true;
      updateSelection();
      const results=targets.map(e=>({courseId:e.courseId,quizId:e.quizId,attempt:e.plan.attempt,questions:e.plan.questions.length,unknown:e.unknown,missing:e.missing,state:'pending'}));
      function task(e,index){
        return new Promise(resolve=>{
          const planKey='rdc-quiz-plan-v1:'+e.plan.attempt,token=job+':'+index,settings=allAnswerMode(e,automatic);
          let done=false,timer=null,seenActive=false,manualWaiting=false,started=Date.now(),lastChange=Date.now(),lastProgress='';
          const clear=()=>{try{worker.sessionStorage.removeItem(queueKey);worker.sessionStorage.removeItem(planKey);worker.sessionStorage.removeItem('rdc-quiz-finish-v1');}catch{}};
          const finish=(state,message)=>{if(done)return;done=true;clearInterval(timer);cancelTask=null;clear();resolve({state,message});};
          cancelTask=()=>finish('stopped','Остановлено пользователем. Проверь текущую попытку на сайте.');
          try{
            if(worker.closed)throw Error('Рабочая вкладка закрыта');
            worker.sessionStorage.removeItem(pendingKey);worker.sessionStorage.removeItem('rdc-quiz-finish-v1');
            worker.sessionStorage.setItem(queueKey,token);
            const saved=JSON.stringify({plan:e.plan,quizId:e.quizId,courseId:e.courseId,dashboard:true,...settings,queue:token,visited:[],expires:Date.now()+60*60*1000});
            worker.sessionStorage.setItem(planKey,saved);
            if(worker.sessionStorage.getItem(planKey)!==saved)throw Error('Не удалось передать план');
            const u=new URL('/mod/quiz/attempt.php',location.origin);u.searchParams.set('attempt',e.plan.attempt);u.searchParams.set('cmid',e.quizId);
            worker.location.replace(u.href);
          }catch(err){finish('error',String(err.message||err));return;}
          timer=setInterval(()=>{
            if(stopped){finish('stopped','Остановлено пользователем');return;}
            if(worker.closed){finish('error','Рабочая вкладка закрыта');return;}
            try{
              const u=new URL(worker.location.href),doc=worker.document;
              if(u.origin===location.origin&&doc.readyState!=='loading'){
                const root=doc.querySelector('#region-main'),same=u.searchParams.get('attempt')===e.plan.attempt;
                if(u.pathname==='/mod/quiz/attempt.php'&&same&&root?.querySelector('#responseform .que')){
                  if(!doc.body.classList.contains('course-'+e.courseId)||!doc.body.classList.contains('cmid-'+e.quizId)){finish('error','Дисциплина или тест не совпадают');return;}
                  seenActive=true;
                }
                if(u.pathname==='/mod/quiz/review.php'&&same&&root&&(root.querySelector('.quizreviewsummary,.quizreviewsummarytable,table.quizreviewsummary')||root.querySelector('.que'))){
                  finish(seenActive?'submitted':'already_submitted','Сайт открыл просмотр завершённой попытки.');return;
                }
                if(u.pathname==='/mod/quiz/view.php'&&u.searchParams.get('id')===e.quizId&&root){
                  const completed=[...root.querySelectorAll('table.quizattemptsummary tbody tr')].some(row=>/заверш[её]н|закончена|finished/i.test(row.textContent)&&[...row.querySelectorAll('a[href]')].some(a=>{const x=new URL(a.href,u.href);return x.origin===location.origin&&x.pathname==='/mod/quiz/review.php'&&x.searchParams.get('attempt')===e.plan.attempt;}));
                  if(completed){finish(seenActive?'submitted':'already_submitted','Сайт подтвердил завершение именно этой попытки.');return;}
                }
                if(u.pathname==='/mod/quiz/summary.php'&&same&&!settings.autoSubmit&&root?.querySelector('table.quizsummaryofattempt'))manualWaiting=true;
                const msg=(doc.querySelector('#rdc-quiz-finish > div:not(.rdc-ui-toolbar)')?.textContent||doc.querySelector('#rdc-quiz > div:last-of-type')?.textContent||'').trim();
                const progress=u.href+' '+msg+' '+manualWaiting;
                if(progress!==lastProgress){lastProgress=progress;lastChange=Date.now();tell('Тест '+(index+1)+'/'+targets.length+'\n'+label(e)+'\n'+(manualWaiting?'Проверь ответы и отправь попытку в рабочей вкладке. '+(e.unknown?'Уточни вопросы № '+e.missing.map(x=>x.number).join(', ')+'. ':'')+'После подтверждения сайтa очередь продолжится.':msg.slice(0,450)));}
                if(!manualWaiting&&/^(?:Collector: )?(?:Остановка:|Переход остановлен:|Не все ответы сохранены|Не совпадают|Не подтверждена|Окно итогового подтверждения не распознано|Нет действующего разрешения|Остановлено\.|Не удалось восстановить план)/i.test(msg)){finish('error',msg.slice(0,500));return;}
              }
            }catch{}
            if((!manualWaiting&&(Date.now()-lastChange>90000||Date.now()-started>600000))||(manualWaiting&&Date.now()-started>3600000))finish('error','Нет подтверждения завершения от сайта. Повторная отправка не выполняется.');
          },500);
        });
      }
      try{
        for(let i=0;i<targets.length&&!stopped;i++){
          const e=targets[i];results[i].state='processing';tell('Тест '+(i+1)+'/'+targets.length+'\n'+label(e));
          Object.assign(results[i],await task(e,i));
          if(!['submitted','already_submitted'].includes(results[i].state)){stopped=true;break;}
        }
      }finally{
        cancelTask=null;busy=false;load.disabled=run.disabled=auto.disabled=false;stop.disabled=true;save.disabled=false;
        for(const b of boxes.values())b.disabled=false;
        updateSelection();
        for(const x of results)if(x.state==='pending')x.state='not_processed';
        last={schema:'rdc-all-quiz-run-v1',version:'1.5.31',runId,finishedAt:new Date().toISOString(),stopped,results};
        const ok=results.filter(x=>['submitted','already_submitted'].includes(x.state)).length;
        const fail=results.find(x=>['error','stopped'].includes(x.state));
        tell('Завершение подтверждено сайтом: '+ok+'/'+targets.length+'\n'+(fail?'Очередь остановлена: '+fail.message:'Очередь завершена.')+'\nОтчёт скачивается автоматически.');download();
      }
    }
    updateSelection();tell('Импортируй общий файл ответов. По умолчанию выбираются только полностью заполненные тесты.');
  }

  function setupAllQuizArchive(){
    if(!/^\/my\/study\/?$/.test(location.pathname)||document.getElementById('rdc-all-quiz-archive'))return;
    const panel=document.createElement('section');panel.id='rdc-all-quiz-archive';
    panel.style.cssText='position:fixed;right:12px;bottom:12px;z-index:2147483640;width:min(400px,90vw);max-height:70vh;overflow:auto;background:white;color:#222;border:1px solid #aaa;border-radius:8px;box-shadow:0 2px 12px #0003;padding:10px;font:13px Arial,sans-serif';
    const title=document.createElement('strong');title.textContent='Вопросы всех дисциплин';
    const controls=document.createElement('div');controls.style.cssText='display:flex;flex-wrap:wrap;gap:6px;margin:6px 0';
    function btn(t,fn){const b=document.createElement('button');b.type='button';b.textContent=t;b.onclick=fn;controls.append(b);return b;}
    const pick=document.createElement('input');pick.type='file';pick.accept='.json,application/json';pick.hidden=true;
    const load=btn('Импорт сводки',()=>{pick.value='';pick.click();});
    const intermediateTab=btn('Промежуточные',()=>switchMode('intermediate')),finalTab=btn('Итоговые',()=>switchMode('final'));
    const run=btn('Собрать промежуточные в ZIP',runAll),stop=btn('Стоп',()=>{stopped=true;cancelTask?.();}),save=btn('Скачать ZIP',download);
    const finalSave=btn('Скачать список итоговых JSON',downloadFinal);finalSave.hidden=true;finalSave.disabled=true;
    run.disabled=stop.disabled=save.disabled=true;
    const stat=document.createElement('div'),list=document.createElement('div');stat.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';
    panel.append(title,controls,pick,stat,list);document.body.append(panel);
    let inventory=[],audit=null,busy=false,stopped=false,cancelTask=null,lastBlob=null,worker=null,boxes=new Map(),mode='intermediate';
    const tell=t=>stat.textContent=t;
    function populate(raw){
      if(busy)return;
      try{
        const parsed=allQuizInventory(raw);inventory=parsed;audit={capturedAt:raw.capturedAt||null,complete:!!raw.complete,courses:raw.courses.length};lastBlob=null;renderInventory();
      }catch(e){tell('Ошибка сводки: '+String(e.message||e));}
    }
    function switchMode(next){if(busy)return;mode=next;renderInventory();}
    function downloadFinal(){
      if(busy||!audit)return;
      const data={schema:'rdc-final-quiz-inventory-v1',version:'1.5.31',capturedAt:new Date().toISOString(),sourceAudit:audit,inventory:inventory.filter(x=>x.quizKind==='final')};
      const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='Rosdistant_Final_Quiz_Inventory_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);
    }
    function renderInventory(){
        boxes=new Map();list.replaceChildren();
        intermediateTab.style.fontWeight=mode==='intermediate'?'bold':'normal';finalTab.style.fontWeight=mode==='final'?'bold':'normal';
        run.hidden=save.hidden=mode==='final';finalSave.hidden=mode!=='final';finalSave.disabled=!audit;save.disabled=!lastBlob;
        if(!audit){run.disabled=true;tell('Сначала нажми «Проверить все дисциплины» в панели задолженностей или импортируй её готовый JSON.');return;}
        if(mode==='final'){
          run.disabled=true;
          const finals=inventory.filter(x=>x.quizKind==='final');
          for(const x of finals){
            const row=document.createElement('div');row.style.cssText='border-top:1px solid #ddd;padding:6px 0';
            const name=document.createElement('div');name.textContent=x.course+' / '+x.title;row.append(name);
            const state=document.createElement('div');state.textContent=x.sourceState+(x.conditions.length?' — '+x.conditions.join(' ').slice(0,450):'');row.append(state);
            if(x.url){const a=document.createElement('a');a.href=x.url;a.target='_blank';a.rel='noopener';a.textContent='Открыть страницу теста (без запуска)';row.append(a);}
            list.append(row);
          }
          tell('Итоговые тесты: '+finals.length+'\\nТолько список и ссылки. Попытки не запускаются автоматически. Вопросы можно собирать в открытой пользователем попытке кнопкой «Собрать тест».');return;
        }
        const ready=inventory.filter(x=>x.quizKind==='intermediate'&&x.state==='ready'),group=new Map();
        for(const x of ready){if(!group.has(x.courseId))group.set(x.courseId,[]);group.get(x.courseId).push(x);}
        for(const [id,items] of group){
          const line=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=true;
          line.style.cssText='display:block;margin:4px 0';line.append(check,document.createTextNode(' '+items[0].course+' — '+items.length));list.append(line);boxes.set(id,check);
        }
        run.disabled=!ready.length;save.disabled=!lastBlob;
        tell('Доступные промежуточные тесты: '+ready.length+'; дисциплин: '+group.size+'\nИтоговые отдельно: '+inventory.filter(x=>x.quizKind==='final').length+'\nДругие исключённые: '+inventory.filter(x=>x.quizKind==='intermediate'&&x.state!=='ready').length+(!audit.complete?'\nВнимание: исходная сводка неполная.':''));
    }
    document.addEventListener('rdc-debt-audit-ready',e=>populate(e.detail));
    pick.onchange=async()=>{if(busy)return;try{const f=pick.files?.[0];if(!f||f.size>15*1024*1024)throw Error('Файл отсутствует или больше 15 МБ');populate(JSON.parse(await f.text()));}catch(e){tell(String(e.message||e));}};
    function download(){
      if(!lastBlob)return;
      const a=document.createElement('a'),u=URL.createObjectURL(lastBlob);a.href=u;
      a.download='Rosdistant_Intermediate_Quizzes_'+new Date().toISOString().replace(/[:.]/g,'-')+'.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);
    }
    async function runAll(){
      if(busy)return;
      if(mode!=='intermediate')return;
      const targets=inventory.filter(x=>x.quizKind==='intermediate'&&x.state==='ready'&&boxes.get(x.courseId)?.checked);
      if(!targets.length){tell('Нет выбранных тестов.');return;}
      if(!confirm('Собрать вопросы '+targets.length+' промежуточных тестов? Доступные незапущенные попытки будут открыты штатной кнопкой, существующие — продолжены. Сайт может учитывать начало попытки. Итоговые тесты и обнаруженные ограничения пропускаются. Ответы не заполняются и не отправляются.'))return;
      if(typeof BroadcastChannel!=='function'){tell('Браузер не поддерживает связь между вкладками.');return;}
      try{worker=window.open('about:blank','_blank');if(!worker)throw Error('Разреши всплывающие окна');
        const store=worker.sessionStorage;
        for(const k of Object.keys(store))if(k.startsWith('rdc-quiz-plan-v1:')||['rdc-quiz-finish-v1','rdc-answer-queue-v1',pendingKey,'rdc-all-quiz-job-v1'].includes(k))store.removeItem(k);
        worker.opener=null;
      }catch(e){try{worker?.close();}catch{}tell(String(e.message||e));return;}
      const job=crypto.randomUUID().replace(/-/g,''),channel=new BroadcastChannel('rdc-quiz-archive-'+job),reports=[],entries=[];
      let bytes=0;const maxBytes=96*1024*1024;
      busy=true;stopped=false;lastBlob=null;run.disabled=load.disabled=save.disabled=intermediateTab.disabled=finalTab.disabled=true;stop.disabled=false;
      for(const b of boxes.values())b.disabled=true;
      const snapshot=inventory.filter(x=>x.quizKind==='intermediate').map(x=>({...x,state:x.state==='ready'?(targets.includes(x)?'pending':'not_selected'):x.state}));
      const items=new Map(snapshot.map(x=>[x.courseId+':'+x.quizId,x]));
      function task(item,index){
        return new Promise(resolve=>{
          let finished=false,timer=null,watch=null;
          const token=job+':'+index;
          const finish=r=>{if(finished)return;finished=true;clearTimeout(timer);clearInterval(watch);channel.removeEventListener('message',onMessage);cancelTask=null;try{worker.sessionStorage.removeItem('rdc-all-quiz-job-v1');worker.sessionStorage.removeItem(pendingKey);}catch{}resolve(r);};
          const onMessage=e=>{
            const d=e.data;if(d?.cmid!==item.quizId||d.task!==String(index))return;
            if(d.kind==='progress'){tell('Тест '+(index+1)+'/'+targets.length+'\n'+item.course+' / '+item.title+'\n'+String(d.message||'').slice(0,400));return;}
            if(['done','skip','error'].includes(d.kind))finish(d);
          };
          const cancel=message=>{channel.postMessage({kind:'cancel',cmid:item.quizId,task:String(index)});finish({kind:stopped?'skip':'error',message});};
          channel.addEventListener('message',onMessage);
          cancelTask=()=>cancel('Остановлено пользователем');
          timer=setTimeout(()=>cancel('Истекло время ожидания; попытка может остаться открытой'),240000);
          watch=setInterval(()=>{if(worker.closed)cancel('Рабочая вкладка закрыта');},1000);
          try{
            if(worker.closed)throw Error('Рабочая вкладка закрыта');
            worker.sessionStorage.removeItem(pendingKey);worker.sessionStorage.setItem('rdc-all-quiz-job-v1',token);
            const u=new URL(item.url);u.hash='rdc-quiz-queue='+item.courseId+'&start=1&batch='+job+'&task='+index+'&all=1';worker.location.replace(u.href);
          }catch(e){finish({kind:'error',message:String(e.message||e)});}
        });
      }
      try{
        for(let i=0;i<targets.length;i++){
          const item=targets[i],rec=items.get(item.courseId+':'+item.quizId);
          if(stopped||worker.closed){stopped=true;rec.state='stopped';rec.reason='Не проверено';continue;}
          if(bytes>=maxBytes){rec.state='skipped';rec.reason='Лимит ZIP';continue;}
          tell('Тест '+(i+1)+'/'+targets.length+'\n'+item.course+' / '+item.title);
          rec.state='processing';const result=await task(item,i),data=result.report;
          if(result.kind==='done'&&data?.schema==='rdc-quiz-export-v1'&&data.mode==='attempt'&&/^[1-9]\d*$/.test(data.attempt||'')&&Array.isArray(data.questions)&&data.questions.length){
            const content=encoder.encode(JSON.stringify(data,null,2));
            if(bytes+content.length>maxBytes){rec.state='skipped';rec.reason='Лимит ZIP; собери эту попытку отдельно';continue;}
            const file='quizzes/Quiz_'+item.quizId+'_Attempt_'+data.attempt+'.json';
            entries.push({path:'courses/'+item.courseId+'/'+file,bytes:content});bytes+=content.length;
            const info={courseId:item.courseId,quizId:item.quizId,attempt:data.attempt,title:item.title,file,questions:data.questions.length,partial:!!data.partial};
            reports.push(info);Object.assign(rec,{state:data.partial?'partial':'collected',attempt:data.attempt,count:data.questions.length,reason:data.partial?'Неполная выгрузка':''});
          }else{rec.state=stopped?'stopped':result.kind==='skip'?'skipped':'error';rec.reason=String(result.message||'Нет вопросов').slice(0,500);}
        }
      }finally{
        cancelTask=null;channel.close();busy=false;stop.disabled=true;load.disabled=intermediateTab.disabled=finalTab.disabled=false;
        for(const b of boxes.values())b.disabled=false;run.disabled=false;
        const manifest={schema:'rdc-all-quiz-archive-v1',version:'1.5.31',quizKind:'intermediate',capturedAt:new Date().toISOString(),sourceAudit:audit,stopped,inventory:snapshot,files:reports.map(x=>({...x,file:'courses/'+x.courseId+'/'+x.file})),summary:{selected:targets.length,collected:reports.filter(x=>!x.partial).length,partial:reports.filter(x=>x.partial).length,questions:reports.reduce((n,x)=>n+x.questions,0)}};
        for(const id of new Set(snapshot.map(x=>x.courseId))){
          const inv=snapshot.filter(x=>x.courseId===id),files=reports.filter(x=>x.courseId===id).map(({courseId,...x})=>x);
          entries.push({path:'courses/'+id+'/report.json',bytes:encoder.encode(JSON.stringify({schema:'rdc-course-quiz-archive-v1',version:'1.5.31',courseId:id,capturedAt:manifest.capturedAt,stopped,inventory:inv,files},null,2))});
        }
        entries.push({path:'report.json',bytes:encoder.encode(JSON.stringify(manifest,null,2))});
        lastBlob=new Blob(zipParts(entries),{type:'application/zip'});save.disabled=false;
        tell('Собрано полностью: '+manifest.summary.collected+'/'+targets.length+'\nЧастично: '+manifest.summary.partial+'\nВопросов: '+manifest.summary.questions+'\nZIP скачивается автоматически. Неполные и пропущенные тесты указаны в report.json.');download();
      }
    }
    renderInventory();
  }

  function courseQueue(){
    const here=new URL(location.href), course=here.searchParams.get('id');
    if(here.pathname!=='/course/view.php'||!/^[1-9]\d*$/.test(course||''))return;
    if(document.getElementById('rdc-course-quiz'))return;
    const cacheKey='rdc-course-quiz-list-v1:'+course, norm=s=>String(s??'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
    const root=document.querySelector('#region-main,[role="main"],main')||document.body;
    const panel=document.createElement('section');panel.id='rdc-course-quiz';
    panel.style.cssText='position:fixed;left:12px;bottom:12px;z-index:2147483640;width:min(385px,90vw);max-height:70vh;overflow:auto;background:white;color:#222;border:1px solid #aaa;border-radius:8px;box-shadow:0 2px 12px #0003;padding:10px;font:13px Arial,sans-serif';
    const title=document.createElement('strong');title.textContent='Тесты дисциплины — Collector 1.5.31';panel.append(title);
    const bar=document.createElement('div');bar.style.cssText='display:flex;flex-wrap:wrap;gap:6px;margin:6px 0';panel.append(bar);
    function btn(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='padding:5px 8px;cursor:pointer';b.onclick=fn;bar.append(b);return b;}
    const stat=document.createElement('div');stat.style.cssText='white-space:pre-wrap;margin:6px 0';panel.append(stat);
    const list=document.createElement('div');panel.append(list);
    const tell=s=>{stat.textContent=s;};
    let busy=false,stopped=false,items=[],last=null,lastArchive=null,abortArchive=null;
    const scan=btn('Найти и собрать тесты',run);
    const stop=btn('Стоп',()=>{stopped=true;abortArchive?.();tell('Остановка и сохранение собранного…');});stop.disabled=true;
    const next=btn('Следующий тест',()=>{const q=items.find(i=>['manual','unknown','error','partial','stopped'].includes(i.state)&&!i.opened);if(q)open(q);});next.disabled=true;
    const openAll=btn('Открыть все незакрытые',()=>openRemaining(false));openAll.disabled=true;
    const autoAll=btn('Собрать все в ZIP',runArchive);autoAll.disabled=true;
    let answerBundle=null;
    const answerInput=document.createElement('input');answerInput.type='file';answerInput.accept='.json,application/json';answerInput.hidden=true;panel.append(answerInput);
    const importAll=btn('Импорт всех ответов',()=>{if(!busy){answerInput.value='';answerInput.click();}});
    const finishAll=btn('Заполнить и отправить',()=>fillBundle(true));finishAll.disabled=true;
    const fillAll=btn('Только заполнить (без отправки)',()=>fillBundle(false));fillAll.disabled=true;
    answerInput.onchange=async()=>{
      const f=answerInput.files?.[0];if(!f||busy)return;
      answerBundle=null;fillAll.disabled=true;finishAll.disabled=true;
      try{
        if(f.size>20*1024*1024)throw Error('Слишком большой файл');
        const b=JSON.parse(await f.text());
        if(b?.schema!=='rdc-course-quiz-answers-v1'||b.courseId!==course||!Array.isArray(b.quizzes)||!b.quizzes.length||b.quizzes.length>100)throw Error('Неверный формат пакета или другая дисциплина');
        const visible=new Map(discover().map(i=>[i.id,i])),seen=new Set(),attempts=new Set();
        for(const entry of b.quizzes){
          const p=entry?.plan,id=entry?.quizId;
          if(!/^[1-9]\d*$/.test(id||'')||!visible.has(id)||seen.has(id)||p?.schema!=='rdc-quiz-answers-v1'||!/^[1-9]\d*$/.test(p.attempt||'')||attempts.has(p.attempt)||!Array.isArray(p.questions)||!p.questions.length||p.questions.length>3000)throw Error('Неверная или повторная попытка: '+String(id||''));
          seen.add(id);attempts.add(p.attempt);
          const questions=new Set();
          for(const q of p.questions){
            if(typeof q.id!=='string'||questions.has(q.id)||!Number.isInteger(q.page)||q.page<0||q.page>1000||typeof q.prompt!=='string'||!Array.isArray(q.fields)||!q.fields.length)throw Error('Некорректный вопрос в попытке '+p.attempt);
            questions.add(q.id);const fields=new Set();
            for(const f of q.fields){if(typeof f.key!=='string'||fields.has(f.key)||!['string','boolean'].includes(typeof f.value))throw Error('Не заполнено или повторяется поле в попытке '+p.attempt);fields.add(f.key);}
          }
          if(!p.questions.some(q=>q.page===0))throw Error('В пакете отсутствует первая страница попытки '+p.attempt);
        }
        answerBundle=b;fillAll.disabled=false;finishAll.disabled=false;
        tell('Импортировано: '+b.quizzes.length+' тестов, '+b.quizzes.reduce((n,x)=>n+x.plan.questions.length,0)+' вопросов.\nНажми «Заполнить и отправить» для полного автоматического цикла или «Только заполнить» для ручной проверки.');
      }catch(e){tell('Ошибка импорта: '+String(e.message||e));}
    };
    function fillBundle(autoSubmit=false){
      if(autoSubmit){runAnswerQueue();return;}
      if(busy||!answerBundle)return;
      const visible=new Map(discover().map(i=>[i.id,i]));
      const targets=answerBundle.quizzes.filter(x=>visible.has(x.quizId)&&visible.get(x.quizId).state!=='complete'&&!x.opened);
      if(!targets.length){tell('Нет новых незакрытых попыток для заполнения. Можно повторно импортировать пакет.');return;}
      if(!confirm('Открыть '+targets.length+' существующих попыток и заполнить ответы из пакета? Новые попытки не запускаются. '+(autoSubmit?'ВНИМАНИЕ: после проверки сохранения всех ответов скрипт попытается окончательно отправить тесты. Отправка необратима.':'Итоговая отправка выполняется вручную.')))return;
      let opened=0,blocked=0;const failures=[];
      for(const entry of targets){
        let w=null;
        try{
          w=window.open('about:blank','_blank');if(!w){blocked++;continue;}
          const u=new URL('/mod/quiz/attempt.php',here.origin);u.searchParams.set('attempt',entry.plan.attempt);u.searchParams.set('cmid',entry.quizId);
          w.sessionStorage.removeItem(pendingKey);
          const key='rdc-quiz-plan-v1:'+entry.plan.attempt;
          w.sessionStorage.removeItem('rdc-quiz-finish-v1');
          const saved=JSON.stringify({plan:entry.plan,quizId:entry.quizId,autoSubmit,visited:[],expires:Date.now()+60*60*1000});
          w.sessionStorage.setItem(key,saved);
          if(w.sessionStorage.getItem(key)!==saved)throw Error('Не удалось передать план');
          w.opener=null;w.location.replace(u.href);
          entry.opened=true;opened++;
        }catch(e){if(w){try{w.close();}catch{}}failures.push(entry.quizId+': '+String(e.message||e));}
      }
      tell('Открыто для заполнения: '+opened+' из '+targets.length+'.\n'+(blocked?'Всплывающие окна заблокированы: '+blocked+'. Разреши их и повтори запуск.\n':'')+(failures.length?failures.join('\n')+'\n':'')+'Проверяй сообщения Collector в каждой вкладке. '+(autoSubmit?'Окончательная отправка только при совпадении попытки и всех сохранённых ответов.':'Скрипт перейдёт к итогам; отправка вручную.'));
    }
    async function runAnswerQueue(){
      if(busy||!answerBundle)return;
      items=discover();
      const byId=new Map(items.map(i=>[i.id,i]));
      const targets=answerBundle.quizzes.filter(x=>byId.has(x.quizId)&&byId.get(x.quizId).state!=='complete');
      if(!targets.length){tell('Нет незакрытых тестов в пакете.');return;}
      if(!confirm('Последовательно заполнить и отправить '+targets.length+' существующих попыток в одной вкладке? Окончательная отправка необратима. Новые попытки не создаются.'))return;
      let worker;try{worker=window.open('about:blank','_blank');}catch{}
      if(!worker){tell('Разреши всплывающие окна и повтори запуск.');return;}
      const job=crypto.randomUUID(),queueKey='rdc-answer-queue-v1';
      const results=[];busy=true;stopped=false;stop.disabled=false;scan.disabled=true;render();
      function task(entry,index){
        return new Promise(resolve=>{
          const planKey='rdc-quiz-plan-v1:'+entry.plan.attempt,token=job+':'+index;
          let done=false,timer=null,lastProgress='',lastChange=Date.now(),started=Date.now();
          const clear=()=>{try{worker.sessionStorage.removeItem(queueKey);worker.sessionStorage.removeItem(planKey);worker.sessionStorage.removeItem('rdc-quiz-finish-v1');}catch{}};
          const finish=(state,message)=>{if(done)return;done=true;clearInterval(timer);abortArchive=null;clear();resolve({state,message});};
          abortArchive=()=>finish('stopped','Остановлено пользователем. Итог текущей попытки проверь на сайте.');
          try{
            if(worker.closed)throw Error('Рабочая вкладка закрыта');
            worker.sessionStorage.removeItem(pendingKey);
            worker.sessionStorage.removeItem('rdc-quiz-finish-v1');
            worker.sessionStorage.setItem(queueKey,token);
            const saved=JSON.stringify({plan:entry.plan,quizId:entry.quizId,autoSubmit:true,queue:token,visited:[],expires:Date.now()+60*60*1000});
            worker.sessionStorage.setItem(planKey,saved);
            if(worker.sessionStorage.getItem(planKey)!==saved)throw Error('Не удалось передать план');
            const u=new URL('/mod/quiz/attempt.php',here.origin);u.searchParams.set('attempt',entry.plan.attempt);u.searchParams.set('cmid',entry.quizId);
            worker.location.replace(u.href);
          }catch(e){finish('error',String(e.message||e));return;}
          timer=setInterval(()=>{
            if(stopped){finish('stopped','Остановлено пользователем');return;}
            if(worker.closed){finish('error','Рабочая вкладка закрыта');return;}
            try{
              const u=new URL(worker.location.href),doc=worker.document;
              if(u.origin!==here.origin||doc.readyState==='loading')return;
              const root=doc.querySelector('#region-main');
              const review=u.pathname==='/mod/quiz/review.php'&&u.searchParams.get('attempt')===entry.plan.attempt;
              if(review&&root&&(root.querySelector('.quizreviewsummary,.quizreviewsummarytable,table.quizreviewsummary')||root.querySelector('.que'))){
                finish('submitted','Сайт открыл страницу просмотра завершённой попытки.');return;
              }
              if(u.pathname==='/mod/quiz/view.php'&&u.searchParams.get('id')===entry.quizId&&root){
                const completed=[...root.querySelectorAll('table.quizattemptsummary tbody tr')].some(row=>{
                  if(!/завершен[ао]?|закончена|finished/i.test(row.textContent))return false;
                  return [...row.querySelectorAll('a[href]')].some(a=>{const x=new URL(a.href,u.href);return x.origin===here.origin&&x.pathname==='/mod/quiz/review.php'&&x.searchParams.get('attempt')===entry.plan.attempt;});
                });
                if(completed){finish('submitted','Сайт подтвердил завершение существующей попытки.');return;}
              }
              const message=(doc.querySelector('#rdc-quiz-finish > div:not(.rdc-ui-toolbar)')?.textContent||doc.querySelector('#rdc-quiz > div:last-of-type')?.textContent||'').trim();
              const progress=u.href+' '+message;
              if(progress!==lastProgress){lastProgress=progress;lastChange=Date.now();tell('Тест '+(index+1)+'/'+targets.length+'\n'+byId.get(entry.quizId).name+'\n'+message.slice(0,450));}
              if(/^(?:Collector: )?(?:Остановка:|Переход остановлен:|Не все ответы сохранены|Не совпадают|Не подтверждена|Окно итогового подтверждения не распознано|Нет действующего разрешения|Остановлено\.)/i.test(message)){
                finish('error',message.slice(0,500));return;
              }
            }catch{}
            if(Date.now()-lastChange>90000||Date.now()-started>600000)finish('error','Не получено подтверждение завершения от сайта. Повторная отправка не выполняется.');
          },500);
        });
      }
      try{
        for(let i=0;i<targets.length&&!stopped;i++){
          const entry=targets[i],item=byId.get(entry.quizId);
          item.state='processing';item.note='Заполнение и отправка';render();
          tell('Тест '+(i+1)+'/'+targets.length+'\n'+item.name);
          const result=await task(entry,i);results.push({quizId:entry.quizId,attempt:entry.plan.attempt,...result});
          item.state=result.state;item.note=result.message;render();
          // Do not retry or move away from a potentially unresolved final submission.
          if(result.state!=='submitted'){stopped=true;break;}
        }
      }finally{
        abortArchive=null;busy=false;stop.disabled=true;scan.disabled=false;
        lastArchive=null;last={schema:'rdc-course-answer-run-v1',version:'1.5.31',courseId:course,results,stopped};
        exportBtn.textContent='Скачать отчёт';exportBtn.disabled=false;render();
        tell('Отправлено и подтверждено сайтом: '+results.filter(x=>x.state==='submitted').length+' из '+targets.length+'.\n'+(stopped?'Очередь остановлена: '+(results[results.length-1]?.message||''):'Очередь завершена. Рабочая вкладка оставлена на последнем результате.'));
      }
    }
    const exportBtn=btn('Скачать отчёт',()=>{if(lastArchive)downloadArchive(lastArchive);else if(last)download(last);});exportBtn.disabled=true;
    const toggle=btn('Свернуть',()=>{list.hidden=!list.hidden;toggle.textContent=list.hidden?'Развернуть':'Свернуть';});
    document.body.append(panel);
    function qurl(raw,base=here.href){try{const u=new URL(raw,base);if(u.origin!==here.origin||u.pathname!=='/mod/quiz/view.php'||!/^[1-9]\d*$/.test(u.searchParams.get('id')||''))return null;return new URL('/mod/quiz/view.php?id='+u.searchParams.get('id'),here.origin);}catch{return null;}}
    function acturl(raw,base,cmid){try{const u=new URL(raw,base);if(u.origin!==here.origin||u.pathname!=='/mod/quiz/attempt.php'||!/^[1-9]\d*$/.test(u.searchParams.get('attempt')||''))return null;if(u.searchParams.has('cmid')&&u.searchParams.get('cmid')!==cmid)return null;return new URL('/mod/quiz/attempt.php?attempt='+u.searchParams.get('attempt')+'&cmid='+cmid,here.origin);}catch{return null;}}
    function scoreParts(txt){
      const m=norm(txt).match(/^(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)$/);
      if(!m)return null;const earned=Number(m[1].replace(',','.')),max=Number(m[2].replace(',','.'));
      return Number.isFinite(earned)&&Number.isFinite(max)&&max>0&&earned>=0&&earned<=max?{earned,max,raw:norm(txt)}:null;
    }
    function scoreFor(a,quizId){
      // Never use a grade from a neighbouring activity. Ascend only within a single activity.
      let n=a;for(let i=0;n&&n!==root&&i<7;i++,n=n.parentElement){
        const ids=new Set();
        for(const link of n.querySelectorAll('a[href]')){
          try{const u=new URL(link.getAttribute('href'),here.href);if(u.origin===here.origin&&/^\/mod\/[^/]+\/view\.php$/.test(u.pathname)&&u.searchParams.get('id'))ids.add(u.pathname+':'+u.searchParams.get('id'));}catch{}
        }
        if(ids.size!==1||!ids.has('/mod/quiz/view.php:'+quizId)){if(ids.size>1)break;continue;}
        const matches=new Map();
        for(const e of [n,...n.querySelectorAll('span,div,td,p,small,strong,b,em')]){
          if(e.hidden||e.closest('[hidden],[aria-hidden="true"]'))continue;
          const v=scoreParts(e.textContent);if(v)matches.set(v.earned+'/'+v.max,v);
        }
        for(const line of (n.innerText||'').split('\n')){const v=scoreParts(line);if(v)matches.set(v.earned+'/'+v.max,v);}
        if(matches.size===1)return [...matches.values()][0];
        if(matches.size>1)return null;
      }
      return null;
    }
    function discover(){
      const map=new Map();
      for(const a of root.querySelectorAll('a[href]')){
        if(a.closest('#rdc-course-quiz,#rdc-panel,[hidden],[aria-hidden="true"]'))continue;
        const u=qurl(a.getAttribute('href'));if(!u)continue;
        const id=u.searchParams.get('id'),name=norm(a.querySelector('.instancename')?.textContent||a.textContent||a.title)||'Тест '+id;
        const grade=scoreFor(a,id),old=map.get(id);
        if(!old)map.set(id,{id,name,url:u.href,grade,state:grade&&grade.earned===grade.max?'complete':'unknown'});
        else if(!old.grade&&grade){old.grade=grade;old.state=grade.earned===grade.max?'complete':'unknown';}
      }
      return [...map.values()];
    }
    async function read(url,wanted){
      const c=new AbortController(),timeout=setTimeout(()=>c.abort(),12000);
      try{
        const res=await fetch(url,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:c.signal});
        if(!res.ok)throw Error('HTTP '+res.status);
        const u=new URL(res.url);
        if(u.origin!==here.origin||u.pathname!==wanted.pathname||[...wanted.searchParams].some(([k,v])=>u.searchParams.get(k)!==v))throw Error('Неожиданный маршрут');
        const doc=new DOMParser().parseFromString(await res.text(),'text/html');
        if(doc.querySelector('input[type="password"]')||!doc.body)throw Error('Нужен вход в аккаунт');
        return doc;
      }finally{clearTimeout(timeout);}
    }
    function inspect(doc,item){
      const area=doc.querySelector('#region-main,[role="main"],main')||doc.body;
      const attemptUrls=new Map();
      for(const a of area.querySelectorAll('a[href]')){
        const u=acturl(a.getAttribute('href'),item.url,item.id);if(u)attemptUrls.set(u.searchParams.get('attempt'),u);
      }
      const actions=Array.from(area.querySelectorAll('button,input[type="submit"],a')).map(e=>norm(e.value||e.textContent)).filter(t=>t.length<140&&/попытк|начать тест|продолжить тест|attempt/i.test(t)).slice(0,20);
      const notes=Array.from(area.querySelectorAll('.alert,.quizattemptsummary,.quizinfo,p')).map(e=>norm(e.textContent)).filter(t=>t.length<700&&/попытк|недоступ|закрыт|ограничен|времени|attempt|time limit/i.test(t)).slice(0,20);
      item.actions=actions;item.notes=notes;
      if(attemptUrls.size===1)return [...attemptUrls.values()][0];
      if(attemptUrls.size>1)item.note='Несколько ссылок на попытки — требуется ручной выбор';
      return null;
    }
    function cache(){try{sessionStorage.setItem(cacheKey,JSON.stringify(items.map(({id,name,url,grade,state,note,opened,autoOpened,count})=>({id,name,url,grade,state,note,opened,autoOpened,count}))));}catch{}}
    function open(item){
      if(busy)return;
      const u=qurl(item.url);if(!u)return;
      item.opened=true;cache();
      try{sessionStorage.setItem(pendingKey,JSON.stringify({course,cmid:item.id,expires:Date.now()+30*60*1000}));}catch{}
      location.assign(u.href);
    }
    function openRemaining(autoStart=false){
      if(busy)return;
      const visible=discover();
      const current=new Map(visible.map(i=>[i.id,i]));
      const candidates=items.filter(i=>i.state!=='complete'&&current.has(i.id)&&current.get(i.id).state!=='complete'&&(!i.opened||(autoStart&&!i.autoOpened)));
      if(autoStart&&candidates.length&&!confirm('Начать доступные попытки в '+candidates.length+' тестах и выгрузить вопросы? Начало попытки может учитываться сайтом. Тесты с видимым ограничением времени или числа попыток останутся для ручной проверки.'))return;
      if(!candidates.length){tell('Нет новых незакрытых тестов для открытия. Отдельный тест можно открыть кнопкой в списке.');return;}
      let opened=0,blocked=0;
      // Keep all window.open calls synchronous within the click; popup permissions are controlled by the browser.
      for(const item of candidates){
        const u=qurl(item.url);if(!u)continue;
        u.hash='rdc-quiz-queue='+course+(autoStart?'&start=1':'');
        let w=null;
        try{
          w=window.open('about:blank','_blank');
          if(!w){blocked++;continue;}
          w.opener=null;
          w.location.replace(u.href);
          item.opened=true;if(autoStart)item.autoOpened=true;opened++;
        }catch(e){if(w){try{w.close();}catch{}}blocked++;}
      }
      cache();render();
      tell('Открыто вкладок: '+opened+' из '+candidates.length+
        (blocked?'\nЗаблокировано браузером: '+blocked+'. Разреши всплывающие окна для edu.rosdistant.ru и нажми кнопку ещё раз.':'')+
        (autoStart?'\nНа вкладках будут нажаты распознанные кнопки «Начать». Ограничения и дополнительные подтверждения — вручную.':'\nНовые попытки запускаются только по твоему подтверждению на странице теста.')+' После запуска вопросы выгружаются автоматически.');
    }
    const names={complete:'Максимум — пропущен',unknown:'Оценка не подтверждена',manual:'Открыть вручную',collected:'Вопросы собраны',partial:'Частичный сбор',error:'Ошибка',stopped:'Не проверен'};
    function render(){
      list.replaceChildren();
      for(const item of items){
        const row=document.createElement('div');row.style.cssText='border-top:1px solid #ddd;padding:7px 0;display:flex;align-items:flex-start;gap:6px';
        const text=document.createElement('div');text.style.cssText='flex:1;overflow-wrap:anywhere';
        text.textContent=item.name+' · '+(item.grade?.raw||'оценка неизвестна')+'\n'+(names[item.state]||item.state)+(item.count?' · '+item.count+' вопр.':'')+(item.note?'\n'+item.note:'');text.style.whiteSpace='pre-wrap';row.append(text);
        if(item.state!=='complete'){
          const b=document.createElement('button');b.type='button';b.textContent='Открыть';b.disabled=busy;b.onclick=()=>open(item);row.append(b);
        }
        list.append(row);
      }
      next.disabled=busy||!items.some(i=>['manual','unknown','error','partial','stopped'].includes(i.state)&&!i.opened);
      openAll.disabled=busy||!items.some(i=>i.state!=='complete'&&!i.opened);
      autoAll.disabled=busy||!items.some(i=>i.state!=='complete');
      importAll.disabled=busy;fillAll.disabled=busy||!answerBundle;finishAll.disabled=busy||!answerBundle;
    }
    function download(data){
      const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
      const a=document.createElement('a');a.href=u;a.download='Rosdistant_Course_'+course+'_Quizzes_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);
    }
    function downloadArchive(bundle){
      const entries=bundle.reports.map(({quizId,report})=>({path:'quizzes/Quiz_'+quizId+'_Attempt_'+report.attempt+'.json',bytes:encoder.encode(JSON.stringify(report,null,2))}));
      entries.push({path:'report.json',bytes:encoder.encode(JSON.stringify(bundle.manifest,null,2))});
      const blob=new Blob(zipParts(entries),{type:'application/zip'});
      const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;
      a.download='Rosdistant_Course_'+course+'_Quizzes_'+new Date().toISOString().replace(/[:.]/g,'-')+'.zip';
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);
    }
    async function runArchive(){
      if(busy)return;
      items=discover();const targets=items.filter(i=>i.state!=='complete');
      if(!targets.length){render();tell('Все найденные тесты имеют максимальный балл.');return;}
      if(!confirm('Собрать вопросы '+targets.length+' незакрытых тестов в один ZIP? Скрипт будет последовательно открывать доступные попытки. Начало попытки может учитываться сайтом. Тесты с видимыми ограничениями и дополнительными подтверждениями будут пропущены.'))return;
      if(typeof BroadcastChannel!=='function'){tell('Браузер не поддерживает связь между вкладками. Используй обычный сбор.');return;}
      let worker;
      try{worker=window.open('about:blank','_blank');if(worker)worker.opener=null;}catch{}
      if(!worker){tell('Разреши всплывающие окна для сайта и повтори запуск.');return;}
      const job=crypto.randomUUID().replace(/-/g,''),channel=new BroadcastChannel('rdc-quiz-archive-'+job);
      const reports=[];let totalBytes=0;
      busy=true;stopped=false;lastArchive=null;scan.disabled=true;stop.disabled=false;exportBtn.disabled=true;render();
      function task(item,index){
        return new Promise(resolve=>{
          let finished=false,timer=null;
          const finish=result=>{if(finished)return;finished=true;clearTimeout(timer);channel.removeEventListener('message',onMessage);abortArchive=null;resolve(result);};
          const onMessage=e=>{
            const d=e.data;if(!d||d.cmid!==item.id||d.task!==String(index))return;
            if(d.kind==='progress'){tell('Тест '+(index+1)+'/'+targets.length+'\n'+item.name+'\n'+String(d.message||'').slice(0,300));return;}
            if(d.kind==='done'||d.kind==='skip'||d.kind==='error')finish(d);
          };
          channel.addEventListener('message',onMessage);
          abortArchive=()=>{channel.postMessage({kind:'cancel',cmid:item.id,task:String(index)});finish({kind:'skip',message:'Остановлено пользователем'});};
          timer=setTimeout(()=>{channel.postMessage({kind:'cancel',cmid:item.id,task:String(index)});finish({kind:'error',message:'Превышено время ожидания. Проверь открытую попытку вручную.'});},240000);
          try{
            if(worker.closed)throw Error('Рабочая вкладка закрыта');
            const u=qurl(item.url);if(!u)throw Error('Неверный URL');
            u.hash='rdc-quiz-queue='+course+'&start=1&batch='+job+'&task='+index;
            worker.location.replace(u.href);
          }catch(e){finish({kind:'error',message:String(e.message||e)});}
        });
      }
      try{
        for(let i=0;i<targets.length;i++){
          const item=targets[i];if(stopped){item.state='stopped';continue;}
          if(worker.closed){item.state='error';item.note='Рабочая вкладка закрыта';stopped=true;continue;}
          if(totalBytes>=40000000){item.state='manual';item.note='Лимит ZIP; собери отдельно';continue;}
          tell('Тест '+(i+1)+'/'+targets.length+'\n'+item.name);item.state='processing';render();
          const result=await task(item,i);
          const data=result.report;
          if(result.kind==='done'&&data?.schema==='rdc-quiz-export-v1'&&data.mode==='attempt'&&/^[1-9]\d*$/.test(data.attempt||'')&&Array.isArray(data.questions)){
            const bytes=encoder.encode(JSON.stringify(data,null,2)).length;
            if(totalBytes+bytes>40000000){item.state='manual';item.note='Лимит размера ZIP; попытка '+data.attempt+' открыта, собери отдельно';}
            else{totalBytes+=bytes;reports.push({quizId:item.id,report:data});item.state=data.partial?'partial':'collected';item.count=data.questions.length;item.attempt=data.attempt;item.attemptUrl=here.origin+'/mod/quiz/attempt.php?attempt='+data.attempt+'&cmid='+item.id;}
          }else{item.state=stopped?'stopped':result.kind==='skip'?'manual':'error';item.note=String(result.message||'Нет данных').slice(0,500);}
          render();
        }
      }finally{
        abortArchive=null;channel.close();busy=false;scan.disabled=false;stop.disabled=true;exportBtn.disabled=false;cache();render();
        lastArchive={reports,manifest:{schema:'rdc-course-quiz-archive-v1',version:'1.5.31',courseId:course,capturedAt:new Date().toISOString(),stopped,inventory:items,files:reports.map(({quizId,report})=>({quizId,attempt:report.attempt,file:'quizzes/Quiz_'+quizId+'_Attempt_'+report.attempt+'.json',questions:report.questions.length,partial:report.partial}))}};
        exportBtn.textContent='Скачать ZIP повторно';
        tell('Сбор завершён.\nТестов с максимальным баллом: '+items.filter(i=>i.state==='complete').length+'\nВыгружено: '+reports.length+' из '+targets.length+'\nПропущено/ошибок: '+(targets.length-reports.length)+'\nZIP скачивается автоматически.');
        downloadArchive(lastArchive);
      }
    }
    async function run(){
      if(busy)return;lastArchive=null;exportBtn.textContent='Скачать отчёт';busy=true;stopped=false;scan.disabled=true;stop.disabled=false;exportBtn.disabled=true;
      items=discover();const reports=[];let n=0,bytes=0;render();
      try{
        for(const item of items){
          if(stopped){if(item.state==='unknown')item.state='stopped';continue;}
          if(item.state==='complete')continue;
          tell('Проверка '+(++n)+' / '+items.filter(i=>i.state!=='complete').length+'\n'+item.name);
          try{
            const url=qurl(item.url);if(!url)throw Error('Недопустимый маршрут');
            const doc=await read(url,url),active=inspect(doc,item);
            if(stopped){item.state='stopped';continue;}
            if(!active){item.state='manual';item.note=item.note||'Нет однозначной ссылки на открытую попытку. Открой тест и проверь доступность.';continue;}
            if(bytes>=30000000){item.state='manual';item.note='Лимит размера массового отчёта. Собери отдельно.';continue;}
            const attemptDoc=await read(active,active);
            if(!attemptDoc.querySelector('#responseform .que'))throw Error('Не найдена активная попытка с вопросами');
            const data=await quizCollector({url:active.href,doc:attemptDoc,cancelled:()=>stopped,progress:s=>tell(item.name+'\n'+s)});
            if(!data)throw Error('Сборщик не вернул данные');
            const size=new Blob([JSON.stringify(data)]).size;
            if(bytes+size>40000000){item.state='manual';item.note='Лимит размера отчёта. Собери отдельно.';continue;}
            bytes+=size;item.state=data.partial?'partial':'collected';item.count=data.questions.length;
            reports.push({quizId:item.id,name:item.name,report:data});
          }catch(e){item.state='error';item.note=String(e.message||e);}
          finally{render();}
        }
      }finally{
        busy=false;scan.disabled=false;stop.disabled=true;exportBtn.disabled=false;cache();render();
        last={schema:'rdc-course-quiz-export-v1',version:'1.5.31',courseId:course,capturedAt:new Date().toISOString(),stopped,inventory:items,quizzes:reports};
        tell('Тестов найдено: '+items.length+'\nМаксимальный балл: '+items.filter(i=>i.state==='complete').length+'\nВыгружено попыток: '+reports.length+'\nТребуют проверки: '+items.filter(i=>i.state!=='complete'&&i.state!=='collected').length+'\nJSON скачивается автоматически.');
        download(last);
      }
    }
    try{const old=JSON.parse(sessionStorage.getItem(cacheKey)||'null');if(Array.isArray(old))items=old.filter(i=>qurl(i.url));}catch{}
    // Refresh visible grades after returning from a test; avoid re-opening finished items.
    const now=discover();
    if(items.length){const prior=new Map(items.map(i=>[i.id,i]));items=now.map(i=>i.state==='complete'?i:{...i,...prior.get(i.id),grade:i.grade||prior.get(i.id)?.grade||null});}
    else items=now;
    render();tell('Найдено на странице: '+items.length+'. Можно сразу открыть незакрытые тесты в отдельных вкладках. Для массовой выгрузки нажми «Собрать все в ZIP».');
  }
  if(location.origin==='https://edu.rosdistant.ru'&&window.top===window.self){
    if(location.pathname==='/mod/quiz/summary.php')finishQuizSummary();
    else if(/^\/my\/study\/?$/.test(location.pathname)){setupAllQuizArchive();setupAllAnswerQueue();}
    else if(location.pathname==='/course/view.php'){removePending();courseQueue();}
    else if(location.pathname==='/mod/quiz/view.php'){
      const u=new URL(location.href),cmid=u.searchParams.get('id'),match=u.hash.match(/^#rdc-quiz-queue=([1-9]\d*)(&start=1)?(?:&batch=([a-f0-9]{32})&task=(\d{1,4}))?(&all=1)?$/);
      if(match&&/^[1-9]\d*$/.test(cmid||'')){
        try{sessionStorage.setItem(pendingKey,JSON.stringify({course:match[1],cmid,autoStart:!!match[2],batch:match[3]||null,task:match[4]||null,allCourses:!!match[5],expires:Date.now()+30*60*1000}));}catch{}
        try{history.replaceState(history.state,'',u.pathname+u.search);}catch{}
      }
      const p=readPending();
      if(p&&p.expires>Date.now()&&p.cmid===cmid&&!document.getElementById('rdc-quiz-ready')){
        const box=document.createElement('div');box.id='rdc-quiz-ready';
        box.style.cssText='position:fixed;right:12px;bottom:12px;z-index:2147483640;width:min(330px,90vw);background:#fff;color:#222;border:1px solid #aaa;border-radius:8px;box-shadow:0 2px 12px #0003;padding:10px;font:13px Arial,sans-serif';
        const label=document.createElement('div');label.textContent='Collector: тест открыт из очереди. Нажми штатную кнопку начала или продолжения попытки. Вопросы будут выгружены автоматически при открытии страницы попытки.';
        box.append(label);document.body.append(box);
        const batch=batchLink(p);
        if(p.autoStart&&!p.startClicked){
          const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Отменить автозапуск';box.append(cancel);
          let stopped=false;cancel.onclick=()=>{stopped=true;try{sessionStorage.setItem(pendingKey,JSON.stringify({...p,autoStart:false}));}catch{}label.textContent='Автозапуск отменён. Можно начать вручную.';cancel.remove();if(batch){batch.send('skip',{message:'Автозапуск отменён'});batch.close();removePending();}};
          label.textContent='Collector: проверка кнопки начала теста…';
          const findStart=()=>{
            const root=document.querySelector('#region-main');
            if(!root||document.body.id!=='page-mod-quiz-view'||!document.body.classList.contains('cmid-'+cmid)||!document.body.classList.contains('course-'+p.course))return {reason:'Страница или дисциплина не совпадает'};
            const norm=t=>String(t||'').trim().replace(/\s+/g,' ');
            const visible=e=>!e.disabled&&!e.closest('[hidden],[aria-hidden="true"]')&&!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
            const name=e=>norm(e.value||e.textContent||e.getAttribute('aria-label'));
            const resume=/^(?:продолжить(?:\s+(?:(?:последнюю|текущую|начатую|незаверш[её]нную)\s+)?попытку|\s+тест)?|возобновить(?:\s+попытку)?|continue(?:\s+(?:the\s+)?(?:last\s+|current\s+)?attempt)?)[.!…]*$/i;
            const start=/^(?:начать(?:\s+(?:тест|попытку))?|start(?:\s+(?:quiz|attempt))?|attempt quiz now)[.!…]*$/i;
            const info=Array.from(root.querySelectorAll('.quizinfo,.quizattemptsummary,.quizattempt .alert,.quizattempt .notification')).map(e=>e.innerText||e.textContent).join(' ');
            const restricted=/ограничени[ея]\s+(?:по\s+)?времени|ограничени[ея]\s+на\s+количество\s+попыток|тест\s+с\s+ограничением|лимит\s+времени|времени\s+на\s+выполнение|отведено\s+времени|продолжительность\s+теста|разрешено\s+попыток|количество\s+попыток|оставш[иея]+\s+попыт|доступно\s+попыток|time\s*limit|attempts\s+allowed/i.test(info);
            const forms=Array.from(root.querySelectorAll('form')).filter(f=>{
              try{const a=new URL(f.action,location.href);return a.origin===location.origin&&a.pathname==='/mod/quiz/startattempt.php'&&f.method.toLowerCase()==='post'&&f.querySelector('input[name="cmid"]')?.value===cmid;}catch{return false;}
            });
            const controls=forms.flatMap(f=>Array.from(f.querySelectorAll('button:not([type]),button[type="submit"],input[type="submit"]'))).filter(visible);
            const continuation=controls.filter(e=>resume.test(name(e)));
            const links=new Map();
            for(const e of root.querySelectorAll('a[href]')){
              if(!visible(e)||!resume.test(name(e)))continue;
              try{
                const a=new URL(e.href,location.href);
                if(a.origin!==location.origin||a.pathname!=='/mod/quiz/attempt.php'||!/^[1-9]\d*$/.test(a.searchParams.get('attempt')||'')||(a.searchParams.has('cmid')&&a.searchParams.get('cmid')!==cmid))continue;
                links.set(a.searchParams.get('attempt'),e);
              }catch{}
            }
            if(p.allCourses&&(restricted||/итогов|экзамен|final\s*(?:test|exam|quiz)/i.test(document.querySelector('h1')?.textContent||document.title)))return {reason:'Итоговый тест или обнаружено ограничение времени/попыток'};
            if(continuation.length===1)return {button:continuation[0],resume:true};
            if(continuation.length>1||links.size>1)return {reason:'Несколько элементов продолжения попытки — требуется ручной выбор'};
            if(links.size===1)return {button:[...links.values()][0],resume:true};
            if(p.allCourses&&[...root.querySelectorAll('table.quizattemptsummary tbody tr')].some(row=>/завершен[ыао]?|завершён|finished/i.test(row.textContent)))return {reason:'Уже есть завершённая попытка'};
            if(restricted)return {reason:'Найдено возможное ограничение времени или попыток'};
            const starts=controls.filter(e=>start.test(name(e)));
            if(starts.length===1)return {button:starts[0],resume:false};
            const labels=controls.map(name).filter(Boolean).map(t=>t.slice(0,100)).slice(0,12);
            return {reason:'Кнопка «Начать»/«Продолжить» не найдена однозначно. Найденные кнопки формы: '+(labels.join(' | ')||'нет')};
          };
          setTimeout(()=>{
            if(stopped||batch?.cancelled())return;
            const live=readPending();
            if(!live||!live.autoStart||live.startClicked||live.cmid!==cmid||live.expires<=Date.now()){cancel.remove();return;}
            if(live.allCourses&&sessionStorage.getItem('rdc-all-quiz-job-v1')!==live.batch+':'+live.task){removePending();cancel.remove();return;}
            const result=findStart();cancel.remove();
            if(!result.button){label.textContent='Автозапуск пропущен: '+result.reason+'. Можно начать вручную.';if(batch){batch.send('skip',{message:result.reason});batch.close();removePending();}return;}
            try{sessionStorage.setItem(pendingKey,JSON.stringify({...live,startClicked:true}));}catch{label.textContent='Не удалось сохранить состояние; начни вручную.';return;}
            label.textContent=(result.resume?'Продолжение открытой попытки.':'Кнопка «Начать» нажата.')+' Если сайт запросит дополнительное подтверждение, проверь его вручную.';
            result.button.click();
            if(batch){batch.send('progress',{message:result.resume?'Продолжение существующей попытки; ожидается страница вопросов':'Кнопка начала нажата; ожидается страница вопросов'});setTimeout(()=>{if(!batch.cancelled()){batch.send('skip',{message:'После нажатия не произошёл переход; возможно, требуется подтверждение'});removePending();batch.close();}},12000);}
          },1200);
        }
      }
    }
    else if(/^\/mod\/quiz\/(?:attempt|review)\.php$/.test(location.pathname)){
      quizCollector();
      const p=readPending(),u=new URL(location.href);
      const linkedQuiz=p&&[...document.querySelectorAll('a[href]')].some(a=>{
        try{const x=new URL(a.getAttribute('href'),location.href);return x.origin===location.origin&&x.pathname==='/mod/quiz/view.php'&&x.searchParams.get('id')===p.cmid;}catch{return false;}
      });
      if(p&&(!p.allCourses||sessionStorage.getItem('rdc-all-quiz-job-v1')===p.batch+':'+p.task)&&p.expires>Date.now()&&u.pathname.endsWith('/attempt.php')&&(u.searchParams.get('cmid')===p.cmid||(!u.searchParams.has('cmid')&&linkedQuiz))){
        removePending();
        const panel=document.getElementById('rdc-quiz'),buttons=panel?.querySelectorAll('button:not(.rdc-ui-control)');
        const b=document.createElement('button');b.type='button';b.textContent='К списку тестов';b.onclick=()=>{if(confirm('Вернуться к дисциплине? Текущая попытка останется открытой, её таймер может продолжать идти.'))location.assign('/course/view.php?id='+p.course);};
        panel?.append(b);
        const batch=batchLink(p);
        if(batch){
          const status=panel?.querySelector('div:last-of-type');
          batch.send('progress',{message:'Начат сбор вопросов'});
          Promise.resolve(quizCollector({url:u.href,doc:document,cancelled:batch.cancelled,progress:message=>{if(status)status.textContent=message;batch.send('progress',{message});}}))
            .then(report=>{if(!batch.cancelled()){if(!report)throw Error('Нет данных');batch.send('done',{report});}})
            .catch(e=>{if(!batch.cancelled())batch.send('error',{message:String(e.message||e)});})
            .finally(()=>batch.close());
        }else if(buttons?.[0]?.textContent==='Собрать тест')buttons[0].click();
      }
    }
  }

})();

(() => {
  'use strict';
  if(window.top!==window.self)return;
  const isProjectiva=location.hostname==='proektiva.tltsu.ru';
  const isScorm=location.hostname==='edu.rosdistant.ru' && (/^\/mod\/scorm\/(?:view|player)\.php$/.test(location.pathname)||/^\/pluginfile\.php\/\d+\/mod_scorm\/content\//.test(location.pathname));
  const isBook=location.hostname==='edu.rosdistant.ru' && (/^\/mod\/(?:resource|url|book|page)\/view\.php$/.test(location.pathname)||/^\/pluginfile\.php\/\d+\/(?:mod_resource|mod_imscp)\/content\//.test(location.pathname));
  function directCourseId(raw) {
    try {
      const u=new URL(raw);
      const ids=u.searchParams.getAll('id');
      return u.origin==='https://edu.rosdistant.ru' && !u.username && !u.password &&
        u.pathname==='/course/view.php' && ids.length===1 && /^[1-9]\d*$/.test(ids[0]) ? ids[0] : null;
    } catch { return null; }
  }
  const currentCourseId=directCourseId(location.href);
  if(!isProjectiva&&!isScorm&&!isBook&&!currentCourseId&&!location.pathname.startsWith('/my/study'))return;
  if (document.getElementById('rdc-panel')) return;
  const ORIGIN = location.origin, VERSION = '1.5.94';
  const TYPES = new Set(['assign','assignment','quiz','workshop','lesson','page','book','resource','folder','url','choice','feedback','scorm','h5pactivity','data','forum','lti','wiki','glossary','survey','chat','journal','attendance']);
  const DETAIL = new Set(['assign','assignment','quiz','workshop','folder','choice','feedback','attendance']);
  const EXTRA = new Set(['resource','page','book','glossary','forum','url','scorm','imscp']);
  const VIDEO_EXT=/\.(?:mp4|mov|avi|mkv|m4v|webm|mpeg|mpg)$/i;
  const ASSET_EXT=/\.(?:xml|json|svg|ico|woff2?|ttf|otf|eot|wasm|bin|dat|js|mjs|css|html?|pdf|png|jpe?g|gif|webp|bmp|mp3|wav|ogg|m4a|aac|opus|vtt|srt)$/i;
  const FILE_EXT = /\.(?:pdf|docx?|xlsx?|pptx?|zip|rar|7z|txt|csv|odt|ods|rtf|ipynb|py|java|cpp|sql|png|jpe?g|webp|gif|html?|css|js|mp3|wav|m4a|m4b|aac|ogg|oga|opus|flac|wma|aiff?|amr|mpga|webm|vtt|srt|epub|djvu)$/i;
  const LIMIT = 700, SUPPLEMENT_LIMIT=100, ASSET_LIMIT=650, ASSET_PER_PACKAGE=150;
  let controller = null, report = null, running = false, done = 0, archive = null, mediaArchive = null, prior = new Map(), deltaMode=false, videoMode=false;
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
  function publicLink(raw,base){
    if(!raw)return null;
    try{
      const u=new URL(raw,base);if(!/^https?:$/.test(u.protocol)||u.username||u.password)return null;
      if(u.origin===ORIGIN)return safeLink(u);
      // Do not export query tokens, SSO assertions, or fragments on external services.
      u.search='';u.hash='';return u.href;
    }catch{return null;}
  }
  function attachments(el,base){
    const out=new Map();
    for(const a of el.querySelectorAll('a[href], audio[src], audio source[src], video[src], video source[src], object[data], embed[src], iframe[src], img[src]')){
      const raw=a.getAttribute('href')||a.getAttribute('src')||a.getAttribute('data');if(!raw)continue;
      let u;try{u=new URL(raw,base);}catch{continue;}
      if(!/^https?:$/.test(u.protocol)||/\/(?:draftfile\.php|user\/|private\/)/i.test(u.pathname))continue;
      if(!/\/(?:pluginfile|file)\.php(?:\/|$)/i.test(u.pathname)&&!FILE_EXT.test(u.pathname)&&!VIDEO_EXT.test(u.pathname)&&!ASSET_EXT.test(u.pathname))continue;
      if(a.tagName==='IMG'&&!fileRoute(urlOf(raw,base)))continue;
      const link=publicLink(raw,base);if(!link)continue;
      let filename;try{filename=decodeURIComponent(u.pathname.split('/').pop());}catch{filename=u.pathname.split('/').pop();}
      out.set(link,{name:clean(a.textContent||a.getAttribute('title')||a.getAttribute('alt')||filename),url:link,external:u.origin!==ORIGIN});
    }
    return [...out.values()];
  }
  function references(el,base){
    const out=new Map();
    for(const a of el.querySelectorAll('a[href],iframe[src],embed[src],object[data]')){
      const raw=a.getAttribute('href')||a.getAttribute('src')||a.getAttribute('data');
      const u=publicLink(raw,base);if(!u)continue;
      const parsed=new URL(u);
      if(parsed.origin!==ORIGIN&&!/logout|login|oauth|sso|token|password/i.test(parsed.pathname)){
        out.set(u,{name:clean(a.textContent||a.getAttribute('title')||parsed.hostname).slice(0,400),url:u});
      }
    }
    return [...out.values()];
  }
  const timePattern=/срок|дедлайн|до какого|доступн[а-яё]* до|открыт[а-яё]* с|закрыт[а-яё]*|допуск|попыт[а-яё]*|ограничен|проходн[а-яё]*|минимальн[а-яё]*|сессия заканчивается|deadline|due date|opens:|closes:|time limit|attempts allowed/i;
  function conditions(txt){
    return [...new Set(String(txt||'').split('\n').map(x=>x.trim()).filter(x=>x&&timePattern.test(x)))].slice(0,200);
  }
  function pageData(doc,base){
    const el=area(doc),value=textOf(el,180000);
    return {title:clean(doc.querySelector('h1')?.textContent||doc.title),text:value,tables:tableData(el),attachments:attachments(el,base),externalLinks:references(el,base),conditions:conditions(value),timestamps:[...el.querySelectorAll('time[datetime]')].slice(0,200).map(t=>({text:clean(t.textContent),datetime:t.getAttribute('datetime')})),possiblyTruncated:value.length>=180000};
  }
  function extraLinks(doc,base,root){
    const out=new Set();
    if(!['forum','book','glossary'].includes(root.type))return [];
    for(const a of area(doc).querySelectorAll('a[href]')){
      const u=urlOf(a.getAttribute('href'),base);if(!u)continue;
      let q;
      if(root.type==='forum'&&u.pathname==='/mod/forum/discuss.php'&&/^\d+$/.test(u.searchParams.get('d')||''))q='d='+u.searchParams.get('d');
      else if(root.type==='book'&&u.pathname==='/mod/book/view.php'&&idOf(u)===root.id&&/^\d+$/.test(u.searchParams.get('chapterid')||''))q='id='+root.id+'&chapterid='+u.searchParams.get('chapterid');
      else if(['forum','glossary'].includes(root.type)&&u.pathname==='/mod/'+root.type+'/view.php'&&idOf(u)===root.id&&/^\d+$/.test(u.searchParams.get('page')||''))q='id='+root.id+'&page='+u.searchParams.get('page');
      if(q)out.add(ORIGIN+u.pathname+'?'+q);
    }
    return [...out];
  }
  function filenameOf(r,u){
    const disp=r.headers.get('content-disposition')||'';
    const utf=disp.match(/filename\*=UTF-8''([^;]+)/i);
    if(utf)try{return decodeURIComponent(utf[1].trim());}catch{}
    const plain=disp.match(/filename\s*=\s*(?:"([^"]+)"|([^;]+))/i);
    if(plain)return (plain[1]||plain[2]).trim();
    if(fileRoute(u))try{return decodeURIComponent(u.pathname.split('/').pop());}catch{return u.pathname.split('/').pop();}
    const mime=(r.headers.get('content-type')||'').split(';')[0].toLowerCase();
    const ext={'application/pdf':'pdf','application/zip':'zip','application/msword':'doc','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx','audio/mpeg':'mp3','audio/wav':'wav','audio/ogg':'ogg','application/vnd.ms-excel':'xls','application/vnd.openxmlformats-officedocument.presentationml.presentation':'pptx','text/plain':'txt'}[mime]||'bin';
    return 'Учебный материал.'+ext;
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
    // Direct course URL: collect exactly this course, not navigation links to others.
    if(currentCourseId){
      const name=clean(document.querySelector('#page-header h1')?.textContent ||
        document.querySelector('.page-header-headings h1')?.textContent ||
        document.title || document.querySelector('h1')?.textContent || '');
      return [{id:currentCourseId,name:name.replace(/^Курс:\s*/i,'').slice(0,299)||'Курс '+currentCourseId,
        url:ORIGIN+'/course/view.php?id='+currentCourseId,dashboardText:''}];
    }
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
      if (!id || !type) continue;
      const link=canonical(u), block=a.closest('li.activity,.activity,.activity-item,[data-activityname],.mod-indent-outer,tr');
      if(a.closest('.availabilityinfo,.availability-info,.availabilityinfo-container,.section_availability,[data-region="availabilityinfo"]'))continue;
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
  function readRoute(u){
    if(!u||u.origin!==ORIGIN)return false;
    if(u.pathname==='/mod/forum/discuss.php')return /^\d+$/.test(u.searchParams.get('d')||'')&&[...u.searchParams.keys()].every(k=>k==='d');
    if(!idOf(u))return false;
    if(![...u.searchParams.keys()].every(k=>['id','chapterid','page'].includes(k)))return false;
    if(/^\/course\/view\.php$|^\/grade\/report\/user\/index\.php$/.test(u.pathname))return true;
    const type=u.pathname.match(/^\/mod\/([a-z0-9_]+)\/view\.php$/)?.[1];
    return DETAIL.has(type)||EXTRA.has(type);
  }
  async function get(url){
    if(controller.signal.aborted)throw Error('Остановлено');
    const u=urlOf(url);if(!readRoute(u))throw Error('Маршрут не разрешён');
    if(++done>LIMIT)throw Error('Достигнут лимит запросов');
    const local=new AbortController(),abort=()=>local.abort();
    controller.signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,30000);
    const resource=u.pathname==='/mod/resource/view.php',noRedirect=/^\/mod\/(?:scorm|url)\/view\.php$/.test(u.pathname);
    try{
      const r=await fetch(u.href,{credentials:'same-origin',mode:'same-origin',signal:local.signal,redirect:noRedirect?'manual':'follow',cache:'no-store',headers:{Accept:resource?'*/*':'text/html'}});
      if(r.type==='opaqueredirect'||(r.status>=300&&r.status<400))throw Error('REDIRECT: браузер скрывает адрес назначения. Открой ссылку вручную; внешний сайт автоматически не посещается.');
      if(!r.ok)throw Error('HTTP '+r.status);
      const final=urlOf(r.url);if(!final||/\/login\//.test(final.pathname))throw Error('Требуется повторный вход');
      const mime=r.headers.get('content-type')||'';
      if(resource && (!/^(?:text\/html|application\/xhtml\+xml)/i.test(mime)||fileRoute(final))){
        const direct=fileRoute(final)?safeLink(final):canonical(u);
        const filename=filenameOf(r,final);
        if(r.body)await r.body.cancel();
        return {binary:{name:filename,filename,url:direct,resourceWrapper:!fileRoute(final)},base:r.url};
      }
      if(!readRoute(final))throw Error('Переадресация на неподдерживаемый маршрут');
      if(!/^(?:text\/html|application\/xhtml\+xml)/i.test(mime))throw Error('Ответ не является HTML');
      const html=await r.text(),doc=new DOMParser().parseFromString(html,'text/html');
      if(doc.querySelector('form#login,form[action*="/login/index.php"] input[name="password"]'))throw Error('Требуется повторный вход');
      if(doc.querySelector('.errorbox,.alert-danger')&&!doc.querySelector('.course-content,.activity-header,.submissionstatustable,.gradereport-user'))throw Error(textOf(doc.querySelector('.errorbox,.alert-danger'),400)||'Ошибка доступа');
      return {doc,base:r.url};
    }finally{clearTimeout(timer);controller.signal.removeEventListener('abort',abort);}
  }
  async function pool(items,n,fn) {
    let i=0; await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{while(i<items.length && !controller.signal.aborted && done<LIMIT){const item=items[i++]; await fn(item); await sleep(350);}}));
  }
  function issue(url,e) { report.errors.push({url,error:clean(e.message||e)}); }
  // Explicit manual capture on the external project platform or an already opened SCORM lesson.
  // Never start an attempt, submit forms, navigate, or read browser storage containing credentials.
  function manualCapture(){
    const mode=isProjectiva?'Proektiva':isScorm?'Rosdistant_SCORM':'Rosdistant_Book',key='rdc_capture_1_3_'+mode;
    let pages=[],autoTimer=null,autoLast='',autoPending='',autoTicks=0;
    try{const old=JSON.parse(sessionStorage.getItem(key)||'[]');if(Array.isArray(old))pages=old.slice(0,100);}catch{}
    const p=document.createElement('div');p.id='rdc-panel';p.style.cssText='position:fixed;right:16px;bottom:16px;z-index:2147483647;width:300px;max-width:90vw;background:#142236;color:white;border:1px solid #53677e;border-radius:12px;padding:14px;font:14px/1.45 Arial;';
    p.innerHTML='<b>Выгрузка '+mode+' v'+VERSION+'</b><p id="rdc-msg"></p><button id="rdc-add">Добавить открытую страницу</button> <button id="rdc-export">Скачать JSON</button> <button id="rdc-clear">Очистить</button><p style="font-size:11px">Открывай нужные разделы самостоятельно. Сбор только по нажатию. Не запускает тесты и не отправляет данные.</p>';
    document.body.append(p);
    for(const b of p.querySelectorAll('button'))b.style.cssText='margin:3px;padding:7px;border-radius:5px;border:0;cursor:pointer;';
    const msg=t=>{p.querySelector('#rdc-msg').textContent=t;};
    const scormPlayer=isScorm&&(/^\/mod\/scorm\/player\.php$/.test(location.pathname)||/^\/pluginfile\.php\/\d+\/mod_scorm\/content\//.test(location.pathname));
    let autoBtn=null,trainingBtn=null,trainingTimer=null,trainingBusy=false,trainingEpoch=0;
    const trainingEvents=[],trainingAttempted=new Set();
    const show=()=>msg('Сохранено страниц: '+pages.length+(autoTimer!==null?'. Автосбор включён — проходи курс самостоятельно.':'. Открой следующий раздел или скачай отчёт.'));
    function stopAuto(){if(autoTimer!==null){clearInterval(autoTimer);autoTimer=null;}if(autoBtn)autoBtn.textContent='Включить автосбор';autoPending='';autoTicks=0;}
    if(scormPlayer){
      autoBtn=document.createElement('button');autoBtn.type='button';autoBtn.textContent='Включить автосбор';autoBtn.style.cssText='margin:3px;padding:7px;border-radius:5px;border:0;cursor:pointer;';
      p.querySelector('#rdc-export').before(autoBtn);
      trainingBtn=document.createElement('button');trainingBtn.type='button';trainingBtn.textContent='Авто: 3 тренировочных вопроса';trainingBtn.style.cssText=autoBtn.style.cssText;
      p.querySelector('#rdc-export').before(trainingBtn);
      const note=p.querySelector('p:last-child');note.textContent='Автосбор только читает. Отдельный режим автоответов работает лишь для 3 известных тренировочных вопросов New Word Bank. Остальное вручную. Перед закрытием скачай JSON.';
    }
    // Bounded practice helper: exact known lesson, exact question and option texts.
    // No SCORM API writes, no navigation, no unlocks, no graded-quiz handling.
    const practiceItems=[
      {question:'To design and/or create something that has never been made before - ... .',options:['to promote','to invent','to maintain','to arrange','to deal with'],answer:'to invent'},
      {question:'A person or organization that employs people - ... .',options:['an employee','an employer','a customer','a maintain','training'],answer:'an employer'},
      {question:'The process of discussing something with someone in order to reach an agreement with them - ... .',options:['a flagship','a manufacturing','assembly lines','negotiations','cost'],answer:'negotiations'}
    ];
    const normPractice=t=>String(t||'').replace(/[\u00a0\s]+/g,' ').replace(/…/g,'...').trim().toLowerCase();
    const radioSelector='[role="radio"],input[type="radio"]';
    function shownControl(node){
      if(!node||!node.isConnected||!node.getClientRects().length)return false;
      for(let x=node;x&&x.nodeType===1;x=x.parentElement){
        if(x.hidden||x.getAttribute('aria-hidden')==='true')return false;
        const cs=x.ownerDocument.defaultView.getComputedStyle(x);
        if(cs.display==='none'||cs.visibility!=='visible'||cs.opacity==='0')return false;
      }
      return true;
    }
    function inView(node){
      if(!shownControl(node))return false;
      const r=node.getBoundingClientRect(),v=node.ownerDocument.defaultView;
      return r.width>0&&r.height>0&&r.top>=0&&r.bottom<=v.innerHeight&&r.left>=0&&r.right<=v.innerWidth;
    }
    function disabledControl(node){return !!node.disabled||node.getAttribute('aria-disabled')==='true';}
    function selectedControl(node){return node.matches('input[type="radio"]')?node.checked:node.getAttribute('aria-checked')==='true';}
    function optionName(node,block,expected){
      const samples=[node.getAttribute('aria-label'),node.innerText,node.labels?.[0]?.innerText];
      const ids=(node.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean);
      if(ids.length)samples.push(ids.map(id=>node.ownerDocument.getElementById(id)?.innerText||'').join(' '));
      for(let x=node.parentElement;x&&x!==block;x=x.parentElement){
        if(x.querySelectorAll(radioSelector).length!==1)break;
        samples.push(x.innerText);
      }
      const matches=expected.filter(v=>samples.some(t=>normPractice(t)===normPractice(v)));
      return matches.length===1?matches[0]:null;
    }
    function practiceDocs(doc,depth=0){
      const found=[];
      if(doc.location.origin===ORIGIN&&doc.location.pathname==='/pluginfile.php/692795/mod_scorm/content/14/scormcontent/index.html'&&doc.title==='New Word Bank - Part 1. Research Your Future Employer')found.push(doc);
      if(depth<3)for(const fr of doc.querySelectorAll('iframe,frame')){
        try{if(fr.contentDocument?.body)found.push(...practiceDocs(fr.contentDocument,depth+1));}catch{}
      }
      return found;
    }
    function practiceCandidate(doc,submit){
      // Only a single matching knowledge-check wrapper and uniquely identified options.
      for(let block=submit.parentElement,depth=0;block&&depth<14;block=block.parentElement,depth++){
        const radios=[...block.querySelectorAll(radioSelector)].filter(shownControl);
        if(radios.length>5)break;
        if(radios.length!==5)continue;
        if(block.querySelectorAll('button').length>5)continue;
        const label=block.getAttribute('aria-label')||'';
        const kc=label==='Knowledge check: Multiple choice'||!!block.querySelector('[aria-label="Knowledge check: Multiple choice"]')||!!block.closest('[aria-label="Knowledge check: Multiple choice"]');
        if(!kc)continue;
        const value=normPractice(block.innerText);
        const items=practiceItems.filter(item=>value.includes(normPractice(item.question)));
        if(items.length!==1)continue;
        const item=items[0],names=radios.map(n=>optionName(n,block,item.options));
        if(names.some(n=>!n)||new Set(names).size!==5||radios.some(disabledControl))continue;
        const buttons=[...block.querySelectorAll('button')].filter(n=>shownControl(n)&&normPractice(n.innerText)==='submit');
        if(buttons.length!==1||buttons[0]!==submit)continue;
        return {doc,block,submit,item,radios,names};
      }
      return null;
    }
    function stopTraining(message){
      trainingEpoch++;
      if(trainingTimer!==null){clearInterval(trainingTimer);trainingTimer=null;}
      if(trainingBtn)trainingBtn.textContent='Авто: 3 тренировочных вопроса';
      if(message){trainingEvents.push({at:new Date().toISOString(),event:'stop',message});msg(message);}
    }
    // The final rendered SUBMIT in document order is the current frontier.
    // Include disabled buttons: the current SUBMIT may only enable after selection.
    function practiceSubmits(doc){
      return [...doc.querySelectorAll('button')].filter(n=>shownControl(n)&&normPractice(n.innerText)==='submit');
    }
    function lastPracticeSubmit(doc){return practiceSubmits(doc).at(-1)||null;}
    function practiceSubmitInfo(doc){
      return practiceSubmits(doc).map((n,index)=>({index:index+1,disabled:disabledControl(n),inView:inView(n),top:Math.round(n.getBoundingClientRect().top)}));
    }
    async function practiceScan(){
      if(trainingBusy||trainingTimer===null||document.hidden)return;
      trainingBusy=true;const epoch=trainingEpoch;
      try{
        const docs=practiceDocs(document);
        if(docs.length!==1){stopTraining('Автоответы остановлены: не найден единственный известный тренировочный урок.');return;}
        const doc=docs[0];
        const latest=lastPracticeSubmit(doc);
        if(!latest||!inView(latest))return;
        const candidate=practiceCandidate(doc,latest);
        if(!candidate){
          trainingEvents.push({at:new Date().toISOString(),event:'unrecognized_last_submit',buttons:practiceSubmitInfo(doc)});
          stopTraining('Автоответы остановлены: последнее упражнение неизвестно или неоднозначно. Выполни вручную.');return;
        }
        const {item,radios,names,submit,block}=candidate;
        if(trainingAttempted.has(item.question))return;
        const choice=radios[names.indexOf(item.answer)];
        if(!choice||!shownControl(choice)||disabledControl(choice)){stopTraining('Автоответы остановлены: вариант недоступен.');return;}
        trainingAttempted.add(item.question);
        trainingEvents.push({at:new Date().toISOString(),event:'practice_select',question:item.question,buttons:practiceSubmitInfo(doc)});
        if(!selectedControl(choice))choice.click();
        let verified=null,reason='Не подтверждён выбранный вариант или активация SUBMIT';
        // Rise may replace React nodes after selection; re-resolve the latest block.
        for(let i=0;i<8;i++){
          await new Promise(resolve=>setTimeout(resolve,250));
          if(trainingTimer===null||epoch!==trainingEpoch)return;
          if(document.hidden||practiceDocs(document)[0]!==doc){reason='Открытый урок изменился';break;}
          const last=lastPracticeSubmit(doc);
          if(!last||!inView(last)){reason='Последняя кнопка вне экрана';break;}
          const now=practiceCandidate(doc,last);
          if(!now||now.item!==item){reason='Последнее упражнение изменилось или неоднозначно';break;}
          const selected=now.radios[now.names.indexOf(item.answer)];
          if(selected&&selectedControl(selected)&&now.radios.filter(selectedControl).length===1&&!disabledControl(last)){
            verified=now;break;
          }
        }
        if(!verified){
          trainingEvents.push({at:new Date().toISOString(),event:'practice_verify_failed',question:item.question,reason,buttons:practiceSubmitInfo(doc)});
          stopTraining('Автоответы остановлены: '+reason+'.');return;
        }
        // Verify the exact same latest control immediately before native submission.
        if(lastPracticeSubmit(doc)!==verified.submit||!inView(verified.submit)||disabledControl(verified.submit)){
          stopTraining('Автоответы остановлены: последняя кнопка изменилась.');return;
        }
        verified.submit.click();
        trainingEvents.push({at:new Date().toISOString(),event:'practice_submit_clicked',question:item.question,answer:item.answer});
        msg('Тренировочный ответ отправлен. Проверь результат на экране.');
        if(trainingAttempted.size===practiceItems.length)stopTraining('3 известных тренировочных вопроса обработаны. Остальные упражнения вручную.');
      }catch(e){stopTraining('Автоответы остановлены: '+clean(e.message||e));}
      finally{trainingBusy=false;}
    }
    if(trainingBtn)trainingBtn.onclick=()=>{
      if(trainingTimer!==null){stopTraining('Автоответы остановлены пользователем.');return;}
      if(!confirm('Автоматически выбирать и отправлять только 3 известных тренировочных вопроса New Word Bank? Оцениваемые, сопоставления и неизвестные задания не обрабатываются.'))return;
      trainingAttempted.clear();trainingEpoch++;
      trainingTimer=setInterval(practiceScan,700);trainingBtn.textContent='Остановить автоответы';
      msg('Режим включён. Прокрути до последнего открытого тренировочного вопроса, чтобы SUBMIT был виден.');practiceScan();
    };
    function snapshot(doc,depth=0){
      const base=doc.location.href,el=area(doc);
      const value=textOf(el,180000);
      const out={title:clean(doc.title),url:publicLink(base,base),text:value,tables:tableData(el),conditions:conditions(value),attachments:attachments(el,base),externalLinks:references(el,base),links:[],frames:[],observedResources:[],visibleSvgText:[],visibleLabels:[],visibleText:clean((el.innerText||'').replace(document.getElementById('rdc-panel')?.innerText||'\u0000','')).slice(0,180000)};
      const packageURL=urlOf(base),root=packageRoot(packageURL);
      try{
        const seen=new Set();
        for(const e of doc.defaultView?.performance?.getEntriesByType('resource')||[]){
          const u=urlOf(e.name,base);
          if(!u||!packageRoot(u)||!fileRoute(u))continue;
          if(root&&!u.pathname.startsWith(root))continue;
          const link=safeLink(u);if(seen.has(link))continue;
          seen.add(link);out.observedResources.push({url:link,initiator:e.initiatorType});
          if(out.observedResources.length>=500)break;
        }
      }catch{}
      for(const node of el.querySelectorAll('svg text,svg title,[aria-label]')){
        if(node.closest('#rdc-panel')||!node.getClientRects().length)continue;
        const t=clean(node.getAttribute('aria-label')||node.textContent).slice(0,1000);
        if(t&&!out.visibleLabels.includes(t))out.visibleLabels.push(t);
        if(node.tagName.toLowerCase()==='text'&&t&&!out.visibleSvgText.includes(t))out.visibleSvgText.push(t);
        if(out.visibleLabels.length>=300)break;
      }
      for(const a of el.querySelectorAll('a[href]')){
        if(out.links.length>=300)break;
        const u=publicLink(a.getAttribute('href'),base);
        if(!u||/logout|login|oauth|sso|token|password|delete|submit|attempt|action=/i.test(u))continue;
        out.links.push({name:clean(a.textContent||a.title).slice(0,300),url:u});
      }
      if(depth<3&&!isProjectiva)for(const fr of doc.querySelectorAll('iframe,frame')){
        if(out.frames.length>=20)break;
        try{if(fr.contentDocument?.body)out.frames.push(snapshot(fr.contentDocument,depth+1));else out.frames.push({status:'Недоступный или внешний фрейм',url:publicLink(fr.getAttribute('src'),base)});}catch{out.frames.push({status:'Недоступный фрейм'});}
      }
      if(scormPlayer&&/\/mod_scorm\/content\/\d+\/scormcontent\//.test(doc.location.pathname)){
        out.visibleControls=[];
        out.submitDiagnostics=practiceSubmitInfo(doc);
        out.matchingDiagnostics=[];
        for(const root of el.querySelectorAll('[aria-label="Knowledge check: Matching"]')){
          if(!shownControl(root))continue;
          const nodes=[...root.querySelectorAll('[draggable],[role="listitem"],[role="button"],[tabindex],button')].filter(shownControl).slice(0,80);
          out.matchingDiagnostics.push({text:clean(root.innerText).slice(0,12000),elements:nodes.map(n=>({tag:n.tagName.toLowerCase(),role:n.getAttribute('role'),draggable:n.getAttribute('draggable'),label:clean(n.getAttribute('aria-label')||n.innerText).slice(0,500),className:typeof n.className==='string'?n.className.slice(0,250):'',rect:{x:Math.round(n.getBoundingClientRect().x),y:Math.round(n.getBoundingClientRect().y),width:Math.round(n.getBoundingClientRect().width),height:Math.round(n.getBoundingClientRect().height)}}))});
        }
        for(const node of el.querySelectorAll('button,a[href],input:not([type="hidden"]):not([type="password"]),select,textarea,[role="button"],[role="radio"],[role="checkbox"],[role="option"],[role="listbox"]')){
          if(node.closest('#rdc-panel,[hidden],[aria-hidden="true"]')||!node.getClientRects().length)continue;
          const style=doc.defaultView.getComputedStyle(node);if(style.visibility==='hidden'||style.display==='none')continue;
          const label=clean(node.getAttribute('aria-label')||node.innerText||node.labels?.[0]?.innerText||node.getAttribute('placeholder')||node.getAttribute('title')||'').slice(0,1000);
          const control={tag:node.tagName.toLowerCase(),role:node.getAttribute('role')||null,type:node.getAttribute('type')||null,label,disabled:!!node.disabled||node.getAttribute('aria-disabled')==='true'};
          for(const k of ['aria-checked','aria-selected','aria-expanded'])if(node.hasAttribute(k))control[k]=node.getAttribute(k);
          if(node.matches('input[type="radio"],input[type="checkbox"]'))control.checked=node.checked;
          out.visibleControls.push(control);if(out.visibleControls.length>=350)break;
        }
      }
      return out;
    }
    function scormSignature(data){
      const parts=[];
      function walk(x){if(x.visibleControls){parts.push([x.url,x.title,(x.visibleText||'').replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g,'<time>'),x.visibleControls.filter(c=>!['Play','Pause','Seek','Mute','Unmute'].includes(c.label))]);}for(const fr of x.frames||[])walk(fr);}
      walk(data);return parts.length?JSON.stringify(parts):'';
    }
    function saveScormAuto(data,sig){
      if(pages.some(x=>scormSignature(x)===sig))return;
      if(pages.length>=100){stopAuto();msg('Лимит 100 страниц. Скачай JSON, затем очисти список.');return;}
      data.capturedAt=new Date().toISOString();data.captureMode='auto';pages.push(data);
      try{sessionStorage.setItem(key,JSON.stringify(pages));show();}catch{stopAuto();msg('Хранилище заполнено. Последний снимок в памяти; скачай JSON перед закрытием.');}
    }
    function autoScan(){
      if(document.hidden||document.querySelector('input[type="password"]'))return;
      try{
        const data=snapshot(document),sig=scormSignature(data);if(!sig||sig===autoLast)return;
        if(sig!==autoPending){autoPending=sig;autoTicks=1;return;}
        if(++autoTicks<2)return;
        autoLast=sig;saveScormAuto(data,sig);
      }catch(e){stopAuto();msg('Автосбор остановлен: '+clean(e.message||e));}
    }
    if(autoBtn)autoBtn.onclick=()=>{
      if(autoTimer!==null){stopAuto();show();return;}
      autoLast='';autoPending='';autoTicks=0;autoTimer=setInterval(autoScan,1800);autoBtn.textContent='Остановить автосбор';show();autoScan();
    };
    p.querySelector('#rdc-add').onclick=()=>{
      if(document.querySelector('input[type="password"]')){msg('Сначала войди в аккаунт и открой учебный раздел.');return;}
      try{
        const data=snapshot(document);data.capturedAt=new Date().toISOString();
        // Keep different SCORM slides even when they share one player URL.
        const existing=pages.findIndex(x=>x.url===data.url&&x.text===data.text&&JSON.stringify(x.frames)===JSON.stringify(data.frames)&&JSON.stringify(x.visibleLabels)===JSON.stringify(data.visibleLabels)&&JSON.stringify(x.observedResources)===JSON.stringify(data.observedResources));
        if(existing>=0)pages[existing]=data;else if(pages.length<100)pages.push(data);else{stopAuto();msg('Достигнут лимит 100 страниц. Скачай отчёт, затем очисти список.');return;}
        try{sessionStorage.setItem(key,JSON.stringify(pages));show();}catch{msg('Страница сохранена только в памяти. Скачай JSON перед переходом.');}
      }catch(e){msg('Ошибка снимка: '+clean(e.message||e));}
    };
    p.querySelector('#rdc-export').onclick=()=>{
      if(!pages.length&&!scormPlayer){msg('Сначала нажми «Добавить открытую страницу».');return;}
      stopAuto();if(trainingTimer!==null)stopTraining('Автоответы остановлены при выгрузке.');
      let currentSnapshot=null,snapshotError=null;
      if(scormPlayer)try{currentSnapshot=snapshot(document);currentSnapshot.capturedAt=new Date().toISOString();currentSnapshot.captureMode='export';}catch(e){snapshotError=clean(e.message||e);}
      const blob=new Blob([JSON.stringify({version:VERSION,mode,exportedAt:new Date().toISOString(),pages,...(scormPlayer?{trainingEvents,currentSnapshot,snapshotError}:{}),limitations:['Только страницы, открытые пользователем и сохранённые вручную или включённым автосбором; закрытое и внешние фреймы не обходятся.','Наблюдавшиеся ресурсы перечисляются ссылками; невидимые элементы, canvas и внешние фреймы могут не содержать извлекаемого текста.']},null,2)],{type:'application/json;charset=utf-8'});
      const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=mode+'_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);show();
    };
    p.querySelector('#rdc-clear').onclick=()=>{if(confirm('Очистить локальный список сохранённых страниц?')){stopAuto();if(trainingTimer!==null)stopTraining('Автоответы остановлены при очистке.');pages=[];try{sessionStorage.removeItem(key);}catch{}show();}};
    // English course 13544, starting with the confirmed player a=1660.
    // Work on rendered content and ordinary navigation only. No SCORM tracking writes.
    function compactEnglish(){
      if(!scormPlayer||!isScorm)return;
      const englishTitles=['research your future employer','part 2. resume','part 3. grammar point','preparing for an interview','mock interview','negotiate your salary','instant messaging at work','email communication at work'];
      const player=new URL(location.href);
      function docs(){
        const out=[],seen=new Set();
        function walk(d,depth){
          if(!d?.body||seen.has(d)||depth>8)return;
          try{if(d.location.origin!==ORIGIN)return;}catch{return;}
          seen.add(d);
          if(/^\/pluginfile\.php\/\d+\/mod_scorm\/content\//.test(d.location.pathname)&&(/\/scormcontent\//.test(d.location.pathname)||d.querySelector('.quiz-card__main,[aria-label^="Knowledge check"]')))out.push(d);
          for(const fr of d.querySelectorAll('iframe,frame'))try{walk(fr.contentDocument,depth+1);}catch{}
        }
        walk(document,0);return out;
      }
      const belongs=()=>player.pathname==='/mod/scorm/player.php'&&['1654','1656','1660'].includes(player.searchParams.get('a'))||document.querySelector('a[href="/course/view.php?id=13544"],a[href="https://edu.rosdistant.ru/course/view.php?id=13544"]')||[document,...docs()].some(d=>englishTitles.some(t=>normPractice(d.title+' '+(d.querySelector('#scorm_toc_title')?.textContent||'')).includes(t)));
      let initTries=0;
      const check=setInterval(()=>{if(belongs()){clearInterval(check);install();}else if(++initTries>=30)clearInterval(check);},500);
      if(belongs()){clearInterval(check);install();}
      function install(){
        if(p.dataset.englishCompact)return;
        p.dataset.englishCompact='1';
        p.style.width='285px';p.style.maxHeight='48vh';p.style.overflow='auto';p.style.padding='9px';
        const title=p.querySelector('b');if(title)title.textContent='Английский · SCORM v1.5.94';
        const key='rdc-english-actions-v1';

    const actionDB='rdc-english-actions-db-v1',actionPref='rdc-english-recording-v1',actionEpoch='rdc-english-actions-epoch-v1';
    const actionGeneration=()=>localStorage.getItem(actionEpoch)||'initial';
    let actionDBPromise=null;
    function openActions(){
      if(!actionDBPromise)actionDBPromise=new Promise((resolve,reject)=>{
        const req=indexedDB.open(actionDB,1);
        req.onupgradeneeded=()=>{const st=req.result.createObjectStore('events',{keyPath:'eventId'});st.createIndex('generation','generation');};
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Хранилище записи заблокировано'));
      });
      return actionDBPromise;
    }
    async function putAction(x){
      if(x.generation!==actionGeneration())return;
      const db=await openActions();
      if(x.generation!==actionGeneration())return;
      await new Promise((resolve,reject)=>{const tx=db.transaction('events','readwrite');tx.objectStore('events').put(x);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
    }
    async function readActions(){
      const db=await openActions(),generation=actionGeneration();
      const rows=await new Promise((resolve,reject)=>{const req=db.transaction('events','readonly').objectStore('events').index('generation').getAll(IDBKeyRange.only(generation));req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
      return rows.sort((a,b)=>a.at.localeCompare(b.at)||a.eventId.localeCompare(b.eventId));
    }
    async function clearActions(){
      localStorage.setItem(actionEpoch,crypto.randomUUID());
      const db=await openActions();
      await new Promise((resolve,reject)=>{const tx=db.transaction('events','readwrite');tx.objectStore('events').clear();tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
    }
    function saveActionsFile(report){
      const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'})),a=document.createElement('a');
      a.href=u;a.download='RDC_English_Actions_All_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);
    }

        let events=[],dropped=0,recording=localStorage.getItem(actionPref)==='on',nav=false,busy=false,navStart=0,navTimer=null,lastNav='',lastNavAt=0,ownAuto=false;
        let cardWait=null,coverWait=null,introWait=null;const completedCards=new WeakMap();const flashSeen=new WeakSet();let flashWait=null;
        let persistedCount=0,writeError='',pendingWrites=new Set();const windowId=crypto.randomUUID();
        const iso=()=>new Date().toISOString();
        const scrub=(x,n=350)=>String(x??'').replace(/\s+/g,' ').replace(/[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/gu,'[email]').replace(/(?:\+7|8)[\s()-]*\d{3}[\s()-]*\d{3}[\s()-]*\d{2}[\s()-]*\d{2}(?!\d)/g,'[phone]').replace(/\b(?:sesskey|csrf(?:token)?|token|password|authorization|apikey|sessionid)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi,'[redacted]').replace(/\b[A-Za-z0-9_-]{48,}\b/g,'[redacted]').trim().slice(0,n);
        const privateSelector='[id^="rdc-"],[contenteditable]:not([contenteditable="false"]),textarea,input:not([type]),input[type="text"],input[type="email"],input[type="tel"],input[type="password"],input[type="search"],input[type="number"],input[type="hidden"],input[type="file"],[role="textbox"]';
        const controlSelector='button,a[href],input[type="radio"],input[type="checkbox"],select,[role="button"],[role="radio"],[role="checkbox"],[role="option"],[role="listitem"],[draggable="true"],[tabindex]';
        function eligible(e){return e?.nodeType===1&&!e.closest(privateSelector)&&!e.querySelector('textarea,input:not([type]),input[type="text"],input[type="email"],input[type="password"],[contenteditable="true"]');}
        function path(e){const parts=[];for(let n=e;n?.nodeType===1&&parts.length<80;n=n.parentElement){const siblings=Array.from(n.parentElement?.children||[]).filter(x=>x.localName===n.localName);parts.unshift(n.localName+':nth-of-type('+(Math.max(1,siblings.indexOf(n)+1))+')');}return parts.join(' > ');}
        function label(e){return scrub(e?.getAttribute('aria-label')||e?.innerText||e?.labels?.[0]?.innerText||e?.getAttribute('title')||'',400);}
        function describe(e){
          if(!eligible(e))return null;
          const b=e.getBoundingClientRect(),attrs={};
          for(const name of ['role','type','aria-label','aria-checked','aria-selected','aria-expanded','aria-disabled','draggable','data-state','title'])if(e.hasAttribute(name))attrs[name]=scrub(e.getAttribute(name),160);
          return {tag:e.localName,id:scrub(e.id,100),className:scrub(e.getAttribute('class'),250),label:label(e),selector:path(e),attrs,checked:e.matches('input[type="radio"],input[type="checkbox"]')?e.checked:undefined,disabled:!!e.disabled,rect:{x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)}};
        }
        function context(d){
          return {path:d.location.pathname,title:scrub(d.title,200),headings:Array.from(d.querySelectorAll('h1,h2,h3,[role="heading"]')).filter(shownControl).slice(0,12).map(e=>scrub(e.innerText,150))};
        }
        function snap(e){
          if(!eligible(e))return null;
          const ctrl=e.closest('button,a[href],input,select,[role="button"],[role="radio"],[role="checkbox"],[role="option"],.quiz-match__item-wrapper,.process-card');
          const parents=[];for(let n=e.parentElement;n&&parents.length<3;n=n.parentElement){if(!eligible(n))break;const p=describe(n);if(p){p.selector=undefined;p.label=p.label.slice(0,180);parents.push(p);}}
          const exercise=e.closest('.quiz-card__main,[aria-label^="Knowledge check"],.process-block-wrapper');
          return {element:describe(e),control:ctrl&&eligible(ctrl)?describe(ctrl):null,parents,exercise:exercise?{className:scrub(exercise.getAttribute('class'),150),text:scrub(exercise.innerText,6000)}:null};
        }
        function store(){
          count.textContent='Действий в общем журнале: '+Math.max(persistedCount,events.length)+(pendingWrites.size?' · запись…':'')+(writeError?' · ошибка записи: '+writeError:'');
        }
        function persistEvent(x){
          const task=putAction(x);pendingWrites.add(task);
          task.catch(e=>{writeError=scrub(e.message||e,100);}).finally(()=>{pendingWrites.delete(task);store();});
        }
        function log(kind,data={}){
          const x={eventId:crypto.randomUUID(),generation:actionGeneration(),windowId,player:{activity:player.searchParams.get('a'),scoid:player.searchParams.get('scoid')},at:iso(),kind,...data};
          events.push(x);persistedCount++;persistEvent(x);
          if(events.length>240)events.shift();store();return x;
        }
        async function download(){
          await Promise.allSettled([...pendingWrites]);
          try{
            const all=await readActions();
            const merged=new Map(all.map(x=>[x.eventId,x]));for(const x of events)if(x.generation===actionGeneration())merged.set(x.eventId,x);
            const out={schema:'rdc-english-actions-all-v1',version:'1.5.94',exportedAt:iso(),events:[...merged.values()].sort((a,b)=>a.at.localeCompare(b.at)),frames:docs().map(d=>({...context(d),exercises:exerciseInventory(d)})),writeError:writeError||null,limitations:['Только доступные учебные страницы; без введённого текста, паролей, cookies и параметров сессии.']};
            saveActionsFile(out);
          }catch(e){msg('Ошибка чтения общего журнала: '+scrub(e.message||e));saveActionsFile({schema:key,version:'1.5.94',events,partial:true});}
        }
        function button(t,fn){const b=document.createElement('button');b.type='button';b.textContent=t;b.onclick=fn;b.style.cssText='padding:7px 4px;cursor:pointer;border:0;border-radius:5px;font:600 12px Arial;white-space:normal;margin:0';return b;}
        const grid=document.createElement('div');grid.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;margin:6px 0';
        const navBtn=button('▶ Автопросмотр',()=>{if(nav){stopNav('Остановлено пользователем');return;}nav=true;navStart=Date.now();lastNav='';lastNavAt=0;cardWait=null;coverWait=null;introWait=null;navBtn.textContent='■ Стоп просмотра';log('navigation_start');navTimer=setInterval(tick,300);tick();});
        const recordBtn=button('● Запись действий',()=>{recording=!recording;localStorage.setItem(actionPref,recording?'on':'off');syncRecording();log(recording?'recording_started':'recording_stopped');msg(recording?'Запись включена во всех плеерах.':'Запись остановлена. Общий лог сохранён.');});
        function syncRecording(){recordBtn.textContent=recording?'■ Стоп записи':'● Запись действий';recordBtn.style.background=recording?'#ffb3b3':'';}
        syncRecording();
        window.addEventListener('storage',e=>{if(e.key===actionPref){recording=localStorage.getItem(actionPref)==='on';syncRecording();}if(e.key===actionEpoch){events=[];persistedCount=0;store();}});
        const downloadBtn=button('Скачать лог',download),materialBtn=p.querySelector('#rdc-export');
        materialBtn.textContent='Скачать материал';materialBtn.style.cssText=downloadBtn.style.cssText;
        const count=document.createElement('div');count.style.cssText='font-size:11px;color:#c3d2e0;margin:3px 0';
        grid.append(navBtn,recordBtn,downloadBtn,materialBtn);p.querySelector('#rdc-msg').after(grid,count);
        const extra=document.createElement('details'),sum=document.createElement('summary');sum.textContent='Дополнительно';extra.append(sum);
        for(const el of [p.querySelector('#rdc-add'),autoBtn,trainingBtn,p.querySelector('#rdc-clear')])if(el)extra.append(el);
        extra.append(button('Очистить общий журнал',async()=>{if(recording)return msg('Сначала останови запись.');if(confirm('Очистить общий журнал всех плееров?')){try{await Promise.allSettled([...pendingWrites]);await clearActions();events=[];persistedCount=0;store();}catch(e){msg('Ошибка очистки: '+scrub(e.message||e));}}}));
        p.append(extra);const note=p.querySelector('p:last-of-type');if(note&&note.id!=='rdc-msg'){note.textContent='Автопросмотр листает открытый материал и использует доступные кнопки навигации. Неизвестные упражнения выполняются вручную; запись поможет их разобрать.';extra.append(note);}
        const bound=new Map(),down=new WeakMap(),release=new WeakMap();
        function target(ev){const e=ev.composedPath?.().find(x=>x?.nodeType===1)||ev.target;return eligible(e)?e:null;}
        function point(ev){return {x:Math.round(ev.clientX),y:Math.round(ev.clientY)};}

        const reviewSeen=new WeakMap();
        function visibleReview(d){
          // Capture only publicly rendered feedback, never application state or raw scripts.
          const roots=Array.from(d.querySelectorAll('.quiz-card__main,[aria-label^="Knowledge check"]')).filter(shownControl);
          const unique=roots.filter(e=>!roots.some(x=>x!==e&&e.contains(x)&&x.matches('.quiz-card__main')));
          for(const e of unique.slice(-40)){
            const status=Array.from(e.querySelectorAll('button,[role="status"],[role="alert"],[class*="feedback"],[class*="result"]')).filter(shownControl);
            if(!status.some(n=>/^(take again|try again|correct|incorrect)\b/i.test(label(n))||/feedback|result/.test(n.getAttribute('class')||'')))continue;
            const text=scrub(e.innerText,16000);
            const nodes=Array.from(e.querySelectorAll('li,.quiz-match__item-wrapper,[class*="feedback"],[class*="result"],[class*="indicator"],[aria-label],svg')).filter(n=>shownControl(n)&&!n.closest('script,style,[contenteditable="true"]')).slice(0,200).map(n=>({
              tag:n.localName,className:scrub(n.getAttribute('class'),220),text:scrub(n.innerText||'',1500),ariaLabel:scrub(n.getAttribute('aria-label'),200),title:scrub(n.getAttribute('title'),200),rect:(()=>{const r=n.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)};})()
            }));
            const signature=JSON.stringify([text,nodes.map(n=>[n.className,n.text,n.ariaLabel,n.title])]);
            if(reviewSeen.get(e)===signature)continue;
            reviewSeen.set(e,signature);
            log('visible_exercise_review',{frame:context(d),exercise:{text,selector:path(e),nodes,matching:RDCMatchReview.read(e)}});
          }
        }

        function after(event,d,e){
          const selector=path(e);
          for(const ms of [200,900])setTimeout(()=>{if(!events.includes(event))return;try{const n=e.isConnected?e:d.querySelector(selector);event['after'+ms]=n&&eligible(n)?snap(n):null;event['frameAfter'+ms]=context(d);persistEvent(event);visibleReview(d);store();}catch{}},ms);
        }
        function bind(d){
          if(bound.has(d))return;
          const handlers={
            pointerdown(ev){if(!recording||!ev.isTrusted||ev.button!==0)return;const e=target(ev);if(e)down.set(d,{e,point:point(ev),snapshot:snap(e),at:Date.now()});},
            pointerup(ev){if(!recording||!ev.isTrusted||ev.button!==0)return;const start=down.get(d);down.delete(d);if(!start)return;const hit=d.elementFromPoint(ev.clientX,ev.clientY),e=eligible(hit)?hit:target(ev);const end=point(ev);const drag=Math.hypot(end.x-start.point.x,end.y-start.point.y)>9;if(drag){const x=log('drag',{frame:context(d),from:{point:start.point,...start.snapshot},to:{point:end,...snap(e)}});release.set(d,{at:Date.now(),drag:true});if(e)after(x,d,e);}else release.set(d,{at:Date.now(),drag:false,start});},
            click(ev){if(!recording||!ev.isTrusted||ev.button!==0)return;const e=target(ev);if(!e)return;const last=release.get(d);release.delete(d);if(last?.drag&&Date.now()-last.at<600)return;const x=log('click',{frame:context(d),point:point(ev),before:last?.start&&Date.now()-last.at<900?last.start.snapshot:null,target:snap(e)});after(x,d,e);},
            dragstart(ev){if(!recording||!ev.isTrusted)return;const e=target(ev);if(e)log('native_drag_start',{frame:context(d),point:point(ev),target:snap(e)});},
            drop(ev){if(!recording||!ev.isTrusted)return;const e=target(ev);if(e){const x=log('native_drop',{frame:context(d),point:point(ev),target:snap(e)});after(x,d,e);}},
            change(ev){if(!recording||!ev.isTrusted)return;const e=target(ev);if(e?.matches('input[type="checkbox"],input[type="radio"],select')){const x=log('change',{frame:context(d),target:snap(e),selectedIndex:e.localName==='select'?e.selectedIndex:undefined});after(x,d,e);}}
          };
          for(const [k,v] of Object.entries(handlers))d.addEventListener(k,v,{capture:true,passive:true});bound.set(d,handlers);
        }
        function refresh(){const current=docs();for(const [d,handlers] of bound)if(!current.includes(d)){for(const [k,v] of Object.entries(handlers))d.removeEventListener(k,v,true);bound.delete(d);}for(const d of current){bind(d);try{visibleReview(d);}catch{}}}
        refresh();setInterval(refresh,500);
        function stopNav(reason){nav=false;clearInterval(navTimer);navTimer=null;navBtn.textContent='▶ Автопросмотр';if(ownAuto){stopAuto();ownAuto=false;}log('navigation_stop',{reason});msg(reason);}
        function scrollRoot(d){
          const main=d.querySelector('main.lesson-main,main,[role="main"]'),ancestors=[];
          for(let n=main;n;n=n.parentElement)ancestors.push(n);
          const roots=[d.scrollingElement,...ancestors,...d.querySelectorAll('main,[role="main"],.lesson,.lesson__content,.content__main,.scroll-container')].filter(e=>e&&e.clientHeight>100&&e.scrollHeight>e.clientHeight+10);
          return roots.filter(e=>e===d.scrollingElement||/auto|scroll/.test(d.defaultView.getComputedStyle(e).overflowY)).sort((a,b)=>(b.scrollHeight-b.clientHeight)-(a.scrollHeight-a.clientHeight))[0]||d.scrollingElement;
        }
        const intersects=e=>{
          if(!shownControl(e))return false;
          const b=e.getBoundingClientRect(),w=e.ownerDocument.defaultView;
          return b.bottom>20&&b.top<w.innerHeight-20&&b.right>0&&b.left<w.innerWidth;
        };
        const enabled=e=>shownControl(e)&&!disabledControl(e)&&!e.classList.contains('process-arrow--disabled')&&!e.classList.contains('is-disabled');
        function exerciseInventory(d){
          return Array.from(d.querySelectorAll('.quiz-card__main')).filter(shownControl).slice(0,80).map(e=>({text:scrub(e.innerText,6500),selector:path(e),controls:Array.from(e.querySelectorAll('button,[role="radio"],[role="checkbox"],.quiz-match__item-wrapper')).filter(shownControl).slice(0,80).map(n=>({label:label(n.closest('.quiz-multiple-choice-option-wrap')||n),className:scrub(n.getAttribute('class'),150),checked:n.getAttribute('aria-checked'),disabled:disabledControl(n)}))}));
        }
        function cardNav(d){
          // Only the actual Rise vocabulary navigation observed in the supplied log.
          // Give each card time to be read; never claim it was learned or set completion.
          const wrappers=Array.from(d.querySelectorAll('.process-block-wrapper[aria-label="Step process interaction"]')).filter(intersects);
          const candidates=wrappers.map(w=>({w,active:Array.from(w.querySelectorAll('.process-card--active')).filter(intersects)})).filter(x=>x.active.length===1);
          if(candidates.length!==1)return false;
          const {w,active}=candidates[0],card=active[0];
          const text=scrub(card.innerText,1000),intro=card.classList.contains('process-card--intro');
          const start=Array.from(card.querySelectorAll('button.process-card__start')).filter(e=>enabled(e)&&label(e).toLowerCase()==='start');
          const next=Array.from(w.querySelectorAll('button.process-arrow--right[aria-label="Next"]')).filter(e=>enabled(e)&&intersects(e));
          const activeStep=card.querySelector('.process-counter__item--active .process-counter__btn');
          const step=Number(label(activeStep).match(/^Step (\d+)$/i)?.[1]||0);
          const steps=Array.from(card.querySelectorAll('.process-counter__btn')).map(e=>Number(label(e).match(/^Step (\d+)$/i)?.[1]||0)).filter(Boolean);
          const total=steps.length?Math.max(...steps):0;
          const key=path(w)+'|'+(intro?'intro':step||text.slice(0,100));
          if(!intro&&step&&total&&step===total){
            if(cardWait?.key!==key){cardWait={key,at:Date.now(),clicked:false};return true;}
            if(Date.now()-cardWait.at<1100||Array.from(card.querySelectorAll('audio,video')).some(m=>!m.paused&&!m.ended)){msg('Последняя карточка '+step+'/'+total+' — чтение / аудио');return true;}
            if(completedCards.get(w)!==key){completedCards.set(w,key);log('vocabulary_last_card',{frame:context(d),step,total,text});}
            return false;
          }
          if(!intro&&(!step||!total))return false;
          if(cardWait?.key!==key){cardWait={key,at:Date.now(),clicked:false};}
          if(cardWait.clicked){
            if(Date.now()-cardWait.at<6000){msg('Ожидаю смену карточки…');return true;}
            stopNav('Карточка не сменилась. Проверь стрелку вручную.');return true;
          }
          if(!intro&&(Date.now()-cardWait.at<1100||Array.from(card.querySelectorAll('audio,video')).some(m=>!m.paused&&!m.ended))){msg('Карточка '+step+'/'+total+' — чтение / аудио');return true;}
          const buttons=intro?start:next;
          if(buttons.length!==1){
            if(Date.now()-cardWait.at<12000){msg('Ожидаю доступную стрелку карточек');return true;}
            stopNav('Не найдена единственная доступная кнопка карточки.');return true;
          }
          const e=buttons[0];e.scrollIntoView({block:'nearest',behavior:'instant'});
          const b=e.getBoundingClientRect(),hit=d.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
          if(!hit||(hit!==e&&!e.contains(hit))){if(Date.now()-cardWait.at<6500)return true;stopNav('Кнопка карточки перекрыта.');return true;}
          cardWait={key,at:Date.now(),clicked:true};log('vocabulary_navigation',{frame:context(d),step,total,target:describe(e),text});e.click();return true;
        }
        function flipStudyCards(d){
          if(flashWait){
            if(flashWait.card.classList.contains('flashcard--flipped')){flashSeen.add(flashWait.card);log('flashcard_revealed',{frame:context(d),text:scrub(flashWait.card.innerText,1500)});flashWait=null;return true;}
            if(Date.now()-flashWait.at<3500)return true;
            stopNav('Переворот карточки не подтверждён.');flashWait=null;return true;
          }
          const cards=Array.from(d.querySelectorAll('.block-flashcards__wrapper .flashcard[role="listitem"]')).filter(shownControl);
          const card=cards.find(e=>!flashSeen.has(e)&&!e.classList.contains('flashcard--flipped')&&intersects(e));
          if(!card)return false;
          const face=card.querySelector('.flashcard-side__content--front');
          if(!face||!shownControl(face))return false;
          face.scrollIntoView({block:'nearest',behavior:'instant'});const b=face.getBoundingClientRect(),hit=d.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
          if(!hit||!face.contains(hit))return false;
          flashWait={card,at:Date.now()};face.click();return true;
        }

    // Exact, previously collected New Word Bank training exercises only.
    function makeKnownPractice(show,enable,notify){
      const norm=v=>String(v||'').replace(/\u00a0/g,' ').replace(/…/g,'...').replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g,' ').replace(/\s*([.,])\s*/g,'$1').replace(/\s*-\s*/g,'-').trim().toLowerCase();
      const specs=[
        {pkg:'692795',title:'New Word Bank - Part 1. Research Your Future Employer',prompt:'To design and/or create something that has never been made before - ... .',options:['to promote','to invent','to maintain','to arrange','to deal with'],answer:'to invent'},
        {pkg:'692796',title:'New Word Bank - Part 2. Resume',prompt:'To have control or responsibility for someone or something - ... .',options:['to take on','to begin to have','to be in charge of','to be required to','to deal with','to handle'],answer:'to be in charge of'},
        {pkg:'692800',title:'New Word Bank - Part 1. Preparing for an Interview',prompt:'Match the words and their meanings.',pairs:[
          ['experienced','having skill and knowledge because you have done something many times'],
          ['know-how','practical skill and knowledge'],
          ['reliable','able to be trusted or believed'],
          ['saving','an amount of something that you do not use or spend (e.g. time, money, etc.)'],
          ['flexible','able to change or be changed easily according to the situation'],
          ['available','not busy and therefore able to do something'],
          ['trial','testing something in a formal way to discover how effective or suitable it is']
        ]}
,
        {"pkg":"692795","title":"New Word Bank - Part 1. Research Your Future Employer","prompt":"A person or organization that employs people - ... .","options":["an employee","an employer","a customer","a maintain","training"],"answer":"an employer"},
        {"pkg":"692795","title":"New Word Bank - Part 1. Research Your Future Employer","prompt":"The process of discussing something with someone in order to reach an agreement with them - ... .","options":["a flagship","a manufacturing","assembly lines","negotiations","cost"],"answer":"negotiations"},
        {"pkg":"692795","prompt":"Match the departments with their responsibilities.","pairs":[["Design","arranges artwork"],["Marketing","promotes products or services"],["IT","maintains the company's computer systems"],["Production","makes products"],["Finance","deals with the company's accounts"],["Buying","buys products or services for the company"],["Sales","sells to customers"],["Human Resources (HR)","hires new employees and organizes training"],["Research and Development (R&D)","invents and develops new products"],["Chief Executive Officer (CEO)","executive / general director"]]},
        {"pkg":"692795","prompt":"Department which hires new employees and organizes training - ... .","options":["Marketing","Production","Research and Development (R&D)","Human Resources (HR)"],"answer":"Human Resources (HR)"},
        {"pkg":"692795","prompt":"Match between a sentence and a missing word or expression.","pairs":[["Human Resource Department","... hires new employees and organizes training."],["degree","\"What ... did you do at York?\" - \"Geography.\""],["His mother language","... is English, and he is an Englishman."]]},
        {"pkg":"692795","prompt":"Match between a sentence and a missing word or expression.","pairs":[["the customer","The company's simple strategy is to focus on ... ."],["employer","I'm very lucky - I love my job and my chief is the ideal ... ."],["employee","If any ... needs to take time off, he should contact the Human Resource Department."]]}
,
        {"pkg":"692801","title":"New Word Bank - Part 2. Mock Interview","prompt":"Match the words and expressions with their meanings.","pairs":[["to participate","to work jointly on an activity or project"],["to acquire","to acquire new information or skill"],["career","line of business"],["opportunity","a chance or possibility for progress or profit"],["to set somebody apart from somebody","to distinguish someone or something from the rest, typically with an identifying feature"],["to major","to study or train in a specific field"]]},
        {"pkg":"692801","title":"New Word Bank - Part 2. Mock Interview","prompt":"Match the words and expressions with their meanings.","pairs":[["a fresher","someone who is new to a task or activity, or has only recently started"],["transferable","capable of being transmitted from one place or person to another one"],["to pride oneself on","to proudly have or show off something"],["to hone","to develop or perform work on something to improve it"],["responsible","having an obligation as part of one's role"]]},
        {"pkg":"692801","title":"New Word Bank - Part 2. Mock Interview","prompt":"Match the words and expressions with their meanings.","pairs":[["to oversee","to look after and make decisions about, especially in a position of leadership"],["implementation","the process of moving an idea from concept to reality"],["full-time","working permanently in or committed to a particular profession"],["for the position of","for a role performed as part of one's job"]]},
        {"pkg":"692801","title":"New Word Bank - Part 2. Mock Interview","prompt":"Match the words and expressions with their meanings.","pairs":[["to resolve","to find a solution to an issue or problem through reasoning"],["last job","previous job"],["product turn out","product manufacture"],["part-time worker","the opposite of full-time worker"]]},
        {"pkg":"692801","title":"New Word Bank - Part 2. Mock Interview","prompt":"Match the word/expression and its meaning.","pairs":[["execution","the process or activity of running a business, organization, etc."],["to inspire people","to motivate or animate, especially towards the accomplishment of a goal"],["schedule","one's day-to-day plans or timetable"],["impressive","producing strong feelings and emotions"]]},
        {"pkg":"692801","title":"New Word Bank - Part 2. Mock Interview","prompt":"Match the words and expressions with their meanings.","pairs":[["to contribute","to add a certain quality or feature to something"],["to initiate project","to start, activate or put into action"],["motivated","having or showing ambition and a willingness to work hard towards achieving one's goals"],["to identify a problem","to recognise problem"]]}
,
        {"pkg":"692801","prompt":"Four years ago, Caroline worked ... .","options":["for a small HR services provider","in a marketing company","in both B2B and B2C sectors"],"answer":"in a marketing company"},
        {"pkg":"692801","prompt":"Caroline has been at EDTech ... .","options":["for four years","for three years","for ten years"],"answer":"for ten years"},
        {"pkg":"692801","prompt":"Caroline is a specialist in ... .","options":["capital management","the technology sector","conference diplomacy"],"answer":"the technology sector"},
        {"pkg":"692801","prompt":"Caroline majored in ... .","options":["literature","history","graphic design"],"answer":"graphic design"}
      ];
      const states=new Map(),txt=e=>norm(e?.innerText),setEq=(a,b)=>a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));
      let active=null;
      function frontier(d){
        return Array.from(d.querySelectorAll('.quiz-card__main')).filter(show).at(-1)||null;
      }
      const specKey=p=>p.pkg+':'+norm(p.prompt)+':'+(p.options?p.options.map(norm).sort().join('|'):p.pairs.map(x=>norm(x[0])).sort().join('|'));
      const usable=e=>!!e&&enable(e)&&!e.classList.contains('quiz-card__button--disabled')&&!e.classList.contains('draggable--disabled');
      function click(e,d){
        e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect(),hit=d.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        if(!hit||!e.contains(hit))return false;const last=frontier(d),own=e.closest('.quiz-card__main');if(!last||own!==last&&!(last.parentElement?.contains(e)))return false;
        if(e.matches('.quiz-multiple-choice-option-wrap,.quiz-multiple-choice-option'))hit.click();else e.click();return true;
      }
      function feedback(block){
        const nodes=Array.from(block.querySelectorAll('.quiz-card__feedback,.quiz-feedback,[role="status"],[role="alert"],.quiz-card__feedback-title,.quiz-card__feedback-heading')).filter(show);
        const t=nodes.map(n=>txt(n)).join(' ');
        if(/\bincorrect\b/.test(t))return 'incorrect';
        if(/\bcorrect\b/.test(t))return 'correct';
        // Some Rise builds render feedback in a sibling within the same knowledge check.
        const root=block.closest('[aria-label^="Knowledge check"]')||block.parentElement;
        const retake=Array.from(root.querySelectorAll('button')).filter(show).find(n=>txt(n)==='take again');
        if(retake){const v=txt(root);if(/incorrect\s*(please|sorry)/.test(v))return 'incorrect';if(/correct\s*(excellent|good job)/.test(v))return 'correct';}
        return null;
      }
      function matchView(block,spec,hint=null){
        const v=RDCMatchReview.lists(block);if(!v)return null;
        const {left,right}=v,words=spec.pairs.map(p=>norm(p[0])),defs=spec.pairs.map(p=>norm(p[1]));
        if(!setEq(left.map(txt),words))return null;
        const order=hint?.desired?.map(norm);
        if(order&&setEq(order,words)){
          const useRight=right.length===words.length;
          return {left,right:useRight?right:left,desired:order,orderOnly:!useRight};
        }
        if(!setEq(right.map(txt),defs))return null;
        return {left,right,desired:right.map(e=>words[defs.indexOf(txt(e))]),orderOnly:false};
      }
      function drag(d,from,to){
        const v=d.defaultView;
        from.scrollIntoView({block:'center',behavior:'instant'});
        const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
        const x=a.x+a.width/2,y=a.y+a.height/2,X=b.x+b.width/2,Y=b.y+b.height/2;
        if([x,y,X,Y].some(n=>!Number.isFinite(n))||x<0||X<0||y<0||Y<0||x>=v.innerWidth||X>=v.innerWidth||y>=v.innerHeight||Y>=v.innerHeight)return false;
        const hit=d.elementFromPoint(x,y);if(!hit||!from.contains(hit))return false;
        const fire=(target,type,cx,cy,buttons)=>target.dispatchEvent(new v.MouseEvent(type,{bubbles:true,cancelable:true,view:v,clientX:cx,clientY:cy,button:0,buttons}));
        fire(hit,'mousedown',x,y,1);
        for(let i=1;i<=12;i++){const cx=x+(X-x)*i/12,cy=y+(Y-y)*i/12;fire(d.elementFromPoint(cx,cy)||d,'mousemove',cx,cy,1);}
        fire(d.elementFromPoint(X,Y)||d,'mouseup',X,Y,0);
        return true;
      }
      return function runKnown(d,atBottom=false){
        const block=frontier(d);
        if(!block)return 'none';
        const continuing=active?.doc===d&&active.block===block&&['choosing','selected','dragging','submitted','retaking'].includes(states.get(active.key)?.stage);
        if(!atBottom&&!continuing)return 'none';
        const prompt=txt(block.querySelector('.quiz-card__title'));
        const candidates=specs.filter(p=>(!p.title||d.title===p.title)&&d.location.pathname.startsWith('/pluginfile.php/'+p.pkg+'/mod_scorm/content/')&&d.location.pathname.includes('/scormcontent/')&&prompt===norm(p.prompt));
        if(!candidates.length)return 'none';
        const radios=Array.from(block.querySelectorAll('[role="radio"]')).filter(show);
        const names=radios.map(e=>txt(e.closest('.quiz-multiple-choice-option-wrap')||e));
        const hint=RDCMatchReview.read(block);
        const exact=candidates.filter(p=>p.options?setEq(names,p.options.map(norm)):!!matchView(block,p,hint||states.get(specKey(p))?.hint));
        const resultBefore=feedback(block);
        let spec=exact.length===1?exact[0]:null;
        if(!spec&&resultBefore&&continuing)spec=candidates.find(p=>specKey(p)===active.key)||null;
        if(!spec&&resultBefore&&candidates.length===1)spec=candidates[0];
        if(!spec&&continuing)spec=candidates.find(p=>specKey(p)===active.key)||null;
        if(!spec||exact.length>1)return 'none';
        const key=specKey(spec);
        active={doc:d,block,key};
        let st=states.get(key);
        if(!st){st={stage:'initial',at:Date.now(),tried:new Set(),failed:false};states.set(key,st);}
        const result=feedback(block);
        if(result==='correct'){if(st.stage!=='done'){st.stage='done';notify('known_practice_correct',{question:spec.prompt});}return 'done';}
        if(st.failed)return 'blocked';
        if(hint&&spec.pairs&&setEq(hint.words.map(norm),spec.pairs.map(p=>norm(p[0])))&&JSON.stringify(st.hint)!==JSON.stringify(hint)){
          st.hint=hint;notify('matching_feedback_positions',{question:spec.prompt,matching:hint});
        }
        const fail=reason=>{st.failed=true;notify('known_practice_blocked',{question:spec.prompt,reason,pairs:spec.pairs});return 'blocked';};
        if(st.stage==='submitted'){
          if(result==='incorrect'){
            if(!hint||!st.hint||st.retries>=1)return fail('Неверный результат; повторно не отправляю без проверенной подсказки');
            st.retries=(st.retries||0)+1;st.stage='initial';st.tried.clear();
          }else{
            if(Date.now()-st.at<6000)return 'working';
            return fail('Сайт не подтвердил результат');
          }
        }
        if(result==='incorrect'){
          if(st.stage==='retaking'&&Date.now()-st.at<3500)return 'working';
          if(st.stage==='retaking')return fail('Не подтверждён TAKE AGAIN');
          const root=block.closest('[aria-label^="Knowledge check"]')||block.parentElement;
          const retakes=Array.from(root.querySelectorAll('button')).filter(usable).filter(e=>txt(e)==='take again');
          if(retakes.length!==1||!click(retakes[0],d))return fail('Нет однозначной кнопки TAKE AGAIN');
          st.stage='retaking';st.at=Date.now();return 'working';
        }
        const submits=Array.from(block.querySelectorAll('button.quiz-card__button')).filter(show).filter(e=>txt(e)==='submit');
        if(submits.length!==1)return 'none';
        const submit=submits[0];
        if(spec.options){
          const radios=Array.from(block.querySelectorAll('[role="radio"]')).filter(show);
          const names=radios.map(e=>txt(e.closest('.quiz-multiple-choice-option-wrap')||e));
          if(!setEq(names,spec.options.map(norm)))return fail('Варианты отличаются от сохранённого задания');
          const choice=radios[names.indexOf(norm(spec.answer))];
          if(choice.getAttribute('aria-checked')==='true'&&radios.filter(e=>e.getAttribute('aria-checked')==='true').length===1&&usable(submit)){
            if(!click(submit,d))return fail('SUBMIT перекрыта');
            st.stage='submitted';st.at=Date.now();notify('known_practice_submit',{question:spec.prompt,answer:spec.answer});return 'working';
          }
          if(st.stage==='selected'){if(Date.now()-st.at<2500)return 'working';return fail('Выбор не подтверждён');}
          const wrapper=choice?.closest('.quiz-multiple-choice-option-wrap')||choice?.closest('.quiz-multiple-choice-option')||choice;
          if(choice?.getAttribute('aria-disabled')==='true'||!usable(wrapper)||!click(wrapper,d)){
            st.stage='choosing';st.choiceWait=st.choiceWait||Date.now();if(Date.now()-st.choiceWait<6500)return 'working';
            return fail('Вариант недоступен: видимая строка перекрыта или отключена');
          }
          st.choiceWait=0;
          st.stage='selected';st.at=Date.now();return 'working';
        }
        const mv=matchView(block,spec,st.hint);
        if(!mv)return fail('Не подтверждены все '+spec.pairs.length+' видимых слов и определений; требуется ручное сопоставление');
        if(st.stage==='dragging'&&Date.now()-st.at<700)return 'working';
        if(st.stage==='dragging'){
          const i=mv.desired.indexOf(st.lastWord),node=mv.left.find(e=>txt(e)===st.lastWord);
          const aa=node?.getBoundingClientRect(),bb=mv.right[i]?.getBoundingClientRect();
          if(mv.orderOnly?txt(mv.left[i])!==st.lastWord:(!aa||!bb||Math.abs((aa.y+aa.height/2)-(bb.y+bb.height/2))>Math.max(12,bb.height*.25)))return fail('Перетаскивание не подтверждено; отправка запрещена');
          st.tried.add(st.lastWord);st.stage='initial';
        }
        const aligned=mv.left.every((e,i)=>txt(e)===mv.desired[i]&&e.classList.contains('quiz-match__item--matched')&&(mv.orderOnly?true:Math.abs((e.getBoundingClientRect().y+e.getBoundingClientRect().height/2)-(mv.right[i].getBoundingClientRect().y+mv.right[i].getBoundingClientRect().height/2))<=Math.max(12,mv.right[i].getBoundingClientRect().height*.25)));
        if(aligned&&usable(submit)){
          if(!click(submit,d))return fail('SUBMIT перекрыта');
          st.stage='submitted';st.at=Date.now();notify('known_practice_submit',{question:spec.prompt,pairs:spec.pairs});return 'working';
        }
        const i=mv.desired.findIndex((w,j)=>txt(mv.left[j])!==w||!mv.left[j].classList.contains('quiz-match__item--matched'));
        if(i<0)return fail('Все перемещения выполнены, но SUBMIT не активна');
        const word=mv.desired[i],src=mv.left.find(e=>txt(e)===word)?.querySelector('.quiz-match__item-wrapper'),dst=mv.right[i];
        if(frontier(d)!==block||!src||!usable(src)||!drag(d,src,dst))return fail('Перетаскивание недоступно; требуется ручное действие');
        st.stage='dragging';st.at=Date.now();st.lastWord=word;notify('known_practice_drag',{word,definition:dst.innerText});return 'working';
      };
    }

        const runKnownPractice=makeKnownPractice(shownControl,enabled,(kind,data)=>log(kind,data));
        function pendingExercise(d){
          // A rendered submit, check-answer, or unfinished drag/drop is a manual checkpoint.
          return Array.from(d.querySelectorAll('button,[role="button"],input[type="submit"]')).filter(shownControl).filter(e=>/^(submit|check answer|check answers|ответить|проверить|отправить)$/i.test(label(e)||scrub(e.value))).filter(e=>{const box=e.closest('.quiz-card__main');return !box||!Array.from(box.querySelectorAll('button')).some(b=>shownControl(b)&&intersects(b)&&/^take again$/i.test(label(b)));});
        }
        function tick(){
          if(!nav||busy)return;
          if(Date.now()-navStart>20*60*1000){stopNav('Лимит автопросмотра. Продолжи при необходимости.');return;}
          if(document.hidden)return;
          busy=true;
          try{
            const candidates=docs().filter(d=>d.querySelector('main,[role="main"],.lesson,.content__main,[aria-label^="Knowledge check"]')||d.body.innerText.trim().length>80);
            if(candidates.length!==1){msg('Ожидаю единственный открытый учебный фрейм: '+candidates.length);return;}
            const d=candidates[0];
            const cover=Array.from(d.querySelectorAll('a.cover__header-content-action-link.overview__button-enrolled')).filter(enabled).filter(e=>/^(start|resume|continue)$/i.test(label(e)));
            if(coverWait){
              if(!coverWait.el.isConnected||!shownControl(coverWait.el)){coverWait=null;log('overview_opened',{frame:context(d)});return;}
              else if(Date.now()-coverWait.at>6000){stopNav('START не открыл урок. Проверь вручную.');return;}
              else{msg('Ожидаю открытие урока после START…');return;}
            }
            if(cover.length>1){stopNav('Несколько кнопок START. Выбери нужную.');return;}
            if(cover.length===1){
              const e=cover[0];e.scrollIntoView({block:'center',behavior:'instant'});const b=e.getBoundingClientRect(),hit=d.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
              if(!hit||(hit!==e&&!e.contains(hit))){stopNav('Кнопка START перекрыта.');return;}
              coverWait={el:e,title:d.title,at:Date.now()};log('overview_start',{frame:context(d),target:describe(e)});e.click();return;
            }
            const root=scrollRoot(d);if(!root)return;
            if(introWait){
              if(!introWait.el.isConnected||!shownControl(introWait.el)||d.title!==introWait.title||d.body.innerText.trim().slice(0,50000)!==introWait.text){introWait=null;return;}
              if(Date.now()-introWait.at>6000){stopNav('LET’S START не изменил материал.');return;}return;
            }
            const atBottom=root.scrollTop>=Math.max(0,root.scrollHeight-root.clientHeight)-8;const knownResult=runKnownPractice(d,atBottom);if(knownResult==='working'){msg('Известное тренировочное упражнение: проверка результата…');return;}if(knownResult==='blocked'){stopNav('Известное упражнение не удалось подтвердить. Проверь вручную; журнал сохранён.');return;}
            const latestBlock=Array.from(d.querySelectorAll('.quiz-card__main')).filter(shownControl).at(-1);const pending=pendingExercise(d).filter(e=>e.closest('.quiz-card__main')===latestBlock||(!latestBlock&&!e.closest('.quiz-card__main')));
            const first=atBottom?pending.at(-1):null;
            if(first){log('exercise_checkpoint',{frame:context(d),control:describe(first),count:pending.length,exercises:exerciseInventory(d).filter(x=>x.selector===path(first.closest('.quiz-card__main')||first))});stopNav('Открыто упражнение. Выполни его; запись действий можно оставить включённой.');return;}
            if(cardNav(d)||flipStudyCards(d))return;
            const max=Math.max(0,root.scrollHeight-root.clientHeight),top=root.scrollTop;
            if(top<max-3){
              root.scrollTo({top:Math.min(max,top+Math.max(100,root.clientHeight*.9)),behavior:'instant'});
              msg('Просмотр: '+Math.round(100*top/Math.max(1,max))+'% · '+scrub(d.title,100));return;
            }
            if(pending.length){log('exercise_checkpoint',{frame:context(d),count:pending.length});stopNav('Есть упражнение с кнопкой отправки. Проверь его вручную.');return;}
            // Restrict navigation to unmistakable native lesson controls, not answer submission.
            const next=Array.from(d.querySelectorAll('button,a[href],[role="button"]')).filter(e=>enabled(e)&&/^(let['’]s start|continue|check yourself if you remember all|next group of words|continue to next lesson|next lesson|next section|далее|продолжить|следующий раздел)$/i.test(label(e))&&!e.closest('.quiz-card__main,[aria-label^="Knowledge check"],.process-block-wrapper'));
            if(next.length!==1){stopNav(next.length?'Несколько кнопок продолжения. Выбери нужную вручную.':'Конец открытого материала. Проверь следующий раздел.');return;}
            const e=next[0],sig=d.location.pathname+'|'+d.title+'|'+path(e)+'|'+label(e);
            if(sig===lastNav&&Date.now()-lastNavAt<12000){msg('Ожидаю переход…');return;}
            if(sig===lastNav){stopNav('Кнопка продолжения не изменила страницу.');return;}
            e.scrollIntoView({block:'center',behavior:'instant'});const b=e.getBoundingClientRect(),hit=d.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
            if(!hit||(hit!==e&&!e.contains(hit))){stopNav('Кнопка перехода перекрыта.');return;}
            lastNav=sig;lastNavAt=Date.now();if(/^(let['’]s start|continue|check yourself if you remember all|next group of words)$/i.test(label(e)))introWait={el:e,title:d.title,text:d.body.innerText.trim().slice(0,50000),at:Date.now()};log('navigation_click',{frame:context(d),target:describe(e)});e.click();
          }catch(e){stopNav('Ошибка автопросмотра: '+scrub(e.message||e));}finally{busy=false;}
        }
        window.addEventListener('pagehide',()=>{if(nav){nav=false;clearInterval(navTimer);}if(recording)log('page_left');});
        store();readActions().then(all=>{persistedCount=Math.max(persistedCount,all.length);store();}).catch(e=>{writeError=scrub(e.message||e,100);store();});
        function batchActive(){try{const g=JSON.parse(localStorage.getItem('rdc-english-batch-gate-v1')||'null');return g?.until>Date.now()&&(RDCMatchReview.popupMatches(g)||window.name===g.workerName||window.opener?.name===g.workerName);}catch{return false;}}
        const autoPref='rdc-english-autoview-v1';
        const autoCheck=document.createElement('input');autoCheck.type='checkbox';autoCheck.checked=localStorage.getItem(autoPref)!=='off';
        const autoLabel=document.createElement('label');autoLabel.append(autoCheck,document.createTextNode(' Автопросмотр при открытии'));extra.append(autoLabel);
        autoCheck.onchange=()=>localStorage.setItem(autoPref,autoCheck.checked?'on':'off');
        if(autoCheck.checked&&!batchActive()){msg('Автопросмотр запущен.');navBtn.click();}
        else msg(batchActive()?'Работает пакетный сбор.':'Готово. Автопросмотр отключён.');
      }
    }
    show();
    compactEnglish();
  }
  const panel=document.createElement('div'); panel.id='rdc-panel';
  panel.style.cssText='position:fixed;right:16px;bottom:16px;z-index:2147483647;width:310px;max-width:90vw;background:#142236;color:#fff;border:1px solid #53677e;border-radius:12px;padding:14px;box-shadow:0 6px 24px #0005;font:14px/1.45 Arial,sans-serif;';
  panel.innerHTML='<div style="font-weight:700;font-size:16px;margin-bottom:8px">Росдистант — выгрузка v1.5.31</div><div id="rdc-status" style="white-space:pre-wrap;margin:8px 0">Готово к сбору данных</div><label style="display:block;margin-bottom:10px;color:#dce7f3"><input type="checkbox" id="rdc-deep" checked> Читать условия заданий и оценки</label><label style="display:block;margin-bottom:10px;color:#dce7f3"><input type="checkbox" id="rdc-files" checked> Скачать документы в ZIP</label><label style="display:block;margin-bottom:10px;color:#dce7f3"><input type="checkbox" id="rdc-extended" checked> Учебники, объявления, SCORM и словари</label><label style="display:block;color:#dce7f3"><input type="checkbox" id="rdc-delta"> Только новые документы (по report.json)</label><input id="rdc-prior" type="file" accept=".json,application/json" style="width:100%;margin:4px 0 8px;color:#dce7f3"><div id="rdc-prior-msg" style="font-size:11px;color:#c3d2e0">Для выборочного сбора выбери report.json из прошлого ZIP.</div><label style="display:block;margin:6px 0 10px;color:#dce7f3"><input type="checkbox" id="rdc-video"> Видео в отдельный ZIP (необязательно)</label><div style="display:flex;gap:6px;flex-wrap:wrap"><button id="rdc-start">Собрать</button><button id="rdc-stop" disabled>Стоп</button><button id="rdc-save" disabled>Скачать отчёт</button><button id="rdc-media" disabled>Скачать видео ZIP</button></div><div style="font-size:11px;color:#c3d2e0;margin-top:8px">Без отправки работ и запуска тестов. Сайт может учитывать просмотры. Данные остаются у тебя.</div>';
  // Panel is attached only in the main collector mode.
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
  const FILE_LIMIT=100*1024*1024, TOTAL_LIMIT=500*1024*1024, MAX_FILES=1100, VIDEO_LIMIT=200*1024*1024, VIDEO_TOTAL=400*1024*1024;
  function packageRoot(u){
    if(!u||u.origin!==ORIGIN)return null;
    return u.pathname.match(/^\/pluginfile\.php\/\d+\/(?:mod_resource|mod_scorm|mod_imscp)\/content\/\d+\//i)?.[0]||null;
  }
  function fileRoute(u){
    if(!u||u.origin!==ORIGIN)return false;
    const validPath=/^\/manual_files\/[^/]+$/i.test(u.pathname)||/^\/pluginfile\.php\/\d+\/(?:mod_assign\/intro|mod_folder\/content|mod_resource\/content|mod_page\/intro|mod_page\/content|course\/section|mod_book\/chapter|mod_glossary\/(?:attachment|entry)|mod_forum\/(?:attachment|post)|mod_scorm\/(?:intro|content)|mod_imscp\/content|mod_url\/intro)\//i.test(u.pathname);
    if(!validPath)return false;
    if(VIDEO_EXT.test(u.pathname))return videoMode;
    return FILE_EXT.test(u.pathname)||!!(packageRoot(u)&&ASSET_EXT.test(u.pathname));
  }
  function literalRefs(text){
    const t=String(text||'').replace(/\\\//g,'/').replace(/&amp;/g,'&');
    const out=new Set();
    function add(v){
      v=String(v||'').trim();
      if(v.length>500||!v||/^(?:data:|blob:|javascript:|#|https?:|\/\/)/i.test(v))return;
      if(/[\r\n<>{}*\\]/.test(v))return;
      if(/\.(?:pdf|js|mjs|css|xml|json|html?|svg|ico|woff2?|ttf|otf|eot|wasm|bin|dat|png|jpe?g|gif|webp|bmp|mp3|wav|ogg|m4a|aac|opus|vtt|srt|mp4|webm|m4v)(?:[?#][^"' ]*)?$/i.test(v))out.add(v);
    }
    for(const m of t.matchAll(/(?:src|href|poster|data)\s*=\s*["']([^"']{1,500})["']/gi))add(m[1]);
    for(const m of t.matchAll(/url\(\s*["']?([^)"'\s]{1,500})["']?\s*\)/gi))add(m[1]);
    for(const m of t.matchAll(/["']((?:(?:\.\.?\/|data\/|content\/|assets\/|media\/|images\/|fonts\/|slides\/)[^"'\\\r\n]{1,400}|[A-Za-z0-9_-][A-Za-z0-9_.-]{0,100}\.[A-Za-z0-9]{2,6}))["']/g))add(m[1]);
    return [...out].slice(0,500);
  }
  function resolveAsset(ref,base,root){
    try{
      const u=new URL(ref,base);
      if(u.origin!==ORIGIN||!u.pathname.startsWith(root)||packageRoot(u)!==root||!fileRoute(u))return null;
      u.search='';u.hash='';return u;
    }catch{return null;}
  }
  function safePart(value,max=70){
    let s=String(value||'Файл').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim().replace(/^[. ]+|[. ]+$/g,'');
    if(!s)s='Файл';if(/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(s))s='_'+s;
    return Array.from(s).slice(0,max).join('').replace(/[. ]+$/g,'')||'Файл';
  }
  function planFiles(){
    const jobs=new Map(),used=new Set();
    function add(a,course,activity){
      const u=urlOf(a.url),wrapper=!!(a.resourceWrapper&&u?.pathname==='/mod/resource/view.php'&&idOf(u));
      if(!fileRoute(u)&&!wrapper){a.downloadStatus='skipped';a.downloadError=a.external?'Внешний источник: требуется ручное открытие':(u&&VIDEO_EXT.test(u.pathname)?'Видео отключены или недоступны':'Неподдерживаемый формат или маршрут');return;}
      if(!wrapper)u.search='';u.hash='';const key=u.href;
      if(jobs.has(key)){jobs.get(key).refs.push(a);return;}
      let base=a.filename;
      if(!base)try{base=decodeURIComponent(u.pathname.split('/').pop());}catch{base=u.pathname.split('/').pop();}
      const m=base.match(/(\.[a-z0-9]+)$/i),ext=m?m[1]:'',stem=safePart(ext?base.slice(0,-ext.length):base,75);
      const folder=u.pathname.startsWith('/manual_files/')?'Общие шаблоны':safePart(course.name,52)+'_'+course.id+'/'+(activity?safePart(activity.title,48)+'_'+activity.id:'Материалы курса');
      let path=folder+'/'+stem+ext,n=2;while(used.has(path.toLowerCase()))path=folder+'/'+stem+'_'+(n++)+ext;
      used.add(path.toLowerCase());jobs.set(key,{url:key,path,refs:[a],wrapper,packageRoot:packageRoot(u),packageFolder:folder,depth:0});
    }
    const addActivity=(c,a)=>{for(const x of a.details?.attachments||[])add(x,c,a);for(const p of a.extraPages||[])for(const x of p.attachments||[])add(x,c,a);};
    // Required assignment documents first, before larger textbooks.
    for(const c of report.courses)for(const a of c.activities||[])if(['assign','assignment','workshop'].includes(a.type))addActivity(c,a);
    for(const c of report.courses){for(const x of c.attachments||[])add(x,c,null);for(const a of c.activities||[])if(!['assign','assignment','workshop'].includes(a.type))addActivity(c,a);}
    return [...jobs.values()];
  }
  async function getFile(job,maxBytes){
    if(controller.signal.aborted)throw Error('Остановлено');
    const u=urlOf(job.url);if(!fileRoute(u)&&!(job.wrapper&&u?.pathname==='/mod/resource/view.php'&&idOf(u)))throw Error('Недопустимый адрес файла');
    const local=new AbortController(),abort=()=>local.abort();
    controller.signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,60000);
    try{
      const r=await fetch(u.href,{credentials:'same-origin',mode:'same-origin',signal:local.signal,redirect:job.wrapper?'follow':'error',cache:'no-store'});
      if(!r.ok)throw Error('HTTP '+r.status);
      const final=urlOf(r.url);if(!final||(!fileRoute(final)&&!(job.wrapper&&final.pathname==='/mod/resource/view.php'&&idOf(final)===idOf(u))))throw Error('Переадресация на недопустимый адрес');
      const type=r.headers.get('content-type')||'';
      const ext=job.path.split('.').pop().toLowerCase();
      if(/text\/html|application\/xhtml/i.test(type)&&!['html','htm'].includes(ext))throw Error('Вместо документа получена веб-страница');
      if(/application\/json/i.test(type)&&!['ipynb','json'].includes(ext))throw Error('Вместо документа получен JSON');
      if(Number(r.headers.get('content-length'))>maxBytes)throw Error('Превышен лимит размера');
      if(!r.body)throw Error('Пустой ответ');
      const reader=r.body.getReader(),chunks=[];let size=0;
      try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes){await reader.cancel();throw Error('Превышен лимит размера');}chunks.push(value);}}
      finally{reader.releaseLock();}
      if(!size)throw Error('Пустой файл');
      const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
      if(['html','htm'].includes(ext)){const head=new TextDecoder().decode(bytes.slice(0,200000));if(/<form[^>]*(?:login|\/login\/index\.php)|<input[^>]*type=["']?password/i.test(head))throw Error('Вместо файла получена страница входа');}
      if(['docx','xlsx','pptx','odt','ods','zip','ipynb'].includes(ext)&&ext!=='ipynb'&&!(bytes[0]===80&&bytes[1]===75))throw Error('Файл не соответствует формату ZIP/Office');
      if(ext==='pdf'&&!(bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70))throw Error('Файл не соответствует формату PDF');
      if(!['html','htm'].includes(ext)&&/^\s*(?:<!doctype html|<html|<form)/i.test(new TextDecoder().decode(bytes.slice(0,300))))throw Error('Вместо файла получена страница сайта');
      return bytes;
    }finally{clearTimeout(timer);controller.signal.removeEventListener('abort',abort);}
  }
  async function collectFiles(){
    const jobs=planFiles(),entries=[],videos=[],manifest=[],seen=new Set(jobs.map(x=>x.url)),used=new Set(jobs.map(x=>x.path.toLowerCase()));
    const packages=new Map();let total=0,videoTotal=0,previous=0,assets=0,assetSkipped=0;
    report.documents={planned:jobs.length,downloaded:0,bytes:0,complete:false,files:manifest,deltaMode,videoMode};
    function packageInfo(job){
      if(!job.packageRoot)return null;
      const key=job.packageRoot+'|'+job.packageFolder;
      if(!packages.has(key))packages.set(key,{root:job.packageRoot,folder:job.packageFolder,discovered:0,downloaded:0,failed:0,skipped:0,contentFiles:[],limitations:[]});
      return packages.get(key);
    }
    function addDeps(job,bytes){
      const ext=job.path.split('.').pop().toLowerCase(),pkg=packageInfo(job);
      if(!pkg||!['html','htm','css','js','mjs','json','xml','svg'].includes(ext))return;
      if(job.depth>=5){pkg.limitations.push('Достигнута глубина обхода 5');return;}
      if(bytes.length>8*1024*1024){pkg.limitations.push('Файл слишком большой для поиска ссылок');return;}
      const refs=literalRefs(new TextDecoder().decode(bytes));
      // PDF and other explicit content first, then player code and decorative assets.
      refs.sort((a,b)=>Number(!/\.pdf(?:$|[?#])/i.test(a))-Number(!/\.pdf(?:$|[?#])/i.test(b)));
      for(const ref of refs){
        const u=resolveAsset(ref,job.url,job.packageRoot);
        if(!u){if(VIDEO_EXT.test(ref.split(/[?#]/)[0])){pkg.skipped++;assetSkipped++;}continue;}
        if(seen.has(u.href))continue;
        seen.add(u.href);
        if(assets>=ASSET_LIMIT||pkg.discovered>=ASSET_PER_PACKAGE){pkg.skipped++;assetSkipped++;continue;}
        const relative=u.pathname.slice(job.packageRoot.length).split('/').map(x=>{try{return safePart(decodeURIComponent(x),100);}catch{return safePart(x,100);}}).join('/');
        const p=job.packageFolder+'/'+relative;
        if(used.has(p.toLowerCase())){pkg.skipped++;assetSkipped++;continue;}
        used.add(p.toLowerCase());assets++;pkg.discovered++;
        jobs.push({url:u.href,path:p,refs:[],wrapper:false,packageRoot:job.packageRoot,packageFolder:job.packageFolder,depth:job.depth+1,dependency:true});
      }
    }
    for(let i=0;i<jobs.length;i++){
      const job=jobs[i],item={url:job.url,path:job.path,dependency:!!job.dependency},pkg=packageInfo(job);
      manifest.push(item);
      try{
        if(controller.signal.aborted)throw Error('Остановлено');
        const video=VIDEO_EXT.test(job.path);
        const isParseable=!!job.packageRoot&&/\.(?:html?|css|js|mjs|json|xml|svg)$/i.test(job.path);
        // Keep entry pages and dependency code even in delta mode, since they reveal new assets.
        if(deltaMode&&!isParseable&&prior.has(job.url)){
          item.status='previous_archive';item.previousPath=prior.get(job.url);previous++;
          for(const a of job.refs){a.downloadStatus='previous_archive';a.previousArchivePath=item.previousPath;}
          if(pkg&&/\.(?:pdf|mp3|wav|xml|json)$/i.test(job.path))pkg.contentFiles.push({path:item.previousPath,status:item.status});
          continue;
        }
        const left=video?VIDEO_TOTAL-videoTotal:TOTAL_LIMIT-total;
        if(i>=MAX_FILES||left<=0)throw Error('Достигнут лимит архива');
        status('Файлы: '+(i+1)+'/'+jobs.length+'\n'+job.path+'\nПолучено: '+(total/1048576).toFixed(1)+' МБ'+(videoTotal?'; видео '+(videoTotal/1048576).toFixed(1)+' МБ':''));
        const bytes=await getFile(job,Math.min(video?VIDEO_LIMIT:FILE_LIMIT,left));
        (video?videos:entries).push({path:job.path,bytes});
        if(video)videoTotal+=bytes.length;else total+=bytes.length;
        item.status='downloaded';item.bytes=bytes.length;item.archive=video?'video':'main';
        for(const a of job.refs){a.archivePath=job.path;a.downloadStatus='downloaded';a.archive=video?'video':'main';}
        if(pkg){pkg.downloaded++;if(/\.(?:pdf|mp3|wav|xml|json)$/i.test(job.path))pkg.contentFiles.push({path:job.path,status:item.status});}
        addDeps(job,bytes);
        await sleep(120);
      }catch(e){item.status='failed';item.error=clean(e.message||e);if(pkg)pkg.failed++;for(const a of job.refs){a.downloadStatus='failed';a.downloadError=item.error;}}
    }
    for(const p of packages.values()){
      p.limitations.push('Обойдены только буквальные ссылки в доступных файлах; динамические данные проигрывателя могут отсутствовать.');
      p.hasPdf=p.contentFiles.some(x=>/\.pdf$/i.test(x.path));
      p.status=p.hasPdf&&!p.failed&&!p.skipped?'pdf_found':'partial_or_unverified';
    }
    report.packages=[...packages.values()];
    Object.assign(report.documents,{planned:jobs.length,downloaded:entries.length+videos.length,previousArchive:previous,bytes:total+videoTotal,videoBytes:videoTotal,dependencyFiles:assets,dependencySkipped:assetSkipped,complete:entries.length+videos.length+previous===jobs.length&&!controller.signal.aborted&&!assetSkipped});
    if(videos.length){
      const vm=encoder.encode(JSON.stringify({version:VERSION,files:manifest.filter(x=>x.archive==='video')},null,2));
      mediaArchive=new Blob(zipParts([{path:'video_manifest.json',bytes:vm},...videos]),{type:'application/zip'});
    }
    return entries;
  }
  function save() {
    if(!report) return;
    const blob=archive||new Blob([JSON.stringify(report,null,2)],{type:'application/json;charset=utf-8'}); const href=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=href;a.download=`Rosdistant_${new Date().toISOString().replace(/[:.]/g,'-')}.${archive?'zip':'json'}`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),30000);
  }
  function audit(){
    const gaps=[],deadlines=[],external=new Map();
    const add=(kind,c,a,reason,url)=>gaps.push({kind,course:c?.name||'',activity:a?.title||'',reason,url:url||a?.url||c?.url||null});
    const addConditions=(c,a,page)=>{if(page?.conditions?.length||page?.timestamps?.length)deadlines.push({course:c?.name||'',activity:a?.title||'',url:page.url||a?.url||c?.url||report.source,signals:page.conditions||[],timestamps:page.timestamps||[]});};
    function scan(c,a,p){
      if(!p)return;
      addConditions(c,a,p);
      if(p.possiblyTruncated)add('truncated_text',c,a,'Текст страницы мог быть обрезан лимитом.',p.url);
      for(const x of p.externalLinks||[]){external.set(x.url,x);add('external_link',c,a,'Внешний источник не открывался автоматически.',x.url);}
      for(const x of p.attachments||[]){
        if(!['downloaded','previous_archive'].includes(x.downloadStatus))add('attachment',c,a,x.downloadError||(!report.withFiles?'Загрузка файлов отключена':'Файл не получен или не обработан'),x.url);
      }
    }
    addConditions(null,null,{conditions:conditions(report.dashboardText),url:report.source});
    for(const c of report.courses||[]){
      if(c.error)add('course_error',c,null,c.error);
      if(!c.grades)add('grades',c,null,c.gradesError||'Оценки не прочитаны.');
      scan(c,null,c.grades);scan(c,null,{attachments:c.attachments,externalLinks:c.externalLinks,conditions:c.conditions,possiblyTruncated:c.courseText?.length>=180000});
      for(const line of c.restricted||[]){
        add(/недоступн|ограничен|пока не выполнен|заблокирован/i.test(line)?'locked':'unlinked_course_content',c,null,line);
      }
      for(const a of c.activities||[]){
        if(!a.details)add('activity_not_read',c,a,a.error||(!report.deep?'Подробный сбор отключён':(!report.extended&&EXTRA.has(a.type)?'Расширенный сбор отключён':'Маршрут не обработан автоматически')));
        if(a.type==='scorm')add('scorm_content',c,a,'Внутренние слайды/упражнения не выгружены автоматически. Открой урок самостоятельно и добавь доступные страницы через панель SCORM.');
        if(a.type==='lti')add('external_platform',c,a,'Внешняя платформа. Для Проективы доступна отдельная ручная выгрузка.',a.url);
        if(a.type==='url')add(a.error?.startsWith('REDIRECT:')?'redirect':'link_target',c,a,a.error||'Целевой ресурс может требовать ручного открытия; автоматически не переходили по внешним ссылкам.',a.url);
        if(a.resourceStatus)add('resource',c,a,a.resourceStatus);
        for(const x of a.omittedExtraLinks||[])add('supplement_limit',c,a,'Дополнительная страница не обработана из-за лимита/остановки.',x);
        for(const x of a.extraErrors||[])add('supplement_error',c,a,x.error,x.url);
        scan(c,a,a.details);for(const p of a.extraPages||[])scan(c,a,p);
      }
    }
    const declared=Number(report.dashboardText.match(/Дисциплин в семестре:\s*(\d+)/i)?.[1]);
    if(declared&&declared!==report.courses.length)add('course_count',null,null,'В кабинете заявлено '+declared+' дисциплин, найдено '+report.courses.length+'.');
    for(const p of report.packages||[])if(p.status!=='pdf_found')add('html_package_partial',null,null,'Учебник: '+p.folder+'; файлов получено '+p.downloaded+', ошибок '+p.failed+'. Полнота динамического содержимого не подтверждена.',p.root);
    for(const item of report.documents?.files||[])if(item.dependency&&item.status==='failed')add('package_asset',null,null,item.error,item.url);
    if(report.documents?.dependencySkipped)add('package_limit',null,null,'Пропущено зависимостей: '+report.documents.dependencySkipped);
    if(report.archiveError)add('archive_error',null,null,report.archiveError);
    for(const e of report.errors||[])add('request_error',null,null,e.error,e.url);
    const counts={};for(const g of gaps)counts[g.kind]=(counts[g.kind]||0)+1;
    report.coverage={counts,gaps,externalLinks:[...external.values()],limitations:['Данные только из реально доступных страниц; не гарантирует обнаружение невидимых ссылок или элементов, создаваемых JavaScript.','Сроки и условия допуска — найденные текстовые сигналы, а не проверенные правила или проходной балл.','SCORM и внешние сервисы требуют отдельного просмотра; закрытые ресурсы не обходятся.']};
    report.deadlineAndAdmissionCandidates=deadlines;
  }

  // Read-only dashboard audit. No attempt starts, submission actions, or file downloads.
  function setupDebtAudit(){
    if(!/^\/my\/study\/?$/.test(location.pathname)||document.getElementById('rdc-debt-audit'))return;
    const p=document.createElement('section');p.id='rdc-debt-audit';
    p.style.cssText='position:fixed;left:12px;bottom:12px;z-index:2147483640;width:min(410px,90vw);max-height:70vh;overflow:auto;background:white;color:#222;border:1px solid #aaa;border-radius:8px;box-shadow:0 2px 12px #0003;padding:10px;font:13px Arial,sans-serif';
    const title=document.createElement('strong');title.textContent='Все дисциплины — анализ задолженностей';
    const bar=document.createElement('div');bar.style.cssText='display:flex;gap:6px;flex-wrap:wrap;margin:8px 0';
    function btn(t,fn){const b=document.createElement('button');b.type='button';b.textContent=t;b.onclick=fn;bar.append(b);return b;}
    const runBtn=btn('Проверить все дисциплины',runAudit),stopBtn=btn('Стоп',()=>abort?.abort()),saveBtn=btn('Скачать отчёт',download);
    stopBtn.disabled=saveBtn.disabled=true;
    const stat=document.createElement('div'),results=document.createElement('div');
    stat.style.cssText='white-space:pre-wrap;margin:6px 0';p.append(title,bar,stat,results);document.body.append(p);
    let abort=null,last=null,requests=0;
    const tell=t=>stat.textContent=t;
    const flat=t=>String(t||'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
    const key=t=>flat(t).toLowerCase().replace(/ё/g,'е').replace(/\s+(?:задание|тест|quiz|assignment)$/i,'').replace(/[.:]+$/,'').trim();
    const num=t=>{const x=flat(t).replace(/[\s%]/g,'').replace(',','.');return /^[+-]?\d+(?:\.\d+)?$/.test(x)?Number(x):null;};
    function range(t){const m=flat(t).match(/^(-?\d+(?:[.,]\d+)?)\s*[-–—]\s*(-?\d+(?:[.,]\d+)?)$/);return m?{min:num(m[1]),max:num(m[2])}:null;}
    function grade(raw,span,pct){
      const b=range(span),earned=num(raw),percent=num(pct);
      return {raw:flat(raw),range:flat(span),percentRaw:flat(pct),earned,max:b?.max??null,percent,missing:flat(raw)===''||/^[-–—]$/.test(flat(raw))};
    }
    function gradeState(g){
      if(!g||g.earned===null||g.max===null||g.max<=0)return 'unknown';
      if(g.percent!==null)return g.percent>=99.999?'maximum':g.percent>0?'partial_grade':'zero_grade';
      return g.earned>=g.max?'maximum':g.earned>0?'partial_grade':'zero_grade';
    }
    const names={maximum:'Максимум баллов',partial_grade:'Не максимум',zero_grade:'Оценено на 0',not_started:'Не начато',in_progress:'Попытка в процессе',not_submitted:'Нет ответа',draft:'Черновик — не отправлен',submitted:'На проверке',graded:'Оценено',revision:'Требуется доработка',locked:'Недоступно / условия допуска',unknown:'Не удалось определить',error:'Ошибка чтения',stopped:'Не проверено'};
    function parseGradeRows(doc,base){
      const rows=[];let total=null;
      for(const table of area(doc).querySelectorAll('table')){
        const header=[...table.querySelectorAll('tr')].find(row=>[...row.cells].some(c=>/элемент оценивания|grade item/i.test(flat(c.textContent)))&&[...row.cells].some(c=>/^(оценка|grade)$/i.test(flat(c.textContent))));
        if(!header)continue;
        const h=[...header.cells].map(c=>flat(c.textContent).toLowerCase());
        const iName=h.findIndex(t=>/элемент оценивания|grade item/.test(t)),iGrade=h.findIndex(t=>/^(оценка|grade)$/.test(t)),iRange=h.findIndex(t=>/^(диапазон|range)$/.test(t)),iPct=h.findIndex(t=>/процент|percentage/.test(t)),iWeight=h.findIndex(t=>/вес|weight/.test(t)),iFeedback=h.findIndex(t=>/отзыв|feedback/.test(t));
        for(const row of table.querySelectorAll('tr')){
          if(row===header||row.cells.length<=Math.max(iName,iGrade,iRange)||!row.querySelector('td'))continue;
          const cells=[...row.cells],v=i=>i>=0?flat(cells[i]?.textContent):'';
          const title=v(iName),g=grade(v(iGrade),v(iRange),v(iPct));
          if(!title||(!g.range&&g.earned===null))continue;
          const item={title,grade:g,weight:v(iWeight),feedback:v(iFeedback).slice(0,2000),url:null};
          for(const a of cells[iName].querySelectorAll('a[href]')){
            const u=urlOf(a.getAttribute('href'),base);
            if(u&&/^\/mod\/[^/]+\/view\.php$/.test(u.pathname)&&idOf(u)){item.url=canonical(u);break;}
          }
          if(/^(итоговая оценка за курс|course total)/i.test(title)){total=item;continue;}
          rows.push(item);
        }
        if(rows.length||total)break;
      }
      return {rows,total};
    }
    function activityGrade(item,rows,used){
      const byUrl=rows.filter(g=>g.url===item.url),byName=rows.filter(g=>!g.url&&key(g.title)===key(item.title));
      const matches=byUrl.length?byUrl:byName;
      if(matches.length!==1||used.has(matches[0]))return null;
      used.add(matches[0]);return matches[0];
    }
    function statusRows(doc){
      const map={};
      for(const row of area(doc).querySelectorAll('.submissionstatustable tr')){
        const cells=[...row.cells];if(cells.length>=2){const label=flat(cells[0].textContent),value=flat(cells[1].textContent);if(label)map[label]=value;}
      }
      return map;
    }
    function assignmentState(status,graded,g,hasFiles){
      const st=flat(status),gr=flat(graded);
      if(/черновик|draft/i.test(st))return 'draft';
      if(/возвращ[её]н|доработ|reopened|rework/i.test(st))return 'revision';
      if(/ни одной попытки|не предостав|нет ответа|no submission|nothing submitted/i.test(st))return 'not_submitted';
      if(/не оценено|not graded/i.test(gr)&&/отправлен|submitted/i.test(st))return 'submitted';
      if(/^(оценено|graded)$/i.test(gr)||g?.earned!==null&&g?.earned!==undefined&&!g.missing)return gradeState(g)==='unknown'?'graded':gradeState(g);
      if(/отправлен|submitted/i.test(st))return 'submitted';
      return 'unknown';
    }
    function quizState(g,text,rows,actions){
      const active=rows.some(t=>/в процессе|in progress|не заверш[её]н/i.test(t))||actions.some(t=>/продолжить|возобновить|continue/i.test(t));
      const finished=rows.some(t=>/завершен[ыао]?|завершён|отправлено|finished/i.test(t));
      if(active)return 'in_progress';
      if(finished||g&&g.earned!==null&&!g.missing)return gradeState(g);
      if(/недоступ|закрыт|not available/i.test(text)&&!actions.some(t=>/начать|start|attempt quiz/i.test(t)))return 'locked';
      if(actions.some(t=>/^(начать(?: тест| попытку)?|start(?: quiz| attempt)?|attempt quiz now)$/i.test(t)))return 'not_started';
      return 'unknown';
    }
    async function readAudit(url,signal){
      if(signal.aborted)throw Error('Остановлено');
      if(++requests>1000)throw Error('Лимит запросов 1000');
      const u=new URL(url),ctrl=new AbortController(),cancel=()=>ctrl.abort(),timer=setTimeout(cancel,18000);
      signal.addEventListener('abort',cancel,{once:true});
      try{
        const res=await fetch(u.href,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal:ctrl.signal});
        if(!res.ok)throw Error('HTTP '+res.status);
        const actual=new URL(res.url);
        if(actual.origin!==ORIGIN||actual.pathname!==u.pathname||['id','attempt','cmid'].some(k=>u.searchParams.has(k)&&actual.searchParams.get(k)!==u.searchParams.get(k)))throw Error('Неожиданный адрес ответа');
        const doc=new DOMParser().parseFromString(await res.text(),'text/html');
        if(!doc.body||doc.querySelector('input[type="password"]'))throw Error('Требуется вход');
        return doc;
      }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);}
    }
    async function workers(items,n,fn,signal){
      let i=0;await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{while(!signal.aborted&&i<items.length){const item=items[i++];await fn(item);}}));
    }
    function restrictedItems(doc,base){return RDCReviewAudit.restrictions(doc,base);}
    function classifyGradeOnly(g,locked){
      if(locked)return 'locked';
      const state=gradeState(g.grade);
      return state==='unknown'&&g.grade.missing?'unknown':state;
    }
    function download(){
      if(!last)return;
      const u=URL.createObjectURL(new Blob([JSON.stringify(last,null,2)],{type:'application/json'})),a=document.createElement('a');
      a.href=u;a.download='Rosdistant_All_Debts_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);
    }
    function renderAudit(){
      results.replaceChildren();if(!last)return;
      const all=last.courses.flatMap(c=>c.items||[]);
      const counts={};for(const a of all)counts[a.state]=(counts[a.state]||0)+1;
      last.summary={courses:last.courses.length,coursesRead:last.courses.filter(c=>c.scanned).length,items:all.length,counts,requests,errors:last.errors.length};
      const important=new Set(['not_started','in_progress','not_submitted','draft','revision','locked','zero_grade','unknown','error','stopped']);
      last.actionItems=last.courses.flatMap(c=>(c.items||[]).filter(a=>important.has(a.state)).map(a=>({courseId:c.id,course:c.name,...a})));
      last.improvable=last.courses.flatMap(c=>(c.items||[]).filter(a=>a.state==='partial_grade').map(a=>({courseId:c.id,course:c.name,...a})));
      last.restrictions=last.courses.flatMap(c=>(c.restrictions||[]).map(x=>({courseId:c.id,course:c.name,...x})));
      last.summary.restricted=last.restrictions.length;
      last.summary.reviewedAttempts=last.courses.flatMap(c=>c.items||[]).reduce((n,i)=>n+(i.reviews?.length||0),0);
      last.summary.wrongQuestions=last.courses.flatMap(c=>c.items||[]).reduce((n,i)=>n+(i.reviews||[]).reduce((m,v)=>m+v.errors.length,0),0);
      for(const c of last.courses){
        const d=document.createElement('details'),head=document.createElement('summary');d.style.cssText='border-top:1px solid #ddd;padding:6px 0';
        const todo=(c.items||[]).filter(a=>important.has(a.state)).length;
        head.textContent=c.name+' — '+todo+' требуют внимания'+(c.total?.grade?.raw?' · '+c.total.grade.raw+'/'+(c.total.grade.max??'?'):'');d.append(head);
        for(const a of (c.items||[]).filter(a=>a.state!=='maximum')){
          const line=document.createElement('div');line.style.cssText='padding:5px 0 5px 8px;white-space:pre-wrap';
          const label=a.url?document.createElement('a'):document.createElement('span');label.textContent=a.title;
          if(a.url){label.href=a.url;label.target='_blank';label.rel='noopener';}
          line.append(label,document.createTextNode('\n'+(names[a.state]||a.state)+(a.grade?.raw?' · '+a.grade.raw+(a.grade.max!==null?'/'+a.grade.max:''):'')+(a.grade?.percent!==null&&a.grade?.percent!==undefined?' ('+a.grade.percent+'%)':'')+(a.reason?'\n'+a.reason.slice(0,800):'')+(a.firstSteps?.length?'\nСначала: '+a.firstSteps.map(x=>x.title).join('; '):'')+(a.reviews?.length?'\nПроверено попыток: '+a.reviews.length+'; ошибок: '+a.reviews.reduce((n,r)=>n+r.errors.length,0):'')));d.append(line);
        }
        if(c.error)d.append(document.createTextNode(c.error));results.append(d);
      }
    }
    async function runAudit(){
      if(abort)return;abort=new AbortController();const signal=abort.signal;requests=0;runBtn.disabled=true;stopBtn.disabled=false;saveBtn.disabled=true;results.replaceChildren();
      const list=courses().map(c=>({id:c.id,name:c.name,url:c.url,dashboardText:c.dashboardText,items:[],scanned:false}));
      last={schema:'rdc-all-debts-v1',version:'1.5.31',source:ORIGIN+'/my/study/',capturedAt:new Date().toISOString(),courses:list,errors:[],complete:false,limitations:['Только обнаруженные на странице курсы. Неотображаемые курсы могут отсутствовать.','Неполный балл не равнозначен задолженности. Неизвестные состояния не считаются выполненными.']};
      let doneCourses=0,doneItems=0;const jobs=[];
      const issue=(url,e)=>last.errors.push({url,error:clean(e.message||e).slice(0,400)});
      try{
        if(!list.length)throw Error('Курсы не найдены: разверни список дисциплин');
        await workers(list,2,async c=>{
          tell('Дисциплины: '+doneCourses+'/'+list.length+'\n'+c.name);
          try{
            const doc=await readAudit(c.url,signal),base=c.url;
            const activities=activityList(doc,base).activities.filter(a=>['assign','assignment','quiz','workshop','feedback','choice','lesson','h5pactivity','scorm','attendance'].includes(a.type));
            const locked=restrictedItems(doc,base);c.restrictions=locked;
            c.admissionConditions=conditions(textOf(area(doc),100000)).filter(t=>/допуск|итогов|оцениван|недоступ|ограничен/i.test(t)).slice(0,50);
            let grades={rows:[],total:null};
            try{const u=ORIGIN+'/grade/report/user/index.php?id='+c.id;grades=parseGradeRows(await readAudit(u,signal),u);if(!grades.rows.length&&!grades.total)throw Error('Таблица оценок не распознана');}catch(e){issue(ORIGIN+'/grade/report/user/index.php?id='+c.id,e);c.gradesError=clean(e.message||e);}
            c.total=grades.total;c.gradeRows=grades.rows;
            const used=new Set();
            for(const a of activities){
              const g=activityGrade(a,grades.rows,used),item={id:a.id,type:a.type,title:a.title,url:a.url,section:a.section,grade:g?.grade||null,weight:g?.weight||null,feedback:g?.feedback||'',state:'unknown'};
              c.items.push(item);jobs.push({c,item});
            }
            for(const l of locked){
              const matches=grades.rows.filter(g=>!used.has(g)&&key(g.title)===key(l.title));const g=matches.length===1?matches[0]:null;if(g)used.add(g);
              if(!c.items.some(a=>l.id&&a.id===l.id))c.items.push({...l,url:null,grade:g?.grade||null,state:'locked'});
            }
            for(const g of grades.rows.filter(g=>!used.has(g))){
              // Grade-only rows include locked final exams and aggregated self-control, not just linked activities.
              if(/ранее набранные баллы|дополнительный балл/i.test(g.title+' '+g.weight)&&!g.url)continue;
              const type=g.url?new URL(g.url).pathname.split('/')[2]:/тест|экзамен/i.test(g.title)?'quiz':/ккр|практик|работа|задани/i.test(g.title)?'assign':'grade_item';
              const item={title:g.title,type,url:g.url,grade:g.grade,weight:g.weight,feedback:g.feedback,state:classifyGradeOnly(g,false),gradeOnly:true};c.items.push(item);
              if(g.url&&['quiz','assign','assignment'].includes(type))jobs.push({c,item});
            }
            c.scanned=true;
          }catch(e){c.error=clean(e.message||e);issue(c.url,e);}
          doneCourses++;
        },signal);
        await workers(jobs,3,async({c,item})=>{
          tell('Дисциплины: '+doneCourses+'/'+list.length+'\nЗадания и тесты: '+doneItems+'/'+jobs.length+'\n'+c.name+' / '+item.title);
          try{
            const doc=await readAudit(item.url,signal),el=area(doc);
            const intro=el.querySelector('#intro,.activity-description,.mod_introbox');
            item.instructions=intro?textOf(intro,12000):'';
            item.materials=intro?attachments(intro,item.url).filter(x=>!x.external):[];
            item.conditions=conditions(textOf(el,24000)).slice(0,35);
            item.dates=[...el.querySelectorAll('time[datetime]')].slice(0,30).map(t=>({label:flat(t.textContent),datetime:t.getAttribute('datetime')}));
            item.completion=[...el.querySelectorAll('.automatic-completion-conditions,[data-region="completionrequirements"]')].map(e=>flat(e.textContent)).slice(0,5);
            if(['assign','assignment'].includes(item.type)){
              const status=statusRows(doc);item.submissionStatus=status;item.files=[...el.querySelectorAll('.submissionstatustable .fileuploadsubmission a[href]')].map(a=>flat(a.textContent));
              const st=Object.entries(status).find(([k])=>/состояние ответа|submission status/i.test(k))?.[1]||'';
              const gr=Object.entries(status).find(([k])=>/состояние оценивания|grading status/i.test(k))?.[1]||'';
              item.state=assignmentState(st,gr,item.grade,item.files.length>0);
            }else if(item.type==='quiz'){
              const rows=[...el.querySelectorAll('table.quizattemptsummary tbody tr,table.quizattemptsummary tr')].filter(e=>e.querySelector('td')).map(e=>flat(e.textContent));
              const actions=[...el.querySelectorAll('button,input[type="submit"],.quizstartbuttondiv a')].map(e=>flat(e.value||e.textContent)).filter(t=>t&&/начать|продолж|возобнов|повтор|попытк|start|continue|attempt/i.test(t)).slice(0,15);
              item.attemptStates=[...new Set(rows)].slice(0,100);item.actions=actions;
              item.state=quizState(item.grade,textOf(el,20000),rows,actions);
              item.reviewLinks=RDCReviewAudit.reviewLinks(doc,item.url);item.reviews=[];item.reviewErrors=[];
              for(const url of item.reviewLinks.slice(0,10)){
                if(signal.aborted)break;
                try{const reviewed=RDCReviewAudit.review(await readAudit(url,signal),url);if(!reviewed.questions.length)throw Error('Вопросы недоступны на странице просмотра');item.reviews.push(reviewed);if(reviewed.coverage.complete===false){const message='Не все вопросы отображены в режиме showall';item.reviewErrors.push({url,error:message});issue(url,Error(message));}}
                catch(e){item.reviewErrors.push({url,error:clean(e.message||e)});issue(url,e);}
              }
              if(item.reviewLinks.length>10){item.reviewErrors.push({error:'Лимит 10 завершённых попыток на тест'});issue(item.url,Error('Лимит просмотра 10 попыток'));}
            }else{
              item.state=gradeState(item.grade);
              if(item.state==='unknown'&&item.completion.some(t=>/надо сделать|to do/i.test(t)))item.state='not_started';
            }
          }catch(e){item.state='error';item.reason=clean(e.message||e);issue(item.url,e);}
          doneItems++;
        },signal);
      }catch(e){issue(location.href,e);}
      finally{
        if(signal.aborted){for(const c of list){if(!c.scanned&&!c.error)c.error='Не проверено';}}
        last.complete=!signal.aborted&&!last.errors.length&&list.length>0&&doneCourses===list.length&&doneItems===jobs.length;
        last.finishedAt=new Date().toISOString();renderAudit();
        document.dispatchEvent(new CustomEvent('rdc-debt-audit-ready',{detail:last}));
        const q=last.summary;
        tell((last.complete?'Проверка завершена':'Частичный отчёт')+'\nДисциплины: '+q.coursesRead+'/'+q.courses+'\nЭлементы: '+q.items+'\nТребуют внимания: '+last.actionItems.length+'\nНе максимум: '+last.improvable.length+'\nНа проверке: '+(q.counts.submitted||0)+'\nОграничено: '+q.restricted+'\nПросмотрено попыток: '+q.reviewedAttempts+'\nНеверных/неполных вопросов: '+q.wrongQuestions+'\nОшибки чтения: '+q.errors+'\nJSON скачивается автоматически.');
        abort=null;runBtn.disabled=false;stopBtn.disabled=true;saveBtn.disabled=false;download();
      }
    }
    tell('Проверка не запускает тесты и не изменяет ответы.');
  }

  async function start() {
    if(running) return; if($('delta').checked&&!prior.size){status('Для режима новых документов выбери report.json из предыдущего ZIP.');return;} running=true;archive=null;mediaArchive=null;deltaMode=$('delta').checked;videoMode=$('video').checked;$('media').disabled=true;done=0;controller=new AbortController();$('start').disabled=true;$('stop').disabled=false;$('save').disabled=true;
    const withFiles=$('files').checked,extended=$('extended').checked; const deep=$('deep').checked||withFiles||extended; const list=courses();
    report={version:VERSION,collectedAt:new Date().toISOString(),source:currentCourseId?ORIGIN+'/course/view.php?id='+currentCourseId:ORIGIN+location.pathname,scope:currentCourseId?'single_course':'dashboard',deep,extended,withFiles,deltaMode,videoMode,complete:false,requestLimit:LIMIT,dashboardText:currentCourseId?'':textOf(area(document),40000),courses:list,errors:[],dashboardLinks:[...new Map([...area(document).querySelectorAll('a[href]')].map(a=>{const u=urlOf(a.getAttribute('href'));if(!u || !/\/(course|my|mod|grade)\//.test(u.pathname) || /attempt|submit|edit|delete|action|logout/i.test(u.pathname))return null;return [safeLink(u),{name:clean(a.textContent).slice(0,250),url:safeLink(u)}];}).filter(Boolean)).values()].slice(0,300)};
    try {
      if (!list.length) { report.errors.push({error:'Не обнаружены стандартные ссылки на курсы. Откройте/разверните список дисциплин и попробуйте снова.'}); status('Курсы не найдены. Диагностический Отчёт будет скачан автоматически.');return; }
      let ci=0; const detailJobs=[];
      await pool(list,2,async c=>{
        status(`Курсы: ${ci}/${list.length}\n${c.name}\nЗапросов: ${done}`);
        try {
          const {doc,base}=await get(c.url);const el=area(doc); const result=activityList(doc,base);Object.assign(c,result,{pageTitle:clean(doc.querySelector('h1')?.textContent||doc.title),courseText:textOf(el,180000),attachments:attachments(el,base),externalLinks:references(el,base),conditions:conditions(textOf(el,180000))});
          if(deep){
            for(const a of c.activities)if(DETAIL.has(a.type))detailJobs.push(a);
            detailJobs.push({gradeFor:c,url:ORIGIN+'/grade/report/user/index.php?id='+c.id});
          }
        }catch(e){issue(c.url,e);c.error=clean(e.message);}
        ci++;
      });
      if(extended)for(const c of list)for(const a of c.activities||[])if(EXTRA.has(a.type))detailJobs.push(a);
      let ai=0;
      await pool(detailJobs,3,async a=>{
        status(`Курсы: ${ci}/${list.length}\nЗадания и оценки: ${ai}/${detailJobs.length}\nЗапросов: ${done}`);
        try{
          const {doc,base,binary}=await get(a.url);
          const page=binary?{title:a.title,text:'Прямой файловый ресурс',tables:[],attachments:[binary],externalLinks:[],conditions:[]}:pageData(doc,base);
          if(a.gradeFor)a.gradeFor.grades=page;
          else{a.details=page;if(doc)a.extraLinks=extraLinks(doc,base,a);}
          if(a.type==='scorm')a.scormStatus='Прочитана только страница входа; содержимое запускается и просматривается пользователем.';
          if(a.type==='resource'&&!page.attachments.length)a.resourceStatus='Страница прочитана, прямой файл не обнаружен.';
          if(a.type==='url')a.linkStatus='Страница ссылки прочитана; внешние материалы автоматически не открываются.';
        }catch(e){issue(a.url,e);if(a.gradeFor)a.gradeFor.gradesError=clean(e.message);else a.error=clean(e.message);}
        ai++;
      });
      // Follow only observed forum discussions / book chapters / glossary pagination, within bounds.
      const seen=new Set(),queue=[];let extraRead=0,extraFailed=0;
      function enqueue(a,urls){
        for(const url of urls||[]){
          if(seen.has(url)||url===a.url)continue;
          seen.add(url);
          if(queue.length>=SUPPLEMENT_LIMIT){(a.omittedExtraLinks||(a.omittedExtraLinks=[])).push(url);continue;}
          queue.push({a,url});
        }
      }
      if(extended)for(const c of list)for(const a of c.activities||[])enqueue(a,a.extraLinks);
      for(let i=0;i<queue.length;i++){
        const {a,url}=queue[i];
        if(controller.signal.aborted||done>=LIMIT){(a.omittedExtraLinks||(a.omittedExtraLinks=[])).push(url);continue;}
        status('Главы, словари и объявления: '+(i+1)+'/'+queue.length+'\n'+a.title);
        try{
          const {doc,base}=await get(url),page=pageData(doc,base);page.url=url;
          (a.extraPages||(a.extraPages=[])).push(page);extraRead++;
          enqueue(a,extraLinks(doc,base,a));await sleep(250);
        }catch(e){extraFailed++;issue(url,e);(a.extraErrors||(a.extraErrors=[])).push({url,error:clean(e.message||e)});}
      }
      report.supplementary={planned:queue.length,read:extraRead,failed:extraFailed,limit:SUPPLEMENT_LIMIT};
      report.summary={courses:list.length,coursesRead:list.filter(c=>c.activities).length,activities:list.reduce((s,c)=>s+(c.activities?.length||0),0),detailPagesPlanned:detailJobs.length,detailPagesProcessed:ai,detailPagesRead:list.reduce((s,c)=>s+(c.grades?1:0)+(c.activities||[]).filter(a=>a.details).length,0),requests:done,errors:report.errors.length};
      report.complete=!controller.signal.aborted && ci===list.length && ai===detailJobs.length && extraRead===queue.length && !report.errors.length;
      status(`${controller.signal.aborted?'Остановлено':report.complete?'Сбор завершён':'Сбор завершён частично'}\nКурсов: ${list.length}\nЭлементов: ${report.summary.activities}\nОшибок: ${report.errors.length}\nJSON будет скачан автоматически.`);
    }catch(e){issue(location.href,e);status('Ошибка: '+clean(e.message)+'\nЧастичный JSON будет скачан автоматически.');}
    finally{
      let entries=null;
      try{
        if(withFiles)entries=await collectFiles();
        report.finishedAt=new Date().toISOString();
        audit();
        if(entries!==null){
          status('Формирование ZIP…');
          const json=encoder.encode(JSON.stringify(report,null,2));
          const missing=encoder.encode(JSON.stringify(report.coverage,null,2));
          const deadlines=encoder.encode(JSON.stringify(report.deadlineAndAdmissionCandidates,null,2));
          const packages=encoder.encode(JSON.stringify(report.packages||[],null,2));
          archive=new Blob(zipParts([{path:'report.json',bytes:json},{path:'missing_materials.json',bytes:missing},{path:'deadlines_and_admission.json',bytes:deadlines},{path:'html_packages.json',bytes:packages},...entries]),{type:'application/zip'});
        }
      }catch(e){report.archiveError=clean(e.message||e);archive=null;report.finishedAt=new Date().toISOString();try{audit();}catch{}}
      running=false;$('start').disabled=false;$('stop').disabled=true;$('save').disabled=false;$('media').disabled=!mediaArchive;
      const d=report.documents;
      status((report.complete?'Сбор страниц завершён':'Частичный отчёт')+'\nКурсов: '+report.courses.length+(d?'\nДокументов: '+d.downloaded+'/'+d.planned+'; из прошлого архива: '+(d.previousArchive||0):'')+(mediaArchive?'\nВидео готовы: нажми «Скачать видео ZIP».':'')+(report.coverage?'\nЗамечаний о полноте: '+report.coverage.gaps.length:'')+(report.archiveError?'\nОшибка ZIP: '+report.archiveError:''));
      try{save();status($('status').textContent+'\nЗапущено скачивание '+(archive?'ZIP':'JSON')+'. Если файл не появился, нажми «Скачать отчёт».');}
      catch(e){status($('status').textContent+'\nАвтоскачивание не удалось: '+clean(e.message)+'\nНажми «Скачать отчёт».');}
    }
  }
  function projectRoute(path,id){
    if(path==='/')return 'dashboard';
    if(!/^\d+$/.test(id||''))return null;
    const prefix='/projects/'+id;
    if(path===prefix)return 'project';
    if(path===prefix+'/board')return 'board';
    if(path===prefix+'/issues')return 'issues';
    if(path.startsWith(prefix+'/issues/')&&/^\d+$/.test(path.slice((prefix+'/issues/').length)))return 'issue';
    return null;
  }
  function cleanProjectText(raw){
    // Escaped HTML option labels are not task cards. Remove markup-only lines.
    const lines=String(raw||'').split('\n').filter(line=>!/<(?:div|svg|path|rect|span|p|option)\b[^>]*>/i.test(line));
    return lines.join('\n');
  }
  function projectReady(raw,kind,hasNav){
    const t=String(raw||'').trim();
    if(!t||/^(?:загрузка|loading|подождите)[.…\s]*$/i.test(t))return false;
    if(/^(?:404|403)\b|страница не найдена|доступ запрещ[её]н/i.test(t))return true;
    if(!hasNav&&kind!=='project')return false;
    if(kind==='dashboard')return /текущая оценка|мои задачи|ближайшее событие/i.test(t);
    if(kind==='project')return /описание|цели проекта|статус защиты|задачи участников/i.test(t);
    if(kind==='issues')return /список задач|нет задач|создание задачи|задачи отсутствуют/i.test(t);
    // A genuinely empty board can have little text and dynamic counters.
    if(kind==='board')return true;
    return t.length>30;
  }
  function projectSection(raw){
    const t=String(raw||'');
    if(/(?:^|\n)задачи участников\s*\n\s*участник\s*\n\s*активные\s*\n\s*ожидают\s*\n\s*в работе/i.test(t))return 'project_tasks';
    if(/(?:^|\n)описание\s*\n[\s\S]+(?:^|\n)цели проекта(?:\n|$)/im.test(t))return 'project';
    return null;
  }
  function participantSummary(raw){
    const t=String(raw||''),marker=t.match(/(?:^|\n)задачи участников\s*\n\s*участник\s*\n\s*активные\s*\n\s*ожидают\s*\n\s*в работе\s*\n\s*на проверке\s*\n\s*завершено\s*\n\s*архив\s*\n/i);
    if(!marker)return [];
    const tail=t.slice(marker.index+marker[0].length),rows=[];
    const re=/(?:^|\n)([А-ЯЁ]{2,3})\n([^\n]+)\nпортфолио участника\n\1\n\2\n×\n([^\n]+)\n[\s\S]*?\n(нет|\d+)\n(\d+)\n(\d+)\n(\d+)\n(\d+)\n(\d+)(?=\n|$)/gi;
    for(const m of tail.matchAll(re)){
      rows.push({name:m[2],role:m[3],active:m[4]==='нет'?0:Number(m[4]),waiting:Number(m[5]),inProgress:Number(m[6]),review:Number(m[7]),completed:Number(m[8]),archived:Number(m[9])});
      if(rows.length>=100)break;
    }
    return rows;
  }
  // Charter evidence: retain source text, never promote a keyword match to a verified fact.
  function charterEvidence(pages,projectId){
    const patterns={
      project:/название проекта|тема проекта|описание|цели проекта|номер проекта|проект №/i,
      role:/роль|программист|разработчик|руководитель проекта/i,
      participants:/участник|команд|куратор|наставник|руководител|заказчик|представител/i,
      dates:/срок|дедлайн|дата начала|дата завершения|дата окончания|защит|период|календар/i,
      budget:/бюджет|расход|стоимост|финанс|затрат|рубл|руб\.|₽|трудоёмк|трудоемк/i,
      scope:/требован|границ|пользовател|результат|продукт|функционал|критери|ограничен/i,
      milestones:/вех|этап|задач|бэклог|план работ/i,
      approval:/согласован|утвержд|подпис|статус защиты|приёмк|приемк/i
    };
    const fields=Object.fromEntries(Object.keys(patterns).map(k=>[k,{status:'not_found_in_capture',evidence:[]}]));
    const relevant=pages.filter(x=>['dashboard','project','project_tasks','board','issues','issue'].includes(x.kind));
    for(const page of relevant){
      if(page.contentUnverified||page.participantTableUnverified)continue;
      const lines=String(page.text||'').split('\n').map(x=>x.trim()).filter(Boolean);
      for(const [key,re] of Object.entries(patterns)){
        const arr=fields[key].evidence,seen=new Set(arr.map(x=>x.url+'|'+x.kind+'|'+x.text));
        const add=(source,text)=>{text=String(text||'').trim().slice(0,2400);const sig=page.url+'|'+page.kind+'|'+text;if(text&&!seen.has(sig)&&arr.length<80){seen.add(sig);arr.push({url:page.url,kind:page.kind,source,text,capturedAt:page.capturedAt});}};
        for(let i=0;i<lines.length;i++){
          if(re.test(lines[i]))add('visible_text',lines.slice(Math.max(0,i-1),i+4).join('\n'));
        }
        for(const table of page.tables||[])for(const row of table){const v=row.join(' | ');if(re.test(v))add('visible_table',v);}
        if(key==='participants'||key==='role')for(const participant of page.participants||[])add('participant_summary',JSON.stringify(participant));
        if(arr.length)fields[key].status='candidate_evidence_only';
      }
    }
    return {schema:'rdc-charter-evidence-v1',projectId:projectId||null,fields,participantRows:relevant.filter(x=>!x.participantTableUnverified).flatMap(x=>(x.participants||[]).map(row=>({url:x.url,...row}))),projectPages:relevant.filter(x=>x.kind==='project').map(x=>({url:x.url,title:x.title,verifiedSection:x.section==='project'&&!x.contentUnverified,text:x.text,headings:x.headings,tables:x.tables})),taskPages:relevant.filter(x=>x.kind==='issue').map(x=>({url:x.url,title:x.title,text:x.text,tables:x.tables})),limitations:['Совпадения по ключевым словам — только кандидаты, а не подтверждённые значения.','Не найдено в выгрузке не означает отсутствия расходов, участников, дат или согласования.','Даты задач и защиты не равны срокам проекта автоматически.','Только видимые данные своего проекта. Подписи и факт утверждения не предполагаются.']};
  }
  function projectivaCollector(){
    const KEY='rdc_proektiva_run_133',MAX=50,TTL=15*60*1000;
    let state=null,active=false,stopped=false;
    const p=document.createElement('div');p.id='rdc-panel';p.style.cssText='position:fixed;right:16px;bottom:16px;z-index:2147483647;width:330px;max-width:90vw;background:#142236;color:white;border:1px solid #53677e;border-radius:12px;padding:14px;font:14px/1.45 Arial;';
    p.innerHTML='<b>Проектива — сбор v'+VERSION+'</b><p id="rdc-msg" style="white-space:pre-wrap">Открой свой проект или панель управления.</p><button id="rdc-charter">Собрать устав на этой странице</button> <button id="rdc-auto">Полный обход проекта</button> <button id="rdc-stop-p" disabled>Стоп</button> <button id="rdc-add">Добавить страницу</button> <button id="rdc-export">Скачать JSON</button> <button id="rdc-clear">Очистить</button><p style="font-size:11px">Только свой проект, доска и бэклог. Страницы открываются в этой вкладке. Ничего не создаётся и не отправляется.</p>';
    document.body.append(p);
    for(const b of p.querySelectorAll('button'))b.style.cssText='margin:3px;padding:7px;border-radius:5px;border:0;cursor:pointer;';
    const el=id=>p.querySelector('#rdc-'+id),msg=t=>{el('msg').textContent=t;};
    function empty(id=null){return {version:VERSION,mode:'Proektiva',projectId:id,startedAt:new Date().toISOString(),expires:Date.now()+TTL,queue:[],pages:[],errors:[],omitted:[],running:false,expected:null,diagnostics:[],visited:[]};}
    function load(){try{const x=JSON.parse(sessionStorage.getItem(KEY)||'null');if(x&&x.version===VERSION&&Array.isArray(x.pages)&&Array.isArray(x.queue)&&Array.isArray(x.errors)&&Array.isArray(x.omitted))return x;}catch{}return null;}
    function persist(){try{sessionStorage.setItem(KEY,JSON.stringify(state));return true;}catch{msg('Не удалось сохранить состояние между страницами. Скачай частичный отчёт.');return false;}}
    function visible(node){if(!node||node.closest('#rdc-panel,[hidden],[aria-hidden="true"],select,option,template'))return false;return !!node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden'&&getComputedStyle(node).display!=='none';}
    function pagePath(){return location.pathname.replace(/\/+$/,'')||'/';}
    function discoverId(){
      for(const a of document.querySelectorAll('a[href]')){
        if(!visible(a)||!/^мой проект$/i.test(clean(a.innerText)))continue;
        const u=urlOf(a.getAttribute('href')),m=u?.pathname.match(/^\/projects\/(\d+)\/?$/);
        if(m)return m[1];
      }
      return null;
    }
    function readBody(){
      let raw=(document.body?.innerText||'');
      for(const panel of document.querySelectorAll('#rdc-panel,#rdc-diagnostic,#rdc-ui-diagnostic,#rdc-ui-dock,.rdc-ui-toolbar')){const t=panel.innerText;if(t)raw=raw.replace(t,'');}
      // Ignore task creation/edit forms, not task cards or read-only content.
      for(const form of document.querySelectorAll('form,[role="dialog"],[aria-modal="true"]')){
        if(!visible(form))continue;
        const t=form.innerText||'';
        if(t&&/(?:создание задачи|редактирование задачи|название задачи[\s\S]*описание задачи)/i.test(t))raw=raw.replace(t,'');
      }
      raw=cleanProjectText(raw);
      // The observed backlog renders a trailing creation form even with no task rows.
      if(projectRoute(pagePath(),state?.projectId)==='issues'){
        const marker=raw.match(/(?:^|\n)\s*создание задачи\s*\n\s*название задачи\s*\n/i);
        if(marker&&/планируемая дата завершения задачи/i.test(raw.slice(marker.index)))raw=raw.slice(0,marker.index);
      }
      return clean(raw);
    }
    function snapshot(id,section=null){
      const body=document.body,raw=readBody();
      const detected=projectRoute(pagePath(),id)==='project'?projectSection(raw):null;
      const participants=detected==='project_tasks'?participantSummary(raw):[];
      let text=raw.slice(0,200000);
      if(participants.length){const mark=text.indexOf('задачи участников');text=text.slice(0,mark)+'задачи участников\n'+participants.map(x=>[x.name,x.role,x.active,x.waiting,x.inProgress,x.review,x.completed,x.archived].join(' | ')).join('\n');}
      const links=[],files=[],headings=[],tables=[],controls=[];
      for(const a of body.querySelectorAll('a[href]')){
        if(!visible(a))continue;
        const u=urlOf(a.getAttribute('href'));if(!u)continue;
        const kind=projectRoute(u.pathname.replace(/\/+$/,'')||'/',id);
        const label=clean(a.innerText||a.getAttribute('aria-label')||a.title).slice(0,300);
        if(kind&&!u.search&&!u.hash&&links.length<300)links.push({name:label,url:u.origin+u.pathname,kind});
        if(FILE_EXT.test(u.pathname)&&files.length<100&&!/login|oauth|token|password|delete|submit|download\/private/i.test(u.pathname))files.push({name:label,url:u.origin+u.pathname,note:'Только ссылка; файл не скачивался'});
      }
      for(const h of body.querySelectorAll('h1,h2,h3,h4,[role="heading"]'))if(visible(h)&&headings.length<100)headings.push(clean(h.innerText).slice(0,500));
      for(const t of body.querySelectorAll('table,[role="table"],[role="grid"]')){
        if(!visible(t)||tables.length>=25)continue;
        const rows=[];
        for(const row of t.querySelectorAll('tr,[role="row"]')){
          if(!visible(row)||rows.length>=300)continue;
          rows.push([...row.querySelectorAll('th,td,[role="cell"],[role="columnheader"],[role="gridcell"]')].filter(visible).map(c=>clean(c.innerText).slice(0,3500)));
        }
        if(rows.length)tables.push(rows);
      }
      for(const b of body.querySelectorAll('button,[role="button"],[role="tab"]')){
        if(!visible(b)||controls.length>=150)continue;
        const label=clean(b.innerText||b.getAttribute('aria-label')||b.title).slice(0,250);
        if(label&&!controls.includes(label))controls.push(label);
      }
      const signals=text.split('\n').filter(x=>/срок|дедлайн|защит|аттестац|оценк|балл|руководител|команд|участник|задач|результат|статус|приоритет|проектн/i.test(x)).slice(0,250);
      const kind=section||detected||projectRoute(pagePath(),id)||'manual';
      const taskLinks=links.filter(x=>x.kind==='issue');
      const explicitEmpty=/нет задач|задачи отсутствуют|список пуст|ничего не найдено|нет карточек/i.test(text);
      const boardColumns=kind==='board'?text.split('\n').filter(x=>/^(?:к выполнению|в работе|на проверке|готово|выполнено|завершено|новые|to do|in progress|done)(?:\s*\d+)?$/i.test(x.trim())):[];
      return {url:ORIGIN+pagePath(),kind,section:detected||section,title:clean(document.title),text,headings,tables,links,files,controls,signals,taskLinks,explicitEmpty,boardColumns,participants,participantTableUnverified:kind==='project_tasks'&&!participants.length,contentUnverified:kind==='board'&&!explicitEmpty&&!taskLinks.length&&!boardColumns.length,capturedAt:new Date().toISOString(),possiblyTruncated:raw.length>=200000};
    }
    function save(){
      if(!state||!state.pages.length&&!state.errors.length){msg('Нет данных для выгрузки.');return;}
      const required=['dashboard','project','board','issues','project_tasks'];
      const got=new Set(state.pages.filter(x=>!x.contentUnverified&&!x.participantTableUnverified).map(x=>x.kind));
      const payload={version:VERSION,mode:'Proektiva',projectId:state.projectId,charterEvidence:charterEvidence(state.pages,state.projectId),exportedAt:new Date().toISOString(),pages:state.pages,errors:state.errors,omitted:state.omitted,diagnostics:state.diagnostics||[],coverage:{required,read:required.filter(x=>got.has(x)),missing:required.filter(x=>!got.has(x)),taskDetails:state.pages.filter(x=>x.kind==='issue').length,queuedButNotRead:state.queue.slice(),complete:required.every(x=>got.has(x))&&!state.errors.length&&!state.omitted.length&&!state.queue.length&&!state.pages.some(x=>x.contentUnverified||x.participantTableUnverified),unverifiedSections:state.pages.filter(x=>x.contentUnverified||x.participantTableUnverified).map(x=>x.kind)},limitations:['Собран только видимый текст открытых страниц и ссылки своего проекта.','Карточки без ссылок, скрытые вкладки, пагинация и модальные окна могут потребовать ручного открытия. Пустая или короткая доска не подтверждает отсутствие задач.','Документы перечислены ссылками; никакие формы не отправляются.']};
      const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'}),u=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=u;a.download='Proektiva_Charter_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);
      msg('Выгружено страниц: '+state.pages.length+'\nПропущенные основные разделы: '+payload.coverage.missing.length+'\nОшибок: '+state.errors.length+'\nСкачивание JSON запущено.');
    }
    function put(page){
      const existing=state.pages.findIndex(x=>x.url===page.url&&x.kind===page.kind&&(x.text===page.text||x.contentUnverified));
      if(existing>=0)state.pages[existing]=page;
      else if(state.pages.length<MAX)state.pages.push(page);
      else state.omitted.push({url:page.url,reason:'Лимит страниц'});
    }
    function enqueue(page){
      for(const a of page.links){
        const u=urlOf(a.url),path=u?.pathname.replace(/\/+$/,'')||'/';
        if(!u||!projectRoute(path,state.projectId)||u.search||u.hash)continue;
        if(path===pagePath()||(state.visited||[]).includes(path)||state.pages.some(x=>x.url===ORIGIN+path)||state.queue.includes(path)||state.errors.some(x=>x.url===ORIGIN+path))continue;
        if(state.queue.length+state.pages.length>=MAX){state.omitted.push({url:ORIGIN+path,reason:'Лимит страниц'});continue;}
        state.queue.push(path);
      }
    }
    function boardDiagnostic(){
      const raw=readBody(),frames=[];
      for(const fr of document.querySelectorAll('iframe,frame')){
        const u=publicLink(fr.getAttribute('src'),location.href);
        frames.push({url:u,accessible:!!fr.contentDocument?.body});
        if(frames.length>=20)break;
      }
      return {url:ORIGIN+pagePath(),readyState:document.readyState,textLength:raw.length,visibleText:raw.slice(0,6000),navigationFound:!!discoverId(),frames,visibleLoading:[...document.querySelectorAll('[aria-busy="true"],[role="progressbar"]')].filter(visible).length,capturedAt:new Date().toISOString()};
    }
    async function waitReady(){
      let last='',stable=0;
      const kind=projectRoute(pagePath(),state?.projectId);
      for(let i=0;i<60&&!stopped;i++){
        await sleep(500);
        const raw=readBody(),hasNav=!!discoverId()||/мой проект[\s\S]*доска проекта/i.test(raw);
        if(raw===last)stable++;else stable=0;
        last=raw;
        if(projectReady(raw,kind,hasNav)&&((stable>=3&&i>=5)||i>=18))return true;
        // A board may hide the common navigation completely.
        if(kind==='board'&&i>=8&&stable>=3&&/(?:^|\n)(?:в работе|к выполнению|на проверке|завершено|нет задач|нет карточек|доска пуста|to do|in progress|done)(?:\s*\d+)?(?:\n|$)/i.test(raw))return true;
      }
      if(!stopped&&kind==='board'){
        (state.diagnostics||(state.diagnostics=[])).push(boardDiagnostic());
        // Retain a diagnostic snapshot, never mark an empty shell as confirmed content.
        const page=snapshot(state.projectId,'board');page.contentUnverified=true;
        put(page);
      }
      return false;
    }
    async function captureProjectSections(){
      if(stopped||pagePath()!=='/projects/'+state.projectId)return;
      for(const [label,want] of [['сведения','project'],['задачи','project_tasks']]){
        if(stopped)return;
        if(projectSection(readBody())===want){const page=snapshot(state.projectId,want);put(page);enqueue(page);continue;}
        const candidates=[...document.querySelectorAll('[role="tab"],button,a[href],div,span')].filter(n=>{
          if(!visible(n)||n.closest('form,[role="dialog"],[aria-modal="true"]')||clean(n.innerText).toLowerCase()!==label)return false;
          if(n.tagName==='BUTTON'&&(n.type==='submit'||n.disabled))return false;
          if(n.tagName==='A'){const u=urlOf(n.getAttribute('href'));if(!u||u.search||u.pathname!==pagePath())return false;}
          if(!n.matches('[role="tab"],button,a[href]')&&getComputedStyle(n).cursor!=='pointer')return false;
          return true;
        });
        const unique=candidates.filter(n=>!candidates.some(m=>m!==n&&n.contains(m)));
        if(unique.length!==1){state.omitted.push({url:ORIGIN+pagePath(),reason:'Вкладка «'+label+'» не определена однозначно'});continue;}
        unique[0].click();
        let stable=0,last='',confirmed=false;
        for(let i=0;i<24&&!stopped;i++){
          await sleep(500);
          if(pagePath()!=='/projects/'+state.projectId){state.omitted.push({reason:'Вкладка изменила маршрут'});return;}
          const raw=readBody();stable=raw===last?stable+1:0;last=raw;
          if(projectSection(raw)===want&&stable>=2){confirmed=true;break;}
        }
        if(stopped)return;
        if(!confirmed){state.omitted.push({url:ORIGIN+pagePath(),reason:'Не подтверждена вкладка «'+label+'»'});continue;}
        const page=snapshot(state.projectId,want);put(page);enqueue(page);
      }
    }
    function buttons(on){el('charter').disabled=on;el('auto').disabled=on;el('stop-p').disabled=!on;el('clear').disabled=on;el('add').disabled=on;}
    function finish(){
      active=false;state.running=false;state.expected=null;persist();buttons(false);save();
    }
    function next(){
      if(stopped||Date.now()>state.expires){state.omitted.push({reason:stopped?'Остановлено пользователем':'Лимит времени'});finish();return;}
      const path=state.queue.shift();
      if(!path){finish();return;}
      if(!projectRoute(path,state.projectId)){state.omitted.push({url:path,reason:'Маршрут не разрешён'});next();return;}
      if(path===pagePath()||(state.visited||[]).includes(path)){state.omitted.push({url:ORIGIN+path,reason:'Повторный переход предотвращён'});next();return;}
      state.expected=path;
      if(!persist()){state.running=false;active=false;buttons(false);save();return;}
      msg('Переход: '+path+'\nСобрано: '+state.pages.length);
      location.assign(ORIGIN+path);
    }
    async function resume(){
      if(active)return;active=true;stopped=false;buttons(true);
      msg('Загрузка раздела…\nСобрано страниц: '+state.pages.length);
      try{
        if(state.expected&&state.expected!==pagePath()){
          state.errors.push({url:ORIGIN+state.expected,error:'Переадресация на другой маршрут; автоматический обход остановлен'});finish();return;
        }
        state.visited=state.visited||[];if(!state.visited.includes(pagePath()))state.visited.push(pagePath());persist();
        if(!await waitReady()){
          (state.diagnostics||(state.diagnostics=[])).push(boardDiagnostic());persist();
          state.errors.push({url:ORIGIN+pagePath(),error:'Страница не загрузилась или сбор остановлен'});if(stopped){finish();return;}next();return;
        }
        if(document.querySelector('input[type="password"]')&&[...document.querySelectorAll('input[type="password"]')].some(visible)){state.errors.push({url:ORIGIN+pagePath(),error:'Нужен вход в аккаунт'});finish();return;}
        if(!state.projectId)state.projectId=discoverId();
        if(!state.projectId){state.errors.push({url:ORIGIN+pagePath(),error:'Не найдена видимая ссылка «Мой проект». Открой панель управления.'});finish();return;}
        if(!projectRoute(pagePath(),state.projectId)){state.errors.push({url:ORIGIN+pagePath(),error:'Текущая страница не относится к своему проекту'});finish();return;}
        const page=snapshot(state.projectId);
        if(/страница не найдена|доступ запрещ[её]н|нет доступа|^404\b/i.test(page.text)){state.errors.push({url:page.url,error:'Страница недоступна'});}else{put(page);enqueue(page);if(page.kind==='project'||page.kind==='project_tasks')await captureProjectSections();}
        // Core paths are grounded by the observed navigation links, not guessed identifiers.
        next();
      }catch(e){state.errors.push({url:ORIGIN+pagePath(),error:clean(e.message||e)});finish();}
    }
    state=load()||empty();
    el('auto').onclick=async()=>{
      if(active)return;
      if(pagePath()!=='/'&&!discoverId()){msg('Открой панель управления, чтобы определить свой проект.');return;}
      state=empty(discoverId());state.running=true;state.expected=pagePath();persist();await resume();
    };
    // Single-page charter collection: no location.assign, no persisted auto-resume.
    el('charter').onclick=async()=>{
      if(active)return;
      const id=discoverId()||state?.projectId;
      if(!id||pagePath()!=='/projects/'+id){msg('Открой «Мой проект» вручную, затем нажми эту кнопку. Автоматического перехода не будет.');return;}
      if(!state||state.projectId!==id)state=empty(id);
      state.running=false;state.expected=null;state.queue=[];stopped=false;active=true;buttons(true);persist();
      msg('Сбор текущей страницы и вкладок. Без перезагрузок.');
      try{
        const raw=readBody(),section=projectSection(raw);
        if(raw.length>30){
          const snap=snapshot(id,section||'project');
          if(!section){snap.contentUnverified=true;state.diagnostics.push(boardDiagnostic());}
          put(snap);persist();
        }
        await captureProjectSections();
      }catch(e){state.errors.push({url:ORIGIN+pagePath(),error:clean(e.message||e)});}
      finally{state.queue=[];state.running=false;state.expected=null;active=false;persist();buttons(false);save();}
    };
    el('stop-p').onclick=()=>{stopped=true;if(state){state.running=false;persist();}msg('Остановка…');};
    el('add').onclick=()=>{
      if(!state)state=empty();
      const id=discoverId()||state.projectId;
      if(!id||!projectRoute(pagePath(),id)){msg('Открой раздел своего проекта.');return;}
      state.projectId=id;
      const section=pagePath()==='/projects/'+id?projectSection(readBody()):null;
      put(snapshot(id,section));
      if(section)state.omitted=state.omitted.filter(x=>!(x.reason||'').includes(section==='project_tasks'?'«задачи»':'«сведения»'));
      const path=ORIGIN+pagePath();
      state.errors=state.errors.filter(x=>x.url!==path);
      persist();msg('Сохранено страниц: '+state.pages.length);
    };
    el('export').onclick=save;
    el('clear').onclick=()=>{if(confirm('Очистить локальную выгрузку?')){state=empty();persist();msg('Список очищен.');}};
    if(state.running&&state.expires>Date.now()){resume();}
    else if(state.running){state.running=false;state.omitted.push({reason:'Истёк лимит времени'});persist();msg('Прошлый сбор прерван. Можно скачать частичный JSON.');}
    else if(state.pages.length)msg('Сохранено страниц: '+state.pages.length+'. Можно скачать отчёт или начать новый сбор.');
  }
  if(isProjectiva){projectivaCollector();return;}
  if(isScorm||isBook){manualCapture();return;}
  document.body.append(panel);
  setupDebtAudit();
  if(currentCourseId){
    const lockedButton=document.createElement('button');lockedButton.type='button';lockedButton.textContent='Условия доступа';lockedButton.onclick=()=>{const restrictions=RDCReviewAudit.restrictions(document,location.href);RDCReviewAudit.download('Rosdistant_Course_Restrictions',{schema:'rdc-course-restrictions-v1',version:'1.5.31',courseId:currentCourseId,restrictions});status('Ограничено: '+restrictions.length+'\n'+restrictions.map(r=>r.title+' → '+r.firstSteps.map(x=>x.title).join('; ')).join('\n'));};panel.append(lockedButton);
    $('start').textContent='Собрать этот курс';
    status('Открыт курс '+currentCourseId+'. Будут собраны только его задания и материалы.');
  }
  $('prior').onchange=async()=>{
    prior.clear();const file=$('prior').files?.[0];if(!file)return;
    try{
      if(file.size>35*1024*1024)throw Error('Слишком большой JSON');
      const old=JSON.parse(await file.text());
      if(old.source!==ORIGIN+'/my/study/'&&old.source!==ORIGIN+'/my/study'&&!directCourseId(old.source))throw Error('Это не отчёт Росдистанта');
      for(const item of old.documents?.files||[]){
        const u=urlOf(item.url);
        if(item.status==='downloaded'&&u&&typeof item.path==='string')prior.set(u.href,item.path);
      }
      $('prior-msg').textContent='Найдено ранее скачанных файлов: '+prior.size+'. Включи режим новых документов, если нужен только прирост.';
    }catch(e){$('prior-msg').textContent='Ошибка импорта: '+clean(e.message||e);}
  };
  $('media').onclick=()=>{
    if(!mediaArchive)return;const u=URL.createObjectURL(mediaArchive),a=document.createElement('a');
    a.href=u;a.download='Rosdistant_Video_'+new Date().toISOString().replace(/[:.]/g,'-')+'.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);
  };
  $('start').onclick=start;$('stop').onclick=()=>{controller?.abort();status('Остановка запросов…');};$('save').onclick=save;
})();



/* Assignment queue: native Moodle picker, exact approved file hashes, no destructive replacement. */
(() => {
  'use strict';
  const ORIGIN='https://edu.rosdistant.ru', PATH='/mod/assign/view.php';
  if(window.top!==window.self||location.origin!==ORIGIN||!/^\/(?:my\/study\/?|course\/view\.php|mod\/assign\/view\.php)$/.test(location.pathname))return;
  const norm=t=>String(t||'').trim().replace(/\s+/g,' ');
  const name=t=>String(t||'').trim().normalize('NFC');
  const current=new URL(location.href),root=document.querySelector('#region-main')||document.body;
  const approved=[
    ['196548','9728','Функциональное программирование','dd229fe107ec92a7ac1a1baaef7a9284db06e7455f1f83e1374fe554bb4ec0d0'],
    ['196735','11213','Основы программирования','fda4b7e63c0cba169526fb641e9e7d1efeb21ca811b14aaee8b0fcd1094d838c'],
    ['196848','11446','Философия','422a01f1538b0bef949cad052d0262f59f59eab3a374fff6feb7aea344e28c0f'],
    ['196848','11446','Философия','60ce90679b8fb1672e1a44cde8288ced102ffe8968ecf19274f60acdd7423a1f'],
    ['117056','9308','Веб-разработка — ПЗ 1','49f09ea7e039f88b909ed5614ac340d5e4df02d4e46e5ad549fa492d35ebeee3'],
    ['121225','9308','Веб-разработка — ПЗ 2','5fe40d94a79b606b1fb6be6fa55be6e9be867a8913cad4649c6d6c0f89434850'],
    ['121226','9308','Веб-разработка — ПЗ 3','1fd8e5cb937074541e98de343b4249f0f4f5cb7e6961ad470c8dc3ea53befef0'],
    ['121227','9308','Веб-разработка — ПЗ 4','3a352861134908590ebca19cbacf5bebeee7b552f0c62f2b43ba45e5d4f3eca3']
  ];
  // Exact hashes of the two merged ethics PDFs; both required.
  approved.push(
    ['212220','12869','Профессиональная этика — четыре эссе','f20d103bd6ecba940e635c153cea8938edad004ff47d8e773f61d79c58b0c1f2'],
    ['212220','12869','Профессиональная этика — четыре эссе','6876828d0e5d20b2e1b42f2941e64fa2c2f508629511bbfcc86031e266c3d9da']
  );
  const byHash=new Map(approved.map(([id,course,label,sha])=>[sha,id]));
  const targets=new Map(approved.map(([id,course,label])=>[id,{id,course,label,url:ORIGIN+PATH+'?id='+id}]));
  // Known graded assignment IDs; filename hints do not count as approved hashes.
  for(const [id,course,label] of [
    ['212220','12869','Профессиональная этика — четыре эссе'],
    ['129538','9662','Введение в программную инженерию — ПЗ 1'],
    ['129539','9662','Введение в программную инженерию — ПЗ 2'],
    ['129540','9662','Введение в программную инженерию — ПЗ 3'],
    ['129541','9662','Введение в программную инженерию — ПЗ 4'],
    ['228332','1897','Предпринимательская деятельность — устав'],
    ['173402','11754','Управление требованиями — ККР'],
    ['197107','11754','Управление требованиями — практические задания'],
    ['228603','13544','Английский — Final Task 1'],
    ['228608','13544','Английский — Final Task 2'],
    ['228613','13544','Английский — Final Task 3']
  ])targets.set(id,{id,course,label,url:ORIGIN+PATH+'?id='+id});
  function routeAssignmentFilename(filename){
  const n=String(filename||'').normalize('NFC').trim().toLowerCase().replace(/ё/g,'е').replace(/[–—]/g,'-');
  const ext=n.match(/\.([a-z0-9]+)$/)?.[1];
  if(!ext)return '';
  const parts=n.slice(0,-ext.length-1).split('_').map(x=>x.trim().replace(/\s+/g,' '));
  const [discipline,task='']=parts;
  const number=Number(task.match(/^(?:практическое задание|практическая работа|пз)\s*№?\s*([1-4])$/)?.[1]||0);
  const word=ext==='docx'||ext==='doc';
  if(discipline==='профессиональная этика и профессиональные ассоциации'&&ext==='pdf'&&(number||/^(?:практические задания|практические работы|пз)\s*№?\s*(?:1\s*-\s*2|3\s*-\s*4)$/.test(task)))return '212220';
  if(discipline==='введение в программную инженерию'&&number&&((number===4&&ext==='doc')||(number!==4&&ext==='docx')))return ['129538','129539','129540','129541'][number-1];
  if(discipline==='основы web-разработки на базе html и css'&&word&&number)return ['117056','121225','121226','121227'][number-1];
  if(discipline==='философия'&&word&&[1,2].includes(number))return '196848';
  if(discipline==='функциональное программирование'&&word&&parts.length===3)return '196548';
  if(discipline==='основы программирования'&&word&&parts.length===3)return '196735';
  if(['предпринимательская деятельность. управление стартап-проектами','предпринимательская деятельность. управление стартап'].includes(discipline)&&word&&(parts.length===3||/^(устав проекта|устав|практическое задание)$/.test(task)))return '228332';
  if(discipline==='управление требованиями к программному обеспечению'&&word){
    if(/^(ккр|комплексная контрольная работа)$/.test(task))return '173402';
    if(/^(пз|практические задания|практические работы)$/.test(task))return '197107';
  }
  if(discipline==='профессиональный иностранный язык 1'&&(word||ext==='pdf'||ext==='mp3')){
    const num=Number(task.match(/^final task\s*№?\s*([1-3])$/)?.[1]||0);
    if(num)return ['228603','228608','228613'][num-1];
  }
  return '';
}
  function add(raw,label){
    try{const u=new URL(raw,location.href),id=u.searchParams.get('id');if(u.origin!==ORIGIN||u.pathname!==PATH||!/^[1-9]\d*$/.test(id||''))return;
      if(!targets.has(id))targets.set(id,{id,label:norm(label)||'Задание '+id,url:ORIGIN+PATH+'?id='+id});
    }catch{}
  }
  if(current.pathname===PATH)add(current.href,root.querySelector('h2')?.textContent||document.title);
  if(current.pathname==='/course/view.php')for(const a of root.querySelectorAll('a[href]'))add(a.href,a.querySelector('.instancename')?.textContent||a.textContent);
  const el=(tag,txt)=>{const e=document.createElement(tag);if(txt)e.textContent=txt;return e;};
  const btn=t=>{const e=el('button',t);e.type='button';return e;};
  const p=el('section');p.id='rdc-assign-upload';
  p.style.cssText='position:fixed;left:12px;top:75px;z-index:2147483640;width:min(460px,90vw);max-height:75vh;overflow:auto;background:white;color:#222;border:1px solid #aaa;border-radius:8px;box-shadow:0 2px 12px #0003;padding:10px;font:13px Arial,sans-serif';
  const choose=btn('Выбрать файлы'),folder=btn('Выбрать папку'),go=btn('1. Загрузить черновики'),trial=btn('Проверить первый черновик'),send=btn('2. Отправить проверенные черновики'),stop=btn('Стоп'),log=btn('Скачать журнал'),draftLog=btn('Журнал черновиков');
  const pick=el('input'),dir=el('input');for(const e of [pick,dir]){e.type='file';e.multiple=true;e.hidden=true;}
  pick.accept='.docx,.doc,.pdf,.xlsx,.zip,.accdb,.sql,.mp3';dir.setAttribute('webkitdirectory','');
  const list=el('div'),status=el('div');status.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px';
  const lab=el('div','Этап 1 только сохраняет черновики. Этап 2 отдельно проверяет весь сохранённый комплект и отправляет его после явного подтверждения.');
  p.append(el('strong','Пакетная сдача отчётов — 1.5.31'),el('div','Известные файлы назначаются по SHA-256, остальные — по точному названию дисциплины и номеру работы. Назначение по имени можно исправить вручную. Ничего не удаляется.'),choose,folder,pick,dir,list,lab,trial,go,send,stop,log,draftLog,status);document.body.append(p);
  let entries=[],busy=false,reading=false,cancelled=false,worker=null,history=[];
  const logKey='rdc-assignment-last-log-v2', planKey='rdc-assignment-draft-plan-v1';
  let phase='draft';
  let events=[],runId='',activeId='',stage='',startedAt='';
  const trace=el('pre');trace.style.cssText='max-height:180px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;background:#eef2f6;color:#17283b;padding:6px;font:12px monospace';p.append(trace);
  function stored(){try{return JSON.parse(localStorage.getItem(logKey)||'null');}catch{return null;}}
  function persist(){if(!runId)return;try{localStorage.setItem(logKey,JSON.stringify({schema:'rdc-assignment-run-v2',version:'1.5.31',runId,startedAt,phase,history,events}));}catch{}}
  function event(step,detail={}){
    stage=step;const item={time:new Date().toISOString(),id:activeId,step,detail};events.push(item);if(events.length>1500)events.shift();
    trace.textContent=events.slice(-20).map(x=>x.time.slice(11,23)+' '+x.id+' '+x.step+' '+JSON.stringify(x.detail)).join('\n');trace.scrollTop=trace.scrollHeight;
    console.info('[RDC assignment]',item);persist();
  }
  const tell=t=>{status.textContent=t;};
  const previous=stored();if(previous?.events?.length)trace.textContent=previous.events.slice(-20).map(x=>x.time+' '+x.id+' '+x.step).join('\n');
  const delay=ms=>new Promise(r=>setTimeout(r,ms));
  const guard=()=>{if(cancelled)throw Error('Остановлено пользователем');if(!worker||worker.closed)throw Error('Рабочая вкладка закрыта');};
  async function hash(buf){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',buf))].map(x=>x.toString(16).padStart(2,'0')).join('');}
  function plan(){try{const p=JSON.parse(localStorage.getItem(planKey)||'null');return ['1.5.10','1.5.11','1.5.12','1.5.13','1.5.14','1.5.15','1.5.16','1.5.19','1.5.20','1.5.21','1.5.22','1.5.23','1.5.24','1.5.25','1.5.26','1.5.27','1.5.28','1.5.29','1.5.30','1.5.31'].includes(p?.version)&&p?.phase==='draft'&&p?.jobs?.length&&p?.report?.history?.length===p.jobs.length?p:null;}catch{return null;}}
  function controls(){choose.disabled=folder.disabled=busy||reading;go.disabled=trial.disabled=busy||reading||!entries.length;const p=plan();send.disabled=busy||reading||!p||p.completed===true;draftLog.disabled=!p;stop.disabled=!busy;entries.forEach(e=>e.select.disabled=busy||reading||!!e.approved);}
  choose.onclick=()=>{if(!busy&&!reading){pick.value='';pick.click();}};
  folder.onclick=()=>{if(!busy&&!reading){dir.value='';dir.click();}};
  async function load(files){
    if(busy||reading)return;reading=true;entries=[];list.replaceChildren();controls();tell('Проверяю SHA-256...');
    try{
      const bad=[],seen=new Set();
      for(const f of files){
        if(!/\.(docx|doc|pdf|xlsx|zip|accdb|sql|mp3)$/i.test(f.name)||f.name.startsWith('~$')){bad.push(f.name);continue;}
        if(!f.size||f.size>100*1024*1024){bad.push(f.name);continue;}
        const digest=await hash(await f.arrayBuffer());
        if(seen.has(digest)){bad.push('Дубликат: '+f.name);continue;}seen.add(digest);
        const approvedId=byHash.get(digest)||'',hint=routeAssignmentFilename(f.name),id=approvedId||hint,div=el('div');div.style.cssText='margin:6px 0;border-top:1px solid #ddd;padding-top:5px';
        const select=el('select');select.style.width='100%';
        const blank=el('option','Выбери задание вручную');blank.value='';select.append(blank);
        for(const t of targets.values()){const o=el('option',t.label+' ('+t.id+')');o.value=t.id;select.append(o);}
        select.value=targets.has(id)?id:'';div.append(el('div',f.name),select,el('small',approvedId?'SHA-256 известного файла совпадает':hint?'Автоназначение по имени (проверь цель; содержание не проверено)':'Неоднозначное имя — назначение вручную'));list.append(div);
        entries.push({file:f,digest,approved:approvedId,hint,select});
      }
      tell('Выбрано файлов: '+entries.length+'. Назначено автоматически: '+entries.filter(e=>e.select.value).length+'. Проверь список.'+(bad.length?'\nПропущено: '+bad.join('; '):''));
    }catch(e){entries=[];list.replaceChildren();tell('Ошибка выбора: '+e.message);}
    finally{reading=false;controls();}
  }
  pick.onchange=()=>load([...pick.files]);dir.onchange=()=>load([...dir.files]);
  stop.onclick=()=>{cancelled=true;event('stop_requested');tell('Остановка. Не сохраняй неполный редактор.');};
  function downloadReport(report,prefix){const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),u=URL.createObjectURL(blob),a=el('a');a.href=u;a.download=prefix+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);}
  log.onclick=()=>downloadReport(stored()||{schema:'rdc-assignment-run-v2',version:'1.5.31',phase,history,events},'RDC_Assignment_Run_');
  draftLog.onclick=()=>{const p=plan();if(p)downloadReport(p.report,'RDC_Assignment_Drafts_');};
  function view(){
    guard();try{const u=new URL(worker.location.href);if(u.origin!==ORIGIN||u.pathname!==PATH)return null;const d=worker.document;if(d.readyState==='loading')return null;return {u,d,r:d.querySelector('#region-main')};}catch{return null;}
  }
  function snapshot(){
    try{const v=view();if(!v)return {page:'unavailable'};
      const forms=[...v.r.querySelectorAll('form')].slice(0,20).map(f=>formInfo(f));
      const buttons=[...v.r.querySelectorAll('button[type=submit],input[type=submit],input[type=checkbox],input[type=radio]')].slice(0,40).map(e=>({label:e.type==='checkbox'||e.type==='radio'?norm(e.labels?.[0]?.textContent||e.getAttribute('aria-label')):label(e),type:e.type,visible:visible(e),form:formInfo(e.form)}));
      return {id:v.u.searchParams.get('id'),action:cleanAction(v.u.searchParams.get('action')),state:submission(v.r),attachments:[...attachments(v.r).keys()],forms,buttons,managers:v.d.querySelectorAll('.filemanager').length,pickers:[...v.d.querySelectorAll('.file-picker')].filter(visible).length};
    }catch{return {page:'unavailable'};}
  }
  async function wait(fn,why,ms=30000){
    const t=Date.now(),end=t+ms;event('wait_start',{description:why,timeoutMs:ms});
    while(Date.now()<end){guard();const v=fn();if(v){event('wait_ok',{description:why,elapsedMs:Date.now()-t});return v;}await delay(200);}
    event('wait_timeout',{description:why,...snapshot()});throw Error(why);
  }
  const visible=e=>!!e&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!!e.getClientRects().length&&e.ownerDocument.defaultView.getComputedStyle(e).visibility!=='hidden'&&!e.closest('[hidden],[aria-hidden="true"]');
  const label=e=>norm(e.value||e.textContent||e.getAttribute('aria-label'));
  function cleanAction(value){return /^[a-z_]{1,40}$/i.test(String(value||''))?String(value):null;}
  function formInfo(form){
    if(!form)return null;
    try{
      // Named input "action" shadows the HTMLFormElement.action property.
      const raw=form.getAttribute('action')||form.ownerDocument.URL;
      const u=new URL(raw,form.ownerDocument.baseURI||ORIGIN+PATH);
      const ids=[...form.querySelectorAll('input[name="id"]')].map(e=>String(e.value));
      const acts=[...form.querySelectorAll('input[name="action"]')].map(e=>String(e.value));
      const fid=ids.length===1?ids[0]:ids.length?null:u.searchParams.get('id');
      const action=acts.length===1?acts[0]:acts.length?null:u.searchParams.get('action');
      const conflicts=ids.length>1||acts.length>1||(u.searchParams.has('id')&&ids.length===1&&u.searchParams.get('id')!==fid)||(u.searchParams.has('action')&&acts.length===1&&u.searchParams.get('action')!==action);
      return {sameOrigin:u.origin===ORIGIN,path:u.pathname,method:(form.getAttribute('method')||'get').toLowerCase(),id:/^\d+$/.test(fid||'')?fid:null,action:cleanAction(action),conflicts};
    }catch{return null;}
  }
  function formMatches(form,id,actions){
    const f=formInfo(form);return !!f&&f.sameOrigin&&f.path===PATH&&!f.conflicts&&f.id===id&&actions.includes(f.action);
  }
  function unique(arr,msg){if(arr.length!==1){event('selector_failed',{description:msg,count:arr.length,...snapshot()});throw Error(msg+' ('+arr.length+')');}return arr[0];}
  function attachments(r){
    const map=new Map();
    for(const a of r.querySelectorAll('.submissionstatustable a[href*="/assignsubmission_file/submission_files/"]')){
      const n=name(a.textContent);if(n)map.set(n,{name:n,url:a.href});
    }return map;
  }
  function submission(r){
    const table=r.querySelector('.submissionstatustable');if(!table)return '';
    for(const tr of table.querySelectorAll('tr')){
      if(/состояние ответа на задание|submission status/i.test(norm(tr.querySelector('th')?.textContent)))return norm(tr.querySelector('td')?.textContent);
    }return '';
  }
  const submitted=s=>/^(ответ отправлен на оценку|ответ отправлен на оценивание|ответ отправлен на проверку|отправлено на оценку|отправлено на оценивание|отправлено на проверку|отправлено для оценивания|представлено для оценивания|submitted for grading|submitted)$/i.test(norm(s));
  function isSubmitted(r){return !!r&&(submitted(submission(r))||!!r.querySelector('.submissionstatustable td.submissionstatussubmitted'));}
  function isConfirmation(v,t){return !!v&&v.u.searchParams.get('id')===t.id&&v.u.searchParams.get('action')==='submit'&&[...v.r.querySelectorAll('form')].filter(f=>formMatches(f,t.id,['confirmsubmit'])&&formInfo(f)?.method==='post').length===1;}
  function idle(m){return m.classList.contains('fm-loaded')&&!m.classList.contains('fm-loading')&&!m.classList.contains('fm-updating')&&![...m.querySelectorAll('.filemanager-loading,.filemanager-updating,.dndupload-uploadinprogress')].some(visible);}
  function tiles(m){const out=new Map();for(const n of m.querySelectorAll('.fp-content .fp-filename')){if(!visible(n))continue;const s=name(n.textContent);if(s&&s!=='.'&&s!=='..')out.set(s,n);}return out;}
  async function verifyFile(a,e){
    const u=new URL(a.url);if(u.origin!==ORIGIN||!u.pathname.includes('/assignsubmission_file/submission_files/'))throw Error('Недопустимая ссылка на сохранённый файл');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
    try{const res=await fetch(u.href,{credentials:'same-origin',cache:'no-store',signal:controller.signal});
      if(!res.ok||new URL(res.url).origin!==ORIGIN)throw Error('Не удалось скачать вложение для проверки');
      const buf=await res.arrayBuffer();return buf.byteLength===e.file.size&&await hash(buf)===e.digest;
    }finally{clearTimeout(timer);}
  }
  function checkPage(v,t){
    if(!v||v.u.searchParams.get('id')!==t.id||!v.r)throw Error('ID задания изменился');
    const bodyCourse=[...v.d.body.classList].find(c=>/^course-\d+$/.test(c));
    if(t.course&&bodyCourse&&bodyCourse!=='course-'+t.course)throw Error('ID курса не совпадает');
  }
  const summary=async t=>wait(()=>{const v=view();return v?.u.searchParams.get('id')===t.id&&v.r?.querySelector('.submissionstatustable')?v:null;},'Не открылась страница состояния задания');
  async function assertSaved(v,j){
    checkPage(v,j.target);const a=attachments(v.r);
    if(a.size!==j.files.length)throw Error('Количество сохранённых файлов не совпало: '+a.size);
    for(const e of j.files){guard();const item=a.get(name(e.file.name));if(!item||!await verifyFile(item,e))throw Error('SHA-256 сохранённого файла не совпал: '+e.file.name);event('sha256_verified',{file:e.file.name,size:e.file.size,sha256:e.digest});}
  }
  async function pickerUpload(editor,e,expected){
    guard();checkPage(view(),editor.target);
    const m=editor.manager,d=editor.d,W=d.defaultView;
    await wait(()=>idle(m),'Файловый менеджер не готов');
    const add=unique([...m.querySelectorAll('.fp-btn-add a,.fp-btn-add button')].filter(visible),'Кнопка «Добавить» не распознана');event('click_add_file',{file:e.file.name});add.click();
    const pickerId=m.id.replace(/^filemanager-/,'filepicker-');
    if(pickerId===m.id)throw Error('Не распознан ID менеджера');
    const getPicker=()=>{const x=d.getElementById(pickerId);return visible(x)?x:null;};
    const pickRoot=await wait(getPicker,'Не открылся штатный выбор файла');event('picker_opened',{pickerId});
    if(!pickRoot.querySelector('input[type=file][name=repo_upload_file]')||!visible(pickRoot.querySelector('input[type=file][name=repo_upload_file]'))){
      const tab=unique([...pickRoot.querySelectorAll('.fp-repo .fp-repo-name')].filter(x=>visible(x)&&/^(загрузить файл|upload a file)$/i.test(norm(x.textContent))),'Не найдена вкладка загрузки');
      event('click_upload_tab');(tab.closest('a')||tab).click();
    }
    const input=await wait(()=>{const x=getPicker()?.querySelector('input[type=file][name=repo_upload_file]');return visible(x)?x:null;},'Не появилось поле «Вложение»');
    const f=new W.File([e.file],e.file.name,{type:e.file.type,lastModified:e.file.lastModified});
    const dt=new W.DataTransfer();dt.items.add(f);input.files=dt.files;event('file_selected',{name:f.name,size:f.size});
    input.dispatchEvent(new W.Event('input',{bubbles:true}));input.dispatchEvent(new W.Event('change',{bubbles:true}));
    if(input.files.length!==1||input.files[0].name!==f.name||input.files[0].size!==f.size)throw Error('Не удалось установить выбранный файл');
    const title=getPicker()?.querySelector('input[name=title]');if(title&&title.value){title.value='';title.dispatchEvent(new W.Event('change',{bubbles:true}));}
    const upload=unique([...getPicker().querySelectorAll('button.fp-upload-btn')].filter(x=>visible(x)&&/^(загрузить этот файл|upload this file)$/i.test(label(x))),'Не распознана кнопка загрузки');
    guard();checkPage(view(),editor.target);event('click_upload',{file:f.name});upload.click();
    await wait(()=>!getPicker()&&idle(m)&&tiles(m).has(name(f.name)),'Файл не появился после штатной загрузки. Скачай диагностику рабочей вкладки.',90000);
    expected.add(name(f.name));const actual=tiles(m);event('file_uploaded',{file:f.name,count:actual.size});
    if(actual.size!==expected.size||[...expected].some(n=>!actual.has(n)))throw Error('В редакторе неожиданный состав файлов');
  }
  function standardContinue(v,t){
    if(!isConfirmation(v,t))return null;
    const boxes=[...v.r.querySelectorAll('.submitforgrading')];if(boxes.length!==1)return null;
    const box=boxes[0],forms=[...box.querySelectorAll('form')];
    if(forms.length!==1)return null;
    const f=forms[0];if(!formMatches(f,t.id,['confirmsubmit'])||formInfo(f)?.method!=='post')return null;
    if(norm(box.querySelector('h3')?.textContent)!=='Подтвердить отправку ответа')return null;
    const warning=norm(f.querySelector('#fitem_id_confirmmessage .form-control-static')?.textContent);
    if(warning!=='Вы уверены, что хотите представить свою работу для оценивания? Вы больше не сможете изменить свой ответ.')return null;
    const fields=[...f.querySelectorAll('input,button,select,textarea,[contenteditable="true"]')].filter(e=>e.type!=='hidden');
    if(fields.length!==2)return null;
    const ok=fields.find(e=>e.id==='id_submitbutton'&&e.name==='submitbutton'&&e.type==='submit'&&norm(e.value||e.textContent)==='Продолжить');
    const cancel=fields.find(e=>e.id==='id_cancel'&&e.name==='cancel'&&e.type==='submit'&&norm(e.value||e.textContent)==='Отмена');
    if(!ok||!cancel||!visible(ok)||!visible(cancel)||ok.form!==f||cancel.form!==f||ok.hasAttribute('formaction')||ok.hasAttribute('formmethod'))return null;
    if(f.querySelector('[required],input[type=checkbox],input[type=radio],textarea,select'))return null;
    return ok;
  }
  function finalButtons(v,j){
    return [...v.r.querySelectorAll('.submissionaction button[type=submit],.submissionaction input[type=submit]')].filter(e=>visible(e)&&/^(отправить (?:ответ|задание|на оценивание|на проверку)(?: на (?:задание|оценивание|проверку))?|submit assignment)$/i.test(label(e))&&formMatches(e.form,j.target.id,['submit','submitconfirm'])&&!e.hasAttribute('formaction')&&!e.hasAttribute('formmethod'));
  }
  async function inspectSaved(v,j){
    await assertSaved(v,j);const s=submission(v.r);
    if(isSubmitted(v.r))return {status:'submitted',state:s,skipped:true};
    const b=finalButtons(v,j);
    if(b.length!==1)throw Error('Не подтверждён черновик: отдельная кнопка отправки не распознана. Статус: '+s);
    event('draft_verified',{state:s,button:label(b[0]),form:formInfo(b[0].form),count:j.files.length});
    return {status:'saved',state:s,finalButton:label(b[0])};
  }
  async function openSummary(t){
    guard();event('navigate',{target:t.id,course:t.course||null});let previousDoc=null;try{previousDoc=worker.document;}catch{}worker.location.replace(t.url);
    const v=await wait(()=>{const x=view();return x?.d!==previousDoc&&x?.u.searchParams.get('id')===t.id&&x.r?.querySelector('.submissionstatustable')?x:null;},'Не открылась страница состояния задания');checkPage(v,t);event('page_opened',snapshot());return v;
  }
  async function finish(v,j){
    if(phase!=='final')throw Error('Окончательная отправка запрещена на этапе черновиков');
    const result=await inspectSaved(v,j);if(result.status==='submitted')return result;
    guard();checkPage(view(),j.target);
    if(view()?.d!==v.d)throw Error('Страница изменилась');
    const b=unique(finalButtons(v,j),'Отдельная кнопка отправки не распознана');
    event('click_final_submit',{label:label(b),form:formInfo(b.form)});b.click();
    const next=await wait(()=>{const x=view();if(!x||!x.r||x.u.searchParams.get('id')!==j.target.id)return null;if(isSubmitted(x.r))return {done:x};if(x.d!==v.d)return {manual:x};return null;},'После отправки нет подтверждения',30000);
    let done=next.done;
    if(next.manual){
      event('confirmation_required',snapshot());
      const c=view();guard();checkPage(c,j.target);
      const button=c.d===next.manual.d?standardContinue(c,j.target):null;
      if(!button)throw Error('Неизвестная форма подтверждения. Автоматическое нажатие запрещено; проверь рабочую вкладку.');
      if(phase!=='final')throw Error('Отправка запрещена');
      event('click_confirm_continue',{label:'Продолжить',form:formInfo(button.form),verifiedFiles:j.files.length,irreversible:true});
      button.click();
      done=await wait(()=>{const x=view();if(!x||!x.r||x.u.searchParams.get('id')!==j.target.id||x.d===c.d)return null;return isSubmitted(x.r)?x:null;},'Нет подтверждённого статуса после «Продолжить». Повторное нажатие запрещено.',30000);
    }
    await assertSaved(done,j);event('final_verified',snapshot());return {status:'submitted',state:submission(done.r)};
  }
  async function uploadJob(j){
    if(phase!=='draft')throw Error('Загрузка запрещена на этапе отправки');
    const t=j.target,initial=await openSummary(t);
    const old=attachments(initial.r),s=submission(initial.r);
    // Exact already-uploaded files may be skipped or completed; never change an existing different response.
    if(old.size){await assertSaved(initial,j);event('existing_files_verified',{count:old.size,state:s});if(isSubmitted(initial.r)){event('skip_already_submitted',{count:old.size});return {status:'submitted',state:s,skipped:true};}event('resume_saved_draft',{count:old.size});return inspectSaved(initial,j);}
    if(isSubmitted(initial.r)||initial.r.querySelector('.submissionstatusgraded')||!/(ни одной попытки|no attempt|no submission|вы пока не предоставили)/i.test(s))throw Error('Состояние не позволяет безопасно создать новый ответ: '+s);
    const edit=unique([...initial.r.querySelectorAll('.submissionaction button[type=submit],.submissionaction input[type=submit]')].filter(e=>visible(e)&&/^(добавить ответ(?: на задание)?|add submission)$/i.test(label(e))&&formMatches(e.form,t.id,['editsubmission'])),'Не найдена однозначная кнопка добавления ответа');
    guard();event('click_add_answer',{label:label(edit),form:formInfo(edit.form)});edit.click();
    const editor=await wait(()=>{const v=view();if(!v||v.u.searchParams.get('id')!==t.id)return null;const forms=[...v.d.querySelectorAll('.editsubmissionform form')].filter(f=>formMatches(f,t.id,['savesubmission'])&&formInfo(f)?.method==='post');if(forms.length!==1)return null;const managers=[...forms[0].querySelectorAll('.filemanager')].filter(visible);return managers.length===1?{...v,form:forms[0],manager:managers[0],target:t}:null;},'Не распознан редактор Moodle');
    checkPage(editor,t);event('editor_opened',snapshot());await wait(()=>idle(editor.manager),'Файловый менеджер не готов');if(tiles(editor.manager).size||!editor.manager.classList.contains('fm-nofiles'))throw Error('Редактор не пуст; ничего не изменено');
    const restriction=norm(editor.manager.querySelector('.fp-restrictions')?.textContent);
    event('limits',{text:restriction});const max=restriction.match(/максимальное количество прикрепленных файлов:\s*(\d+)/i);
    if(!max)throw Error('Лимит вложений не распознан: '+restriction);if(j.files.length>Number(max[1]))throw Error('Лимит сайта: '+max[1]+' вложений, выбрано '+j.files.length+'. Выбери допустимый полный комплект.');
    const sz=restriction.match(/максимальный размер новых файлов:\s*([\d.,]+)\s*(мбайт|кбайт|гбайт|байт|mb|kb|gb|bytes)/i);
    if(!sz)throw Error('Лимит размера не подтверждён: '+restriction);
    const units=/^(мбайт|mb)$/i.test(sz[2])?1048576:/^(кбайт|kb)$/i.test(sz[2])?1024:/^(гбайт|gb)$/i.test(sz[2])?1073741824:1;
    if(j.files.some(e=>e.file.size>Number(sz[1].replace(',','.'))*units))throw Error('Файл превышает лимит сайта');
    const expected=new Set();for(const e of j.files){tell('Загрузка: '+t.label+'\n'+e.file.name);await pickerUpload(editor,e,expected);}
    await wait(()=>idle(editor.manager),'Менеджер занят');if(tiles(editor.manager).size!==j.files.length||j.files.some(e=>!tiles(editor.manager).has(name(e.file.name))))throw Error('Неполный набор — сохранение отменено');
    const save=unique([...editor.form.querySelectorAll('input#id_submitbutton[name=submitbutton],button#id_submitbutton[name=submitbutton]')].filter(e=>visible(e)&&/^(сохранить|сохранить изменения|save changes)$/i.test(label(e))),'Кнопка сохранения не распознана');
    guard();checkPage(view(),t);event('click_save',{count:j.files.length,form:formInfo(editor.form)});save.click();
    const after=await wait(()=>{const x=view();return x?.d!==editor.d&&x?.u.searchParams.get('id')===t.id&&x.r?.querySelector('.submissionstatustable')?x:null;},'После сохранения не открылась страница состояния');event('saved_page',snapshot());
    await assertSaved(after,j);
    if(isSubmitted(after.r))throw Error('Сайт сам присвоил статус отправленного после сохранения. Остановка: отдельный черновик не подтверждён.');
    const reopened=await openSummary(t);const result=await inspectSaved(reopened,j);
    if(result.status!=='saved')throw Error('После повторного открытия черновик не подтверждён');
    event('draft_persistence_verified',{count:j.files.length});return result;
  }
  function validEthicsSet(names){
    const tasks=names.map(f=>String(f).normalize('NFC').trim().toLowerCase().replace(/[–—]/g,'-').split('_')[1]?.trim()||'');
    if(names.some(f=>!(/\.pdf$/i.test(f))))return false;
    const singles=tasks.map(t=>t.match(/^(?:практическое задание|практическая работа|пз)\s*№?\s*([1-4])$/)?.[1]||'');
    const pairs=tasks.map(t=>t.match(/^(?:практические задания|практические работы|пз)\s*№?\s*(1\s*-\s*2|3\s*-\s*4)$/)?.[1]?.replace(/\s/g,'')||'');
    return (names.length===2&&pairs.sort().join(',')==='1-2,3-4')||(names.length===4&&singles.sort().join(',')==='1,2,3,4');
  }
  function group(){
    const map=new Map(),used=new Set();
    for(const e of entries){const t=targets.get(e.select.value);if(!t||e.approved&&t.id!==e.approved)throw Error('Не назначен файл: '+e.file.name);const key=t.id+'|'+name(e.file.name).toLowerCase();if(used.has(key))throw Error('Дублирующееся имя файла');used.add(key);if(!map.has(t.id))map.set(t.id,{target:t,files:[]});map.get(t.id).files.push(e);}
    for(const j of map.values()){const required=approved.filter(a=>a[0]===j.target.id).map(a=>a[3]);if(j.files.some(e=>e.approved)&&required.some(h=>!j.files.some(e=>e.digest===h)))throw Error('Неполный проверенный комплект: '+j.target.label);
      if(j.target.id==='212220'&&!validEthicsSet(j.files.map(e=>e.file.name)))throw Error('Для этики выбери два PDF (задания 1-2 и 3-4) либо четыре отдельных PDF 1–4, если это разрешено лимитом сайта.');}
    return [...map.values()];
  }
  function fromPlan(p){
    const ids=new Set();
    return p.jobs.map(j=>{
      const t=j.target;
      if(!t||!/^\d+$/.test(t.id)||ids.has(t.id)||t.url!==ORIGIN+PATH+'?id='+t.id||!Array.isArray(j.files)||!j.files.length)throw Error('Повреждён список черновиков');
      ids.add(t.id);const names=new Set();
      const files=j.files.map(e=>{
        if(!e.name||name(e.name)!==e.name||names.has(e.name)||!Number.isSafeInteger(e.size)||e.size<=0||!/^[a-f0-9]{64}$/.test(e.sha256))throw Error('Повреждён список файлов');
        names.add(e.name);return {file:{name:e.name,size:e.size},digest:e.sha256};
      });
      const h=p.report.history.find(h=>h.id===t.id);
      if(!h||!['saved','submitted'].includes(h.status)||JSON.stringify(h.files)!==JSON.stringify(j.files))throw Error('Комплект не совпадает с журналом');
      return {target:t,files};
    });
  }
  function manifest(j){return {target:j.target,files:j.files.map(e=>({name:name(e.file.name),size:e.file.size,sha256:e.digest}))};}
  async function run(first,mode='draft'){
    if(busy||reading)return;let jobs,p;
    try{if(mode==='final'){p=plan();if(!p||p.completed)throw Error('Нет проверенной очереди черновиков');jobs=fromPlan(p);}else jobs=group();}catch(e){tell(e.message);return;}
    if(first)jobs=jobs.slice(0,1);if(!jobs.length)return;
    const final=mode==='final';
    if(!confirm(jobs.map(j=>j.target.label+' ['+j.target.id+']\n'+j.files.map(e=>'  '+e.file.name).join('\n')).join('\n\n')+'\n\n'+(final?'ЭТАП 2: журнал проверен? Повторно проверить все файлы и окончательно отправить на оценивание, включая «Продолжить»? Ответ станет неизменяемым.':'ЭТАП 1: только загрузить и сохранить черновики. Кнопки отправки и «Продолжить» не нажимаются.')+'\nСуществующие другие файлы не будут заменены.'))return;
    if(!worker||worker.closed)worker=window.open('about:blank','_blank');if(!worker){tell('Разреши всплывающие окна.');return;}
    if(!final){try{localStorage.removeItem(planKey);}catch(e){tell('Не удалось сбросить предыдущую очередь: '+e.message);return;}}
    phase=mode;busy=true;cancelled=false;controls();let success=0;runId=crypto.randomUUID();startedAt=new Date().toISOString();history=[];events=[];activeId='';event('queue_start',{jobs:jobs.map(j=>({id:j.target.id,count:j.files.length})),phase,draftRunId:p?.report?.runId||null});
    try{
      if(final){
        // Read-only preflight of the entire queue before any irreversible click.
        for(const j of jobs){guard();activeId=j.target.id;tell('Повторная проверка: '+j.target.label);const v=await openSummary(j.target);const check=await inspectSaved(v,j);event('preflight_verified',{status:check.status,state:check.state});}
        event('preflight_all_verified',{count:jobs.length});
      }
      for(const j of jobs){
        guard();activeId=j.target.id;event('job_start',{label:j.target.label});tell('Задание '+(success+1)+'/'+jobs.length+': '+j.target.label);
        const record={id:j.target.id,files:manifest(j).files,at:new Date().toISOString(),status:'running'};history.push(record);
        try{Object.assign(record,final?await finish(await openSummary(j.target),j):await uploadJob(j));event('job_result',{status:record.status,state:record.state,skipped:!!record.skipped});if(!['saved','submitted'].includes(record.status))throw Error('Не подтверждён результат');success++;}
        catch(e){record.error=String(e.message||e);if(record.status==='running')record.status='error';event('job_error',{message:record.error,failedStage:stage,...snapshot()});throw e;}
      }
      event('queue_verified',{success,total:jobs.length,phase});
      tell('Готово: '+success+'/'+jobs.length+' заданий.\n'+history.map(h=>h.id+': '+(h.skipped?'уже отправлено, пропущено':h.status==='saved'?'черновик сохранён и проверен':'отправлено')+(h.state?' — '+h.state:'')).join('\n')+(final?'\nСкачай журнал отправки.':'\nСкачай журнал черновиков и проверь его до этапа 2.'));
    }catch(e){event('queue_error',{message:String(e.message||e),...snapshot()});tell('Остановка после '+success+'/'+jobs.length+': '+String(e.message||e)+'\nРабочая вкладка открыта. Проверь её; не сохраняй неполный ответ. Скачай журнал и диагностику.');}
    finally{
      event('queue_end',{success,total:jobs.length,cancelled,phase});
      if(success===jobs.length&&!cancelled){
        try{
          if(!final){const report={schema:'rdc-assignment-run-v2',version:'1.5.31',phase,runId,startedAt,history,events};localStorage.setItem(planKey,JSON.stringify({version:'1.5.31',phase:'draft',jobs:jobs.map(manifest),report,completed:false}));downloadReport(report,'RDC_Assignment_Drafts_');}
          else{localStorage.setItem(planKey,JSON.stringify({...p,completed:true}));}
        }catch(e){tell(status.textContent+'\nОшибка сохранения журнала/очереди: '+e.message);}
      }
      busy=false;controls();
    }
  }
  trial.onclick=()=>run(true);go.onclick=()=>run(false);send.onclick=()=>run(false,'final');controls();
  const savedPlan=plan();tell(savedPlan?(savedPlan.completed?'Очередь уже отправлена.':'Сохранена проверенная очередь: '+savedPlan.jobs.length+' заданий. Скачай журнал черновиков перед этапом 2.'):'Выбери папку с восемью отчётами V2 или отдельные файлы.');
})();


/* Engineering 9662: native study queue, visible lecture export, questionnaire checklist.
   No SCORM writes, hidden answer inspection, automatic graded responses or simulated completion. */
(function engineeringInit(retry) {
  'use strict';
  retry=retry||0;
  if(window.top!==window.self||location.origin!=='https://edu.rosdistant.ru'||!document.body)return;
  const ids=['129302','129450','129451','129452','129453','129454','129455','129456','129457','129458','129459','129470'];
  const course='/course/view.php?id=9662', survey='/mod/questionnaire/view.php?id=129490';
  const here=new URL(location.href),id=here.searchParams.get('id'),p=here.pathname;
  const norm=x=>String(x??'').replace(/\s+/g,' ').trim();
  function grade(t){
    const m=norm(t).match(/^(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)$/);
    if(!m)return null;
    const earned=Number(m[1].replace(',','.')),max=Number(m[2].replace(',','.'));
    return max>0&&earned>=0&&earned<=max?{earned,max}:null;
  }
  function inventory(doc){
    return [...ids,'129490'].map((id,i)=>{
      const row=doc.getElementById('module-'+id);
      const type=i<12?'scorm':'questionnaire';
      const link=row?.querySelector('.activityinstance a[href]');
      const title=norm(row?.querySelector('.instancename')?.textContent)|| (i<12?'Лекция '+(i+1):'Анкета');
      let url=null;
      try{const u=new URL(link?.getAttribute('href')||'',location.origin);
        if(u.origin===location.origin&&u.pathname==='/mod/'+type+'/view.php'&&u.searchParams.get('id')===id)url=u.pathname+'?id='+id;
      }catch{}
      const g=grade(row?.querySelector('.gradesoncoursepage')?.textContent);
      return {id,type,title,url,grade:g,state:!row||!url?'unavailable':g===null?'unknown':g.earned===g.max?'full':'pending'};
    });
  }
  const coursePage=p==='/course/view.php'&&id==='9662';
  const lectureView=p==='/mod/scorm/view.php'&&ids.includes(id);
  const lectureTitles=["Лекция 1. О предмете изучения","Лекция 2. Процесс разработки ПО","Лекция 3. Рабочий продукт, дисциплина обязательств, проект","Лекция 4. Архитектура ПО","Лекция 5. Управление требованиями","Лекция 6. Конфигурационное управление","Лекция 7. Управление качеством и тестирование","Лекция 8. Диаграммные техники в работе со знаниями","Лекция 9. MSF","Лекция 10. CMMI","Лекция 11. Методы разработки Agile","Лекция 12. Обзор технологии MS VSTS"];
  const lecturePlayer=p==='/mod/scorm/player.php'&&lectureTitles.includes(norm(document.querySelector('#scorm_toc_title')?.textContent));
  const surveyView=p==='/mod/questionnaire/view.php'&&id==='129490';
  const surveyForm=p==='/mod/questionnaire/complete.php'&&!!document.querySelector('#phpesp_response #qn-22757')&&!!document.querySelector('#phpesp_response #qn-22763');
  if(p==='/mod/scorm/player.php'&&!lecturePlayer&&retry<30){setTimeout(()=>engineeringInit(retry+1),500);return;}
  if(!coursePage&&!lectureView&&!lecturePlayer&&!surveyView&&!surveyForm&&p!=='/mod/scorm/player.php')return;
  if(document.getElementById('rdc-engineering-study'))return;
  const panel=document.createElement('div');panel.id='rdc-engineering-study';
  panel.style.cssText='position:fixed;left:16px;bottom:16px;width:345px;max-width:90vw;max-height:70vh;overflow:auto;background:#142236;color:white;border:1px solid #53677e;border-radius:10px;padding:12px;z-index:2147483647;font:13px/1.4 Arial,sans-serif;box-shadow:0 6px 24px #0005';
  const title=document.createElement('strong');title.textContent='Инженерия — лекции и анкета';panel.append(title);
  const status=document.createElement('div');status.style.cssText='white-space:pre-wrap;margin:8px 0';panel.append(status);
  const controls=document.createElement('div');controls.style.cssText='display:flex;gap:6px;flex-wrap:wrap';panel.append(controls);
  const body=document.createElement('div');body.style.cssText='margin-top:8px';panel.append(body);
  function button(label,fn,where=controls){const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='padding:5px 8px;cursor:pointer';b.addEventListener('click',fn);where.append(b);return b;}
  function save(name,data){RDCReviewAudit.download(name,{version:'1.5.94',capturedAt:new Date().toISOString(),...data});}
  const linkButton=(label,url)=>button(label,()=>location.assign(url));
  // User delegated this specific proposed feedback: 4/4/4, yes. One deliberate launch, one native submission.
  const surveyIntentKey='rdc-engineering-survey-129490-once-v1';
  const surveyPreset=[
    {field:'22757',id:'q22757_40628_4',name:'q22757_40628',question:'Оцените удобство обучения в курсе',label:'Choice 4'},
    {field:'22759',id:'q22759_40629_4',name:'q22759_40629',question:'Оцените, насколько полезными',label:'Choice 4'},
    {field:'22760',id:'q22760_40630_4',name:'q22760_40630',question:'Оцените, насколько задания курса понятны',label:'Choice 4'},
    {field:'22762',id:'auto-rb0001',name:'q22762',question:'Вы порекомендуете этот курс',label:'Да'}
  ];
  function validSurveyIntent(x,now=Date.now()){
    return x?.courseId==='9662'&&x?.activityId==='129490'&&x?.preset==='4-4-4-yes'&&Number.isFinite(x.created)&&now>=x.created&&now-x.created<180000&&['view','form'].includes(x.stage);
  }
  function getSurveyIntent(){try{const x=JSON.parse(sessionStorage.getItem(surveyIntentKey)||'null');return validSurveyIntent(x)?x:null;}catch{return null;}}
  function clearSurveyIntent(){try{sessionStorage.removeItem(surveyIntentKey);}catch{}}
  function setSurveyIntent(stage){sessionStorage.setItem(surveyIntentKey,JSON.stringify({courseId:'9662',activityId:'129490',preset:'4-4-4-yes',created:Date.now(),stage}));}
  function openSurveyForm(){
    const a=document.querySelector('.mod_questionnaire_viewpage .complete a[href]');
    if(!a){clearSurveyIntent();status.textContent='Форма недоступна: возможно, анкета уже отправлена. Проверь баллы.';return;}
    const u=new URL(a.href);
    if(u.origin!==location.origin||u.pathname!=='/mod/questionnaire/complete.php'){clearSurveyIntent();status.textContent='Неожиданный адрес анкеты. Автоматическая отправка отменена.';return;}
    try{setSurveyIntent('form');a.click();}catch(e){clearSurveyIntent();status.textContent='Ошибка запуска: '+e.message;}
  }
  function resolveSurveyPreset(form,doc){
    if(!form||form.id!=='phpesp_response'||String(form.method).toLowerCase()!=='post')throw Error('Не распознана форма анкеты');
    const u=new URL(form.action,location.href);if(u.origin!==location.origin||u.pathname!=='/mod/questionnaire/complete.php')throw Error('Неожиданный адрес формы');
    const required=surveyPreset.map(q=>{
      const fs=doc.getElementById('qn-'+q.field),el=doc.getElementById(q.id);
      if(!fs||!form.contains(fs)||!norm(fs.querySelector('.qn-question')?.textContent).startsWith(q.question)||!el||!fs.contains(el)||el.form!==form||el.type!=='radio'||el.name!==q.name||el.disabled)throw Error('Изменился вопрос '+q.field);
      const label=norm(el.labels?.[0]?.textContent);
      if(q.field==='22762'?label!==q.label:!label.startsWith(q.label+' '))throw Error('Изменился вариант '+q.field);
      const options=[...fs.querySelectorAll('input[type="radio"]')];
      if(options.length!==(q.field==='22762'?2:5))throw Error('Изменилось число вариантов '+q.field);
      if(options.some(x=>x.checked&&x!==el))throw Error('В вопросе уже выбран другой ответ; сохранены твои данные');
      return el;
    });
    const submit=form.querySelector('input[type="submit"][name="submit"]');
    if(!submit||submit.form!==form||submit.disabled||norm(submit.value)!=='Сдать ответы на опрос')throw Error('Не найдена штатная кнопка отправки');
    return {required,submit};
  }
  let surveySubmitted=false;
  function submitSurveyPreset(){
    if(surveySubmitted)return;
    clearSurveyIntent(); // consume before any native submit; never retry automatically
    try{
      const form=document.getElementById('phpesp_response'),{required,submit}=resolveSurveyPreset(form,document);
      for(const el of required)if(!el.checked)el.click();
      if(required.some(el=>!el.checked||!el.isConnected)||!submit.isConnected||submit.disabled)throw Error('Не удалось подтвердить выбранные ответы');
      surveySubmitted=true;status.textContent='Отправляю анкету: 4 / 4 / 4 / Да. Результат проверь на странице курса.';
      submit.click();
    }catch(e){status.textContent='Автоотправка остановлена: '+e.message+'. Повторной отправки не будет.';}
  }
  const batchKey='rdc-engineering-materials-v2';
  const emptyBatch=()=>({schema:'rdc-engineering-batch-v2',courseId:'9662',startedAt:new Date().toISOString(),lectures:{}});
  function readBatch(){try{const x=JSON.parse(localStorage.getItem(batchKey)||'null');if(x?.schema==='rdc-engineering-batch-v2'&&x.courseId==='9662'&&x.lectures&&typeof x.lectures==='object')return x;}catch{}return null;}
  function writeBatch(x){localStorage.setItem(batchKey,JSON.stringify(x));}
  function exportBatch(){const x=readBatch();if(!x){status.textContent='Сначала начни сбор лекций.';return;}save('RDC_Engineering_All_Lectures',{...x,expected:ids.map((id,i)=>({id,title:lectureTitles[i]})),coverage:ids.map(id=>({id,snapshots:x.lectures[id]?.screens?.length||0,contentSeen:!!x.lectures[id]?.contentSeen})),limitations:['Только видимые пользователю материалы; полнота не гарантируется.','Сбор снимков не означает прохождение оцениваемых заданий.','Недоступные фреймы, изображения и Canvas могут требовать отдельных снимков экрана.']});}
  const scanVisible=()=>{const pages=[],seen=new Set(),frames=[];
    const scrub=t=>norm(t).replace(/[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/gu,'[email]').replace(/\b(?:sesskey|csrf(?:token)?|token|password|authorization|apikey|sessionid|access_token|refresh_token)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi,'[redacted]');
    function route(raw,base){try{if(!raw)return null;const u=new URL(raw,base);return {origin:u.origin,path:u.origin===location.origin?u.pathname:null};}catch{return null;}}
    function walk(doc,depth){
      if(!doc||depth>5||seen.has(doc)||pages.length>=20)return;seen.add(doc);
      try{
        const root=doc.querySelector('#scorm_content')||doc.querySelector('#region-main,[role="main"],main')||doc.body;if(!root)return;
        const skip='#rdc-panel,#rdc-engineering-study,#rdc-survey-audit,#rdc-ui-dock,#rdc-ui-diagnostic,#rdc-diagnostic,[hidden],[aria-hidden="true"]';
        const visible=e=>{try{const st=doc.defaultView.getComputedStyle(e);return e.getClientRects().length>0&&st.visibility!=='hidden'&&st.display!=='none'&&!e.closest(skip);}catch{return false;}};
        const controls=[...root.querySelectorAll('button,a[href],input[type="radio"],input[type="checkbox"],[role="button"],[role="radio"],[role="checkbox"],select,textarea')].filter(visible).slice(0,160).map(e=>({tag:e.tagName.toLowerCase(),label:scrub(e.getAttribute('aria-label')||e.innerText||e.labels?.[0]?.innerText||e.title).slice(0,500),disabled:!!e.disabled||e.getAttribute('aria-disabled')==='true'}));
        const text=scrub(root.innerText).slice(0,24000);
        const svgText=[...root.querySelectorAll('svg text,svg title')].filter(visible).map(e=>scrub(e.textContent)).slice(0,120);
        const images=[...root.querySelectorAll('img[alt]')].filter(visible).map(e=>scrub(e.alt)).filter(Boolean).slice(0,100);
        const page={route:route(doc.location.href,location.href),depth,title:scrub(doc.title),visibleText:text,controls,svgText,images,canvas:root.querySelectorAll('canvas').length};pages.push(page);
        for(const f of doc.querySelectorAll('iframe,frame')){
          if(frames.length>=40)break;
          const item={depth:depth+1,source:route(f.getAttribute('src'),doc.location.href),accessible:false};
          try{const child=f.contentDocument;if(child?.body){item.accessible=true;walk(child,depth+1);}}catch{}
          frames.push(item);
        }
      }catch{}
    }
    walk(document,0);
    return {pages,frames,contentSeen:pages.some(x=>x.depth>0&&(x.visibleText.length>30||x.controls.length>0||x.svgText.length>0))};
  };
  const encoder=new TextEncoder();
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

  // Batch exports visible study content only. Never selects or submits answers.
  const runKey='rdc-eng-collection-v3',prefix='rdc-eng-collection-result-v3:',ticket='rdc-eng-collection-ticket-v3';
  const iso=()=>new Date().toISOString();
  const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'null');}catch{return null;}};
  const getRun=()=>read(runKey),putRun=x=>localStorage.setItem(runKey,JSON.stringify(x));
  const logKey='rdc-eng-debug-v1',pageTag=crypto.randomUUID().slice(0,8);
  let logFailure='';
  function safePath(u){try{const x=new URL(u,location.href);return x.origin===location.origin?x.pathname:'[external origin]';}catch{return '[unknown]';}}
  function log(kind,data={}){
    try{
      const r=getRun(),old=read(logKey),items=Array.isArray(old)?old:[];
      items.push({at:iso(),page:pageTag,route:p,lectureId:r?.activeId||id||null,kind,...data});
      while(items.length>400)items.shift();
      let encoded=JSON.stringify(items);while(encoded.length>250000&&items.length>1){items.shift();encoded=JSON.stringify(items);}
      localStorage.setItem(logKey,encoded);
    }catch(e){logFailure=String(e.message||e);}
  }
  function frameReport(){
    const out=[],seen=new Set();
    function visit(d,depth){if(!d||seen.has(d)||depth>5||out.length>=35)return;seen.add(d);
      try{for(const f of d.querySelectorAll('iframe,frame,object')){
        if(out.length>=35)break;
        const x={depth:depth+1,tag:f.tagName.toLowerCase(),id:norm(f.id).slice(0,100),src:safePath(f.getAttribute('src')||f.getAttribute('data')||'about:blank'),width:f.clientWidth,height:f.clientHeight,accessible:false};
        out.push(x);try{const child=f.contentDocument||f.contentWindow?.document;if(child?.body){x.accessible=true;x.path=safePath(child.location.href);x.ready=child.readyState;x.textLength=norm(child.body.innerText).length;visit(child,depth+1);}}catch(e){x.error=String(e.name||'access denied');}
      }}catch(e){out.push({depth,error:String(e.name||e)});}
    }visit(document,0);return out;
  }

  // Opt-in diagnostic recording, only for the twelve known SCORM lectures.
  // Never captures typed values, keystrokes, cookies, hidden fields or raw HTML.
  const recSettingKey='rdc-eng-click-recording-v1',recDataKey='rdc-eng-manual-clicks-v1';
  const recMaxEvents=180,recMaxBytes=420000,recDuration=2*60*60*1000;
  let recError='',recToggle=null,recCount=null,recTimer=null;
  const recAttached=new Map(),recPointers=new Map(),recLastRelease=new WeakMap();
  const recId=()=>lecturePlayer?ids[lectureTitles.indexOf(norm(document.querySelector('#scorm_toc_title')?.textContent))]:lectureView?id:null;
  function recSetting(){
    const x=read(recSettingKey);
    return x?.courseId==='9662'&&typeof x.session==='string'&&Number.isFinite(x.until)&&x.until>Date.now()?x:null;
  }
  function recData(){
    const x=read(recDataKey);
    return x?.schema==='rdc-eng-manual-clicks-v1'&&Array.isArray(x.events)?x:{schema:'rdc-eng-manual-clicks-v1',courseId:'9662',events:[],dropped:0};
  }
  function recClean(value,max=300){
    return norm(value).replace(/[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/gu,'[email]').replace(/(?:\+7|8)[\s()-]*\d{3}[\s()-]*\d{3}[\s()-]*\d{2}[\s()-]*\d{2}(?!\d)/g,'[phone]').replace(/\b(?:sesskey|csrf(?:token)?|token|password|authorization|apikey|sessionid)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi,'[redacted]').replace(/\b[A-Za-z0-9_-]{48,}\b/g,'[redacted]').slice(0,max);
  }
  function recParent(e){return e?.parentElement||e?.getRootNode?.()?.host||null;}
  function recPrivate(e){
    for(let n=e,i=0;n&&i<45;n=recParent(n),i++){
      if(n.matches?.('[id^="rdc-"],[contenteditable]:not([contenteditable="false"]),textarea,input:not([type]),input[type="text"],input[type="email"],input[type="tel"],input[type="password"],input[type="search"],input[type="number"],input[type="hidden"],input[type="file"],[role="textbox"]'))return true;
    }return false;
  }
  function recLocator(e){
    const chain=[];let n=e;
    for(let i=0;n?.nodeType===1&&i<24;i++){
      const tag=n.localName||n.tagName?.toLowerCase(),root=n.getRootNode();
      if(n===n.ownerDocument.documentElement){chain.unshift({tag:'html',nth:1});break;}
      const parent=n.parentElement;
      const siblings=Array.from((parent||root)?.children||[]).filter(x=>x.localName===n.localName);
      chain.unshift({tag,nth:siblings.indexOf(n)+1});
      if(!parent&&root?.host){chain.unshift({shadow:true});n=root.host;}
      else n=parent;
    }
    return chain[0]?.tag==='html'?chain:null;
  }
  function recResolve(d,chain){
    if(!Array.isArray(chain)||chain[0]?.tag!=='html')return null;
    let n=d.documentElement;
    for(const part of chain.slice(1)){
      if(part.shadow){n=n?.shadowRoot;if(!n)return null;continue;}
      n=Array.from(n?.children||[]).filter(x=>x.localName===part.tag)[part.nth-1];
      if(!n)return null;
    }return n?.nodeType===1?n:null;
  }
  function recSelector(chain){
    return Array.isArray(chain)?chain.map(x=>x.shadow?'::shadow':x.tag+':nth-of-type('+x.nth+')').join(' > '):null;
  }
  function recText(e,max=400){
    if(!e||recPrivate(e))return '';
    // Text only from visible elements; never read input.value or hidden markup.
    const w=e.ownerDocument.defaultView;
    if(!e.getClientRects().length||w.getComputedStyle(e).visibility==='hidden'||e.closest('[hidden],[aria-hidden="true"]'))return '';
    if(e.matches('input,textarea,select'))return recClean(Array.from(e.labels||[]).map(l=>l.innerText||'').join(' ')||e.getAttribute('aria-label')||'',max);
    // SVG graphical paths have no useful visible text.
    if(e.namespaceURI==='http://www.w3.org/2000/svg')return recClean(e.getAttribute('aria-label')||'',max);
    // A visible parent may contain a private editor; exclude its contents entirely.
    if(e.querySelector('textarea,[contenteditable]:not([contenteditable="false"]),input:not([type]),input[type="text"],input[type="email"],input[type="tel"],input[type="password"],input[type="search"],input[type="number"]'))return '';
    return recClean(e.innerText||'',max);
  }
  function recNode(e,{children=false,textLimit=350}={}){
    if(!e||e.nodeType!==1||recPrivate(e))return null;
    try{
      const w=e.ownerDocument.defaultView,st=w.getComputedStyle(e),b=e.getBoundingClientRect();
      const attrs={};
      for(const k of ['role','aria-label','aria-checked','aria-selected','aria-pressed','aria-disabled','data-state','type','tabindex','title','draggable']){
        const v=e.getAttribute(k);if(v!==null)attrs[k]=recClean(v,140);
      }
      const chain=recLocator(e),out={tag:e.localName,id:recClean(e.id,120),class:recClean(e.getAttribute('class'),220),text:recText(e,textLimit),selector:recSelector(chain),attrs,rect:{x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)},style:{cursor:st.cursor,pointerEvents:st.pointerEvents,display:st.display,visibility:st.visibility,opacity:st.opacity,background:st.backgroundColor,border:st.borderColor,color:st.color}};
      if(e.matches('input[type="radio"],input[type="checkbox"]'))out.checked=!!e.checked;
      if('disabled' in e)out.disabled=!!e.disabled;
      if(children){
        out.children=Array.from(e.children).filter(x=>!recPrivate(x)&&!x.matches('script,style,iframe,object')).slice(0,8).map(c=>({tag:c.localName,class:recClean(c.getAttribute('class'),150),text:recText(c,140),checked:c.getAttribute('aria-checked'),selected:c.getAttribute('aria-selected')}));
        out.svg=Array.from(e.querySelectorAll('svg,use,path,rect,circle,polyline,polygon,line')).slice(0,12).map(n=>{
          const st=w.getComputedStyle(n),ref=n.getAttribute('href')||n.getAttribute('xlink:href')||'';
          return {tag:n.localName,class:recClean(n.getAttribute('class'),120),ref:/^#[A-Za-z0-9_.:-]{1,100}$/.test(ref)?ref:null,d:recClean(n.getAttribute('d'),180),points:recClean(n.getAttribute('points'),120),fill:st.fill,stroke:st.stroke,opacity:st.opacity,display:st.display,visibility:st.visibility};
        });
      }
      return out;
    }catch{return null;}
  }
  const recControlSelector='.ce-checkbox,.ce-radio,[role="checkbox"],[role="radio"],[role="button"],button,label,input[type="checkbox"],input[type="radio"],select,option,a,[draggable="true"],[tabindex],[class*="matching"],[class*="marker"],[class*="button"]';
  function recTarget(e){
    const target=e.composedPath?.().find(x=>x?.nodeType===1)||e.target;
    return target?.nodeType===1&&!recPrivate(target)?target:null;
  }
  function recSnapshot(target){
    if(!target||recPrivate(target))return null;
    let control=null;const ancestors=[];
    for(let n=target,i=0;n&&i<7;n=recParent(n),i++){
      if(!control&&n.matches?.(recControlSelector))control=n;
      if(i>0&&n!==n.ownerDocument.body&&n!==n.ownerDocument.documentElement){const a=recNode(n,{children:false,textLimit:150});if(a)ancestors.push(a);}
      if(n===n.ownerDocument.body)break;
    }
    return {element:recNode(target,{children:true}),control:control&&control!==target?recNode(control,{children:true}):null,ancestors:ancestors.slice(0,5)};
  }
  function recRef(target){
    if(!target||recPrivate(target))return null;
    const d=target.ownerDocument,chain=recLocator(target);
    let control=null;for(let n=target,i=0;n&&i<7;n=recParent(n),i++)if(n.matches?.(recControlSelector)){control=n;break;}
    return {d,target,chain,control,controlChain:recLocator(control)};
  }
  function recAfter(ref){
    if(!ref)return null;
    const target=ref.target.isConnected?ref.target:recResolve(ref.d,ref.chain);
    const control=ref.control?.isConnected?ref.control:recResolve(ref.d,ref.controlChain);
    return {targetReplaced:target!==ref.target,controlReplaced:control!==ref.control,element:recNode(target,{children:true}),control:control&&control!==target?recNode(control,{children:true}):null};
  }
  function recWrite(session,uid,patch,create=false){
    try{
      if(recSetting()?.session!==session)return false;
      const data=recData();let event=data.events.find(x=>x.uid===uid&&x.session===session);
      if(!event){if(!create)return false;event={uid,session};data.events.push(event);}
      Object.assign(event,patch);
      while(data.events.length>recMaxEvents){data.events.shift();data.dropped=(data.dropped||0)+1;}
      let encoded=JSON.stringify(data);
      while(encoded.length>recMaxBytes&&data.events.length>1){data.events.shift();data.dropped=(data.dropped||0)+1;encoded=JSON.stringify(data);}
      if(encoded.length>recMaxBytes)throw Error('Слишком большой снимок элемента');
      localStorage.setItem(recDataKey,encoded);recError='';recRefreshUI();return true;
    }catch(e){recError=String(e.message||e);recRefreshUI();return false;}
  }
  function recPoint(e){return {x:Math.round(e.clientX||0),y:Math.round(e.clientY||0),button:e.button,pointerType:recClean(e.pointerType||'mouse',20)};}
  function recFrame(d){
    const chain=[];let w=d.defaultView;
    try{for(let i=0;w&&w!==window&&i<6;i++){const f=w.frameElement;if(!f)break;chain.unshift({id:recClean(f.id,100),selector:recSelector(recLocator(f)),path:safePath(w.location.href)});w=w.parent;}}catch{}
    return {path:safePath(d.location.href),chain};
  }
  function recAllowedDoc(d){
    try{
      if(!recId()||!d?.body||d.location.origin!==location.origin)return false;
      if(d===document)return lectureView||lecturePlayer;
      return lecturePlayer&&(/^\/pluginfile\.php\/\d+\/mod_scorm\/content\//.test(d.location.pathname)||/^\/mod\/scorm\//.test(d.location.pathname));
    }catch{return false;}
  }
  function recContext(d){
    let section=null;try{if(d!==document){const sec=sectionOf(d);section={index:sec.index,total:sec.total,heading:recClean(sec.head,180)};}}catch{}
    return {at:iso(),page:pageTag,lectureId:recId(),lectureTitle:lectureTitles[ids.indexOf(recId())]||'',route:p,frame:recFrame(d),section};
  }
  function recNew(session,d,kind,patch){
    const uid=crypto.randomUUID();
    return recWrite(session,uid,{...recContext(d),kind,...patch},true)?uid:null;
  }
  function recScheduleAfter(session,uid,ref){
    if(!uid||!ref)return;
    const observe=label=>{try{if(recSetting()?.session===session)recWrite(session,uid,{[label]:recAfter(ref)});}catch{}};
    // State after the normal handler and after animations/framework rerender.
    setTimeout(()=>observe('after200ms'),200);setTimeout(()=>observe('after900ms'),900);
  }
  function recPointerDown(e){
    if(!e.isTrusted||e.button!==0)return;
    const cfg=recSetting(),target=recTarget(e),d=e.currentTarget;
    if(!cfg||!target||!recAllowedDoc(d))return;
    const ref=recRef(target),point=recPoint(e);
    const uid=recNew(cfg.session,d,'pointer',{before:{point,...recSnapshot(target)}});
    if(uid)recPointers.set(d,{uid,session:cfg.session,ref,point,pointerId:e.pointerId,at:Date.now()});
  }
  function recPointerUp(e){
    if(!e.isTrusted||e.button!==0)return;
    const d=e.currentTarget,cfg=recSetting(),active=recPointers.get(d);
    recPointers.delete(d);
    if(!cfg||!active||active.session!==cfg.session||active.pointerId!==e.pointerId||!recAllowedDoc(d))return;
    const hit=d.elementFromPoint(e.clientX,e.clientY),target=hit?.nodeType===1&&!recPrivate(hit)?hit:recTarget(e);
    const point=recPoint(e),drag=Math.hypot(point.x-active.point.x,point.y-active.point.y)>9;
    const ref=recRef(target)||active.ref;
    recWrite(cfg.session,active.uid,{kind:drag?'drag':'pointer',release:{point,...recSnapshot(target)}});
    recLastRelease.set(d,{...active,ref,releaseAt:Date.now(),drag});
    if(drag)recScheduleAfter(cfg.session,active.uid,ref);
  }
  function recClick(e){
    if(!e.isTrusted||e.button!==0)return;
    const cfg=recSetting(),target=recTarget(e),d=e.currentTarget;
    if(!cfg||!target||!recAllowedDoc(d))return;
    const recent=recLastRelease.get(d);
    recLastRelease.delete(d);
    const snap={point:recPoint(e),...recSnapshot(target)};
    let uid;
    if(recent&&recent.session===cfg.session&&!recent.drag&&Date.now()-recent.releaseAt<900){
      uid=recent.uid;recWrite(cfg.session,uid,{kind:'click',click:snap});
    }else uid=recNew(cfg.session,d,'click',{click:snap,before:recent?.session===cfg.session?undefined:{note:'Нет события pointerdown; например, активация с клавиатуры.'}});
    recScheduleAfter(cfg.session,uid,recRef(target));
  }
  function recRefreshUI(){
    if(!recToggle||!recCount)return;
    const cfg=recSetting(),data=recData();
    recToggle.textContent=cfg?'■ Остановить запись кликов':'● Включить запись кликов';
    recToggle.style.background=cfg?'#9c2424':'';recToggle.style.color=cfg?'white':'';
    recCount.textContent=(cfg?'Запись включена':'Запись выключена')+' · действий: '+data.events.length+(data.dropped?' · старых удалено: '+data.dropped:'')+(recError?' · ошибка: '+recError:'');
  }
  function recDetach(){
    for(const controller of recAttached.values())controller.abort();
    recAttached.clear();recPointers.clear();
    if(recTimer!==null){clearInterval(recTimer);recTimer=null;}
  }
  function recSync(){
    recRefreshUI();
    if(!recSetting()||!(lecturePlayer||lectureView)){recDetach();return;}
    const docs=[document,...(lecturePlayer?lessonDocs():[])].filter(recAllowedDoc);
    for(const [d,controller] of recAttached)if(!docs.includes(d)){controller.abort();recAttached.delete(d);recPointers.delete(d);}
    for(const d of docs)if(!recAttached.has(d)){
      try{
        const controller=new AbortController(),opts={capture:true,passive:true,signal:controller.signal};
        d.addEventListener('pointerdown',recPointerDown,opts);d.addEventListener('pointerup',recPointerUp,opts);d.addEventListener('click',recClick,opts);
        d.addEventListener('pointercancel',()=>recPointers.delete(d),opts);recAttached.set(d,controller);
      }catch(e){recError=String(e.message||e);}
    }
    if(recTimer===null)recTimer=setInterval(recSync,500);
  }
  function recExport(){
    const data=recData();
    save('RDC_Engineering_Manual_Clicks',{...data,recording:recSetting(),limitations:['Только доверенные ручные нажатия и перемещения указателя между нажатием и отпусканием в 12 лекциях курса 9662.','DOM доступен только в iframe того же origin; состояние после клика может отсутствовать при немедленной навигации.','Не записываются введённые значения, пароли, HTML целиком или события клавиатуры.']});
  }
  function recSetup(){
    if(!(coursePage||lectureView||lecturePlayer))return;
    recToggle=button('● Включить запись кликов',()=>{
      try{
        if(recSetting())localStorage.removeItem(recSettingKey);
        else localStorage.setItem(recSettingKey,JSON.stringify({courseId:'9662',session:crypto.randomUUID(),startedAt:iso(),until:Date.now()+recDuration}));
        recError='';recSync();
      }catch(e){recError=String(e.message||e);recRefreshUI();}
    });
    button('Скачать запись кликов',recExport);
    button('Очистить запись кликов',()=>{
      try{localStorage.removeItem(recDataKey);recError='';recRefreshUI();}catch(e){recError=String(e.message||e);recRefreshUI();}
    });
    recCount=document.createElement('div');recCount.style.cssText='width:100%;font-size:12px;opacity:.9';controls.append(recCount);
    window.addEventListener('storage',e=>{if(e.key===recSettingKey||e.key===null)recSync();else if(e.key===recDataKey)recRefreshUI();});
    window.addEventListener('pagehide',recDetach);
    window.addEventListener('pageshow',recSync);
    recSync();
  }

  function downloadLogs(){
    const r=getRun();
    save('RDC_Engineering_Debug',{schema:'rdc-eng-debug-v1',courseId:'9662',page:{path:p,title:norm(document.querySelector('#scorm_toc_title')?.textContent||document.title).slice(0,250),ready:document.readyState,frames:frameReport()},run:r?{state:r.state,activeId:r.activeId,deadline:r.deadline,heartbeat:r.heartbeat,completed:ids.filter(i=>resultOf(r,i)).length}:null,logFailure,events:read(logKey)||[],manualRecording:recSetting(),manualClicks:recData(),manualRecordingError:recError});
    status.textContent='Диагностический журнал скачан.';
  }
  log('page_initialized',{coursePage,lectureView,lecturePlayer,playerTitle:norm(document.querySelector('#scorm_toc_title')?.textContent).slice(0,200),retry,frames:frameReport()});
  button('Скачать лог лекций',downloadLogs);
  const resultKey=(r,id)=>prefix+r.runId+':'+id;
  const answerKey='rdc-eng-answer-review-v1';
  function validateKey(x){
    if(x?.schema!=='rdc-engineering-answer-review-v1'||String(x.courseId)!=='9662'||!Array.isArray(x.items)||x.items.length!==ids.length)throw Error('Неверный формат ключа 9662');
    const seen=new Set(),str=v=>typeof v==='string'&&v.trim().length>0&&v.length<=5000;
    for(const a of x.items){
      if(!ids.includes(String(a.id))||seen.has(String(a.id))||!str(a.prompt)||!str(a.title))throw Error('Неизвестная или повторная лекция');
      seen.add(String(a.id));
      if(a.type==='multiple_choice'){
        if(!Array.isArray(a.options)||!Array.isArray(a.selected)||!a.options.every(str)||!a.selected.length||!a.selected.every(v=>a.options.includes(v))||new Set(a.options).size!==a.options.length||new Set(a.selected).size!==a.selected.length)throw Error('Некорректный выбор: '+a.id);
      }else if(a.type==='matching'){
        if(!Array.isArray(a.left)||!Array.isArray(a.right)||!Array.isArray(a.pairs)||!a.left.every(str)||!a.right.every(str)||a.left.length!==a.right.length||a.pairs.length!==a.left.length||a.pairs.some(p=>!a.left.includes(p?.term)||!a.right.includes(p?.definition))||new Set(a.pairs.map(p=>p.term)).size!==a.left.length||new Set(a.pairs.map(p=>p.definition)).size!==a.right.length)throw Error('Некорректное сопоставление: '+a.id);
      }else throw Error('Неизвестный тип задания');
    }return x;
  }
  function loadKey(){try{return validateKey(read(answerKey));}catch{return null;}}
  function importKey(){
    const file=document.createElement('input');file.type='file';file.accept='.json,application/json';
    file.onchange=async()=>{try{const f=file.files?.[0];if(!f)return;if(f.size>1000000)throw Error('Файл слишком большой');const x=validateKey(JSON.parse(await f.text()));localStorage.setItem(answerKey,JSON.stringify(x));status.textContent='Импортировано '+x.items.length+'/12 ключей. Можно запускать учебную очередь.';}catch(e){status.textContent='Импорт не выполнен: '+e.message;}};
    file.click();
  }
  function showKey(id,question){
    const old=body.querySelector('[data-rdc-lecture-key]');old?.remove();
    const a=loadKey()?.items.find(x=>String(x.id)===id);
    const div=document.createElement('div');div.dataset.rdcLectureKey='1';div.style.cssText='white-space:pre-wrap;border-top:1px solid #53677e;margin-top:8px;padding-top:8px';
    if(!a){div.textContent='Ключ не импортирован. Импортируй JSON на странице курса.';body.append(div);return;}
    const same=norm(question?.text).toLowerCase().includes(norm(a.prompt).toLowerCase());
    div.textContent=(same?'Вопрос совпадает с ключом.':'Внимание: формулировка вопроса не подтверждена. Сверь самостоятельно.')+'\n'+a.prompt+'\n\n'+(a.type==='matching'?a.pairs.map(p=>p.term+' → '+p.definition).join('\n\n'):a.selected.map(v=>'✓ '+v).join('\n\n'))+'\n\n'+(a.explanation||'')+'\n\nПри несовпадении формы проверь варианты вручную.';
    body.append(div);
  }
  // Match only the visible question and full option texts; never use private SCORM answers.
  const keyText=x=>norm(x).normalize('NFKC').toLowerCase().replace(/[«»„“”]/g,'"').replace(/[‐‑‒–—−]/g,'-').replace(/\s*-\s*/g,'-').replace(/[.!?;:]+$/,'').trim();
  const elText=e=>norm(e?.innerText||e?.textContent||'');
  const labelText=e=>norm([...(e?.labels||[])].map(elText).filter(Boolean).join(' ')||e?.getAttribute('aria-label')||elText(e?.closest('label'))||elText(e));
  const usable=e=>e&&e.isConnected&&!e.disabled&&!e.closest('[inert],[disabled],[aria-disabled="true"],.button--disabled');
  const choiceSelector='input[type="checkbox"],input[type="radio"],[role="checkbox"],[role="radio"]';
  function exactNodes(root,text){
    const k=keyText(text);
    return deepElements(root).filter(e=>shown(e)&&keyText(elText(e))===k&&!Array.from(e.children).some(c=>shown(c)&&keyText(elText(c))===k));
  }
  function answerScope(a){
    const hits=lessonDocs().flatMap(d=>actions(d,'ответить').filter(e=>a.type==='matching'?shown(e):usable(e)).map(el=>({d,el})));
    if(hits.length!==1)throw Error('Не найдена единственная кнопка Ответить');
    const {d,el}=hits[0],texts=a.type==='matching'?[...a.left,...a.right]:a.options;
    const prompt=keyText(a.prompt);
    for(let n=el.parentElement,i=0;n&&i<17;n=n.parentElement,i++){
      const t=keyText(elText(n));
      if(t.includes(prompt)&&texts.every(x=>t.includes(keyText(x))))return {d,root:n,submit:el};
    }
    throw Error('Не подтверждено совпадение полного текста вопроса и всех вариантов');
  }
  function getChoice(root,option){
    const k=keyText(option);
    const native=deepElements(root,choiceSelector).filter(e=>usable(e)&&(shown(e)||[...(e.labels||[])].some(shown))&&keyText(labelText(e))===k);
    if(native.length===1)return {node:native[0],click:native[0],kind:'native'};
    if(native.length>1)throw Error('Повторяющийся элемент выбора');
    const nodes=exactNodes(root,option);
    if(nodes.length!==1)throw Error('Неоднозначный текст варианта: '+option.slice(0,100));
    const leaf=nodes[0],chain=[];
    // v1.5.34 trace: P → ce-checkbox__text → DIV → ce-checkbox → checkbox-wrapper.
    // The wrapper has no click handler in this widget; target the actual custom checkbox.
    const ce=leaf.closest('.ce-checkbox,.ce-radio');
    if(ce&&root.contains(ce)&&shown(ce)&&usable(ce)&&keyText(elText(ce))===k)return {node:ce,click:ce,kind:'ce-checkbox'};
    for(let n=leaf,i=0;n&&n!==root&&i<7;n=n.parentElement,i++){
      if(keyText(elText(n))!==k)break;
      if(usable(n)&&shown(n))chain.push(n);
    }
    const semantic=chain.filter(n=>n.matches('label,button,[role="button"],[role="checkbox"],[role="radio"],[tabindex],[onclick],[aria-checked],[aria-selected]')||/(?:answer|option|choice|checkbox|radio|variant|select)[_-]/i.test(String(n.className||'')));
    const row=semantic.at(-1)||chain.at(-1);
    if(!row)throw Error('Вариант недоступен');
    const inside=deepElements(row,'input[type="checkbox"],input[type="radio"]');
    if(inside.length===1&&usable(inside[0]))return {node:inside[0],click:shown(inside[0])?inside[0]:row,kind:'native'};
    // The exact visible option label is the only allowed fallback click target.
    const ptr=chain.find(n=>n.ownerDocument.defaultView.getComputedStyle(n).cursor==='pointer');
    if(!semantic.length&&!ptr)throw Error('Нет распознаваемого интерактивного элемента варианта');
    return {node:row,click:semantic.at(-1)||ptr,kind:'custom'};
  }
  function choiceSignature(item){
    const e=item.node,w=e.ownerDocument.defaultView;
    const nodes=[e,...e.querySelectorAll('svg,use,path,rect,circle,polyline,polygon,line,[aria-checked],[aria-selected],.ce-checkbox__icon,.ce-radio__icon')].slice(0,40);
    return JSON.stringify(nodes.map(n=>{
      const st=w.getComputedStyle(n);
      const attrs=['class','aria-checked','aria-selected','aria-pressed','data-state','href','xlink:href','d','points','fill','stroke','opacity','visibility','display'].map(k=>[k,String(n.getAttribute(k)||'').slice(0,500)]);
      return [n.tagName,attrs,st.display,st.visibility,st.opacity,st.fill,st.stroke,st.backgroundColor,st.borderColor];
    }));
  }
  // Determine the actual glyph, never the transient :hover/focus stroke or fill.
  // The checked path and two-rect unchecked glyph were captured in lectures 3 and 4.
  function checkboxGlyphState(parts){
    const checkedPath='M2 0H16C17.1 0 18 0.89 18 2V16C18 17.1046 17.1046 18 16 18H2C0.89543 18 0 17.1046 0 16V2C0 0.89 0.89 0 2 0ZM2 9L7 14L16 5L14.59 3.58L7 11.17L3.41 7.58L2 9Z'.replace(/\s+/g,'');
    if(parts.length===1&&parts[0].tag==='path'&&String(parts[0].d||'').replace(/\s+/g,'')===checkedPath)return true;
    if(parts.length===2&&parts.every(x=>x.tag==='rect'))return false;
    return null;
  }
  function ceGlyphState(e){
    if(!e.matches('.ce-checkbox'))return null;
    const icons=Array.from(e.querySelectorAll('svg.ce-checkbox__icon')).filter(shown);
    if(icons.length!==1)return null;
    const parts=Array.from(icons[0].querySelectorAll('path,rect,circle,polyline,polygon,line,use')).filter(n=>{
      const st=n.ownerDocument.defaultView.getComputedStyle(n);
      return st.display!=='none'&&st.visibility!=='hidden'&&Number(st.opacity)>0;
    }).map(n=>({tag:n.localName,d:n.getAttribute('d')}));
    return checkboxGlyphState(parts);
  }
  function visualState(item){
    const e=item.node;
    if(e.matches('input[type="radio"],input[type="checkbox"]'))return !!e.checked;
    const group=[e,...deepElements(e,'[aria-checked],[aria-selected],[aria-pressed],input[type="radio"],input[type="checkbox"],[class]')].slice(0,60);
    for(const n of group){
      if(n.matches('input[type="radio"],input[type="checkbox"]'))return !!n.checked;
      for(const attr of ['aria-checked','aria-selected','aria-pressed']){
        const v=n.getAttribute(attr);if(v==='true'||v==='false')return v==='true';
      }
    }
    const tokens=group.flatMap(n=>Array.from(n.classList||[]));
    if(item.kind==='ce-checkbox'){
      const glyph=ceGlyphState(e);if(glyph!==null)return glyph;
      const state=e.getAttribute('data-state');
      if(['checked','selected','on'].includes(state))return true;
      if(['unchecked','unselected','off'].includes(state))return false;
      const markers=[e,...e.querySelectorAll('svg,use,[data-state]')].flatMap(n=>[n.getAttribute('class'),n.getAttribute('href'),n.getAttribute('xlink:href'),n.getAttribute('data-state')]).filter(Boolean);
      if(markers.some(t=>/(?:^|[-_:#])(?:unchecked|unselected|not-checked|not-selected|checkbox-empty|checkbox-off)(?:$|[-_\s])/i.test(t)))return false;
      if(markers.some(t=>/(?:^|[-_:#])(?:checked|selected|checkbox-check|checkbox-on)(?:$|[-_\s])/i.test(t)))return true;
      if(Array.from(e.classList).some(t=>/^(?:ce-checkbox|ce-radio)--(?:active|on|checked|selected)$/.test(t)))return true;
    }
    if(tokens.some(t=>/(?:^|[-_])(?:unchecked|unselected|not-selected|not-checked)(?:$|[-_])/i.test(t)))return false;
    if(tokens.some(t=>/(?:^|[-_])(?:checked|selected|ischecked|isselected)(?:$|[-_])/i.test(t)))return true;
    return null;
  }
  function describeOption(x){
    const e=x.node;return {kind:x.kind,tag:e.tagName,cls:norm(e.getAttribute('class')).slice(0,250),role:e.getAttribute('role'),state:visualState(x),children:deepElements(e,'[class],[aria-checked],[aria-selected]').slice(0,20).map(n=>({tag:n.tagName,cls:norm(n.getAttribute('class')).slice(0,160),checked:n.getAttribute('aria-checked'),selected:n.getAttribute('aria-selected')}))};
  }
  function captureAnswerControls(a,scope){
    const root=scope?.root||lessonDocs().find(d=>actions(d,'ответить').length===1)?.body;
    if(!root)return {reason:'no_question_root'};
    return {type:a?.type||'unknown',nodes:(a?.type==='matching'?[...a.left,...a.right]:a?.options||[]).map(t=>({text:t,nodes:exactNodes(root,t).slice(0,3).map(e=>{const out=[];for(let n=e,i=0;n&&n!==root&&i<5;n=n.parentElement,i++)out.push({tag:n.tagName,cls:norm(n.getAttribute('class')).slice(0,180),role:n.getAttribute('role'),cursor:n.ownerDocument.defaultView.getComputedStyle(n).cursor,children:Array.from(n.children).slice(0,12).map(c=>({tag:c.tagName,cls:norm(c.getAttribute('class')).slice(0,150),role:c.getAttribute('role'),checked:c.getAttribute('aria-checked')}))});return out;})})),selects:deepElements(root,'select').filter(shown).map(e=>({label:labelText(e).slice(0,150),options:[...e.options].map(o=>norm(o.textContent)).slice(0,20)}))};
  }
  const shortWait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  // Recorded lecture-1 finalization: native Continue, then the contents icon.
  const finalKey=token=>prefix+'study-final:'+token;
  function finalState(token){return token?read(finalKey(token)):null;}
  function putFinal(token,lectureId,stage,extra={}){
    if(token)localStorage.setItem(finalKey(token),JSON.stringify({id:lectureId,stage,at:iso(),time:Date.now(),...extra}));
  }
  let finalizing=false;
  async function finalizeLecture(lectureId,token=null){
    if(finalizing)return false;
    finalizing=true;
    const guard=()=>{
      if(token){const r=getRun();if(!active(r,lectureId)||r.token!==token||r.mode!=='study')throw Error('Очередь остановлена или изменена');}
      if(!lecturePlayer||recId()!==lectureId)throw Error('Плеер другой лекции');
    };
    const docs=()=>lessonDocs().filter(d=>recAllowedDoc(d)&&d.location.pathname.includes('/mod_scorm/content/'));
    const exact=(e,labels)=>labels.includes(keyText(elText(e)));
    const candidates=(d,selector,labels)=>deepElements(d,selector).filter(e=>shown(e)&&usable(e)&&(!labels||exact(e,labels)));
    const finalSection=d=>{const x=sectionOf(d);return x.index!==null&&x.index===x.total;};
    const hasQuestion=d=>actions(d,'ответить').length>0;
    const finish=d=>candidates(d,'button.ce-button,button.btn-wrapper__btn',['завершить курс']);
    const exit=d=>candidates(d,'button.ce-button,button.btn-wrapper__btn',['выйти из курса']);
    const advance=d=>candidates(d,'.test-content__button button.ce-button,button.ce-button,button.btn-wrapper__btn',['продолжить','далее']);
    const contents=d=>candidates(d,'.navigation-menu__buttons .button__btn-contents',null);
    const single=fn=>{const hits=docs().flatMap(d=>Array.from(new Set(fn(d))).map(el=>({d,el})));return hits.length===1?hits[0]:null;};
    const seen=new Set(),clickedNodes=new WeakSet();
    let lastAction=Date.now(),n=0;
    try{
      guard();
      const saved=finalState(token);
      if(saved?.id===lectureId&&['done','exit_clicked'].includes(saved.stage))return true;
      if(saved?.id===lectureId&&saved.stage==='error')throw Error('Предыдущее завершение требует проверки; повторно кнопки не нажимаю');
      for(const k of saved?.steps||[])seen.add(k);
      const until=Date.now()+45000;
      while(Date.now()<until&&n<8){
        guard();
        let kind='',hit=null;
        if(!seen.has('exit')&&(hit=single(exit)))kind='exit';
        else if(!seen.has('finish')&&(hit=single(d=>!hasQuestion(d)?finish(d):[])))kind='finish';
        else if(!seen.has('finish')&&!seen.has('contents')&&(hit=single(d=>finalSection(d)&&!hasQuestion(d)?advance(d).filter(e=>!clickedNodes.has(e)):[])))kind='advance';
        else if(!seen.has('contents')&&!seen.has('finish')&&(hit=single(d=>finalSection(d)&&!hasQuestion(d)&&!advance(d).length?contents(d):[])))kind='contents';
        if(!hit){
          if(seen.has('contents')&&Date.now()-lastAction>6000&&docs().some(d=>!hasQuestion(d)&&!finalSection(d)&&!finish(d).length&&!exit(d).length)){
            putFinal(token,lectureId,'done',{steps:[...seen]});log('study_finalize_done',{id:lectureId,steps:[...seen]});return true;
          }
          if(seen.has('finish')&&Date.now()-lastAction>12000)break;
          await shortWait(350);continue;
        }
        const {el,d}=hit,w=d.defaultView;
        el.scrollIntoView({block:'center',behavior:'instant'});
        const rect=el.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2;
        const top=d.elementFromPoint(x,y);
        if(!top||!(el===top||el.contains(top))){await shortWait(350);continue;}
        guard();clickedNodes.add(el);seen.add(kind);n++;
        const stage=kind==='exit'?'exit_clicked':kind==='finish'?'finish_clicked':kind==='contents'?'contents_clicked':'continue_clicked';
        const label=lab(el);
        putFinal(token,lectureId,stage,{steps:[...seen],label});
        log('study_finalize_'+kind,{id:lectureId,label,cls:el.getAttribute('class'),path:safePath(d.location.href),steps:[...seen]});
        status.textContent='Завершение: '+(label||kind);
        el.click();lastAction=Date.now();
        if(kind==='exit'){
          log('study_finalize_exit_requested',{id:lectureId,steps:[...seen]});
          status.textContent='Выход нажат. Ожидаю сохранения результата; закрытие окна не обязательно.';
          return true;
        }
        await shortWait(1600);
      }
      if(seen.has('finish')||seen.has('contents')){
        putFinal(token,lectureId,'done',{steps:[...seen],warning:'Следующий элемент завершения не появился'});
        log('study_finalize_done',{id:lectureId,steps:[...seen],warning:'Следующий элемент завершения не появился'});
        return true;
      }
      throw Error('Не найдена кнопка Далее / Продолжить / Завершить курс');
    }catch(e){
      const prior=finalState(token);
      if(token&&active(getRun(),lectureId)&&getRun()?.token===token)putFinal(token,lectureId,'error',{lastStage:prior?.stage||null,steps:[...seenSafe(prior)],error:String(e.message||e)});
      log('study_finalize_stopped',{id:lectureId,stage:prior?.stage||null,error:String(e.message||e),frames:frameReport()});
      status.textContent='Завершение: '+String(e.message||e)+'. Скачай лог лекций.';
      return false;
    }finally{finalizing=false;}
    function seenSafe(prior){return Array.isArray(prior?.steps)?prior.steps:[];}
  }
  let filling=false;
  async function fillVisibleKey(lectureId,{automatic=false,token=null,freshStart=false}={}){
    if(filling)return;
    const a=loadKey()?.items.find(x=>String(x.id)===lectureId);
    if(!a){status.textContent='Импортируй JSON ответов лекций.';return;}
    let scope=null,attemptKey=null,changed=0;filling=true;
    const guard=()=>{if(token){const r=getRun();if(!active(r,lectureId)||r.token!==token)throw Error('Учебная очередь остановлена или изменена');}};
    try{
      guard();scope=answerScope(a);
      if(automatic){
        attemptKey='rdc-eng-fill-once-v1:'+token+':'+lectureId;
        if(sessionStorage.getItem(attemptKey))throw Error('Автозаполнение уже запускалось в этой попытке; проверь выбор вручную');
        sessionStorage.setItem(attemptKey,'1');
      }
      if(a.type==='multiple_choice'){
        const resolve=()=>{
          scope=answerScope(a);
          const items=a.options.map(t=>({...getChoice(scope.root,t),text:t,want:a.selected.some(x=>keyText(x)===keyText(t))}));
          if(new Set(items.map(x=>x.node)).size!==items.length)throw Error('Варианты не имеют уникальных элементов');
          return items;
        };
        let rows=resolve();
        const initial=rows.map(visualState),before=rows.map(choiceSignature);
        log('answer_choice_resolved',{id:lectureId,rows:rows.map(x=>({text:x.text,want:x.want,...describeOption(x)})),freshStart,signatures:before});
        // No visual-signature fallback: hover can change the border even on an
        // unchecked box. Require actual boolean state before changing any choice.
        if(initial.some(v=>v===null))throw Error('Состояние флажков не распознано; автоматическая отправка остановлена');
        for(let i=0;i<rows.length;i++){
          guard();rows=resolve();const row=rows[i],state=visualState(row),sig=choiceSignature(row);
          if(state===null)throw Error('Неизвестное состояние варианта: '+row.text);
          if(state===row.want)continue;
          if(!row.want&&row.node.matches('input[type="radio"],[role="radio"]'))continue;
          if(!usable(row.click))throw Error('Вариант стал недоступен');
          row.click.scrollIntoView({block:'center',behavior:'instant'});
          // Recheck after scrolling, which may change hover styling.
          const current=visualState(row);
          if(current===null)throw Error('Состояние варианта после прокрутки не распознано');
          if(current===row.want)continue;
          row.click.click();changed++;
          let confirmed=false;
          for(let retry=0;retry<8;retry++){
            await shortWait(150);guard();rows=resolve();
            if(visualState(rows[i])===row.want){confirmed=true;break;}
          }
          log('answer_choice_clicked',{id:lectureId,index:i,text:row.text,want:row.want,kind:row.kind,before:sig,after:choiceSignature(rows[i]),state:visualState(rows[i]),confirmed});
          if(!confirmed)throw Error('Не подтверждено изменение флажка: '+row.text);
        }
        rows=resolve();
        const after=rows.map(visualState),afterSignatures=rows.map(choiceSignature);
        const verified=rows.every((x,i)=>after[i]===x.want);
        log('answer_choice_result',{id:lectureId,initial,after,changed,verified,verifiedExplicit:verified,afterSignatures,options:rows.map((x,i)=>({text:x.text,want:x.want,actual:after[i]}))});
        if(!verified)throw Error('Выбор не совпадает с ключом; отправка остановлена');
      }else{
        const selects=deepElements(scope.root,'select').filter(e=>shown(e)&&usable(e));
        if(!selects.length){
          // DOM classes confirmed by lecture 129450 diagnostic.
          const locate=()=>{
            scope=answerScope(a);
            const root=scope.root;
            const groups=deepElements(root,'.exercise-binding__content').filter(shown);
            if(groups.length!==1)throw Error('Неоднозначный блок сопоставления');
            const box=groups[0];
            const find=(text,side)=>{
              const rows=deepElements(box,side==='source'?'.exercise-binding__sources .theme':'.exercise-binding__targets .theme').filter(e=>shown(e)&&keyText(elText(e.querySelector('.theme__text')))===keyText(text));
              if(rows.length!==1)throw Error('Неоднозначная карточка: '+text);
              const point=rows[0].querySelectorAll('.theme__point--'+side);
              if(point.length!==1||!shown(point[0])||!usable(point[0]))throw Error('Маркер недоступен: '+text);
              return {row:rows[0],point:point[0]};
            };
            const left=a.left.map(t=>find(t,'source')),right=a.right.map(t=>find(t,'target'));
            const actual=deepElements(box,'.theme__point--source,.theme__point--target').filter(shown);
            if(actual.length!==left.length+right.length||new Set([...left,...right].map(x=>x.point)).size!==actual.length)throw Error('Число маркеров не совпадает с заданием');
            return {box,left,right};
          };
          const pairs=a.pairs.map(p=>({l:a.left.findIndex(t=>keyText(t)===keyText(p.term)),r:a.right.findIndex(t=>keyText(t)===keyText(p.definition))}));
          if(pairs.some(p=>p.l<0||p.r<0)||pairs.length!==a.left.length||pairs.length!==a.right.length||new Set(pairs.map(p=>p.l)).size!==pairs.length||new Set(pairs.map(p=>p.r)).size!==pairs.length)throw Error('Ключ сопоставления не является полным взаимно однозначным набором');
          const snap=x=>{
            const marker=e=>{
              const w=e.ownerDocument.defaultView;
              return [e.getAttribute('class'),e.getAttribute('style'),e.getAttribute('aria-selected'),e.getAttribute('aria-checked'),e.getAttribute('data-state'),w.getComputedStyle(e).backgroundColor,w.getComputedStyle(e).borderColor,w.getComputedStyle(e).boxShadow];
            };
            const one=y=>JSON.stringify([marker(y.row),marker(y.point)]);
            // Observe ordinary rendered connectors only; no application state or SCORM API.
            const spacer=x.box.querySelector('.exercise-binding__spacer');
            const lines=Array.from(x.box.querySelectorAll('svg line,svg polyline,svg path,[class*="connection"],[class*="connector"],[class*="binding__line"]')).filter(e=>shown(e)&&!e.closest('.theme')).map(e=>[e.localName,e.getAttribute('class'),e.getAttribute('d'),e.getAttribute('points'),e.getAttribute('x1'),e.getAttribute('y1'),e.getAttribute('x2'),e.getAttribute('y2'),e.getAttribute('style')].join('|')).sort();
            return {left:x.left.map(one),right:x.right.map(one),lines,spacer:spacer?Array.from(spacer.children).map(e=>[e.localName,e.getAttribute('class'),e.getAttribute('style'),e.childElementCount]):[]};
          };
          let x=locate(),baseline=snap(x);
          log('answer_binding_start',{id:lectureId,left:a.left.length,right:a.right.length,freshStart,baseline});
          if(!freshStart)throw Error('Для маркеров требуется новая самопроверка без ранее созданных пар');
          if(new Set(baseline.left).size!==1||new Set(baseline.right).size!==1||baseline.lines.length)throw Error('На исходном экране обнаружено различие состояний маркеров или существующие линии');
          const clickPoint=async y=>{
            guard();const e=y.point,d=e.ownerDocument,w=d.defaultView;
            e.scrollIntoView({block:'nearest',behavior:'instant'});
            const b=e.getBoundingClientRect(),cx=b.left+b.width/2,cy=b.top+b.height/2;
            if(cx<0||cy<0||cx>=w.innerWidth||cy>=w.innerHeight)throw Error('Маркер вне видимой области');
            const hit=d.elementFromPoint(cx,cy);
            if(!hit||(hit!==e&&!e.contains(hit)))throw Error('Маркер перекрыт другим элементом');
            e.click();changed++;await shortWait(450);
          };
          for(const [index,pair] of pairs.entries()){
            guard();x=locate();const before=snap(x);
            await clickPoint(x.left[pair.l]);
            x=locate();const selected=snap(x);
            await clickPoint(x.right[pair.r]);
            x=locate();const after=snap(x);
            const changedL=after.left[pair.l]!==before.left[pair.l],changedR=after.right[pair.r]!==before.right[pair.r];
            const connectorAdded=after.lines.length===before.lines.length+1&&before.lines.every(l=>after.lines.includes(l));
            const otherStable=after.left.every((v,i)=>i===pair.l||v===before.left[i])&&after.right.every((v,i)=>i===pair.r||v===before.right[i]);
            const verified=connectorAdded||(changedL&&changedR&&otherStable);
            log('answer_binding_pair',{id:lectureId,index,term:a.left[pair.l],definition:a.right[pair.r],verified,connectorAdded,changedL,changedR,otherStable,before,selected,after});
            if(!verified)throw Error('Не подтверждено создание пары '+(index+1)+'/'+pairs.length+'; проверь соединение и скачай лог');
          }
          x=locate();const done=snap(x);
          if(done.lines.length!==pairs.length&&!(done.left.every((v,i)=>v!==baseline.left[i])&&done.right.every((v,i)=>v!==baseline.right[i])))throw Error('Не подтверждено итоговое состояние всех пар');
          if(!usable(scope.submit))throw Error('После сопоставления кнопка «Ответить» осталась недоступна');
        }else{
          const plan=a.pairs.map(pair=>{
            const term=keyText(pair.term),def=keyText(pair.definition);
            const matches=selects.filter(e=>{
              const opts=[...e.options].filter(o=>!o.disabled&&keyText(o.textContent)===def);if(opts.length!==1)return false;
              if(keyText(labelText(e))===term)return true;
              for(let n=e.parentElement,i=0;n&&n!==scope.root&&i<5;n=n.parentElement,i++){
                const t=keyText(elText(n));if(t.includes(term)&&a.left.filter(x=>t.includes(keyText(x))).length===1)return true;
              }return false;
            });
            return matches.length===1?{el:matches[0],option:[...matches[0].options].find(o=>keyText(o.textContent)===def)}:null;
          });
          if(plan.some(x=>!x)||new Set(plan.map(x=>x?.el)).size!==a.pairs.length)throw Error('Не подтверждены списки выбора');
          for(const x of plan){guard();if(x.el.value!==x.option.value){x.el.value=x.option.value;x.el.dispatchEvent(new x.el.ownerDocument.defaultView.Event('input',{bubbles:true}));x.el.dispatchEvent(new x.el.ownerDocument.defaultView.Event('change',{bubbles:true}));changed++;}}
          if(!plan.every(x=>x.el.selectedOptions[0]===x.option))throw Error('Не удалось подтвердить сопоставления');
        }
        log('answer_matching_result',{id:lectureId,changed,verified:true});
      }
      guard();
      status.textContent='Ответы проставлены и проверены. '+(automatic?'Проверяю штатную кнопку отправки.':'Нажми «Ответить» в плеере.');
      if(automatic){
        let next=null;
        for(let i=0;i<12;i++){
          guard();
          try{
            const candidate=answerScope(a),el=candidate.submit;
            if(usable(el)){
              el.scrollIntoView({block:'center',behavior:'instant'});
              const b=el.getBoundingClientRect(),w=el.ownerDocument.defaultView;
              const hit=el.ownerDocument.elementFromPoint(Math.min(w.innerWidth-1,Math.max(0,b.left+b.width/2)),Math.min(w.innerHeight-1,Math.max(0,b.top+b.height/2)));
              if(hit&&(el===hit||el.contains(hit))){next=candidate;break;}
            }
          }catch{}
          await shortWait(400);
        }
        if(!next)throw Error('Кнопка Ответить не стала доступной или перекрыта');
        guard();putFinal(token,lectureId,'waiting_continue');log('answer_native_submit',{id:lectureId,changed,tag:next.submit.tagName,cls:next.submit.getAttribute('class')});
        next.submit.click();
        await shortWait(1200);
        const remaining=lessonDocs().flatMap(d=>actions(d,'ответить').filter(usable)).length;
        log('answer_submit_observed',{id:lectureId,remaining,playerStatus:norm(document.querySelector('#scorm_tree .yui3-treeview-label')?.textContent).slice(0,180)});
        status.textContent=remaining?'Кнопка нажата; ожидаю обновления результата.':'Ответ принят интерфейсом; завершаю лекцию.';
        const original=getRun();
        if(original?.token===token){
          const watch=setInterval(()=>{
            const now=getRun();
            if(!now||now.runId!==original.runId||now.state==='paused'||Date.now()>original.deadline){clearInterval(watch);return;}
            if((now.state==='running'&&now.activeId&&now.activeId!==lectureId)||now.state==='finished'){
              clearInterval(watch);
              if(window.name!==original.workerName){log('study_close_confirmed_player',{id:lectureId});try{window.close();}catch{}}
            }
          },1000);
        }
        await finalizeLecture(lectureId,token);
      }
    }catch(e){
      log('answer_fill_stopped',{id:lectureId,changed,error:String(e.message||e),diagnostic:captureAnswerControls(a,scope)});
      status.textContent='Автозаполнение: '+String(e.message||e)+'. Скачай лог лекций.';
    }finally{filling=false;}
  }
  function resultOf(r,id){const x=read(resultKey(r,id));return x?.runId===r.runId&&x.id===id?x:null;}
  function active(r,id){return r?.schema==='rdc-eng-collection-v3'&&r.state==='running'&&r.activeId===id&&typeof r.token==='string'&&Date.now()<r.deadline;}
  function ticketMode(r,id){
    if(!active(r,id))return 'no_active_lecture';
    const valid=x=>x?.runId===r.runId&&x.id===id&&x.token===r.token;
    try{if(valid(JSON.parse(sessionStorage.getItem(ticket)||'null')))return 'session';}catch{}
    try{let w=window.opener;for(let i=0;w&&i<3;i++){if(w.location.origin!==location.origin)break;if(valid(JSON.parse(w.sessionStorage.getItem(ticket)||'null')))return 'opener';w=w.opener;}}catch{}
    const cmid=here.searchParams.get('cmid')||here.searchParams.get('id');
    if(lecturePlayer&&cmid===id&&Number.isFinite(r.launchedAt)&&performance.timeOrigin>=r.launchedAt-1000&&performance.timeOrigin<=r.deadline)return 'verified_player_id';
    // Native popup may have no opener; bind only to a recorded launch from the exact view.
    if(lecturePlayer){
      try{
        const from=new URL(document.referrer),launch=read(prefix+'launch:'+r.runId+':'+r.token);
        if(from.origin===location.origin&&from.pathname==='/mod/scorm/view.php'&&from.searchParams.get('id')===id&&launch?.id===id&&launch.token===r.token&&performance.timeOrigin>=launch.at-1000&&performance.timeOrigin<=r.deadline)return 'verified_view_launch';
      }catch{}
    }
    return 'ticket_missing';
  }
  function matchesTicket(r,id){return ['session','opener','verified_player_id','verified_view_launch'].includes(ticketMode(r,id));}
  function exportCollection(){
    const current=getRun(),r=current?.mode==='study'?read('rdc-eng-last-collection-v3'):current;if(!r){status.textContent='Нет пакетного сбора.';return;}
    const summary=ids.map((id,i)=>{const x=resultOf(r,id);return {id,title:lectureTitles[i],state:x?.state||'not_collected',questionVisible:!!x?.question,reason:x?.reason||null};});
    const entries=[],add=(path,obj)=>entries.push({path,bytes:encoder.encode(JSON.stringify(obj,null,2))});
    add('manifest.json',{schema:'rdc-eng-collection-v3',version:'1.5.31',courseId:'9662',startedAt:r.startedAt,exportedAt:iso(),state:r.state,summary,limitations:['Только видимый материал и открытый вопрос.','Следующие вопросы, требующие ответа на предыдущий, не собраны.','Оценки и SCORM-статусы не записываются скриптом.','Недоступные фреймы и Canvas могут требовать снимков экрана.']});
    for(const id of ids){const x=resultOf(r,id);if(x)add('lectures/'+String(ids.indexOf(id)+1).padStart(2,'0')+'_'+id+'.json',x);}
    const url=URL.createObjectURL(new Blob(zipParts(entries),{type:'application/zip'})),a=document.createElement('a');
    a.href=url;a.download='RDC_Engineering_All_Lectures_'+iso().replace(/[:.]/g,'-')+'.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    status.textContent='Архив: '+summary.filter(x=>x.questionVisible).length+'/12 с вопросом, '+summary.filter(x=>x.state!=='not_collected').length+'/12 обработано.';
  }
  function lessonDocs(){
    const out=[],seen=new Set();
    function visit(d,depth){if(!d||seen.has(d)||depth>5||out.length>=20)return;seen.add(d);
      try{if(!d.body||d.location.origin!==location.origin)return;if(depth)out.push(d);for(const f of d.querySelectorAll('iframe,frame,object'))try{visit(f.contentDocument||f.contentWindow?.document,depth+1);}catch{}}catch{}
    }visit(document,0);return out;
  }
  function deepElements(root,selector='*'){
    const out=[],roots=[root],seen=new Set();
    while(roots.length&&seen.size<100&&out.length<30000){
      const x=roots.shift();if(!x||seen.has(x))continue;seen.add(x);
      for(const el of x.querySelectorAll(selector)){out.push(el);if(out.length>=30000)break;}
      for(const el of x.querySelectorAll('*'))if(el.shadowRoot&&!seen.has(el.shadowRoot))roots.push(el.shadowRoot);
    }return out;
  }
  const actionLabels=e=>[e.getAttribute('aria-label'),e.innerText,e.value,e.textContent,e.getAttribute('title')].map(x=>norm(x).toLowerCase()).filter(Boolean);
  const lab=e=>actionLabels(e)[0]||'';
  const actionSelector='button,[role="button"],input[type="button"],input[type="submit"],a,[tabindex],[onclick],summary,[class*="button"],[class*="btn"]';
  function shown(e){try{const st=e.ownerDocument.defaultView.getComputedStyle(e);return e.getClientRects().length>0&&st.visibility!=='hidden'&&st.display!=='none'&&!e.closest('[hidden],[aria-hidden="true"],#rdc-panel,#rdc-engineering-study,#rdc-ui-dock');}catch{return false;}}
  function actions(d,label){
    const hits=deepElements(d,actionSelector).filter(e=>shown(e)&&actionLabels(e).includes(label));
    const native=hits.filter(e=>e.matches('button,[role="button"],input[type="button"],input[type="submit"],a'));
    const candidates=native.length?native:hits.filter(e=>e.matches('[onclick],[tabindex],summary,[class*="button"],[class*="btn"]'));
    return candidates.filter(e=>!candidates.some(other=>other!==e&&other.contains(e)));
  }
  function scrollInfo(d){
    const w=d.defaultView,root=d.scrollingElement||d.documentElement;
    const elements=[...new Set([root,d.body,...deepElements(d)])].filter(Boolean);
    const info=[];
    for(const e of elements){
      if(e.clientHeight<35||e.clientWidth<50||e.scrollHeight-e.clientHeight<12)continue;
      if(e!==root&&e!==d.body&&!shown(e))continue;
      const st=w.getComputedStyle(e);
      info.push({el:e,tag:e.tagName,id:norm(e.id).slice(0,80),cls:norm(e.getAttribute('class')).slice(0,120),overflow:st.overflowY,top:e.scrollTop,height:e.clientHeight,total:e.scrollHeight,area:e.clientHeight*e.clientWidth});
    }
    const ranked=info.filter(x=>x.el===root||x.el===d.body||/^(auto|scroll|overlay|hidden)$/.test(x.overflow)).sort((a,b)=>{const rank=x=>x.el===root||x.el===d.body||/auto|scroll|overlay/.test(x.overflow)?1:0;return rank(b)-rank(a)||b.area-a.area;});
    return {root,info,ranked};
  }
  function layoutReport(d){
    const {root,info,ranked}=scrollInfo(d),w=d.defaultView;
    const describe=x=>({tag:x.tag,id:x.id,cls:x.cls,overflow:x.overflow,top:x.top,height:x.height,total:x.total});
    const visibleActions=deepElements(d,actionSelector).filter(shown).map(e=>({label:lab(e).slice(0,120),tag:e.tagName,id:norm(e.id).slice(0,70)})).filter(x=>x.label);
    return {path:safePath(d.location.href),ready:d.readyState,viewport:w.innerHeight,rootHeight:root?.scrollHeight,rootOverflow:w.getComputedStyle(d.documentElement).overflowY,bodyOverflow:d.body?w.getComputedStyle(d.body).overflowY:null,overflowElements:info.slice(0,25).map(describe),scrollCandidates:ranked.slice(0,15).map(describe),controls:visibleActions.slice(0,40),textHead:norm(d.body?.innerText).slice(0,250),textTail:norm(d.body?.innerText).slice(-450)};
  }
  function studyControl(d,view=false){
    const hits=actions(d,'перейти к изучению').filter(e=>{
      if(e.disabled||e.getAttribute('aria-disabled')==='true')return false;
      if(view&&!e.closest('#region-main,[role="main"],#page-content'))return false;
      if(e.closest('#rdc-engineering-study,#rdc-panel'))return false;
      try{
        if(e.tagName==='A'){
          const raw=e.getAttribute('href')||'';
          if(raw&&raw!=='#'&&!raw.startsWith('#')){
            const u=new URL(raw,d.location.href);
            if(u.origin!==location.origin)return false;
            if(view&&!/^\/mod\/scorm\/(?:view|player)\.php$/.test(u.pathname))return false;
          }
        }
        const f=e.form;
        if(f){const u=new URL(f.action,d.location.href);if(u.origin!==location.origin)return false;if(view&&!/^\/mod\/scorm\/(?:view|player)\.php$/.test(u.pathname))return false;}
      }catch{return false;}
      return true;
    });return {count:hits.length,el:hits.length===1?hits[0]:null};
  }
  function launchFromView(){
    let tries=0,stopped=false,timer=null;
    const initial=getRun();
    if(!matchesTicket(initial,id)){log('view_launch_not_bound',{id,mode:ticketMode(initial,id)});return;}
    const launchKey=prefix+'launch:'+initial.runId+':'+initial.token;
    function done(){stopped=true;if(timer!==null)clearInterval(timer);}
    function tick(){
      if(stopped)return;
      const r=getRun();if(!active(r,id)||r.token!==initial.token){done();log('view_launch_cancelled',{id});return;}
      tries++;
      const launch=read(launchKey);
      if(launch?.token===r.token){done();log('view_launch_already_clicked',{id});return;}
      const found=studyControl(document,true);
      if(tries===1||tries%5===0||found.count)log('view_launch_search',{id,tries,found:found.count,controls:[...document.querySelectorAll('#region-main button,#region-main input[type="submit"],#region-main a.btn,[role="main"] button')].filter(shown).slice(0,20).map(e=>({label:lab(e).slice(0,120),tag:e.tagName}))});
      if(found.count>1){done();status.textContent='Найдено несколько кнопок «Перейти к изучению». Нажми нужную вручную.';log('view_launch_ambiguous',{id,count:found.count});return;}
      if(found.el){
        try{
          const e=found.el;e.scrollIntoView({block:'center',behavior:'instant'});
          // Keep the native form/anchor and its popup behavior intact.
          localStorage.setItem(launchKey,JSON.stringify({id,token:r.token,at:Date.now()}));
          sessionStorage.setItem(ticket,JSON.stringify({runId:r.runId,id,token:r.token}));
          done();log('view_launch_clicked',{id,tag:e.tagName,target:e.form?.target||e.getAttribute('target')||''});
          status.textContent='Нажата «Перейти к изучению». Ожидаю отдельное окно плеера.';e.click();
        }catch(e){done();log('view_launch_error',{id,error:String(e.message||e).slice(0,300)});status.textContent='Ошибка запуска лекции: '+e.message;}
        return;
      }
      if(tries>=40){done();log('view_launch_not_found',{id,tries});status.textContent='Кнопка «Перейти к изучению» не найдена. Возможно, Moodle уже открыл плеер. Проверь отдельное окно.';}
    }
    timer=setInterval(tick,600);tick();window.addEventListener('pagehide',done,{once:true});
  }
  function startButton(d){
    const all=actions(d,'начать').filter(e=>!e.disabled&&e.getAttribute('aria-disabled')!=='true');
    const hits=all.filter(e=>{let n=e.parentElement;for(let i=0;n&&i<12;i++,n=n.parentElement){const t=norm(n.innerText);if(t.length<=5000&&/проверьте\s+себя/i.test(t)&&/балл|прохождени[ея]\s+лекции/i.test(t))return true;}return false;});
    if(hits.length===1)return hits[0];
    const visibleText=norm(d.body?.innerText);
    if(!hits.length&&all.length===1&&/проверьте\s+себя/i.test(visibleText)&&/балл|прохождени[ея]\s+лекции/i.test(visibleText))return all[0];
    return null;
  }
  function matchingText(t){return /сопостав(?:ьте|ить|ление)|установите\s+соответств|соотнесите|составьте\s+пар/i.test(t);}
  function matchingQuestion(n,t){
    const lines=String(n.innerText||'').split(/\r?\n/).map(norm).filter(Boolean);
    const prompt=lines.find(matchingText)||'';
    const instruction=lines.find(x=>/кликните|нажмите|перетащите|маркеры|составить\s+пар/i.test(x))||'';
    const box=n.getBoundingClientRect(),middle=box.left+box.width/2;
    const items=[],seen=new Set();
    for(const e of deepElements(n)){
      if(!shown(e))continue;
      const label=norm(e.innerText||e.textContent);
      if(!label||label.length>1800||matchingText(label)||/^(ответить|начать|кликните|нажмите|перетащите)(?:\s|[.!,:;?]|$)/i.test(label)||label===instruction||label===prompt)continue;
      if([...e.children].some(child=>shown(child)&&norm(child.innerText||child.textContent)))continue;
      const r=e.getBoundingClientRect();if(r.width<2||r.height<2)continue;
      const side=r.left+r.width/2<middle?'left':'right';
      const k=side+'|'+label;if(seen.has(k))continue;seen.add(k);
      items.push({side,text:label,x:Math.round(r.left-box.left),y:Math.round(r.top-box.top)});
      if(items.length>=120)break;
    }
    const column=side=>items.filter(x=>x.side===side).sort((a,b)=>a.y-b.y||a.x-b.x).map(x=>x.text);
    const left=column('left'),right=column('right');
    return {type:'matching',text:t,lines,prompt,instruction,options:[],columns:{left,right},columnsDetected:left.length>=2&&left.length===right.length,visibleItems:items,answerSent:false};
  }
  function questionOf(d){
    const hits=actions(d,'ответить');if(hits.length!==1)return null;let n=hits[0].parentElement;
    for(let i=0;n&&i<14;i++,n=n.parentElement){
      const t=norm(n.innerText);
      if(t.length<25||t.length>24000||/прошлый\s+урок.*следующий\s+урок/i.test(t))continue;
      const opts=deepElements(n,'input[type="radio"],input[type="checkbox"],[role="radio"],[role="checkbox"]').filter(shown);
      if(matchingText(t)){
        const q=matchingQuestion(n,t);
        // Keep the text even when the custom widget's two columns cannot be separated reliably.
        if(t.length>=100&&(q.lines.length>=4||/маркеры|составить\s+пар/i.test(t)))return q;
      }
      if(opts.length>=2||/укажите|выберите|отметьте|вопрос|соответствие/i.test(t)||(/\?/.test(t)&&String(n.innerText||'').split(/\r?\n/).map(norm).filter(Boolean).length>=4))return {type:opts.length?'choice':'text',text:t,lines:String(n.innerText||'').split(/\r?\n/).map(norm).filter(Boolean),options:opts.slice(0,40).map(e=>norm(e.labels?.[0]?.innerText||e.getAttribute('aria-label')||e.closest('label')?.innerText||e.parentElement?.innerText).slice(0,1500)),answerSent:false};
    }return null;
  }
  function scrollStep(d){
    const w=d.defaultView,{root,info,ranked}=scrollInfo(d),details=[];
    for(const x of ranked.slice(0,40)){
      const el=x.el,before=el.scrollTop,max=Math.max(0,el.scrollHeight-el.clientHeight);
      if(before>=max-2)continue;
      const target=Math.min(max,before+Math.max(120,Math.floor(el.clientHeight*.98)));
      try{el.scrollTo({top:target,behavior:'instant'});}catch{el.scrollTop=target;}
      if(el.scrollTop<=before)try{el.scrollTop=target;}catch{}
      const item={tag:x.tag,id:x.id,cls:x.cls,overflow:x.overflow,before,after:el.scrollTop,height:el.clientHeight,total:el.scrollHeight};details.push(item);
      if(el.scrollTop>before){log('scroll_moved',{path:safePath(d.location.href),...item,candidates:ranked.length});return true;}
    }
    const before=w.scrollY;try{w.scrollBy({top:Math.max(180,Math.floor(w.innerHeight*.8)),behavior:'instant'});}catch{}
    const moved=w.scrollY>before;log(moved?'window_scroll_moved':'scroll_no_movement',{path:safePath(d.location.href),before,after:w.scrollY,candidates:ranked.length,overflowElements:info.length,rootHeight:root?.scrollHeight,viewport:w.innerHeight,details});return moved;
  }
  function sectionOf(d){
    const text=norm(d.body?.innerText),head=text.slice(0,500),match=head.match(/#\s*(\d+)\s*из\s*(\d+)/i);
    const index=match?Number(match[1]):null,total=match?Number(match[2]):null;
    const valid=Number.isInteger(index)&&Number.isInteger(total)&&index>=1&&index<=total&&total<=100;
    return {index:valid?index:null,total:valid?total:null,head:head.slice(0,180),key:valid?index+'/'+total:head+'|'+text.slice(-180),length:text.length};
  }
  function nextLessonControl(d){
    const sec=sectionOf(d);
    if(sec.index!==null&&sec.index>=sec.total)return {el:null,reason:'last_section'};
    const label=e=>actionLabels(e).some(t=>/^следующий\s+урок\s+\S/i.test(t)&&!/^следующий\s+урок\s+содержание(?:\s+курса)?$/i.test(t)&&t.length<250);
    const valid=e=>shown(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!e.closest('[inert],.button--disabled,[aria-disabled="true"],:disabled');
    const cards=deepElements(d,'.navigation-menu__buttons .button--right,.button--large.button--right').filter(e=>valid(e)&&label(e));
    const native=deepElements(d,'button,a,[role="button"],[onclick],[tabindex],[class*="button"],[class*="btn"]').filter(e=>valid(e)&&label(e));
    const candidates=(cards.length?cards:native).filter((e,i,arr)=>!arr.some(other=>other!==e&&other.contains(e)));
    if(candidates.length!==1)return {el:null,reason:candidates.length?'ambiguous':'not_found',count:candidates.length};
    const el=candidates[0];
    if(el.tagName==='A'){try{const href=el.getAttribute('href');if(href&&!href.startsWith('#')){const u=new URL(href,d.location.href);if(u.origin!==d.location.origin||!u.pathname.startsWith('/pluginfile.php/'))return {el:null,reason:'external_navigation'};}}catch{return {el:null,reason:'invalid_link'};}}
    return {el,reason:'found',label:actionLabels(el).find(t=>/^следующий\s+урок\s+\S/i.test(t)),section:sec};
  }
  function nextClickTarget(card,retry=false){
    const d=card.ownerDocument,w=d.defaultView;
    if(!shown(card)||card.disabled||card.getAttribute('aria-disabled')==='true'||card.closest('[inert]'))return {target:null,reason:'disabled_or_hidden'};
    const label=actionLabels(card).find(t=>/^следующий\s+урок\s+\S/i.test(t));
    if(!label||/^следующий\s+урок\s+содержание(?:\s+курса)?$/i.test(label))return {target:null,reason:'invalid_label'};
    card.scrollIntoView({block:'center',behavior:'instant'});
    const rect=card.getBoundingClientRect();
    const left=Math.max(0,rect.left),right=Math.min(w.innerWidth,rect.right),top=Math.max(0,rect.top),bottom=Math.min(w.innerHeight,rect.bottom);
    if(right-left<2||bottom-top<2)return {target:null,reason:'outside_viewport'};
    const points=retry?[[.5,.75],[.75,.5],[.25,.5],[.5,.5]]:[[.5,.5],[.5,.75],[.75,.5],[.25,.5]];
    const probes=[];
    for(const [x,y] of points){
      const hit=d.elementFromPoint(left+(right-left)*x,top+(bottom-top)*y);
      const desc=hit?{tag:hit.tagName,cls:norm(hit.getAttribute('class')).slice(0,120),label:lab(hit).slice(0,100)}:null;
      probes.push(desc);
      if(!hit||(hit!==card&&!card.contains(hit)))continue;
      if(hit.closest('[inert],[disabled],[aria-disabled="true"]'))continue;
      const link=hit.closest('a');
      if(link){try{const href=link.getAttribute('href');if(href&&!href.startsWith('#')){const u=new URL(href,d.location.href);if(u.origin!==d.location.origin||!u.pathname.startsWith('/pluginfile.php/'))continue;}}catch{continue;}}
      return {target:hit,reason:'hit_test_ok',probes};
    }
    return {target:null,reason:'covered_or_not_clickable',probes};
  }
  function clickNext(card,retry,id){
    const hit=nextClickTarget(card,retry);
    log('next_lesson_hit_test',{id,retry,reason:hit.reason,probes:hit.probes||[]});
    if(!hit.target)return false;
    hit.target.click();return true;
  }
  function beginCollectionPlayer(id){
    const r=getRun(),mode=ticketMode(r,id);
    log('player_start_attempt',{id,mode,frames:frameReport()});
    if(!matchesTicket(r,id)){status.textContent='Автосбор не привязан: '+mode+'. Скачай лог или нажми «Привязать текущий плеер». ';return false;}
    const lease=prefix+'lease:'+r.runId+':'+r.token;
    if(localStorage.getItem(lease)){log('player_lease_exists',{id});status.textContent='Плеер уже был привязан. Останови и продолжи пакетный сбор.';return false;}
    localStorage.setItem(lease,'1');log('player_started',{id,mode});
    const started=Date.now(),materials=[],events=[];
    let clicked=false,studyClicked=false,stopped=false,steps=0,idle=0,previous='',stable=0,question=null,last='',bytes=0,truncated=false,lastLayout='',lastChange=Date.now(),tickCount=0;
    let pendingNext=null,sectionCount=0,visitedSections=[],seenSections=new Set(),lastScan=0,unrecognizedSince=0,questionCandidate=null;
    const completeSections=new Set();
    let traverse=null,rewindAt=0,rewindTried=false,expectedTotal=null;
    const completePass=sec=>Number.isInteger(sec?.total)&&sec.index===sec.total&&Array.from({length:sec.total},(_,i)=>i+1).every(i=>completeSections.has(i));
    function scrollSurface(d){
      const main=deepElements(d,'.content__main').filter(e=>shown(e)&&e.clientHeight>=35&&e.clientWidth>=50);
      if(main.length===1)return main[0];
      if(main.length>1)return null;
      const {root,ranked}=scrollInfo(d);return ranked[0]?.el||root||null;
    }
    function rewindToContents(d,sec){
      if(rewindAt)return Date.now()-rewindAt<20000;
      if(rewindTried)return false;
      const buttons=deepElements(d,'.navigation-menu__buttons .button__btn-contents').filter(e=>shown(e)&&usable(e));
      if(buttons.length!==1)return false;
      const el=buttons[0];el.scrollIntoView({block:'center',behavior:'instant'});
      const b=el.getBoundingClientRect(),hit=d.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
      if(!hit||(hit!==el&&!el.contains(hit)))return false;
      rewindAt=Date.now();rewindTried=true;studyClicked=false;
      log('traversal_return_contents',{id,from:sec?.index,total:sec?.total});el.click();return true;
    }
    function traverseSection(d,sec){
      const el=scrollSurface(d);
      if(!el)return 'unknown';
      const max=()=>Math.max(0,el.scrollHeight-el.clientHeight);
      const setTop=top=>{try{el.scrollTo({top,behavior:'instant'});}catch{el.scrollTop=top;}};
      if(!traverse||traverse.key!==sec.key||traverse.el!==el){
        traverse={key:sec.key,el,startedAt:Date.now(),bottomAt:0,lastMax:-1,topVerified:false,steps:0};
        completeSections.delete(sec.index);
        setTop(0);log('traversal_section_start',{id,index:sec.index,total:sec.total,top:el.scrollTop,height:el.clientHeight,scrollHeight:el.scrollHeight});
        return 'moving';
      }
      if(!traverse.topVerified){
        if(el.scrollTop>2){setTop(0);return 'moving';}
        traverse.topVerified=true;
      }
      if(d.readyState!=='complete'||Date.now()-traverse.startedAt<750)return 'moving';
      const limit=max(),top=el.scrollTop;
      if(top<limit-2){
        traverse.bottomAt=0;
        const target=Math.min(limit,top+Math.max(20,Math.floor(el.clientHeight*.8)));
        setTop(target);
        if(el.scrollTop>top+0.5){traverse.steps++;steps++;lastChange=Date.now();idle=0;log('traversal_scroll',{id,index:sec.index,total:sec.total,before:top,after:el.scrollTop,max:limit,height:el.clientHeight});}
        else if(Date.now()-traverse.startedAt>25000)return 'blocked';
        return 'moving';
      }
      if(traverse.lastMax!==limit||!traverse.bottomAt){
        traverse.lastMax=limit;traverse.bottomAt=Date.now();return 'moving';
      }
      if(Date.now()-traverse.bottomAt<1200)return 'moving';
      if(!completeSections.has(sec.index)){
        completeSections.add(sec.index);record();
        log('traversal_section_complete',{id,index:sec.index,total:sec.total,top:el.scrollTop,max:limit,steps:traverse.steps,completed:[...completeSections]});
      }
      return 'done';
    }
    const event=kind=>{events.push({at:iso(),kind});log(kind,{id});};
    function record(){
      const snap=scanVisible(),content={pages:snap.pages.filter(x=>x.depth>0),frames:snap.frames,contentSeen:snap.contentSeen};
      const sig=JSON.stringify(content);if(sig===last)return;last=sig;
      if(materials.length<20&&bytes+sig.length<150000){materials.push(content);bytes+=sig.length;}else truncated=true;
    }
    function finish(state,reason){
      if(stopped)return;stopped=true;clearInterval(loop);log('player_finish',{id,state,reason,steps,questionVisible:!!question});
      try{const current=getRun();if(!active(current,id)||current.token!==r.token)return;record();
        const final=scanVisible(),x={schema:'rdc-eng-lecture-v3',runId:r.runId,token:r.token,id,title:lectureTitles[ids.indexOf(id)],state,reason,question,questionCandidate,materials,sections:visitedSections,fullyScrolledSections:[...completeSections],expectedTotal,sectionTransitions:sectionCount,final:final.pages.map(p=>({...p,visibleText:p.visibleText.slice(0,10000)})),frames:final.frames,events,truncated,answerSent:false,finishedAt:iso()};
        while(JSON.stringify(x).length>230000&&x.materials.length){x.materials.shift();x.truncated=true;}
        localStorage.setItem(resultKey(r,id),JSON.stringify(x));log('result_saved',{id,state,materialScreens:materials.length,questionVisible:!!question});status.textContent='Сохранено: '+reason;
        if(r.mode==='study'){if(question)showKey(id,question);status.textContent=question?'Самопроверка открыта. Распознаю элементы ответа.':reason+'. Учебная очередь приостановится.';log('study_player_kept_open',{id});if(question)setTimeout(()=>fillVisibleKey(id,{automatic:true,token:r.token,freshStart:clicked}),350);}
        else if(r.workerName&&window.name===r.workerName){log('keep_worker_open',{id});}
        else setTimeout(()=>window.close(),700);
      }catch(e){log('result_save_error',{id,error:String(e.message||e).slice(0,300)});status.textContent='Ошибка сохранения: '+e.message+'. Плеер оставлен открытым.';}
    }
    function tick(){
      if(stopped)return;const current=getRun();if(!active(current,id)||current.token!==r.token){stopped=true;clearInterval(loop);log('player_stopped',{id,reason:'inactive_or_changed_run'});return;}
      try{
        const docs=lessonDocs();tickCount++;
        const lesson=docs.slice().reverse().find(d=>!(/\/mod\/scorm\/loadSCO\.php$/.test(d.location.pathname))&&norm(d.body?.innerText).length>100);
        const sec=lesson?sectionOf(lesson):null;
        if(pendingNext){
          const changed=sec&&sec.length>0&&(pendingNext.section.index!==null?sec.index===pendingNext.section.index+1&&sec.total===pendingNext.section.total:sec.key!==pendingNext.section.key);
          if(changed){
            log('next_lesson_confirmed',{id,from:pendingNext.section.index,to:sec.index,total:sec.total,label:pendingNext.label});
            pendingNext=null;sectionCount++;idle=0;lastChange=Date.now();lastLayout='';record();
          }else{
            const elapsed=Date.now()-pendingNext.at;
            if(document.hidden){status.textContent='Открой окно лекции: браузер ограничивает фоновые переходы';return;}
            if(elapsed>12000&&!pendingNext.retried&&sec&&sec.index===pendingNext.section.index&&sec.total===pendingNext.section.total){
              const controls=docs.map(nextLessonControl).filter(x=>x.el&&x.label===pendingNext.label);
              if(controls.length===1){const el=controls[0].el;pendingNext.retried=true;log('next_lesson_retry',{id,from:sec.index,label:pendingNext.label});clickNext(el,true,id);return;}
            }
            if(elapsed>60000){log('next_lesson_unconfirmed',{id,expected:pendingNext.section.index===null?null:pendingNext.section.index+1,observed:sec,hidden:document.hidden,layout:docs.map(layoutReport)});finish('partial','Переход к следующему уроку не подтверждён');return;}
            if(elapsed>16000){if(!pendingNext.manualNoted){pendingNext.manualNoted=true;log('next_lesson_manual_needed',{id,observed:sec,label:pendingNext.label,layout:docs.map(layoutReport)});}status.textContent='Переход не состоялся. Нажми «Следующий урок» вручную: '+pendingNext.label+'. Сбор продолжится после перехода.';}else status.textContent='Ожидаю загрузки следующего урока';return;
          }
        }
        if(sec&&!seenSections.has(sec.key)){
          seenSections.add(sec.key);visitedSections.push({index:sec.index,total:sec.total,head:sec.head});record();lastScan=Date.now();
          log('section_detected',{id,index:sec.index,total:sec.total,head:sec.head});
        }
        if(Date.now()-lastScan>=1600){record();lastScan=Date.now();}
        const layout=docs.map(d=>({path:safePath(d.location.href),ready:d.readyState,length:norm(d.body?.innerText).length,root:d.scrollingElement?.scrollHeight,actions:deepElements(d,actionSelector).filter(shown).map(lab).filter(Boolean).slice(0,60)}));
        const layoutKey=JSON.stringify(layout);
        if(layoutKey!==lastLayout){lastLayout=layoutKey;lastChange=Date.now();idle=0;log('lecture_layout_changed',{id,layout});}
        if(tickCount===1||tickCount%16===0)log('lecture_layout_report',{id,layout:docs.map(layoutReport)});
        if(!docs.length||docs.every(d=>/\/mod\/scorm\/loadSCO\.php$/.test(d.location.pathname)||d.readyState==='loading'||!norm(d.body?.innerText))){status.textContent='Ожидаю загрузки содержимого лекции';if(Date.now()-started>100000)finish('partial','Содержимое лекции не загрузилось');return;}
        log('player_tick',{id,steps,idle,clicked,docs:docs.map(d=>({path:safePath(d.location.href),textLength:norm(d.body?.innerText).length,startButtons:actions(d,'начать').length,answerButtons:actions(d,'ответить').length})),frames:docs.length?undefined:frameReport()});
        if(Date.now()-started>210000){finish('partial',docs.length?'Вопрос не распознан за время сбора':'Учебный фрейм недоступен');return;}
        const hasOpenQuestion=docs.some(d=>actions(d,'ответить').length>0);
        if(hasOpenQuestion&&!completePass(sec)&&!clicked){
          if(lesson&&rewindToContents(lesson,sec)){status.textContent='Возвращаюсь к началу лекции для полного просмотра';return;}
          finish('partial','Самопроверка открыта без подтверждения просмотра всех разделов; вернись к содержанию и повтори запуск');return;
        }
        const qs=docs.map(questionOf).filter(Boolean);
        if(qs.length===1){const sig=JSON.stringify(qs[0]);stable=sig===previous?stable+1:1;previous=sig;if(stable>=2){question=qs[0];log('question_type_detected',{id,type:question.type||'unknown',options:question.options?.length||0,left:question.columns?.left?.length||0,right:question.columns?.right?.length||0,columnsDetected:question.columnsDetected??null});event('question_visible');finish('question_collected','Видимый вопрос сохранён без ответа');}return;}
        if(qs.length>1){finish('partial','Несколько областей вопроса');return;}
        const answerDocs=docs.filter(d=>actions(d,'ответить').length>0);
        if(answerDocs.length){
          if(!unrecognizedSince){unrecognizedSince=Date.now();log('unrecognized_question_start',{id,docs:answerDocs.length});}
          if(Date.now()-unrecognizedSince>=6000){
            questionCandidate=answerDocs.map(d=>({path:safePath(d.location.href),text:norm(d.body?.innerText).slice(0,24000),lines:String(d.body?.innerText||'').split(/\r?\n/).map(norm).filter(Boolean).slice(-180)}));
            log('unrecognized_question_saved',{id,docs:answerDocs.length});
            finish('partial','Вопрос нестандартного типа: видимый текст сохранён для ручной проверки');return;
          }
          status.textContent='Кнопка «Ответить» найдена, распознаю тип задания';return;
        }
        unrecognizedSince=0;
        if(clicked)return;
        if(!studyClicked){
          const study=docs.map(d=>studyControl(d)).filter(x=>x.count>0);
          const count=study.reduce((sum,x)=>sum+x.count,0);
          if(count>1){finish('partial','Несколько кнопок «Перейти к изучению»');return;}
          if(count===1&&study[0].el){
            const e=study[0].el;e.scrollIntoView({block:'center',behavior:'instant'});
            const rect=e.getBoundingClientRect(),w=e.ownerDocument.defaultView;
            if(rect.bottom>0&&rect.top<w.innerHeight&&rect.right>0&&rect.left<w.innerWidth){
              studyClicked=true;idle=0;event('player_study_clicked');e.click();return;
            }
          }
        }
        if(rewindAt){
          if(sec?.index===1){rewindAt=0;traverse=null;completeSections.clear();expectedTotal=null;}
          else{
            if(Date.now()-rewindAt>20000){finish('partial','Не удалось вернуться к первому разделу');return;}
            status.textContent='Ожидаю первый раздел после возврата к содержанию';return;
          }
        }
        if(Number.isInteger(sec?.index)){
          if(expectedTotal===null)expectedTotal=sec.total;
          if(expectedTotal!==sec.total){finish('partial','Изменилось число разделов лекции');return;}
          if(sec.index>1&&!Array.from({length:sec.index-1},(_,i)=>i+1).every(i=>completeSections.has(i))){
            if(rewindToContents(lesson,sec)){status.textContent='Лекция открылась с середины. Возвращаюсь к началу';return;}
            finish('partial','Пропущены предыдущие разделы; открой содержание и начни с первого');return;
          }
          const progress=traverseSection(lesson,sec);
          if(progress==='unknown'||progress==='blocked'){finish('partial','Не удалось подтвердить прокрутку раздела '+sec.index);return;}
          if(progress!=='done'){status.textContent='Полный просмотр: раздел '+sec.index+'/'+sec.total+'; завершено '+completeSections.size+'/'+sec.total;return;}
        }
        const starts=docs.map(startButton).filter(Boolean);log('start_search',{id,found:starts.length});
        if(starts.length&&!completePass(sec)){finish('partial','Самопроверка найдена до подтверждения просмотра всех разделов');return;}
        if(starts.length===1){log('traversal_pass_complete',{id,sections:[...completeSections],total:sec.total});const el=starts[0];el.scrollIntoView({block:'center',behavior:'instant'});const box=el.getBoundingClientRect(),w=el.ownerDocument.defaultView;if(box.bottom>0&&box.top<w.innerHeight&&box.right>0&&box.left<w.innerWidth&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'){clicked=true;event('self_check_started');el.click();return;}}
        if(starts.length>1){finish('partial','Несколько кнопок «Начать»');return;}
        if(docs.length){
          let moved=false;for(const d of docs.slice().reverse())if(scrollStep(d)){moved=true;break;}
          if(moved){steps++;idle=0;lastChange=Date.now();}else{
            idle++;
            const next=docs.map(nextLessonControl),hits=next.filter(x=>x.el);
            if(hits.length===1&&sectionCount<40){
              const {el,label,section}=hits[0];el.scrollIntoView({block:'center',behavior:'instant'});
              const box=el.getBoundingClientRect(),w=el.ownerDocument.defaultView;
              if(box.bottom>0&&box.top<w.innerHeight&&box.right>0&&box.left<w.innerWidth){
                record();pendingNext={at:Date.now(),section,label};
                log('next_lesson_clicked',{id,from:section.index,total:section.total,label});
                const ok=clickNext(el,false,id);
                status.textContent=ok?'Следующий урок: '+label:'Кнопка закрыта другим элементом. Нажми её вручную.';return;
              }
            }
            if(hits.length>1){finish('partial','Несколько кнопок следующего урока');return;}
            if(idle===1||idle%8===0)log('next_lesson_search',{id,results:next.map(x=>({reason:x.reason,count:x.count,label:x.label}))});
          }
          if(steps>=300||(idle>=10&&Date.now()-lastChange>=5000)){log('lecture_final_layout',{id,layout:docs.map(layoutReport)});finish('partial','Кнопка «Начать» или следующий урок не найдены после проверки разделов');return;}
        }
        status.textContent='Сбор: вложенных документов '+docs.length+'; прокруток '+steps+'; кнопка Начать: '+starts.length;
      }catch(e){finish('partial','Ошибка чтения: '+String(e.message||e));}
    }
    const loop=setInterval(tick,450);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!stopped){log('player_visible',{id});tick();}});event('player_opened');tick();return true;
  }

  if(coursePage){
    let rows=inventory(document), busy=false, worker=null, queueRunning=false, nextId=null, timer=null, queueGeneration=0;
    async function freshRows(){
      const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),20000);
      try{const res=await fetch(course,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:ctrl.signal});if(!res.ok)throw Error('HTTP '+res.status);const u=new URL(res.url);if(u.origin!==location.origin||u.pathname!=='/course/view.php'||u.searchParams.get('id')!=='9662')throw Error('Курс не распознан');const d=new DOMParser().parseFromString(await res.text(),'text/html');const a=inventory(d);if(!a.some(x=>x.url))throw Error('Курс не распознан');return a;}finally{clearTimeout(timeout);}
    }
    function halt(message){queueGeneration++;queueRunning=false;if(timer!==null){clearTimeout(timer);timer=null;}status.textContent=message;}
    function showNext(){
      if(!queueRunning)return;
      const row=rows.find(x=>x.type==='scorm'&&x.state!=='full'&&x.url);
      if(!row){halt('Нет доступных лекций без максимального балла. Проверь итоговые оценки и скачай общий отчёт.');return;}
      if(!worker||worker.closed){halt('Рабочее окно закрыто. Нажми «Продолжить очередь».');return;}
      nextId=row.id;worker.location.assign(row.url);
      status.textContent='Очередь: '+row.title+'. Просмотри лекцию и ответь на задания. После начисления 1/1 очередь предложит следующую.';
      const generation=queueGeneration;timer=setTimeout(()=>poll(generation),8000);
    }
    async function poll(generation){
      if(!queueRunning||generation!==queueGeneration)return;
      if(!worker||worker.closed){halt('Рабочее окно закрыто. Снимки сохранены. Продолжи очередь с этой страницы.');return;}
      try{
        const fresh=await freshRows();if(!queueRunning||generation!==queueGeneration)return;rows=fresh;const current=rows.find(x=>x.id===nextId);const n=readBatch()?.lectures?.[nextId]?.screens?.length||0;
        if(current?.state==='full'){render();halt('Получен максимальный балл за '+current.title+'. Закрой его плеер штатно, затем нажми «Продолжить очередь».');return;}
        status.textContent='Очередь: '+(current?.title||nextId)+' | балл '+(current?.grade?current.grade.earned+'/'+current.grade.max:'?')+' | снимков '+n+'. Ожидаю завершения в плеере.';
      }catch(e){if(!queueRunning||generation!==queueGeneration)return;status.textContent='Не удалось проверить балл: '+e.message+'. Повторная проверка через 12 секунд.';}
      if(queueRunning&&generation===queueGeneration)timer=setTimeout(()=>poll(generation),12000);
    }
    function launchQueue(reset=false){
      if(queueRunning)return;
      try{if(reset&&readBatch()&&!confirm('Начать новый сбор? Предыдущие накопленные снимки будут заменены.'))return;if(reset||!readBatch())writeBatch(emptyBatch());}catch(e){status.textContent='Нет доступа к локальному хранилищу: '+e.message;return;}
      worker=window.open('about:blank','rdc-engineering-native-worker');
      if(!worker){status.textContent='Разреши всплывающие окна для Росдистант.';return;}
      queueRunning=true;queueGeneration++;showNext();
    }
    const render=()=>{
      const ls=rows.filter(x=>x.type==='scorm'), known=ls.filter(x=>x.grade), full=ls.filter(x=>x.state==='full');
      const q=rows.find(x=>x.type==='questionnaire');
      status.textContent='Лекции: '+full.length+'/12 с максимальным баллом. Начислено '+known.reduce((a,x)=>a+x.grade.earned,0)+'/'+known.reduce((a,x)=>a+x.grade.max,0)+' по '+known.length+' известным оценкам.\nАнкета: '+(q.grade?q.grade.earned+'/'+q.grade.max:'оценка неизвестна');
      body.replaceChildren();
      for(const row of rows){
        const line=document.createElement('div');line.style.cssText='display:flex;align-items:center;gap:6px;padding:4px 0;border-bottom:1px solid #526277';
        const label=document.createElement('span');label.style.flex='1';label.textContent=row.title.replace(/\s+Пакет SCORM$|\s+Анкетный опрос$/,'');
        const result=document.createElement('span');result.textContent=row.grade?row.grade.earned+'/'+row.grade.max:'?';result.style.color=row.state==='full'?'#9ae6b4':'#e5e7eb';
        line.append(label,result);
        if(row.url)button('Открыть',()=>location.assign(row.url),line);
        body.append(line);
      }
    };
    button('Следующая лекция',()=>{const row=rows.find(x=>x.type==='scorm'&&x.state!=='full'&&x.url);if(row)location.assign(row.url);else status.textContent='Нет доступной незавершённой лекции. Проверь оценки.';});
    button('Обновить баллы',async()=>{
      if(busy)return;busy=true;status.textContent='Читаю актуальную страницу курса…';
      const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),20000);
      try{
        const res=await fetch(course,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:ctrl.signal});
        if(!res.ok)throw Error('HTTP '+res.status);
        const u=new URL(res.url);if(u.origin!==location.origin||u.pathname!=='/course/view.php'||u.searchParams.get('id')!=='9662')throw Error('Адрес изменился');
        const doc=new DOMParser().parseFromString(await res.text(),'text/html'),next=inventory(doc);
        if(!next.some(x=>x.url))throw Error('Курс не распознан, возможно, нужен вход');
        rows=next;render();
      }catch(e){status.textContent='Не удалось обновить: '+e.message;}finally{clearTimeout(timer);busy=false;}
    });
    let worker3=null,timer3=null,busy3=false,runId3=null,owner3=null,attempted3=new Set(),pollNow3=null;
    const ownerAlive=(r,now=Date.now())=>r?.state==='running'&&typeof r.owner==='string'&&Number.isFinite(r.heartbeat)&&now-r.heartbeat>=0&&now-r.heartbeat<180000;
    function owns3(r){return !!r&&r.runId===runId3&&r.owner===owner3&&busy3;}
    function clear3(){if(timer3!==null)clearTimeout(timer3);timer3=null;pollNow3=null;busy3=false;}
    function stop3(message,force=false){
      const r=getRun(),ours=owns3(r);log('controller_stop',{force,ours,message});
      clear3();
      if(r?.state==='running'&&(force||ours)){
        r.state='paused';r.activeId=null;r.token=null;r.deadline=0;r.owner=null;r.heartbeat=0;putRun(r);
      }
      try{if(worker3&&!worker3.closed)worker3.close();}catch{}worker3=null;
      status.textContent=message;
    }
    function next3(){
      const r=getRun();if(!owns3(r)||r.state!=='running'){clear3();return;}
      const study=r.mode==='study';
      const row=rows.find(x=>x.type==='scorm'&&x.url&&!attempted3.has(x.id)&&(study?x.state!=='full':!resultOf(r,x.id)?.question));
      if(row)attempted3.add(row.id);
      if(!row){r.state='finished';r.activeId=null;r.token=null;r.owner=null;r.heartbeat=0;putRun(r);clear3();try{worker3?.close();}catch{}worker3=null;if(study){render();status.textContent+='\nУчебная очередь завершена. Проверь итоговые баллы и недоступные лекции.';}else exportCollection();return;}
      if(!worker3||worker3.closed){if(study){worker3=window.open('about:blank',r.workerName);log('study_worker_reopen',{ok:!!worker3});}if(!worker3||worker3.closed){stop3('Рабочее окно закрыто или браузер заблокировал новое. Продолжи пакетный сбор.');return;}}
      r.activeId=row.id;r.token=crypto.randomUUID();r.launchedAt=Date.now();r.deadline=r.launchedAt+(study?1800000:240000);r.heartbeat=r.launchedAt;putRun(r);log('navigate_lecture',{id:row.id,title:row.title});
      try{worker3.sessionStorage.setItem(ticket,JSON.stringify({runId:r.runId,id:row.id,token:r.token}));log('ticket_written',{id:row.id});worker3.location.assign(row.url);}catch(e){stop3('Ошибка окна: '+e.message);return;}
      status.textContent='Вопросов собрано '+ids.filter(id=>resultOf(r,id)?.question).length+'/12. Открываю '+row.title+'.';
      let checkingGrade=false,lastGradeCheck=0;
      const poll=async()=>{
        if(checkingGrade)return;
        if(timer3!==null)clearTimeout(timer3);timer3=null;
        if(!busy3)return;const cur=getRun();
        if(!owns3(cur)||cur.state!=='running'||cur.token!==r.token){clear3();try{worker3?.close();}catch{}worker3=null;status.textContent='Сбор остановлен или передан другой вкладке.';return;}
        cur.heartbeat=Date.now();putRun(cur);
        const x=resultOf(cur,row.id);
        if(study){
          if(x?.token===r.token&&!x.question){stop3('Учебная очередь остановлена: '+row.title+' — '+x.reason);return;}
          if(Date.now()-lastGradeCheck>=5000){
            lastGradeCheck=Date.now();checkingGrade=true;
            try{
              const fresh=await freshRows(),latest=getRun();if(!owns3(latest)||latest.token!==r.token||latest.state!=='running')return;
              rows=fresh;const actual=rows.find(y=>y.id===row.id);
              const finishing=finalState(r.token);
              const stage=finishing?.id===row.id?finishing.stage:null;
              const age=Date.now()-(finishing?.time||Date.parse(finishing?.at)||Date.now());
              const exitRequested=stage==='exit_clicked';
              const finalReady=stage==='done'||exitRequested;
              if(actual?.state==='full'&&(!stage||finalReady||stage==='error')){
                log('study_grade_confirmed',{id:row.id,grade:actual.grade,finalStage:stage||'manual'});render();pollNow3=null;next3();return;
              }
              if(exitRequested&&age>=20000){
                log('study_exit_timeout_next',{id:row.id,grade:actual?.grade||null,state:actual?.state||'unknown',verified:false});
                render();pollNow3=null;next3();return;
              }
              if(stage==='done'&&age>=30000){
                log('study_finish_timeout_next',{id:row.id,grade:actual?.grade||null,state:actual?.state||'unknown',verified:false});
                render();pollNow3=null;next3();return;
              }
              if(stage==='error'){
                status.textContent=row.title+': завершение требует проверки — '+finishing.error+'\nБалл: '+(actual?.grade?actual.grade.earned+'/'+actual.grade.max:'неизвестен')+'. Заверши вручную или перезапусти очередь.';
              }else if(stage){
                status.textContent=row.title+': завершение ('+stage+').\nБалл: '+(actual?.grade?actual.grade.earned+'/'+actual.grade.max:'неизвестен');
              }else{
                status.textContent=row.title+(x?.token===r.token&&x.question?': вопрос открыт, ожидаю подтверждения максимального балла.':': автоматически открываю материал.')+'\nБалл: '+(actual?.grade?actual.grade.earned+'/'+actual.grade.max:'неизвестен');
              }
            }catch(e){status.textContent='Не удалось проверить балл: '+e.message;}
            finally{checkingGrade=false;}
          }
        }else if(x?.token===r.token){log('controller_result',{id:row.id,state:x.state,reason:x.reason});status.textContent=row.title+': '+x.reason;pollNow3=null;next3();return;}
        if(Date.now()>=cur.deadline){log('controller_timeout',{id:row.id});stop3('Плеер не передал данные по '+row.title+'. Проверь всплывающие окна; продолжи сбор для повторной попытки.');return;}
        timer3=setTimeout(poll,650);
      };pollNow3=poll;timer3=setTimeout(poll,650);
    }
    async function start3(reset,mode='collect'){
      if(busy3||queueRunning){log('start_ignored',{busy3,queueRunning});return;}
      log('controller_start',{reset,mode});
      try{let r=getRun();
        if(ownerAlive(r)){status.textContent='Сбор работает в другой вкладке. Нажми «Стоп пакетного сбора», чтобы остановить его, затем продолжи.';return;}
        if(mode==='study'&&!loadKey()){status.textContent='Сначала импортируй JSON с ответами 9662.';return;}
        if(mode==='study'&&r&&r.mode!=='study')localStorage.setItem('rdc-eng-last-collection-v3',JSON.stringify(r));
        if(reset||!r||(r.mode||'collect')!==mode){if(reset&&r&&(r.mode||'collect')===mode)for(const id of ids)localStorage.removeItem(resultKey(r,id));r={schema:'rdc-eng-collection-v3',courseId:'9662',runId:crypto.randomUUID(),startedAt:iso(),state:'paused',mode};}
        const workerName='rdc-eng-worker-'+crypto.randomUUID();
        worker3=window.open('about:blank',workerName);log('worker_open',{ok:!!worker3});if(!worker3){status.textContent='Разреши всплывающие окна Росдистант.';return;}
        attempted3=new Set();r.workerName=workerName;
        owner3=crypto.randomUUID();r.state='running';r.activeId=null;r.token=null;r.owner=owner3;r.heartbeat=Date.now();r.deadline=0;putRun(r);runId3=r.runId;busy3=true;if(mode==='study'){rows=await freshRows();if(!owns3(getRun()))return;}next3();
      }catch(e){stop3('Ошибка: '+e.message);}
    }
    window.addEventListener('storage',e=>{if(!busy3)return;const r=getRun();if(r&&r.activeId&&e.key===resultKey(r,r.activeId)){log('result_storage_event',{id:r.activeId});if(pollNow3)pollNow3();return;}if(e.key!==runKey)return;if(!owns3(r)||r.state!=='running'){clear3();try{worker3?.close();}catch{}worker3=null;status.textContent='Сбор остановлен в другой вкладке.';}});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&busy3&&pollNow3)pollNow3();});
    window.addEventListener('pagehide',()=>{if(busy3)stop3('Сбор приостановлен при уходе со страницы.');});
    button('Импорт JSON ответов лекций',importKey);
    button('Учебная очередь с ответами',()=>start3(false,'study'));
    button('Собрать все 12 лекций',()=>start3(true));
    button('Продолжить пакетный сбор',()=>start3(false));
    button('Стоп пакетного сбора',()=>stop3('Сбор остановлен во всех вкладках, готовые файлы сохранены.',true));
    button('Скачать архив лекций ZIP',exportCollection);
    button('Очередь прохождения',()=>launchQueue(true));
    button('Продолжить очередь',()=>launchQueue(false));
    button('Стоп очереди',()=>halt('Очередь остановлена, накопленные материалы сохранены. Открытый плеер не закрыт.'));
    button('Скачать все материалы',exportBatch);
    linkButton('Анкета',survey);
    button('Анкета: 4/4/4/Да — отправить',()=>{
      const q=rows.find(x=>x.id==='129490');
      if(!q?.url||q.state==='full'){status.textContent=q?.state==='full'?'Анкета уже оценена на максимум.':'Анкета недоступна.';return;}
      try{setSurveyIntent('view');location.assign(survey);}catch(e){status.textContent='Ошибка: '+e.message;}
    });
    button('Скачать отчёт',()=>save('RDC_Engineering_Study',{schema:'rdc-engineering-study-v1',courseId:'9662',items:rows}));
    render();
  }else if(lectureView||lecturePlayer){
    status.textContent='Просмотри материал и выполни задания в обычном плеере. Открытие лекции не означает начисление балла.';
    if(lectureView){log('lecture_view_loaded',{id,mode:ticketMode(getRun(),id),frames:frameReport()});linkButton('К списку лекций',course);launchFromView();}
    if(lecturePlayer){
      const lecture=norm(document.querySelector('#scorm_toc_title')?.textContent),lectureId=ids[lectureTitles.indexOf(lecture)];
      let collecting=true,lastSignature='',lastError='';
      button('Проставить ответы текущей лекции',()=>fillVisibleKey(lectureId));
      button('Завершить лекцию: Продолжить → Содержание',()=>{const r=getRun();if(active(r,lectureId)&&r.mode==='study'){status.textContent='Для ручного завершения останови очередь либо используй штатные кнопки.';return;}finalizeLecture(lectureId);});
      button('Показать ключ текущей лекции',()=>{const q=lessonDocs().map(questionOf).filter(Boolean);if(q.length!==1){status.textContent='Открой видимый вопрос самопроверки.';return;}showKey(lectureId,q[0]);});
      function capture(force=false){
        const x=readBatch();if(!x||!collecting||!lectureId)return;
        const snap=scanVisible();const signature=JSON.stringify(snap);
        if(!force&&signature===lastSignature)return;lastSignature=signature;
        const bucket=x.lectures[lectureId]||{id:lectureId,title:lecture,contentSeen:false,screens:[],omitted:0};
        bucket.contentSeen=!!(bucket.contentSeen||snap.contentSeen);
        const prior=bucket.screens[bucket.screens.length-1];
        if(prior&&JSON.stringify({pages:prior.pages,frames:prior.frames,contentSeen:prior.contentSeen})===signature)return;
        if(bucket.screens.length>=60){bucket.omitted++;status.textContent='Лимит 60 снимков этой лекции. Скачай общий отчёт.';return;}
        bucket.screens.push({capturedAt:new Date().toISOString(),...snap});
        x.lectures[lectureId]=bucket;
        try{writeBatch(x);status.textContent='Сбор лекции: '+bucket.screens.length+' снимков. '+(bucket.contentSeen?'Вложенный материал найден.':'Пока видна только оболочка; открой вопрос в плеере.');lastError='';}
        catch(e){lastError=String(e.message||e);collecting=false;status.textContent='Лимит хранилища или ошибка: '+lastError+'. Скачай видимый материал отдельно.';}
      }
      button('Скачать видимый материал',()=>{const snap=scanVisible();save('RDC_Engineering_Lecture',{schema:'rdc-engineering-lecture-v2',lecture,lectureId,...snap});status.textContent=snap.contentSeen?'Вложенный материал сохранён.':'Сохранена оболочка и сведения о фреймах. Вопрос пока не найден.';});
      button('Скачать все материалы',exportBatch);
      button('Сбор текущей лекции',()=>{try{if(!readBatch())writeBatch(emptyBatch());collecting=true;lastSignature='';capture(true);}catch(e){status.textContent='Ошибка хранилища: '+e.message;}});
      const captureTimer=setInterval(()=>{if(!document.hidden)capture();},2500);
      window.addEventListener('pagehide',()=>{capture(true);clearInterval(captureTimer);});
      const mode=ticketMode(getRun(),lectureId);log('player_attach',{id:lectureId,mode,frames:frameReport()});
      button('Привязать текущий плеер',()=>{
        const r=getRun();
        if(!active(r,lectureId)){status.textContent='Сначала запусти пакетный сбор именно этой лекции на странице курса.';log('manual_attach_rejected',{id:lectureId});return;}
        try{sessionStorage.setItem(ticket,JSON.stringify({runId:r.runId,id:lectureId,token:r.token}));collecting=false;clearInterval(captureTimer);log('manual_attach',{id:lectureId});beginCollectionPlayer(lectureId);}catch(e){log('manual_attach_error',{error:String(e.message||e)});status.textContent='Ошибка привязки: '+e.message;}
      });
      if(matchesTicket(getRun(),lectureId)){collecting=false;clearInterval(captureTimer);beginCollectionPlayer(lectureId);}else{capture();if(mode==='ticket_missing')status.textContent='Плеер найден, но связь с очередью потеряна. Нажми «Привязать текущий плеер».';}
      button('Закрыть плеер',()=>window.close());
    }
  }else if(p==='/mod/scorm/player.php'&&!lecturePlayer){
    status.textContent='Не распознано название лекции. Скачай лог лекций.';log('unknown_player_title',{title:norm(document.querySelector('#scorm_toc_title')?.textContent).slice(0,200),frames:frameReport()});
  }else if(surveyView){
    status.textContent='Анкета обратной связи: 3 дополнительных балла. Открой форму и укажи собственные оценки.';
    button('Открыть анкету',()=>{const a=document.querySelector('.mod_questionnaire_viewpage .complete a[href]');if(!a){status.textContent='Кнопка отсутствует: возможно, анкета уже отправлена.';return;}const u=new URL(a.href);if(u.origin===location.origin&&u.pathname==='/mod/questionnaire/complete.php')a.click();});
    button('Заполнить 4/4/4/Да и отправить',openSurveyForm);
    linkButton('К списку лекций',course);
    if(getSurveyIntent()?.stage==='view')openSurveyForm();
  }else if(surveyForm){
    const fields=['22757','22759','22760','22762'];
    function missing(){return fields.filter(n=>!document.querySelector('#phpesp_response #qn-'+n+' input[type="radio"]:checked'));}
    function refresh(){const m=missing();status.textContent='Обязательные ответы: '+(4-m.length)+'/4. '+(m.length?'Выбери оценки по своему опыту.':'Проверь ответы и нажми штатную кнопку «Сдать ответы на опрос».');}
    button('К следующему вопросу',()=>{const n=missing()[0];if(n)document.getElementById('qn-'+n)?.scrollIntoView({block:'center',behavior:'smooth'});else document.querySelector('#phpesp_response input[type="submit"][name="submit"]')?.scrollIntoView({block:'center',behavior:'smooth'});});
    const qForm=document.getElementById('phpesp_response');
    const choices=[];
    for(const [n,label] of [['22757','Удобство'],['22759','Полезность'],['22760','Понятность'],['22762','Рекомендация']]){
      const line=document.createElement('label');line.style.cssText='display:flex;justify-content:space-between;align-items:center;margin:5px 0;gap:8px';line.append(document.createTextNode(label));
      const select=document.createElement('select');select.style.cssText='width:115px;margin:0';
      const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Выбрать';select.append(placeholder);
      const inputs=[...qForm.querySelectorAll('#qn-'+n+' input[type="radio"]')];
      const ratings=n==='22762'?['Да','Нет']:['1','2','3','4','5'];
      inputs.forEach((input,i)=>{const label=n==='22762'?norm(input.labels?.[0]?.textContent):input.id.match(/_([1-5])$/)?.[1];if(!label||!ratings.includes(label))return;const o=document.createElement('option');o.value=input.id;o.textContent=label;select.append(o);if(input.checked)select.value=input.id;});
      choices.push({n,select});line.append(select);body.append(line);
    }
    button('Заполнить и отправить',()=>{
      if(choices.some(x=>!x.select.value)){status.textContent='Выбери все четыре оценки. Значения по умолчанию не назначены.';return;}
      const resolved=choices.map(x=>{const el=document.getElementById(x.select.value);return el?.matches('input[type="radio"]')&&el.closest('#qn-'+x.n)&&el.form===qForm&&!el.disabled?el:null;});
      if(resolved.some(x=>!x)){status.textContent='Форма изменилась: заполни её штатными элементами.';return;}
      const submit=qForm.querySelector('input[type="submit"][name="submit"]');
      if(!submit||submit.disabled||norm(submit.value)!=='Сдать ответы на опрос'){status.textContent='Не найдена штатная кнопка отправки.';return;}
      for(const el of resolved)if(!el.checked)el.click();
      refresh();if(missing().length){status.textContent='Обязательные поля не заполнены. Отправка отменена.';return;}
      const summary=choices.map(x=>x.select.selectedOptions[0].textContent).join(', ');
      if(choices[0].select.selectedOptions[0].textContent<='3'&&!confirm('Ты оценил удобство на 3 или ниже. Во втором вопросе просят указать причину. Если уже указал её в форме, нажми OK; иначе вернись к заполнению.'))return;
      if(!confirm('Отправить анкету с выбранными оценками: '+summary+'? Дополнительные поля будут отправлены как заполнены тобой.'))return;
      submit.click();
    },body);
    qForm.addEventListener('change',refresh);refresh();
    button('Автоотправка 4/4/4/Да',submitSurveyPreset,body);
    if(getSurveyIntent()?.stage==='form')submitSurveyPreset();
  }
  function compactLecturePanel(){
    if(!(coursePage||lectureView||lecturePlayer))return;
    const buttons=Array.from(controls.children).filter(e=>e.tagName==='BUTTON');
    const original=new Map(buttons.map(b=>[b.textContent,b]));
    const moved=new Set();
    function take(label,where,short){
      const b=original.get(label);if(!b||moved.has(b))return;
      moved.add(b);if(short){b.title=b.textContent;b.textContent=short;}where.append(b);
    }
    function group(name){
      const d=document.createElement('details'),h=document.createElement('summary'),box=document.createElement('div');
      d.style.cssText='width:100%;border-top:1px solid #53677e;padding:5px 0 0;margin-top:3px;box-sizing:border-box';
      h.textContent=name;h.style.cssText='cursor:pointer;user-select:none;font-weight:600;padding:3px 0';
      box.style.cssText='display:flex;flex-wrap:wrap;gap:5px;padding:5px 0 2px';
      d.append(h,box);return {d,box};
    }
    const primary=document.createElement('div');
    primary.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:100%;gap:5px';
    if(coursePage){
      take('Учебная очередь с ответами',primary,'▶ Полный просмотр и ответы');
      take('Стоп пакетного сбора',primary,'■ Стоп');
      take('Импорт JSON ответов лекций',primary,'Импорт ответов');
      take('Обновить баллы',primary,'Обновить баллы');
    }else if(lecturePlayer){
      take('Проставить ответы текущей лекции',primary,'Проставить ответы');
      take('Завершить лекцию: Продолжить → Содержание',primary,'Завершить лекцию');
      take('Показать ключ текущей лекции',primary,'Показать ответы');
      take('Закрыть плеер',primary,'Закрыть плеер');
    }else{
      take('К списку лекций',primary);
    }
    const diagnostics=group('Диагностика и запись');
    take('Скачать лог лекций',diagnostics.box,'Скачать лог');
    if(recToggle){moved.add(recToggle);diagnostics.box.append(recToggle);}
    take('Скачать запись кликов',diagnostics.box);
    take('Очистить запись кликов',diagnostics.box);
    if(recCount)diagnostics.box.append(recCount);
    const materials=group('Сбор и экспорт материалов');
    for(const label of ['Собрать все 12 лекций','Продолжить пакетный сбор','Скачать архив лекций ZIP','Скачать все материалы','Скачать видимый материал','Сбор текущей лекции','Скачать отчёт'])take(label,materials.box);
    const extra=group('Другие режимы');
    for(const label of ['Следующая лекция','Очередь прохождения','Продолжить очередь','Стоп очереди','Привязать текущий плеер'])take(label,extra.box);
    const questionnaires=group('Анкета');
    take('Анкета',questionnaires.box,'Открыть анкету');
    take('Анкета: 4/4/4/Да — отправить',questionnaires.box);
    // Keep unforeseen controls accessible instead of dropping functionality.
    for(const b of buttons)if(!moved.has(b))extra.box.append(b);
    controls.replaceChildren(primary,...[diagnostics,materials,extra,questionnaires].filter(g=>g.box.childNodes.length).map(g=>g.d));
    if(coursePage){
      const list=group('Список лекций и баллы');
      body.before(list.d);list.box.style.display='block';list.box.append(body);body.style.marginTop='0';
    }
    if(recSetting())diagnostics.d.open=true;
    window.addEventListener('storage',e=>{if(e.key===recSettingKey&&recSetting())diagnostics.d.open=true;});
    panel.style.width='310px';panel.style.maxHeight='60vh';panel.style.padding='9px';
    primary.querySelectorAll('button').forEach(b=>{b.style.minWidth='0';b.style.whiteSpace='normal';b.style.margin='0';});
    title.textContent='Лекции — программная инженерия';
  }
  document.body.append(panel);
  recSetup();
  compactLecturePanel();
})();


/* All-course survey discovery and explicit user-approved native questionnaire queue. */
(() => {
  'use strict';
  if(window.top!==window.self||location.origin!=='https://edu.rosdistant.ru'||!document.body||!/^\/(?:my(?:\/|$)|course\/view\.php$|mod\/questionnaire\/(?:view|complete)\.php$)/.test(location.pathname)||document.getElementById('rdc-survey-audit'))return;
  const types=new Set(['questionnaire','feedback','survey','choice']), origin=location.origin;
  const clean=x=>String(x??'').replace(/\s+/g,' ').trim().replace(/[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/gu,'[email]').replace(/(?:\+7|8)[\s()-]*\d{3}[\s()-]*\d{3}[\s()-]*\d{2}[\s()-]*\d{2}(?!\d)/g,'[phone]').replace(/\b(?:sesskey|csrf(?:token)?|token|password|authorization|apikey|sessionid)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi,'[redacted]');
  const txt=(el,n=8000)=>{if(!el)return '';const c=el.cloneNode(true);c.querySelectorAll('script,style,input,textarea,select,button,[hidden],[aria-hidden="true"],.accesshide,.sr-only').forEach(x=>x.remove());c.querySelectorAll('p,br,div,li').forEach(x=>x.append(' '));return clean(c.textContent).slice(0,n);};
  const area=d=>d.querySelector('#region-main,[role="main"],main,#page-content')||d.body;
  const idOf=u=>{const ids=u.searchParams.getAll('id');return ids.length===1&&/^[1-9]\d*$/.test(ids[0])?ids[0]:null;};
  function url(raw,base=origin){try{if(!raw)return null;const u=new URL(raw,base);return u.origin===origin&&!u.username&&!u.password?u:null;}catch{return null;}}
  const courseUrl=id=>origin+'/course/view.php?id='+id;
  function courseLinks(d,base){
    const map=new Map();
    for(const a of area(d).querySelectorAll('a[href],[data-href],[data-url],[onclick]')){
      const u=[a.getAttribute('href'),a.getAttribute('data-href'),a.getAttribute('data-url'),(a.getAttribute('onclick')||'').match(/(?:https:\/\/edu\.rosdistant\.ru)?\/course\/view\.php\?id=\d+/)?.[0]].map(x=>url(x,base)).find(u=>u?.pathname==='/course/view.php'&&idOf(u));
      if(!u)continue;const id=idOf(u),name=txt(a,300)||clean(a.getAttribute('title')||a.getAttribute('aria-label'))||'Курс '+id;
      if(!map.has(id)||map.get(id).name==='Курс '+id)map.set(id,{id,name,url:courseUrl(id),scanned:false,items:[]});
    }return [...map.values()];
  }
  function candidates(d,c){
    const found=new Map(),root=area(d);
    for(const a of root.querySelectorAll('a[href]')){
      if(a.closest('.availabilityinfo,.availability-info,.section_availability,[data-region="availabilityinfo"]'))continue;
      const u=url(a.getAttribute('href'),c.url),type=u?.pathname.match(/^\/mod\/([a-z]+)\/view\.php$/)?.[1],id=u&&idOf(u);
      if(!types.has(type)||!id)continue;
      const row=a.closest('li.activity,.activity,.activity-item,[data-activityname],tr')||a.parentElement;
      const item={id,type,title:txt(a.querySelector('.instancename')||a,500)||'Анкета '+id,url:origin+u.pathname+'?id='+id,context:txt(row,2500),grade:txt(row?.querySelector('.gradesoncoursepage'),100),state:'unknown'};
      if(!found.has(id)||item.context.length>found.get(id).context.length)found.set(id,item);
    }
    for(const row of root.querySelectorAll('li.activity,.activity-item,[id^="module-"]')){
      if(row.querySelector('a[href*="/mod/"]'))continue;
      const title=txt(row.querySelector('.instancename,.activityname,[data-activityname]')||row,500),id=(row.id||row.closest('[id^="module-"]')?.id||'').match(/^module-(\d+)$/)?.[1]||null;
      const t=[...types].find(x=>row.classList.contains('modtype_'+x)||row.querySelector('[data-modname="'+x+'"]'));
      if(!t&&(!/(?:^|\s)(?:анкет\S*|опрос\S*|questionnaire|feedback|survey)(?:\s|$|[.,:;])/i.test(title)||/вопросы\s+для\s+самоконтроля/i.test(title)))continue;
      const k=id||'locked:'+title;if(!found.has(k))found.set(k,{id,type:t||'unknown',title,url:null,context:txt(row,2500),state:'locked'});
    }return [...found.values()];
  }
  function optionLabel(el){
    const labels=[...(el.labels||[])].map(x=>txt(x,1800)).filter(Boolean);
    return labels.join(' / ')||clean(el.getAttribute('aria-label')||el.getAttribute('title'))||txt(el.closest('label'),1800)||txt(el.parentElement,1800);
  }
  function forms(d,type){
    const root=area(d),out=[];
    for(const f of root.querySelectorAll('form')){
      if(f.closest('nav,header,footer'))continue;
      const action=url(f.getAttribute('action')||d.__rdcBase,d.__rdcBase);
      if(!action||!action.pathname.startsWith('/mod/'+type+'/')||!/\/(?:complete|view|survey|save)\.php$/.test(action.pathname))continue;
      const controls=[...f.querySelectorAll('input,select,textarea')].filter(e=>!e.closest('[hidden],[aria-hidden="true"],.accesshide,.sr-only')&&!/^(hidden|submit|button|reset|image|password|file)$/i.test(e.type||''));
      if(!controls.length)continue;
      const groups=new Map();
      for(const e of controls){
        const g=e.closest('[id^="qn-"],.fitem,.feedback_item,.feedback-item,.survey-question,fieldset')||e.parentElement;
        const key=g;
        if(!groups.has(key))groups.set(key,{id:clean(g.id||'').slice(0,120),question:txt(g.querySelector('.qn-question,.fitemtitle,.feedback_item_label,.feedback_item_name,legend,.col-form-label,.questiontext')||g.querySelector('label')||g,4000),context:txt(g,5000),fields:[]});
        const entry=groups.get(key),name=clean(e.name).slice(0,180),kind=e.tagName==='SELECT'?(e.multiple?'select-multiple':'select'):e.tagName==='TEXTAREA'?'textarea':e.type;
        let field=entry.fields.find(x=>x.name===name&&x.kind===kind&&['radio','checkbox'].includes(kind));
        if(!field){field={name,kind,label:['radio','checkbox'].includes(kind)?'':optionLabel(e),required:!!(e.required||e.getAttribute('aria-required')==='true'||g.querySelector('.req,.required,[aria-label="Обязательное поле"]')),disabled:!!e.disabled,options:[]};entry.fields.push(field);}
        if(['radio','checkbox'].includes(kind))field.options.push({id:clean(e.id).slice(0,150),label:optionLabel(e),disabled:!!e.disabled});
        if(e.tagName==='SELECT')field.options=[...e.options].map(o=>({label:clean(o.textContent).slice(0,1800),disabled:!!o.disabled}));
      }
      out.push({action:action.pathname,method:(f.method||'get').toUpperCase(),questions:[...groups.values()],submitLabels:[...f.querySelectorAll('button[type="submit"],input[type="submit"],button:not([type])')].map(e=>clean(e.value||e.textContent).slice(0,200)).filter(Boolean)});
    }return out;
  }
  function entryLinks(d,type,base){
    const links=new Map();
    for(const a of area(d).querySelectorAll('a[href]')){
      const u=url(a.getAttribute('href'),base);if(!u||u.pathname!=='/mod/'+type+'/complete.php')continue;
      const label=txt(a,300);
      // Only native visible entry links; reject tokenized or unknown parameters, never export them.
      if(a.closest('[hidden],[aria-hidden="true"]')||!label||[...u.searchParams].some(([k,v])=>!['id','cmid','courseid','qid','sid','instance','gopage','page','section','resume','start'].includes(k)||!/^\d+$/.test(v)))continue;
      links.set(u.href,{url:u.href,label});
    }return [...links.values()];
  }
  const completeText=/(?:вы (?:уже )?(?:заполнили|прошли|ответили на|отправили ответы на)\s+(?:этот\s+|эту\s+)?(?:опрос|анкету|обратную связь)|вы уже (?:ответили|заполнили)|you have already (?:completed|submitted|answered)|your response has been (?:recorded|submitted)|опрос уже (?:пройден|заполнен)|ответы (?:успешно )?(?:сохранены|отправлены)|вы уже проголосовали)/i;
  const lockText=/(?:опрос (?:закрыт|недоступен)|анкета (?:закрыта|недоступна)|not available|not open yet|no longer available|не доступ[её]н|доступ ограничен)/i;
  let controller=null,last=null,requests=0;
  async function get(raw,signal){
    if(signal.aborted)throw Error('Остановлено');
    if(++requests>400)throw Error('Лимит 400 запросов');
    const u=url(raw);if(!u)throw Error('Внешний адрес');
    const local=new AbortController(),cancel=()=>local.abort(),timer=setTimeout(cancel,20000);signal.addEventListener('abort',cancel,{once:true});
    try{
      const res=await fetch(u.href,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal:local.signal});
      if(!res.ok)throw Error('HTTP '+res.status);
      const final=url(res.url);if(!final||final.pathname!==u.pathname||final.search!==u.search)throw Error('Адрес изменился');
      const d=new DOMParser().parseFromString(await res.text(),'text/html');if(!d.body||d.querySelector('input[type="password"]'))throw Error('Требуется вход');
      d.__rdcBase=u.href;return d;
    }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);}
  }
  async function inspect(item,signal){
    const d=await get(item.url,signal),root=area(d),t=txt(root,16000);
    item.viewText=t;item.forms=forms(d,item.type);const links=entryLinks(d,item.type,item.url);
    item.entryLinks=links.map(x=>({path:new URL(x.url).pathname,label:x.label}));
    const done=completeText.test(t)||/^(?:выполнено|завершено|completed|done)$/i.test(txt(root.querySelector('.completion-info .badge,.activity-completion .badge'),150));
    if(done&&!item.forms.length){item.state='completed';delete item.viewText;return;}
    if(item.forms.length){item.state=done?'needs_review':'open';return;}
    if(links.length===1){
      const f=await get(links[0].url,signal);item.formText=txt(area(f),16000);item.forms=forms(f,item.type);
      if(item.forms.length){item.state=done?'needs_review':'open';return;}
      if(completeText.test(item.formText)){item.state='completed';delete item.viewText;delete item.formText;return;}
      item.state=lockText.test(item.formText)?'locked':'form_unrecognized';return;
    }
    if(links.length>1){item.state='ambiguous';return;}
    item.state=done?'completed':lockText.test(t)?'locked':'unknown';if(done)delete item.viewText;
  }
  // Survey responses are personal opinions. No rating or recommendation is chosen by default.
  const surveyGate='rdc-survey-queue-gate-v1',surveyTicket='rdc-survey-queue-ticket-v1',surveyResult='rdc-survey-queue-result-v1',surveyCache='rdc-survey-audit-cache-v1';
  const parse=(store,key)=>{try{return JSON.parse(store.getItem(key)||'null');}catch{return null;}};
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const now=()=>new Date().toISOString();
  const shape=f=>JSON.stringify({action:f.action,method:f.method,questions:f.questions.map(q=>({id:q.id,context:q.context,fields:q.fields.map(x=>({name:x.name,kind:x.kind,required:!!x.required,disabled:!!x.disabled,options:x.options.map(o=>({id:o.id||'',label:o.label,disabled:!!o.disabled}))}))})),submitLabels:f.submitLabels});
  const rating=f=>f.kind==='radio'&&f.options.length===5&&f.options.every((o,i)=>!o.disabled&&o.id===f.name+'_'+(i+1)&&new RegExp('^Choice '+(i+1)+' for row(?:\\s|$)','i').test(o.label));
  const recommend=f=>f.kind==='radio'&&f.options.length===2&&f.options.every(o=>!o.disabled)&&f.options.some(o=>o.label==='Да')&&f.options.some(o=>o.label==='Нет');
  function validateForm(f){
    if(f?.action!=='/mod/questionnaire/complete.php'||f.method!=='POST'||!Array.isArray(f.questions)||!f.questions.length||f.questions.length>40||!f.submitLabels?.includes('Сдать ответы на опрос'))throw Error('Неподдерживаемая форма анкеты');
    const names=new Set(),ids=new Set();
    for(const q of f.questions){
      if(!/^qn-\d+$/.test(q.id)||!q.context||!Array.isArray(q.fields)||!q.fields.length)throw Error('Не распознан вопрос');
      for(const field of q.fields){
        if(!/^q\d+(?:_\d+|\[\d+\])?$/.test(field.name)||names.has(field.name)||field.disabled||!Array.isArray(field.options))throw Error('Не распознано поле '+field.name);
        names.add(field.name);
        if(field.kind==='textarea'){if(field.options.length)throw Error('Неизвестный тип текста');continue;}
        if(!rating(field)&&!recommend(field)&&!(field.kind==='checkbox'&&field.options.length===1))throw Error('Неподдерживаемый тип вопроса '+q.id);
        for(const o of field.options){if(!o.id||ids.has(o.id)||o.disabled||!o.label)throw Error('Неоднозначный вариант');ids.add(o.id);}
      }
    }
    return f;
  }
  function planFrom(report){
    if(report?.schema!=='rdc-all-surveys-v1'||!Array.isArray(report.courses)||report.courses.length>100)throw Error('Неверный JSON анкет');
    const seen=new Set(),out=[];
    for(const c of report.courses){
      if(!/^[1-9]\d*$/.test(c.id)||!Array.isArray(c.items))throw Error('Неизвестная дисциплина');
      for(const x of c.items){
        if(x.state!=='open'||x.type!=='questionnaire')continue;
        if(!/^[1-9]\d*$/.test(x.id)||seen.has(x.id)||x.url!==origin+'/mod/questionnaire/view.php?id='+x.id||x.forms?.length!==1)throw Error('Неоднозначная анкета '+x.id);
        const f=validateForm(x.forms[0]);seen.add(x.id);
        out.push({id:x.id,courseId:c.id,course:clean(c.name).slice(0,300),url:x.url,form:f});
      }
    }
    if(out.length>50)throw Error('Слишком много анкет');return out;
  }
  function fullGrade(g){const m=String(g||'').trim().match(/^(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)$/);if(!m)return false;const a=Number(m[1].replace(',','.')),b=Number(m[2].replace(',','.'));return b>0&&a===b;}
  // Match semantic question/field identity, not incidental DOM order.
  const normLabel=x=>clean(String(x??'').replace(/&nbsp;|\u00a0/gi,' ')).trim();
  function sameQuestionnaire(expected,actual){
    validateForm(expected);validateForm(actual);
    if(expected.questions.length!==actual.questions.length)return false;
    return expected.questions.every(q=>{
      const v=actual.questions.find(x=>x.id===q.id);
      if(!v||normLabel(v.context)!==normLabel(q.context)||v.fields.length!==q.fields.length)return false;
      return q.fields.every(f=>{
        const w=v.fields.find(x=>x.name===f.name);
        return !!w&&f.kind===w.kind&&!!f.required===!!w.required&&f.options.length===w.options.length&&f.options.every(o=>w.options.some(p=>normLabel(p.label)===normLabel(o.label)&&(recommend(f)||p.id===o.id)&&!p.disabled));
      });
    });
  }
  const routeEqual=(left,right)=>{try{
    const x=new URL(left,origin),y=new URL(right,origin);
    return x.origin===origin&&y.origin===origin&&x.pathname===y.pathname&&JSON.stringify([...x.searchParams].sort())===JSON.stringify([...y.searchParams].sort());
  }catch{return false;}};
  function activeTicket(t){const g=parse(localStorage,surveyGate);return t&&g?.token===t.token&&g?.id===t.item?.id&&g?.until>Date.now()&&t.until>Date.now();}
  function reportWorker(t,state,error=''){
    if(!activeTicket(t))return;
    localStorage.setItem(surveyResult,JSON.stringify({token:t.token,id:t.item.id,state,error:clean(error).slice(0,400),at:now()}));
  }
  function worker(){
    const t=parse(sessionStorage,surveyTicket);
    if(!activeTicket(t))return;
    reportWorker(t,'worker_'+t.stage);
    try{
      const item=t.item;
      validateForm(item.form);
      if(t.stage==='submitted'){reportWorker(t,'submitted');return;}
      if(t.stage==='view'){
        if(!routeEqual(location.href,item.url))throw Error('Адрес анкеты не совпал');
        document.__rdcBase=location.href;
        const links=entryLinks(document,'questionnaire',location.href);
        if(links.length!==1){
          if(!links.length&&completeText.test(txt(area(document),16000))){reportWorker(t,'already_completed');return;}
          throw Error('Не найдена единственная штатная ссылка на анкету');
        }
        t.entry=links[0].url;t.stage='form';sessionStorage.setItem(surveyTicket,JSON.stringify(t));
        if(!activeTicket(t))return;
        reportWorker(t,'opening_form');location.assign(t.entry);return;
      }
      if(t.stage!=='form'||!routeEqual(location.href,t.entry))throw Error('Адрес формы не совпал');
      document.__rdcBase=location.href;
      const fs=forms(document,'questionnaire');
      if(fs.length!==1)throw Error('Найдено форм анкеты: '+fs.length+' вместо одной');
      if(!sameQuestionnaire(item.form,fs[0]))throw Error('Изменились вопросы или варианты: требуется новый сбор');
      reportWorker(t,'form_verified');
      const nativeForms=Array.from(area(document).querySelectorAll('form')).filter(f=>{try{const u=new URL(f.action,location.href);return f.method.toLowerCase()==='post'&&u.origin===origin&&u.pathname==='/mod/questionnaire/complete.php'&&item.form.questions.every(q=>{const el=document.getElementById(q.id);return el&&f.contains(el);});}catch{return false;}});
      const form=nativeForms.length===1?nativeForms[0]:null;
      if(!form||form.method.toLowerCase()!=='post'||new URL(form.action,location.href).origin!==origin||new URL(form.action,location.href).pathname!=='/mod/questionnaire/complete.php')throw Error('Не найдена штатная форма');
      const submit=Array.from(form.querySelectorAll('input[type="submit"],button[type="submit"]')).filter(e=>!e.disabled&&clean(e.value||e.textContent)==='Сдать ответы на опрос');
      if(submit.length!==1)throw Error('Не найдена кнопка сдачи анкеты');
      const actions=[],verify=[];
      for(const q of item.form.questions)for(const f of q.fields){
        const fieldset=document.getElementById(q.id);
        if(!fieldset||!form.contains(fieldset)||!Object.prototype.hasOwnProperty.call(t.answers,f.name))throw Error('Не найдено поле '+f.name);
        let value=t.answers[f.name];const live=fs[0].questions.find(x=>x.id===q.id).fields.find(x=>x.name===f.name);
        if(recommend(f)&&value){const label=f.options.find(o=>o.id===value)?.label;const matched=live.options.find(o=>normLabel(o.label)===normLabel(label));if(!matched)throw Error('Не найдена рекомендация');value=matched.id;}
        const els=Array.from(form.elements).filter(e=>e.name===f.name&&!e.disabled&&fieldset.contains(e));
        if(f.kind==='radio'){
          if(els.length!==f.options.length||els.some(e=>e.type!=='radio'||!live.options.some(o=>o.id===e.id)))throw Error('Изменились варианты '+f.name);
          const target=value?els.find(e=>e.id===value):null;
          if((f.required&&!target)||(value&&!target))throw Error('Нет согласованного ответа '+f.name);
          if(els.some(e=>e.checked&&e!==target))throw Error('Уже выбран другой ответ; не перезаписываю');
          if(target)actions.push(()=>{if(!target.checked)target.click();});
          verify.push(()=>els.every(e=>e.checked===(e===target)));
        }else if(f.kind==='checkbox'){
          if(els.length!==1||els[0].type!=='checkbox'||els[0].id!==f.options[0].id||typeof value!=='boolean'||(f.required&&!value))throw Error('Изменился флажок '+f.name);
          const el=els[0];if(el.checked&&!value)throw Error('Уже выбран другой ответ; не перезаписываю');
          actions.push(()=>{if(el.checked!==value)el.click();});verify.push(()=>el.checked===value);
        }else{
          if(els.length!==1||els[0].tagName!=='TEXTAREA'||typeof value!=='string'||value.length>4000||(f.required&&!value.trim()))throw Error('Изменилось текстовое поле '+f.name);
          const el=els[0];if(el.value&&el.value!==value)throw Error('В поле есть другой текст; не перезаписываю');
          actions.push(()=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});verify.push(()=>el.value===value);
        }
      }
      if(!activeTicket(t))return;
      for(const a of actions)a();
      if(!verify.every(f=>f())||!form.checkValidity())throw Error('Ответы не прошли проверку формы');
      reportWorker(t,'filled');
      if(!activeTicket(t))return;
      // Consume the ticket before submission; no automatic retry after uncertain network results.
      t.stage='submitted';sessionStorage.setItem(surveyTicket,JSON.stringify(t));
      reportWorker(t,'submitted');submit[0].click();
    }catch(e){reportWorker(t,'error',String(e.message||e));}
  }
  if(location.pathname.startsWith('/mod/questionnaire/')){worker();return;}

  const panel=document.createElement('div');panel.id='rdc-survey-audit';panel.style.cssText='position:fixed;left:16px;bottom:16px;width:345px;max-width:90vw;max-height:65vh;overflow:auto;background:#142236;color:white;border:1px solid #53677e;border-radius:10px;padding:12px;z-index:2147483647;font:13px/1.4 Arial,sans-serif';
  const heading=document.createElement('strong');heading.textContent='Анкеты всех дисциплин · v1.5.94';const status=document.createElement('div');status.style.cssText='white-space:pre-wrap;margin:8px 0';const results=document.createElement('div');const controls=document.createElement('div');controls.style.cssText='display:flex;flex-wrap:wrap;gap:5px';
  function btn(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='padding:5px 8px;cursor:pointer';b.onclick=fn;controls.append(b);return b;}
  const run=btn('Собрать все анкеты',scan),stop=btn('Стоп',()=>controller?.abort()),save=btn('Скачать JSON',download);stop.disabled=true;save.disabled=true;
  panel.append(heading,status,controls,results);document.body.append(panel);
  const say=t=>status.textContent=t;
  function download(){if(!last)return;const a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify(last,null,2)],{type:'application/json'}));a.href=u;a.download='RDC_All_Surveys_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);}
  function render(){
    results.replaceChildren();if(!last)return;const all=last.courses.flatMap(c=>c.items),counts={};for(const x of all)counts[x.state]=(counts[x.state]||0)+1;
    last.summary={courses:last.courses.length,coursesRead:last.courses.filter(c=>c.scanned).length,items:all.length,counts,requests,errors:last.errors.length};
    last.pending=last.courses.flatMap(c=>c.items.filter(x=>x.state!=='completed').map(x=>({courseId:c.id,course:c.name,id:x.id,title:x.title,state:x.state,questions:x.forms?.reduce((n,f)=>n+f.questions.length,0)||0})));
    for(const c of last.courses){const d=document.createElement('details'),h=document.createElement('summary');h.textContent=c.name+' — '+c.items.filter(x=>x.state!=='completed').length+' требуют проверки';d.append(h);for(const x of c.items){const p=document.createElement('div'),a=document.createElement(x.url?'a':'span');a.textContent=x.title;if(x.url){a.href=x.url;a.target='_blank';a.rel='noopener';a.style.color='#a9ddff';}p.append(a,document.createTextNode(' · '+x.state+' · вопросов: '+(x.forms?.reduce((n,f)=>n+f.questions.length,0)||0)));d.append(p);}if(c.error)d.append(document.createTextNode(c.error));results.append(d);}
    say('Дисциплин: '+last.summary.coursesRead+'/'+last.summary.courses+'; анкет: '+all.length+'\nНужно проверить: '+last.pending.length+'; открытых: '+(counts.open||0)+'; завершённых: '+(counts.completed||0)+'; ошибок: '+last.errors.length+(last.complete?'\nСканирование закончено.':'\nОтчёт неполный.'));
  }
  async function scan(){
    if(controller||fillAbort)return;controller=new AbortController();const signal=controller.signal;requests=0;run.disabled=true;stop.disabled=false;save.disabled=true;results.replaceChildren();
    last={schema:'rdc-all-surveys-v1',version:'1.5.94',capturedAt:new Date().toISOString(),courses:[],errors:[],complete:false,limitations:['Только обнаруженные дисциплины и видимые ссылки.','Неизвестный статус не означает незавершённость.','Собираются открытые формы без отправки и без значений введённых ответов.','Многостраничные анкеты: только первая доступная страница; остальные отмечаются для ручного просмотра.']};
    const issue=(scope,e)=>last.errors.push({scope,error:clean(e.message||e).slice(0,400)});
    try{
      say('Ищу дисциплины…');let list=[];if(location.pathname.startsWith('/my'))list=courseLinks(document,location.href);else{try{list=courseLinks(await get(origin+'/my/study/',signal),origin+'/my/study/');}catch(e){issue('dashboard',e);}}
      const current=new URL(location.href);if(current.pathname==='/course/view.php'&&idOf(current)&&!list.some(c=>c.id===idOf(current)))list.push({id:idOf(current),name:txt(document.querySelector('h1'),300)||'Курс '+idOf(current),url:courseUrl(idOf(current)),scanned:false,items:[]});
      if(!list.length)throw Error('Курсы не найдены: открой и разверни список дисциплин');
      last.courses=list;
      for(let i=0;i<list.length&&!signal.aborted;i++){
        const c=list[i];say('Дисциплина '+(i+1)+'/'+list.length+': '+c.name);
        try{const d=await get(c.url,signal);c.items=candidates(d,c);c.scanned=true;}catch(e){c.error=clean(e.message||e);issue('course:'+c.id,e);continue;}
        for(let j=0;j<c.items.length&&!signal.aborted;j++){
          const item=c.items[j];if(!item.url)continue;say('Дисциплина '+(i+1)+'/'+list.length+': '+c.name+'\nАнкета '+(j+1)+'/'+c.items.length+': '+item.title);
          try{await inspect(item,signal);}catch(e){item.state=signal.aborted?'stopped':'error';item.error=clean(e.message||e);issue('survey:'+item.id,e);}
        }
      }
      last.complete=!signal.aborted&&list.every(c=>c.scanned)&&!last.errors.length;
    }catch(e){issue('discovery',e);}finally{controller=null;run.disabled=false;stop.disabled=true;save.disabled=false;render();cache();download();}
  }
  // The user explicitly chooses answers; one click submits all reviewed questionnaires.
  const review=document.createElement('details'),reviewTitle=document.createElement('summary'),reviewBody=document.createElement('div');
  reviewTitle.textContent='Настройки ответов и запуск';review.append(reviewTitle,reviewBody);controls.after(review);
  review.style.cssText='margin:10px 0;padding:8px;border:1px solid #53677e;border-radius:6px';
  const surveyDetails=document.createElement('details'),surveyDetailsTitle=document.createElement('summary');surveyDetailsTitle.textContent='Список найденных анкет и баллы';results.before(surveyDetails);surveyDetails.append(surveyDetailsTitle,results);
  function revealReview(){review.open=true;panel.scrollTop=0;review.scrollIntoView({block:'nearest'});}
  let reviewSource=null;
  const imp=document.createElement('input');imp.type='file';imp.accept='.json,application/json';imp.hidden=true;panel.append(imp);
  btn('Импорт JSON',()=>imp.click());
  const prepare=btn('▶ Заполнить все анкеты',()=>{
    trace('prepare_clicked');try{if(!last)throw Error('Сначала собери анкеты или импортируй JSON');if(reviewSource!==last||!reviewBody.childElementCount)buildReview();revealReview();}catch(e){say(String(e.message||e));trace('prepare_error',{error:clean(e.message||e)});downloadQueueLog();}
  });
  const logKey='rdc-survey-queue-log-v1',resultLog=parse(localStorage,logKey)?.events||[];let fillAbort=null,fillWindow=null;
  const persistLog=()=>{try{localStorage.setItem(logKey,JSON.stringify({schema:'rdc-survey-queue-log-v1',version:'1.5.94',events:resultLog}));}catch{}};
  const resultButton=btn('Лог заполнения',downloadQueueLog);
  function downloadQueueLog(){
    const a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify({schema:'rdc-survey-queue-log-v1',version:'1.5.94',exportedAt:now(),page:location.pathname,scanVersion:last?.version||null,pending:last?.pending?.length||0,status:status.textContent,events:resultLog},null,2)],{type:'application/json'}));a.href=u;a.download='RDC_Survey_Queue_'+now().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);
  }
  resultButton.disabled=false;
  function trace(state,extra={}){resultLog.push({at:now(),state,...extra});if(resultLog.length>1000)resultLog.splice(0,resultLog.length-1000);persistLog();}
  trace('panel_ready',{version:'1.5.94'});
  const cache=()=>{try{localStorage.setItem(surveyCache,JSON.stringify(last));}catch{}};
  imp.onchange=async()=>{try{
    if(controller||fillAbort)throw Error('Сначала останови текущую очередь');
    const f=imp.files?.[0];if(!f||f.size>3000000)throw Error('JSON отсутствует или слишком большой');
    const data=JSON.parse(await f.text());const imported=planFrom(data);trace('import_ok',{surveys:imported.length,sourceVersion:data.version});
    last=data;requests=0;cache();save.disabled=false;render();buildReview();revealReview();
  }catch(e){say('Импорт: '+String(e.message||e));trace('import_error',{error:clean(e.message||e)});downloadQueueLog();}finally{imp.value='';}};
  function buildReview(){
    if(fillAbort)throw Error('Заполнение уже идёт');
    const plans=planFrom(last);reviewSource=last;reviewBody.replaceChildren();trace('review_ready',{surveys:plans.length,questions:plans.reduce((n,x)=>n+x.form.questions.length,0)});
    if(!plans.length){reviewBody.textContent='Открытых поддерживаемых анкет нет.';return;}
    const p=document.createElement('p');p.textContent='1. Выбери общую оценку и рекомендацию. 2. Нажми зелёную кнопку запуска. При необходимости раскрой отдельные дисциплины и уточни ответы.';reviewBody.append(p);
    const entries=[];
    function select(options,placeholder){const el=document.createElement('select');el.style.cssText='max-width:100%;width:100%;color:#142236;background:white';const empty=document.createElement('option');empty.value='';empty.textContent=placeholder;el.append(empty);for(const [v,t] of options){const o=document.createElement('option');o.value=v;o.textContent=t;el.append(o);}return el;}
    function label(text,el,where){const l=document.createElement('label');l.style.cssText='display:block;margin:6px 0';l.append(document.createTextNode(text),el);where.append(l);}
    const score=select([1,2,3,4,5].map(x=>[String(x),String(x)]),'Выбери общую оценку 1–5'),yes=select([['Да','Да'],['Нет','Нет']],'Выбери рекомендацию');
    label('Общая оценка (1–5): ',score,reviewBody);label('Рекомендуешь курсы (Да/Нет): ',yes,reviewBody);
    const apply=document.createElement('button');apply.type='button';apply.textContent='Применить выбранные значения';apply.hidden=true;reviewBody.append(apply);
    const individual=document.createElement('details'),individualTitle=document.createElement('summary');individualTitle.textContent='Изменить отдельные ответы ('+plans.length+' дисциплин)';individual.append(individualTitle);reviewBody.append(individual);
    for(const item of plans){
      const group=document.createElement('details'),h=document.createElement('summary');h.textContent=item.course+' · '+item.form.questions.length+' вопросов';group.append(h);individual.append(group);
      const fields=[];
      for(const q of item.form.questions){
        const block=document.createElement('div');block.style.cssText='border-top:1px solid #53677e;padding:5px 0';const t=document.createElement('div');t.textContent=q.context;block.append(t);group.append(block);
        for(const f of q.fields){
          let el;
          if(rating(f)){el=select(f.options.map((o,i)=>[o.id,String(i+1)]),f.required?'Выбери оценку':'Не отвечать');block.append(el);}
          else if(recommend(f)){el=select(f.options.map(o=>[o.id,o.label]),'Выбери ответ');block.append(el);}
          else if(f.kind==='checkbox'){el=document.createElement('input');el.type='checkbox';const l=document.createElement('label');l.style.display='block';l.append(el,document.createTextNode(' '+f.options[0].label));block.append(l);}
          else{el=document.createElement('textarea');el.maxLength=4000;el.rows=2;el.style.cssText='width:100%;box-sizing:border-box';el.placeholder=f.required?'Обязательный ответ':'Необязательный комментарий';block.append(el);}
          fields.push({f,el});entries.push({f,el});
        }
      }
      item.ui=fields;
    }
    const applyRating=()=>{if(score.value)for(const {f,el} of entries)if(rating(f))el.value=f.options[Number(score.value)-1].id;};
    const applyRecommendation=()=>{if(yes.value)for(const {f,el} of entries)if(recommend(f))el.value=f.options.find(o=>o.label===yes.value).id;};
    const progress=document.createElement('div');progress.style.cssText='padding:5px 0;font-weight:bold';
    const refreshProgress=()=>{const required=entries.filter(x=>x.f.required),done=required.filter(x=>x.f.kind==='checkbox'?x.el.checked:!!x.el.value).length;progress.textContent='Обязательных ответов заполнено: '+done+'/'+required.length;progress.style.color='';};
    score.onchange=()=>{applyRating();refreshProgress();trace('rating_selected',{selected:!!score.value});};yes.onchange=()=>{applyRecommendation();refreshProgress();trace('recommendation_selected',{selected:!!yes.value});};apply.onclick=()=>{applyRating();applyRecommendation();refreshProgress();};
    for(const {el} of entries){el.addEventListener('change',refreshProgress);el.addEventListener('input',refreshProgress);}
    apply.after(progress);refreshProgress();
    const submit=document.createElement('button');submit.type='button';submit.textContent='▶ ОТПРАВИТЬ ВСЕ '+plans.length+' АНКЕТ';submit.style.cssText='display:block;width:100%;margin:8px 0;padding:12px 5px;font-weight:bold;background:#167b43;color:white;border:1px solid #72c795;border-radius:6px;cursor:pointer';progress.after(submit);
    submit.onclick=()=>{
      trace('submit_clicked',{surveys:plans.length,required:entries.filter(x=>x.f.required).length,answered:entries.filter(x=>x.f.required&&(x.f.kind==='checkbox'?x.el.checked:!!x.el.value)).length});
      try{
        if(controller||fillAbort)throw Error('Другая очередь уже работает');
        const jobs=plans.map(item=>{
          const answers={};
          for(const {f,el} of item.ui){
            const value=f.kind==='checkbox'?el.checked:el.value;
            if(f.required&&(!value||typeof value==='string'&&!value.trim()))throw Error('Не заполнен обязательный ответ: '+item.course+' / '+f.name);
            answers[f.name]=value;
          }
          const {ui,...rest}=item;return {...rest,answers};
        });
        // The explicitly labelled submit button is the confirmation; open in the original click gesture.
        const name='rdc-survey-worker-'+crypto.randomUUID();
        const win=window.open('about:blank',name);if(!win||win.closed)throw Error('Разреши всплывающие окна Росдистанта');
        trace('worker_opened',{surveys:jobs.length});review.open=false;void fillQueue(jobs,win).catch(e=>{trace('fatal',{error:clean(e.message||e)});say('Ошибка очереди: '+String(e.message||e));downloadQueueLog();});
      }catch(e){say(String(e.message||e));progress.textContent=String(e.message||e);progress.style.color='#ffb3b3';trace('launch_error',{error:clean(e.message||e)});downloadQueueLog();}
    };
  }
  async function fillQueue(jobs,win){
    fillAbort=new AbortController();const signal=fillAbort.signal;fillWindow=win;
    const token=crypto.randomUUID();trace('queue_start',{surveys:jobs.length});requests=0;
    run.disabled=true;prepare.disabled=true;stop.disabled=false;resultButton.disabled=false;
    const event=(item,state,extra={})=>{resultLog.push({at:now(),id:item.id,course:item.course,state,...extra});persistLog();};
    let confirmed=0,unconfirmed=0;
    const check=async item=>{
      const c={id:item.courseId,url:courseUrl(item.courseId)};
      const d=await get(c.url,signal);return candidates(d,c).find(x=>x.id===item.id&&x.type==='questionnaire');
    };
    try{
      for(let i=0;i<jobs.length&&!signal.aborted;i++){
        const item=jobs[i];say('Анкета '+(i+1)+'/'+jobs.length+': '+item.course+'\nПодтверждено: '+confirmed);
        try{
          event(item,'checking_course');const current=await check(item);
          if(!current||!current.url)throw Error('Анкета недоступна на странице курса');event(item,'course_checked',{grade:current.grade||''});
          if(fullGrade(current.grade)){confirmed++;event(item,'skipped_full',{grade:current.grade});continue;}
          if(win.closed)throw Error('Рабочее окно закрыто');
          localStorage.removeItem(surveyResult);
          const until=Date.now()+90000;
          localStorage.setItem(surveyGate,JSON.stringify({token,id:item.id,until}));
          win.sessionStorage.setItem(surveyTicket,JSON.stringify({token,item:{id:item.id,url:item.url,form:item.form},answers:item.answers,stage:'view',until}));
          win.location.assign(item.url);event(item,'opened');
          let verified=false,seen='';
          while(!signal.aborted&&Date.now()<until){
            await delay(2500);if(signal.aborted)break;
            const workerState=parse(localStorage,surveyResult);
            if(workerState?.token===token&&workerState.id===item.id&&workerState.state!==seen){seen=workerState.state;event(item,seen,workerState.error?{error:workerState.error}:{});say('Анкета '+(i+1)+'/'+jobs.length+': '+item.course+'\nЭтап: '+seen+(workerState.error?' — '+workerState.error:'')+'\nПодтверждено: '+confirmed);}
            if(seen==='error')throw Error(workerState.error||'Ошибка формы');
            const after=await check(item);
            if(fullGrade(after?.grade)){confirmed++;verified=true;event(item,'confirmed',{grade:after.grade});break;}
            if(win.closed)throw Error('Окно закрыто до подтверждения балла');
          }
          if(!verified&&!signal.aborted){unconfirmed++;event(item,'unconfirmed',{reason:'Баллы не подтверждены; повторной отправки нет',lastWorkerStage:seen||'no_worker_response'});}
        }catch(e){if(signal.aborted)break;unconfirmed++;event(item,'error',{error:clean(e.message||e).slice(0,400)});if(win.closed)break;}
        finally{localStorage.removeItem(surveyGate);}
      }
    }finally{
      localStorage.removeItem(surveyGate);try{win.close();}catch{}fillWindow=null;fillAbort=null;
      run.disabled=false;prepare.disabled=false;stop.disabled=true;
      say((signal.aborted?'Остановлено.':'Очередь закончена.')+' Подтверждено 3/3: '+confirmed+'/'+jobs.length+'; не подтверждено: '+(jobs.length-confirmed)+'.');trace('queue_end',{confirmed,total:jobs.length,unconfirmed:jobs.length-confirmed,aborted:signal.aborted});downloadQueueLog();
    }
  }
  stop.onclick=()=>{controller?.abort();if(fillAbort){fillAbort.abort();localStorage.removeItem(surveyGate);try{fillWindow?.close();}catch{}}};
  window.addEventListener('pagehide',()=>{if(fillAbort){fillAbort.abort();localStorage.removeItem(surveyGate);try{fillWindow?.close();}catch{}}});
  const cached=parse(localStorage,surveyCache);
  if(cached){try{const jobs=planFrom(cached);last=cached;save.disabled=false;render();trace('cache_loaded',{surveys:jobs.length});buildReview();revealReview();}catch(e){say('Кэш анкет: '+String(e.message||e));trace('cache_error',{error:clean(e.message||e)});}}
  else say('Собери анкеты или импортируй JSON. Заполнение запускается только после выбора и подтверждения твоих ответов.');

})();

/* English SCORM batch collection: ordinary native launch and rendered content, no answer submission or grade writes. */
(() => {
  'use strict';
  if(window.top!==window.self||location.origin!=='https://edu.rosdistant.ru'||!document.body)return;
  const u=new URL(location.href),course=u.pathname==='/course/view.php'&&u.searchParams.get('id')==='13544';
  const view=u.pathname==='/mod/scorm/view.php',player=u.pathname==='/mod/scorm/player.php';
  if(!course&&!view&&!player)return;
  const known=[['228600','Part 1. Research Your Future Employer'],['228601','Part 2. Resume'],['228602','Part 3. Grammar Point'],['228605','Part 1. Preparing for an Interview'],['228606','Part 2. Mock Interview'],['228607','Part 3. Negotiate Your Salary'],['228610','Part 1. Instant Messaging At Work'],['228611','Part 2. Email Communication At Work'],['228612','Part 3. Grammar Point']];
  const gateKey='rdc-english-batch-gate-v1',manifestKey='rdc-english-batch-manifest-v1',prefix='rdc-english-batch-result-v1:';
  const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'null');}catch{return null;}};
  const write=(k,x)=>localStorage.setItem(k,JSON.stringify(x));
  const clean=(x,n=1000)=>String(x??'').replace(/\s+/g,' ').replace(/[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/gu,'[email]').replace(/\b(?:sesskey|csrf(?:token)?|token|password|authorization|apikey|sessionid)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi,'[redacted]').replace(/\b[A-Za-z0-9_-]{48,}\b/g,'[redacted]').trim().slice(0,n);
  const iso=()=>new Date().toISOString();
  const shown=e=>{if(!e?.isConnected||!e.getClientRects().length)return false;for(let n=e;n?.nodeType===1;n=n.parentElement){const st=n.ownerDocument.defaultView.getComputedStyle(n);if(n.hidden||n.getAttribute('aria-hidden')==='true'||st.display==='none'||st.visibility!=='visible'||st.opacity==='0')return false;}return true;};
  const enabled=e=>shown(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!/(?:^|\s)[\w-]*--disabled(?:\s|$)/.test(e.getAttribute('class')||'');
  const label=e=>clean(e?.getAttribute('aria-label')||e?.innerText||e?.value||e?.getAttribute('title')||'',500);
  const active=t=>{const g=read(gateKey);return !!(t&&g&&t.token===g.token&&t.id===g.id&&g.until>Date.now());};
  const resultKey=t=>prefix+t.runId+':'+t.id;
  const pause=ms=>new Promise(r=>setTimeout(r,ms));
  const encoder=new TextEncoder();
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

  // Archive only rendered learning content. Never copy application state, scripts,
  // hidden answers, event attributes, form values, storage or session URLs.

    const actionDB='rdc-english-actions-db-v1',actionPref='rdc-english-recording-v1',actionEpoch='rdc-english-actions-epoch-v1';
    const actionGeneration=()=>localStorage.getItem(actionEpoch)||'initial';
    let actionDBPromise=null;
    function openActions(){
      if(!actionDBPromise)actionDBPromise=new Promise((resolve,reject)=>{
        const req=indexedDB.open(actionDB,1);
        req.onupgradeneeded=()=>{const st=req.result.createObjectStore('events',{keyPath:'eventId'});st.createIndex('generation','generation');};
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Хранилище записи заблокировано'));
      });
      return actionDBPromise;
    }
    async function putAction(x){
      if(x.generation!==actionGeneration())return;
      const db=await openActions();
      if(x.generation!==actionGeneration())return;
      await new Promise((resolve,reject)=>{const tx=db.transaction('events','readwrite');tx.objectStore('events').put(x);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
    }
    async function readActions(){
      const db=await openActions(),generation=actionGeneration();
      const rows=await new Promise((resolve,reject)=>{const req=db.transaction('events','readonly').objectStore('events').index('generation').getAll(IDBKeyRange.only(generation));req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
      return rows.sort((a,b)=>a.at.localeCompare(b.at)||a.eventId.localeCompare(b.eventId));
    }
    async function clearActions(){
      localStorage.setItem(actionEpoch,crypto.randomUUID());
      const db=await openActions();
      await new Promise((resolve,reject)=>{const tx=db.transaction('events','readwrite');tx.objectStore('events').clear();tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
    }
    function saveActionsFile(report){
      const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'})),a=document.createElement('a');
      a.href=u;a.download='RDC_English_Actions_All_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);
    }

  const archiveDB='rdc-english-rendered-v1',archiveStore='snapshots';
  let dbPromise=null;
  function openArchive(){
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
      const req=indexedDB.open(archiveDB,1);
      req.onupgradeneeded=()=>{const store=req.result.createObjectStore(archiveStore,{keyPath:'key'});store.createIndex('runId','runId');};
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('IndexedDB blocked'));
    });
    return dbPromise;
  }
  async function archivePut(row){
    const db=await openArchive();
    await new Promise((resolve,reject)=>{const tx=db.transaction(archiveStore,'readwrite');tx.objectStore(archiveStore).put(row);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
  }
  async function archiveRows(runId){
    const db=await openArchive();
    return new Promise((resolve,reject)=>{const req=db.transaction(archiveStore,'readonly').objectStore(archiveStore).index('runId').getAll(IDBKeyRange.only(runId));req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  }
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function resourcePath(raw,d){
    try{const x=new URL(raw,d.location.href);return x.origin===location.origin&&/^\/pluginfile\.php\/\d+\/mod_scorm\/content\//.test(x.pathname)&&!/(?:token|sesskey|password)/i.test(x.pathname)?x.pathname:null;}catch{return null;}
  }
  function renderedHTML(main,d){
    // Use only visible nodes and whitelisted presentation attributes, not raw outerHTML.
    const tags=new Set('article aside section main div p span h1 h2 h3 h4 h5 h6 ul ol li table thead tbody tr td th strong b em i u blockquote pre code br hr button a label input select option img audio video source figure figcaption dl dt dd'.split(' '));
    let count=0,size=0;const limit=700000;
    function walk(n){
      if(++count>25000||size>limit)return '';
      if(n.nodeType===3){const v=esc(clean(n.nodeValue,16000));size+=v.length;return v;}
      if(n.nodeType!==1||(!shown(n)&&!(n.closest('.quiz-match__list')&&RDCMatchReview.visual(n)))||n.closest('[id^="rdc-"],[contenteditable="true"]')||/^(script|style|template|noscript|iframe|frame|object|embed|textarea|svg|canvas)$/.test(n.localName))return '';
      if(n.localName==='input'&&!/^(radio|checkbox)$/.test(n.type))return '';
      const tag=tags.has(n.localName)?n.localName:'div';
      let attrs='';
      for(const k of ['class','role','aria-label','aria-checked','aria-selected','aria-disabled','type','alt','title','colspan','rowspan'])if(n.hasAttribute(k))attrs+=' '+k+'="'+esc(clean(n.getAttribute(k),500))+'"';
      if(n.matches('input[type="radio"],input[type="checkbox"]')&&n.checked)attrs+=' checked';
      if(n.disabled)attrs+=' disabled';
      if(/^(img|audio|video|source)$/.test(tag)){const p=resourcePath(n.currentSrc||n.getAttribute('src'),d);if(p)attrs+=' data-source-path="'+esc(p)+'"';}
      const h='<'+tag+attrs+'>';size+=h.length;
      if(/^(br|hr|img|input|source)$/.test(tag))return h;
      return h+Array.from(n.childNodes).map(walk).join('')+'</'+tag+'>';
    }
    const html=walk(main);
    return {html:'<!doctype html><html lang="en"><meta charset="utf-8"><title>'+esc(clean(d.title,200))+'</title><body>'+html+'</body></html>',truncated:count>25000||size>limit};
  }
  function saveFile(data){
    const href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'})),a=document.createElement('a');
    a.href=href;a.download='RDC_English_All_SCORM_'+iso().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),30000);
  }
  function gradeOf(raw){
    const m=String(raw||'').match(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/);
    if(!m)return null;const earned=Number(m[1].replace(',','.')),max=Number(m[2].replace(',','.'));return max>0&&earned>=0&&earned<=max?{earned,max}:null;
  }
  function inventory(d){
    return known.map(([id,title])=>{
      const row=d.getElementById('module-'+id);
      const link=Array.from(row?.querySelectorAll('a[href]')||[]).find(e=>{try{const x=new URL(e.getAttribute('href'),location.origin);return x.origin===location.origin&&x.pathname==='/mod/scorm/view.php'&&x.searchParams.get('id')===id;}catch{return false;}});
      const grade=gradeOf(row?.querySelector('.gradesoncoursepage')?.textContent);
      const locked=!link||link.getAttribute('aria-disabled')==='true';
      return {id,title,url:locked?null:location.origin+'/mod/scorm/view.php?id='+id,grade,state:grade&&grade.earned===grade.max?'maximum':locked?'locked':'pending',restriction:clean(row?.querySelector('.availabilityinfo')?.innerText,1000)};
    });
  }
  if(course){
    const p=document.createElement('div');p.id='rdc-english-batch';p.style.cssText='position:fixed;right:12px;bottom:12px;z-index:2147483647;width:300px;max-width:90vw;background:#142236;color:white;border:1px solid #53677e;border-radius:8px;padding:9px;font:13px/1.35 Arial;';
    const title=document.createElement('b');title.textContent='Английский · пакетный сбор v1.5.94';
    const status=document.createElement('div');status.style.cssText='white-space:pre-wrap;margin:7px 0';
    const grid=document.createElement('div');grid.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:5px';
    const details=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('div');summary.textContent='Модули и результаты';details.append(summary,list);
    let worker=null,timer=null,run=read(manifestKey),jobs=[],index=0,current=null,busy=false;
    const say=t=>status.textContent=t;
    function button(t,fn){const b=document.createElement('button');b.type='button';b.textContent=t;b.onclick=fn;b.style.cssText='padding:8px 4px;border:0;border-radius:5px;cursor:pointer;font:600 12px Arial';return b;}
    const start=button('▶ Собрать все',()=>launch(false)),resume=button('Продолжить сбор',()=>launch(true)),stop=button('■ Стоп / сброс',stopAll),save=button('Скачать ZIP',download);
    const actionsBtn=button('Скачать все действия',async()=>{try{saveActionsFile({schema:'rdc-english-actions-all-v1',version:'1.5.94',events:await readActions()});}catch(e){say('Ошибка журнала: '+clean(e.message||e));}});actionsBtn.style.gridColumn='1 / -1';grid.append(start,stop,save,resume,actionsBtn);p.append(title,status,grid,details);document.body.append(p);
    function persist(){write(manifestKey,run);}
    function getResult(id){return run?read(resultKey({runId:run.runId,id})):null;}
    function render(){
      list.replaceChildren();let questions=0;
      for(const row of run?.items||inventory(document)){
        const res=getResult(row.id);questions+=(res?.questions||[]).filter(q=>q.state!=='answered').length;
        const el=document.createElement('div');el.style.cssText='margin:5px 0;border-bottom:1px solid #53677e;padding:3px 0';
        el.textContent=row.title+' — '+(row.state==='maximum'?'максимум':row.state==='locked'?'закрыто':res?res.status+' · '+res.questions.length+' вопросов':row.state);list.append(el);
      }
      stop.disabled=false;start.disabled=resume.disabled=busy;save.disabled=!run;
      if(!busy){const g=read(gateKey);say(g?.until>Date.now()?'Сбор запущен в другой вкладке. Нажми «Стоп / сброс» для остановки.':'Модулей: 9. Собрано вопросов для проверки: '+questions+'.');}
    }
    async function download(){
      if(!run)return;
      const modules=run.items.map(x=>({...x,result:getResult(x.id)}));
      const report=({schema:'rdc-english-all-scorm-v1',version:'1.5.94',courseId:'13544',exportedAt:iso(),runId:run.runId,state:run.state,modules,summary:{modules:modules.length,captured:modules.filter(x=>x.result?.questions?.length).length,questions:modules.reduce((n,x)=>n+(x.result?.questions||[]).filter(q=>q.state!=='answered').length,0)},limitations:['Только открытые штатно доступные материалы; вопросы за обязательными блокировками требуют повторного сбора.','Статус сбора не является оценкой или подтверждением выполнения.']});
      try{
        const rows=await archiveRows(report.runId),entries=[];
        const add=(path,text)=>entries.push({path,bytes:encoder.encode(text)});
        report.archive={snapshots:rows.length,truncated:rows.filter(x=>x.truncated).length,mode:'rendered-dom',scripts:'inventory-only',media:'references-only'};
        try{
          const actions=await readActions();report.archive.actions=actions.length;
          add('actions/all_actions.json',JSON.stringify({schema:'rdc-english-actions-all-v1',version:'1.5.94',events:actions},null,2));
        }catch(e){report.archive.actionsError=clean(e.message||e);}
        add('manifest.json',JSON.stringify(report,null,2));
        for(const m of modules){const base='modules/'+m.id+'/';add(base+'questions.json',JSON.stringify(m.result?.questions||[],null,2));add(base+'material.json',JSON.stringify(m.result?.pages||[],null,2));add(base+'events.json',JSON.stringify(m.result?.events||[],null,2));}
        for(const row of rows){const base='modules/'+row.id+'/snapshots/'+row.pageId+'-'+row.digest;add(base+'.html',row.html);add(base+'.json',JSON.stringify({title:row.title,at:row.at,scripts:row.scripts,media:row.media,truncated:row.truncated},null,2));}
        const href=URL.createObjectURL(new Blob(zipParts(entries),{type:'application/zip'})),a=document.createElement('a');
        a.href=href;a.download='RDC_English_All_SCORM_'+iso().replace(/[:.]/g,'-')+'.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),30000);
      }catch(e){say('ZIP недоступен: '+clean(e.message||e)+'. Скачиваю JSON.');saveFile(report);}
    }
    function cleanup(){if(timer!==null)clearInterval(timer);timer=null;try{const g=read(gateKey);if(current&&g?.token===current.token)localStorage.removeItem(gateKey);}catch{}}
    function markStopped(g){
      if(!g?.runId||!g.id)return;
      const key=resultKey(g),x=read(key);
      if(x&&!x.done){x.status='stopped';x.done=true;x.updatedAt=iso();write(key,x);}
    }
    function stopAll(){
      const g=read(gateKey);
      // Revoke the active ticket even from a newly opened course tab.
      localStorage.removeItem(gateKey);
      try{markStopped(g);}catch{}
      if(busy){finish('stopped');return;}
      run=read(manifestKey)||run;
      if(run?.state==='running'){run.state='stopped';run.finishedAt=iso();persist();}
      render();say('Сбор остановлен во всех вкладках. Блокировка снята. Вопросы сохранены. Нажми «Продолжить сбор».');
    }
    function stopRemote(){
      if(timer!==null)clearInterval(timer);timer=null;busy=false;
      try{worker?.close();}catch{}worker=null;current=null;
      run=read(manifestKey)||run;render();say('Сбор остановлен из другой вкладки. Данные сохранены.');
    }
    function finish(state){
      if(!busy)return;cleanup();busy=false;
      if(run){run.state=state;run.finishedAt=iso();persist();}
      try{worker?.close();}catch{}worker=null;current=null;render();
      say((state==='stopped'?'Остановлено.':'Пакетный сбор закончен.')+' Данные сохранены. Скачай общий JSON.');
      download();
    }
    function launch(continueOld){
      if(busy)return;
      try{
        const g=read(gateKey);if(g?.until>Date.now())throw Error('Сбор уже работает. Нажми «Стоп / сброс» в этой панели.');
        if(g){localStorage.removeItem(gateKey);try{markStopped(g);}catch{}}
        run=read(manifestKey)||run;
        const rows=inventory(document);
        const old=run;
        if(!continueOld||!run||run.schema!=='rdc-english-batch-v1'){
          if(old?.runId)for(const item of old.items||[])localStorage.removeItem(resultKey({runId:old.runId,id:item.id}));
          run={schema:'rdc-english-batch-v1',runId:crypto.randomUUID(),startedAt:iso(),items:rows,state:'running'};
        }else{run.items=rows;run.state='running';}
        jobs=rows.filter(x=>x.state==='pending'&&(!continueOld||(getResult(x.id)?.status!=='collected'||!getResult(x.id)?.questions?.length)));
        index=0;persist();render();if(!jobs.length){run.state='finished';persist();download();say('Нет доступных модулей для нового сбора.');return;}
        worker=window.open('about:blank','rdc-eng-batch-'+crypto.randomUUID());
        if(!worker||worker.closed)throw Error('Разреши всплывающие окна Росдистанта.');
        busy=true;render();next();
      }catch(e){if(busy)finish('stopped');say('Ошибка: '+clean(e.message||e));}
    }
    function next(){
      cleanup();if(!busy)return;
      if(index>=jobs.length){finish('finished');return;}
      if(!worker||worker.closed){finish('stopped');say('Рабочее окно закрыто. Нажми «Продолжить сбор».');return;}
      const item=jobs[index++];current={runId:run.runId,id:item.id,title:item.title,token:crypto.randomUUID(),workerName:worker.name,startedAt:Date.now(),until:Date.now()+180000};
      const key=resultKey(current),old=read(key);
      write(key,{id:item.id,status:'opening',done:false,questions:old?.questions||[],pages:old?.pages||[],events:old?.events||[],updatedAt:iso()});write(gateKey,current);
      say('Модуль '+index+'/'+jobs.length+' — '+item.title);
      worker.location.assign(item.url);
      timer=setInterval(()=>{
        if(!busy)return;const g=read(gateKey);if(!g||g.token!==current?.token){stopRemote();return;}const x=read(key);
        if(x?.done){render();next();return;}
        if(Date.now()>current.until||worker.closed){
          const res=x||{id:item.id,questions:[],pages:[],events:[]};res.status=worker.closed?'window_closed':'timeout';res.done=true;res.updatedAt=iso();write(key,res);render();next();return;
        }
        say('Модуль '+index+'/'+jobs.length+' — '+item.title+'\n'+(x?.status||'Открытие')+' · вопросов: '+(x?.questions?.length||0));
      },500);
    }
    window.addEventListener('storage',e=>{
      if(e.key===gateKey&&busy&&current&&read(gateKey)?.token!==current.token){stopRemote();return;}
      if(!busy&&(e.key===gateKey||e.key===manifestKey)){run=read(manifestKey)||run;render();}
    });
    window.addEventListener('pagehide',()=>{if(busy){const g=read(gateKey);const owns=g?.token===current?.token;cleanup();try{worker?.close();}catch{}if(owns){try{markStopped(g);run.state='stopped';persist();}catch{}}}});
    render();return;
  }
  const t=read(gateKey);if(!active(t)||!known.some(x=>x[0]===t.id))return;
  let own=false;try{own=window.name===t.workerName||window.opener?.name===t.workerName;}catch{}
  const verifiedPopup=player&&RDCMatchReview.popupMatches(t);
  if(!own&&!verifiedPopup)return;
  if(view&&u.searchParams.get('id')!==t.id)return;
  if(player&&window.name!==t.workerName&&!verifiedPopup){try{const parent=new URL(window.opener.location.href);if(parent.pathname!=='/mod/scorm/view.php'||parent.searchParams.get('id')!==t.id)return;}catch{return;}}
  let res=read(resultKey(t))||{id:t.id,questions:[],pages:[],events:[]};
  if(player){if(res.playerToken===t.token&&res.playerOwner&&res.playerOwner!==String(performance.timeOrigin))return;res.playerToken=t.token;res.playerOwner=String(performance.timeOrigin);write(resultKey(t),res);}
  function flush(status,done=false){
    if(!active(t))return;res.status=status;res.done=done;res.updatedAt=iso();if(player)res.playerToken=t.token;
    try{write(resultKey(t),res);}catch(e){res.pages=res.pages.map(p=>({...p,material:p.material?.slice(0,2000)}));res.events=res.events.slice(-20);try{write(resultKey(t),res);}catch{}}
  }
  function event(kind,detail={}){res.events.push({at:iso(),kind,...detail});if(res.events.length>80)res.events.shift();}
  function complete(status,reason){
    if(reason)event('stop',{reason});flush(status,true);
    if(player&&window.name!==t.workerName){try{window.close();}catch{}}
  }
  if(view){
    let tries=0,popupWait=0;
    const launchTimer=setInterval(()=>{
      if(!active(t)){clearInterval(launchTimer);return;}
      const latest=read(resultKey(t));if(latest?.playerToken===t.token||latest?.done){clearInterval(launchTimer);return;}
      const all=Array.from(document.querySelectorAll('#region-main button,#region-main input[type="submit"],#region-main input[type="button"],#region-main a[href],[role="main"] button,[role="main"] input[type="submit"],form#scormviewform button,form#scormviewform input[type="submit"]')).filter(enabled);
      const nodes=all.filter(e=>/^(перейти к изучению|перейти к обучению|начать изучение|продолжить изучение|войти|вход|enter|продолжить|начать|start|continue|launch|resume)$/i.test(label(e))||e.matches('form#scormviewform input[type="submit"],form#scormviewform button[type="submit"]'));
      const candidates=[...new Set(nodes)].filter(e=>{try{const raw=e.form?.action||(e.tagName==='A'?e.getAttribute('href'):null);if(!raw||raw==='#')return true;const x=new URL(raw,location.href);return x.origin===location.origin&&/^\/mod\/scorm\/(?:view|player)\.php$/.test(x.pathname);}catch{return false;}});
      if(candidates.length===1){
        clearInterval(launchTimer);const e=candidates[0];event('native_launch',{label:label(e)});flush('launching');
        try{e.click();}catch(err){complete('launch_error',clean(err.message||err));}return;
      }
      const popupNotice=/SCORM-пакет был запущен в всплывающем окне|SCORM package has been launched in a popup/i.test(document.body.innerText);
      if(popupNotice&&++popupWait<60)return;
      if(popupNotice||++tries>=12){clearInterval(launchTimer);const latest=read(resultKey(t));if(latest?.playerToken===t.token||latest?.done)return;event('launch_controls',{count:candidates.length,controls:all.slice(0,40).map(e=>({label:label(e),tag:e.localName,type:e.getAttribute('type'),className:clean(e.className,160)}))});complete(popupNotice?'popup_not_detected':'launch_unrecognized',popupNotice?'Moodle открыл отдельный плеер, но сборщик не получил подтверждение.':'Штатная кнопка запуска не найдена или неоднозначна');}
    },350);
    return;
  }
  if(!player)return;
  function docs(){
    const out=[],seen=new Set();function walk(d,depth){if(!d?.body||seen.has(d)||depth>5)return;try{if(d.location.origin!==location.origin)return;}catch{return;}seen.add(d);if(/^\/pluginfile\.php\/\d+\/mod_scorm\/content\//.test(d.location.pathname)&&/\/scormcontent\//.test(d.location.pathname))out.push(d);for(const fr of d.querySelectorAll('iframe,frame'))try{walk(fr.contentDocument,depth+1);}catch{}}
    walk(document,0);return out;
  }
  const hash=v=>{let h=2166136261;for(let i=0;i<v.length;i++){h^=v.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(16);};
  function textOf(e,n=12000){if(!e)return '';const c=e.cloneNode(true);c.querySelectorAll('input,textarea,select,[contenteditable="true"],script,style,[hidden],[aria-hidden="true"],[id^="rdc-"]').forEach(x=>x.remove());return clean(c.textContent,n);}
  const captured=new Set();let captureBusy=0,archiveError='',lastCaptureAt=0;
  function capture(d,x){
    if(captureBusy>1||Date.now()-lastCaptureAt<300)return;
    const activeCards=Array.from(x.main.querySelectorAll('.process-card--active,.flashcard--flipped')).filter(shown).map(e=>clean(e.innerText,1500));
    const digest=hash(x.pageId+'|'+clean(x.main.innerText,60000)+'|'+activeCards.join('|')+'|'+x.questions.map(q=>q.questionId+':'+q.state).join('|')+'|'+x.main.querySelectorAll('img,audio,video,button,input').length);
    const key=t.runId+':'+t.id+':'+x.pageId+':'+digest;
    if(captured.has(key)||captured.size>=180)return;
    captured.add(key);lastCaptureAt=Date.now();
    const snapshot=renderedHTML(x.main,d);
    const scripts=[...new Set(Array.from(d.querySelectorAll('script[src]')).map(e=>resourcePath(e.getAttribute('src'),d)).filter(Boolean))].slice(0,200);
    const media=[...new Set(Array.from(x.main.querySelectorAll('img,audio,video,source')).filter(shown).map(e=>resourcePath(e.currentSrc||e.getAttribute('src'),d)).filter(Boolean))].slice(0,300);
    captureBusy++;
    archivePut({key,runId:t.runId,id:t.id,pageId:x.pageId,digest,title:clean(d.title,200),at:iso(),scripts,media,...snapshot}).catch(e=>{archiveError=clean(e.message||e);captured.delete(key);event('archive_error',{error:archiveError});}).finally(()=>captureBusy--);
  }
  function collect(d){
    const main=d.querySelector('main.lesson-main,main,[role="main"]')||d.body;
    const boxes=Array.from(main.querySelectorAll('[aria-label^="Knowledge check"],.quiz-card__main')).filter(shown);
    const roots=boxes.filter(e=>!boxes.some(x=>x!==e&&e.contains(x)&&x.matches('.quiz-card__main')));
    for(const node of main.querySelectorAll('.quiz-match__item-wrapper,.quiz-multiple-choice-option,[role="radio"],[role="checkbox"]')){
      const e=node.closest('.quiz-card__main,[aria-label^="Knowledge check"],.quiz-card');
      if(e&&shown(e)&&!roots.some(x=>x===e||x.contains(e)||e.contains(x)))roots.push(e);
    }
    const pageTitle=clean(d.title,200),headings=Array.from(main.querySelectorAll('h1,h2,h3,[role="heading"]')).filter(shown).map(e=>label(e)).slice(0,80);
    const questions=[];
    for(const [i,e] of roots.entries()){
      const text=clean(e.innerText,12000);if(!text)continue;
      const controls=Array.from(e.querySelectorAll('button,[role="radio"],[role="checkbox"],input[type="radio"],input[type="checkbox"],.quiz-match__item-wrapper,.quiz-multiple-choice-option,[role="option"],[draggable="true"]')).filter(shown).slice(0,100).map(n=>({label:label(n.closest('.quiz-multiple-choice-option-wrap')||n),className:clean(n.getAttribute('class'),200),role:n.getAttribute('role'),checked:n.getAttribute('aria-checked')??(n.matches('input[type="radio"],input[type="checkbox"]')?n.checked:null),disabled:!enabled(n)}));
      const feedback=Array.from(e.querySelectorAll('[role="status"],[role="alert"],.quiz-card__feedback,.quiz-feedback')).filter(shown).map(x=>clean(x.innerText,1200));
      const answered=feedback.some(x=>/^(correct|правильно)\b/i.test(x));
      const type=e.querySelector('.quiz-match__item-wrapper')?'matching':e.querySelector('[role="checkbox"],input[type="checkbox"]')?'multiple_select':e.querySelector('.quiz-multiple-choice-option,[role="radio"],input[type="radio"]')?'choice':'unknown';
      const matchItems=Array.from(e.querySelectorAll('.quiz-match__item')).filter(RDCMatchReview.visual).map(n=>({text:clean(n.innerText,1500),kind:n.classList.contains('quiz-match__item--draggable')?'draggable':'target',className:clean(n.getAttribute('class'),180)})).filter(n=>n.text);
      const prompt=Array.from(e.querySelectorAll('h1,h2,h3,h4,.quiz-card__title,.quiz-card__question,.quiz-question')).filter(shown).map(n=>clean(n.innerText,2000)).filter(Boolean);
      const questionId=hash(d.location.pathname+'|'+pageTitle+'|'+i+'|'+(prompt.join('|')||text.split(/SUBMIT|TAKE AGAIN/i)[0].slice(0,500)));
      questions.push({questionId,pageTitle,ordinal:i+1,type,state:answered?'answered':'unverified',text,prompt,controls,matchItems,feedback,matching:RDCMatchReview.read(e),matchingColumns:(()=>{const v=RDCMatchReview.lists(e);return v?{words:v.words,definitions:v.definitions}:null;})()});
    }
    const pageId=hash(d.location.pathname+'|'+pageTitle);
    const material=clean(main.innerText,50000);
    const media=Array.from(main.querySelectorAll('audio,video')).filter(shown).map(e=>({type:e.localName,label:label(e),duration:Number.isFinite(e.duration)?e.duration:null})).slice(0,80);
    const old=res.pages.findIndex(p=>p.pageId===pageId),page={pageId,path:d.location.pathname,title:pageTitle,headings,material,media};
    if(old<0&&res.pages.length<12)res.pages.push(page);else if(old>=0)res.pages[old]=page;
    for(const q of questions){const k=res.questions.findIndex(x=>x.questionId===q.questionId);if(k>=0)res.questions[k]=q;else if(res.questions.length<120)res.questions.push(q);}
    // Per-module storage bound. Prioritize questions over long duplicate material.
    if(JSON.stringify(res).length>300000)res.pages=res.pages.map(p=>({...p,material:p.material.slice(0,2500)}));
    return {questions,pageId,main};
  }
  function rootFor(d,main){
    const a=[d.scrollingElement];for(let n=main;n;n=n.parentElement)a.push(n);
    return a.filter(e=>e&&e.clientHeight>50&&e.scrollHeight>e.clientHeight+5&&(e===d.scrollingElement||/auto|scroll/.test(d.defaultView.getComputedStyle(e).overflowY))).sort((a,b)=>(b.scrollHeight-b.clientHeight)-(a.scrollHeight-a.clientHeight))[0]||d.scrollingElement;
  }
  let lastPage='',lastSize=-1,stable=0,steps=0,navCount=0,awaitPage='',awaitAt=0,empty=0,coverWait=null,previousTop=null,stuck=0,introWait=null;const vocabularyStates=new WeakMap(),flashSeen=new WeakSet();let flashWait=null;

    // Exact, previously collected New Word Bank training exercises only.
    function makeKnownPractice(show,enable,notify){
      const norm=v=>String(v||'').replace(/\u00a0/g,' ').replace(/…/g,'...').replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g,' ').replace(/\s*([.,])\s*/g,'$1').replace(/\s*-\s*/g,'-').trim().toLowerCase();
      const specs=[
        {pkg:'692795',title:'New Word Bank - Part 1. Research Your Future Employer',prompt:'To design and/or create something that has never been made before - ... .',options:['to promote','to invent','to maintain','to arrange','to deal with'],answer:'to invent'},
        {pkg:'692796',title:'New Word Bank - Part 2. Resume',prompt:'To have control or responsibility for someone or something - ... .',options:['to take on','to begin to have','to be in charge of','to be required to','to deal with','to handle'],answer:'to be in charge of'},
        {pkg:'692800',title:'New Word Bank - Part 1. Preparing for an Interview',prompt:'Match the words and their meanings.',pairs:[
          ['experienced','having skill and knowledge because you have done something many times'],
          ['know-how','practical skill and knowledge'],
          ['reliable','able to be trusted or believed'],
          ['saving','an amount of something that you do not use or spend (e.g. time, money, etc.)'],
          ['flexible','able to change or be changed easily according to the situation'],
          ['available','not busy and therefore able to do something'],
          ['trial','testing something in a formal way to discover how effective or suitable it is']
        ]}
,
        {"pkg":"692795","title":"New Word Bank - Part 1. Research Your Future Employer","prompt":"A person or organization that employs people - ... .","options":["an employee","an employer","a customer","a maintain","training"],"answer":"an employer"},
        {"pkg":"692795","title":"New Word Bank - Part 1. Research Your Future Employer","prompt":"The process of discussing something with someone in order to reach an agreement with them - ... .","options":["a flagship","a manufacturing","assembly lines","negotiations","cost"],"answer":"negotiations"},
        {"pkg":"692795","prompt":"Match the departments with their responsibilities.","pairs":[["Design","arranges artwork"],["Marketing","promotes products or services"],["IT","maintains the company's computer systems"],["Production","makes products"],["Finance","deals with the company's accounts"],["Buying","buys products or services for the company"],["Sales","sells to customers"],["Human Resources (HR)","hires new employees and organizes training"],["Research and Development (R&D)","invents and develops new products"],["Chief Executive Officer (CEO)","executive / general director"]]},
        {"pkg":"692795","prompt":"Department which hires new employees and organizes training - ... .","options":["Marketing","Production","Research and Development (R&D)","Human Resources (HR)"],"answer":"Human Resources (HR)"},
        {"pkg":"692795","prompt":"Match between a sentence and a missing word or expression.","pairs":[["Human Resource Department","... hires new employees and organizes training."],["degree","\"What ... did you do at York?\" - \"Geography.\""],["His mother language","... is English, and he is an Englishman."]]},
        {"pkg":"692795","prompt":"Match between a sentence and a missing word or expression.","pairs":[["the customer","The company's simple strategy is to focus on ... ."],["employer","I'm very lucky - I love my job and my chief is the ideal ... ."],["employee","If any ... needs to take time off, he should contact the Human Resource Department."]]}
,
        {"pkg":"692801","prompt":"Four years ago, Caroline worked ... .","options":["for a small HR services provider","in a marketing company","in both B2B and B2C sectors"],"answer":"in a marketing company"},
        {"pkg":"692801","prompt":"Caroline has been at EDTech ... .","options":["for four years","for three years","for ten years"],"answer":"for ten years"},
        {"pkg":"692801","prompt":"Caroline is a specialist in ... .","options":["capital management","the technology sector","conference diplomacy"],"answer":"the technology sector"},
        {"pkg":"692801","prompt":"Caroline majored in ... .","options":["literature","history","graphic design"],"answer":"graphic design"}
      ];
      const states=new Map(),txt=e=>norm(e?.innerText),setEq=(a,b)=>a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));
      let active=null;
      function frontier(d){
        return Array.from(d.querySelectorAll('.quiz-card__main')).filter(show).at(-1)||null;
      }
      const specKey=p=>p.pkg+':'+norm(p.prompt)+':'+(p.options?p.options.map(norm).sort().join('|'):p.pairs.map(x=>norm(x[0])).sort().join('|'));
      const usable=e=>!!e&&enable(e)&&!e.classList.contains('quiz-card__button--disabled')&&!e.classList.contains('draggable--disabled');
      function click(e,d){
        e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect(),hit=d.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        if(!hit||!e.contains(hit))return false;const last=frontier(d),own=e.closest('.quiz-card__main');if(!last||own!==last&&!(last.parentElement?.contains(e)))return false;
        if(e.matches('.quiz-multiple-choice-option-wrap,.quiz-multiple-choice-option'))hit.click();else e.click();return true;
      }
      function feedback(block){
        const nodes=Array.from(block.querySelectorAll('.quiz-card__feedback,.quiz-feedback,[role="status"],[role="alert"],.quiz-card__feedback-title,.quiz-card__feedback-heading')).filter(show);
        const t=nodes.map(n=>txt(n)).join(' ');
        if(/\bincorrect\b/.test(t))return 'incorrect';
        if(/\bcorrect\b/.test(t))return 'correct';
        // Some Rise builds render feedback in a sibling within the same knowledge check.
        const root=block.closest('[aria-label^="Knowledge check"]')||block.parentElement;
        const retake=Array.from(root.querySelectorAll('button')).filter(show).find(n=>txt(n)==='take again');
        if(retake){const v=txt(root);if(/incorrect\s*(please|sorry)/.test(v))return 'incorrect';if(/correct\s*(excellent|good job)/.test(v))return 'correct';}
        return null;
      }
      function matchView(block,spec,hint=null){
        const v=RDCMatchReview.lists(block);if(!v)return null;
        const {left,right}=v,words=spec.pairs.map(p=>norm(p[0])),defs=spec.pairs.map(p=>norm(p[1]));
        if(!setEq(left.map(txt),words))return null;
        const order=hint?.desired?.map(norm);
        if(order&&setEq(order,words)){
          const useRight=right.length===words.length;
          return {left,right:useRight?right:left,desired:order,orderOnly:!useRight};
        }
        if(!setEq(right.map(txt),defs))return null;
        return {left,right,desired:right.map(e=>words[defs.indexOf(txt(e))]),orderOnly:false};
      }
      function drag(d,from,to){
        const v=d.defaultView;
        from.scrollIntoView({block:'center',behavior:'instant'});
        const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
        const x=a.x+a.width/2,y=a.y+a.height/2,X=b.x+b.width/2,Y=b.y+b.height/2;
        if([x,y,X,Y].some(n=>!Number.isFinite(n))||x<0||X<0||y<0||Y<0||x>=v.innerWidth||X>=v.innerWidth||y>=v.innerHeight||Y>=v.innerHeight)return false;
        const hit=d.elementFromPoint(x,y);if(!hit||!from.contains(hit))return false;
        const fire=(target,type,cx,cy,buttons)=>target.dispatchEvent(new v.MouseEvent(type,{bubbles:true,cancelable:true,view:v,clientX:cx,clientY:cy,button:0,buttons}));
        fire(hit,'mousedown',x,y,1);
        for(let i=1;i<=12;i++){const cx=x+(X-x)*i/12,cy=y+(Y-y)*i/12;fire(d.elementFromPoint(cx,cy)||d,'mousemove',cx,cy,1);}
        fire(d.elementFromPoint(X,Y)||d,'mouseup',X,Y,0);
        return true;
      }
      return function runKnown(d,atBottom=false){
        const block=frontier(d);
        if(!block)return 'none';
        const continuing=active?.doc===d&&active.block===block&&['choosing','selected','dragging','submitted','retaking'].includes(states.get(active.key)?.stage);
        if(!atBottom&&!continuing)return 'none';
        const prompt=txt(block.querySelector('.quiz-card__title'));
        const candidates=specs.filter(p=>(!p.title||d.title===p.title)&&d.location.pathname.startsWith('/pluginfile.php/'+p.pkg+'/mod_scorm/content/')&&d.location.pathname.includes('/scormcontent/')&&prompt===norm(p.prompt));
        if(!candidates.length)return 'none';
        const radios=Array.from(block.querySelectorAll('[role="radio"]')).filter(show);
        const names=radios.map(e=>txt(e.closest('.quiz-multiple-choice-option-wrap')||e));
        const hint=RDCMatchReview.read(block);
        const exact=candidates.filter(p=>p.options?setEq(names,p.options.map(norm)):!!matchView(block,p,hint||states.get(specKey(p))?.hint));
        const resultBefore=feedback(block);
        let spec=exact.length===1?exact[0]:null;
        if(!spec&&resultBefore&&continuing)spec=candidates.find(p=>specKey(p)===active.key)||null;
        if(!spec&&resultBefore&&candidates.length===1)spec=candidates[0];
        if(!spec&&continuing)spec=candidates.find(p=>specKey(p)===active.key)||null;
        if(!spec||exact.length>1)return 'none';
        const key=specKey(spec);
        active={doc:d,block,key};
        let st=states.get(key);
        if(!st){st={stage:'initial',at:Date.now(),tried:new Set(),failed:false};states.set(key,st);}
        const result=feedback(block);
        if(result==='correct'){if(st.stage!=='done'){st.stage='done';notify('known_practice_correct',{question:spec.prompt});}return 'done';}
        if(st.failed)return 'blocked';
        if(hint&&spec.pairs&&setEq(hint.words.map(norm),spec.pairs.map(p=>norm(p[0])))&&JSON.stringify(st.hint)!==JSON.stringify(hint)){
          st.hint=hint;notify('matching_feedback_positions',{question:spec.prompt,matching:hint});
        }
        const fail=reason=>{st.failed=true;notify('known_practice_blocked',{question:spec.prompt,reason,pairs:spec.pairs});return 'blocked';};
        if(st.stage==='submitted'){
          if(result==='incorrect'){
            if(!hint||!st.hint||st.retries>=1)return fail('Неверный результат; повторно не отправляю без проверенной подсказки');
            st.retries=(st.retries||0)+1;st.stage='initial';st.tried.clear();
          }else{
            if(Date.now()-st.at<6000)return 'working';
            return fail('Сайт не подтвердил результат');
          }
        }
        if(result==='incorrect'){
          if(st.stage==='retaking'&&Date.now()-st.at<3500)return 'working';
          if(st.stage==='retaking')return fail('Не подтверждён TAKE AGAIN');
          const root=block.closest('[aria-label^="Knowledge check"]')||block.parentElement;
          const retakes=Array.from(root.querySelectorAll('button')).filter(usable).filter(e=>txt(e)==='take again');
          if(retakes.length!==1||!click(retakes[0],d))return fail('Нет однозначной кнопки TAKE AGAIN');
          st.stage='retaking';st.at=Date.now();return 'working';
        }
        const submits=Array.from(block.querySelectorAll('button.quiz-card__button')).filter(show).filter(e=>txt(e)==='submit');
        if(submits.length!==1)return 'none';
        const submit=submits[0];
        if(spec.options){
          const radios=Array.from(block.querySelectorAll('[role="radio"]')).filter(show);
          const names=radios.map(e=>txt(e.closest('.quiz-multiple-choice-option-wrap')||e));
          if(!setEq(names,spec.options.map(norm)))return fail('Варианты отличаются от сохранённого задания');
          const choice=radios[names.indexOf(norm(spec.answer))];
          if(choice.getAttribute('aria-checked')==='true'&&radios.filter(e=>e.getAttribute('aria-checked')==='true').length===1&&usable(submit)){
            if(!click(submit,d))return fail('SUBMIT перекрыта');
            st.stage='submitted';st.at=Date.now();notify('known_practice_submit',{question:spec.prompt,answer:spec.answer});return 'working';
          }
          if(st.stage==='selected'){if(Date.now()-st.at<2500)return 'working';return fail('Выбор не подтверждён');}
          const wrapper=choice?.closest('.quiz-multiple-choice-option-wrap')||choice?.closest('.quiz-multiple-choice-option')||choice;
          if(choice?.getAttribute('aria-disabled')==='true'||!usable(wrapper)||!click(wrapper,d)){
            st.stage='choosing';st.choiceWait=st.choiceWait||Date.now();if(Date.now()-st.choiceWait<6500)return 'working';
            return fail('Вариант недоступен: видимая строка перекрыта или отключена');
          }
          st.choiceWait=0;
          st.stage='selected';st.at=Date.now();return 'working';
        }
        const mv=matchView(block,spec,st.hint);
        if(!mv)return fail('Не подтверждены все '+spec.pairs.length+' видимых слов и определений; требуется ручное сопоставление');
        if(st.stage==='dragging'&&Date.now()-st.at<700)return 'working';
        if(st.stage==='dragging'){
          const i=mv.desired.indexOf(st.lastWord),node=mv.left.find(e=>txt(e)===st.lastWord);
          const aa=node?.getBoundingClientRect(),bb=mv.right[i]?.getBoundingClientRect();
          if(mv.orderOnly?txt(mv.left[i])!==st.lastWord:(!aa||!bb||Math.abs((aa.y+aa.height/2)-(bb.y+bb.height/2))>Math.max(12,bb.height*.25)))return fail('Перетаскивание не подтверждено; отправка запрещена');
          st.tried.add(st.lastWord);st.stage='initial';
        }
        const aligned=mv.left.every((e,i)=>txt(e)===mv.desired[i]&&(mv.orderOnly?e.classList.contains('quiz-match__item--matched'):Math.abs((e.getBoundingClientRect().y+e.getBoundingClientRect().height/2)-(mv.right[i].getBoundingClientRect().y+mv.right[i].getBoundingClientRect().height/2))<=Math.max(12,mv.right[i].getBoundingClientRect().height*.25)));
        if(aligned&&usable(submit)){
          if(!click(submit,d))return fail('SUBMIT перекрыта');
          st.stage='submitted';st.at=Date.now();notify('known_practice_submit',{question:spec.prompt,pairs:spec.pairs});return 'working';
        }
        const i=mv.desired.findIndex((w,j)=>txt(mv.left[j])!==w||(!mv.orderOnly&&!st.tried.has(w)));
        if(i<0)return fail('Все перемещения выполнены, но SUBMIT не активна');
        const word=mv.desired[i],src=mv.left.find(e=>txt(e)===word)?.querySelector('.quiz-match__item-wrapper'),dst=mv.right[i];
        if(frontier(d)!==block||!src||!usable(src)||!drag(d,src,dst))return fail('Перетаскивание недоступно; требуется ручное действие');
        st.stage='dragging';st.at=Date.now();st.lastWord=word;notify('known_practice_drag',{word,definition:dst.innerText});return 'working';
      };
    }

  const runKnownPractice=makeKnownPractice(shown,enabled,(kind,data)=>{event(kind,data);flush(kind);});
  function scanFlashcards(d,main){
    if(flashWait){
      if(flashWait.card.classList.contains('flashcard--flipped')){flashSeen.add(flashWait.card);event('flashcard_revealed',{text:clean(flashWait.card.innerText,1500)});flashWait=null;return 'working';}
      if(Date.now()-flashWait.at<4000)return 'working';
      event('flashcard_unconfirmed');return 'blocked';
    }
    const cards=Array.from(main.querySelectorAll('.block-flashcards__wrapper .flashcard[role="listitem"]')).filter(shown);
    const card=cards.find(e=>!flashSeen.has(e)&&!e.classList.contains('flashcard--flipped'));
    if(!card)return 'none';
    if(captureBusy>0)return 'working';
    const face=card.querySelector('.flashcard-side__content--front');
    if(!face||!shown(face)){event('flashcard_control_missing');return 'blocked';}
    face.scrollIntoView({block:'center',behavior:'instant'});const b=face.getBoundingClientRect(),hit=d.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
    if(!hit||!face.contains(hit)){event('flashcard_control_covered');return 'blocked';}
    flashWait={card,at:Date.now()};flush('reviewing_flashcards');face.click();return 'working';
  }
  function scanVocabulary(d,main){
    const wrappers=Array.from(main.querySelectorAll('.process-block-wrapper[aria-label="Step process interaction"]')).filter(shown);
    const now=Date.now();
    const stepNumber=e=>Number((e?.getAttribute('aria-label')||'').match(/^Step (\d+)$/i)?.[1]||0);
    for(const w of wrappers){
      const cards=Array.from(w.querySelectorAll('.process-card--active')).filter(shown);
      if(cards.length!==1)continue;
      const card=cards[0],intro=card.classList.contains('process-card--intro');
      const counter=Array.from(card.querySelectorAll('.process-counter__btn')).filter(shown);
      const step=stepNumber(card.querySelector('.process-counter__item--active .process-counter__btn'));
      const total=Math.max(0,...counter.map(stepNumber));
      const key=intro?'intro':step&&total?'step:'+step+'/'+total:'other:'+clean(card.innerText,300);
      let v=vocabularyStates.get(w);
      if(!v){v={key:'',at:now,clickedAt:0,done:false,seen:new Set()};vocabularyStates.set(w,v);}
      if(v.key!==key){v.key=key;v.at=now;v.clickedAt=0;v.done=false;if(step){v.seen.add(step);event('vocabulary_card',{step,total,text:clean(card.innerText,1500)});}}
      if(v.done)continue;
      if(!intro&&(!step||!total)){if(v.seen.size){v.done=true;event('vocabulary_summary',{seen:[...v.seen]});}continue;}
      if(v.clickedAt){if(now-v.clickedAt<6500){flush('waiting_card_'+step+'_of_'+total);return 'working';}event('vocabulary_no_transition',{step,total});return 'blocked';}
      if(captureBusy>0||now-v.at<650||Array.from(card.querySelectorAll('audio,video')).some(m=>!m.paused&&!m.ended)){flush('capturing_card_'+step+'_of_'+total);return 'working';}
      if(!intro&&step===total){v.done=true;event('vocabulary_last_card',{step,total,seen:[...v.seen]});continue;}
      const start=Array.from(card.querySelectorAll('button.process-card__start')).filter(enabled).filter(e=>/^start$/i.test(label(e)));
      const arrows=Array.from(w.querySelectorAll('button.process-arrow--right[aria-label="Next"]')).filter(enabled).filter(e=>!e.classList.contains('process-arrow--scrolling'));
      const nextStep=counter.filter(e=>enabled(e)&&stepNumber(e)===step+1);
      const choices=intro?start:arrows.length===1?arrows:nextStep;
      if(choices.length!==1){if(now-v.at<6500){flush('waiting_card_control_'+step+'_of_'+total);return 'working';}event('vocabulary_control_missing',{step,total,count:choices.length});return 'blocked';}
      const e=choices[0];
      e.scrollIntoView({block:'center',behavior:'instant'});
      const b=e.getBoundingClientRect(),hit=d.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
      if(!hit||(hit!==e&&!e.contains(hit))){if(now-v.at<6500)return 'working';event('vocabulary_control_covered',{step,total});return 'blocked';}
      v.clickedAt=now;event('vocabulary_navigation',{step,total,target:label(e),method:intro?'start':e.classList.contains('process-counter__btn')?'step':'next'});flush('vocabulary_'+step+'_of_'+total);e.click();return 'working';
    }
    return 'none';
  }
  flush('player_open');
  const tick=setInterval(()=>{
    if(!active(t)){clearInterval(tick);if(window.name!==t.workerName){try{window.close();}catch{}}return;}
    try{
      const candidates=docs().filter(d=>d.querySelector('main,[role="main"],.lesson-main,[aria-label^="Knowledge check"]')||d.body.innerText.trim().length>80);
      if(candidates.length!==1){if(++empty>40){clearInterval(tick);complete('frame_unrecognized','Не найден единственный учебный фрейм');}return;}
      empty=0;const d=candidates[0],x=collect(d);capture(d,x);
      const cover=Array.from(d.querySelectorAll('a.cover__header-content-action-link.overview__button-enrolled')).filter(enabled).filter(e=>/^(start|resume|continue)$/i.test(label(e)));
      if(coverWait){
        if(!coverWait.el.isConnected||!shown(coverWait.el)){
          coverWait=null;lastPage='';stable=0;lastSize=-1;steps=0;previousTop=null;stuck=0;
          event('overview_opened',{title:clean(d.title,200)});flush('lesson_opened');return;
        }else{
          if(Date.now()-coverWait.at>6000){clearInterval(tick);complete('start_unconfirmed','START нажат, но урок не открылся');}
          return;
        }
      }
      if(cover.length>1){clearInterval(tick);complete('start_ambiguous','Несколько кнопок START');return;}
      if(cover.length===1){
        const e=cover[0];e.scrollIntoView({block:'center',behavior:'instant'});
        const b=e.getBoundingClientRect(),hit=d.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
        if(!hit||(hit!==e&&!e.contains(hit))){clearInterval(tick);complete('start_blocked','Кнопка START перекрыта');return;}
        coverWait={el:e,title:d.title,at:Date.now()};event('overview_start',{label:label(e),title:clean(d.title,200)});flush('starting_lesson');e.click();return;
      }
      if(introWait){
        if(!introWait.el.isConnected||!shown(introWait.el)||x.main.innerText.trim().slice(0,50000)!==introWait.text){introWait=null;lastSize=-1;stable=0;steps=0;previousTop=null;stuck=0;event('intro_opened');return;}
        if(Date.now()-introWait.at>7000){clearInterval(tick);complete('intro_unconfirmed','LET’S START не изменил материал');}return;
      }
      if(awaitPage){
        if(x.pageId===awaitPage){if(Date.now()-awaitAt>5000){clearInterval(tick);complete('navigation_unconfirmed','Следующий раздел не открылся');}return;}
        awaitPage='';stable=0;lastSize=-1;steps=0;
      }
      const root=rootFor(d,x.main);if(!root){clearInterval(tick);complete('frame_unrecognized','Нет области просмотра');return;}
      if(lastPage!==x.pageId){lastPage=x.pageId;stable=0;lastSize=-1;steps=0;previousTop=null;stuck=0;}
      const max=Math.max(0,root.scrollHeight-root.clientHeight),top=root.scrollTop;
      flush('collecting');
      // Collect the current visible vocabulary card before ordinary scrolling.
      const knownResult=runKnownPractice(d,top>=max-8);if(knownResult==='working'){stable=0;return;}if(knownResult==='blocked'){if(captureBusy>0)return;clearInterval(tick);complete('known_practice_manual','Известное упражнение не подтверждено; данные сохранены.');return;}
      const vocabularyStatus=scanVocabulary(d,x.main);const cardStatus=vocabularyStatus==='none'?scanFlashcards(d,x.main):vocabularyStatus;
      if(cardStatus==='working'){stable=0;lastSize=-1;previousTop=null;stuck=0;return;}
      if(cardStatus==='blocked'){
        if(captureBusy>0)return;
        clearInterval(tick);complete('study_card_stalled','Карточка не переключилась или не перевернулась; доступные снимки сохранены.');return;
      }
      if(top<max-3){
        if(previousTop!==null&&Math.abs(top-previousTop)<1)stuck++;else stuck=0;
        if(stuck>=2||steps>=120){if(captureBusy>0)return;clearInterval(tick);complete('scroll_stalled','Прокрутка остановилась: '+Math.round(top)+'/'+Math.round(max)+'; сохранено, переход к следующему модулю.');return;}
        previousTop=top;
        root.scrollTo({top:Math.min(max,top+Math.max(100,root.clientHeight*.9)),behavior:'instant'});steps++;stable=0;return;
      }
      if(previousTop!==null){event('scroll_bottom',{top:Math.round(top),max:Math.round(max),steps});previousTop=null;stuck=0;}
      if(lastSize!==max){lastSize=max;stable=0;return;}
      if(++stable<3)return;
      const pending=x.questions.slice(-1).filter(q=>q.state!=='answered');
      // Follow only unambiguous enabled native section navigation. Do not select or submit answers.
      const next=Array.from(d.querySelectorAll('button,a[href],[role="button"]')).filter(enabled).filter(e=>/^(let['’]s start|continue|check yourself if you remember all|next group of words|continue to next lesson|next lesson|next section|следующий раздел|следующий урок)$/i.test(label(e))&&!e.closest('[aria-label^="Knowledge check"],.quiz-card__main,.process-block-wrapper'));
      if(next.length===1&&navCount<24){
        const e=next[0];e.scrollIntoView({block:'center',behavior:'instant'});const b=e.getBoundingClientRect(),hit=d.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
        if(hit&&(hit===e||e.contains(hit))){navCount++;if(/^(let['’]s start|continue|check yourself if you remember all|next group of words)$/i.test(label(e))){introWait={el:e,text:x.main.innerText.trim().slice(0,50000),at:Date.now()};event('intro_start',{label:label(e)});}else{awaitPage=x.pageId;awaitAt=Date.now();event('next_section',{label:label(e)});}flush('next_section');e.click();return;}
      }
      if(captureBusy>0)return;
      if(archiveError)event('archive_warning',{error:archiveError});
      clearInterval(tick);
      const barrier=/Complete the content above before moving on|Parts must be completed in order|This lesson is currently unavailable/i.test(x.main.innerText);complete(pending.length?'blocked_by_exercise':barrier?'blocked_by_content':x.questions.length?'collected':'no_questions_yet',pending.length?'Открытые вопросы сохранены.':barrier?'Обнаружено обязательное взаимодействие; снимки сохранены. Переход к следующему модулю.':'Достигнут конец доступного материала. Переход к следующему модулю.');
    }catch(e){clearInterval(tick);complete('collection_error',clean(e.message||e));}
  },350);
})();

/* Shared panel controls. UI-only: never change the collector's jobs or native quiz navigation. */
(() => {
  'use strict';
  if(window.top!==window.self||!document.body||document.getElementById('rdc-ui-dock'))return;
  const labels={'rdc-panel':'Материалы','rdc-course-quiz':'Тесты дисциплины','rdc-quiz':'Тест','rdc-quiz-ready':'Запуск попытки','rdc-quiz-finish':'Отправка теста','rdc-ui-diagnostic':'Диагностика','rdc-assign-upload':'Загрузка отчётов','rdc-debt-audit':'Все задолженности','rdc-all-quiz-archive':'Вопросы всех дисциплин','rdc-all-answers':'Ответы всех дисциплин','rdc-engineering-study':'Лекции и анкета','rdc-survey-audit':'Все анкеты','rdc-english-batch':'Английский — сбор SCORM'};
  const key='rdc-ui-layout-v1';
  let prefs={};
  try{const p=JSON.parse(localStorage.getItem(key)||'{}');if(p&&typeof p==='object'&&!Array.isArray(p))prefs=p;}catch{}
  const panels=new Map();
  const save=()=>{try{localStorage.setItem(key,JSON.stringify(prefs));}catch{}};
  const get=id=>prefs[id]&&typeof prefs[id]==='object'?prefs[id]:(prefs[id]={});
  const style=document.createElement('style');style.textContent=[
    '.rdc-ui-managed.rdc-ui-hidden{display:none!important}',
    '.rdc-ui-managed.rdc-ui-collapsed>:not(.rdc-ui-toolbar){display:none!important}',
    '.rdc-ui-managed.rdc-ui-collapsed{width:max-content!important;max-width:calc(100vw - 16px)!important;padding:5px!important}',
    '.rdc-ui-toolbar{display:flex!important;align-items:center;gap:4px;padding:2px 0 5px;margin:0 0 5px;border-bottom:1px solid currentColor;font:600 12px Arial,sans-serif;line-height:1.2}',
    '.rdc-ui-collapsed>.rdc-ui-toolbar{margin:0;padding:0;border:0}',
    '.rdc-ui-grip{flex:1;min-width:0;cursor:grab;touch-action:none;user-select:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:4px}',
    '.rdc-ui-grip:active{cursor:grabbing}',
    '.rdc-ui-control{font:600 12px Arial,sans-serif!important;line-height:1.2!important;min-width:24px!important;padding:4px 6px!important;margin:0!important;border:1px solid #8794a2!important;border-radius:4px!important;color:#17283b!important;background:#f3f5f7!important;cursor:pointer!important;box-shadow:none!important}',
    '#rdc-ui-dock{position:fixed;left:8px;top:8px;z-index:2147483647;font:12px Arial,sans-serif;color:#17283b}',
    '#rdc-ui-menu{width:205px;max-width:calc(100vw - 16px);max-height:70vh;overflow:auto;background:white;border:1px solid #8794a2;border-radius:6px;padding:6px;box-shadow:0 2px 12px #0003}',
    '#rdc-ui-menu[hidden]{display:none!important}',
    '#rdc-ui-menu button{display:block;width:100%;margin:3px 0!important;text-align:left}',
    '#rdc-ui-diagnostic{position:fixed;top:12px;right:12px;z-index:2147483647;background:#142236;color:white;border:1px solid #53677e;border-radius:7px;padding:5px;max-width:calc(100vw - 16px)}',
    '#rdc-ui-diagnostic>#rdc-diagnostic{position:static!important;display:block;margin:0!important;max-width:100%}'
  ].join('\n');(document.head||document.documentElement).append(style);
  function button(text,title){const b=document.createElement('button');b.type='button';b.className='rdc-ui-control';b.textContent=text;b.title=title;b.setAttribute('aria-label',title);return b;}
  function clamp(el,x,y){
    const r=el.getBoundingClientRect(),w=document.documentElement.clientWidth,h=document.documentElement.clientHeight;
    return {x:Math.round(Math.max(0,Math.min(x,Math.max(0,w-r.width)))),y:Math.round(Math.max(0,Math.min(y,Math.max(0,h-r.height))))};
  }
  function place(el,id,x,y,persist=false){
    if(!Number.isFinite(x)||!Number.isFinite(y))return;
    const pos=clamp(el,x,y);el.style.left=pos.x+'px';el.style.top=pos.y+'px';el.style.right='auto';el.style.bottom='auto';
    if(persist){Object.assign(get(id),pos);save();}
  }
  function drag(el,grip,id){
    let active=null;
    grip.addEventListener('pointerdown',e=>{
      if(e.button!==0||active)return;
      const r=el.getBoundingClientRect();active={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,moved:false};
      try{grip.setPointerCapture(e.pointerId);}catch{}e.preventDefault();
    });
    grip.addEventListener('pointermove',e=>{
      if(!active||active.id!==e.pointerId)return;
      const dx=e.clientX-active.x,dy=e.clientY-active.y;
      if(!active.moved&&Math.abs(dx)+Math.abs(dy)<3)return;
      active.moved=true;place(el,id,active.left+dx,active.top+dy);e.preventDefault();
    });
    const finish=e=>{
      if(!active||e.pointerId!==active.id)return;
      if(active.moved){const r=el.getBoundingClientRect();place(el,id,r.left,r.top,true);}
      active=null;
    };
    grip.addEventListener('pointerup',finish);grip.addEventListener('pointercancel',finish);grip.addEventListener('lostpointercapture',finish);
  }
  const dock=document.createElement('div');dock.id='rdc-ui-dock';
  const dockBar=document.createElement('div');dockBar.style.cssText='display:flex;align-items:center;gap:2px';
  const dockGrip=document.createElement('span');dockGrip.textContent='⠿';dockGrip.title='Перетащить меню Collector';dockGrip.style.cssText='cursor:grab;touch-action:none;user-select:none;background:#142236;color:white;border-radius:4px;padding:4px';
  const launcher=button('RDC','Показать или скрыть панели Collector');launcher.setAttribute('aria-expanded','false');
  const menu=document.createElement('div');menu.id='rdc-ui-menu';menu.hidden=true;
  dockBar.append(dockGrip,launcher);dock.append(dockBar,menu);document.body.append(dock);
  drag(dock,dockGrip,'dock');
  const dp=get('dock');if(Number.isFinite(dp.x)&&Number.isFinite(dp.y))place(dock,'dock',dp.x,dp.y);
  function sync(el,id){
    const p=get(id),item=panels.get(id);
    el.classList.toggle('rdc-ui-hidden',p.hidden===true);
    el.classList.toggle('rdc-ui-collapsed',p.collapsed===true);
    if(item){item.collapse.textContent=p.collapsed?'□':'−';item.collapse.title=p.collapsed?'Развернуть':'Свернуть';item.collapse.setAttribute('aria-label',item.collapse.title);item.collapse.setAttribute('aria-expanded',String(!p.collapsed));}
    if(!p.hidden){
      if(Number.isFinite(p.x)&&Number.isFinite(p.y))place(el,id,p.x,p.y);
      else{const r=el.getBoundingClientRect();if(r.left<0||r.top<0||r.right>document.documentElement.clientWidth||r.bottom>document.documentElement.clientHeight)place(el,id,r.left,r.top);}
    }
  }
  function set(id,patch){const item=panels.get(id);if(!item)return;Object.assign(get(id),patch);save();sync(item.el,id);render();}
  function render(){
    menu.replaceChildren();
    const available=[...panels.entries()].filter(([,item])=>item.el.isConnected);
    const hidden=available.filter(([id])=>get(id).hidden===true).length;
    launcher.textContent=hidden?'RDC '+hidden:'RDC';
    launcher.setAttribute('aria-expanded',String(!menu.hidden));
    const show=button('Показать все','Показать все панели');show.onclick=()=>{for(const [id,item] of available){Object.assign(get(id),{hidden:false,collapsed:false});sync(item.el,id);}save();render();};
    const hide=button('Скрыть все','Скрыть все панели; сбор продолжится');hide.onclick=()=>{for(const [id,item] of available){get(id).hidden=true;sync(item.el,id);}save();menu.hidden=true;render();};
    menu.append(show,hide);
    for(const [id,item] of available){
      const p=get(id),b=button((p.hidden?'Показать: ':'Скрыть: ')+labels[id],labels[id]);b.onclick=()=>set(id,{hidden:!p.hidden});menu.append(b);
    }
    const reset=button('Сбросить положение','Вернуть панели к исходному положению');reset.onclick=()=>{
      prefs={};
      for(const [id,item] of available){for(const k of ['left','top','right','bottom'])item.el.style[k]=item.initial[k];sync(item.el,id);}
      dock.style.left='8px';dock.style.top='8px';dock.style.right='auto';dock.style.bottom='auto';save();render();
    };menu.append(reset);
  }
  launcher.onclick=()=>{menu.hidden=!menu.hidden;render();if(!menu.hidden){const r=dock.getBoundingClientRect();place(dock,'dock',r.left,r.top);}};
  document.addEventListener('pointerdown',e=>{if(!menu.hidden&&!dock.contains(e.target)){menu.hidden=true;render();}},true);
  function decorate(el,id){
    if(!el||panels.get(id)?.el===el)return;
    const initial={left:el.style.left,top:el.style.top,right:el.style.right,bottom:el.style.bottom};
    el.classList.add('rdc-ui-managed');
    const bar=document.createElement('div');bar.className='rdc-ui-toolbar';
    const grip=document.createElement('span');grip.className='rdc-ui-grip';grip.textContent='⠿ '+labels[id];grip.title='Перетащить окно';
    const collapse=button('−','Свернуть'),hide=button('×','Скрыть окно (вернуть через RDC)');
    bar.append(grip,collapse,hide);
    // Keep original controls in place: the toolbar is appended, then placed at the top visually.
    // The existing application still owns its DOM and timers.
    el.insertBefore(bar,el.firstChild);
    panels.set(id,{el,initial,collapse});
    drag(el,grip,id);
    collapse.onclick=()=>set(id,{collapsed:!get(id).collapsed});
    hide.onclick=()=>set(id,{hidden:true});
    sync(el,id);render();
  }
  function discover(){
    const d=document.getElementById('rdc-diagnostic');
    if(d&&!d.closest('#rdc-ui-diagnostic')){
      const wrap=document.createElement('div');wrap.id='rdc-ui-diagnostic';wrap.style.top='12px';wrap.style.right='12px';d.before(wrap);wrap.append(d);
    }
    for(const id of Object.keys(labels))decorate(document.getElementById(id),id);
  }
  discover();
  const observer=new MutationObserver(discover);observer.observe(document.body,{childList:true});
  window.addEventListener('resize',()=>{for(const [id,item] of panels){if(item.el.isConnected)sync(item.el,id);}const r=dock.getBoundingClientRect();place(dock,'dock',r.left,r.top);});
})();


/* English SCORM deep diagnostic recorder. Opt-in, passive, visible DOM only. */
(() => {
  'use strict';
  if(window.top!==window.self||location.origin!=='https://edu.rosdistant.ru'||!document.body)return;
  const VERSION='1.5.94', KEY='rdc-english-deep-run-v1', DB='rdc-english-deep-db-v1', STORE='records';
  const targets={
    '228606':{name:'Mock Interview',a:'1658',sco:'3520'},
    '228607':{name:'Negotiate Your Salary',a:'1659',sco:'3522'},
    '228610':{name:'Instant Messaging At Work',a:'1660',sco:'3524'},
    '228611':{name:'Email Communication At Work',a:'1661',sco:'3526'},
    '228612':{name:'Grammar Point',a:'1662',sco:'3528'}
  };
  const page=new URL(location.href), isCourse=page.pathname==='/course/view.php'&&page.searchParams.get('id')==='13544';
  const isView=page.pathname==='/mod/scorm/view.php', isPlayer=page.pathname==='/mod/scorm/player.php';
  if(!isCourse&&!isView&&!isPlayer)return;
  if(isView&&!targets[page.searchParams.get('id')])return;
  const iso=()=>new Date().toISOString();
  const scrub=(s,n=4000)=>String(s??'').replace(/[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/gu,'[email]').replace(/(?:\+7|8)[\s()-]*\d{3}[\s()-]*\d{3}[\s()-]*\d{2}[\s()-]*\d{2}(?!\d)/g,'[phone]').replace(/\b(?:sesskey|csrf(?:token)?|token|password|authorization|apikey|sessionid|access_token|refresh_token)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi,'[redacted]').replace(/\bBearer\s+[A-Za-z0-9._~+\/=-]+/gi,'[redacted]').replace(/\b[A-Za-z0-9_-]{48,}\b/g,'[redacted]').slice(0,n);
  const clean=(s,n=4000)=>scrub(s,n*2).replace(/\s+/g,' ').trim().slice(0,n);
  const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'null');}catch{return null;}};
  const active=()=>{const r=read();return r?.active&&r.until>Date.now()?r:null;};
  const route=(raw,base=location.href)=>{
    try{
      const u=new URL(raw,base);
      if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return null;
      if(u.origin!==location.origin)return {origin:u.origin,external:true};
      if(/^\/pluginfile\.php\/\d+\/mod_scorm\/content\//.test(u.pathname)&&!/(?:token|sesskey|password)/i.test(u.pathname))return {path:scrub(u.pathname,500)};
      if(/^\/(?:mod\/scorm\/(?:view|player)|course\/view)\.php$/.test(u.pathname)){
        const q={};for(const k of ['id','a','scoid','cmid']){const v=u.searchParams.get(k);if(/^\d{1,12}$/.test(v||''))q[k]=v;}
        return {path:u.pathname,query:q};
      }
      return {path:'[other same-origin route omitted]'};
    }catch{return null;}
  };
  const skip='[id^="rdc-"],.rdc-ui-toolbar,script,style,template,noscript,input[type="password"],input[type="hidden"],[contenteditable]:not([contenteditable="false"]),.usermenu,.logininfo,[data-region="message-drawer"],[data-region="popover-region"],[autocomplete="current-password"],[autocomplete="new-password"]';
  const isSkip=e=>!e||e.nodeType!==1||!!e.closest(skip);
  function visible(e){
    if(isSkip(e)||!e.isConnected)return false;
    try{
      for(let n=e;n;n=n.parentElement||n.getRootNode()?.host){
        if(isSkip(n)||n.hidden)return false;
        const c=n.ownerDocument.defaultView.getComputedStyle(n);
        if(c.display==='none'||c.visibility==='hidden'||c.visibility==='collapse'||c.opacity==='0')return false;
      }
      return !!e.getClientRects().length||e.ownerDocument.defaultView.getComputedStyle(e).display==='contents';
    }catch{return false;}
  }
  const round=x=>Number.isFinite(x)?Math.round(x*10)/10:null;
  function rect(e){const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(round);}
  function label(e){
    if(!e)return '';
    const field=e.matches('input:not([type="button"]):not([type="submit"]):not([type="reset"]),textarea,select');
    return clean(e.getAttribute('aria-label')||e.getAttribute('title')||e.labels?.[0]?.innerText||e.getAttribute('placeholder')||(field?'':e.innerText||e.textContent||''),800);
  }
  function descriptor(e){
    const attrs={};
    for(const k of ['id','class','name','type','role','aria-label','aria-checked','aria-selected','aria-expanded','aria-pressed','aria-disabled','aria-current','aria-live','aria-controls','aria-labelledby','aria-describedby','aria-valuemin','aria-valuemax','aria-valuenow','aria-posinset','aria-setsize','tabindex','draggable','title','alt','data-action','data-region','data-for','data-type','data-toggle','data-target','data-testid','for','colspan','rowspan','viewBox','width','height']){
      if(e.hasAttribute(k)){const v=e.getAttribute(k);if(!/(?:sesskey|csrf|password|authorization|cookie|secret|apikey|access_token)/i.test(v))attrs[k]=scrub(v,500);}
    }
    for(const k of ['href','src','action','formaction','poster'])if(e.hasAttribute(k)){const v=route(e.getAttribute(k),e.ownerDocument.location.href);if(v)attrs[k]=v;}
    if(e.currentSrc){const v=route(e.currentSrc,e.ownerDocument.location.href);if(v)attrs.currentSrc=v;}
    const out={tag:e.localName,attrs,rect:rect(e)};
    const win=e.ownerDocument.defaultView,cs=win.getComputedStyle(e);
    out.style={display:cs.display,visibility:cs.visibility,position:cs.position,overflowX:cs.overflowX,overflowY:cs.overflowY,pointerEvents:cs.pointerEvents,opacity:cs.opacity,cursor:cs.cursor,zIndex:cs.zIndex,transform:scrub(cs.transform,150),color:cs.color,backgroundColor:cs.backgroundColor,borderColor:cs.borderColor};
    if(e.scrollHeight>e.clientHeight+3||e.scrollWidth>e.clientWidth+3)out.scroll={top:round(e.scrollTop),left:round(e.scrollLeft),height:e.scrollHeight,width:e.scrollWidth,clientHeight:e.clientHeight,clientWidth:e.clientWidth};
    if(e.matches('button,input,textarea,select,a[href],[role],[draggable],[tabindex]')){
      out.label=label(e);out.disabled=!!e.disabled||e.getAttribute('aria-disabled')==='true';
      if(e.matches('input[type="radio"],input[type="checkbox"]'))out.checked=e.checked;
      if(e.matches('select'))out.options=Array.from(e.options).map(o=>({text:clean(o.textContent,800),selected:o.selected,disabled:o.disabled}));
      if(e.matches('input[type="button"],input[type="submit"],input[type="reset"]'))out.label=clean(e.value,300);
      const [x,y,w,h]=out.rect,cx=x+w/2,cy=y+h/2;
      if(w>0&&h>0&&cx>=0&&cy>=0&&cx<win.innerWidth&&cy<win.innerHeight){const hit=e.ownerDocument.elementFromPoint(cx,cy);out.hit=hit?{self:hit===e||e.contains(hit),tag:hit.localName,className:clean(hit.getAttribute('class'),200)}:null;}
      if(e.form)out.form={action:route(e.form.getAttribute('action')||e.ownerDocument.location.href,e.ownerDocument.location.href),method:e.form.method};
    }
    if(e.matches('img'))out.image={loaded:e.complete,width:e.naturalWidth,height:e.naturalHeight};
    if(e.matches('audio,video'))out.media={duration:round(e.duration),currentTime:round(e.currentTime),paused:e.paused,ended:e.ended,readyState:e.readyState,error:e.error?.code||null};
    if(e.namespaceURI==='http://www.w3.org/2000/svg'){
      out.shape={};for(const k of ['d','points','x','y','x1','x2','y1','y2','cx','cy','r','rx','ry','fill','stroke','stroke-width','transform'])if(e.hasAttribute(k))out.shape[k]=scrub(e.getAttribute(k),3000);
    }
    return out;
  }
  function frames(){
    const docs=[],tree=[],seen=new Set();
    function walk(d,chain,depth){
      if(!d?.body||seen.has(d)||depth>12||tree.length>=80)return;
      seen.add(d);docs.push({d,chain});tree.push({chain,page:route(d.location.href),readyState:d.readyState,title:clean(d.title,300)});
      for(const [i,f] of Array.from(d.querySelectorAll('iframe,frame')).entries()){
        const next=[...chain,i];
        try{const c=f.contentDocument;if(c?.body&&c.location.origin===location.origin)walk(c,next,depth+1);
          else tree.push({chain:next,page:route(f.getAttribute('src'),d.location.href),status:'unavailable_or_cross_origin',rect:rect(f)});
        }catch{tree.push({chain:next,status:'inaccessible',rect:rect(f)});}
      }
    }
    walk(document,[],0);return {docs,tree};
  }
  function moduleId(docList){
    if(isView)return page.searchParams.get('id');
    if(!isPlayer)return null;
    const matches=Object.entries(targets).filter(([id,x])=>x.a&&page.searchParams.get('a')===x.a&&page.searchParams.get('scoid')===x.sco);
    if(matches.length===1)return matches[0][0];
    try{const p=new URL(window.opener.location.href);if(p.origin===location.origin&&p.pathname==='/mod/scorm/view.php'&&targets[p.searchParams.get('id')])return p.searchParams.get('id');}catch{}
    // No guessed player IDs: confirm the otherwise unverified email module by rendered package title.
    const email=docList.some(({d})=>/^\/pluginfile\.php\/\d+\/mod_scorm\/content\//.test(d.location.pathname)&&/\bemail communication at work\b/i.test(d.title));
    return email?'228611':null;
  }
  let dbPromise;
  function db(){
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
      const q=indexedDB.open(DB,2);q.onupgradeneeded=()=>{const s=q.result.objectStoreNames.contains(STORE)?q.transaction.objectStore(STORE):q.result.createObjectStore(STORE,{keyPath:'key'});if(!s.indexNames.contains('runId'))s.createIndex('runId','runId');if(!s.indexNames.contains('runModuleKind'))s.createIndex('runModuleKind',['runId','moduleId','kind']);};
      q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);q.onblocked=()=>reject(Error('IndexedDB blocked'));
    });
    return dbPromise;
  }
  async function put(row){
    const x=await db();await new Promise((ok,no)=>{const t=x.transaction(STORE,'readwrite');t.objectStore(STORE).put(row);t.oncomplete=ok;t.onerror=()=>no(t.error);t.onabort=()=>no(t.error);});
  }
  async function rows(runId){
    const x=await db();return new Promise((ok,no)=>{const q=x.transaction(STORE,'readonly').objectStore(STORE).index('runId').getAll(IDBKeyRange.only(runId));q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
  }
  async function counts(runId){
    const x=await db();
    const t=x.transaction(STORE,'readonly'),st=t.objectStore(STORE);
    const get=(index,key)=>new Promise((ok,no)=>{const q=st.index(index).count(IDBKeyRange.only(key));q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
    const [total,...snapshots]=await Promise.all([get('runId',runId),...Object.keys(targets).map(id=>get('runModuleKind',[runId,id,'snapshot']))]);
    return {total,snapshots};
  }
  function saveFile(data){
    const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'})),a=document.createElement('a');
    a.href=url;a.download='RDC_English_Deep_Diagnostic_'+iso().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  const hash=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return(h>>>0).toString(16);};
  const contextId=crypto.randomUUID();
  let seq=0,bytes=0,writes=0,localRun=null,lastError='',pending=0,skipped=0,last=new WeakMap(),attached=new WeakSet(),observers=[],listenerScope=new AbortController(),dirty=true,lastScan=0,lastForce=0,limitNoted=false;
  const maxBytes=96*1024*1024,maxRecords=4500;
  function reset(run){
    if(localRun===run.runId)return;
    for(const o of observers)o.disconnect();observers=[];listenerScope.abort();listenerScope=new AbortController();attached=new WeakSet();last=new WeakMap();
    localRun=run.runId;seq=bytes=writes=skipped=0;limitNoted=false;dirty=true;lastError='';
  }
  function record(run,id,kind,data){
    if(!run||!id)return;
    reset(run);
    const row={key:run.runId+':'+contextId+':'+(++seq),runId:run.runId,moduleId:id,contextId,kind,at:iso(),data};
    const size=JSON.stringify(row).length*2;
    if((bytes+size>maxBytes||writes>=maxRecords||pending>=24)&&kind!=='limit'){
      skipped++;
      if(!limitNoted){limitNoted=true;record(run,id,'limit',{reason:'per-window bytes/records/pending bound',maxBytes,maxRecords});}
      return;
    }
    bytes+=size;writes++;pending++;
    put(row).catch(e=>{lastError=clean(e.message||e);}).finally(()=>pending--);
  }
  function snapshot(d){
    const root=d.querySelector('#region-main,main.lesson-main,main,[role="main"],#page-content')||d.body;
    const roots=[root,...Array.from(d.querySelectorAll('[role="dialog"],[role="alertdialog"],.modal.show,.moodle-dialogue')).filter(e=>!root.contains(e)&&visible(e))];
    const nodes=[],controls=[],media=[],feedback=[],limit={nodes:false,text:false,depth:false};
    let textSize=0;
    function walk(e,parent,depth){
      if(depth>100){limit.depth=true;return;}
      if(nodes.length>=18000){limit.nodes=true;return;}
      if(e.nodeType!==1||isSkip(e)||!visible(e))return;
      const item=descriptor(e),i=nodes.length;
      item.parent=parent;
      // Direct visible text only; never read editable values or hidden application state.
      let tx='';for(const n of e.childNodes)if(n.nodeType===3)tx+=n.nodeValue+' ';
      tx=clean(tx,16000);
      if(textSize+tx.length>400000){limit.text=true;tx='';}else textSize+=tx.length;
      if(tx)item.text=tx;
      nodes.push(item);
      if(e.matches('button,input,select,textarea,a[href],[role="button"],[role="radio"],[role="checkbox"],[role="option"],[role="tab"],[draggable],.quiz-match__item,.quiz-match__item-wrapper,.quiz-multiple-choice-option,[tabindex]'))controls.push(i);
      if(e.matches('img,audio,video,canvas,svg,iframe,frame,source'))media.push(i);
      if(e.matches('[role="status"],[role="alert"],[class*="feedback"],[class*="result"],[class*="correct"],[class*="incorrect"]'))feedback.push(i);
      for(const c of e.children)walk(c,i,depth+1);
      if(e.shadowRoot)for(const c of e.shadowRoot.children)walk(c,i,depth+1);
    }
    roots.forEach(e=>walk(e,null,0));
    const exercises=Array.from(d.querySelectorAll('.quiz-card__main,[aria-label^="Knowledge check"],.quiz-match,.quiz-card')).filter(visible).map(e=>{
      let matching=null;try{matching=RDCMatchReview.read(e);}catch{}
      return {text:clean(e.innerText,18000),className:clean(e.getAttribute('class'),300),matching,rect:rect(e)};
    });
    return {title:clean(d.title,300),page:route(d.location.href),readyState:d.readyState,viewport:{width:d.defaultView.innerWidth,height:d.defaultView.innerHeight,scrollX:round(d.defaultView.scrollX),scrollY:round(d.defaultView.scrollY)},nodes,controls,media,feedback,exercises,limits:limit};
  }
  let scanning=false;
  function scan(reason='periodic',force=false){
    const run=active();if(!run||scanning||isCourse)return;
    const f=frames(),id=moduleId(f.docs);if(!id)return;
    reset(run);scanning=true;
    try{
      const treeSig=hash(JSON.stringify(f.tree));if(last.get(document)?.tree!==treeSig){record(run,id,'frame_tree',f.tree);const old=last.get(document)||{};last.set(document,{...old,tree:treeSig});}
      for(const {d,chain} of f.docs){
        attach(d);
        try{
          const data=snapshot(d);
          // Ignore moving media playhead/scroll geometry in deduplication; keep changes to visible DOM, statuses, order, choices and controls.
          const sig=hash(JSON.stringify([data.page,data.title,data.nodes.map(n=>[n.tag,n.parent,n.attrs,n.text,n.checked,n.disabled,n.options,n.style.pointerEvents,n.style.opacity,n.style.transform]),data.controls.map(i=>[i,data.nodes[i].rect,data.nodes[i].hit]),data.exercises.map(x=>[x.text,x.matching]),data.limits]));
          const prev=last.get(d)||{};
          if(force||prev.sig!==sig){record(run,id,'snapshot',{reason,chain,...data});last.set(d,{...prev,sig});}
        }catch(e){record(run,id,'snapshot_error',{chain,error:clean(e.message||e)});}
      }
      dirty=false;lastScan=Date.now();
    }finally{scanning=false;}
  }
  function attach(d){
    if(attached.has(d))return;attached.add(d);
    const o=new MutationObserver(()=>{dirty=true;});o.observe(d.body,{subtree:true,childList:true,attributes:true,characterData:true});observers.push(o);
    const events=['click','pointerdown','pointerup','dragstart','dragend','drop','change','input','submit','play','pause','ended'];
    for(const type of events)d.addEventListener(type,e=>{
      const run=active();if(!run||localRun!==run.runId)return;
      const target=e.target?.nodeType===1?e.target:null;if(isSkip(target)||!visible(target))return;
      const f=frames(),id=moduleId(f.docs);if(!id)return;
      const chain=f.docs.find(x=>x.d===d)?.chain||[];
      const x={type,chain,tag:target.localName,label:label(target),attrs:descriptor(target).attrs,rect:rect(target),trusted:e.isTrusted};
      if(Number.isFinite(e.clientX))x.point=[round(e.clientX),round(e.clientY)];
      if(target.matches('input[type="checkbox"],input[type="radio"]'))x.checked=target.checked;
      record(run,id,'interaction',x);dirty=true;
      if(type==='pointerdown'||type==='click'||type==='drop'||type==='submit'){
        if(Date.now()-lastForce>250){lastForce=Date.now();scan('before_or_at_'+type,true);}
        setTimeout(()=>scan('after_'+type),180);setTimeout(()=>scan('settled_'+type),800);
      }
    },{capture:true,signal:listenerScope.signal});
    d.defaultView.addEventListener('error',e=>{const run=active();if(!run||localRun!==run.runId)return;const id=moduleId(frames().docs);if(id)record(run,id,'runtime_error',{message:clean(e.message||'resource error',500),source:route(e.filename||e.target?.src,d.location.href)});},{capture:true,signal:listenerScope.signal});
    d.defaultView.addEventListener('unhandledrejection',e=>{const run=active();if(!run||localRun!==run.runId)return;const id=moduleId(frames().docs);if(id)record(run,id,'runtime_error',{message:clean(e.reason?.message||String(e.reason),500)});},{signal:listenerScope.signal});
  }
  async function exportRun(){
    const run=read();if(!run)throw Error('Нет записи');
    // Let pending transactions in this tab settle; other tabs may still be recording.
    for(let i=0;i<20&&pending;i++)await new Promise(r=>setTimeout(r,100));
    const rr=(await rows(run.runId)).sort((a,b)=>a.at.localeCompare(b.at)||a.key.localeCompare(b.key));
    const modules=Object.entries(targets).map(([id,x])=>({id,title:x.name,records:rr.filter(r=>r.moduleId===id).length,snapshots:rr.filter(r=>r.moduleId===id&&r.kind==='snapshot').length,errors:rr.filter(r=>r.moduleId===id&&/error|limit/.test(r.kind)).length}));
    saveFile({schema:'rdc-english-deep-diagnostic-v1',version:VERSION,run,exportedAt:iso(),modules,records:rr,limitations:['Only currently rendered accessible DOM and visible feedback; no hidden keys, raw JS, cookies, passwords, typed text or storage contents.','Cross-origin/closed-shadow/canvas contents, media bytes and unreached exercises may be unavailable.','No automatic answers, submission, grade writes or barrier bypass.','Limits are explicit; open tabs can still have pending writes.','Visible text may include personal data: inspect before sharing.']});
  }
  function button(t,fn){const b=document.createElement('button');b.type='button';b.textContent=t;b.style.cssText='padding:6px;margin:2px;border:0;border-radius:4px;cursor:pointer;font:600 12px Arial';b.onclick=fn;return b;}
  if(isCourse){
    const panel=document.createElement('div');panel.id='rdc-english-deep';panel.style.cssText='padding:7px;margin-top:8px;border-top:1px solid #718096;color:white;background:#142236;font:12px/1.35 Arial';
    const title=document.createElement('b');title.textContent='Подробная диагностика · 5 SCORM';
    const status=document.createElement('div');status.style.cssText='white-space:pre-wrap;margin:5px 0';
    const links=document.createElement('div');
    for(const [id,x] of Object.entries(targets)){const a=document.createElement('a');a.href='/mod/scorm/view.php?id='+id;a.target='_blank';a.rel='noopener';a.textContent=x.name;a.style.cssText='display:block;color:#a8d4ff;margin:3px 0';links.append(a);}
    const refresh=async()=>{const r=read();if(!r){status.textContent='Запись не запущена.';return;}try{const c=await counts(r.runId);status.textContent=(active()?'● Запись включена':'Запись остановлена')+' · '+c.total+' записей\n'+Object.entries(targets).map(([id,x],i)=>x.name+': '+c.snapshots[i]+' снимков').join('\n');}catch(e){status.textContent='Ошибка хранилища: '+clean(e.message||e);}};
    const start=button('Начать / продолжить',()=>{try{const r=read();localStorage.setItem(KEY,JSON.stringify({runId:r?.runId||crypto.randomUUID(),startedAt:r?.startedAt||iso(),active:true,until:Date.now()+4*3600000}));refresh();}catch(e){status.textContent=clean(e.message||e);}});
    const fresh=button('Новая запись',()=>{if(!confirm('Начать новую диагностику? Предыдущий файл лучше сначала скачать.'))return;localStorage.setItem(KEY,JSON.stringify({runId:crypto.randomUUID(),startedAt:iso(),active:true,until:Date.now()+4*3600000}));refresh();});
    const stop=button('Остановить',()=>{const r=read();if(r)localStorage.setItem(KEY,JSON.stringify({...r,active:false,stoppedAt:iso()}));refresh();});
    const save=button('Скачать ВСЮ диагностику',async()=>{try{await exportRun();}catch(e){status.textContent='Ошибка экспорта: '+clean(e.message||e);}});
    panel.append(title,status,start,stop,save,fresh,links);const host=document.getElementById('rdc-english-batch');
    if(host)host.append(panel);else{panel.style.cssText+=';position:fixed;left:12px;bottom:12px;z-index:2147483647;max-width:320px';document.body.append(panel);}
    refresh();setInterval(()=>{if(!document.hidden)refresh();},4000);window.addEventListener('storage',e=>{if(e.key===KEY)refresh();});return;
  }
  const badge=document.createElement('div');badge.id='rdc-english-deep-status';badge.style.cssText='position:fixed;left:8px;bottom:8px;z-index:2147483647;background:#142236;color:white;border:1px solid #718096;border-radius:5px;padding:4px;font:12px Arial;display:none';
  const info=document.createElement('span'),now=button('Снимок',()=>scan('manual',true)),save=button('Скачать всё',()=>exportRun().catch(e=>info.textContent=clean(e.message||e)));
  badge.append(info,now,save);document.body.append(badge);
  setInterval(()=>{
    const r=active();if(!r){badge.style.display='none';return;}
    const id=moduleId(frames().docs);if(!id){badge.style.display='none';return;}
    reset(r);badge.style.display='block';info.textContent='● Диагностика '+targets[id].name+' · '+writes+' записей'+(lastError?' · ОШИБКА '+lastError:skipped?' · лимит '+skipped:'');
    if((dirty&&Date.now()-lastScan>=850)||Date.now()-lastScan>=3500)scan();
  },600);
  window.addEventListener('pagehide',()=>{if(active())scan('pagehide');});
  document.addEventListener('visibilitychange',()=>{if(active()&&!document.hidden)scan('visible');});
})();



/* User-initiated visible English matching practice, independent of batch collection. */
(() => {
  'use strict';
  if(window.top!==window.self||location.origin!=='https://edu.rosdistant.ru'||location.pathname!=='/mod/scorm/player.php'||!document.body)return;
  const u=new URL(location.href), knownPlayers=new Set(['1658:3520','1659:3522','1660:3524','1661:3526','1662:3528']);
  const norm=s=>String(s??'').replace(/\u00a0/g,' ').replace(/…/g,'...').replace(/[’‘]/g,"'").replace(/\s+/g,' ').replace(/\s*([.,])\s*/g,'$1').replace(/\s*-\s*/g,'-').trim().toLowerCase();
  const shown=RDCMatchReview.visual, sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const SPEED_KEY='rdc-english-flow-speed-v1';
  function speedValue(value){
    const n=Number(value);
    return value===null||value===''||!Number.isFinite(n)?50:Math.min(100,Math.max(10,Math.round(n/5)*5));
  }
  let flowSpeed=50;
  try{flowSpeed=speedValue(localStorage.getItem(SPEED_KEY));}catch{}
  const scaled=(ms,p=flowSpeed)=>Math.ceil(ms*100/p);
  const actionPause=(ms)=>sleep(scaled(ms));
  // Poll quickly at every speed; only action pacing and verification budgets change.
  const budgetMs=ms=>Math.ceil(ms*Math.min(3,100/flowSpeed));

  const setsEqual=(a,b)=>a.length===b.length&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(x=>b.includes(x));
  const mockPairs=[[["to participate","to work jointly on an activity or project"],["to acquire","to acquire new information or skill"],["career","line of business"],["opportunity","a chance or possibility for progress or profit"],["to set somebody apart from somebody","to distinguish someone or something from the rest, typically with an identifying feature"],["to major","to study or train in a specific field"]],[["a fresher","someone who is new to a task or activity, or has only recently started"],["transferable","capable of being transmitted from one place or person to another one"],["to pride oneself on","to proudly have or show off something"],["to hone","to develop or perform work on something to improve it"],["responsible","having an obligation as part of one's role"]],[["to oversee","to look after and make decisions about, especially in a position of leadership"],["implementation","the process of moving an idea from concept to reality"],["full-time","working permanently in or committed to a particular profession"],["for the position of","for a role performed as part of one's job"]],[["to resolve","to find a solution to an issue or problem through reasoning"],["last job","previous job"],["product turn out","product manufacture"],["part-time worker","the opposite of full-time worker"]],[["execution","the process or activity of running a business, organization, etc."],["to inspire people","to motivate or animate, especially towards the accomplishment of a goal"],["schedule","one's day-to-day plans or timetable"],["impressive","producing strong feelings and emotions"]],[["to contribute","to add a certain quality or feature to something"],["to initiate project","to start, activate or put into action"],["motivated","having or showing ambition and a willingness to work hard towards achieving one's goals"],["to identify a problem","to recognise problem"]]];
  const choiceSpecs=[{"pkg":"692801","prompt":"Four years ago, Caroline worked ... .","options":["for a small HR services provider","in a marketing company","in both B2B and B2C sectors"],"answer":"in a marketing company"},{"pkg":"692801","prompt":"Caroline has been at EDTech ... .","options":["for four years","for three years","for ten years"],"answer":"for ten years"},{"pkg":"692801","prompt":"Caroline is a specialist in ... .","options":["capital management","the technology sector","conference diplomacy"],"answer":"the technology sector"},{"pkg":"692801","prompt":"Caroline majored in ... .","options":["literature","history","graphic design"],"answer":"graphic design"},{"pkg":"692802","prompt":"... - benefits, things that an employer offers in addition to salary to make them more attractive to potential employees (discounted memberships at local gyms, free healthy snacks on-site, child care, or different types of health insurance).","options":["Pay rise (raise)","Overtime","Perks","Underpaid","Bonuses"],"answer":"Perks"}];
  function docs(){
    const out=[],seen=new Set();
    function visit(d,depth){if(!d?.body||depth>8||seen.has(d))return;seen.add(d);try{if(d.location.origin!==location.origin)return;}catch{return;}
      if(/^\/pluginfile\.php\/\d+\/mod_scorm\/content\/.+\/scormcontent\//.test(d.location.pathname))out.push(d);
      for(const f of d.querySelectorAll('iframe,frame'))try{visit(f.contentDocument,depth+1);}catch{}
    }visit(document,0);return out;
  }
  function allowed(d){
    if(knownPlayers.has(u.searchParams.get('a')+':'+u.searchParams.get('scoid')))return true;
    try{const p=new URL(window.opener.location.href);if(p.origin===location.origin&&p.pathname==='/mod/scorm/view.php'&&['228606','228607','228610','228611','228612'].includes(p.searchParams.get('id')))return true;}catch{}
    return /\bemail communication at work\b/i.test(d.title);
  }

  // Scope all adaptive interactions to the already supported English lesson players.
  function practiceFrame(d){
    try{return allowed(d)&&d.location.origin===location.origin&&/^\/pluginfile\.php\/\d+\/mod_scorm\/content\/\d+\/scormcontent\//.test(d.location.pathname);}catch{return false;}
  }

  // The recorded Mock Interview sorting deck contains eight visible sentence cards.
  const deckKey=t=>norm(t).replace(/\.{2,}/g,'…');
  const deckAnswers=new Map([["I went to the University of California. And majored ... graphic design.","in"],["I take various online courses and participate ... international conferences.","in"],["Well, in fact they are all included ... my resume.","in"],["I work ... the latest technologies and methods.","with"],["I pride myself ... keeping my skills up to date.","on"],["And ... my previous role I acquired excellent leadership skills.","in"],["One thing that sets me .. is my ability to quickly understand complex processes.","apart"],["I am a specialist ... the technology sector.","in"]].map(([q,a])=>[deckKey(q),a]));
  const deckLabels=['in','with','on','apart'];
  function deckScore(deck){
    // Accept a unique visible counter for this deck, including singular Card,
    // arbitrary card counts and whitespace/newline variations.
    const parse=text=>{
      const values=[...new Set(Array.from((text||'').matchAll(/(\d+)\s*\/\s*(\d+)\s*Cards?\s*Correct\b/gi),m=>m[1]+'/'+m[2]))];
      if(values.length!==1)return null;
      const [correct,total]=values[0].split('/').map(Number);
      return Number.isInteger(total)&&total>=1&&total<=100&&correct>=0&&correct<=total?{correct,total}:null;
    };
    const holder=deck.querySelector('.deck__cardholder');
    const text=holder?.innerText||'';
    // A conflicting counter is not resolved by guessing.
    return /\d+\s*\/\s*\d+\s*Cards?\s*Correct\b/i.test(text)?parse(text):parse(deck.innerText);
  }
  function deckScope(deck){
    const section=deck.closest('main section');
    if(!section)return null;
    let item=deck;
    while(item.parentElement&&item.parentElement!==section)item=item.parentElement;
    return item.parentElement===section?item:null;
  }
  function activeDeckCard(d,deck){
    const candidates=Array.from(deck.querySelectorAll('.playing-card--draggable')).filter(e=>e.closest('.deck')===deck&&shown(e)&&!e.classList.contains('playing-card--moving'));
    const hit=candidates.filter(e=>{
      const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if(x<0||y<0||x>=d.defaultView.innerWidth||y>=d.defaultView.innerHeight)return false;
      const n=d.elementFromPoint(x,y);return n&&e.contains(n);
    });
    if(hit.length!==1)return null;
    const el=hit[0],text=(el.querySelector('.playing-card__content')||el).innerText;
    return {el,text,key:deckKey(text)};
  }
  function deckTargets(d,deck,requireHit=false){
    const scope=deckScope(deck);if(!scope)return null;
    // A pile can contain previously sorted sentence cards. Its complete innerText
    // is not a stable label. Use the actual pile heading, even when cards are stacked.
    const rows=Array.from(scope.querySelectorAll('.sorting__row')).filter(e=>shown(e)&&e.querySelector('.pile'));
    const output=new Map();
    const piles=rows.flatMap(row=>Array.from(row.children).filter(e=>e.matches('.pile')&&shown(e)));
    for(const pile of piles){
      const titles=Array.from(pile.querySelectorAll('.pile__title')).filter(e=>e.closest('.pile')===pile&&!e.closest('.playing-card'));
      if(titles.length!==1)return null;
      const word=norm(titles[0].innerText||titles[0].textContent);
      if(!word||word.length>80||output.has(word))return null;
      const r=pile.getBoundingClientRect();
      if(r.width<55||r.height<45)return null;
      if(requireHit){const hit=d.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(!hit||!pile.contains(hit))return null;}
      output.set(word,pile);
    }
    if(output.size<2||output.size>8)return null;
    const rs=[...output.values()].map(e=>e.getBoundingClientRect());
    for(let i=0;i<rs.length;i++)for(let j=i+1;j<rs.length;j++){
      const a=rs[i],b=rs[j];
      if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>3&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>3)return null;
    }
    return output;
  }
  function activeDeck(d){
    if(!practiceFrame(d))return null;
    const candidates=Array.from(d.querySelectorAll('.deck')).filter(e=>{
      if(!shown(e)||!deckScope(e)||!deckScore(e))return false;
      const r=e.getBoundingClientRect();return r.bottom>0&&r.top<d.defaultView.innerHeight;
    });
    return candidates.length===1?candidates[0]:null;
  }
  function deckDiagnostic(d,deck,reason){
    const scope=deckScope(deck);
    const candidates=scope?Array.from(scope.querySelectorAll('div,li,button,span,p,[role="button"],[role="listitem"]')).filter(e=>shown(e)&&[...deckLabels,'true','false'].includes(norm(e.innerText||''))).slice(0,60).map(e=>{
      const r=e.getBoundingClientRect(),hit=d.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return {text:norm(e.innerText),className:String(e.className),parentClass:String(e.parentElement?.className||''),rect:[r.x,r.y,r.width,r.height],hit:String(hit?.className||'')};
    }):[];
    const piles=scope?Array.from(scope.querySelectorAll('.sorting__row > .pile')).map(e=>{
      const r=e.getBoundingClientRect(),hit=d.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return {title:e.querySelector('.pile__title')?.textContent||'',text:e.innerText,rect:[r.x,r.y,r.width,r.height],hit:String(hit?.className||''),containsHit:!!hit&&e.contains(hit)};
    }):[];
    traceDrag('deck_diagnostic',{reason,score:deckScore(deck),rawCounter:(deck.querySelector('.deck__cardholder')?.innerText||'').slice(0,1200),rawDeck:(deck.innerText||'').slice(0,2400),card:activeDeckCard(d,deck)?.text||null,candidates,piles});
  }
  // Binary sorting uses only the site's visible feedback. Keep the learned map
  // in memory for this explicitly started run; never assume a score or write SCORM state.
  function replayControl(d,deck){
    const bs=Array.from(deck.querySelectorAll('button.restart-button')).filter(e=>enabled(e)&&norm(e.innerText||e.getAttribute('aria-label'))==='replay');
    if(bs.length!==1)return null;
    const b=bs[0],r=b.getBoundingClientRect(),hit=d.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return hit&&b.contains(hit)?b:null;
  }
  // Keys are normalized sentence text, never shuffled card positions.
  const binarySeed=[["She loves creating and constantly improving new ideas and applications.","true","confirmed"],["Her work contributed to the growth of the company's new e-commerce business.","true","confirmed"],["Her team was responsible for overseeing the implementation of a new CRM system.","true","confirmed"],["She left her last job oddly and doesn't want to share the truth.","false","confirmed"],["Caroline is against to work at weekends.","false","confirmed"],["She resolved an app defect and the team was not able to improve the app design.","false","confirmed"],["Caroline doesn't want to share an office with other people.","false","confirmed"],["Caroline will finish her last job by the two next weeks.","false","confirmed"],["The employer is looking for a candidate for the position of Senior Manager.","true","confirmed"],["She is looking for part-time job.","false","confirmed"]];
  function binaryStore(d,deck){
    const scope=deckScope(deck);
    const section=scope?.parentElement;
    const index=section?Array.from(section.children).indexOf(scope):-1;
    const key='rdc-binary-answer-memory-v1:'+d.location.pathname+'|'+d.title+'|'+index;
    const data=new Map();
    if(d.location.pathname.startsWith('/pluginfile.php/692801/mod_scorm/content/')){
      for(const [text,answer,confidence] of binarySeed)data.set(deckKey(text),{answer,confidence});
    }
    try{
      const saved=JSON.parse(localStorage.getItem(key)||'[]');
      if(Array.isArray(saved))for(const entry of saved.slice(0,500)){
        if(!Array.isArray(entry)||entry.length!==2)continue;
        const [q,v]=entry;
        if(typeof q==='string'&&q.length<=2000&&v&&['true','false'].includes(v.answer)&&['confirmed','provisional'].includes(v.confidence)&&(v.confidence==='confirmed'||data.get(q)?.confidence!=='confirmed'))data.set(q,v);
      }
    }catch(e){traceDrag('binary_memory_read_failed',{message:String(e.message||e)});}
    const persist=()=>{
      try{localStorage.setItem(key,JSON.stringify([...data].slice(-500)));return true;}
      catch(e){traceDrag('binary_memory_write_failed',{message:String(e.message||e)});return false;}
    };
    return {data,save(q,answer,confidence){
      data.set(q,{answer,confidence});return persist();
    },remove(q){data.delete(q);return persist();}};
  }
  // Retry only when a turbo gesture did not complete and the same card and score
  // are still present. Never retry a drop that may already have been accepted.
  async function categoryDrag(d,deck,card,dst,answer,token,before){
    const mode=d.defaultView.PointerEvent?'pointer':'mouse';
    let attempt=await drag(d,card.el,dst,token,mode,true,true);
    if(token!==epoch||!running||attempt.reason==='cancelled')return attempt;
    if((!attempt.ok&&['covered','outside_viewport','card_not_over_category'].includes(attempt.reason))||(attempt.ok&&!attempt.activated)){
      // Wait for the card to settle and re-read the real counter before retrying.
      await sleep(350);
      const q=deckScore(deck),next=activeDeckCard(d,deck),target=deckTargets(d,deck)?.get(answer);
      if(token===epoch&&running&&q&&q.correct===before.correct&&q.total===before.total&&next?.key===card.key&&target){
        traceDrag('turbo_fallback',{text:card.text,answer,reason:attempt.reason||'not_activated'});
        attempt=await drag(d,next.el,target,token,mode,'normal',true);
      }
    }
    return attempt;
  }
  async function runBinaryDeck(d,deck,token){
    const memory=binaryStore(d,deck),learned=memory.data,rejected=new Map();let replayed=0,transfers=0;
    traceDrag('binary_memory_loaded',{count:learned.size,confirmed:[...learned.values()].filter(v=>v.confidence==='confirmed').length});
    const live=()=>token===epoch&&running&&deck.isConnected;
    const check=()=>deckScore(deck)?.total===10;
    async function replay(){
      if(!live()||replayed>=2||!check())return false;
      const b=await waitFor(()=>!activeDeckCard(d,deck)&&replayControl(d,deck),token,2200);
      if(!b||!live()||!click(b,d))return false;
      replayed++;traceDrag('binary_replay',{replayed,learned:learned.size});
      const reset=await waitFor(()=>deckScore(deck)?.correct===0&&activeDeckCard(d,deck),token,5000);
      return !!reset&&live();
    }
    for(let n=0;n<36&&live();n++){
      const before=deckScore(deck);
      if(!before||before.total!==10)throw Error('Изменился счётчик True/False.');
      if(before.correct===10){traceDrag('deck_complete',before);await advanceAfterCorrect(d,deck,token);return;}
      let card=activeDeckCard(d,deck);
      if(!card){
        const holder=deck.querySelector('.deck__cardholder')||deck;
        holder.scrollIntoView({block:'center',behavior:'instant'});
        card=await waitFor(()=>activeDeckCard(d,deck),token,2000);
      }
      if(!live())return;
      if(!card){
        if(await replay())continue;
        deckDiagnostic(d,deck,'binary_no_card');
        throw Error('True/False: '+before.correct+'/10. Нет активной карточки или доступной REPLAY.');
      }
      const targets=await waitFor(()=>deckTargets(d,deck),token,2500);
      if(!live())return;
      if(!targets?.has('true')||!targets?.has('false')){deckDiagnostic(d,deck,'binary_categories_missing');throw Error('Не распознаны True и False. Скачай журнал переноса.');}
      const known=learned.get(card.key),failed=rejected.get(card.key);
      const answer=failed?(failed==='true'?'false':'true'):(known?.answer||'true');
      msg.textContent='True/False '+before.correct+'/10 · '+(failed?'противоположный вариант':known?.confidence==='confirmed'?'из памяти':known?'предварительно известен':'проверка')+' · '+answer;
      traceDrag('binary_answer_selected',{text:card.text,answer,source:failed?'retry':known?.confidence||'unknown'});
      const ready=await waitFor(()=>{
        const c=activeDeckCard(d,deck),t=deckTargets(d,deck)?.get(answer);
        if(!c||c.key!==card.key||!t)return null;
        const r=t.getBoundingClientRect(),hit=d.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return hit&&t.contains(hit)?{c,t}:null;
      },token,2500);
      if(!live())return;
      if(!ready){deckDiagnostic(d,deck,'binary_target_not_ready');throw Error('Категория True/False перекрыта.');}
      if(++transfers>32)throw Error('True/False: достигнут предел переносов.');
      const origin=ready.c.el.getBoundingClientRect();
      const attempt=await categoryDrag(d,deck,ready.c,ready.t,answer,token,before);
      if(!live()||attempt.reason==='cancelled')return;
      if(!attempt.ok){deckDiagnostic(d,deck,'binary_drag_'+attempt.reason);throw Error('Перенос True/False: '+attempt.reason);}
      // An accepted wrong drop can advance without incrementing the score.
      // Require stable visible evidence for at least 900 ms before inferring the opposite.
      let stable=null,since=0;
      const outcome=await waitFor(()=>{
        const q=deckScore(deck),next=activeDeckCard(d,deck);
        if(!q||q.total!==10||q.correct<before.correct||q.correct>before.correct+1)return null;
        const ended=!next&&!!replayControl(d,deck);
        const moved=!!next&&next.key!==card.key;
        // A wrong drop in the observed True/False lesson returns the same card
        // to its original location, with unchanged score. Wait until it is stable.
        const rect=next?.el.getBoundingClientRect();
        const returned=!!attempt.activated&&!!next&&next.key===card.key&&q.correct===before.correct&&
          Math.abs(rect.x-origin.x)<12&&Math.abs(rect.y-origin.y)<12;
        if(!moved&&!ended&&!returned&&q.correct!==10){stable=null;since=0;return null;}
        const sig=q.correct+'|'+(next?.key||'end')+'|'+returned;
        if(sig!==stable){stable=sig;since=Date.now();return null;}
        if(Date.now()-since<(q.correct>before.correct?40:1100))return null;
        return {correct:q.correct>before.correct,score:q,next:next?.text||null,ended,returned};
      },token,6500);
      if(!live())return;
      traceDrag('binary_verification',{text:card.text,answer,before,outcome:outcome||null});
      if(!outcome){deckDiagnostic(d,deck,'binary_unverified');throw Error('True/False: результат переноса не подтверждён. Скачай журнал.');}
      if(outcome.returned){
        if(failed){deckDiagnostic(d,deck,'binary_both_unconfirmed');throw Error('True/False: оба варианта не подтверждены. Скачай журнал.');}
        if(known?.answer===answer)memory.remove(card.key);
        rejected.set(card.key,answer);
        traceDrag('binary_retry_opposite',{text:card.text,rejected:answer,next:answer==='true'?'false':'true'});
        await sleep(120);
        continue;
      }
      rejected.delete(card.key);
      // A correct second drop after a rejected first drop can advance without
      // increasing the score. Do not invert the second answer on that basis.
      // Only a +1 score is a fully verified answer.
      if(outcome.correct){
        const persisted=memory.save(card.key,answer,'confirmed');
        traceDrag('binary_memory_saved',{text:card.text,answer,confidence:'confirmed',persisted});
      }else if(failed&&failed!==answer){
        const persisted=memory.save(card.key,answer,'provisional');
        traceDrag('binary_memory_saved',{text:card.text,answer,confidence:'provisional',persisted});
      }else{
        // A no-score advancement on the first attempt is ambiguous. Never store
        // its opposite as a confirmed answer.
        traceDrag('binary_memory_ambiguous',{text:card.text,answer});
      }
      if(outcome.score.correct===10){traceDrag('deck_complete',outcome.score);await advanceAfterCorrect(d,deck,token);return;}
      if(outcome.ended){
        if(await replay())continue;
        throw Error('True/False: '+outcome.score.correct+'/10. Повтор недоступен или достигнут предел.');
      }
      await actionPause(25);
    }
    if(live())throw Error('True/False: достигнут предел действий.');
  }

  // Four-category sorting: use the actual visible pile titles, not a fixed preposition list.
  // This is a separate path so the previously tested binary and original preposition decks
  // keep their behavior. The score is the only confirmation of a saved answer.
  const extraDeckHints=new Map([
    ["I resolved an app defect and ... the process was able to improve the app design.","in"],
    ["I enjoy participating ... day-to-day planning and execution.","in"],
    ["Would you mind working ... weekends?","at"],
    ["Could you let me know ... soon as possible?","as"],
    ["We are currently looking ... a candidate for the position of Senior Manager.","for"],
    ["My team was responsible ... overseeing the implementation of our new CRM system.","for"],
    ["I always identify any potential problems ... they happen.","before"],
    ["Could you start ... two week’s time?","in"]
  ].map(([q,a])=>[deckKey(q),a]));
  function sortingMemory(d,deck,labels){
    const scope=deckScope(deck),index=scope?.parentElement?Array.from(scope.parentElement.children).indexOf(scope):-1;
    const key='rdc-sorting-memory-v1:'+d.location.pathname+'|'+d.title+'|'+index+'|'+[...labels].sort().join('|');
    const data=new Map();
    try{
      const saved=JSON.parse(localStorage.getItem(key)||'[]');
      if(Array.isArray(saved))for(const entry of saved.slice(0,500)){
        if(!Array.isArray(entry)||entry.length!==2)continue;
        const [q,v]=entry;
        if(typeof q==='string'&&q.length<=2000&&v&&labels.includes(v.answer)&&['confirmed','provisional'].includes(v.confidence))data.set(q,v);
      }
    }catch(e){traceDrag('sorting_memory_read_failed',{message:String(e.message||e)});}
    const persist=()=>{try{localStorage.setItem(key,JSON.stringify([...data].slice(-500)));return true;}catch(e){traceDrag('sorting_memory_write_failed',{message:String(e.message||e)});return false;}};
    return {data,save(q,answer,confidence){data.set(q,{answer,confidence});return persist();},remove(q){data.delete(q);return persist();}};
  }
  async function runAdaptiveDeck(d,deck,token,labels){
    const memory=sortingMemory(d,deck,labels),rejected=new Map();
    const total=deckScore(deck)?.total;
    if(!total)throw Error('Не распознан счётчик сортировки.');
    const budget=total*(labels.length+3)+12;
    let replayed=0,transfers=0;
    const live=()=>token===epoch&&running&&deck.isConnected;
    const targetsNow=()=>{const t=deckTargets(d,deck);return t&&setsEqual([...t.keys()],labels)?t:null;};
    async function replay(){
      if(!live()||replayed>=2)return false;
      const b=await waitFor(()=>!activeDeckCard(d,deck)&&replayControl(d,deck),token,2200);
      if(!b||!live()||!click(b,d))return false;
      replayed++;rejected.clear();traceDrag('sorting_replay',{replayed,learned:memory.data.size});
      const reset=await waitFor(()=>deckScore(deck)?.correct===0&&activeDeckCard(d,deck),token,5000);
      return !!reset&&live();
    }
    traceDrag('sorting_memory_loaded',{labels,count:memory.data.size,confirmed:[...memory.data.values()].filter(v=>v.confidence==='confirmed').length});
    for(let n=0;n<budget&&live();n++){
      const before=deckScore(deck);
      if(!before||before.total!==total)throw Error('Изменился счётчик сортировки.');
      if(before.correct===before.total){traceDrag('deck_complete',before);await advanceAfterCorrect(d,deck,token);return;}
      let card=activeDeckCard(d,deck);
      if(!card){
        (deck.querySelector('.deck__cardholder')||deck).scrollIntoView({block:'center',behavior:'instant'});
        card=await waitFor(()=>activeDeckCard(d,deck),token,2200);
      }
      if(!live())return;
      if(!card){
        if(await replay())continue;
        deckDiagnostic(d,deck,'sorting_no_card');throw Error('Сортировка: нет активной карточки или REPLAY.');
      }
      const targets=await waitFor(targetsNow,token,2500);
      if(!live())return;
      if(!targets){deckDiagnostic(d,deck,'sorting_categories_changed');throw Error('Изменился набор категорий.');}
      const known=memory.data.get(card.key),failed=rejected.get(card.key)||new Set();
      const hint=extraDeckHints.get(card.key)||deckAnswers.get(card.key)||binarySeed.find(([q,a])=>deckKey(q)===card.key&&labels.includes(a))?.[1]||(/^thank you very much…/i.test(card.key)?'for':null);
      const priority=[known?.answer,hint,...labels].filter(a=>labels.includes(a)&&!failed.has(a));
      const answer=priority[0];
      if(!answer){deckDiagnostic(d,deck,'sorting_all_rejected');throw Error('Ни один вариант не подтверждён: '+card.text);}
      msg.textContent='Сортировка '+before.correct+'/'+before.total+' · '+answer+(known?.answer===answer?' · из памяти':'');
      traceDrag('sorting_answer_selected',{text:card.text,answer,source:known?.answer===answer?known.confidence:hint===answer?'language_hint':'visible_feedback_trial',rejected:[...failed]});
      const ready=await waitFor(()=>{const c=activeDeckCard(d,deck),t=targetsNow()?.get(answer);return c&&c.key===card.key&&t?{c,t}:null;},token,2500);
      if(!live())return;
      if(!ready){deckDiagnostic(d,deck,'sorting_target_not_ready');throw Error('Категория или карточка недоступна.');}
      if(++transfers>budget)throw Error('Достигнут предел переносов.');
      const attempt=await categoryDrag(d,deck,ready.c,ready.t,answer,token,before);
      if(!live()||attempt.reason==='cancelled')return;
      if(!attempt.ok){deckDiagnostic(d,deck,'sorting_drag_'+attempt.reason);throw Error('Перенос: '+attempt.reason);}
      // The card may return to its initial position after a rejected drop.
      // Compare with its holder, not pre-scroll coordinates.
      let stable=null,since=0;
      const outcome=await waitFor(()=>{
        const q=deckScore(deck),next=activeDeckCard(d,deck);
        if(!q||q.total!==before.total||q.correct<before.correct||q.correct>before.correct+1)return null;
        const ended=!next&&!!replayControl(d,deck),moved=!!next&&next.key!==card.key;
        const rect=next?.el.getBoundingClientRect(),holder=deck.querySelector('.deck__content')?.getBoundingClientRect();
        const returned=!!attempt.activated&&!!next&&next.key===card.key&&q.correct===before.correct&&!!holder&&Math.abs(rect.x+rect.width/2-holder.x-holder.width/2)<20&&Math.abs(rect.y+rect.height/2-holder.y-holder.height/2)<20;
        if(!moved&&!ended&&!returned&&q.correct!==q.total){stable=null;since=0;return null;}
        const sig=q.correct+'|'+(next?.key||'end')+'|'+returned;
        if(sig!==stable){stable=sig;since=Date.now();return null;}
        if(Date.now()-since<(q.correct>before.correct?40:1100))return null;
        return {correct:q.correct>before.correct,score:q,next:next?.text||null,ended,returned};
      },token,7000);
      if(!live())return;
      traceDrag('sorting_verification',{text:card.text,answer,before,outcome:outcome||null});
      if(!outcome){deckDiagnostic(d,deck,'sorting_unverified');throw Error('Не подтверждён результат переноса. Скачай журнал.');}
      if(outcome.returned){
        if(known?.answer===answer)memory.remove(card.key);
        failed.add(answer);rejected.set(card.key,failed);
        if(failed.size===labels.length){deckDiagnostic(d,deck,'sorting_all_rejected');throw Error('Все категории отклонены. Скачай журнал.');}
        await sleep(120);continue;
      }
      rejected.delete(card.key);
      // A card accepted after an earlier wrong attempt can advance without a point.
      // Retain that observation provisionally; the next clean pass must confirm it.
      const confidence=outcome.correct?'confirmed':'provisional';
      if(outcome.correct||known?.confidence!=='confirmed'){
        const persisted=memory.save(card.key,answer,confidence);
        traceDrag('sorting_memory_saved',{text:card.text,answer,confidence,persisted});
      }
      if(outcome.score.correct===outcome.score.total){traceDrag('deck_complete',outcome.score);await advanceAfterCorrect(d,deck,token);return;}
      if(outcome.ended){
        if(await replay())continue;
        throw Error('Сортировка: '+outcome.score.correct+'/'+outcome.score.total+'. Повтор недоступен или достигнут предел.');
      }
      await actionPause(25);
    }
    if(live())throw Error('Сортировка: достигнут предел действий.');
  }

  async function runDeck(d,deck,token){
    const score=await waitFor(()=>deckScore(deck),token,3000);
    if(token!==epoch||!running)return;
    if(!score){deckDiagnostic(d,deck,'score_missing');throw Error('Не распознан счётчик Cards Correct.');}
    const categories=await waitFor(()=>deckTargets(d,deck),token,2500);
    if(token!==epoch||!running)return;
    if(!categories){deckDiagnostic(d,deck,'categories_missing');throw Error('Не распознаны категории сортировки.');}
    const labels=[...categories.keys()];
    if(score.total===10&&setsEqual(labels,['true','false'])){await runBinaryDeck(d,deck,token);return;}
    if(score.total!==8||!setsEqual(labels,deckLabels)){await runAdaptiveDeck(d,deck,token,labels);return;}
    let replayed=false,transfers=0;
    async function replay(){
      if(replayed||token!==epoch||!running)return false;
      const buttons=Array.from(deck.querySelectorAll('button.restart-button')).filter(e=>enabled(e)&&norm(e.innerText||e.getAttribute('aria-label'))==='replay');
      if(buttons.length!==1||!click(buttons[0],d))return false;
      replayed=true;traceDrag('deck_replay',{});
      const reset=await waitFor(()=>{const q=deckScore(deck);return q?.correct===0&&activeDeckCard(d,deck);},token,5000);
      if(!reset)return false;
      await actionPause(250);return token===epoch&&running;
    }
    for(let n=0;n<20;n++){
      if(token!==epoch||!running)return;
      if(!deck.isConnected)throw Error('Карточки исчезли; остановка.');
      let score=deckScore(deck);
      if(!score){deckDiagnostic(d,deck,'score_missing');throw Error('Не распознан счётчик Cards Correct.');}
      if(score.correct===score.total){traceDrag('deck_complete',score);await advanceAfterCorrect(d,deck,token);return;}
      let card=activeDeckCard(d,deck);
      if(!card){
        const holder=deck.querySelector('.deck__cardholder')||deck;
        holder.scrollIntoView({block:'center',behavior:'instant'});
        card=await waitFor(()=>activeDeckCard(d,deck),token,2000);
      }
      if(!card){
        if(await replay())continue;
        deckDiagnostic(d,deck,'card_missing');throw Error('Не найдена активная карточка. Скачай журнал переноса.');
      }
      const answer=deckAnswers.get(card.key);
      if(!answer){traceDrag('deck_adaptive_fallback',{text:card.text,labels});await runAdaptiveDeck(d,deck,token,labels);return;}
      const targets=await waitFor(()=>deckTargets(d,deck),token,2500);
      if(token!==epoch||!running)return;
      if(!targets){deckDiagnostic(d,deck,'categories_missing');throw Error('Не распознаны все четыре категории. Скачай журнал переноса.');}
      const dst=targets.get(answer);
      msg.textContent='Карточки '+score.correct+'/'+score.total+' · '+answer;
      traceDrag('deck_card',{text:card.text,answer,score,targets:[...targets].map(([label,e])=>({label,className:String(e.className)}))});
      let attempt=null,advanced=null;
      for(let retry=0;retry<2;retry++){
        if(token!==epoch||!running)return;
        if(++transfers>32)throw Error('Достигнут предел переносов.');
        const ready=await waitFor(()=>{
          const live=activeDeckCard(d,deck),liveTargets=deckTargets(d,deck);
          const target=liveTargets?.get(answer);
          if(!live||live.key!==card.key||!target)return null;
          const r=target.getBoundingClientRect(),hit=d.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          // A previously accepted card may still be animating across the pile.
          if(!hit||!target.contains(hit))return null;
          return {live,liveTargets};
        },token,2200);
        if(!ready){traceDrag('deck_target_not_ready',{answer,card:card.text});break;}
        const {live,liveTargets}=ready;
        const mode=d.defaultView.PointerEvent&&(retry===0||attempt?.activated)?'pointer':'mouse';
        attempt=await drag(d,live.el,liveTargets.get(answer),token,mode,retry===0?true:'normal',true);
        if(!attempt.ok){
          traceDrag('deck_transfer_blocked',{reason:attempt.reason,activated:attempt.activated});
          if(attempt.reason==='cancelled')return;
          if(attempt.reason==='card_not_over_category'){deckDiagnostic(d,deck,attempt.reason);throw Error('Карточка не дошла до категории. Скачай журнал переноса.');}
          await actionPause(250);continue;
        }
        // Wait for both the score increment and the next card, not merely a changed sentence.
        advanced=await waitFor(()=>{
          const q=deckScore(deck),next=activeDeckCard(d,deck);
          if(q&&q.total===score.total&&q.correct===score.correct+1&&(q.correct===q.total||(next&&next.key!==card.key)))return q;
          return null;
        },token,3200);
        if(advanced)break;
        const now=deckScore(deck),next=activeDeckCard(d,deck);
        if(!now||now.correct!==score.correct||!next||next.key!==card.key)break;
        // Never repeat a drop that was visibly accepted/moved but failed score validation.
        if(attempt.activated)break;
      }
      if(token!==epoch||!running)return;
      traceDrag('deck_verification',{before:score,after:deckScore(deck),advanced:!!advanced,attempt,next:activeDeckCard(d,deck)?.text||null});
      if(!advanced){
        const now=deckScore(deck),next=activeDeckCard(d,deck);
        if(now&&now.correct===score.correct&&next&&next.key!==card.key&&!replayed&&await replay())continue;
        deckDiagnostic(d,deck,'score_not_confirmed');
        throw Error('Перенос или увеличение счётчика не подтверждены. Скачай журнал переноса.');
      }
      await actionPause(25);
    }
    throw Error('Достигнут предел карточек; остановка.');
  }

  function rootOf(d){
    const roots=Array.from(d.querySelectorAll('.quiz-card__main')).filter(b=>shown(b)&&(b.querySelector('.quiz-match,[role="radio"],[role="checkbox"]')||fillView(b))).filter(b=>{const r=b.getBoundingClientRect();return r.bottom>0&&r.top<d.defaultView.innerHeight;});
    const candidates=roots.filter(b=>(b.querySelector('.quiz-match')?result(b):choiceFeedback(b))!=='correct');
    const ranked=(candidates.length?candidates:roots).map(b=>{const r=b.getBoundingClientRect();return {b,dist:Math.abs(r.top+r.height/2-d.defaultView.innerHeight/2)};}).sort((a,b)=>a.dist-b.dist);
    return ranked[0]?.b||null;
  }
  function current(block){
    const v=RDCMatchReview.lists(block);
    if(!v||v.left.length!==v.right.length||v.left.length<2||v.left.length>16)return null;
    const words=v.words.map(norm),defs=v.definitions.map(norm);
    if(words.some(x=>!x)||defs.some(x=>!x)||new Set(words).size!==words.length||new Set(defs).size!==defs.length)return null;
    return {...v,words,defs,matched:v.left.map(e=>e.classList.contains('quiz-match__item--matched'))};
  }
  function semantic(v,d){
    const source=d.location.pathname.startsWith('/pluginfile.php/692801/mod_scorm/content/')?mockPairs:d.location.pathname.startsWith('/pluginfile.php/692806/mod_scorm/content/')?[[["propose","We ... delivering the order at our expense."],["in advance","I will appreciate having all the necessary delivery information ... ."],["complain","I have to ... about bad quality of the phone cases we ordered."],["attached the invoice","I have ... in a PDF file."],["allow us","Would you ... to deposit on arrival?"],["to attend","Unfortunately, I am able ... only the opening session of the conference."],["received","I’d like to draw your attention to the fact that we haven't ... our order yet."],["invoicing","Do you mind ... us for those 40 office chairs, we want to order."],["arrange a meeting","I need to ... with the team lead for the next week."]]]:[];
    const exact=source.filter(p=>setsEqual(v.words,p.map(x=>norm(x[0])))&&setsEqual(v.defs,p.map(x=>norm(x[1]))));
    if(exact.length!==1)return null;
    return v.defs.map(def=>norm(exact[0].find(x=>norm(x[1])===def)[0]));
  }
  function result(block){
    const match=block.querySelector('.quiz-match');if(!match?.classList.contains('quiz-match--completed'))return null;
    const labels=Array.from(block.querySelectorAll('.quiz-card__feedback--active .quiz-card__feedback-label')).filter(shown).map(e=>norm(e.innerText));
    if(labels.length===1&&['correct','incorrect'].includes(labels[0]))return labels[0];
    return null;
  }
  const enabled=e=>shown(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!/--disabled\b/.test(e.getAttribute('class')||'');
  function buttonIn(block,label){
    const selector=label==='take again'?'button.block-knowledge__retake--active':'button.quiz-card__button';
    const b=Array.from(block.querySelectorAll(selector)).filter(e=>e.closest('.quiz-card__main')===block&&enabled(e)&&norm(e.innerText||e.getAttribute('aria-label'))===label);
    return b.length===1?b[0]:null;
  }
  function click(e,d){
    if(!enabled(e))return false;
    e.scrollIntoView({block:'center',behavior:'instant'});
    const r=e.getBoundingClientRect(),hit=d.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    if(!hit||!e.contains(hit))return false;e.click();return true;
  }
  const navigationSelector='button.continue-btn,button.scenario-block__text__continue,button.scenario-block__dialogue__button';
  function navigationLabel(b){return norm(b.innerText||b.getAttribute('aria-label'));}
  function isNavigation(b){
    if(!b||!b.isConnected||!enabled(b)||!b.matches(navigationSelector))return false;
    const label=navigationLabel(b);
    if(b.matches('button.scenario-block__text__continue,button.scenario-block__dialogue__button'))return label==='continue';
    return ['continue','next exercise','check yourself','next sentence','next sentences','last sentence','last irregular verbs','next group of words','check yourself if you remember all','next check'].includes(label)||/^next sentence \(\d+ from \d+\)$/.test(label);
  }
  function sectionItem(node){
    const section=node.closest('main section');
    if(!section)return null;
    let item=node;
    while(item.parentElement&&item.parentElement!==section)item=item.parentElement;
    return item.parentElement===section?item:null;
  }
  function completedExercise(block){
    if(!block?.isConnected)return false;
    if(block.matches('.deck')){const q=deckScore(block);return !!q&&q.correct===q.total;}
    return (block.querySelector('.quiz-match')?result(block):choiceFeedback(block))==='correct';
  }
  function nextExerciseButton(block){
    const item=sectionItem(block),following=item?.nextElementSibling;
    if(!following||following.querySelector('.quiz-card__main,.deck,.scenario-block__response'))return null;
    const all=Array.from(following.querySelectorAll('button.continue-btn')).filter(isNavigation);
    return all.length===1?all[0]:null;
  }
  async function advanceAfterCorrect(d,block,token){
    msg.textContent='Correct — ищу кнопку перехода…';
    const until=Date.now()+(flowOn?240:4000);
    while(token===epoch&&running&&completedExercise(block)&&Date.now()<until){
      const b=nextExerciseButton(block);
      if(b){
        const label=navigationLabel(b),signature=navigationSignature(b);
        if(click(b,d)){
          navVisited.set(b,signature);navLastAt=Date.now();flowCompleted.add(block);
          if(!flowOn&&!autoContinue)setAutoContinue(true);
          traceDrag('next_exercise_clicked',{label,className:b.className});
          msg.textContent='Correct — кнопка перехода нажата.';
          return true;
        }
      }
      await actionPause(25);
    }
    if(token===epoch&&running){
      traceDrag('next_exercise_unavailable',{correct:completedExercise(block)});
      if(completedExercise(block)&&!flowOn&&!autoContinue)setAutoContinue(true);
      msg.textContent='Correct — упражнение выполнено. Следующая кнопка не найдена или недоступна.';
    }
    return false;
  }
  let autoContinue=false,navBusy=false,navLastAt=0,navCount=0,navVisited=new WeakMap();
  let flowOn=false,flowBusy=false,flowEpoch=0,flowCount=0,flowIdle=0,flowScrolls=0,flowDoc=null,flowSection=null,flowCompleted=new WeakSet(),flowFlashSeen=new WeakSet();
  function navigationSignature(b){return navigationLabel(b)+'|'+norm(sectionItem(b)?.innerText||b.parentElement?.innerText||'').slice(0,3000);}
  function setAutoContinue(on){
    autoContinue=!!on;navCount=0;
    navToggle.textContent='Авто CONTINUE: '+(autoContinue?'ВКЛ':'ВЫКЛ');
    navToggle.setAttribute('aria-pressed',String(autoContinue));
    if(autoContinue)msg.textContent='Авто CONTINUE включено. Остановка перед вопросами.';
  }
  function inViewport(d,e){
    if(!shown(e))return false;
    const r=e.getBoundingClientRect();
    return r.width>0&&r.height>0&&r.bottom>0&&r.top<d.defaultView.innerHeight&&r.right>0&&r.left<d.defaultView.innerWidth;
  }
  function hasUnfinishedBefore(d,b){
    const item=sectionItem(b),section=item?.parentElement;
    if(!section)return true;
    const blocks=Array.from(section.querySelectorAll('.quiz-card__main,.deck')).filter(e=>inViewport(d,e)&&!completedExercise(e));
    if(blocks.some(e=>e.compareDocumentPosition(b)&4))return true;
    const options=Array.from(item.querySelectorAll('.scenario-block__response')).filter(e=>inViewport(d,e)&&enabled(e)&&!e.classList.contains('scenario-block__response--selected')&&e.getAttribute('aria-selected')!=='true');
    return options.length>0;
  }
  async function autoContinueTick(){
    if(flowOn||!autoContinue||running||navBusy||document.hidden||Date.now()-navLastAt<scaled(350))return;
    const frames=docs().filter(allowed);
    if(frames.length!==1)return;
    try{const gate=JSON.parse(localStorage.getItem('rdc-english-batch-gate-v1')||'null');if(gate?.until>Date.now())return;}catch{}
    const d=frames[0];if(d.hidden)return;
    const candidates=Array.from(d.querySelectorAll('main '+navigationSelector.split(',').join(',main '))).filter(b=>isNavigation(b)&&inViewport(d,b)&&!hasUnfinishedBefore(d,b)&&navVisited.get(b)!==navigationSignature(b));
    candidates.sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top);
    const b=candidates[0];if(!b)return;
    if(navCount>=60){setAutoContinue(false);msg.textContent='Авто CONTINUE: достигнут предел переходов.';return;}
    navBusy=true;
    try{
      if(!autoContinue||running||!isNavigation(b)||hasUnfinishedBefore(d,b))return;
      const label=navigationLabel(b),signature=navigationSignature(b);
      if(click(b,d)){
        navVisited.set(b,signature);navLastAt=Date.now();navCount++;
        traceDrag('auto_continue_clicked',{label,className:b.className,count:navCount});
        msg.textContent='Авто CONTINUE · '+label+' · '+navCount;
      }
    }finally{navBusy=false;}
  }
  async function clickRetake(d,block,token){
    msg.textContent='Ожидаю активную TAKE AGAIN…';
    const until=Date.now()+6500;
    let last=null;
    while(token===epoch&&running&&Date.now()<until){
      const e=buttonIn(block,'take again');
      if(e){
        if(click(e,d)){traceDrag('retake_clicked',{className:e.className});return true;}
        last='covered';
      }else last='not_active_or_ambiguous';
      await sleep(100);
    }
    traceDrag('retake_unavailable',{reason:last,buttons:Array.from(block.querySelectorAll('button')).map(e=>({label:norm(e.innerText),className:e.className,visible:shown(e),disabled:e.disabled,ariaDisabled:e.getAttribute('aria-disabled')}))});
    return false;
  }
  let running=false,epoch=0;
  const panel=document.createElement('div');panel.id='rdc-english-match-assist';panel.style.cssText='position:fixed;left:8px;top:80px;z-index:2147483647;background:#142236;color:white;padding:8px;border-radius:6px;max-width:320px;font:12px/1.4 Arial;display:none';
  const msg=document.createElement('div');msg.style.whiteSpace='pre-wrap';
  function btn(t,fn){const b=document.createElement('button');b.type='button';b.textContent=t;b.style.cssText='padding:5px;margin:2px;cursor:pointer';b.onclick=fn;return b;}
  const go=btn('Пройти открытое упражнение',()=>{if(!flowOn)start();}),stop=btn('Стоп',()=>{setFlow(false);epoch++;running=false;go.disabled=false;setAutoContinue(false);msg.textContent='Остановлено.';});
  const navToggle=btn('Авто CONTINUE: ВЫКЛ',()=>setAutoContinue(!autoContinue));
  navToggle.setAttribute('aria-pressed','false');
  const flowToggle=btn('Поток: ВЫКЛ',()=>{if(flowOn){stop.click();}else if(!running&&!flowBusy){setFlow(true);}});
  flowToggle.setAttribute('aria-pressed','false');
  const speedBox=document.createElement('label');
  speedBox.style.cssText='display:flex;align-items:center;gap:8px;margin:6px 2px;white-space:nowrap';
  const speedLabel=document.createElement('span');
  const speedSlider=document.createElement('input');
  speedSlider.type='range';speedSlider.min='10';speedSlider.max='100';speedSlider.step='5';speedSlider.value=String(flowSpeed);
  speedSlider.setAttribute('aria-label','Скорость потока');speedSlider.style.cssText='min-width:90px;max-width:145px;flex:1;cursor:pointer;accent-color:#70b4ff';
  const refreshSpeed=()=>{speedLabel.textContent='Скорость: '+flowSpeed+'%';speedSlider.title=flowSpeed===100?'Максимальная скорость':flowSpeed<=30?'Медленный режим':'Регулируемая скорость';};
  speedSlider.addEventListener('input',()=>{
    flowSpeed=speedValue(speedSlider.value);refreshSpeed();
    try{localStorage.setItem(SPEED_KEY,String(flowSpeed));}catch{}
    traceDrag('speed_changed',{speed:flowSpeed});
  });
  speedBox.append(speedLabel,speedSlider);refreshSpeed();
  panel.append(go,stop,navToggle,flowToggle,speedBox,msg);document.body.append(panel);
  const dragLog=[];
  function traceDrag(kind,data={}){dragLog.push({at:new Date().toISOString(),kind,...data});if(dragLog.length>3000)dragLog.shift();}
  const logBtn=btn('Журнал переноса',()=>{
    const blob=new Blob([JSON.stringify({schema:'rdc-match-drag-v1',version:'1.5.94',speed:flowSpeed,player:{a:u.searchParams.get('a'),scoid:u.searchParams.get('scoid')},events:dragLog},null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='RDC_Match_Drag_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000);
  });panel.insertBefore(logBtn,msg);
  async function drag(d,from,to,token,mode='mouse',fast=false,category=false){
    const turbo=fast===true&&mode==='pointer',quick=!!fast;
    const dragSpeed=flowSpeed,pace=ms=>sleep(scaled(ms,dragSpeed));
    const w=d.defaultView,alive=()=>token===epoch&&running&&from.isConnected&&to.isConnected;
    const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};};
    const scrollParents=[];
    for(let n=from.parentElement;n;n=n.parentElement){const c=w.getComputedStyle(n);if(/auto|scroll|overlay/.test(c.overflowY)&&n.scrollHeight>n.clientHeight+5&&n.contains(to))scrollParents.push(n);}
    if(d.scrollingElement&&!scrollParents.includes(d.scrollingElement))scrollParents.push(d.scrollingElement);
    const geometry=()=>{
      const A=from.getBoundingClientRect(),B=to.getBoundingClientRect();
      const x=category?A.x+A.width/2:A.x+Math.min(A.width*.24,75),y=A.y+A.height/2,Y=B.y+B.height/2;
      const X=category?B.x+B.width/2:Math.min(w.innerWidth-6,Math.max(x+32,B.left+Math.min(40,B.width*.15)));
      const inView=[x,y,X,Y].every(Number.isFinite)&&x>=0&&X>=0&&y>=0&&Y>=0&&x<w.innerWidth&&X<w.innerWidth&&y<w.innerHeight&&Y<w.innerHeight;
      const hit=inView?d.elementFromPoint(x,y):null,dest=inView?d.elementFromPoint(X,Y):null;
      return {A,B,x,y,X,Y,hit,dest,inView,ok:!!(hit&&from.contains(hit)&&dest&&to.contains(dest))};
    };
    if(!turbo)await pace(quick?30:100);
    if(dragSpeed<100)await sleep(Math.min(450,Math.round((100-dragSpeed)*4)));
    let g=geometry();
    // Never interact through a navigation overlay: scroll the real exercise until both hit tests succeed.
    if(!g.ok){
      for(const parent of scrollParents){
        if(!alive())return {ok:false,reason:'cancelled'};
        const before=parent.scrollTop;
        const pr=parent===d.scrollingElement?{top:0,bottom:w.innerHeight}:parent.getBoundingClientRect();
        const top=Math.max(0,pr.top),bottom=Math.min(w.innerHeight,pr.bottom);
        if(bottom-top<100)continue;
        const middle=(g.y+g.Y)/2,desired=(top+bottom)/2;
        parent.scrollTo({top:parent.scrollTop+middle-desired,behavior:'instant'});
        await pace(turbo?45:180);
        g=geometry();
        if(turbo&&!g.ok){await pace(135);g=geometry();}
        traceDrag('reposition',{before,after:parent.scrollTop,sourceY:g.y,targetY:g.Y,sourceHit:g.hit?.className,destinationHit:g.dest?.className,ok:g.ok});
        if(g.ok)break;
      }
    }
    if(!g.ok){
      // A retry can find the widget once the retake/scroll animation has settled.
      await pace(300);
      g=geometry();
    }
    if(!alive())return {ok:false,reason:'cancelled'};
    if(g.ok){
      const initialY=g.B.top;
      await sleep(70);
      g=geometry();
      if(!g.ok||Math.abs(g.B.top-initialY)>12){
        traceDrag('drag_layout_unstable',{before:initialY,after:g.B.top});
        return {ok:false,reason:'outside_viewport'};
      }
    }
    const {A,B,x,y,X,Y,hit,dest}=g;
    traceDrag('begin',{mode,speed:dragSpeed,word:from.innerText,target:to.innerText,from:rect(from),to:rect(to),start:[x,y],end:[X,Y],hit:hit?.getAttribute('class'),destination:dest?.getAttribute('class')});
    if(!g.ok)return {ok:false,reason:g.inView?'covered':'outside_viewport'};
    let cx=x,cy=y,pressed=false,activated=false;
    const liveClass=()=>from.getAttribute('class')||'';
    const moving=()=>/draggable--dragging\b|playing-card--moving\b/.test(liveClass())||from.closest('li')?.classList.contains('dragging')||Math.abs(from.getBoundingClientRect().x-A.x)>8||(category&&Math.abs(from.getBoundingClientRect().y-A.y)>8);
    const fire=(target,type,mx,my,buttons)=>{
      const init={bubbles:true,cancelable:true,composed:true,view:w,clientX:mx,clientY:my,screenX:(w.screenX||0)+mx,screenY:(w.screenY||0)+my,button:type.endsWith('move')?-1:0,buttons};
      if(mode==='pointer')target.dispatchEvent(new w.PointerEvent(type,{...init,pointerId:1,pointerType:'mouse',isPrimary:true,pressure:buttons?0.5:0}));
      else target.dispatchEvent(new w.MouseEvent(type,{...init,button:0}));
    };
    const types=mode==='pointer'?['pointerdown','pointermove','pointerup']:['mousedown','mousemove','mouseup'];
    // Restrict the input guard to the active category drag in this lesson iframe.
    // Real cursor movements can otherwise overwrite the synthetic drag coordinates.
    let intercepted=0,manualAbort=false;
    const guard=e=>{
      if(!pressed||!e.isTrusted)return;
      if(e.type==='pointerdown'||e.type==='mousedown'){manualAbort=true;return;}
      if(intercepted<6)traceDrag('real_cursor_during_drag',{type:e.type,point:[e.clientX,e.clientY],buttons:e.buttons});
      intercepted++;
      e.stopImmediatePropagation();
    };
    const guarded=['pointermove','mousemove','pointerup','mouseup','pointerdown','mousedown'];
    const anchor=()=>hit.isConnected?hit:(from.isConnected?from:d);
    const center=()=>{const r=from.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];};
    const atDestination=()=>{
      if(!from.isConnected||!to.isConnected)return false;
      const [a,b]=center(),q=to.getBoundingClientRect();
      return a>=q.left+8&&a<=q.right-8&&b>=q.top+8&&b<=q.bottom-8&&a>=0&&a<w.innerWidth&&b>=0&&b<w.innerHeight&&q.bottom>0&&q.top<w.innerHeight;
    };
    for(const type of guarded)w.addEventListener(type,guard,true);
    let aligned=false;
    try{
      pressed=true;fire(hit,types[0],x,y,1);await pace(turbo?12:quick?45:100);
      const steps=turbo?(category?6:4):quick?12:24;
      for(let i=1;i<=steps;i++){
        if(!alive()||manualAbort)return {ok:false,reason:'cancelled'};
        cx=x+(X-x)*i/steps;cy=y+(Y-y)*i/steps;
        fire(category?anchor():(d.elementFromPoint(cx,cy)||d),types[1],cx,cy,1);
        await pace(turbo?8:quick?18:24);
        if(moving())activated=true;
        if(i===Math.ceil(steps/3)||i===steps)traceDrag('move',{mode,step:i,point:[cx,cy],className:liveClass(),rect:rect(from),activated});
      }
      await pace(turbo?(category?22:16):quick?65:150);
      if(moving())activated=true;
      if(turbo&&!activated){
        // Slow the same held gesture down before releasing: no new drop or answer trial.
        for(let i=1;i<=4&&!activated;i++){
          if(!alive()||manualAbort)return {ok:false,reason:'cancelled'};
          fire(category?anchor():(d.elementFromPoint(X,Y)||d),types[1],X,Y,1);
          await pace(35);if(moving())activated=true;
        }
      }
      if(category){
        // Re-anchor the final move if animation or real cursor motion displaced the card.
        for(let i=0;i<4;i++){
          if(!alive()||manualAbort)return {ok:false,reason:'cancelled'};
          fire(anchor(),types[1],X,Y,1);
          await pace(turbo?12:45);
          aligned=atDestination();
          traceDrag('deck_final_alignment',{try:i+1,center:center(),target:[X,Y],aligned,intercepted});
          if(aligned)break;
        }
        if(!aligned)return {ok:false,reason:'card_not_over_category',activated};
        if(!alive()||manualAbort)return {ok:false,reason:'cancelled'};
      }
      if(!category){
        // Position can drift during layout/scroll changes. A successful pointer
        // move is not sufficient: check the real draggable rectangle.
        aligned=activated&&atDestination();
        for(let i=0;i<4&&!aligned&&activated;i++){
          if(!alive()||manualAbort)return {ok:false,reason:'cancelled'};
          const [a,b]=center(),q=to.getBoundingClientRect();
          if(q.bottom<=0||q.top>=w.innerHeight||Math.abs(q.top-B.top)>100){
            traceDrag('drag_target_shifted',{before:B.top,after:q.top});
            return {ok:false,reason:'card_not_over_target',activated};
          }
          const clamp=(v,max)=>Math.max(3,Math.min(max-4,v));
          cx=clamp(cx+q.x+q.width/2-a,w.innerWidth);
          cy=clamp(cy+q.y+q.height/2-b,w.innerHeight);
          fire(anchor(),types[1],cx,cy,1);
          await pace(turbo?16:45);
          aligned=atDestination();
          traceDrag('match_final_alignment',{try:i+1,center:center(),target:rect(to),pointer:[cx,cy],aligned});
        }
        if(!alive()||manualAbort)return {ok:false,reason:'cancelled'};
        if(!aligned)return {ok:false,reason:'card_not_over_target',activated};
      }
      return {ok:true,activated};
    }finally{
      try{
        if(pressed){
          // Release at the verified destination, or return to the source before ending
          // an unverified category drag. Never keep a synthetic drag held.
          if(!aligned&&from.isConnected){cx=x;cy=y;fire(anchor(),types[1],cx,cy,1);}
          const corrected=!category&&(Math.abs(cx-X)>1||Math.abs(cy-Y)>1);
          fire(category||corrected||!aligned?anchor():(d.elementFromPoint(cx,cy)||d),types[2],cx,cy,0);
          traceDrag('release',{mode,activated,point:[cx,cy],className:liveClass(),rect:rect(from),category,aligned,intercepted,manualAbort});
        }
      }finally{for(const type of guarded)w.removeEventListener(type,guard,true);}
    }
  }
  async function waitFor(fn,token,ms=4500){
    const end=Date.now()+budgetMs(ms);while(token===epoch&&running&&Date.now()<end){const v=fn();if(v)return v;await sleep(35);}return null;
  }
  function choiceFeedback(block){
    const labels=Array.from(block.querySelectorAll('.quiz-card__feedback--active .quiz-card__feedback-label,.quiz-card__feedback--active .quiz-card__feedback-icon,.quiz-card__feedback--active')).filter(shown);
    const t=labels.map(e=>norm(e.innerText)).join(' ');
    if(/\bincorrect\b/.test(t))return 'incorrect';if(/\bcorrect\b/.test(t))return 'correct';return null;
  }
  // Rise fill-in-the-blank practice: use only visible, card-local feedback.
  const fillSelector='input:not([type]),input[type="text"],input[type="search"],textarea';
  function fillView(block){
    if(!block?.isConnected||!block.querySelector('.quiz-fill__options,.quiz-fill,[class*="quiz-fill__"]')||block.querySelector('.quiz-match,[role="radio"],[role="checkbox"]'))return null;
    const fields=Array.from(block.querySelectorAll(fillSelector)).filter(e=>shown(e)&&e.closest('.quiz-card__main')===block);
    if(fields.length!==1)return null;
    const prompt=norm((block.innerText||'').split(/\bAcceptable responses\s*:|\bSUBMIT\b|\bTAKE AGAIN\b/i)[0]);
    if(!prompt)return null;
    return {field:fields[0],prompt};
  }
  function fillAnswer(block,v){
    const hints=Array.from(block.querySelectorAll('.quiz-fill__options--visible')).filter(e=>shown(e)&&e.closest('.quiz-card__main')===block);
    if(hints.length!==1)return null;
    const raw=(hints[0].innerText||'').trim();
    const m=raw.match(/^Acceptable responses\s*:\s*([\s\S]+)$/i);
    if(!m)return null;
    const body=m[1].trim();
    // In word-order exercises an alternative must contain exactly the given words.
    // This also avoids treating a comma inside a sentence as an answer separator.
    const bag=t=>(t.toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)||[]).map(x=>x.replace(/’/g,"'")).sort().join('|');
    const order=v.prompt.match(/put the words in the correct order[^.?!]*[.?!]\s*(.+)$/i);
    if(order&&order[1].includes('/')){
      const expected=bag(order[1]);
      const pieces=body.split(/,\s*/);
      for(let i=0;i<pieces.length;i++){
        for(let j=i+1;j<=pieces.length;j++){
          const a=pieces.slice(i,j).join(', ').trim();
          if(a&&bag(a)===expected)return a;
        }
      }
      return null;
    }
    // Other single-field exercises: a single unambiguous response, or explicit
    // sentence-ending punctuation followed by the next alternative.
    if(!body.includes(','))return body;
    const first=body.match(/^(.+?[.!?]),\s+/);
    return first?first[1].trim():null;
  }
  function fillState(d,block,prompt){
    const q=fillView(block);
    return {samePrompt:q?.prompt===prompt,actualPrompt:q?.prompt||null,feedback:choiceFeedback(block),field:q?{value:q.field.value,disabled:q.field.disabled,readOnly:q.field.readOnly,visible:shown(q.field),className:q.field.className,focused:d.activeElement===q.field}:null,buttons:Array.from(block.querySelectorAll('button')).map(b=>{const r=b.getBoundingClientRect();const hit=d.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {label:(b.innerText||b.getAttribute('aria-label')||'').trim(),className:b.className,visible:shown(b),disabled:b.disabled,ariaDisabled:b.getAttribute('aria-disabled'),rect:{x:r.x,y:r.y,w:r.width,h:r.height},hit:hit?.className||null};})};
  }
  function writeFill(d,field,value,mode=0){
    if(!enabled(field)||field.readOnly||!field.isConnected)return false;
    field.scrollIntoView({block:'center',behavior:'instant'});
    const w=d.defaultView,p=field.tagName==='TEXTAREA'?w.HTMLTextAreaElement.prototype:w.HTMLInputElement.prototype;
    const setter=Object.getOwnPropertyDescriptor(p,'value')?.set;
    if(!setter)return false;
    field.focus({preventScroll:true});
    const input=(data,type)=>{try{field.dispatchEvent(new w.InputEvent('input',{bubbles:true,composed:true,inputType:type,data}));}catch{field.dispatchEvent(new w.Event('input',{bubbles:true,composed:true}));}};
    if(mode===1){
      field.select?.();
      setter.call(field,'');input(null,'deleteContentBackward');
      if(!field.isConnected)return false;
    }
    if(mode===2){
      field.select?.();
      try{if(d.execCommand('insertText',false,value)&&field.value===value){field.dispatchEvent(new w.Event('change',{bubbles:true}));field.blur();return true;}}catch{}
    }
    setter.call(field,value);input(value,'insertText');
    if(field.isConnected){
      field.dispatchEvent(new w.Event('change',{bubbles:true}));
      if(mode)field.blur();
    }
    return true;
  }
  async function runFill(d,block,token){
    let v=fillView(block);
    if(!v)throw Error('Не распознано одиночное текстовое поле.');
    const prompt=v.prompt,live=()=>token===epoch&&running&&block.isConnected;
    const view=()=>{const q=fillView(block);return q&&q.prompt===prompt?q:null;};
    const feedback=()=>choiceFeedback(block);
    if(feedback()==='correct'){await advanceAfterCorrect(d,block,token);return;}
    const submitValue=async value=>{
      if(!live())return null;
      let submitted=false;
      for(let mode=0;mode<3&&!submitted;mode++){
        const q=view();if(!q||feedback())throw Error('Текстовое упражнение изменилось.');
        if(!writeFill(d,q.field,value,mode))throw Error('Поле ввода недоступно.');
        traceDrag('fill_input',{mode,...fillState(d,block,prompt)});
        const deadline=Date.now()+(mode===0?950:1600);
        while(live()&&Date.now()<deadline){
          const z=view();
          if(feedback())throw Error('Состояние проверки изменилось до отправки.');
          const submit=z&&z.field.value===value&&buttonIn(block,'submit');
          if(submit&&click(submit,d)){submitted=true;traceDrag('fill_submit_clicked',{mode,...fillState(d,block,prompt)});break;}
          await sleep(50);
        }
        if(!submitted&&live())traceDrag('fill_submit_wait_failed',{mode,...fillState(d,block,prompt)});
      }
      if(!live())return null;
      if(!submitted)throw Error('SUBMIT текстового ответа недоступна. Скачай журнал переноса.');
      return await waitFor(()=>live()&&feedback(),token,6000);
    };
    let outcome=feedback();
    if(!outcome){
      // Exactly one initial attempt, only in the already allowed English player.
      // Preserve an answer the learner has entered; otherwise use a short probe.
      const attempt=v.field.value.trim()?v.field.value:'a';
      outcome=await submitValue(attempt);
      traceDrag('fill_initial_outcome',{outcome,prompt});
      if(outcome==='correct'){await advanceAfterCorrect(d,block,token);return;}
    }
    if(!live())return;
    if(outcome!=='incorrect')throw Error('Сайт не подтвердил проверку текстового ответа.');
    const answer=await waitFor(()=>{const q=view();return q&&fillAnswer(block,q);},token,3500);
    if(!answer||!live())throw Error('Нет однозначной видимой подсказки Acceptable responses.');
    traceDrag('fill_review',{prompt,answer});
    if(!await clickRetake(d,block,token))throw Error('TAKE AGAIN текстового упражнения недоступна.');
    const ready=await waitFor(()=>{const q=view();return q&&!feedback()&&!block.querySelector('.block-knowledge__retake--active')&&enabled(q.field)&&!q.field.readOnly&&q;},token,6500);
    if(!ready||!live())throw Error('Повтор текстового упражнения не подтверждён.');
    await sleep(150);
    if(!live())return;
    traceDrag('fill_retake_ready',fillState(d,block,prompt));
    const final=await submitValue(answer);
    traceDrag('fill_final_outcome',{outcome:final,prompt});
    if(final==='correct'){await advanceAfterCorrect(d,block,token);return;}
    throw Error('Текстовый ответ не подтверждён. Автоматический повтор остановлен.');
  }
  function choiceName(value){
    return norm(value).replace(/\s*(?:correctly|incorrectly)\s+(?:unselected|selected)\s*$/i,'').trim();
  }
  function choicePrompt(value){
    return norm(value).replace(/^[cс]hoose the correct (?:answer|option)[.!:]?\s*/i,'').trim();
  }
  function choiceView(block){
    const nodes=Array.from(block.querySelectorAll('[role="radio"]')).filter(shown);
    if(nodes.length<2||nodes.length>20||block.querySelector('[role="checkbox"]'))return null;
    const names=nodes.map(e=>choiceName((e.closest('.quiz-multiple-choice-option-wrap')||e).innerText));
    if(names.some(n=>!n)||new Set(names).size!==names.length)return null;
    const title=choicePrompt(block.querySelector('.quiz-card__title')?.innerText);
    const raw=norm(block.innerText);
    const first=raw.indexOf(names[0]);
    const prefix=first>0?choicePrompt(raw.slice(0,first)):'';
    // Prefer the actual title; accept the visible pre-option text only when
    // it identifies exactly one known question with this complete option set.
    const candidates=[...new Set([title,prefix].filter(Boolean))];
    const exact=candidates.filter(p=>choiceSpecs.some(s=>choicePrompt(s.prompt)===p&&setsEqual(s.options.map(choiceName),names)));
    const prompt=exact.length===1?exact[0]:title||prefix;
    if(!prompt||exact.length>1)return null;
    return {nodes,names,prompt,title,prefix};
  }
  function knownChoices(d,v){
    if(!v)return [];
    const pkg=d.location.pathname.match(/^\/pluginfile\.php\/(\d+)\/mod_scorm\/content\//)?.[1];
    return choiceSpecs.filter(s=>s.pkg===pkg&&choicePrompt(s.prompt)===v.prompt&&setsEqual(s.options.map(choiceName),v.names));
  }
  function choiceDiagnostic(d,block,v){
    return {path:d.location.pathname,prompt:v?.prompt||null,title:v?.title||null,prefix:v?.prefix||null,names:v?.names||null,feedback:choiceFeedback(block),radios:Array.from(block.querySelectorAll('[role="radio"]')).map(e=>({label:(e.closest('.quiz-multiple-choice-option-wrap')||e).innerText,className:e.className,visible:shown(e),checked:e.getAttribute('aria-checked'),disabled:e.getAttribute('aria-disabled')}))};
  }
  function choicePractice(d,block,v){
    if(!v||!practiceFrame(d)||!block.closest('main section'))return false;
    const groups=[...new Set(v.nodes.map(e=>e.closest('[role="radiogroup"]')))];
    return groups.length===1&&!!groups[0]&&groups[0].closest('.quiz-card__main')===block&&v.nodes.every(e=>e.closest('.quiz-card__main')===block&&e.closest('.quiz-multiple-choice-option-wrap')&&e.closest('[role="radiogroup"]')===groups[0])&&
      Array.from(block.querySelectorAll('button.quiz-card__button')).some(b=>b.closest('.quiz-card__main')===block&&navigationLabel(b)==='submit');
  }
  function choiceReview(v){
    if(!v)return null;
    const marks=v.nodes.map(e=>{
      const w=e.closest('.quiz-multiple-choice-option-wrap')||e;
      if(!w.classList.contains('quiz-multiple-choice-option-wrap--complete'))return '';
      const label=norm(w.innerText);
      const m=label.match(/\b(correctly|incorrectly)\s+(unselected|selected)\s*$/);
      return m?m[1]+' '+m[2]:'';
    });
    if(marks.some(x=>!x))return null;
    const correct=marks.map((x,i)=>({x,i})).filter(({x})=>x==='correctly selected'||x==='incorrectly unselected');
    const selected=marks.filter(x=>x.endsWith(' selected'));
    return correct.length===1&&selected.length===1?v.names[correct[0].i]:null;
  }
  function reachablePoint(d,e){
    const r=e.getBoundingClientRect(),w=d.defaultView;
    const left=Math.max(1,r.left),right=Math.min(w.innerWidth-1,r.right),top=Math.max(1,r.top),bottom=Math.min(w.innerHeight-1,r.bottom);
    if(right-left<2||bottom-top<2)return null;
    // A sticky heading or transition can cover the centre but leave the actual
    // option exposed elsewhere. Never click an unrelated overlay.
    for(const [fx,fy] of [[.5,.5],[.18,.5],[.82,.5],[.5,.25],[.5,.75],[.18,.25],[.82,.75]]){
      const x=left+(right-left)*fx,y=top+(bottom-top)*fy,hit=d.elementFromPoint(x,y);
      if(hit&&e.contains(hit))return {x,y,hit};
    }
    return null;
  }
  async function clickChoiceReady(d,find,live,kind,ms=3000){
    const until=Date.now()+budgetMs(ms);let lastScroll=-Infinity,last=null,attempts=0;
    while(live()&&Date.now()<until){
      const e=find();
      if(e&&enabled(e)){
        let p=reachablePoint(d,e);
        if(!p&&Date.now()-lastScroll>=180){
          e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
          lastScroll=Date.now();attempts++;
          p=reachablePoint(d,e);
        }
        if(p&&live()&&find()===e&&enabled(e)){
          if(flowSpeed<100){await actionPause(45);if(!live()||find()!==e||!enabled(e)||!reachablePoint(d,e))continue;}
          e.click();traceDrag('choice_click_ready',{control:kind,attempts,point:[p.x,p.y]});return true;
        }
        const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=d.elementFromPoint(x,y);
        last={rect:{x:r.x,y:r.y,w:r.width,h:r.height},hit:hit?{tag:hit.tagName,className:String(hit.className||''),id:hit.id||''}:null,viewport:[d.defaultView.innerWidth,d.defaultView.innerHeight]};
      }
      await sleep(35);
    }
    traceDrag('choice_click_blocked',{control:kind,attempts,...last});
    return false;
  }
  async function runChoice(d,block,token){
    let v=choiceView(block);
    if(!v)throw Error('Не распознано задание с одним вариантом ответа.');
    const specs=knownChoices(d,v),generic=choicePractice(d,block,v);
    traceDrag('choice_recognized',{...choiceDiagnostic(d,block,v),matches:specs.length,generic});
    if(choiceFeedback(block)==='correct'){await advanceAfterCorrect(d,block,token);return;}
    if(specs.length>1||(!specs.length&&!generic)){msg.textContent='Нет подтверждённого ответа для этого вопроса.';return;}
    const prompt=v.prompt,names=v.names.slice(),live=()=>token===epoch&&running&&block.isConnected;
    const view=()=>{const q=choiceView(block);return q&&q.prompt===prompt&&setsEqual(q.names,names)?q:null;};
    let expected=specs.length===1?choiceName(specs[0].answer):null;
    const retry=async()=>{
      if(!live()||!await clickRetake(d,block,token))throw Error('TAKE AGAIN недоступна.');
      let stableSince=0;
      const q=await waitFor(()=>{
        const z=view(),ready=z&&!choiceFeedback(block)&&z.nodes.every(enabled)&&!block.querySelector('.block-knowledge__retake--active')&&z.nodes.every(n=>n.getAttribute('aria-checked')!=='true');
        if(!ready){stableSince=0;return null;}
        if(!stableSince)stableSince=Date.now();
        return Date.now()-stableSince>=650?z:null;
      },token,8000);
      if(!q)throw Error('Повтор не подтверждён.');
      return q;
    };
    const learn=async()=>{
      const answer=await waitFor(()=>choiceReview(view()),token,2500);
      traceDrag('choice_review',{answer, ...choiceDiagnostic(d,block,view())});
      if(!answer)throw Error('Нет однозначной видимой подсказки для одного ответа.');
      if(expected&&expected!==answer)traceDrag('choice_hint_corrected',{previous:expected,observed:answer,prompt});
      expected=answer;
    };
    let retaken=false;
    if(choiceFeedback(block)==='incorrect'){
      retaken=true;
      if(generic)await learn();else if(!expected)throw Error('Нет известного ответа для повтора.');
      v=await retry();
    }
    const submitValue=async answer=>{
      if(!live())return null;
      const q=view(),chosen=q?.nodes[q.names.indexOf(answer)];
      if(!chosen||!enabled(chosen))throw Error('Вариант недоступен.');
      if(chosen.getAttribute('aria-checked')!=='true'){
        const clicked=await clickChoiceReady(d,()=>{const z=view();return z&&!choiceFeedback(block)?z.nodes[z.names.indexOf(answer)]:null;},live,'option');
        if(!live())return null;
        if(!clicked)throw Error('Вариант перекрыт после ожидания. Скачай журнал переноса.');
      }
      const selected=await waitFor(()=>{const z=view();return z&&z.nodes[z.names.indexOf(answer)]?.getAttribute('aria-checked')==='true'&&z.nodes.filter(n=>n.getAttribute('aria-checked')==='true').length===1;},token,2000);
      if(!selected)throw Error('Выбор не подтверждён.');
      const submit=await clickChoiceReady(d,()=>{const z=view();return z&&!choiceFeedback(block)&&z.nodes[z.names.indexOf(answer)]?.getAttribute('aria-checked')==='true'&&z.nodes.filter(n=>n.getAttribute('aria-checked')==='true').length===1?buttonIn(block,'submit'):null;},live,'submit',3500);
      if(!live())return null;
      if(!submit){
        traceDrag('choice_submit_unavailable',{...choiceDiagnostic(d,block,view()),buttons:Array.from(block.querySelectorAll('button')).map(b=>({label:navigationLabel(b),className:String(b.className),enabled:enabled(b),disabled:b.disabled,ariaDisabled:b.getAttribute('aria-disabled')}))});
        throw Error('SUBMIT недоступна или вариант изменился. Скачай журнал переноса.');
      }
      return await waitFor(()=>choiceFeedback(block),token,6000);
    };
    const q=view();
    if(!q||!live())return;
    const initial=expected||q.names[q.nodes.findIndex(n=>n.getAttribute('aria-checked')==='true')]||q.names[0];
    const outcome=await submitValue(initial);
    traceDrag('choice_outcome',{answer:initial,outcome});
    if(outcome==='correct'){await advanceAfterCorrect(d,block,token);return;}
    if(!live())return;
    if(outcome!=='incorrect'||!generic||retaken)throw Error('Ответ не подтверждён. Нужна ручная проверка.');
    await learn();
    if(expected===initial)throw Error('Подсказка противоречит результату проверки.');
    await retry();
    const final=await submitValue(expected);
    traceDrag('choice_final_outcome',{answer:expected,outcome:final});
    if(final==='correct'){await advanceAfterCorrect(d,block,token);return;}
    throw Error('Результат не подтверждён после одного повтора.');
  }

  function hintMap(hint,v){
    if(!hint||!v||!setsEqual(hint.words.map(norm),v.words)||!setsEqual(hint.definitions.map(norm),v.defs))return null;
    const words=hint.desired.map(norm),defs=hint.definitions.map(norm);
    if(!setsEqual(words,v.words)||defs.length!==words.length)return null;
    return new Map(defs.map((def,i)=>[def,words[i]]));
  }
  async function arrange(d,block,desiredByDef,token,phase){
    let v=current(block);
    if(!v||!setsEqual(v.defs,[...desiredByDef.keys()])||!setsEqual(v.words,[...desiredByDef.values()]))throw Error('Состав упражнения изменился.');
    for(let step=0;step<3*v.words.length+3;step++){
      if(token!==epoch||!running)return false;
      v=current(block);
      if(!v||!setsEqual(v.defs,[...desiredByDef.keys()])||!setsEqual(v.words,[...desiredByDef.values()]))throw Error('Структура упражнения изменилась.');
      const desired=v.defs.map(def=>desiredByDef.get(def));
      const i=desired.findIndex((word,j)=>v.words[j]!==word||!v.matched[j]);
      if(i<0){traceDrag('all_matched',{phase,words:v.words,definitions:v.defs});return true;}
      const targetDef=v.defs[i],word=desired[i],before=v.words.join('|')+';'+v.matched.join('|');
      let changed=null,attempt=null;
      for(let retry=0;retry<3&&!changed;retry++){
        if(token!==epoch||!running)return false;
        const q=current(block);
        if(!q||!setsEqual(q.defs,[...desiredByDef.keys()])||!setsEqual(q.words,[...desiredByDef.values()]))throw Error('Изменился набор карточек.');
        const j=q.words.indexOf(word),k=q.defs.indexOf(targetDef),src=q.left[j]?.querySelector('.quiz-match__item-wrapper'),dst=q.right[k];
        if(!src||!dst)throw Error('Нет элемента перетаскивания.');
        if(q.words[k]===word&&q.matched[k]){changed=q;break;}
        msg.textContent=phase+' · '+(i+1)+'/'+desired.length+' · '+word+(retry?' · повтор '+retry:'');
        attempt=await drag(d,src,dst,token,d.defaultView.PointerEvent?'pointer':'mouse',retry===0?true:retry===1?'normal':false);
        if(!attempt.ok){
          traceDrag('transfer_blocked',{reason:attempt.reason,retry});
          if(attempt.reason==='cancelled')return false;
          if(['covered','outside_viewport','card_not_over_target'].includes(attempt.reason)&&retry<2){await sleep(retry===0?90:180);continue;}
          throw Error('Перенос невозможен: '+attempt.reason+'. Скачай журнал переноса.');
        }
        changed=await waitFor(()=>{const z=current(block),k=z?.defs.indexOf(targetDef);return z&&k>=0&&z.words[k]===word&&z.matched[k]&&z;},token,retry===0?500:retry===1?850:1600);
      }
      traceDrag('verification',{phase,attempt,changed:!!changed,before,after:changed?{words:changed.words,matched:changed.matched}:null});
      if(!changed)throw Error('Не удалось состыковать карточку. Скачай «Журнал переноса».');
      await actionPause(flowSpeed===100?8:40);
    }
    throw Error('Достигнут предел перемещений; отправка не выполнена.');
  }
  async function start(target=null){
    if(running)return;
    const candidates=docs().filter(allowed);
    if(candidates.length!==1){msg.textContent='Не найден единственный учебный фрейм английского.';return;}
    const d=candidates[0],block=target?(target.matches('.quiz-card__main')?target:null):rootOf(d),deck=target?(target.matches('.deck')?target:null):activeDeck(d);
    if(target&&(!target.isConnected||target.ownerDocument!==d))return;
    if(!block&&!deck){setAutoContinue(true);await autoContinueTick();return;}
    // Do not race the old batch worker.
    try{const gate=JSON.parse(localStorage.getItem('rdc-english-batch-gate-v1')||'null');if(gate?.until>Date.now()){msg.textContent='Сначала останови пакетный сбор на странице курса.';return;}}catch{}
    const centerDistance=e=>{const r=e.getBoundingClientRect();return Math.abs(r.top+r.height/2-d.defaultView.innerHeight/2);};
    if(deck&&(!block||centerDistance(deck)<centerDistance(block))){running=true;go.disabled=true;const token=++epoch;try{await runDeck(d,deck,token);}catch(e){if(token===epoch)msg.textContent=String(e.message||e);}finally{if(token===epoch){running=false;go.disabled=false;}}return;}
    if(!block.querySelector('.quiz-match')){running=true;go.disabled=true;const token=++epoch;try{if(fillView(block))await runFill(d,block,token);else await runChoice(d,block,token);}catch(e){if(token===epoch)msg.textContent=String(e.message||e);}finally{if(token===epoch){running=false;go.disabled=false;}}return;}
    let v=current(block);
    if(!v){msg.textContent='Не распознаны все видимые слова и определения.';return;}
    let desired=semantic(v,d),map=hintMap(RDCMatchReview.read(block),v);
    if(!map&&desired)map=new Map(v.defs.map((def,i)=>[def,desired[i]]));
    const firstResult=result(block);
    if(firstResult==='correct'){running=true;go.disabled=true;const token=++epoch;try{await advanceAfterCorrect(d,block,token);}catch(e){if(token===epoch)msg.textContent=String(e.message||e);}finally{if(token===epoch){running=false;go.disabled=false;}}return;}
    if(firstResult&&!map){msg.textContent='Результат есть, но однозначная схема исправления не распознана. Скачай диагностику.';return;}
    // Only the explicit helper button starts a bounded practice run. No SCORM API writes.
    const initial=!map;
    if(initial)map=new Map(v.defs.map((def,i)=>[def,v.words[i]]));
    running=true;go.disabled=true;const token=++epoch;
    const retry=async()=>{
      if(token!==epoch||!running)return false;
      if(!await clickRetake(d,block,token))throw Error('Не найдена доступная кнопка TAKE AGAIN. Скачай журнал переноса.');
      const next=await waitFor(()=>{const q=current(block);return q&&!result(block)&&q;},token,5000);
      if(!next||!setsEqual(next.defs,[...map.keys()])||!setsEqual(next.words,[...map.values()]))throw Error('Повтор не подтверждён или изменился состав задания.');
      await actionPause(250);
      return token===epoch&&running;
    };
    try{
      if(firstResult&&!await retry())return;
      for(let pass=0;pass<2;pass++){
        if(token!==epoch||!running)return;
        if(!await arrange(d,block,map,token,initial&&pass===0?'Первичная проверка':'Сопоставление'))return;
        if(token!==epoch||!running)return;
        const submit=await waitFor(()=>buttonIn(block,'submit'),token,2500);
        const q=current(block);
        if(!q||!q.matched.every(Boolean)||!q.defs.every((def,i)=>map.get(def)===q.words[i]))throw Error('Перед отправкой изменилось сопоставление.');
        if(!submit||token!==epoch||!running||!click(submit,d))throw Error('SUBMIT недоступна или перекрыта.');
        traceDrag('submit',{pass:pass+1,initial:initial&&pass===0,words:q.words,definitions:q.defs});
        const outcome=await waitFor(()=>result(block),token,6000);
        traceDrag('outcome',{pass:pass+1,outcome});
        if(outcome==='correct'){await advanceAfterCorrect(d,block,token);return;}
        if(outcome!=='incorrect'){msg.textContent='Не подтверждён результат проверки. Скачай журнал.';return;}
        const review=await waitFor(()=>{const w=current(block),h=RDCMatchReview.read(block);return hintMap(h,w)&&h;},token,4000);
        traceDrag('review',{pass:pass+1,review:review||null});
        if(!review){msg.textContent='Incorrect, но цифры/галочки не образуют полное сопоставление. Скачай журнал.';return;}
        const repaired=hintMap(review,current(block));
        if(!repaired||pass===1||firstResult){msg.textContent='Остановка: предел автоматических повторов. Скачай журнал.';return;}
        if([...map].every(([def,word])=>repaired.get(def)===word)){msg.textContent='Подсказки противоречат результату. Скачай журнал.';return;}
        map=repaired;
        if(!await retry())return;
      }
    }catch(e){if(token===epoch)msg.textContent=String(e.message||e);}
    finally{if(token===epoch){running=false;go.disabled=false;}}
  }

  function setFlow(on){
    flowOn=!!on;flowEpoch++;
    flowToggle.textContent='Поток: '+(flowOn?'ВКЛ':'ВЫКЛ');
    flowToggle.setAttribute('aria-pressed',String(flowOn));
    if(flowOn){
      setAutoContinue(false);flowCount=0;flowIdle=0;flowScrolls=0;flowDoc=null;flowSection=null;flowCompleted=new WeakSet();
      msg.textContent='Поток включён · текущий урок.';
      traceDrag('flow_started',{speed:flowSpeed});
    }
  }
  function stopFlow(reason,extra={}){
    traceDrag('flow_stopped',{reason,count:flowCount,...extra});
    setFlow(false);setAutoContinue(false);msg.textContent='Поток остановлен: '+reason;
  }
  function flowRoot(d,section){
    const choices=[];
    for(let n=section;n;n=n.parentElement){if(n.clientHeight>100&&n.scrollHeight>n.clientHeight+5&&/auto|scroll|overlay/.test(d.defaultView.getComputedStyle(n).overflowY))choices.push(n);}
    return choices[0]||d.scrollingElement;
  }
  function processStep(e){
    const aria=(e?.getAttribute('aria-label')||'').trim();
    const m=aria.match(/^step\s+(\d+)$/i)||String(e?.innerText||'').trim().match(/^(\d+)$/);
    return m?Number(m[1]):0;
  }
  function processView(w){
    const cards=Array.from(w.querySelectorAll('.process-card--active')).filter(shown);
    if(cards.length!==1)return null;
    const card=cards[0],intro=card.classList.contains('process-card--intro');
    if(intro)return {card,intro,key:'intro',step:0,total:0};
    const counter=Array.from(card.querySelectorAll('.process-counter__btn')).filter(shown);
    const step=processStep(card.querySelector('.process-counter__item--active .process-counter__btn'));
    const numbers=[...new Set(counter.map(processStep).filter(Boolean))].sort((a,b)=>a-b);
    const total=numbers.at(-1)||0;
    if(!step||!total||total>100||step>total||numbers.length!==total||numbers.some((x,i)=>x!==i+1))return null;
    return {card,counter,intro:false,step,total,key:step+'/'+total};
  }
  function processDiagnostic(w){
    return {text:w.innerText.slice(0,2000),cards:Array.from(w.querySelectorAll('.process-card--active')).map(c=>({className:c.className,visible:shown(c),text:c.innerText.slice(0,500)})),buttons:Array.from(w.querySelectorAll('button')).filter(shown).map(b=>({label:navigationLabel(b),aria:b.getAttribute('aria-label'),className:b.className,enabled:enabled(b)})).slice(0,30)};
  }
  async function flowVocabulary(d,w,alive){
    const wait=async(fn,ms)=>{const end=Date.now()+budgetMs(ms);while(alive()&&w.isConnected&&Date.now()<end){const v=fn();if(v)return v;await sleep(30);}return null;};
    const fail=reason=>{if(alive())stopFlow(reason,processDiagnostic(w));};
    const v=await wait(()=>processView(w),1800);
    if(!alive())return;
    if(!v){fail('Не распознана активная карточка слов.');return;}
    traceDrag('flow_vocabulary_card',{step:v.step,total:v.total,intro:v.intro,text:v.card.innerText.slice(0,500)});
    msg.textContent=v.intro?'Тренировка слов · START':'Тренировка слов · '+v.step+'/'+v.total;
    // Do not interrupt audio that is actually playing; use the real site controls.
    if(!v.intro){
      await actionPause(220);
      const ready=await wait(()=>!Array.from(v.card.querySelectorAll('audio,video')).some(m=>!m.paused&&!m.ended),60000);
      if(!alive())return;
      if(!ready){fail('В карточке продолжается воспроизведение аудио.');return;}
      if(processView(w)?.key!==v.key)return;
      if(v.step===v.total){
        flowCompleted.add(w);flowCount++;
        traceDrag('flow_vocabulary_last_card',{step:v.step,total:v.total});
        msg.textContent='Тренировка слов · последняя карточка '+v.step+'/'+v.total;return;
      }
    }
    const next=(preferArrow=false)=> {
      const q=processView(w);if(!q||q.key!==v.key||!q.card.classList.contains('process-card--entered'))return null;
      const usable=b=>enabled(b)&&!b.classList.contains('is-disabled')&&!b.classList.contains('process-arrow--disabled')&&!b.classList.contains('process-arrow--scrolling');
      if(q.intro){
        const starts=Array.from(q.card.querySelectorAll('button.process-card__start')).filter(b=>usable(b)&&navigationLabel(b)==='start');
        return starts.length===1?starts[0]:null;
      }
      const arrows=Array.from(w.querySelectorAll('button.process-arrow--right[aria-label="Next"]')).filter(usable);
      const steps=q.counter.filter(b=>usable(b)&&processStep(b)===q.step+1);
      return preferArrow&&arrows.length===1?arrows[0]:steps.length===1?steps[0]:arrows.length===1?arrows[0]:null;
    };
    const transitioned=()=>{const z=processView(w);return z&&!z.intro&&(v.intro?z.step===1:z.step===v.step+1&&z.total===v.total)&&z;};
    let btn=null,q=null;
    for(let attempt=0;attempt<2&&!q;attempt++){
      if(!alive())return;
      q=transitioned();if(q)break;
      if(processView(w)?.key!==v.key){fail('Неожиданно изменился шаг карточки.');return;}
      btn=await wait(()=>next(attempt===1),5000);
      if(!alive())return;
      if(!btn)continue;
      if(hasUnfinishedBefore(d,btn)){fail('Перед карточкой осталось незавершённое упражнение.');return;}
      const clicked=await clickChoiceReady(d,()=>next(attempt===1),alive,'vocabulary_next',2500);
      if(!clicked)continue;
      navLastAt=Date.now();
      q=await wait(transitioned,attempt===0?1800:3500);
      if(!q)traceDrag('flow_vocabulary_retry',{from:v.key,attempt:attempt+1});
    }
    if(!alive())return;
    if(!q){fail('Кнопка карточки нажата, но смена шага не подтверждена.');return;}
    traceDrag('flow_vocabulary_next',{from:v.key,to:q.key,label:btn?navigationLabel(btn):'confirmed',className:btn?.className||''});
    msg.textContent='Тренировка слов · '+q.step+'/'+q.total;
  }
  async function flowFlashcards(d,w,alive){
    const cards=Array.from(w.querySelectorAll('.flashcard[role="listitem"]')).filter(e=>shown(e)&&e.closest('.block-flashcards__wrapper')===w);
    if(!cards.length||cards.length>100){stopFlow('Не распознаны карточки слов.',{text:w.innerText.slice(0,1000)});return;}
    const card=cards.find(e=>!e.classList.contains('flashcard--flipped')&&!flowFlashSeen.has(e));
    if(!card){
      flowCompleted.add(w);flowCount++;
      traceDrag('flow_flashcards_complete',{total:cards.length});return;
    }
    const face=card.querySelector('.flashcard-side__content--front');
    if(!face||!shown(face)||hasUnfinishedBefore(d,face)||!click(face,d)){stopFlow('Недоступна лицевая сторона карточки.',{text:card.innerText.slice(0,500)});return;}
    const end=Date.now()+budgetMs(4000);
    while(alive()&&card.isConnected&&Date.now()<end){
      if(card.classList.contains('flashcard--flipped')){
        flowFlashSeen.add(card);traceDrag('flow_flashcard_revealed',{text:card.innerText.slice(0,1000)});
        msg.textContent='Карточки · '+cards.filter(e=>flowFlashSeen.has(e)||e.classList.contains('flashcard--flipped')).length+'/'+cards.length;
        if(flowSpeed<100)await actionPause(70);
        return;
      }
      await sleep(30);
    }
    if(alive())stopFlow('Переворот карточки не подтверждён.',{text:card.innerText.slice(0,500)});
  }
  let flowNextAt=0;
  async function flowTick(){
    if(!flowOn||flowBusy||running||navBusy||document.hidden||Date.now()<flowNextAt||Date.now()-navLastAt<scaled(180))return;
    flowNextAt=Date.now()+scaled(90);
    const token=flowEpoch,alive=()=>flowOn&&token===flowEpoch;
    const ds=docs().filter(allowed);
    if(ds.length!==1){if(++flowIdle>12)stopFlow('Учебный фрейм недоступен.');return;}
    const d=ds[0];if(d.hidden)return;
    try{const gate=JSON.parse(localStorage.getItem('rdc-english-batch-gate-v1')||'null');if(gate?.until>Date.now()){stopFlow('Сначала останови старый пакетный режим.');return;}}catch{}
    if(flowDoc&&flowDoc!==d){stopFlow('Открылась другая страница.');return;}
    flowDoc=d;
    const sections=Array.from(d.querySelectorAll('main section')).filter(e=>inViewport(d,e)&&!e.parentElement?.closest('main section'));
    if(!flowSection){if(sections.length!==1){if(++flowIdle>12)stopFlow('Не удалось однозначно определить раздел.');return;}flowSection=sections[0];}
    if(!flowSection.isConnected){stopFlow('Текущий раздел завершён или изменился.');return;}
    const section=flowSection;
    if(flowCount>=100){stopFlow('Достигнут предел действий.');return;}
    flowBusy=true;
    try{
      // Respect page order; only act on the first visible interactive block.
      const selector='.quiz-card__main,.deck,.scenario-block__response,.block-flashcards__wrapper,.process-block-wrapper,button.continue-btn,button.scenario-block__text__continue,button.scenario-block__dialogue__button';
      const items=Array.from(section.querySelectorAll(selector)).filter(e=>inViewport(d,e)&&!flowCompleted.has(e)&&!e.parentElement?.closest('.quiz-card__main,.deck,.block-flashcards__wrapper,.process-block-wrapper'));
      const task=items.find(e=>{
        if(e.matches('.quiz-card__main,.deck'))return !completedExercise(e);
        if(e.matches('.scenario-block__response'))return enabled(e)&&e.getAttribute('aria-selected')!=='true'&&!e.classList.contains('scenario-block__response--selected');
        if(e.matches('.block-flashcards__wrapper,.process-block-wrapper'))return true;
        return isNavigation(e)&&navVisited.get(e)!==navigationSignature(e);
      });
      if(task){
        flowIdle=0;
        if(task.matches('.quiz-card__main,.deck')){
          if(task.matches('.deck')){
            if(!practiceFrame(d)||!deckTargets(d,task)){
              deckDiagnostic(d,task,'flow_unknown_deck');stopFlow('Неизвестный тип сортировки.');return;
            }
          }else if(!task.querySelector('.quiz-match')){
            const v=choiceView(task);
            if(!fillView(task)&&knownChoices(d,v).length!==1&&!choicePractice(d,task,v)){
              const diagnostic=choiceDiagnostic(d,task,v);
              traceDrag('choice_unrecognized',diagnostic);
              stopFlow('Неизвестный вопрос или тип ответа.',{text:task.innerText.slice(0,2000),...diagnostic});return;
            }
          }else if(!current(task)){stopFlow('Неизвестная структура сопоставления.');return;}
          traceDrag('flow_exercise',{count:flowCount+1,text:task.innerText.slice(0,600)});
          await start(task);
          if(!alive())return;
          if(!flowCompleted.has(task)&&!completedExercise(task)){stopFlow(msg.textContent||'Результат не подтверждён.');return;}
          flowCompleted.add(task);flowCount++;return;
        }
        if(task.matches('.process-block-wrapper')){
          await flowVocabulary(d,task,alive);return;
        }
        if(task.matches('.block-flashcards__wrapper')){await flowFlashcards(d,task,alive);return;}
        if(task.matches('.scenario-block__response')){
          stopFlow('Требуется отдельное взаимодействие.',{text:task.innerText.slice(0,1000),className:String(task.className)});return;
        }
        if(isNavigation(task)){
          if(hasUnfinishedBefore(d,task)){stopFlow('Перед переходом осталось незавершённое упражнение.');return;}
          const label=navigationLabel(task),sig=navigationSignature(task);
          if(!click(task,d)){stopFlow('Кнопка '+label+' перекрыта.');return;}
          navVisited.set(task,sig);navLastAt=Date.now();flowCount++;
          traceDrag('flow_navigation',{label,count:flowCount});msg.textContent='Поток · '+flowCount+' · '+label;return;
        }
      }
      // Never pass a visible unknown answer control or a disabled progression barrier.
      const unknown=Array.from(section.querySelectorAll('input:not([type="hidden"]),textarea,select,[role="radio"],[role="checkbox"],[draggable="true"]')).find(e=>inViewport(d,e)&&!e.closest('.quiz-card__main,.deck'));
      if(unknown){stopFlow('Неизвестный интерактивный элемент.',{text:unknown.parentElement?.innerText?.slice(0,1000),className:String(unknown.className)});return;}
      const barrier=Array.from(section.querySelectorAll('button.continue-btn')).find(b=>inViewport(d,b)&&!enabled(b)&&!navVisited.has(b));
      if(barrier){if(++flowIdle>=8)stopFlow('Переход заблокирован сайтом.',{text:barrier.innerText});return;}
      const root=flowRoot(d,section);
      if(!root){stopFlow('Не найдена область прокрутки.');return;}
      const max=Math.max(0,root.scrollHeight-root.clientHeight),top=root.scrollTop;
      if(top>=max-4){if(++flowIdle>=8)stopFlow('Конец доступного раздела или неизвестная кнопка.',{text:section.innerText.slice(-1200),buttons:Array.from(section.querySelectorAll('button,[role="button"],a')).filter(e=>inViewport(d,e)).slice(0,40).map(e=>({label:navigationLabel(e),aria:e.getAttribute('aria-label'),className:String(e.className),enabled:enabled(e)}))});return;}
      if(++flowScrolls>160){stopFlow('Достигнут предел прокрутки.');return;}
      root.scrollTop=Math.min(max,top+Math.max(100,root.clientHeight*.55));
      if(Math.abs(root.scrollTop-top)<1){if(++flowIdle>=8)stopFlow('Прокрутка не меняется.');}else flowIdle=0;
    }finally{flowBusy=false;}
  }

  setInterval(()=>{const ds=docs().filter(allowed);panel.style.display=ds.length===1?'block':'none';},1000);
  setInterval(()=>{autoContinueTick().catch(e=>{setAutoContinue(false);msg.textContent='Авто CONTINUE: '+String(e.message||e);});},150);
  setInterval(()=>{flowTick().catch(e=>{if(flowOn)stopFlow(String(e.message||e));});},90);
})();
