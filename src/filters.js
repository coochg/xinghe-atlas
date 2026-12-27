// 复用一个视口内的选择层。焦点留在组合框，读屏通过 aria-activedescendant 跟随候选项。
const panel = document.createElement('div');
panel.id = 'filterOptions';
panel.setAttribute('role', 'listbox');
const layer = document.createElement('div');
layer.className = 'filter-layer';
layer.hidden = true;
layer.append(panel);
document.body.append(layer);
let current, cursor, prefix = '', resetPrefix;
function position() {
  if (!current) return;
  const box = current.button.getBoundingClientRect(), view = window.visualViewport;
  const x = view?.offsetLeft || 0, y = view?.offsetTop || 0;
  const width = view?.width || innerWidth, height = view?.height || innerHeight;
  const left = x + 10, right = x + width - 10, top = y + 10, bottom = y + height - 12;
  const below = bottom - box.bottom - 6, above = box.top - top - 6;
  const down = below >= Math.min(235, panel.scrollHeight + 2) || below >= above;
  panel.style.maxWidth = (right - left) + 'px';
  panel.style.maxHeight = Math.min(height - 22, Math.max(96, down ? below : above)) + 'px';
  panel.style.left = Math.max(left, Math.min(right - panel.offsetWidth, box.left + (box.width - panel.offsetWidth) / 2)) + 'px';
  panel.style.top = Math.max(top, Math.min(bottom - panel.offsetHeight, down ? box.bottom + 6 : box.top - 6 - panel.offsetHeight)) + 'px';
}
function highlight(index) {
  const rows = panel.children;
  cursor = Math.max(0, Math.min(index, rows.length - 1));
  for (const row of rows) row.classList.toggle('cursor', row === rows[cursor]);
  current.button.setAttribute('aria-activedescendant', rows[cursor].id);
  rows[cursor].scrollIntoView({ block: 'nearest' });
}
function close(fromHistory = false, refocus = true) {
  if (!current) return;
  const { button } = current;
  current = null;
  layer.hidden = true;
  prefix = '';
  button.setAttribute('aria-expanded', 'false');
  button.removeAttribute('aria-activedescendant');
  if (refocus) button.focus({ preventScroll: true });
  if (!fromHistory && history.state?.filter) history.back();
}
function commit(index) {
  const { update } = current;
  close();
  update(index);
}
function show(menu, fromHistory = false) {
  current = menu;
  const { button, choices, label } = menu;
  button.focus({ preventScroll: true });
  button.setAttribute('aria-expanded', 'true');
  panel.setAttribute('aria-label', label);
  panel.replaceChildren(...choices.map(([value, name], i) => {
    const opt = document.createElement('div');
    opt.id = 'filterOption' + i;
    opt.setAttribute('role', 'option');
    opt.setAttribute('aria-selected', value === button.value);
    opt.textContent = name;
    opt.onclick = () => commit(i);
    return opt;
  }));
  layer.hidden = false;
  position();
  highlight(choices.findIndex(([value]) => value === button.value));
  if (!fromHistory) history.pushState({ ...history.state, filter: button.id }, '', location.href);
}
layer.addEventListener('click', e => { if (e.target === layer) close(); });
panel.addEventListener('mousedown', e => e.preventDefault());
addEventListener('resize', position);
window.visualViewport?.addEventListener('resize', position);
window.visualViewport?.addEventListener('scroll', position);
const menus = new Map();
// 批量还原组合框，由调用方在重置查询和筛选状态后统一重绘一次。
export function resetFilters() {
  for (const menu of menus.values()) menu.update(0, true);
}
addEventListener('popstate', e => {
  const menu = menus.get(e.state?.filter);
  if (menu && !menu.button.closest('[inert]') && menu.button.offsetWidth) {
    show(menu, true);
    e.stopImmediatePropagation();
  } else if (current) {
    close(true);
    e.stopImmediatePropagation();
  }
});
export function createFilter(button, items, onChange) {
  const label = button.getAttribute('aria-label');
  const choices = [['', '全部' + label], ...items];
  const menu = { button, choices, label, update };
  menus.set(button.id, menu);
  button.setAttribute('role', 'combobox');
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', panel.id);
  function update(index, initial = false) {
    const [value, name] = choices[index];
    button.value = value;
    button.classList.toggle('long-label', name.length > 7);
    button.querySelector('span').textContent = name;
    button.setAttribute('aria-label', label + '，' + name);
    button.classList.toggle('on', !!value);
    if (!initial) onChange(value);
  }
  update(0, true);
  button.onclick = () => current ? close() : show(menu);
  button.addEventListener('keydown', e => {
    if (e.key === 'Tab') { close(false, false); return; }
    if (e.key === 'Escape' && !current) return;
    const letter = e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey;
    if (!letter && !['Escape', 'Enter', ' ', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') { close(); return; }
    if (e.key === 'Enter' || e.key === ' ') { current ? commit(cursor) : show(menu); return; }
    if (!current) show(menu);
    if (letter) {
      clearTimeout(resetPrefix);
      prefix += e.key.toLowerCase();
      resetPrefix = setTimeout(() => { prefix = ''; }, 700);
      const index = choices.findIndex(([,name]) => name.toLowerCase().startsWith(prefix));
      if (index >= 0) highlight(index);
    } else highlight({ Home: 0, End: choices.length - 1, ArrowUp: cursor - 1, ArrowDown: cursor + 1 }[e.key]);
  });
}
