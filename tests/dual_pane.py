"""Exercise independent writing, pane recovery and two-column reading."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, search_go, wait_saved


def replace_body(page, pane, markdown):
    editor = page.locator(pane + ' .cm-content')
    editor.click()
    editor.press('Meta+a')
    editor.evaluate('''(element, markdown) => {
        const clipboard = new DataTransfer();
        clipboard.setData('text/plain', markdown);
        element.dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: clipboard, bubbles: true, cancelable: true,
        }));
    }''', markdown)


def open_right(page, query, identifier):
    page.locator('#tabs [data-action="chooseSidePage"]').click()
    page.locator('#sidePageQuery').fill(query)
    page.locator(f'#sidePageResults [data-action="openSide:{identifier}"]').click()
    page.locator('#sidePane:visible .side-title').wait_for()


def wait_body(page, identifier, body):
    page.wait_for_function('''([key, id, body]) => JSON.parse(memory[key]).nodes[id].body === body''', arg=[KEY, identifier, body])


def verify_independent_writing(page):
    search_go(page, '半导体设备', 'equipment')
    page.locator('#page [data-action="edit"]').first.click()
    replace_body(page, '#page', '主栏草稿')
    open_right(page, '北方华创', 'c002371')
    page.locator('#sidePane [data-action="side:edit"]').click()
    replace_body(page, '#sidePane', '右栏草稿')
    page.locator('#sidePane .cm-content').press('Meta+s')
    wait_body(page, 'equipment', '主栏草稿')
    wait_body(page, 'c002371', '右栏草稿')
    page.locator('#page .cm-content').press('Meta+End')
    page.keyboard.insert_text('新增')
    page.locator('#page .cm-content').press('Meta+z')
    wait_body(page, 'equipment', '主栏草稿')
    assert page.locator('#sidePane .cm-content').inner_text() == '右栏草稿'
    page.locator('#sidePane .cm-content').press('Meta+End')
    page.keyboard.insert_text('新增')
    page.locator('#sidePane .cm-content').press('Meta+z')
    page.locator('#sidePane [data-action="side:mode:source"]').click()
    wait_body(page, 'c002371', '右栏草稿')
    page.screenshot(path='/private/tmp/zhiyan-dual-writing.png')
    divider = page.locator('#paneDivider')
    divider.focus()
    divider.press('ArrowLeft')
    page.wait_for_function(f'JSON.parse(memory["{KEY}"]).session.sidePane.width === 55')
    search_go(page, '招商银行', 'c600036')
    assert page.locator('#sidePane .cm-content').inner_text() == '右栏草稿'
    assert page.locator('#sidePane .side-editor').get_attribute('data-mode') == 'source'
    page.locator('#page [data-action="edit"]').first.click()
    replace_body(page, '#page', '另一个主栏草稿')
    wait_body(page, 'c600036', '另一个主栏草稿')
    memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
    return memory


def verify_recovery_and_failures(browser, preview, memory):
    page = load_page(browser, preview, memory)
    assert page.locator('#page .cm-content').inner_text() == '另一个主栏草稿'
    assert page.locator('#sidePane .cm-content').inner_text() == '右栏草稿'
    assert page.locator('#sidePane .side-editor').get_attribute('data-mode') == 'source'
    assert page.locator('#paneDivider').get_attribute('aria-valuenow') == '55'
    page.evaluate('window.failWrites = true')
    replace_body(page, '#sidePane', '失败后保留的右栏草稿')
    page.locator('#sidePane [data-action="side:close"]').click()
    page.locator('#statusbar [data-action="retrySave"]').wait_for()
    assert page.locator('#sidePane .cm-content').inner_text() == '失败后保留的右栏草稿'
    page.evaluate('window.failWrites = false')
    page.locator('#statusbar [data-action="retrySave"]').click()
    wait_body(page, 'c002371', '失败后保留的右栏草稿')
    page.locator('#sidePane [data-action="side:read"]').click()
    page.locator('#sidePane .doc').wait_for()
    page.locator('#sidePane').focus()
    page.keyboard.press('Meta+w')
    page.locator('#sidePane').wait_for(state='hidden')
    assert page.locator('#page .cm-content').inner_text() == '另一个主栏草稿'
    return page


def verify_same_document(page):
    page.locator('#page [data-action="openSide:c600036"]').click()
    page.locator('#sidePane [data-action="side:edit"]').click()
    assert page.locator('#sidePane .cm-content').count() == 0
    replace_body(page, '#page', '同篇正文同步')
    wait_body(page, 'c600036', '同篇正文同步')
    page.wait_for_function('document.querySelector("#sidePane .doc").textContent.includes("同篇正文同步")')
    page.locator('#page [data-action="cancelEdit"]').click()
    page.locator('#sidePane [data-action="side:edit"]').click()
    replace_body(page, '#sidePane', '从右栏写作')
    wait_body(page, 'c600036', '从右栏写作')
    page.wait_for_function('document.querySelector("#page .doc").textContent.includes("从右栏写作")')
    page.locator('#page [data-action="edit"]').first.click()
    assert page.locator('#page .cm-content').count() == 0
    page.locator('#sidePane [data-action="side:read"]').click()
    document = page.locator('#sidePane .doc')
    coordinates = document.locator('p').evaluate('''paragraph => {
        const range = new Range();
        const text = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT).nextNode();
        range.setStart(text, 0);
        range.setEnd(text, 2);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        const bounds = range.getClientRects()[0];
        return {x: bounds.x + 2, y: bounds.y + bounds.height / 2};
    }''')
    page.mouse.click(coordinates['x'], coordinates['y'], button='right')
    page.get_by_role('menuitem', name='高亮', exact=True).click()
    wait_body(page, 'c600036', '==从右==栏写作')
    assert page.locator('#sidePane .doc mark.md-highlight').inner_text() == '从右'
    assert page.locator('#page .doc mark.md-highlight').inner_text() == '从右'
    page.keyboard.press('Meta+z')
    wait_body(page, 'c600036', '从右栏写作')
    page.locator('#sidePane [data-action="side:close"]').click()


def verify_book_columns(page):
    page.set_viewport_size({'width': 1900, 'height': 1000})
    page.locator('#page [data-action="edit"]').first.click()
    markdown = '\n\n'.join(f'## 第{index}节\n\n' + '双栏阅读内容。' * 20 for index in range(12))
    markdown += '\n\n[网页](https://example.com)\n\n脚注[^1]\n\n[^1]: 脚注内容\n\n==原有高亮=='
    replace_body(page, '#page', markdown)
    page.locator('#page [data-action="cancelEdit"]').click()
    page.locator('#page [data-action="toggleColumns"]').click()
    page.wait_for_function(f'JSON.parse(memory["{KEY}"]).session.readingColumns')
    document = page.locator('#page .doc')
    columns = document.evaluate('element => getComputedStyle(element).columnCount')
    assert columns == '2', columns
    positions = document.locator('h2').evaluate_all('headings => headings.map(heading => heading.getBoundingClientRect().x)')
    assert max(positions) - min(positions) > 400, positions
    assert saved(page)['nodes']['c600036']['body'] == markdown
    page.locator('#page [data-action="toggleFocus"]').click()
    assert page.locator('.reading-document').evaluate('element => getComputedStyle(element).columnCount') == '2'
    page.locator('#page [data-md-jump]').first.click()
    assert page.locator('#page .md-reference-active').count() == 1
    page.screenshot(path='/private/tmp/zhiyan-book-columns.png')
    page.keyboard.press('Escape')
    page.locator('#page [data-action="toggleColumns"]').click()
    wait_saved(page)
    assert saved(page)['session']['readingColumns'] is False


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
        memory = verify_independent_writing(page)
        restored = verify_recovery_and_failures(browser, preview, memory)
        restored.on('pageerror', lambda error: errors.append(str(error)))
        verify_same_document(restored)
        verify_book_columns(restored)
        restored.locator('#page [data-action="openSide:c600036"]').click()
        restored.locator('#sidePane .doc').wait_for()
        restored.locator('#sidePane').evaluate('element => { element.scrollTop = 300; }')
        wait_saved(restored)
        scroll_before = restored.locator('#sidePane').evaluate('element => element.scrollTop')
        assert scroll_before > 200
        restored.locator('#titlebar .brand').click()
        restored.locator('#titlebar .brand').click()
        assert restored.locator('#sidePane').evaluate('element => element.scrollTop') == scroll_before
        assert not errors, errors
        browser.close()
    print('Independent pane writing, recovery, save failure handling and two-column reading verified')


if __name__ == '__main__':
    main()
