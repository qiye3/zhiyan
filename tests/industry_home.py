"""Check restored industry home pages with real navigation and isolated preview data."""
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import KEY, load_page, saved, search_go, wait_saved


def assert_overview(page):
    page.locator('.industry-overview').wait_for()
    for section in ['.industry-intro', '.industry-fields', '.industry-research', '.industry-companies', '.industry-related']:
        assert page.locator(section).is_visible(), section
    assert page.locator('[data-action="sub:overview"]').inner_text() == '行业概览'


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, preview)
        page.set_viewport_size({'width': 1500, 'height': 1040})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '电子', 'electronics')
        assert_overview(page)
        assert page.locator('.industry-folders [data-action="go:semiconductor"]').count() == 1
        empty_folder = page.locator('.industry-folders [data-action="go:elec_0"]')
        assert '0 家公司' in empty_folder.inner_text()
        empty_folder.click()
        assert_overview(page)
        assert page.locator('#page .page-head h1').inner_text() == '消费电子'
        assert '暂无关联公司' in page.locator('.industry-companies').inner_text()
        assert '暂无研究条目' in page.locator('.industry-research').inner_text()
        page.locator('#titlebar [data-action="back"]').click()
        assert_overview(page)
        page.locator('#titlebar [data-action="themeToggle"]').click()
        wait_saved(page)
        page.screenshot(path=str(preview.parent / 'release/industry-folders.png'))

        search_go(page, '半导体设备', 'equipment')
        assert_overview(page)
        assert page.locator('.industry-metrics .metric .num').first.inner_text() == '5'
        assert page.locator('.industry-research .list-row').count() == 7
        assert page.locator('.industry-companies .list-row').count() == 5
        assert '半导体设备是用于' in page.locator('.industry-introduction').inner_text()
        page.locator('.industry-companies [data-action="go:c002371"]').click()
        page.locator('#page .page-head h1').wait_for()
        assert page.locator('#page .page-head h1').inner_text() == '北方华创'
        page.locator('#titlebar [data-action="back"]').click()
        assert_overview(page)
        page.locator('.industry-companies [data-action="sub:stocks"]').click()
        page.locator('.company-heading h2').wait_for()
        assert page.locator('[data-company-row]').count() == 5
        page.locator('#titlebar [data-action="back"]').click()
        assert_overview(page)
        page.locator('.industry-related [data-action="go:chain_0"]').click()
        assert page.locator('#page .page-head h1').inner_text() == '半导体产业链'
        page.locator('#titlebar [data-action="back"]').click()
        assert_overview(page)

        page.locator('.industry-research [data-action="newChild:equipment"]').click()
        page.locator('#newTitle').fill('毛利率观察')
        page.locator('[data-action="confirmNew"]').click()
        page.get_by_role('heading', name='毛利率观察', exact=True).wait_for()
        wait_saved(page)
        identifier = saved(page)['session']['current']
        assert saved(page)['nodes'][identifier]['parent'] == 'equipment'
        page.locator('#page .page-head [data-action="edit"]').click()
        fill_markdown(page, '比较订单结构与毛利率的变化。')
        page.locator('[data-action="cancelEdit"]').click()
        page.locator('#titlebar [data-action="back"]').click()
        assert_overview(page)
        assert page.locator('.industry-research .list-row').count() == 8
        assert page.locator(f'.industry-research [data-action="go:{identifier}"]').count() == 1
        page.locator('#page [data-action="toggleFocus"]').click()
        assert page.locator('.reading-document').is_visible()
        assert page.locator('.industry-overview').count() == 0
        page.keyboard.press('Escape')
        assert_overview(page)
        page.locator('.industry-intro [data-action="edit"]').click()
        assert page.locator('.cm-content').is_visible()
        assert page.locator('.industry-overview').count() == 0
        border = page.locator('#markdownEditor').evaluate('element => getComputedStyle(element).borderTopWidth')
        assert border == '0px'
        page.locator('[data-action="cancelEdit"]').click()
        assert_overview(page)
        if not saved(page)['dark']:
            page.locator('#titlebar [data-action="themeToggle"]').click()
        wait_saved(page)
        page.locator('#toastRoot .toast').wait_for(state='hidden')
        page.screenshot(path=str(preview.parent / 'release/industry-home.png'))

        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        workspace = json.loads(memory[KEY])
        workspace['nodes']['equipment']['relations'].remove('chain_0')
        workspace['nodes']['chain_0']['relations'].remove('equipment')
        memory[KEY] = json.dumps(workspace, ensure_ascii=False)
        restored = load_page(browser, preview, memory)
        assert_overview(restored)
        assert restored.locator('.industry-related [data-action="go:chain_0"]').count() == 0
        assert restored.locator(f'.industry-research [data-action="go:{identifier}"]').count() == 1
        restored.set_viewport_size({'width': 900, 'height': 700})
        assert restored.locator('.industry-research').is_visible()
        assert restored.locator('#page').evaluate('element => element.scrollWidth <= element.clientWidth')
        assert not errors, errors
        browser.close()
    print('PASS: populated and empty industry homes, folder and company links, research creation, actual associations and immersive reading')


if __name__ == '__main__':
    main()
