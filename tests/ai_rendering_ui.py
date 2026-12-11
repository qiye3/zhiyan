"""Render saved AI LaTeX and knowledge citations using artificial conversation data."""
from pathlib import Path
import json
import os
import subprocess
import sys

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page

ROOT = Path(__file__).resolve().parents[1]


def fixture_memory():
    result = subprocess.run([
        'node', '--input-type=module', '-e',
        "import {initial} from './src/seed.js'; "
        "import {DEFAULT_AI_CONFIG} from './src/ai/panel.js'; "
        "process.stdout.write(JSON.stringify({nodes: initial, config: DEFAULT_AI_CONFIG}));",
    ], cwd=ROOT, capture_output=True, text=True, check=True)
    fixture = json.loads(result.stdout)
    workspace = {
        'format': 'zhiyan-prototype-v1', 'nodes': fixture['nodes'],
        'fav': [], 'customAttrs': [], 'dark': False,
        'session': {'current': 'personal', 'openTabs': ['personal'], 'homeVisible': False},
    }
    answer = r'''块级公式：

\[
b_{n-1}2^{n-1}\quad\text{改为}\quad -b_{n-1}2^{n-1}
\]

行内公式 \(2+(-2)=0\)。[[equipment|示例资料]]

`\(literal\)`'''
    conversation = {
        'id': 'rendering', 'title': '公式与引用显示', 'updatedAt': '2026-12-10T12:00:00Z',
        'draft': '', 'noteIds': [], 'context': None, 'web': False, 'library': False,
        'messages': [{'id': 'answer', 'role': 'assistant', 'content': answer, 'status': 'complete'}],
    }
    fixture['config']['lastConversationId'] = conversation['id']
    return {
        KEY: json.dumps(workspace, ensure_ascii=False),
        'zhiyan-ai-isolated-test': json.dumps({
            'config': fixture['config'], 'conversations': [conversation],
        }, ensure_ascii=False),
    }


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        preview = Path(sys.argv[1]).resolve()
        page = load_page(browser, preview, fixture_memory())
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        assert page.locator('#tabs [title="打开页面"]').count() == 0
        page.locator('[data-action="toggleAi"]').click()
        body = page.locator('.ai-assistant .ai-message-body')
        body.locator('.katex').first.wait_for()
        assert body.locator('.katex-mathml').count() == 2
        assert body.locator('.katex-error').count() == 0
        assert body.locator('code').inner_text() == r'\(literal\)'
        link = body.get_by_role('button', name='示例资料', exact=True)
        assert link.get_attribute('data-knowledge-id') == 'equipment'
        page.screenshot(path=str(preview.with_name('ai-answer-fixed.png')))
        link.click()
        page.wait_for_function('document.querySelector("#page h1")?.textContent.includes("半导体设备")')
        page.fill('#aiPrompt', '收起后保留的草稿')
        page.keyboard.press('Meta+j')
        page.locator('#aiPanel').wait_for(state='hidden')
        page.keyboard.press('Meta+j')
        page.locator('#aiPanel:visible').wait_for()
        assert page.input_value('#aiPrompt') == '收起后保留的草稿'
        page.keyboard.press('Control+j')
        page.locator('#aiPanel').wait_for(state='hidden')
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    main()
