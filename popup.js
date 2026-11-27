let detected=null;
let debugLog=[];
const $=id=>document.getElementById(id);
function dbg(msg){
  debugLog.push(new Date().toLocaleTimeString()+' '+msg);
  $('debug').textContent = debugLog.slice(-12).join('\n');
  console.log('[novel-downloader popup]', msg);
}
async function getTab(){let [t]=await chrome.tabs.query({active:true,currentWindow:true});return t;}
async function detect(){
  let tab=await getTab();
  $('status').textContent='偵測中：'+tab.url;
  dbg('detect tab='+tab.url);
  try{
    let res=await chrome.tabs.sendMessage(tab.id,{type:'DETECT'});
    dbg('detect res ok='+(res&&res.ok)+' toc='+(res&&res.data&&res.data.toc&&res.data.toc.length));
    if(!res||!res.ok){ $('status').textContent='此頁無法偵測，請重新整理頁面後再試。'; dbg('detect fail: no res'); return; }
    detected=res.data;
    $('title').value=detected.title||''; $('author').value=detected.author||'';
    if(detected.debug && detected.debug.binaccountWarning){
      $('status').textContent = '⚠️ ' + detected.debug.binaccountWarning + '\n第一章連結：' + (detected.debug.firstChapterUrl||'');
      dbg('binaccount warning: '+detected.debug.binaccountWarning);
      dbg('first chapter URL: '+(detected.debug.firstChapterUrl||''));
      dbg('chapter domains: '+JSON.stringify(detected.debug.allChapterDomains||[]));
    }
    $('preview').textContent=(detected.sample||'').slice(0,600)||'未找到正文，請確認你在小說目錄/章節頁';
    // V1.27: 8book 在簡介頁/章節頁都試著抓一次 DOM，寫進 Debug，讓你不用開 F12
    try{
      let domRes = await chrome.tabs.sendMessage(tab.id, {type:'EXTRACT_DOM'});
      if(domRes && domRes.ok){
        dbg('DOM diag paras='+(domRes.data.paras||[]).length+' parasLen='+domRes.data.parasLen);
        dbg('DOM diag divs='+JSON.stringify(domRes.data.divs||[]).slice(0,800));
        dbg('DOM diag cands='+JSON.stringify(domRes.data.cands||[]).slice(0,500));
        dbg('DOM diag bestSel='+(domRes.data.bestSel||'')+' bestTextLen='+domRes.data.bestTextLen);
        if(domRes.data.bestText && domRes.data.bestText.length>200){
          $('preview').textContent = '【DOM 抓到的正文預覽】\n' + domRes.data.bestText.slice(0,600);
        } else if((domRes.data.paras||[]).length>0){
          $('preview').textContent = '【DOM 抓到的正文預覽】\n' + (domRes.data.paras||[]).slice(0,3).join('\n\n').slice(0,600);
        }
      }
    }catch(e){ dbg('DOM diag fail '+e.message); }
    $('status').textContent=`偵測成功：${detected.site} | 目錄 ${detected.toc?.length||0} 章\n目錄來源：${detected.tocUrl||tab.url}`;
  }catch(e){ $('status').textContent='偵測失敗：'+e.message+'\n請重新整理頁面再試一次。'; dbg('detect error '+e.message); }
}
$('detect').onclick=detect;
$('range').onchange=()=>{ $('customRange').style.display=$('range').value==='custom'?'flex':'none'; };
detect();
async function downloadViaDom8book(chapters, convertVal){
  // V1.31 全新做法：不用背景分頁（binaccount 會給背景分頁看稅務頁）
  // 改用你現在這個前景分頁，一頁一頁跳過去抓，binaccount 就會給小說
  let [curTab] = await chrome.tabs.query({active:true, currentWindow:true});
  if(!curTab){ $('status').textContent='❌ 找不到當前分頁'; return; }
  let allText = [];
  let failed = 0;
  let total = chapters.length;
  $('status').textContent = 'V1.31 前景分頁模式：下載期間請不要切換分頁，正在用你這個分頁逐章跳轉...';
  for(let i=0;i<chapters.length;i++){
    let ch = chapters[i];
    $('status').textContent = `前景分頁模式：第 ${i+1} / ${total} 章\n${ch.title}\n正在跳轉到：${ch.url}\n請不要切換分頁...`;
    $('bar').style.width = ((i/total)*100)+'%';
    dbg(`V1.31 foreground chapter ${i+1}/${total} ${ch.title} ${ch.url}`);
    try{
      await chrome.tabs.update(curTab.id, {url: ch.url});
      // 等 JS 跑完：binaccount 小說要等久一點
      await new Promise(r=>setTimeout(r, 5000));
      let res = null;
      for(let attempt=0; attempt<3; attempt++){
        try{ res = await chrome.tabs.sendMessage(curTab.id, {type:'EXTRACT_DOM'}); if(res && res.ok) break; }catch(e){ await new Promise(r=>setTimeout(r, 2000)); }
      }
      if(!res || !res.ok){ dbg(`V1.31 fail no res chapter ${i+1}`); failed++; continue; }
      let txt = (res.data.bestText && res.data.bestText.length>300) ? res.data.bestText : (res.data.paras||[]).join('\n\n');
      dbg(`V1.31 chapter ${i+1} bestSel=${res.data.bestSel} len=${txt.length} preview=${txt.slice(0,120).replace(/\n/g,' ')}`);
      // 如果還是稅務頁，代表 binaccount 還沒給小說，再等一次 + 重新整理
      if(/稅務行事曆|稅美人|勿忘萬稅|記帳幫手|產創條例/.test(txt.slice(0,2000))){
        dbg(`V1.31 chapter ${i+1} still tax page, reloading foreground tab and waiting 8s...`);
        await chrome.tabs.reload(curTab.id);
        await new Promise(r=>setTimeout(r, 8000));
        try{ res = await chrome.tabs.sendMessage(curTab.id, {type:'EXTRACT_DOM'}); }catch(e){}
        if(res && res.ok){
          txt = (res.data.bestText && res.data.bestText.length>300) ? res.data.bestText : (res.data.paras||[]).join('\n\n');
          dbg(`V1.31 chapter ${i+1} after reload len=${txt.length} preview=${txt.slice(0,120).replace(/\n/g,' ')}`);
        }
      }
      if(/稅務行事曆|稅美人|勿忘萬稅/.test(txt.slice(0,2000))){
        dbg(`V1.31 chapter ${i+1} STILL tax page, marking failed - binaccount did not serve novel in foreground tab`);
        failed++;
        allText.push(`\n\n${ch.title}\n[本章仍是稅務頁，binaccount 未給小說，請手動打開此章再用「抓本頁」]\n`);
        continue;
      }
      if(txt.length<300){ dbg(`V1.31 chapter ${i+1} TOO SHORT len=${txt.length}`); failed++; continue; }
      let outTxt = txt;
      try{
        if(convertVal==='s2t') outTxt = s2tConvert(txt, 'tw');
        else if(convertVal==='s2hk') outTxt = s2tConvert(txt, 'hk');
        else if(convertVal==='t2s') outTxt = t2sConvert(txt);
      }catch(e){}
      allText.push(`\n\n${ch.title}\n\n`+outTxt);
    }catch(e){ dbg(`V1.31 chapter ${i+1} error ${e.message}`); failed++; }
    await new Promise(r=>setTimeout(r, 500));
  }
  let titleVal = $('title').value||detected.title||'未命名小說';
  let authorVal = $('author').value||detected.author||'';
  let full = `${titleVal}\n作者：${authorVal}\n\n${detected.intro||''}\n` + allText.join('');
  dbg(`V1.31 DONE total=${total} failed=${failed} fullLen=${full.length}`);
  doDownload(`${titleVal}.txt`, full);
  $('download').disabled=false;
  $('status').textContent = `✅ 完成！共 ${total} 章，失敗 ${failed} 章\n已觸發下載 ${titleVal}.txt`;
}

