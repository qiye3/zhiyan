"""Check the adjustable tab limit and protection of the last edited content."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, saved, wait_saved


def tabs(page):
    return page.locator('[data-tab-id]').evaluate_all('elements => elements.map(element => element.dataset.tabId)')


def open_shortcut(page, identifier):
    page.locator(f'#nav [data-shortcut-id="{identifier}"] .nav-item').click()


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, preview)
        page.locator('[data-action="module:library"]:visible').click()
        for identifier in ['macro','market','industry']:
            open_shortcut(page,identifier)
        assert tabs(page) == ['macro','market','industry']
        open_shortcut(page,'macro')
        open_shortcut(page,'chain')
        assert tabs(page) == ['market','industry','chain']
        page.locator('#page .page-head [data-action="edit"]').click()
        fill_markdown(page,'自动关闭旧标签前保存的正文')
        open_shortcut(page,'sources')
        assert saved(page)['nodes']['chain']['body'] == '自动关闭旧标签前保存的正文'
        assert tabs(page) == ['industry','chain','sources']
        page.locator('[data-action="module:settings"]:visible').click()
        page.locator('#tabLimit').fill('5')
        page.locator('#tabLimit').press('Tab')
        wait_saved(page)
        for identifier in ['macro','market','cases']:
            open_shortcut(page,identifier)
        assert len(tabs(page)) == 5
        page.locator('[data-action="module:settings"]:visible').click()
        page.locator('#tabLimit').fill('2')
        page.locator('#tabLimit').press('Tab')
        page.wait_for_function('document.querySelectorAll("[data-tab-id]").length === 2')
        assert 'settings' in tabs(page)
        wait_saved(page)
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        assert restored.locator('#tabLimit').input_value() == '2'
        assert len(tabs(restored)) == 2
        restored.close()

        page.locator('#tabLimit').fill('1')
        page.locator('#tabLimit').press('Tab')
        wait_saved(page)
        open_shortcut(page,'industry')
        assert tabs(page) == ['industry']
        page.locator('#page .page-head [data-action="edit"]').click()
        fill_markdown(page,'保存失败时保留的最后输入')
        page.evaluate('window.failWrites = true')
        open_shortcut(page,'market')
        page.get_by_role('heading',name='尚有未保存修改').wait_for()
        assert tabs(page) == ['industry']
        assert '最后输入' in page.locator('.cm-content').inner_text()
        page.evaluate('window.failWrites = false')
        page.locator('#modalRoot [data-action="closeModal"]').first.click()
        open_shortcut(page,'market')
        assert tabs(page) == ['market']
        assert saved(page)['nodes']['industry']['body'] == '保存失败时保留的最后输入'
        browser.close()
    print('PASS: default FIFO limit, adjustable capacity, restart and failed-save protection')


if __name__ == '__main__':
    main()
