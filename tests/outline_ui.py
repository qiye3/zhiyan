"""Check inspector navigation in reading, both editor modes and independent panes."""
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, search_go
from dual_pane import open_right

SOURCE = '## 研究问题\n\n从需求、产品与客户三个角度建立研究框架。\n\n' + '\n\n'.join(
    f'### 研究记录\n\n第 {index} 份公开演示资料。' + '阅读正文与研究线索。' * 35
    for index in range(12)
) + '\n\n```python\n# 只是代码注释\n```\n\n下一步行动\n---\n\n保持问题清晰，逐步积累资料。'


def main():
    preview = Path(sys.argv[1])
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        setup = load_page(browser, preview)
        data = saved(setup)
        setup.close()
        data['nodes']['macro_0']['body'] = SOURCE.replace('\n', '\r\n')
        data['nodes']['macro_1']['body'] = SOURCE.replace('下一步行动', '右栏行动')
        page = load_page(browser, preview, {KEY: json.dumps(data, ensure_ascii=False)}, resume=False)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '经济运行机制', 'macro_0')
        page.locator('[data-action="toggleInspector"]').click()
        assert page.locator('.outline-entry').count() == 14
        assert page.locator('.outline-entry').filter(has_text='只是代码').count() == 0
        page.locator('.outline-entry').get_by_text('下一步行动', exact=True).click()
        heading = page.locator('#page .doc h2').filter(has_text='下一步行动')
        assert page.locator('#scroll').evaluate('element => element.scrollTop') > 1000
        assert heading.bounding_box()['y'] >= page.locator('#scroll').bounding_box()['y']

        page.locator('#page [data-action="edit"]').first.click()
        for mode in ['source', 'live']:
            page.locator(f'[data-action="editorMode:{mode}"]').click()
            page.locator('.outline-entry').get_by_text('下一步行动', exact=True).click()
            page.keyboard.insert_text('定位标记')
            page.wait_for_function("JSON.parse(memory['zhiyan-workspace-development-v1']).nodes.macro_0.body.includes('定位标记下一步行动')")
            page.keyboard.press('Meta+z')
            page.wait_for_function("!JSON.parse(memory['zhiyan-workspace-development-v1']).nodes.macro_0.body.includes('定位标记')")
        page.keyboard.press('Meta+End')
        page.keyboard.insert_text('\n\n## 新增小节')
        page.locator('.outline-entry').get_by_text('新增小节', exact=True).wait_for()
        page.locator('#page [data-action="cancelEdit"]').click()

        open_right(page, '中国经济', 'macro_1')
        page.locator('#sidePane .side-document').click(position={'x': 20, 'y': 20})
        page.locator('.outline-entry').get_by_text('右栏行动', exact=True).click()
        assert page.locator('#sidePane').evaluate('element => element.scrollTop') > 1000
        assert page.locator('[data-action^="outlineHeading:side:"]').count() == 14
        page.locator('#sidePane [data-action="side:edit"]').click()
        page.locator('.outline-entry').get_by_text('右栏行动', exact=True).click()
        page.keyboard.insert_text('右侧定位')
        page.wait_for_function("JSON.parse(memory['zhiyan-workspace-development-v1']).nodes.macro_1.body.includes('右侧定位右栏行动')")
        assert '右侧定位' not in saved(page)['nodes']['macro_0']['body']
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    main()
