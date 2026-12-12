import { openWritePreview } from '../ai/write-preview.js';
import { createHealthPanel } from '../health/panel.js';
import { createDictionaryModel } from '../workspace/dictionary-model.js';
import { createDictionaryList } from '../workspace/dictionary-list.js';
import { findDocumentSection } from '../workspace/sections.js';
import { parseSectionReference, resolveKnowledgeReference } from '../editor/knowledge-reference.js';
import { createKnowledgeIndex } from '../workspace/knowledge-index.js';
import { documentOutline } from '../workspace/outline.js';
import { createAiWorkspace } from '../ai/panel.js';
import { captureContext } from '../ai/context.js';
import { createTreeScrollMemory } from '../workspace/tree-scroll.js';
import { renderIcon } from '../workspace/icons.js';
import { planTabClose, tabsToClose, normalizeTabLimit, limitOpenTabs, sortPinnedTabs } from '../workspace/tabs.js';
import { industryCounts, matchingCompanies } from '../workspace/companies.js';
import { valueChainFor, validateValueChain } from '../workspace/value-chain.js';
import { researchGroups, researchGroup, groupForIndustry, industriesInGroup, validCompanyFolder, companyFolderPath } from '../workspace/research-groups.js';
import { isTerm, termAliases, termProperties, restoreTermVisits } from '../workspace/terms.js';
import { dictionaryLetters, prepareDictionaryEntries } from '../workspace/dictionary-index.js';
import { dailyDiscovery } from '../workspace/discovery.js';
import { renderKnowledgePreview } from '../workspace/knowledge-preview.js';
import { createColorCollections } from '../workspace/collections.js';
import { createTermPopover } from '../workspace/term-popover.js';
import { createSidePane, restoreSidePane } from '../workspace/side-pane.js';
import { createContextMenu } from '../workspace/context-menu.js';
import { pageContextItems } from '../workspace/page-context.js';
import { createPageSearch, createReferenceIndex } from '../workspace/search.js';
import { searchMatchRanges } from '../workspace/search-query.js';
import { createSearchLocator } from '../workspace/search-location.js';
import { renderMarkdown, knowledgeReferences } from '../editor/markdown.js';
import { readingSelection, changeReadingHighlight } from '../editor/reading-highlight.js';
import { restoreSession, virtualPages } from '../workspace/session.js';
import { restoreShortcuts, shortcutPages, moveShortcut, rootModuleIcon } from '../workspace/shortcuts.js';
import { enableShortcutSorting } from '../workspace/shortcut-sorting.js';
import { enableTreeDragging } from '../workspace/tree-dragging.js';
import { sortTreePages, treeDestination, planTreeMove } from '../workspace/tree-arrangement.js';
import { libraryDirectories, isBuiltInModule } from '../workspace/library.js';
import { restoreTreeRoots, termNavigationSection } from '../workspace/navigation-tree.js';
import { createDeferredRefresh } from '../workspace/deferred-refresh.js';
import { createAutosave } from '../workspace/autosave.js';
import { createContentNotices } from '../workspace/content-notices.js';
import { createReadingHistory } from '../editor/reading-history.js';
import { DEFAULT_UI_ZOOM, nextUiZoom, zoomShortcut, applyUiZoom, MIN_UI_ZOOM, MAX_UI_ZOOM } from '../workspace/ui-zoom.js';
import { mountExercises } from '../workspace/paperdesk.js';
import { createKnowledgeApi } from '../api/knowledge-api.js';
import { modules, industries, statuses, attrs, initial as seed } from '../seed.js';
import { validateSnapshot, planStockCSV } from '../storage/validation.js';
import { mountMarkdownEditor } from '../editor/markdown-editor.js';
import { formattingToolbar } from '../editor/toolbar.js';
import { openFlowchartDialog } from '../editor/flowchart-dialog.js';
import { personalMathSnippets } from '../editor/formula-presets.js';
import { latexSuiteSnippets } from '../editor/latex-suite-snippets.js';
import { validateFormulaSnippets } from '../editor/formula-snippets.js';
import { DEFAULT_THEME_COLOR, DEFAULT_HIGHLIGHT_COLOR, themePresets, isThemeColor, applyThemeColors, applyHighlightColor, highlightPalette, restoreHighlightThemes } from '../theme.js';
export async function mountWorkspace(store, loaded){
const initial=structuredClone(seed);
if(store.native){for(const n of Object.values(initial)){n.body='';n.status='待研究';n.tags=[];n.relations=[];n.props={};n.history=[];} }

'use strict';
const I = renderIcon;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const E=esc;
const btn=(text,action,icon='',cls='btn',extra='')=>`<button class="${cls}" data-action="${E(action)}" ${extra}>${icon?I(icon):''}${E(text)}</button>`;
const ib=(icon,action,label,extra='')=>`<button class="icon-btn" data-action="${E(action)}" title="${E(label)}" aria-label="${E(label)}" ${extra}>${I(icon)}</button>`;
const typeName={technology:'产品与技术',module:'知识模块',industry:'行业',chain:'产业链',theme:'主题',company:'上市公司',article:'知识文章',note:'研究笔记',source:'参考资料',comparison:'研究笔记'};
const typeIcon={technology:'file',module:'folder',industry:'folder',chain:'network',theme:'tag',company:'building',article:'file',note:'note',source:'library',comparison:'note'};
function typeTitle(node) {
  return isTerm(node) ? '词条' : typeName[node.type];
}
function pageIcon(node) {
  return node.icon ?? (isTerm(node) ? 'dictionary' : rootModuleIcon(node.id) || typeIcon[node.type]);
}
const hasLoadedWorkspace = !!loaded?.nodes;
let persisted = { ...loaded };
delete persisted.nodes;
let nodes = loaded?.nodes || initial;
const knowledgeIndex = createKnowledgeIndex(() => nodes);
const dictionaryModel = createDictionaryModel(() => nodes);
const pageSearch = createPageSearch(() => nodes, dictionaryModel.domains);
const references = createReferenceIndex(knowledgeReferences, reference => {
  return resolveKnowledgeReference(reference, target => knowledgeIndex.resolve(target)).page?.id || null;
}, () => knowledgeIndex.resolutionVersion);
let fav = new Set(persisted.fav || []);
let homeDiscovery = persisted.dailyDiscovery || null;
let formulaSnippets = persisted.formulaSnippets || structuredClone(personalMathSnippets);
let customAttrs = persisted.customAttrs || [];
let dark = !!persisted.dark;
let sidePane = null;
let ai = null;
let pendingAiContext = null;
let activePane = 'main';
let inspectorTimer = null;
let locatedTreePage = null;
let sideFocusMode = persisted.session?.focusPane === 'side';
let dictionaryQuery = '';
let dictionaryDomain = '';
let dictionaryView = 'all';
let dictionaryScroll = 0;
let dictionaryTreeHidden = true;
const dictionaryLimits = new Map();
let dictionaryRecent = restoreTermVisits(persisted.dictionaryRecent, nodes);
let termDialog = null;
let termSaving = false;
let pendingTermLookup = null;
let readingColumns = persisted.session?.readingColumns === true;
// 缩放只作用于本次窗口，每次打开都从标准比例开始。
let uiZoom = DEFAULT_UI_ZOOM;
let zoomUpdate = Promise.resolve();
let archivedModules = new Set(persisted.archivedModules || []);
let libraryShowTerms = persisted.libraryShowTerms !== false;
let shortcuts = restoreShortcuts(persisted.shortcuts,nodes);
let shortcutSaveBusy = false;
let directorySaving = false;
let tabLimit = normalizeTabLimit(persisted.tabLimit);
const restoredSession = restoreSession(persisted.session, nodes, innerWidth,tabLimit);
let { current, recent, openTabs, navHidden, treeHidden, inspectorOpen, sub, edit } = restoredSession;
let pinnedTabs = new Set(restoredSession.pinnedTabs);
let expanded = new Set(restoredSession.expanded);
let treeRoots = restoredSession.treeRoots;
let termSections = restoredSession.termSections;
let module = current;
let treeQuery = '';
let stockFilter = {
  q: restoredSession.companyView.q,
  industry: restoredSession.companyView.industry,
  status: statuses.includes(restoredSession.companyView.status) ? restoredSession.companyView.status : 'all',
};
let listContext = 'all';
let stockPage = restoredSession.companyView.page;
let companyScroll = restoredSession.companyView.scroll;
let restoreCompanyScroll = false;
let companyFolder = restoredSession.companyFolder;
let companyExpanded = new Set(restoredSession.companyExpanded);
let companyFolderScroll = restoredSession.companyFolderScroll;
let stockRequest = 0;
const stockPageSize = 50;
let backStack = [];
let forwardStack = [];
let modalType = '';
let toastTimer;
let propertyCheckpoint = null;
let sessionDirty = false;
let focusMode = restoredSession.focusMode;
// 每次打开先展示首页，工作区仍在后台恢复原会话。
let homeVisible = true;
let workspaceScroll = restoredSession.scroll;
let chainDraft = null;
let chainOwner = '';
let chainBaseline = '';
let chainPickerStage = 0;
const chainLocations = new Map();
const contextMenu = createContextMenu(dispatch);
const referenceOrigins = new Map();
const readingHistory = createReadingHistory();
const treeScroll = createTreeScrollMemory(document.getElementById('tree'));
const contentNotices = createContentNotices(nodes, () => {
  if (treeViewLocation().kind === 'library') {
    renderTree();
  }
});
const importRefresh = createDeferredRefresh(() => {
  const scroll = $('scroll').scrollTop;
  render();
  $('scroll').scrollTop = scroll;
});
let dictionaryScrollFrame = null;
let cancelDictionaryPreparation = null;

const $ = id => document.getElementById(id);
const all = () => knowledgeIndex.pages();
const get = id => nodes[id];
const children = id => knowledgeIndex.children(id);
let healthTreeHidden = false;
const healthPanel = createHealthPanel({
  icon: I,
  toast,
  hidden: () => healthTreeHidden,
  refreshTree: renderTree,
  top: () => { $('scroll').scrollTop = 0; },
  scroll: () => $('scroll'),
  nodes: () => nodes,
  preferences: persisted.healthPreferences,
  editing: id => (edit && current === id) || sidePane.editingId === id,
  preview: previewHealthEdit,
  compare: (id, target, section) => compareHealthPages(id, target, section).catch(error => toast(String(error))),
  versionFor: id => store.nodeVersion?.(id),
  sourceHistory: id => {
    const node = get(id);
    return node.historyTotal ? store.readSourceHistory(id) : node.history;
  },
  related: (id, section) => openKnowledgeLink(id, section).catch(error => toast(String(error))),
  async save(preferences) {
    const previous = persisted.healthPreferences;
    persisted.healthPreferences = preferences;
    try {
      await persist([]);
    } catch (error) {
      persisted.healthPreferences = previous;
      throw error;
    }
  },
  escape: E,
  element: () => $('healthCenter'),
  pages: all,
  get,
  resolve: reference => knowledgeIndex.resolve(reference),
  path(id) {
    const directory = pathFor(id).slice(0, -1).map(page => page.title).join(' / ');
    return directory || get(id).props.term_domain || '资料库';
  },
  open: issue => openHealthIssue(issue).catch(error => toast('无法定位问题：' + String(error))),
});
const dictionaryList = createDictionaryList({
  container: () => $('dictionaryResults'),
  scroll: $('scroll'),
  row: dictionaryRow,
  more: letter => btn('显示更多', 'dictionaryMore:' + letter, '', 'plain dictionary-more'),
});
const companies=()=>all().filter(n=>n.type==='company');const allAttrs=()=>[...attrs,...customAttrs];const getModule=id=>{let n=get(id),seen=new Set();while(n&&n.parent&&!seen.has(n.id)){seen.add(n.id);n=get(n.parent)}return n?.id||'home'};const ancestor=(id,parent)=>{let seen=new Set();while(id&&!seen.has(id)){if(id===parent)return true;seen.add(id);id=get(id)?.parent}return false};const stocksIn=id=>id==='all'||id==='companies'?companies():companies().filter(n=>ancestor(n.industry,id));const studied=n=>!!(n.body&&n.body.trim());const statusText=n=>`<span class="pill"><span class="dot ${n.status!=='待研究'?'filled':''}"></span>${E(n.status)}</span>`;const pathFor=id=>{let arr=[],seen=new Set();while(get(id)&&!seen.has(id)){seen.add(id);arr.unshift(get(id));id=get(id).parent}return arr};const name=id=>get(id)?.title||id;const uid=()=> 'local_'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,12));
let saving=false,saveError='',saveSeq=0;
let restoring = false;
let apiWriting = false;
let treeMoveBusy = false;
let pendingSave = Promise.resolve();
let pendingConfirmation = null;
let markdownEditor = null;
let pendingReadingSelection = null;
let appliedTheme = null;
let themeColor = persisted.themeColor || DEFAULT_THEME_COLOR;
let highlightColor = persisted.highlightColor || DEFAULT_HIGHLIGHT_COLOR;
let highlightTextColor = persisted.highlightTextColor || 'auto';
let highlightThemes = restoreHighlightThemes(persisted);
let highlightSettingsMode = dark ? 'dark' : 'light';
function state() {
  return {
    ...persisted,
    format: 'zhiyan-prototype-v1',
    nodes,
    fav: [...fav],
    ...collections.snapshot(),
    dailyDiscovery: homeDiscovery,
    formulaSnippets,
    customAttrs,
    dark,
    uiZoom: DEFAULT_UI_ZOOM,
    themeColor,
    highlightColor,
    highlightTextColor,
    highlightThemes,
    archivedModules: [...archivedModules],
    libraryShowTerms,
    shortcuts: [...shortcuts],
    tabLimit,
    dictionaryRecent,
    session: {
      current,
      sidePane: sidePane?.session() || null,
      readingColumns,
      recent,
      openTabs,
      pinnedTabs: [...pinnedTabs],
      expanded: [...expanded],
      treeRoots: { ...treeRoots },
      termSections: { ...termSections },
      navHidden,
      treeHidden,
      inspectorOpen,
      focusMode,
      focusPane: sideFocusMode ? 'side' : 'main',
      homeVisible,
      companyFolder,
      companyExpanded: [...companyExpanded],
      companyFolderScroll,
      companyView: { ...stockFilter, page: stockPage, scroll: companyScroll },
      sub,
      scroll: homeVisible ? workspaceScroll : $('scroll').scrollTop,
      editing: edit ? { id: current, mode: edit.mode, checkpointCreated: edit.checkpointCreated } : null,
    },
  };
}
const autosave = createAutosave(savePendingChanges, () => {
  renderStatus();
}, 650, () => !!(edit && edit.draft !== get(current).body) || !!sidePane?.dirty || hasUnsavedProperties());
function scheduleSessionSave() {
  sessionDirty = true;
  autosave.schedule();
}
function invalidateKnowledge(nodeIds) {
  healthPanel.invalidate(nodeIds);
  pageSearch.invalidate(nodeIds);
  knowledgeIndex.invalidate(nodeIds);
  dictionaryModel.invalidate(nodeIds);
  references.invalidate(nodeIds);
}
function persist(nodeIds) {
  invalidateKnowledge(nodeIds);
  sessionDirty = false;
  const sequence = ++saveSeq;
  saving = true;
  saveError = '';
  renderStatus();
  const snapshot = state();
  const request = store.save(snapshot, { nodeIds });
  pendingSave = request;
  request.then(() => {
    contentNotices.observe(snapshot.nodes, nodeIds);
    if (sequence === saveSeq) {
      saving = false;
      saveError = '';
      renderStatus();
    }
  }).catch(error => {
    invalidateKnowledge();
    if (sequence === saveSeq) {
      saving = false;
      saveError = String(error);
      sessionDirty = true;
      renderStatus();
      toast('保存失败：请先导出备份，或点击底部重试。');
    }
  });
  return request;
}

