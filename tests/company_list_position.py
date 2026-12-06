"""Check delayed desktop-style list loading without opening the production library."""
from pathlib import Path
import json
import os
import sys
import tempfile

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, wait_saved


NATIVE_LIST = '''
  browserStore.native = true;
  browserStore.companyPage = async function(query, industry, context, status, offset, limit) {
    await new Promise(resolve => setTimeout(resolve, 120));
    const workspace = await browserStore.load();
    function belongs(id, parent) {
      if (!parent) {
        return true;
      }
      while (workspace.nodes[id]) {
        if (id === parent) {
          return true;
        }
        id = workspace.nodes[id].parent;
      }
      return false;
    }
    const matches = Object.values(workspace.nodes).filter(node =>
      node.type === 'company' && !node.deleted && belongs(node.industry, industry)
      && belongs(node.industry, context) && (!status || node.status === status)
      && (!query || (node.title + node.code).includes(query))
    );
    return {ids: matches.slice(offset, offset+limit).map(node => node.id), total:matches.length};
  };
'''


def main():
    preview = Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        seed = load_page(browser, preview)
        memory = seed.evaluate('JSON.parse(JSON.stringify(memory))')
        workspace = saved(seed)
        for ordinal in range(60):
            company = dict(workspace['nodes']['c002371'])
            identifier = f'position_{ordinal}'
            company.update(id=identifier, title=f'位置测试{ordinal:03}', code=f'{800000+ordinal:06}', body='', history=[], relations=[])
            workspace['nodes'][identifier] = company
        workspace['session'].update(current='equipment', sub='stocks', homeVisible=False, openTabs=['equipment'], scroll=400)
        workspace['session']['companyView'] = {'industry':'all','q':'','status':'all','page':0,'scroll':400}
        memory[KEY] = json.dumps(workspace, ensure_ascii=False)
        native_preview = Path(directory) / 'native-list.html'
        native_preview.write_text(preview.read_text().replace('browserStore.load().then(', NATIVE_LIST+'browserStore.load().then('))
        page = load_page(browser, native_preview, memory)
        page.locator('[data-company-row]').first.wait_for()
        page.wait_for_function('document.querySelector("#scroll").scrollTop === 400')
        identifier = page.locator('.company-row').nth(8).get_attribute('data-node-id')
        page.locator('.company-row .company-name').nth(8).click()
        page.locator('.company-overview').wait_for()
        page.locator('#titlebar [data-action="back"]').click()
        page.locator('[data-company-row]').first.wait_for()
        page.wait_for_function('document.querySelector("#scroll").scrollTop === 400')
        assert page.locator('.subnav [data-action="sub:stocks"]').get_attribute('class') == 'active'
        wait_saved(page)
        assert saved(page)['session']['current'] == 'equipment'
        assert saved(page)['session']['companyView']['scroll'] == 400
        assert saved(page)['nodes'][identifier]['industry'] == 'equipment'
        browser.close()
    print('PASS: delayed company list loading restores industry view and scroll')


if __name__ == '__main__':
    main()
