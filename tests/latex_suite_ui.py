"""Exercise Latex Suite rules inside the real CodeMirror editor."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, search_go
from dual_pane import open_right


def math_input(page, text):
    fill_markdown(page, '')
    page.keyboard.press('Meta+m')
    page.keyboard.type(text)
    return page.locator('#page .cm-content').inner_text()


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
        page = load_page(browser, Path(sys.argv[1]).resolve())
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        page.locator('[data-action="editorMode:source"]').click()
        content = page.locator('#page .cm-content')
        cases = {'@a': r'\alpha', 'x1': 'x_{1}', 'xhat': r'\hat{x}', 'RR': r'\mathbb{R}', '//': r'\frac{}{}', 'iden2': '1 & 0', 'jjj': r'\begin{aligned}'}
        for trigger, expected in cases.items():
            actual = math_input(page, trigger)
            assert expected in actual, (trigger, actual)
        math_input(page, 'beg')
        page.keyboard.type('aligned')
        assert content.inner_text().count('aligned') == 2, content.inner_text()
        page.keyboard.press('Tab')
        page.keyboard.type('sq')
        page.keyboard.type('x')
        assert r'\sqrt{ x }' in content.inner_text(), content.inner_text()
        math_input(page, 'tayl')
        page.keyboard.type('g')
        page.keyboard.press('Tab')
        page.keyboard.type('t')
        page.keyboard.press('Tab')
        page.keyboard.type('a')
        actual = content.inner_text()
        assert "g'(t)a" in actual and "g''(t)" in actual and 'a^{2}' in actual, actual
        math_input(page, 'frac')
        page.keyboard.type('sqrt')
        page.keyboard.type('y')
        page.keyboard.press('Tab')
        page.keyboard.type('2')
        assert r'\frac{\sqrt{y}}{2}' in content.inner_text(), content.inner_text()
        fill_markdown(page, '$$\nx+y\n$$')
        content.press('Meta+Home')
        page.keyboard.press('ArrowDown')
        page.keyboard.press('Home')
        page.keyboard.press('Shift+End')
        page.keyboard.type('S')
        assert r'\sqrt{ x+y }' in content.inner_text(), content.inner_text()
        fill_markdown(page, '')
        page.keyboard.press('Meta+Shift+m')
        page.keyboard.type('pmat')
        assert r'\begin{pmatrix}\end{pmatrix}' in content.inner_text(), content.inner_text()
        fill_markdown(page, '')
        page.keyboard.type('dm')
        page.keyboard.type('pmat')
        assert '\\begin{pmatrix}\n\n\\end{pmatrix}' in '\n'.join(content.locator('.cm-line').all_text_contents()), content.inner_text()
        fill_markdown(page, 'mk dm @a\n\n```latex\nmk dm @a\n```')
        assert r'\alpha' not in content.inner_text()
        fill_markdown(page, '')
        page.keyboard.type('[[mk')
        assert '[[' in content.inner_text() and '$' not in content.inner_text()
        page.keyboard.press('Escape')
        page.locator('[data-action="cancelEdit"]').click()
        open_right(page, '招商银行', 'c600036')
        page.locator('#sidePane [data-action="side:edit"]').click()
        page.locator('#sidePane [data-action="side:mode:source"]').click()
        editor = page.locator('#sidePane .cm-content')
        editor.click()
        editor.press('Meta+a')
        page.keyboard.press('Backspace')
        page.keyboard.press('Meta+m')
        page.keyboard.type('@a')
        assert r'\alpha' in editor.inner_text()
        assert not errors, errors
        browser.close()
    print('Suite rules, linked slots, nested input, visual rules, prose and right-pane editing verified')


if __name__ == '__main__':
    main()
