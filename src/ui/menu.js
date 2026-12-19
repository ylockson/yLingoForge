/* MENUS AND DIALOGS — Android's overflow menu (under the dots) and the alert-dialog shell
   the card actions are edited in. */
import { el } from './dom.js';
import { icon } from './icons.js';

/** Android's DropdownMenu: a list anchored under the top bar, dismissed by a tap anywhere else. */
export function openCardMenu(items) {
  document.querySelectorAll('.menu-scrim,.menu').forEach((n) => n.remove());
  const scrim = el('div', { class: 'menu-scrim' });
  const menu = el('div', { class: 'menu', role: 'menu' });
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const close = () => {
    scrim.remove();
    menu.remove();
    document.removeEventListener('keydown', onKey);
  };
  for (const it of items) {
    if (!it) { menu.append(el('div', { class: 'menu-sep', role: 'separator' })); continue; }
    menu.append(el('button', {
      class: 'menu-item', role: 'menuitem', disabled: Boolean(it.disabled),
      onclick: () => { if (it.disabled) return; close(); it.onPick?.(); },
    }, el('span', { class: 'mi-ic' }, icon(it.icon)), el('span', { class: 'mi-label', text: it.label })));
  }
  scrim.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  document.body.append(scrim, menu);
  return close;
}

/** The Material alert dialog the reader uses: title, body, Cancel + one primary button. */
export function openDialog({ title, body, confirmLabel = 'Done', cancelLabel = 'Cancel', extraLabel = null, onExtra = null, onConfirm, onCancel }) {
  const overlay = el('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '' });
  const close = () => { overlay.remove(); onCancel?.(); };
  const ok = el('button', { class: 'primary', text: confirmLabel, onclick: () => { if (onConfirm?.() !== false) overlay.remove(); } });
  overlay.append(el('div', { class: 'dialog' },
    title ? el('h2', { class: 'dialog-title', text: title }) : null,
    el('div', { class: 'dialog-body' }, body),
    el('div', { class: 'dialog-actions' },
      extraLabel ? el('button', { text: extraLabel, onclick: () => { if (onExtra?.() !== false) overlay.remove(); } }) : null,
      el('button', { text: cancelLabel, onclick: close }),
      ok)));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  document.body.append(overlay);
  return { close: () => overlay.remove(), okButton: ok };
}
