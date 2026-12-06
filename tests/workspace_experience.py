"""Exercise full-window home, company browsing and focused reading with isolated data."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, search_go, saved, wait_saved, open_company_list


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
        assert page.locator('#homeScreen').is_visible()
        assert not page.locator('.main').is_visible()
        assert page.locator('[data-tab-id="home"]').count() == 0
        assert page.locator('#titlebar').bounding_box()['height'] == 48
        open_company_list(page)
        assert page.locator('.company-heading h1').inner_text() == '全部公司'
        assert page.locator('#companyCount').inner_text() == '25 家公司'
        assert page.locator('#industryFilter, #statusFilter').count() == 0
        assert page.locator('#companySelection, #selectAll').count() == 0
        assert page.locator('.company-pagination').count() == 0

        open_company_list(page,'electronics')
        assert page.locator('.company-heading h1').inner_text() == '电子'
        assert page.locator('#companyCount').inner_text() == '10 家公司'
        open_company_list(page,'banking')
        assert page.locator('.company-heading h1').inner_text() == '银行'
        assert page.locator('[data-company-row]').count() == 2
        open_company_list(page,'equipment')
        page.locator('#stockSearch').fill('002371')
        assert page.locator('[data-company-row]').count() == 1
        page.locator('[data-action="companyMenu"]').click()
        with page.expect_download() as download:
            page.get_by_role('menuitem', name='导出当前名单', exact=True).click()
        exported = Path(download.value.path()).read_text(encoding='utf-8-sig')
        assert '002371' in exported
        assert '600036' not in exported
        page.locator('.company-row .company-products').click()
        page.locator('#page .page-head h1').wait_for()
        page.locator('.subnav [data-action="sub:properties"]').click()
        page.locator('[data-action="sub:overview"]').click()
        page.locator('#titlebar [data-action="back"]').click()
        assert page.locator('.company-heading h1').inner_text() == '半导体设备'
        assert page.locator('#stockSearch').input_value() == '002371'
        assert page.locator('[data-company-row]').count() == 1
        page.locator('[data-action="clearCompanySearch"]').click()
        page.locator('[data-action="companyStatusMenu"]').click()
        page.get_by_role('menuitem', name='待研究', exact=True).click()
        assert page.locator('[data-company-row]').count() == 3
        assert '待研究' in page.locator('#companyActiveFilter').inner_text()
        page.locator('#stockSearch').fill('不存在的公司')
        assert '没有符合条件的公司' in page.locator('#stockResults').inner_text()
        page.locator('[data-action="resetFilters"]').click()
        assert page.locator('[data-company-row]').count() == 5
        assert page.locator('#companySelection, #selectAll').count() == 0
        page.locator('#titlebar [data-action="themeToggle"]').click()
        wait_saved(page)
        page.locator('#toastRoot .toast').wait_for(state='hidden')
        page.screenshot(path=str(preview.parent / 'release/company-browser.png'))

        search_go(page, '半导体设备', 'equipment')
        page.locator('#page [data-action="fav"]').click()
        page.locator('#page .page-head [data-action="edit"]').click()
        paragraphs = ['# 研究记录', '', '## 需求与订单', '']
        paragraphs.extend(f'第 {index} 段：需求变化应结合订单、客户验证与交付节奏判断。\n' for index in range(40))
        fill_markdown(page, '\n'.join(paragraphs))
        page.evaluate('window.originalEditor = document.querySelector(".cm-content")')
        page.evaluate('document.querySelector("#scroll").scrollTop = 500')
        page.locator('#titlebar [data-action="showHome"]').click()
        assert not page.locator('.main').is_visible()
        assert '半导体设备' in page.locator('#homeScreen').inner_text()
        assert page.locator('#homeScreen .home-columns section').count() == 2
        assert saved(page)['session']['homeVisible'] is True
        assert page.locator('[data-tab-id="home"]').count() == 0
        page.screenshot(path=str(preview.parent / 'release/home-full-window.png'))
        page.evaluate('window.failWrites = true')
        page.locator('#titlebar [data-action="themeToggle"]').click()
        page.locator('#homeSaveStatus [data-action="retrySave"]').wait_for()
        page.evaluate('window.failWrites = false')
        page.locator('#homeSaveStatus [data-action="retrySave"]').click()
        page.wait_for_function('document.querySelector("#homeSaveStatus").textContent === ""')
        page.locator('#homeScreen [data-action="resumeWorkspace"]').click()
        assert page.evaluate('window.originalEditor === document.querySelector(".cm-content")')
        assert page.evaluate('document.querySelector("#scroll").scrollTop') > 300
        page.locator('[data-action="cancelEdit"]').click()
        page.locator('#page [data-action="toggleFocus"]').click()
        assert page.locator('.reading-document').is_visible()
        assert not page.locator('#tabs').is_visible()
        assert not page.locator('#nav').is_visible()
        assert not page.locator('#titlebar').is_visible()
        page.locator('.reading-outline summary').click()
        page.locator('[data-action="readingHeading:1"]').click()
        page.screenshot(path=str(preview.parent / 'release/reading-focus.png'))
        page.locator('.reading-toolbar [data-action="edit"]').click()
        assert page.locator('.app.focus-mode .cm-content').is_visible()
        page.locator('[data-action="cancelEdit"]').click()
        assert page.locator('.reading-document').is_visible()
        page.keyboard.press('Escape')
        assert page.locator('#tabs').is_visible()
        page.locator('#titlebar [data-action="showHome"]').click()
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        assert restored.locator('#homeScreen').is_visible()
        restored.locator('#homeScreen [data-action="resumeWorkspace"]').click()
        assert '第 39 段' in restored.locator('#page').inner_text()
        assert not errors, errors
        browser.close()
    print('PASS: company scope, filtered export, full-window home and focused reading')


if __name__ == '__main__':
    main()
