/* THE MENU DRAWER — Android's ModalNavigationDrawer: a panel from the left, one entry per thing you
   came to do, each with its one-line explanation under the title. Tapping an entry closes the drawer
   and opens that entry's form. */

import { el } from './dom.js';
import { icon } from './icons.js';

export function openDrawer(entries) {
  let closed = false;
  const scrim = el('div', { class: 'drawer-scrim' });
  const list = el('nav', { class: 'drawer-list', 'aria-label': 'Menu' });
  for (const e of entries) {
    if (!e) { list.append(el('div', { class: 'drawer-sep', role: 'separator' })); continue; }
    list.append(
      el('button', { class: 'drawer-item', type: 'button', role: 'menuitem',
        onclick: () => { close(); e.onPick?.(); } },
        el('span', { class: 'di-ic' }, icon(e.icon)),
        el('span', { class: 'di-text' },
          el('span', { class: 'di-title', text: e.label }),
          el('span', { class: 'di-sub', text: e.subtitle || '' }),
        ),
      ),
    );
  }
  const panel = el('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Menu' }, list);

  function onKey(ev) { if (ev.key === 'Escape') { ev.preventDefault(); close(); } }
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    panel.classList.remove('open');
    scrim.classList.remove('open');
    setTimeout(() => { scrim.remove(); panel.remove(); }, 200);
  }
  scrim.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  document.body.append(scrim, panel);
  requestAnimationFrame(() => requestAnimationFrame(() => { scrim.classList.add('open'); panel.classList.add('open'); }));
  return { close };
}
