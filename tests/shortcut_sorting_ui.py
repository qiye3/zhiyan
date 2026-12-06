"""Verify real shortcut drag/drop, persistence and preservation of the active editor."""
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import KEY, load_page, saved, search_go, wait_saved


def shortcut(page, identifier):
    return page.locator(f'#nav [data-shortcut-id="{identifier}"]')


def order(page):
    return page.locator('#nav [data-shortcut-id]').evaluate_all('rows => rows.map(row => row.dataset.shortcutId)')


def begin_drag(page, source, target, after=False):
    source_bounds = shortcut(page, source).bounding_box()
    target_bounds = shortcut(page, target).bounding_box()
    page.mouse.move(source_bounds['x'] + 50, source_bounds['y'] + source_bounds['height'] / 2)
    page.mouse.down()
    target_y = target_bounds['y'] + (target_bounds['height'] - 2 if after else 2)
    page.mouse.move(target_bounds['x'] + 50, target_y, steps=10)


def drag(page, source, target, after=False):
    begin_drag(page, source, target, after)
    page.mouse.up()


def expect_order(page, expected):
    serialized = json.dumps(expected)
    page.wait_for_function(f'JSON.stringify([...document.querySelectorAll("#nav [data-shortcut-id]")].map(row => row.dataset.shortcutId)) === JSON.stringify({serialized})')
    wait_saved(page)
    assert saved(page)['shortcuts'] == expected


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
        fill_markdown(page, '拖动快捷访问时保留正文和撤销记录。')
        page.evaluate('window.originalEditor = document.querySelector(".cm-content")')
        expected = order(page)
        drag(page, 'sources', 'macro')
        expected.remove('sources')
        expected.insert(0, 'sources')
        expect_order(page, expected)
        assert saved(page)['session']['current'] == 'equipment'
        assert page.evaluate('window.originalEditor === document.querySelector(".cm-content")')
        begin_drag(page, 'industry', 'sources')
        assert page.locator('.shortcut-drop-before').count() == 1
        page.keyboard.press('Escape')
        page.mouse.up()
        assert order(page) == expected
        assert page.locator('.shortcut-drop-before,.shortcut-drop-after,.shortcut-dragging').count() == 0
        drag(page, 'macro', 'personal', after=True)
        expected.remove('macro')
        expected.append('macro')
        expect_order(page, expected)

        page.evaluate('window.failWrites = true')
        drag(page, 'chain', 'industry')
        page.locator('#statusbar [data-action="retrySave"]').wait_for()
        assert order(page) == expected
        assert saved(page)['shortcuts'] == expected
        page.evaluate('window.failWrites = false')
        page.locator('#statusbar [data-action="retrySave"]').click()
        wait_saved(page)
        drag(page, 'chain', 'industry')
        expected.remove('chain')
        expected.insert(expected.index('industry'), 'chain')
        expect_order(page, expected)
        shortcut(page, 'chain').drag_to(page.locator('#page'), target_position={'x': 300, 'y': 100})
        assert order(page) == expected
        assert page.locator('.shortcut-drop-before,.shortcut-drop-after,.shortcut-dragging').count() == 0
        assert page.evaluate('window.originalEditor === document.querySelector(".cm-content")')
        original_text = page.locator('.cm-content').inner_text()
        shortcut(page, 'chain').drag_to(page.locator('.cm-content'), target_position={'x': 100, 'y': 12})
        assert page.locator('.cm-content').inner_text() == original_text
        page.locator('.cm-content').press('Meta+z')
        assert '拖动快捷访问' not in page.locator('.cm-content').inner_text()
        page.locator('.cm-content').press('Meta+Shift+z')
        wait_saved(page)
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restarted = load_page(browser, preview, memory)
        assert order(restarted) == expected
        assert '拖动快捷访问' in restarted.locator('.cm-content').inner_text()
        shortcut(restarted, 'sources').click(button='right')
        restarted.get_by_role('menuitem', name='取消固定', exact=True).click()
        restarted.wait_for_function('!document.querySelector("[data-shortcut-id=sources]")')
        expected.remove('sources')
        expect_order(restarted, expected)
        shortcut(restarted, 'macro').click()
        restarted.get_by_role('heading', name='宏观经济', exact=True).wait_for()
        assert not errors, errors
        browser.close()
    print('Shortcut drag/drop, canceled drops, write failures and editor recovery verified')


if __name__ == '__main__':
    main()
