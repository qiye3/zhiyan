"""Exercise formula, task and table widgets after text shifts their document positions."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, saved, search_go, wait_saved


SOURCE = '''开头。

$$x_i$$

- [ ] 任务

| 甲 | 乙 |
| --- | --- |
| 内容 | 数据 |

末段'''
PREFIX = '新增前缀。\n\n'


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, Path(sys.argv[1]).resolve())
        search_go(page, '半导体设备', 'equipment')
        page.locator('#page [data-action="edit"]').first.click()
        page.locator('[data-action="editorMode:source"]').click()
        fill_markdown(page, SOURCE)
        page.locator('[data-action="editorMode:live"]').click()
        page.locator('.cm-content').press('Meta+Home')
        page.keyboard.insert_text(PREFIX)
        formula = page.locator('.cm-content .md-math-block')
        formula.click()
        assert page.locator('.cm-content .md-math-block').count() == 0
        assert '$$x_i$$' in page.locator('.cm-content').inner_text()
        page.locator('.cm-content').press('Meta+Home')
        page.locator('.cm-content .md-task').check()
        page.locator('.cm-content').press('Meta+Home')
        page.locator('.cm-content .md-table-preview td').first.click()
        assert page.locator('.cm-content .md-table-preview').count() == 0
        assert '| 甲 | 乙 |' in page.locator('.cm-content').inner_text()
        page.locator('[data-action="cancelEdit"]').click()
        wait_saved(page)
        assert saved(page)['nodes']['equipment']['body'] == PREFIX + SOURCE.replace('- [ ]', '- [x]')
        browser.close()
    print('Mapped widgets edit current source positions correctly')


if __name__ == '__main__':
    main()
