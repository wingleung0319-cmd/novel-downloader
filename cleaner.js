// cleaner.js V1.4 - 廣告 / 非內文清洗（行級 + 截斷）
const CUT_MARKERS = [
  'Tips:', 'Tips：如果觉得', '如果觉得52书库不错', '如果覺得52書庫不錯',
  '请记住本站域名', '請記住本站域名',
  '正在手打中', '内容更新后', '內容更新後',
  '最新章节', '最新章節', '返回目录', '返回目錄',
  '上一章', '下一章', '上一页', '下一页', '上一頁', '下一頁',
  '加入书签', '加入書籤', '加入收藏', '投推荐票', '投推薦票',
  '52书库', '52書庫', '52shuku',
  '8book', '8Book', '8BOOK', '無限小說', '无限小说', 'www.8book.com', '8book.com',
  '請記住本站', '请记住本站', '本站域名', '本站網址', '加入收藏', '投推薦票', '投推荐票',
  '本書來自', '本书来自', '轉載自', '转载自', '最新章節請到', '最新章节请到',
  '本章未完', '未完待续', '未完待續', '点击下一页继续', '點擊下一頁繼續',
  '广告', '廣告',
];
const LINE_BLACKLIST = [
  /^(五二首页|最近更新|言情書單|言情书单|言情作者|言情推荐|耽美小說|耽美小说|作者大全|耽美推荐|男频小說|男频小说|其他小說|其他小说)$/,
  /52shuku/i, /52书库/, /52書庫/, /www\.\S+\.com/i,
  /8book/i, /無限小說/, /无限小说/, /請記住本站/, /请记住本站/, /本站域名/, /本站網址/,
  /本書來自/, /本书来自/, /轉載自/, /转载自/, /最新章節請到/, /最新章节请到/,
  /加入收藏/, /投推薦票/, /投推荐票/, /收藏本書/, /收藏本书/, /推薦本書/, /推荐本书/,
  /無限小說/, /无限小说/, /8book/i, /本站/, /請記住/, /请记住/, /關注/, /关注/, /公眾號/, /公众号/, /微信/, /下載APP/, /下载APP/, /加入書架/, /加入书架/, /打賞/, /打赏/, /月票/,
  /请记住/, /請記住/, /收藏.*网址/, /收藏.*網址/,
  /正在手打中/, /内容更新后/, /內容更新後/,
  /一秒记住/, /一秒記住/, /手机用户/, /手機用戶/,
  /求收藏/, /求推荐/, /求推薦/, /求月票/, /求打赏/, /求打賞/,
  /亲.*好评/, /親.*好評/, /点个赞/, /點個讚/,
  /上一章|下一章|上一页|下一页|上一頁|下一頁/,
  /返回目录|返回目錄|加入书签|加入書籤|阅读记录|閱讀記錄|开始阅读|開始閱讀/,
  /最新章节|最新章節|本章未完|未完待续|未完待續/,
  /^\s*(Tips|提示)[：:]/,
  /^【.*】$/,
  /^\s*PS[：:]/,
  /^\s*\(.*\)\s*$/,
];
const CUT_BEFORE = ['开始阅读','開始閱讀','开始阅读','正文内容','小说正文'];
const CUT_BEFORE_RE = /开始阅读|開始閱讀|開始阅读|开始閱讀|開始阅讀|开始阅讀/;
function cleanChapterText(raw){
  // V1.9: 第一段長正文之前全是頁頭/廣告 - 小說正文每段 >60 字，導航每行 <20 字
  let _lines = (raw||'').split(/\r?\n/);
  let _firstLong = -1;
  for(let i=0;i<_lines.length;i++){
    if(_lines[i].trim().length > 60){ _firstLong = i; break; }
  }
  if(_firstLong > 0 && _firstLong < 80){
    raw = _lines.slice(_firstLong).join('\n');
  }
  // FIRST_LONG

  // V1.8: 文本層二次截斷，支援混寫，不設 3000 字限制
  let _t2 = raw || '';
  let _m = _t2.search(CUT_BEFORE_RE);
  if(_m > 0 && _t2.length - _m > 500){
    _t2 = _t2.slice(_m).replace(CUT_BEFORE_RE, '');
    raw = _t2;
  }

  // V1.7: 「开始阅读」之上的全是页头/广告/导航，全部切掉
  let _t = raw || '';
  for(let marker of CUT_BEFORE){
    let idx = _t.indexOf(marker);
    if(idx >= 0 && idx < 3000 && _t.length - idx > 500){
      _t = _t.slice(idx + marker.length);
      break;
    }
  }
  raw = _t;

  let t = raw || '';
  // 1. 先按截斷標記切斷：正文後面的導航/廣告整段丟掉
  // 只在「後半段」出現的標記才截，避免誤殺正文開頭的「上一章」回憶
  let lines0 = t.split(/\r?\n/);
  let cutIdx = -1;
  for(let i=0;i<lines0.length;i++){
    let l = lines0[i].trim();
    if(!l) continue;
    // 只有短行（<40字）且是導航/廣告才算截斷點
    if(l.length < 40 && CUT_MARKERS.some(m=> l.includes(m))){
      // 正文至少要保留前 20 行
      if(i > 20){ cutIdx = i; break; }
    }
  }
  if(cutIdx > 0) t = lines0.slice(0, cutIdx).join('\n');
  // 2. 行級過濾
  let out = [];
  for(let line of t.split(/\r?\n/)){
    let l = line.trim();
    if(!l) continue;
    // 章節標題保留：第一行或「第X章」格式
    if(/^第.+章/.test(l) || /^第\d+[頁页]/.test(l)) { out.push(l); continue; }
    if(LINE_BLACKLIST.some(re=> re.test(l))) continue;
    // 太短的垃圾行（導航殘留）
    if(l.length <= 2) continue;
    out.push(l);
  }
  // 3. 整文替換（跨行廣告）
  let joined = out.join('\n\n');
  joined = joined.replace(/52shuku\.net/gi,'').replace(/52书库|52書庫/g,'');
  joined = joined.replace(/8book\.com/gi,'').replace(/無限小說|无限小说/g,'');
  return joined.replace(/\n{3,}/g,'\n\n').trim();
}