async function restoreWorkspace(data, databaseToken = null) {
  if (!(await finishEdit(true))) {
    return;
  }
  await ai.flush(true);
  await sidePane.close();
  restoring = true;
  saving = true;
  ++saveSeq;
  renderStatus();
  let currentSaved = false;
  try {
    await pendingSave;
    currentSaved = true;
    autosave.cancel();
    const restored = await store.restore(data, databaseToken);
    const restoredData = restored.state || data;
    persisted = { ...restoredData };
    delete persisted.nodes;
    nodes = restoredData.nodes;
    healthPanel.restore(persisted.healthPreferences);
    fav = new Set(data.fav);
    collections.restore(data);
    homeDiscovery = data.dailyDiscovery || null;
    formulaSnippets = data.formulaSnippets || structuredClone(personalMathSnippets);
    customAttrs = structuredClone(data.customAttrs);
    dark = data.dark;
    uiZoom = DEFAULT_UI_ZOOM;
    await applyUiZoom(uiZoom, store);
    themeColor = data.themeColor || DEFAULT_THEME_COLOR;
    highlightColor = data.highlightColor || DEFAULT_HIGHLIGHT_COLOR;
    highlightThemes = restoreHighlightThemes(data);
    highlightSettingsMode = dark ? 'dark' : 'light';
    highlightTextColor = data.highlightTextColor || 'auto';
    archivedModules = new Set(data.archivedModules || []);
    libraryShowTerms = data.libraryShowTerms !== false;
    shortcuts = restoreShortcuts(data.shortcuts,nodes);
    tabLimit = normalizeTabLimit(data.tabLimit);
    edit = null;
    readingColumns = false;
    dictionaryRecent = restoreTermVisits(data.dictionaryRecent, nodes);
    dictionaryQuery = '';
    dictionaryDomain = '';
    dictionaryView = 'all';
    dictionaryScroll = 0;
    dictionaryLimits.clear();
    chainLocations.clear();
    saving = false;
    saveError = '';
    closeModal();
    current = 'home';
    homeVisible = true;
    stockFilter = { q: '', industry: 'all', status: 'all' };
    stockPage = 0;
    companyScroll = 0;
    companyFolder = 'root';
    companyExpanded.clear();
    companyFolderScroll = 0;
    openTabs = [];
    pinnedTabs.clear();
    treeRoots = {};
    termSections = {};
    treeScroll.clear();
    module = 'home';
    backStack = [];
    forwardStack = [];
    await ai.reload();
    render();
    await persist();
    modal('恢复完成', `<p>${store.native ? '原知识库备份已保存，可通过「设置 → 恢复备份」恢复。' : '原知识库备份已保存，可通过「导入知识」恢复。'}</p><p class="section-text">${E(restored.backupPath)}</p>`, btn('关闭','closeModal'));
  } catch (error) {
    saving = false;
    if (!currentSaved) {
      saveError = String(error);
      sessionDirty = true;
    }
    renderStatus();
    toast('恢复失败：' + String(error));
  } finally {
    restoring = false;
  }
}
function toast(s){if(saving&&/已|完成/.test(s))s='待写入 · '+s;$('toastRoot').innerHTML=`<div class="toast" role="status">${E(s)}</div>`;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toastRoot').innerHTML='',3200)}
function snapshot(node, reason) {
  node.history.unshift({
    at: new Date().toISOString(),
    reason,
    body: node.body,
    status: node.status,
    props: { ...node.props },
    title: node.title,
    valueChain: node.valueChain === undefined ? null : structuredClone(node.valueChain),
  });
}
function setTheme() {
  const highlight = highlightThemes[dark ? 'dark' : 'light'];
  highlightColor = highlight.background;
  highlightTextColor = highlight.text;
  document.documentElement.classList.toggle('dark', dark);
  applyThemeColors(themeColor, dark);
  applyHighlightColor(highlightColor, highlightTextColor);
  if (appliedTheme !== dark) {
    appliedTheme = dark;
    store.setAppearance?.(dark).catch(error => {
      appliedTheme = null;
      toast('窗口外观切换失败：' + String(error));
    });
  }
}
function activeTitle() {
  return tabTitle(current);
}
function navigationLocation() {
  return {
    id: current,
    sub,
    treeRoot: treeRoots[current] || null,
    navigationSection: termSections[current],
    folder: companyFolder,
    scroll: homeVisible ? workspaceScroll : $('scroll').scrollTop,
    list: { filter: { ...stockFilter }, page: stockPage },
  };
}
function rememberNavigation() {
  backStack.push(navigationLocation());
  forwardStack = [];
}
async function navigateHistory(direction) {
  const origin = direction === 'back' ? backStack : forwardStack;
  const destination = direction === 'back' ? forwardStack : backStack;
  if (!origin.length || !(await finishEdit(true))) {
    return;
  }
  const location = origin.pop();
  destination.push(navigationLocation());
  const restoredRoots = restoreTreeRoots({[location.id]:location.treeRoot},nodes,[location.id]);
  await go(location.id,{ ...location, treeRoot:restoredRoots[location.id], history:true, refresh:true });
}
function revealCompanyFolder(folder) {
  for (const entry of companyFolderPath(folder,nodes).slice(1,-1)) {
    companyExpanded.add(entry.id);
  }
}
async function hydrateHistory(identifier) {
  const node = get(identifier);
  if (!node || node.historyTotal === undefined || !store.loadHistory) {
    return;
  }
  const history = await store.loadHistory(identifier);
  if (node !== get(identifier)) {
    return;
  }
  // 读取期间新产生的检查点保留在最前面，不能被异步读取覆盖。
  const pendingCount = Math.max(0, node.historyTotal + node.history.length - history.length);
  node.history = [...node.history.slice(0, pendingCount), ...history];
  delete node.historyTotal;
}

async function exportWorkspaceSnapshot() {
  await autosave.flush();
  return store.fullSnapshot ? store.fullSnapshot() : state();
}

async function go(id, options = {}) {
  const searchRequest = ++searchNavigation;
  searchLocator.clear();
  contextMenu.close();
  termPopover.close();
  if (id === 'home') {
    await showHome();
    return;
  }
  let preferredSection = options.navigationSection;
  if (preferredSection === undefined && options.treeRoot !== undefined) {
    preferredSection = 'library';
  }
  if (preferredSection === undefined && dictionaryNavigation() && !locatedTreePage) {
    preferredSection = 'dictionary';
  }
  const nextTermSection = termNavigationSection(get(id), preferredSection);
  const sectionChanged = nextTermSection && nextTermSection !== termSections[id];
  if (locatedTreePage && options.treeRoot !== undefined && id === current) {
    locatedTreePage = null;
    renderTree();
  }
  const folderChanged = id === 'companyLibrary' && options.folder && options.folder !== companyFolder;
  if (id === current && !folderChanged && !options.query && !options.sub && !options.refresh) {
    const rootChanged = options.treeRoot !== undefined && options.treeRoot !== (treeRoots[id] || null);
    if (sectionChanged) {
      rememberNavigation();
      termSections[id] = nextTermSection;
    }
    if (rootChanged) {
      treeRoots[id] = options.treeRoot;
      if (options.treeRoot) {
        expanded.add(options.treeRoot);
      }
    }
    if (rootChanged || sectionChanged) {
      treeQuery = '';
      renderNav();
      renderTree();
      renderTop();
      scheduleSessionSave();
    }
    if (homeVisible) {
      await resumeWorkspace();
    }
    return;
  }
  if ((!get(id) || get(id).deleted) && !virtualPages.includes(id)) {
    return;
  }
  if (!(await finishEdit(true))) {
    return;
  }
  await hydrateHistory(id);
  if (current !== id && get(current) && sidePane.id !== current) {
    store.releaseHistory?.(current, get(current));
  }
  const previous = navigationLocation();
  if (current === 'allstocks' || sub === 'stocks') {
    companyScroll = previous.scroll;
  }
  if (current === 'companyLibrary') {
    companyFolderScroll = previous.scroll;
  }
  if (current === 'dictionary') {
    dictionaryScroll = previous.scroll;
  }
  if (sub === 'chain' || (get(current)?.type === 'chain' && sub === 'overview')) {
    chainLocations.set(current,{ sub, scroll:previous.scroll });
  }
  if ((current !== id || folderChanged) && !options.history) {
    backStack.push(previous);
    forwardStack = [];
  }
  if (id === 'companyLibrary' && options.folder) {
    companyFolder = options.folder;
    companyFolderScroll = 0;
    revealCompanyFolder(companyFolder);
  }
  if (options.list) {
    stockFilter = { ...options.list.filter };
    stockPage = options.list.page;
  }
  if (options.scroll !== undefined && (id === 'allstocks' || options.sub === 'stocks')) {
    companyScroll = options.scroll;
  }
  locatedTreePage = null;
  const originRoot = treeRoots[current];
  let nextRoot = options.treeRoot;
  if (nextRoot === undefined) {
    nextRoot = originRoot && ancestor(id,originRoot) ? originRoot : null;
  }
  treeRoots[id] = nextRoot;
  if (nextRoot) {
    expanded.add(nextRoot);
  }
  current = id;
  if (nextTermSection) {
    termSections[id] = nextTermSection;
  }
  if (isTerm(get(id))) {
    recordTermVisit(id);
  }
  homeVisible = false;
  if (options.query) {
    sideFocusMode = false;
    activePane = 'main';
  }
  const chainLocation = options.query ? null : chainLocations.get(id);
  sub = options.sub || chainLocation?.sub || 'overview';
  if (get(id)) {
    module = getModule(id);
    for (const node of pathFor(id)) {
      expanded.add(node.id);
    }
    if (get(id).type === 'company') {
      revealCompanyFolder(get(id).industry);
    }
    recent = [id, ...recent.filter(previous => previous !== id)].slice(0, 15);
  } else if (['allstocks','companyLibrary'].includes(id)) {
    module = 'companies';
  } else {
    module = id;
  }
  if (!openTabs.includes(id)) {
    openTabs.push(id);
  }
  enforceTabLimit();
  treeQuery = '';
  propertyCheckpoint = null;
  render();
  let scroll = 0;
  if (current === 'companyLibrary') {
    scroll = companyFolderScroll;
  } else if (current === 'dictionary') {
    scroll = dictionaryScroll;
  } else if (chainLocation && !options.sub) {
    scroll = chainLocation.scroll;
  }
  $('scroll').scrollTop = options.scroll ?? scroll;
  updateDictionaryLetter();
  workspaceScroll = $('scroll').scrollTop;
  restoreCompanyPosition();
  await persist([]).catch(() => {});
  if (options.query && current === id && searchRequest === searchNavigation && !homeVisible) {
    highlightSearch(options.query, options.searchField, options.sourcePosition);
    workspaceScroll = $('scroll').scrollTop;
    scheduleSessionSave();
  }
}
async function openKnowledgeLink(id, section = '', pane = 'main') {
  if (pane === 'side') {
    if (sidePane.id !== id) {
      await sidePane.open(id);
    }
  } else {
    await go(id);
  }
  const context = readingContext(pane);
  if (!section || context.id !== id || !context.node) {
    return;
  }
  let body = context.node.body;
  if (context.editing) {
    body = pane === 'side' ? sidePane.body : edit.draft;
  }
  const heading = findDocumentSection(body, section);
  if (!heading) {
    toast('未找到小节：' + parseSectionReference(section).title + '，它可能已被改名或删除。');
    return;
  }
  activePane = pane;
  if (focusMode) {
    sideFocusMode = pane === 'side';
    applyEditorLayout();
  }
  jumpOutline(pane, heading.from);
  workspaceScroll = $('scroll').scrollTop;
  scheduleSessionSave();
}

function restoreCompanyPosition() {
  if (current !== 'allstocks' && sub !== 'stocks') {
    restoreCompanyScroll = false;
    return;
  }
  restoreCompanyScroll = store.native === true;
  if (!store.native) {
    $('scroll').scrollTop = companyScroll;
  }
}
async function chooseModule(id) {
  if (id === 'companies') {
    await go('companyLibrary',{treeRoot:null});
  } else {
    await go(id,{treeRoot:null});
  }
}

async function showHome() {
  await autosave.flush();
  if (!homeVisible) {
    workspaceScroll = $('scroll').scrollTop;
    if ((current === 'allstocks' || sub === 'stocks') && !restoreCompanyScroll) {
      companyScroll = workspaceScroll;
    }
    if (current === 'companyLibrary') {
      companyFolderScroll = workspaceScroll;
    }
  }
  homeVisible = true;
  renderHomeScreen();
  renderTop();
  applyEditorLayout();
  await persist([]);
}

async function resumeWorkspace() {
  if (current === 'home') {
    return;
  }
  homeVisible = false;
  applyEditorLayout();
  renderTop();
  $('scroll').scrollTop = workspaceScroll;
  await persist([]);
}
function panelToggle(icon,action,label,control,visible,shortcut){return ib(icon,action,`${label}（⌘ ${shortcut}）`,`aria-controls="${control}" aria-pressed="${visible}"`)}
function dictionaryNavigation() {
  return current === 'dictionary' || termNavigationSection(get(current), termSections[current]) === 'dictionary';
}
function healthVisible() {
  return current === 'settings' && sub === 'health';
}
function isTreeHidden() {
  if (healthVisible()) {
    return healthTreeHidden;
  }
  if (locatedTreePage) {
    return false;
  }
  if (current === 'favorites') {
    return collections.treeHidden;
  }
  return dictionaryNavigation() ? dictionaryTreeHidden : treeHidden;
}
function syncPanelControls(){for(const [action,visible] of [['toggleNav',!navHidden],['toggleTree',!isTreeHidden()],['toggleInspector',inspectorOpen]]){const b=$('titlebar').querySelector(`[data-action="${action}"]`);if(b)b.setAttribute('aria-pressed',String(visible))}}
function renderTop() {
  const backAction = homeVisible ? 'resumeWorkspace' : 'back';
  const brandAction = homeVisible && current !== 'home' ? 'resumeWorkspace' : 'showHome';
  const brandLabel = brandAction === 'resumeWorkspace' ? '返回工作区' : '知研首页';
  const canGoBack = homeVisible ? current !== 'home' : backStack.length > 0;
  const panels = homeVisible ? '' : `<div class="panel-controls" role="group" aria-label="边栏布局">
    ${panelToggle('panel','toggleNav','显示或收起导航栏','nav',!navHidden,1)}
    ${panelToggle('tree','toggleTree','显示或收起知识目录','tree',!isTreeHidden(),2)}
    ${panelToggle('inspect','toggleInspector','显示或收起检查器','inspector',inspectorOpen,3)}
  </div>`;
  $('titlebar').innerHTML = `${store.native ? '<span class="window-controls-space" aria-hidden="true"></span>' : ''}
    <button class="brand" data-action="${brandAction}" aria-label="${brandLabel}"><span class="brand-mark">${I('book')}</span><span>知研</span></button>
    ${ib('left',backAction,'返回',canGoBack ? '' : 'disabled')}
    ${ib('right','forward','前进',!homeVisible && forwardStack.length ? '' : 'disabled')}
    ${panels}<span class="spacer" data-window-drag></span>
    <button class="quicksearch" data-action="search">${I('search')}<span>搜索…</span><kbd>⌘ K</kbd></button>
    ${ib('sparkles','toggleAi','知研 AI（⌘ / Ctrl + J）',`aria-pressed="${!!ai?.opened}"`)}
    ${ib(dark ? 'sun' : 'moon','themeToggle','切换主题')}`;
}
function renderNav() {
  $('nav').classList.toggle('hide', navHidden);
  let active = current;
  if (dictionaryNavigation()) {
    active = 'dictionary';
  } else if (get(current)?.type === 'company' || ['allstocks','companyLibrary'].includes(current)) {
    active = 'companies';
  } else if (get(current)) {
    active = 'library';
  }
  const item = (id, title, icon) => `<button class="nav-item ${active === id ? 'active' : ''}" data-action="module:${id}">${I(icon)}<span>${E(title)}</span></button>`;
  const candidates = new Map(shortcutPages(nodes).map(page => [page.id,page]));
  const pinned = shortcuts.map(id => candidates.get(id)).filter(Boolean).map(page => `
    <div class="shortcut-row" data-shortcut-id="${E(page.id)}">
      <button class="nav-item ${current === page.id ? 'active' : ''}" data-action="shortcutGo:${E(page.id)}" title="${E(page.title)}">${I(page.icon)}<span>${E(page.title)}</span></button>
    </div>`).join('');
  $('nav').innerHTML = `<button type="button" class="workspace" data-action="showHome" aria-label="知研首页"><span class="workspace-icon">${I('library')}</span><strong>知研</strong></button>
    <div class="nav-list nav-primary">${item('home','首页','home')}${item('favorites','收藏','star')}${item('recent','最近访问','clock')}${item('library','资料库','book')}${item('dictionary','词典','dictionary')}${item('companies','公司','building')}</div>
    <section class="shortcuts-section"><div class="shortcuts-heading"><span class="nav-label">快捷访问</span><span class="spacer"></span>${ib('plus','manageShortcuts','添加快捷访问')}</div>
      <div class="nav-list shortcut-list">${pinned}</div></section>
    <div class="nav-bottom"><div class="nav-list">${item('settings','设置与数据','settings')}</div></div>`;
}
function manageShortcuts() {
  modal('快捷访问','<input class="input" id="shortcutQuery" placeholder="搜索目录、页面或公司" aria-label="搜索快捷访问条目"><div id="shortcutResults"></div>',btn('完成','closeModal','','btn primary'));
  modalType = 'shortcuts';
  shortcutResults('');
}
function shortcutResults(query) {
  const keyword = query.trim().toLowerCase();
  const pages = shortcutPages(nodes).filter(page => !keyword || (page.title+page.code).toLowerCase().includes(keyword));
  $('shortcutResults').innerHTML = pages.slice(0,60).map(page => {
    const pinned = shortcuts.includes(page.id);
    return `<button class="search-hit shortcut-pick" data-action="toggleShortcut:${E(page.id)}" aria-pressed="${pinned}" ${pinned ? 'disabled' : ''}>${I(page.icon)}<span class="spacer">${E(page.title)}</span><small>${pinned ? '已固定' : ''}</small>${I(pinned ? 'check' : 'plus')}</button>`;
  }).join('') || '<div class="industry-empty">没有匹配的条目</div>';
}
async function updateShortcuts(orderFor) {
  if (shortcutSaveBusy) {
    return;
  }
  shortcutSaveBusy = true;
  try {
    await autosave.flush();
    const previous = shortcuts;
    const reordered = orderFor(previous);
    if (reordered === previous) {
      return;
    }
    shortcuts = reordered;
    try {
      await persist([]);
    } catch (error) {
      shortcuts = previous;
      throw error;
    }
    renderNav();
  } finally {
    shortcutSaveBusy = false;
  }
}
async function toggleShortcut(id) {
  await updateShortcuts(order => order.includes(id)
    ? order.filter(identifier => identifier !== id)
    : [...order,id]);
  if (modalType === 'shortcuts') {
    shortcutResults($('shortcutQuery').value);
  } else {
    closeModal();
  }
}
async function reorderShortcut(source, target, after) {
  await updateShortcuts(order => moveShortcut(order,source,target,after));
}

async function commitTreeMove(sourceId, targetId, position) {
  if (treeMoveBusy) {
    return;
  }
  treeMoveBusy = true;
  try {
    await autosave.flush();
    const plan = planTreeMove(nodes, sourceId, targetId, position);
    if (!plan || !plan.updates.length) {
      return;
    }
    const previous = plan.updates.map(update => ({
      id: update.id,
      parent: get(update.id).parent,
      sortOrder: get(update.id).sortOrder,
    }));
    for (const update of plan.updates) {
      Object.assign(get(update.id), update);
    }
    try {
      await persist(plan.updates.map(update => update.id));
    } catch (error) {
      for (const original of previous) {
        const node = get(original.id);
        node.parent = original.parent;
        if (original.sortOrder === undefined) {
          delete node.sortOrder;
        } else {
          node.sortOrder = original.sortOrder;
        }
      }
      invalidateKnowledge(plan.updates.map(update => update.id));
      throw error;
    }
    if (get(current)) {
      module = getModule(current);
    }
    treeRoots = restoreTreeRoots(treeRoots, nodes, openTabs);
    pathFor(sourceId).slice(0, -1).forEach(parent => expanded.add(parent.id));
    renderTree();
    renderNav();
    if (!edit) {
      renderPage();
    }
    scheduleSessionSave();
  } finally {
    treeMoveBusy = false;
  }
}

function treeRow(node, depth = 0, force = false) {
  const childPages = children(node.id);
  if (!libraryShowTerms && isTerm(node) && locatedTreePage !== node.id) {
    // 隐藏词条只改变展示；其下的普通页面仍能访问，不改写实际父级。
    return childPages.map(child => treeRow(child, depth, force)).join('');
  }
  const hasChildren = childPages.length > 0;
  const open = expanded.has(node.id) || force;
  const toggle = hasChildren
    ? `<button class="tree-toggle" data-action="expand:${E(node.id)}" aria-label="${open ? '折叠' : '展开'} ${E(node.title)}">${I(open ? 'down' : 'right')}</button>`
    : '<span class="tree-toggle"></span>';
  const notice = node.type === 'article' && contentNotices.has(node.id)
    ? '<span class="dot filled new-content-notice" aria-label="首次新增正文"></span>' : '';
  const descendants = hasChildren && open ? childPages.map(child => treeRow(child, depth + 1, force)).join('') : '';
  return `<div data-node-id="${E(node.id)}" data-tree-page-id="${E(node.id)}" class="tree-row ${(locatedTreePage || current) === node.id ? 'selected' : ''}" style="padding-left:${depth * 12 + 1}px">
    ${toggle}<button class="tree-open" data-action="go:${E(node.id)}" title="${E(node.title)}">${I(pageIcon(node))}<span>${E(node.title)}</span></button>${collections.dots(node.id)}${notice}
    </div>${descendants}`;
}
function libraryRoots() {
  return sortTreePages(libraryDirectories(nodes,archivedModules));
}
function customCompanyIndustries() {
  return all().filter(node => node.type === 'industry' && node.parent === 'industry' && !groupForIndustry(node.id,nodes));
}
function companyNavigation() {
  const counts = industryCounts(nodes);
  const query = treeQuery.trim().toLowerCase();
  let folderSelected = '';
  if (get(locatedTreePage)?.type === 'company') {
    folderSelected = get(locatedTreePage).industry;
  } else if (current === 'companyLibrary') {
    folderSelected = companyFolder;
  } else if (get(current)?.type === 'company') {
    folderSelected = get(current).industry;
  }
  const matches = node => !query || node.title.toLowerCase().includes(query)
    || all().some(candidate => ancestor(candidate.id,node.id) && candidate.title.toLowerCase().includes(query));
  function folderTreeRow(folder, depth, descendants, count, isNode = true, force = false) {
    const open = companyExpanded.has(folder.id) || !!query || force;
    const revealDescendants = force || (!!query && folder.title.toLowerCase().includes(query));
    const toggle = descendants.length
      ? ib(open ? 'down' : 'right','companyExpand:'+folder.id,(open ? '折叠 ' : '展开 ')+folder.title,'aria-expanded="'+open+'"')
      : '<span class="company-folder-spacer"></span>';
    return `<div class="company-tree-row ${folderSelected === folder.id ? 'selected' : ''}" style="--level:${depth}" ${isNode ? 'data-node-id="'+E(folder.id)+'"' : ''}>
      ${toggle}<button class="company-folder-open" data-action="companyFolder:${E(folder.id)}" title="${E(folder.title)}" aria-current="${folderSelected === folder.id}">${I(isNode ? pageIcon(folder) : 'folder')}<span class="truncate">${E(folder.title)}</span><small>${count}</small></button>
      </div>${open ? descendants.map(child => industryTreeRow(child,depth+1,revealDescendants)).join('') : ''}`;
  }
  function industryTreeRow(node, depth, force = false) {
    if (!force && !matches(node)) {
      return '';
    }
    const descendants = children(node.id).filter(child => child.type === 'industry');
    return folderTreeRow(node,depth,descendants,counts.get(node.id) || 0,true,force);
  }
  const groups = researchGroups.map(group => {
    const industries = industriesInGroup(group.id,nodes);
    if (query && !group.title.toLowerCase().includes(query) && !industries.some(matches)) {
      return '';
    }
    const count = industries.reduce((total,node) => total+(counts.get(node.id) || 0),0);
    return folderTreeRow(group,0,industries,count,false);
  }).join('');
  const custom = customCompanyIndustries();
  return `<button class="company-industry ${folderSelected === 'root' ? 'active' : ''}" data-action="companyFolder:root">${I('folder')}<span>公司目录</span></button>
    <button class="company-industry company-all ${current === 'allstocks' ? 'active' : ''}" data-action="industryList:all">${I('building')}<span>全部公司</span><small>${companies().length}</small></button>
    ${groups}${custom.length ? '<div class="company-nav-label">自建分类</div>'+custom.map(node => industryTreeRow(node,0)).join('') : ''}`;
}
function treeViewLocation() {
  if (healthVisible()) {
    return { kind: 'health', root: null };
  }
  const located = get(locatedTreePage);
  if (!located && current === 'favorites') {
    return { kind: 'favorites', root: null };
  }
  if (located ? termNavigationSection(located) === 'dictionary' : dictionaryNavigation()) {
    return { kind: 'dictionary', root: null };
  }
  let root = get(treeRoots[current]);
  if (located) {
    root = located.type === 'company' ? null : get(getModule(located.id));
  }
  const companyMode = located ? located.type === 'company' : !root && module === 'companies';
  return { kind: companyMode ? 'companies' : 'library', root };
}
function renderTree() {
  if (locatedTreePage && (!get(locatedTreePage) || get(locatedTreePage).deleted)) {
    locatedTreePage = null;
  }
  const location = treeViewLocation();
  // 筛选结果使用独立位置，清空筛选后返回原目录的浏览处。
  const scope = JSON.stringify([location.kind, location.root?.id ?? null, !!treeQuery]);
  treeScroll.render(scope, () => renderTreeContents(location));
}
function renderTreeContents(location) {
  $('tree').classList.toggle('hide', isTreeHidden());
  if (isTreeHidden()) {
    $('tree').replaceChildren();
    return;
  }
  if (location.kind === 'health') {
    $('tree').innerHTML = healthPanel.tree();
    return;
  }
  if (location.kind === 'favorites') {
    $('tree').innerHTML = collections.tree();
    return;
  }
  if (location.kind === 'dictionary') {
    const terms = dictionaryModel.search(treeQuery);
    $('tree').innerHTML = `<div class="tree-head"><strong>词典</strong><span class="spacer"></span>${ib('plus','newTerm','新建词条')}</div>
      <div class="tree-search">${I('search')}<input class="input" id="treeQuery" value="${E(treeQuery)}" placeholder="查找词条或别名" aria-label="筛选当前目录"></div>
      <div class="tree-list">${terms.slice(0,100).map(node => `<div class="tree-row ${(locatedTreePage || current) === node.id ? 'selected' : ''}" data-node-id="${E(node.id)}"><button class="tree-open" data-action="go:${E(node.id)}">${I(pageIcon(node))}<span>${E(node.title)}</span></button>${collections.dots(node.id)}</div>`).join('')}</div>`;
    return;
  }
  const root = location.root;
  const companyMode = location.kind === 'companies';
  const scopedPages = root ? all().filter(node => ancestor(node.id,root.id)) : all();
  const visiblePages = scopedPages.filter(node => libraryShowTerms || !isTerm(node) || node.id === locatedTreePage);
  let content;
  if (companyMode) {
    content = companyNavigation();
  } else if (treeQuery) {
    content = visiblePages.filter(node => node.title.includes(treeQuery)).slice(0,100).map(node =>
      `<div class="tree-row" data-node-id="${E(node.id)}"><button class="tree-open" data-action="go:${E(node.id)}">${I(pageIcon(node))}<span>${E(node.title)}</span></button>${collections.dots(node.id)}</div>`).join('') || '<p class="muted">没有匹配的页面</p>';
  } else if (root) {
    content = treeRow(root);
  } else {
    content = libraryRoots().map(node => treeRow(node)).join('');
  }
  let title = '资料库';
  let tools = ib('plus','new','新建页面')+ib('more','treeMenu','目录操作');
  if (companyMode) {
    title = '公司';
    tools = ib('import','import','导入公司名单');
  } else if (root) {
    title = root.title;
    tools = root.type === 'company' ? '' : ib('plus','newChild:'+root.id,'新建子页面')+ib('more','treeMenu','目录操作');
  }
  $('tree').innerHTML = `<div class="tree-head"><strong class="truncate">${E(title)}</strong><span class="spacer"></span>${tools}</div>
    <div class="tree-search">${I('search')}<input class="input" id="treeQuery" placeholder="${companyMode ? '查找行业' : '查找目录'}" value="${E(treeQuery)}" aria-label="筛选当前目录"></div>
    <div class="tree-list" id="treeList">${content}</div>`;
}

const pageLabels = { home:'首页', favorites:'收藏', recent:'最近访问', settings:'设置', trash:'回收站', allstocks:'全部公司', companyLibrary:'公司目录', library:'资料库', dictionary:'词典' };
function tabTitle(id) {
  if (id === 'allstocks' && stockFilter.industry !== 'all') {
    return '公司 · ' + name(stockFilter.industry);
  }
  return get(id)?.title || pageLabels[id] || id;
}
function renderTabs() {
  const tabs = openTabs.map(id => `
    <div class="tab ${id === current ? 'active' : ''} ${pinnedTabs.has(id) ? 'pinned' : ''}" data-tab-id="${E(id)}">
      <button role="tab" aria-selected="${id === current}" aria-controls="page" data-action="tabGo:${E(id)}" title="${E(tabTitle(id))}">
        ${I(get(id) ? pageIcon(get(id)) : 'file')}<span class="truncate">${E(tabTitle(id))}</span>${collections.dots(id)}
      </button>
      ${pinnedTabs.has(id)
        ? `<button class="tab-pin" data-action="toggleTabPin:${E(id)}" aria-label="取消固定 ${E(tabTitle(id))}" title="取消固定">${I('pin')}</button>`
        : `<button class="tab-close" data-action="closeTab:${E(id)}" aria-label="关闭 ${E(tabTitle(id))}">${I('x')}</button>`}
    </div>`).join('');
  $('tabs').innerHTML = `<div class="tab-strip" role="tablist" aria-label="打开的页面">${tabs}</div><div class="tab-tools">${ib('down','tabList','打开的标签页（'+openTabs.length+'）',openTabs.length ? '' : 'disabled')}${ib('split','chooseSidePage','左右分栏打开文档')}</div>`;
  const active = $('tabs').querySelector('.tab.active');
  active?.scrollIntoView({ block:'nearest', inline:'nearest' });
}
function enforceTabLimit() {
  const remaining = limitOpenTabs(openTabs,current,tabLimit,[...pinnedTabs]);
  const retained = new Set(remaining);
  for (const id of openTabs) {
    if (!retained.has(id)) {
      chainLocations.delete(id);
      delete treeRoots[id];
      delete termSections[id];
    }
  }
  openTabs = remaining;
}
async function changeTabLimit(value) {
  const next = Number(value);
  if (!Number.isSafeInteger(next) || next < 1) {
    $('tabLimit').value = String(tabLimit);
    toast('请输入大于 0 的整数');
    return;
  }
  await autosave.flush();
  tabLimit = next;
  enforceTabLimit();
  renderTabs();
  await persist([]);
}
async function closeTabs(anchor, mode = 'current') {
  const plan = planTabClose(openTabs, current, anchor, mode, [...pinnedTabs]);
  if (!plan.closing.length) {
    return;
  }
  // 关闭旁边的标签不能重建当前编辑器；关闭当前页则先收齐最后输入。
  if (plan.closing.includes(current) && !(await finishEdit())) {
    return;
  }
  openTabs = plan.remaining;
  for (const id of plan.closing) {
    chainLocations.delete(id);
    delete treeRoots[id];
    delete termSections[id];
  }
  if (plan.current !== current) {
    await hydrateHistory(plan.current);
    if (get(current) && sidePane.id !== current) {
      store.releaseHistory?.(current, get(current));
    }
    current = plan.current;
    homeVisible = current === 'home';
    const chainLocation = chainLocations.get(current);
    sub = chainLocation?.sub || 'overview';
    propertyCheckpoint = null;
    module = get(current) ? getModule(current) : current;
    if (['allstocks','companyLibrary'].includes(current)) {
      module = 'companies';
    }
    render();
    restoreCompanyPosition();
    if (current === 'companyLibrary') {
      $('scroll').scrollTop = companyFolderScroll;
    }
    if (chainLocation) {
      $('scroll').scrollTop = chainLocation.scroll;
    }
  } else {
    renderTabs();
  }
  await persist([]);
}
function tabContextItems(id) {
  const item = (label, mode) => ({
    label,
    action: 'closeTabs:'+mode+':'+id,
    disabled: tabsToClose(openTabs,id,mode,[...pinnedTabs]).length === 0,
  });
  return [
    { label: pinnedTabs.has(id) ? '取消固定标签页' : '固定标签页', action: 'toggleTabPin:'+id },
    ...(get(id) ? [{ label:'在右栏打开', action:'openSide:'+id },{ label:'设置分类', action:'collection:assign:'+id }] : []),
    item('关闭标签页','current'),
    item('关闭其他标签页','others'),
    item('关闭左侧标签页','left'),
    item('关闭右侧标签页','right'),
    item('关闭所有标签页','all'),
  ];
}
async function toggleTabPin(id) {
  if (!openTabs.includes(id)) {
    return;
  }
  await autosave.flush();
  if (pinnedTabs.has(id)) {
    pinnedTabs.delete(id);
  } else {
    pinnedTabs.add(id);
  }
  openTabs = sortPinnedTabs(openTabs, [...pinnedTabs]);
  enforceTabLimit();
  renderTabs();
  await persist([]);
}
function showTabList() {
  const source = $('tabs').querySelector('[data-action="tabList"]');
  const bounds = source.getBoundingClientRect();
  const pages = openTabs.map(id => ({ label:tabTitle(id) + (pinnedTabs.has(id) ? '（已固定）' : ''), action:'tabGo:'+id, checked:id === current }));
  pages.push({ label:'关闭所有标签页', action:'closeTabs:all:'+current });
  contextMenu.open(pages, bounds.right - 230, bounds.bottom + 4, source, '打开的标签页');
}
function nodeContextItems(id) {
  const node = get(id);
  const items = [
    { label:'打开', action:'go:'+id },
    { label:'在右栏打开', action:'openSide:'+id },
    { label:'重命名', action:'renameNode:'+id },
    { label:fav.has(id) ? '取消收藏' : '收藏', action:'favoriteNode:'+id },
    { label:'设置分类', action:'collection:assign:'+id },
    { label:shortcuts.includes(id) ? '取消固定' : '固定到快捷访问', action:'toggleShortcut:'+id },
  ];
  if (!['company','comparison'].includes(node.type)) {
    items.push({ label:'新建子页面', action:'newChild:'+id });
    items.push({ label:'新建子目录', action:'newDirectory:'+id });
  }
  if (node.type !== 'company' && !isBuiltInModule(node)) {
    items.push({ label:'移动到…', action:'moveNode:'+id });
  }
  if (isBuiltInModule(node)) {
    items.push({ label:'隐藏目录', action:'archiveModule:'+id });
  } else {
    items.push({ label:'移入回收站', action:'deleteNode:'+id, danger:true });
  }
  return items;
}

function companyBreadcrumb(folder, leaf = '') {
  const path = companyFolderPath(validCompanyFolder(folder,nodes) ? folder : 'root',nodes);
  const entries = path.map((entry,index) => {
    const last = index === path.length-1 && !leaf;
    return last ? '<span>'+E(entry.title)+'</span>' : btn(entry.title,'companyFolder:'+entry.id,'','plain');
  });
  if (leaf) {
    entries.push('<span>'+E(leaf)+'</span>');
  }
  return '<div class="crumb">'+entries.join(I('right'))+'</div>';
}
function crumb(node) {
  if (isTerm(node)) {
    return `<div class="crumb"><button data-action="go:dictionary">词典</button>${I('right')}<span>${E(node.title)}</span></div>`;
  }
  if (node.type === 'company') {
    return companyBreadcrumb(node.industry,node.title);
  }
  const path = pathFor(node.id);
  return `<div class="crumb"><button data-action="go:home">知识库</button>${path.slice(0,-1).map(parent => `${I('right')}<button data-action="go:${E(parent.id)}">${E(parent.title)}</button>`).join('')}${I('right')}<span>${E(node.title)}</span></div>`;
}
function head(node) {
  const code = node.type === 'company' ? `<span class="document-code">${E(node.code)} ${E(node.board || '')}</span>` : '';
  return `${crumb(node)}<div class="page-head document-header"><div class="document-title"><h1>${E(node.title)}${collections.dots(node.id)}</h1>${code}</div>
    <div class="actions">${ib('star','fav',fav.has(node.id) ? '取消收藏' : '收藏',`aria-pressed="${fav.has(node.id)}"`)}
    ${ib('tag','collection:assign:'+node.id,'设置分类','aria-haspopup="dialog"')}
    ${columnsButton()}${ib('split','openSide:'+node.id,'在右栏打开')}${ib('focus','toggleFocus','沉浸阅读')}${ib('export','export','导出当前知识')}${ib('more','pageMenu','页面操作')}${btn('编辑','edit','edit','btn primary')}</div></div>`;
}
const subTabs=(items)=>`<div class="subnav">${items.map(([id,label])=>`<button class="${sub===id?'active':''}" data-action="sub:${id}">${E(label)}</button>`).join('')}</div>`;
function metric(label,num,foot,icon,bar){return `<div class="metric"><div class="label">${I(icon)}${E(label)}</div><div class="num">${E(num)}</div>${bar!==undefined?`<div class="bar"><i style="width:${Math.max(0,Math.min(100,bar))}%"></i></div>`:''}<div class="foot">${E(foot)}</div></div>`}
function nodeRow(n,showState=true){return `<button class="list-row" data-action="go:${E(n.id)}">${I(pageIcon(n))}<div class="spacer" style="min-width:0"><div class="name truncate">${E(n.title)}${collections.dots(n.id)}</div>${n.summary?`<div class="muted truncate">${E(n.summary)}</div>`:''}</div>${showState?`<span class="state ${studied(n)?'done':''}">${studied(n)?'已有内容':'待研究'}</span>`:''}${I('right')}</button>`}
function companyRow(n){return `<button class="list-row" data-action="go:${n.id}"><span class="symbol">${E(n.title.slice(0,1))}</span><span class="spacer" style="min-width:0"><span class="name truncate" style="display:block">${E(n.title)}</span><span class="mono muted">${E(n.code)}</span></span>${statusText(n)}${I('right')}</button>`}
function empty(title,msg,action='',label=''){return `<div class="empty"><h3>${E(title)}</h3>${action?btn(label,action,'plus'):''}</div>`}
function md(markdown, selectable = false) {
  return renderMarkdown(String(markdown || ''), reference => knowledgeIndex.resolve(reference), { sourceMap: selectable });
}

function readingContext(pane = 'main') {
  const secondary = pane === 'side';
  const id = secondary ? sidePane.id : current;
  return {
    pane, id, node: get(id),
    editing: secondary ? !!sidePane.editingId : !!edit,
    page: secondary ? $('sidePane') : $('page'),
    scroll: secondary ? $('sidePane') : $('scroll'),
  };
}
function pageIsEditing(id) {
  return (edit && current === id) || sidePane.editingId === id;
}
function currentPageItems(pane) {
  const context = readingContext(pane);
  return pageContextItems({
    id: context.id,
    pane,
    editing: context.editing,
    favorite: fav.has(context.id),
    columns: pane === 'side' ? sidePane.session()?.columns === true : readingColumns,
    focused: focusMode && (pane === 'side' ? sideFocusMode : !sideFocusMode),
  });
}

function captureAiContext(pane = activePane) {
  const context = readingContext(pane);
  if (homeVisible || !context.node) {
    return null;
  }
  const body = aiBodyFor(context.id);
  let from = 0;
  let to = 0;
  if (context.editing) {
    [from, to] = pane === 'side' ? sidePane.getSelection() : markdownEditor.getSelection();
  } else {
    const document = context.page.querySelector('.doc');
    const selection = document && readingSelection(document, window.getSelection());
    if (selection) {
      from = Math.min(...selection.ranges.map(range => range.from));
      to = Math.max(...selection.ranges.map(range => range.to));
    } else if (document) {
      const top = context.scroll.getBoundingClientRect().top;
      const visible = [...document.querySelectorAll('[data-md-from]')].find(element => element.getBoundingClientRect().bottom > top + 30);
      from = Number(visible?.dataset.mdFrom || 0);
      to = from;
    }
  }
  return captureContext(context.node, body, from, to, pane);
}

function aiBodyFor(id) {
  if (edit && current === id) {
    return edit.draft;
  }
  if (sidePane.editingId === id) {
    return sidePane.body;
  }
  return get(id)?.body;
}

async function applyAiWrite({ context, operation, plan, title, parent, verify }) {
  if (restoring || apiWriting || treeMoveBusy) {
    throw new Error('请等待当前知识库操作完成');
  }
  await autosave.flush();
  if (operation === 'new') {
    if (!title || !get(parent) || get(parent).deleted) {
      throw new Error('请填写标题并选择有效目录');
    }
    const id = uid();
    nodes[id] = { id, title, parent, type: 'note', body: plan.body, status: '初步研究', tags: [], props: {}, relations: [], history: [] };
    try {
      await persist([id]);
    } catch (error) {
      delete nodes[id];
      throw error;
    }
    await go(id);
    return;
  }
  verify?.();
  const node = get(context.id);
  if (!node || node.deleted || aiBodyFor(node.id) !== context.body) {
    throw new Error('笔记已变化，请重新打开修改预览');
  }
  if (edit && current === node.id) {
    markdownEditor.replaceRange(plan.from, plan.to, plan.insert);
    await autosave.flush();
    return;
  }
  if (sidePane.editingId === node.id) {
    sidePane.replaceRange(plan.from, plan.to, plan.insert);
    await autosave.flush();
    return;
  }
  await hydrateHistory(node.id);
  const previous = node.body;
  verify?.();
  const label = verify ? '检查建议' : 'AI 修改';
  snapshot(node, '应用' + label + '前');
  node.body = plan.body;
  try {
    await persist([node.id]);
  } catch (error) {
    node.body = previous;
    node.history.shift();
    throw error;
  }
  readingHistory.record(node.id, previous, node.body, label);
  // 检查建议按队列连续处理，保留当前筛选和导航历史。
  if (verify && healthVisible() && sidePane.id !== node.id) {
    return;
  }
  if (current !== node.id && sidePane.id !== node.id) {
    await go(node.id);
  } else {
    const context = readingContext(sidePane.id === node.id ? 'side' : 'main');
    refreshReadingBody(node.id, readingPosition(context), context);
  }
}

function openPageMenu(event) {
  const container = event.target.closest('#page, #sidePane');
  const pane = container?.id === 'sidePane' ? 'side' : 'main';
  const context = readingContext(pane);
  if (!container || homeVisible || !context.node || event.target.closest('input,textarea,select')) {
    return false;
  }
  pendingAiContext = captureAiContext(pane);
  const items = [{ label: '问 AI', action: 'askAi' }];
  const selection = window.getSelection();
  const selectedRange = context.editing && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : null;
  if (context.editing) {
    if (selectedRange) {
      items.push({ label: '复制', action: `pageAction:clipboard-copy:${pane}:${context.id}` });
      items.push({ label: '剪切', action: `pageAction:clipboard-cut:${pane}:${context.id}` });
    }
    if (document.queryCommandSupported('paste')) {
      items.push({ label: '粘贴', action: `pageAction:clipboard-paste:${pane}:${context.id}` });
    }
  }
  const pageItems = currentPageItems(pane);
  pageItems[0].separatorBefore = items.length > 0;
  items.push(...pageItems);
  const trigger = context.editing ? container.querySelector('.cm-content') : container;
  event.preventDefault();
  contextMenu.open(items, event.clientX, event.clientY, trigger, '页面操作', { compact: true, selection: selectedRange || undefined });
  return true;
}

function locatePageInTree(id) {
  const node = get(id);
  const position = readingPosition();
  focusMode = false;
  sideFocusMode = false;
  locatedTreePage = id;
  treeHidden = false;
  treeQuery = termNavigationSection(node) === 'dictionary' ? node.title : '';
  pathFor(id).forEach(parent => expanded.add(parent.id));
  if (node.type === 'company') {
    revealCompanyFolder(node.industry);
  }
  renderTree();
  renderTop();
  if (edit) {
    applyEditorLayout();
  } else {
    renderPage();
    restoreReadingPosition(position);
  }
  const targetId = node.type === 'company' ? node.industry : id;
  const row = $('tree').querySelector(`[data-node-id="${targetId}"]`);
  const list = row?.closest('.tree-list');
  if (row && list) {
    const bounds = row.getBoundingClientRect();
    const viewport = list.getBoundingClientRect();
    list.scrollTop += bounds.top - viewport.top - (viewport.height - bounds.height) / 2;
    row.classList.add('tree-located');
  }
  scheduleSessionSave();
}

async function togglePageFavorite(id) {
  await autosave.flush();
  const previous = fav.has(id);
  if (previous) {
    fav.delete(id);
  } else {
    fav.add(id);
  }
  try {
    await persist([]);
  } catch (error) {
    if (previous) {
      fav.add(id);
    } else {
      fav.delete(id);
    }
    throw error;
  }
  const scrollTop = $('scroll').scrollTop;
  renderNav();
  renderTree();
  renderTabs();
  renderPage();
  $('scroll').scrollTop = scrollTop;
}

async function pageAction(command) {
  const [kind, pane, id] = command.split(':');
  const context = readingContext(pane);
  if (context.id !== id || !context.node || context.node.deleted) {
    return;
  }
  if (kind.startsWith('clipboard-')) {
    const command = kind.slice('clipboard-'.length);
    if (pane === 'side') {
      sidePane.clipboard(command);
    } else {
      markdownEditor.clipboard(command);
    }
    return;
  }
  if (kind === 'locate') {
    locatePageInTree(id);
    return;
  }
  if (kind === 'mark') {
    await collections.action('assign:' + id);
    return;
  }
  if (kind === 'favorite') {
    await togglePageFavorite(id);
    return;
  }
  if (kind === 'mode') {
    let command = context.editing ? 'cancelEdit' : 'edit';
    if (pane === 'side') {
      command = context.editing ? 'side:read' : 'side:edit';
    }
    await action(command);
    return;
  }
  if (context.editing) {
    await action(pane === 'side' ? 'side:read' : 'cancelEdit');
    if (readingContext(pane).editing) {
      return;
    }
  }
  if (kind === 'columns') {
    await action(pane === 'side' ? 'side:columns' : 'toggleColumns');
  } else if (kind === 'focus') {
    const position = readingPosition(readingContext(pane));
    const alreadyFocused = focusMode && (pane === 'side' ? sideFocusMode : !sideFocusMode);
    focusMode = !alreadyFocused;
    sideFocusMode = focusMode && pane === 'side';
    sub = 'overview';
    renderPage();
    restoreReadingPosition(position, readingContext(pane));
    scheduleSessionSave();
  }
}

function openReadingMenu(event) {
  const container = event.target.closest('#page .doc, #sidePane .doc');
  const pane = event.target.closest('#sidePane') ? 'side' : 'main';
  const context = readingContext(pane);
  if (context.editing || homeVisible || !container || !context.node) {
    return false;
  }
  const browserSelection = window.getSelection();
  const selection = readingSelection(container, browserSelection);
  pendingAiContext = captureAiContext(pane);
  const selectedText = browserSelection.toString().trim();
  if (selectedText && container.contains(browserSelection.anchorNode) && container.contains(browserSelection.focusNode)) {
    pendingTermLookup = { text: selectedText, sourceId: context.id, bounds: browserSelection.getRangeAt(0).getBoundingClientRect() };
  } else {
    pendingTermLookup = null;
  }
  pendingReadingSelection = selection ? { ...selection, pane, id: context.id, body: context.node.body } : null;
  const items = [{ label: '问 AI', action: 'askAi' }];
  if (selection) {
    items.push({ label: '复制', action: 'copyReadingSelection' });
    if (!pageIsEditing(context.id) && selection.ranges.some(range => !range.highlighted)) {
      items.push({ label: '高亮', action: 'readingHighlight:add' });
    }
    if (!pageIsEditing(context.id) && selection.ranges.some(range => range.highlighted)) {
      items.push({ label: '取消高亮', action: 'readingHighlight:remove' });
    }
  }
  if (pendingTermLookup) {
    items.push({ label: '查词', action: 'lookupSelectedTerm' });
  }
  if (!pageIsEditing(context.id) && readingHistory.plan(context.id, context.node.body, 'undo')) {
    items.push({ label: '撤销' + readingHistory.plan(context.id, context.node.body, 'undo').entry.label, action: 'readingUndo:' + pane });
  }
  if (!pageIsEditing(context.id) && readingHistory.plan(context.id, context.node.body, 'redo')) {
    items.push({ label: '重做' + readingHistory.plan(context.id, context.node.body, 'redo').entry.label, action: 'readingRedo:' + pane });
  }
  const pageItems = currentPageItems(pane);
  pageItems[0].separatorBefore = items.length > 0;
  items.push(...pageItems);
  event.preventDefault();
  contextMenu.open(items, event.clientX, event.clientY, container, selection || pendingTermLookup ? '正文选区操作' : '页面操作', { selection: selection?.range, compact: true });
  return true;
}

async function highlightReadingSelection(remove) {
  const selection = pendingReadingSelection;
  pendingReadingSelection = null;
  await autosave.flush();
  if (!selection) {
    return;
  }
  const context = readingContext(selection.pane);
  const node = context.node;
  if (!node || pageIsEditing(node.id) || selection.id !== context.id || selection.body !== node.body) {
    return;
  }
  const body = changeReadingHighlight(node.body, selection, remove);
  if (body === node.body) {
    return;
  }
  const position = readingPosition(context);
  const previous = node.body;
  snapshot(node, remove ? '取消阅读高亮' : '阅读高亮');
  node.body = body;
  try {
    await persist([node.id]);
  } catch (error) {
    node.body = previous;
    node.history.shift();
    throw error;
  }
  readingHistory.record(node.id, previous, body);
  refreshReadingBody(node.id, position, context);
}

async function undoReadingHighlight(direction, pane = 'main') {
  const context = readingContext(pane);
  if (context.editing || homeVisible || !context.node || pageIsEditing(context.id)) {
    return;
  }
  contextMenu.close();
  await autosave.flush();
  if (readingContext(pane).id !== context.id || pageIsEditing(context.id)) {
    return;
  }
  const node = context.node;
  const plan = readingHistory.plan(node.id, node.body, direction);
  if (!plan) {
    return;
  }
  const position = readingPosition(context);
  const previous = node.body;
  snapshot(node, (direction === 'undo' ? '撤销' : '重做') + plan.entry.label);
  node.body = plan.body;
  try {
    await persist([node.id]);
  } catch (error) {
    node.body = previous;
    node.history.shift();
    throw error;
  }
  readingHistory.commit(node.id, direction);
  refreshReadingBody(node.id, position, context);
}

function refreshReadingBody(identifier, position, context) {
  window.getSelection().removeAllRanges();
  if (current === identifier && !edit) {
    renderPage();
  }
  sidePane.render();
  restoreReadingPosition(position, context);
  renderTree();
  renderInspector();
}

function renderHome() {
  const recommendation = dailyDiscovery(nodes, homeDiscovery, { recent, groupFor: getModule });
  if (recommendation !== homeDiscovery) {
    homeDiscovery = recommendation;
    scheduleSessionSave();
  }
  const visited = recent.map(get).filter(node => node && !node.deleted);
  const favorites = [...fav].map(get).filter(node => node && !node.deleted).slice(0,4);
  const dateLabel = new Intl.DateTimeFormat('zh-CN', { month:'long', day:'numeric', weekday:'long' }).format(new Date());
  const articles = recommendation.articles.map(get);
  const term = get(recommendation.term);
  const card = (node, index) => `<button class="discovery-card" data-node-id="${E(node.id)}" data-action="go:${E(node.id)}"><span class="discovery-index">0${index+1}</span><small>${E(pathFor(node.id).slice(0,-1).map(parent => parent.title).join(' / ') || typeTitle(node))}</small><h2>${E(node.title)}${collections.dots(node.id)}</h2><div class="markdown-preview discovery-excerpt">${renderKnowledgePreview(node,240,reference => knowledgeIndex.resolve(reference))}</div><span class="discovery-read">打开阅读 ${I('right')}</span></button>`;
  return `<div class="home-content">
    <div class="home-heading"><div><small class="home-date">${E(dateLabel)}</small><h1>今天，发现一点新知</h1></div><span class="spacer"></span><span id="homeSaveStatus" aria-live="polite"></span><div class="actions">${current !== 'home' ? btn('继续上次工作','resumeWorkspace','left') : ''}${btn('新建笔记','new','plus','btn primary')}</div></div>
    <div class="home-shortcuts">${btn('资料库','module:library','book','plain')}${btn('词典','module:dictionary','dictionary','plain')}${btn('收藏与分类','module:favorites','star','plain')}${btn('公司','module:companies','building','plain')}${btn('设置与数据','module:settings','settings','plain')}</div>
    <section class="discovery-section"><div class="section-head"><h2>今日推荐</h2><span class="spacer"></span>${btn('换一批','refreshDiscovery','history','plain')}</div><div class="discovery-grid">${articles.map(card).join('') || '<div class="home-empty">写下第一篇研究，下一次在这里重逢。</div>'}</div></section>
    ${term ? `<button class="discovery-term" data-node-id="${E(term.id)}" data-action="go:${E(term.id)}"><span class="discovery-term-label">${I('dictionary')} 今日词条</span><strong>${E(term.title)}</strong><div class="spacer markdown-preview">${renderKnowledgePreview(term,160,reference => knowledgeIndex.resolve(reference))}</div>${I('right')}</button>` : ''}
    <div class="home-columns"><section><div class="section-head"><h2>最近研究</h2>${btn('全部','module:recent','','plain')}</div><div class="home-list">${visited.length ? visited.slice(0,4).map(node => homeRow(node)).join('') : '<div class="home-empty">暂无最近研究</div>'}</div></section>
    <section><div class="section-head"><h2>收藏</h2>${btn('管理分类','module:favorites','','plain')}</div><div class="home-list">${favorites.length ? favorites.map(node => homeRow(node)).join('') : '<div class="home-empty">暂无收藏</div>'}</div></section></div>
  </div>`;
}
function homeRow(node) {
  const location = pathFor(node.id).slice(0,-1).map(parent => parent.title).join(' / ');
  return `<button class="home-row" data-action="go:${E(node.id)}">${I(pageIcon(node))}<span class="spacer"><strong>${E(node.title)}</strong><small>${E(location)}</small></span>${collections.dots(node.id)}${I('right')}</button>`;
}
function renderHomeScreen() {
  if (!homeVisible) {
    return;
  }
  $('homeScreen').innerHTML = renderHome();
}
function companyFolderCard(folder, counts) {
  const group = researchGroup(folder.id);
  const industries = group ? industriesInGroup(group.id,nodes) : children(folder.id).filter(node => node.type === 'industry');
  const count = group ? industries.reduce((total,node) => total+(counts.get(node.id) || 0),0) : counts.get(folder.id) || 0;
  const contents = industries.map(node => node.title).join(' · ');
  return `<button class="industry-folder company-folder-card" data-action="companyFolder:${E(folder.id)}" ${group ? '' : 'data-node-id="'+E(folder.id)+'"'}>
    ${I('folder')}<strong>${E(folder.title)}${collections.dots(folder.id)}</strong><span class="folder-contents">${E(contents)}</span>
    <small>${count} 家公司</small>
    </button>`;
}
function companyCards(members) {
  return '<div class="company-cards">'+members.map(node => `<button class="company-card" data-node-id="${E(node.id)}" data-action="go:${E(node.id)}">
    <span class="symbol">${E(node.title.slice(0,1))}</span><span class="spacer"><strong>${E(node.title)}${collections.dots(node.id)}</strong><small class="mono">${E(node.code)}</small><small>${E(node.props.products || '')}</small></span>${statusText(node)}
    </button>`).join('')+'</div>';
}
function companyDirectoryResearch(node) {
  const research = children(node.id).filter(page => page.type !== 'industry');
  return `<section class="section directory-research"><div class="section-head"><h2>研究目录</h2><small>${research.length}</small><span class="spacer"></span>${btn('新增研究','newChild:'+node.id,'plus','plain')}</div>
    ${research.length ? '<div class="panel">'+research.map(page => nodeRow(page)).join('')+'</div>' : '<div class="industry-empty">暂无研究条目</div>'}</section>`;
}
function industryGroupSection(group, folders, counts, action) {
  return `<section class="industry-group-section" data-industry-group="${E(group.id)}" aria-labelledby="heading-${E(group.id)}">
    <h2 id="heading-${E(group.id)}">${E(group.title)}</h2>
    <div class="industry-folders">${folders.map(folder => industryFolder(folder,counts,action)).join('')}</div>
    </section>`;
}
function groupedIndustryFolders(action) {
  const counts = industryCounts(nodes);
  const sections = researchGroups.map(group =>
    industryGroupSection(group,industriesInGroup(group.id,nodes),counts,action));
  const custom = customCompanyIndustries();
  if (custom.length) {
    sections.push(industryGroupSection({ id:'custom', title:'自建分类' },custom,counts,action));
  }
  // 八大类作为标题直接展示，所属行业在同一页可进入。
  return '<div class="industry-groups">'+sections.join('')+'</div>';
}
function renderCompanyLibrary() {
  const group = researchGroup(companyFolder);
  const node = get(companyFolder);
  const counts = industryCounts(nodes);
  const title = group?.title || node?.title || '公司';
  const tools = node ? btn('行业研究首页','go:'+node.id,'book')+btn('本行业全部公司','industryList:'+node.id,'building') : btn('全部公司','industryList:all','building');
  const header = companyBreadcrumb(companyFolder)+`<div class="page-head"><h1>${E(title)}</h1><div class="actions">${tools}</div></div>`;
  if (companyFolder === 'root') {
    const uncategorized = companies().filter(company => !get(company.industry) || get(company.industry).deleted);
    return header+`<section class="company-directory">${groupedIndustryFolders('companyFolder')}
      ${uncategorized.length ? '<section class="section"><div class="section-head"><h2>未分类公司</h2></div>'+companyCards(uncategorized)+'</section>' : ''}</section>`;
  }
  const folders = group ? industriesInGroup(group.id,nodes) : children(node.id).filter(child => child.type === 'industry');
  const folderContent = folders.length ? '<div class="industry-folders">'+folders.map(folder => companyFolderCard(folder,counts)).join('')+'</div>' : '';
  if (group) {
    return header+'<section class="company-directory">'+folderContent+'</section>';
  }
  const members = companies().filter(company => company.industry === node.id);
  const companyContent = members.length ? companyCards(members) : '<div class="industry-empty">暂无直属公司</div>';
  return header+'<section class="company-directory">'+folderContent
    +'<section class="section directory-companies"><div class="section-head"><h2>公司档案</h2><small>'+members.length+'</small></div>'+companyContent+'</section>'
    +companyDirectoryResearch(node)+'</section>';
}

function renderLibrary() {
  return `<div class="page-head"><h1>资料库</h1><div class="actions">${btn('管理目录','manageLibrary','folder')}${btn('新建目录','newDirectory:root','folder')}${btn('新建页面','new','plus','btn primary')}</div></div>
    <div class="industry-folders library-folders">${libraryRoots().map(node => libraryFolder(node)).join('')}</div>`;
}
function libraryFolder(node) {
  return `<button class="industry-folder" data-node-id="${E(node.id)}" data-action="go:${E(node.id)}">${I(pageIcon(node))}<strong>${E(node.title)}${collections.dots(node.id)}</strong></button>`;
}
function manageLibrary() {
  const directories = libraryDirectories(nodes,archivedModules,true);
  modal('管理目录', directories.map(node =>
    `<label class="list-row"><input type="checkbox" data-module-visible="${E(node.id)}" ${archivedModules.has(node.id) ? '' : 'checked'}><span>${E(node.title)}</span></label>`).join(''), btn('新建目录','newDirectory:root','folder') + btn('完成','closeModal'));
}

function renderModule(node) {
  const header = head(node) + subTabs([['overview','内容'],['relations','引用与关联'],['history','历史']]);
  if (sub === 'relations') {
    return header + relationView(node);
  }
  if (sub === 'history') {
    return header + historyView(node);
  }
  const pages = children(node.id);
  const introduction = node.body ? '<section class="doc">' + md(node.body, true) + '</section>' : '';
  if (node.id === 'industry') {
    const research = pages.filter(page => page.type !== 'industry');
    const researchSection = research.length
      ? '<section class="section"><div class="section-head"><h2>研究目录</h2></div><div class="panel">'+research.map(page => nodeRow(page)).join('')+'</div></section>'
      : '';
    return header+introduction+groupedIndustryFolders('go')+researchSection;
  }
  return header + introduction
    + '<section class="section"><div class="section-head"><h2>子页面</h2><span class="spacer"></span>' + btn('新建目录','newDirectory:'+node.id,'folder','plain') + btn('新建页面','new','plus','plain') + '</div><div class="industry-folders">'
    + pages.map(page => libraryFolder(page)).join('') + '</div></section>';
}

function renderIndustry(node) {
  const header = head(node) + subTabs([
    ['overview','行业概览'],['children','细分与研究'],['stocks','全部个股'],['chain','产业链'],['relations','关联知识'],['sources','参考资料'],['history','历史'],
  ]);
  if (sub === 'chain') {
    return header + chainView(node);
  }
  if (sub === 'stocks') {
    return header + stockTable(node.id);
  }
  if (sub === 'sources') {
    return header + sourcesView(node);
  }
  if (sub === 'relations') {
    return header + relationView(node);
  }
  if (sub === 'history') {
    return header + historyView(node);
  }
  if (sub === 'children') {
    return header + industryDirectories(node);
  }
  return header + industryOverview(node);
}

function industryFolder(folder, companyCounts, action = 'go') {
  return `<button class="industry-folder" data-node-id="${E(folder.id)}" data-action="${E(action)}:${E(folder.id)}" title="${E(folder.title)}">
    ${I('folder')}<strong>${E(folder.title)}</strong>
    <small>${companyCounts.get(folder.id) || 0} 家公司</small>
  </button>`;
}

function chainSteps(stages) {
  return `<div class="value-chain">${stages.map((stage,index) => `<section class="value-chain-stage">
    <span class="value-chain-number">${String(index+1).padStart(2,'0')}</span><div class="value-chain-content"><h3>${E(stage.title)}</h3>
    ${stage.description ? '<p>'+E(stage.description)+'</p>' : ''}
    <div class="value-chain-links">${stage.links.map(id => {
      const target = get(id);
      return btn(target.title+(target.deleted ? ' · 已回收' : ''),'go:'+id,typeIcon[target.type],'btn',target.deleted ? 'disabled' : '');
    }).join('')}</div></div>
    </section>`).join('')}</div>`;
}
function chainView(node) {
  const stages = valueChainFor(node,nodes);
  return `<section class="chain-section"><div class="section-head"><h2>产业链结构</h2><span class="spacer"></span>${btn(stages.length ? '编辑产业链' : '建立产业链','editChain:'+node.id,'edit','plain')}</div>
    ${stages.length ? chainSteps(stages) : '<div class="industry-empty">暂无产业链结构</div>'}</section>`;
}
async function editChain(id) {
  await autosave.flush();
  chainOwner = id;
  chainDraft = valueChainFor(get(id),nodes);
  chainBaseline = JSON.stringify(chainDraft);
  renderChainEditor();
}
function renderChainEditor(focusIndex = 0) {
  const stages = chainDraft.map((stage,index) => `<section class="chain-stage-form">
    <div class="chain-stage-controls"><strong>环节 ${index+1}</strong><span class="spacer"></span>
      ${btn('上移','chainMove:'+index+':up','','plain',index === 0 ? 'disabled' : '')}${btn('下移','chainMove:'+index+':down','','plain',index === chainDraft.length-1 ? 'disabled' : '')}${btn('移除','chainRemove:'+index,'x','plain')}
    </div>
    <label class="form-label" for="chainTitle${index}">环节名称</label><input class="input" id="chainTitle${index}" data-chain-title="${index}" value="${E(stage.title)}">
    <label class="form-label" for="chainDescription${index}">说明</label><textarea class="input" id="chainDescription${index}" data-chain-description="${index}" rows="2">${E(stage.description)}</textarea>
    <div class="section-head"><span class="form-label">关联条目</span><span class="spacer"></span>${btn('选择条目','chainPick:'+index,'plus','plain')}</div>
    <div class="chain-edit-links">${stage.links.map(id => `<button class="chain-link-chip" data-action="chainUnlink:${index}:${E(id)}" title="移除 ${E(name(id))}">${E(name(id))}${I('x')}</button>`).join('')}</div>
    </section>`).join('');
  const focusSelector = chainDraft.length ? '#chainTitle'+Math.min(focusIndex,chainDraft.length-1) : '[data-action="chainAdd"]';
  modal('编辑产业链 · '+name(chainOwner),stages+btn('添加环节','chainAdd','plus','btn'),btn('取消','closeModal')+btn('保存','saveChain','save','btn primary'),focusSelector);
  $('modalRoot').querySelector('.modal').classList.add('chain-editor-modal');
  modalType = 'chainEditor';
}
function renderChainPicker(index) {
  chainPickerStage = index;
  modal('选择关联条目','<input class="input" id="chainQuery" placeholder="搜索行业、公司、技术或研究条目" aria-label="搜索产业链关联条目"><div id="chainResults"></div>',btn('完成','chainEditor','','btn primary'));
  modalType = 'chainLinks';
  chainResults('');
}
function chainResults(query) {
  const candidates = all().filter(node => node.id !== chainOwner);
  const results = query.trim() ? pageSearch.search(candidates,query).map(hit => hit.node) : candidates;
  const linked = chainDraft[chainPickerStage].links;
  $('chainResults').innerHTML = results.slice(0,40).map(node => `<button class="search-hit chain-pick-hit" data-action="chainToggle:${E(node.id)}" aria-pressed="${linked.includes(node.id)}">
    ${I(pageIcon(node))}<span class="spacer">${E(node.title)}${node.code ? '<small class="mono">'+E(node.code)+'</small>' : ''}</span><small>${E(typeTitle(node))}</small>${linked.includes(node.id) ? I('check') : ''}
    </button>`).join('') || '<div class="industry-empty">没有匹配的条目</div>';
}
function hasUnsavedChain() {
  return ['chainEditor','chainLinks'].includes(modalType) && JSON.stringify(chainDraft) !== chainBaseline;
}
async function saveChain() {
  const stages = chainDraft.map(stage => ({
    title: stage.title.trim(),
    description: stage.description.trim(),
    links: [...stage.links],
  }));
  validateValueChain(stages,nodes);
  await autosave.flush();
  const node = get(chainOwner);
  const previous = node.valueChain;
  const changed = JSON.stringify(previous) !== JSON.stringify(stages);
  if (changed) {
    snapshot(node,'修改产业链');
    node.valueChain = stages;
  }
  try {
    await persist(changed ? [node.id] : []);
  } catch (error) {
    // 写入失败保留对话框草稿，取消编辑不会把失败的结构带入下一次保存。
    if (changed) {
      node.history.shift();
      if (previous === undefined) {
        delete node.valueChain;
      } else {
        node.valueChain = previous;
      }
    }
    throw error;
  }
  closeModal();
  renderPage();
  renderInspector();
  toast('产业链已保存');
}

function industryDirectories(node) {
  const pages = children(node.id);
  const subIndustries = pages.filter(page => page.type === 'industry');
  const researchPages = pages.filter(page => page.type !== 'industry');
  const companyCounts = industryCounts(nodes);
  const folders = subIndustries.length
    ? '<div class="industry-folders">' + subIndustries.map(industry => industryFolder(industry,companyCounts)).join('') + '</div>'
    : '<div class="industry-empty">暂无细分领域</div>';
  const articles = researchPages.length
    ? '<div class="panel">' + researchPages.map(page => nodeRow(page)).join('') + '</div>'
    : '<div class="industry-empty">暂无研究条目</div>';
  return `<section class="section industry-fields"><div class="section-head"><h2>细分领域</h2><small>${subIndustries.length}</small></div>${folders}</section>
    <section class="section industry-research"><div class="section-head"><h2>研究目录</h2><small>${researchPages.length}</small><span class="spacer"></span>${btn('新增研究','newChild:'+node.id,'plus','plain')}</div>${articles}</section>`;
}

function industryOverview(node) {
  const industryCompanies = stocksIn(node.id);
  const researchedCount = industryCompanies.filter(studied).length;
  const pages = children(node.id);
  const researchPages = pages.filter(page => page.type !== 'industry');
  const relatedResearch = related(node).filter(page => page.type !== 'company');
  const coverage = industryCompanies.length ? Math.round(researchedCount/industryCompanies.length*100) : 0;
  const companyContent = industryCompanies.length
    ? '<div class="panel">' + industryCompanies.slice(0,5).map(company => companyRow(company)).join('') + '</div>'
    : '<div class="industry-empty">暂无关联公司</div>';
  const relatedContent = relatedResearch.length
    ? '<div class="panel">' + relatedResearch.slice(0,5).map(page => nodeRow(page,false)).join('') + '</div>'
    : '<div class="industry-empty">暂无关联研究</div>';
  const introduction = node.body
    ? '<div class="doc industry-introduction">' + md(node.body, true) + '</div>'
    : '<div class="industry-empty">暂无行业概况</div>';
  return `<div class="industry-overview">
    <div class="metrics industry-metrics">
      ${metric('关联公司',industryCompanies.length,'','building')}
      ${metric('已有研究正文',researchedCount,coverage+'% 的关联公司','book',coverage)}
      ${metric('研究主题',researchPages.length,pages.length-researchPages.length+' 个细分领域','folder')}
    </div>
    <div class="industry-columns"><div class="industry-main">
      <section class="section industry-intro"><div class="section-head"><h2>行业概况</h2><span class="spacer"></span>${btn(node.body ? '编辑概况' : '补充概况','edit','edit','plain')}</div>${introduction}</section>
      ${industryDirectories(node)}
    </div><aside class="industry-sidebar">
      <section class="section industry-companies"><div class="section-head"><h2>关联上市公司</h2><small>${industryCompanies.length}</small><span class="spacer"></span>${btn('全部','sub:stocks','right','plain')}</div>${companyContent}</section>
      <section class="section industry-related"><div class="section-head"><h2>关联研究</h2><small>${relatedResearch.length}</small><span class="spacer"></span>${btn('添加关联','addRelation','link','plain')}</div>${relatedContent}</section>
    </aside></div>
  </div>`;
}

function companyScope() {
  return listContext === 'all' ? stockFilter.industry : listContext;
}
function companyFilter() {
  return { ...stockFilter, industry: listContext === 'all' ? stockFilter.industry : 'all' };
}
function stockTable(id, standalone = false) {
  listContext = id;
  const scope = companyScope();
  const title = scope === 'all' ? '全部公司' : name(scope);
  const heading = standalone ? `<h1>${E(title)}</h1>` : `<h2>${E(title)}</h2>`;
  return `<section class="company-browser">
    <div class="company-heading">${heading}<span id="companyCount" aria-live="polite"></span><span class="spacer"></span>
      <div class="company-search">${I('search')}<input class="input" id="stockSearch" placeholder="搜索公司或代码" value="${E(stockFilter.q)}" aria-label="搜索股票">${ib('x','clearCompanySearch','清除搜索',stockFilter.q ? '' : 'hidden')}</div>
      ${ib('filter','companyStatusMenu','筛选研究状态','aria-pressed="'+(stockFilter.status !== 'all')+'"')}
      ${ib('more','companyMenu','公司列表操作')}
    </div>
    <div id="companyActiveFilter"></div>
    <div id="stockResults">${store.native ? '<div class="company-loading">正在读取公司…</div>' : stockResults(id)}</div>
  </section>`;
}
function stockResults(context) {
  const matches = matchingCompanies(nodes,context,companyFilter());
  stockPage = Math.min(stockPage,Math.max(0,Math.ceil(matches.length/stockPageSize)-1));
  return companyRows(matches.slice(stockPage*stockPageSize,(stockPage+1)*stockPageSize),matches.length);
}
function companyRows(visibleCompanies, total) {
  if (!total) {
    const filtered = stockFilter.q.trim() || stockFilter.status !== 'all';
    const title = filtered ? '没有符合条件的公司' : '该行业暂无公司';
    const action = filtered ? btn('清除搜索和状态','resetFilters','','plain') : btn('查看全部公司','industryList:all','','plain');
    return `<div class="company-empty"><h3>${title}</h3>${action}</div>`;
  }
  const pages = Math.ceil(total/stockPageSize);
  const rows = visibleCompanies.map(node => `<tr class="company-row" data-node-id="${E(node.id)}" data-company-row="${E(node.id)}" tabindex="0" aria-label="打开 ${E(node.title)}">
    <td><button class="company-name" data-action="go:${E(node.id)}">${E(node.title)}${collections.dots(node.id)}</button><div class="mono muted">${E(node.code)}</div></td>
    <td class="company-industry-cell">${E(name(node.industry))}</td>
    <td class="company-products" title="${E(node.props.products || '')}">${E(node.props.products || '—')}</td><td>${statusText(node)}</td>
  </tr>`).join('');
  const pagination = pages > 1 ? `<div class="company-pagination">${btn('上一页','stockPage:previous','left','plain',stockPage === 0 ? 'disabled' : '')}<small>${stockPage+1} / ${pages}</small>${btn('下一页','stockPage:next','right','plain',stockPage+1 >= pages ? 'disabled' : '')}</div>` : '';
  return `<div class="company-table"><table><thead><tr><th>公司 / 代码</th><th>行业</th><th>主营方向</th><th>研究状态</th></tr></thead><tbody>${rows}</tbody></table></div>${pagination}`;
}
function updateCompanyControls(total) {
  const count = $('companyCount');
  if (!count) {
    return;
  }
  count.textContent = total + ' 家公司';
  $('companyActiveFilter').innerHTML = stockFilter.status === 'all' ? '' : btn(stockFilter.status+' ×','companyStatus:all','','company-filter-chip');
  $('page').querySelector('[data-action="companyStatusMenu"]').setAttribute('aria-pressed',String(stockFilter.status !== 'all'));
  $('page').querySelector('[data-action="clearCompanySearch"]').hidden = !stockFilter.q;
}
function renderAllStocks() {
  return stockTable('all',true);
}

function renderCompany(node) {
  const header = head(node)
    + subTabs([['overview','研究总览'],['properties','研究属性'],['relations','关联知识'],['sources','参考资料'],['history','历史']]);
  if (sub === 'properties') {
    return header + propertiesView(node);
  }
  if (sub === 'relations') {
    return header + relationView(node);
  }
  if (sub === 'sources') {
    return header + sourcesView(node);
  }
  if (sub === 'history') {
    return header + historyView(node);
  }
  return header+companyOverview(node);
}
function companyOverview(node) {
  const peers = stocksIn(node.industry).filter(company => company.id !== node.id);
  const research = related(node).filter(page => page.type !== 'company' && page.type !== 'source' && getModule(page.id) !== 'sources');
  const sources = related(node).filter(page => page.type === 'source' || getModule(page.id) === 'sources');
  const body = node.body ? '<div class="doc">'+md(node.body, true)+'</div>' : empty('尚未开展研究','','edit','撰写研究正文');
  const framework = attrs.slice(0,6).map(([key,label]) => `<div class="company-research-field"><h3>${E(label)}</h3><div>${node.props[key] ? E(node.props[key]) : '<span class="muted">待补充</span>'}</div></div>`).join('');
  const industry = get(node.industry);
  const industryLink = industry && !industry.deleted ? btn(industry.title,'go:'+industry.id,'','link-btn') : '<span>未分类</span>';
  return `<div class="company-overview industry-columns"><div class="industry-main">
    <section class="section company-research"><div class="section-head"><h2>公司研究</h2><span class="spacer"></span>${btn('编辑正文','edit','edit','plain')}</div>${body}</section>
    <section class="section company-framework"><div class="section-head"><h2>研究框架</h2><span class="spacer"></span>${btn('全部研究属性','sub:properties','right','plain')}</div><div class="company-research-fields">${framework}</div></section>
    </div><aside class="industry-sidebar">
    <section class="section company-information"><div class="section-head"><h2>基础信息</h2></div><div class="panel pad">
      <div class="prop-row"><span class="muted">代码</span><span class="mono">${E(node.code)}</span></div>
      <div class="prop-row"><span class="muted">市场</span><span>${E(node.exchange)} · ${E(node.board)}</span></div>
      <div class="prop-row"><span class="muted">所属行业</span>${industryLink}</div>
      <div class="prop-row"><span class="muted">研究状态</span>${statusText(node)}</div>
      ${node.masterSource ? '<div class="prop-row"><span class="muted">名单来源</span><span>'+E(node.masterSource)+'</span></div>' : ''}
      ${node.masterAsOf ? '<div class="prop-row"><span class="muted">名单日期</span><span>'+E(node.masterAsOf)+'</span></div>' : ''}</div></section>
    <section class="section company-peers"><div class="section-head"><h2>同行企业</h2><span class="spacer"></span></div>
      ${peers.length ? '<div class="panel">'+peers.slice(0,5).map(company => companyRow(company)).join('')+'</div>' : '<div class="industry-empty">暂无同行企业</div>'}</section>
    <section class="section company-related"><div class="section-head"><h2>关联研究</h2><span class="spacer"></span>${btn('添加','addRelation','plus','plain')}</div>
      ${research.length ? '<div class="panel">'+research.slice(0,5).map(page => nodeRow(page,false)).join('')+'</div>' : '<div class="industry-empty">暂无关联研究</div>'}</section>
    <section class="section company-sources"><div class="section-head"><h2>参考资料</h2><span class="spacer"></span>${btn('全部','sub:sources','right','plain')}</div>
      ${sources.length ? '<div class="panel">'+sources.slice(0,5).map(page => nodeRow(page,false)).join('')+'</div>' : '<div class="industry-empty">暂无参考资料</div>'}</section>
    </aside></div>`;
}

function propertiesView(n){return `<div class="section-head"><h2>研究属性</h2><span class="spacer"></span>${btn('新增属性定义','newAttr','plus')}</div><div class="field-grid">${allAttrs().map(([key,label,desc])=>`<div class="panel pad"><label class="form-label" title="${E(desc)}" for="attr_${E(key)}">${E(label)}</label><textarea id="attr_${E(key)}" data-prop="${E(key)}" placeholder="待补充">${E(n.props[key]||'')}</textarea></div>`).join('')}</div><div class="row" style="margin-top:16px"><span class="spacer"></span>${btn('保存属性','saveProps','save','btn primary')}</div>`}
function related(node) {
  return references.related(node, all());
}
function relationView(node) {
  const relatedNodes = related(node);
  return `<div class="section-head"><h2>引用与关联</h2><span class="spacer"></span>${btn('添加关联','addRelation','plus')}</div>`
    + (relatedNodes.length ? '<div class="panel">' + relatedNodes.map(candidate => {
      const outgoing = references.outgoing(node).has(candidate.id);
      const incoming = references.outgoing(candidate).has(node.id);
      let label = '手动关联';
      if (outgoing && incoming) {
        label = '相互引用';
      } else if (outgoing) {
        label = '正文引用';
      } else if (incoming) {
        label = '引用了本页';
      }
      return `<div class="row relation-row"><div class="spacer">${nodeRow(candidate,false)}</div><small>${label}</small>${node.relations.includes(candidate.id) ? ib('x','removeRelation:'+candidate.id,'移除手动关联') : ''}</div>`;
    }).join('') + '</div>' : empty('暂无引用或关联', '在正文插入知识链接，或手动关联已有页面。'));
}

function sourcesView(n){let r=related(n).filter(c=>getModule(c.id)==='sources'||c.type==='source');return `<div class="section-head"><h2>参考资料</h2><span class="spacer"></span>${btn('关联已有资料','addRelation','link')}</div>${r.length?`<div class="panel">${r.map(c=>nodeRow(c,false)).join('')}</div>`:empty('尚无关联资料','本原型支持通过知识链接关联资料页面；PDF 附件管理将在正式版实现。','addRelation','关联知识')}`}
function historyView(n){return `<div class="section-head"><h2>修改历史</h2><span class="spacer"></span></div>${n.history?.length?`<div class="panel">${n.history.map((r,i)=>`<div class="list-row"><span class="symbol">V${n.history.length-i}</span><div class="spacer"><strong>${E(r.reason)}</strong><div class="muted">${E(new Date(r.at).toLocaleString('zh-CN'))}</div></div>${btn('查看','revision:'+i,'history','plain')}${btn('恢复','restore:'+i,'','btn')}</div>`).join('')}</div>`:empty('暂无历史版本','修改并保存页面后，将记录修改前的内容。')}`}

function exercisePanel() {
  return '<section class="section" id="exercisePanel"><div class="section-head"><h2>PaperDesk · 相关练习</h2><button class="btn plain" data-refresh>刷新</button></div><div class="section-text" data-exercises></div></section>';
}

function renderArticle(node) {
  const tabs = [['overview','正文'],['children','子页面'],['relations','关联知识'],['sources','参考资料'],['history','历史']];
  if (node.type === 'chain') {
    tabs.splice(1,0,['chain','产业结构']);
  }
  if (store.paperdeskQuestions) tabs.splice(-1, 0, ['exercises', '相关练习']);
  const header = head(node)+subTabs(tabs);
  if (isTerm(node) && dictionaryNavigation()) {
    return renderTerm(node);
  }
  if (sub === 'exercises') return header + exercisePanel();
  if (sub === 'chain' && node.type === 'chain') {
    return header+chainView(node);
  }
  if (sub === 'relations') {
    return header+relationView(node);
  }
  if (sub === 'sources') {
    return header+sourcesView(node);
  }
  if (sub === 'history') {
    return header+historyView(node);
  }
  const pages = children(node.id);
  if (sub === 'children') {
    return header+(pages.length ? '<div class="panel">'+pages.map(page => nodeRow(page)).join('')+'</div>' : empty('暂无子页面','','new','新增子页面'));
  }
  const content = node.body ? '<div class="doc">'+md(node.body, true)+'</div>' : empty('等待积累知识','','edit','开始编辑');
  const directory = pages.length ? '<section class="section"><div class="section-head"><h2>下属研究主题</h2>'+btn('新增','new','plus','plain')+'</div><div class="panel">'+pages.map(page => nodeRow(page)).join('')+'</div></section>' : '';
  return header+'<section class="section">'+content+'</section>'+directory+(node.type === 'chain' ? chainView(node) : '');
}
function recordTermVisit(id) {
  dictionaryRecent = [id, ...dictionaryRecent.filter(previous => previous !== id)].slice(0, 15);
  scheduleSessionSave();
}
function dictionaryRow(node, entry = null) {
  const aliases = termAliases(node).join(' · ');
  const title = entry?.isAlias
    ? `<strong>${E(entry.label)}</strong><span class="dictionary-alias-target">→ ${E(node.title)}</span>`
    : `<strong>${E(node.title)}</strong>${aliases ? `<small>${E(aliases)}</small>` : ''}`;
  const definition = renderKnowledgePreview({ props: node.props }, 180, reference => knowledgeIndex.resolve(reference));
  return `<button class="dictionary-row" data-action="go:${E(node.id)}" data-node-id="${E(node.id)}">
    <div class="spacer"><span class="dictionary-row-title" title="${E(node.title + (aliases ? ' · ' + aliases : ''))}">${title}${collections.dots(node.id)}</span><div class="dictionary-definition markdown-preview">${definition}</div></div>
    ${node.props.term_domain ? `<span class="tag">${E(node.props.term_domain)}</span>` : ''}${fav.has(node.id) ? I('star') : ''}
  </button>`;
}
function dictionaryTerms() {
  const terms = dictionaryModel.search(dictionaryQuery, dictionaryDomain);
  if (dictionaryView === 'favorites') {
    return terms.filter(node => fav.has(node.id));
  }
  if (dictionaryView === 'recent') {
    const matches = new Set(terms.map(node => node.id));
    return dictionaryRecent.filter(id => matches.has(id)).map(get);
  }
  return terms;
}
function dictionaryRows(pages, key) {
  const limit = dictionaryLimits.get(key) || 60;
  return pages.slice(0, limit).map(node => dictionaryRow(node)).join('')
    + (pages.length > limit ? btn('显示更多','dictionaryMore:'+key,'','plain') : '');
}
function dictionaryResults(terms, groups) {
  if (!terms.length) {
    const emptyLabels = { all:'还没有词条', favorites:'还没有收藏的词条', recent:'还没有查看过词条' };
    return `<div class="dictionary-empty">${dictionaryQuery || dictionaryDomain ? '没有匹配的词条' : emptyLabels[dictionaryView]}</div>`;
  }
  if (dictionaryQuery.trim() || dictionaryView === 'recent') {
    return dictionaryRows(terms, 'results');
  }
  return dictionaryList.markup(groups, dictionaryLimits);
}
function dictionaryAlphabet(groups) {
  if (!dictionaryAlphabetVisible()) {
    return '';
  }
  const letters = new Set(groups.map(group => group.letter));
  return dictionaryLetters.map(letter => `<button data-action="dictionaryLetter:${letter}" aria-label="跳到 ${letter}" ${letters.has(letter) ? '' : 'disabled'}>${letter}</button>`).join('');
}
function renderDictionaryResults() {
  const scroll = $('scroll').scrollTop;
  const terms = dictionaryTerms();
  const groups = dictionaryAlphabetVisible() ? dictionaryModel.groups(terms) : [];
  dictionaryList.disconnect();
  $('dictionaryResults').innerHTML = dictionaryResults(terms, groups);
  dictionaryList.mount();
  $('dictionaryAlphabet').innerHTML = dictionaryAlphabet(groups);
  $('dictionaryAlphabet').hidden = !dictionaryAlphabetVisible();
  $('dictionaryCount').textContent = terms.length + ' 个词条';
  for (const button of $('dictionaryViews').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.action === 'dictionaryView:'+dictionaryView));
  }
  $('scroll').scrollTop = scroll;
  updateDictionaryLetter();
}
function dictionaryAlphabetVisible() {
  return !dictionaryQuery.trim() && dictionaryView !== 'recent';
}
function resetDictionaryResults() {
  dictionaryLimits.clear();
  $('scroll').scrollTop = 0;
  renderDictionaryResults();
}
function jumpDictionaryLetter(letter) {
  dictionaryList.ensure(letter);
  const heading = $('dictionary-group-'+letter);
  if (!heading) {
    return;
  }
  const controls = $('dictionaryControls');
  const scroll = $('scroll');
  const targetTop = scroll.getBoundingClientRect().top + controls.getBoundingClientRect().height + 12;
  scroll.scrollTop += heading.getBoundingClientRect().top - targetTop;
  heading.focus({ preventScroll: true });
  updateDictionaryLetter();
}
function updateDictionaryLetter() {
  if (current !== 'dictionary' || !$('dictionaryAlphabet')) {
    return;
  }
  const headings = [...$('dictionaryResults').querySelectorAll('[data-dictionary-letter]')];
  const top = $('dictionaryControls').getBoundingClientRect().bottom + 16;
  let dictionaryLetter = headings[0]?.dataset.dictionaryLetter || '';
  for (const heading of headings) {
    if (heading.getBoundingClientRect().top <= top) {
      dictionaryLetter = heading.dataset.dictionaryLetter;
    }
  }
  const scroll = $('scroll');
  if (headings.length && scroll.scrollTop > 0 && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2) {
    dictionaryLetter = headings.at(-1).dataset.dictionaryLetter;
  }
  for (const button of $('dictionaryAlphabet').querySelectorAll('button')) {
    const active = String(button.dataset.action === 'dictionaryLetter:'+dictionaryLetter);
    if (button.getAttribute('aria-current') !== active) {
      button.setAttribute('aria-current', active);
    }
  }
}
function scheduleDictionaryLetterUpdate() {
  if (dictionaryScrollFrame !== null) {
    return;
  }
  dictionaryScrollFrame = requestAnimationFrame(() => {
    dictionaryScrollFrame = null;
    updateDictionaryLetter();
  });
}
function dictionaryDomainControls() {
  const domains = dictionaryModel.domains();
  const rows = [];
  const selectedPath = dictionaryDomain ? dictionaryDomain.split(' / ') : [];
  let parent = '';
  for (let depth = 0; depth <= selectedPath.length; depth += 1) {
    const choices = domains.choices(parent);
    if (!choices.length) {
      break;
    }
    const allLabel = parent ? '全部分支' : '全部领域';
    const allButton = `<button data-action="dictionaryDomain:${E(parent)}" aria-pressed="${dictionaryDomain === parent}">${allLabel}</button>`;
    const buttons = choices.map(choice => {
      const selected = dictionaryDomain === choice.value || dictionaryDomain.startsWith(choice.value + ' / ');
      return `<button data-action="dictionaryDomain:${E(choice.value)}" aria-pressed="${selected}">${E(choice.label)}</button>`;
    }).join('');
    rows.push(`<div class="dictionary-domain-row" role="group" aria-label="${E(parent || '全部领域')}">${allButton}${buttons}</div>`);
    parent = selectedPath.slice(0, depth + 1).join(' / ');
  }
  return rows.join('');
}

