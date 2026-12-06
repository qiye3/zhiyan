import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyDiscovery, localDay, knowledgeExcerpt } from '../src/workspace/discovery.js';
import { validateSnapshot } from '../src/storage/validation.js';
import { expandFormulaTemplate, validateFormulaSnippets, matchingFormulaTrigger } from '../src/editor/formula-snippets.js';
import { initial } from '../src/seed.js';
import { createColorCollections } from '../src/workspace/collections.js';

test('daily recommendations exclude empty/deleted pages, diversify, and remain stable within a local day', () => {
  const nodes = {};
  for (let index = 0; index < 6; index++) {
    nodes['article'+index] = { id:'article'+index, body:'研究'+index, props:{} };
  }
  nodes.term = { id:'term', body:'', props:{ term_entry:'1',term_definition:'概念简释' } };
  nodes.empty = { id:'empty', body:'', props:{} };
  nodes.deleted = { id:'deleted', body:'已删除', props:{}, deleted:true };
  const options = { date:'2026-12-01', groupFor:id => Number(id.slice(-1)) % 3, random:() => 0.5 };
  const first = dailyDiscovery(nodes,null,options);
  assert.equal(first.articles.length,3);
  assert.equal(first.term,'term');
  assert.equal(new Set(first.articles.map(options.groupFor)).size,3);
  assert.equal(dailyDiscovery(nodes,first,options),first);
  const nextDay = dailyDiscovery(nodes,first,{...options,date:'2026-12-02'});
  assert.equal(nextDay.articles.some(id => first.articles.includes(id)),false);
  const refreshed = dailyDiscovery(nodes,first,{...options,refresh:true});
  assert.deepEqual(refreshed.articles,nextDay.articles);
  assert.equal(localDay(new Date(2026,11,1,23,59)),'2026-12-01');
  assert.equal(knowledgeExcerpt({body:'## 标题\n\n[[id|标签]] [网址](https://example.com) **重点**',props:{}}),'标题 标签 网址 重点');
  assert.equal(knowledgeExcerpt({body:'关联 [[equipment]]',props:{}},150,() => '半导体设备'),'关联 半导体设备');
});

test('new settings roundtrip and invalid color references or styles are rejected', () => {
  const workspace = {
    format:'zhiyan-prototype-v1', nodes:structuredClone(initial), fav:[], customAttrs:[], dark:false,
    colorCategories:[{id:'red',name:'重点',color:'#e5666a'}], pageCategories:{risk_section:['red']},
    formulaSnippets:{jjj:'\\begin{aligned}${1:}\\end{aligned}'},
    dailyDiscovery:{date:'2026-12-01',articles:['risk_section'],term:null},
  };
  validateSnapshot(JSON.parse(JSON.stringify(workspace)));
  workspace.pageCategories.risk_section = ['missing'];
  assert.throws(() => validateSnapshot(workspace),/分类引用/);
  workspace.pageCategories.risk_section = ['red'];
  workspace.colorCategories[0].color = 'red;display:none';
  assert.throws(() => validateSnapshot(workspace),/彩色分类/);
  workspace.colorCategories[0] = {name:'缺少标识',color:'#ff0000'};
  assert.throws(() => validateSnapshot(workspace),/彩色分类/);
});

test('discovery prefers complete research and definitions while keeping short notes in the library', () => {
  const nodes = {
    short:{id:'short',body:'测试',props:{}},
    one:{id:'one',body:'完整研究。'.repeat(30),props:{}},
    two:{id:'two',body:'完整研究。'.repeat(30),props:{}},
    three:{id:'three',body:'完整研究。'.repeat(30),props:{}},
    testTerm:{id:'testTerm',body:'',props:{term_entry:'1',term_definition:'test'}},
    term:{id:'term',body:'',props:{term_entry:'1',term_definition:'衡量股东资本创造利润能力的指标。'}},
  };
  const selection = dailyDiscovery(nodes,null,{groupFor:id => id,random:() => 0});
  assert.equal(selection.articles.includes('short'),false);
  assert.equal(selection.term,'term');
  assert.equal(nodes.short.body,'测试');
});

test('formula templates preserve LaTeX and numeric/empty placeholder order', () => {
  const expansion = expandFormulaTemplate('\\frac{${2:}}{${1:x}}${3:}',10);
  assert.equal(expansion.text,'\\frac{}{x}');
  assert.deepEqual(expansion.slots.map(slot => expansion.text.slice(slot.from-10,slot.to-10)),['x','','']);
  validateFormulaSnippets({'^':'^{${1:}}${2:}',jjj:'\\begin{aligned}\n&${1:}\n\\end{aligned}'});
  assert.throws(() => validateFormulaSnippets({'bad key':'x'}),/缩写/);
  const templates = { frac:'fraction',a:'short',ab:'long','^':'superscript' };
  assert.equal(matchingFormulaTrigger('\\frac',templates,true),null);
  assert.equal(matchingFormulaTrigger('a',templates,true),null);
  assert.equal(matchingFormulaTrigger('a ',templates,true).trigger,'a');
  assert.equal(matchingFormulaTrigger('xfrac',templates,true).trigger,'frac');
  assert.equal(matchingFormulaTrigger('x^',templates,true).trigger,'^');
  assert.equal(matchingFormulaTrigger('\\alpha^',templates,true).trigger,'^');
});

test('deleting a category removes only its assignments and rolls back on failed settings writes', async () => {
  let fail = true;
  let committed;
  let collections;
  collections = createColorCollections({
    initial:{
      colorCategories:[{id:'red',name:'重点',color:'#ff0000'},{id:'blue',name:'参考',color:'#0000ff'}],
      pageCategories:{note:['red','blue']}, collectionView:{selected:'red'},
    },
    flush:async () => {},
    persist:async () => {
      if (fail) {
        throw new Error('写入失败');
      }
      committed = structuredClone(collections.snapshot());
    },
    closeModal:() => {},
    refresh:() => {},
  });
  await assert.rejects(collections.action('delete:red'),/写入失败/);
  assert.deepEqual(collections.snapshot().pageCategories.note,['red','blue']);
  fail = false;
  await collections.action('delete:red');
  assert.deepEqual(committed.pageCategories.note,['blue']);
  assert.equal(committed.collectionView.selected,'favorites');
});
