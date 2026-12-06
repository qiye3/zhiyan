"""Exercise the main research flow against isolated browser preview storage."""
from pathlib import Path
import json
import os
import sys
import tempfile

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, search_go, saved, wait_saved, open_company_list


def main():
    preview = Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, preview)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        assert page.locator('#homeScreen h1').inner_text() == '首页'
        search_go(page, '002371', 'c002371')
        page.locator('#page .page-head [data-action="edit"]').click()
        fill_markdown(page, '## 主营业务\n\n自动化测试研究内容。')
        page.locator('[data-action="cancelEdit"]').click()
        wait_saved(page)
        page.locator('#page [data-action="sub:history"]').click()
        assert page.locator('[data-action="revision:0"]').count() == 1
        open_company_list(page)
        assert page.locator('[data-company-row="c002371"]').is_visible()
        assert page.locator('[data-action="compareSelected"], #selectAll').count() == 0
        csv = Path(directory) / 'stocks.csv'
        csv.write_text('stock_code,stock_name,exchange,board,industry_l1,industry_l2,industry_l3,source,as_of_date\n002371,北方华创,SZSE,主板,电子,半导体,半导体设备,测试,2026-11-28\n600000,虚拟导入样本,SSE,主板,银行,股份制银行,,测试,2026-11-28', encoding='utf-8')
        page.locator('[data-action="module:settings"]:visible').click()
        page.locator('[data-action="import"]').click()
        page.locator('#filePicker').set_input_files(str(csv))
        page.get_by_role('heading', name='导入股票名单', exact=True).wait_for()
        assert '新增 1，更新 1' in page.locator('#modalRoot').inner_text()
        page.locator('[data-action="commitImport"]').click()
        page.wait_for_function("document.querySelector('#page').textContent.includes('虚拟导入样本')")
        assert saved(page)['nodes']['c002371']['body'].endswith('自动化测试研究内容。')
        page.locator('[data-action="module:settings"]:visible').click()
        page.locator('summary', has_text='高级选项').click()
        with page.expect_download() as download:
            page.locator('[data-action="backup"]').click()
        exported = json.loads(Path(download.value.path()).read_text())
        assert exported['nodes']['c002371']['body'].endswith('自动化测试研究内容。')
        assert sum(node['type'] == 'company' for node in exported['nodes'].values()) == 26
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        search_go(restored, '002371', 'c002371')
        assert '自动化测试研究内容' in restored.locator('#page .doc').inner_text()
        assert not errors, errors
        browser.close()
    print('PASS: navigation, writing/history, company browsing, CSV upsert, JSON export and restart')


if __name__ == '__main__':
    main()
