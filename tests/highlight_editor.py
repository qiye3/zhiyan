"""Exercise Markdown highlighting and color settings with isolated browser storage."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import KEY, load_page, saved, search_go, wait_saved

MARKDOWN = """==正文高亮== 和 ==**加粗**==

[==网页链接==](https://example.com)

==[[c002371]]==

| 项目 | 内容 |
| --- | --- |
| 高亮 | ==表格重点== |

`==代码原文==`

```md
==代码块原文==
```

末行"""


def open_settings(page):
    page.locator('[data-action="module:settings"]:visible').click()
    page.locator('#highlightColorHex').wait_for()


def assert_color(page, selector, background, foreground):
    colors = page.locator(selector).first.evaluate("""element => {
        const style = getComputedStyle(element);
        return [style.backgroundColor, style.color];
    }""")
    assert colors == [background, foreground], colors


def verify_editor(page):
    search_go(page, '半导体设备', 'equipment')
    page.locator('#page [data-action="edit"]').first.click()
    page.locator('[data-action="editorMode:source"]').click()
    fill_markdown(page, MARKDOWN)
    page.locator('[data-action="editorMode:live"]').click()
    page.locator('.cm-content').press('Meta+End')
    assert page.locator('.cm-content .md-highlight').count() >= 5
    assert '==正文高亮==' not in page.locator('.cm-content').inner_text()
    assert page.locator('.md-table-preview .md-highlight').inner_text() == '表格重点'
    assert page.locator('.md-code-block .md-highlight, .md-inline-code .md-highlight').count() == 0
    assert_color(page, '.cm-content .md-highlight', 'rgb(255, 224, 130)', 'rgb(0, 0, 0)')
    page.locator('.cm-content').press('Meta+Home')
    assert '==正文高亮==' in page.locator('.cm-content').inner_text()
    page.locator('.cm-content').press('Meta+End')
    page.keyboard.insert_text('撤销')
    page.locator('[data-action="editorMode:source"]').click()
    page.locator('[data-action="editorMode:live"]').click()
    page.locator('.cm-content').press('Meta+z')
    page.locator('[data-action="saveEdit"]').click()
    wait_saved(page)
    assert saved(page)['nodes']['equipment']['body'] == MARKDOWN
    page.locator('[data-action="cancelEdit"]').click()
    assert page.locator('.doc mark.md-highlight').count() == 5
    assert_color(page, '.doc .md-highlight', 'rgb(255, 224, 130)', 'rgb(0, 0, 0)')


def verify_settings(page):
    open_settings(page)
    page.locator('#themeColorHex').fill('#2563eb')
    page.locator('[data-action="applyThemeColor"]').click()
    picker = page.locator('#highlightColorPicker')
    picker.evaluate("""element => {
        element.value = '#7c3aed';
        element.dispatchEvent(new Event('input', {bubbles: true}));
    }""")
    assert page.locator('#highlightColorHex').input_value() == '#7c3aed'
    assert_color(page, '#page .md-highlight', 'rgb(124, 58, 237)', 'rgb(255, 255, 255)')
    picker.dispatch_event('change')
    wait_saved(page)
    assert saved(page)['highlightColor'] == '#7c3aed'
    assert saved(page)['themeColor'] == '#2563eb'
    page.locator('#highlightColorHex').fill('#badzzz')
    page.locator('[data-action="applyHighlightColor"]').click()
    assert '六位 HEX' in page.locator('#toastRoot').inner_text()
    assert saved(page)['highlightColor'] == '#7c3aed'
    page.locator('#highlightColorHex').fill('#A7F3D0')
    page.locator('#highlightColorHex').press('Enter')
    wait_saved(page)
    assert saved(page)['highlightColor'] == '#a7f3d0'
    assert page.locator('#highlightColorPicker').input_value() == '#a7f3d0'
    page.locator('#highlightTextColorHex').fill('#123456')
    page.locator('#highlightTextColorHex').press('Enter')
    wait_saved(page)
    assert saved(page)['highlightTextColor'] == '#123456'
    page.locator('#highlightColorHex').fill('#A7F3D0')
    page.locator('[data-action="applyHighlightColor"]').click()
    page.locator('#titlebar [data-action="themeToggle"]').click()
    assert page.locator('.work').evaluate('element => getComputedStyle(element).backgroundColor') == 'rgb(0, 0, 0)'
    assert_color(page, '#page .md-highlight', 'rgb(167, 243, 208)', 'rgb(18, 52, 86)')
    search_go(page, '半导体设备', 'equipment')
    assert_color(page, '.doc .md-highlight', 'rgb(167, 243, 208)', 'rgb(18, 52, 86)')
    page.locator('#page [data-action="edit"]').first.click()
    assert_color(page, '.cm-content .md-highlight', 'rgb(167, 243, 208)', 'rgb(18, 52, 86)')
    page.locator('[data-action="saveEdit"]').click()
    wait_saved(page)
    assert saved(page)['nodes']['equipment']['body'] == MARKDOWN
    page.locator('[data-action="cancelEdit"]').click()


def verify_format_command(page):
    page.locator('#page [data-action="edit"]').first.click()
    page.locator('[data-action="editorMode:source"]').click()
    fill_markdown(page, '选中高亮')
    page.locator('.cm-content').press('Meta+a')
    page.locator('[data-action="formatText:highlight"]').click()
    page.wait_for_function(f"JSON.parse(memory['{KEY}']).nodes.equipment.body === '==选中高亮=='")
    page.locator('.cm-content').press('Meta+z')
    page.locator('[data-action="saveEdit"]').click()
    wait_saved(page)
    assert saved(page)['nodes']['equipment']['body'] == '选中高亮'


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
        verify_editor(page)
        verify_settings(page)
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, memory)
        restored.on('pageerror', lambda error: errors.append(str(error)))
        open_settings(restored)
        assert restored.locator('#highlightColorHex').input_value() == '#a7f3d0'
        assert saved(restored)['themeColor'] == '#2563eb'
        assert restored.locator('#highlightTextColorHex').input_value() == '#123456'
        assert_color(restored, '#page .md-highlight', 'rgb(167, 243, 208)', 'rgb(18, 52, 86)')
        restored.locator('[data-action="autoHighlightTextColor"]').click()
        wait_saved(restored)
        assert saved(restored)['highlightTextColor'] == 'auto'
        restored.locator('[data-action="resetHighlightColor"]').click()
        wait_saved(restored)
        assert saved(restored)['highlightColor'] == '#ffe082'
        assert saved(restored)['themeColor'] == '#2563eb'
        search_go(restored, '半导体设备', 'equipment')
        assert_color(restored, '.doc .md-highlight', 'rgb(255, 224, 130)', 'rgb(0, 0, 0)')
        restored.screenshot(path='/private/tmp/zhiyan-highlight-reading.png')
        verify_format_command(restored)
        assert not errors, errors
        browser.close()
    print('PASS: Markdown highlighting, formatting undo, raw text preservation and independent persistent color settings')


if __name__ == '__main__':
    main()
