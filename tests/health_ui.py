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
        data['nodes']['derived'] = dict(
            data['nodes']['equipment'], id='derived', title='示例派生词条', body='- 来源：[[equipment#验收]]',
            props={'term_entry': '1', 'term_domain': '数学', 'term_definition': '示例'},
        )
        page = load_page(browser, preview, {KEY: json.dumps(data)}, resume=False)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.locator('#homeScreen').get_by_text('设置与数据', exact=True).click()
        page.locator('[data-action="sub:health"]').click()
        page.locator('[data-health="scan"]').click()
        page.locator('#healthList').wait_for()
        page.locator('[data-action="healthView:sources"]').click()
        page.locator('[data-health="track"]').click()
        page.wait_for_function("JSON.parse(memory['zhiyan-workspace-development-v1']).healthPreferences.sources.length > 0")
        assert any('derived' in group['ids'] for group in saved(page)['healthPreferences']['sources'])
        page.locator('[data-action="healthView:links"]').click()
        search = page.locator('[data-filter="text"]')
        search.fill('health_missing')
        rows = page.locator('.health-row')
        assert rows.count() == 40
        page.locator('[data-health="more"]').click()
        assert rows.count() == 80
        page.locator('[data-health="bulk"]').click()
        page.locator('[data-health="all"]').click()
        page.locator('[data-health="plan"]').click()
        page.wait_for_function("JSON.parse(memory['zhiyan-workspace-development-v1']).healthPreferences.planned.includes('health_missing')")
        page.locator('[data-action="healthView:planned"]').click()
        assert page.locator('#healthCount').inner_text() == '86 项'
        page.locator('[data-action="healthView:math"]').click()
        search.fill('半导体设备')
        assert rows.count() == 1
        assert '第 5 行' in rows.first.inner_text()
        page.locator('[data-health="details"]').first.click()
        assert 'badcommand' in page.locator('.health-detail:visible').inner_text()
        page.locator('[data-health="single"]').first.click()
        page.locator('[data-action="healthView:ignored"]').click()
        assert rows.count() == 1
        page.locator('[data-health="details"]').first.click()
        page.locator('[data-health="single"]').first.click()
        page.locator('[data-action="healthView:math"]').click()
        search.fill('半导体设备')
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
