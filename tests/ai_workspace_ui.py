"""Verify AI panel coexistence, context, writes and history with an isolated transport."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import load_page, saved, search_go
from editor_helpers import fill_markdown


def select_reading_text(page, text):
    page.locator('#page .doc').evaluate('''(element, text) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const node = walker.currentNode;
            const start = node.textContent.indexOf(text);
            if (start >= 0) {
                const range = document.createRange();
                range.setStart(node, start);
                range.setEnd(node, start + text.length);
                const selection = window.getSelection();
                selection.removeAllRanges();
                selection.addRange(range);
                return;
            }
        }
        throw new Error('找不到选区');
    }''', text)


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, Path(sys.argv[1]))
        Path('/private/tmp/zhiyan-ai-update').mkdir(exist_ok=True)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '半导体设备', 'equipment')
        page.locator('#page [data-action="edit"]').first.click()
        original = '# 测试笔记\n\n## 推导\n\n需要改写的原始句子。公式 $R = D s$。\n\n```python\nimport numpy as np\n```\n\n## 其他\n\n保留段落。'
        fill_markdown(page, original)
        page.wait_for_function("JSON.parse(memory['zhiyan-workspace-development-v1']).nodes.equipment.body.includes('需要改写')")
        page.locator('#page [data-action="cancelEdit"]').click()
        select_reading_text(page, '需要改写的原始句子')
        page.keyboard.press('Meta+j')
        page.locator('#aiPanel:visible').wait_for()
        assert '选区' in page.locator('.ai-context-chip').inner_text()
        page.fill('#aiPrompt', '解释这段内容，给出改写')
        page.locator('.ai-composer [type="submit"]').click()
        page.locator('[data-ai="preview"]').wait_for()
        request = page.evaluate('aiTest.requests[0]')
        assert '需要改写的原始句子' in request['messages'][-1]['content']
        assert 'import numpy' in request['messages'][-1]['content']
        assert page.locator('.ai-message .katex').count() > 0
        assert page.locator('.ai-message pre').count() > 0
        assert page.locator('.ai-sources small').all_text_contents() == ['库内', '网页']

        page.locator('.ai-sources summary').first.click()
        detail = page.locator('.ai-sources em').first.inner_text()
        assert '推导' in detail and '第 3' in detail and '行' in detail, detail
        page.locator('.ai-sources summary').first.click()
        page.locator('[data-ai="preview"]').click()
        assert page.input_value('#aiWriteOperation') == 'replace'
        page.fill('#aiWriteContent', '修改后的句子')
        page.locator('.ai-write-preview [type="submit"]').click()
        page.wait_for_function("JSON.parse(memory['zhiyan-workspace-development-v1']).nodes.equipment.body.includes('修改后的句子')")
        assert '保留段落' in saved(page)['nodes']['equipment']['body']
        page.locator('#page .doc').click()
        page.keyboard.press('Meta+z')
        page.wait_for_function("JSON.parse(memory['zhiyan-workspace-development-v1']).nodes.equipment.body.includes('需要改写的原始句子')")

        page.locator('#page [data-action="openSide:equipment"]').first.click()
        page.locator('#sidePane:visible').wait_for()
        assert page.locator('#aiPanel:visible').count() == 1
        assert page.locator('.primary-pane:visible').count() == 1
        panel_bounds = page.locator('#aiPanel').bounding_box()
        side_bounds = page.locator('#sidePane').bounding_box()
        assert side_bounds['x'] + side_bounds['width'] <= panel_bounds['x'] + 2
        page.locator('#titlebar [data-action="toggleNav"]').click()
        page.locator('#titlebar [data-action="toggleTree"]').click()
        page.screenshot(path='/private/tmp/zhiyan-ai-update/ai-workspace.png')
        page.locator('#titlebar [data-action="themeToggle"]').click()
        page.locator('#page [data-action="toggleFocus"]').first.click()
        assert page.locator('#aiPanel').bounding_box()['height'] > 850
        assert page.locator('.primary-pane').bounding_box()['height'] > 850
        page.screenshot(path='/private/tmp/zhiyan-ai-update/ai-workspace-dark.png')
        page.keyboard.press('Escape')

        # 应用新建笔记，同时保留原文。
        page.locator('[data-ai="preview"]').click()
        page.select_option('#aiWriteOperation', 'new')
        page.fill('#aiNewTitle', '隔离 AI 新笔记')
        page.fill('#aiWriteContent', '# 新笔记\n\n测试内容')
        page.locator('.ai-write-preview [type="submit"]').click()
        page.wait_for_function("Object.values(JSON.parse(memory['zhiyan-workspace-development-v1']).nodes).some(node=>node.title==='隔离 AI 新笔记')")
        assert '需要改写的原始句子' in saved(page)['nodes']['equipment']['body']

        # 新会话和历史切换不丢失会话关联。
        page.locator('[data-ai="new"]').click()
        page.locator('[data-ai="history"]').click()
        page.locator('[data-ai-history="open"]').first.click()
        assert page.locator('.ai-message').count() == 2
        assert '半导体设备' in page.locator('.ai-context-chip').inner_text()

        page.evaluate('aiTest.slow = true')
        page.fill('#aiPrompt', '测试停止')
        page.keyboard.press('Meta+Enter')
        page.locator('[data-ai="stop"]').click()
        page.get_by_text('已停止生成', exact=True).wait_for()
        page.evaluate('aiTest.slow = false; aiTest.fail = true')
        page.fill('#aiPrompt', '测试错误')
        page.keyboard.press('Meta+Enter')
        page.get_by_text('Error: 隔离测试：服务连接失败', exact=True).wait_for()

        page.locator('[data-ai="settings"]').click()
        page.select_option('#aiSettingsProvider', 'deepseek')
        page.fill('#aiModel', 'deepseek-chat')
        page.locator('.ai-settings [type="submit"]').click()
        assert page.locator('#aiWeb').is_enabled()
        page.select_option('#aiProvider', 'compatible')
        assert page.locator('#aiWeb').is_disabled()
        page.fill('#aiPrompt', '未发送的会话草稿')
        page.wait_for_function("aiTest.conversations.some(chat=>chat.draft==='未发送的会话草稿')")
        page.locator('[data-ai="new"]').click()
        page.locator('[data-ai="history"]').click()
        page.locator('[data-ai-history="open"]').first.click()
        assert page.input_value('#aiPrompt') == '未发送的会话草稿'
        page.evaluate('aiTest.fail = false; aiTest.slow = true')
        page.fill('#aiPrompt', '退出前停止并保存')
        page.keyboard.press('Meta+Enter')
        page.wait_for_function("aiTest.requests.at(-1).messages.at(-1).content.includes('退出前停止并保存')")
        assert page.evaluate('aiTest.close()') is True
        assert page.evaluate("aiTest.conversations.find(chat=>chat.title==='解释这段内容，给出改写').messages.at(-1).status") == 'stopped'
        page.evaluate('aiTest.failSave = true')
        page.fill('#aiPrompt', '保存失败后重试的草稿')
        page.wait_for_timeout(700)
        assert page.evaluate('aiTest.close()') is False
        page.evaluate('aiTest.failSave = false')
        assert page.evaluate('aiTest.close()') is True
        assert page.evaluate("aiTest.conversations.some(chat=>chat.draft==='保存失败后重试的草稿')")
        page.set_viewport_size({'width': 840, 'height': 650})
        assert page.locator('#aiPanel').bounding_box()['width'] < 840
        page.locator('[data-ai="close"]').click()
        assert page.locator('#aiPanel').is_hidden()
        assert not errors, errors
        browser.close()
        print('AI workspace UI verified')


if __name__ == '__main__':
    main()
