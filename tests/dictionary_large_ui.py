"""Check bounded dictionary rendering, domain buttons and scroll recovery at real library scale."""
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from dictionary_performance_ui import fixture_memory
from writing_flow import KEY, load_page


def main():
    memory = fixture_memory()
    nodes = json.loads(memory[KEY])['nodes']
    expected = sum(any(path.strip().startswith('学科 3 /')
                       for path in node['props'].get('term_domain', '').split('；'))
                   for node in nodes.values())
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        preview = Path(sys.argv[1]).resolve()
        page = load_page(browser, preview, memory)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.locator('#nav [data-action="module:dictionary"]').click()
        assert page.locator('#dictionaryCount').inner_text() == '15903 个词条'
        assert page.locator('#dictionaryDomain select').count() == 0
        assert page.locator('#dictionaryDomain > .dictionary-domain-row').count() == 1
        assert page.locator('#dictionaryDomain button').count() == 9
        assert page.locator('#dictionaryResults .dictionary-row').count() <= 180

        page.locator('[data-action="dictionaryLetter:Z"]').click()
        zulu = page.locator('[data-dictionary-group="Z"] .dictionary-row')
        assert zulu.count() == 60
        page.locator('[data-action="dictionaryMore:Z"]').click()
        assert zulu.count() == 120
        page.wait_for_function('document.querySelectorAll("#dictionaryResults .dictionary-row").length <= 240')
        first = zulu.first
        first.scroll_into_view_if_needed()
        original_scroll = page.locator('#scroll').evaluate('element => element.scrollTop')
        first.click()
        page.locator('#page .crumb [data-action="go:dictionary"]').click()
        page.wait_for_function('expected => Math.abs(document.querySelector("#scroll").scrollTop - expected) <= 2', arg=original_scroll)
        page.wait_for_function('document.querySelectorAll("[data-dictionary-group=Z] .dictionary-row").length === 120')

        page.locator('[data-action="dictionaryDomain:学科 3"]').click()
        assert page.locator('#dictionaryCount').inner_text() == f'{expected} 个词条'
        assert page.locator('#dictionaryDomain > .dictionary-domain-row').count() == 2
        assert page.locator('[data-action="dictionaryDomain:学科 3"]').first.get_attribute('aria-pressed') == 'true'
        page.locator('[data-action="dictionaryDomain:学科 3 / 分支 0"]').click()
        assert page.locator('#dictionaryResults .dictionary-row').count() > 0
        assert page.locator('#scroll').evaluate('element => element.scrollTop') == 0

        page.locator('[data-action="dictionaryDomain:学科 0"]').click()
        page.locator('#dictionaryQuery').fill('AAlias 0')
        assert page.locator('#dictionaryResults .dictionary-row').count() == 1
        page.locator('[data-action="dictionaryDomain:学科 1"]').click()
        assert page.locator('#dictionaryResults .dictionary-row').count() == 1
        assert page.locator('#dictionaryResults .dictionary-row').get_attribute('data-node-id') == 'performance_term_0'
        page.locator('#dictionaryQuery').fill('')
        page.locator('[data-action="dictionaryDomain:"]').click()
        page.locator('[data-action="dictionaryLetter:A"]').click()
        assert page.locator('[data-dictionary-group="A"] .dictionary-row').count() == 60
        assert page.locator('#dictionaryResults .dictionary-row').count() <= 180
        page.screenshot(path=str(preview.with_name('dictionary-large.png')))
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    main()
