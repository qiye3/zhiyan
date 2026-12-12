"""检查中心只使用浏览器内存中的人工页面。"""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved


def main():
    preview = Path(sys.argv[1])
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        setup = load_page(browser, preview)
        data = saved(setup)
        setup.close()
        body = '# 验收\n\n[[health_missing]]\n\n$\\badcommand{x}$\n\nTODO'
        data['nodes']['equipment']['body'] = body
        for index in range(85):
            identifier = f'health_{index}'
            data['nodes'][identifier] = dict(data['nodes']['equipment'], id=identifier, title=f'病例 {index}', body='[[health_missing]]')
        page = load_page(browser, preview, {KEY: json.dumps(data)}, resume=False)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.locator('#homeScreen').get_by_text('设置与数据', exact=True).click()
        page.locator('[data-action="sub:health"]').click()
        page.locator('[data-health="scan"]').click()
        page.locator('#healthList').wait_for()
        page.locator('[data-filter="target"]').select_option('health_missing')
        rows = page.locator('.health-row')
        assert rows.count() == 30
        page.locator('[data-health="next"]').click()
        assert '31–60' in page.locator('.health-count').inner_text()
        page.locator('[data-health="reset"]').click()
        page.locator('[data-filter="category"]').select_option('math')
        page.locator('[data-filter="text"]').fill('半导体设备')
        assert rows.count() == 1
        assert '第 5 行' in rows.first.inner_text()
        page.set_viewport_size({'width': 860, 'height': 700})
        assert page.locator('#healthCenter').evaluate('element => element.scrollWidth <= element.clientWidth + 1')
        rows.first.click()
        page.locator('#page [data-search-location]').wait_for()
        page.locator('#titlebar [data-action="back"]').click()
        page.locator('#healthList').wait_for()
        assert rows.count() == 1
        assert saved(page)['nodes']['equipment']['body'] == body
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    main()
