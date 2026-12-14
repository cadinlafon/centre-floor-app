import { createGlobalStyle, keyframes } from 'styled-components';

// Élan Admin's look: fonts, fields, buttons and motion, on top of the shared GlobalStyles.
// `#root` is used on purpose — it outranks the per-component styles of the shared admin pages,
// so every form in Élan Admin looks the same. Chats (.chat-surface) and the notice preview are
// left alone so they look exactly as members see them.

const rise = keyframes`from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; }`;
const pop = keyframes`from { opacity: 0; transform: translateY(14px) scale(0.96); } to { opacity: 1; transform: none; }`;

const CHEVRON = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1.5l5 5 5-5' fill='none' stroke='%23a8795a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")";

const AdminStyles = createGlobalStyle`
  html:root {
    --font-body: 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif;
    --font-display: 'Fraunces', Georgia, serif;
    --border: #eadcc2;
    --field-border: #dccba9;
    --text-muted: #8a7f76;
    --shadow: rgba(92, 45, 10, 0.07);
    --focus-ring: 0 0 0 4px rgba(217, 119, 6, 0.18);
  }
  html:root[data-theme='dark'] {
    --border: #3b3228;
    --field-border: #4d4233;
    --text-muted: #9c9084;
  }

  body { font-family: var(--font-body); font-feature-settings: 'cv11', 'ss01'; letter-spacing: -0.005em; }
  #root h1, #root h2, #root h3, #root .brand { font-family: var(--font-display); letter-spacing: -0.015em; font-weight: 600; }
  #root .brand small { font-family: var(--font-body); letter-spacing: 0.1em; }
  #root [style*='sans-serif']:where(:not(.pf-editor-preview *, .chat-surface *)) { font-family: var(--font-body) !important; }
  #root [style*='Georgia']:where(:not(.pf-editor-preview *, .chat-surface *)) { font-family: var(--font-display) !important; }

  /* ── text fields ─────────────────────────────────────────────────────────── */
  #root :where(input:not([type='checkbox'], [type='radio'], [type='range'], [type='file'], [type='color']), textarea, select):where(:not(.chat-surface *, .pf-editor-preview *)) {
    min-height: 42px; padding: 0.6rem 0.85rem; font-family: var(--font-body); font-size: 0.9rem; line-height: 1.4;
    color: var(--text-primary); background-color: var(--bg-card); border: 1.5px solid var(--field-border); border-radius: 12px; outline: none;
    box-shadow: 0 1px 2px var(--shadow);
    transition: border-color 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease;
  }
  #root :where(input:not([type='checkbox'], [type='radio'], [type='range'], [type='file'], [type='color']), textarea, select):where(:not(.chat-surface *, .pf-editor-preview *)):hover:not(:disabled) { border-color: var(--amber-light); }
  #root :where(input:not([type='checkbox'], [type='radio'], [type='range'], [type='file'], [type='color']), textarea, select):where(:not(.chat-surface *, .pf-editor-preview *)):focus { border-color: var(--amber); box-shadow: var(--focus-ring); }
  #root :where(input, textarea, select):disabled { opacity: 0.6; cursor: not-allowed; }
  #root :where(input, textarea)::placeholder { color: var(--text-muted); opacity: 0.8; }
  #root textarea:where(:not(.chat-surface *)) { min-height: 90px; }
  #root select:where(:not([multiple], .chat-surface *, .pf-editor-preview *)) {
    appearance: none; -webkit-appearance: none; padding-right: 2.3rem; cursor: pointer;
    background-image: ${CHEVRON}; background-repeat: no-repeat; background-position: right 0.85rem center;
  }

  /* ── tick boxes, radios, file pickers ────────────────────────────────────── */
  #root :where(input[type='checkbox'], input[type='radio']):where(:not(.pf-editor-preview *)) {
    appearance: none; -webkit-appearance: none; flex-shrink: 0; width: 18px; height: 18px; margin: 0; cursor: pointer;
    display: inline-grid; place-content: center; vertical-align: middle;
    background: var(--bg-card); border: 2px solid var(--field-border); border-radius: 6px;
    transition: background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
  }
  #root input[type='radio']:where(:not(.pf-editor-preview *)) { border-radius: 50%; }
  #root :where(input[type='checkbox'], input[type='radio']):where(:not(.pf-editor-preview *))::after {
    content: ''; width: 5px; height: 9px; border: solid white; border-width: 0 2px 2px 0; margin-top: -2px;
    transform: rotate(45deg) scale(0); transition: transform 0.18s cubic-bezier(0.3, 1.6, 0.5, 1);
  }
  #root input[type='radio']:where(:not(.pf-editor-preview *))::after { width: 8px; height: 8px; border: 0; margin: 0; border-radius: 50%; background: white; transform: scale(0); }
  #root :where(input[type='checkbox'], input[type='radio']):where(:not(.pf-editor-preview *)):checked { background: var(--amber); border-color: var(--amber); }
  #root input[type='checkbox']:where(:not(.pf-editor-preview *)):checked::after { transform: rotate(45deg) scale(1); }
  #root input[type='radio']:where(:not(.pf-editor-preview *)):checked::after { transform: scale(1); }
  #root :where(input[type='checkbox'], input[type='radio']):focus-visible { box-shadow: var(--focus-ring); }
  #root input[type='range'] { accent-color: var(--amber); }
  #root input[type='file']::file-selector-button {
    margin-right: 0.7rem; padding: 0.45rem 0.85rem; border: 1.5px solid var(--field-border); border-radius: 10px; cursor: pointer;
    background: var(--bg-secondary); color: var(--text-primary); font-family: var(--font-body); font-weight: 600; font-size: 0.82rem; transition: border-color 0.18s ease;
  }
  #root input[type='file']::file-selector-button:hover { border-color: var(--amber); }

  /* ── buttons ─────────────────────────────────────────────────────────────── */
  #root button { font-family: var(--font-body); }
  #root button:where(:not(:disabled, .chat-surface *)):hover { box-shadow: 0 6px 16px rgba(92, 45, 10, 0.16); }
  #root button:where(:focus-visible) { outline: none; box-shadow: var(--focus-ring); }

  /* ── side menu and top bar ───────────────────────────────────────────────── */
  #root nav[aria-label='Élan Admin'] a { position: relative; transition: background-color 0.18s ease, color 0.18s ease, transform 0.18s ease, box-shadow 0.18s ease; }
  #root nav[aria-label='Élan Admin'] a span { transition: transform 0.22s cubic-bezier(0.3, 1.6, 0.5, 1); }
  #root nav[aria-label='Élan Admin'] a:hover { transform: translateX(3px); }
  #root nav[aria-label='Élan Admin'] a:hover span { transform: scale(1.18); }
  #root nav[aria-label='Élan Admin'] a.active { box-shadow: 0 6px 16px rgba(146, 64, 14, 0.28); }
  #root header { box-shadow: 0 1px 12px var(--shadow); }

  /* ── motion ──────────────────────────────────────────────────────────────── */
  /* "backwards" only: a lasting transform would trap the pop-up windows inside the page. */
  #root main > * { animation: ${rise} 0.32s cubic-bezier(0.2, 0.8, 0.2, 1) backwards; }
  #root main > * > * { animation: ${rise} 0.38s cubic-bezier(0.2, 0.8, 0.2, 1) backwards; }
  #root main > * > :nth-child(2) { animation-delay: 0.04s; }
  #root main > * > :nth-child(3) { animation-delay: 0.08s; }
  #root main > * > :nth-child(4) { animation-delay: 0.12s; }
  #root main > * > :nth-child(n + 5) { animation-delay: 0.16s; }
  #root main .chat-surface, #root main .chat-surface * { animation-delay: 0s; }
  #root [role='dialog'] { animation: ${pop} 0.26s cubic-bezier(0.2, 0.9, 0.3, 1.1); }

  #root table tbody tr { transition: background-color 0.15s ease; }
  #root table tbody tr:hover { background: var(--bg-secondary); }
  #root * { scrollbar-width: thin; scrollbar-color: var(--field-border) transparent; }

  @media (prefers-reduced-motion: reduce) {
    #root main > *, #root main > * > *, #root [role='dialog'] { animation: none; }
    #root nav[aria-label='Élan Admin'] a:hover, #root nav[aria-label='Élan Admin'] a:hover span { transform: none; }
  }
`;

export default AdminStyles;
