"""Verify reading selection stays visible and highlight undo uses saved Markdown."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import KEY, load_page, saved, search_go, wait_saved
from reading_highlight import select_text, apply_selection

SOURCE = '观察现金流变化和利润。\n\n第二段研究。'


def expect_body(page, text):
    page.wait_for_function('''([key, body]) => {
        return JSON.parse(memory[key]).nodes.risk_section.body === body;
    }''', arg=[KEY, text])
    wait_saved(page)


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, preview)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        page.locator('[data-action="editorMode:source"]').click()
        fill_markdown(page, SOURCE)
        page.locator('[data-action="cancelEdit"]').click()
        expect_body(page, SOURCE)
        select_text(page, '现金流')
        assert page.evaluate("window.getSelection().toString()") == '现金流'
        assert page.evaluate("CSS.highlights.has('zhiyan-reading-selection')")
        selected_bottom = page.evaluate('window.getSelection().getRangeAt(0).getBoundingClientRect().bottom')
        assert page.get_by_role('menu').bounding_box()['y'] >= selected_bottom + 5
        page.screenshot(path='/private/tmp/zhiyan-reading-selected-menu.png')
        page.get_by_role('menuitem', name='高亮', exact=True).click()
        marked = SOURCE.replace('现金流', '==现金流==')
        expect_body(page, marked)
        assert not page.evaluate("CSS.highlights.has('zhiyan-reading-selection')")
        page.keyboard.press('Meta+z')
        expect_body(page, SOURCE)
        page.keyboard.press('Meta+Shift+z')
        expect_body(page, marked)
        apply_selection(page, '现金', remove=True)
        partial = SOURCE.replace('现金流', '现金==流==')
        expect_body(page, partial)
        page.keyboard.press('Meta+z')
        expect_body(page, marked)
        page.keyboard.press('Meta+Shift+z')
        expect_body(page, partial)
        page.evaluate('window.failWrites = true')
        page.keyboard.press('Meta+z')
        page.wait_for_function("document.querySelector('#toastRoot').textContent.includes('操作未完成')")
        assert saved(page)['nodes']['risk_section']['body'] == partial
        page.evaluate('window.failWrites = false')
        page.keyboard.press('Meta+z')
        expect_body(page, marked)
        page.evaluate('window.Highlight = undefined')
        select_text(page, '利润')
        assert page.locator('.reading-selection-preview span').count() > 0
        page.keyboard.press('Escape')
        assert page.locator('.reading-selection-preview').count() == 0
        select_text(page, '利润')
        page.get_by_role('menuitem', name='撤销高亮', exact=True).click()
        expect_body(page, SOURCE)
        page.locator('#page [data-action="edit"]').first.click()
        page.locator('[data-action="editorMode:source"]').click()
        fill_markdown(page, '另外改写的正文')
        page.locator('[data-action="cancelEdit"]').click()
        expect_body(page, '另外改写的正文')
        page.keyboard.press('Meta+z')
        assert saved(page)['nodes']['risk_section']['body'] == '另外改写的正文'
        select_text(page, '正文')
        assert page.get_by_role('menuitem', name='撤销高亮', exact=True).count() == 0
        assert not errors, errors
        browser.close()
    print('PASS: visible right-click selection, undo/redo, failure retry and stale-history protection')


if __name__ == '__main__':
    main()
