(() => {
  'use strict';

  if (window.__pageLensContentLoaded) return;
  window.__pageLensContentLoaded = true;

  const HOST_ID = 'page-lens-host';
  const HEADING_OUTLINE = '2px solid #2563eb';
  const IMG_OUTLINE = '3px solid #dc2626';

  const state = {
    visible: true,
    collapsed: false,
    highlightHeadings: false,
    highlightImages: false,
    stats: null
  };

  const originalOutline = new WeakMap();

  let host = null;
  let shadow = null;
  let ui = null;
  let statusTimer = null;

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
      else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, value === true ? '' : value);
      }
    }
    for (const child of children.flat()) {
      if (child == null) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function collectPageStats() {
    const hostname = location.hostname;

    const rawText = (document.body && document.body.innerText) || '';
    const normalized = rawText.replace(/\s+/g, ' ').trim();
    const words = normalized ? normalized.split(' ') : [];
    const wordCount = words.length;
    const readingTimeMin = Math.max(1, Math.ceil(wordCount / 200));

    const headingsCount = document.querySelectorAll('h1, h2, h3').length;

    const links = document.querySelectorAll('a[href]');
    let externalLinksCount = 0;
    for (const a of links) {
      try {
        const url = new URL(a.getAttribute('href'), location.href);
        if (url.hostname && url.hostname !== hostname) externalLinksCount++;
      } catch (_) {
      }
    }

    const images = document.querySelectorAll('img');
    let imagesWithoutAlt = 0;
    for (const img of images) {
      const alt = img.getAttribute('alt');
      if (alt === null || alt.trim() === '') imagesWithoutAlt++;
    }

    return {
      title: document.title,
      hostname,
      url: location.href,
      wordCount,
      readingTimeMin,
      headingsCount,
      linksCount: links.length,
      externalLinksCount,
      imagesWithoutAlt
    };
  }

  function setOutline(node, value) {
    if (!originalOutline.has(node)) {
      originalOutline.set(node, node.style.getPropertyValue('outline'));
    }
    node.style.setProperty('outline', value, 'important');
  }

  function clearOutline(node) {
    if (!originalOutline.has(node)) return;
    const prev = originalOutline.get(node);
    originalOutline.delete(node);
    if (prev) node.style.setProperty('outline', prev);
    else node.style.removeProperty('outline');
  }

  function applyHighlightHeadings(enabled) {
    const nodes = document.querySelectorAll('h1, h2, h3');
    for (const node of nodes) {
      if (enabled) setOutline(node, HEADING_OUTLINE);
      else clearOutline(node);
    }
  }

  function applyHighlightImages(enabled) {
    const images = document.querySelectorAll('img');
    for (const img of images) {
      const alt = img.getAttribute('alt');
      const missing = alt === null || alt.trim() === '';
      if (enabled && missing) setOutline(img, IMG_OUTLINE);
      else clearOutline(img);
    }
  }

  function setHighlight(kind, enabled) {
    const value = Boolean(enabled);
    if (kind === 'headings') {
      state.highlightHeadings = value;
      applyHighlightHeadings(value);
      if (ui && ui.headingsCheckbox) ui.headingsCheckbox.checked = value;
    } else if (kind === 'images') {
      state.highlightImages = value;
      applyHighlightImages(value);
      if (ui && ui.imagesCheckbox) ui.imagesCheckbox.checked = value;
    }
  }

  const WIDGET_CSS = `
    :host {
      all: initial;
      position: fixed;
      right: 16px;
      bottom: 16px;
      z-index: 2147483647;
      display: block;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
                   "Helvetica Neue", Arial, sans-serif;
      font-size: 13px;
      line-height: 1.45;
      color: #1f1f1f;
    }

    *, *::before, *::after { box-sizing: border-box; }

    .panel {
      width: 300px;
      max-width: calc(100vw - 32px);
      background: #ffffff;
      border: 1px solid #d0d7de;
      border-radius: 10px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
      padding: 12px;
      color: #1f1f1f;
    }

    .panel.collapsed {
      width: auto;
      padding: 8px 10px;
    }
    .panel.collapsed .header { margin-bottom: 0; }

    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }

    .title {
      font-size: 14px;
      font-weight: 700;
      white-space: nowrap;
    }

    .header-btns { display: flex; gap: 6px; }

    .btn {
      font-family: inherit;
      font-size: 12px;
      line-height: 1.2;
      cursor: pointer;
      border: 1px solid #d0d7de;
      background: #f6f8fa;
      color: #1f1f1f;
      border-radius: 6px;
      padding: 4px 8px;
    }
    .btn:hover { background: #eaeef2; }
    .btn:active { transform: translateY(1px); }

    .btn.primary {
      background: #2563eb;
      border-color: #2563eb;
      color: #ffffff;
    }
    .btn.primary:hover { background: #1d4ed8; }

    .stats {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 4px 10px;
      margin-bottom: 10px;
    }
    .stat-label { color: #57606a; }
    .stat-value {
      font-weight: 600;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }

    .toggles {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-bottom: 10px;
    }
    .toggle {
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      user-select: none;
    }
    .toggle input[type="checkbox"] {
      width: 16px;
      height: 16px;
      margin: 0;
      accent-color: #2563eb;
      cursor: pointer;
    }

    .note-label {
      font-size: 12px;
      color: #57606a;
      margin-bottom: 4px;
      overflow-wrap: anywhere;
    }
    .note-input {
      width: 100%;
      min-height: 64px;
      resize: vertical;
      font-family: inherit;
      font-size: 12px;
      line-height: 1.4;
      padding: 6px 8px;
      border: 1px solid #d0d7de;
      border-radius: 6px;
      color: #1f1f1f;
      background: #ffffff;
    }
    .note-input:focus {
      outline: 2px solid #2563eb;
      outline-offset: 1px;
    }
    .note-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 6px;
    }
    .status {
      font-size: 12px;
      color: #1a7f37;
      overflow-wrap: anywhere;
    }
  `;

  function mountWidget() {
    if (document.getElementById(HOST_ID)) return;

    host = document.createElement('div');
    host.id = HOST_ID;
    (document.body || document.documentElement).appendChild(host);

    shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = WIDGET_CSS;
    shadow.appendChild(style);

    const panel = el('div', { class: 'panel' });

    const refreshBtn = el('button', {
      class: 'btn',
      type: 'button',
      text: 'Обновить',
      onClick: () => refreshStats()
    });

    const collapseBtn = el('button', {
      class: 'btn',
      type: 'button',
      text: 'Свернуть',
      onClick: () => setCollapsed(!state.collapsed)
    });

    const header = el('div', { class: 'header' },
      el('span', { class: 'title', text: 'Page Lens' }),
      el('div', { class: 'header-btns' }, refreshBtn, collapseBtn)
    );

    const statDefs = [
      { key: 'wordCount', label: 'Слов', format: (s) => String(s.wordCount) },
      { key: 'readingTimeMin', label: 'Время чтения, мин', format: (s) => String(s.readingTimeMin) },
      { key: 'headingsCount', label: 'Заголовки H1–H3', format: (s) => String(s.headingsCount) },
      { key: 'linksCount', label: 'Ссылки (внешние)', format: (s) => `${s.linksCount} (${s.externalLinksCount})` },
      { key: 'imagesWithoutAlt', label: 'Картинки без alt', format: (s) => String(s.imagesWithoutAlt) }
    ];

    const statValues = {};
    const statsGrid = el('div', { class: 'stats' });
    for (const def of statDefs) {
      const valueEl = el('span', { class: 'stat-value', text: '—' });
      statValues[def.key] = valueEl;
      statsGrid.append(
        el('span', { class: 'stat-label', text: def.label }),
        valueEl
      );
    }

    const headingsCheckbox = el('input', { type: 'checkbox' });
    headingsCheckbox.addEventListener('change', () => {
      setHighlight('headings', headingsCheckbox.checked);
    });

    const imagesCheckbox = el('input', { type: 'checkbox' });
    imagesCheckbox.addEventListener('change', () => {
      setHighlight('images', imagesCheckbox.checked);
    });

    const toggles = el('div', { class: 'toggles' },
      el('label', { class: 'toggle' }, headingsCheckbox,
        el('span', { text: 'Подсветить заголовки (H1–H3)' })),
      el('label', { class: 'toggle' }, imagesCheckbox,
        el('span', { text: 'Показать img без alt' }))
    );

    const noteLabel = el('div', {
      class: 'note-label',
      text: `Заметка для ${location.hostname}`
    });

    const textarea = el('textarea', {
      class: 'note-input',
      placeholder: 'Ваша заметка для этого домена…'
    });

    const saveBtn = el('button', {
      class: 'btn primary',
      type: 'button',
      text: 'Сохранить',
      onClick: () => { saveNote(); }
    });

    const statusEl = el('span', { class: 'status' });

    const noteBox = el('div', {},
      noteLabel,
      textarea,
      el('div', { class: 'note-actions' }, saveBtn, statusEl)
    );

    const body = el('div', { class: 'body' }, statsGrid, toggles, noteBox);

    panel.append(header, body);
    shadow.appendChild(panel);

    ui = {
      panel,
      body,
      refreshBtn,
      collapseBtn,
      statDefs,
      statValues,
      headingsCheckbox,
      imagesCheckbox,
      textarea,
      statusEl,
      noteLabel
    };

    refreshStats();
    setCollapsed(state.collapsed);
  }

  function renderStats() {
    if (!ui || !state.stats) return;
    for (const def of ui.statDefs) {
      ui.statValues[def.key].textContent = def.format(state.stats);
    }
  }

  function refreshStats() {
    state.stats = collectPageStats();
    renderStats();
    // Если подсветка включена — переприменяем к изменившемуся DOM (SPA).
    if (state.highlightHeadings) applyHighlightHeadings(true);
    if (state.highlightImages) applyHighlightImages(true);
  }

  function setCollapsed(collapsed) {
    state.collapsed = Boolean(collapsed);
    if (!ui) return;
    ui.panel.classList.toggle('collapsed', state.collapsed);
    ui.body.style.display = state.collapsed ? 'none' : '';
    ui.refreshBtn.style.display = state.collapsed ? 'none' : '';
    ui.collapseBtn.textContent = state.collapsed ? 'Развернуть' : 'Свернуть';
  }

  function setWidgetVisible(visible) {
    state.visible = Boolean(visible);
    if (!host) return;
    if (state.visible) host.style.removeProperty('display');
    else host.style.setProperty('display', 'none', 'important');
  }

  function setNoteText(text) {
    if (!ui) return;
    ui.textarea.value = text || '';
  }

  function setStatus(text) {
    if (!ui || !ui.statusEl) return;
    ui.statusEl.textContent = text;
    if (statusTimer) clearTimeout(statusTimer);
    if (text) {
      statusTimer = setTimeout(() => {
        if (ui && ui.statusEl) ui.statusEl.textContent = '';
      }, 2500);
    }
  }

  async function loadNote() {
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'GET_DOMAIN_NOTE',
        payload: { hostname: location.hostname }
      });
      if (res && res.ok) setNoteText(res.note || '');
    } catch (_) {
      // Extension context invalidated (после перезагрузки расширения) —
      // игнорируем, пользователю нужно обновить вкладку.
    }
  }

  async function saveNote() {
    if (!ui) return;
    const text = ui.textarea.value;
    setStatus('Сохранение…');
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'SAVE_DOMAIN_NOTE',
        payload: { hostname: location.hostname, note: text }
      });
      if (res && res.ok) {
        setStatus(res.deleted ? 'Заметка удалена' : 'Сохранено');
      } else {
        setStatus('Ошибка сохранения');
      }
    } catch (_) {
      setStatus('Ошибка: обновите страницу (F5)');
    }
  }

  // ------------------------------------------------------------
  // Шина сообщений: команды от popup
  // ------------------------------------------------------------
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const type = message && message.type;
    if (!type) return false;

    if (type === 'GET_STATS') {
      refreshStats();
      sendResponse({
        ok: true,
        hostname: location.hostname,
        stats: state.stats,
        widgetVisible: state.visible,
        highlightHeadings: state.highlightHeadings,
        highlightImages: state.highlightImages
      });
      return false;
    }

    if (type === 'TOGGLE_WIDGET') {
      setWidgetVisible(!state.visible);
      sendResponse({ ok: true, widgetVisible: state.visible });
      return false;
    }

    if (type === 'SET_HIGHLIGHT') {
      const payload = message.payload || {};
      setHighlight(payload.kind, payload.enabled);
      sendResponse({
        ok: true,
        highlightHeadings: state.highlightHeadings,
        highlightImages: state.highlightImages
      });
      return false;
    }

    if (type === 'SYNC_NOTE') {
      const payload = message.payload || {};
      if (!payload.hostname || payload.hostname === location.hostname) {
        setNoteText(payload.note || '');
      }
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  // ------------------------------------------------------------
  // Инициализация
  // ------------------------------------------------------------
  function init() {
    if (!document.body) return;
    mountWidget();
    loadNote();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();