// background.js - V1.2 FIX:
// 1. Service Worker 沒有 DOMParser -> Regex + 平衡括號抓 div
// 2. Service Worker 的 Blob URL 給 downloads API 用會失敗 -> 把全文回傳給 Popup，由 Popup 下載
importScripts('cleaner.js','converter.js');

function log(...a){ console.log('[novel-downloader bg]', ...a); }

function stripTags(html){
  let t = html || '';
  t = t.replace(/<script[\s\S]*?<\/script>/gi,'');
  t = t.replace(/<style[\s\S]*?<\/style>/gi,'');
  t = t.replace(/<iframe[\s\S]*?<\/iframe>/gi,'');
  t = t.replace(/<ins[\s\S]*?<\/ins>/gi,'');
  t = t.replace(/<br\s*\/?>/gi,'\n');
  t = t.replace(/<\/p\s*>/gi,'\n\n');
  t = t.replace(/<\/div\s*>/gi,'\n');
  t = t.replace(/<[^>]+>/g,'');
  t = t.replace(/&nbsp;/gi,' ');
  t = t.replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;/gi,"'");
  return t;
}

// 平衡括號：從 <div id="content"> 開始，數 <div / </div>，抓到對應的結尾
function extractDivBalanced(html, id){
  let re = new RegExp('<div[^>]*\\bid=["\']' + id + '["\'][^>]*>', 'i');
  let m = re.exec(html);
  if(!m) return null;
  let start = m.index + m[0].length;
  let depth = 1;
  let tagRe = /<(\/?)div\b[^>]*>/gi;
  tagRe.lastIndex = start;
  let tm;
  while((tm = tagRe.exec(html)) !== null){
    if(tm[1] === '/'){ depth--; if(depth === 0) return html.slice(start, tm.index); }
    else depth++;
  }
  return html.slice(start); // 沒找到結尾就取到尾
}

function extractContent(html, site){
  // V1.8: 在 HTML 層就切掉「開始閱讀」之前的所有頁頭/廣告/導航
  // 匹配所有混寫：开始阅读 / 開始閱讀 / 開始阅读 / 开始閱讀
  let cutRe = /开始阅读|開始閱讀|開始阅读|开始閱讀|開始阅讀|开始阅讀/;
  let cutIdx = (html||'').search(cutRe);
  if(cutIdx > 0){
    let after = html.slice(cutIdx);
    // 只有後面還夠長（>2000字）才切，避免誤切正文裡的「開始閱讀」回憶
    if(after.length > 2000){
      html = after;
      log('CUT_BEFORE in HTML at', cutIdx, 'remaining HTML len=', html.length);
    } else {
      log('CUT_BEFORE skipped, after too short', after.length);
    }
  } else {
    log('CUT_BEFORE not found in HTML');
  }
  let h = html || '';
  h = h.replace(/<(header|nav|footer|aside)[\s\S]*?<\/\1>/gi, '');
  let inner = extractDivBalanced(h, 'content') || extractDivBalanced(h, 'BookText') || extractDivBalanced(h, 'chaptercontent') || extractDivBalanced(h, 'book_con');
  let txtA = inner ? stripTags(inner) : '';
  let best='', bestScore=0, bestInfo='';
  let divRe = /<div[^>]*>/gi; let m; let count=0;
  while((m = divRe.exec(h)) !== null && count < 200){
    count++;
    let startIdx = m.index + m[0].length; let depth=1; let tagRe = /<(\/?)div\b[^>]*>/gi; tagRe.lastIndex=startIdx; let tm, endIdx=-1;
    while((tm = tagRe.exec(h)) !== null){ if(tm[1]==='/'){ depth--; if(depth===0){ endIdx=tm.index; break; } } else depth++; }
    if(endIdx===-1) continue;
    let block = h.slice(startIdx, endIdx); let text = stripTags(block);
    let linkText = (block.match(/<a[^>]*>([\s\S]*?)<\/a>/gi) || []).join('').replace(/<[^>]+>/g,'').length;
    let score = text.length - linkText*3;
    if(text.length>500 && score>bestScore){ bestScore=score; best=text; bestInfo='div#'+count+' len='+text.length+' linkLen='+linkText; }
  }
  let chosen='', strategy='';
  if(txtA.length>500 && txtA.length >= best.length*0.8){ chosen=txtA; strategy='id'; }
  else if(best.length>500){ chosen=best; strategy='longest-block '+bestInfo; }
  else if(txtA.length>0){ chosen=txtA; strategy='id-fallback'; }
  else { let body = h.match(/<body[^>]*>([\s\S]*?)<\/body>/i); chosen=stripTags(body?body[1]:h); strategy='body-fallback (BAD)'; }
  log('extractContent strategy='+strategy+' len='+chosen.length+' preview='+chosen.slice(0,120).replace(/\n/g,' '));
  return chosen;
}

