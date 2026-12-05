// Styled tooltips instead of the browser's native ones: any element with
// data-hint gets one, on devices with a mouse only. (data-tip is taken by the
// header menu, which draws its own.) It lives in <body>, because
// list rows clip their content.
const SELECTOR = '[data-hint]';
const DELAY_MS = 250;
const GAP = 8;

let box = null;
let target = null;
let timer = null;

function hide() {
  clearTimeout(timer);
  target = null;
  if (box) box.remove();
}

function show() {
  if (!target || !target.isConnected) { hide(); return; }
  if (!box) {
    box = document.createElement('div');
    box.className = 'custom-tooltip ui-tip';
    box.setAttribute('aria-hidden', 'true'); // the button has its own aria-label
  }
  box.textContent = target.dataset.hint;
  document.body.appendChild(box);
  const r = target.getBoundingClientRect();
  const width = box.offsetWidth;
  const left = Math.max(4, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 4));
  const above = r.top - box.offsetHeight - GAP;
  box.style.left = `${left}px`;
  box.style.top = `${above < 4 ? r.bottom + GAP : above}px`;
  // rows are redrawn under the pointer: do not leave the tooltip behind
  const watch = () => {
    if (!box.isConnected) return;
    if (!target || !target.isConnected) hide();
    else requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

// Sets the text of an element's tooltip (and its accessible name).
export function setTip(element, text) {
  element.dataset.hint = text;
  element.setAttribute('aria-label', text);
}

if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
  document.addEventListener('mouseover', e => {
    const next = e.target.closest ? e.target.closest(SELECTOR) : null;
    if (next === target) return;
    hide();
    if (!next) return;
    target = next;
    timer = setTimeout(show, DELAY_MS);
  });
  document.documentElement.addEventListener('mouseleave', hide);
  document.addEventListener('click', hide, true);
  document.addEventListener('keydown', hide, true);
  window.addEventListener('scroll', hide, true);
}
