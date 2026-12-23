/**
 * HIKROBOT Web Components — AI 辅助渲染函数
 *
 * 用法：引入此脚本后，通过 hk.xxx() 调用函数生成 HTML 字符串，
 * 再 insertAdjacentHTML 或 innerHTML 插入页面。
 *
 * 所有函数返回 HTML 字符串，不操作 DOM。
 * 所有 class 名、嵌套关系、ARIA 属性严格对齐 component-catalog.md。
 */

const hk = (() => {
  // ── 内部工具 ──────────────────────────────────────────────
  const cls = (...parts) => parts.filter(Boolean).join(' ');
  const attr = (obj) =>
    Object.entries(obj)
      .filter(([, v]) => v != null && v !== false)
      .map(([k, v]) => (v === true ? k : `${k}="${v}"`))
      .join(' ');
  const esc = (s) =>
    String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // ══════════════════════════════════════════════════════════
  //  1. 基础组件
  // ══════════════════════════════════════════════════════════

  /**
   * 按钮
   * @param {Object} o
   * @param {string} o.text - 按钮文字
   * @param {string} [o.type='default'] - primary|default|danger|success|warning|text|link|plain|dashed
   * @param {string} [o.size='medium'] - small|medium|large
   * @param {string} [o.icon] - 图标名（如 'add'、'search'）
   * @param {boolean} [o.loading] - 加载态
   * @param {boolean} [o.disabled] - 禁用态
   * @param {boolean} [o.block] - 撑满宽度
   * @param {string} [o.cls] - 额外 class
   */
  function button(o = {}) {
    const { text, type = 'default', size = 'medium', icon, loading, disabled, block, cls: extra } = o;
    const c = cls(
      'hk-button',
      `hk-button--${type}`,
      `hk-button--${size}`,
      icon && 'hk-button--with-icon',
      loading && 'is-loading',
      disabled && 'is-disabled',
      block && 'hk-button--block',
      extra,
    );
    const a = attr({ 'aria-busy': loading || null, 'aria-disabled': disabled || null, disabled: disabled || null });
    const iconHtml = icon ? `<span class="hk-icon hk-icon-${esc(icon)}" aria-hidden="true"></span>` : '';
    return `<button class="${c}" ${a}>${iconHtml}<span class="hk-button__text">${esc(text)}</span></button>`;
  }

  /**
   * 输入框
   * @param {Object} o
   * @param {string} [o.placeholder] - 占位文字
   * @param {string} [o.value] - 当前值
   * @param {string} [o.size='medium']
   * @param {boolean} [o.disabled]
   * @param {boolean} [o.readonly]
   * @param {string} [o.prefix] - 前缀文字/图标
   * @param {string} [o.suffix] - 后缀文字/图标
   * @param {string} [o.type='text'] - input type
   * @param {string} [o.cls]
   */
  function input(o = {}) {
    const { placeholder, value, size = 'medium', disabled, readonly, prefix, suffix, type = 'text', cls: extra } = o;
    const c = cls(
      'hk-input',
      `hk-input--${size}`,
      prefix && 'hk-input--with-prefix',
      suffix && 'hk-input--with-suffix',
      disabled && 'is-disabled',
      readonly && 'is-readonly',
      extra,
    );
    const inputAttrs = attr({
      class: 'hk-input__inner',
      type,
      placeholder: placeholder || null,
      value: value || null,
      disabled: disabled || null,
      readonly: readonly || null,
    });
    const prefixHtml = prefix ? `<span class="hk-input__prefix">${prefix}</span>` : '';
    const suffixHtml = suffix ? `<span class="hk-input__suffix">${suffix}</span>` : '';
    return `<span class="${c}">${prefixHtml}<input ${inputAttrs} />${suffixHtml}</span>`;
  }

  /**
   * 下拉选择（静态 trigger，弹层需 select.js）
   * @param {Object} o
   * @param {string} [o.placeholder='请选择']
   * @param {string} [o.value] - 已选中值
   * @param {string} [o.size='medium']
   * @param {boolean} [o.disabled]
   * @param {boolean} [o.multiple]
   * @param {Array<{label:string, value:string, selected?:boolean, disabled?:boolean}>} [o.options]
   * @param {string} [o.cls]
   */
  function select(o = {}) {
    const { placeholder = '请选择', value, size = 'medium', disabled, multiple, options, filterable, cls: extra } = o;
    const c = cls(
      'hk-select',
      `hk-select--${size}`,
      multiple && 'hk-select--multiple',
      disabled && 'is-disabled',
      extra,
    );
    const displayValue = value || (options && options.find((x) => x.selected) ? options.find((x) => x.selected).label : '');
    const triggerHtml = `<div class="hk-select__trigger">
      <input class="hk-select__input" readonly placeholder="${esc(placeholder)}" value="${esc(displayValue || '')}" />
      <span class="hk-select__arrow" aria-hidden="true"></span>
    </div>`;
    let popperHtml = '';
    if (options && options.length) {
      const items = options
        .map(
          (opt) =>
            `<li class="hk-select__option${opt.selected ? ' is-selected' : ''}${opt.disabled ? ' is-disabled' : ''}"
              role="option" aria-selected="${!!opt.selected}"${opt.disabled ? ' aria-disabled="true"' : ''}>${esc(opt.label)}</li>`,
        )
        .join('\n');
      const searchHtml = filterable ? `<div class="hk-select__search"><input class="hk-select__search-input" placeholder="搜索" /></div>` : '';
      popperHtml = `<div class="hk-select-popper" role="listbox">${searchHtml}<ul class="hk-select__list">${items}</ul></div>`;
    }
    return `<div class="${c}" data-state="closed">${triggerHtml}${popperHtml}</div>`;
  }

  /**
   * 标签
   * @param {Object} o
   * @param {string} o.text
   * @param {string} [o.type='default'] - default|primary|success|warning|danger|info
   * @param {string} [o.variant] - plain|dark
   * @param {boolean} [o.checked]
   * @param {boolean} [o.closable]
   */
  function tag(o = {}) {
    const { text, type = 'default', variant, checked, closable } = o;
    const c = cls('hk-tag', `hk-tag--${type}`, variant && `hk-tag--${variant}`, checked && 'is-checked');
    const closeHtml = closable ? '<span class="hk-tag__close" aria-hidden="true"></span>' : '';
    return `<span class="${c}">${esc(text)}${closeHtml}</span>`;
  }

  /**
   * 卡片
   * @param {Object} o
   * @param {string} [o.title] - 卡片标题
   * @param {string} [o.extra] - 右上角额外内容（HTML）
   * @param {string} [o.body] - 卡片内容（HTML）
   * @param {string} [o.footer] - 卡片页脚（HTML）
   * @param {string} [o.variant] - shadow-hover|shadow-always|no-border
   * @param {string} [o.cls]
   */
  function card(o = {}) {
    const { title, extra, body, footer, variant, cls: extra2 } = o;
    const c = cls('hk-card', variant && `hk-card--${variant}`, extra2);
    let headerHtml = '';
    if (title || extra) {
      headerHtml = `<div class="hk-card__header">${title ? `<h3 class="hk-card__title">${esc(title)}</h3>` : ''}${extra || ''}</div>`;
    }
    const bodyHtml = body != null ? `<div class="hk-card__body">${body}</div>` : '';
    const footerHtml = footer ? `<div class="hk-card__footer">${footer}</div>` : '';
    return `<div class="${c}">${headerHtml}${bodyHtml}${footerHtml}</div>`;
  }

  /**
   * Checkbox 多选
   * @param {Object} o
   * @param {string} [o.label] - 文字标签
   * @param {boolean} [o.checked]
   * @param {boolean} [o.indeterminate]
   * @param {boolean} [o.disabled]
   */
  function checkbox(o = {}) {
    const { label, checked, indeterminate, disabled } = o;
    const c = cls('hk-checkbox', checked && 'is-checked', indeterminate && 'is-indeterminate', disabled && 'is-disabled');
    const ariaChecked = indeterminate ? 'mixed' : checked ? 'true' : 'false';
    const a = attr({ role: 'checkbox', 'aria-checked': ariaChecked, 'aria-disabled': disabled || null });
    const labelHtml = label ? `<span class="hk-checkbox__label">${esc(label)}</span>` : '';
    return `<label class="${c}" ${a}><span class="hk-checkbox__input"></span>${labelHtml}</label>`;
  }

  /**
   * Radio 单选
   * @param {Object} o
   * @param {string} o.label
   * @param {boolean} [o.checked]
   * @param {boolean} [o.disabled]
   */
  function radio(o = {}) {
    const { label, checked, disabled } = o;
    const c = cls('hk-radio', checked && 'is-checked', disabled && 'is-disabled');
    const a = attr({ role: 'radio', 'aria-checked': checked ? 'true' : 'false' });
    return `<label class="${c}" ${a}><span class="hk-radio__input"></span><span class="hk-radio__label">${esc(label)}</span></label>`;
  }

  /**
   * Radio 单选组
   * @param {Object} o
   * @param {Array<{label:string, value:string, checked?:boolean, disabled?:boolean}>} o.options
   * @param {string} [o.name] - radiogroup name
   */
  function radioGroup(o = {}) {
    const { options = [], name } = o;
    const items = options.map((opt) => radio({ label: opt.label, checked: opt.checked, disabled: opt.disabled })).join('\n');
    const a = attr({ class: 'hk-radio-group', role: 'radiogroup', 'aria-label': name || null });
    return `<div ${a}>${items}</div>`;
  }

  /**
   * Switch 开关
   * @param {Object} o
   * @param {boolean} [o.checked]
   * @param {boolean} [o.disabled]
   * @param {string} [o.label] - aria-label
   */
  function switchToggle(o = {}) {
    const { checked, disabled, label } = o;
    const c = cls('hk-switch', checked && 'is-checked', disabled && 'is-disabled');
    const a = attr({ role: 'switch', 'aria-checked': checked ? 'true' : 'false', 'aria-disabled': disabled || null, 'aria-label': label || null });
    return `<span class="${c}" ${a}><span class="hk-switch__core"></span></span>`;
  }

  /**
   * InputNumber 计数器（步进输入）
   * @param {Object} o
   * @param {number|string} [o.value] - 当前值
   * @param {number} [o.min] - 最小值
   * @param {number} [o.max] - 最大值
   * @param {number} [o.step=1] - 步进值
   * @param {boolean} [o.disabled]
   * @param {string} [o.placement='right'] - right（右侧上下箭头，hover 显示）| sides（左减右加）
   * @param {string} [o.size='medium'] - small|medium|large
   * @param {string} [o.cls]
   */
  function inputNumber(o = {}) {
    const { value, min, max, step = 1, disabled, placement = 'right', size = 'medium', cls: extra } = o;
    const isRight = placement === 'right';
    const c = cls('hk-input-number', isRight && 'hk-input-number--right', `hk-input-number--${size}`, disabled && 'is-disabled', extra);
    const inputAttrs = attr({
      class: 'hk-input-number__input',
      type: 'number',
      value: value != null ? String(value) : null,
      min: min != null ? String(min) : null,
      max: max != null ? String(max) : null,
      step: String(step),
      disabled: disabled || null,
    });
    if (isRight) {
      return `<div class="${c}">
        <input ${inputAttrs} />
        <span class="hk-input-number__arrows">
          <button class="hk-input-number__arrow-up" aria-label="增加" tabindex="-1"${disabled ? ' disabled' : ''}></button>
          <button class="hk-input-number__arrow-down" aria-label="减少" tabindex="-1"${disabled ? ' disabled' : ''}></button>
        </span>
      </div>`;
    }
    return `<div class="${c}">
      <button class="hk-input-number__decrease" aria-label="减少"${disabled ? ' disabled' : ''}>−</button>
      <input ${inputAttrs} />
      <button class="hk-input-number__increase" aria-label="增加"${disabled ? ' disabled' : ''}>+</button>
    </div>`;
  }

  /**
   * Textarea 文本域
   * @param {Object} o
   * @param {string} [o.placeholder]
   * @param {string} [o.value]
   * @param {number} [o.rows=4]
   * @param {string} [o.size='medium']
   * @param {boolean} [o.disabled]
   * @param {boolean} [o.showCount] - 显示字数计数
   * @param {number} [o.maxlength]
   * @param {string} [o.cls]
   */
  function textarea(o = {}) {
    const { placeholder, value, rows = 4, size = 'medium', disabled, showCount, maxlength, cls: extra } = o;
    const c = cls('hk-textarea', `hk-textarea--${size}`, showCount && 'hk-textarea--with-count', disabled && 'is-disabled', extra);
    const taAttrs = attr({
      class: 'hk-textarea__inner',
      rows: String(rows),
      placeholder: placeholder || null,
      disabled: disabled || null,
      maxlength: maxlength ? String(maxlength) : null,
    });
    const countHtml = showCount
      ? `<span class="hk-textarea__count">${value ? String(value).length : 0}${maxlength ? '/' + maxlength : ''}</span>`
      : '';
    return `<span class="${c}"><textarea ${taAttrs}>${value ? esc(value) : ''}</textarea>${countHtml}</span>`;
  }

  /**
   * Statistic 统计数值
   * @param {Object} o
   * @param {string} o.title - 标题
   * @param {string|number} o.value - 数值
   * @param {string} [o.prefix] - 前缀（如 ¥）
   * @param {string} [o.suffix] - 后缀（如 台、%）
   * @param {string} [o.type] - success|warning|danger|primary
   * @param {{value:number, direction:'up'|'down'}} [o.trend]
   */
  function statistic(o = {}) {
    const { title, value, prefix, suffix, type, trend } = o;
    const c = cls('hk-statistic', type && `hk-statistic--${type}`);
    const prefixHtml = prefix ? `<span class="hk-statistic__prefix">${esc(prefix)}</span>` : '';
    const suffixHtml = suffix ? `<span class="hk-statistic__suffix">${esc(suffix)}</span>` : '';
    const trendHtml = trend
      ? `<span class="hk-statistic__trend hk-statistic__trend--${esc(trend.direction)}">${esc(String(trend.value))}%</span>`
      : '';
    return `<div class="${c}">
      <div class="hk-statistic__title">${esc(title)}</div>
      <div class="hk-statistic__content">${prefixHtml}<span class="hk-statistic__value">${esc(String(value))}</span>${suffixHtml}${trendHtml}</div>
    </div>`;
  }

  /**
   * Breadcrumb 面包屑
   * @param {Object} o
   * @param {string[]} o.items - 路径项数组，最后一项为当前页
   */
  function breadcrumb(o = {}) {
    const { items = [] } = o;
    const html = items
      .map((item, i) => {
        const isLast = i === items.length - 1;
        const itemHtml = isLast
          ? `<span class="hk-breadcrumb__item is-current" aria-current="page">${esc(item)}</span>`
          : `<span class="hk-breadcrumb__item">${esc(item)}</span>`;
        const sep = isLast ? '' : '<span class="hk-breadcrumb__separator" aria-hidden="true">/</span>';
        return itemHtml + sep;
      })
      .join('\n');
    return `<nav class="hk-breadcrumb" aria-label="面包屑">${html}</nav>`;
  }

  /**
   * Timeline 时间线
   * @param {Object} o
   * @param {Array<{time:string, title:string, desc?:string, status?:'finish'|'process'|'wait'|'error'|'success'|'warning'}>} o.items
   */
  function timeline(o = {}) {
    const { items = [] } = o;
    const html = items
      .map((item) => {
        const status = item.status || 'finish';
        const descHtml = item.desc ? `<div class="hk-timeline__desc">${esc(item.desc)}</div>` : '';
        return `<li class="hk-timeline__item is-${status}">
          <div class="hk-timeline__tail"></div>
          <div class="hk-timeline__dot"></div>
          <div class="hk-timeline__content">
            <div class="hk-timeline__time">${esc(item.time)}</div>
            <div class="hk-timeline__title">${esc(item.title)}</div>
            ${descHtml}
          </div>
        </li>`;
      })
      .join('\n');
    return `<ul class="hk-timeline">${html}</ul>`;
  }

  /**
   * Empty 空状态
   * @param {Object} o
   * @param {string} [o.title='暂无数据']
   * @param {string} [o.desc] - 描述
   * @param {string} [o.actionHtml] - 底部操作区 HTML
   */
  function empty(o = {}) {
    const { title = '暂无数据', desc, actionHtml } = o;
    const descHtml = desc ? `<div class="hk-empty__description"><p>${esc(desc)}</p></div>` : '';
    const bottomHtml = actionHtml ? `<div class="hk-empty__bottom">${actionHtml}</div>` : '';
    return `<div class="hk-empty">
      <div class="hk-empty__icon" aria-hidden="true"></div>
      ${descHtml}
      ${bottomHtml}
    </div>`;
  }

  /**
   * Alert 提示
   * @param {Object} o
   * @param {string} [o.type='info'] - info|success|warning|error
   * @param {string} [o.title]
   * @param {string} [o.desc]
   * @param {boolean} [o.closable]
   * @param {boolean} [o.center]
   * @param {boolean} [o.boldTitle]
   */
  function alert(o = {}) {
    const { type = 'info', title, desc, closable, center, boldTitle } = o;
    const iconMap = { info: 'alert-notice', success: 'alert-success', warning: 'alert-warning', error: 'alert-error', danger: 'alert-error' };
    const iconName = iconMap[type] || 'alert-notice';
    const titleCls = cls('hk-alert__title', boldTitle && 'is-bold');
    const titleHtml = title ? `<div class="${titleCls}">${esc(title)}</div>` : '';
    const descHtml = desc ? `<div class="hk-alert__desc">${esc(desc)}</div>` : '';
    const closeHtml = closable
      ? `<button class="hk-alert__close" aria-label="关闭"><span class="hk-icon hk-icon-close" aria-hidden="true"></span></button>`
      : '';
    const alertCls = cls('hk-alert', `hk-alert--${type === 'danger' ? 'error' : type}`, 'is-light', center && 'is-center');
    return `<div class="${alertCls}" role="alert">
      <span class="hk-alert__icon hk-icon hk-icon-${iconName}" aria-hidden="true"></span>
      <div class="hk-alert__content">${titleHtml}${descHtml}</div>
      ${closeHtml}
    </div>`;
  }

  /**
   * Avatar 头像
   * @param {Object} o
   * @param {string} [o.text] - 文字头像
   * @param {string} [o.src] - 图片地址
   * @param {string} [o.icon] - 图标名
   * @param {string} [o.size] - small|default|large
   * @param {boolean} [o.circle]
   */
  function avatar(o = {}) {
    const { text, src, icon, size, circle } = o;
    const c = cls('hk-avatar', size && `hk-avatar--${size}`, circle && 'hk-avatar--circle', icon && 'hk-avatar--icon');
    if (src) return `<span class="${c}"><img src="${esc(src)}" alt="" /></span>`;
    if (icon) return `<span class="${c}"><span class="hk-icon hk-icon-${esc(icon)}" aria-hidden="true"></span></span>`;
    return `<span class="${c}">${esc(text || '')}</span>`;
  }

  /**
   * Progress 进度条
   * @param {Object} o
   * @param {number} o.percent - 0~100
   * @param {string} [o.type] - success|warning|error
   * @param {boolean} [o.showText=true]
   * @param {string} [o.text] - 自定义文字，默认显示百分比
   */
  function progress(o = {}) {
    const { percent = 0, type, showText = true, text } = o;
    const c = cls('hk-progress', type && `hk-progress--${type}`);
    const displayText = text || `${percent}%`;
    const textHtml = showText ? `<div class="hk-progress__info"><span class="hk-progress__text">${esc(displayText)}</span></div>` : '';
    return `<div class="${c}">
      <div class="hk-progress__track"><div class="hk-progress__bar" style="--hk-progress-value: ${percent}%"></div></div>
      ${textHtml}
    </div>`;
  }

  /**
   * Steps 步骤条
   * @param {Object} o
   * @param {Array<{title:string, desc?:string, status?:'finish'|'process'|'wait'|'error'}>} o.items
   * @param {boolean} [o.vertical]
   */
  function steps(o = {}) {
    const { items = [], vertical } = o;
    const c = cls('hk-steps', vertical && 'hk-steps--vertical');
    const html = items
      .map((item, i) => {
        const status = item.status || (i === 0 ? 'process' : 'wait');
        const descHtml = item.desc ? `<span class="hk-step__description">${esc(item.desc)}</span>` : '';
        const lineHtml = i < items.length - 1 ? `<div class="hk-step__line${status === 'finish' ? ' is-finish' : ''}"></div>` : '';
        return `<div class="hk-step is-${status}">
          <span class="hk-step__icon">${i + 1}</span>
          <span class="hk-step__content"><span class="hk-step__title">${esc(item.title)}</span>${descHtml}</span>
        </div>${lineHtml}`;
      })
      .join('\n');
    return `<div class="${c}">${html}</div>`;
  }

  /**
   * Badge 徽标
   * @param {Object} o
   * @param {string} o.content - 宿主内容 HTML
   * @param {number|string} [o.count] - 数字
   * @param {boolean} [o.dot] - 红点模式
   * @param {string} [o.type='danger'] - success|warning|danger|primary
   */
  function badge(o = {}) {
    const { content, count, dot, type = 'danger' } = o;
    const badgeC = cls('hk-badge__content', dot && 'hk-badge__dot', !dot && `hk-badge--${type}`);
    const text = dot ? '' : esc(String(count ?? ''));
    return `<span class="hk-badge">${content}<span class="${badgeC}">${text}</span></span>`;
  }

  /**
   * Divider 分割线
   * @param {Object} o
   * @param {boolean} [o.vertical]
   * @param {string} [o.text] - 带文字
   */
  function divider(o = {}) {
    const { vertical, text } = o;
    if (text) {
      return `<div class="hk-divider hk-divider--with-text"><span class="hk-divider__text">${esc(text)}</span></div>`;
    }
    const c = cls('hk-divider', vertical && 'hk-divider--vertical');
    return `<div class="${c}"></div>`;
  }

  /**
   * Space 间距容器
   * @param {Object} o
   * @param {string[]} o.items - 子项 HTML 数组
   * @param {string} [o.size='middle'] - small|middle|large|x-large
   * @param {boolean} [o.wrap]
   * @param {boolean} [o.vertical]
   * @param {string} [o.align] - start|end|center|baseline
   */
  function space(o = {}) {
    const { items = [], size = 'middle', wrap, vertical, align } = o;
    const c = cls(
      'hk-space',
      `hk-space--${size}`,
      wrap && 'hk-space--wrap',
      vertical && 'hk-space--vertical',
      align && `hk-space--align-${align}`,
    );
    const html = items.map((item) => `<span class="hk-space__item">${item}</span>`).join('\n');
    return `<div class="${c}">${html}</div>`;
  }

  /**
   * Tabs 标签页
   * @param {Object} o
   * @param {Array<{label:string, active?:boolean, disabled?:boolean}>} o.tabs
   * @param {string} [o.variant] - card|border-card
   * @param {string} [o.panelHtml] - 当前面板内容 HTML
   */
  function tabs(o = {}) {
    const { tabs: tabList = [], variant, panelHtml } = o;
    const c = cls('hk-tabs', variant && `hk-tabs--${variant}`);
    const navHtml = tabList
      .map(
        (t) =>
          `<button class="hk-tabs__tab${t.active ? ' is-active' : ''}${t.disabled ? ' is-disabled' : ''}"
            role="tab" aria-selected="${!!t.active}"${t.disabled ? ' aria-disabled="true" disabled' : ''}>${esc(t.label)}</button>`,
      )
      .join('\n');
    const panel = panelHtml ? `<div class="hk-tabs__panel" role="tabpanel">${panelHtml}</div>` : '';
    return `<div class="${c}"><div class="hk-tabs__nav" role="tablist">${navHtml}</div>${panel}</div>`;
  }

  // ══════════════════════════════════════════════════════════
  //  2. 复合组件
  // ══════════════════════════════════════════════════════════

  /**
   * Pagination 分页
   * @param {Object} o
   * @param {number} o.total - 总条数
   * @param {number} [o.current=1] - 当前页
   * @param {number} [o.pageSize=10] - 每页条数
   * @param {boolean} [o.showTotal] - 显示"共 X 条"
   * @param {number} [o.selected] - 已选条数（批量操作场景）
   * @param {boolean} [o.background] - 使用 background 变体
   */
  function pagination(o = {}) {
    const { total, current = 1, pageSize = 10, showTotal, selected, background } = o;
    const totalPages = Math.ceil(total / pageSize);
    const selectedHtml = selected ? `<span class="hk-pagination__selection">已选择 <span class="hk-pagination__selection-count">${selected}</span> 条</span>` : '';
    const totalHtml = showTotal ? `<span class="hk-pagination__total">共 ${total} 条</span>` : '';
    const prevDisabled = current <= 1;

    // 生成页码
    const pages = [];
    const maxShow = 7;
    if (totalPages <= maxShow) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (current > 3) pages.push('...');
      const start = Math.max(2, current - 1);
      const end = Math.min(totalPages - 1, current + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (current < totalPages - 2) pages.push('...');
      pages.push(totalPages);
    }

    const pagerHtml = pages
      .map((p) => {
        if (p === '...') return `<li class="hk-pagination__item is-ellipsis" aria-hidden="true">…</li>`;
        const active = p === current;
        return `<li class="hk-pagination__item${active ? ' is-active' : ''}" data-page="${p}"${active ? ' aria-current="page"' : ''}>${p}</li>`;
      })
      .join('\n');

    const pgCls = cls('hk-pagination', background && 'hk-pagination--background');
    return `<div class="${pgCls}" role="navigation" aria-label="分页">
      ${selectedHtml}${totalHtml}
      <button class="hk-pagination__btn hk-pagination__prev" aria-label="上一页"${prevDisabled ? ' disabled' : ''}></button>
      <ul class="hk-pagination__pager">${pagerHtml}</ul>
      <button class="hk-pagination__btn hk-pagination__next" aria-label="下一页"${current >= totalPages ? ' disabled' : ''}></button>
    </div>`;
  }

  /**
   * Table 表格（完整版：工具栏 + 表头 + 表体 + 分页页脚）
   * @param {Object} o
   * @param {string[]} o.columns - 列标题数组
   * @param {Array<string[]>} o.rows - 行数据，每行是单元格 HTML 数组
   * @param {boolean} [o.selectable] - 显示 checkbox 选择列
   * @param {number[]} [o.selectedRows] - 已选行索引数组
   * @param {string[]} [o.actions] - 操作列按钮文字数组（如 ['编辑','删除']）
   * @param {number} [o.total] - 总条数（有值则显示分页）
   * @param {number} [o.current=1]
   * @param {number} [o.pageSize=10]
   * @param {string} [o.size='medium']
   * @param {string} [o.emptyText='暂无数据']
   * @param {boolean} [o.border=true] - 使用 border 变体
   * @param {Array<{text:string, type?:string, icon?:string}>} [o.toolbarButtons] - 工具栏按钮
   * @param {boolean} [o.showSelection] - 页脚显示"已选择 N 条"
   */
  function table(o = {}) {
    const {
      columns = [], rows = [], selectable, selectedRows = [], actions,
      total, current = 1, pageSize = 10, size = 'medium', emptyText = '暂无数据',
      border = true, toolbarButtons, showSelection,
    } = o;

    const hasActions = actions && actions.length > 0;
    const hasData = rows.length > 0;
    const allSelected = hasData && selectable && selectedRows.length === rows.length;
    const someSelected = selectable && selectedRows.length > 0 && !allSelected;

    // 工具栏
    let toolbarHtml = '';
    if (toolbarButtons && toolbarButtons.length > 0) {
      const btns = toolbarButtons
        .map((b, i) => button({ text: b.text, type: b.type || 'default', icon: b.icon }))
        .join('');
      toolbarHtml = `<div class="hk-flex hk-flex--align-center hk-flex--gap-small hk-flex--wrap" style="margin-bottom:12px;">${btns}</div>`;
    }

    // 表头
    const selTh = selectable
      ? `<th class="hk-table__cell hk-table__selection-cell">${checkbox({
          checked: allSelected,
          indeterminate: someSelected,
        })}</th>`
      : '';
    const colThs = columns.map((col) => `<th class="hk-table__cell"><div class="hk-table__cell-content">${esc(col)}</div></th>`).join('\n');
    const actTh = hasActions ? `<th class="hk-table__cell"><div class="hk-table__cell-content">操作</div></th>` : '';
    const thead = `<thead><tr>${selTh}${colThs}${actTh}</tr></thead>`;

    // 表体
    let tbody;
    if (hasData) {
      const trs = rows
        .map((row, ri) => {
          const selTd = selectable
            ? `<td class="hk-table__cell hk-table__selection-cell">${checkbox({ checked: selectedRows.includes(ri) })}</td>`
            : '';
          const dataTds = row.map((cell) => `<td class="hk-table__cell"><div class="hk-table__cell-content">${cell}</div></td>`).join('\n');
          const actTd = hasActions
            ? `<td class="hk-table__cell"><div class="hk-table__cell-content"><span class="hk-table__actions">${actions.map((a) => `<button class="hk-table__action" type="button">${esc(a)}</button>`).join('')}</span></div></td>`
            : '';
          return `<tr>${selTd}${dataTds}${actTd}</tr>`;
        })
        .join('\n');
      tbody = `<tbody>${trs}</tbody>`;
    }

    // 空状态
    const emptyHtml = !hasData ? `<div class="hk-table__empty">${esc(emptyText)}</div>` : '';

    const tableCls = cls('hk-table', `hk-table--${size}`, border && 'hk-table--border');
    const tableHtml = `<div class="${tableCls}">
      <table>${thead}${hasData ? tbody : ''}</table>
      ${emptyHtml}
    </div>`;

    // 页脚：已选择 + 分页
    let footerHtml = '';
    if (total != null || (showSelection && selectable)) {
      const selCount = selectedRows.length;
      const selectionHtml = (showSelection !== false && selectable)
        ? `<span class="hk-pagination__selection">已选择 <span class="hk-pagination__selection-count">${selCount}</span> 条</span>`
        : '';
      const paginationHtml = total != null
        ? pagination({ total, current, pageSize, background: true })
        : '';
      footerHtml = `<div class="hk-flex hk-flex--justify-between hk-flex--align-center hk-flex--gap-small" style="margin-top:12px;">${selectionHtml}${paginationHtml}</div>`;
    }

    return toolbarHtml + tableHtml + footerHtml;
  }

  /**
   * Descriptions 描述列表
   * @param {Object} o
   * @param {string} [o.title]
   * @param {Array<{label:string, value:string}>} o.items
   * @param {number} [o.column=2] - 每行列数（1|2|3）
   * @param {boolean} [o.borderless]
   */
  function descriptions(o = {}) {
    const { title, items = [], column = 2, borderless } = o;
    const c = cls('hk-descriptions', borderless && 'hk-descriptions--borderless');
    const titleHtml = title ? `<div class="hk-descriptions__title">${esc(title)}</div>` : '';
    const rows = [];
    for (let i = 0; i < items.length; i += column) {
      const cells = [];
      for (let j = 0; j < column; j++) {
        const item = items[i + j];
        if (item) {
          cells.push(`<td class="hk-descriptions__label">${esc(item.label)}</td><td class="hk-descriptions__value">${item.value}</td>`);
        }
      }
      rows.push(`<tr>${cells.join('')}</tr>`);
    }
    return `<div class="${c}">${titleHtml}<table class="hk-descriptions__table">${rows.join('\n')}</table></div>`;
  }

  /**
   * Dialog 对话框（静态 HTML，交互需 dialog.js）
   * @param {Object} o
   * @param {string} o.title
   * @param {string} o.body - 内容 HTML
   * @param {string} [o.footerHtml] - 底部按钮 HTML
   * @param {string} [o.size] - sm|lg|fullscreen
   * @param {boolean} [o.open=true]
   */
  function dialog(o = {}) {
    const { title, body, footerHtml, size, open = true } = o;
    const c = cls('hk-dialog', size && `hk-dialog--${size}`);
    const state = open ? 'open' : 'closed';
    let footer = '';
    if (footerHtml) {
      let btnIndex = 0;
      const processedFooter = footerHtml.replace(/<button/g, () => {
        const clsName = btnIndex === 0 ? 'hk-dialog__cancel' : 'hk-dialog__confirm';
        btnIndex++;
        return `<button class="${clsName}"`;
      });
      footer = `<div class="hk-dialog__footer">${processedFooter}</div>`;
    }
    return `<div class="${c}" data-state="${state}">
      <div class="hk-dialog__mask"></div>
      <div class="hk-dialog__popup" role="dialog" aria-modal="true">
        <div class="hk-dialog__header">
          <span class="hk-dialog__title">${esc(title)}</span>
          <button class="hk-dialog__close" aria-label="关闭"><span class="hk-icon hk-icon-close" aria-hidden="true"></span></button>
        </div>
        <div class="hk-dialog__body">${body}</div>
        ${footer}
      </div>
    </div>`;
  }

  /**
   * Tooltip 触发器（在元素上加 data-hk-tooltip 属性）
   * @param {Object} o
   * @param {string} o.content - 触发器 HTML
   * @param {string} o.tip - 提示文字
   * @param {string} [o.placement='top']
   */
  function tooltip(o = {}) {
    const { content, tip, placement = 'top' } = o;
    // 返回带 data 属性的触发器 HTML，tooltip 弹层由 JS 自动创建
    return content.replace(/^(<\w+)/, `$1 data-hk-tooltip="${esc(tip)}" data-hk-tooltip-placement="${placement}"`);
  }

  /**
   * Menu 菜单项
   * @param {Object} o
   * @param {string} o.label
   * @param {string} [o.icon] - 图标名
   * @param {boolean} [o.active]
   * @param {string} [o.badge] - 角标数字
   */
  function menuItem(o = {}) {
    const { label, icon, active, badge: badgeText } = o;
    const c = cls('hk-menu__item', active && 'is-active');
    const a = attr({ 'aria-current': active ? 'page' : null });
    const iconHtml = icon ? `<span class="hk-menu__icon hk-icon hk-icon-${esc(icon)}" aria-hidden="true"></span>` : '';
    const badgeHtml = badgeText ? `<span class="hk-menu__badge">${esc(badgeText)}</span>` : '';
    return `<div class="${c}" ${a}>${iconHtml}<span class="hk-menu__label">${esc(label)}</span>${badgeHtml}</div>`;
  }

  /**
   * Menu 子菜单（可展开）
   * @param {Object} o
   * @param {string} o.label
   * @param {string} [o.icon]
   * @param {boolean} [o.open]
   * @param {Array<{label:string, active?:boolean}>} o.children
   */
  function submenu(o = {}) {
    const { label, icon, open, children = [] } = o;
    const iconHtml = icon ? `<span class="hk-menu__icon hk-icon hk-icon-${esc(icon)}" aria-hidden="true"></span>` : '';
    const triggerHtml = `<div class="hk-menu__item" aria-expanded="${!!open}">${iconHtml}<span class="hk-menu__label">${esc(label)}</span><span class="hk-menu__arrow" aria-hidden="true"></span></div>`;
    const childrenHtml = children.map((c) => menuItem({ label: c.label, active: c.active })).join('\n');
    return `<div class="hk-menu__submenu${open ? ' is-open' : ''}">${triggerHtml}<div class="hk-menu__submenu-list">${childrenHtml}</div></div>`;
  }

  /**
   * Menu 导航菜单容器 导航菜单
   * @param {Object} o
   * @param {Array<{type:string, ...}>} o.items - 菜单项数组，每项可以是 menuItem 或 submenu 的配置
   * @param {string} [o.mode='sidebar'] - sidebar|dark|inline|collapsed
   * @param {string} [o.label] - aria-label
   * @param {string} [o.groupTitle] - 分组标题
   * @param {string} [o.cls] - 额外 class
   */
  function menu(o = {}) {
    const { items = [], mode = 'sidebar', label, groupTitle, cls: extra } = o;
    const c = cls(
      'hk-menu',
      mode === 'sidebar' && 'hk-menu--sidebar',
      mode === 'dark' && 'hk-menu--sidebar hk-menu--dark',
      mode === 'inline' && 'hk-menu--inline',
      mode === 'collapsed' && 'hk-menu--sidebar hk-menu--collapsed',
      extra,
    );
    const a = attr({ 'aria-label': label || null });
    const titleHtml = groupTitle ? `<div class="hk-menu__group-title">${esc(groupTitle)}</div>` : '';
    const itemsHtml = items
      .map((item) => {
        if (item.type === 'submenu') return submenu(item);
        return menuItem(item);
      })
      .join('\n');
    return `<nav class="${c}" ${a}>${titleHtml}${itemsHtml}</nav>`;
  }

  /**
   * Drawer 抽屉 侧边弹层
   * @param {Object} o
   * @param {string} [o.title] - 抽屉标题
   * @param {string} [o.body] - 内容区 HTML
   * @param {string} [o.footerHtml] - 底部按钮区 HTML
   * @param {boolean} [o.open=true] - 是否打开
   * @param {string} [o.placement='right'] - right|left
   * @param {string} [o.cls] - 额外 class
   */
  function drawer(o = {}) {
    const { title, body, footerHtml, open = true, placement = 'right', cls: extra } = o;
    const c = cls(
      'hk-drawer',
      placement === 'left' && 'hk-drawer--left',
      extra,
    );
    const state = open ? 'open' : 'closed';
    const titleHtml = title ? `<span class="hk-drawer__title">${esc(title)}</span>` : '';
    const headerHtml = title
      ? `<div class="hk-drawer__header">${titleHtml}<button class="hk-drawer__close" aria-label="关闭"><span class="hk-icon hk-icon-close" aria-hidden="true"></span></button></div>`
      : '';
    const bodyHtml = body != null ? `<div class="hk-drawer__body">${body}</div>` : '';
    const footer = footerHtml ? `<div class="hk-drawer__footer">${footerHtml}</div>` : '';
    return `<div class="${c}" data-state="${state}">
      <div class="hk-drawer__mask"></div>
      <div class="hk-drawer__panel" role="dialog" aria-modal="true">
        ${headerHtml}
        ${bodyHtml}
        ${footer}
      </div>
    </div>`;
  }

  /**
   * Popover 气泡卡片 弹出框
   * @param {Object} o
   * @param {string} [o.title] - 标题
   * @param {string} [o.description] - 描述/内容
   * @param {string} [o.placement='top'] - 弹出方向
   * @param {string} [o.effect='light'] - light|dark 主题
   * @param {string} [o.state='closed'] - open|closed
   * @param {string} [o.size] - small|large|wide
   * @param {boolean} [o.closable] - 显示关闭按钮
   * @param {boolean} [o.flush] - 取消内容内边距（嵌套 Table 等）
   * @param {string} [o.actionsHtml] - 操作区 HTML
   * @param {string} [o.id] - popper id
   * @param {string} [o.cls] - 额外 class
   */
  function popover(o = {}) {
    const {
      title, description, placement = 'top', effect = 'light',
      state = 'closed', size, closable, flush, actionsHtml, id, cls: extra,
    } = o;
    const c = cls(
      'hk-popper',
      size === 'small' && 'hk-popper--small',
      size === 'large' && 'hk-popper--large',
      size === 'wide' && 'hk-popper--wide',
      extra,
    );
    const a = attr({
      id: id || null,
      'data-state': state,
      'data-placement': placement,
      'data-effect': effect,
      role: 'dialog',
      'aria-hidden': state === 'closed' ? 'true' : null,
    });
    const titleHtml = title ? `<div class="hk-popper__title">${esc(title)}</div>` : '';
    const descHtml = description ? `<div class="hk-popper__description">${esc(description)}</div>` : '';
    const closeHtml = closable ? `<button class="hk-popper__close" aria-label="关闭">×</button>` : '';
    const actHtml = actionsHtml ? `<div class="hk-popper__actions">${actionsHtml}</div>` : '';
    const contentCls = cls('hk-popper__content', flush && 'hk-popper__content--flush');
    return `<div class="${c}" ${a}>
      <span class="hk-popper__arrow" aria-hidden="true"></span>
      <div class="${contentCls}">
        ${closeHtml}
        ${titleHtml}
        ${descHtml}
        ${actHtml}
      </div>
    </div>`;
  }

  /**
   * Spin 加载指示器 加载反馈
   * @param {Object} o
   * @param {string} [o.text] - 加载文字
   * @param {string} [o.size] - small|large（默认 medium）
   * @param {string} [o.cls] - 额外 class
   */
  function spin(o = {}) {
    const { text, size, cls: extra } = o;
    const c = cls(
      'hk-spin',
      size === 'small' && 'hk-spin--small',
      size === 'large' && 'hk-spin--large',
      extra,
    );
    const textHtml = text ? `<span>${esc(text)}</span>` : '';
    return `<span class="${c}"><span class="hk-spin__indicator"></span>${textHtml}</span>`;
  }

  /**
   * Loading 局部加载遮罩 加载反馈
   * @param {Object} o
   * @param {string} o.content - 被遮罩的内容 HTML
   * @param {boolean} [o.loading=true] - 是否显示加载态
   * @param {string} [o.text='加载中'] - 加载文字
   * @param {string} [o.size] - small|large（默认 medium）
   * @param {string} [o.cls] - 额外 class
   */
  function loading(o = {}) {
    const { content, loading: isLoading = true, text = '加载中', size, cls: extra } = o;
    const c = cls(
      'hk-loading-container',
      isLoading && 'is-loading',
      extra,
    );
    const maskHtml = isLoading
      ? `<div class="hk-loading-mask">${spin({ text, size })}</div>`
      : '';
    return `<div class="${c}">${content}${maskHtml}</div>`;
  }

  // ══════════════════════════════════════════════════════════
  //  2b. 复合/反馈组件
  // ══════════════════════════════════════════════════════════

  /**
   * Message 全局消息反馈
   * @param {Object} o
   * @param {string} o.content - 消息内容
   * @param {string} [o.type='info'] - info|success|warning|error|loading
   * @param {boolean} [o.closable=true] - 显示关闭按钮
   * @param {boolean} [o.center] - 文字居中（无图标）
   * @param {boolean} [o.textOnly] - 纯文本模式（无图标）
   */
  function message(o = {}) {
    const { content, type = 'info', closable = true, center, textOnly } = o;
    const c = cls(
      'hk-message',
      `hk-message--${type}`,
      center && 'is-center',
      textOnly && 'is-text-only',
    );
    const iconHtml = '<span class="hk-message__icon" aria-hidden="true"></span>';
    const closeHtml = closable
      ? '<button class="hk-message__close" aria-label="关闭" type="button">\u00d7</button>'
      : '';
    return `<div class="${c}" role="status">${iconHtml}<span class="hk-message__content">${esc(content)}</span>${closeHtml}</div>`;
  }

  /**
   * Notification 系统通知
   * @param {Object} o
   * @param {string} o.title - 通知标题
   * @param {string} [o.content] - 通知内容
   * @param {string} [o.type] - success|warning|error|info（不传则无图标）
   * @param {boolean} [o.closable=true] - 显示关闭按钮
   */
  function notification(o = {}) {
    const { title, content, type, closable = true } = o;
    const c = cls('hk-notification', type && `hk-notification--${type}`);
    const iconHtml = '<span class="hk-notification__icon" aria-hidden="true"></span>';
    const closeHtml = closable
      ? '<button class="hk-notification__close" aria-label="关闭" type="button"><span class="hk-notification__close-icon" aria-hidden="true"></span></button>'
      : '';
    const contentHtml = content ? `<div class="hk-notification__content">${esc(content)}</div>` : '';
    return `<div class="${c}" role="alert">
      <div class="hk-notification__header">${iconHtml}<span class="hk-notification__title">${esc(title)}</span>${closeHtml}</div>
      ${contentHtml}
    </div>`;
  }

  /**
   * Popconfirm 气泡确认
   * @param {Object} o
   * @param {string} [o.text='确定吗？'] - 确认文案
   * @param {string} [o.triggerText='操作'] - 触发按钮文字
   * @param {string} [o.triggerType='default'] - 触发按钮类型
   * @param {string} [o.triggerSize='medium'] - 触发按钮尺寸
   * @param {string} [o.placement='bottom'] - top|right|bottom|left
   * @param {string} [o.icon] - warning|danger|info|success（不传则无图标）
   * @param {string} [o.confirmText='确定']
   * @param {string} [o.cancelText='取消']
   * @param {string} [o.confirmType='primary'] - 确定按钮类型
   * @param {string} [o.id] - popconfirm 唯一 ID
   */
  function popconfirm(o = {}) {
    const {
      text = '确定吗？',
      triggerText = '操作',
      triggerType = 'default',
      triggerSize = 'medium',
      placement = 'bottom',
      icon,
      confirmText = '确定',
      cancelText = '取消',
      confirmType = 'primary',
      id = 'popconfirm-' + Math.random().toString(36).slice(2, 8),
    } = o;
    const titleId = id + '-title';
    const iconHtml = icon
      ? `<span class="hk-popconfirm__icon hk-feedback-icon hk-feedback-icon--${esc(icon)}" aria-hidden="true"></span>`
      : '';
    const triggerBtn = button({ text: triggerText, type: triggerType, size: triggerSize });
    const triggerWithAttrs = triggerBtn.replace(
      /^<button/,
      `<button aria-expanded="false" aria-controls="${id}" data-popconfirm-trigger="${id}"`,
    );
    const cancelBtn = button({ text: cancelText, type: 'default', size: 'small' }).replace(
      /^<button/,
      '<button data-popconfirm-action="cancel"',
    );
    const confirmBtn = button({ text: confirmText, type: confirmType, size: 'small' }).replace(
      /^<button/,
      '<button data-popconfirm-action="confirm"',
    );
    return `<span class="hk-popconfirm">
      ${triggerWithAttrs}
      <span class="hk-popconfirm__popper" id="${id}" data-placement="${placement}" data-state="closed" role="alertdialog" aria-modal="false" aria-labelledby="${titleId}">
        <span class="hk-popconfirm__arrow" aria-hidden="true"></span>
        <span class="hk-popconfirm__body">${iconHtml}<span class="hk-popconfirm__title" id="${titleId}">${esc(text)}</span></span>
        <span class="hk-popconfirm__actions">${cancelBtn}${confirmBtn}</span>
      </span>
    </span>`;
  }

  /**
   * Calendar 日历
   * @param {Object} o
   * @param {number} [o.year] - 年份
   * @param {number} [o.month] - 月份 1~12
   * @param {string[]} [o.weekDays] - 星期标题数组，默认 ['日','一','二','三','四','五','六']
   * @param {Array<{day:number, state?:string|string[]}>} [o.dates] - 日期数组
   *   state 可选值：'prev'|'next'|'today'|'selected'|'disabled'|'in-range'|'range-start'|'range-end'|'week-hover'
   */
  function calendar(o = {}) {
    const { year, month, weekDays = ['日', '一', '二', '三', '四', '五', '六'], dates = [] } = o;
    const title = year && month ? `${year} 年 ${month} 月` : '';
    const weekHtml = weekDays
      .map((d) => `<span class="hk-calendar__week-day" role="columnheader">${esc(d)}</span>`)
      .join('');
    const datesHtml = dates
      .map((d) => {
        const states = d.state ? (Array.isArray(d.state) ? d.state : [d.state]) : [];
        const stateClasses = states.map((s) => `is-${s}`);
        const c = cls('hk-calendar__date', ...stateClasses);
        const isPrevNext = states.includes('prev') || states.includes('next');
        const isDisabled = states.includes('disabled');
        const isToday = states.includes('today');
        const isSelected = states.includes('selected');
        const a = attr({
          class: c,
          type: 'button',
          'data-day': d.day != null ? String(d.day) : null,
          tabindex: isPrevNext || isDisabled ? '-1' : null,
          'aria-disabled': isPrevNext || isDisabled ? 'true' : null,
          'aria-current': isToday ? 'date' : null,
          'aria-selected': isSelected ? 'true' : null,
        });
        return `<button ${a}>${d.day}</button>`;
      })
      .join('\n');
    return `<div class="hk-calendar">
      <div class="hk-calendar__header">
        <div class="hk-calendar__title">${esc(title)}</div>
        <div class="hk-calendar__actions">
          <button class="hk-calendar__btn hk-calendar__btn--prev" aria-label="上个月" type="button"></button>
          <button class="hk-calendar__btn hk-calendar__btn--today" type="button">今天</button>
          <button class="hk-calendar__btn hk-calendar__btn--next" aria-label="下个月" type="button"></button>
        </div>
      </div>
      <div class="hk-calendar__week" role="row">${weekHtml}</div>
      <div class="hk-calendar__body" role="grid">${datesHtml}</div>
    </div>`;
  }

  /**
   * Carousel 走马灯
   * @param {Object} o
   * @param {Array<string|{content:string}>} [o.items] - 幻灯片内容数组
   * @param {string} [o.height] - 轮播容器高度（如 '240px'）
   * @param {boolean} [o.showArrows=true] - 显示前后箭头
   * @param {boolean} [o.showIndicators=true] - 显示底部指示器
   */
  function carousel(o = {}) {
    const { items = [], height, showArrows = true, showIndicators = true } = o;
    const slidesHtml = items
      .map((item, i) => {
        const content = typeof item === 'string' ? item : item.content;
        const c = cls('hk-carousel__slide', i === 0 && 'is-active');
        return `<div class="${c}" data-index="${i}">${content}</div>`;
      })
      .join('\n');
    const indicatorsHtml = showIndicators
      ? `<div class="hk-carousel__indicators">${items
          .map(
            (_, i) =>
              `<button class="hk-carousel__indicator${i === 0 ? ' is-active' : ''}" data-index="${i}" aria-label="第 ${i + 1} 张" type="button"></button>`,
          )
          .join('')}</div>`
      : '';
    const arrowsHtml = showArrows
      ? `<button class="hk-carousel__arrow hk-carousel__arrow--prev" aria-label="上一张" type="button"></button>
       <button class="hk-carousel__arrow hk-carousel__arrow--next" aria-label="下一张" type="button"></button>`
      : '';
    const style = height ? ` style="height:${esc(String(height))}"` : '';
    return `<div class="hk-carousel"${style}>
      <div class="hk-carousel__viewport"><div class="hk-carousel__track">${slidesHtml}</div></div>
      ${arrowsHtml}
      ${indicatorsHtml}
    </div>`;
  }

  /**
   * Tree 树形控件
   * @param {Object} o
   * @param {Array<{label:string, expanded?:boolean, selected?:boolean, disabled?:boolean, checked?:boolean, indeterminate?:boolean, children?:Array}>} [o.items] - 树节点数据（递归）
   * @param {boolean} [o.line] - 显示连接线
   * @param {boolean} [o.checkable] - 显示复选框
   * @param {boolean} [o.showActions] - 显示增删操作按钮
   * @param {string} [o.emptyText='暂无数据'] - 空状态文案
   */
  function tree(o = {}) {
    const { items = [], line, checkable, showActions, emptyText = '暂无数据' } = o;
    const c = cls('hk-tree', line && 'hk-tree--line', items.length === 0 && 'is-empty');
    if (items.length === 0) {
      return `<div class="${c}"><div class="hk-tree__empty">${esc(emptyText)}</div></div>`;
    }
    function renderNode(node) {
      const hasChildren = node.children && node.children.length > 0;
      const nodeCls = cls('hk-tree__node', node.expanded && 'is-expanded');
      const rowCls = cls('hk-tree__row', node.selected && 'is-selected', node.disabled && 'is-disabled');
      const switcherHtml = hasChildren
        ? `<button class="hk-tree__switcher" aria-label="${node.expanded ? '收起' : '展开'}" type="button"></button>`
        : '<span class="hk-tree__switcher hk-tree__switcher--placeholder" aria-hidden="true"></span>';
      const checkboxHtml = checkable
        ? `<label class="hk-tree__checkbox"><input type="checkbox"${node.checked ? ' checked' : ''}${node.indeterminate ? ' indeterminate' : ''}${node.disabled ? ' disabled' : ''} /><span class="hk-tree__checkbox-box"></span></label>`
        : '';
      const actionsHtml = showActions
        ? `<span class="hk-tree__actions"><button class="hk-tree__action hk-tree__action--add" type="button" aria-label="新增子节点" title="新增"></button><button class="hk-tree__action hk-tree__action--delete" type="button" aria-label="删除节点" title="删除"></button></span>`
        : '';
      const childrenHtml = hasChildren
        ? `<div class="hk-tree__children">${node.children.map(renderNode).join('\n')}</div>`
        : '';
      return `<div class="${nodeCls}"><div class="${rowCls}">${switcherHtml}${checkboxHtml}<span class="hk-tree__label">${esc(node.label)}</span>${actionsHtml}</div>${childrenHtml}</div>`;
    }
    return `<div class="${c}">${items.map(renderNode).join('\n')}</div>`;
  }

  /**
   * Transfer 穿梭框
   * @param {Object} o
   * @param {string} [o.sourceTitle='列表一'] - 源面板标题
   * @param {string} [o.targetTitle='列表二'] - 目标面板标题
   * @param {Array<{key:string, label:string, disabled?:boolean}>} [o.sourceItems] - 源列表数据
   * @param {Array<{key:string, label:string, disabled?:boolean}>} [o.targetItems] - 目标列表数据
   * @param {string[]} [o.selectedSourceKeys] - 源面板已选项 key 数组
   * @param {string[]} [o.selectedTargetKeys] - 目标面板已选项 key 数组
   * @param {boolean} [o.searchable] - 显示搜索框
   * @param {boolean} [o.disabled] - 整体禁用
   */
  function transfer(o = {}) {
    const {
      sourceTitle = '列表一',
      targetTitle = '列表二',
      sourceItems = [],
      targetItems = [],
      selectedSourceKeys = [],
      selectedTargetKeys = [],
      searchable,
      disabled,
    } = o;
    const c = cls('hk-transfer', disabled && 'is-disabled');

    function renderPanel(title, items, selectedKeys, side) {
      const enabledItems = items.filter((i) => !i.disabled);
      const allChecked = enabledItems.length > 0 && enabledItems.every((i) => selectedKeys.includes(i.key));
      const someChecked = selectedKeys.length > 0 && !allChecked;
      const headerCheckbox = checkbox({ label: title, checked: allChecked, indeterminate: someChecked });
      const searchHtml = searchable
        ? `<div class="hk-transfer__search">${input({ placeholder: '搜索', size: 'small' })}</div>`
        : '';
      const listHtml =
        items.length === 0
          ? '<div class="hk-transfer__empty">暂无数据</div>'
          : `<ul class="hk-transfer__list">${items
              .map((item) => {
                const isSelected = selectedKeys.includes(item.key);
                const itemDisabled = disabled || item.disabled;
                const itemCls = cls(
                  'hk-transfer__item',
                  isSelected && 'is-selected',
                  itemDisabled && 'is-disabled',
                );
                const itemCheckbox = checkbox({
                  label: item.label,
                  checked: isSelected,
                  disabled: itemDisabled,
                });
                return `<li class="${itemCls}" data-key="${esc(item.key)}" data-side="${side}">${itemCheckbox}</li>`;
              })
              .join('\n')}</ul>`;
      const footerText =
        side === 'left' ? `共 ${items.length} 项` : `已选 ${items.length} 项`;
      return `<div class="hk-transfer__panel">
        <div class="hk-transfer__header">${headerCheckbox}</div>
        ${searchHtml}
        <div class="hk-transfer__body">${listHtml}</div>
        <div class="hk-transfer__footer">${footerText}</div>
      </div>`;
    }

    const sourcePanel = renderPanel(sourceTitle, sourceItems, selectedSourceKeys, 'left');
    const targetPanel = renderPanel(targetTitle, targetItems, selectedTargetKeys, 'right');
    const operationHtml = `<div class="hk-transfer__operation">
      ${button({ text: '\u2192', type: 'default', size: 'small' })}
      ${button({ text: '\u2190', type: 'default', size: 'small' })}
    </div>`;
    return `<div class="${c}">${sourcePanel}${operationHtml}${targetPanel}</div>`;
  }

  // ══════════════════════════════════════════════════════════
  //  3. 页面级复合模块（对应 blocks/ 中的模块）
  // ══════════════════════════════════════════════════════════

  /**
   * 页面标题栏
   * @param {Object} o
   * @param {string} o.title
   * @param {string} [o.actionsHtml] - 右侧按钮区 HTML
   */
  function pageHeader(o = {}) {
    const { title, actionsHtml } = o;
    const actions = actionsHtml ? `<div class="blk-page-header__actions">${actionsHtml}</div>` : '';
    return `<div class="blk-page-header"><h1 class="blk-page-header__title">${esc(title)}</h1>${actions}</div>`;
  }

  /**
   * 统计卡片组
   * @param {Object} o
   * @param {Array<{title:string, value:string|number, suffix?:string, type?:string}>} o.items
   * @param {number} [o.columns=4] - 列数 2|3|4
   */
  function statCards(o = {}) {
    const { items = [], columns = 4 } = o;
    const gridClass = columns === 3 ? 'blk-stat-cards--three' : columns === 2 ? 'blk-stat-cards--two' : '';
    const cards = items
      .map((item) =>
        card({ body: statistic({ title: item.title, value: item.value, suffix: item.suffix, type: item.type }) }),
      )
      .join('\n');
    return `<div class="blk-stat-cards ${gridClass}">${cards}</div>`;
  }

  /**
   * 详情信息行（key-value 列表）
   * @param {Object} o
   * @param {string} [o.title] - 卡片标题
   * @param {Array<{label:string, value:string}>} o.items
   */
  function detailSection(o = {}) {
    const { title, items = [] } = o;
    const rows = items
      .map(
        (item) =>
          `<div class="blk-detail-section__row">
          <span class="blk-detail-section__label">${esc(item.label)}</span>
          <span class="blk-detail-section__value">${item.value}</span>
        </div>`,
      )
      .join('\n');
    return card({ title, body: rows });
  }

  // ══════════════════════════════════════════════════════════
  //  4. 表单 & 选择器 & 下拉
  // ══════════════════════════════════════════════════════════

  /**
   * FormItem 表单项
   * @param {Object} o
   * @param {string} o.label - 标签文字
   * @param {string} o.content - 控件 HTML
   * @param {boolean} [o.required] - 必填
   * @param {boolean} [o.error] - 错误态
   * @param {string} [o.message] - 错误提示
   * @param {boolean} [o.actions] - 操作项（inline 表单中隐藏 label）
   * @param {string} [o.cls]
   */
  function formItem(o = {}) {
    const { label, content, required, error, message, actions, labelWidth, cls: extra } = o;
    const c = cls(
      'hk-form-item',
      required && 'is-required',
      error && 'is-error',
      actions && 'hk-form-item--actions',
      extra,
    );
    const labelStyle = labelWidth ? ` style="flex:0 0 ${labelWidth}px;padding-right:24px"` : '';
    const labelHtml = label ? `<label class="hk-form-item__label"${labelStyle}>${esc(label)}</label>` : '';
    const msgHtml = message ? `<div class="hk-form-item__message">${esc(message)}</div>` : '';
    return `<div class="${c}">${labelHtml}<div class="hk-form-item__content">${content || ''}${msgHtml}</div></div>`;
  }

  /**
   * Form 表单 表单布局容器
   * @param {Object} o
   * @param {Array<{label:string, content:string, required?:boolean, error?:boolean, message?:string, actions?:boolean}>} o.items - 表单项数组
   * @param {string} [o.layout] - label-top|inline（默认水平布局）
   * @param {number} [o.cols] - 列数（仅 label-top 时有效，目前支持 2）
   * @param {number} [o.labelWidth] - 标签宽度（px），水平布局时生效，默认 90px
   * @param {string} [o.cls]
   */
  function form(o = {}) {
    const { items = [], layout, cols, labelWidth, cls: extra } = o;
    const c = cls(
      'hk-form',
      layout === 'label-top' && 'hk-form--label-top',
      layout === 'inline' && 'hk-form--inline',
      cols === 2 && layout === 'label-top' && 'hk-form--cols-2',
      extra,
    );
    const itemsHtml = items
      .map((item) => formItem({ ...item, labelWidth }))
      .join('\n');
    return `<div class="${c}">${itemsHtml}</div>`;
  }

  /**
   * DatePicker 日期选择器 日期选择触发器
   * @param {Object} o
   * @param {string} [o.value] - 日期值（如 '2026-06-24'）
   * @param {string} [o.placeholder='请选择日期'] - 占位文字
   * @param {boolean} [o.disabled]
   * @param {string} [o.icon='date'] - 图标名
   * @param {string} [o.cls]
   */
  function datePicker(o = {}) {
    const { value, placeholder = '请选择日期', disabled, icon = 'date', cls: extra } = o;
    const c = cls('hk-date-picker', disabled && 'is-disabled', extra);
    const a = attr({ tabindex: '0', 'data-state': 'closed', 'aria-disabled': disabled || null });
    const iconHtml = `<span class="hk-date-picker__icon hk-icon hk-icon-${esc(icon)}" aria-hidden="true"></span>`;
    const inputAttrs = attr({
      class: 'hk-date-picker__input',
      readonly: true,
      placeholder: placeholder || null,
      value: value || null,
    });
    return `<span class="${c}" ${a}>${iconHtml}<input ${inputAttrs}></span>`;
  }

  /**
   * DateRange 日期范围选择器 触发器（等宽双输入框格式）
   * @param {Object} o
   * @param {string} [o.startValue] - 开始日期值（如 '2026-06-10'）
   * @param {string} [o.endValue] - 结束日期值（如 '2026-06-24'）
   * @param {string} [o.startPlaceholder='开始日期'] - 开始日期占位文字
   * @param {string} [o.endPlaceholder='结束日期'] - 结束日期占位文字
   * @param {boolean} [o.disabled]
   * @param {string} [o.icon='date'] - 图标名
   * @param {string} [o.cls]
   */
  function dateRange(o = {}) {
    const {
      startValue, endValue,
      startPlaceholder = '开始日期', endPlaceholder = '结束日期',
      disabled, icon = 'date', cls: extra,
    } = o;
    const c = cls('hk-date-range', disabled && 'is-disabled', extra);
    const a = attr({ tabindex: '0', 'data-state': 'closed', 'aria-disabled': disabled || null });
    const iconHtml = `<span class="hk-date-picker__icon hk-icon hk-icon-${esc(icon)}" aria-hidden="true"></span>`;
    const startAttrs = attr({
      class: 'hk-date-range__input',
      readonly: true,
      placeholder: startPlaceholder || null,
      value: startValue || null,
    });
    const endAttrs = attr({
      class: 'hk-date-range__input',
      readonly: true,
      placeholder: endPlaceholder || null,
      value: endValue || null,
    });
    return `<span class="${c}" ${a}>${iconHtml}<input ${startAttrs}><span class="hk-date-range__separator">-</span><input ${endAttrs}></span>`;
  }

  /**
   * TimePicker 时间选择器 时间选择触发器
   * @param {Object} o
   * @param {string} [o.value] - 时间值（如 '12:30:00'）
   * @param {string} [o.placeholder='请选择时间'] - 占位文字
   * @param {boolean} [o.disabled]
   * @param {string} [o.icon='time'] - 图标名
   * @param {string} [o.cls]
   */
  function timePicker(o = {}) {
    const { value, placeholder = '请选择时间', disabled, icon = 'time', cls: extra } = o;
    const c = cls('hk-time-picker', disabled && 'is-disabled', extra);
    const a = attr({ tabindex: '0', 'data-state': 'closed', 'aria-disabled': disabled || null });
    const iconHtml = `<span class="hk-time-picker__icon hk-icon hk-icon-${esc(icon)}" aria-hidden="true"></span>`;
    const inputAttrs = attr({
      class: 'hk-time-picker__input',
      readonly: true,
      placeholder: placeholder || null,
      value: value || null,
    });
    return `<span class="${c}" ${a}>${iconHtml}<input ${inputAttrs}></span>`;
  }

  /**
   * Cascader 级联选择 级联选择触发器
   * @param {Object} o
   * @param {string} [o.value] - 显示值（如 '浙江 / 杭州 / 滨江'）
   * @param {string} [o.placeholder='请选择'] - 占位文字
   * @param {boolean} [o.disabled]
   * @param {string} [o.cls]
   */
  function cascader(o = {}) {
    const { value, placeholder = '请选择', disabled, cls: extra } = o;
    const c = cls('hk-cascader', disabled && 'is-disabled', extra);
    const a = attr({ tabindex: '0', 'data-state': 'closed', 'aria-disabled': disabled || null });
    const inputAttrs = attr({
      class: 'hk-cascader__input',
      readonly: true,
      placeholder: placeholder || null,
      value: value || null,
    });
    return `<span class="${c}" ${a}><input ${inputAttrs}><span class="hk-cascader__arrow"></span></span>`;
  }

  /**
   * ColorPicker 颜色选择器 颜色选择触发器
   * @param {Object} o
   * @param {string} [o.value] - 颜色值（如 '#e6002d'）
   * @param {boolean} [o.disabled]
   * @param {string} [o.cls]
   */
  function colorPicker(o = {}) {
    const { value, disabled, cls: extra } = o;
    const c = cls('hk-color-picker', disabled && 'is-disabled', extra);
    const a = attr({ tabindex: '0', 'data-state': 'closed', 'aria-disabled': disabled || null });
    const swatchStyle = value ? ` style="background:${esc(value)}"` : '';
    return `<span class="${c}" ${a}><span class="hk-color-picker__trigger"><span class="hk-color-picker__swatch"${swatchStyle}></span><span class="hk-color-picker__value">${esc(value || '')}</span></span></span>`;
  }

  /**
   * Dropdown 下拉菜单 下拉触发器 + 弹出菜单
   * @param {Object} o
   * @param {string} [o.triggerText='更多'] - 触发器文字
   * @param {string} [o.triggerHtml] - 自定义触发器 HTML（覆盖 triggerText）
   * @param {Array<{label?:string, disabled?:boolean, active?:boolean, current?:boolean, divider?:boolean}>} [o.items] - 菜单项
   * @param {boolean} [o.disabled]
   * @param {string} [o.cls]
   */
  function dropdown(o = {}) {
    const { triggerText = '更多', triggerHtml, items = [], disabled, cls: extra } = o;
    const c = cls('hk-dropdown', extra);
    let trigger;
    if (triggerHtml) {
      trigger = triggerHtml;
    } else {
      const btnC = cls(
        'hk-dropdown__trigger',
        disabled && 'is-disabled',
      );
      const btnA = attr({
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
        disabled: disabled || null,
      });
      trigger = `<button class="${btnC}" ${btnA}>${esc(triggerText)} <span class="hk-dropdown__arrow" aria-hidden="true"></span></button>`;
    }
    const menuItems = items
      .map((item, i) => {
        if (item.divider) return `<li class="hk-dropdown__divider" role="separator"></li>`;
        const ic = cls(
          'hk-dropdown__item',
          item.disabled && 'is-disabled',
          item.active && 'is-active',
          item.current && 'is-current',
        );
        const ia = attr({
          role: 'menuitem',
          tabindex: item.disabled ? null : '-1',
          'data-index': String(i),
          'aria-disabled': item.disabled || null,
        });
        return `<li class="${ic}" ${ia}>${esc(item.label || '')}</li>`;
      })
      .join('\n');
    const popperHtml = menuItems
      ? `<div class="hk-dropdown-popper" data-state="closed" role="menu"><ul class="hk-dropdown__menu">${menuItems}</ul></div>`
      : '';
    return `<div class="${c}" data-state="closed">${trigger}${popperHtml}</div>`;
  }

  // ══════════════════════════════════════════════════════════
  //  5. 排版·布局·媒体·列表·骨架·滑块
  // ══════════════════════════════════════════════════════════

  /**
   * Typography 排版容器
   * @param {Object} o
   * @param {string} [o.title] - 标题文字
   * @param {number} [o.level=1] - 标题层级 1|2|3
   * @param {string} [o.paragraph] - 正文段落
   * @param {string} [o.content] - 额外内容 HTML（语义文本、链接等）
   * @param {string} [o.tag='article'] - 容器标签
   * @param {string} [o.cls] - 额外 class
   */
  function typography(o = {}) {
    const { title, level = 1, paragraph, content, tag: el = 'article', cls: extra } = o;
    const c = cls('hk-typography', extra);
    const titleHtml = title
      ? `<h${level} class="hk-typography__title hk-typography__title--level-${level}">${esc(title)}</h${level}>`
      : '';
    const paraHtml = paragraph ? `<p class="hk-typography__paragraph">${esc(paragraph)}</p>` : '';
    return `<${el} class="${c}">${titleHtml}${paraHtml}${content || ''}</${el}>`;
  }

  /**
   * Flex 弹性布局容器
   * @param {Object} o
   * @param {string[]} [o.items] - 子项 HTML 数组（直接作为子元素，不自动包裹 hk-flex__item）
   * @param {string} [o.content] - 原始内部 HTML（与 items 二选一，优先 content）
   * @param {boolean} [o.vertical] - 垂直方向
   * @param {boolean} [o.inline] - 行内 flex
   * @param {boolean} [o.wrap] - 允许换行
   * @param {boolean} [o.nowrap] - 禁止换行
   * @param {string} [o.justify] - 主轴对齐 start|end|center|between|around|evenly|normal
   * @param {string} [o.align] - 交叉轴对齐 start|end|center|baseline|stretch|normal
   * @param {string} [o.gap] - 间距 none|small|middle|large|x-large
   * @param {string} [o.gapX] - 列间距 small|middle|large|x-large
   * @param {string} [o.gapY] - 行间距 small|middle|large|x-large
   * @param {string} [o.cls] - 额外 class
   */
  function flex(o = {}) {
    const {
      items = [], content, vertical, inline, wrap, nowrap,
      justify, align, gap, gapX, gapY, cls: extra,
    } = o;
    const c = cls(
      'hk-flex',
      vertical && 'hk-flex--vertical',
      inline && 'hk-flex--inline',
      wrap && 'hk-flex--wrap',
      nowrap && 'hk-flex--nowrap',
      justify && `hk-flex--justify-${justify}`,
      align && `hk-flex--align-${align}`,
      gap && `hk-flex--gap-${gap}`,
      gapX && `hk-flex--gap-x-${gapX}`,
      gapY && `hk-flex--gap-y-${gapY}`,
      extra,
    );
    const inner = content != null ? content : items.join('\n');
    return `<div class="${c}">${inner}</div>`;
  }

  /**
   * Image 图片展示
   * @param {Object} o
   * @param {string} [o.src] - 图片地址
   * @param {string} [o.alt=''] - alt 文字
   * @param {string} [o.size] - small|large（不传为默认尺寸）
   * @param {string} [o.status] - placeholder|loading|error
   * @param {string} [o.errorText='加载失败'] - 错误状态文字
   * @param {string} [o.icon='general'] - 占位/错误图标名
   * @param {string} [o.cls] - 额外 class
   */
  function image(o = {}) {
    const { src, alt = '', size, status, errorText = '加载失败', icon = 'general', cls: extra } = o;
    const c = cls(
      'hk-image',
      size && `hk-image--${size}`,
      status === 'placeholder' && 'hk-image--placeholder',
      status === 'loading' && 'is-loading',
      status === 'error' && 'is-error',
      extra,
    );
    if (status === 'placeholder') {
      return `<div class="${c}"><div class="hk-image__placeholder"><span class="hk-icon hk-icon-${esc(icon)}" aria-hidden="true"></span></div></div>`;
    }
    if (status === 'loading') {
      return `<div class="${c}"><div class="hk-image__loading"></div></div>`;
    }
    if (status === 'error') {
      return `<div class="${c}"><div class="hk-image__error"><span class="hk-icon hk-icon-${esc(icon)}" aria-hidden="true"></span><span class="hk-image__error-text">${esc(errorText)}</span></div></div>`;
    }
    return `<div class="${c}"><img class="hk-image__img" src="${esc(src || '')}" alt="${esc(alt)}" /></div>`;
  }

  /**
   * List 列表
   * @param {Object} o
   * @param {Array<{avatar?:string, title?:string, description?:string, extra?:string}>} [o.items] - 列表项数据
   * @param {string} [o.variant] - bordered|split
   * @param {string} [o.size] - small|large（不传为默认尺寸）
   * @param {string} [o.emptyText='暂无数据'] - 空态文字（items 为空时显示）
   * @param {string} [o.cls] - 额外 class
   */
  function list(o = {}) {
    const { items = [], variant, size, emptyText = '暂无数据', cls: extra } = o;
    const c = cls(
      'hk-list',
      variant && `hk-list--${variant}`,
      size && `hk-list--${size}`,
      extra,
    );
    if (!items.length) {
      return `<ul class="${c}"><li class="hk-list__empty">${esc(emptyText)}</li></ul>`;
    }
    const html = items
      .map((item) => {
        const avatarHtml = item.avatar
          ? `<span class="hk-avatar hk-avatar--small hk-avatar--circle">${esc(item.avatar)}</span>`
          : '';
        const titleHtml = item.title ? `<div class="hk-list__item-title">${esc(item.title)}</div>` : '';
        const descHtml = item.description ? `<div class="hk-list__item-description">${esc(item.description)}</div>` : '';
        const contentHtml = (titleHtml || descHtml) ? `<div class="hk-list__item-content">${titleHtml}${descHtml}</div>` : '';
        const metaHtml = (avatarHtml || contentHtml) ? `<div class="hk-list__item-meta">${avatarHtml}${contentHtml}</div>` : '';
        const extraHtml = item.extra ? `<div class="hk-list__item-extra">${item.extra}</div>` : '';
        return `<li class="hk-list__item">${metaHtml}${extraHtml}</li>`;
      })
      .join('\n');
    return `<ul class="${c}">${html}</ul>`;
  }

  /**
   * Skeleton 骨架屏
   * @param {Object} o
   * @param {boolean} [o.avatar] - 显示头像占位
   * @param {boolean} [o.title=true] - 显示标题占位
   * @param {number} [o.paragraphs=2] - 段落行数
   * @param {boolean} [o.shortLast=true] - 最后一段使用短宽度
   * @param {string} [o.cls] - 额外 class
   */
  function skeleton(o = {}) {
    const { avatar, title = true, paragraphs = 2, shortLast = true, cls: extra } = o;
    const c = cls('hk-skeleton', avatar && 'hk-skeleton--with-avatar', extra);
    const titleHtml = title ? '<span class="hk-skeleton__item hk-skeleton__title"></span>' : '';
    const paraLines = [];
    for (let i = 0; i < paragraphs; i++) {
      const isShort = shortLast && i === paragraphs - 1;
      paraLines.push(`<span class="hk-skeleton__item hk-skeleton__paragraph${isShort ? ' is-short' : ''}"></span>`);
    }
    const paraHtml = paraLines.join('\n');
    if (avatar) {
      return `<div class="${c}"><span class="hk-skeleton__item hk-skeleton__avatar"></span><div class="hk-skeleton__content">${titleHtml}${paraHtml}</div></div>`;
    }
    return `<div class="${c}">${titleHtml}${paraHtml}</div>`;
  }

  /**
   * Slider 滑块
   * @param {Object} o
   * @param {number} [o.value=0] - 当前值
   * @param {number} [o.min=0] - 最小值
   * @param {number} [o.max=100] - 最大值
   * @param {boolean} [o.disabled] - 禁用态
   * @param {string} [o.cls] - 额外 class
   */
  function slider(o = {}) {
    const { value = 0, min = 0, max = 100, disabled, cls: extra } = o;
    const c = cls('hk-slider', disabled && 'is-disabled', extra);
    const a = attr({
      role: 'slider',
      tabindex: disabled ? null : '0',
      'aria-valuemin': String(min),
      'aria-valuemax': String(max),
      'aria-valuenow': String(value),
      'aria-disabled': disabled || null,
      'data-value': String(value),
    });
    return `<span class="${c}" ${a}><span class="hk-slider__rail"><span class="hk-slider__bar"></span><span class="hk-slider__thumb"><span class="hk-slider__tooltip">${esc(String(value))}</span></span></span></span>`;
  }

  // ── 暴露 API ──────────────────────────────────────────────
  return {
    // 基础组件
    button,
    input,
    select,
    tag,
    card,
    checkbox,
    radio,
    radioGroup,
    switch: switchToggle,
    inputNumber,
    textarea,
    statistic,
    breadcrumb,
    timeline,
    empty,
    alert,
    avatar,
    progress,
    steps,
    badge,
    divider,
    space,
    tabs,
    // 复合组件
    pagination,
    table,
    descriptions,
    dialog,
    tooltip,
    menuItem,
    submenu,
    menu,
    drawer,
    popover,
    spin,
    loading,
    // 复合/反馈组件
    message,
    notification,
    popconfirm,
    calendar,
    carousel,
    tree,
    transfer,
    // 表单 & 选择器 & 下拉
    form,
    formItem,
    datePicker,
    dateRange,
    timePicker,
    cascader,
    colorPicker,
    dropdown,
    // 页面级模块
    pageHeader,
    statCards,
    detailSection,
    // 排版·布局·媒体·列表·骨架·滑块
    typography,
    flex,
    image,
    list,
    skeleton,
    slider,
  };
})();