function renderDictionary() {
  cancelDictionaryPreparation?.();
  cancelDictionaryPreparation = null;
  if (!dictionaryModel.domains().has(dictionaryDomain)) {
    dictionaryDomain = '';
  }
  const terms = dictionaryTerms();
  const groups = dictionaryAlphabetVisible() ? dictionaryModel.groups(terms) : [];
  return `<div class="page-head"><h1>词典</h1>${btn('新建词条','newTerm','plus','btn primary')}</div>
    <div class="dictionary-controls" id="dictionaryControls">
      <div class="dictionary-search"><input class="input" id="dictionaryQuery" placeholder="搜索词条、别名或释义" aria-label="搜索词条" value="${E(dictionaryQuery)}"></div>
      <div id="dictionaryDomain" class="dictionary-domains" role="group" aria-label="词条领域">${dictionaryDomainControls()}</div>
      <div class="dictionary-toolbar"><div class="dictionary-views" id="dictionaryViews" role="group" aria-label="词条范围">${[['all','全部'],['favorites','收藏'],['recent','最近']].map(([view,label]) => `<button data-action="dictionaryView:${view}" aria-pressed="${dictionaryView === view}">${label}</button>`).join('')}</div><small id="dictionaryCount">${terms.length} 个词条</small></div>
      <nav class="dictionary-alphabet" id="dictionaryAlphabet" aria-label="词典字母导航" ${dictionaryAlphabetVisible() ? '' : 'hidden'}>${dictionaryAlphabet(groups)}</nav>
    </div>
    <div id="dictionaryResults">${dictionaryResults(terms, groups)}</div>`;
}
function renderTerm(node) {
  const tabs = [['overview','释义'],['relations','关联知识'],['history','历史']];
  if (store.paperdeskQuestions) tabs.splice(-1, 0, ['exercises', '相关练习']);
  const header = head(node) + subTabs(tabs);
  if (sub === 'exercises') return header + exercisePanel();
  if (sub === 'relations') {
    return header + relationView(node);
  }
  if (sub === 'history') {
    return header + historyView(node);
  }
  const aliases = termAliases(node).map(alias => `<span class="tag">${E(alias)}</span>`).join('');
  const linked = node.relations.map(get).filter(page => page && !page.deleted);
  return header + `<section class="term-introduction">
    <div class="row wrap">${node.props.term_domain ? `<span class="tag accent">${E(node.props.term_domain)}</span>` : ''}${aliases}<span class="spacer"></span>${btn('编辑词条信息','termInfo:'+node.id,'info','plain')}</div>
    ${node.props.term_definition ? `<div class="term-definition markdown-preview">${md(node.props.term_definition)}</div>` : ''}</section>
    ${node.body ? `<article class="doc">${md(node.body,true)}</article>` : `<div class="dictionary-empty">${btn('补充详细说明','edit','edit','plain')}</div>`}
    <section class="section term-related"><div class="section-head"><h2>关联条目</h2>${btn('添加关联','addRelation','plus','plain')}</div>${linked.map(page => nodeRow(page,false)).join('')}</section>`;
}
function openTermDialog(id = null, title = '', origin = null) {
  const node = id ? get(id) : null;
  termDialog = { id, origin };
  const domains = [...new Set(['金融','行业技术','投资方法', ...all().filter(isTerm).map(page => page.props.term_domain).filter(Boolean)])];
  termPopover.close();
  modalType = 'term';
  modal(node ? '编辑词条信息' : '新建词条', `<div class="form-field"><label class="form-label" for="termTitle">名称</label><input class="input" id="termTitle" value="${E(node?.title || title)}" autocomplete="off"></div>
    <div class="form-field"><label class="form-label" for="termAliases">别名 / 缩写</label><input class="input" id="termAliases" value="${E(node ? termAliases(node).join('，') : '')}" placeholder="用逗号分隔" autocomplete="off"></div>
    <div class="form-field"><label class="form-label" for="termDefinition">简释</label><textarea class="input term-definition-input" id="termDefinition" rows="3" placeholder="用一两句话解释">${E(node?.props.term_definition || '')}</textarea></div>
    <details><summary>领域</summary><input class="input" id="termDomain" aria-label="词条领域" list="termDomains" value="${E(node?.props.term_domain || '')}" placeholder="可选"><datalist id="termDomains">${domains.map(domain => `<option value="${E(domain)}">`).join('')}</datalist></details>`, btn('取消','closeModal') + btn('保存词条','saveTerm','save','btn primary'), '#termTitle');
}
async function saveTermDialog() {
  const title = $('termTitle').value.trim();
  if (!title) {
    toast('请输入词条名称');
    return;
  }
  const properties = termProperties({
    aliases: $('termAliases').value,
    definition: $('termDefinition').value,
    domain: $('termDomain').value,
  });
  const { id, origin } = termDialog;
  await autosave.flush();
  if (id) {
    await hydrateHistory(id);
  }
  const previous = id ? structuredClone(get(id)) : null;
  const identifier = id || uid();
  if (previous) {
    const node = get(id);
    snapshot(node,'修改词条信息');
    node.title = title;
    Object.assign(node.props,properties);
  } else {
    const sourcePage = get(origin?.sourceId);
    nodes[identifier] = {
      id: identifier,
      title,
      type: 'article',
      parent: null,
      body: '',
      status: '待研究',
      tags: [],
      props: properties,
      relations: sourcePage && !sourcePage.deleted ? [sourcePage.id] : [],
      history: [],
    };
  }
  try {
    await persist([identifier]);
  } catch (error) {
    if (previous) {
      nodes[identifier] = previous;
    } else {
      delete nodes[identifier];
    }
    invalidateKnowledge([identifier]);
    throw error;
  }
  closeModal();
  termDialog = null;
  recordTermVisit(identifier);
  if (origin) {
    termPopover.show(title, origin.bounds, origin.sourceId, identifier);
  } else if (identifier === current) {
    render();
  } else {
    await go(identifier);
  }
}

