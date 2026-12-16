'use strict';

const $ = (id) => document.getElementById(id);

const els = {
  domain: $('domain'),
  status: $('status'),
  statsSection: $('stats-section'),
  controlsSection: $('controls-section'),
  statWords: $('stat-words'),
  statReading: $('stat-reading'),
  statHeadings: $('stat-headings'),
  statLinks: $('stat-links'),
  statImages: $('stat-images'),
  btnWidget: $('btn-widget'),
  btnHeadings: $('btn-headings'),
  btnImages: $('btn-images'),
  notes: $('notes')
};

const tabState = {
  available: false,
  hostname: null,
  widgetVisible: true,
  highlightHeadings: false,
  highlightImages: false
};

// ------------------------------------------------------------
// Утилиты
// ------------------------------------------------------------
function isRestrictedUrl(url) {
  if (!url) return false;
  if (/^(chrome|edge|about|chrome-extension|moz-extension|devtools|view-source):/i.test(url)) return true;
  if (url.startsWith('https://chrome.google.com/webstore')) return true;
  if (url.startsWith('https://chromewebstore.google.com')) return true;
  return false;
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function sendToActiveTab(message) {
  const tab = await getActiveTab();
  if (!tab || !tab.id) throw new Error('Активная вкладка не найдена');
  return await chrome.tabs.sendMessage(tab.id, message);
}

function showStatus(text) {
  els.status.textContent = text;
  els.status.classList.remove('hidden');
}

function hideStatus() {
  els.status.textContent = '';
  els.status.classList.add('hidden');
}

function showUnavailable() {
  tabState.available = false;
  els.statsSection.classList.add('hidden');
  els.controlsSection.classList.add('hidden');
  showStatus('На этой странице инспектор недоступен');
}

// ------------------------------------------------------------
// Рендер статистики и управления
// ------------------------------------------------------------
function renderStats(res) {
  const s = res.stats;
  els.domain.textContent = res.hostname || '';
  els.statWords.textContent = String(s.wordCount);
  els.statReading.textContent = String(s.readingTimeMin);
  els.statHeadings.textContent = String(s.headingsCount);
  els.statLinks.textContent = `${s.linksCount} (${s.externalLinksCount})`;
  els.statImages.textContent = String(s.imagesWithoutAlt);
  els.statsSection.classList.remove('hidden');
  els.controlsSection.classList.remove('hidden');
}

function updateHighlightButtons() {
  els.btnHeadings.classList.toggle('active', tabState.highlightHeadings);
  els.btnHeadings.textContent = tabState.highlightHeadings
    ? 'Подсветка заголовков: вкл'
    : 'Подсветить заголовки';

  els.btnImages.classList.toggle('active', tabState.highlightImages);
  els.btnImages.textContent = tabState.highlightImages
    ? 'Подсветка img без alt: вкл'
    : 'Подсветить img без alt';
}

function applyState(res) {
  tabState.widgetVisible = Boolean(res.widgetVisible);
  tabState.highlightHeadings = Boolean(res.highlightHeadings);
  tabState.highlightImages = Boolean(res.highlightImages);

  els.btnWidget.textContent = tabState.widgetVisible
    ? 'Скрыть виджет'
    : 'Показать виджет';

  updateHighlightButtons();
}

// ------------------------------------------------------------
// Инициализация связи с активной вкладкой
// ------------------------------------------------------------
async function initTab() {
  const tab = await getActiveTab();

  if (!tab || !tab.id) {
    showUnavailable();
    return;
  }

  if (isRestrictedUrl(tab.url)) {
    showUnavailable();
    return;
  }

  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'GET_STATS' });
    if (!res || !res.ok) throw new Error('Некорректный ответ Content Script');

    tabState.available = true;
    tabState.hostname = res.hostname;

    hideStatus();
    renderStats(res);
    applyState(res);
  } catch (_) {
    showUnavailable();
  }
}

async function loadNotes() {
  let notes = [];
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_ALL_NOTES' });
    if (res && res.ok) notes = res.notes;
  } catch (_) {
  }
  renderNotes(notes);
}

function renderNotes(notes) {
  els.notes.textContent = '';

  if (!notes.length) {
    const empty = document.createElement('div');
    empty.className = 'notes-empty';
    empty.textContent = 'Пока нет сохранённых заметок.';
    els.notes.append(empty);
    return;
  }

  for (const note of notes) {
    els.notes.append(createNoteRow(note));
  }
}

function createNoteRow(note) {
  const row = document.createElement('div');
  row.className = 'note-row';

  const head = document.createElement('div');
  head.className = 'note-row-head';

  const host = document.createElement('span');
  host.className = 'note-host';
  host.textContent = note.hostname;

  const actions = document.createElement('div');
  actions.className = 'note-actions';

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'btn';
  openBtn.textContent = 'Открыть';
  openBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: `https://${note.hostname}` });
  });

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'btn danger';
  delBtn.textContent = 'Удалить';
  delBtn.addEventListener('click', () => { deleteNote(note.hostname); });

  actions.append(openBtn, delBtn);
  head.append(host, actions);

  const text = document.createElement('div');
  text.className = 'note-text';
  text.textContent = note.text;

  row.append(head, text);
  return row;
}

async function deleteNote(hostname) {
  try {
    await chrome.runtime.sendMessage({
      type: 'SAVE_DOMAIN_NOTE',
      payload: { hostname, note: '' }
    });
  } catch (_) { /* ignore */ }

  if (tabState.available && tabState.hostname === hostname) {
    try {
      await sendToActiveTab({
        type: 'SYNC_NOTE',
        payload: { hostname, note: '' }
      });
    } catch (_) { /* ignore */ }
  }

  await loadNotes();
}

els.btnWidget.addEventListener('click', async () => {
  try {
    const res = await sendToActiveTab({ type: 'TOGGLE_WIDGET' });
    if (res && res.ok) {
      tabState.widgetVisible = res.widgetVisible;
      els.btnWidget.textContent = res.widgetVisible
        ? 'Скрыть виджет'
        : 'Показать виджет';
    }
  } catch (_) {
    showUnavailable();
  }
});

els.btnHeadings.addEventListener('click', async () => {
  const next = !tabState.highlightHeadings;
  try {
    const res = await sendToActiveTab({
      type: 'SET_HIGHLIGHT',
      payload: { kind: 'headings', enabled: next }
    });
    if (res && res.ok) {
      tabState.highlightHeadings = res.highlightHeadings;
      tabState.highlightImages = res.highlightImages;
      updateHighlightButtons();
    }
  } catch (_) {
    showUnavailable();
  }
});

els.btnImages.addEventListener('click', async () => {
  const next = !tabState.highlightImages;
  try {
    const res = await sendToActiveTab({
      type: 'SET_HIGHLIGHT',
      payload: { kind: 'images', enabled: next }
    });
    if (res && res.ok) {
      tabState.highlightHeadings = res.highlightHeadings;
      tabState.highlightImages = res.highlightImages;
      updateHighlightButtons();
    }
  } catch (_) {
    showUnavailable();
  }
});

initTab();
loadNotes();