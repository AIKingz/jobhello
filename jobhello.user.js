// ==UserScript==
// @name         JobHello
// @namespace    https://github.com/AIKingz/jobhello
// @version      2.0.2
// @description  BOSS 直聘职位列表助手。核对招聘者、公司与岗位，先发简历图片，获回执后再发通用语。
// @author       AIKingz (JobHello), muyuniao (upstream)
// @homepageURL  https://github.com/AIKingz/jobhello
// @supportURL   https://github.com/AIKingz/jobhello/issues
// @license      MIT
// @match        https://www.zhipin.com/web/geek/job*
// @match        https://www.zhipin.com/web/geek/overseas*
// @match        https://www.zhipin.com/web/geek/chat*
// @match        https://www.zhipin.com/job_detail/*
// @noframes
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @updateURL    https://raw.githubusercontent.com/AIKingz/jobhello/main/jobhello.user.js
// @downloadURL  https://raw.githubusercontent.com/AIKingz/jobhello/main/jobhello.user.js
// ==/UserScript==

/*
Modified from boss-auto-apply.user.js v0.1.0
https://github.com/muyuniao/boss-auto-apply/blob/8eb41fd82e3ac6fdbc2163a63773ba02144175cc/boss-auto-apply.user.js
Retains the visible job card selectors, keyword and activity filters. Replaces
account-dependent extraction and requests with a visible queue. JobHello uses
a new userscript identity. Disable other versions before use. Do not assume
that settings or previous attempts are shared across installations.

MIT License

Copyright (c) 2026 muyuniao

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

(() => {
  'use strict';
  if (window.top !== window || document.getElementById('jobhello-panel')) return;
  // This window owns all queue state and the selected picture. Its same-origin work
  // window can navigate normally; no personal data is sent via URL, storage or messages.
  const WORK_NAME='jobhello-visible-work-';
  if (window.name.startsWith(WORK_NAME) && window.opener) return;
  const LIST_PATH=/^\/web\/geek\/(?:job(?:s|-recommend)?|overseas)(?:\/|$)/;
  const DETAIL_PATH=/^\/job_detail\/[^/]+/;
  const CHAT_PATH=/^\/web\/geek\/chat(?:\/|$)/;
  if (!LIST_PATH.test(location.pathname)) return;
  // Keep the v2 key schema and queue lock for compatibility. GM storage is script-scoped.
  const OTHER_PANEL='#boss-auto-apply-lite-panel,#bif-panel,#bif-running';
  const DAY_KEY='bif:day:v2';
  const MAX_DAY=150;
  const NAV_TIMEOUT=14000;
  const PAUSE=4000;
  const PAGE_PAUSE=3000;
  const DEFAULT_CONFIG = {
    onlyOnlineBoss: false, debug: false, skipHeadhunter: true, activeWithinDays: 14,
    includeDescriptionKeywords: '', excludeDescriptionKeywords: ''
  };
  const SELECTORS = {
    jobCards: [
      ".job-card-wrapper",
      ".job-card-wrap",
      ".job-card-box",
      ".job-list-box .job-card-body",
      ".rec-job-list .job-card-wrapper",
    ],
  };
  const FILTER_KEY = 'bif:filters:v1';
  const LEDGER = 'bif:attempt:v1:';
  const STEP_TIMEOUT = 16000;
  const STABLE = 800;
  const $all = (root, selector) => Array.from(root.querySelectorAll(selector));
  const visible = el => {
    if (!el || !el.isConnected || el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    if (!el.getClientRects().length) return false;
    if (el.checkVisibility) return el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true});
    const style = el.ownerDocument.defaultView.getComputedStyle(el);
    return style.visibility === 'visible' && style.display !== 'none' && style.opacity !== '0';
  };
  const showing = (root, sel) => $all(root, sel).filter(visible);
  const displayed = el => visible(el) ? normalizeText(el.innerText || '') : '';
  const labelOf = el => normalizeText(el?.getAttribute('aria-label') || el?.title || displayed(el));
  const disabled = el => !el || el.matches(':disabled,[readonly]') ||
    !!el.closest('[aria-disabled="true"],.disabled,.is-disabled,[inert]') ||
    el.ownerDocument.defaultView.getComputedStyle(el).pointerEvents === 'none';
  const delay = ms => new Promise(resolve => setTimeout(resolve,ms));

  function normalizeText(value) {
    return String(value || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function splitKeywords(value) {
    return String(value || "")
      .split(/[，,\n;]/)
      .map((item) => normalizeText(item).toLowerCase())
      .filter(Boolean);
  }

  function textHasAny(text, keywords) {
    const normalized = normalizeText(text).toLowerCase();
    return keywords.some((keyword) => normalized.includes(keyword));
  }

  function textHasInclude(text, keywords) {
    if (keywords.length === 0) return true;
    return textHasAny(text, keywords);
  }

  function fuzzyText(job, detail) {
    return [
      job.jobName,
      job.brandName,
      job.salaryDesc,
      job.cityName,
      job.areaDistrict,
      job.businessDistrict,
      job.brandScaleName,
      job.brandIndustry,
      Array.isArray(job.jobLabels) ? job.jobLabels.join(" ") : job.jobLabels,
      Array.isArray(job.skills) ? job.skills.join(" ") : job.skills,
      detail?.postDescription,
      detail?.address,
      detail?.activeTimeDesc,
    ]
      .map(normalizeText)
      .filter(Boolean)
      .join(" ");
  }

  function getJobCardElements(doc) {
    // A single selector list preserves page order across the old and new layouts.
    const nodes=showing(doc,SELECTORS.jobCards.join(',')).filter(el=>{
      const section=el.closest('.job-list-container,.job-list-box,'+DETAILS);
      return !el.closest(CHAT+','+FEED) && !section?.matches(DETAILS) &&
        el.querySelectorAll('.job-card-box').length<2;
    });
    return topmost(nodes);
  }

  function parseActiveDays(value) {
    const text = String(value || "");
    if (!text || /刚刚|今日|今天|当前|在线|分钟|小时/.test(text)) return 0;

    let match = text.match(/(\d+)\s*日/);
    if (match) return Number(match[1]);

    match = text.match(/(\d+)\s*天/);
    if (match) return Number(match[1]);

    match = text.match(/(\d+)\s*周/);
    if (match) return Number(match[1]) * 7;

    match = text.match(/(\d+)\s*月/);
    if (match) return Number(match[1]) * 30;

    match = text.match(/(\d+)\s*年/);
    if (match) return Number(match[1]) * 365;

    if (/周/.test(text)) return 7;
    if (/月/.test(text)) return 30;
    if (/年/.test(text)) return 365;
    return Number.POSITIVE_INFINITY;
  }

  function applyFilters(job, detail, config) {
    if (!job?.jobName || !job.brandName) return {ok:false, reason:'缺少公司或职位'};
    if (job.contact) return {ok:false, reason:'职位卡显示已沟通'};
    if (
      config.skipHeadhunter &&
      (job.goldHunter === 1 ||
        job.goldHunter === "1" ||
        /猎头/.test(job.rawText))
    ) {
      return { ok: false, reason: "过滤猎头" };
    }
    if (config.onlyOnlineBoss && !job.bossOnline) return {ok:false,reason:'无法确认 BOSS 在线'};
    if (config.activeWithinDays > 0 && detail?.activeTimeDesc) {
      const activeDays = parseActiveDays(detail.activeTimeDesc);
      if (Number.isFinite(activeDays) && activeDays > config.activeWithinDays) {
        return {
          ok: false,
          reason: "boss活跃度未达标,已过滤",
        };
      }
    }

    const includeDesc = splitKeywords(config.includeDescriptionKeywords);
    const excludeDesc = splitKeywords(config.excludeDescriptionKeywords);
    if (includeDesc.length || excludeDesc.length) {
      const text = fuzzyText(job, detail);
      if (!textHasInclude(text, includeDesc))
        return { ok: false, reason: "岗位详情不包含指定关键词" };
      if (excludeDesc.length && textHasAny(text, excludeDesc))
        return { ok: false, reason: "岗位详情命中排除关键词" };
    }
    return {ok:true};
  }


  const host = document.createElement('div');
  host.id = 'jobhello-panel';
  const ui = host.attachShadow({mode:'closed'});
  ui.innerHTML = `<style>
:host{all:initial;position:fixed;z-index:2147483646;bottom:14px;right:14px;width:min(342px,96vw);font:13px/1.55 "Microsoft YaHei",system-ui,sans-serif;color:#153142;background:#fff;border:1px solid #c9dbdf;border-radius:15px;box-shadow:0 10px 36px #12395029;overflow:hidden;color-scheme:light}
*{box-sizing:border-box} [hidden]{display:none!important}
header,.line{display:flex;align-items:center;justify-content:space-between;gap:8px}
header{background:#113f49;color:#fff;padding:10px 13px;font-size:15px;letter-spacing:.4px}
header b{font-size:18px;letter-spacing:-.3px}header small{font-size:12px;color:#b0e1db;margin-left:9px}
.keyword{display:grid;grid-template-columns:3.2em 1fr;align-items:center;gap:6px;color:#36505a;font-size:12px}
.keyword textarea{min-width:0;font-size:13px;margin:3px 0 5px}
main{padding:12px 14px;max-height:calc(95vh - 55px);overflow-y:auto;overscroll-behavior:contain}
details{border-bottom:1px solid #dbe6e9;margin-bottom:9px;padding-bottom:8px}
summary{font-weight:700;cursor:pointer;margin-bottom:5px}small,.sub{font-size:12px;color:#516976}
button,input,textarea{font:inherit;color:inherit}
button,.file{font-weight:600;cursor:pointer;border:1px solid #bfd4d9;border-radius:8px;background:#eef6f7;padding:6px 9px;line-height:1.45;text-align:center}
button:hover,.file:hover{background:#daeef0}button:disabled,.disabled{opacity:.52;cursor:not-allowed}
button:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid #089083;outline-offset:2px}
#fold{background:transparent;color:white;border-color:#548993;padding:2px 7px;font-size:12px}
.line>*{min-width:0}input[type="checkbox"]{vertical-align:middle;accent-color:#08766f}
textarea{display:block;resize:vertical;padding:6px 8px;background:#fbfdfd;border:1px solid #c7d8de;border-radius:7px;width:100%;margin:4px 0 7px;min-height:34px}
#max{width:68px;border:1px solid #adc8cf;border-radius:7px;padding:4px 5px}
.file{display:block;position:relative;margin:5px 0;overflow:hidden;background:#e2f2f0;color:#12645c}
.file:focus-within{outline:2px solid #089083}#photo{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
#caption{margin-bottom:7px}#labels{overflow-wrap:anywhere}
#preview{display:block;max-width:100%;height:100px;object-fit:contain;background:#eff4f5;margin:6px auto;cursor:zoom-in}
#preview.big{height:auto;width:100%;cursor:zoom-out}
#target,#picked,#status,#caption,#filterTip{overflow-wrap:anywhere}#target{padding:5px 0;font-weight:600}
#confirm{font-size:12px;display:block;margin:3px 0 10px}
#run{background:#007567;color:#fff;border-color:#007567;flex:1}#stop{color:#a13522;background:#fff3ef;border-color:#ebc7be}
#status{padding:8px 10px;background:#f0f5f7;border-radius:8px;margin-top:8px;font-size:12px}
#status[data-state="done"],#status[data-state="armed"]{background:#e1f6ed;color:#075646}
#status[data-state="stopped"],#status[data-state="skipped"]{background:#fff1e4;color:#853612}
#issueHistory,#trace{font-size:11px;white-space:pre-line;max-height:80px;overflow-y:auto;color:#526674}
.stats{display:grid;grid-template-columns:repeat(5,1fr);background:#eaf4f4;border-radius:9px;gap:2px;margin:0 0 10px;padding:8px 5px;text-align:center;color:#36505a;font-size:12px}
.stats b{display:block;font-size:18px;line-height:1.3;font-variant-numeric:tabular-nums;color:#15545b}
.stats div:nth-child(4) b{color:#00796b}
#target{font-weight:500;font-size:12px}
#confirm{margin:8px 0 10px}
#summary{margin:3px 0 7px}
</style>
<header><div><b>JobHello</b><small>自动投递 · 2.0.2</small></div><button id="fold">收起</button></header>
<main>
<div class="stats"><div><b id="pages">1</b>页次</div><div><b id="seen">0</b>扫描</div><div><b id="opened">0</b>开聊</div><div><b id="done">0</b>完成</div><div><b id="skip">0</b>跳过</div></div>
<details id="filterBox" open>
 <summary>职位筛选 <small>从当前列表开始</small></summary>
 <div class="line"><label><input type="checkbox" id="online"> 仅在线 BOSS</label><label><input type="checkbox" id="debug"> 调试日志</label></div>
 <label class="keyword">包含词<textarea rows="1" id="include" aria-label="岗位详情包含关键词" placeholder="任一匹配，例如 前端,Vue"></textarea></label>
 <label class="keyword">排除词<textarea rows="1" id="exclude" aria-label="岗位详情排除关键词" placeholder="任一排除，例如 外包,驻场"></textarea></label>
 <div class="line"><label>最多开聊 <input type="number" min="1" max="150" step="1" value="10" id="max"> 人</label><label><input type="checkbox" id="paging" checked> 自动翻页</label></div>
 <div id="summary" class="sub">仅统计已确认的图文组合。开聊也会占用平台机会。</div>
</details>
<div class="line"><b>1　简历图片</b><button id="clearPhoto">移除</button></div>
<label class="file"><span id="chooseCaption">选择图片</span><input id="photo" type="file" aria-label="选择简历图片" accept="image/png,image/jpeg,.jpg,.jpeg,.png"></label>
<img id="preview" hidden alt="简历图片预览" title="点按放大或缩小"><div class="sub" id="caption">只选一张已脱敏的 PNG 或 JPG，本地预览。</div>
<label for="words"><b>2　图片确认后发送的通用语</b></label>
<textarea id="words" rows="3" placeholder="输入统一问候语，所有符合条件的招聘者将收到相同内容" autocomplete="off"></textarea>
<div id="target">一次启动，按列表顺序逐个核对并发送。</div>
<label id="confirm"><input type="checkbox" id="agree"> 已核对搜索范围、上限及图文，授权向本轮匹配的招聘者自动开聊、先发图再发文字。</label>
<div class="line"><button disabled id="run">启动自动投递</button><button disabled id="stop">停止</button></div>
<details id="issues" hidden><summary id="issueSummary"></summary><div id="issueHistory"></div></details>
<div id="status" role="status" aria-live="polite" data-state="idle">尚未启动。请保留本页，操作会在单独的可见窗口中进行。</div><div id="trace" hidden></div>
</main>`;
  document.body.append(host);
  const $ = id => ui.getElementById(id);
  const config = {...DEFAULT_CONFIG};
  const formFields = {online:'onlyOnlineBoss', debug:'debug', include:'includeDescriptionKeywords', exclude:'excludeDescriptionKeywords'};
  let picture=null, running=null, version=0, fileVersion=0;
  function targetLabel(b) {
    if(!b.target)return '';
    const name=[b.target.company,b.target.person,b.target.job].filter(Boolean).join(' · ');
    return '第 '+b.seen+' 个扫描项'+(name?' · '+name:'');
  }
  function paint(b) {
    for (const id of ['pages','seen','opened','done','skip']) $(id).textContent=String(b[id]);
    const name=targetLabel(b);
    $('target').textContent=name||'正在检查职位列表。';
    if (b.badge && b.badge.box.isConnected) {
      b.badge.caption.textContent='JobHello · 开聊 '+b.opened+' / '+b.max+'　完成 '+b.done+'　跳过 '+b.skip;
      const status=$('status').textContent;
      b.badge.line.textContent=(name?name+'　':'')+(name && status.startsWith(scanNote(b))?status.slice(scanNote(b).length):status);
    }
  }
  function show(state, text) {
    $('status').dataset.state = state;
    $('status').textContent = text;
    if (config.debug) {
      // Never log message bodies, file names, recipient names, or page contents.
      $('trace').textContent = [new Date().toLocaleTimeString()+' '+text,...$('trace').textContent.split('\n')].slice(0,6).join('\n');
    }
    if(running)paint(running);
  }
  function invalidate(notice='配置已更新，请核对后启动。'){
    ++version;
    $('agree').checked=false;
    $('run').disabled=true;
    if (!running) show('idle',notice);
  }
  function busy(on) {
    for(const el of ui.querySelectorAll('input,textarea,button')) if(el.id!=='fold')el.disabled=on;
    $('agree').checked=false;
    $('run').disabled=true;
    $('stop').disabled=!on;
  }
  $('fold').onclick = () => {
    const main = ui.querySelector('main');
    main.hidden = !main.hidden;
    $('fold').textContent = main.hidden ? '展开' : '收起';
  };
  function filters() {
    let saved;
    try { saved = GM_getValue(FILTER_KEY,{}); } catch { saved = {}; }
    for (const [id,prop] of Object.entries(formFields)) {
      const field = $(id);
      const key = field.type === 'checkbox' ? 'checked' : 'value';
      if (typeof saved?.[prop] === typeof config[prop]) config[prop] = saved[prop];
      field[key] = config[prop];
      field.addEventListener('input', () => {
        config[prop] = field[key];
        $('trace').hidden = !config.debug;
        if (id!=='debug') invalidate();
        try {
          GM_setValue(FILTER_KEY,Object.fromEntries(Object.values(formFields).map(p=>[p,config[p]])));
        } catch { show('stopped','筛选设置保存失败。请检查脚本管理器权限。'); }
      });
    }
    $('trace').hidden = !config.debug;
  }
  $('agree').onchange=()=>{ $('run').disabled=!!running||!$('agree').checked; };
  for(const id of ['max','paging','words'])$(id).oninput=()=>invalidate();
  filters();
  function clearPicture() {
    ++fileVersion;
    if (picture) URL.revokeObjectURL(picture.url);
    picture = null;
    $('photo').value = '';
    $('chooseCaption').textContent = '选择图片';
    $('preview').removeAttribute('src');
    $('preview').hidden = true;
    $('preview').classList.remove('big');
    $('caption').textContent = '只选一张已脱敏的 PNG 或 JPG，本地预览。';
    invalidate('未选择图片。');
  }
  $('clearPhoto').onclick = clearPicture;
  $('preview').onclick = () => $('preview').classList.toggle('big');
  $('photo').onchange = async () => {
    const files = Array.from($('photo').files);
    clearPicture();
    const seq = fileVersion;
    if (!files.length) return;
    const type = files[0].type;
    if (files.length !== 1 || !['image/jpeg','image/png'].includes(type) || files[0].size === 0) {
      show('stopped','请只选择一张有效的 JPG 或 PNG 图片。');return;
    }
    let url;
    try {
      // Snapshot the selected bytes now. Never store the original name, path or file.
      const bytes = await files[0].arrayBuffer();
      const magic = new Uint8Array(bytes,0,Math.min(8,bytes.byteLength));
      const sig = type === 'image/png' ? [137,80,78,71,13,10,26,10] : [255,216,255];
      if (!sig.every((n,i)=>magic[i]===n)) throw Error();
      const file = new File([bytes],type === 'image/jpeg' ? 'resume.jpg' : 'resume.png',{type});
      url = URL.createObjectURL(file);
      const image = new Image(); image.src = url;
      await image.decode();
      if (seq !== fileVersion) { URL.revokeObjectURL(url);return; }
      if (!image.naturalWidth || !image.naturalHeight) throw Error();
      picture = {file,url,image,width:image.naturalWidth,height:image.naturalHeight};
      $('chooseCaption').textContent = '已选 1 张图片 · 重新选择';
      $('preview').src = url;
      $('preview').hidden = false;
      $('caption').textContent = picture.width+' × '+picture.height+' · '+Math.ceil(file.size/1024)+' KB · 点图放大核对';
      show('idle','已在本机预览。请核对图片、文字和投递范围。');
    } catch {
      if (url) URL.revokeObjectURL(url);
      if (seq === fileVersion) show('stopped','图片无法解码，请改选真实的 PNG 或 JPEG 文件。');
    }
  };

  class Halt extends Error {
    constructor(message,kind='stopped') { super(message); this.kind=kind; }
  }
  function requireThat(ok,message) { if (!ok) throw new Halt(message); }
  function unique(nodes,note) {
    const set = [...new Set(nodes)];
    requireThat(set.length === 1,note);return set[0];
  }
  // Restrict all controls to a single visible chat. Never search for a generic file field.
  const CHAT = '.chat-conversation,.im-ui-chat-container,.chat-main,.chat-window,.chat-dialog,.chat-container,.chat-wrap,.chat-box';
  const FEED = '.chat-record,.chat-message .im-list,.im-ui-message-list,.im-ui-chat-message-list,.chat-history,[role="log"]';
  const HEAD = '.chat-header,.chat-head,.chat-title,.chat-info,.chat-user-info,.conversation-header,.chat-top,.chat-boss-info,.im-ui-chat-header,.im-ui-chat-title,.message-header,.boss-info,.chat-job,.chat-position,.job-info,.job-card,.job-card-wrap,.position-info';
  const OUT = '.item-myself,.im-ui-message-item-send,.message-item.self,.message-item.is-self,.message-item.outgoing';
  const IN = '.item-friend,.im-ui-message-item-receive,.message-item.incoming,.message-item.other,.message-item.is-other';
  const SYS = '.item-system,.message-system,.system-tip,.system-message,.message-tip,.message-time,.chat-time,.timestamp,.im-ui-message-item-system,.im-ui-message-item-time,.job-card,.job-card-wrap,.chat-job,.empty-tip,.empty-state';
  const MSG = '.message-item,.im-ui-message-item,'+OUT+','+IN;
  const CHECK = '.dialog-wrap,.dialog-container,.dialog-content,.modal,.ui-dialog,[role="dialog"],[aria-modal="true"],.im-ui-modal,.send-image-dialog,.image-send-dialog,.image-preview-dialog';
  const ALERT = '[role="alert"],.toast,.toast-content,.tip-error,.error-tip,.ui-toast,.ui-tooltip,.message-warning,.chat-limit,.chat-notice,.system-tip,.system-message,.warning-tip,.im-ui-toast,.chat-remind,.message-error,.error-message,.limit-tip';
  const WARNING = /验证码|安全验证|人机验证|滑块验证|请.{0,4}验证|风险提示|操作频繁|过于频繁|已达上限|今日.{0,14}上限|沟通上限|次数不足|额度不足|账号异常|帐号异常|禁止发送|限制发送|无法发送|发送受限|暂不能|暂时无法|等待对方回复|对方回复后|需要对方|请先.{0,6}回复|暂不支持|不支持发送|无法沟通|请.{0,4}登录|登录失效|连接断开|网络异常|断开连接|开聊提醒|发送失败|上传失败|文件过大|图片过大|重新发送|重试/;
  const SCREEN = '.verify-wrap,.verify-dialog,.captcha-wrapper,.nc-container,.geetest_panel,.geetest_holder,iframe[title*="验证"],.security-check,.login-dialog,.login-modal';
  const idParts = {
    person:['.boss-name,.recruiter-name,.hr-name,.chat-user-name,.user-name','.name,.nick-name,.nickname,.name-text'],
    company:['.company-name,.brand-name,.company-text,.company,.company-info .name','.corp-name,.brand'],
    job:['.job-name,.job-title,.position-name,.position-title,.chat-job-name,.job-text','.job-info .name,.chat-job .name,.job-card .name,.chat-position .name']
  };
  const names = {person:'招聘者', company:'公司', job:'岗位'};
  const selectedRow = '.friend-content.active,.friend-content.selected,.friend-content[aria-selected="true"],.friend-content-warp.active .friend-content,.user-list .cur .friend-content';
  const compact = v => normalizeText(v).normalize('NFKC').toLowerCase().replace(/\s+/g,'');
  const rawEditor = e => (e.tagName==='TEXTAREA' ? e.value : e.innerText).replace(/\r\n?/g,'\n');
  function topmost(list) {return list.filter(n=>!list.some(o=>o!==n && o.contains(n)));}
  function domText(root, selectors, accept=()=>true) {
    for (const selector of selectors) {
      const text = displayed(showing(root,selector).find(accept));
      if (text) return text;
    }
    return '';
  }
  function onlineNow(root,text,accept=()=>true) {
    return showing(root,'.boss-online,.online-icon,[aria-label="在线"]').some(accept) ||
      /(^|\s)(当前)?在线(\s|$)/.test(text);
  }
  // Durable marker keyed only by normalized, visible company + recruiter. No day reset.
  async function ledgerKey(a) {
    requireThat(crypto.subtle && navigator.locks && typeof GM_getValue==='function' &&
      typeof GM_setValue==='function','浏览器不支持本地防重存储或跨页互斥。');
    const bytes=new TextEncoder().encode(JSON.stringify([compact(a.company),compact(a.person)]));
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    return LEDGER+Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
  }
  function unused(key) {
    const stage=GM_getValue(key,'');
    if (stage !== '') throw new Halt('该公司与招聘者已有发送或待核实记录，跨日仍跳过。','skipped');
  }
  function saveStage(key,stage) {
    GM_setValue(key,stage);
    requireThat(GM_getValue(key,'')===stage,'防重记录未确认写入，已停止。');
  }


  const COMPOSER='.chat-editor textarea,.chat-editor [contenteditable="true"],#chat-input,.im-ui-chat-input textarea,.im-ui-chat-input [contenteditable="true"],.message-controls [contenteditable="true"]';
  const isChat=d=>showing(d,COMPOSER).length>0;
  const LOADING='.job-list-loading,.list-loading,.job-loading,.job-detail-loading,[aria-busy="true"].job-list-container';
  function stopNow(b,why='已请求停止。') {
    if (!b || b!==running || b.halt) return;
    b.halt=new Halt(why);
    show('stopped',scanNote(b)+why+' 不再提交后续操作。');
  }
  const scanNote=b=>b?.seen?'第 '+b.seen+' 个扫描项 · ':'';
  // This guard covers both browsing and delivery. Never log key values, pasted
  // text, or editor contents. Actual edits also have their own trusted events.
  const inputEvents=['pointerdown','touchstart','click','keydown','beforeinput','input','change',
    'compositionstart','cut','paste','drop','submit'];
  function interferes(e,box) {
    if(!e.isTrusted || e.target===box)return false;
    if(e.type!=='keydown')return true;
    if(['Shift','Control','Alt','Meta','CapsLock','NumLock','ScrollLock'].includes(e.key))return false;
    if(e.ctrlKey || e.altKey || e.metaKey || e.isComposing)return true;
    if(e.target?.isContentEditable || e.target?.closest?.(
      'input,textarea,select,button,a[href],[role="textbox"],[role="combobox"],[role="listbox"],[role="button"],[role="option"],[role="slider"]'
    ))return true;
    return e.key.length!==1 && !['PageUp','PageDown','Home','End','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key);
  }
  function active(b) {
    if (b.halt) throw b.halt;
    requireThat(running===b && b.rev===version && b.photo===picture && b.word===$('words').value.trim(),
      '控制页或本轮设置已变化。');
    requireThat(b.work && !b.work.closed,'工作窗口已关闭或被浏览器拦截。');
  }
  function pageSafety(d) {
    requireThat(!d.hidden,'工作页已隐藏。');
    requireThat(!d.querySelector(OTHER_PANEL),'请停用旧版或其他投递脚本，刷新列表后再使用 JobHello。');
    requireThat(!showing(d,SCREEN).length,'工作页需要验证或登录。');
    const warnings=showing(d,ALERT+','+CHECK).filter(x=>!x.querySelector(COMPOSER));
    for(const el of warnings){
      const label=displayed(el);
      requireThat(!WARNING.test(label),'平台限制、验证或异常提示，已停止。');
      if(el.matches('[role="alert"],.toast,.ui-toast,.im-ui-toast,.chat-limit,.message-error') && label &&
        !/^(?:图片)?(?:上传成功|发送成功)$/.test(label))throw new Halt('未知平台提示，已停止。');
    }
  }
  function watchPage(b,d) {
    if (b.doc===d) return;
    b.unwatch?.();
    b.doc=d;
    const box=d.createElement('div');
    box.id='jobhello-running';
    const root=box.attachShadow({mode:'closed'});
    root.innerHTML='<style>:host{position:fixed;bottom:10px;left:10px;z-index:2147483646;pointer-events:none;color:white;background:#103f49;padding:10px 14px;border-radius:12px;max-width:min(460px,78vw);font:13px/1.45 system-ui,sans-serif;box-shadow:0 3px 15px #15334233}button{pointer-events:auto;float:right;border:none;font-weight:600;border-radius:6px;background:#fff;color:#882909;margin-left:12px;padding:6px 14px;cursor:pointer}small{display:block;margin-top:4px;overflow-wrap:anywhere;color:#d5f1ee}</style><button>停止</button><b></b><small></small>';
    const button=root.querySelector('button');
    button.onclick=()=>stopNow(b);
    d.body.append(box);
    b.badge={box,button,caption:root.querySelector('b'),line:root.querySelector('small')};
    paint(b);
    const user=e=>{if(interferes(e,box))stopNow(b,'工作页交互已中断队列（'+e.type+'）。');};
    for(const evt of inputEvents)d.addEventListener(evt,user,true);
    const watch=new MutationObserver(changes=>{
      if (b.doc!==d || running!==b || b.halt) return;
      try {
        if (b.work.document!==d) return;
        checkSelection(b,d);
        for(const change of changes) for(const node of change.addedNodes) {
          if(node.nodeType===1 && node.matches(ALERT+','+SCREEN+','+CHECK) && !node.querySelector(COMPOSER) &&
            WARNING.test(node.textContent))throw new Halt('出现限制或验证提示。');
        }
        pageSafety(d);
      } catch(err){stopNow(b,err instanceof Halt?err.message:'工作窗口已不可访问。');}
    });
    watch.observe(d.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','class','style','aria-hidden','aria-selected','aria-current']});
    b.unwatch=()=>{
      watch.disconnect();
      for(const evt of inputEvents)d.removeEventListener(evt,user,true);
      button.disabled=true;
      button.textContent='已结束';
    };
  }
  function live(b) {
    active(b);
    let d;
    try {d=b.work.document;}catch{throw new Halt('工作窗口跨域或浏览器隔离，已停止。');}
    if(!d || d.URL==='about:blank' || !d.body || d.readyState==='loading')return null;
    requireThat(d.location.origin===location.origin &&
      [LIST_PATH,CHAT_PATH,DETAIL_PATH].some(re=>re.test(d.location.pathname)),'工作窗口离开了支持的职位或聊天页。');
    pageSafety(d);
    watchPage(b,d);
    return d;
  }
  function samePage(b,d) {
    requireThat(live(b)===d,'工作页在操作前发生变化。');
    checkSelection(b,d);
  }
  async function pause(b,ms) {
    const until=performance.now()+ms;
    while(performance.now()<until){
      active(b);
      await delay(Math.min(120,until-performance.now()));
    }
    active(b);
  }
  // A transition is observed, never replayed. No second click on timeout.
  async function awaitView(b,predicate,reason,stable=270,timeout=NAV_TIMEOUT) {
    const end=performance.now()+timeout;
    let last=null,first=0,old=null;
    while(performance.now()<end) {
      const d=live(b);
      const hit=d && !showing(d,LOADING).length && predicate(d);
      if(!hit){old=null;last=null;}
      else if(old!==d || last!==hit.stamp){old=d;last=hit.stamp;first=performance.now();}
      else if(performance.now()-first>=stable)return hit;
      await delay(110);
    }
    throw new Halt(reason);
  }
  function allowedAction(b,d,el) {
    samePage(b,d);
    requireThat(el?.ownerDocument===d && visible(el) && !disabled(el),'网页按钮不可用。');
    el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    const r=el.getBoundingClientRect();
    const hit=d.elementFromPoint(Math.max(1,Math.min(d.documentElement.clientWidth-1,r.left+r.width/2)),
      Math.max(1,Math.min(d.documentElement.clientHeight-1,r.top+r.height/2)));
    requireThat(r.width>0 && r.height>0 && hit && (hit===el || el.contains(hit)),'网页控件被遮挡或不可点击。');
    if(el.matches('a[href]') && !el.getAttribute('href').startsWith('#')) {
      const href=el.getAttribute('href').trim();
      // A no-op anchor can be a visible button with a normal click handler.
      if (/^javascript:\s*(?:void\(\s*0\s*\))?;?$/i.test(href)) return;
      const u=new URL(el.href,d.URL);
      requireThat(u.origin===location.origin && [LIST_PATH,DETAIL_PATH,CHAT_PATH].some(re=>re.test(u.pathname)) &&
        !el.hasAttribute('download'),'不是已识别的站内职位或聊天链接。');
    }
  }
  function clickOne(b,d,el) {
    allowedAction(b,d,el);
    // Keep a normal, visible, same-origin anchor in the existing work window.
    if(el.matches('a[target="_blank"][href]')){
      const target=el.target;
      try {el.target='_self';el.click();} finally {el.target=target;}
    } else el.click();
  }
  function dayId() {
    const date=new Date();
    return [date.getFullYear(),date.getMonth()+1,date.getDate()].join('-');
  }
  function todayCount() {
    const data=GM_getValue(DAY_KEY,null);
    if(data===null)return 0;
    requireThat(typeof data.day==='string' && Number.isInteger(data.count) && data.count>=0,'本地计数不可用。');
    return data.day===dayId()?data.count:0;
  }
  function reserve(b,key) {
    unused(key);
    const count=todayCount()+1;
    requireThat(count<=MAX_DAY && b.opened<b.max,'已达本轮或今日开聊上限。');
    GM_setValue(DAY_KEY,{day:dayId(),count});
    requireThat(todayCount()===count,'本地次数无法保存。');
    saveStage(key,'opening');
    b.opened++;
    b.lastOpen=performance.now();
  }


  const DETAILS='.job-detail-box,.job-detail-container,.job-detail-panel,.job-detail-wrap,.job-detail-wrapper,.job-detail-side,.job-detail-page,.job-detail-section,.job-detail-right';
  const ACTIONS='button,a,[role="button"],.btn-startchat,.btn-start-chat,.btn-chat,.start-chat-btn,.btn-communicate';
  const START=/^(立即沟通|立即开聊|发起沟通|开始沟通|去沟通)$/;
  const PRIOR=/已沟通|继续沟通|沟通过|已有沟通|沟通中|已投递|已申请/;
  const ORG_FOOTER='.job-card-footer .boss-name,a.boss-info[href*="/gongsi/"] .boss-name,.job-card-footer .boss-info .name';
  const CO_AREA='.job-card-footer,.company-info,.job-company-info,.job-company,.job-detail-company,.info-company,.company-card,a[href*="/gongsi/"]';
  const HR_AREA='.job-boss-info,.job-author,.info-public,.recruiter-info,.hr-info';
  const RELATED='.recommend-list,.related-jobs,.job-recommend-list,.similar-jobs,.similar-job,.recommend-job,.job-recommend,.recommend-item,.recommend-jobs,.job-related,.job-card-box,.job-card-wrapper,.job-card-wrap,.job-card-body';
  const DESCRIPTION='.job-description,.job-desc,.job-sec-text,.job-detail-desc,.job-content-text,.description,.job-detail-text,.job-duty';
  const HR_GROUP=HR_AREA+',.boss-info,.job-boss,.boss-info-box';
  const SPLIT_PATH=/^\/web\/geek\/jobs\/?$/;
  const TITLE='.job-name,.position-name,.job-detail-title,.job-info .name,.job-title a,.job-title';
  const nameSelectors=['.job-name','.position-name','.job-banner .name h1','.job-banner h1','.job-detail-title','.job-title a','.job-title .name','.job-info .name','.job-title'];
  const orgSelectors=['.company-name','.company-text .name','.company-info .name','.brand-name','.job-company-info .name','.job-detail-company .name','.info-company .name','.job-company .name','.company-info h2','.company-card .name',ORG_FOOTER];
  const hrSelectors=['.job-boss-info .boss-name','.job-boss-info .name','.job-boss-name','.recruiter-name','.hr-name','.job-author .name','.info-public .name','.boss-info .name','.boss-name','.info-public'];
  const HUNTER_ICON='.icon-headhunter,.icon-head-hunter,.icon-hunter,.head-hunter,.headhunter,.headhunter-tag,.hunter-tag,.tag-hunter,.job-tag-hunter,.is-headhunter,.is-hunter,.hunter-icon';
  const BADGES='.job-card-box,.job-info,.job-title,.job-card-header,.job-card-tag,.job-label,.job-tag,.job-tag-icon,.job-badge,.badge,.tag,.icon';
  const AMBIGUOUS=/…|\.\.\.|\*{2,}/;
  const cardActive=el=>el.matches('.active,.selected,.cur,.is-active,[aria-selected="true"],[aria-current="true"]') ||
    !!el.querySelector(':is(.job-card-box,.job-card-body):is(.active,.selected,.is-active,[aria-selected="true"],[aria-current="true"])');
  const fields=[['brandName','公司'],['jobName','岗位'],['recruiter','招聘者']];
  const missing=(job,primary=false)=>fields.filter(([key])=>(!primary || key!=='recruiter') && !job[key]).map(([,label])=>label);
  const listGrace=2400, detailGrace=4000;
  function hunterMark(root,raw,accept) {
    if(/猎头/.test(raw) || root.matches(HUNTER_ICON) || showing(root,HUNTER_ICON).some(accept))return true;
    const label=/猎头|head[- ]?hunter/i;
    for(const el of [root,...showing(root,'[title],[aria-label],[alt]').filter(accept)]){
      if(['title','aria-label','alt'].some(k=>label.test(el.getAttribute(k)||'')))return true;
    }
    // CSS corner ribbons do not contribute to innerText.
    const win=root.ownerDocument.defaultView;
    for(const el of [root,...showing(root,BADGES).filter(accept)]){
      for(const side of ['::before','::after']){
        const css=win.getComputedStyle(el,side);
        if(css.display!=='none' && css.visibility==='visible' && css.opacity!=='0' && label.test(css.content))return true;
      }
    }
    return false;
  }
  const ACTIVE_SUFFIX=/(?:当前在线|在线|(?:刚刚|今日|今天|昨日|昨天|\d+\s*(?:分钟|小时|天|日|周|月)(?:内|前)?)活跃)$/;
  function cleanName(v){return normalizeText(v.split(/\s*[·•|｜]\s*/)[0].replace(ACTIVE_SUFFIX,''));}
  function fieldText(el) {
    const value=displayed(el);
    const title=normalizeText(el.title);
    // An explicit ellipsis can be expanded only by a matching visible tooltip.
    if(value && /(?:…|\.\.\.)$/.test(value) && !AMBIGUOUS.test(title)){
      const prefix=compact(value.replace(/(?:…|\.\.\.)$/,''));
      if(prefix && compact(title).startsWith(prefix))return title;
    }
    return value;
  }
  function readField(root,selectors,label,issues,accept=()=>true,parse=v=>v) {
    for(const sel of selectors) {
      const hits=showing(root,sel).filter(accept).map(el=>parse(fieldText(el))).filter(Boolean);
      if(!hits.length)continue;
      if(new Set(hits.map(compact)).size!==1 || hits[0].length>100 || AMBIGUOUS.test(hits[0])){
        issues.push(label+'截断或不唯一');
        return '';
      }
      return hits[0];
    }
    return '';
  }
  // Never use a description, a related vacancy or a company page as evidence
  // for the currently selected job. Only compare paths, never query strings.
  function primaryField(root,el) {
    const other=el.closest(RELATED+','+DESCRIPTION);
    return !other || !root.contains(other);
  }
  function detailText(root) {
    // Do not let a recommendation satisfy a filter for the current vacancy.
    // Keep innerText for ordinary branches and never modify the live panel.
    const excluded=new Set(showing(root,RELATED));
    if(!excluded.size)return displayed(root);
    const parents=new Set();
    for(const el of excluded){
      for(let p=el.parentElement;p && p!==root;p=p.parentElement)parents.add(p);
    }
    function read(node) {
      if(node.nodeType===3)return node.textContent;
      if(node.nodeType!==1 || excluded.has(node) || !visible(node))return '';
      if(node!==root && !parents.has(node))return displayed(node);
      return Array.from(node.childNodes,read).join(' ');
    }
    return normalizeText(read(root));
  }
  const vacancyLink=el=>el.origin===location.origin && /^\/job_detail\/[^/]+\/?$/.test(el.pathname);
  const isMore=el=>/^查看更多信息[›»→>]?$/.test(compact(displayed(el)));
  function jobLinks(root) {
    return showing(root,'a[href*="/job_detail/"]').filter(el=>
      !(SPLIT_PATH.test(root.ownerDocument.location.pathname) && root.matches(DETAILS) && isMore(el)) &&
      (el.matches('.job-name,.job-title,.job-detail-title,.position-name,.detail-link,.job-detail-link') ||
        el.closest('.job-name,.job-title,.job-detail-title') || el.querySelector('.job-name,.job-title,.position-name')) &&
      vacancyLink(el) && (!root.matches(DETAILS) || primaryField(root,el)) &&
      !el.closest('.recommend-list,.related-jobs,.job-recommend-list,.similar-jobs'));
  }
  // This phrase is a link label, not a general-purpose job ID selector.
  // Current detail only. Never click it or search the page for a matching URL.
  function moreLink(root,group,issues) {
    const links=showing(root,'a[href]').filter(a=>isMore(a) && primaryField(root,a) && !a.closest(HR_GROUP+','+CO_AREA));
    if(!links.length)return null;
    if(!group){issues.push('未找到唯一招聘者区域');return null;}
    if(links.length!==1 || !vacancyLink(links[0]) || group.contains(links[0]) ||
      !(group.compareDocumentPosition(links[0])&4)){
      issues.push('查看更多信息链接无效或不唯一');
      return null;
    }
    return links[0];
  }
  function plainTitle(root,expected,issues) {
    const head='.job-detail-header,.job-detail-head,.job-header,.job-detail-top,.job-info';
    const title=readField(root,[':is('+head+') :is(.title,h1,h2,[role="heading"])','h1'], '岗位',issues,
      el=>primaryField(root,el) && !el.closest(CO_AREA+','+HR_GROUP));
    if(title || !expected)return title;
    // Unlabelled text must match the entire card title, before the action row.
    const button=actionButtons(root)[0];
    if(!button)return '';
    const candidates=showing(root,'div,span,strong,b,h2,h3').filter(el=>
      !el.childElementCount && primaryField(root,el) && !el.closest(CO_AREA+','+HR_GROUP) &&
      (el.compareDocumentPosition(button)&4) && compact(fieldText(el))===compact(expected));
    if(candidates.length>1)issues.push('详情标题不唯一');
    return candidates.length===1?fieldText(candidates[0]):'';
  }
  function recruiterLine(root,issues) {
    const groups=topmost(showing(root,HR_GROUP).filter(el=>primaryField(root,el) && !el.closest(CO_AREA)));
    // Some layouts expose only a heading with an activity marker and a
    // neighbouring employer line. Require both in one local, distinct block.
    if(!groups.length) {
      for(const heading of showing(root,'h2,h3,[role="heading"]')){
        const group=heading.parentElement, line=heading.nextElementSibling;
        if(group===root || !primaryField(root,heading) || heading.closest(CO_AREA) || !visible(line) ||
          !ACTIVE_SUFFIX.test(fieldText(heading)) || !/[·•|｜]/.test(displayed(line)) ||
          !primaryField(root,line) || actionButtons(group).length)continue;
        groups.push(group);
      }
    }
    if(groups.length>1)issues.push('详情招聘者区域不唯一');
    if(groups.length!==1)return {};
    const group=groups[0];
    const names=topmost(showing(group,'.boss-name,.name,.job-boss-name,.recruiter-name,.hr-name,h2,h3,[role="heading"]')
      .filter(el=>primaryField(root,el) && !el.closest('.company-name,.brand-name')));
    if(names.length>1)issues.push('招聘者姓名不唯一');
    if(names.length!==1)return {group};
    const name=names[0], person=cleanName(fieldText(name));
    if(person.length>100 || AMBIGUOUS.test(person))issues.push('招聘者截断或不唯一');
    // Only accept a short, separate employer/role line following the name
    // inside the same recruiter area. A description or a second contact cannot fill it.
    const parts=showing(group,'div,p,span,small,li').filter(el=>primaryField(root,el) &&
      !name.contains(el) && !el.contains(name) && (name.compareDocumentPosition(el)&4) &&
      /[·•|｜]/.test(displayed(el)) && !/^[·•|｜]$/.test(displayed(el)));
    const lines=parts.filter(el=>!parts.some(other=>el!==other && el.contains(other)));
    if(!lines.length)return {person,group};
    const value=displayed(lines[0]);
    const pair=/^([^·•|｜]{1,100})\s*[·•|｜]\s*([^·•|｜]{1,48})$/.exec(value);
    if(lines.length!==1 || !pair || !pair[1].trim() || AMBIGUOUS.test(value) ||
      !/(?:hr|招聘|人事|人力资源|经理|总监|主管|负责人|创始人|合伙人|总裁|总助|专员|工程师|ceo|cto|coo|boss|recruiter)/i.test(pair[2])) {
      issues.push('招聘者公司与职务副标题无效或不唯一');
      return {person,group};
    }
    return {person,group,company:normalizeText(pair[1])};
  }
  function readRole(root,expectedTitle='') {
    const issues=[];
    const splitPanel=SPLIT_PATH.test(root.ownerDocument.location.pathname) && root.matches(DETAILS);
    const primary=el=>!splitPanel || primaryField(root,el);
    const rawText=splitPanel?detailText(root):displayed(root);
    const hunter=hunterMark(root,rawText,primary);
    if(root.matches('[aria-busy="true"],.is-loading,.skeleton'))issues.push('职位信息仍在加载');
    let jobName=readField(root,nameSelectors,'岗位',issues,el=>
      primary(el) && !el.closest(CO_AREA+','+(splitPanel?HR_GROUP:HR_AREA)) && !el.querySelector('.job-salary,.salary,.salary-desc,.job-labels'));
    let brandName=readField(root,orgSelectors,'公司',issues,el=>primary(el) && !el.closest(splitPanel?HR_GROUP:HR_AREA));
    // On /jobs the company link in the footer also uses the class "boss-name".
    let recruiter=readField(root,hrSelectors,'招聘者',issues,el=>
      primary(el) && !el.closest(CO_AREA) && !el.matches(ORG_FOOTER) && !el.closest('.job-title'),cleanName);
    const paths=new Set(jobLinks(root).map(a=>a.pathname));
    let needsLink=false;
    if(splitPanel){
      const line=recruiterLine(root,issues);
      const more=moreLink(root,line.group,issues);
      if(more)paths.add(more.pathname);
      needsLink=!!more || !jobName || !!line.company || (!recruiter && !!line.person);
      if(!jobName)jobName=plainTitle(root,expectedTitle,issues);
      if(line.company && brandName && compact(line.company)!==compact(brandName))issues.push('详情公司信息冲突');
      if(line.person && recruiter && compact(line.person)!==compact(recruiter))issues.push('详情招聘者信息冲突');
      brandName=brandName || line.company || '';
      recruiter=recruiter || line.person || '';
    }
    const salaryDesc=domText(root,['.salary','.job-salary','.salary-desc'],primary);
    const activeTimeDesc=domText(root,['.boss-active-time','.boss-active','.active-time','.active-time-desc'],primary);
    const job={jobName,brandName,recruiter,rawText,salaryDesc,jobLabels:rawText,contact:PRIOR.test(rawText),bossOnline:onlineNow(root,rawText,primary),hunter};
    const path=root.ownerDocument.location.pathname;
    if(DETAIL_PATH.test(path))paths.add(path);
    if(paths.size>1)issues.push('职位链接不唯一');
    const ref=paths.size===1?[...paths][0]:'';
    const key=JSON.stringify([compact(brandName),compact(jobName),compact(recruiter),ref]);
    return {job,detail:{activeTimeDesc,postDescription:rawText},key,ref,issues,root,needsLink};
  }
  function identityIssue(job) {
    const absent=missing(job);
    if(absent.length)return '缺少'+absent.join('、');
    const values=fields.map(([key])=>job[key]);
    if(new Set(values.map(compact)).size!==3 || /^(?:招聘者|招聘负责人|人事|HR|BOSS|负责人|招聘经理)$/i.test(job.recruiter))
      return '公司、岗位或招聘者有歧义';
    return '';
  }
  function entries(d) {
    return getJobCardElements(d).map((card,i)=>{
      const row=readRole(card);
      // Only distinguish incomplete slots to count their errors. Never use slot
      // numbers or blank values as proof that two pages show the same vacancy.
      row.visit=(!row.ref && (row.issues.length || missing(row.job).length))?row.key+'#'+i:row.key;
      const primaryMissing=missing(row.job,true).length;
      row.identifiable=!row.issues.length && (!primaryMissing || (!!row.ref && primaryMissing===1));
      return row;
    });
  }

  function searchScope(d) {
    const scope=['.city-sel','.city-select .city-name','.job-search-box .city-current','.search-job .city-label',
      '.job-search-box input[placeholder*="职位"]','.search-form input[name="query"]','input.search-input','.filter-condition .selected','.filter-condition .checked','.search-condition .selected-value'];
    return JSON.stringify(scope.map(sel=>showing(d,sel).map(el=>compact(el.tagName==='INPUT'?el.value:displayed(el)))));
  }
  function listing(d) {
    if(!LIST_PATH.test(d.location.pathname) || isChat(d))return null;
    const rows=entries(d);
    if(!rows.length)return null;
    return {d,rows,scope:searchScope(d),path:d.location.pathname,url:d.URL,
      stamp:JSON.stringify(rows.map(x=>x.key)),keys:new Set(rows.filter(x=>x.identifiable).map(x=>x.key))};
  }
  function noPopup(d) {
    const dialogs=showing(d,CHECK).filter(el=>!el.querySelector(COMPOSER) && !el.querySelector(DETAILS));
    requireThat(!dialogs.length,'出现未识别的弹窗或确认要求，未继续操作。');
  }
  function sameSearch(b,list) {
    requireThat(list.path===b.path && list.scope===b.scope,'工作页的城市、搜索条件或列表类型已变化。');
  }
  function shared(a,b) {return b.rows.some(x=>x.identifiable && a.keys.has(x.key));}
  function actionButtons(root) {
    return topmost(showing(root,ACTIONS).filter(el=>(!root.matches(DETAILS) || primaryField(root,el)) && START.test(displayed(el)||labelOf(el))));
  }
  function earlyReason(row,config) {
    const job=row.job;
    if(job.hunter)return '过滤猎头';
    if(job.contact)return '已有沟通或投递记录';
    if(/岗位已下线|职位已关闭|职位已下线|停止招聘|不再招聘/.test(job.rawText))return '职位已关闭或下线';
    if(textHasAny(fuzzyText(job,row.detail),splitKeywords(config.excludeDescriptionKeywords)))return '命中排除关键词';
    return '';
  }
  function detailRoot(d) {
    if(DETAIL_PATH.test(d.location.pathname) && showing(d,'.job-banner').length) {
      const root=showing(d,'.job-detail-page,.job-detail-container,.job-page,.job-detail-main,.job-page-content,#main')
        .find(n=>n.querySelector('.job-banner') && n.querySelector('.job-boss-info,.boss-info') && actionButtons(n).length===1);
      if(root)return root;
    }
    const roots=topmost(showing(d,DETAILS).filter(el=>!el.closest(CHAT+','+RELATED) && !el.querySelector('.job-list-container')));
    requireThat(roots.length<=1,'详情面板不唯一。');
    return roots[0]||null;
  }
  function freshEntry(b,row,doc) {
    samePage(b,doc);noPopup(doc);
    requireThat(visible(row.root) && row.root.ownerDocument===doc,'目标职位卡已被替换。');
    const now=readRole(row.root);
    requireThat(now.key===row.key && now.issues.join()===row.issues.join(),'目标职位卡已改变。');
    return now;
  }
  function selectedOnly(base) {
    const selected=getJobCardElements(base.root.ownerDocument).filter(cardActive);
    return selected.length===1 && selected[0]===base.root;
  }
  function checkSelection(b,d) {
    const row=b.selection;
    if(!row || row.root.ownerDocument!==d || b.phase==='return')return;
    // A modal may leave the original listing visible. A different active row
    // underneath it is interference even if the chat header has not changed.
    if(b.phase==='select' || visible(row.root) || getJobCardElements(d).some(cardActive))
      requireThat(selectedOnly(row),'工作页选中职位已改变，已停止。');
  }
  // Partial company/title data needs a visible, exact same-origin vacancy path
  // on both sides. The title or the position of a card alone is never a key.
  function associate(base,panel,proof) {
    if(!panel || !visible(panel))return {problem:'未找到关联详情'};
    const left=base.job, other=readRole(panel,left.jobName), right=other.job;
    const linked=!!base.ref && base.ref===other.ref;
    if(other.issues.length)return {problem:other.issues.join('、')};
    if(base.ref && other.ref && !linked)return {problem:'详情职位链接不匹配',conflict:true};
    if(fields.some(([k])=>left[k] && right[k] && compact(left[k])!==compact(right[k])))
      return {problem:'详情与职位卡身份冲突',conflict:true};
    if(missing(left,true).length && !linked)return {problem:'缺少可核对的同一职位链接'};
    if(!right.jobName || (!right.brandName && !linked))return {problem:'详情缺少'+missing(right,true).join('、')};
    const sameDoc=panel.ownerDocument===base.root.ownerDocument;
    if(other.needsLink && (!linked || !sameDoc))return {problem:'详情缺少可核对的同一职位链接'};
    if(sameDoc && (proof.split || proof.mustBeSelected || getJobCardElements(panel.ownerDocument).some(cardActive)) &&
      !selectedOnly(base))return {problem:'未选中目标职位卡'};
    // A reused panel may change the href before the recruiter and action
    // button. The new path alone cannot authorize use of a stale recruiter.
    if(sameDoc && proof.clicked && !left.recruiter && proof.previousHR &&
      (other.needsLink || panel===proof.previous || !proof.uniquePair) && compact(right.recruiter)===proof.previousHR)
      return {problem:'详情仍显示上一位招聘者'};
    if(!linked) {
      // Without matching paths, both primary fields must agree. In a split
      // view also require a unique active card and evidence of a fresh panel.
      if(!sameDoc || !proof.uniquePair)return {problem:'详情与列表无法唯一关联'};
      const refreshed=proof.clicked && (panel!==proof.previous || compact(right.recruiter)!==proof.previousHR);
      if(proof.clicked ? !refreshed : !selectedOnly(base))return {problem:'详情未确认刷新'};
    }
    const job={...left,brandName:left.brandName||right.brandName,jobName:left.jobName||right.jobName,
      recruiter:left.recruiter||right.recruiter,rawText:left.rawText+' '+right.rawText,
      bossOnline:left.bossOnline||right.bossOnline,contact:left.contact||right.contact,hunter:left.hunter||right.hunter};
    const issue=identityIssue(job);
    if(issue && !job.contact && !job.hunter)return {problem:issue};
    return {entry:{job,detail:{postDescription:right.rawText,activeTimeDesc:other.detail.activeTimeDesc||base.detail.activeTimeDesc},
      root:panel,key:base.key,detailRef:other.ref,needsLink:other.needsLink},linked};
  }
  function readProblem(base,why='') {
    const absent=missing(base.job,true);
    const main=base.issues.join('、') || (absent.length?'缺少'+absent.join('、'):'');
    const reason=[main,why].filter(Boolean).join('，') || identityIssue(base.job);
    return {problem:reason,blank:absent.length===2};
  }
  async function prepareRole(b,list,row) {
    const d=list.d;
    const base=freshEntry(b,row,d);
    const early=earlyReason(base,config);
    if(early)return {skip:early,early:true};
    const absent=missing(base.job,true);
    if(base.issues.length || absent.length===2 || (absent.length && !base.ref))return readProblem(base);
    const direct=actionButtons(base.root);
    const before=detailRoot(d);
    const split=SPLIT_PATH.test(d.location.pathname);
    const uniquePair=list.rows.filter(x=>compact(x.job.jobName)===compact(base.job.jobName) &&
      compact(x.job.brandName)===compact(base.job.brandName)).length===1;
    const proof={split,uniquePair,previous:before,previousHR:before?compact(readRole(before).job.recruiter):'',
      clicked:false,mustBeSelected:selectedOnly(base)};
    let result=base,detail=null;
    const needsDetail=absent.length || !direct.length || !base.job.recruiter ||
      (before && (config.includeDescriptionKeywords || config.excludeDescriptionKeywords));
    if(needsDetail) {
      const initial=associate(base,before,proof);
      if(!(initial.entry && selectedOnly(base))) {
        const selected=jobLinks(base.root)[0] || showing(base.root,'.job-name,.position-name')[0] ||
          showing(base.root,TITLE)[0];
        const select=selected?.closest('a[href]')||selected;
        if(!select || !base.root.contains(select) || START.test(displayed(select)) ||
          (direct.length && !base.ref && !before && !base.job.recruiter && !select.matches('a,button,[role="button"]')))
          return readProblem(base,identityIssue(base.job)||'未识别到职位详情入口');
        proof.clicked=true;
        clickOne(b,d,select);
      }
      const trackSelection=()=>{
        if(selectedOnly(base)){proof.mustBeSelected=true;b.selection=base;}
        else requireThat(!proof.mustBeSelected,'工作页选中职位已改变，已停止。');
      };
      if(split)trackSelection();
      const until=performance.now()+detailGrace;
      const view=await awaitView(b,doc=>{
        requireThat(!isChat(doc),'选择职位时意外进入聊天，已停止。');
        noPopup(doc);
        if(doc===d) {
          freshEntry(b,base,d);
          trackSelection();
        } else {
          requireThat(DETAIL_PATH.test(doc.location.pathname) && !!base.ref && doc.location.pathname===base.ref,
            '打开的详情地址与目标职位不一致。');
        }
        const panel=detailRoot(doc);
        const state=associate(base,panel,proof);
        if(state.entry && (state.entry.job.contact || state.entry.job.hunter ||
          actionButtons(panel).length || (doc===d && direct.length))) {
          const entry=state.entry;
          return {entry,panel,stamp:JSON.stringify([entry.job.brandName,entry.job.jobName,entry.job.recruiter,entry.detail.postDescription,entry.detailRef,entry.needsLink])};
        }
        if(performance.now()<until)return null;
        if(state.conflict && !absent.length)throw new Halt('职位卡与详情身份冲突，已停止。');
        const problem=readProblem(base,state.problem||'关联详情缺少开聊入口');
        return {...problem,stamp:problem.problem};
      },'职位详情加载超时，未确认当前页面。',400);
      if(view.problem)return view;
      result=view.entry;detail=view.panel;
    }
    const excluded=earlyReason(result,config);
    if(excluded)return {skip:excluded};
    const issue=identityIssue(result.job);
    if(issue)return readProblem(base,issue);
    const verdict=applyFilters(result.job,result.detail,config);
    if(!verdict.ok)return {skip:verdict.reason};
    const buttons=detail && actionButtons(detail).length?actionButtons(detail):direct;
    if(!buttons.length)return readProblem(base,'缺少开聊入口');
    const button=unique(buttons,'职位没有唯一的可用“立即沟通”入口。');
    const owner=button.ownerDocument;
    allowedAction(b,owner,button);
    const verify=()=>{
      samePage(b,owner);noPopup(owner);
      const currentBase=owner===d?freshEntry(b,base,d):base;
      if(owner===d)sameSearch(b,{path:d.location.pathname,scope:searchScope(d)});
      if(detail)requireThat(detailRoot(owner)===detail,'关联详情面板发生变化。');
      const updated=detail?associate(currentBase,detail,proof).entry:currentBase;
      requireThat(updated && updated.detailRef===result.detailRef && updated.needsLink===result.needsLink &&
        !identityIssue(updated.job) && fields.every(([k])=>updated.job[k]===result.job[k]),
        '开聊前的职位、公司或招聘者发生变化。');
      if(earlyReason(updated,config) || !applyFilters(updated.job,updated.detail,config).ok)return false;
      const root=button===direct[0]?base.root:detail;
      const latest=actionButtons(root);
      requireThat(updated.job.rawText===result.job.rawText && latest.length===1 && latest[0]===button,'开聊前的职位或招聘信息发生变化。');
      allowedAction(b,owner,button);
      return true;
    };
    return {entry:result,button,owner,verify};
  }

  // Bind the sender to one fresh work document. An unload aborts its transaction.
  async function deliver(batch,document,chosen,key) {
    const window=document.defaultView,location=window.location;
    function area() {
      const editor = unique(showing(document,COMPOSER)
        .filter(e=>e.tagName==='TEXTAREA'||e.isContentEditable),'找不到唯一可见的聊天输入框。');
      const controls = editor.closest('.message-controls,.im-ui-chat-input,.chat-controls,.chat-editor-wrap,.chat-footer') || editor.closest('.chat-editor');
      requireThat(controls && visible(controls),'聊天工具栏未识别。');
      let pane = editor.closest(CHAT);
      while (pane && !showing(pane,FEED).length) pane = pane.parentElement?.closest(CHAT);
      requireThat(pane && pane.contains(controls),'当前聊天窗口未识别。');
      const streams=showing(pane,FEED);
      const feed=unique(streams.filter(n=>!streams.some(o=>o!==n&&n.contains(o))),'未唯一识别消息列表。');
      requireThat(!feed.contains(editor),'聊天区结构异常。');
      const active = showing(document,selectedRow);
      requireThat(active.length<=1,'检测到多个选中会话。');
      return {pane,feed,controls,editor,active:active[0]||null};
    }
    function permittedField(el,a) {
      if (!visible(el) || a.controls.contains(el) || el.closest(OUT+','+IN)) return false;
      if (a.feed.contains(el)) return !!el.closest('.job-card,.job-card-wrap,.chat-job,.item-system .job-info');
      if (a.pane.contains(el)) return !el.contains(a.feed) && !el.contains(a.editor);
      const parent = a.pane.parentElement;
      return !!(parent && parent!==document.body && parent.contains(el) &&
        showing(parent,CHAT).filter(n=>n.contains(a.editor)).length>=1 &&
        el.closest('.chat-header,.chat-head,.chat-title,.im-ui-chat-header,.message-header,.chat-position,.chat-job') &&
        !el.closest('.friend-content,.job-card-wrapper,.user-list'));
    }
    function identityPart(a,part) {
      const scope = a.pane.parentElement && a.pane.parentElement!==document.body ? a.pane.parentElement : a.pane;
      const selectors = idParts[part];
      for (const selector of selectors) {
        const entries = showing(scope,selector).filter(el=>permittedField(el,a) && el.closest(HEAD) &&
          !(part==='person' && el.closest('.company-info,.job-card,.job-info,.chat-job,.chat-position,.position-info')) &&
          !(part==='person' && a.feed.contains(el)) &&
          !(part==='person' && el.closest('.job-card-wrapper,.friend-content')));
        const clean = entries.map(el=>({el,whole:displayed(el),text:part==='person'?cleanName(displayed(el)):displayed(el)})).filter(x=>x.text && x.text.length<=100);
        const values = new Set(clean.map(x=>compact(x.text)));
        if (values.size===1 && !/…|\.\.\./.test(clean[0].text)) return clean[0];
        if (values.size>1) break;
      }
      throw new Halt('未唯一识别'+names[part]+'，已停止。');
    }
    function current() {
      const a=area();
      const fields = Object.keys(names).map(part=>identityPart(a,part));
      const [person,company,job] = fields.map(x=>x.text);
      requireThat(new Set([person,company,job].map(compact)).size===3,'会话身份字段有歧义。');
      if (a.active) {
        const title=domText(a.active,['.boss-name','.friend-name','.user-name','.name']);
        const org=domText(a.active,['.company-name','.company']);
        requireThat((!title || compact(cleanName(title))===compact(person)) && (!org || compact(org)===compact(company)),'会话标题和选中联系人不一致。');
      }
      return {...a,fields,person,company,job,route:location.href};
    }
    function sameTarget(target) {
      const now = current();
      const fixed = ['pane','feed','controls','editor','active','route','company','person','job'];
      requireThat(fixed.every(k=>now[k]===target[k]) &&
        now.fields.every((ref,i)=>ref.el===target.fields[i].el && ref.whole===target.fields[i].whole),
        '会话或收件人发生变化，已停止。');
    }
    function constraints(a, allowImage = false) {
      requireThat(!document.hidden && !document.querySelector(OTHER_PANEL),'请保持本页可见，停用旧投递脚本并刷新。');
      requireThat(!showing(document,SCREEN).length,'出现登录或验证要求，已停止。');
      const popups=topmost(showing(document,CHECK).filter(x=>!x.contains(a.editor)));
      const alerts=showing(document,ALERT);
      const system=showing(a.feed,SYS).filter(x=>!x.closest(OUT+','+IN));
      const allText=[...alerts,...popups,...system].map(displayed).join(' ');
      requireThat(!system.some(n=>/消息.{0,10}(?:过期|已清空)|历史.{0,8}删除|记录.{0,8}(?:仅|保存|清除|无法展示)|无法查看.{0,10}历史/.test(displayed(n))),
        '聊天历史可能不完整。');
      requireThat(!WARNING.test(allText) && !WARNING.test(displayed(a.controls)),'平台受限或需要人工处理，已停止。');
      requireThat(!alerts.some(el=>el.matches('[role="alert"],.toast,.ui-toast,.im-ui-toast,.error-message,.chat-limit') &&
        displayed(el) && !/^(?:图片)?(?:发送成功|上传成功)$/.test(displayed(el))),'发现未识别的平台提示，已停止。');
      if (!popups.length) return null;
      requireThat(allowImage && popups.length===1,'发现其他弹窗，已停止。');
      const dlg=popups[0];
      requireThat(/发送图片|图片发送|发送该图片|确认发送图片/.test(displayed(dlg)) &&
        !/简历|附件|验证码|开聊|额度|扣除|付费|联系方式/.test(displayed(dlg)),'弹窗内容与图片发送不符。');
      return dlg;
    }
    function imageInput(a,file) {
      const choices=[];
      for (const input of $all(a.controls,'input[type="file"]')) {
        const button = input.closest('.btn-sendimg,.btn-send-img,.send-image,.image-upload,.im-ui-send-image,[aria-label="发送图片"],[title="发送图片"],label') ||
          Array.from(input.labels||[]).find(x=>a.controls.contains(x));
        if (!visible(button) || disabled(button) || input.disabled || input.closest('[aria-disabled="true"],.disabled,.is-disabled')) continue;
        const role=[labelOf(button),displayed(button),input.getAttribute('aria-label'),input.title].join(' ');
        if (!/图片|照片|图像|image|photo/i.test(role) && !button.matches('.btn-sendimg,.btn-send-img,.send-image,.image-upload,.im-ui-send-image')) continue;
        if (/简历|附件|文档|resume|document|attachment/i.test(role)) continue;
        const accept=(input.accept||'').toLowerCase().split(',').map(s=>s.trim()).filter(Boolean);
        if (accept.length && (!accept.every(v=>v.startsWith('image/') || /^\.(png|jpe?g|gif|bmp|webp|heic|avif)$/.test(v)) ||
            !accept.some(v=>v==='image/*'||v===file.type||(file.type==='image/png'?v==='.png':/^\.jpe?g$/.test(v))))) continue;
        if (!input.files?.length) choices.push(input);
      }
      return unique(choices,'未发现唯一、可用且未占用的原生图片控件。不会改用附件或粘贴。');
    }
    function sendButton(a) {
      const btns=showing(a.controls,'button,.btn-send,[role="button"],.im-ui-basic-send-btn')
        .filter(b=>/^(发送|发送消息|发送文字|send)$/i.test(labelOf(b)) &&
          !b.closest('.btn-sendimg,.image-upload,.send-image,.resume,.send-resume'));
      return unique(btns,'未唯一识别原生文字发送按钮。');
    }
    function messages(a) {
      requireThat(!a.feed.matches('[aria-busy="true"],.loading,.is-loading') &&
        !showing(a.feed,'.loading-more,.load-more,.history-loading,.message-loading,[aria-busy="true"],.load-history,.more-history').length &&
        !/加载更多|更多历史|查看更多消息|消息加载中|历史消息加载失败|正在加载/.test(displayed(a.feed)),
        '历史未完整加载，无法排除重复消息。');
      requireThat(!showing(a.feed,'.send-fail,.send-failed,.send-error,.message-fail,.message-error,.retry,.error-icon,.failed,.status-fail,.status-error,[title="重新发送"],[title="发送失败"]').length,
        '会话中出现失败或重发标记，已停止。');
      requireThat(!showing(a.feed,RECEIPT).some(n=>FAILED.test(displayed(n)+' '+labelOf(n))),
        '网页显示消息发送异常。');
      const groups = topmost(showing(a.feed,MSG));
      const ours=[];
      for (const m of groups) {
        if (m.matches(IN) || showing(m,IN).length) throw new Halt('对方已有发言，跳过当前会话。','skipped');
        if (m.matches(OUT) || showing(m,OUT).length) {ours.push(m);continue;}
        if (!m.matches(SYS) && !showing(m,SYS).length) throw new Halt('存在方向不明的消息，已停止。');
      }
      // Unknown non-system leaf content must never be mistaken for an empty conversation.
      const walker=document.createTreeWalker(a.feed,NodeFilter.SHOW_TEXT);
      let n;
      while ((n=walker.nextNode())) {
        const p=n.parentElement;
        if (!n.nodeValue.trim() || !visible(p) || p.closest(MSG) || p.closest(SYS)) continue;
        requireThat(/^(?:暂无消息|暂无聊天记录|暂无沟通记录|还没有消息|还没有聊天记录|打个招呼吧|暂无历史消息)[。！!]?$/u.test(n.nodeValue.trim()),
          '发现无法识别的历史内容，已停止。');
      }
      for(const image of showing(a.feed,'img,video,audio,canvas')) {
        requireThat(image.closest(MSG) || image.closest(SYS),'发现无法识别的历史媒体，已停止。');
      }
      if (!ours.length) {
        const knownEmpty=/暂无消息|暂无聊天记录|暂无沟通记录|还没有消息|还没有聊天记录|打个招呼吧|暂无历史消息/.test(displayed(a.feed));
        const hasCard=showing(a.feed,'.chat-job,.job-card,.job-card-wrap').some(el=>displayed(el).includes(a.job));
        const readyEmpty=a.feed.getAttribute('aria-busy')==='false' && !displayed(a.feed);
        requireThat(knownEmpty || hasCard || readyEmpty,'没有明确的空会话标志，无法核实历史。');
      }
      return ours;
    }
    function checkFilters(a) {
      const byCard = chosen?.job;
      if (byCard) {
        requireThat(compact(a.job)===compact(byCard.jobName) && compact(a.company)===compact(byCard.brandName) &&
          compact(byCard.recruiter)===compact(a.person),'招聘者、公司或岗位与本轮目标不一致。');
      }
      const text=showing(a.pane,HEAD).filter(n=>!n.closest(OUT+','+IN)).map(displayed).join(' ');
      const active=domText(a.pane,['.boss-active-time','.boss-active','.active-time','.active-time-desc']);
      const rawText=[a.job,a.company,a.person,text,byCard?.rawText].filter(Boolean).join(' ');
      const job={jobName:a.job,brandName:a.company,rawText,jobLabels:rawText,bossOnline:onlineNow(a.pane,text)||byCard?.bossOnline};
      const detail={postDescription:chosen?.detail?.postDescription || '',activeTimeDesc:active || chosen?.detail?.activeTimeDesc};
      const verdict=applyFilters(job,detail,config);
      if (!verdict.ok) throw new Halt('筛选未通过，'+verdict.reason+'。','skipped');
    }
    function preflight(a,photo) {
      constraints(a);
      requireThat(!disabled(a.editor),'输入框当前不可用。');
      if (messages(a).length) throw new Halt('本人已有消息或问候，跳过当前会话。','skipped');
      requireThat(!rawEditor(a.editor).trim(),'输入框中已有草稿，不会覆盖。');
      checkFilters(a);
      sendButton(a);
      return imageInput(a,photo.file);
    }
    const PROGRESS = '.sending,.uploading,.status-sending,.is-loading,.loading,.progress,.message-loading,[aria-busy="true"],[role="progressbar"]';
    const RECEIPT='.message-status,.msg-status,.read-status,.send-status,.im-ui-message-item-status,.im-ui-message-status,.status-read,.status-send,[aria-label="已送达"],[aria-label="已读"]';
    const FAILED=/失败|重试|重发|撤回|受限|拒绝|过期|禁止/;
    function receipt(row) {
      const status = showing(row,RECEIPT);
      const values = status.map(n=>displayed(n)||labelOf(n)).filter(Boolean);
      requireThat(!values.some(s=>FAILED.test(s)),'网页显示消息发送异常。');
      if (row.matches(PROGRESS) || showing(row,PROGRESS).length) return false;
      // An upload toast, an optimistic bubble, or "未读" alone is inconclusive.
      return values.length>0 && values.every(s=>/^(已发送|发送成功|已送达|送达|已读)$/.test(s));
    }
    const compared = new WeakMap();
    function verifyPicture(img,photo,preview) {
      const src=img.currentSrc||img.src;
      if (!src || !img.complete) return false;
      requireThat(img.naturalWidth>0 && img.naturalHeight>0,'图片加载失败。');
      if (!preview && !/^https:\/\//i.test(src)) return false;
      requireThat(Math.abs((img.naturalWidth/img.naturalHeight)/(photo.width/photo.height)-1) < 0.04,
        '图片比例与所选简历不一致。');
      const prev=compared.get(img);
      if (prev?.url===src && prev.photo===photo.url) return true;
      // Compare already rendered pixels only. Never fetch an image or override browser origin checks.
      function sample(el) {
        const c=document.createElement('canvas');c.width=32;c.height=32;
        const ctx=c.getContext('2d',{willReadFrequently:true});
        ctx.fillStyle='white';ctx.fillRect(0,0,32,32);
        ctx.drawImage(el,0,0,32,32);
        return ctx.getImageData(0,0,32,32).data;
      }
      try {
        const left=sample(photo.image),right=sample(img);
        let diff=0;
        for(let i=0;i<left.length;i++) diff+=Math.abs(left[i]-right[i]);
        requireThat(diff/left.length<=15,'网页图片与所选预览不一致。');
      } catch(err) {
        // A cross-origin CDN image is usable only as the final, positive native receipt.
        // A confirmation dialog must always be locally comparable.
        if (err.name!=='SecurityError' || preview) throw err;
      }
      compared.set(img,{url:src,photo:photo.url});
      return true;
    }
    function confirmPictureDialog(t,dialog) {
      if (t.dialog) {
        requireThat(t.dialog===dialog,'图片弹窗发生变化。');
        return;
      }
      const previews=showing(dialog,'img');
      if (!previews.length) return;
      const img=unique(previews,'图片预览数量异常。');
      if (!verifyPicture(img,t.photo,true)) return;
      const b=unique(showing(dialog,'button,[role="button"],.btn-primary,.btn-sure').filter(x=>
        /^(?:确认发送|确定发送|发送图片|发送|确定)$/.test(displayed(x))),'未唯一识别图片确认按钮。');
      requireThat(!disabled(b),'图片确认按钮不可用。');
      verify(t);
      requireThat(constraints(t.a,true)===dialog && messages(t.a).length===0,'弹窗或会话发生变化。');
      t.dialog=dialog;
      clickOne(batch,document,b); // Confirm only a matching, single preview.
    }
    function photoReceipt(t,rows) {
      if (!rows.length) return null;
      const candidates=rows.filter(row=>showing(row,'.message-content img,.image-content img,.message-image img,.message-img img,.im-ui-message-item-normal-message-wrapper img,.im-ui-message-image img').length);
      requireThat(candidates.length===1,'出现额外问候或无法确认唯一图片消息。');
      const row=candidates[0];
      const images=showing(row,'.message-content img,.image-content img,.message-image img,.message-img img,.im-ui-message-item-normal-message-wrapper img,.im-ui-message-image img');
      const image=unique(images,'图片消息包含多个媒体，已停止。');
      requireThat(!showing(row,'.message-content .text,.im-ui-message-item-text').some(n=>displayed(n)),'图片消息还包含未预期文字。');
      if (!receipt(row) || !verifyPicture(image,t.photo,false)) return null;
      return {row,src:image.currentSrc||image.src};
    }
    function requireImage(t,rows) {
      const ready=photoReceipt(t,rows);
      requireThat(ready && ready.row===t.image.row && ready.src===t.image.src,'图片回执已消失或发生变化。');
    }
    function textReceipt(t,rows) {
      if (rows.length<2) return null;
      const row=unique(rows.filter(x=>x!==t.image.row),'出现了非预期的额外消息。');
      const candidates=showing(row,'.message-content .text,.message-text,.text-content,.im-ui-message-item-text,.im-ui-message-item-normal-message-wrapper .text');
      const fields=candidates.length ? candidates : showing(row,'.message-content,.im-ui-message-item-normal-message-wrapper');
      const el=unique(topmost(fields),'未唯一识别文字消息。');
      const actual=el.innerText.replace(/\r\n?/g,'\n').trim();
      requireThat(actual===t.word && !showing(el,'img,video,audio').length,'文字气泡和确认内容不一致。');
      if (!receipt(row)) return null;
      return {row,src:actual};
    }
    async function stableReceipt(t,what,check) {
      const end=performance.now()+STEP_TIMEOUT;
      let prior=null, since=0;
      while(performance.now()<end) {
        verify(t);
        const result=check();
        if (!result) {prior=null;since=0;}
        else if (!prior || prior.row!==result.row || prior.src!==result.src) {
          prior=result; since=performance.now();
        } else if (performance.now()-since>=STABLE) return result;
        await delay(90);
      }
      throw new Halt(what+'未得到明确回执或等待超时。');
    }
    function verify(t) {
      if (t.blocked) throw t.blocked;
      samePage(batch,document);
      requireThat(batch===running && t.rev===version && picture===t.photo && t.word===$('words').value.trim(),'配置或目标已改变。');
      sameTarget(t.a);
    }
    function guard(t) {
      const reject = msg => {if (!t.blocked) t.blocked=new Halt(msg);};
      const pageChange = e=>reject('页面被隐藏、关闭或切换，已停止（'+e.type+'）。');
      const routes=['pagehide','popstate','hashchange','visibilitychange'];
      for (const type of routes) window.addEventListener(type,pageChange,true);
      const observer = new MutationObserver(changes=>{
        if (t.blocked || running!==batch) return;
        try {
          // Reject rapid switch-away-and-back even if the same header text is restored.
          for (const m of changes) {
            if (m.type!=='attributes' && t.a.fields.some(f=>f.el.contains(m.target)))
              throw new Halt('会话标题已刷新，已停止。');
            const origin=m.target.nodeType===Node.TEXT_NODE ? m.target.parentElement : m.target;
            if (origin?.closest(RECEIPT) && (FAILED.test(m.oldValue||'') || [...m.removedNodes].some(n=>FAILED.test(n.textContent))))
              throw new Halt('网页曾显示发送失败，已停止。');
            for (const n of m.removedNodes) {
              if ([t.a.feed,t.a.editor,t.a.active,...t.a.fields.map(f=>f.el)].some(k=>k && n.contains(k)))
                throw new Halt('会话节点已被替换。');
            }
          }
          verify(t);
          constraints(t.a,t.phase==='photo');
          const rows=messages(t.a);
          if (!t.started && rows.length) throw new Halt('已有问候，跳过该会话。','skipped');
          if (t.phase==='photo' && rows.length>1) throw new Halt('出现额外消息，已停止。');
          if (t.phase==='compose' || t.phase==='text') requireImage(t,rows);
        } catch(err) {t.blocked=err;}
      });
      observer.observe(document.body,{subtree:true,childList:true,characterData:true,characterDataOldValue:true,attributes:true,
        attributeFilter:['class','style','hidden','disabled','aria-disabled','aria-hidden','aria-selected','src']});
      return () => {
        observer.disconnect();
        for (const type of routes) window.removeEventListener(type,pageChange,true);
      };
    }


    function onlyImage(t) {
      verify(t);constraints(t.a);
      const rows=messages(t.a);
      requireThat(rows.length===1,'出现额外问候或图片回执消失。');
      requireImage(t,rows);
      requireThat(!disabled(t.a.editor),'文字输入框不可用。');
    }
    async function sendPicture(t) {
      const tx=new window.DataTransfer();
      tx.items.add(t.photo.file);
      verify(t); requireThat(GM_getValue(t.key,'')==='opening','开聊防重标记发生变化。');
      requireThat(preflight(t.a,t.photo)===t.input,'原生图片控件已变化。');
      // Reserve before assigning the image. Any uncertain attempt stays blocked across days.
      saveStage(t.key,'image-pending');
      t.started=true;t.phase='photo';batch.phase='photo';
      t.input.files=tx.files;
      requireThat(t.input.files?.length===1 && t.input.files[0].size===t.photo.file.size &&
        t.input.files[0].type===t.photo.file.type,'浏览器未接受图片。');
      verify(t); constraints(t.a);
      requireThat(messages(t.a).length===0,'历史已改变。');
      t.input.dispatchEvent(new window.Event('change',{bubbles:true}));
      show('running','第 1 步 · 等待本人图片气泡及明确回执。');
      t.image=await stableReceipt(t,'图片',()=>{
        const dialog=constraints(t.a,true);
        const rows=messages(t.a);
        requireThat(rows.length<=1,'发现额外发言，已停止。');
        if (dialog) {
          requireThat(!rows.length,'同时出现消息与确认弹窗。');
          confirmPictureDialog(t,dialog);
          return null;
        }
        return photoReceipt(t,rows);
      });
      onlyImage(t);
      t.phase='compose';batch.phase='compose';
      saveStage(t.key,'image-confirmed');
    }
    async function sendWords(t) {
      show('running','图片已确认。第 2 步 · 正在核对通用语。');
      onlyImage(t);
      const editor=t.a.editor;
      requireThat(!rawEditor(editor).trim(),'输入框已有草稿。');
      if (editor.tagName==='TEXTAREA') {
        const put=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set;
        put.call(editor,t.word);
      } else {
        requireThat(editor.isContentEditable,'不支持当前编辑器。');
        editor.innerText=t.word;
      }
      editor.dispatchEvent(new window.InputEvent('input',{bubbles:true,inputType:'insertText',data:t.word}));
      await delay(220);
      onlyImage(t);
      requireThat(rawEditor(editor)===t.word,'输入框与已确认文字不一致，未点击发送。');
      const send=sendButton(t.a);
      requireThat(!disabled(send),'网页暂不允许发送文字。');
      saveStage(t.key,'text-pending');
      onlyImage(t);
      requireThat(sendButton(t.a)===send && !disabled(send) && rawEditor(editor)===t.word,'文字控件已变化。');
      t.phase='text';batch.phase='text';
      clickOne(batch,document,send);
      show('running','图片已确认。第 2 步 · 等待本人文字气泡及明确回执。');
      await stableReceipt(t,'通用语',()=>{
        constraints(t.a);
        const rows=messages(t.a);
        requireImage(t,rows);
        requireThat(rows.length<=2,'出现多条新增消息。');
        return textReceipt(t,rows);
      });
      verify(t);constraints(t.a);
      const rows=messages(t.a);
      requireImage(t,rows);
      requireThat(rows.length===2 && textReceipt(t,rows),'文字回执发生变化。');
      saveStage(t.key,'both-confirmed');
    }

    const a=current(),job=chosen.job;
    const checkIdentity=()=>requireThat(
      compact(a.company)===compact(job.brandName) &&
      compact(a.job)===compact(job.jobName) &&
      compact(a.person)===compact(job.recruiter),
      '聊天对象与职位目标不一致，未发送。');
    checkIdentity();
    const t={a,photo:batch.photo,word:batch.word,key,rev:batch.rev,phase:'checking',started:false};
    const cleanup=guard(t);
    try {
      t.input=preflight(a,t.photo);
      await pause(batch,STABLE);
      verify(t);
      checkIdentity();
      await sendPicture(t);
      await sendWords(t);
      return {complete:true};
    } catch(err) {
      const failure=t.blocked||err;
      if(!t.started && failure instanceof Halt && failure.kind==='skipped') {
        samePage(batch,document);
        sameTarget(a);constraints(a);
        saveStage(key,'previous-or-skipped');
        return {skip:failure.message};
      }
      throw failure;
    } finally {cleanup();}
  }


  function returningControl(d,chat) {
    const scope=chat ? (showing(d,COMPOSER)[0]?.closest('.chat-dialog,.chat-wrap,.chat-main,.chat-window,.dialog-wrap,.im-ui-chat-container,.chat-container') || d) : d;
    const markers=chat?'.chat-close,.btn-close,.dialog-close,.ui-icon-close,.icon-close,.chat-back,.btn-back':'.back-list,.back-job-list,.btn-back';
    const items=showing(scope,'button,a,[role="button"],'+markers).filter(el=>{
      const s=labelOf(el);
      if(/^(?:返回职位列表|返回列表|返回搜索结果|关闭聊天|关闭沟通窗口)$/.test(s))return true;
      if(!el.matches(markers))return false;
      return (!s||/^(?:关闭|返回|×|✕)$/.test(s)) && (scope!==d || el.matches('.chat-close,.back-list,.chat-back,.back-job-list')||
        el.closest('.chat-header,.chat-head,.job-detail-page,.job-detail-box,.dialog-header'));
    });
    const controls=topmost([...new Set(items.map(x=>x.closest('button,a,[role="button"]')||x))]);
    requireThat(controls.length<=1,'返回控件不唯一，已停止。');
    return controls[0];
  }
  async function resumeList(b,origin) {
    b.phase='return';b.selection=null;
    for(let step=0;step<3;step++){
      const d=live(b);
      requireThat(d,'返回时工作页不可用。');
      const chatting=isChat(d);
      const list=listing(d);
      if(list && !chatting) {
        noPopup(d);sameSearch(b,list);
        requireThat(shared(origin,list) || (origin.d===d && origin.stamp===list.stamp && origin.url===list.url),'返回后职位列表与开聊前不一致。');
        return;
      }
      requireThat(chatting || DETAIL_PATH.test(d.location.pathname),'未能识别安全的返回路径。');
      const close=returningControl(d,chatting);
      if(close)clickOne(b,d,close);
      else if(d!==origin.d && d.URL!==origin.url && (CHAT_PATH.test(d.location.pathname)||DETAIL_PATH.test(d.location.pathname))){
        samePage(b,d);
        b.work.history.back();
      } else throw new Halt('找不到明确的关闭或返回入口。');
      await awaitView(b,doc=>{
        if(isChat(doc))return null;
        if(chatting && DETAIL_PATH.test(doc.location.pathname))return {stamp:doc.URL};
        const view=listing(doc);
        return view && shared(origin,view)?view:null;
      },'返回原列表未得到确认，已停止。',370);
    }
    throw new Halt('未能安全返回列表。');
  }
  async function conversation(b,prepared,list) {
    const {entry,owner,button,verify}=prepared;
    const role=entry.job;
    b.target={company:role.brandName,person:role.recruiter,job:role.jobName};
    const key=await ledgerKey(b.target);
    if (GM_getValue(key,'')!=='') {
      recordSkip(b,'已有沟通或待核实记录');
      await resumeList(b,list);return;
    }
    await navigator.locks.request(key,{ifAvailable:true},async lock=>{
      requireThat(lock,'该招聘者正由另一窗口处理。');
      const remaining=b.lastOpen? PAUSE-(performance.now()-b.lastOpen) : 0;
      if(remaining>0){show('running','等待下一次开聊。');await pause(b,remaining);}
      if(!verify()){
        recordSkip(b,'岗位状态已变化或已沟通');
        await resumeList(b,list);return;
      }
      unused(key);
      requireThat(!isChat(owner),'开聊前出现了其他会话。');
      b.phase='opening';
      reserve(b,key);
      show('running','已登记本次开聊，正在核对聊天对象。');
      requireThat(verify(),'提交前的岗位状态发生变化。');
      clickOne(b,owner,button);
      const view=await awaitView(b,d=>{
        if(!isChat(d)){noPopup(d);return null;}
        const editors=showing(d,COMPOSER);
        const editor=unique(editors,'检测到多个会话输入框。');
        const pane=editor.closest(CHAT);
        if(!pane || !showing(d,FEED).length) return null;
        return {d,stamp:JSON.stringify([d.URL,...showing(pane,HEAD).map(displayed)])};
      },'开聊结果不明，请人工检查，不会再点一次。',430);
      samePage(b,view.d);
      const result=await deliver(b,view.d,entry,key);
      if(result.complete){b.done++;show('running','图片与文字均已获回执，正在返回。');}
      else recordSkip(b,result.skip);
      await resumeList(b,list);
    });
  }

  const PAGER='.pagination,.page-wrap,.options-pages,.ui-page,.pager,.page-box,.job-list-page,.pagination-box,.page-container';
  const SCROLL='.job-list-container,.job-list,.recommend-job-list,.job-recommend-result,.recommend-result-inner,.page-job-inner,.job-list-box';
  function pageButtons(d) {
    const out=new Set();
    for(const base of showing(d,PAGER)){
      for(const el of showing(base,'button,a,li,[role="button"],.next,.ui-icon-arrow-right,.icon-arrow-right,.page-next')) {
        if(!el.matches('.next,.page-next,.ui-icon-arrow-right,.icon-arrow-right') && !/^(下一页|下页|Next|›|>)$/i.test(labelOf(el)))continue;
        const candidate=el.closest('button,a,[role="button"],li')||el;
        out.add(candidate);
      }
    }
    for(const e of showing(d,'button[aria-label="下一页"],a[aria-label="下一页"],button[title="下一页"],a[title="下一页"]'))out.add(e);
    return topmost([...out]);
  }
  async function forward(b,list) {
    if(!b.paging)return false;
    b.phase='advance';b.target=null;
    const d=list.d;
    samePage(b,d);noPopup(d);
    const controls=pageButtons(d);
    let scroll=false;
    if(controls.length) {
      const next=unique(controls,'有多个翻页入口，已停止。');
      if(disabled(next)||next.closest('.disabled,.is-disabled,[aria-disabled="true"]')) return false;
      show('running','本页处理完毕，正在翻页。');
      clickOne(b,d,next);
    } else {
      const more=showing(d,'.job-list-container button,.job-list button,.load-more,[role="button"].load-more')
        .filter(el=>/^(加载更多|查看更多职位|更多职位)$/.test(displayed(el))&&!disabled(el));
      if(more.length)clickOne(b,d,unique(more,'加载更多入口不唯一。'));
      else {
        const containers=showing(d,SCROLL).filter(x=>x.scrollHeight>x.clientHeight+6 &&
          list.rows.some(r=>x.contains(r.root)));
        let scroller=containers.find(x=>/auto|scroll/.test(d.defaultView.getComputedStyle(x).overflowY));
        if(!scroller && d.scrollingElement?.scrollHeight>d.documentElement.clientHeight+8)scroller=d.scrollingElement;
        if(!scroller)return false;
        scroll=true;
        show('running','正在滚动列表，等待新职位。');
        scroller.scrollTo({top:scroller.scrollHeight,behavior:'instant'});
      }
    }
    const start=performance.now();
    const next=await awaitView(b,doc=>{
      noPopup(doc);
      const view=listing(doc);
      if(!view)return null;
      sameSearch(b,view);
      if(view.stamp!==list.stamp)return view;
      if(scroll && performance.now()-start>=PAGE_PAUSE)return {stamp:'end',end:true};
      return null;
    },'列表适配失败，翻页后未识别到新的职位列表。',480);
    if(next.end)return false;
    requireThat(!b.seenPages.has(next.stamp),'列表出现重复页，已停止。');
    b.seenPages.add(next.stamp);
    b.pages++;paint(b);
    return true;
  }
  function pageProgress() {
    return {valid:0,broken:0,blank:0,checked:0,waitUntil:0};
  }
  function recordSkip(b,reason) {
    b.skip++;
    const message='第 '+b.pages+' 页，第 '+b.seen+' 个扫描项已跳过，'+reason.replace(/。$/,'')+'。';
    $('issues').hidden=false;
    $('issueSummary').textContent='查看 '+b.skip+' 项跳过记录（识别问题 '+b.issueCount+' 项）';
    $('issueHistory').append((b.skip===1?'':'\n')+message);
    show('running',message);
  }
  function recordProblem(b,issue) {
    const p=b.progress;
    p.broken++;
    p.blank=issue.blank?p.blank+1:0;
    b.problems.set(issue.problem,(b.problems.get(issue.problem)||0)+1);
    b.issueCount++;
    recordSkip(b,issue.problem);
    requireThat(p.blank<3,'列表适配失败，连续 3 张卡片均无法读取公司和岗位，已停止。');
  }
  async function processQueue(b,source) {
    show('running','正在打开可见工作窗口，核对搜索范围。');
    const first=await awaitView(b,d=>{
      noPopup(d);
      const list=listing(d);
      if(!list)return null;
      if(!b.progress.waitUntil)b.progress.waitUntil=performance.now()+listGrace;
      // The controller may still be rendering when the trusted start click
      // opens the work window. A placeholder is never evidence of a match.
      const original=source.keys?.size?source:listing(document);
      if(!original)return null;
      if(shared(original,list))return list;
      if(!original.keys.size && !list.keys.size && original.url===list.url &&
        original.stamp===list.stamp && performance.now()>=b.progress.waitUntil)
        return {...list,diagnoseOnly:true};
      return null;
    },'列表适配失败，未识别到可与启动页核对的职位。请检查列表是否加载完成。',450);
    sameSearch(b,first);
    b.seenPages.add(first.stamp);
    while (true) {
      active(b);
      if(b.opened>=b.max||todayCount()>=MAX_DAY)return '已达到本轮或今日开聊上限。';
      const p=b.progress;
      const list=await awaitView(b,d=>{
        noPopup(d);
        const current=listing(d);
        if(current && !p.waitUntil)p.waitUntil=performance.now()+listGrace;
        if(current && performance.now()<p.waitUntil && current.rows.some(x=>!x.job.hunter && (x.issues.length || missing(x.job,true).length)))return null;
        return current;
      },'列表适配失败，未确认当前职位列表。',180);
      sameSearch(b,list);
      const row=list.rows.find(x=>!b.visited.has(x.visit));
      if(!row) {
        requireThat(!first.diagnoseOnly && !(p.broken && !p.valid),
          '列表适配失败，本页待核对的职位全部无法解析，已停止翻页。');
        requireThat(p.checked>0,'列表没有新增可检查的职位，已停止翻页。');
        requireThat(!b.paging || b.pages<100,'已达到本轮 100 页扫描上限。');
        if(!await forward(b,list))return b.paging?'可识别的职位列表已处理完毕。':'当前页已处理完毕。';
        b.progress=pageProgress();
        continue;
      }
      requireThat(b.seen<2000,'已达到本轮 2000 条扫描上限。');
      b.selection=null;b.phase='select';
      b.visited.add(row.visit);
      b.seen++;p.checked++;
      b.target={company:row.job.brandName,job:row.job.jobName,person:row.job.recruiter};
      show('running','正在检查职位和筛选条件。');
      if(first.diagnoseOnly) {
        requireThat(!row.identifiable,'列表已更新，请重新核对搜索条件。');
        const reason=earlyReason(row,config);
        if(!reason)recordProblem(b,readProblem(row));
        else {p.blank=0;recordSkip(b,reason);}
        continue;
      }
      const prepared=await prepareRole(b,list,row);
      if(prepared.problem) {
        recordProblem(b,prepared);
        await resumeList(b,list);
        continue;
      }
      p.blank=0;
      if(prepared.skip) {
        recordSkip(b,prepared.skip);
        if(!prepared.early)p.valid++;
        await resumeList(b,list);continue;
      }
      p.valid++;
      await conversation(b,prepared,list);
    }
  }

  function finalNote(b) {
    const detail=[...b.problems].map(([reason,count])=>reason+' × '+count).join('，');
    return ' 开聊 '+b.opened+'，图文完成 '+b.done+'，跳过 '+b.skip+'。'+(detail?' 列表识别问题共 '+b.issueCount+' 项，'+detail+'。':'');
  }

  async function run(event) {
    if (!event.isTrusted || running || !$('agree').checked || $('run').disabled) return;
    let b;
    try {
      const max=Number($('max').value),word=$('words').value.trim();
      requireThat(picture && word,'请先选择简历图片并设置通用语。');
      requireThat(Number.isInteger(max) && max>=1 && max<=MAX_DAY,'开聊上限必须是 1 至 150 的整数。');
      requireThat(window.isSecureContext && navigator.locks && crypto.subtle &&
        typeof GM_getValue==='function' && typeof GM_setValue==='function','无法访问防重存储或互斥锁。');
      pageSafety(document);noPopup(document);
      const source=listing(document) || (LIST_PATH.test(location.pathname) && !isChat(document) && showing(document,SCROLL+','+LOADING).length ?
        {path:location.pathname,scope:searchScope(document),url:document.URL}:null);
      requireThat(source,'列表适配失败，请打开受支持的职位列表，确认筛选条件并关闭旧聊天框。');
      const settings={max,word,photo:picture,paging:$('paging').checked,path:source.path,scope:source.scope};
      b=running={...settings,rev:version,pages:1,seen:0,opened:0,done:0,skip:0,phase:'ready',
        seenPages:new Set(),visited:new Set(),halt:null,progress:pageProgress(),problems:new Map(),issueCount:0};
      $('issues').hidden=true;$('issueHistory').textContent='';
      busy(true);paint(b);
      if(todayCount()>=MAX_DAY){show('done','今日已达本地开聊上限。');return;}
      // Use only one normal browser window, opened synchronously by the user's start click.
      b.work=window.open(source.url,WORK_NAME+crypto.randomUUID(),'popup=yes,width=1240,height=890,resizable=yes,scrollbars=yes');
      active(b);
      await navigator.locks.request('bif:auto:v2',{ifAvailable:true},async lock=>{
        requireThat(lock,'已有自动投递队列在运行。');
        const result=await processQueue(b,source);
        active(b);
        show('done',result+finalNote(b));
      });
    } catch(err) {
      const cause=b?.halt||err;
      const reason=cause instanceof Halt?cause.message:'工作页或防重存储异常。';
      const pending={opening:'开聊待核实。',photo:'图片待核实，未提交文字。',compose:'图片已确认，未点击文字发送。',text:'图片已确认，文字待核实。'};
      show('stopped',scanNote(b)+reason+(pending[b?.phase]||'')+(b?finalNote(b):''));
    } finally {
      if(b) {
        try {b.unwatch?.();}catch{}
        running=null;busy(false);
        $('target').textContent=targetLabel(b)||'队列已结束。';
        ++version;
      }else invalidateAfterError();
    }
  }
  function invalidateAfterError() {
    $('agree').checked=false;
    $('run').disabled=true;
  }
  $('run').onclick=run;
  $('stop').onclick=()=>stopNow(running);
  window.addEventListener('pagehide',()=>{
    stopNow(running,'控制页已离开，本轮终止。');
    clearPicture();$('words').value='';
  });
})();
