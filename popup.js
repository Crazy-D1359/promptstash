/* PromptStash - popup.js */
(function () {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);

  let prompts = [];
  let editingId = null;
  let activeTag = null;

  // --- Storage ---
  async function load() {
    const data = await chrome.storage.local.get('prompts');
    prompts = data.prompts || [];
  }

  async function save() {
    await chrome.storage.local.set({ prompts });
  }

  // --- Render ---
  function render(filter = '') {
    const list = $('#prompt-list');
    const q = filter.toLowerCase();

    let filtered = prompts;
    if (activeTag) filtered = filtered.filter(p => (p.tags || []).includes(activeTag));
    if (q) filtered = filtered.filter(p =>
      p.name.toLowerCase().includes(q) ||
      p.content.toLowerCase().includes(q) ||
      (p.tags || []).some(t => t.toLowerCase().includes(q))
    );

    // Sort by last used, then created
    filtered.sort((a, b) => (b.lastUsed || b.created || 0) - (a.lastUsed || a.created || 0));

    if (filtered.length === 0) {
      list.innerHTML = prompts.length === 0
        ? '<div class="empty-state"><div class="emoji">⚡</div><p>No prompts yet.<br>Click + to save your first prompt!</p></div>'
        : '<div class="empty-state"><p>No matching prompts.</p></div>';
    } else {
      list.innerHTML = filtered.map(p => `
        <div class="prompt-item" data-id="${p.id}">
          <div class="prompt-item-header">
            <span class="prompt-item-name">${esc(p.name)}</span>
            <div class="prompt-item-actions">
              <button data-action="copy" data-id="${p.id}" title="Copy">📋</button>
              <button data-action="edit" data-id="${p.id}" title="Edit">✏️</button>
              <button data-action="delete" data-id="${p.id}" title="Delete">🗑️</button>
            </div>
          </div>
          <div class="prompt-item-preview">${esc(p.content.substring(0, 80))}</div>
          ${(p.tags && p.tags.length) ? `<div class="prompt-item-tags">${p.tags.map(t => `<span class="mini-tag">${esc(t)}</span>`).join('')}</div>` : ''}
        </div>
      `).join('');
    }

    // Update count
    $('#prompt-count').textContent = `${prompts.length} prompt${prompts.length !== 1 ? 's' : ''}`;

    // Render tags
    renderTags();
  }

  function renderTags() {
    const allTags = new Set();
    prompts.forEach(p => (p.tags || []).forEach(t => allTags.add(t)));
    const bar = $('#tags-bar');
    if (allTags.size === 0) { bar.innerHTML = ''; return; }
    bar.innerHTML = [...allTags].sort().map(t =>
      `<button class="tag-chip${activeTag === t ? ' active' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`
    ).join('');
  }

  function esc(s) {
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  // --- CRUD ---
  function openForm(prompt = null) {
    editingId = prompt ? prompt.id : null;
    $('#form-title').textContent = prompt ? 'Edit Prompt' : 'New Prompt';
    $('#input-name').value = prompt ? prompt.name : '';
    $('#input-content').value = prompt ? prompt.content : '';
    $('#input-tags').value = prompt ? (prompt.tags || []).join(', ') : '';
    $('#form-overlay').classList.remove('hidden');
    setTimeout(() => $('#input-name').focus(), 50);
  }

  function closeForm() {
    $('#form-overlay').classList.add('hidden');
    editingId = null;
  }

  async function savePrompt() {
    const name = $('#input-name').value.trim();
    const content = $('#input-content').value.trim();
    const tags = $('#input-tags').value.split(',').map(t => t.trim()).filter(Boolean);

    if (!name || !content) return;

    if (editingId) {
      const idx = prompts.findIndex(p => p.id === editingId);
      if (idx >= 0) {
        prompts[idx] = { ...prompts[idx], name, content, tags, updated: Date.now() };
      }
    } else {
      prompts.push({
        id: crypto.randomUUID(),
        name,
        content,
        tags,
        created: Date.now(),
        lastUsed: null
      });
    }

    await save();
    closeForm();
    render($('#search').value);
  }

  async function deletePrompt(id) {
    prompts = prompts.filter(p => p.id !== id);
    await save();
    render($('#search').value);
  }

  // --- Use / Insert ---
  function extractVars(text) {
    const matches = text.match(/\{\{(\w+)\}\}/g);
    if (!matches) return [];
    return [...new Set(matches.map(m => m.slice(2, -2)))];
  }

  function usePrompt(id) {
    const p = prompts.find(pr => pr.id === id);
    if (!p) return;

    const vars = extractVars(p.content);
    if (vars.length > 0) {
      openVarForm(p, vars);
    } else {
      copyAndInsert(p.content, id);
    }
  }

  function openVarForm(prompt, vars) {
    const fields = $('#var-fields');
    fields.innerHTML = vars.map(v =>
      `<input type="text" class="var-input" data-var="${esc(v)}" placeholder="${esc(v)}">`
    ).join('');
    $('#var-overlay').classList.remove('hidden');
    $('#var-overlay').dataset.promptId = prompt.id;
    setTimeout(() => fields.querySelector('input')?.focus(), 50);
  }

  function closeVarForm() {
    $('#var-overlay').classList.add('hidden');
  }

  async function submitVars() {
    const id = $('#var-overlay').dataset.promptId;
    const p = prompts.find(pr => pr.id === id);
    if (!p) return;

    let text = p.content;
    $$('#var-fields .var-input').forEach(input => {
      const varName = input.dataset.var;
      const val = input.value || varName;
      text = text.replaceAll(`{{${varName}}}`, val);
    });

    closeVarForm();
    copyAndInsert(text, id);
  }

  async function copyAndInsert(text, id) {
    // Copy to clipboard
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }

    // Update lastUsed
    const idx = prompts.findIndex(p => p.id === id);
    if (idx >= 0) {
      prompts[idx].lastUsed = Date.now();
      await save();
    }

    // Try to insert into active AI chat tab
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) {
        await chrome.tabs.sendMessage(tab.id, { action: 'insert', text });
      }
    } catch { /* content script not available */ }

    // Brief visual feedback then close
    render($('#search').value);
    showToast('Copied!');
  }

  function showToast(msg) {
    const t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:60px;left:50%;transform:translateX(-50%);background:var(--accent);color:white;padding:6px 16px;border-radius:20px;font-size:12px;z-index:200;animation:fadeout 1s 0.5s forwards;';
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 1600);
  }

  // --- Import / Export ---
  function exportPrompts() {
    const blob = new Blob([JSON.stringify(prompts, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `promptstash-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function importPrompts(file) {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const imported = JSON.parse(e.target.result);
        if (!Array.isArray(imported)) throw new Error('Invalid format');
        // Merge: skip duplicates by id
        const existingIds = new Set(prompts.map(p => p.id));
        let added = 0;
        imported.forEach(p => {
          if (p.id && p.name && p.content && !existingIds.has(p.id)) {
            prompts.push(p);
            added++;
          }
        });
        await save();
        render($('#search').value);
        showToast(`Imported ${added} prompts`);
      } catch {
        showToast('Invalid file');
      }
    };
    reader.readAsText(file);
  }

  // --- Event Listeners ---
  function init() {
    load().then(() => render());

    $('#btn-add').addEventListener('click', () => openForm());
    $('#btn-cancel').addEventListener('click', closeForm);
    $('#btn-save').addEventListener('click', savePrompt);
    $('#btn-var-cancel').addEventListener('click', closeVarForm);
    $('#btn-var-insert').addEventListener('click', submitVars);
    $('#btn-export').addEventListener('click', exportPrompts);
    $('#btn-import').addEventListener('click', () => $('#file-import').click());
    $('#file-import').addEventListener('change', (e) => {
      if (e.target.files[0]) importPrompts(e.target.files[0]);
      e.target.value = '';
    });

    $('#search').addEventListener('input', (e) => render(e.target.value));

    // Tag clicks
    $('#tags-bar').addEventListener('click', (e) => {
      const chip = e.target.closest('.tag-chip');
      if (!chip) return;
      const tag = chip.dataset.tag;
      activeTag = activeTag === tag ? null : tag;
      render($('#search').value);
    });

    // Prompt list clicks
    $('#prompt-list').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (btn) {
        e.stopPropagation();
        const action = btn.dataset.action;
        const id = btn.dataset.id;
        if (action === 'copy') usePrompt(id);
        else if (action === 'edit') openForm(prompts.find(p => p.id === id));
        else if (action === 'delete') deletePrompt(id);
        return;
      }
      const item = e.target.closest('.prompt-item');
      if (item) usePrompt(item.dataset.id);
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('#form-overlay').classList.contains('hidden')) closeForm();
        else if (!$('#var-overlay').classList.contains('hidden')) closeVarForm();
      }
      if (e.key === 'Enter' && e.ctrlKey) {
        if (!$('#form-overlay').classList.contains('hidden')) savePrompt();
        else if (!$('#var-overlay').classList.contains('hidden')) submitVars();
      }
    });
  }

  init();
})();
