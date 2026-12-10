"""Check separate theme colors, explicit preview targets and persisted recovery."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import load_page, saved


def apply_colors(page, mode, background, text):
    page.locator(f'[data-action="highlightTheme:{mode}"]').click()
    page.locator('#highlightColorHex').fill(background)
    page.locator('#highlightColorHex').press('Enter')
    page.locator('#highlightTextColorHex').fill(text)
    page.locator('#highlightTextColorHex').press('Enter')


def main():
    preview = Path(sys.argv[1])
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, preview)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.locator('#homeScreen [data-action="module:settings"]').click()
        apply_colors(page, 'light', '#fff0a0', '#223344')
        apply_colors(page, 'dark', '#40382a', '#ffdf99')
        assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--highlight-bg').trim()") == '#fff0a0'
        page.locator('[data-action="themeToggle"]').first.click()
        assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--highlight-bg').trim()") == '#40382a'
        assert page.input_value('#highlightTextColorHex') == '#ffdf99'
        page.locator('[data-action="themeToggle"]').first.click()
        assert page.input_value('#highlightColorHex') == '#fff0a0'
        page.wait_for_function("JSON.parse(memory['zhiyan-workspace-development-v1']).highlightThemes.dark.text === '#ffdf99'")
        expected = saved(page)['highlightThemes']
        snapshot = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, snapshot, resume=False)
        restored.on('pageerror', lambda error: errors.append(str(error)))
        restored.locator('#homeScreen [data-action="module:settings"]').click()
        assert saved(restored)['highlightThemes'] == expected
        restored.locator('[data-action="highlightTheme:dark"]').click()
        assert restored.input_value('#highlightColorHex') == '#40382a'
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    main()
