// Crisp 24x24 broadcast vector iconography (keeps pixelIcon / hydratePixelIcons API).
// Every icon is precision-drawn SVG geometry with clean silhouettes at 24px-36px.
const ICONS = {
  check: '<path d="M5 12.5l4.6 4.6L19 7.5" fill="none" stroke="#4ade80" stroke-width="2.8" stroke-linecap="square" stroke-linejoin="miter"/>',

  // Bono's blue wraparound shades
  shades: '<rect x="2.5" y="8" width="19" height="8" rx="3" fill="#0b1f38" stroke="#38bdf8" stroke-width="1.8"/><path d="M9.5 11.5h5" stroke="#38bdf8" stroke-width="1.8"/><rect x="4.5" y="9.8" width="6" height="4.4" rx="1.4" fill="#1d74b8"/><rect x="13.5" y="9.8" width="6" height="4.4" rx="1.4" fill="#1d74b8"/><path d="M5.5 11l2.2-0.7M14.5 11l2.2-0.7" stroke="#bae6fd" stroke-width="1.2" stroke-linecap="round"/>',

  // Lou Reed finale crown
  crown: '<path d="M3.5 18L5 7.5l4.5 4.2L12 5.5l2.5 6.2L19 7.5 20.5 18z" fill="#f59e0b" stroke="#fde68a" stroke-width="1.4" stroke-linejoin="miter"/><rect x="3.5" y="18" width="17" height="2.4" fill="#dc2626"/><circle cx="12" cy="13.8" r="1.4" fill="#fef3c7"/>',

  // Elton John concert piano keys
  piano: '<rect x="3" y="5" width="18" height="14" rx="1.2" fill="#f8fafc" stroke="#38bdf8" stroke-width="1.5"/><line x1="9" y1="5" x2="9" y2="19" stroke="#475569" stroke-width="1.2"/><line x1="15" y1="5" x2="15" y2="19" stroke="#475569" stroke-width="1.2"/><rect x="7" y="5" width="3.4" height="8.5" fill="#09111e"/><rect x="13.6" y="5" width="3.4" height="8.5" fill="#09111e"/>',

  // Pickup checkpoint gem
  gem: '<polygon points="12,3 20,10 12,21 4,10" fill="#0284c7" stroke="#7dd3fc" stroke-width="1.5" stroke-linejoin="miter"/><polygon points="12,3 16,10 12,21 8,10" fill="#38bdf8" fill-opacity="0.55"/><line x1="4" y1="10" x2="20" y2="10" stroke="#e0f2fe" stroke-width="1.1"/>',

  // Unbilled mystery slot (?) matching route map mystery nodes
  split: '<path d="M9.1 9.2a3.1 3.1 0 0 1 6 .7c0 2-2.6 2.3-2.9 4.1M12.2 17.7v.3" fill="none" stroke="#f8fafc" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12.2" cy="18.2" r="1.4" fill="#38bdf8"/>',

  // Classic 90s portable CRT TV (TV Licence)
  tv: '<path d="M8.5 3.5L12 7l3.5-3.5" fill="none" stroke="#93c5fd" stroke-width="1.6" stroke-linecap="round"/><rect x="3" y="7" width="18" height="12.5" rx="2" fill="#1e293b" stroke="#60a5fa" stroke-width="1.6"/><rect class="lic-screen" x="5.2" y="9.2" width="11.2" height="8.1" rx="1" fill="#38bdf8"/><path d="M6.4 10.6h3.2" stroke="#e0f2fe" stroke-width="1.2" stroke-linecap="round"/><circle cx="18.6" cy="11.2" r="0.9" fill="#93c5fd"/><circle cx="18.6" cy="14.2" r="0.9" fill="#93c5fd"/><path d="M6.5 21h3M14.5 21h3" stroke="#64748b" stroke-width="1.8" stroke-linecap="square"/>',

  // Reap lightning bolt
  bolt: '<polygon points="13.5,2.5 5.5,13 11.2,13 10,21.5 18.5,10.8 12.8,10.8" fill="#fbbf24" stroke="#fef3c7" stroke-width="1.1" stroke-linejoin="miter"/>',

  // ON FIRE flame
  flame: '<path d="M12.5 2.5C15 6 19 8.8 19 13.8a7 7 0 0 1-14 0c0-3.2 1.8-5.4 3.5-7.4.3 1.9 1.2 3 2.2 3.3-.6-2.5.4-5.2 1.8-7.2z" fill="#ef4444" stroke="#fca5a5" stroke-width="1.1"/><path d="M12.2 9.5c1.6 1.8 3.2 3.1 3.2 5.4a3.4 3.4 0 0 1-6.8 0c0-1.6.9-2.8 1.9-3.9.2.9.8 1.5 1.3 1.6-.2-1.1 0-2.2.4-3.1z" fill="#fde047"/>',

  // Widescreen Aperture (bat size)
  bat_size: '<rect x="3" y="6" width="18" height="12" rx="1.5" fill="#1e3a5f" stroke="#38bdf8" stroke-width="1.7"/><path d="M8.5 12H5.5m0 0l2-2m-2 2l2 2M15.5 12h3m0 0l-2-2m2 2l-2 2" fill="none" stroke="#f8fafc" stroke-width="1.7" stroke-linecap="square"/>',

  // Outside Broadcast Rig (bat speed)
  bat_speed: '<path d="M3 8.5h5M2 12h6M3.5 15.5h4.5" stroke="#7dd3fc" stroke-width="1.7" stroke-linecap="square"/><rect x="10.5" y="5.5" width="9.5" height="13" rx="1.5" fill="#0284c7" stroke="#e0f2fe" stroke-width="1.5"/><path d="M13.5 9.5l3 2.5-3 2.5" fill="none" stroke="#fef08a" stroke-width="1.8" stroke-linecap="square"/>',

  // Second Engineer (tempo / staff speed)
  tempo: '<polygon points="12,3.5 20,19.5 4,19.5" fill="#1e293b" stroke="#f87171" stroke-width="1.6" stroke-linejoin="miter"/><line x1="12" y1="18" x2="15.5" y2="9" stroke="#fef08a" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17.5" r="1.5" fill="#f8fafc"/>',

  // Licence Renewal (+1 TV Licence)
  extra_life: '<path d="M8.5 3.5L12 6.8l3.5-3.3" fill="none" stroke="#93c5fd" stroke-width="1.5" stroke-linecap="round"/><rect x="3" y="6.8" width="18" height="13.2" rx="2" fill="#0f2942" stroke="#38bdf8" stroke-width="1.6"/><path d="M12 9.8v7M8.5 13.3h7" stroke="#4ade80" stroke-width="2.4" stroke-linecap="square"/>',

  // Curve Master (spin arc)
  curve: '<path d="M5 17C5 9.5 10.5 6 18 6" fill="none" stroke="#38bdf8" stroke-width="2.3" stroke-linecap="square"/><path d="M14.5 3.5L19 6l-4 3" fill="none" stroke="#f8fafc" stroke-width="2" stroke-linecap="square"/><circle cx="6.2" cy="17.5" r="2.2" fill="#f8fafc"/>',

  // Depth Telemetry (optical sight)
  sight: '<circle cx="12" cy="12" r="7.5" fill="none" stroke="#38bdf8" stroke-width="1.7"/><circle cx="12" cy="12" r="2.5" fill="#f8fafc"/><path d="M12 2.5v3.5M12 18v3.5M2.5 12H6M18 12h3.5" stroke="#e0f2fe" stroke-width="1.7" stroke-linecap="square"/>',

  // Editorial Appeal (second chance replay)
  again: '<path d="M18.5 12a6.5 6.5 0 1 1-2.2-4.8" fill="none" stroke="#4ade80" stroke-width="2.2" stroke-linecap="square"/><polygon points="18.5,3.8 19,9.2 13.8,8.5" fill="#86efac"/>',

  // Magnetic Tape Catch (sticky bat)
  sticky: '<path d="M6.5 5v7a5.5 5.5 0 0 0 11 0V5" fill="none" stroke="#38bdf8" stroke-width="3.2" stroke-linecap="butt"/><rect x="4.9" y="4" width="3.2" height="3" fill="#f8fafc"/><rect x="15.9" y="4" width="3.2" height="3" fill="#f8fafc"/>',

  // Charter Honorarium (fee grant coin)
  coin: '<circle cx="12" cy="12" r="8.2" fill="#d97706" stroke="#fde68a" stroke-width="1.7"/><circle cx="12" cy="12" r="5.2" fill="none" stroke="#fef3c7" stroke-width="1.1"/><path d="M10.2 15.2V8.8h2.6a1.9 1.9 0 0 1 0 3.8h-2.6" fill="none" stroke="#fffbeb" stroke-width="1.8" stroke-linecap="square"/>',

  // 3D spin directional indicators
  arrow_l: '<polygon points="15.5,5.5 6.5,12 15.5,18.5 13.2,12" fill="currentColor"/>',
  arrow_r: '<polygon points="8.5,5.5 17.5,12 8.5,18.5 10.8,12" fill="currentColor"/>',
  arrow_u: '<polygon points="5.5,15.5 12,6.5 18.5,15.5 12,13.2" fill="currentColor"/>',
  arrow_d: '<polygon points="5.5,8.5 12,17.5 18.5,8.5 12,10.8" fill="currentColor"/>',

  // Topbar hardware controls
  vol_on: '<polygon points="3.5,9.2 8.2,9.2 13.5,5 13.5,19 8.2,14.8 3.5,14.8" fill="currentColor"/><path d="M16.5 8.8a4.8 4.8 0 0 1 0 6.4M19.2 6.4a8.2 8.2 0 0 1 0 11.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  vol_off: '<polygon points="3.5,9.2 8.2,9.2 13.5,5 13.5,19 8.2,14.8 3.5,14.8" fill="currentColor"/><path d="M16.2 9.2l5 5.6M21.2 9.2l-5 5.6" stroke="#f87171" stroke-width="2.1" stroke-linecap="square"/>',
  fullscreen: '<path d="M4.5 9.5V4.5h5M14.5 4.5h5v5M19.5 14.5v5h-5M9.5 19.5h-5v-5" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="square"/>',
  settings: '<circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3.2v2.4M12 18.4v2.4M3.2 12h2.4M18.4 12h2.4M5.8 5.8l1.7 1.7M16.5 16.5l1.7 1.7M18.2 5.8l-1.7 1.7M7.5 16.5l-1.7 1.7" stroke="currentColor" stroke-width="2.1" stroke-linecap="square"/><circle cx="12" cy="12" r="6.4" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  pause: '<rect x="6" y="5" width="4.2" height="14" fill="currentColor"/><rect x="13.8" y="5" width="4.2" height="14" fill="currentColor"/>',
  camera: '<rect x="2.8" y="7.5" width="12.6" height="9" rx="1.6" fill="none" stroke="currentColor" stroke-width="2"/><polygon points="15.4,10.2 21.2,7.2 21.2,16.8 15.4,13.8" fill="currentColor"/><circle cx="6.6" cy="10.8" r="1.4" fill="#ef4444"/><line x1="7" y1="16.5" x2="7" y2="20" stroke="currentColor" stroke-width="2" stroke-linecap="square"/><line x1="11.2" y1="16.5" x2="11.2" y2="20" stroke="currentColor" stroke-width="2" stroke-linecap="square"/>',
};

export function pixelIcon(name, cls = '') {
  const body = ICONS[name];
  if (!body) return '';
  return `<svg class="px-ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
}

export function hydratePixelIcons(root = document) {
  root.querySelectorAll('[data-px]').forEach((el) => {
    const svg = pixelIcon(el.dataset.px, el.className);
    if (svg) el.outerHTML = svg;
  });
}

export const PIXEL_ICON_NAMES = Object.keys(ICONS);
