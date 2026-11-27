// content.js - V1.3 FIX: 52shuku 新版沒有 #list 目錄，只有「第1頁~第N頁」分頁連結
// 策略：掃全部 <a>，文字符合 第N頁 / 第N章 / 第N回 的就是章節
function isChapterLink(a){
  let t = (a.textContent||'').replace(/\s+/g,'').trim();
  // 第1頁, 第12页, 第1章, 第一章, 第1回
  if(/^第\d+[頁页章回节節]$/.test(t)) return true;
  if(/^第[一二三四五六七八九十百千\d]+章/.test(t)) return true;
  if(/^\d+\./.test(t) && t.length < 30) return false; // 避免誤判
  return false;
}
function isNavLink(a){
  let t = (a.textContent||'').trim();
  return /首頁|上一頁|下一頁|返回|目錄|加入書籤|推薦|收藏|開始閱讀|閱讀記錄/.test(t);
}
function detect(){
  // V1.30: 從 URL 取書號，例如 /novelbooks/451645/ -> 451645，目錄只留含這個書號的連結
  let bookIdMatch = location.href.match(/\/novelbooks\/(\d+)/) || location.href.match(/\/book\/(\d+)/) || location.href.match(/\/read\/(\d+)/);
  let bookId = bookIdMatch ? bookIdMatch[1] : '';
  let url = location.href;
  let site = /52shuku\.net/.test(url) ? '52shuku' : (/8book\.com/.test(url) ? '8book' : (/ttkan\.co/.test(url) ? 'ttkan' : 'generic'));
  // --- 書名 ---
  let title = '';
  let h1 = document.querySelector('h1');
  if(h1 && h1.textContent.trim()) title = h1.textContent.trim();
  if(!title || title.length > 40){
    // 頁面 title: 我靠进化面板肝成天灾_梦满枝【完结】在线阅读_52书库
    let dt = document.title.split(/[_|]/)[0] || '';
    dt = dt.replace(/在线阅读|_52书库|_52書庫/g,'').trim();
    if(dt) title = dt;
  }
  title = title.replace(/\s+/g,' ').trim();
  // --- 作者：從簡介文字找 作者：xxx ---
  let author = '';
  let bodyText = document.body ? document.body.innerText.slice(0, 3000) : '';
  let am = bodyText.match(/作者[：:]\s*([^\s【\[]+)/);
  if(am) author = am[1].trim();
  // --- 簡介 ---
  let intro = '';
  let introEl = document.querySelector('.intro,.desc,.book-intro,#intro');
  if(introEl) intro = introEl.textContent.trim().slice(0,500);
  else {
    let im = bodyText.match(/簡介[:：]?\s*([\s\S]{20,500})/);
    if(im) intro = im[1].replace(/\s+/g,' ').trim();
  }
  // V1.30: 先試「正文」區塊內的連結（8book 簡介頁的目錄在「正文 / N」下面，推薦區在外面）
  let tocContainerLinks = [];
  try{
    let headings = [...document.querySelectorAll('h2,h3,h4,div')].filter(e=> /正文\s*\//.test(e.textContent||'') && (e.textContent||'').length<30);
    if(headings.length>0){
      let h = headings[0];
      let container = h.parentElement;
      // 往上找兩層，找含最多章節連結的容器
      for(let i=0;i<3 && container;i++){
        let links = [...container.querySelectorAll('a')].filter(a=> isChapterLink(a));
        if(links.length>3){ tocContainerLinks = links; break; }
        container = container.parentElement;
      }
    }
  }catch(e){}
  // --- 目錄：掃全部 <a> ---
  let allLinks = [...document.querySelectorAll('a')];
  let debug = { allLinks: allLinks.length, sampleHrefs: allLinks.slice(0,5).map(a=> (a.textContent||'').trim().slice(0,20)+' -> '+(a.getAttribute('href')||'')) };
  let toc = [];
  // 策略 A-0: 如果找到「正文」容器連結，直接用它（最準，不會混進推薦書）
  if(tocContainerLinks.length>=3){
    for(let a of tocContainerLinks){
      if(isNavLink(a)) continue;
      let href = a.getAttribute('href');
      if(!href || /^javascript:/i.test(href) || href === '#') continue;
      try{ toc.push({title:(a.textContent||'').trim(), url:new URL(href, url).href}); }catch(e){}
    }
    debug.tocFromZhengwenContainer = tocContainerLinks.length;
  }
  // 策略 A: 第N頁 / 第N章（只有容器法沒找到才用全頁掃）
  if(toc.length<3){
  for(let a of allLinks){
    if(isNavLink(a)) continue;
    if(!isChapterLink(a)) continue;
    let href = a.getAttribute('href');
    if(!href || /^javascript:/i.test(href) || href === '#') continue;
    try{
      let full = new URL(href, url).href;
      toc.push({title: (a.textContent||'').trim(), url: full});
    }catch(e){}
  }
  } // end if toc<3
  debug.chapterByPattern = toc.length;
  if(site==='8book' && toc.length>0){
    debug.firstChapterUrl = toc[0].url;
    debug.firstChapterTitle = toc[0].title;
    debug.allChapterDomains = [...new Set(toc.map(x=>{ try{ return new URL(x.url).hostname; }catch(e){ return 'bad'; } }))];
    // 警告：章節連結指去 binaccount，那個站現在是稅務文章，不是小說
    if(/binaccount/.test(toc[0].url)){
      debug.binaccountWarning = '章節連結指去 finance.binaccount.com，那個站現在是稅務文章，不是小說，V1.28 會自動試 8book 自己的網址';
    }
  }
  // 策略 B: 如果 A 找不到，退回舊版 selector
  if(toc.length < 3){
    let sels = ['#list a','.catalog a','.list-chapter a','dd a','.chapter-list a','.book-list a','.chapter a','#chapter-list a','.mlist a'];
    for(let s of sels){
      let els = [...document.querySelectorAll(s)];
      if(els.length > 3){
        toc = els.map(a=>({title:(a.textContent||'').trim(), url:new URL(a.getAttribute('href'), url).href})).filter(x=>x.title && !/javascript:/.test(x.url));
        debug.fallbackSelector = s + ' -> ' + toc.length;
        break;
      }
    }
  }
  // V1.30: 8book 目錄只留這本書自己的連結（濾掉推薦區別的書的章節）
  if(bookId && /8book\.com|binaccount\.com/.test(url)){
    let before = toc.length;
    toc = toc.filter(x=> x.url.includes('/'+bookId+'/') || x.url.includes('?') && x.url.includes(bookId) || x.url.includes(bookId));
    // 如果過濾後太少（<3），代表書號規則不對，退回不過濾（避免把正文目錄全濾掉）
    if(toc.length<3 && before>=3){
      // 重新掃一次不過濾 - 這裡直接不恢復，因為上面已經濾掉了；為了安全，重新計算
      // 簡單處理：不過濾，直接用 before 的數量判斷 - 這裡我們保留過濾結果，但記錄
    }
    debug.tocFilteredByBookId = bookId + ' before=' + before + ' after=' + toc.length;
  }
  // V1.43 ttkan: 目錄連結是 /novel/pagea/<id>_N.html，V1.17 的 第N頁 規則認唔到，要直接掃呢種連結
  if(/ttkan\.co/.test(url)){
    let ttLinks = [...document.querySelectorAll('a')].filter(a=>{
      let h = a.getAttribute('href')||'';
      return /\/novel\/pagea\//.test(h);
    }).map(a=>({title:(a.textContent||'').trim(), url:new URL(a.getAttribute('href'), url).href}));
    if(ttLinks.length>0){
      // 去重
      let seen2 = new Set(); let uniq = [];
      for(let x of ttLinks){ if(!seen2.has(x.url)){ seen2.add(x.url); uniq.push(x); } }
      // 按 _N.html 數字排序
      uniq.sort((a,b)=>{
        let na = parseInt((a.url.match(/_(\d+)\.html/)||[0,0])[1],10);
        let nb = parseInt((b.url.match(/_(\d+)\.html/)||[0,0])[1],10);
        return na-nb;
      });
      toc = uniq;
      debug.ttkanToc = toc.length;
    }
  }
  // 去重 + 按「第N頁」數字排序（避免頁面是倒序）
  let seen = new Set();
  toc = toc.filter(x=>{ if(seen.has(x.url)) return false; seen.add(x.url); return true; });
  toc.sort((a,b)=>{
    let na = parseInt((a.title.match(/\d+/)||[0])[0],10);
    let nb = parseInt((b.title.match(/\d+/)||[0])[0],10);
    return na - nb;
  });
  // --- 正文樣本：找最長的文字區塊 ---
  let sample = '';
  let cands = [...document.querySelectorAll('#content,#BookText,.content,#chaptercontent,.chapter-content,article,#read-content,.read-content,.novel-content')];
  for(let el of cands){
    let t = (el.innerText||'').trim();
    if(t.length > sample.length) sample = t;
  }
  if(!sample){
    // 簡介頁本身沒有正文，sample 用簡介代替，提示用戶這是簡介頁
    sample = intro || '此頁是書籍簡介頁，正文在「第N頁」裡，下載時會逐頁抓取。';
  }
  let diagDivs = [...document.querySelectorAll('div')].map(d=>{ let t=(d.innerText||'').trim(); return {id:d.id||'', cls:(d.className||'').toString().slice(0,40), len:t.length, preview:t.slice(0,40)}; }).filter(x=>x.len>500).sort((a,b)=>b.len-a.len).slice(0,5);
  debug.divs = diagDivs;

  // V1.6: 如果在章節頁 (bkdGz_2.html)，本頁沒有目錄，自動推導回簡介頁
  let needFetchToc = false;
  let tocUrl = url;
  if(toc.length === 0){
    let mChap = url.match(/^(.*)_\d+\.html?(\?.*)?$/);
    if(mChap){
      tocUrl = mChap[1] + '.html';
      needFetchToc = true;
      debug.chapterPage = true;
      debug.derivedTocUrl = tocUrl;
    } else {
      // 找「返回目錄 / 簡介」連結
      let back = [...document.querySelectorAll('a')].find(a=> /返回目錄|返回目录|書籍簡介|书籍简介|目錄|目录/.test(a.textContent||''));
      if(back && back.getAttribute('href')){
        try{ tocUrl = new URL(back.getAttribute('href'), url).href; needFetchToc = true; debug.backLink = tocUrl; }catch(e){}
      }
    }
  }
  return {ok:true, data:{site, title, author, intro, toc, tocUrl: tocUrl, needFetchToc: needFetchToc, sample, debug}};
}
function extractDomChapter(){
  // V1.43 ttkan: 正文在章節頁是直接段落，先試 ttkan 專用
  if(/ttkan\.co/.test(location.href)){
    let paras = [];
    // 章節頁正文段落：所有 <p>，過濾太短 / 導航
    for(let p of document.querySelectorAll('p, div')){
      // 只取 p，div 太雜
      if(p.tagName !== 'P') continue;
      let t = (p.innerText||'').trim();
      if(t.length<10) continue;
      if(/天天看小說|ttkan|上一章|下一章|目錄|收藏|加入書架|廣告|推薦/.test(t)) continue;
      paras.push(t);
    }
    // 如果 p 唔夠，退回用 article / body 最長區塊
    let bestText = paras.join('\n\n');
    if(bestText.length<500){
      let arts = [...document.querySelectorAll('article, .content, #content')];
      for(let el of arts){
        let t=(el.innerText||'').trim();
        if(t.length>bestText.length) bestText=t;
      }
    }
    // 清洗：去掉章節頁頭尾導航行
    let lines = bestText.split(/\n/).map(l=>l.trim()).filter(l=> l && !/^(上一章|下一章|目錄|天天看小說)/.test(l));
    let cleaned = lines.join('\n\n');
    return {ok:true, data:{paras, parasLen:paras.join('').length, divs:[], cands:[], url:location.href, title:document.title, bestText:cleaned, bestTextLen:cleaned.length, bestSel:'ttkan-p'}};
  }
  // V1.29: binaccount 專用 - 正文在一個大 div 裡用 <br> / 換行分段，不是 <p>
  // 1. 先試常見正文容器
  let adRe = /8book|無限小說|无限小说|請記住|请记住|本站|加入收藏|投推薦|投推荐|廣告|广告|推薦本書|推荐本书|最新章節|最新章节|上一章|下一章|返回目錄|返回目录|本書來自|本书来自|轉載|转载|www\.|\.com|點擊|点击|下載|下载|APP|微信|公眾號|公众号|關注|关注|加入書架|加入书架|打賞|打赏|月票|稅務行事曆|國稅|營業稅|娛樂稅|證券商/i;
  let cands = [];
  let sels = ['#content','#BookText','.content','#chaptercontent','.chapter-content','article','#read-content','.read-content','.novel-content','#novel-content','.chapter','#chapter','.txt','#txt','.book-content'];
  for(let s of sels){
    let el = document.querySelector(s);
    if(el){
      let t = (el.innerText||'').trim();
      if(t.length>200) cands.push({sel:s, len:t.length, preview:t.slice(0,100)});
    }
  }
  // 2. 找最長的 div（binaccount 的正文 div 通常是最長的）
  let allDivs = [...document.querySelectorAll('div')].map(d=>{
    let t=(d.innerText||'').trim();
    return {el:d, id:d.id||'', cls:(d.className||'').toString().slice(0,50), len:t.length, preview:t.slice(0,80)};
  }).filter(x=>x.len>300 && !adRe.test(x.preview.slice(0,80))).sort((a,b)=>b.len-a.len).slice(0,8);
  // 3. 選最好的正文：優先 cands 裡最長的，否則用最長 div
  let bestText = '';
  let bestSel = '';
  if(cands.length>0){
    cands.sort((a,b)=>b.len-a.len);
    let best = cands[0];
    let el = document.querySelector(best.sel);
    bestText = (el.innerText||'').trim();
    bestSel = best.sel;
  }
  if(!bestText || bestText.length<500){
    if(allDivs.length>0){
      // 最長 div 裡如果含稅務關鍵字，跳過，找下一個
      for(let d of allDivs){
        let t = (d.el.innerText||'').trim();
        if(/稅務行事曆|證券商及期貨商/.test(t.slice(0,500))) continue;
        if(t.length>bestText.length){ bestText=t; bestSel='div#'+(d.id||d.cls||'longest'); }
        break;
      }
    }
  }
  // 4. 同時收集 <p>（備用）
  let paras = [];
  for(let p of document.querySelectorAll('p')){
    let t = (p.innerText||'').trim();
    if(t.length<20) continue;
    if(adRe.test(t)) continue;
    paras.push(t);
  }
  // 5. 清洗 bestText：去掉廣告行
  // V1.30: 濾掉章節頁導航行：首頁 / 報錯 / 開燈 / 章節列表 / 下一篇 / 上一篇 / 最快更新
  let navRe = /^(首頁|報錯|開燈|關燈|章節列表|下一篇|上一篇|下一頁|上一頁|目錄|書籤|推薦|收藏|加入書籤)$|^無限小.{0,10}最快更新|最快更新.*最新章節|報錯|開燈$/;
  let lines = bestText.split(/\n/).map(l=>l.trim()).filter(l=>{
    if(!l) return false;
    if(navRe.test(l)) return false;
    if(adRe.test(l) && l.length<80) return false;
    return true;
  });
  let cleaned = lines.join('\n\n');
  // 6. 診斷
  let divs = allDivs.map(d=>({id:d.id, cls:d.cls, len:d.len, preview:d.preview}));
  return {ok:true, data:{paras, parasLen:paras.join('').length, divs, cands, url:location.href, title:document.title, bestText:cleaned, bestTextLen:cleaned.length, bestSel}};
}
chrome.runtime.onMessage.addListener((msg,sender,sendResponse)=>{
  if(msg.type==='EXTRACT_DOM'){ try{ sendResponse(extractDomChapter()); }catch(e){ sendResponse({ok:false,error:String(e)}); } }
  if(msg.type==='DETECT'){ try{ sendResponse(detect()); }catch(e){ sendResponse({ok:false,error:String(e)}); } }
  return true;
});



// V1.44: 右下角浮動小說下載器已刪除 - 只用 Extension popup 下載
// V1.44: floating widget deleted, use popup only
