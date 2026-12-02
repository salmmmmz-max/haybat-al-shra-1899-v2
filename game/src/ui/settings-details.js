// The settings subpanels share the existing layer, back gesture, focus and input controls.
import { showSaveCode } from './save-code-panel.js';
import { showCountPreference } from './count-panel.js';

export function openDetail(G, id, opener, { screens, layer, panel, backBtn, open, close, btn, chLabel, loadChapter, h }) {
  const sheet = screens[id] || layer(id, 'dim');
  sheet.replaceChildren();
  const view = panel(sheet, opener.textContent);
  const back = () => {
    if (!sheet.classList.contains('on')) return false;
    close(id);
    open('settings');
    opener.focus();
    return true;
  };
  backBtn(view.p, back).setAttribute('aria-label', G.t('ui.settings'));
  close('settings'); open(id);
  if (id === 'code') showSaveCode(G, view.body, btn, chLabel, loadChapter, h);
  else showCountPreference(G, view.body, btn, h);
  return back;
}
