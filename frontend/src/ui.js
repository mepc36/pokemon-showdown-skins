// The smallest shared pieces of the screen: finding an element, escaping text, a button's markup, and the one dialog
// (#modal) that every view opens in.
import {escapeHtml, regionalForm} from './info-components.mjs';
import {app} from './app-state.js';
import {releaseReplay} from './views/chat.js';

export const $ = id => document.getElementById(id);
export const escape = escapeHtml;
// Species name with a small region tag for regional forms.
export const nameTag = (name, tagClass = 'form-tag') => {
  const form = regionalForm(name);
  return `<span class="mon-name">${escapeHtml(form.base)}</span>${form.region ? `<small class="${tagClass}">${escapeHtml(form.region.toUpperCase())}</small>` : ''}`;
};
export const btn = (id, label, row, disabled = false, extra = '') =>
  `<button id="${id}" data-nav data-row="${row}" ${disabled ? 'disabled' : ''} ${extra}>${label}</button>`;
export const modal = $('modal');
export function showModal(title, content, view = '') {
  const previousFocus = modal.open ? document.activeElement?.id : '';
  if (!modal.open) app.modalReturnFocus = document.activeElement?.id || '';
  if (view !== 'chat') releaseReplay();
  app.infoPage = null;
  modal.dataset.view = view;
  $('modal-title').textContent = title;
  $('modal-body').innerHTML = content;
  if (!modal.open) modal.showModal();
  ($(previousFocus) || $('modal-close')).focus({preventScroll: true});
  modal.scrollTop = 0;
}
export function closeModal() {
  app.infoPage = null;
  modal.close();
  releaseReplay();
  const target = $(app.modalReturnFocus);
  (target && !target.disabled ? target : document.querySelector('#choices button:not(:disabled)'))?.focus({
    preventScroll: true,
  });
}
