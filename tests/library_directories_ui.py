"""Check custom library roots, nested directories and the direct category button."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import load_page, saved, wait_saved


def create_directory(page, title, action):
    page.locator(action).click()
    page.locator('#directoryTitle').fill(title)
    page.locator('#directoryTitle').press('Enter')
    page.get_by_role('heading', name=title, exact=True).wait_for()
    wait_saved(page)
    return saved(page)['session']['current']


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, Path(sys.argv[1]).resolve())
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.locator('[data-action="module:library"]:visible').click()
        root = create_directory(page, '自建资料目录', '#page [data-action="newDirectory:root"]')
        assert saved(page)['nodes'][root]['parent'] is None
        nested = create_directory(page, '研究子目录', f'#page [data-action="newDirectory:{root}"]')
        assert saved(page)['nodes'][nested]['parent'] == root
        page.get_by_role('button', name='设置分类', exact=True).click()
        page.locator('[data-category-option="color_red"]').check()
        page.locator('[data-action="collection:apply"]').click()
        assert page.locator('#page .document-header .category-dot').count() == 1
        assert page.locator('#modalRoot').inner_text() == ''
        page.locator('#nav [data-action="module:library"]').click()
        assert page.locator(f'#page [data-action="go:{root}"]').count() == 1
        assert page.locator(f'#page [data-action="go:{nested}"]').count() == 0
        page.locator('#page [data-action="manageLibrary"]').click()
        page.locator(f'[data-module-visible="{root}"]').uncheck()
        page.locator('#modalRoot [data-action="closeModal"]').first.click()
        assert page.locator(f'#page [data-action="go:{root}"]').count() == 0
        page.locator('#page [data-action="manageLibrary"]').click()
        page.locator(f'[data-module-visible="{root}"]').check()
        page.locator('#modalRoot [data-action="closeModal"]').first.click()
        page.locator(f'#page [data-action="go:{root}"]').click(button='right')
        page.get_by_role('menuitem', name='重命名', exact=True).click()
        page.locator('#nodeName').fill('资料整理')
        page.locator('#nodeName').press('Enter')
        page.locator(f'#page [data-action="go:{root}"]').click()
        page.locator(f'#page [data-action="go:{nested}"]').click()
        page.locator('#page [data-action="pageMenu"]').click()
        page.locator('#modalRoot [data-action="movePage"]').click()
        page.locator('#moveTarget').select_option('')
        page.locator(f'[data-action="confirmMove:{nested}"]').click()
        wait_saved(page)
        assert saved(page)['nodes'][nested]['parent'] is None
        page.locator('#nav [data-action="module:library"]').click()
        assert page.locator(f'#page [data-action="go:{nested}"]').count() == 1
        page.locator(f'#page [data-action="go:{nested}"]').click(button='right')
        page.get_by_role('menuitem', name='移入回收站', exact=True).click()
        page.locator('[data-action="confirmAction"]').click()
        page.wait_for_function(f'JSON.parse(memory["zhiyan-workspace-development-v1"]).nodes["{nested}"].deleted === true')
        page.locator('#nav [data-action="module:settings"]').click()
        page.locator('[data-action="go:trash"]').click()
        page.locator(f'[data-action="undelete:{nested}"]').click()
        wait_saved(page)
        assert not saved(page)['nodes'][nested].get('deleted')
        page.locator('#nav [data-action="module:library"]').click()
        page.locator('#page [data-action="newDirectory:root"]').click()
        page.locator('#directoryTitle').fill('失败重试目录')
        page.evaluate('window.failWrites = true')
        page.locator('[data-action="saveDirectory"]').click()
        page.locator('#statusbar [data-action="retrySave"]').wait_for()
        assert not any(node['title'] == '失败重试目录' for node in saved(page)['nodes'].values())
        assert page.locator('#directoryTitle').input_value() == '失败重试目录'
        page.evaluate('window.failWrites = false')
        page.locator('[data-action="saveDirectory"]').click()
        page.get_by_role('heading', name='失败重试目录', exact=True).wait_for()
        wait_saved(page)
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, Path(sys.argv[1]).resolve(), memory)
        restored.locator('#nav [data-action="module:library"]').click()
        assert restored.locator(f'#page [data-action="go:{root}"]').inner_text() == '资料整理'
        assert restored.locator(f'#page [data-action="go:{nested}"]').count() == 1
        assert not errors, errors
        browser.close()
    print('Custom root/nested directories, lifecycle and direct category dialog verified')


if __name__ == '__main__':
    main()
