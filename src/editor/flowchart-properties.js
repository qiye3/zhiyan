const nodeDefaults = { width: 160, height: 80, fontSize: 14, bold: false, borderWidth: 1.5 };
const edgeDefaults = { route: 'orthogonal', strokeWidth: 1.5, arrow: 'end' };
const colorVariables = { fill: '--paper', borderColor: '--accent', textColor: '--ink', color: '--muted' };

function numberField(field, title, minimum, maximum, step = 1) {
  return `<label class="flow-field"><span>${title}</span><input class="input" type="number" data-flow-property="${field}" min="${minimum}" max="${maximum}" step="${step}"></label>`;
}

function selectField(field, title, choices) {
  return `<label class="flow-field"><span>${title}</span><select class="input" data-flow-property="${field}"><option value="" hidden>—</option>${choices.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></label>`;
}

function colorField(field, title) {
  return `<div class="flow-color-field"><label><span>${title}</span><input type="color" data-flow-property="${field}" aria-label="${title}"></label><button class="plain" data-flow-reset="${field}" title="跟随主题" aria-label="${title}跟随主题">↺</button></div>`;
}

export function flowchartPropertiesMarkup() {
  return `<div class="flow-properties-heading">节点</div>
    <div class="flow-empty-selection">选择节点或连线</div>
    <div data-flow-section="label"><label class="flow-field"><span>文字</span><textarea id="flowLabel" class="input" data-flow-property="label" maxlength="200" rows="3"></textarea></label></div>
    <div data-flow-section="node">
      ${selectField('shape', '形状', [['process', '步骤'], ['decision', '判断'], ['terminal', '开始 / 结束']])}
      <div class="flow-field-pair">${numberField('width', '宽度', 100, 600)}${numberField('height', '高度', 48, 400)}</div>
      <div class="flow-property-divider"></div>
      <div class="flow-field-pair">${numberField('fontSize', '字号', 12, 32)}<label class="flow-bold-control"><input type="checkbox" data-flow-property="bold"><span>加粗</span></label></div>
      ${colorField('textColor', '文字颜色')}${colorField('fill', '填充颜色')}${colorField('borderColor', '边框颜色')}
      ${numberField('borderWidth', '边框粗细', 1, 5, .5)}
    </div>
    <div data-flow-section="edge">
      ${selectField('route', '线条', [['orthogonal', '折线'], ['straight', '直线'], ['curve', '曲线']])}
      ${selectField('arrow', '箭头', [['end', '单向'], ['both', '双向'], ['none', '无箭头']])}
      ${colorField('color', '线条颜色')}${numberField('strokeWidth', '线条粗细', 1, 5, .5)}
    </div>
    <div data-flow-section="arrange"><div class="flow-property-divider"></div><div class="flow-field-title">对齐与分布</div><div class="flow-arrange-tools">
      ${[['left', '左对齐'], ['centerX', '水平居中'], ['right', '右对齐'], ['top', '顶端对齐'], ['centerY', '垂直居中'], ['bottom', '底端对齐'], ['distributeX', '水平等距'], ['distributeY', '垂直等距']].map(([action, title]) => `<button class="btn" data-action="flow:arrange:${action}">${title}</button>`).join('')}
    </div></div>`;
}

function themeColor(panel, variable) {
  const probe = document.createElement('span');
  probe.style.color = `var(${variable})`;
  panel.append(probe);
  const channels = getComputedStyle(probe).color.match(/\d+/g).slice(0, 3);
  probe.remove();
  return '#' + channels.map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
}

export function syncFlowchartProperties(panel, nodes, edge) {
  const hasSelection = nodes.length > 0 || Boolean(edge);
  panel.querySelector('.flow-properties-heading').textContent = edge ? '连线' : (nodes.length > 1 ? `${nodes.length} 个节点` : '节点');
  panel.querySelector('.flow-empty-selection').hidden = hasSelection;
  const visibility = {
    label: nodes.length === 1 || Boolean(edge),
    node: nodes.length > 0,
    edge: Boolean(edge),
    arrange: nodes.length > 1,
  };
  for (const section of panel.querySelectorAll('[data-flow-section]')) {
    section.hidden = !visibility[section.dataset.flowSection];
  }
  if (!hasSelection) {
    return;
  }
  const items = edge ? [edge] : nodes;
  const defaults = edge ? edgeDefaults : nodeDefaults;
  for (const control of panel.querySelectorAll('[data-flow-property]')) {
    const field = control.dataset.flowProperty;
    const values = items.map(item => item[field] ?? defaults[field]);
    const mixed = values.some(value => value !== values[0]);
    if (control.type === 'checkbox') {
      control.checked = Boolean(values[0]);
      control.indeterminate = mixed;
    } else if (control.type === 'color') {
      control.value = values[0] || themeColor(panel, colorVariables[field]);
      control.classList.toggle('is-mixed', mixed);
      control.title = mixed ? '多个颜色' : (values[0] || '跟随主题');
    } else {
      control.value = mixed ? '' : (values[0] ?? '');
      control.placeholder = mixed ? '—' : '';
    }
  }
  panel.querySelector('#flowLabel').maxLength = edge ? 100 : 200;
  for (const control of panel.querySelectorAll('[data-action*="distribute"]')) {
    control.disabled = nodes.length < 3;
  }
}

export function propertyInputValue(control) {
  if (control.type === 'checkbox') {
    return control.checked;
  }
  if (control.type === 'number') {
    if (!control.validity.valid || control.value === '') {
      return undefined;
    }
    return Number(control.value);
  }
  return control.value;
}