// V1.32 手動模式：不跳轉分頁。你在 8book 點章節（保留 referrer），再按「抓本章追加」，一章一章存起來
let manualChapters = [];
let manualIndex = 0;
async function startManualMode(){
  if(!detected || !detected.toc || !detected.toc.length){ await detect(); if(!detected || !detected.toc.length) return; }
  manualChapters = detected.toc.slice(0);
  manualIndex = 0;
  // 讀取之前存的進度
  try{
    let saved = await chrome.storage.local.get(['manualText','manualIndex','manualTitle']);
    if(saved.manualTitle === (detected.title||'') && saved.manualText){
      manualIndex = saved.manualIndex||0;
      $('status').textContent = `手動模式：已恢復進度，已抓 ${manualIndex} / ${manualChapters.length} 章\n請在 8book 點「${manualChapters[manualIndex]?.title||''}」，等小說出現，再按「抓本章追加」`;
      dbg('manual resume index='+manualIndex);
      return;
    }
  }catch(e){}
  await chrome.storage.local.set({manualText:'', manualIndex:0, manualTitle:detected.title||''});
  $('status').textContent = `手動模式已開始：共 ${manualChapters.length} 章\n第 1 步：在 8book 點「${manualChapters[0]?.title||''}」，等你眼睛看到小說，再按「抓本章追加」`;
  dbg('manual start chapters='+manualChapters.length);
}
async function grabChapterAppend(){
  if(!manualChapters.length){ await startManualMode(); return; }
  let [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  if(!tab) return;
  let ch = manualChapters[manualIndex];
  if(!ch){ $('status').textContent='已全部抓完，按「完成並下載」'; return; }
  dbg('manual grab chapter '+ (manualIndex+1) + ' ' + ch.title + ' tab=' + tab.url);
  $('status').textContent = `正在抓第 ${manualIndex+1} 章：${ch.title} ...`;
  try{
    let res = await chrome.tabs.sendMessage(tab.id, {type:'EXTRACT_DOM'});
    if(!res || !res.ok){ $('status').textContent='❌ 抓不到，請重新整理頁面再試'; return; }
    let txt = (res.data.bestText && res.data.bestText.length>300) ? res.data.bestText : (res.data.paras||[]).join('\n\n');
    dbg(`manual grab len=${txt.length} preview=${txt.slice(0,120).replace(/\n/g,' ')}`);
    if(/稅務行事曆|稅美人|勿忘萬稅|記帳幫手|產創條例/.test(txt.slice(0,2000))){
      $('status').textContent = '⚠️ 這頁還是稅務頁，不是小說！\n請確認你眼睛看到的是小說，再按一次。\n如果眼睛看到是小說但抓到是稅務，請把 Debug Log 貼給我';
      return;
    }
    if(txt.length<300){ $('status').textContent='⚠️ 這頁抓到的太短 ('+txt.length+' 字)，可能 JS 還沒跑完，等幾秒再按一次'; return; }
    let outTxt = txt;
    try{
      let cv = $('convert').value;
      if(cv==='s2t') outTxt = s2tConvert(txt,'tw');
      else if(cv==='s2hk') outTxt = s2tConvert(txt,'hk');
      else if(cv==='t2s') outTxt = t2sConvert(txt);
    }catch(e){}
    let saved = await chrome.storage.local.get(['manualText']);
    let prev = saved.manualText||'';
    let newText = prev + `\n\n${ch.title}\n\n` + outTxt;
    manualIndex++;
    await chrome.storage.local.set({manualText:newText, manualIndex:manualIndex, manualTitle:detected.title||''});
    if(manualIndex>=manualChapters.length){
      $('status').textContent = `✅ 全部抓完！共 ${manualChapters.length} 章，按「完成並下載」`;
    }else{
      $('status').textContent = `✅ 已抓第 ${manualIndex} / ${manualChapters.length} 章：${ch.title}\n下一步：在 8book 點「${manualChapters[manualIndex]?.title||''}」，等小說出現，再按「抓本章追加」`;
    }
    dbg('manual saved index='+manualIndex);
  }catch(e){ $('status').textContent='❌ 抓失敗：'+e.message; dbg('manual grab error '+e.message); }
}
async function finishManualDownload(){
  let saved = await chrome.storage.local.get(['manualText','manualTitle','manualIndex']);
  let txt = saved.manualText||'';
  if(!txt){ $('status').textContent='還沒抓到任何一章，先按「抓本章追加」'; return; }
  let titleVal = $('title').value||saved.manualTitle||detected.title||'小說';
  let authorVal = $('author').value||detected.author||'';
  let full = `${titleVal}\n作者：${authorVal}\n\n${detected.intro||''}\n` + txt;
  doDownload(`${titleVal}.txt`, full);
  $('status').textContent = `✅ 已下載，共 ${saved.manualIndex||0} 章`;
  await chrome.storage.local.set({manualText:'', manualIndex:0});
}

// V1.31: 抓本頁按鈕 - 你手動打開章節頁（你看得到小說的那一頁），按它就抓那一頁，不用跳轉
async function grabCurrentPage(){
  let [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  if(!tab) return;
  dbg('grabCurrentPage '+tab.url);
  $('status').textContent='正在抓本頁（你看得到的那一頁）...';
  try{
    let res = await chrome.tabs.sendMessage(tab.id, {type:'EXTRACT_DOM'});
    if(!res || !res.ok){ $('status').textContent='❌ 抓本頁失敗，請重新整理頁面再試'; return; }
    let txt = (res.data.bestText && res.data.bestText.length>300) ? res.data.bestText : (res.data.paras||[]).join('\n\n');
    dbg(`grabCurrentPage bestSel=${res.data.bestSel} len=${txt.length} preview=${txt.slice(0,150)}`);
    if(/稅務行事曆|稅美人/.test(txt.slice(0,2000))){ $('status').textContent='⚠️ 本頁抓到的還是稅務頁，請確認你眼睛看到的是小說，不是稅務'; return; }
    let titleVal = $('title').value||detected.title||'本頁小說';
    let outTxt = txt;
    try{
      let cv = $('convert').value;
      if(cv==='s2t') outTxt = s2tConvert(txt,'tw');
      else if(cv==='s2hk') outTxt = s2tConvert(txt,'hk');
      else if(cv==='t2s') outTxt = t2sConvert(txt);
    }catch(e){}
    doDownload(`${titleVal}_本頁.txt`, outTxt);
    $('status').textContent=`✅ 已抓本頁，長度 ${txt.length} 字，已觸發下載`;
  }catch(e){ $('status').textContent='❌ 抓本頁失敗：'+e.message; dbg('grabCurrentPage error '+e.message); }
}
$('download').onclick=async()=>{
  if(!detected){await detect(); if(!detected) return;}
  let range=$('range').value;
  let from=1,to=detected.toc.length;
  if(range==='first100') to=Math.min(100,to);
  if(range==='custom'){ from=parseInt($('from').value)||1; to=parseInt($('to').value)||to; }
  let chapters=detected.toc.slice(from-1,to);
  // V1.27: 8book 走 DOM 模式，不走 background fetch
  if(detected.site==='8book' || /8book\.com|binaccount\.com/i.test(detected.tocUrl||'')){ dbg('8book manual mode, not auto-jump'); await startManualMode(); return; }
  if(false && detected.site==='8book' || /8book\.com/i.test(detected.tocUrl||'')){
    dbg('8book detected, using DOM mode, chapters='+chapters.length);
    $('download').disabled=true; $('progress').style.display='block';
    await downloadViaDom8book(chapters, $('convert').value);
    return;
  }
  dbg('start download chapters='+chapters.length+' from='+from+' to='+to);
  if(!chapters.length && !detected.needFetchToc){ $('status').textContent='❌ 目錄為空，無法下載。請回到簡介頁（網址沒有 _2 這種後綴）再試。'; dbg('abort: empty toc, not chapter page'); return; }
  if(!chapters.length && detected.needFetchToc){ dbg('chapter page detected, will fetch TOC from '+detected.tocUrl); $('status').textContent='你在章節頁，正在自動回簡介頁抓目錄：'+detected.tocUrl; }
  $('download').disabled=true; $('progress').style.display='block';
  $('status').textContent=`準備下載 ${chapters.length} 章...`;
  chrome.runtime.sendMessage({type:'START_DOWNLOAD', payload:{
    title:$('title').value||detected.title||'未命名小說',
    author:$('author').value||detected.author||'',
    intro:detected.intro||'',
    chapters, convert:$('convert').value, tocUrl:detected.tocUrl, from:from, to:to, needFetchToc:detected.needFetchToc
  }}, ()=>{ if(chrome.runtime.lastError) dbg('sendMessage error '+chrome.runtime.lastError.message); });
};
function doDownload(filename, text){
  dbg('doDownload filename='+filename+' len='+text.length);
  try{
    let blob=new Blob(['\uFEFF'+text],{type:'text/plain;charset=utf-8'});
    let url=URL.createObjectURL(blob);
    let a=document.createElement('a');
    a.href=url; a.download=filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 5000);
    dbg('download triggered via <a> click');
  }catch(e){ dbg('download error '+e.message); $('status').textContent='❌ 下載觸發失敗：'+e.message; }
}
chrome.runtime.onMessage.addListener(m=>{
  if(m.type==='PROGRESS'){
    let p=m.payload; $('bar').style.width=(p.done/p.total*100)+'%';
    $('status').textContent=`已下載 ${p.done} / ${p.total} 章\n${p.current||''}${p.failed?`\n失敗 ${p.failed} 章`:''}`;
    dbg(`progress ${p.done}/${p.total} failed=${p.failed}`);
  }
  if(m.type==='DOWNLOAD_DATA'){
    dbg('received DOWNLOAD_DATA len='+m.payload.text.length);
    doDownload(m.payload.filename, m.payload.text);
  }
  if(m.type==='DONE'){
    $('download').disabled=false;
    $('status').textContent=`✅ 完成！共 ${m.payload.total} 章，失敗 ${m.payload.failed} 章\n已觸發下載 ${m.payload.filename}\n如果瀏覽器沒彈出下載，請檢查「下載」是否被封鎖。`;
    dbg('DONE');
  }
  if(m.type==='ERROR'){ $('download').disabled=false; $('status').textContent='❌ '+m.payload; dbg('ERROR '+m.payload); }
});
