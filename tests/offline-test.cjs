/* Local browser regression tests. Only offline.invalid is fulfilled, no production accounts. */
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const file = path.join(__dirname, '..', 'jobhello.user.js');
const source = fs.readFileSync(file, 'utf8');
const meta = source.match(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==/u)?.[0];
assert(meta, 'missing userscript header');
const value = key => meta.split(/\r?\n/).find(line => line.startsWith('// @'+key+' '))?.trim().split(/\s+/).slice(2).join(' ');
assert.equal(value('name'), 'JobHello');
assert.equal(value('version'), '2.0.2');
assert.equal(value('namespace'), 'https://github.com/AIKingz/jobhello');
assert.equal(value('homepageURL'), value('namespace'));
assert.equal(value('supportURL'), value('namespace')+'/issues');
assert.equal(value('downloadURL'), 'https://raw.githubusercontent.com/AIKingz/jobhello/main/jobhello.user.js');
assert.equal(value('updateURL'), value('downloadURL'));
assert.equal(value('license'), 'MIT');
assert(source.replace(/\r\n/g, '\n').includes(fs.readFileSync(path.join(__dirname, '..', 'LICENSE'), 'utf8').replace(/\r\n/g, '\n').trim()));
assert.deepEqual([...meta.matchAll(/^\/\/ @grant\s+(\S+)/gm)].map(x=>x[1]).sort(), ['GM_getValue','GM_setValue']);
const browsers = process.platform==='win32' ? [
  process.env.ProgramFiles && path.join(process.env.ProgramFiles,'Google','Chrome','Application','chrome.exe'),
  process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe')
] : ['/usr/bin/chromium','/usr/bin/google-chrome'];
const executablePath=process.env.CHROME_BIN || browsers.find(p=>p && fs.existsSync(p));
const chatMarkup =   '<section class="chat-conversation">' +
  '<div class="chat-header"><span class="boss-name">演示者甲</span><span class="company-name">示例研究所</span><span class="job-name">演示岗位</span></div>' +
  '<div class="chat-record" role="log"><div class="empty-tip">暂无聊天记录</div></div>' +
  '<div class="message-controls"><label class="btn-sendimg" aria-label="发送图片">发送图片<input type="file" accept="image/*" hidden></label>' +
  '<button class="native-resume">发送简历</button><div class="chat-editor"><textarea id="chat-input"></textarea><button class="btn-send">发送</button></div></div>' +
  '</section>';
const word='【离线演示】这里是统一问候语。';
const base='https://offline.invalid/web/geek/job?page=1';
const item=(id,mode='ok',extra={})=>({id,mode,job:'演示岗位'+id,person:'测试联系人'+id,company:'示例团队'+id,...extra});

function simulateChat(mode,events) {
  const chat = document.querySelector('.chat-record');
  const header = document.querySelector('.chat-header');
  const input = document.querySelector('.btn-sendimg input');
  const send = document.querySelector('.chat-editor .btn-send');
  const me = () => document.querySelector('#chat-input');
  function row(dir,content,receipt) {
    chat.querySelector('.empty-tip')?.remove();
    const m = document.createElement('div');
    m.className = mode==='imUI' ? 'im-ui-message-item im-ui-message-item-send' : 'message-item item-' + dir;
    const msg = document.createElement('div');
    msg.className = 'message-content';
    msg.appendChild(content);
    const state = document.createElement('span');
    state.className = 'message-status';
    state.textContent = receipt;
    m.append(msg,state); chat.append(m);
    return state;
  }
  function textEl(t) {
    const s = document.createElement('span'); s.className = 'text'; s.textContent = t; return s;
  }
  if (mode === 'old') row('myself',textEl('平台已有招呼'), '已读');
  if (mode === 'reply') row('friend',textEl('对方已发言'), '');
  if (mode === 'unknown') chat.innerHTML = '<div>未识别的历史内容</div>';
  if (mode === 'sysLimit') chat.innerHTML = '<div class="item-system">请等待对方回复后再发送</div>';
  if (mode === 'noProof') chat.innerHTML = '<div class="item-system">聊天记录仅保存30天</div>';
  if (mode === 'partialHistory') chat.innerHTML = '<div class="item-system">正在加载会话记录</div>';
  if (mode === 'messy') header.querySelector('.boss-name').className = 'unknown-class';
  if (mode === 'badname') header.querySelector('.boss-name').remove();
  if (mode === 'legacyJob') {
    chat.className='chat-record';
    chat.innerHTML='<div class="message-item item-system"><div class="job-card"><span class="job-name">演示岗位</span></div></div>';
  }
  if (mode==='noSignal') chat.innerHTML='';
  if (mode==='duplicateHeader') header.insertAdjacentHTML('beforeend','<span class="boss-name">演示者乙</span>');
  if (mode==='changeBack') {
    input.addEventListener('change',()=>{
      const person=header.querySelector('.boss-name');
      const original=person.textContent;person.textContent='他人';person.textContent=original;
    });
  }
  if (mode === 'imUI') {
    chat.className = 'im-ui-message-list';
    const controls = document.querySelector('.message-controls');
    controls.className = 'im-ui-chat-input';
    send.className = 'im-ui-basic-send-btn';
  }
  if (mode === 'draft') me().value = '用户未发出的草稿';
  if (mode === 'missing') input.remove();
  if (mode === 'restricted') input.disabled = true;
  if (mode === 'fileOnly') input.accept = '.pdf,.docx';
  if (mode === 'rich') me().outerHTML = '<div id="chat-input" contenteditable="true"></div>';
  if (mode === 'other') header.querySelector('.company-name').textContent = '另一家公司';
  if (mode==='otherJob') header.querySelector('.job-name').textContent='同名招聘者另一岗位';
  if (mode==='otherPerson') header.querySelector('.boss-name').textContent='另一位招聘者';
  if (mode==='beforeReply') setTimeout(()=>row('friend',textEl('模拟回复'),''),160);
  if (mode==='earlyClick') setTimeout(()=>document.querySelector('.chat-header').textContent='不可确认',130);
  if (mode === 'dialogBlock') document.body.insertAdjacentHTML('afterbegin','<div role="dialog">请先完成安全验证</div>');
  document.querySelector('.native-resume').onclick = () => events.push('attachment!');
  input.onchange = () => {
    const file = input.files[0];
    events.push('image:' + file.type);
    const preview = URL.createObjectURL(file);
    function showPhoto() {
      const im = document.createElement('img');
      im.src = preview;
      const state = row('myself',im,'发送中');
      if (mode === 'instantReply') row('friend',textEl('已收到'), '');
      if (mode === 'lateGreeting') row('myself',textEl('软件已发招呼'), '已发送');
      if (mode === 'doubleImage') row('myself',im.cloneNode(true),'已发送');
      if (mode === 'switch') header.querySelector('.boss-name').textContent = '演示者乙';
      if (mode === 'verify') document.body.insertAdjacentHTML('afterbegin','<div role="alert">请完成安全验证</div>');
      if (mode === 'limit') document.body.insertAdjacentHTML('afterbegin','<div class="toast">今日沟通次数已达上限</div>');
      if (mode === 'failure') {state.textContent = '发送失败';return;}
      if (mode === 'stuck') return;
      if (mode === 'exitPhoto') {location.assign('/web/geek/job?page=1');return;}
      if (mode === 'delayedText') send.disabled=true;
      setTimeout(() => {
        if (mode !== 'localOnly') im.src = mode === 'wrongImage' ? '/wrong.png' : mode==='wrongPixels'?'/other.png':'/sent.png';
        state.textContent = mode === 'unread' ? '未读' : '已送达';
        events.push('native-image-receipt');
        if (mode === 'lateReply') setTimeout(() => row('friend',textEl('已读'), ''),125);
        if (mode === 'briefFail') {
          setTimeout(()=>{state.textContent='发送失败';},132);
          setTimeout(()=>{state.textContent='已送达';},145);
        }
        if (mode === 'lateFail') setTimeout(() => {state.textContent='发送失败';},125);
        if (mode === 'lateSwitch') setTimeout(() => {header.querySelector('.job-name').textContent='其他岗位';},125);
      },110);
    }
    if (mode === 'dialog' || mode === 'badDialog') {
      const dlg = document.createElement('div'); dlg.setAttribute('role','dialog');
      dlg.className = 'send-image-dialog';
      dlg.innerHTML = '<h2>发送图片</h2><img><button>发送</button>';
      dlg.querySelector('img').src = mode === 'badDialog' ? '/wrong.png' : preview;
      dlg.querySelector('button').onclick = () => {events.push('confirm-image');dlg.remove();showPhoto();};
      document.body.append(dlg);
    } else showPhoto();
  };
  send.onclick = () => {
    const value = me().value ?? me().textContent;
    events.push('text:' + value);
    if (me().tagName === 'TEXTAREA') me().value = ''; else me().textContent = '';
    const receipt = row('myself',textEl(mode === 'wrongText' ? '非预期文字' : value),'发送中');
    if (mode === 'textFail') {receipt.textContent = '发送失败';return;}
    setTimeout(()=>{receipt.textContent='已发送';events.push('native-text-receipt');},95);
  };
}

