'use strict';

const workspaceMenuTabs = document.querySelector('#workspace-menu-tabs');
const workspaceMenuScroll = workspaceMenuTabs.querySelector('.workspace-menu-scroll');
const workspaceHomeLinks = [...document.querySelectorAll('[data-workspace-home]')];
const workspaceHomeRoute = 'overview';
const workspaceAdminMenus = new Set(['admin', 'staff', 'enrollment', 'contact-duties', 'contact-positions',
  'catalog-items', 'catalog-categories', 'catalog-units', 'catalog-prices', 'catalog-history', 'inquiry-routing', 'reference-flow',
  'quote-email-templates']);
let openWorkspaceMenus = [];
let pinnedWorkspaceMenus = [];
let workspaceMenuStorageKey = '';
let workspacePinStorageKey = '';
let workspaceMenuMarkup = '';
let activeWorkspaceMenu = '';
let workspaceMenuFocusAfterClose = '';
let workspaceMenuDrag = null;
let workspaceMenuDropHint = null;
let suppressWorkspaceMenuClick = false;

function canOpenWorkspaceMenu(route, user) {
  return typeof route === 'string' && Object.hasOwn(views, route)
    && !(isProposal && proposalHiddenRoutes.has(route))
    && (route !== 'quick-templates' || ['admin','manager'].includes(user.role))
    && (!workspaceAdminMenus.has(route) || user.role === 'admin');
}

function readWorkspaceMenus(storage, key) {
  try {
    const saved = JSON.parse(window[storage].getItem(key));
    if (Array.isArray(saved)) return saved.filter(menu => typeof menu === 'string');
  } catch {
    // Current navigation still works if browser storage is unavailable.
  }
  return [];
}

function saveWorkspaceMenus(storage, key, menus) {
  try { window[storage].setItem(key, JSON.stringify(menus)); } catch {
    // The current page keeps the preferences when browser storage is unavailable.
  }
}

function revealWorkspaceMenu(link) {
  const tab = link?.closest('.workspace-menu-tab');
  if (!tab || !workspaceMenuScroll.contains(tab)) return;
  const viewport = workspaceMenuScroll.getBoundingClientRect();
  const bounds = tab.getBoundingClientRect();
  if (bounds.left < viewport.left || bounds.width > viewport.width) {
    workspaceMenuScroll.scrollLeft += bounds.left - viewport.left;
  } else if (bounds.right > viewport.right) {
    workspaceMenuScroll.scrollLeft += bounds.right - viewport.right;
  }
}

function focusWorkspaceMenu(route) {
  const link = route === workspaceHomeRoute ? workspaceHomeLinks.findLast(link => link.getClientRects().length)
    : workspaceMenuTabs.querySelector(`a[href="#${route}"]`);
  if (!link) return false;
  link.focus({ preventScroll: true });
  revealWorkspaceMenu(link);
  return true;
}

function restoreWorkspaceMenuFocus(route) {
  const pending = workspaceMenuFocusAfterClose;
  workspaceMenuFocusAfterClose = '';
  return pending === route && focusWorkspaceMenu(route);
}

function workspaceMenuTab(menu, selected) {
  const label = escapeHtml(routes[menu]);
  const pinned = pinnedWorkspaceMenus.includes(menu);
  const pinLabel = pinned ? '탭 고정 해제' : '탭 고정';
  return `<div class="workspace-menu-tab${pinned ? ' is-pinned' : ''}${selected ? ' is-current' : ''}" data-workspace-menu="${menu}">
    <a href="#${menu}" draggable="false" data-workspace-menu-link="${menu}" aria-keyshortcuts="Alt+Shift+ArrowLeft Alt+Shift+ArrowRight"${selected ? ' aria-current="page"' : ''} title="${label}">
      <span class="workspace-menu-grip" aria-hidden="true" title="끌어서 탭 순서 변경">⠿</span>${label}</a>
    <button type="button" class="workspace-menu-pin" data-pin-workspace-menu="${menu}" aria-label="${label} ${pinLabel}"${activeClass(pinned)} title="${pinLabel}"><span aria-hidden="true"></span></button>
    ${pinned ? '' : `<button type="button" class="workspace-menu-close" data-close-workspace-menu="${menu}" aria-label="${label} 탭 닫기" title="탭 닫기"><span aria-hidden="true">×</span></button>`}
  </div>`;
}