function themeSettings() {
  return `<div class="list-row theme-settings">
    <div class="row">${I('sun')}<div><strong>主题色</strong></div></div>
    <div class="theme-controls">
      <input type="color" id="themeColorPicker" value="${E(themeColor)}" aria-label="选择主题色">
      <input class="input theme-hex" id="themeColorHex" value="${E(themeColor)}" maxlength="7" spellcheck="false" aria-label="主题色色值" placeholder="#176e68">
      ${btn('应用', 'applyThemeColor')}${btn('恢复默认', 'resetThemeColor', '', 'plain')}
    </div>
    <div class="theme-presets" role="group" aria-label="预设主题色">
      ${themePresets.map(([color, label]) => `<button class="theme-preset" data-action="themeColor:${color}" aria-label="${label}" aria-pressed="${themeColor === color}" title="${label}" style="--swatch:${color}"><span></span>${label}</button>`).join('')}
    </div>
  </div>`;
}

function changeThemeColor(color) {
  if (!isThemeColor(color)) {
    toast('请输入 # 开头的六位 HEX 色值，例如 #7c3aed');
    return;
  }
  themeColor = color.toLowerCase();
  setTheme();
  persist([]);
  if (current === 'settings') {
    renderPage();
  }
}

function highlightSettings() {
  const selected = highlightThemes[highlightSettingsMode];
  const highlightColor = selected.background;
  const highlightTextColor = selected.text;
  const palette = highlightPalette(highlightColor, highlightTextColor);
  const textColor = palette['--highlight-ink'];
  return `<div class="list-row theme-settings">
    <strong>Markdown 高亮</strong>
    <div class="seg" role="group" aria-label="高亮主题">
      ${['light', 'dark'].map(mode => `<button data-action="highlightTheme:${mode}" aria-pressed="${highlightSettingsMode === mode}" class="${highlightSettingsMode === mode ? 'active' : ''}">${mode === 'light' ? '浅色主题' : '深色主题'}</button>`).join('')}
    </div>
    <div class="theme-controls">
      <label for="highlightColorPicker">背景</label>
      <input type="color" id="highlightColorPicker" value="${E(highlightColor)}" aria-label="选择高亮颜色">
      <input class="input theme-hex" id="highlightColorHex" value="${E(highlightColor)}" maxlength="7" spellcheck="false" aria-label="高亮色色值" placeholder="${DEFAULT_HIGHLIGHT_COLOR}">
      ${btn('应用', 'applyHighlightColor')}${btn('恢复默认', 'resetHighlightColor', '', 'plain')}
    </div>
    <div class="theme-controls">
      <label for="highlightTextColorPicker">文字</label>
      <input type="color" id="highlightTextColorPicker" value="${E(textColor)}" aria-label="选择高亮文字颜色">
      <input class="input theme-hex" id="highlightTextColorHex" value="${E(textColor)}" maxlength="7" spellcheck="false" aria-label="高亮文字色值">
      ${btn('应用', 'applyHighlightTextColor')}${btn('自动', 'autoHighlightTextColor', '', 'plain', `aria-pressed="${highlightTextColor === 'auto'}"`)}
      <mark id="highlightPreview" class="md-highlight" style="--highlight-bg:${E(highlightColor)};--highlight-ink:${E(textColor)}">高亮预览</mark>
    </div>
  </div>`;
}

