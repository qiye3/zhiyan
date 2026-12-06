"""Check directory pointer sorting, reparenting and rollback with isolated data."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright
from writing_flow import load_page, saved, wait_saved, search_go
from editor_helpers import fill_markdown


def row(page, identifier):
    return page.locator(f'#tree [data-tree-page-id="{identifier}"]')


def drag_to(page, source, target, position, cancel=False):
    start = row(page, source).locator('.tree-open').bounding_box()
    end = row(page, target).bounding_box()
    fractions = {'before': .12, 'inside': .5, 'after': .88}
    page.mouse.move(start['x'] + 65, start['y'] + start['height'] / 2)
    page.mouse.down()
    page.mouse.move(end['x'] + 100, end['y'] + end['height'] * fractions[position], steps=12)
    page.locator('.tree-drag-badge').wait_for()
    if cancel:
        page.keyboard.press('Escape')
    page.mouse.up()
    page.locator('.tree-drag-badge').wait_for(state='hidden')


def identifiers(page):
    return page.locator('#tree [data-tree-page-id]').evaluate_all('rows => rows.map(row => row.dataset.treePageId)')


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
        preview = Path(sys.argv[1]).resolve()
        page = load_page(browser, preview)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '个人研究', 'personal')
        page.locator('[data-action="shortcutGo:personal"]').click()
        row(page, 'personal_1').locator('.tree-open').click()
        page.locator('#page [data-action="edit"]').first.click()
        fill_markdown(page, '排序时保留正文、光标和撤销。')
        wait_saved(page)
        page.evaluate('window.originalEditor = document.querySelector("#page .cm-editor")')
        drag_to(page, 'personal_9', 'personal_0', 'before')
        page.wait_for_function('JSON.parse(memory["zhiyan-workspace-development-v1"]).nodes.personal_9.sortOrder === 0')
        assert identifiers(page).index('personal_9') < identifiers(page).index('personal_0')
        assert page.evaluate('window.originalEditor === document.querySelector("#page .cm-editor")')
        assert page.locator('#page .cm-content').inner_text() == '排序时保留正文、光标和撤销。'
        drag_to(page, 'personal_2', 'personal_1', 'inside')
        page.wait_for_function('JSON.parse(memory["zhiyan-workspace-development-v1"]).nodes.personal_2.parent === "personal_1"')
        assert identifiers(page).index('personal_1') < identifiers(page).index('personal_2') < identifiers(page).index('personal_3')
        assert page.evaluate('window.originalEditor === document.querySelector("#page .cm-editor")')
        drag_to(page, 'personal_1', 'personal_2', 'inside')
        assert saved(page)['nodes']['personal_1']['parent'] == 'personal'
        drag_to(page, 'personal_2', 'personal_0', 'after')
        page.wait_for_function('JSON.parse(memory["zhiyan-workspace-development-v1"]).nodes.personal_2.parent === "personal"')
        assert identifiers(page).index('personal_2') == identifiers(page).index('personal_0') + 1
        original_order = identifiers(page)
        drag_to(page, 'personal_9', 'personal_3', 'after', cancel=True)
        assert identifiers(page) == original_order
        wait_saved(page)
        page.evaluate('window.failWrites = true')
        drag_to(page, 'personal_3', 'personal_9', 'before')
        page.locator('#statusbar [data-action="retrySave"]').wait_for()
        assert identifiers(page) == original_order
        page.evaluate('window.failWrites = false')
        page.locator('#statusbar [data-action="retrySave"]').click()
        wait_saved(page)
        assert identifiers(page) == original_order
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        assert identifiers(restored) == original_order
        assert restored.locator('#page .cm-content').inner_text() == '排序时保留正文、光标和撤销。'
        restored.screenshot(path='/private/tmp/zhiyan-tree-drag/result.png')
        assert not errors, errors
        browser.close()
    print('Tree pointer sorting, reparenting, cycle rejection, rollback and editor preservation verified')


if __name__ == '__main__':
    main()