function renderWorkspaceMenuTabs(route, user) {
  for (const link of workspaceHomeLinks) {
    if (user && route === workspaceHomeRoute) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (!user) {
    workspaceMenuTabs.hidden = true;
    endWorkspaceMenuDrag();
    workspaceMenuScroll.replaceChildren();
    workspaceMenuStorageKey = '';
    workspacePinStorageKey = '';
    workspaceMenuMarkup = '';
    activeWorkspaceMenu = '';
    workspaceMenuFocusAfterClose = '';
    return;
  }
  const key = `salesinfo.workspaceMenus.${user.id}`;
  if (workspaceMenuStorageKey !== key) {
    workspaceMenuStorageKey = key;
    workspacePinStorageKey = `salesinfo.pinnedWorkspaceMenus.${user.id}`;
    openWorkspaceMenus = readWorkspaceMenus('sessionStorage', key);
    pinnedWorkspaceMenus = readWorkspaceMenus('localStorage', workspacePinStorageKey);
  }
  pinnedWorkspaceMenus = [...new Set(pinnedWorkspaceMenus.filter(menu => menu !== workspaceHomeRoute && canOpenWorkspaceMenu(menu, user)))];
  const nextOpen = [...new Set([...pinnedWorkspaceMenus, ...openWorkspaceMenus, route]
    .filter(menu => menu !== workspaceHomeRoute && canOpenWorkspaceMenu(menu, user)))];
  if (nextOpen.length !== openWorkspaceMenus.length || nextOpen.some((menu, i) => menu !== openWorkspaceMenus[i])) {
    openWorkspaceMenus = nextOpen;
    saveWorkspaceMenus('sessionStorage', key, openWorkspaceMenus);
  }
  workspaceMenuTabs.hidden = openWorkspaceMenus.length === 0;
  const nextMarkup = openWorkspaceMenus.map(menu => workspaceMenuTab(menu, menu === route)).join('');
  const routeChanged = activeWorkspaceMenu !== route;
  if (nextMarkup === workspaceMenuMarkup && !routeChanged) return;
  endWorkspaceMenuDrag();
  if (nextMarkup !== workspaceMenuMarkup) workspaceMenuScroll.innerHTML = nextMarkup;
  workspaceMenuMarkup = nextMarkup;
  if (routeChanged) revealWorkspaceMenu(workspaceMenuScroll.querySelector('[aria-current="page"]'));
  activeWorkspaceMenu = route;
}

function toggleWorkspaceMenuPin(route) {
  if (!openWorkspaceMenus.includes(route)) return;
  const pinned = pinnedWorkspaceMenus.includes(route);
  pinnedWorkspaceMenus = pinned ? pinnedWorkspaceMenus.filter(menu => menu !== route) : [...pinnedWorkspaceMenus, route];
  saveWorkspaceMenus('localStorage', workspacePinStorageKey, pinnedWorkspaceMenus);
  renderWorkspaceMenuTabs(currentRoute(), data.user);
  workspaceMenuTabs.querySelector(`[data-pin-workspace-menu="${route}"]`)?.focus({ preventScroll: true });
  revealWorkspaceMenu(workspaceMenuTabs.querySelector(`[data-workspace-menu-link="${route}"]`));
  notify(`${routes[route]} 탭을 ${pinned ? '고정 해제했습니다.' : '고정했습니다.'}`);
}

workspaceMenuTabs.addEventListener('click', event => {
  const button = event.target.closest('[data-close-workspace-menu], [data-pin-workspace-menu]');
  if (!button) return;
  if (button.dataset.pinWorkspaceMenu) {
    toggleWorkspaceMenuPin(button.dataset.pinWorkspaceMenu);
    return;
  }
  const route = button.dataset.closeWorkspaceMenu;
  const index = openWorkspaceMenus.indexOf(route);
  if (index < 0 || pinnedWorkspaceMenus.includes(route)) return;
  openWorkspaceMenus.splice(index, 1);
  saveWorkspaceMenus('sessionStorage', workspaceMenuStorageKey, openWorkspaceMenus);
  const next = openWorkspaceMenus[index] || openWorkspaceMenus.at(-1) || workspaceHomeRoute;
  const current = currentRoute();
  if (route === current) {
    workspaceMenuFocusAfterClose = next;
    location.replace(`#${next}`);
  } else {
    renderWorkspaceMenuTabs(current, data.user);
    focusWorkspaceMenu(next);
  }
});

function canMoveWorkspaceMenu(menu, target) {
  return menu !== target && openWorkspaceMenus.includes(menu) && openWorkspaceMenus.includes(target)
    && pinnedWorkspaceMenus.includes(menu) === pinnedWorkspaceMenus.includes(target);
}

function moveWorkspaceMenu(menu, target, after) {
  if (!canMoveWorkspaceMenu(menu, target)) return;
  const next = openWorkspaceMenus.filter(route => route !== menu);
  const index = next.indexOf(target) + (after ? 1 : 0);
  if (openWorkspaceMenus[index] === menu) return;
  next.splice(index, 0, menu);
  openWorkspaceMenus = next;
  if (pinnedWorkspaceMenus.includes(menu)) {
    pinnedWorkspaceMenus = next.filter(route => pinnedWorkspaceMenus.includes(route));
    saveWorkspaceMenus('localStorage', workspacePinStorageKey, pinnedWorkspaceMenus);
  }
  saveWorkspaceMenus('sessionStorage', workspaceMenuStorageKey, openWorkspaceMenus);
  renderWorkspaceMenuTabs(currentRoute(), data.user);
  focusWorkspaceMenu(menu);
  notify(`${routes[menu]} 탭 순서를 변경했습니다.`);
}

function workspaceMenuDropAt(x, y, menu) {
  const tab = document.elementFromPoint(x, y)?.closest('[data-workspace-menu]');
  if (!tab || !workspaceMenuScroll.contains(tab) || !canMoveWorkspaceMenu(menu, tab.dataset.workspaceMenu)) return null;
  const box = tab.getBoundingClientRect();
  return { tab, after: x > (box.left + box.right) / 2 };
}

function showWorkspaceMenuDrop(hint = null) {
  if (workspaceMenuDropHint?.tab === hint?.tab && workspaceMenuDropHint?.after === hint?.after) return;
  workspaceMenuDropHint?.tab.classList.remove('menu-drop-before', 'menu-drop-after');
  workspaceMenuDropHint = hint;
  if (hint) hint.tab.classList.add(hint.after ? 'menu-drop-after' : 'menu-drop-before');
}

function endWorkspaceMenuDrag() {
  if (!workspaceMenuDrag) return;
  cancelAnimationFrame(workspaceMenuDrag.frame);
  workspaceMenuDrag.link.classList.remove('menu-dragging');
  workspaceMenuDrag = null;
  showWorkspaceMenuDrop();
}

function scrollWorkspaceMenuDrag(drag) {
  if (drag !== workspaceMenuDrag) return;
  const box = workspaceMenuScroll.getBoundingClientRect();
  if (drag.y >= box.top && drag.y <= box.bottom) {
    if (drag.x >= box.left && drag.x < box.left + 28) workspaceMenuScroll.scrollLeft -= 8;
    else if (drag.x <= box.right && drag.x > box.right - 28) workspaceMenuScroll.scrollLeft += 8;
  }
  showWorkspaceMenuDrop(workspaceMenuDropAt(drag.x, drag.y, drag.menu));
  drag.frame = requestAnimationFrame(() => scrollWorkspaceMenuDrag(drag));
}

workspaceMenuTabs.addEventListener('pointerdown', event => {
  suppressWorkspaceMenuClick = false;
  const link = event.target.closest('[data-workspace-menu-link]');
  if (!link || event.button !== 0 || (event.pointerType === 'touch' && !event.target.closest('.workspace-menu-grip'))) return;
  endWorkspaceMenuDrag();
  workspaceMenuDrag = { link, menu: link.dataset.workspaceMenuLink, pointer: event.pointerId,
    start: event.clientX, x: event.clientX, y: event.clientY, frame: 0 };
});

document.addEventListener('pointermove', event => {
  const drag = workspaceMenuDrag;
  if (!drag || drag.pointer !== event.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (!drag.frame) {
    if (Math.abs(drag.x - drag.start) < 6) return;
    drag.link.setPointerCapture(event.pointerId);
    drag.link.classList.add('menu-dragging');
    scrollWorkspaceMenuDrag(drag);
  }
  event.preventDefault();
});

document.addEventListener('pointerup', event => {
  const drag = workspaceMenuDrag;
  if (!drag || drag.pointer !== event.pointerId) return;
  const moved = drag.frame || Math.abs(event.clientX - drag.start) >= 6;
  const target = moved ? workspaceMenuDropAt(event.clientX, event.clientY, drag.menu) : null;
  endWorkspaceMenuDrag();
  if (!moved) return;
  suppressWorkspaceMenuClick = true;
  event.preventDefault();
  if (target) moveWorkspaceMenu(drag.menu, target.tab.dataset.workspaceMenu, target.after);
});

document.addEventListener('pointercancel', event => {
  if (workspaceMenuDrag?.pointer === event.pointerId) endWorkspaceMenuDrag();
});
window.addEventListener('blur', endWorkspaceMenuDrag);

workspaceMenuTabs.addEventListener('click', event => {
  if (!suppressWorkspaceMenuClick || event.detail === 0) return;
  suppressWorkspaceMenuClick = false;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);

workspaceMenuTabs.addEventListener('keydown', event => {
  const menu = event.target.closest('[data-workspace-menu-link]')?.dataset.workspaceMenuLink;
  if (!menu || !event.altKey || !event.shiftKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const after = event.key === 'ArrowRight';
  const target = openWorkspaceMenus[openWorkspaceMenus.indexOf(menu) + (after ? 1 : -1)];
  moveWorkspaceMenu(menu, target, after);
});

window.addEventListener('storage', event => {
  if (!workspacePinStorageKey || event.key !== workspacePinStorageKey || workspaceMenuTabs.hidden) return;
  pinnedWorkspaceMenus = readWorkspaceMenus('localStorage', workspacePinStorageKey);
  renderWorkspaceMenuTabs(currentRoute(), data.user);
});
