'use strict';

const NOTES_KEY = 'domainNotes';

async function getNotesMap() {
  const data = await chrome.storage.local.get({ [NOTES_KEY]: {} });
  return data[NOTES_KEY] || {};
}

async function setNotesMap(notes) {
  await chrome.storage.local.set({ [NOTES_KEY]: notes });
}

// ВАЖНО: слушатель синхронный, асинхронная работа — внутри IIFE,
// и обязательно return true, чтобы канал ответа не закрылся раньше времени.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const type = message && message.type;
  if (!type) return false;

  if (type === 'GET_DOMAIN_NOTE') {
    (async () => {
      try {
        const hostname = message.payload && message.payload.hostname;
        const notes = await getNotesMap();
        const entry = hostname ? notes[hostname] : null;
        sendResponse({
          ok: true,
          note: (entry && entry.text) || '',
          updatedAt: (entry && entry.updatedAt) || null
        });
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }

  if (type === 'SAVE_DOMAIN_NOTE') {
    (async () => {
      try {
        const hostname = message.payload && message.payload.hostname;
        const text = String((message.payload && message.payload.note) ?? '');
        if (!hostname) {
          sendResponse({ ok: false, error: 'hostname required' });
          return;
        }
        const notes = await getNotesMap();
        if (text.trim() === '') {
          delete notes[hostname];
        } else {
          notes[hostname] = { text, updatedAt: Date.now() };
        }
        await setNotesMap(notes);
        sendResponse({
          ok: true,
          deleted: text.trim() === '',
          updatedAt: (notes[hostname] && notes[hostname].updatedAt) || null
        });
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }

  if (type === 'GET_ALL_NOTES') {
    (async () => {
      try {
        const notes = await getNotesMap();
        const list = Object.entries(notes)
          .map(([hostname, entry]) => ({
            hostname,
            text: (entry && entry.text) || '',
            updatedAt: (entry && entry.updatedAt) || null
          }))
          .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        sendResponse({ ok: true, notes: list });
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }

  return false;
});