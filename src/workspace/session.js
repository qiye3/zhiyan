import { validCompanyFolder } from './research-groups.js';
import { limitOpenTabs, sortPinnedTabs } from './tabs.js';
import { restoreTreeRoots, restoreTermSections } from './navigation-tree.js';

export const virtualPages = ['home', 'library', 'favorites', 'recent', 'settings', 'trash', 'allstocks', 'companyLibrary', 'dictionary'];

export function restoreSession(saved, nodes, width, tabLimit = 3) {
  const exists = id => typeof id === 'string' && (virtualPages.includes(id) || (nodes[id] && !nodes[id].deleted));
  const uniquePages = values => [...new Set(Array.isArray(values) ? values.filter(exists) : [])];
  const legacyCompanyList = saved?.current === 'allstocks' && saved.companyFolder === undefined;
  let current = 'home';
  if (legacyCompanyList || saved?.current === 'compare') {
    current = 'companyLibrary';
  } else if (exists(saved?.current)) {
    current = saved.current;
  }
  const recent = uniquePages(saved?.recent).filter(id => nodes[id]).slice(0, 15);
  const openTabs = uniquePages(saved?.openTabs).filter(id => id !== 'home').map(id => legacyCompanyList && id === 'allstocks' ? 'companyLibrary' : id);
  if (current !== 'home' && !openTabs.includes(current)) {
    openTabs.push(current);
  }
  const pinnedTabs = uniquePages(saved?.pinnedTabs).filter(id => openTabs.includes(id));
  const limitedTabs = limitOpenTabs(sortPinnedTabs(openTabs, pinnedTabs), current, tabLimit, pinnedTabs);
  const boolean = (key, fallback) => typeof saved?.[key] === 'boolean' ? saved[key] : fallback;
  const editing = saved?.editing?.id === current && nodes[current]
    ? { draft: nodes[current].body, mode: saved.editing.mode === 'source' ? 'source' : 'live', checkpointCreated: saved.editing.checkpointCreated === true }
    : null;
  return {
    current,
    recent,
    openTabs: limitedTabs,
    pinnedTabs,
    treeRoots: restoreTreeRoots(saved?.treeRoots,nodes,limitedTabs),
    termSections: restoreTermSections(saved?.termSections,nodes,limitedTabs),
    expanded: uniquePages(saved?.expanded),
    navHidden: boolean('navHidden', width < 620),
    treeHidden: boolean('treeHidden', width < 620),
    inspectorOpen: boolean('inspectorOpen', false),
    focusMode: boolean('focusMode', false),
    homeVisible: current === 'home' || boolean('homeVisible', false),
    companyFolder: validCompanyFolder(saved?.companyFolder,nodes) ? saved.companyFolder : 'root',
    companyExpanded: Array.isArray(saved?.companyExpanded) ? [...new Set(saved.companyExpanded.filter(id => validCompanyFolder(id,nodes) && id !== 'root'))] : [],
    companyFolderScroll: Number.isFinite(saved?.companyFolderScroll) ? Math.max(0,saved.companyFolderScroll) : 0,
    companyView: {
      industry: nodes[saved?.companyView?.industry]?.type === 'industry' && !nodes[saved.companyView.industry].deleted
        ? saved.companyView.industry : 'all',
      q: typeof saved?.companyView?.q === 'string' ? saved.companyView.q : '',
      status: typeof saved?.companyView?.status === 'string' ? saved.companyView.status : 'all',
      page: Number.isInteger(saved?.companyView?.page) ? Math.max(0, saved.companyView.page) : 0,
      scroll: Number.isFinite(saved?.companyView?.scroll) ? Math.max(0, saved.companyView.scroll) : 0,
    },
    sub: typeof saved?.sub === 'string' && saved.sub !== 'comparison' ? saved.sub : 'overview',
    scroll: Number.isFinite(saved?.scroll) ? Math.max(0, saved.scroll) : 0,
    edit: editing,
  };
}