function extractToc(html, baseUrl){
  // V1.11: 優先只抓「第N頁」- 52shuku 簡介頁的雜連結太多，舊版全抓會混入 開始閱讀/專題 等
  let toc = [];
  let re = /<a[^>]+href="([^"]+)"[^>]*>([^<]+)<\/a>/gi;
  let m;
  let all = [];
  while((m = re.exec(html)) !== null){
    let href = m[1].trim();
    let title = m[2].replace(/&nbsp;/g,' ').trim();
    if(!title || /javascript:/i.test(href)) continue;
    all.push({href, title});
  }
  log('extractToc: all links=', all.length, 'sample=', JSON.stringify(all.slice(0,3)));
  // 策略 A: 第N頁
  let byPage = [];
  for(let x of all){
    let t = x.title.replace(/\s/g,'');
    if(/^第\d+[頁页]$/.test(t)){
      try{ byPage.push({title: x.title, url: new URL(x.href, baseUrl).href, n: parseInt(t.match(/\d+/)[0],10)}); }catch(e){}
    }
  }
  if(byPage.length >= 3){
    byPage.sort((a,b)=> a.n - b.n);
    toc = byPage.map(x=>({title:x.title, url:x.url}));
    log('extractToc: strategy=第N頁 got', toc.length);
    return toc;
  }
  // 策略 B: 退回舊版 - 抓所有 .html 連結
  for(let x of all){
    if(!/\.html?/i.test(x.href)) continue;
    if(/^\s*(首頁|上一頁|下一頁|返回|目錄|加入書籤|推薦|收藏)\s*$/.test(x.title)) continue;
    try{ toc.push({title: x.title, url: new URL(x.href, baseUrl).href}); }catch(e){}
  }
  let seen = new Set();
  toc = toc.filter(x=>{ if(seen.has(x.url)) return false; seen.add(x.url); return true; });
  log('extractToc: strategy=fallback got', toc.length);
  return toc;
}
function generateChaptersByPattern(tocUrl, from, to){
  // V1.11: 目錄抓不到時的保底 - 52shuku 規律是 bkdGz.html -> bkdGz_1.html ... bkdGz_320.html
  // 直接按 from/to 生成，不用等目錄
  let m = tocUrl.match(/^(.*)\.html?(\?.*)?$/);
  if(!m) return [];
  let baseUrl = m[1];
  let f = from||1, t = to||from||10;
  let out = [];
  for(let i=f;i<=t;i++){
    out.push({title: '第'+i+'頁', url: baseUrl + '_' + i + '.html'});
  }
  log('generateChaptersByPattern', tocUrl, '->', f, '-', t, '=>', out.length, 'first=', out[0]?.url);
  return out;
}


function findNextPage(html, baseUrl){
  let re = /<a[^>]+href="([^"]+)"[^>]*>([^<]*下一[頁页][^<]*)<\/a>/gi;
  let m;
  while((m = re.exec(html)) !== null){
    if(/下一章/.test(m[2])) continue;
    try{ return new URL(m[1], baseUrl).href; }catch(e){}
  }
  return null;
}

async function fetchText(url){
  log('fetch', url);
  for(let attempt=0; attempt<3; attempt++){
    try{
      let res = await fetch(url, {headers:{'Referer': url}, credentials:'include'});
      log('fetch status', res.status, url);
      let buf = await res.arrayBuffer();
      let txt = new TextDecoder('utf-8').decode(buf);
      if(txt.includes('[STRIPPED 3 bytes]')){
        try{ txt = new TextDecoder('gbk').decode(buf); log('decoded as GBK'); }catch(e){}
      }
      return txt;
    }catch(e){
      log('fetch fail attempt', attempt, e.message);
      if(attempt===2) throw e;
      await new Promise(r=>setTimeout(r, 800*(attempt+1)));
    }
  }
}

async function fetchChapter(ch, site){
  let html = await fetchText(ch.url);
  let raw = extractContent(html, site);
  let nextUrl = findNextPage(html, ch.url);
  let pages = 0;
  while(nextUrl && pages < 5){
    if(nextUrl === ch.url) break;
    let nh = await fetchText(nextUrl);
    raw += '\n' + extractContent(nh, site);
    nextUrl = findNextPage(nh, nextUrl);
    pages++;
  }
  return raw;
}