function changeHighlightColor(color) {
  if (!isThemeColor(color)) {
    toast('请输入 # 开头的六位 HEX 色值，例如 #ffe082');
    return;
  }
  highlightThemes[highlightSettingsMode].background = color.toLowerCase();
  setTheme();
  persist([]);
  if (current === 'settings') {
    renderPage();
  }
}

function changeHighlightTextColor(color) {
  if (color !== 'auto' && !isThemeColor(color)) {
    toast('请输入 # 开头的六位 HEX 色值，例如 #1e293b');
    return;
  }
  highlightThemes[highlightSettingsMode].text = color === 'auto' ? 'auto' : color.toLowerCase();
  setTheme();
  persist([]);
  if (current === 'settings') {
    renderPage();
  }
}

function settingsRow(title, hint, actions) {
  const warning = title === '恢复初始状态' ? `<div class="muted">${hint}</div>` : '';
  return `<div class="list-row"><div class="spacer"><strong>${title}</strong>${warning}</div>${actions}</div>`;
}
function zoomControls() {
  return `<div class="row ui-zoom-controls" role="group" aria-label="界面缩放">
    ${btn('−', 'uiZoom:out', '', 'btn', uiZoom <= MIN_UI_ZOOM ? 'disabled aria-label="缩小界面"' : 'aria-label="缩小界面"')}
    <output id="uiZoomValue" aria-live="polite">${uiZoom}%</output>
    ${btn('＋', 'uiZoom:in', '', 'btn', uiZoom >= MAX_UI_ZOOM ? 'disabled aria-label="放大界面"' : 'aria-label="放大界面"')}
    ${btn('重置', 'uiZoom:reset', '', 'plain')}
  </div>`;
}

function changeUiZoom(action) {
  zoomUpdate = zoomUpdate.then(async () => {
    const next = nextUiZoom(uiZoom, action);
    if (next === uiZoom) {
      return;
    }
    await applyUiZoom(next, store);
    uiZoom = next;
    const controls = $('page').querySelector('.ui-zoom-controls');
    if (controls) {
      controls.outerHTML = zoomControls();
    }
  }).catch(error => toast('界面缩放操作未完成：' + String(error)));
  return zoomUpdate;
}

async function compareHealthPages(id, target, section) {
  if (!get(id) || get(id).deleted || !get(target) || get(target).deleted) {
    throw new Error('页面已移除，请重新扫描');
  }
  if (sidePane.editingId) {
    throw new Error('请先结束右栏编辑再对照');
  }
  await go(id, { navigationSection: termNavigationSection(get(id), 'dictionary'), sub: 'overview' });
  if (current === id) {
    await openKnowledgeLink(target, section, 'side');
  }
}

function previewHealthEdit(reviews, key) {
  const entry = reviews.verify(key);
  openWritePreview({
    context: entry.context, content: entry.replacement, reason: entry.reason,
    escape: E, icon: I, getNode: get, bodyFor: aiBodyFor, pages: all, toast,
    markdown: text => renderMarkdown(text, name => knowledgeIndex.resolve(name), { interactive: false }),
    async applyWrite(write) {
      await applyAiWrite({ ...write, verify: () => reviews.verify(key) });
      reviews.discard(key);
    },
  });
}

async function openHealthIssue(issue) {
  const page = get(issue.id);
  if (!page || page.deleted) {
    toast('页面已移除，请重新扫描');
    return;
  }
  const relation = issue.field === '手动关联';
  await go(issue.id, {
    navigationSection: termNavigationSection(page, 'dictionary'),
    sub: relation ? 'relations' : 'overview',
    query: issue.field === '正文' ? issue.query : '',
    sourcePosition: issue.offset,
  });
  if (current === issue.id && ['词条信息', '简释'].includes(issue.field)) {
    const target = $('page').querySelector('.term-introduction');
    target?.scrollIntoView({ block: 'center' });
    target?.animate([{ opacity: 0.45 }, { opacity: 1 }], 600);
  }
}

function renderSettings() {
  if (sub === 'health') {
    return healthPanel.html();
  }
  const health = settingsRow('知识库健康检查', '正文、公式、链接、词典、来源与结构', btn('打开检查中心', 'sub:health', 'checkcircle'));
  const appearance = settingsRow('外观','纯黑模式和主题色',btn(dark ? '切换浅色' : '切换深色','themeToggle',dark ? 'sun' : 'moon')) + themeSettings() + highlightSettings();
  const zoom = settingsRow('界面缩放', '', zoomControls());
  const tabs = settingsRow('<label for="tabLimit">标签页上限</label>','',`<input class="input tab-limit-input" id="tabLimit" type="number" min="1" step="1" value="${tabLimit}" aria-label="最大打开标签页数量">`);
  const formulas = settingsRow('数学公式','⌘M 进入公式，缩写自动展开，Tab 切换填写位置',btn('自定义缩写','formulaSettings','edit'));
  const backup = store.native ? settingsRow('数据库备份','保存完整知识库，恢复前自动保留当前数据',
    btn('创建备份','databaseBackup','save') + btn('恢复备份','databaseRestore','import') + btn('打开位置','openBackups','folder')) : '';
  const data = settingsRow('导入文件','Markdown、公司名单 CSV 或 JSON 备份',btn('选择文件','import','import'));
  const library = settingsRow('目录','选择需要显示的知识目录',btn('管理目录','manageLibrary','folder'))
    + settingsRow('回收站','找回已移除的页面',btn('打开回收站','go:trash','trash'));
  const api = store.native ? settingsRow('MCP / 程序接口','',btn('连接信息','apiInfo','link')) : '';
  const advanced = api + settingsRow('JSON 兼容备份','供旧版本迁移和外部处理使用',btn('导出 JSON','backup','export'))
    + settingsRow('研究属性','用于公司研究',btn('新增属性','newAttr','plus'))
    + settingsRow('恢复初始状态','先备份当前知识库，再恢复预置框架',btn('重置','reset','trash','btn danger'));
  return `<div class="page-head"><h1>设置与数据管理</h1></div><section class="section panel">${appearance}${zoom}${tabs}${formulas}</section><section class="section"><h2>数据管理</h2><div class="panel">${health}${backup}${data}${library}</div></section><details class="section"><summary>高级选项</summary><div class="panel">${advanced}</div></details>`;
}

function renderCollection(kind){let data=kind==='favorites'?[...fav].map(get).filter(n=>n&&!n.deleted):kind==='recent'?recent.map(get).filter(n=>n&&!n.deleted):Object.values(nodes).filter(n=>n.deleted);return `<div class="crumb">工作空间 ${I('right')} ${activeTitle()}</div><div class="page-head"><h1>${activeTitle()}</h1></div>${data.length?`<div class="panel">${data.map(n=>kind==='trash'?`<div class="list-row">${I('file')}<div class="spacer">${E(n.title)}</div>${btn('恢复','undelete:'+n.id,'history')}</div>`:nodeRow(n,false)).join('')}</div>`:empty('暂无内容',kind==='favorites'?'可在任意知识页面点击星标收藏。':kind==='trash'?'没有已删除的页面。':'浏览过的知识页面会显示在这里。')}`}
function editorView(node) {
  const modes = [['live','实时'],['source','源码']];
  return `<div class="editor-toolbar" role="toolbar" aria-label="编辑工具" data-window-drag>
    <span class="editor-title" data-node-id="${E(node.id)}" title="${E(node.title)}">${E(node.title)}</span>
    <span class="editor-save-status" aria-live="polite"></span>
    <span class="spacer"></span>
    ${formattingToolbar(ib)}
    <div class="seg editor-modes" role="group" aria-label="编辑模式">${modes.map(([mode,label]) => `<button data-action="editorMode:${mode}" aria-pressed="${edit.mode === mode}" class="${edit.mode === mode ? 'active' : ''}">${label}</button>`).join('')}</div>
    ${isTerm(node) ? ib('info','termInfo:'+node.id,'编辑词条信息') : ''}
    ${ib('split','openSide:'+node.id,'在右栏打开')}
    ${ib('save','saveEdit','保存（⌘S）')}
    ${ib('focus','toggleFocus',focusMode ? '退出专注模式（Esc）' : '专注模式','aria-pressed="'+focusMode+'"')}
    ${ib('book','cancelEdit','阅读模式')}
    ${ib('more','pageMenu','页面操作')}
    </div><div id="markdownEditor" class="markdown-editor"></div>`;
}
function applyEditorLayout() {
  $('app').classList.toggle('native', store.native === true);
  $('app').classList.toggle('home-mode', homeVisible);
  $('homeScreen').hidden = !homeVisible;
  const focused = focusMode && !homeVisible && (sideFocusMode ? !!sidePane?.id : !!get(current) && (edit || sub === 'overview'));
  $('app').classList.toggle('focus-mode', !!focused);
  $('app').classList.toggle('side-focus-mode', !!focused && sideFocusMode);
  const toggle = $('page').querySelector('[data-action="toggleFocus"]');
  toggle?.setAttribute('aria-pressed', String(focusMode));
  if (toggle) {
    toggle.title = focusMode ? '退出专注模式（Esc）' : '专注模式';
    toggle.setAttribute('aria-label', toggle.title);
  }
}

function columnsButton() {
  return ib('columns', 'toggleColumns', readingColumns ? '正文单栏排版' : '正文双栏排版', `aria-pressed="${readingColumns}"`);
}

function readingView(node) {
  return `<div class="reading-toolbar" data-window-drag><h1>${E(node.title)}</h1><span class="spacer" data-window-drag></span>
    <details class="reading-outline"><summary title="正文大纲">${I('tree')}</summary><nav id="readingOutline" aria-label="正文大纲"></nav></details>
    ${isTerm(node) ? ib('info','termInfo:'+node.id,'编辑词条信息') : ''}${columnsButton()}${ib('split','openSide:'+node.id,'在右栏打开')}${ib('edit','edit','编辑')}${ib('focus','toggleFocus','退出专注模式（Esc）')}${ib('more','pageMenu','页面操作')}
    </div><article class="doc reading-document">${md(node.body, true)}</article>`;
}
function renderReadingOutline() {
  const outline = $('readingOutline');
  if (!outline) {
    return;
  }
  const headings = [...$('page').querySelectorAll('.reading-document h1,.reading-document h2,.reading-document h3,.reading-document h4,.reading-document h5,.reading-document h6')];
  outline.innerHTML = headings.map((heading,index) => `<button data-action="readingHeading:${index}" style="--level:${Number(heading.tagName.slice(1))-1}">${E(heading.textContent)}</button>`).join('');
  outline.parentElement.hidden = headings.length === 0;
}
function readingPosition(context = readingContext()) {
  const blocks = [...context.page.querySelectorAll('.doc > *')];
  const top = context.scroll.getBoundingClientRect().top + 50;
  const index = blocks.findIndex(block => block.getBoundingClientRect().bottom > top);
  return index < 0 ? null : { index, top: blocks[index].getBoundingClientRect().top };
}
function restoreReadingPosition(position, context = readingContext()) {
  const block = context.page.querySelectorAll('.doc > *')[position?.index];
  if (block) {
    context.scroll.scrollTop += block.getBoundingClientRect().top - position.top;
  }
}

let releaseExercises;
function renderPage() {
  releaseExercises?.();
  releaseExercises = null;
  dictionaryList.disconnect();
  const node = get(current);
  const page = $('page');
  page.classList.toggle('reading-columns', readingColumns && !edit);
  page.classList.toggle('company-page', current === 'allstocks' || sub === 'stocks');
  page.classList.toggle('is-editing', !!edit && !!node);
  page.classList.toggle('is-reading', !edit && !!node && focusMode && sub === 'overview');
  applyEditorLayout();
  if (edit && node && markdownEditor && page.dataset.editingId === node.id) {
    const title = page.querySelector('.editor-title');
    title.textContent = node.title;
    title.setAttribute('title', node.title);
    return;
  }
  markdownEditor?.destroy();
  markdownEditor = null;
  delete page.dataset.editingId;
  page.classList.toggle('wide', current === 'companyLibrary' || current === 'allstocks' || sub === 'stocks');
  if (edit && node) {
    page.innerHTML = editorView(node);
    page.dataset.editingId = node.id;
    markdownEditor = mountMarkdownEditor($('markdownEditor'), {
      markdown: edit.draft,
      mode: edit.mode,
      getFormulaSnippets: () => formulaSnippets,
      getLinkNodes: () => nodes,
      saveImage: file => store.saveImage(file),
      onEditorError: error => toast('编辑操作未完成：' + String(error)),
      openFlowchart: editFlowchartDialog,
      onChange(markdown) {
        edit.draft = markdown;
        scheduleInspector();
        autosave.schedule();
        renderStatus();
      },
      resolveLink(reference) {
        return knowledgeIndex.resolve(reference);
      },
      onOpenLink(id, section) {
        void openKnowledgeLink(id, section).catch(error => toast(String(error)));
      },
    });
    return;
  }
  if (node && focusMode && sub === 'overview') {
    page.innerHTML = readingView(node);
    renderReadingOutline();
    return;
  }
  let html;
  if (current === 'home') {
    html = '';
  } else if (current === 'library') {
    html = renderLibrary();
  } else if (current === 'companyLibrary') {
    html = renderCompanyLibrary();
  } else if (current === 'allstocks') {
    html = renderAllStocks();
  } else if (current === 'dictionary') {
    html = renderDictionary();
  } else if (current === 'settings') {
    html = renderSettings();
  } else if (['favorites', 'recent', 'trash'].includes(current)) {
    html = current === 'favorites' ? collections.page() : renderCollection(current);
  } else if (node?.type === 'module') {
    html = renderModule(node);
  } else if (node?.type === 'industry') {
    html = renderIndustry(node);
  } else if (node?.type === 'company') {
    html = renderCompany(node);
  } else {
    html = node ? renderArticle(node) : renderHome();
  }
  page.innerHTML = html;
  if (sub === 'exercises' && $('exercisePanel') && node) {
    releaseExercises = mountExercises($('exercisePanel'), node.id, store, E, toast);
  }
  if (current === 'settings' && sub === 'health') {
    healthPanel.mount();
  }
  if (current === 'dictionary') {
    dictionaryList.mount();
  }
  if ($('stockResults')) {
    if (store.native) {
      void renderStockOnly();
    } else {
      updateCompanyControls(matchingCompanies(nodes,listContext,companyFilter()).length);
    }
  }
}
function scheduleInspector() {
  if (!inspectorOpen) {
    return;
  }
  clearTimeout(inspectorTimer);
  inspectorTimer = setTimeout(renderInspector, 200);
}

function jumpOutline(pane, position) {
  const context = readingContext(pane);
  if (context.editing) {
    const editor = pane === 'side' ? sidePane : markdownEditor;
    editor.revealPosition(position);
    return;
  }
  const selector = `.doc :is(h1,h2,h3,h4,h5,h6)[data-md-block-from="${position}"]`;
  let heading = context.page.querySelector(selector);
  if (!heading && pane === 'main') {
    sub = 'overview';
    renderPage();
    renderReadingOutline();
    heading = context.page.querySelector(selector);
  }
  if (heading) {
    heading.scrollIntoView({ block: 'start', inline: 'nearest' });
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  }
}

function renderInspector() {
  $('inspector').classList.toggle('hide', !inspectorOpen);
  if (!inspectorOpen) {
    $('inspector').replaceChildren();
    return;
  }
  const pane = activePane === 'side' && sidePane.id ? 'side' : 'main';
  const context = readingContext(pane);
  const node = context.node;
  let body = node?.body;
  if (context.editing) {
    body = pane === 'side' ? sidePane.body : edit.draft;
  }
  const header = '<div class="inspect-head"><strong>知识检查器</strong><span class="spacer"></span></div>';
  if (!node) {
    $('inspector').innerHTML = header + '<div class="inspect-body"><small>选择知识页面后查看属性。</small></div>';
    return;
  }
  const headings = documentOutline(body);
  const minimumLevel = Math.min(...headings.map(heading => heading.level));
  const outline = headings.map(heading => `<button class="outline-entry" data-action="outlineHeading:${pane}:${heading.from}" style="--outline-level:${heading.level - minimumLevel}" title="跳转到 ${E(heading.title)}">${E(heading.title)}</button>`).join('');
  const links = related(node).map(page => `<div style="margin:7px 0">
    <button class="link-btn" data-action="go:${E(page.id)}">${I('link')} ${E(page.title)}</button></div>`).join('');
  const historyTotal = (node.historyTotal || 0) + node.history.length;
  $('inspector').innerHTML = header + `<div class="inspect-body">
    <div><h3>页面属性</h3>
      <div class="prop-row"><span class="muted">类型</span><span>${E(typeTitle(node))}</span></div>
      <div class="prop-row"><span class="muted">状态</span><span>${E(node.status)}</span></div>
      <div class="prop-row"><span class="muted">正文</span><span>${body.length} 字符</span></div>
      <div class="prop-row"><span class="muted">历史</span><span>${historyTotal} 个检查点</span></div>
      <div class="prop-row"><span class="muted">标识</span><span class="mono truncate" title="${E(node.id)}">${E(node.id)}</span></div>
      <div style="margin-top:10px">${btn('修改研究状态','pageMeta:'+node.id,'edit','btn')}</div>
    </div>
    <div><h3>正文大纲</h3><nav class="inspector-outline" aria-label="正文大纲">${outline || '<small>暂无标题</small>'}</nav></div>
    <div><h3>双向链接</h3>${links || '<small>暂无关联</small>'}</div>
  </div>`;
}

