"""Exercise compact page menus without touching the formal knowledge library."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, search_go, saved, wait_saved
from dual_pane import open_right
from reading_highlight import select_text


def page_menu(page, pane='#page'):
    page.evaluate('getSelection().removeAllRanges()')
    target = page.locator(pane + ' .doc p').last
    if page.locator(pane + ' .cm-content').count():
        target = page.locator(pane)
        target.click(button='right', position={'x': 4, 'y': 80})
    else:
        target.click(button='right')
    menu = page.get_by_role('menu', name='页面操作', exact=True)
    menu.wait_for()
    return menu


def choose(page, label, pane='#page'):
    menu = page_menu(page, pane)
    menu.get_by_role('menuitem', name=label, exact=True).click()


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
        page = load_page(browser, Path(sys.argv[1]).resolve())
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        source = '\n\n'.join(f'第{index}段：观察现金流变化和利润。' for index in range(50))
        fill_markdown(page, source)
        page.locator('[data-action="cancelEdit"]').click()
        menu = page_menu(page)
        assert menu.bounding_box()['width'] <= 260
        assert menu.bounding_box()['height'] < 230
        before = page.locator('#scroll').evaluate('element => element.scrollTop')
        menu.get_by_role('menuitem', name='收藏', exact=True).click()
        wait_saved(page)
        assert 'risk_section' in saved(page)['fav']
        assert abs(page.locator('#scroll').evaluate('element => element.scrollTop') - before) < 3
        page.locator('#treeQuery').fill('没有匹配的目录')
        choose(page, '在目录中定位')
        located = page.locator('#tree .tree-located[data-node-id="risk_section"]')
        located.wait_for()
        assert page.locator('#treeQuery').input_value() == ''
        assert located.is_visible()
        choose(page, '双栏阅读')
        assert 'reading-columns' in page.locator('#page').get_attribute('class')
        choose(page, '全屏阅读')
        assert not page.locator('#tree').is_visible()
        choose(page, '在目录中定位')
        assert page.locator('#tree').is_visible()
        choose(page, '切换编辑模式')
        content = page.locator('#page .cm-content')
        assert content.count() == 1
        page.evaluate('window.previousEditor = document.querySelector("#page .cm-editor")')
        choose(page, '取消收藏')
        assert page.evaluate('window.previousEditor === document.querySelector("#page .cm-editor")')
        assert saved(page)['nodes']['risk_section']['body'] == source
        content.press('Meta+Home')
        page.keyboard.down('Shift')
        page.keyboard.press('ArrowRight')
        page.keyboard.press('ArrowRight')
        page.keyboard.press('ArrowRight')
        page.keyboard.up('Shift')
        content.locator('.cm-line').first.click(button='right', position={'x': 8, 'y': 6})
        page.get_by_role('menuitem', name='剪切', exact=True).click()
        content.press('Meta+z')
        choose(page, '切换阅读模式')
        assert not page.locator('#page .cm-content').count()
        select_text(page, '现金流')
        assert page.get_by_role('menuitem', name='高亮', exact=True).count() == 1
        assert page.get_by_role('menuitem', name='在目录中定位', exact=True).count() == 1
        page.keyboard.press('Escape')
        open_right(page, '半导体设备', 'equipment')
        choose(page, '收藏', '#sidePane')
        wait_saved(page)
        assert 'equipment' in saved(page)['fav'] and 'risk_section' not in saved(page)['fav']
        choose(page, '设置彩色标记', '#sidePane')
        page.locator('[data-category-option="color_red"]').check()
        page.locator('[data-action="collection:apply"]').click()
        wait_saved(page)
        assert saved(page)['pageCategories']['equipment'] == ['color_red']
        choose(page, '双栏阅读', '#sidePane')
        assert 'book-columns' in page.locator('#sidePane .doc').get_attribute('class')
        choose(page, '全屏阅读', '#sidePane')
        assert 'side-focus-mode' in page.locator('#app').get_attribute('class')
        assert not page.locator('.primary-pane').is_visible()
        choose(page, '退出全屏阅读', '#sidePane')
        assert page.locator('.primary-pane').is_visible()
        choose(page, '在目录中定位', '#sidePane')
        assert page.locator('#tree .tree-located[data-node-id="equipment"]').count() == 1
        assert saved(page)['session']['current'] == 'risk_section'
        page.locator('[data-action="shortcutGo:personal"]').click(button='right')
        compact = page.get_by_role('menu', name='快捷访问操作')
        assert compact.bounding_box()['width'] <= 260 and compact.bounding_box()['height'] < 90
        page.keyboard.press('Escape')
        assert not errors, errors
        browser.close()
    print('Page menus, directory location, reading layouts, side-pane targeting and compact sizing verified')


if __name__ == '__main__':
    main()
