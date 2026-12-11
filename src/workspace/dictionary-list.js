const ROW_HEIGHT = 76;
const MORE_HEIGHT = 36;
const VIRTUAL_THRESHOLD = 240;
const PRELOAD_MARGIN = 600;

/** 字母标题始终存在，较大的词典只保留视口附近的分组行，跳转和滚动位置保持稳定。 */
export function createDictionaryList(options) {
  let groups = new Map();
  let limits = null;
  let virtual = false;
  let observer = null;
  const sections = new Map();

  function visibleCount(group) {
    return Math.min(group.entries.length, limits.get(group.letter) || 60);
  }

  function bodyHeight(group) {
    const count = visibleCount(group);
    return count * ROW_HEIGHT + (count < group.entries.length ? MORE_HEIGHT : 0);
  }

  function bodyMarkup(group) {
    const count = visibleCount(group);
    return group.entries.slice(0, count).map(entry => options.row(entry.page, entry)).join('')
      + (count < group.entries.length ? options.more(group.letter) : '');
  }

  function ensure(letter) {
    const section = sections.get(letter);
    if (!section) {
      return false;
    }
    const group = groups.get(letter);
    const body = section.querySelector('.dictionary-group-body');
    const count = String(visibleCount(group));
    if (body.dataset.renderedCount !== count) {
      body.innerHTML = bodyMarkup(group);
      body.style.height = '';
      body.dataset.renderedCount = count;
    }
    return true;
  }

  function evict(letter) {
    const section = sections.get(letter);
    const body = section.querySelector('.dictionary-group-body');
    if (!body.dataset.renderedCount || body.contains(document.activeElement)) {
      return;
    }
    body.style.height = bodyHeight(groups.get(letter)) + 'px';
    body.replaceChildren();
    delete body.dataset.renderedCount;
  }

  function disconnect() {
    observer?.disconnect();
    observer = null;
    sections.clear();
    groups.clear();
  }

  return {
    disconnect,
    ensure,
    markup(entries, pageLimits) {
      groups = new Map(entries.map(group => [group.letter, group]));
      limits = pageLimits;
      virtual = entries.reduce((count, group) => count + visibleCount(group), 0) > VIRTUAL_THRESHOLD;
      return entries.map((group, index) => {
        const rendered = !virtual || index === 0;
        const attributes = rendered ? `data-rendered-count="${visibleCount(group)}"` : `style="height:${bodyHeight(group)}px"`;
        return `<section class="dictionary-section" data-dictionary-group="${group.letter}" aria-labelledby="dictionary-group-${group.letter}">
          <h2 id="dictionary-group-${group.letter}" data-dictionary-letter="${group.letter}" tabindex="-1">${group.letter}</h2>
          <div class="dictionary-group-body" ${attributes}>${rendered ? bodyMarkup(group) : ''}</div></section>`;
      }).join('');
    },
    mount() {
      const container = options.container();
      container.style.setProperty('--dictionary-row-height', ROW_HEIGHT + 'px');
      container.style.setProperty('--dictionary-more-height', MORE_HEIGHT + 'px');
      for (const section of container.querySelectorAll('[data-dictionary-group]')) {
        sections.set(section.dataset.dictionaryGroup, section);
      }
      if (!virtual || !sections.size) {
        return;
      }
      const viewport = options.scroll.getBoundingClientRect();
      for (const [letter, section] of sections) {
        const bounds = section.getBoundingClientRect();
        if (bounds.bottom >= viewport.top - PRELOAD_MARGIN && bounds.top <= viewport.bottom + PRELOAD_MARGIN) {
          ensure(letter);
        } else {
          evict(letter);
        }
      }
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          const letter = entry.target.dataset.dictionaryGroup;
          if (entry.isIntersecting) {
            ensure(letter);
          } else {
            evict(letter);
          }
        }
      }, { root: options.scroll, rootMargin: PRELOAD_MARGIN + 'px 0px' });
      for (const section of sections.values()) {
        observer.observe(section);
      }
    },
  };
}
