"""Exercise grouped folders and restored research pages in isolated browser storage."""
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, wait_saved, set_tab_limit


def folder(page, identifier):
    page.locator(f'#page [data-action="companyFolder:{identifier}"]').click()
    page.wait_for_function(f"JSON.parse(memory['{KEY}']).session.companyFolder === '{identifier}'")


def title(page, expected):
    assert page.locator('#page .page-head h1').inner_text() == expected


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, preview)
        set_tab_limit(page,8)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        original = saved(page)['nodes']
        page.locator('[data-action="module:companies"]:visible').click()
        title(page, '公司')
        assert page.locator('.industry-group-section').count() == 8
        assert page.locator('.industry-groups .industry-folder').count() == 31
        assert page.locator('#tree .company-tree-row').count() == 8
        assert page.locator('#tree [data-action="toggleEmptyIndustries"]').count() == 0
        page.locator('#titlebar [data-action="themeToggle"]').click()
        page.screenshot(path=str(preview.parent / 'release/company-groups.png'))
        assert page.locator('#page [data-action="companyFolder:group_technology"]').count() == 0
        folder(page, 'electronics')
        title(page, '电子')
        assert '0 家公司' in page.locator('#page [data-action="companyFolder:elec_0"]').inner_text()
        folder(page, 'elec_0')
        title(page, '消费电子')
        assert '暂无直属公司' in page.locator('.directory-companies').inner_text()
        page.locator('#titlebar [data-action="back"]').click()
        title(page, '电子')
        page.locator('#titlebar [data-action="forward"]').click()
        title(page, '消费电子')
        folder(page, 'electronics')
        folder(page, 'semiconductor')
        folder(page, 'equipment')
        title(page, '半导体设备')
        page.keyboard.press('Meta+n')
        assert page.locator('#newParent').input_value() == 'equipment'
        page.keyboard.press('Escape')
        assert page.locator('.company-card').count() == 5
        assert page.locator('.directory-research .list-row').count() == 7
        assert page.locator('[data-tab-id]').count() == 1
        page.screenshot(path=str(preview.parent / 'release/company-folders.png'))

        # 标签往返、浏览历史和重开分别恢复同一目录与滚动位置。
        page.evaluate('document.querySelector("#scroll").scrollTop = 180')
        page.wait_for_timeout(100)
        scroll = page.locator('#scroll').evaluate('element => element.scrollTop')
        page.locator('#page [data-action="go:c002371"]').click()
        title(page, '北方华创')
        assert page.locator('.company-overview').is_visible()
        assert page.locator('.company-framework .company-research-field').count() == 6
        assert '半导体设备' in page.locator('.company-information').inner_text()
        assert page.locator('.company-peers [data-action="go:c688012"]').count() == 1
        assert page.locator('#page .subnav [data-action="sub:sources"]').count() == 1
        page.screenshot(path=str(preview.parent / 'release/company-overview.png'))
        page.locator('#tabs [data-action="tabGo:companyLibrary"]').click()
        title(page, '半导体设备')
        assert abs(page.locator('#scroll').evaluate('element => element.scrollTop') - scroll) < 2
        page.locator('#titlebar [data-action="back"]').click()
        title(page, '北方华创')
        page.locator('#titlebar [data-action="back"]').click()
        title(page, '半导体设备')
        assert page.locator('.company-directory').is_visible()
        wait_saved(page)
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        title(restored, '半导体设备')
        assert restored.locator('#tree [data-action="companyFolder:equipment"]').is_visible()
        assert saved(restored)['nodes'] == original
        restored.close()

        # 行业研究沿用原 ID；公司列表限定在当前行业。
        page.locator('#page [data-action="go:equipment"]').click()
        for sub in ['overview','children','stocks','chain','relations','sources','history']:
            assert page.locator(f'#page .subnav [data-action="sub:{sub}"]').count() == 1
        page.locator('#page .subnav [data-action="sub:stocks"]').click()
        assert page.locator('[data-company-row]').count() == 5
        page.locator('.company-heading h2').wait_for()
        assert page.locator('[data-action="sub:comparison"], [data-action="comparePeers"]').count() == 0
        page.locator('#page .subnav [data-action="sub:sources"]').click()
        assert '参考资料' in page.locator('#page').inner_text()
        page.locator('#page .subnav [data-action="sub:chain"]').click()
        page.locator('.value-chain [data-action="go:c002371"]').click()
        page.locator('#titlebar [data-action="back"]').click()
        assert page.locator('.chain-section').is_visible()

        # 目录里的右键重命名继续作用于原节点，分类分组保持稳定。
        page.locator('#tabs [data-action="tabGo:companyLibrary"]').click()
        folder(page, 'electronics')
        folder(page, 'group_technology')
        page.locator('#page [data-node-id="electronics"]').click(button='right')
        page.get_by_role('menuitem', name='重命名', exact=True).click()
        page.locator('#nodeName').fill('电子产业研究')
        page.keyboard.press('Enter')
        page.wait_for_function(f"JSON.parse(memory['{KEY}']).nodes.electronics.title === '电子产业研究'")
        assert page.locator('#page [data-action="companyFolder:electronics"]').is_visible()
        assert saved(page)['nodes']['electronics']['parent'] == 'industry'
        assert saved(page)['nodes']['c002371']['industry'] == 'equipment'

        # 自建分类不被八大研究分组吞掉；空分组仍保留。
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        workspace = json.loads(memory[KEY])
        workspace['nodes']['custom_sector'] = {
            'id':'custom_sector', 'title':'自建方向', 'type':'industry', 'parent':'industry',
            'body':'', 'status':'待研究', 'tags':[], 'props':{}, 'relations':[], 'history':[],
        }
        workspace['session'].update(current='companyLibrary', companyFolder='root', homeVisible=False)
        memory[KEY] = json.dumps(workspace, ensure_ascii=False)
        custom = load_page(browser, preview, memory)
        assert custom.locator('.industry-group-section').count() == 9
        assert custom.locator('.industry-groups .industry-folder').count() == 32
        assert custom.locator('#page [data-action="companyFolder:custom_sector"]').is_visible()
        folder(custom, 'custom_sector')
        custom.locator('#tree [data-node-id="custom_sector"]').click(button='right')
        custom.get_by_role('menuitem', name='移入回收站', exact=True).click()
        custom.locator('[data-action="confirmAction"]').click()
        custom.wait_for_function(f"JSON.parse(memory['{KEY}']).session.companyFolder === 'root'")
        title(custom, '公司')
        custom.set_viewport_size({'width':900, 'height':700})
        assert custom.locator('#page').evaluate('element => element.scrollWidth <= element.clientWidth')
        assert not errors, errors
        browser.close()
    print('PASS: grouped folders, history, persistence, contextual actions and research navigation')


if __name__ == '__main__':
    main()