function boot({pages,mode,markup}) {
  // Test-only fixtures. Never use an account or any internet origin.
  const shadow=Element.prototype.attachShadow;
  Element.prototype.attachShadow=function(init){return shadow.call(this,{...init,mode:'open'});};
  window.GM_getValue=(k,f)=>JSON.parse(localStorage.getItem('gm-'+k)??JSON.stringify(f));
  window.GM_setValue=(k,v)=>{
    if(mode==='quota'&& !k.includes('filter'))throw Error('storage unavailable');
    localStorage.setItem('gm-'+k,JSON.stringify(v));
  };
  const note=s=>{
    const log=JSON.parse(localStorage.getItem('test-only')||'[]');
    log.push(s);localStorage.setItem('test-only',JSON.stringify(log));
  };
  const byId=id=>pages.flat().find(it=>String(it.id)===String(id));
  const pageNum=Number(new URL(location.href).searchParams.get('page')||1);
  const nav=(path,index,id='')=>path+'?page='+index+'&id='+id;
  if ((mode==='legacy' || mode==='upstream') && !window.opener) {
    const other=document.createElement('div');
    other.id=mode==='legacy'?'bif-panel':'boss-auto-apply-lite-panel';
    document.body.append(other);
  }
  if(mode==='blocked' && !window.opener) window.open=()=>null;
  function chat(it,container,full) {
    const section=document.createElement('section');
    section.className='chat-dialog';
    section.innerHTML=markup;
    container.appendChild(section);
    section.querySelector('.boss-name').textContent=it.person;
    section.querySelector('.company-name').textContent=it.company;
    section.querySelector('.job-name').textContent=it.job;
    const close=document.createElement('button');
    close.textContent=full?'返回列表':'关闭聊天';close.className='chat-close';
    if(it.mode!=='noBack' && it.mode!=='browserBack') section.querySelector('.chat-header').append(close);
    close.onclick=()=>{
      note('back:'+it.id);
      if (mode==='drift' && it.id===1) {
        // Flip the card after it is chosen, before the final check, independent of timer load.
        const card=document.querySelectorAll('article')[1];
        const action=card.querySelector('.btn-startchat');
        action.scrollIntoView=function(options){
          Element.prototype.scrollIntoView.call(this,options);
          delete this.scrollIntoView;
          queueMicrotask(()=>{card.querySelector('.desc').textContent='已沟通';note('changed:2');});
        };
      }
      if (it.mode==='badReturn') {
        section.remove();document.querySelector('.city-sel').textContent='换城';return;
      }
      if(full)location.assign('/web/geek/job?page='+pageNum);else section.remove();
    };
    simulateChat(it.mode,{push:e=>note(it.id+'-'+e)});
  }
  function open(it,root,full) {
    const button=document.createElement(it.anchor?'a':'button');
    if(it.anchor){button.setAttribute('href','javascript:;');button.setAttribute('role','button');}
    button.className='btn-startchat';button.textContent=it.prior?'继续沟通':'立即沟通';
    button.onclick=()=>{
      note('open:'+it.id);
      if(it.mode==='noChat')return;
      if(it.mode==='openLimit') {document.body.insertAdjacentHTML('afterbegin','<div class="dialog-wrap">开聊提醒 今日沟通已达上限</div>');return;}
      if(full)location.assign(nav('/web/geek/chat',pageNum,it.id));
      else chat(it,document.querySelector('main'),false);
    };
    root.append(button);
  }
  function fill(el,it,detail=false) {
    el.innerHTML='<span class="job-name"></span> <span class="company-name"></span> <b class="boss-name"></b> <span class="active-time"></span> <div class="desc"></div>';
    el.querySelector('.job-name').textContent=it.job;
    el.querySelector('.company-name').textContent=detail&&it.corrupt?'错误公司':it.company;
    el.querySelector('.boss-name').textContent=it.missingHR||(!detail && it.needDetail)?'':it.person;
    el.querySelector('.active-time').textContent=it.active||'在线';
    el.querySelector('.desc').textContent=detail?it.detail||'工作流':it.desc||'Vue';
  }
  function detail(it,root,full) {
    const el=document.createElement('div');el.className='job-detail-box';fill(el,it,true);open(it,el,full);
    if(full) {
      const back=document.createElement('button');back.className='back-list';back.textContent='返回职位列表';
      back.onclick=()=>location.assign('/web/geek/job?page='+pageNum);el.append(back);
    }
    document.querySelector('.job-detail-box')?.remove();
    root.append(el);
  }
  // Synthetic two-pane search results. In this layout the footer's boss-name
  // belongs to the company. Only the associated detail shows the recruiter.
  function splitCard(it,list,root) {
    const card=document.createElement('li');
    card.className='job-card-box';
    card.style='min-height:44px;margin:8px';
    list.append(card);
    const ref=id=>'/job_detail/demo-'+id+'.html';
    const panelFor=()=>{
      if(it.frozen)return;
      if(it.reuse) {
        // A reused detail pane can update its path before the recruiter or CTA.
        root.querySelector('.job-detail-box .job-name').href=ref(it.id);
        return;
      }
      const panel=document.createElement('section');
      panel.className='job-detail-box';
      panel.innerHTML='<div class="job-info"><a class="job-name"></a></div><div class="job-company-info"><span class="name"></span></div><div class="job-boss-info"><b class="name"></b></div>';
      const title=panel.querySelector('.job-name');
      title.textContent=it.job;
      if(!it.noDetailRef)title.href=ref(it.wrongRef?999:it.id)+'?source=panel';
      if(it.unrelatedLink) {
        const related=document.createElement('a');related.href=ref(it.id);related.textContent='职位描述中的其他链接';
        panel.append(related);
      }
      panel.querySelector('.job-company-info .name').textContent=it.corrupt?'冲突的公司':it.company;
      const who=panel.querySelector('.job-boss-info .name');
      if(!it.missingHR) {
        if(it.slowHR)setTimeout(()=>{who.textContent=it.person;},1050);
        else who.textContent=it.person;
      }
      if(it.noDetailCompany)panel.querySelector('.job-company-info').remove();
      if(it.compact) {
        // Accessible structure of a two-column result. All names, classes and URLs are synthetic.
        const head=document.createElement('div');
        head.className='job-detail-header';
        const label=document.createElement('span');
        label.className=it.plain?'':'title';
        label.textContent=it.wrongTitle?'其他演示岗位':it.job;
        head.append(label);
        const group=document.createElement('div');
        group.className=it.semantic?'example-contact':'job-boss-info';
        const name=document.createElement('h2');
        name.className=it.plain?'':'name';
        name.textContent=it.missingHR?'':(it.oldHR?'测试联系人1':it.truncated?'演示…':it.person);
        name.insertAdjacentHTML('beforeend',' <span class="boss-active-time">刚刚活跃</span>');
        const line=document.createElement('div');
        line.className='boss-info-attr';
        line.textContent=(it.corrupt?'其他演示团队':it.company)+' · 招聘HR';
        if(it.segments){
          name.replaceChildren(it.person,name.lastElementChild);
          line.innerHTML='<span></span><span>·</span><span>招聘HR</span>';
          line.firstChild.textContent=it.company;
        }
        group.append(name);
        if(!it.noSubtitle)group.append(line);
        if(it.ambiguousSubtitle)group.insertAdjacentHTML('beforeend','<p>另一个团队 · 人事经理</p>');
        if(it.unknownRole)line.textContent=it.company+' · 职位描述';
        panel.replaceChildren(head,group);
        const more=document.createElement('a');
        more.href=(it.external?'https://other.invalid':'')+ref(it.wrongRef?999:it.id)+'?source=footer';
        more.textContent='查看更多信息';
        if(it.decoy){
          const other=document.createElement('div');
          other.className=it.decoy;
          more.className='detail-link';
          other.append(more);panel.append(other);
        }else if(!it.noDetailRef)panel.append(more);
        if(it.anotherLink)panel.append(more.cloneNode(true));
        if(it.introLink){
          const intro=document.createElement('p');
          intro.textContent='职位描述中的普通链接';
          more.className='detail-link';
          intro.append(more);
          group.before(intro);
        }
        if(it.relatedPanel || it.relatedKeyword){
          const related=document.createElement('div');
          related.className='recommend-list';
          related.innerHTML='<div class="job-boss-info"><h2>另一联系人</h2><p>另一个团队 · 招聘HR</p></div><button>立即沟通</button>';
          if(it.relatedKeyword)related.append('只应在推荐里出现');
          const other=more.cloneNode(true);other.href=ref(999);related.append(other);
          panel.append(related);
        }
        if(it.shiftLink)panel.querySelector('a').className='detail-link';
        if(it.priorDetail)group.insertAdjacentHTML('beforeend','<span>已沟通</span>');
      }
      if(it.splitHunter)panel.insertAdjacentHTML('afterbegin','<span class="job-tag" title="猎头职位">标</span>');
      open(it,panel,false);
      if(it.compact)panel.firstElementChild.after(panel.querySelector('.btn-startchat'));
      if(it.keySwitch)document.addEventListener('keydown',e=>{
        if(e.key!=='a')return;
        card.classList.remove('active');list.querySelectorAll('.job-card-box')[1].classList.add('active');
      });
      if(it.shiftLink || it.shiftSubtitle) {
        const button=panel.querySelector('.btn-startchat');
        button.scrollIntoView=function(options) {
          Element.prototype.scrollIntoView.call(this,options);
          delete this.scrollIntoView;
          queueMicrotask(()=>{
            if(it.shiftLink)panel.querySelector('a').href=ref(777);
            if(it.shiftSubtitle)panel.querySelector('.boss-info-attr').textContent='其他演示团队 · 招聘HR';
          });
        };
      }
      if(it.driftRef || it.driftActive) {
        const btn=panel.querySelector('.btn-startchat');
        btn.scrollIntoView=function(o){
          Element.prototype.scrollIntoView.call(this,o);
          delete this.scrollIntoView;
          queueMicrotask(()=>{
            if(it.driftActive) {
              card.classList.remove('active');
              list.querySelectorAll('.job-card-box')[1].classList.add('active');
            } else title.href=ref(999);
          });
        };
      }
      root.querySelector('.job-detail-box')?.remove();
      root.append(panel);
    };
    function populate(){
      if(it.busy) card.setAttribute('aria-busy','true');
      if(it.blank) {card.innerHTML='<div>待加载</div>';return;}
      card.innerHTML='<div class="job-info"><div class="job-title"><a class="job-name"></a><span class="job-salary">薪资面议</span></div></div>'+
        '<div class="job-card-footer"><a class="boss-info"><span class="boss-name"></span></a><span class="company-location">示例城市</span></div>';
      const title=card.querySelector('.job-name');
      if(!it.noRef)title.href=ref(it.id)+'?source=list';
      title.textContent=it.noTitle?'查看详情':it.job;
      if(it.noTitle) {title.className='detail-link';title.parentElement.className='more-link';}
      if(it.titleTip) {title.textContent=it.job.slice(0,2)+'…';title.title=it.job;}
      card.querySelector('.boss-info').href='/gongsi/demo-'+it.id+'.html';
      if(!it.noCompany)card.querySelector('.boss-name').textContent=it.company;
      if(it.ambiguous)card.querySelector('.boss-info').insertAdjacentHTML('beforeend','<span class="boss-name">另一家示例企业</span>');
      if(it.hunter==='pseudo')card.classList.add('demo-hunter');
      if(it.hunter==='alt')card.insertAdjacentHTML('afterbegin','<img class="job-tag-icon" alt="猎头" width="12" height="12">');
      if(it.hunter==='ribbon')card.insertAdjacentHTML('afterbegin','<span class="job-tag-icon demo-hunter"></span>');
      if(it.hunter==='late') {
        card.setAttribute('aria-busy','true');
        setTimeout(()=>{card.insertAdjacentHTML('afterbegin','<i class="job-tag-icon" alt="猎头职位" style="display:block;width:12px;height:12px"></i>');card.setAttribute('aria-busy','false');},1400);
      }
      if(it.hunter==='label')card.insertAdjacentHTML('afterbegin','<i style="display:inline-block;width:8px;height:8px" aria-label="猎头"></i>');
      if(it.hunter==='class')card.insertAdjacentHTML('afterbegin','<i style="display:inline-block;width:8px;height:8px" class="icon-headhunter"></i>');
      if(it.hunter==='title')card.insertAdjacentHTML('afterbegin','<span title="猎头职位">标</span>');
      if(it.hunter==='text')card.insertAdjacentHTML('afterbegin','<span>猎头</span>');
      if(it.active) {card.classList.add('active');panelFor();}
      title.onclick=e=>{
        e.preventDefault();note('detail:'+it.id);
        list.querySelectorAll('.active').forEach(n=>n.classList.remove('active'));
        if(!it.unselected)card.classList.add('active');
        if(it.switchSelection)setTimeout(()=>{
          card.classList.remove('active');list.querySelectorAll('.job-card-box')[1].classList.add('active');
        },220);
        if(it.gate){root.insertAdjacentHTML('afterbegin','<div role="alert">安全验证</div>');return;}
        if(it.latePanel)setTimeout(panelFor,950);
        else panelFor();
      };
    }
    if(it.delayed) {card.innerHTML='<div>加载中</div>';setTimeout(populate,1450);}
    else populate();
  }
  function list(n,append=false) {
    const root=document.querySelector('main');
    if(!append) root.innerHTML='<div class="city-sel">示例城市</div><input class="search-input" value="前端"><div class="job-list-container"></div>';
    const list=root.querySelector('.job-list-container');
    if(mode==='jobsOuter')root.classList.add('job-detail-container');
    for(const it of pages[n-1]) {
      if(it.split) {splitCard(it,list,root);continue;}
      const card=document.createElement('article');card.className='job-card-wrapper';fill(card,it);
      if (mode==='changed' && window.opener) card.querySelector('.company-name').textContent='其他公司';
      if(it.needDetail) {
        const t=card.querySelector('.job-name');
        if(it.needDetail==='full') {
          const a=document.createElement('a');a.href=nav('/job_detail/'+it.id+'.html',n,it.id);
          t.replaceWith(a);a.append(t);a.onclick=()=>note('detail:'+it.id);
        } else {
          t.onclick=()=>{note('detail:'+it.id);if(mode!=='stalePanel')detail(it,root,false);};
        }
      } else open(it,card,!!it.full);
      list.append(card);
    }
    if (mode==='stalePanel') detail({...pages[0][0],person:'前一位招聘者',id:99},root,false);
    if (mode==='loadMore') {
      if(n<pages.length) {
        const more=document.createElement('button');more.textContent='加载更多';
        more.onclick=()=>{more.remove();note('more:'+n);render(n+1,true);};
        list.append(more);
      }
      return;
    }
    if (mode==='scroll') {
      list.style='height:60px;overflow:auto';list.querySelectorAll('article').forEach(el=>el.style.height='150px');
      list.onscroll=()=>{
        if(n<pages.length && list.scrollHeight-list.scrollTop-list.clientHeight<5){
          list.onscroll=null;note('scroll:'+n);listAppend(n+1);
        }
      };
      function listAppend(x){render(x,true);}
      return;
    }
    const pager=document.createElement('div');pager.className='pagination';
    const next=document.createElement('button');next.className='next';next.textContent='下一页';
    next.disabled=n>=pages.length;
    next.onclick=()=>{note('next:'+n);if(mode==='pageLimit'){document.body.insertAdjacentHTML('afterbegin','<div class="toast">验证码</div>');return;}
      if(mode==='fullPages') location.assign('/web/geek/job?page='+(n+1)); else render(n+1);};
    pager.append(next);root.append(pager);
  }
  const render=list;
  if(location.pathname==='/web/geek/jobs' && mode==='jobsLateList'){
    document.querySelector('main').innerHTML='<div class="city-sel">示例城市</div><input class="search-input" value="前端"><div class="job-list-container"></div>';
    setTimeout(()=>render(pageNum),1300);
  } else if(['/web/geek/job','/web/geek/jobs'].includes(location.pathname)) render(pageNum);
  else {
    const it=byId(new URL(location.href).searchParams.get('id'));
    if (location.pathname.startsWith('/job_detail/')) detail(it,document.querySelector('main'),true);
    else chat(it,document.querySelector('main'),true);
  }
}

