"""Exercise visible generation stages and immutable question quotes in isolated data."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from ai_workspace_ui import select_reading_text
from editor_helpers import fill_markdown
from writing_flow import load_page, search_go


def main():
    preview = Path(sys.argv[1])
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
        fill_markdown(page, '# 测试原文\n\n## 概念\n\n当时选择的引用原文。\n\n这段内容以后会修改。')
        page.locator('#page [data-action="cancelEdit"]').click()
        select_reading_text(page, '当时选择的引用原文')
        page.keyboard.press('Meta+j')
        page.evaluate('aiTest.phaseDelay = 1250; aiTest.slow = true')
        page.fill('#aiPrompt', '解释所选内容')
        page.keyboard.press('Meta+Enter')
        page.wait_for_function("document.querySelector('.ai-generating')?.textContent.includes('思考中')")
        page.wait_for_function("document.querySelector('.ai-generating')?.textContent.includes('1 秒')")
        page.wait_for_function("document.querySelector('.ai-generating')?.textContent.includes('搜索中')")
        page.wait_for_function("document.querySelector('.ai-streaming')?.textContent.length > 0")
        assert page.locator('[data-ai="stop"]').is_visible()
        assert '正在生成' in page.locator('.ai-generating').inner_text()
        page.screenshot(path='/private/tmp/zhiyan-ai-stream-update/generating.png')
        page.locator('[data-ai="preview"]').wait_for()
        assert page.locator('.ai-assistant .ai-message-body').inner_text().count('这是隔离测试回答') == 1
        quote = page.locator('.ai-quote')
        assert '当时选择的引用原文' in quote.inner_text()
        quote.locator('summary').click()
        assert quote.locator('.ai-quote-body').inner_text() == '当时选择的引用原文'
        page.locator('[data-ai="detach-context"]').click()
        assert quote.locator('.ai-quote-body').inner_text() == '当时选择的引用原文'
        page.screenshot(path='/private/tmp/zhiyan-ai-stream-update/quote-history.png')

        page.evaluate('aiTest.phaseDelay = 0')
        page.fill('#aiPrompt', '中断后保留已经收到的文字')
        page.keyboard.press('Meta+Enter')
        page.wait_for_function("document.querySelector('.ai-streaming')?.textContent.length > 0")
        partial = page.locator('.ai-streaming').inner_text()
        assert page.evaluate('aiTest.requests[1].conversationId === aiTest.conversations[0].id')
        assert page.evaluate('aiTest.requests[1].parentMessageId === aiTest.conversations[0].messages[1].id')
        page.locator('[data-ai="stop"]').click()
        page.get_by_text('已停止生成', exact=True).wait_for()
        assert page.evaluate('aiTest.conversations[0].messages.at(-1).content').startswith(partial)
        assert page.evaluate('aiTest.close()') is True
        snapshot = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, snapshot, resume=False)
        restored.on('pageerror', lambda error: errors.append(str(error)))
        restored.locator('[data-action="toggleAi"]').click()
        assert restored.locator('.ai-quote-body').inner_text() == '当时选择的引用原文'
        restored.locator('[data-ai="history"]').click()
        restored.fill('#aiHistoryQuery', '选择的引用原文')
        restored.locator('[data-ai-history="open"]').click()
        assert restored.locator('.ai-quote[open]').count() == 1
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    main()
