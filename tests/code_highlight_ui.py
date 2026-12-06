"""Check Cursor syntax colors in reading, live/source editing and the secondary pane."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, search_go, saved, wait_saved
from dual_pane import open_right

SOURCE = '''# 代码研究

```python
# 注释：收入模型
def revenue(price, volume):
    label = "sales"
    return price * volume + 12
```

正文 `inline_code` 不应变成代码块。

~~~cpp
#include <vector>
int main() { return 12; }
~~~

```not-a-language
[[equipment]] **literal**
```

```zhiyan-flowchart
{"version":1,"nodes":[{"id":"a","label":"开始","x":0,"y":0,"shape":"process"}],"edges":[]}
```
'''


def token_color(container, text):
    return container.locator('.code-token').filter(has_text=text).first.evaluate('element => getComputedStyle(element).color')


def check_editor(page, pane):
    container = page.locator(pane)
    assert container.locator('.md-code-block').count() > 0
    line = container.locator('.md-code-block').filter(has_text='def revenue').first
    assert line.evaluate('element => getComputedStyle(element).backgroundColor') == 'rgb(0, 0, 0)'
    assert token_color(container, 'def') == 'rgb(86, 156, 214)'
    assert token_color(container, 'return') == 'rgb(197, 134, 192)'
    assert container.locator('.md-code-block [data-knowledge-id]').count() == 0


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
        page = load_page(browser, Path(sys.argv[1]).resolve())
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        fill_markdown(page, SOURCE)
        page.keyboard.press('Meta+Home')
        check_editor(page, '#page')
        assert page.locator('#page .flowchart-preview').count() == 1
        inline = page.locator('#page .md-inline-code')
        assert inline.evaluate('element => getComputedStyle(element).backgroundColor') != 'rgb(0, 0, 0)'
        number = page.locator('#page .code-token').filter(has_text='12').first
        number.dblclick()
        page.keyboard.type('42')
        assert page.locator('#page .code-token').filter(has_text='42').count() == 1
        page.keyboard.press('Meta+z')
        assert page.locator('#page .code-token').filter(has_text='42').count() == 0
        page.keyboard.press('Meta+Home')
        page.screenshot(path='/private/tmp/zhiyan-code-theme/live.png')
        page.locator('[data-action="editorMode:source"]').click()
        check_editor(page, '#page')
        assert page.locator('#page .flowchart-preview').count() == 0
        editor = page.locator('#page .cm-content')
        page.evaluate('window.previousEditor = document.querySelector("#page .cm-editor")')
        page.locator('[data-action="editorMode:live"]').click()
        assert page.evaluate('window.previousEditor === document.querySelector("#page .cm-editor")')
        check_editor(page, '#page')
        page.locator('[data-action="cancelEdit"]').click()
        wait_saved(page)
        assert saved(page)['nodes']['risk_section']['body'] == SOURCE
        python = page.locator('#page pre[data-code-language="python"]')
        assert python.evaluate('element => getComputedStyle(element).backgroundColor') == 'rgb(0, 0, 0)'
        assert token_color(python, 'return') == 'rgb(197, 134, 192)'
        inline = page.locator('#page .doc p > code')
        assert inline.evaluate('element => getComputedStyle(element).backgroundColor') != 'rgb(0, 0, 0)'
        assert python.inner_text() == '# 注释：收入模型\ndef revenue(price, volume):\n    label = "sales"\n    return price * volume + 12'
        assert page.locator('#page .flowchart-preview').count() == 1
        assert page.locator('#page pre[data-code-language="text"]').inner_text() == '[[equipment]] **literal**'
        page.screenshot(path='/private/tmp/zhiyan-code-theme/reading.png')
        page.locator('#titlebar [data-action="themeToggle"]').click()
        assert python.evaluate('element => getComputedStyle(element).backgroundColor') == 'rgb(0, 0, 0)'
        assert inline.evaluate('element => getComputedStyle(element).backgroundColor') != 'rgb(0, 0, 0)'
        page.screenshot(path='/private/tmp/zhiyan-code-theme/dark.png')
        open_right(page, '风险因素', 'risk_section')
        assert page.locator('#sidePane pre[data-code-language="python"]').count() == 1
        page.locator('#sidePane [data-action="side:edit"]').click()
        check_editor(page, '#sidePane')
        assert not errors, errors
        browser.close()
    print('Cursor code colors and pure black blocks verified in reading, both editing modes and both panes')


if __name__ == '__main__':
    main()
