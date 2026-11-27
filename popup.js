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
    $('preview').textContent=(detected.sample||'').slice(0,600)||'未找到正文，請確認你在小說目錄/章節頁';
    $('status').textContent=`偵測成功：${detected.site} | 目錄 ${detected.toc?.length||0} 章\n目錄來源：${detected.tocUrl||tab.url}`;
  }catch(e){ $('status').textContent='偵測失敗：'+e.message+'\n請重新整理頁面再試一次。'; dbg('detect error '+e.message); }
}
$('detect').onclick=detect;
$('range').onchange=()=>{ $('customRange').style.display=$('range').value==='custom'?'flex':'none'; };
detect();
$('download').onclick=async()=>{
  if(!detected){await detect(); if(!detected) return;}
  let range=$('range').value;
  let from=1,to=detected.toc.length;
  if(range==='first100') to=Math.min(100,to);
  if(range==='custom'){ from=parseInt($('from').value)||1; to=parseInt($('to').value)||to; }
  let chapters=detected.toc.slice(from-1,to);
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
