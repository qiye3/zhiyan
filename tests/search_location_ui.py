"""Verify exact global-search jumps using isolated preview data."""
from pathlib import Path
import json
import os
import sys
from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, wait_saved
from reading_highlight import select_text

SOURCE = '# 搜索定位检查\n\n==原有永久高亮==\n\n' + '\n\n'.join(
    f'第{index}段。研究收入、利润与资本开支，核对现金流和行业周期。'
    for index in range(55)
) + '\n\n这一段包含 **定位独特词**，搜索应直接到这里。\n\n' + '\n\n'.join(
    f'补充第{index}段，观察需求和业务进展。' for index in range(20)
) + '\n\n```python\nimport numpy as np\nresult = np.linalg.solve(matrix, vector)\ndef run():\n    return 12\n```\n\n$$R = \\sum_i D_i s_i$$\n\n最后一段包含另一个定位词。\n\n```zhiyan-flowchart\n{"version":1,"nodes":[{"id":"step","shape":"process","label":"搜索流程节点","x":100,"y":100}],"edges":[]}\n```'


def search_at(page, query, identifier):
    page.keyboard.press('Meta+k')
    page.locator('#globalSearch').fill(query)
    page.locator('[data-action="searchGo:' + identifier + '"]').click()
    page.locator('#globalSearch').wait_for(state='hidden')


def check_visible(page, locator):
    bounds = locator.bounding_box()
    viewport = page.locator('#scroll').bounding_box()
    assert bounds and viewport
    assert bounds['y'] >= viewport['y'] - 3, (bounds, viewport)
    assert bounds['y'] + bounds['height'] <= viewport['y'] + viewport['height'] + 3, (bounds, viewport)
    assert page.locator('#scroll').evaluate('element => element.scrollTop') > 500


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
        preview = Path(sys.argv[1]).resolve()
        setup = load_page(browser, preview)
        data = saved(setup)
        data['nodes']['equipment']['body'] = SOURCE
        for index in range(65):
            identifier = f'paging_{index}'
            data['nodes'][identifier] = dict(data['nodes']['equipment'], id=identifier,
                                            title=f'翻页样本{index:02}', body='用于搜索翻页')
        setup.close()
        page = load_page(browser, preview, {KEY: json.dumps(data, ensure_ascii=False)}, resume=False)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_at(page, '定位独特词', 'equipment')
        marker = page.locator('#page [data-search-location]')
        marker.wait_for()
        assert marker.inner_text() == '定位独特词'
        assert page.locator('#page .md-highlight').inner_text() == '原有永久高亮'
        check_visible(page, marker)
        page.screenshot(path='/private/tmp/zhiyan-search-location/located.png')

        page.keyboard.press('Meta+k')
        search = page.locator('#globalSearch')
        search.fill('定位独特词')
        page.locator('[data-action="searchField:title"]').click()
        assert page.locator('#searchHits .search-hit').count() == 0
        page.locator('[data-action="searchField:body"]').click()
        page.locator('[data-action="searchLocal"]').click()
        assert page.locator('#searchHits .search-hit').count() == 1
        page.locator('[data-action="searchLocal"]').click()
        page.locator('[data-action="searchField:all"]').click()
        search.fill('行业')
        rows = page.locator('#searchHits .search-hit')
        assert rows.count() > 1
        search.press('ArrowDown')
        assert rows.nth(1).get_attribute('aria-current') == 'true'
        search.press('ArrowUp')
        assert rows.first.get_attribute('aria-current') == 'true'
        search.fill('翻页样本')
        page.locator('[data-action="searchMore"]').click()
        assert rows.nth(30).get_attribute('aria-current') == 'true'
        assert search.evaluate('element => document.activeElement === element')
        for _ in range(30):
            search.press('ArrowDown')
        assert rows.nth(60).get_attribute('aria-current') == 'true'
        search.press('Escape')

        search_at(page, 'return 12', 'equipment')
        marker = page.locator('#page [data-search-location]')
        marker.wait_for()
        fragments = page.locator('#page pre [data-search-match]').all_inner_texts()
        assert ''.join(fragments) == 'return 12' and len(fragments) > 1, fragments
        check_visible(page, marker)
        assert page.locator('#page .md-highlight').inner_text() == '原有永久高亮'
        assert not page.locator('#page [data-search-match] [data-search-match]').count()

        search_at(page, r'\sum', 'equipment')
        formula = page.locator('#page .md-math-block[data-search-location]')
        formula.wait_for()
        check_visible(page, formula)
        assert page.locator('#page .katex-error').count() == 0
        assert not page.locator('#page .katex-mathml mark').count()

        search_at(page, '搜索流程节点', 'equipment')
        graph = page.locator('#page .flowchart-preview[data-search-location]')
        graph.wait_for()
        check_visible(page, graph)
        assert page.locator('#page svg mark').count() == 0

        search_at(page, '半导体设备', 'equipment')
        marker = page.locator('#page .page-head h1 [data-search-location]')
        marker.wait_for()
        assert marker.inner_text() == '半导体设备'
        assert page.locator('#scroll').evaluate('element => element.scrollTop') < 30

        page.locator('#page [data-action="toggleFocus"]').click()
        search_at(page, '另一个定位词', 'equipment')
        marker = page.locator('#page [data-search-location]')
        marker.wait_for()
        check_visible(page, marker)
        assert page.locator('#page .reading-document').count() == 1
        assert page.locator('#page .md-highlight').inner_text() == '原有永久高亮'

        page.keyboard.press('Escape')
        page.locator('#titlebar [data-action="showHome"]').click()
        page.locator('#titlebar [data-action="search"]').click()
        page.locator('#globalSearch').fill('定位独特词')
        page.locator('#globalSearch').press('Enter')
        page.locator('#page [data-search-location]').wait_for()
        assert not page.locator('#homeScreen').is_visible()
        check_visible(page, page.locator('#page [data-search-location]'))
        assert saved(page)['nodes']['equipment']['body'] == SOURCE
        select_text(page, '定位独特词')
        page.get_by_role('menuitem', name='高亮', exact=True).click()
        wait_saved(page)
        assert saved(page)['nodes']['equipment']['body'] != SOURCE
        page.keyboard.press('Meta+z')
        wait_saved(page)
        assert saved(page)['nodes']['equipment']['body'] == SOURCE
        assert not errors, errors
        browser.close()
    print('Global search locates body text, code tokens, formulas and titles without changing Markdown')


if __name__ == '__main__':
    main()