function renderStatus() {
  let status = '已保存';
  const waiting = autosave.pending || (edit && edit.draft !== get(current).body) || sidePane?.dirty || hasUnsavedProperties();
  if (saveError) {
    status = btn('保存失败 · 重试','retrySave','','plain');
  } else if (saving) {
    status = '正在保存…';
  } else if (waiting) {
    status = '等待自动保存…';
  } else if (edit) {
    status = '已保存';
  }
  const node = get(current);
  const count = node ? (edit ? edit.draft : node.body).length + ' 字符' : '';
  const compactStatus = !!edit && focusMode && !homeVisible;
  $('statusbar').innerHTML = `<span>${count}</span><span class="spacer"></span><span class="row">${compactStatus || (homeVisible && saveError) ? '' : status}</span>`;
  const editorStatus = $('page').querySelector('.editor-save-status');
  const sideStatus = $('sidePane').querySelector('.side-save-status');
  if (sideStatus) {
    sideStatus.innerHTML = focusMode && !homeVisible && sidePane.editingId ? status : '';
  }
  const homeStatus = $('homeSaveStatus');
  if (homeStatus) {
    homeStatus.innerHTML = saveError && homeVisible ? status : '';
  }
  if (editorStatus) {
    editorStatus.innerHTML = compactStatus ? status : '';
  }
}

function render() {
  importRefresh.cancel();
  termPopover.close();
  setTheme();
  renderTop();
  renderNav();
  renderTree();
  renderTabs();
  renderPage();
  sidePane.render();
  renderHomeScreen();
  renderInspector();
  renderStatus();
}
function modal(title, body, footer = '', focusSelector = 'input:not([type=checkbox]),textarea') {
  contextMenu.close();
  $('modalRoot').innerHTML = `<div class="modal-backdrop" data-backdrop="true"><section class="modal" role="dialog" aria-modal="true" aria-label="${E(title)}"><div class="modal-head"><h2>${E(title)}</h2>${ib('x','closeModal','关闭')}</div><div class="modal-body">${body}</div>${footer ? '<div class="modal-footer">'+footer+'</div>' : ''}</section></div>`;
  setTimeout(() => {
    $('modalRoot').querySelector(focusSelector)?.focus();
  },20);
}
function editFlowchartDialog(graph, onSave) {
  openFlowchartDialog({ modal, root: $('modalRoot'), iconButton: ib, button: btn, graph, onSave, close: closeModal });
  modalType = 'flowchart';
}
function closeModal() {
  if (['chainEditor','chainLinks'].includes(modalType)) {
    chainDraft = null;
  }
  $('modalRoot').innerHTML = '';
  modalType = '';
  if (pendingConfirmation) {
    const resolve = pendingConfirmation;
    pendingConfirmation = null;
    resolve(false);
  }
}

function confirmAction(message) {
  return new Promise(resolve => {
    pendingConfirmation = resolve;
    modal('确认操作', `<p>${E(message)}</p>`,
      btn('取消', 'closeModal') + btn('确认', 'confirmAction', '', 'btn primary'));
  });
}

function showCloseBlocked() {
  if (hasUnsavedChain()) {
    renderChainEditor();
    toast('请先保存产业链修改，再退出应用。');
    return;
  }
  if (pendingConfirmation) {
    return;
  }
  modal('尚有未保存修改', '<p>请先保存正文或属性，或重试失败的写入，再退出应用。也可以先导出知识库备份。</p>', btn('继续编辑', 'closeModal'));
}
function chooseSidePage() {
  modalType = 'sidePage';
  modal('选择右栏文档', '<input class="input" id="sidePageQuery" placeholder="搜索标题、代码或正文"><div id="sidePageResults"></div>');
  sidePageResults('');
}
function sidePageResults(query) {
  const matches = query.trim()
    ? pageSearch.search(all(), query.trim()).map(match => match.node)
    : [...new Set([current, ...recent])].map(get).filter(node => node && !node.deleted);
  $('sidePageResults').innerHTML = matches.slice(0, 40).map(node => `<button class="search-hit" data-action="openSide:${E(node.id)}">${I(pageIcon(node))}<span class="spacer">${E(node.title)}</span><small>${E(typeTitle(node))}</small></button>`).join('');
}

const searchFields = { all: '全部', title: '标题与别名', body: '正文', terms: '词条' };
let searchField = 'all';
let searchRoot = null;
let searchLocal = false;
let searchSelection = 0;

function searchModule(id) {
  const root = get(getModule(id));
  return root?.type === 'module' ? root : null;
}

function searchOpen() {
  modalType = 'search';
  searchField = 'all';
  searchLocal = false;
  searchRoot = homeVisible ? null : searchModule(current);
  modal('全局搜索', `
    <input class="input" id="globalSearch" placeholder="搜索名称、别名、代码或正文，空格分隔多个关键词" autocomplete="off">
    <div class="search-filters" id="searchFilters"></div>
    <div id="searchHits"></div>`);
  searchResults('');
}

function renderSearchFilters() {
  const filters = Object.entries(searchFields).map(([field, title]) =>
    `<button class="plain" data-action="searchField:${field}" aria-pressed="${field === searchField}">${title}</button>`);
  if (searchRoot) {
    filters.push(`<button class="plain" data-action="searchLocal" aria-pressed="${searchLocal}">仅${E(searchRoot.title)}</button>`);
  }
  $('searchFilters').innerHTML = filters.join('');
}

function matchesSearchRoot(node) {
  return pageSearch.belongsTo(node, searchRoot, getModule, dictionaryModel.domains());
}

function searchRow({ node, excerpt }, index) {
  const path = pathFor(node.id).slice(0, -1).map(parent => parent.title).join(' / ');
  const location = path || node.props.term_domain || '';
  const code = node.code ? `<span class="mono muted">${E(node.code)}</span>` : '';
  const snippet = excerpt ? `<div class="search-excerpt">${highlightText(excerpt, searchQuery)}</div>` : '';
  const badge = isTerm(node) ? '<span class="hit-type">词条</span>' : '';
  return `<button class="search-hit" data-action="searchGo:${E(node.id)}" aria-current="${index === searchSelection}">
    ${I(pageIcon(node))}<div class="spacer">
      <strong>${highlightText(node.title, searchQuery)} ${code}</strong>
      <div class="meta">${E(location)}</div>${snippet}
    </div>${badge}</button>`;
}

