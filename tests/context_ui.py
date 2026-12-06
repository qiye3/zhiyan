"""Exercise contextual actions and the borderless editor with isolated preview storage."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, search_go, saved, wait_saved, set_tab_limit


def context(page, locator, label):
    locator.click(button='right')
    menu = page.get_by_role('menu')
    menu.get_by_role('menuitem', name=label, exact=True).click()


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
        for query, identifier in [('半导体设备','equipment'), ('经济运行机制','macro_0'), ('002371','c002371'), ('产品分类与技术路线','products_section')]:
            search_go(page, query, identifier)
        page.locator('#tabs [data-action="tabGo:equipment"]').click()
        page.locator('#page [data-action="edit"]').first.click()
        page.locator('[data-action="editorMode:source"]').click()
        fill_markdown(page, '当前笔记的正文')
        page.keyboard.press('End')
        page.keyboard.insert_text('撤销标记')
        page.evaluate('window.originalEditor = document.querySelector(".cm-content")')
        context(page, page.locator('[data-tab-id="c002371"]'), '关闭右侧标签页')
        assert page.locator('[data-tab-id="products_section"]').count() == 0
        assert page.evaluate('window.originalEditor === document.querySelector(".cm-content")')
        page.locator('.cm-content').click()
        page.keyboard.press('Meta+z')
        assert '撤销标记' not in page.locator('.cm-content').inner_text()
        page.locator('#tabs [data-action="tabGo:equipment"]').click()
        assert page.evaluate('window.originalEditor === document.querySelector(".cm-content")')

        if page.locator('[data-action="expand:macro"]').get_attribute('aria-label').startswith('展开'):
            page.locator('[data-action="expand:macro"]').click()
        context(page, page.locator('#tree [data-node-id="macro_0"]'), '重命名')
        page.locator('#nodeName').fill('重命名的后台条目')
        page.keyboard.press('Enter')
        page.wait_for_function("!document.querySelector('#nodeName')")
        assert saved(page)['nodes']['macro_0']['title'] == '重命名的后台条目'
        assert page.locator('.editor-title').inner_text() == '半导体设备'
        assert page.evaluate('window.originalEditor === document.querySelector(".cm-content")')
        context(page, page.locator('#tree [data-node-id="products_section"]'), '移动到…')
        page.locator('#moveTarget').select_option('personal')
        page.locator('[data-action="confirmMove:products_section"]').click()
        page.wait_for_function("!document.querySelector('#moveTarget')")
        assert saved(page)['nodes']['products_section']['parent'] == 'personal'
        if page.locator('[data-action="expand:personal"]').get_attribute('aria-label').startswith('展开'):
            page.locator('[data-action="expand:personal"]').click()
        context(page, page.locator('#tree [data-node-id="products_section"]'), '移入回收站')
        assert '产品分类与技术路线' in page.locator('#modalRoot').inner_text()
        page.locator('[data-action="confirmAction"]').click()
        page.wait_for_function("JSON.parse(memory['zhiyan-workspace-development-v1']).nodes.products_section.deleted")
        assert page.locator('.editor-title').inner_text() == '半导体设备'
        assert page.evaluate('window.originalEditor === document.querySelector(".cm-content")')

        assert page.locator('#page .page-head, #page .crumb, .editor-caption').count() == 0
        assert '实时排版' not in page.locator('#page').inner_text()
        border = page.locator('#markdownEditor').evaluate('element => ({border:getComputedStyle(element).borderTopWidth,radius:getComputedStyle(element).borderRadius})')
        assert border == {'border':'0px','radius':'0px'}
        fill_markdown(page, '保持这段原文')
        page.locator('[data-action="insertHeading"]').click()
        assert '## 保持这段原文' in page.locator('.cm-content').inner_text()
        page.keyboard.press('Meta+z')
        assert page.locator('.cm-content').inner_text().strip() == '保持这段原文'
        page.locator('[data-action="toggleFocus"]').click()
        for selector in ['#nav','#tree','#titlebar','#tabs','#statusbar']:
            assert not page.locator(selector).is_visible(), selector
        assert page.locator('.cm-content').is_visible()
        page.keyboard.press('Escape')
        assert page.locator('#tabs').is_visible()
        assert page.locator('#tree').is_visible()
        assert page.evaluate('window.originalEditor === document.querySelector(".cm-content")')

        if not saved(page)['dark']:
            page.locator('#titlebar [data-action="themeToggle"]').click()
        page.locator('[data-action="editorMode:live"]').click()
        fill_markdown(page, '# 研究笔记\n\n需求变化应结合订单、客户验证与交付节奏判断。\n\n## 一个问题\n\n- 记录观察\n- 整理资料\n- 写下判断')
        page.locator('#page').click(position={'x':6,'y':70})
        page.screenshot(path=str(preview.parent / 'release/editor-current.png'))
        page.locator('[data-action="toggleFocus"]').click()
        page.screenshot(path=str(preview.parent / 'release/editor-focus.png'))
        page.keyboard.press('Escape')
        latest = page.locator('.cm-content').inner_text()
        context(page, page.locator('[data-tab-id="c002371"]'), '关闭其他标签页')
        assert page.locator('[data-tab-id]').count() == 1
        assert page.locator('[data-tab-id="c002371"]').count() == 1
        assert saved(page)['nodes']['equipment']['body'].startswith('# 研究笔记')
        assert saved(page)['session']['current'] == 'c002371'
        page.keyboard.press('Meta+w')
        assert page.locator('[data-tab-id]').count() == 0
        assert page.locator('#homeScreen h1').inner_text() == '首页'
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        assert restored.locator('[data-tab-id]').count() == 0
        restored.close()

        search_go(page, '重命名的后台条目', 'macro_0')
        search_go(page, '002371', 'c002371')
        page.locator('#tabs [data-action="tabList"]').click()
        assert page.get_by_role('menuitem', name='重命名的后台条目', exact=True).count() == 1
        page.keyboard.press('Escape')
        assert page.get_by_role('menu').count() == 0
        page.locator('#page .page-head [data-action="edit"]').click()
        fill_markdown(page, '关闭前必须保留的最后输入')
        page.evaluate('window.failWrites = true')
        context(page, page.locator('[data-tab-id="c002371"]'), '关闭标签页')
        page.get_by_role('heading', name='尚有未保存修改').wait_for()
        assert page.locator('[data-tab-id="c002371"]').count() == 1
        assert '关闭前必须保留的最后输入' in page.locator('.cm-content').inner_text()
        page.evaluate('window.failWrites = false')
        page.locator('#modalRoot [data-action="closeModal"]').first.click()
        context(page, page.locator('[data-tab-id="c002371"]'), '关闭标签页')
        page.wait_for_function("!document.querySelector('[data-tab-id=\"c002371\"]')")
        assert saved(page)['nodes']['c002371']['body'] == '关闭前必须保留的最后输入'
        search_go(page, '002371', 'c002371')
        search_go(page, '半导体设备', 'equipment')
        context(page, page.locator('[data-tab-id="c002371"]'), '关闭左侧标签页')
        assert page.locator('[data-tab-id="macro_0"]').count() == 0
        page.locator('[data-tab-id="c002371"]').click(button='right')
        assert page.get_by_role('menuitem', name='关闭左侧标签页', exact=True).is_disabled()
        page.keyboard.press('Escape')
        context(page, page.locator('[data-tab-id="c002371"]'), '关闭所有标签页')
        assert page.locator('[data-tab-id]').count() == 0
        page.locator('[data-action="module:companies"]:visible').click()
        search_go(page, '半导体设备', 'equipment')
        context(page, page.locator('[data-tab-id="equipment"]'), '关闭标签页')
        assert page.locator('#tree [data-action="industryList:all"]').count() == 1
        assert not errors, errors
        browser.close()
    print('PASS: tab close boundaries, targeted item actions, undo retention, focus mode, borderless editing and save-failure protection')


if __name__ == '__main__':
    main()
