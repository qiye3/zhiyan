"""Check alphabet browsing with isolated seeded terms and a large letter group."""
from copy import deepcopy
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, search_go, wait_saved

ROOT = Path(__file__).resolve().parents[1]


def indexed_memory(page):
    search_go(page, '风险因素', 'risk_section')
    wait_saved(page)
    memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
    workspace = saved(page)
    template = workspace['nodes']['risk_section']
    entries = json.loads((ROOT / 'seed/dictionary_v1.json').read_text())['entries']
    identifiers = {entry['title']: entry['id'] for entry in entries}
    entries += [
        {'id': 'number', 'title': '1', 'aliases': ['111'], 'definition': 'test'},
        {'id': 'symbol', 'title': 'β系数', 'aliases': [], 'definition': '符号词条'},
    ]
    entries += [
        {'id': f'zulu_{ordinal}', 'title': f'Zulu {ordinal:03}', 'aliases': [], 'definition': '分页示例'}
        for ordinal in range(75)
    ]
    for entry in entries:
        node = deepcopy(template)
        node.update(
            id=entry['id'], title=entry['title'], parent=None, body=entry.get('markdown', ''),
            history=[], relations=[], props={
                'term_entry': '1',
                'term_aliases': '\n'.join(entry['aliases']),
                'term_definition': entry['definition'],
                'term_domain': entry.get('domain', ''),
            },
        )
        workspace['nodes'][node['id']] = node
    workspace['fav'] = [identifiers['市盈率'], identifiers['净资产收益率']]
    workspace['dictionaryRecent'] = [identifiers['原子层沉积'], identifiers['市盈率']]
    workspace['session'].update(
        current='dictionary', openTabs=['dictionary'], homeVisible=False,
        editing=None, focusMode=False, scroll=0, treeHidden=False,
    )
    memory[KEY] = json.dumps(workspace, ensure_ascii=False)
    return memory, identifiers


def check_index(page, identifiers):
    assert not page.locator('#tree').is_visible()
    assert page.locator('#titlebar [data-action="toggleTree"]').get_attribute('aria-pressed') == 'false'
    assert page.locator('#dictionaryAlphabet button').count() == 28
    assert page.locator('#dictionaryAlphabet button:disabled').count() > 0
    atomic_id = identifiers['原子层沉积']
    for letter in ['A', 'Y']:
        assert page.locator(f'.dictionary-section:has(h2[data-dictionary-letter="{letter}"]) [data-action="go:{atomic_id}"]').count() == 1
    for title in ['市盈率', '私募股权']:
        assert page.locator(f'.dictionary-section:has(h2[data-dictionary-letter="P"]) [data-action="go:{identifiers[title]}"]').count() == 1
    page.locator('[data-action="dictionaryLetter:0–9"]').click()
    assert page.locator('[data-action="go:number"]').is_visible()
    page.locator('[data-action="dictionaryLetter:#"]').click()
    assert page.locator('[data-action="go:symbol"]').is_visible()

    page.locator('[data-action="dictionaryLetter:Z"]').click()
    zulu = page.locator('.dictionary-row[data-node-id^="zulu_"]')
    assert page.locator('.dictionary-section:has(h2[data-dictionary-letter="Z"]) .dictionary-row').count() == 60
    scroll_before = page.locator('#scroll').evaluate('element => element.scrollTop')
    page.locator('[data-action="dictionaryMore:Z"]').click()
    assert zulu.count() == 75
    # 点击按钮时浏览器会先将按钮滚入视口，扩展列表后继续保留该位置。
    assert page.locator('#scroll').evaluate('element => element.scrollTop') >= scroll_before

    page.locator('[data-action="dictionaryLetter:Y"]').click()
    scroll_before = page.locator('#scroll').evaluate('element => element.scrollTop')
    page.locator(f'.dictionary-section:has(h2[data-dictionary-letter="Y"]) [data-action="go:{atomic_id}"]').click()
    page.locator('#page .crumb [data-action="go:dictionary"]').click()
    scroll_after = page.locator('#scroll').evaluate('element => element.scrollTop')
    assert abs(scroll_after - scroll_before) <= 2, (scroll_before, scroll_after)

    page.locator('#dictionaryQuery').fill('ROE')
    assert page.locator('#dictionaryResults .dictionary-row').first.get_attribute('data-node-id') == identifiers['净资产收益率']
    assert not page.locator('#dictionaryAlphabet').is_visible()
    assert page.locator('#scroll').evaluate('element => element.scrollTop') == 0
    page.locator('#dictionaryQuery').fill('')
    page.locator('[data-action="dictionaryView:favorites"]').click()
    favorite_ids = page.locator('#dictionaryResults .dictionary-row').evaluate_all('rows => [...new Set(rows.map(row => row.dataset.nodeId))]')
    assert set(favorite_ids) == {identifiers['市盈率'], identifiers['净资产收益率']}
    page.locator('[data-action="dictionaryDomain:半导体技术"]').click()
    assert page.locator('#dictionaryResults .dictionary-row').count() == 0
    assert '没有匹配' in page.locator('#dictionaryResults').inner_text()
    page.locator('[data-action="dictionaryDomain:"]').click()
    page.locator('[data-action="dictionaryView:recent"]').click()
    recent_ids = page.locator('#dictionaryResults .dictionary-row').evaluate_all('rows => rows.map(row => row.dataset.nodeId)')
    assert recent_ids == [atomic_id, identifiers['市盈率']], recent_ids
    assert not page.locator('#dictionaryAlphabet').is_visible()
    page.locator('[data-action="dictionaryView:all"]').click()
    assert page.locator('#dictionaryAlphabet').is_visible()


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        setup = load_page(browser, preview)
        memory, identifiers = indexed_memory(setup)
        setup.close()
        page = load_page(browser, preview, memory)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        check_index(page, identifiers)
        page.screenshot(path='/private/tmp/zhiyan-dictionary-index.png')
        page.locator('#titlebar [data-action="themeToggle"]').click()
        page.set_viewport_size({'width': 840, 'height': 680})
        page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
        assert page.locator('#scroll').evaluate('element => element.scrollWidth <= element.clientWidth')
        page.screenshot(path='/private/tmp/zhiyan-dictionary-index-dark.png')
        page.locator('#titlebar [data-action="toggleTree"]').click()
        assert page.locator('#tree').is_visible()
        page.locator('#titlebar [data-action="toggleTree"]').click()
        search_go(page, '风险因素', 'risk_section')
        assert page.locator('#tree').is_visible()
        wait_saved(page)
        assert saved(page)['session']['treeHidden'] is False
        assert not errors, errors
        browser.close()
    print('Dictionary index, filters, aliases, scroll restoration and contextual layout verified')


if __name__ == '__main__':
    main()
