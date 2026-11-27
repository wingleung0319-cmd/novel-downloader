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
  let url = location.href;
  let site = /52shuku\.net/.test(url) ? '52shuku' : 'generic';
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
  // --- 目錄：掃全部 <a> ---
  let allLinks = [...document.querySelectorAll('a')];
  let debug = { allLinks: allLinks.length, sampleHrefs: allLinks.slice(0,5).map(a=> (a.textContent||'').trim().slice(0,20)+' -> '+(a.getAttribute('href')||'')) };
  let toc = [];
  // 策略 A: 第N頁 / 第N章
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
  debug.chapterByPattern = toc.length;
  // 策略 B: 如果 A 找不到，退回舊版 selector
  if(toc.length < 3){
    let sels = ['#list a','.catalog a','.list-chapter a','dd a','.chapter-list a'];
    for(let s of sels){
      let els = [...document.querySelectorAll(s)];
      if(els.length > 3){
        toc = els.map(a=>({title:(a.textContent||'').trim(), url:new URL(a.getAttribute('href'), url).href})).filter(x=>x.title && !/javascript:/.test(x.url));
        debug.fallbackSelector = s + ' -> ' + toc.length;
        break;
      }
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
  let cands = [...document.querySelectorAll('#content,#BookText,.content,#chaptercontent,.chapter-content,article')];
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
chrome.runtime.onMessage.addListener((msg,sender,sendResponse)=>{
  if(msg.type==='DETECT'){ try{ sendResponse(detect()); }catch(e){ sendResponse({ok:false,error:String(e)}); } }
  return true;
});
