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
// What setHtml last wrote into each element, and the first node that write made. Another write into the same element
// (innerHTML set somewhere else) makes a new first node, so it is noticed.
const written = new WeakMap();
// True while `element` still holds exactly what setHtml last wrote into it as `html`.
export const holds = (element, html) => {
  const last = written.get(element);
  return !!last && last.html === html && last.first === element.firstChild;
};
// Writes an element's content, unless the element already holds it. The battle view is drawn again after every event
// (redraw in views/battle-screen.js), and most of those times most of it has not changed. A part that is not written
// again keeps its buttons: the cursor stays on its button, and a finger's tap on one is not lost halfway.
// Returns true when it wrote.
export function setHtml(element, html) {
  if (holds(element, html)) return false;
  element.innerHTML = html;
  written.set(element, {html, first: element.firstChild});
  return true;
}
export const modal = $('modal');
// Where the cursor stands when a view opens and the view puts it nowhere itself (v1.87.0). With the controller no view
// has a × (styles.css, "No view has a ×"): the cursor stands on the view's first button that can be pressed, and on the
// view itself when it has none, so that A presses nothing and B still closes it. While the finger's buttons show, the
// × is there and takes the cursor, as before.
export const viewStart = () =>
  document.body.classList.contains('finger')
    ? $('modal-close')
    : $('modal-body').querySelector('[data-nav]:not(:disabled)') || modal;
export function showModal(title, content, view = '') {
  const previousFocus = modal.open ? document.activeElement?.id : '';
  if (!modal.open) app.modalReturnFocus = document.activeElement?.id || '';
  if (view !== 'chat') releaseReplay();
  app.infoPage = null;
  // A view that is open and is shown again with the same content keeps its buttons and stays scrolled where it is.
  // A view that opens, or that takes another view's place, is always written.
  const again = modal.open && modal.dataset.view === view;
  if (!again) written.delete($('modal-body'));
  modal.dataset.view = view;
  $('modal-title').textContent = title;
  const wrote = setHtml($('modal-body'), content);
  if (!modal.open) modal.showModal();
  ($(previousFocus) || viewStart()).focus({preventScroll: true});
  if (wrote) modal.scrollTop = 0;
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
