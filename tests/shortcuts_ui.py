"""Exercise editable shortcuts, clean folder labels and the homepage logo toggle."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, saved, wait_saved


def shortcut(page, identifier):
    return page.locator(f'#nav [data-shortcut-id="{identifier}"]')


def main():
    preview = Path(sys.argv[1]).resolve()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, preview)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.locator('[data-action="module:library"]:visible').click()
        original = saved(page)['nodes']
        expected = ['macro','market','industry','chain','theme','method','cases','personal','sources']
        assert page.locator('#nav [data-shortcut-id]').evaluate_all('elements => elements.map(element => element.dataset.shortcutId)') == expected
        assert page.locator('#nav .nav-primary .nav-item').all_text_contents() == ['首页','收藏','最近访问','资料库','公司']
        assert page.locator('#nav .shortcuts-section [data-action="module:favorites"], #nav .shortcuts-section [data-action="module:recent"]').count() == 0
        assert page.locator('#nav [data-shortcut-remove]').count() == 0
        shortcut(page,'macro').hover()
        row_width = shortcut(page,'macro').bounding_box()['width']
        shortcut(page,'macro').locator('.nav-item').click(position={'x':row_width-3,'y':15})
        assert shortcut(page,'macro').is_visible()
        assert saved(page)['session']['current'] == 'macro'
        shortcut(page,'industry').locator('.nav-item').click()
        assert page.locator('.industry-groups .industry-folder').count() == 31
        for text in page.locator('.industry-folder').all_text_contents():
            assert '细分领域' not in text
            assert '篇研究' not in text
        shortcut(page,'macro').click(button='right')
        page.get_by_role('menuitem', name='取消固定', exact=True).click()
        page.wait_for_function('!document.querySelector("[data-shortcut-id=macro]")')
        page.locator('[data-action="manageShortcuts"]').click()
        page.locator('#shortcutQuery').fill('行业研究')
        assert page.locator('#shortcutResults [data-action="toggleShortcut:industry"]').is_disabled()
        page.locator('#shortcutQuery').fill('半导体设备')
        page.locator('#shortcutResults [data-action="toggleShortcut:equipment"]').click()
        assert page.locator('#shortcutResults [aria-pressed="true"]').count() == 1
        page.keyboard.press('Escape')
        shortcut(page,'equipment').locator('.nav-item').click()
        assert page.locator('[data-action="sub:comparison"], [data-action="comparePeers"]').count() == 0
        page.locator('#page .page-head [data-action="edit"]').click()
        fill_markdown(page,'快捷访问操作期间保留的研究正文')
        page.evaluate('window.retainedEditor = document.querySelector(".cm-content")')
        shortcut(page,'theme').click(button='right')
        page.get_by_role('menuitem', name='取消固定', exact=True).click()
        page.wait_for_function('!document.querySelector("[data-shortcut-id=theme]")')
        assert page.evaluate('window.retainedEditor === document.querySelector(".cm-content")')
        assert '保留的研究正文' in page.locator('.cm-content').inner_text()

        # Logo 从工作区进入首页，再次点击复用原编辑器。
        page.locator('#titlebar .brand').click()
        assert page.locator('#homeScreen').is_visible()
        page.locator('#titlebar .brand').click()
        assert page.locator('.main').is_visible()
        assert page.evaluate('window.retainedEditor === document.querySelector(".cm-content")')
        page.locator('[data-action="cancelEdit"]').click()
        page.locator('#nav .nav-primary [data-action="module:recent"]').click()
        assert page.locator('#page .page-head h1').inner_text() == '最近访问'
        assert page.locator('#page [data-action="go:equipment"]').is_visible()
        page.locator('#page [data-action="go:equipment"]').click()
        page.locator('#page .page-head [data-action="pageMenu"]').click()
        assert '与同行对比' not in page.locator('#modalRoot').inner_text()
        page.keyboard.press('Escape')
        page.locator('#nav [data-action="module:companies"]').click()
        for text in page.locator('.industry-folder').all_text_contents():
            assert '篇研究' not in text and '细分领域' not in text
        page.locator('#page [data-action="industryList:all"]').click()
        assert page.locator('[data-company-row]').count() == 25
        assert page.locator('.company-table input[type="checkbox"], #companySelection').count() == 0
        page.locator('[data-company-row="c002371"] .company-name').click()
        assert page.locator('.company-peers').is_visible()
        assert page.locator('[data-action="comparePeers"]').count() == 0

        # 正文条目仍可右键固定，改名后保持相同目标。
        page.locator('#treeQuery').fill('半导体设备')
        page.locator('#tree [data-node-id="equipment"]').click(button='right')
        page.get_by_role('menuitem', name='取消固定', exact=True).click()
        page.wait_for_function('!document.querySelector("[data-shortcut-id=equipment]")')
        page.locator('#tree [data-node-id="equipment"]').click(button='right')
        page.get_by_role('menuitem', name='固定到快捷访问', exact=True).click()
        shortcut(page,'equipment').wait_for()
        page.locator('#tree [data-node-id="equipment"]').click(button='right')
        page.get_by_role('menuitem', name='重命名', exact=True).click()
        page.locator('#nodeName').fill('设备研究')
        page.keyboard.press('Enter')
        page.wait_for_function('document.querySelector("[data-shortcut-id=equipment] .nav-item").textContent.includes("设备研究")')
        wait_saved(page)
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        assert shortcut(restored,'equipment').locator('.nav-item').inner_text() == '设备研究'
        assert shortcut(restored,'macro').count() == 0
        assert restored.locator('#nav .nav-primary [data-action="module:recent"]').is_visible()
        assert saved(restored)['nodes']['c002371'] == original['c002371']
        clean = load_page(browser, preview)
        clean.locator('[data-action="module:library"]:visible').click()
        shortcut(clean,'industry').locator('.nav-item').click()
        clean.locator('#titlebar [data-action="themeToggle"]').click()
        clean.screenshot(path=str(preview.parent / 'release/shortcuts-and-folders.png'))
        assert not errors, errors
        browser.close()
    print('PASS: fixed primary navigation, right-click-only unpinning and persistent shortcuts')


if __name__ == '__main__':
    main()
