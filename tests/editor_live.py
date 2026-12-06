"""Verify live Markdown editing, preservation and history through the real editor UI."""
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import search_go

WORKSPACE_KEY = 'zhiyan-workspace-development-v1'


def stored_body(page):
    return page.evaluate(f"JSON.parse(memory['{WORKSPACE_KEY}']).nodes.equipment.body")


def wait_saved(page):
    page.wait_for_function("document.querySelector('#statusbar').textContent.includes('已保存')")


def edit_page(page):
    if page.locator('.cm-content').count():
        return
    page.locator('#page [data-action="edit"]').first.click()
    page.locator('.cm-content').wait_for()


def select_mode(page, mode):
    page.locator(f'[data-action="editorMode:{mode}"]').click()


def verify_preservation(page, markdown, replace=True):
    edit_page(page)
    if replace:
        fill_markdown(page, markdown)
    page.locator('[data-action="saveEdit"]').click()
    wait_saved(page)
    assert stored_body(page) == markdown
    edit_page(page)
    assert page.locator('[data-action="editorMode:live"]').get_attribute('aria-pressed') == 'true'
    assert page.locator('[data-action="editorMode:split"]').count() == 0
    assert page.locator('.cm-content').count() == 1
    assert page.locator('.md-heading-1').count() == 1
    assert page.locator('.md-table-preview table').count() == 1
    assert page.locator('.md-knowledge-link').inner_text() == '北方华创'
    assert '[[c002371]]' in page.locator('.md-code-block').all_inner_texts()[1]
    assert page.locator('img[src^="http"][referrerpolicy="no-referrer"]').count() == 1
    assert page.evaluate('window.untrustedArticle') is None
    assert int(page.locator('.md-strong').first.evaluate('element => getComputedStyle(element).fontWeight')) >= 600
    page.screenshot(path=str(Path(__file__).resolve().parents[1] / 'release/editor-live-preview.png'))
    select_mode(page, 'source')
    page.locator('.cm-content').click()
    page.keyboard.press('Meta+End')
    page.keyboard.insert_text('撤销测试')
    select_mode(page, 'live')
    select_mode(page, 'source')
    page.locator('.cm-content').click()
    page.keyboard.press('Meta+z')
    select_mode(page, 'live')
    page.locator('[data-action="saveEdit"]').click()
    wait_saved(page)
    assert stored_body(page) == markdown


def verify_link_insert_and_draft(page):
    edit_page(page)
    select_mode(page, 'source')
    fill_markdown(page, '中文实时编辑\n\n')
    page.locator('[data-action="insertLink"]').click()
    page.fill('#linkQuery', '002371')
    page.locator('[data-action="confirmLink:c002371"]').click()
    page.locator('[data-action="module:settings"]:visible').click()
    page.get_by_role('heading', name='设置与数据管理').wait_for()
    wait_saved(page)
    assert stored_body(page) == '中文实时编辑\n\n[[c002371]]'
    assert page.locator('#modalRoot').inner_text() == ''
    search_go(page, '半导体设备', 'equipment')
    edit_page(page)


def verify_pure_black(page):
    page.locator('#titlebar [data-action="themeToggle"]').click()
    edit_page(page)
    for selector in ['#titlebar', '#nav', '#tree', '.work', '#statusbar', '#markdownEditor']:
        color = page.locator(selector).evaluate('element => getComputedStyle(element).backgroundColor')
        assert color == 'rgb(0, 0, 0)', (selector, color)
    assert page.locator('[data-action="editorMode:split"]').count() == 0


def verify_custom_theme(page, browser, preview, errors, external_requests):
    page.locator('[data-action="module:settings"]:visible').click()
    page.locator('#themeColorHex').fill('#7c3aed')
    page.locator('[data-action="applyThemeColor"]').click()
    wait_saved(page)
    workspace = json.loads(page.evaluate(f"memory['{WORKSPACE_KEY}']"))
    assert workspace['themeColor'] == '#7c3aed'
    primary = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--primary-bg').trim()")
    assert primary == '#7c3aed'
    assert page.locator('.work').evaluate('element => getComputedStyle(element).backgroundColor') == 'rgb(0, 0, 0)'
    memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
    restored = browser.new_page(viewport={'width': 1440, 'height': 1000})
    restored.on('pageerror', lambda error: errors.append(str(error)))
    restored.on('request', lambda request: external_requests.append(request.url))
    load_preview(restored, preview, memory)
    restored.locator('#page > .page-head h1').wait_for()
    restored.locator('[data-action="module:settings"]:visible').click()
    assert restored.locator('#themeColorHex').input_value() == '#7c3aed'
    restored.screenshot(path=str(Path(__file__).resolve().parents[1] / 'release/theme-customization.png'))
    restored.locator('#themeColorHex').fill('#badzzz')
    restored.locator('[data-action="applyThemeColor"]').click()
    assert '六位 HEX' in restored.locator('#toastRoot').inner_text()
    assert json.loads(restored.evaluate(f"memory['{WORKSPACE_KEY}']"))['themeColor'] == '#7c3aed'
    restored.locator('[data-action="resetThemeColor"]').click()
    wait_saved(restored)
    assert restored.locator('#themeColorHex').input_value() == '#176e68'


def load_preview(page, preview, memory):
    serialized = json.dumps(memory, ensure_ascii=False).replace('<', r'\u003c')
    memory_script = """<script>
      const memory = MEMORY;
      Object.defineProperty(window, 'localStorage', {value: {
        getItem: key => memory[key] ?? null,
        setItem: (key, value) => memory[key] = value
      }});
    </script>""".replace('MEMORY', serialized)
    page.set_content(preview.read_text().replace('<script>', memory_script + '<script>', 1))


def main():
    preview = Path(sys.argv[1]).resolve()
    markdown = (Path(__file__).parent / 'fixtures/editor-roundtrip.md').read_text()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = browser.new_page(viewport={'width': 1440, 'height': 1000})
        page.set_default_timeout(7000)
        errors = []
        external_requests = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('request', lambda request: external_requests.append(request.url))
        load_preview(page, preview, {})
        page.locator('#homeScreen h1:visible, #page > .page-head h1:visible, #page .editor-toolbar:visible').first.wait_for()
        wait_saved(page)
        search_go(page, '半导体设备', 'equipment')
        verify_preservation(page, markdown)
        verify_link_insert_and_draft(page)
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        workspace = json.loads(memory[WORKSPACE_KEY])
        windows_markdown = markdown.replace('\n', '\r\n')
        workspace['nodes']['equipment']['body'] = windows_markdown
        memory[WORKSPACE_KEY] = json.dumps(workspace, ensure_ascii=False)
        page = browser.new_page(viewport={'width': 1440, 'height': 1000})
        page.set_default_timeout(7000)
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('request', lambda request: external_requests.append(request.url))
        load_preview(page, preview, memory)
        page.locator('#page > .page-head h1, #page .editor-toolbar').first.wait_for()
        verify_preservation(page, windows_markdown, replace=False)
        verify_pure_black(page)
        page.screenshot(path=str(Path(__file__).resolve().parents[1] / 'release/editor-pure-black.png'))
        verify_custom_theme(page, browser, preview, errors, external_requests)
        assert not errors, errors
        assert not external_requests, external_requests
        browser.close()
    print('PASS: single-column live editing, Markdown preservation, mode-switch undo, internal links, draft guard, safe rendering')


if __name__ == '__main__':
    main()
