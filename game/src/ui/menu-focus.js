// Keep keyboard input inside the visible menu and return to the control that opened a subscreen.
export function createMenuFocus(root, back) {
  let current;
  const previous = new WeakMap();
  const visible = el => el?.getClientRects().length;
  const focus = el => el?.focus({ preventScroll: true });
  document.addEventListener('keydown', e => {
    if (e.isComposing) return;
    // World creation and progress are independent dialogs. Their own Back actions stay in charge.
    const menu = current || (e.key === 'Tab' && root.querySelector('.w-sheet.on:not(.hidden)'));
    if (!menu) return;
    if (e.key === 'Escape') {
      e.stopPropagation(); e.preventDefault();
      if (!e.repeat) back();
    } else if (e.key === 'Tab') {
      const items = [...menu.querySelectorAll('button:enabled, a[href], input:enabled, textarea:enabled, select:enabled')]
        .filter(el => el.tabIndex >= 0 && visible(el));
      const index = items.indexOf(document.activeElement);
      if (index < 0 || (e.shiftKey ? index === 0 : index === items.length - 1)) {
        e.preventDefault();
        (e.shiftKey ? items[items.length - 1] : items[0])?.focus();
      }
    } else if (e.key === 'Enter' && e.target.closest?.('a[href]')) {
      e.stopPropagation(); // Allow native link activation without the game's Enter action.
    }
  }, true);
  return {
    enter(menu, restore) {
      current = menu;
      const title = menu.querySelector('h1, h2');
      if (title) {
        title.id = 'menu-heading-' + menu.dataset.id;
        title.tabIndex = -1;
        menu.setAttribute('aria-labelledby', title.id);
      }
      const isTitle = menu.dataset.id === 'title';
      menu.setAttribute('role', isTitle ? 'main' : 'dialog');
      if (!isTitle) menu.setAttribute('aria-modal', 'true');
      const last = restore ? previous.get(menu) : null;
      focus(visible(last) ? last : menu.querySelector('button.primary:enabled') || title);
    },
    leave(menu) {
      if (current !== menu) return;
      if (menu.contains(document.activeElement)) previous.set(menu, document.activeElement);
      current = null;
    },
  };
}
