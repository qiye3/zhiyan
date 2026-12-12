"""隔离验证来源对照、修改建议、拒绝和应用后的历史记录。"""
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved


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
        source = data['nodes']['equipment']
        source['body'] = '# 样本来源\n\n来源的段落。'
        body = '词条原文。\n\n- 来源：[[equipment#样本来源]]'
        data['nodes']['derived'] = dict(
            source, id='derived', title='示例派生词条', body=body,
            props={'term_entry': '1', 'term_domain': '数学', 'term_definition': '示例'},
        )
        page = load_page(browser, preview, {KEY: json.dumps(data)}, resume=False)
        page.set_default_timeout(5000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.locator('#homeScreen').get_by_text('设置与数据', exact=True).click()
        page.locator('[data-action="sub:health"]').click()
        proposal = dict(page_id='derived', expected_version=1, original='词条原文', replacement='词条建议', reason='补充定义')
        submit = "args => window.reviewTest('propose_health_edit', args)"
        page.evaluate(submit, proposal)
        page.locator('[data-health="reject"]').click()
        assert saved(page)['nodes']['derived']['body'] == body
        page.evaluate(submit, proposal)
        next_proposal = dict(proposal, page_id='equipment', original='来源的段落', replacement='另一条建议')
        page.evaluate(submit, next_proposal)
        page.locator('[data-health="scan"]').click()
        page.locator('#healthList').wait_for()
        page.locator('[data-filter="text"]').fill('保留筛选')
        page.locator('[data-health="preview"]').first.click()
        page.set_viewport_size({'width': 860, 'height': 700})
        assert page.locator('.ai-write-preview').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
        assert page.locator('.ai-before').inner_text() == '词条原文'
        assert page.locator('#aiWriteOperation').is_disabled()
        page.locator('#aiWriteContent').fill('编辑后内容')
        page.locator('.ai-write-preview [type="submit"]').click()
        page.wait_for_function("JSON.parse(memory['zhiyan-workspace-development-v1']).nodes.derived.body.startsWith('编辑后内容')")
        changed = saved(page)['nodes']['derived']
        assert changed['history'][0]['body'] == body
        assert changed['body'] == body.replace('词条原文', '编辑后内容')
        page.locator('.ai-write-preview').wait_for(state='hidden')
        remaining = page.locator('#healthCenter [data-health="preview"]')
        assert remaining.count() == 1
        assert '另一条建议' not in saved(page)['nodes']['equipment']['body']
        page.locator('[data-filter="text"]').wait_for()
        assert page.locator('[data-filter="text"]').input_value() == '保留筛选'
        assert remaining.evaluate('button => document.activeElement === button')
        remaining.click()
        assert page.locator('.ai-before').inner_text() == '来源的段落'
        page.locator('.ai-write-preview footer [data-preview="close"]').click()
        page.locator('[data-health="reject"]').click()
        page.locator('[data-action="healthView:sources"]:enabled').click()
        page.locator('[data-health="pairs"]').click()
        page.locator('[data-filter="pairs"]').fill('样本来源')
        assert page.locator('#healthPairs').evaluate('el => el.scrollWidth <= el.clientWidth + 1')
        page.set_viewport_size({'width': 1380, 'height': 900})
        page.locator('[data-health="pair"]').click()
        page.locator('#sidePane').get_by_text('来源的段落。', exact=True).wait_for()
        assert '编辑后内容' in page.locator('#page').inner_text()
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    main()
