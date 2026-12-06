"""Check middle-tree scroll retention with isolated long directories."""
from pathlib import Path
import json
import os
import subprocess
import sys

from playwright.sync_api import sync_playwright
from writing_flow import load_page, KEY

ROOT = Path(__file__).resolve().parents[1]


def fixture_memory():
    result = subprocess.run([
        'node', '--input-type=module', '-e',
        "import {initial} from './src/seed.js'; process.stdout.write(JSON.stringify(initial));",
    ], cwd=ROOT, capture_output=True, text=True, check=True)
    nodes = json.loads(result.stdout)

    def node(identifier, title, parent, kind='article'):
        return {
            'id': identifier, 'title': title, 'parent': parent, 'type': kind,
            'body': '', 'status': '待研究', 'tags': [], 'props': {}, 'relations': [], 'history': [],
        }

    for suffix in ['a', 'b']:
        root = 'scroll_' + suffix
        nodes[root] = {**node(root, '目录 ' + suffix.upper(), None, 'module'), 'custom': True}
        for index in range(80):
            identifier = f'{root}_{index}'
            nodes[identifier] = node(identifier, f'条目 {suffix.upper()} {index:02}', root)
        group = root + '_40'
        nodes[group]['type'] = 'module'
        for index in range(4):
            identifier = f'{group}_child_{index}'
            nodes[identifier] = node(identifier, f'子页 {index}', group)
    data = {
        'format': 'zhiyan-prototype-v1', 'nodes': nodes, 'fav': [], 'customAttrs': [], 'dark': True,
        'shortcuts': ['scroll_a', 'scroll_b'],
        'session': {
            'current': 'scroll_a_20', 'openTabs': ['scroll_a_20'],
            'treeRoots': {'scroll_a_20': 'scroll_a'}, 'expanded': ['scroll_a', 'scroll_b'],
            'treeHidden': False, 'navHidden': False, 'homeVisible': False,
        },
    }
    return {KEY: json.dumps(data, ensure_ascii=False)}


def scroll_position(page):
    return page.locator('#tree .tree-list').evaluate('element => element.scrollTop')


def expect_position(page, expected):
    page.wait_for_function('expected => Math.abs(document.querySelector("#tree .tree-list").scrollTop - expected) < 2', arg=expected)


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True,
        )
        page = load_page(browser, Path(sys.argv[1]).resolve(), fixture_memory())
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        toggle = page.locator('#tree [data-action="expand:scroll_a_40"]')
        toggle.scroll_into_view_if_needed()
        original = scroll_position(page)
        assert original > 200
        toggle.click()
        expect_position(page, original)
        page.locator('#tree [data-action="expand:scroll_a_40"]').click()
        expect_position(page, original)
        page.locator('#tree [data-action="go:scroll_a_40"]').click()
        page.wait_for_function('document.querySelector("#page h1")?.textContent.includes("条目 A 40")')
        expect_position(page, original)

        page.locator('[data-action="shortcutGo:scroll_b"]').click()
        expect_position(page, 0)
        page.locator('#tree .tree-list').evaluate('element => { element.scrollTop = 700; }')
        other = scroll_position(page)
        page.locator('[data-action="shortcutGo:scroll_a"]').click()
        expect_position(page, original)
        page.locator('[data-action="shortcutGo:scroll_b"]').click()
        expect_position(page, other)
        page.locator('[data-action="shortcutGo:scroll_a"]').click()
        expect_position(page, original)

        page.locator('#treeQuery').fill('条目 A 40')
        assert page.locator('#tree .tree-row').count() == 1
        page.locator('#treeQuery').fill('')
        expect_position(page, original)
        page.locator('[data-action="toggleTree"]').click()
        page.locator('[data-action="toggleTree"]').click()
        expect_position(page, original)
        assert not errors, errors
        browser.close()
    print('Middle-tree expansion, page navigation, directory switching, filtering and hide/show retain scroll.')


if __name__ == '__main__':
    main()
