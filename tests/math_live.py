"""Verify formula reading, local fonts and reversible live editing in an isolated library."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, saved, search_go, wait_saved


EXPRESSION = r'R_{equipment} \approx \sum_i D_i s_i'
SOURCE = r'''## 设备收入

$$ R_{equipment} \approx \sum_i D_i s_i $$

行内变量 $D_i$ 表示需求，==高亮文字==保留[1]。

$$
\begin{aligned}
R &= \sum_i D_i s_i \\
g &= \frac{R_t}{R_{t-1}} - 1
\end{aligned}
$$

| 参数 | 表达式 |
| --- | --- |
| 份额 | $s_i$ |

`$literal$`

```latex
$$code$$
```

## 资料来源

[1] 示例 https://example.com

末行'''


def assert_formulas(page, scope):
    assert page.locator(f'{scope} .md-math-block').count() == 2
    assert page.locator(f'{scope} .katex-mathml').count() == 4
    assert page.locator(f'{scope} .katex-error').count() == 0
    assert page.locator(f'{scope} annotation').first.text_content() == EXPRESSION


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
        search_go(page, '半导体设备', 'equipment')
        page.locator('#page [data-action="edit"]').first.click()
        page.locator('[data-action="editorMode:source"]').click()
        fill_markdown(page, SOURCE)
        page.locator('[data-action="editorMode:live"]').click()
        page.locator('.cm-content').press('Meta+End')
        assert_formulas(page, '.cm-content')
        page.locator('.cm-content .md-math-block').first.click()
        assert page.locator('.cm-content .md-math-block').count() == 1
        assert '$$ R_{equipment}' in page.locator('.cm-content').inner_text()
        page.keyboard.insert_text(' ')
        page.keyboard.press('Meta+z')
        page.locator('.cm-content').press('Meta+End')
        assert_formulas(page, '.cm-content')
        page.locator('[data-action="editorMode:source"]').click()
        assert page.locator('.cm-content .md-math').count() == 0
        assert '$$ R_{equipment}' in page.locator('.cm-content').inner_text()
        page.locator('[data-action="cancelEdit"]').click()
        wait_saved(page)
        assert saved(page)['nodes']['equipment']['body'] == SOURCE
        assert_formulas(page, '.doc')
        assert page.locator('.doc mark.md-highlight').inner_text() == '高亮文字'
        assert page.locator('.doc .md-reference').count() == 1
        assert page.locator('.doc code').first.inner_text() == '$literal$'
        assert page.locator('.doc pre code').inner_text() == '$$code$$'
        page.evaluate('() => document.fonts.ready')
        assert page.evaluate('document.fonts.check("16px KaTeX_Main")')
        assert page.locator('.doc .katex-display').first.evaluate('''element => {
            const bounds = element.getBoundingClientRect();
            return bounds.width > 120 && bounds.height > 20;
        }''')
        page.locator('#titlebar [data-action="themeToggle"]').click()
        assert page.locator('.work').evaluate('element => getComputedStyle(element).backgroundColor') == 'rgb(0, 0, 0)'
        assert page.locator('.doc .katex').first.evaluate('element => getComputedStyle(element).color') != 'rgb(0, 0, 0)'
        page.locator('#page [data-action="toggleFocus"]').click()
        assert_formulas(page, '.reading-document')
        page.locator('.reading-document').screenshot(path='/private/tmp/zhiyan-math-reading.png')
        assert saved(page)['nodes']['equipment']['body'] == SOURCE
        assert not errors, errors
        browser.close()
    print('Formula rendering and reversible live editing verified')


if __name__ == '__main__':
    main()
