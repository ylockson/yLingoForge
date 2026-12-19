/* DOM HELPERS — small, dependency-free, and the only place prompts/confirms are built
   (window.prompt/confirm are ugly and unreliable inside an installed iOS web app). */

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'value') node.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected') node[k] = Boolean(v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  append(node, children);
  return node;
}

function append(node, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === '') continue;
    node.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
}

export function clear(node) {
  while (node.firstChild) node.firstChild.remove();
  return node;
}

/** A short message over the bottom bar; the status line is for state, this is for answers. */
let toastTimer = null;
let toastNode = null;
export function toast(message, { warn = false, ms = 2800 } = {}) {
  if (!message) return;
  if (!toastNode) {
    toastNode = el('div', { class: 'toast', role: 'alert' });
    document.body.append(toastNode);
  }
  toastNode.textContent = message;
  toastNode.classList.toggle('warn', Boolean(warn));
  toastNode.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastNode.classList.remove('show'), ms);
}

/** A two-button question. Resolves true for OK. */
export function confirmBox({ title = '', message = '', okLabel = 'OK', cancelLabel = 'Cancel', danger = false } = {}) {
  return new Promise((resolve) => {
    const sheet = el('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true' });
    const answer = (v) => { sheet.remove(); resolve(v); };
    sheet.append(
      el('div', { class: 'dialog' },
        title ? el('h2', { class: 'dialog-title', text: title }) : null,
        message ? el('p', { class: 'dialog-msg', text: message }) : null,
        el('div', { class: 'dialog-actions' },
          el('button', { text: cancelLabel, onclick: () => answer(false) }),
          el('button', { class: danger ? 'danger' : 'primary', text: okLabel, onclick: () => answer(true) })
        )
      )
    );
    sheet.addEventListener('click', (e) => { if (e.target === sheet) answer(false); });
    document.body.append(sheet);
  });
}

/** A one-line text question. Resolves the trimmed text, or null when cancelled. */
export function askText({ title = '', message = '', value = '', placeholder = '', okLabel = 'OK', cancelLabel = 'Cancel' } = {}) {
  return new Promise((resolve) => {
    const sheet = el('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true' });
    const input = el('input', { type: 'text', value, placeholder, autocapitalize: 'words', autocomplete: 'off' });
    const answer = (v) => { sheet.remove(); resolve(v); };
    const ok = () => { const t = input.value.trim(); if (t) answer(t); else input.focus(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
    sheet.append(
      el('div', { class: 'dialog' },
        title ? el('h2', { class: 'dialog-title', text: title }) : null,
        message ? el('p', { class: 'dialog-msg', text: message }) : null,
        el('div', { class: 'dialog-field' }, input),
        el('div', { class: 'dialog-actions' },
          el('button', { text: cancelLabel, onclick: () => answer(null) }),
          el('button', { class: 'primary', text: okLabel, onclick: ok })
        )
      )
    );
    sheet.addEventListener('click', (e) => { if (e.target === sheet) answer(null); });
    document.body.append(sheet);
    setTimeout(() => { try { input.focus(); } catch { /* no keyboard */ } }, 30);
  });
}
