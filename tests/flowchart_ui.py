"""Exercise formatting, pointer connections and graph round trips in isolated data."""
from pathlib import Path
import json
import os
import sys
from playwright.sync_api import sync_playwright
from editor_helpers import fill_markdown
from writing_flow import load_page, saved, search_go, wait_saved
from dual_pane import open_right


def center(locator):
    bounds = locator.bounding_box()
    return bounds['x'] + bounds['width'] / 2, bounds['y'] + bounds['height'] / 2


def drag(page, start, end):
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(*end, steps=12)
    page.mouse.up()


def set_color(dialog, field, value):
    dialog.locator(f'[data-flow-property="{field}"]').evaluate('''(control, value) => {
        control.value = value;
        control.dispatchEvent(new Event('input', {bubbles: true}));
    }''', value)


def graph_data(page):
    body = saved(page)['nodes']['risk_section']['body']
    return json.loads(body.split('```zhiyan-flowchart\n')[1].split('\n```')[0])


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
        page = load_page(browser, Path(sys.argv[1]).resolve())
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        search_go(page, '风险因素', 'risk_section')
        page.locator('#page [data-action="edit"]').first.click()
        fill_markdown(page, '流程图前文\n\n')
        page.locator('#page [data-action="insertFlowchart"]').click()
        dialog = page.get_by_role('dialog', name='编辑流程图')
        dialog.wait_for()
        dialog.locator('#flowLabel').fill('研究起点')
        dialog.locator('[data-flow-property="width"]').fill('220')
        dialog.locator('[data-flow-property="height"]').fill('96')
        dialog.locator('[data-flow-property="fontSize"]').fill('18')
        dialog.locator('[data-flow-property="bold"]').check()
        set_color(dialog, 'fill', '#183842')
        set_color(dialog, 'textColor', '#f0f9ff')
        set_color(dialog, 'borderColor', '#38a5be')
        step = dialog.locator('[data-flow-node="step"]')
        step.click()
        original_position = step.get_attribute('transform')
        start = center(step.locator('.flow-node-shape'))
        drag(page, start, (start[0] + 140, start[1] + 40))
        assert step.get_attribute('transform') != original_position
        dialog.locator('[data-action="flow:add:decision"]').click()
        dialog.locator('#flowLabel').fill('是否通过？')
        decision = dialog.locator('[data-flow-node="node_1"]')
        canvas_bounds = dialog.locator('.flow-canvas').bounding_box()
        drag(page, center(decision.locator('.flow-node-shape')), (canvas_bounds['x'] + canvas_bounds['width'] * .8, canvas_bounds['y'] + canvas_bounds['height'] * .6))
        step.hover()
        drag(page, center(step.locator('[data-flow-port="right"]')), center(decision.locator('[data-flow-port="left"]')))
        assert dialog.locator('.flow-edge').count() == 3
        assert dialog.locator('.flow-properties-heading').inner_text() == '连线'
        dialog.locator('#flowLabel').fill('通过')
        dialog.locator('[data-flow-property="route"]').select_option('curve')
        dialog.locator('[data-flow-property="arrow"]').select_option('both')
        dialog.locator('[data-flow-property="strokeWidth"]').fill('3')
        set_color(dialog, 'color', '#e59946')
        assert '#e59946' in dialog.locator('.flow-edge.selected').get_attribute('style')
        dialog.locator('[data-action="flow:undo"]').click()
        assert not dialog.locator('.flow-edge[style*="#e59946"]').count()
        dialog.locator('[data-action="flow:redo"]').click()
        assert dialog.locator('.flow-edge[style*="#e59946"]').count() == 1
        decision.click()
        resize = center(decision.locator('[data-flow-resize]'))
        drag(page, resize, (resize[0] + 35, resize[1] + 24))
        assert int(dialog.locator('[data-flow-property="width"]').input_value()) > 180
        dialog.locator('[data-flow-node="start"]').click(modifiers=['Shift'])
        step.click(modifiers=['Shift'])
        assert dialog.locator('.flow-properties-heading').inner_text() == '3 个节点'
        dialog.locator('[data-action="flow:arrange:top"]').click()
        dialog.locator('[data-action="flow:arrange:distributeX"]').click()
        zoom_before = dialog.locator('.flow-zoom-value').inner_text()
        dialog.locator('[data-action="flow:zoomIn"]').click()
        assert dialog.locator('.flow-zoom-value').inner_text() != zoom_before
        dialog.locator('[data-action="flow:fit"]').click()
        canvas = dialog.locator('.flow-canvas')
        canvas.click(position={'x': 20, 'y': 20})
        viewport_before = canvas.locator('svg').get_attribute('viewBox')
        page.keyboard.down('Space')
        drag(page, (canvas_bounds['x'] + 30, canvas_bounds['y'] + 30), (canvas_bounds['x'] + 80, canvas_bounds['y'] + 65))
        page.keyboard.up('Space')
        assert canvas.locator('svg').get_attribute('viewBox') != viewport_before
        dialog.locator('[data-action="flow:fit"]').click()
        decision.click()
        page.screenshot(path='/private/tmp/zhiyan-flowchart-light.png')
        page.evaluate("document.documentElement.classList.add('dark')")
        assert canvas.evaluate("element => getComputedStyle(element).backgroundColor") == 'rgb(0, 0, 0)'
        page.screenshot(path='/private/tmp/zhiyan-flowchart-dark.png')
        page.evaluate("document.documentElement.classList.remove('dark')")
        dialog.locator('[data-action="flow:save"]').click()
        dialog.wait_for(state='hidden')
        page.locator('#page .flowchart-preview').wait_for()
        wait_saved(page)
        graph = graph_data(page)
        first = next(node for node in graph['nodes'] if node['id'] == 'start')
        assert (first['fill'], first['fontSize'], first['bold'], first['width']) == ('#183842', 18, True, 220)
        aligned = [node for node in graph['nodes'] if node['id'] in {'start', 'step', 'node_1'}]
        assert len({node['y'] for node in aligned}) == 1
        ordered = sorted(aligned, key=lambda node: node['x'])
        gaps = [right['x'] - left['x'] - left.get('width', 160) for left, right in zip(ordered, ordered[1:])]
        assert abs(gaps[0] - gaps[1]) <= 1
        edge = graph['edges'][-1]
        assert (edge['route'], edge['arrow'], edge['color'], edge['strokeWidth'], edge['fromPort'], edge['toPort']) == ('curve', 'both', '#e59946', 3, 'right', 'left')
        assert page.locator('#page .flow-node[data-flow-node="start"] text').evaluate('element => getComputedStyle(element).fontSize') == '18px'
        original = saved(page)['nodes']['risk_section']['body']
        page.locator('#page .flowchart-edit').click()
        dialog.wait_for()
        assert dialog.locator('[data-flow-property="fill"]').input_value() == '#183842'
        dialog.locator('[data-action="flow:cancel"]').click()
        assert saved(page)['nodes']['risk_section']['body'] == original
        page.locator('[data-action="cancelEdit"]').click()
        page.locator('#page .flowchart-edit').click()
        dialog.wait_for()
        dialog.locator('#flowLabel').fill('修改后的起点')
        dialog.locator('[data-action="flow:save"]').click()
        wait_saved(page)
        assert saved(page)['nodes']['risk_section']['body'].count('```zhiyan-flowchart') == 1
        assert '修改后的起点' in saved(page)['nodes']['risk_section']['body']
        page.locator('[data-action="cancelEdit"]').click()
        open_right(page, '招商银行', 'c600036')
        page.locator('#sidePane [data-action="side:edit"]').click()
        page.locator('#sidePane [data-action="side:flowchart"]').click()
        dialog.wait_for()
        dialog.locator('[data-action="flow:save"]').click()
        wait_saved(page)
        assert '```zhiyan-flowchart' in saved(page)['nodes']['c600036']['body']
        assert not errors, errors
        browser.close()
    print('Graph formatting, port connections, resize, alignment, viewport and round trips verified')


if __name__ == '__main__':
    main()