chrome.runtime.onMessage.addListener((msg,sender,sendResponse)=>{
  if(msg.type !== 'START_DOWNLOAD') return;
  (async()=>{
    try{
      let {title, author, intro, chapters, convert, tocUrl} = msg.payload;
      log('START', {title, tocUrl, chapters: chapters?.length, convert});
      let site = tocUrl && tocUrl.includes('52shuku') ? '52shuku' : 'generic';
      if(!chapters || !chapters.length){
        try{
          let html = await fetchText(tocUrl);
          log('fetched TOC HTML len=', html.length, 'preview=', html.slice(0,200).replace(/\n/g,' '));
          chapters = extractToc(html, tocUrl);
          log('fetched TOC from', tocUrl, 'got', chapters.length);
        }catch(e){
          log('fetch TOC FAILED', e.message, '-> fallback to pattern generation');
          chapters = [];
        }
        // V1.11: 目錄抓不到 / 抓太少 -> 直接用 URL 規律生成，絕不停住
        if(!chapters || chapters.length < 3){
          let f = msg.payload?.from||1, t2 = msg.payload?.to||msg.payload?.from||10;
          log('TOC too few (', chapters?.length, '), using pattern generation for', f, '-', t2);
          chapters = generateChaptersByPattern(tocUrl, f, t2);
        }
        // V1.6/V1.11: 只有從目錄抓來的才需要切，pattern 生成的已經是 from-to 了
        if(msg.payload && msg.payload.needFetchToc && msg.payload.from && chapters.length > (msg.payload.to||0)){
          let f = msg.payload.from||1, t2 = msg.payload.to||chapters.length;
          chapters = chapters.slice(f-1, t2);
          log('sliced TOC to', f, '-', t2, '=>', chapters.length);
        }
      }
      if(!chapters.length){
        chrome.runtime.sendMessage({type:'ERROR', payload:'無法取得目錄：目錄為空。請確認你在目錄頁開啟，或按 F12 > Console 看 [novel-downloader bg] 的 log。'});
        return;
      }
      let total = chapters.length, done = 0, failed = 0;
      let out = [];
      out.push(title);
      if(author) out.push('作者：' + author);
      if(intro) out.push('簡介：' + intro);
      out.push('');
      let idx = 0;
      async function worker(){
        while(idx < chapters.length){
          let i = idx++; let ch = chapters[i];
          try{
            let raw = await fetchChapter(ch, site);
            let cleaned = cleanChapterText(raw); let convertCheck = (cleaned.match(/说|进|这|发/g)||[]).length + '简残留'; log('chapter', ch.title, 'rawLen=', raw.length, 'cleanLen=', cleaned.length, 'convertMode=', convert, 'convertCheck=', convertCheck); log('chapter', ch.title, 'rawLen=', raw.length, 'cleanLen=', cleaned.length);
            cleaned = convertText(cleaned, convert);
            let chTitle = convertText(ch.title, convert);
            out[i+1] = chTitle + '\n\n' + cleaned;
          }catch(e){ failed++; log('chapter fail', ch.title, e.message); out[i+1] = convertText(ch.title, convert) + '\n\n[下載失敗：' + e.message + ']'; }
          done++;
          try{ chrome.runtime.sendMessage({type:'PROGRESS', payload:{done, total, failed, current: chapters[Math.min(done, total-1)]?.title || ''}}); }catch(e){}
        }
      }
      await Promise.all([worker(), worker(), worker()]);
      let finalText = out.join('\n\n----------------\n\n');
      let safe = title.replace(/[\\/:*?"<>|]/g,'_').slice(0,50) || 'novel';
      let filename = safe + '.txt';
      log('DONE total=', total, 'failed=', failed, 'textLen=', finalText.length);
      // V1.2: 不在 SW 裡建 Blob，直接把全文傳給 Popup 下載
      chrome.runtime.sendMessage({type:'DOWNLOAD_DATA', payload:{filename, text: finalText, total, failed}});
      chrome.runtime.sendMessage({type:'DONE', payload:{total, failed, filename}});
    }catch(e){
      log('FATAL', e);
      chrome.runtime.sendMessage({type:'ERROR', payload: '下載失敗：' + e.message + ' | 請按 F12 > Console 看 [novel-downloader bg] log'});
    }
  })();
  return true;
});
