"""Verify links, citation round trips and highlight spacing with isolated preview data."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import KEY, load_page, saved, search_go, wait_saved

SOURCE = '正文==重点==[1][2]，标准脚注[^detail]。\n\n' + '\n\n'.join(f'正文段落 {index}' for index in range(35)) + '''

## 资料来源

[1] 裸网址 https://example.com/one

[2] [网页资料](https://example.com/two)

[^detail]: **脚注说明** https://example.com/footnote
'''


def assert_centered(page, locator):
    assert locator.evaluate('''element => {
        const rectangle = element.getBoundingClientRect();
        const container = document.querySelector('#scroll').getBoundingClientRect();
        return rectangle.top >= container.top && rectangle.bottom <= container.bottom;
    }''')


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
        page.evaluate('''() => {
            window.externalUrls = [];
            window.open = url => { window.externalUrls.push(url); return null; };
        }''')
        search_go(page, '风险因素', 'risk_section')
        empty = page.locator('#page .empty').first
        heading = empty.locator('h3').bounding_box()
        button = empty.locator('.btn').bounding_box()
        assert button['y'] - heading['y'] - heading['height'] >= 14
        assert empty.locator('.btn svg').evaluate('element => getComputedStyle(element).marginBottom') == '0px'
        page.locator('#page [data-action="edit"]').first.click()
        page.locator('[data-action="editorMode:source"]').click()
        fill_markdown(page, SOURCE)
        page.locator('[data-action="editorMode:live"]').click()
        page.locator('.cm-content').press('Meta+End')
        highlight = page.locator('.cm-content .md-highlight').first
        assert highlight.evaluate('element => parseFloat(getComputedStyle(element).paddingLeft)') > 0
        assert highlight.evaluate('element => getComputedStyle(element).boxShadow') != 'none'
        page.locator('[data-action="cancelEdit"]').click()
        wait_saved(page)
        assert saved(page)['nodes']['risk_section']['body'] == SOURCE
        assert page.locator('.doc .md-reference').count() == 3
        assert page.locator('.doc .md-reference-back:visible').count() == 0
        assert '↩' not in page.locator('.doc').inner_text()
        assert page.locator('.doc .md-reference-definition').count() == 3
        references = page.locator('.doc .md-reference')
        first_origin = references.first.get_attribute('data-md-origin')
        first_target = references.first.get_attribute('data-md-jump')
        references.first.click()
        target = page.locator(f'.doc [data-md-definition="{first_target}"]')
        assert_centered(page, target)
        target.locator('.md-reference-back').click()
        assert_centered(page, page.locator(f'.doc [data-md-origin="{first_origin}"]'))
        page.locator('.doc [data-external-link]').first.click()
        assert page.evaluate('window.externalUrls') == ['https://example.com/one']
        page.locator('.doc [data-external-link]').nth(1).click()
        assert page.evaluate('window.externalUrls')[-1] == 'https://example.com/two'
        page.locator('#page [data-action="toggleFocus"]').click()
        reference = page.locator('.reading-document .md-reference').last
        reference.click()
        assert_centered(page, page.locator('.reading-document .md-reference-definition').last)
        page.locator('.reading-document .md-reference-back').last.click()
        assert_centered(page, page.locator('.reading-document .md-reference').last)
        assert saved(page)['nodes']['risk_section']['body'] == SOURCE
        page.screenshot(path='/private/tmp/zhiyan-links-footnotes.png')
        assert not errors, errors
        browser.close()
    print('PASS: clickable URLs, citation round trips, raw Markdown preservation and spacing')


if __name__ == '__main__':
    main()