function success(id,dialog=false){
  return ['open:'+id,id+'-image:image/png',...(dialog?[id+'-confirm-image']:[]),id+'-native-image-receipt',
    id+'-text:'+word,id+'-native-text-receipt','back:'+id];
}
const single=(mode='ok')=>[[item(1,mode),item(2)]];
const split=(id,props={})=>item(id,'ok',{split:true,...props});
const compactCard=(id,props={})=>split(id,{compact:true,...props});
const tests=[
  ['jobsCompactTruncated',[[compactCard(1,{plain:true,truncated:true}),compactCard(2)]],
    {opened:1,skip:1,history:['招聘者']},['detail:1','detail:2',...success(2)]],
  ['jobsCompactPathConflict',[[compactCard(1,{wrongRef:true}),compactCard(2)]],
    {opened:0,halt:true,info:'冲突'},['detail:1']],
  ['jobsRelatedKeyword',[[compactCard(1,{relatedKeyword:true})]],
    {opened:0,skip:1,include:'只应在推荐里出现',history:['关键词']},['detail:1']],
  ...['semantic','segments','relatedPanel'].map(flag=>['jobsMarkup_'+flag,[[compactCard(1,{[flag]:true,plain:true})]],
    {opened:1},['detail:1',...success(1)]]),
  ['jobsIntroLink',[[compactCard(1,{introLink:true,noCompany:true}),compactCard(2)]],
    {skip:1,opened:1,history:['公司']},['detail:1','detail:2',...success(2)]],
  ['jobsSwitchUnderChat',[[compactCard(1,{keySwitch:true,active:true}),compactCard(2)]],
    {input:'chatBrowse',event:'选中',halt:true,opened:1,photoOnly:true}],
  ['jobsCompactFlow',[[split(1,{hunter:'alt',active:true}),compactCard(2),compactCard(3,{plain:true}),compactCard(4),compactCard(5)]],
    {opened:4,skip:1,history:['猎头'],input:'browse'},[2,3,4,5].flatMap(id=>['detail:'+id,...success(id)])],
  ['jobsCompactByPath',[[compactCard(1,{noCompany:true}),compactCard(2,{noSubtitle:true})]],
    {opened:2},['detail:1',...success(1),'detail:2',...success(2)]],
  ['jobsCompactMissing',[[compactCard(1,{missingHR:true}),compactCard(2)]],
    {opened:1,skip:1,history:['招聘者']},['detail:1','detail:2',...success(2)]],
  ['jobsCompactOldHR',[[compactCard(1,{active:true,hunter:'alt'}),compactCard(2,{oldHR:true})]],
    {halt:true,opened:0,skip:2,history:['猎头','上一位招聘者']},['detail:2']],
  ['jobsCompactActive',[[compactCard(1,{active:true})]],{opened:1},success(1)],
  ...['wrongRef','wrongTitle','corrupt','ambiguousSubtitle','unknownRole','external','anotherLink','unselected','shiftLink','shiftSubtitle'].map(flag=>
    ['jobsCompact_'+flag,[[compactCard(1,{[flag]:true})]],{halt:true,opened:0},['detail:1']]),
  ...['recommend-list','related-jobs','job-description','similar-jobs','job-card-box'].map(decoy=>
    ['jobsDecoy_'+decoy,[[compactCard(1,{decoy,noCompany:true}),compactCard(2)]],
      {skip:1,opened:1,history:['公司']},['detail:1','detail:2',...success(2)]]),
  ['jobsSwitchSelection',[[split(1,{switchSelection:true}),split(2)]],{halt:true,opened:0,event:'选中'},['detail:1']],
  ['jobsBrowse',[[split(1,{latePanel:true})]],{input:'browse'},['detail:1',...success(1)]],
  ['jobsEdit',[[split(1,{latePanel:true})]],{input:'edit',event:'input',halt:true,opened:0},['detail:1']],
  ['jobsKey',[[split(1,{latePanel:true})]],{input:'key',event:'keydown',halt:true,opened:0},['detail:1']],
  ['jobsClick',[[split(1,{latePanel:true})]],{input:'point',event:'pointerdown',halt:true,opened:0},['detail:1']],
  ['jobsReasonLog',[[split(1,{hunter:'alt'}),split(2,{noCompany:true,noRef:true}),compactCard(3,{priorDetail:true}),compactCard(4)]],
    {opened:1,skip:3,history:['猎头','缺少公司','沟通'],info:'识别问题共 1 项'},['detail:3','detail:4',...success(4)]],
  ['browseChat',[[item(1)]],{input:'chatBrowse'},success(1)],
  ['editChat',single('stuck'),{input:'chatEdit',event:'input',halt:true,opened:1},['open:1','1-image:image/png']],
  ['jobsUnrelatedLink',[[split(1,{noCompany:true,noDetailRef:true,unrelatedLink:true}),split(2)]],{skip:1,info:'公司'},['detail:1','detail:2',...success(2)]],
  ['jobsBusyOne',[[split(1,{busy:true}),split(2)]],{skip:1,info:'仍在加载'},['detail:2',...success(2)]],
  ['jobsOuter',[[split(1)]],{opened:1},['detail:1',...success(1)]],
  ['jobsHunterAlt',[[split(1,{hunter:'alt'}),split(2,{hunter:'ribbon'}),split(3)]],{skip:2,opened:1},['detail:3',...success(3)]],
  ['jobsDelayedTag',[[split(1,{hunter:'late'}),split(2)]],{skip:1,opened:1},['detail:2',...success(2)]],
  ['jobsReusedPane',[[split(1,{active:true,hunter:'label'}),split(2,{job:'演示岗位1',company:'示例团队1',reuse:true})]],
    {halt:true,opened:0},['detail:2']],
  ['jobsActiveChanged',[[split(1,{active:true,driftActive:true}),split(2)]],{halt:true,opened:0},[]],
  ['jobsNoDetailCompany',[[split(1,{noDetailCompany:true})]],{opened:1},['detail:1',...success(1)]],
  ['jobsPartialNoCompany',[[split(1,{noDetailCompany:true,noCompany:true}),split(2)]],{skip:1,info:'公司'},['detail:1','detail:2',...success(2)]],
  ['jobsDoubleReceipt',[[item(1,'failure',{split:true}),split(2)]],{halt:true,opened:1},['detail:1','open:1','1-image:image/png']],
  ['jobsChatMismatch',[[item(1,'otherPerson',{split:true}),split(2)]],{halt:true,opened:1},['detail:1','open:1']],
  ['jobsSkipOne',[[split(1,{noCompany:true,noRef:true}),split(2)]],{skip:1,info:'缺少公司'},['detail:2',...success(2)]],
  ['jobsSkipTitle',[[split(1,{noTitle:true,noRef:true}),split(2)]],{skip:1,info:'缺少岗位'},['detail:2',...success(2)]],
  ['jobsSkipAmbiguous',[[split(1,{ambiguous:true}),split(2)]],{skip:1,info:'公司'},['detail:2',...success(2)]],
  ['jobsHunter',[[split(1,{hunter:'pseudo',active:true}),split(2,{hunter:'label'}),split(3,{hunter:'class'}),split(4,{hunter:'title'}),split(5,{hunter:'text'}),split(6)]],
    {skip:5,opened:1},['detail:6',...success(6)]],
  ['jobsHunterHiddenFields',[[split(1,{hunter:'label',noCompany:true,noTitle:true}),split(2,{splitHunter:true}),split(3)]],
    {skip:2,opened:1},['detail:2','detail:3',...success(3)]],
  ['jobsActive',[[split(1,{active:true,noDetailRef:true}),split(2,{noDetailRef:true})]],{opened:2},[...success(1),'detail:2',...success(2)]],
  ['jobsLateFields',[[split(1,{delayed:true,slowHR:true})]],{skip:0},['detail:1',...success(1)]],
  ['jobsLateList',[[split(1)]],{skip:0},['detail:1',...success(1)]],
  ['jobsLatePanel',[[split(1,{latePanel:true,noDetailRef:true})]],{skip:0},['detail:1',...success(1)]],
  ['jobsTitleTip',[[split(1,{titleTip:true})]],{},['detail:1',...success(1)]],
  ['jobsByPath',[[split(1,{noCompany:true}),split(2,{noTitle:true})]],{opened:2},['detail:1',...success(1),'detail:2',...success(2)]],
  ['jobsNoLinkBack',[[split(1,{noCompany:true,noDetailRef:true}),split(2)]],{skip:1,info:'公司'},['detail:1','detail:2',...success(2)]],
  ['jobsWrongPath',[[split(1,{noCompany:true,wrongRef:true}),split(2)]],{skip:1,info:'公司'},['detail:1','detail:2',...success(2)]],
  ['jobsWrongPathExactNames',[[split(1,{wrongRef:true})]],{halt:true,opened:0},['detail:1']],
  ['jobsWrongOrg',[[split(1,{noTitle:true,corrupt:true})]],{halt:true,opened:0},['detail:1']],
  ['jobsDriftRef',[[split(1,{driftRef:true}),split(2)]],{halt:true,opened:0},['detail:1']],
  ['jobsSameNamesStale',[[split(1,{active:true,hunter:'label',noDetailRef:true}),split(2,{job:'演示岗位1',company:'示例团队1',frozen:true,noDetailRef:true})]],
    {halt:true,opened:0},['detail:2']],
  ['jobsMissingHR',[[split(1,{missingHR:true}),split(2)]],{skip:1,info:'招聘者'},['detail:1','detail:2',...success(2)]],
  ['jobsIncompletePage',[[split(1,{noCompany:true,noRef:true}),split(2,{noTitle:true,noRef:true})],[split(3)]],
    {halt:true,skip:2,opened:0,info:'列表适配失败'},[]],
  ['jobsBlank',[[split(1,{blank:true}),split(2,{blank:true}),split(3,{blank:true}),split(4)],[split(5)]],
    {halt:true,skip:3,opened:0,info:'列表适配失败'},[]],
  ['jobsAllBlank',[[split(1,{blank:true}),split(2,{blank:true})],[split(3)]],{halt:true,skip:2,opened:0,info:'列表适配失败'},[]],
  ['jobsGate',[[split(1,{noCompany:true,gate:true}),split(2)]],{halt:true,opened:0,info:'验证'},['detail:1']],
  ['jobsMixedOrder',[[split(1),item(2)]],{opened:2},['detail:1',...success(1),...success(2)]],
  ['jobsLaterPage',[[split(1)],[split(2,{noCompany:true,noRef:true})],[split(3)]],{halt:true,skip:1,opened:1,confirmed:1,info:'列表适配失败'},['detail:1',...success(1),'next:1']],
  ['oldPathBadRow',[[item(1,'ok',{company:''}),item(2)]],{skip:1,info:'缺少公司'},success(2)],
  ['anchor',[[item(1,'ok',{anchor:true})]],{},success(1)],
  ['browserBack',[[item(1,'browserBack',{full:true}),item(2)]],{},[...success(1).slice(0,-1),...success(2)]],
  ['stalePanel',[[item(1,'ok',{needDetail:true})]],{halt:true},['detail:1']],
  ['drift',[[item(1),item(2),item(3)]],{confirmed:2},[...success(1),'changed:2',...success(3)]],
  ['sameCompany',[[item(1),item(2,'ok',{company:'示例团队1',job:'演示岗位1'})]],{},[...success(1),...success(2)]],
  ['noBack',single('noBack'),{halt:true,confirmed:1},success(1).slice(0,-1)],
  ['multi',[[item(1),item(2,'rich'),item(3,'dialog')]],{},[...success(1),...success(2),...success(3,true)]],
  ['paginate',[[item(1)],[item(2),item(3)]],{},[...success(1),'next:1',...success(2),...success(3)]],
  ['fullPages',[[item(1,'ok',{full:true})],[item(2,'ok',{full:true}),item(3,'ok',{full:true})]],{},[...success(1),'next:1',...success(2),...success(3)]],
  ['loadMore',[[item(1)],[item(2)]],{},[...success(1),'more:1',...success(2)]],
  ['scroll',[[item(1)],[item(2)]],{},[...success(1),'scroll:1',...success(2)]],
  ['history',[[item(1,'old'),item(2,'reply'),item(3,'ok',{prior:true}),item(4,'beforeReply'),item(5)]],{},
    ['open:1','back:1','open:2','back:2','open:4','back:4',...success(5)]],
  ['dedupe',[[item(1),item(1)],[item(3,'ok',{person:'测试联系人1',company:'示例团队1'}),item(2)]],{},[...success(1),'next:1',...success(2)]],
  ['limitOne',single(),{max:1},success(1)],
  ['attemptLimit',single('old'),{max:1},['open:1','back:1']],
  ['filter',[[item(1,'ok',{active:'15天前活跃'}),item(2,'ok',{desc:'Vue 外派'}),item(3,'ok',{desc:'猎头'}),item(4,'ok',{desc:'非匹配'}),item(5)]],
    {include:'html;VUE，前端\nCSS',exclude:'外派,电话销售'},success(5)],
  ['online',[[item(1,'ok',{active:'1天前活跃'}),item(2)]],{online:true},success(2)],
  ['detail',[[item(1,'ok',{needDetail:true,detail:'CSS 外派'}),item(2,'ok',{needDetail:true,detail:'CSS'})]],{include:'CSS',exclude:'外派'},['detail:1','detail:2',...success(2)]],
  ['detailFull',[[item(1,'ok',{needDetail:'full'}),item(2)]],{},['detail:1',...success(1),...success(2)]],
  ['badDetail',[[item(1,'ok',{needDetail:true,corrupt:true}),item(2)]],{halt:true},['detail:1']],
  ['missingHR',[[item(1,'ok',{missingHR:true}),item(2)]],{skip:1,info:'招聘者'},success(2)],
  ['quota',single(),{halt:true},[]],
  ['blocked',single(),{halt:true},[]],
  ['changed',single(),{halt:true},[]],
  ['dayLimit',single(),{daily:true},[]],
  ['held',single(),{halt:true},[]],
  ['badPhoto',single(),{halt:true},[]],
  ['legacy',single(),{halt:true},[]],
  ['upstream',single(),{halt:true},[]],
  ['guard',single(),{setupOnly:true,max:1,paging:false,include:'前端,Vue,React',exclude:'外包,驻场'},[]],
  ['manual',single('stuck'),{halt:true,manual:true},['open:1','1-image:image/png']],
  ['interruptedAgain',[[item(1,'stuck')]],{halt:true,stop:true,again:true},['open:1','1-image:image/png']],
  ['stop',single('stuck'),{halt:true,stop:true},['open:1','1-image:image/png']],
  ['closeWork',single('stuck'),{halt:true,exit:true},['open:1','1-image:image/png']],
  ['stopBetween',single(),{halt:true,stopBetween:true,confirmed:1},success(1)],
  ['nextOff',[[item(1)],[item(2)]],{paging:false},success(1)],
  ['daySkip',[[item(1)]],{again:true},success(1)],
  ['failedDaySkip',[[item(1,'failure')]],{again:true,halt:true},['open:1','1-image:image/png']],
  ['pageLimit',[[item(1)],[item(2)]],{halt:true,confirmed:1},[...success(1),'next:1']],
  ['badReturn',single('badReturn'),{halt:true,confirmed:1},success(1)],
  ['imUI',[[item(1,'imUI')]],{},success(1)],
  ['jobCard',[[item(1,'legacyJob',{job:'演示岗位'})]],{},success(1)],
  ...['unknown','badname','draft','missing','fileOnly','restricted','dialogBlock','sysLimit','partialHistory','noProof','noSignal','duplicateHeader',
       'openLimit','other','otherJob','otherPerson','earlyClick','noChat'].map(m=>[m,single(m),{halt:true},['open:1']]),
  ...['failure','verify','limit','doubleImage','instantReply','lateGreeting','switch','changeBack','lateFail','briefFail','lateReply','lateSwitch','wrongImage','wrongPixels','badDialog',
       'stuck','unread','localOnly','delayedText','exitPhoto'].map(m=>[m,single(m),{halt:true,photoOnly:true}]),
  ...['textFail','wrongText'].map(m=>[m,single(m),{halt:true,textFailed:true}]),
];
async function run() {
  const browser=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking']});
  let passed=0,failed=0,blocked=0;
  async function test([mode,pages,opts,expected]) {
    const context=await browser.newContext({viewport:{width:1370,height:980},deviceScaleFactor:mode==='guard'?2:1,offline:true,serviceWorkers:'block'});
    const page=await context.newPage();
    const errs=[];
    context.on('page',p=>p.on('pageerror',e=>errs.push(e.message)));
    page.on('pageerror',e=>errs.push(e.message));
    page.setDefaultTimeout(4200);
    const [png,wrong,other]=await page.evaluate(()=>[0,1,2].map(w=>{
      const c=document.createElement('canvas');c.width=w===1?540:360;c.height=w===1?360:540;
      const ctx=c.getContext('2d');ctx.fillStyle=w?'#3bd':'#feb';ctx.fillRect(0,0,c.width,c.height);
      // Original sample artwork for offline tests and the public panel screenshot.
      if(!w) {
        ctx.fillStyle='#e2f2f0';ctx.fillRect(0,0,c.width,c.height);
        ctx.fillStyle='#12585a';ctx.fillRect(0,0,c.width,135);
        ctx.fillStyle='white';ctx.font='bold 72px sans-serif';ctx.fillText('DEMO',68,94);
        for(let i=0;i<5;i++) {
          ctx.fillStyle=i===0?'#007567':'#8dbdbb';
          ctx.fillRect(36,184+i*59,[145,285,253,285,187][i],19);
        }
      }
      return c.toDataURL().split(',')[1];
    }));
    const doc='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>body{font:16px sans-serif}.chat-conversation{width:580px}.chat-record{min-height:100px}img{width:60px}.chat-header span{margin-right:10px}#chat-input{min-height:32px;border:1px solid}article{margin:16px}.demo-hunter::before{content:"猎头"}.job-list-container:has(.job-card-box){float:left;width:36%}.job-detail-box{padding:14px}.job-list-container:has(.job-card-box)~.job-detail-box{margin-left:38%}.chat-dialog{clear:both}</style><body><main></main><script>'+
      simulateChat.toString()+'\n('+boot.toString()+')('+JSON.stringify({pages,mode,markup:chatMarkup})+');</script><script>'+source+'</script></body></html>';
    await context.route('**/*',route=>{
      const u=new URL(route.request().url());
      if (u.hostname==='offline.invalid' && ['/sent.png','/wrong.png','/other.png'].includes(u.pathname))
        return route.fulfill({contentType:'image/png',body:Buffer.from(u.pathname==='/sent.png'?png:u.pathname==='/other.png'?other:wrong,'base64')});
      if (u.hostname==='offline.invalid' && (['/web/geek/job','/web/geek/jobs','/web/geek/chat'].includes(u.pathname)||u.pathname.startsWith('/job_detail/')))
        return route.fulfill({contentType:'text/html; charset=utf-8',body:doc});
      blocked++;return route.abort();
    });
    const q=id=>page.locator('#jobhello-panel').locator('#'+id);
    const log=async()=>page.evaluate(()=>JSON.parse(localStorage.getItem('test-only')||'[]'));
    async function start() {
      await page.goto(mode.startsWith('jobs')?base.replace('/geek/job?', '/geek/jobs?'):base);
      assert.equal(await q('max').count(),1,'missing automatic queue panel');
      assert.equal(await page.locator('#jobhello-panel').locator('header b').innerText(),'JobHello');
      assert((await page.locator('#jobhello-panel').locator('header small').innerText()).includes(value('version')));
      await q('words').fill(word);
      await q('max').fill(String(opts.max||10));
      if (opts.paging===false) await q('paging').uncheck();
      if (opts.online) await q('online').check();
      if (opts.include) await q('include').fill(opts.include);
      if (opts.exclude) await q('exclude').fill(opts.exclude);
      await q('photo').setInputFiles({name:'synthetic-sample.png',mimeType:'image/png',buffer:mode==='badPhoto'?Buffer.from('bad'):Buffer.from(png,'base64')});
      if (mode==='badPhoto') return;
      await q('preview').waitFor({state:'visible'});
      assert(await q('run').isDisabled());
      await q('agree').check();
      if (mode==='guard') {
        if (process.env.JOBHELLO_SCREENSHOT === '1') {
          await page.locator('#jobhello-panel').screenshot({path:path.join(__dirname,'..','docs','panel.png'), animations:'disabled'});
        }
        await q('words').fill('changed');assert(await q('run').isDisabled());return;
      }
      if (opts.daily) await page.evaluate(()=>{
        const d=new Date(), day=[d.getFullYear(),d.getMonth()+1,d.getDate()].join('-');
        GM_setValue('bif:day:v2',{day,count:150});
      });
      if(mode==='held')await page.evaluate(()=>new Promise(resolve=>{navigator.locks.request('bif:auto:v2',()=>new Promise(()=>resolve()));}));
      await q('run').click();
    }
    async function ending() {
      await page.locator('#jobhello-panel').locator('#status:is([data-state="done"],[data-state="stopped"])').waitFor({timeout:64000});
      return q('status').getAttribute('data-state');
    }
    try {
      await start();
      if(opts.input){
        const inChat=opts.input.startsWith('chat');
        await page.waitForFunction(s=>localStorage.getItem('test-only')?.includes(s),inChat?'1-image:image/png':'detail:',{timeout:16000});
        const work=context.pages().find(p=>p!==page);
        if(opts.input==='edit' || opts.input==='chatEdit') {
          await work.locator(inChat?'#chat-input':'.search-input').focus();
          await work.keyboard.insertText('x');
        } else if(opts.input==='key')await work.keyboard.press('Enter');
        else if(opts.input==='point')await work.locator('.city-sel').click();
        else {
          await work.mouse.wheel(0,24);
          await work.keyboard.press('Shift');
          await work.keyboard.press('a');
          await work.keyboard.press('PageDown');
        }
      }
      if(opts.stop || opts.exit || opts.stopBetween || opts.manual) {
        await page.waitForFunction(arg=>localStorage.getItem('test-only')?.includes(arg),opts.stopBetween?'back:1':'1-image:image/png',{timeout:17000});
        const work=context.pages().find(p=>p!==page);
        if(opts.exit) await work.close();
        else if(opts.manual) await work.locator('.chat-header .boss-name').click();
        else if(opts.stop) await work.locator('#jobhello-running').locator('button').click();
        else await q('stop').click();
      }
      if(!opts.setupOnly) {
        assert.equal(await ending(),opts.halt?'stopped':'done');
        const count=opts.confirmed??(opts.halt?0:expected.filter(e=>e.endsWith('-native-text-receipt')).length);
        assert.equal(Number(await q('done').innerText()),count,'success count');
        for(const key of ['opened','skip']) if(key in opts) assert.equal(Number(await q(key).innerText()),opts[key],key);
        if(opts.info) assert((await q('status').innerText()).includes(opts.info),'missing diagnostic: '+opts.info);
        if(opts.event){
          const end=await q('status').innerText();
          assert(end.includes(opts.event) && end.includes('第 1 个扫描项'),'missing safe event or ordinal: '+end);
        }
        if(opts.history) {
          const history=(await q('issueHistory').textContent()).split('\n');
          assert.equal(history.length,opts.history.length);
          opts.history.forEach((why,i)=>assert(history[i].includes('第 '+(i+1)+' 个扫描项')&&history[i].includes(why),history[i]));
          assert(!/示例团队|演示岗位|测试联系人|https:|source=|离线演示/.test(history.join('')));
        }
        if(opts.info && opts.skip && !opts.history) {
          const summary=await q('issueHistory').textContent();
          assert(summary.includes('跳过') && !/示例团队|演示岗位|测试联系人/.test(summary),'missing or unredacted issue history');
          if(opts.info!=='列表适配失败')assert(summary.includes(opts.info),'field reason must remain on screen');
        }
        if(opts.opened===0)assert(!await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('gm-bif:attempt:')||k==='gm-bif:day:v2')),'opening marker without an opening');
      }
      const events=await log();
      assert(!events.some(e=>e.includes('attachment!')));
      if(opts.photoOnly) {
        assert.deepEqual(events.filter(e=>!e.includes('native-image-receipt')),['open:1','1-image:image/png']);
      } else if(opts.textFailed) {
        assert.deepEqual(events.filter(e=>!e.includes('native-text-receipt')),success(1).slice(0,4));
      } else assert.deepEqual(events,expected);
      if(opts.again){
        await page.clock.setFixedTime(new Date(Date.now()+3*86400000));
        await start();assert.equal(await ending(),'done');assert.deepEqual(await log(),events,'cross-day repeat');
        assert.equal(await q('done').innerText(),'0');
      }
      const saved=await page.evaluate(()=>JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith('gm-')))));
      for(const part of [word,'synthetic-sample','测试联系人1','示例团队','data:image',png.slice(0,80)]) assert(!saved.includes(part),'sensitive data persisted');
      assert.deepEqual(errs,[]);
      passed++;console.log('PASS',mode);
    } catch(e){
      failed++;
      console.error('FAIL',mode,e.message.slice(0,400),await log().catch(()=>[]),await q('status').innerText({timeout:800}).catch(()=>''),errs.slice(0,3));
    }finally{await context.close();}
  }
  try{
    const only=process.argv.slice(2);
    const todo=tests.filter(([m])=>!only.length||only.includes(m));
    assert(todo.length);
    await Promise.all(Array.from({length:Math.min(5,todo.length)},async()=>{while(todo.length)await test(todo.shift());}));
    console.log({passed,failed,blocked});if(failed||blocked)process.exitCode=1;
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
