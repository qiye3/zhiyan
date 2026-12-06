"""Verify lookup consumes the temporary reading selection in both panes."""
from pathlib import Path
import json
import os
import sys
from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, search_go
from dictionary_ui import lookup
from dual_pane import open_right
from reading_highlight import select_text

SOURCE = '前文 ==永久高亮==。\n\n简单映射方式是把键转换为数组下标。\n\n可以查询映射，也可以查看 [[lookup_mapping]]。'


def selection_state(page):
    return page.evaluate('''() => ({
        text: getSelection().toString(),
        collapsed: getSelection().isCollapsed,
        preview: Boolean(CSS.highlights?.has('zhiyan-reading-selection')),
        overlay: Boolean(document.querySelector('.reading-selection-preview')),
    })''')


def verify_lookup(page, text, root='#page .doc'):
    lookup(page, text, root)
    state = selection_state(page)
    assert state['collapsed'] and not state['preview'] and not state['overlay'], state


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
        preview = Path(sys.argv[1]).resolve()
        setup = load_page(browser, preview)
        data = saved(setup)
        setup.close()
        data['nodes']['risk_section']['body'] = SOURCE
        data['nodes']['c600036']['body'] = SOURCE
        term = dict(data['nodes']['risk_section'])
        term.update(id='lookup_mapping', title='映射', parent=None, body='映射的详细说明。', props={
            'term_entry': '1', 'term_aliases': 'Map', 'term_definition': '将一个集合的元素对应到另一个集合。',
        }, relations=[], history=[])
        data['nodes']['lookup_mapping'] = term
        page = load_page(browser, preview, {KEY: json.dumps(data, ensure_ascii=False)}, resume=False)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '风险因素', 'risk_section')
        for fallback in [False, True]:
            if fallback:
                page.evaluate('window.Highlight = undefined')
            verify_lookup(page, '简单映射方式是')
            assert '尚无对应词条' in page.locator('.term-popover').inner_text()
            page.keyboard.press('Escape')
            assert selection_state(page)['collapsed']
            verify_lookup(page, '映射')
            assert '将一个集合' in page.locator('.term-popover').inner_text()
            page.locator('.term-popover-close').click()
            assert selection_state(page)['collapsed']
        assert page.locator('#page .md-highlight').inner_text() == '永久高亮'
        assert saved(page)['nodes']['risk_section']['body'] == SOURCE
        select_text(page, '简单映射方式是')
        menu_selection = selection_state(page)
        assert menu_selection['preview'] or menu_selection['overlay']
        page.keyboard.press('Escape')
        page.evaluate('getSelection().removeAllRanges()')
        open_right(page, '招商银行', 'c600036')
        verify_lookup(page, '简单映射方式是', '#sidePane .doc')
        page.keyboard.press('Escape')
        assert saved(page)['nodes']['c600036']['body'] == SOURCE
        assert not errors, errors
        browser.close()
    print('Lookup clears native selection and both preview paths; saved highlights and both panes remain intact')


if __name__ == '__main__':
    main()
