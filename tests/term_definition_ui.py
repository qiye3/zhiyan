"""Check formula definitions in term pages and compact dictionary previews."""
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, search_go
from page_preview_ui import hover_preview, close_preview


DEFINITIONS = [
    r"可逆 X 有 \( (\det X)'=\det X\operatorname{tr}(X^{-1}X') \)，与迹循环不变性结合推出 Liouville 公式。",
    r'向量内积为 $x^\mathsf{T}y$，参见 [[equipment]] [资料](https://example.com)。',
    '$$\n\\frac{a}{b}=c\n$$',
    r'\[\begin{bmatrix}1 & 2 \\ 3 & 4\end{bmatrix}\]',
]


def main():
    preview = Path(sys.argv[1]).resolve()
    output = Path('/private/tmp/zhiyan-term-formulas')
    output.mkdir(exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        setup = load_page(browser, preview)
        data = saved(setup)
        setup.close()
        data.pop('dailyDiscovery', None)
        for index, definition in enumerate(DEFINITIONS):
            identifier = f'formula_term_{index}'
            term = json.loads(json.dumps(data['nodes']['risk_section']))
            term.update(
                id=identifier, title=f'公式释义 {index}', parent=None, summary='', history=[],
                body='## 适用条件\n\n详细说明与简释独立保存。',
                props={
                    'term_entry': '1', 'term_aliases': f'Formula{index}',
                    'term_definition': definition, 'term_domain': '数学 / 常微分方程',
                },
            )
            data['nodes'][identifier] = term
        data['nodes']['risk_section']['body'] = '参考 [[formula_term_0]]。'
        page = load_page(browser, preview, {KEY: json.dumps(data, ensure_ascii=False)}, resume=False)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        assert page.locator('.discovery-term .katex').count() == 1
        page.locator('.discovery-term').click()

        for index, definition in enumerate(DEFINITIONS):
            page.locator('#nav [data-action="module:dictionary"]').click()
            page.locator('#dictionaryQuery').fill('公式释义')
            rows = page.locator('#dictionaryResults .dictionary-row')
            assert rows.count() == len(DEFINITIONS)
            assert rows.locator('.dictionary-definition .katex').count() == len(DEFINITIONS)
            assert rows.locator('.katex-error, a, button').count() == 0
            heights = rows.evaluate_all('rows => rows.map(row => row.getBoundingClientRect().height)')
            assert all(abs(height - 76) < 1 for height in heights), heights
            rows.nth(index).click()
            introduction = page.locator('#page .term-definition')
            assert introduction.locator('.katex').count() == 1
            assert introduction.locator('.katex-error').count() == 0
            assert page.locator('#page .doc h2').inner_text() == '适用条件'
            assert saved(page)['nodes'][f'formula_term_{index}']['props']['term_definition'] == definition
            if index == 0:
                assert '\\(' not in introduction.inner_text()
                page.screenshot(path=str(output / 'definition.png'))

        search_go(page, '风险因素', 'risk_section')
        card = hover_preview(page, '#page', 'formula_term_0', '词条释义')
        assert card.locator('.katex').count() == 1
        assert card.locator('.katex-error').count() == 0
        close_preview(page)
        for index, definition in enumerate(DEFINITIONS):
            term = saved(page)['nodes'][f'formula_term_{index}']
            assert term['props']['term_definition'] == definition
            assert term['body'] == data['nodes'][term['id']]['body']
            assert term['history'] == []
        assert not errors, errors
        browser.close()
    print('Term formulas render in detail, list, home and hover without modifying source or row heights')


if __name__ == '__main__':
    main()
