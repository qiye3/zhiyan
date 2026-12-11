import { findDocumentSection } from './sections.js';
import { parseSectionReference } from '../editor/knowledge-reference.js';
import { escapeHtml } from '../editor/markdown.js';
import { exactTerms, isTerm, termAliases } from './terms.js';
import { renderKnowledgePreview } from './knowledge-preview.js';

export function createTermPopover(options) {
  let card = null;
  let trigger = null;
  let hoverTimer = null;

  function close() {
    clearTimeout(hoverTimer);
    card?.remove();
    card = null;
    trigger = null;
  }

  function previewMarkup(page, section) {
    const term = isTerm(page);
    let title = page.title;
    let details;
    if (section) {
      const heading = findDocumentSection(page.body, section);
      title += ' › ' + parseSectionReference(section).title;
      const excerpt = heading
        ? renderKnowledgePreview({ body: page.body.slice(heading.from, heading.to) }, 500, options.getPage)
        : '<p>此小节已被改名或删除。</p>';
      details = `<small>${escapeHtml(options.pagePath(page.id))}</small><div class="markdown-preview">${excerpt}</div>`;
    } else if (term) {
      const aliases = termAliases(page).join(' · ');
      details = `${page.props.term_domain ? `<small>${escapeHtml(page.props.term_domain)}</small>` : ''}
        ${aliases ? `<div class="term-preview-aliases">${escapeHtml(aliases)}</div>` : ''}
        <div class="markdown-preview">${renderKnowledgePreview({ props: { term_definition: page.props.term_definition || '尚未填写简释' } }, 500, options.getPage)}</div>`;
    } else {
      const excerpt = renderKnowledgePreview(page, 500, options.getPage);
      details = `<small>${escapeHtml(options.pagePath(page.id))}</small>
        <div class="markdown-preview">${excerpt || '<p>暂无正文</p>'}</div>`;
    }
    let openLabel = term ? '打开词条' : '打开页面';
    if (section) {
      openLabel = '打开小节';
    }
    return `<article class="term-preview">
      <button class="term-preview-title" data-term-open="${escapeHtml(page.id)}">${escapeHtml(title)}</button>
      ${details}
      <button class="plain" data-term-open="${escapeHtml(page.id)}">${openLabel}</button>
    </article>`;
  }

  function show(query, bounds, sourceId = null, targetId = null, section = '', pane = 'main') {
    close();
    const matches = targetId ? [options.getPage(targetId)] : exactTerms(options.pages(), query);
    const pages = matches.filter(page => page && !page.deleted);
    if (targetId && !pages.length) {
      return;
    }
    const termPreview = !section && (!targetId || isTerm(pages[0]));
    card = document.createElement('section');
    card.className = 'term-popover';
    card.setAttribute('role', 'dialog');
    let previewLabel = termPreview ? '词条释义' : '页面概要';
    if (section) {
      previewLabel = '小节概要';
    }
    card.setAttribute('aria-label', previewLabel);
    card.innerHTML = `<button class="term-popover-close" aria-label="${termPreview ? '关闭释义' : '关闭概要'}">×</button>`
      + (pages.length ? pages.map(page => previewMarkup(page, section)).join('')
        : `<div class="term-preview"><strong>${escapeHtml(query)}</strong><p class="muted">尚无对应词条</p><button class="btn" data-term-create>创建词条</button></div>`);
    document.body.append(card);
    const rectangle = card.getBoundingClientRect();
    const left = Math.max(8, Math.min(bounds.left, innerWidth - rectangle.width - 8));
    let top = bounds.bottom + 8;
    if (top + rectangle.height > innerHeight - 8) {
      top = Math.max(8, bounds.top - rectangle.height - 8);
    }
    card.style.left = left + 'px';
    card.style.top = top + 'px';
    card.addEventListener('click', event => {
      const open = event.target.closest('[data-term-open]');
      if (open) {
        const id = open.dataset.termOpen;
        close();
        options.open(id, section, pane);
      } else if (event.target.closest('[data-term-create]')) {
        close();
        options.create(query, sourceId, bounds);
      } else if (event.target.closest('.term-popover-close')) {
        close();
      }
    });
    if (!targetId || sourceId) {
      card.querySelector('[data-term-open], [data-term-create]')?.focus({ preventScroll: true });
    }
    if (pages.length === 1 && isTerm(pages[0])) {
      options.onVisit(pages[0].id);
    }
  }

  function hover(event) {
    const link = event.target.closest('[data-knowledge-id]');
    const page = link && options.getPage(link.dataset.knowledgeId);
    if (!page || page.deleted || link.contains(event.relatedTarget)) {
      return;
    }
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (!window.getSelection().isCollapsed || !link.isConnected) {
        return;
      }
      const pane = link.closest('#sidePane') ? 'side' : 'main';
      show('', link.getBoundingClientRect(), null, link.dataset.knowledgeId, link.dataset.knowledgeSection || '', pane);
      trigger = link;
    }, 300);
  }

  document.addEventListener('pointerover', hover);
  document.addEventListener('focusin', hover);
  document.addEventListener('pointerout', event => {
    if (!event.target.closest('[data-knowledge-id], .term-popover')) {
      return;
    }
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (!card?.matches(':hover') && !trigger?.matches(':hover') && !card?.contains(document.activeElement)) {
        close();
      }
    }, 250);
  });
  document.addEventListener('pointerdown', event => {
    if (card && !card.contains(event.target) && !trigger?.contains(event.target)) {
      close();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && card) {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    }
  }, true);
  window.addEventListener('resize', close);
  document.addEventListener('scroll', event => {
    if (card && !card.contains(event.target)) {
      close();
    }
  }, true);
  return { show, close };
}
