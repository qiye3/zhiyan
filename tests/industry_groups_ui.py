"""Check title sections and direct industry entry against the research document."""
from pathlib import Path
import json
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page, saved, wait_saved


DOCUMENT_GROUPS = [
    ('上游资源与原材料', ['煤炭', '石油石化', '有色金属', '钢铁', '基础化工']),
    ('科技与信息产业', ['电子', '计算机', '通信', '传媒']),
    ('工业制造与高端装备', ['电力设备', '机械设备', '汽车', '国防军工']),
    ('消费产业', ['农林牧渔', '食品饮料', '家用电器', '纺织服饰', '轻工制造', '商贸零售', '社会服务', '美容护理']),
    ('医药与健康', ['医药生物']),
    ('金融与房地产', ['银行', '非银金融', '房地产']),
    ('基础设施与公共服务', ['公用事业', '交通运输', '建筑装饰', '建筑材料', '环保']),
    ('综合产业', ['综合']),
]


def assert_groups(page, action):
    sections = page.locator('.industry-group-section')
    assert sections.count() == 8
    for index, (heading, industries) in enumerate(DOCUMENT_GROUPS):
        section = sections.nth(index)
        assert section.locator('h2').inner_text() == heading
        assert section.locator('h2 button').count() == 0
        assert section.locator('.industry-folder strong').all_text_contents() == industries
        assert section.locator(f'.industry-folder[data-action^="{action}:"]').count() == len(industries)
    assert page.locator('.industry-groups .industry-folder').count() == 31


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
        original_nodes = saved(page)['nodes']
        page.locator('[data-action="module:library"]:visible').click()
        page.locator('#page [data-action="go:industry"]').click()
        assert_groups(page, 'go')
        assert '0 家公司' in page.locator('#page [data-action="go:medicine"]').inner_text()
        page.locator('#titlebar [data-action="themeToggle"]').click()
        page.screenshot(path=str(preview.parent / 'release/industry-grouped-home.png'))
        page.locator('#page [data-action="go:electronics"]').click()
        page.locator('.industry-overview').wait_for()
        assert page.locator('#page .page-head h1').inner_text() == '电子'
        page.locator('#titlebar [data-action="back"]').click()
        assert_groups(page, 'go')

        page.locator('[data-action="module:companies"]:visible').click()
        assert_groups(page, 'companyFolder')
        page.locator('#page [data-action="companyFolder:electronics"]').click()
        assert page.locator('#page .page-head h1').inner_text() == '电子'
        assert page.locator('[data-tab-id="companyLibrary"]').count() == 1
        page.locator('#titlebar [data-action="back"]').click()
        assert_groups(page, 'companyFolder')
        page.set_viewport_size({'width':900, 'height':700})
        assert page.locator('#page').evaluate('element => element.scrollWidth <= element.clientWidth')
        wait_saved(page)
        assert saved(page)['nodes'] == original_nodes

        # 顶层研究条目和自建行业继续可见，不混入文档规定的八组行业。
        memory = page.evaluate('JSON.parse(JSON.stringify(memory))')
        workspace = json.loads(memory[KEY])
        workspace['nodes']['custom_industry'] = {
            'id':'custom_industry', 'title':'自建研究方向', 'type':'industry', 'parent':'industry',
            'body':'', 'status':'待研究', 'tags':[], 'props':{}, 'relations':[], 'history':[],
        }
        workspace['nodes']['industry_note'] = {
            'id':'industry_note', 'title':'跨行业观察', 'type':'note', 'parent':'industry',
            'body':'观察记录', 'status':'待研究', 'tags':[], 'props':{}, 'relations':[], 'history':[],
        }
        workspace['session'].update(current='industry', sub='overview', homeVisible=False)
        memory[KEY] = json.dumps(workspace, ensure_ascii=False)
        restored = load_page(browser, preview, memory)
        assert restored.locator('.industry-group-section').count() == 9
        custom_group = restored.locator('[data-industry-group="custom"]')
        assert custom_group.locator('h2').inner_text() == '自建分类'
        assert custom_group.locator('[data-action="go:custom_industry"]').is_visible()
        assert restored.locator('#page [data-action="go:industry_note"]').is_visible()
        assert not errors, errors
        browser.close()
    print('PASS: titled industry groups, direct folder entry and custom research preservation')


if __name__ == '__main__':
    main()
