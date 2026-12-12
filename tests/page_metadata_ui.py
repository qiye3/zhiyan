"""Exercise metadata MCP handlers in the real workspace with isolated memory storage."""
from pathlib import Path
import os
import subprocess

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ENTRY = '''
import { mountWorkspace } from './src/legacy/workspace.js';
import { shell } from './src/legacy/shell.js';
import { initial } from './src/seed.js';
import { validateSnapshot } from './src/storage/validation.js';
import { imageIconFromBytes } from './src/api/icon-image.mjs';
const data = window.testSaved || {
  format:'zhiyan-prototype-v1', nodes:structuredClone(initial), fav:[], customAttrs:[], dark:true,
  shortcuts:['personal'], session:{current:'personal', openTabs:['personal'], expanded:['personal'], treeHidden:false},
};
const versions = Object.fromEntries(Object.keys(data.nodes).map(id => [id,1]));
const store = {
  native:false,
  nodeVersion:id => versions[id] || 0,
  async save(snapshot, {nodeIds} = {}) {
    validateSnapshot(snapshot);
    window.testSaved = structuredClone(snapshot);
    for (const id of nodeIds || []) {
      versions[id] = (versions[id] || 0) + 1;
    }
  },
  async backup() { return '/isolated-backup.sqlite'; },
  async onKnowledgeRequest(handler) { window.callApi = handler; },
};
window.testImageIcon = imageIconFromBytes(new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" onload="window.bad=true"><circle cx="12" cy="12" r="10" fill="red"/></svg>'
));
document.getElementById('root').innerHTML = shell;
mountWorkspace(store, data).then(() => { window.testReady = true; });
'''


def load_workspace(browser, javascript, styles, saved=None):
    page = browser.new_page(viewport={'width': 1380, 'height': 900})
    page.set_content('<style>' + styles + '</style><div id="root"></div>')
    if saved:
        page.evaluate('saved => { window.testSaved = saved; }', saved)
    page.add_script_tag(content=javascript)
    page.wait_for_function('window.testReady')
    page.locator('[data-action="module:library"]:visible').click()
    return page


def api(page, name, arguments):
    return page.evaluate('([name, args]) => window.callApi(name, args)', [name, arguments])


def main():
    javascript = subprocess.run([
        str(ROOT / 'node_modules/.bin/esbuild'), '--bundle', '--format=iife', '--target=safari15', '--log-level=error',
    ], cwd=ROOT, input=ENTRY, text=True, capture_output=True, check=True).stdout
    styles = '\n'.join((ROOT / filename).read_text() for filename in [
        'src/styles.css', 'src/editor/editor.css', 'src/editor/code.css', 'src/editor/math.css',
        'src/theme.css', 'src/workspace/panes.css', 'src/workspace/dictionary.css', 'src/workspace/discovery.css',
    ])
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True,
        )
        page = load_workspace(browser, javascript, styles)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        original = api(page, 'get_page', {'page_id': 'personal'})
        api(page, 'set_page_icon', {'page_id': 'personal', 'expected_version': original['version'], 'icon': {'type': 'emoji', 'text': '📚'}})
        assert page.locator('[data-shortcut-id="personal"] .page-icon').inner_text() == '📚'
        assert page.locator('[data-tree-page-id="personal"] .page-icon').inner_text() == '📚'
        assert page.locator('[data-action="go:personal"].industry-folder .page-icon').inner_text() == '📚'
        current = api(page, 'get_page', {'page_id': 'personal'})
        image = page.evaluate('window.testImageIcon')
        api(page, 'import_page_icon', {'page_id': 'personal', 'expected_version': current['version'], 'icon': image, 'backup': False})
        page.wait_for_function('Array.from(document.querySelectorAll("img.page-icon")).every(image => image.complete && image.naturalWidth > 0)')
        assert not page.evaluate('Boolean(window.bad)')
        current = api(page, 'get_page', {'page_id': 'personal'})
        expected = [child['id'] for child in reversed(current['children']) if child['reorderable']]
        parameters = {'parent_id': 'personal', 'pages': [
            {'page_id': child['id'], 'expected_version': child['version']}
            for child in reversed(current['children']) if child['reorderable']
        ]}
        api(page, 'reorder_pages', parameters)
        if page.locator('[data-action="expand:personal"]').get_attribute('aria-label').startswith('展开'):
            page.locator('[data-action="expand:personal"]').click()
        actual = page.locator('#tree [data-tree-page-id]').evaluate_all('(rows, ids) => rows.map(row => row.dataset.treePageId).filter(id => ids.includes(id))', expected)
        assert actual == expected
        snapshot = page.evaluate('window.testSaved')
        restarted = load_workspace(browser, javascript, styles, snapshot)
        restored = api(restarted, 'get_page', {'page_id': 'personal'})
        assert restored['icon'] == image
        assert [child['id'] for child in restored['children'] if child['reorderable']] == expected
        restarted.screenshot(path='/private/tmp/zhiyan-mcp-icons-order/ui.png')
        created = api(page, 'create_directory', {'parent_id': 'personal', 'page_id': 'trash_sample', 'title': '回收样本'})
        page.locator('[data-tree-page-id="trash_sample"]').click()
        args = {'page_id': 'trash_sample', 'expected_version': created['pages'][0]['version'], 'dry_run': False}
        api(page, 'trash_page', args)
        assert page.locator('[data-tree-page-id="trash_sample"]').count() == 0
        assert page.evaluate('window.testSaved.nodes.trash_sample.deleted')
        args['expected_version'] = api(page, 'list_trash', {'query': 'trash_sample'})['pages'][0]['version']
        api(page, 'restore_page', args)
        assert not page.evaluate('window.testSaved.nodes.trash_sample.deleted')
        assert api(page, 'get_page', {'page_id': 'trash_sample'})['parent_id'] == 'personal'
        assert not errors, errors
        browser.close()
    print('Icon rendering, API ordering and restart persistence verified in isolated UI.')


if __name__ == '__main__':
    main()
