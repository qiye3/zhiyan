"""UI safety scenarios using an explicit in-memory browser storage substitute."""
from pathlib import Path
import json
import os
import sys
import tempfile

from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import search_go


WORKSPACE_KEY = 'zhiyan-workspace-development-v1'


def load_preview(page, preview):
    storage = """<script>
    const memory = {};
    window.failWrites = false;
    Object.defineProperty(window, 'localStorage', {value: {
      getItem: key => memory[key] ?? null,
      setItem: (key, value) => {
        if (window.failWrites && (window.failWrites !== 'restore' || JSON.parse(value).nodes.equipment.body.startsWith('恢复的正文'))) throw new Error('模拟存储写入失败');
        memory[key] = value;
      }
    }});
    // 原生插件使用异步 confirm；应用应使用自己的确认界面。
    window.confirm = async () => false;
    </script>"""
    page.set_content(preview.read_text().replace('<script>', storage + '<script>', 1))
    page.locator('#homeScreen h1').wait_for()
    wait_saved(page)


def wait_saved(page):
    page.wait_for_function("document.querySelector('#statusbar').textContent.includes('已保存')")


def saved_workspace(page):
    return page.evaluate(f"JSON.parse(memory['{WORKSPACE_KEY}'])")


def import_backup(page, path):
    page.locator('[data-action="import"]').first.click()
    page.locator('#filePicker').set_input_files(str(path))
    page.locator('[data-action="commitImport"]').click()


def verify_confirmations(page):
    search_go(page, '半导体设备', 'equipment')
    page.locator('#page [data-action="edit"]').first.click()
    fill_markdown(page, '切页前自动提交的正文')
    page.locator('[data-action="module:settings"]:visible').click()
    page.get_by_role('heading', name='设置与数据管理').wait_for()
    wait_saved(page)
    assert saved_workspace(page)['nodes']['equipment']['body'] == '切页前自动提交的正文'
    assert page.locator('#modalRoot').inner_text() == ''
    page.locator('summary', has_text='高级选项').click()
    page.locator('[data-action="reset"]').click()
    page.locator('#modalRoot [data-action="closeModal"]').first.click()
    assert saved_workspace(page)['nodes']['equipment']['body'] == '切页前自动提交的正文'
    search_go(page, '002371', 'c002371')
    page.locator('[data-action="sub:properties"]').click()
    page.locator('[data-prop="products"]').fill('自动提交的属性')
    page.locator('[data-action="module:settings"]:visible').click()
    page.get_by_role('heading', name='设置与数据管理').wait_for()
    wait_saved(page)
    assert saved_workspace(page)['nodes']['c002371']['props']['products'] == '自动提交的属性'


def verify_restore(page, directory):
    original = saved_workspace(page)
    imported = json.loads(json.dumps(original))
    imported['nodes']['equipment']['body'] = '恢复的正文\n<script>window.unsafeArticle = true</script>'
    path = directory / 'import.json'
    path.write_text(json.dumps(imported, ensure_ascii=False))
    page.evaluate("window.failWrites = 'restore'")
    with page.expect_download():
        import_backup(page, path)
    page.wait_for_function("document.querySelector('#toastRoot').textContent.includes('恢复失败')")
    assert saved_workspace(page)['nodes'] == original['nodes']
    page.locator('#modalRoot [data-action="closeModal"]').first.click()
    page.evaluate('window.failWrites = false')
    with page.expect_download() as download:
        import_backup(page, path)
    page.get_by_role('heading', name='恢复完成', exact=True).wait_for()
    backup = json.loads(Path(download.value.path()).read_text())
    assert backup['nodes'] == original['nodes']
    assert saved_workspace(page)['nodes'] == imported['nodes']
    page.locator('#modalRoot [data-action="closeModal"]').first.click()
    page.locator('#titlebar [data-action="search"]').click()
    page.fill('#globalSearch', 'equipment')
    page.fill('#globalSearch', '半导体设备')
    page.locator('[data-action="searchGo:equipment"]').click()
    assert '恢复的正文' in page.locator('#page').inner_text()
    assert page.evaluate('window.unsafeArticle') is None
    page.locator('#page [data-action="edit"]').first.click()
    fill_markdown(page, '写入失败后重试保留正文')
    page.evaluate('window.failWrites = true')
    page.locator('[data-action="saveEdit"]').click()
    page.locator('[data-action="retrySave"]').wait_for()
    assert saved_workspace(page)['nodes'] == imported['nodes']
    page.evaluate('window.failWrites = false')
    page.locator('[data-action="retrySave"]').click()
    wait_saved(page)
    assert saved_workspace(page)['nodes']['equipment']['body'] == '写入失败后重试保留正文'


def main():
    preview = Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = browser.new_page(viewport={'width': 1380, 'height': 900}, accept_downloads=True)
        page.set_default_timeout(5000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        load_preview(page, preview)
        verify_confirmations(page)
        verify_restore(page, Path(directory))
        assert not errors, errors
        browser.close()
    print('PASS: async confirmation, draft retention, backup-before-restore, restore failure, save retry, script escaping')


if __name__ == '__main__':
    main()
