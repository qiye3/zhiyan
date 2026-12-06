"""Verify LaTeX command completion, symbols, and literal pasted content."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, search_go


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, Path(sys.argv[1]).resolve())
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        page.locator('[data-action="editorMode:source"]').click()
        fill_markdown(page, '')
        page.keyboard.press('Meta+m')
        page.keyboard.type(r'\alp')
        page.keyboard.press('Control+Space')
        page.locator('.cm-tooltip-autocomplete').wait_for()
        page.keyboard.press('Enter')
        assert r'\alpha' in page.locator('.cm-content').inner_text(), repr(page.locator('.cm-content').inner_text())
        page.keyboard.type(' x^')
        page.keyboard.type('2')
        page.keyboard.press('Tab')
        assert 'x^{2}' in page.locator('.cm-content').inner_text()
        fill_markdown(page, '$$\nfrac\n$$\n\n```latex\nfrac\n```')
        assert r'\frac' not in page.locator('.cm-content').inner_text()
        page.locator('.cm-content').press('Meta+Home')
        page.keyboard.press('ArrowDown')
        page.keyboard.press('End')
        page.keyboard.press('Tab')
        assert r'\frac{a}{b}' in page.locator('.cm-content').inner_text()
        browser.close()
    print('Command completion, symbol snippets, manual expansion and pasted literals verified')


if __name__ == '__main__':
    main()
