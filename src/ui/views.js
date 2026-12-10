/**
 * View switching: Explore, Adaptive selector, Experiment
 * results. The current view lives in the URL hash (#explore, #selector,
 * #results), so a reload or a shared link opens the same view and the
 * browser Back button works. Hidden views keep their state; the canvases
 * redraw through their ResizeObservers when they become visible again.
 */
import { showMessage } from './controls.js';
const VIEWS = ['explore', 'selector', 'results'];

export function showView(name) {
  showMessage('');
  if (!VIEWS.includes(name)) name = 'explore';
  for (const sec of document.querySelectorAll('section.view')) sec.hidden = sec.dataset.view !== name;
  for (const a of document.querySelectorAll('nav.views a')) a.setAttribute('aria-selected', String(a.dataset.view === name));
  if (location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
  window.scrollTo({ top: 0 });
}

export function initViews() {
  for (const a of document.querySelectorAll('nav.views a')) {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      showView(a.dataset.view);
    });
  }
  window.addEventListener('hashchange', () => showView(location.hash.slice(1)));
  showView(location.hash.slice(1));
}
