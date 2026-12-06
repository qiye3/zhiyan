"""Exercise category, search and pinned-tab interactions with isolated library data."""
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, search_go
from dictionary_ui import lookup


def drag_before(page, source, target):
    source_bounds = source.bounding_box()
    target_bounds = target.bounding_box()
    page.mouse.move(source_bounds['x'] + 40, source_bounds['y'] + source_bounds['height'] / 2)
    page.mouse.down()
    page.mouse.move(target_bounds['x'] + 40, target_bounds['y'] + 4, steps=12)
    page.mouse.up()


def open_categories(page, identifier):
    page.locator(f'#page [data-node-id="{identifier}"]').click(button='right')
    page.get_by_role('menuitem', name='设置分类', exact=True).click()


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        setup = load_page(browser, preview)
        data = saved(setup)
        setup.close()
        data['fav'] = ['risk_section', 'equipment', 'c600036']
        data['colorCategories'] = [
            {'id': identifier, 'name': title, 'color': color}
            for identifier, title, color in [
                ('red', '重点', '#e5666a'), ('blue', '参考', '#5798e3'), ('green', '教学', '#72b57a')
            ]
        ]
        data['pageCategories'] = {'risk_section': ['red', 'blue'], 'equipment': ['red'], 'c600036': ['green']}
        source = '==永久高亮==\n\n图搜索的正确性需要证明算法满足边界条件。\n\n分类管理不会修改正文。'
        data['nodes']['risk_section']['body'] = source
        term = dict(data['nodes']['risk_section'])
        term.update(id='term_correctness', title='正确性', parent=None, body='正确性的说明', history=[], relations=[], props={
            'term_entry': '1', 'term_definition': '算法输出符合问题定义。', 'term_aliases': 'Correctness',
        })
        data['nodes'][term['id']] = term
        page = load_page(browser, preview, {KEY: json.dumps(data, ensure_ascii=False)}, resume=False)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.locator('#homeScreen [data-action="module:favorites"]').first.click()
        assert page.locator('#page [data-collection-select]').count() == 0
        assert page.locator('#page [data-action="collection:new"]').count() == 0
        assert page.locator('#tree .tree-head [data-action="collection:new"]').count() == 0
        assert page.locator('#tree .collection-folder-heading [aria-label="新增分类"]').count() == 1

        drag_before(page, page.locator('#tree [data-category-id="green"]'), page.locator('#tree [data-category-id="red"]'))
        page.wait_for_function(f"JSON.parse(memory['{KEY}']).colorCategories[0].id === 'green'")
        page.locator('#tree [data-category-id="red"]').click(button='right')
        page.get_by_role('menuitem', name='编辑分类').click()
        assert page.locator('[data-action^="collection:move:"]').count() == 0
        page.locator('#categoryName').fill('重点内容')
        page.locator('[data-action="collection:save"]').click()
        page.locator('#categoryName').wait_for(state='hidden')

        open_categories(page, 'risk_section')
        page.locator('[data-category-option="blue"]').uncheck()
        page.locator('[data-category-option="green"]').check()
        page.locator('[data-action="collection:newFromAssignment"]').click()
        page.locator('#categoryName').fill('新增分类示例')
        page.locator('[data-action="collection:save"]').click()
        new_id = next(category['id'] for category in saved(page)['colorCategories'] if category['name'] == '新增分类示例')
        page.locator(f'[data-category-option="{new_id}"]').wait_for()
        assert page.locator(f'[data-category-option="{new_id}"]').is_checked()
        assert page.locator('[data-category-option="green"]').is_checked()
        assert not page.locator('[data-category-option="blue"]').is_checked()
        page.locator('[data-action="collection:editFromAssignment:red"]').click()
        page.locator('#categoryName').fill('重点笔记')
        page.locator('[data-action="collection:save"]').click()
        page.locator('[data-action="collection:apply"]').click()
        page.wait_for_function(f"JSON.parse(memory['{KEY}']).pageCategories.risk_section.includes('{new_id}')")
        assert saved(page)['nodes']['risk_section']['body'] == source

        page.locator('[data-action="collection:bulk"]').click()
        assert page.locator('[data-collection-select]').count() == 3
        page.locator('[data-collection-select="risk_section"]').check()
        page.locator('[data-collection-select="equipment"]').check()
        page.locator('[data-action="collection:assignSelection"]').click()
        assert page.locator('[data-category-option="green"]').evaluate('element => element.indeterminate')
        page.locator('[data-action="collection:editFromAssignment:green"]').click()
        page.locator('#categoryName').fill('教学资料')
        page.locator('[data-action="collection:save"]').click()
        assert page.locator('[data-category-option="green"]').evaluate('element => element.indeterminate')
        page.locator('[data-action="collection:apply"]').click()
        page.locator('[data-action="collection:bulk"]').click()
        assert page.locator('[data-collection-select]').count() == 0
        assert 'green' not in saved(page)['pageCategories']['equipment']
        page.screenshot(path='/private/tmp/zhiyan-small-fixes-20261206/collections.png')

        page.locator('#titlebar [data-action="search"]').click()
        page.locator('#globalSearch').fill('风险 正确性')
        hit = page.locator('[data-action="searchGo:risk_section"]')
        assert hit.locator('mark').count() >= 2
        hit.click()
        page.locator('#page [data-search-location]').wait_for()
        lookup(page, '正确性')
        assert page.locator('#page .search-match').count() == 0
        assert page.evaluate('getSelection().isCollapsed')
        assert not page.evaluate("Boolean(CSS.highlights?.has('zhiyan-reading-selection'))")
        assert page.locator('.reading-selection-preview').count() == 0
        assert page.locator('#page .md-highlight').inner_text() == '永久高亮'
        page.keyboard.press('Escape')
        search_go(page, '风险 正确性', 'risk_section')
        page.locator('#page .search-match').first.wait_for()
        page.locator('#page .search-match').first.wait_for(state='hidden', timeout=2500)

        page.locator('[data-tab-id="risk_section"]').click(button='right')
        page.get_by_role('menuitem', name='固定标签页', exact=True).click()
        for query, identifier in [('半导体设备', 'equipment'), ('招商银行', 'c600036'), ('产品分类与技术路线', 'products_section')]:
            search_go(page, query, identifier)
        assert page.locator('.tab-strip > .tab').first.get_attribute('data-tab-id') == 'risk_section'
        assert page.locator('.tab.pinned').count() == 1
        assert page.locator('.tab:not(.pinned)').count() <= 3
        assert saved(page)['session']['pinnedTabs'] == ['risk_section']
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        assert restored.locator('.tab.pinned').get_attribute('data-tab-id') == 'risk_section'
        assert saved(restored)['colorCategories'][0]['id'] == 'green'
        restored.close()
        page.locator('[data-tab-id="products_section"]').click(button='right')
        page.get_by_role('menuitem', name='关闭所有标签页', exact=True).click()
        page.wait_for_function("document.querySelectorAll('.tab').length === 1")
        assert page.locator('.tab.pinned.active').get_attribute('data-tab-id') == 'risk_section'
        page.locator('.tab-pin').click()
        page.locator('.tab-close').click()
        page.wait_for_function("document.querySelectorAll('.tab').length === 0")
        assert saved(page)['nodes']['risk_section']['body'] == source
        assert not errors, errors
        browser.close()
    print('Category reorder/edit, inline category management, opt-in bulk mode, multiword search, lookup cleanup and tab pins verified.')


if __name__ == '__main__':
    main()
