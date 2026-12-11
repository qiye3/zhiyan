"""Measure dictionary interaction using artificial terms and lightweight session saves."""
from pathlib import Path
import json
import os
import subprocess
import sys

from playwright.sync_api import sync_playwright
from writing_flow import KEY, load_page

ROOT = Path(__file__).resolve().parents[1]


def fixture_memory(count=15903):
    result = subprocess.run([
        'node', '--input-type=module', '-e',
        "import {initial} from './src/seed.js'; process.stdout.write(JSON.stringify(initial));",
    ], cwd=ROOT, capture_output=True, text=True, check=True)
    nodes = json.loads(result.stdout)
    titles = ['控制理论', '量子统计', '向量空间', '信息熵', '资本回报率', '梯度下降', '重积分', '时间复杂度']
    for index in range(count):
        identifier = f'performance_term_{index}'
        domain = f'学科 {index % 8} / 分支 {index // 8 % 16}'
        if index % 3 == 0:
            domain += f'；学科 {(index + 1) % 8} / 分支 {index // 16 % 16}'
        nodes[identifier] = {
            'id': identifier, 'title': f'{titles[index % len(titles)]} {index}',
            'type': 'article', 'parent': None, 'status': '初步研究',
            'body': '用于人工性能测试的知识说明。' * 30,
            'tags': [], 'relations': [], 'history': [],
            'props': {
                'term_entry': '1', 'term_aliases': f'{chr(65 + index % 26)}Alias {index}',
                'term_domain': domain, 'term_definition': '用于评估词典性能的人工释义，检查打开与切换时能否保持流畅。',
            },
        }
    return {KEY: json.dumps({
        'format': 'zhiyan-prototype-v1', 'nodes': nodes, 'fav': [], 'customAttrs': [], 'dark': False,
        'session': {'current': 'risk_section', 'openTabs': ['risk_section'], 'homeVisible': False},
    }, ensure_ascii=False)}


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
            headless=True,
        )
        page = load_page(browser, Path(sys.argv[1]).resolve(), fixture_memory())
        samples = []
        for iteration in range(2):
            sample = page.evaluate('''async () => {
              const started = performance.now();
              document.querySelector('#nav [data-action="module:dictionary"]').click();
              while (!document.querySelector('#dictionaryControls')) {
                if (performance.now() - started > 7000) throw new Error('词典未能打开');
                await new Promise(resolve => setTimeout(resolve, 0));
              }
              document.querySelector('#dictionaryResults').getBoundingClientRect();
              return {
                openAndLayoutMs: performance.now() - started,
                rows: document.querySelectorAll('#dictionaryResults .dictionary-row').length,
                nodes: document.querySelectorAll('#dictionaryResults *').length,
              };
            }''')
            samples.append(sample)
            if iteration == 0:
                page.locator('#nav [data-action="module:library"]').click()
        print(json.dumps(samples))
        browser.close()


if __name__ == '__main__':
    main()