function selectSearchHit(direction) {
  const rows = $('searchHits').querySelectorAll('.search-hit');
  if (!rows.length) {
    return;
  }
  if (direction > 0 && searchSelection === rows.length - 1 && $('searchHits').querySelector('[data-action="searchMore"]')) {
    searchResults(searchQuery, true);
    return;
  }
  rows[searchSelection].setAttribute('aria-current', 'false');
  searchSelection = Math.max(0, Math.min(rows.length - 1, searchSelection + direction));
  rows[searchSelection].setAttribute('aria-current', 'true');
  rows[searchSelection].scrollIntoView({ block: 'nearest' });
}
let searchQuery = '';
let searchLimit = 30;
function highlightText(value, query) {
  let position = 0;
  let html = '';
  for (const match of searchMatchRanges(value, query)) {
    html += E(value.slice(position, match.from)) + '<mark>' + E(value.slice(match.from, match.to)) + '</mark>';
    position = match.to;
  }
  return html + E(value.slice(position));
}
function searchResults(query, more = false) {
  searchQuery = query.trim();
  const previousLimit = searchLimit;
  searchLimit = more ? searchLimit + 30 : 30;
  renderSearchFilters();
  if (!more) {
    $('searchHits').scrollTop = 0;
  }
  let visible;
  let total;
  if (searchQuery) {
    const result = pageSearch.first(all(), searchQuery, {
      field: searchField,
      root: searchRoot,
      getModule,
      localOnly: searchLocal,
    }, searchLimit);
    visible = result.rows;
    total = result.total;
  } else {
    const matches = recent.map(get).filter(node => node && !node.deleted)
      .filter(node => searchField !== 'terms' || isTerm(node))
      .filter(node => !searchLocal || matchesSearchRoot(node))
      .map(node => ({ node, excerpt: '' }));
    visible = matches.slice(0, searchLimit);
    total = matches.length;
  }
  searchSelection = more ? Math.max(0, Math.min(previousLimit, visible.length - 1)) : 0;
  const count = searchQuery ? total + ' 个结果' : '最近浏览';
  $('searchHits').innerHTML = `<div class="micro search-count">${count}<span>↑ ↓ 选择　↵ 打开</span></div>`
    + visible.map(searchRow).join('')
    + (total > searchLimit ? btn('显示更多结果', 'searchMore', 'down', 'plain') : '')
    + (total ? '' : '<div class="empty">没有找到匹配内容</div>');
  if (more) {
    $('globalSearch').focus({ preventScroll: true });
    $('searchHits').querySelector('.search-hit[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }
}
const searchLocator = createSearchLocator();
let searchNavigation = 0;
function highlightSearch(query, field, sourcePosition) {
  const page = get(current);
  // 同一句在文中重复时优先使用提问时的位置，正文变化后重新查找。
  const anchored = Number.isInteger(sourcePosition) && page.body.startsWith(query, sourcePosition);
  const position = anchored ? sourcePosition : pageSearch.search([page], query, { field })[0]?.position ?? -1;
  searchLocator.locate($('page'), query, position);
}

let pendingImport=null;
async function openImport() {
  if (!(await finishEdit())) return;
  renderPage();
  modalType = 'import';
  modal('导入文件', `<button class="empty" style="width:100%;cursor:pointer" data-action="chooseFile">${I('import')}<h3>选择文件</h3><small>Markdown · CSV · JSON</small></button>`);
}

function openNew(parentId = null) {
  modalType = 'new';
  const node = get(current);
  let parent = parentId || 'personal';
  if (!parentId && node && node.type !== 'company') {
    parent = node.id;
  } else if (!parentId && current === 'companyLibrary' && get(companyFolder)) {
    parent = companyFolder;
  }
  const locations = all().filter(candidate => !['company','comparison'].includes(candidate.type));
  modal('新建页面', `<div class="form-field"><label class="form-label" for="newTitle">标题</label><input class="input" id="newTitle" placeholder="写下一个研究问题"></div><details><summary>位置与类型</summary><div class="form-field"><label class="form-label" for="newParent">目录</label><select id="newParent">${locations.map(candidate => `<option value="${candidate.id}" ${candidate.id === parent ? 'selected' : ''}>${E(pathFor(candidate.id).map(item => item.title).join(' / '))}</option>`).join('')}</select></div><label class="form-label" for="newType">页面类型</label><select id="newType">${['article','industry','chain','theme','note','source'].map(type => `<option value="${type}">${typeName[type]}</option>`).join('')}</select></details>`,btn('取消','closeModal') + btn('创建页面','confirmNew','plus','btn primary'));
}

function openDirectory(parentId = null) {
  modalType = 'directory';
  let parent = parentId;
  if (!parent && get(current) && get(current).type !== 'company') {
    parent = current;
  }
  if (parent === 'root') {
    parent = null;
  }
  const locations = all().filter(node => !['company','comparison'].includes(node.type));
  modal('新建目录',`<div class="form-field"><label class="form-label" for="directoryTitle">名称</label><input class="input" id="directoryTitle" autocomplete="off" placeholder="目录名称"></div><label class="form-label" for="directoryParent">位置</label><select id="directoryParent" aria-label="上级目录"><option value="" ${parent === null ? 'selected' : ''}>资料库（顶层）</option>${locations.map(node => `<option value="${E(node.id)}" ${node.id === parent ? 'selected' : ''}>${E(pathFor(node.id).map(entry => entry.title).join(' / '))}</option>`).join('')}</select>`,btn('取消','closeModal')+btn('创建目录','saveDirectory','folder','btn primary'));
}

async function saveDirectory() {
  if (directorySaving) {
    return;
  }
  const title = $('directoryTitle').value.trim();
  if (!title) {
    throw new Error('请输入目录名称');
  }
  directorySaving = true;
  try {
    await autosave.flush();
    const id = uid();
    const parent = $('directoryParent').value || null;
    const previousArchived = new Set(archivedModules);
    nodes[id] = {
      id,
      title,
      parent,
      type:'module',
      custom:true,
      body:'',
      status:'待研究',
      tags:[],
      props:{},
      relations:[],
      history:[],
    };
    if (parent) {
      archivedModules.delete(getModule(parent));
    }
    try {
      await persist([id]);
    } catch (error) {
      delete nodes[id];
      archivedModules = previousArchived;
      throw error;
    }
    closeModal();
    await go(id);
  } finally {
    directorySaving = false;
  }
}

function metaOpen(id = current) {
  const node = get(id);
  if (!node) {
    return;
  }
  if (isTerm(node)) {
    openTermDialog(node.id);
    return;
  }
  modal('页面信息', `<div class="form-field"><label class="form-label">标题</label><input class="input" id="metaTitle" value="${E(node.title)}"></div>
    <div class="form-field"><label class="form-label">研究状态</label><select id="metaStatus">${statuses.map(status => `<option ${node.status === status ? 'selected' : ''}>${status}</option>`).join('')}</select></div>
    <div class="form-field"><label class="form-label">标签（以逗号分隔）</label><input class="input" id="metaTags" value="${E(node.tags.join(', '))}"></div>`, btn('取消','closeModal') + btn('保存','saveMeta:'+node.id,'save','btn primary'));
}
function addRelation() {
  modalType = 'relation';
  modal('关联知识页面', '<input class="input" id="relationQuery" placeholder="搜索知识页面"><div id="relationResults" style="max-height:45vh;overflow:auto;margin-top:10px"></div>');
  relationResults('');
}
function linkResults(query) {
  const candidates = query ? pageSearch.search(all(),query).map(hit => hit.node) : all();
  $('linkResults').innerHTML = candidates.filter(node => node.id !== current).slice(0,30)
    .map(node => `<button class="search-hit" data-action="confirmLink:${node.id}">${I(pageIcon(node))}<span class="spacer">${E(node.title)}</span><small>${E(typeTitle(node))}</small></button>`).join('') || '<div class="empty">无匹配知识</div>';
}
function relationResults(query) {
  const node = get(current);
  const candidates = query ? pageSearch.search(all(),query).map(hit => hit.node) : all();
  $('relationResults').innerHTML = candidates.filter(candidate => candidate.id !== current && !node.relations.includes(candidate.id)).slice(0,25)
    .map(candidate => `<button class="search-hit" data-action="confirmRelation:${candidate.id}">${I(pageIcon(candidate))}<span class="spacer">${E(candidate.title)}</span><small>${E(typeTitle(candidate))}</small></button>`).join('') || '<div class="empty">无匹配知识</div>';
}
function newAttr(){modal('新增研究属性',`<div class="form-field"><label class="form-label">字段名称</label><input class="input" id="attrName" placeholder="例如：客户认证"></div><div class="form-field"><label class="form-label">字段含义</label><input class="input" id="attrDesc" placeholder="描述这个属性的研究口径"></div>`,btn('取消','closeModal')+btn('新增','confirmAttr','plus','btn primary'))}
function hasUnsavedProperties() {
  const node = get(current);
  return [...document.querySelectorAll('[data-prop]')].some(field =>
    field.value.trim() !== (node.props[field.dataset.prop] || ''));
}

function commitPropertyFields() {
  const node = get(current);
  if (!hasUnsavedProperties()) {
    return false;
  }
  if (propertyCheckpoint !== current) {
    snapshot(node, '属性编辑前');
    propertyCheckpoint = current;
  }
  document.querySelectorAll('[data-prop]').forEach(field => {
    node.props[field.dataset.prop] = field.value.trim();
  });
  return true;
}

async function savePendingChanges() {
  await markdownEditor?.flushImages();
  await sidePane?.flushImages();
  if (restoring) {
    return;
  }
  const changedIds = [];
  if (commitPropertyFields()) {
    changedIds.push(current);
  }
  const node = get(current);
  if (edit && edit.draft !== node.body) {
    // 一个连续编辑段只保留一次编辑前内容；⌘S 或结束编辑后开启下一段。
    if (!edit.checkpointCreated) {
      snapshot(node, '正文编辑前');
      edit.checkpointCreated = true;
    }
    node.body = edit.draft;
    if (node.status === '待研究' && node.body.trim()) {
      node.status = '初步研究';
    }
    changedIds.push(node.id);
  }
  const sideChanged = sidePane.commitDraft();
  if (sideChanged) {
    changedIds.push(sideChanged);
  }
  if (changedIds.length || saveError || sessionDirty) {
    await persist([...new Set(changedIds)]);
  } else {
    await pendingSave;
  }
  if (sideChanged === current && !edit) {
    const position = readingPosition();
    renderPage();
    restoreReadingPosition(position);
  }
  sidePane.render();
  // 其他操作可能已提交会话；定时任务清空 pending 后仍需刷新保存提示。
  renderStatus();
}

async function saveProperties() {
  await autosave.flush();
  propertyCheckpoint = null;
  toast('属性已保存');
  renderStatus();
}

async function finishEdit() {
  try {
    await autosave.flush();
    edit = null;
    return true;
  } catch {
    showCloseBlocked();
    return false;
  }
}

function download(file,text,mime='text/plain;charset=utf-8'){store.exportFile(file,text,mime).then(ok=>{if(ok)toast('文件已导出')}).catch(e=>toast('导出失败：'+String(e)))}
const csvCell=x=>{let s=String(x??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};function exportCsv(filename,rows){download(filename,'\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8')}
function exportCurrent() {
  const node = get(current);
  if (node) {
    const filename = node.title.replace(/[\\/:*?"<>|]/g,'_')+'_v1.md';
    download(filename,`# ${node.title}\n\n${node.body}`);
  } else if (current === 'allstocks') {
    exportCompanyList();
  } else {
    toast('请选择一个知识页面进行导出。');
  }
}
async function renderStockOnly() {
  const target = $('stockResults');
  if (!target) {
    return;
  }
  const request = ++stockRequest;
  target.setAttribute('aria-busy','true');
  try {
    let visibleCompanies;
    let total;
    if (store.native) {
      await pendingSave;
      const filter = companyFilter();
      const page = await store.companyPage(filter.q.trim(),filter.industry === 'all' ? null : filter.industry,
        ['all','companies'].includes(listContext) ? null : listContext,filter.status === 'all' ? null : filter.status,
        stockPage*stockPageSize,stockPageSize);
      if (request !== stockRequest || target !== $('stockResults')) {
        return;
      }
      const lastPage = Math.max(0,Math.ceil(page.total/stockPageSize)-1);
      if (stockPage > lastPage) {
        stockPage = lastPage;
        await renderStockOnly();
        return;
      }
      visibleCompanies = page.ids.map(get);
      total = page.total;
    } else {
      const matches = matchingCompanies(nodes,listContext,companyFilter());
      stockPage = Math.min(stockPage,Math.max(0,Math.ceil(matches.length/stockPageSize)-1));
      visibleCompanies = matches.slice(stockPage*stockPageSize,(stockPage+1)*stockPageSize);
      total = matches.length;
    }
    target.innerHTML = companyRows(visibleCompanies,total);
    target.removeAttribute('aria-busy');
    updateCompanyControls(total);
    if (restoreCompanyScroll) {
      $('scroll').scrollTop = companyScroll;
      restoreCompanyScroll = false;
    }
  } catch (error) {
    if (target === $('stockResults')) {
      target.removeAttribute('aria-busy');
      target.textContent = '无法读取公司列表：' + String(error);
    }
  }
}
async function openCompanyScope(industry) {
  await go('allstocks',{
    refresh:true,
    scroll:0,
    list: { filter: { q:'', industry, status:'all' }, page:0 },
  });
}
function refreshCompanyResults() {
  stockPage = 0;
  companyScroll = 0;
  $('scroll').scrollTop = 0;
  void renderStockOnly();
  scheduleSessionSave();
}
function resetFilters() {
  stockFilter.q = '';
  stockFilter.status = 'all';
  $('stockSearch').value = '';
  refreshCompanyResults();
}
function openCompanyMenu(action, items, label) {
  const source = $('page').querySelector('[data-action="'+action+'"]');
  const bounds = source.getBoundingClientRect();
  contextMenu.open(items,bounds.right-220,bounds.bottom+4,source,label);
}
function exportCompanyList() {
  const rows = matchingCompanies(nodes,listContext,companyFilter()).map(node => {
    const industry = pathFor(node.industry).filter(parent => parent.type === 'industry').map(parent => parent.title);
    return [node.code,node.title,node.exchange,node.board,industry[0] || '',industry[1] || '',industry[2] || '',node.masterSource || '',node.masterAsOf || ''];
  });
  exportCsv('stock_master_v1.csv',[
    ['stock_code','stock_name','exchange','board','industry_l1','industry_l2','industry_l3','source','as_of_date'],
    ...rows,
  ]);
}
function pageMenu() {
  const node = get(current);
  if (!node) {
    return;
  }
  const management = isBuiltInModule(node) ? `<button class="list-row" data-action="archiveModule:${node.id}">隐藏此目录</button>`
    : '<button class="list-row" data-action="deletePage">移入回收站</button>';
  const termAction = !['module','company','industry','chain'].includes(node.type) ? `<button class="list-row" data-action="termInfo:${E(node.id)}">${isTerm(node) ? '编辑词条信息' : '设为词条'}</button>` : '';
  modal('页面操作', `<div class="panel">${termAction}<button class="list-row" data-action="collection:assign:${E(node.id)}">设置分类</button><button class="list-row" data-action="pageMeta">修改页面信息</button><button class="list-row" data-action="new">新建子页面</button>${node.type !== 'company' ? '<button class="list-row" data-action="newDirectory:'+E(node.id)+'">新建子目录</button>' : ''}${node.type !== 'company' && !isBuiltInModule(node) ? '<button class="list-row" data-action="movePage">移动页面</button>' : ''}<button class="list-row" data-action="export">导出 Markdown</button><button class="list-row" data-action="sub:history">历史版本</button><button class="list-row" data-action="toggleShortcut:${E(node.id)}">${shortcuts.includes(node.id) ? '取消固定' : '固定到快捷访问'}</button>${management}</div>`);
}

function renameNode(id) {
  const node = get(id);
  if (!node || node.deleted) {
    return;
  }
  modal('重命名', `<label class="form-label" for="nodeName">名称</label><input class="input" id="nodeName" value="${E(node.title)}">`,btn('取消','closeModal') + btn('保存','commitRename:'+id,'save','btn primary'));
}
async function commitRename(id) {
  const node = get(id);
  const title = $('nodeName').value.trim();
  if (!title) {
    toast('名称不能为空');
    return;
  }
  await autosave.flush();
  if (title !== node.title) {
    snapshot(node,'重命名');
    node.title = title;
    await persist([node.id]);
  }
  closeModal();
  render();
}
function movePage(id = current) {
  const node = get(id);
  if (!node || node.type === 'company' || isBuiltInModule(node)) {
    return;
  }
  const targets = all().filter(candidate => !ancestor(candidate.id,id) && !['company','comparison'].includes(candidate.type));
  modal('移动到', `<label class="form-label" for="moveTarget">目录</label><select id="moveTarget">${node.type === 'module' ? '<option value="" '+(node.parent === null ? 'selected' : '')+'>资料库（顶层）</option>' : ''}${targets.map(target => `<option value="${target.id}" ${target.id === node.parent ? 'selected' : ''}>${E(pathFor(target.id).map(parent => parent.title).join(' / '))}</option>`).join('')}</select>`,btn('取消','closeModal')+btn('移动','confirmMove:'+id,'','btn primary'));
}
async function commitMove(id) {
  const node = get(id);
  const parent = $('moveTarget').value || null;
  await autosave.flush();
  if (parent !== node.parent) {
    snapshot(node,'移动页面');
    node.parent = parent;
    archivedModules.delete(getModule(parent));
    if (node.type === 'module' && parent === null) {
      archivedModules.delete(id);
    }
    await persist([node.id]);
  }
  closeModal();
  if (get(current)) {
    module = getModule(current);
  }
  treeRoots = restoreTreeRoots(treeRoots,nodes,openTabs);
  pathFor(id).forEach(parent => expanded.add(parent.id));
  render();
  scheduleSessionSave();
}
async function deleteNode(id) {
  const node = get(id);
  if (!node || node.deleted || isBuiltInModule(node)) {
    return;
  }
  closeModal();
  await autosave.flush();
  if (!(await confirmAction('将“'+node.title+'”及其子页面移入回收站？'))) {
    return;
  }
  const removed = new Set(all().filter(candidate => ancestor(candidate.id,id)).map(candidate => candidate.id));
  for (const identifier of removed) {
    nodes[identifier].deleted = true;
  }
  removeFromWorkspace(node, removed);
  await persist();
  render();
  restoreCompanyPosition();
}

function removeFromWorkspace(node, removed) {
  openTabs = openTabs.filter(identifier => !removed.has(identifier));
  for (const id of removed) {
    delete termSections[id];
  }
  pinnedTabs = new Set([...pinnedTabs].filter(identifier => !removed.has(identifier)));
  treeRoots = restoreTreeRoots(treeRoots,nodes,openTabs);
  if (!validCompanyFolder(companyFolder,nodes)) {
    companyFolder = 'root';
    companyFolderScroll = 0;
  }
  companyExpanded = new Set([...companyExpanded].filter(id => validCompanyFolder(id,nodes)));
  const visibleLocation = location => !removed.has(location.id)
    && (location.id !== 'companyLibrary' || validCompanyFolder(location.folder,nodes));
  backStack = backStack.filter(visibleLocation);
  forwardStack = forwardStack.filter(visibleLocation);
  if (removed.has(stockFilter.industry)) {
    stockFilter.industry = 'all';
  }
  if (removed.has(current)) {
    edit = null;
    const parent = get(node.parent);
    current = parent && !parent.deleted ? parent.id : 'home';
    if (current === 'companies') {
      current = 'companyLibrary';
    }
    homeVisible = homeVisible || current === 'home';
    module = get(current) ? getModule(current) : current;
    if (['allstocks','companyLibrary'].includes(current)) {
      module = 'companies';
    }
    sub = 'overview';
    propertyCheckpoint = null;
    if (current !== 'home' && !openTabs.includes(current)) {
      openTabs.push(current);
    }
  }
}

function importFile(file){if(!file)return;if(file.size>50*1024*1024){toast('文件超过 50 MB');return;}let reader=new FileReader();reader.onload=()=>{let text=String(reader.result||'');if(file.name.toLowerCase().endsWith('.csv')){try{const plan=planStockCSV(text,nodes);pendingImport={kind:'csv',plan};modal('导入股票名单',`<p>共 ${plan.count} 条证券；新增 ${plan.added}，更新 ${plan.updated}。</p><p class="section-text">仅更新基础信息和用户提供的行业路径，原研究正文、属性和版本不覆盖。不会自动删除未出现在名单中的公司。</p>`,btn('取消','closeModal')+btn('确认导入','commitImport','','btn primary'))}catch(e){toast('名单无效：'+e.message)}}else if(file.name.toLowerCase().endsWith('.json')){try{let data=JSON.parse(text);validateSnapshot(data);if(data.format!=='zhiyan-prototype-v1'||!data.nodes||typeof data.nodes!=='object'||Array.isArray(data.nodes))throw Error('bad');for(let n of Object.values(data.nodes)){if(!n||typeof n.id!=='string'||typeof n.title!=='string'||typeof n.body!=='string'||!typeName[n.type]||!Array.isArray(n.tags)||!n.props||typeof n.props!=='object'||!Array.isArray(n.relations)||!Array.isArray(n.history))throw Error('bad')}pendingImport={kind:'json',data};modal('导入本地备份',`<p>文件：${E(file.name)}</p><p class="section-text">包含 ${Object.keys(data.nodes).length} 个知识节点。确认后先备份当前知识库，再替换数据；备份或写入失败时保留当前数据。</p>`,btn('取消','closeModal')+btn('替换当前数据','commitImport','','btn primary'))}catch(e){toast('无法读取：仅支持有效的 JSON 备份。')}}else{pendingImport={kind:'md',text,title:file.name.replace(/\.(md|markdown)$/i,'')};let n=get(current);modal('预览 Markdown 导入',`<div class="form-field"><label class="form-label">页面标题</label><input class="input" id="importTitle" value="${E(pendingImport.title)}"></div><div class="form-field"><label class="form-label">导入方式</label><select id="importMode"><option value="new">在当前目录新建页面</option>${n?'<option value="append">追加到当前页面：'+E(n.title)+'</option>':''}</select></div><div class="doc panel pad" style="max-height:220px;overflow:auto">${md(text.slice(0,3000))}</div>`,btn('取消','closeModal')+btn('确认导入','commitImport','import','btn primary'))}};reader.onerror=()=>toast('文件读取失败');reader.readAsText(file)}
async function commitImport() {
  if (!pendingImport) {
    return;
  }
  const imported = pendingImport;
  const node = get(current);
  if (imported.kind === 'database') {
    await restoreWorkspace(imported.data,imported.token);
  } else if (imported.kind === 'json') {
    await restoreWorkspace(imported.data);
  } else if (imported.kind === 'csv') {
    nodes = imported.plan.nodes;
    await persist();
    closeModal();
    await openCompanyScope('all');
    toast('股票名单已更新');
  } else {
    const title = $('importTitle').value.trim() || imported.title;
    const mode = $('importMode').value;
    if (mode === 'append' && node) {
      snapshot(node,'导入 Markdown');
      node.body += (node.body ? '\n\n' : '')+imported.text;
      if (node.status === '待研究') {
        node.status = '初步研究';
      }
      await persist([node.id]);
      closeModal();
      render();
      toast('已追加 Markdown 研究内容');
    } else {
      let parent = get(module) ? module : 'personal_1';
      if (node && node.type !== 'company') {
        parent = node.id;
      } else if (current === 'companyLibrary' && get(companyFolder)) {
        parent = companyFolder;
      }
      const id = uid();
      nodes[id] = {
        id, title, type:'article', parent, body:imported.text,
        status:'初步研究', tags:[], props:{}, relations:[], history:[],
      };
      await persist([id]);
      closeModal();
      await go(id);
      toast('已导入 Markdown 页面');
    }
  }
  pendingImport = null;
}
function formulaBuiltinCatalog(query = '') {
  const needle = query.trim().toLowerCase();
  return latexSuiteSnippets.filter(rule => `${rule.trigger} ${rule.description || ''} ${rule.replacement || ''}`.toLowerCase().includes(needle)).map(rule => {
    let mode = '公式';
    if (rule.options.includes('t')) {
      mode = '正文';
    } else if (rule.options.includes('n')) {
      mode = '行内公式';
    } else if (rule.options.includes('M')) {
      mode = '独立公式';
    }
    const selected = rule.replacement?.includes('${VISUAL}');
    let operation = rule.options.includes('A') ? '自动' : 'Tab';
    if (selected) {
      operation = '选区';
    }
    return `<details class="formula-builtin-row"><summary><code title="${E(rule.trigger)}">${E(rule.trigger)}</code><small>${mode} · ${operation}</small></summary><pre>${E(rule.transform === 'identity' ? '生成指定阶数的单位矩阵' : rule.replacement)}</pre></details>`;
  }).join('') || '<p class="muted">没有匹配的缩写</p>';
}

function dispatch(actionName) {
  action(actionName).catch(error => toast('操作未完成：' + String(error)));
}
async function action(actionName) {
  if (restoring || apiWriting || treeMoveBusy || collections.busy || (pendingConfirmation && !['confirmAction', 'closeModal'].includes(actionName))) {
    return;
  }
  const separator = actionName.indexOf(':');
  const kind = separator < 0 ? actionName : actionName.slice(0, separator);
  const arg = separator < 0 ? '' : actionName.slice(separator + 1);
  const n = get(current);
  if (['insertHeading','formatText','insertLink'].includes(kind)) {
    $('page').querySelector('.format-menu')?.removeAttribute('open');
  }
  switch (kind) {
case 'toggleAi':
  ai.toggle();
  break;
case 'askAi':
  ai.ask(pendingAiContext || captureAiContext());
  pendingAiContext = null;
  pendingReadingSelection = null;
  window.getSelection().removeAllRanges();
  break;
case 'pageAction':
  await pageAction(arg);
  break;
case 'newTerm':
  openTermDialog();
  break;
case 'collection':
  await collections.action(arg);
  break;
case 'toggleTabPin':
  await toggleTabPin(arg);
  break;
case 'newDirectory':
  openDirectory(arg || null);
  break;
case 'saveDirectory':
  await saveDirectory();
  break;
case 'refreshDiscovery':
  homeDiscovery = dailyDiscovery(nodes,homeDiscovery,{recent,groupFor:getModule,refresh:true});
  renderHomeScreen();
  await persist([]);
  break;
case 'formulaSettings':
  modal('自定义公式缩写',`<details class="formula-builtins"><summary>Latex Suite 内置缩写（${latexSuiteSnippets.length}）</summary><input class="input" id="formulaBuiltinQuery" placeholder="查找内置缩写"><div id="formulaBuiltinList">${formulaBuiltinCatalog()}</div></details><p class="micro">内置缩写默认启用；下方自定义条目覆盖同名缩写。</p><textarea class="input formula-settings-input" id="formulaSnippets" aria-label="公式缩写 JSON" spellcheck="false">${E(JSON.stringify(formulaSnippets,null,2))}</textarea><p class="micro">占位符写作 \${1:内容}；Tab 切换填写位置。</p>`,btn('取消','closeModal')+btn('保存','saveFormulaSettings','save','btn primary'),'#formulaSnippets');
  break;
case 'saveFormulaSettings': {
  const next = JSON.parse($('formulaSnippets').value);
  validateFormulaSnippets(next);
  await autosave.flush();
  const previous = formulaSnippets;
  formulaSnippets = next;
  try {
    await persist([]);
  } catch (error) {
    formulaSnippets = previous;
    throw error;
  }
  closeModal();
  break;
}
case 'insertMath':
  markdownEditor?.insertMath(arg === 'inline');
  break;
case 'termInfo':
  openTermDialog(arg);
  break;
case 'saveTerm':
  if (termSaving) {
    break;
  }
  termSaving = true;
  try {
    await saveTermDialog();
  } finally {
    termSaving = false;
  }
  break;
case 'dictionaryMore':
  dictionaryLimits.set(arg, (dictionaryLimits.get(arg) || 60) + 60);
  if (!dictionaryList.ensure(arg)) {
    renderDictionaryResults();
  }
  updateDictionaryLetter();
  break;
case 'dictionaryDomain':
  dictionaryDomain = arg;
  $('dictionaryDomain').innerHTML = dictionaryDomainControls();
  resetDictionaryResults();
  break;
case 'dictionaryView':
  dictionaryView = arg;
  resetDictionaryResults();
  break;
case 'dictionaryLetter':
  jumpDictionaryLetter(arg);
  break;
case 'lookupSelectedTerm':
  if (pendingTermLookup) {
    const lookup = pendingTermLookup;
    pendingTermLookup = null;
    // 菜单只清理可见预览；查词已消费选区，需同时结束浏览器原生选中。
    contextMenu.close();
    searchLocator.clear();
    pendingReadingSelection = null;
    window.getSelection().removeAllRanges();
    termPopover.show(lookup.text, lookup.bounds, lookup.sourceId);
  }
  break;
case 'chooseSidePage':
  chooseSidePage();
  break;
case 'openSide':
  if (get(arg) && !get(arg).deleted) {
    closeModal();
    await sidePane.open(arg);
  }
  break;
case 'side':
  await sidePane.action(arg);
  renderInspector();
  if (!sidePane.id && sideFocusMode) {
    focusMode = false;
    sideFocusMode = false;
    applyEditorLayout();
  }
  break;
case 'toggleColumns': {
  const position = readingPosition();
  readingColumns = !readingColumns;
  $('page').classList.toggle('reading-columns', readingColumns);
  const toggle = $('page').querySelector('[data-action="toggleColumns"]');
  if (toggle) {
    toggle.outerHTML = columnsButton();
  }
  restoreReadingPosition(position);
  scheduleSessionSave();
  break;
}
case 'confirmAction': {
  const resolve = pendingConfirmation;
  pendingConfirmation = null;
  closeModal();
  resolve?.(true);
  break;
}
case 'databaseBackup': {
  if (!(await finishEdit(true))) break;
  try {
    await pendingSave;
    const backupPath = await store.backup();
    modal('数据库备份已创建', `<p>可通过「恢复备份」选择此 SQLite 文件。</p><p class="section-text">${E(backupPath)}</p>`, btn('关闭','closeModal'));
  } catch (error) {
    toast('备份失败：' + String(error));
  }
  break;
}
case 'databaseRestore': {
  if (!(await finishEdit(true))) break;
  try {
    const preview = await store.previewDatabaseBackup();
    if (!preview) break;
    pendingImport = { kind: 'database', data: preview.state, token: preview.token };
    modal('恢复数据库备份', `<p>备份含 ${Object.keys(preview.state.nodes).length} 个页面。</p><p class="section-text">确认后先备份当前知识库，再恢复所选数据库。</p>`, btn('取消','closeModal') + btn('确认恢复','commitImport','','btn primary'));
  } catch (error) {
    toast('无法读取备份：' + String(error));
  }
  break;
}
case 'stockPage':
  stockPage = Math.max(0,stockPage+(arg === 'next' ? 1 : -1));
  companyScroll = 0;
  $('scroll').scrollTop = 0;
  await renderStockOnly();
  scheduleSessionSave();
  break;
case 'showHome':
  await showHome();
  break;
case 'resumeWorkspace':
  await resumeWorkspace();
  break;
case 'manageLibrary':manageLibrary();break;
case 'manageShortcuts':
  manageShortcuts();
  break;
case 'toggleShortcut':
  await toggleShortcut(arg);
  break;
case 'openBackups':await store.openBackups();break;
case 'archiveModule':await autosave.flush();archivedModules.add(arg);await persist([]);closeModal();render();break;
case 'retrySave':await autosave.flush();break;
case 'go':closeModal();await go(arg);break;
case 'shortcutGo':
  closeModal();
  await go(arg,{treeRoot:get(arg) ? arg : null});
  break;
case 'tabGo':
  closeModal();
  await go(arg,{treeRoot:treeRoots[arg] || null,navigationSection:termSections[arg]});
  break;
case 'searchGo': {
  const query = searchQuery;
  closeModal();
  await go(arg, { query, searchField, navigationSection: termNavigationSection(get(arg)) });
  break;
}
case 'searchField':
  searchField = arg;
  searchResults(searchQuery);
  $('globalSearch').focus();
  break;
case 'searchLocal':
  searchLocal = !searchLocal;
  searchResults(searchQuery);
  $('globalSearch').focus();
  break;
case 'searchMore':searchResults(searchQuery,true);break;
case 'module':
  closeModal();
  await chooseModule(arg);
  break;
case 'toggleNav':navHidden=!navHidden;renderNav();syncPanelControls();scheduleSessionSave();break;
case 'healthView':
  healthPanel.choose(arg);
  break;
case 'toggleTree': {
  if (healthVisible()) {
    healthTreeHidden = !healthTreeHidden;
    renderTree();
    renderPage();
    syncPanelControls();
    break;
  }
  const hidden = !isTreeHidden();
  locatedTreePage = null;
  if (current === 'favorites') {
    if (collections.treeHidden !== hidden) {
      collections.toggleTree();
    }
  } else if (dictionaryNavigation()) {
    dictionaryTreeHidden = hidden;
  } else {
    treeHidden = hidden;
  }
  renderTree();
  syncPanelControls();
  scheduleSessionSave();
  break;
}
case 'toggleInspector':inspectorOpen=!inspectorOpen;renderInspector();syncPanelControls();scheduleSessionSave();break;
case 'applyHighlightTextColor':changeHighlightTextColor($('highlightTextColorHex').value.trim());break;
case 'autoHighlightTextColor':changeHighlightTextColor('auto');break;
case 'uiZoom':await changeUiZoom(arg);break;
case 'themeToggle':
  dark = !dark;
  highlightSettingsMode = dark ? 'dark' : 'light';
  setTheme();
  persist([]);
  renderTop();
  if (current === 'settings') {
    renderPage();
  }
  break;
case 'highlightTheme':
  highlightSettingsMode = arg;
  setTheme();
  renderPage();
  break;
case 'themeColor':
  changeThemeColor(arg);
  break;
case 'applyThemeColor':
  changeThemeColor($('themeColorHex').value.trim());
  break;
case 'resetThemeColor':
  changeThemeColor(DEFAULT_THEME_COLOR);
  break;
case 'apiInfo': {
  const info = await store.apiConnectionInfo();
  const configuration = JSON.stringify({ mcpServers: { zhiyan: { command: 'node', args: [info.scriptPath] } } }, null, 2);
  modal('MCP / 程序接口', `<div class="doc"><p>知研打开时可读取页面、创建目录、批量导入 Markdown、更换或导入图标，并调整资料库中栏目录顺序。支持导入预览、版本检查和历史；默认自动备份，也可先备份一次，再为各批设置 backup: false。</p><pre><code>${E(configuration)}</code></pre><p>本机接口：${E(info.socketPath)}</p></div>`, btn('关闭','closeModal'));
  break;
}
case 'applyHighlightColor':
  changeHighlightColor($('highlightColorHex').value.trim());
  break;
case 'resetHighlightColor':
  changeHighlightColor(DEFAULT_HIGHLIGHT_COLOR);
  break;
case 'expand':expanded.has(arg)?expanded.delete(arg):expanded.add(arg);renderTree();scheduleSessionSave();break;
case 'back':
  await navigateHistory('back');
  break;
case 'forward':
  await navigateHistory('forward');
  break;
case 'closeTab':
  await closeTabs(arg);
  break;
case 'closeTabs': {
  const separator = arg.indexOf(':');
  await closeTabs(arg.slice(separator+1),arg.slice(0,separator));
  break;
}
case 'tabList':
  showTabList();
  break;
case 'sub':
  closeModal();
  if (!(await finishEdit())) {
    break;
  }
  if (sub !== arg && (n?.type === 'industry' || (current === 'settings' && arg === 'health'))) {
    rememberNavigation();
  }
  if (arg === 'history') {
    await hydrateHistory(current);
  }
  sub = arg;
  if (current === 'settings') {
    renderTree();
    syncPanelControls();
  }
  if (arg === 'stocks') {
    stockFilter = { q:'', industry:'all', status:'all' };
    stockPage = 0;
  }
  if (arg !== 'chain') {
    chainLocations.delete(current);
  }
  renderPage();
  $('scroll').scrollTop = 0;
  scheduleSessionSave();
  break;
case 'search':searchOpen();break;
case 'fav':if(n){fav.has(n.id)?fav.delete(n.id):fav.add(n.id);persist([]);renderPage()}break;
case 'new':closeModal();openNew();break;
case 'confirmNew':{let title=$('newTitle').value.trim();if(!title){toast('请输入页面标题');break}let id=uid(),type=$('newType').value,parent=$('newParent').value;archivedModules.delete(getModule(parent));nodes[id]={id,title,type,parent,body:'',status:'待研究',tags:[],props:{},relations:[],history:[],...(type==='industry'?{level:3,custom:true}:{})};persist([id]);closeModal();go(id);toast('已创建知识页面');break}
case 'pageMeta':closeModal();metaOpen(arg || current);break;
case 'saveMeta': {
  const target = get(arg || current);
  const title = $('metaTitle').value.trim();
  if (!title) {
    toast('标题不能为空');
    break;
  }
  snapshot(target, '修改页面信息');
  target.title = title;
  target.status = $('metaStatus').value;
  target.tags = $('metaTags').value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean);
  await persist([target.id]);
  closeModal();
  render();
  toast('页面信息已保存');
  break;
}
case 'pageMenu':pageMenu();break;
case 'treeMenu':
  modal('目录操作', `<div class="panel">
    <button class="list-row" data-action="new">${I('plus')}新建知识</button>
    <button class="list-row" data-action="toggleLibraryTerms">${I('dictionary')}${libraryShowTerms ? '不显示词条' : '显示条目与词条'}</button>
    <button class="list-row" data-action="expandAll">${I('tree')}展开当前目录全部子页</button>
    <button class="list-row" data-action="collapseAll">${I('folder')}折叠全部目录</button>
    <button class="list-row" data-action="manageLibrary">${I('settings')}管理目录</button>
  </div>`);
  break;
case 'toggleLibraryTerms':
  await autosave.flush();
  libraryShowTerms = !libraryShowTerms;
  closeModal();
  renderTree();
  await persist([]);
  break;
case 'expandAll': {
  const root = treeRoots[current];
  for (const node of all()) {
    if (!root || ancestor(node.id,root)) {
      expanded.add(node.id);
    }
  }
  closeModal();
  renderTree();
  scheduleSessionSave();
  break;
}
case 'collapseAll': {
  const root = treeRoots[current];
  if (root) {
    for (const node of all().filter(node => ancestor(node.id,root))) {
      expanded.delete(node.id);
    }
  } else {
    expanded.clear();
  }
  closeModal();
  renderTree();
  scheduleSessionSave();
  break;
}
case 'renameNode':renameNode(arg);break;
case 'commitRename':await commitRename(arg);break;
case 'moveNode':movePage(arg);break;
case 'newChild':openNew(arg);break;
case 'favoriteNode':
  await autosave.flush();
  if (fav.has(arg)) {
    fav.delete(arg);
  } else {
    fav.add(arg);
  }
  await persist([]);
  render();
  break;
case 'movePage':closeModal();movePage();break;
case 'confirmMove':await commitMove(arg||current);break;
case 'deletePage':await deleteNode(current);break;
case 'deleteNode':await deleteNode(arg);break;
case 'undelete':{let p=get(arg);if(p){let ids=Object.values(nodes).filter(x=>ancestor(x.id,arg));ids.forEach(x=>delete x.deleted);let parent=get(p.parent);if(parent?.deleted)p.parent='personal';persist();render();toast('已恢复知识页面')}break}
case 'edit':
  if (n && sidePane.editingId === n.id) {
    sidePane.focus();
    toast('这篇文档正在右栏编辑');
    break;
  }
  if (n) {
    const scrollTop = $('scroll').scrollTop;
    edit = { draft: n.body, mode: 'live', checkpointCreated: false };
    void persist([]);
    renderPage();
    renderStatus();
    markdownEditor.focus();
    requestAnimationFrame(() => { $('scroll').scrollTop = scrollTop; });
  }
  break;
case 'saveEdit':
  if (edit) {
    await autosave.flush();
    edit.checkpointCreated = false;
    await persist([]);
    toast('已保存');
    renderStatus();
  }
  break;
case 'cancelEdit': {
  const scrollTop = $('scroll').scrollTop;
  if (await finishEdit()) {
    render();
    $('scroll').scrollTop = scrollTop;
    await persist([]);
  }
  break;
}
case 'toggleFocus': {
  await autosave.flush();
  const position = readingPosition();
  focusMode = !$('app').classList.contains('focus-mode');
  sideFocusMode = false;
  sub = 'overview';
  if (edit) {
    applyEditorLayout();
  } else {
    renderPage();
    restoreReadingPosition(position);
  }
  scheduleSessionSave();
  renderStatus();
  markdownEditor?.focus();
  break;
}
case 'outlineHeading': {
  const [pane, position] = arg.split(':');
  jumpOutline(pane, Number(position));
  break;
}
case 'readingHeading':
  $('page').querySelectorAll('.reading-document h1,.reading-document h2,.reading-document h3,.reading-document h4,.reading-document h5,.reading-document h6')[Number(arg)].scrollIntoView({ block:'start' });
  $('page').querySelector('.reading-outline').removeAttribute('open');
  break;
case 'editorMode':
  if (edit) {
    edit.mode = arg;
    markdownEditor.setMode(arg);
    scheduleSessionSave();
    document.querySelectorAll('[data-action^="editorMode:"]').forEach(button => {
      const active = button.dataset.action === 'editorMode:' + arg;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }
  break;
case 'insertImage':
  markdownEditor?.chooseImage();
  break;
case 'insertFlowchart':
  await markdownEditor?.editFlowchart();
  break;
case 'insertTable':
  markdownEditor?.insertTable();
  break;
case 'editorUndo':
  markdownEditor?.undo();
  break;
case 'editorRedo':
  markdownEditor?.redo();
  break;
case 'insertLink':
  if (markdownEditor) {
    edit.selection = markdownEditor.getSelection();
    modal('插入内部知识链接', '<input class="input" id="linkQuery" placeholder="搜索知识页面"><div id="linkResults" style="margin-top:10px;max-height:45vh;overflow:auto"></div>');
    linkResults('');
  }
  break;
case 'confirmLink':
  if (edit && get(arg)) {
    const [from, to] = edit.selection;
    markdownEditor.replaceRange(from, to, '[[' + arg + ']]');
    closeModal();
    markdownEditor.focus();
  }
  break;
case 'readingUndo':
  await undoReadingHighlight('undo', arg || 'main');
  break;
case 'readingRedo':
  await undoReadingHighlight('redo', arg || 'main');
  break;
case 'readingHighlight':
  await highlightReadingSelection(arg === 'remove');
  break;
case 'copyReadingSelection': {
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(pendingReadingSelection.range);
  document.execCommand('copy');
  pendingReadingSelection = null;
  break;
}
case 'insertHeading':
  markdownEditor?.toggleHeading();
  break;
case 'formatText':
  markdownEditor?.wrapSelection({ bold: '**', italic: '*', highlight: '==' }[arg]);
  break;
case 'saveProps':
  if (n) {
    await saveProperties();
  }
  break;
case 'newAttr':closeModal();newAttr();break;
case 'confirmAttr':{let t=$('attrName').value.trim(),d=$('attrDesc').value.trim();if(!t||!d){toast('请填写字段名称和含义');break}if(allAttrs().some(x=>x[1]===t)){toast('已有同名属性');break}customAttrs.push([uid(),t,d]);persist([]);closeModal();renderPage();toast('已添加自定义属性');break}
case 'addRelation':closeModal();addRelation();break;
case 'confirmRelation':if(n&&get(arg)){snapshot(n,'新增知识关联');n.relations=[...new Set([...(n.relations||[]),arg])];persist([n.id]);closeModal();render();toast('已建立双向关联')}break;
case 'removeRelation':if(n&&await confirmAction('移除此知识关联？')){snapshot(n,'移除知识关联');n.relations=n.relations.filter(id=>id!==arg);persist([n.id]);render()}break;
case 'revision':
  if (n?.history[Number(arg)]) {
    const revision = n.history[Number(arg)];
    const chain = revision.valueChain ? '<div class="section-head"><h3>当时的产业链</h3></div>'+chainSteps(revision.valueChain) : '';
    modal('历史版本 · '+revision.reason,`<div class="micro">${E(new Date(revision.at).toLocaleString('zh-CN'))}</div><div class="doc" style="margin-top:10px">${md(revision.body)||'<small>空白正文</small>'}</div>${chain}<div class="section-head" style="margin-top:18px"><h3>当时的属性</h3></div>${Object.entries(revision.props).filter(([key]) => key !== 'term_entry').map(([key,value]) => `<div class="prop-row"><span>${E(({term_aliases:'别名 / 缩写',term_definition:'简释',term_domain:'领域'})[key] || allAttrs().find(attribute => attribute[0] === key)?.[1] || key)}</span><span>${E(value)}</span></div>`).join('')}`,btn('关闭','closeModal')+btn('恢复此版本','restore:'+arg,'history','btn primary'));
  }
  break;
case 'restore':
  if (n?.history[Number(arg)] && await confirmAction('恢复正文、标题、状态、属性及已记录的产业链，并保留当前版本？')) {
    const revision = structuredClone(n.history[Number(arg)]);
    snapshot(n,'恢复历史版本');
    Object.assign(n,{body:revision.body,status:revision.status,props:revision.props,title:revision.title});
    if (Object.hasOwn(revision,'valueChain')) {
      if (revision.valueChain === null) {
        delete n.valueChain;
      } else {
        n.valueChain = revision.valueChain;
      }
    }
    await persist([n.id]);
    closeModal();
    render();
    toast('已恢复历史版本');
  }
  break;
case 'editChain':
  await editChain(arg);
  break;
case 'chainEditor':
  renderChainEditor(chainPickerStage);
  break;
case 'chainAdd':
  chainDraft.push({title:'',description:'',links:[]});
  renderChainEditor(chainDraft.length-1);
  break;
case 'chainRemove':
  chainDraft.splice(Number(arg),1);
  renderChainEditor(Math.max(0,Number(arg)-1));
  break;
case 'chainMove': {
  const [index,direction] = arg.split(':');
  const position = Number(index);
  const destination = position+(direction === 'up' ? -1 : 1);
  const [stage] = chainDraft.splice(position,1);
  chainDraft.splice(destination,0,stage);
  renderChainEditor(destination);
  break;
}
case 'chainPick':
  renderChainPicker(Number(arg));
  break;
case 'chainToggle': {
  const links = chainDraft[chainPickerStage].links;
  if (links.includes(arg)) {
    links.splice(links.indexOf(arg),1);
  } else {
    links.push(arg);
  }
  chainResults($('chainQuery').value);
  break;
}
case 'chainUnlink': {
  const [index,identifier] = arg.split(':');
  chainDraft[Number(index)].links = chainDraft[Number(index)].links.filter(id => id !== identifier);
  renderChainEditor(Number(index));
  break;
}
case 'saveChain':
  await saveChain();
  break;
case 'industryList':
  await openCompanyScope(arg);
  break;
case 'companyFolder':
  await go('companyLibrary',{folder:arg});
  break;
case 'companyExpand':
  if (companyExpanded.has(arg)) {
    companyExpanded.delete(arg);
  } else {
    companyExpanded.add(arg);
  }
  renderTree();
  scheduleSessionSave();
  break;
case 'companyStatusMenu':
  openCompanyMenu('companyStatusMenu',['all',...statuses].map(status => ({
    label: status === 'all' ? '全部研究状态' : status,
    action: 'companyStatus:'+status,
    checked: stockFilter.status === status,
  })),'研究状态');
  break;
case 'companyStatus':
  stockFilter.status = arg;
  refreshCompanyResults();
  break;
case 'clearCompanySearch':
  stockFilter.q = '';
  $('stockSearch').value = '';
  refreshCompanyResults();
  $('stockSearch').focus();
  break;
case 'companyMenu':
  openCompanyMenu('companyMenu',[
    { label:'导入公司名单', action:'import' },
    { label:'导出当前名单', action:'exportStocks' },
  ],'公司列表操作');
  break;
case 'resetFilters':resetFilters();break;
case 'exportStocks':
  exportCompanyList();
  break;
case 'export':closeModal();exportCurrent();break;
case 'backup':
  download('investment_knowledge_backup_v1.json', JSON.stringify(await exportWorkspaceSnapshot(), null, 2), 'application/json');
  break;
case 'reset':if(await confirmAction('先备份当前知识库，再恢复初始状态？')){void restoreWorkspace({format:'zhiyan-prototype-v1',nodes:structuredClone(initial),fav:[],customAttrs:[],dark:false});}break;
case 'import':openImport();break;
case 'chooseFile':$('filePicker').click();break;
case 'commitImport':
  await commitImport();
  break;
case 'closeModal':closeModal();break;
}}
function previewHighlight(background, text) {
  const palette = highlightPalette(background, text);
  const preview = $('highlightPreview');
  for (const [property, value] of Object.entries(palette)) {
    preview.style.setProperty(property, value);
  }
  if (highlightSettingsMode === (dark ? 'dark' : 'light')) {
    applyHighlightColor(background, text);
  }
}

function handleThemeControl(event) {
  if (pendingConfirmation || restoring) {
    return;
  }
  const field = event.target;
  if (field.id === 'themeColorPicker') {
    if (event.type === 'input') {
      applyThemeColors(field.value, dark);
      $('themeColorHex').value = field.value;
    } else if (event.type === 'change') {
      changeThemeColor(field.value);
    }
  } else if (field.id === 'themeColorHex' && event.type === 'keydown' && event.key === 'Enter') {
    event.preventDefault();
    changeThemeColor(field.value.trim());
  } else if (field.id === 'highlightColorPicker') {
    if (event.type === 'input') {
      previewHighlight(field.value, highlightThemes[highlightSettingsMode].text);
      $('highlightColorHex').value = field.value;
    } else if (event.type === 'change') {
      changeHighlightColor(field.value);
    }
  } else if (field.id === 'highlightTextColorPicker') {
    if (event.type === 'input') {
      previewHighlight(highlightThemes[highlightSettingsMode].background, field.value);
      $('highlightTextColorHex').value = field.value;
    } else if (event.type === 'change') {
      changeHighlightTextColor(field.value);
    }
  } else if (field.id === 'highlightTextColorHex' && event.type === 'keydown' && event.key === 'Enter') {
    event.preventDefault();
    changeHighlightTextColor(field.value.trim());
  } else if (field.id === 'highlightColorHex' && event.type === 'keydown'  && event.key === 'Enter') {
    event.preventDefault();
    changeHighlightColor(field.value.trim());
  }
}

for (const eventName of ['input', 'change', 'keydown']) {
  document.addEventListener(eventName, handleThemeControl);
}

function closePaneAction() {
  if (homeVisible) {
    return 'resumeWorkspace';
  }
  return activePane === 'side' && sidePane.id ? 'side:close' : 'closeTab:' + current;
}

function trackActivePane(event) {
  const previous = activePane;
  if (event.target.closest('#sidePane')) {
    activePane = 'side';
  } else if (event.target.closest('.primary-pane, #tabs')) {
    activePane = 'main';
  }
  if (previous !== activePane) {
    renderInspector();
  }
}
document.addEventListener('focusin', trackActivePane);
document.addEventListener('pointerdown', event => {
  trackActivePane(event);
  const formatMenu = $('page').querySelector('.format-menu[open],.reading-outline[open]');
  if (formatMenu && !formatMenu.contains(event.target)) {
    formatMenu.removeAttribute('open');
  }
});
document.addEventListener('contextmenu', event => {
  const category = event.target.closest('[data-category-id]');
  if (category && !restoring && !pendingConfirmation && !collections.busy) {
    event.preventDefault();
    const inAssignment = !!category.closest('.category-choices');
    contextMenu.open(collections.contextItems(category.dataset.categoryId, inAssignment), event.clientX, event.clientY, category.querySelector('button, input'), '分类操作', { compact: true });
    return;
  }
  if (restoring || pendingConfirmation || $('modalRoot').children.length) {
    return;
  }
  const tab = event.target.closest('[data-tab-id]');
  if (tab) {
    event.preventDefault();
    contextMenu.open(tabContextItems(tab.dataset.tabId),event.clientX,event.clientY,tab.querySelector('[role="tab"]'),'标签页操作');
    return;
  }
  if (event.target.closest('.cm-editor')) {
    openPageMenu(event);
    return;
  }
  if (openReadingMenu(event)) {
    return;
  }
  const shortcut = event.target.closest('[data-shortcut-id]');
  if (shortcut) {
    event.preventDefault();
    const id = shortcut.dataset.shortcutId;
    contextMenu.open([{ label:'打开', action:'shortcutGo:'+id },{ label:'取消固定', action:'toggleShortcut:'+id }],event.clientX,event.clientY,shortcut.querySelector('.nav-item'),'快捷访问操作',{ compact: true });
    return;
  }
  if (!event.target.closest('[data-node-id]') && openPageMenu(event)) {
    return;
  }
  const row = event.target.closest('[data-node-id], [data-action^="go:"], [data-action^="searchGo:"]');
  if (!row || row.closest('#titlebar')) {
    return;
  }
  const id = row.dataset.nodeId || row.dataset.action.slice(row.dataset.action.indexOf(':')+1);
  if (!get(id) || get(id).deleted) {
    return;
  }
  event.preventDefault();
  contextMenu.open(nodeContextItems(id),event.clientX,event.clientY,row,'条目操作');
});
document.addEventListener('click', async event => {
  const control = event.target.closest('[data-edit-flowchart]');
  if (!control || control.closest('.cm-editor')) {
    return;
  }
  event.preventDefault();
  const position = Number(control.dataset.editFlowchart);
  if (control.closest('#sidePane')) {
    await sidePane.editFlowchart(position);
  } else {
    if (!edit) {
      await action('edit');
    }
    await markdownEditor?.editFlowchart(position);
  }
});

document.addEventListener('auxclick', event => {
  const tab = event.target.closest('[data-tab-id]');
  if (event.button === 1 && tab) {
    event.preventDefault();
    dispatch('closeTab:'+tab.dataset.tabId);
  }
});
document.addEventListener('click', event => {
  const reference = event.target.closest('[data-md-jump], [data-md-back]');
  if (reference) {
    event.preventDefault();
    const document = reference.closest('.doc');
    let target;
    if (reference.dataset.mdJump !== undefined) {
      referenceOrigins.set((reference.closest('#sidePane') ? sidePane.id : current) + ':' + reference.dataset.mdJump, reference.dataset.mdOrigin);
      target = document.querySelector('[data-md-definition="' + reference.dataset.mdJump + '"]');
    } else {
      const origin = referenceOrigins.get((reference.closest('#sidePane') ? sidePane.id : current) + ':' + reference.dataset.mdBack);
      target = document.querySelector('[data-md-origin="' + origin + '"]') || document.querySelector('[data-md-jump="' + reference.dataset.mdBack + '"]');
    }
    document.querySelectorAll('.md-reference-active').forEach(definition => definition.classList.remove('md-reference-active'));
    if (reference.dataset.mdJump !== undefined) {
      target?.classList.add('md-reference-active');
    }
    target?.setAttribute('tabindex', '-1');
    target?.scrollIntoView({ block: 'center' });
    target?.focus({ preventScroll: true });
    target?.classList.remove('md-reference-target');
    requestAnimationFrame(() => target?.classList.add('md-reference-target'));
    return;
  }
  const link = event.target.closest('[data-external-link]');
  if (link) {
    event.preventDefault();
    store.openExternal(link.href).catch(error => toast('无法打开链接：'+String(error)));
    return;
  }
  const knowledgeLink = event.target.closest('[data-knowledge-id][data-knowledge-section]');
  if (knowledgeLink && (knowledgeLink.dataset.action || !knowledgeLink.closest('.cm-editor'))) {
    event.preventDefault();
    void openKnowledgeLink(knowledgeLink.dataset.knowledgeId, knowledgeLink.dataset.knowledgeSection)
      .catch(error => toast('打开小节失败：' + String(error)));
    return;
  }
  const button = event.target.closest('[data-action]');
  if (button && !button.disabled) {
    event.preventDefault();
    dispatch(button.dataset.action);
    return;
  }
  const companyRow = event.target.closest('[data-company-row]');
  if (companyRow && !event.target.closest('input')) {
    dispatch('go:'+companyRow.dataset.companyRow);
  } else if (event.target.dataset.backdrop) {
    closeModal();
  }
});
document.addEventListener('input', event => {
  const field = event.target;
  if (field.dataset.chainTitle !== undefined) {
    chainDraft[Number(field.dataset.chainTitle)].title = field.value;
  } else if (field.dataset.chainDescription !== undefined) {
    chainDraft[Number(field.dataset.chainDescription)].description = field.value;
  } else if (field.id === 'chainQuery') {
    chainResults(field.value);
  } else if (field.id === 'formulaBuiltinQuery') {
    $('formulaBuiltinList').innerHTML = formulaBuiltinCatalog(field.value);
  } else if (field.id === 'treeQuery') {
    treeQuery = field.value;
    const selection = field.selectionStart;
    renderTree();
    $('treeQuery').focus();
    $('treeQuery').setSelectionRange(selection,selection);
  } else if (field.id === 'stockSearch') {
    stockFilter.q = field.value;
    refreshCompanyResults();
  } else if (field.id === 'dictionaryQuery') {
    dictionaryQuery = field.value;
    resetDictionaryResults();
  } else if (field.id === 'collectionQuery') {
    const selection = field.selectionStart;
    collections.search(field.value);
    $('collectionQuery').focus();
    $('collectionQuery').setSelectionRange(selection,selection);
  } else if (field.id === 'sidePageQuery') {
    sidePageResults(field.value);
  } else if (field.id === 'globalSearch') {
    searchResults(field.value);
  } else if (field.id === 'shortcutQuery') {
    shortcutResults(field.value);
  } else if (field.id === 'relationQuery') {
    relationResults(field.value);
  } else if (field.id === 'linkQuery') {
    linkResults(field.value);
  } else if (field.dataset.prop) {
    autosave.schedule();
    renderStatus();
  }
});
document.addEventListener('change', event => {
  const field = event.target;
  if (field.dataset.collectionSelect) {
    collections.select(field.dataset.collectionSelect, field.checked);
    return;
  }
  if (field.id === 'tabLimit') {
    void changeTabLimit(field.value).catch(error => toast('标签设置未保存：'+String(error)));
  } else if (field.dataset.moduleVisible) {
    if (field.checked) {
      archivedModules.delete(field.dataset.moduleVisible);
    } else {
      archivedModules.add(field.dataset.moduleVisible);
    }
    void persist();
    renderTree();
    if (current === 'library') {
      renderPage();
    }
  } else if (field.id === 'filePicker') {
    importFile(field.files[0]);
    field.value = '';
  }
});
document.addEventListener('mousedown', event => {
  if (!store.native || event.button !== 0 || !event.target.closest('[data-window-drag]')) {
    return;
  }
  if (event.target.closest('button,input,summary,details,a')) {
    return;
  }
  const operation = event.detail === 2 ? store.maximizeWindow() : store.dragWindow();
  operation.catch(error => toast('窗口操作失败：'+String(error)));
});
document.addEventListener('keydown', event => {
  const action = zoomShortcut(event);
  if (!action) {
    return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
  void changeUiZoom(action);
}, true);

document.addEventListener('keydown', event => {
  if (pendingConfirmation && event.key !== 'Escape') {
    return;
  }
  if (event.key === 'Escape' && $('modalRoot').children.length) {
    event.preventDefault();
    dispatch(modalType === 'chainLinks' ? 'chainEditor' : 'closeModal');
    return;
  }
  const formatMenu = $('page').querySelector('.format-menu[open],.reading-outline[open]');
  if (event.key === 'Escape' && formatMenu) {
    event.preventDefault();
    formatMenu.removeAttribute('open');
    return;
  }
  if (event.key === 'Escape' && $('app').classList.contains('focus-mode')) {
    event.preventDefault();
    dispatch('toggleFocus');
    return;
  }
  const modifier = event.metaKey || event.ctrlKey;
  const key = event.key.toLowerCase();
  if (modifier && key === 'j' && !$('modalRoot').children.length) {
    event.preventDefault();
    if (event.repeat) {
      return;
    }
    if (ai.opened) {
      ai.toggle();
    } else {
      ai.ask(captureAiContext());
      window.getSelection().removeAllRanges();
    }
    return;
  }
  const creationField = ['newTitle', 'termTitle', 'termAliases', 'directoryTitle'].includes(event.target.id);
  // 中文候选确认不能同时创建页面；229 覆盖 WebKit 的组合输入事件。
  if (event.key === 'Enter' && creationField && !modifier && !event.shiftKey
      && !event.isComposing && event.keyCode !== 229 && !event.repeat) {
    event.preventDefault();
    if (event.target.id === 'directoryTitle') {
      dispatch('saveDirectory');
    } else {
      dispatch(event.target.id === 'newTitle' ? 'confirmNew' : 'saveTerm');
    }
    return;
  }
  if (modifier && ['chainEditor','chainLinks'].includes(modalType)) {
    if (key === 's' && modalType === 'chainEditor') {
      event.preventDefault();
      dispatch('saveChain');
    }
    return;
  }
  const typing = event.target.closest('input, textarea, [contenteditable="true"]');
  const reading = readingContext(activePane);
  if (modifier && !reading.editing && !homeVisible && reading.node && !typing && !$('modalRoot').children.length
      && (key === 'z' || key === 'y')) {
    const direction = event.shiftKey || key === 'y' ? 'redo' : 'undo';
    if (readingHistory.plan(reading.id, reading.node.body, direction)) {
      event.preventDefault();
      dispatch((direction === 'undo' ? 'readingUndo:' : 'readingRedo:') + activePane);
    }
    return;
  }
  if (modifier && key === 'w') {
    if ($('modalRoot').children.length) {
      return;
    }
    event.preventDefault();
    dispatch(closePaneAction());
  } else if (modifier && key === 'k') {
    event.preventDefault();
    if (activePane === 'side' && sidePane.id && !homeVisible) {
      chooseSidePage();
    } else {
      searchOpen();
    }
  } else if (modifier && key === 's' && activePane === 'side' && sidePane.editingId) {
    event.preventDefault();
    dispatch('side:save');
  } else if (modifier && key === 's' && edit) {
    event.preventDefault();
    dispatch('saveEdit');
  } else if (modifier && event.shiftKey && key === 'f' && get(current) && !homeVisible) {
    event.preventDefault();
    dispatch('toggleFocus');
  } else if (modifier && key === 'n') {
    event.preventDefault();
    if (dictionaryNavigation()) {
      openTermDialog();
    } else {
      openNew();
    }
  } else if (modifier && ['1','2','3'].includes(key)) {
    event.preventDefault();
    dispatch({1:'toggleNav',2:'toggleTree',3:'toggleInspector'}[key]);
  } else if (event.key === 'Enter' && event.target.id === 'globalSearch') {
    if (!event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      $('searchHits').querySelector('.search-hit[aria-current="true"]')?.click();
    }
  } else if (event.target.id === 'globalSearch' && ['ArrowDown', 'ArrowUp'].includes(event.key) && !event.isComposing) {
    event.preventDefault();
    selectSearchHit(event.key === 'ArrowDown' ? 1 : -1);
  } else if (event.key === 'Enter' && event.target.id === 'nodeName') {
    event.preventDefault();
    $('modalRoot').querySelector('[data-action^="commitRename:"]')?.click();
  } else if (event.key === 'Enter' && event.target.dataset.companyRow) {
    event.preventDefault();
    dispatch('go:'+event.target.dataset.companyRow);
  }
});
window.addEventListener('beforeunload', event => {
  if (restoring || saving || saveError || hasUnsavedProperties() || hasUnsavedChain() || sidePane?.dirty || (edit && edit.draft !== get(current)?.body)) {
    event.preventDefault();
    event.returnValue = '';
  }
});
const termPopover = createTermPopover({
  getPage: get,
  pagePath: id => pathFor(id).slice(0, -1).map(page => page.title).join(' / ') || '资料库',
  pages: all,
  open(id, section, pane) {
    void openKnowledgeLink(id, section, pane).catch(error => toast('打开页面失败：' + String(error)));
  },
  create: (title, sourceId, bounds) => openTermDialog(null, title, { sourceId, bounds }),
  onVisit: recordTermVisit,
});
const collections = createColorCollections({
  initial: persisted,
  escape: E,
  icon: I,
  button: btn,
  pages: all,
  isFavorite: id => fav.has(id),
  createId: uid,
  flush: () => autosave.flush(),
  persist: () => persist([]),
  modal,
  closeModal,
  refresh: render,
  refreshPage: renderPage,
  onSessionChange: scheduleSessionSave,
});
enableTreeDragging($('tree'), {
  canStart: () => !treeMoveBusy && !collections.busy && !restoring && !apiWriting && !treeQuery,
  reorderOnly: () => current === 'favorites' && !locatedTreePage,
  canDrop: (source, target, position) => current === 'favorites' && !locatedTreePage
    ? collections.canMove(source, target) : !!treeDestination(nodes, source, target, position),
  onStart: () => contextMenu.close(),
  move: (source, target, position) => current === 'favorites' && !locatedTreePage
    ? collections.move(source, target, position) : commitTreeMove(source, target, position),
  onError: error => toast('目录调整未保存：' + String(error)),
});
enableShortcutSorting($('nav'),{
  canStart:() => !shortcutSaveBusy && !restoring && !apiWriting,
  onStart:() => contextMenu.close(),
  move:reorderShortcut,
  onError:error => toast('排序未保存：'+String(error)),
});
const savedSidePane = restoreSidePane(persisted.session?.sidePane, nodes);
if (!savedSidePane && sideFocusMode) {
  focusMode = false;
  sideFocusMode = false;
}
if (savedSidePane && edit && savedSidePane.id === current) {
  savedSidePane.editing = false;
}
sidePane = createSidePane({ pane: $('sidePane'), divider: $('paneDivider'), workspace: $('workspacePanes') }, {
  initial: savedSidePane,
  escape: E,
  iconButton: ib,
  button: btn,
  getNode: get,
  markdown: md,
  snapshot,
  resolveLink: reference => knowledgeIndex.resolve(reference),
  getFormulaSnippets: () => formulaSnippets,
  getLinkNodes: () => nodes,
  saveImage: file => store.saveImage(file),
  onEditorError: error => toast('编辑操作未完成：' + String(error)),
  openFlowchart: editFlowchartDialog,
  open: (id, section) => openKnowledgeLink(id, section, 'side'),
  choose: chooseSidePage,
  flush: () => autosave.flush(),
  hydrate: hydrateHistory,
  release(id) {
    if (id !== current) {
      store.releaseHistory?.(id, get(id));
    }
  },
  canEdit(id) {
    if (edit && current === id) {
      markdownEditor.focus();
      toast('这篇文档正在主栏编辑');
      return false;
    }
    return true;
  },
  onChange() {
    scheduleInspector();
    autosave.schedule();
    renderStatus();
  },
  onSessionChange: scheduleSessionSave,
  onError: error => toast('右栏操作未完成：' + String(error)),
});
if (savedSidePane) {
  await hydrateHistory(savedSidePane.id);
}
ai = await createAiWorkspace({
  store, escape: E, icon: I, markdown: md, toast, createId: uid,
  pages: all,
  getNode: get,
  bodyFor: aiBodyFor,
  capture: captureAiContext,
  openPage: (id, query, sourcePosition) => go(id, { query, sourcePosition }),
  searchOptions(contextId) {
    const active = activePane === 'side' ? sidePane.id : current;
    const root = searchModule(contextId) || searchModule(active);
    return { index: pageSearch, root, getModule };
  },
  applyWrite: applyAiWrite,
});
await applyUiZoom(uiZoom, store);
await hydrateHistory(current);
if (get(current)) module = getModule(current);
if (['allstocks','companyLibrary'].includes(current)) {
  module = 'companies';
}
render();
pageSearch.prepare(all());
if (current !== 'dictionary') {
  cancelDictionaryPreparation = prepareDictionaryEntries(
    () => dictionaryModel.search(''),
    () => dictionaryModel.groups(dictionaryModel.search('')),
  );
}
restoreCompanyPosition();
$('scroll').scrollTop = restoredSession.scroll;
updateDictionaryLetter();
$('scroll').addEventListener('scroll', () => {
  importRefresh.onScroll();
  if (!homeVisible) {
    workspaceScroll = $('scroll').scrollTop;
    if ((current === 'allstocks' || sub === 'stocks') && !restoreCompanyScroll) {
      companyScroll = workspaceScroll;
    }
    if (current === 'companyLibrary') {
      companyFolderScroll = workspaceScroll;
    }
    if (current === 'dictionary') {
      dictionaryScroll = workspaceScroll;
      scheduleDictionaryLetterUpdate();
    }
    scheduleSessionSave();
  }
}, { passive: true });
$('tree').addEventListener('scroll', () => importRefresh.onScroll(), { capture: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') autosave.flush().catch(() => {});
});
const knowledgeApi = createKnowledgeApi({
  health: healthPanel.api,
  knowledgeIndex,
  snapshot: state,
  versionFor: identifier => store.nodeVersion(identifier),
  editingId: () => edit ? current : sidePane.editingId,
  trashBusy: id => pageIsEditing(id) || sidePane.id === id,
  createId: uid,
  blocked: () => restoring || apiWriting || treeMoveBusy || collections.busy || !!pendingConfirmation || hasUnsavedChain() || !!$('modalRoot').children.length,
  flush: () => autosave.flush(),
  backup: () => store.backup(),
  async commit(changes, baseline) {
    if (hasUnsavedProperties()) {
      throw new Error('研究属性有未保存输入，请稍后重试');
    }
    const previous = {};
    for (const identifier of Object.keys(changes)) {
      if ((edit && current === identifier) || sidePane.editingId === identifier) {
        throw new Error('页面正在编辑，请结束编辑后再导入：' + identifier);
      }
      if (JSON.stringify(nodes[identifier]) !== JSON.stringify(baseline[identifier])) {
        throw new Error('备份期间页面已变化，请重新读取后导入：' + identifier);
      }
      previous[identifier] = nodes[identifier];
    }
    const scroll = $('scroll').scrollTop;
    apiWriting = true;
    Object.assign(nodes, changes);
    try {
      await persist(Object.keys(changes));
    } catch (error) {
      for (const [identifier, page] of Object.entries(previous)) {
        if (page) {
          nodes[identifier] = page;
        } else {
          delete nodes[identifier];
        }
      }
      invalidateKnowledge(Object.keys(changes));
      throw error;
    } finally {
      apiWriting = false;
    }
    const removed = Object.values(changes).find(page => page.deleted);
    if (removed) {
      removeFromWorkspace(removed, new Set([removed.id]));
      scheduleSessionSave();
      render();
      restoreCompanyPosition();
      return;
    }
    if (dictionaryNavigation()) {
      importRefresh.request();
    } else {
      render();
      $('scroll').scrollTop = scroll;
    }
  },
});
await store.onKnowledgeRequest?.(knowledgeApi);
await store.onLinkedPage?.(async id => {
  if (!Object.hasOwn(nodes, id) || nodes[id].deleted) {
    toast('关联页面不存在或已移入回收站');
    return;
  }
  if (restoring || apiWriting || pendingConfirmation || $('modalRoot').children.length || hasUnsavedChain()) {
    toast('请先完成当前操作，再打开关联页面');
    return;
  }
  try {
    await go(id, { refresh: true });
  } catch (error) {
    toast(String(error));
  }
});
await store.onUiZoom?.(action => { void changeUiZoom(action); });
await store.onCloseTab?.(() => {
  if (!restoring && !pendingConfirmation && !$('modalRoot').children.length) {
    dispatch(closePaneAction());
  }
});
await store.guardClose?.(async () => {
  if (restoring || hasUnsavedChain()) {
    return false;
  }
  try {
    await zoomUpdate;
    await ai.flush(true);
    await autosave.flush();
    await persist([]);
    return true;
  } catch {
    return false;
  }
}, showCloseBlocked);
if(!hasLoadedWorkspace)persist();

}
