/* PromptStash - Content Script
   Inserts prompt text into AI chat input fields */
(function () {
  'use strict';

  // Selectors for chat input fields across AI platforms
  const INPUT_SELECTORS = [
    // ChatGPT
    '#prompt-textarea',
    'div[contenteditable="true"][id="prompt-textarea"]',
    // Claude
    'div.ProseMirror[contenteditable="true"]',
    // Gemini
    'div[contenteditable="true"].ql-editor',
    'rich-textarea div[contenteditable="true"]',
    // DeepSeek
    'textarea#chat-input',
    'textarea[placeholder]',
    // Grok
    'textarea[aria-label]',
    // Perplexity
    'textarea[placeholder="Ask anything..."]',
    'textarea[placeholder]',
    // Poe
    'textarea.GrowingTextArea_textArea__ZWQbP',
    // Generic fallbacks
    'div[contenteditable="true"]',
    'textarea'
  ];

  function findInput() {
    for (const sel of INPUT_SELECTORS) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
    }
    return null;
  }

  function insertText(text) {
    const el = findInput();
    if (!el) return false;

    el.focus();

    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      // Native textarea/input
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype, 'value'
      )?.set || Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, 'value'
      )?.set;

      if (nativeSetter) {
        nativeSetter.call(el, text);
      } else {
        el.value = text;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el.contentEditable === 'true') {
      // ContentEditable (ChatGPT, Claude, Gemini)
      // Clear existing content
      el.innerHTML = '';

      // Insert as paragraph
      const p = document.createElement('p');
      p.textContent = text;
      el.appendChild(p);

      // Dispatch events to trigger framework reactivity
      el.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: text
      }));
    }

    return true;
  }

  // Listen for messages from popup
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'insert') {
      const ok = insertText(msg.text);
      sendResponse({ success: ok });
    }
  });
})();
