"""Verify reading selection actions, Markdown preservation and compact page spacing."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import KEY, load_page, saved, search_go, wait_saved

SOURCE = """观察现金流变化和利润。

**盈利质量** 与 [参考资料](https://example.com) 和 [[c002371]]。

| 研究 | 内容 |
| --- | --- |
| 重点 | 表格词 |

`代码原文`"""


def select_text(page, start_text, end_text=None):
    coordinates = page.evaluate('''([startText, endText]) => {
        const root = document.querySelector('#page .doc');
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let first = null;
        let last = null;
        while (walker.nextNode()) {
            if (!first && walker.currentNode.textContent.includes(startText)) {
                first = walker.currentNode;
            }
            if (first && walker.currentNode.textContent.includes(endText)) {
                last = walker.currentNode;
                break;
            }
        }
        first.parentElement.scrollIntoView({block: 'nearest'});
        const range = document.createRange();
        range.setStart(first, first.textContent.indexOf(startText));
        range.setEnd(last, last.textContent.indexOf(endText) + endText.length);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        const rectangle = range.getClientRects()[0];
        return {x: rectangle.x + 2, y: rectangle.y + rectangle.height / 2};
    }''', [start_text, end_text or start_text])
    page.mouse.click(coordinates['x'], coordinates['y'], button='right')


def apply_selection(page, word, remove=False, end_text=None):
    select_text(page, word, end_text)
    label = '取消高亮' if remove else '高亮'
    page.get_by_role('menuitem', name=label, exact=True).click()
    page.wait_for_function("!document.querySelector('.context-menu')")
    wait_saved(page)


def verify_reading_actions(page):
    search_go(page, '半导体设备', 'equipment')
    page.locator('#page [data-action="edit"]').first.click()
    fill_markdown(page, SOURCE)
    page.locator('[data-action="cancelEdit"]').click()
    wait_saved(page)
    assert page.locator('.document-header .subline').count() == 0
    assert page.locator('.document-header h1').evaluate('element => parseFloat(getComputedStyle(element).fontSize)') == 22
    assert page.locator('.document-header').bounding_box()['height'] <= 40
    history_before = len(saved(page)['nodes']['equipment']['history'])
    apply_selection(page, '现金流')
    assert saved(page)['nodes']['equipment']['body'] == SOURCE.replace('现金流', '==现金流==')
    assert len(saved(page)['nodes']['equipment']['history']) == history_before + 1
    apply_selection(page, '现金', remove=True)
    assert saved(page)['nodes']['equipment']['body'] == SOURCE.replace('现金流', '现金==流==')
    apply_selection(page, '现金')
    assert saved(page)['nodes']['equipment']['body'] == SOURCE.replace('现金流', '==现金流==')
    apply_selection(page, '现金流', remove=True)
    assert saved(page)['nodes']['equipment']['body'] == SOURCE
    apply_selection(page, '盈利质量', end_text='参考资料')
    body = saved(page)['nodes']['equipment']['body']
    assert '**==盈利质量==**' in body
    assert '[==参考资料==](https://example.com)' in body
    assert '[[c002371]]' in body
    apply_selection(page, '北方')
    assert '==[[c002371]]==' in saved(page)['nodes']['equipment']['body']
    page.locator('#page [data-action="toggleFocus"]').click()
    assert 'focus-mode' in page.locator('#app').get_attribute('class')
    apply_selection(page, '表格词')
    assert '==表格词==' in saved(page)['nodes']['equipment']['body']
    assert page.locator('.doc td .md-highlight').inner_text() == '表格词'
    select_text(page, '代码原文')
    assert page.locator('.context-menu').count() == 0
    page.keyboard.press('Escape')
    page.keyboard.press('Escape')
    assert page.locator('#titlebar').is_visible()
    select_text(page, '利润')
    page.keyboard.press('Escape')
    assert page.locator('.context-menu').count() == 0
    assert '==利润==' not in saved(page)['nodes']['equipment']['body']
    page.evaluate('window.failWrites = true')
    select_text(page, '利润')
    page.get_by_role('menuitem', name='高亮', exact=True).click()
    page.wait_for_function("document.querySelector('#toastRoot').textContent.includes('操作未完成')")
    assert '==利润==' not in saved(page)['nodes']['equipment']['body']
    assert page.locator('.doc .md-highlight').filter(has_text='利润').count() == 0
    page.evaluate('window.failWrites = false')
    apply_selection(page, '利润')
    assert '==利润==' in saved(page)['nodes']['equipment']['body']


def verify_company_spacing(page):
    page.locator('[data-action="module:companies"]:visible').click()
    page.locator('#page [data-action="companyFolder:electronics"]').click()
    page.locator('#page [data-action="companyFolder:semiconductor"]').click()
    gap = page.locator('.directory-companies').evaluate('''element => {
        return element.querySelector('.section-head').getBoundingClientRect().top
            - element.previousElementSibling.getBoundingClientRect().bottom;
    }''')
    assert gap >= 24, gap
    page.screenshot(path='/private/tmp/zhiyan-company-heading-spacing.png')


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
        verify_reading_actions(page)
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        assert saved(restored)['nodes']['equipment']['body'] == saved(page)['nodes']['equipment']['body']
        assert restored.locator('.doc .md-highlight').count() >= 5
        restored.screenshot(path='/private/tmp/zhiyan-reading-context-highlights.png')
        verify_company_spacing(page)
        assert not errors, errors
        browser.close()
    print('PASS: reading context highlighting, partial removal, failure rollback, restart and heading spacing')


if __name__ == '__main__':
    main()
