"""Check shortcut-local trees, scoped search, navigation and editor retention."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, saved, search_go, wait_saved


def shortcut(page, identifier):
    page.locator(f'#nav [data-shortcut-id="{identifier}"] .nav-item').click()


def assert_root(page, identifier, title):
    assert page.locator('#tree .tree-head strong').inner_text() == title
    assert page.locator(f'#tree [data-node-id="{identifier}"]').is_visible()


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, preview)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.locator('[data-action="module:library"]:visible').click()
        shortcut(page,'macro')
        assert_root(page,'macro','宏观经济')
        assert page.locator('#tree [data-node-id="market"], #tree [data-node-id="industry"]').count() == 0
        page.locator('#tree [data-action="go:macro_0"]').click()
        assert_root(page,'macro','宏观经济')
        assert page.locator('#tree [data-node-id="macro_1"]').is_visible()
        page.locator('#treeQuery').fill('半导体')
        assert page.locator('#tree .tree-open').count() == 0
        page.locator('#treeQuery').fill('')
        page.locator('[data-action="manageShortcuts"]').click()
        page.locator('#shortcutQuery').fill('半导体设备')
        page.locator('#shortcutResults [data-action="toggleShortcut:equipment"]').click()
        page.keyboard.press('Escape')
        shortcut(page,'equipment')
        assert_root(page,'equipment','半导体设备')
        assert page.locator('#tree [data-node-id="electronics"], #tree [data-node-id="semiconductor"]').count() == 0
        assert page.locator('#tree [data-node-id="products_section"]').is_visible()
        page.locator('#treeQuery').fill('风险')
        assert page.locator('#tree [data-node-id="risk_section"]').is_visible()
        assert page.locator('#tree [data-node-id="products_section"]').count() == 0
        page.locator('#treeQuery').fill('')

        # 全库入口、标签、前进后退各自恢复对应的目录范围。
        page.locator('#nav [data-action="module:library"]').click()
        assert page.locator('#tree [data-node-id="market"]').is_visible()
        page.locator('#tabs [data-action="tabGo:macro_0"]').click()
        assert_root(page,'macro','宏观经济')
        page.locator('#titlebar [data-action="back"]').click()
        assert page.locator('#tree .tree-head strong').inner_text() == '资料库'
        page.locator('#titlebar [data-action="forward"]').click()
        assert_root(page,'macro','宏观经济')
        shortcut(page,'equipment')
        page.locator('#tree [data-action="go:products_section"]').click()
        assert_root(page,'equipment','半导体设备')
        wait_saved(page)
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        assert_root(restored,'equipment','半导体设备')
        assert restored.locator('#tree [data-node-id="macro"]').count() == 0
        assert saved(restored)['session']['treeRoots']['products_section'] == 'equipment'
        restored.close()

        # 当前页再次点击自身快捷项只切目录，不重建正在编辑的正文。
        page.locator('#nav [data-action="module:library"]').click()
        search_go(page,'半导体设备','equipment')
        assert page.locator('#tree [data-node-id="macro"]').is_visible()
        page.locator('#page .page-head [data-action="edit"]').click()
        fill_markdown(page,'快捷目录切换期间保留的内容')
        page.evaluate('window.retainedEditor = document.querySelector(".cm-content")')
        shortcut(page,'equipment')
        assert_root(page,'equipment','半导体设备')
        assert page.evaluate('window.retainedEditor === document.querySelector(".cm-content")')
        assert '保留的内容' in page.locator('.cm-content').inner_text()
        page.locator('#titlebar .brand').click()
        page.locator('#titlebar .brand').click()
        assert_root(page,'equipment','半导体设备')
        assert page.evaluate('window.retainedEditor === document.querySelector(".cm-content")')
        page.locator('[data-action="cancelEdit"]').click()
        page.locator('#titlebar [data-action="themeToggle"]').click()
        page.screenshot(path=str(preview.parent / 'release/scoped-shortcut-tree.png'))
        assert not errors, errors
        browser.close()
    print('PASS: local shortcut trees, scoped search, history, restart and retained editor')


if __name__ == '__main__':
    main()
