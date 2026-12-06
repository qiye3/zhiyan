"""Verify window-local zoom resets and wide layouts with isolated preview data."""
from pathlib import Path
import json
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import KEY, load_page, saved, search_go, wait_saved


def zoom_applied(page, value):
    page.wait_for_function('''value => Number(document.documentElement.style.getPropertyValue('--ui-zoom-factor')) === value / 100''', arg=value)


def assert_full_width(page, selector='#page'):
    assert page.locator(selector).evaluate('''element => {
        const content = element.getBoundingClientRect();
        const container = document.querySelector('#scroll').getBoundingClientRect();
        return Math.abs(content.left - container.left) < 2 && container.right - content.right < 20;
    }''')


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless=True,
        )
        page = load_page(browser, Path(sys.argv[1]).resolve())
        page.set_viewport_size({'width': 2560, 'height': 1440})
        search_go(page, '半导体设备', 'equipment')
        assert_full_width(page)
        assert page.locator('#page').bounding_box()['width'] > 2000
        baseline_height = page.locator('#titlebar').bounding_box()['height']
        page.keyboard.press('Control+=')
        zoom_applied(page, 110)
        assert page.locator('#titlebar').bounding_box()['height'] > baseline_height * 1.09
        page.keyboard.press('Control+Shift+=')
        zoom_applied(page, 120)
        page.keyboard.press('Meta+-')
        zoom_applied(page, 110)
        page.keyboard.press('Meta+0')
        zoom_applied(page, 100)
        page.locator('#page [data-action="edit"]').first.click()
        fill_markdown(page, '全宽编辑与缩放。')
        page.keyboard.press('Control+=')
        zoom_applied(page, 110)
        assert_full_width(page)
        page.keyboard.press('Meta+z')
        page.locator('[data-action="saveEdit"]').click()
        wait_saved(page)
        assert saved(page)['nodes']['equipment']['body'] != '全宽编辑与缩放。'
        page.locator('[data-action="cancelEdit"]').click()
        page.locator('#page [data-action="toggleFocus"]').click()
        assert_full_width(page)
        assert page.locator('.reading-document').evaluate('element => getComputedStyle(element).maxWidth') == 'none'
        page.keyboard.press('Escape')
        page.locator('[data-action="module:settings"]:visible').click()
        assert page.locator('#uiZoomValue').inner_text() == '110%'
        page.locator('[data-action="uiZoom:in"]').click()
        zoom_applied(page, 120)
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        # 旧备份中保存过的缩放比例也不能影响新窗口。
        legacy_state = json.loads(memory[KEY])
        legacy_state['uiZoom'] = 170
        memory[KEY] = json.dumps(legacy_state)
        restored = load_page(browser, Path(sys.argv[1]).resolve(), memory)
        assert restored.locator('#uiZoomValue').inner_text() == '100%'
        zoom_applied(restored, 100)
        for _ in range(12):
            restored.keyboard.press('Control+=')
        zoom_applied(restored, 200)
        assert restored.locator('[data-action="uiZoom:in"]').is_disabled()
        assert restored.locator('#statusbar').bounding_box()['y'] < 900
        restored.keyboard.press('Control+0')
        zoom_applied(restored, 100)
        assert restored.locator('#uiZoomValue').inner_text() == '100%'
        browser.close()
    print('Window zoom resets to 100%, temporary shortcuts, editor undo and full-width layouts verified')


if __name__ == '__main__':
    main()
