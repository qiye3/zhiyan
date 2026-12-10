import { validatePageIcon } from '../workspace/icons.js';
import { isThemeColor } from '../theme.js';
import { isUiZoom } from '../workspace/ui-zoom.js';
import { validateValueChain } from '../workspace/value-chain.js';
import { validateColorCollections } from '../workspace/collections.js';
import { validateFormulaSnippets } from '../editor/formula-snippets.js';
import { validateDailyDiscovery } from '../workspace/discovery.js';

// Validates untrusted imported data before inserting it into the DOM or database.
const idPattern=/^[A-Za-z0-9_-]{1,160}$/;
const types=new Set(['module','industry','chain','theme','company','article','note','source','comparison','technology']);
const statuses=new Set(['待研究','初步研究','深入研究中','阶段完成','待复核']);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const validId=x=>typeof x==='string'&&idPattern.test(x)&&!['__proto__','constructor','prototype'].includes(x);
const fail=s=>{throw new Error(s)};
const strings=x=>Array.isArray(x)&&x.every(v=>typeof v==='string');
const textProps=x=>obj(x)&&Object.entries(x).every(([k,v])=>validId(k)&&typeof v==='string');
export function validateSnapshot(data){
 if(!obj(data)||data.format!=='zhiyan-prototype-v1'||!obj(data.nodes))fail('不支持的数据格式');
 if(Object.hasOwn(data,'themeColor')&&!isThemeColor(data.themeColor))fail('主题色无效');
 if (Object.hasOwn(data, 'highlightColor') && !isThemeColor(data.highlightColor)) {
  fail('高亮颜色无效');
 }
 if (Object.hasOwn(data, 'highlightTextColor') && data.highlightTextColor !== 'auto' && !isThemeColor(data.highlightTextColor)) {
  fail('高亮文字颜色无效');
 }
 if (Object.hasOwn(data, 'highlightThemes')) {
  if (!obj(data.highlightThemes)) {
   fail('深浅色高亮配置无效');
  }
  for (const mode of ['light', 'dark']) {
   const palette = data.highlightThemes[mode];
   if (!obj(palette) || !isThemeColor(palette.background)
       || (palette.text !== 'auto' && !isThemeColor(palette.text))) {
    fail('深浅色高亮配置无效');
   }
  }
 }
 if (Object.hasOwn(data, 'uiZoom') && !isUiZoom(data.uiZoom)) {
  fail('界面缩放比例无效');
 }
 if(Object.keys(data.nodes).length>100000)fail('节点数超过限制');
 const ns=data.nodes;
 validateColorCollections(data, ns);
 validateDailyDiscovery(data.dailyDiscovery);
 if (Object.hasOwn(data,'formulaSnippets')) {
  validateFormulaSnippets(data.formulaSnippets);
 }
 const has=id=>validId(id)&&Object.hasOwn(ns,id);
 const sec=new Set();
 for(const [id,n] of Object.entries(ns)){
  if(!validId(id)||!obj(n)||id!==n.id||typeof n.title!=='string'||!n.title.trim()||typeof n.body!=='string'||!types.has(n.type)||!statuses.has(n.status))fail('节点字段无效：'+id);
  if(n.parent!==null&&!has(n.parent))fail('上级节点不存在：'+id);
  if(!strings(n.tags)||!textProps(n.props)||!Array.isArray(n.relations)||!n.relations.every(has)||!Array.isArray(n.history))fail('标签、属性、关系或历史无效：'+id);
  if (new Set(n.relations).size !== n.relations.length) {
    fail('重复知识关联：' + id);
  }
  if (Object.hasOwn(n, 'icon')) {
    validatePageIcon(n.icon);
  }
  if (Object.hasOwn(n, 'sortOrder') && (!Number.isSafeInteger(n.sortOrder) || n.sortOrder < 0)) {
    fail('目录顺序无效：' + id);
  }
  if(n.type==='company'){
   if(!/^\d{6}$/.test(n.code)||!['SSE','SZSE','BSE'].includes(n.exchange)||!has(n.industry)||ns[n.industry].type!=='industry'||typeof n.board!=='string')fail('证券字段无效：'+id);
   const key=n.exchange+':'+n.code;if(sec.has(key))fail('重复证券：'+key);sec.add(key);
  }
  if(n.compare&&(!obj(n.compare)||!Array.isArray(n.compare.members)||!n.compare.members.every(x=>has(x)&&ns[x].type==='company')||!Array.isArray(n.compare.fields)||!n.compare.fields.every(validId)))fail('对比视图无效：'+id);
  if (Object.hasOwn(n,'valueChain')) {
    validateValueChain(n.valueChain,ns);
  }
  for (const revision of n.history) {
    if (!obj(revision) || typeof revision.at !== 'string' || typeof revision.reason !== 'string'
      || typeof revision.body !== 'string' || typeof revision.title !== 'string'
      || !statuses.has(revision.status) || !textProps(revision.props)) {
      fail('历史版本无效：'+id);
    }
    if (Object.hasOwn(revision,'valueChain') && revision.valueChain !== null) {
      validateValueChain(revision.valueChain,ns);
    }
  }
 }
 for(const root of ['macro','market','industry','chain','theme','companies','method','cases','personal','sources'])if(!has(root)||ns[root].type!=='module'||ns[root].parent!==null)fail('缺少基础模块：'+root);
 for(const n of Object.values(ns)){const seen=new Set();let id=n.id;while(id){if(seen.has(id))fail('目录存在循环：'+n.id);seen.add(id);id=ns[id]?.parent;}}
 if(!Array.isArray(data.fav)||!data.fav.every(has)||!Array.isArray(data.customAttrs)||!data.customAttrs.every(x=>Array.isArray(x)&&x.length===3&&validId(x[0])&&typeof x[1]==='string'&&typeof x[2]==='string')||typeof data.dark!=='boolean')fail('知识库设置无效');
 return data;
}
// RFC 4180 style CSV, including quoted commas, quotes, and newlines.
export function parseCSV(text){
 text=text.replace(/^\uFEFF/,'');const rows=[];let row=[],cell='',quoted=false,afterQuote=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;afterQuote=true;}}else cell+=c;continue;}
  if(afterQuote&&!['\r','\n',','].includes(c))fail('CSV 引号后存在非法字符');
  if(c==='"'){if(cell.length)fail('CSV 引号位置错误');quoted=true;}
  else if(c===','){row.push(cell);cell='';afterQuote=false;}
  else if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell='';afterQuote=false;}
  else cell+=c;
 }
 if(quoted)fail('CSV 引号未闭合');row.push(cell);if(row.some(v=>v.trim()))rows.push(row);return rows;
}
const base=(id,title,type,parent)=>({id,title,type,parent,body:'',status:'待研究',tags:[],props:{},relations:[],history:[]});
const newId=()=> 'local_'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'_'+Math.random().toString(36).slice(2));
export function planStockCSV(text,existing){
 const rows=parseCSV(text);if(rows.length<2)fail('名单没有数据');
 const header=rows.shift().map(x=>x.trim());if(new Set(header).size!==header.length)fail('重复列名');
 for(const col of ['stock_code','stock_name','exchange','board','industry_l1'])if(!header.includes(col))fail('缺少列：'+col);
 const nodes=structuredClone(existing);let added=0,updated=0;const seen=new Set();
 const securities=new Map(Object.values(nodes).filter(n=>n.type==='company').map(n=>[n.exchange+':'+n.code,n]));
 for(let i=0;i<rows.length;i++){
  if(rows[i].length!==header.length)fail(`第 ${i+2} 行列数不一致`);
  const r=Object.fromEntries(header.map((h,j)=>[h,rows[i][j].trim()]));
  if(!/^\d{6}$/.test(r.stock_code)||!r.stock_name||!['SSE','SZSE','BSE'].includes(r.exchange)||!r.board||!r.industry_l1)fail(`第 ${i+2} 行证券基础信息不完整或格式错误`);
  if(r.industry_l3&&!r.industry_l2)fail(`第 ${i+2} 行缺少二级行业`);
  const key=r.exchange+':'+r.stock_code;if(seen.has(key))fail('名单内重复证券：'+key);seen.add(key);
  let parent='industry';for(const [idx,title] of [r.industry_l1,r.industry_l2,r.industry_l3].entries()){
   if(!title)break;
   const found=Object.values(nodes).filter(n=>!n.deleted&&n.parent===parent&&n.type==='industry'&&n.title===title);
   if(found.length>1)fail('行业名称不唯一：'+title);
   if(found.length)parent=found[0].id;else{const id=newId();nodes[id]={...base(id,title,'industry',parent),level:idx+1,custom:true};parent=id;}
  }
  const n=securities.get(key);if(n){if(n.deleted)fail('证券处于回收站：'+key);Object.assign(n,{title:r.stock_name,board:r.board,industry:parent,masterSource:r.source||'用户导入',masterAsOf:r.as_of_date||''});updated++;}
  else{const id=newId();nodes[id]={...base(id,r.stock_name,'company','companies'),code:r.stock_code,exchange:r.exchange,board:r.board,industry:parent,masterSource:r.source||'用户导入',masterAsOf:r.as_of_date||''};securities.set(key,nodes[id]);added++;}
 }
 return {nodes,added,updated,count:rows.length};
}
