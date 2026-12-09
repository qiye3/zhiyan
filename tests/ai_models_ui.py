"""Verify conversation model controls, title hierarchy and actual request selection."""
from pathlib import Path
import os
import sys

from playwright.sync_api import sync_playwright
from writing_flow import load_page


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
        page.locator('[data-action="toggleAi"]').click()
        page.locator('#aiModelSelection option[value="catalog-main"]').wait_for(state='attached')
        page.select_option('#aiModelSelection', 'catalog-main')
        page.select_option('#aiReasoningEffort', 'max')
        page.fill('#aiPrompt', '复杂公式的推导')
        page.keyboard.press('Meta+Enter')
        page.locator('[data-ai="preview"]').wait_for()
        request = page.evaluate('aiTest.requests[0]')
        assert request['profile'] == 'codex'
        assert request['model'] == 'catalog-main'
        assert request['effort'] == 'max'
        assert page.locator('.ai-header .ai-main-title').inner_text() == '复杂公式的推导'
        assert page.locator('.ai-model-row').count() == 0
        assert page.locator('.ai-model-controls').bounding_box()['y'] >= page.locator('.ai-composer').bounding_box()['y'] + page.locator('.ai-composer').bounding_box()['height']
        page.locator('[data-action="themeToggle"]').click()
        page.screenshot(path='/private/tmp/zhiyan-ai-model-update/model-controls.png')

        page.locator('[data-ai="new"]').click()
        page.select_option('#aiProvider', 'deepseek')
        page.select_option('#aiModelSelection', 'deepseek-v4-pro')
        page.select_option('#aiReasoningEffort', 'none')
        page.fill('#aiPrompt', '新的独立会话')
        page.keyboard.press('Meta+Enter')
        page.locator('[data-ai="preview"]').wait_for()
        second = page.evaluate('aiTest.requests[1]')
        assert second['profile'] == 'deepseek'
        assert second['model'] == 'deepseek-v4-pro'
        assert second['effort'] == 'none'

        page.locator('[data-ai="history"]').click()
        page.get_by_role('button', name='复杂公式的推导', exact=False).first.click()
        assert page.input_value('#aiProvider') == 'codex'
        assert page.input_value('#aiModelSelection') == 'catalog-main'
        assert page.input_value('#aiReasoningEffort') == 'max'
        assert page.evaluate('aiTest.close()') is True
        snapshot = page.evaluate('JSON.parse(JSON.stringify(memory))')
        restored = load_page(browser, preview, snapshot, resume=False)
        restored.on('pageerror', lambda error: errors.append(str(error)))
        restored.locator('[data-action="toggleAi"]').click()
        restored.locator('#aiModelSelection option[value="catalog-main"]').wait_for(state='attached')
        assert restored.input_value('#aiProvider') == 'codex'
        assert restored.input_value('#aiReasoningEffort') == 'max'
        restored.select_option('#aiModelSelection', 'catalog-fast')
        assert restored.input_value('#aiReasoningEffort') == 'default'
        assert restored.locator('#aiReasoningEffort option[value="max"]').count() == 0
        restored.select_option('#aiProvider', 'compatible')
        assert restored.locator('#aiReasoningEffort').is_disabled()
        restored.select_option('#aiModelSelection', '__custom__')
        restored.fill('#aiCustomModel', 'custom-chat-v1')
        restored.locator('.ai-model-dialog [type="submit"]').click()
        assert restored.input_value('#aiModelSelection') == 'custom-chat-v1'
        assert restored.locator('#aiReasoningEffort').is_disabled()
        assert not errors, errors
        browser.close()
        print('Model controls and per-conversation settings verified')


if __name__ == '__main__':
    main()
