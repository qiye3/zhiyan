"""Verify formula expansions undo to literal input without entering a repeat-expansion loop."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, search_go
from dual_pane import open_right


def body(page, pane='#page'):
    return '\n'.join(page.locator(pane + ' .cm-line').all_text_contents())


def start_math(page, text):
    fill_markdown(page, '')
    page.keyboard.press('Meta+m')
    page.keyboard.type(text)


def check_main(page, mode):
    page.locator('[data-action="editorMode:' + mode + '"]').click()
    start_math(page, 'RR')
    assert r'\mathbb{R}' in body(page)
    page.keyboard.press('Control+z')
    assert 'RR' in body(page) and r'\mathbb' not in body(page), body(page)
    page.keyboard.type(' ')
    assert r'\mathbb' not in body(page), body(page)
    page.keyboard.type('RR')
    assert 'RR ' + r'\mathbb{R}' in body(page), body(page)

    start_math(page, '@a')
    page.keyboard.press('Meta+z')
    assert '@a' in body(page) and r'\alpha' not in body(page)
    page.keyboard.press('Meta+Shift+z')
    assert r'\alpha' in body(page)
    page.keyboard.press('Meta+z')
    page.keyboard.type('bc')
    assert '@abc' in body(page) and r'\alpha' not in body(page), body(page)
    page.keyboard.press('Meta+z')
    assert '@a' in body(page) and '@abc' not in body(page), body(page)
    page.keyboard.type(' ')
    assert r'\alpha' not in body(page), body(page)

    start_math(page, 'sqx')
    assert r'\sqrt{ x }' in body(page), body(page)
    page.keyboard.press('Control+z')
    assert 'sqx' in body(page) and r'\sqrt' not in body(page), body(page)
    page.keyboard.type('y')
    assert 'sqxy' in body(page) and r'\sqrt' not in body(page)

    start_math(page, 'x1')
    assert 'x_{1}' in body(page)
    page.locator('[data-action="editorUndo"]').click()
    assert 'x1' in body(page) and 'x_{1}' not in body(page)
    page.keyboard.type(' ')
    assert 'x_{1}' not in body(page), body(page)

    start_math(page, 'sq ')
    assert r'\sqrt' in body(page)
    page.keyboard.press('Meta+z')
    assert 'sq ' in body(page) and r'\sqrt' not in body(page)
    page.keyboard.press('Backspace')
    page.keyboard.press('Tab')
    assert r'\sqrt' in body(page), body(page)

    start_math(page, 'beg')
    page.keyboard.type('aligned')
    page.keyboard.press('Tab')
    page.keyboard.type('sqx')
    assert r'\sqrt{ x }' in body(page)
    page.keyboard.press('Meta+z')
    assert 'sqx' in body(page) and body(page).count('aligned') == 2, body(page)
    page.keyboard.type('y ')
    page.keyboard.type('@a')
    assert 'sqxy ' + r'\alpha' in body(page), body(page)


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
        page = load_page(browser, Path(sys.argv[1]).resolve())
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        for mode in ['source', 'live']:
            check_main(page, mode)
        page.locator('[data-action="cancelEdit"]').click()
        open_right(page, '招商银行', 'c600036')
        page.locator('#sidePane [data-action="side:edit"]').click()
        content = page.locator('#sidePane .cm-content')
        content.click()
        content.press('Meta+a')
        page.keyboard.press('Backspace')
        page.keyboard.press('Meta+m')
        page.keyboard.type('RR')
        assert r'\mathbb{R}' in body(page, '#sidePane')
        page.keyboard.press('Control+z')
        page.keyboard.type(' ')
        assert 'RR ' in body(page, '#sidePane') and r'\mathbb' not in body(page, '#sidePane')
        page.keyboard.type('@a')
        assert r'\alpha' in body(page, '#sidePane')
        assert not errors, errors
        browser.close()
    print('Formula undo restores literal input, continuation, redo and new snippets in both editor modes and panes')


if __name__ == '__main__':
    main()
