import { createGlobalStyle } from 'styled-components';

const GlobalStyles = createGlobalStyle`
  :root {
    /* Backgrounds */
    --bg-primary: #fdf6ec;
    --bg-secondary: #fef9f3;
    --bg-card: #ffffff;

    /* Brand */
    --amber: #d97706;
    --amber-light: #f59e0b;
    --brown-dark: #78350f;
    --brown-mid: #92400e;
    --brown-light: #b45309;

    /* Text */
    --text-primary: #1c1917;
    --text-secondary: #57534e;
    --text-muted: #a8a29e;

    /* UI */
    --border: #c89116;
    --shadow: rgba(120, 53, 15, 0.08);

    /* Radius scale */
    --radius-sm: 8px;
    --radius-md: 14px;
    --radius-lg: 20px;
    --radius-pill: 999px;

    /* Shadow scale */
    --shadow-sm: 0 1px 6px var(--shadow);
    --shadow-md: 0 4px 16px var(--shadow);
    --shadow-lg: 0 12px 40px rgba(0, 0, 0, 0.18);

    /* Feedback colors */
    --success: #166534;
    --success-bg: #f0fdf4;
    --warning: #92400e;
    --warning-bg: #fef3c7;
    --error: #dc2626;
    --error-bg: #fef2f2;

    /* Layout */
    --topbar-height: 64px;
    --bottomnav-height: 72px;  /* room to keep clear at the bottom of the screen */
    --nav-height: 72px;        /* the bar itself */
    --nav-gap: 0px;            /* air under a floating bar */

    /* Surfaces that aren't plain cards */
    --topbar-bg: linear-gradient(135deg, rgb(138, 193, 203) 0%, #8ac1cb 100%);
    --nav-bg: #ffffff;
    --skeleton-base: #f1e6d3;
    --skeleton-shine: #fbf3e6;
    color-scheme: light;
  }

  /* Phones and iPads: the bottom bar floats as a rounded bubble (computers keep it docked). */
  @media (max-width: 860px), (pointer: coarse) and (max-width: 1400px) {
    :root {
      --nav-height: 62px;
      --nav-gap: max(10px, env(safe-area-inset-bottom));
      --bottomnav-height: calc(var(--nav-height) + var(--nav-gap) + 6px);
    }
  }

  /* Dark mode — same warm palette, inverted. Light stays the default. */
  :root[data-theme='dark'] {
    --bg-primary: #15110e;
    --bg-secondary: #1d1814;
    --bg-card: #26211c;

    --brown-dark: #f3c98b;
    --brown-mid: #e2b06a;
    --brown-light: #d49a4c;

    --text-primary: #f5eee4;
    --text-secondary: #cfc3b3;
    --text-muted: #968b7e;

    --border: #5a4720;
    --shadow: rgba(0, 0, 0, 0.45);

    --success: #86d9a0;
    --success-bg: #12301c;
    --warning: #f5c16c;
    --warning-bg: #3b2a0b;
    --error: #f87171;
    --error-bg: #3d1717;

    --topbar-bg: linear-gradient(135deg, #2c4a50 0%, #23393e 100%);
    --nav-bg: #1d1814;
    --skeleton-base: #2d2620;
    --skeleton-shine: #3a3128;
    color-scheme: dark;
  }


  /* Palouse-Fellowship notice/popup palette (src/features/messaging). Each token is
     the original color in light mode, with the same computed dark-mode partner
     that app uses, so notices and popups look identical in both apps. */
  :root {
    --color-166534: #166534;
    --color-2a5ab5: #2a5ab5;
    --color-2f8a4a: #2f8a4a;
    --color-3d2200: #3d2200;
    --color-3d2600: #3d2600;
    --color-4b5563: #4b5563;
    --color-5c3a1e: #5c3a1e;
    --color-6b4c20: #6b4c20;
    --color-7a4f10: #7a4f10;
    --color-7a5530: #7a5530;
    --color-7a5a10: #7a5a10;
    --color-8a5f10: #8a5f10;
    --color-991b1b: #991b1b;
    --color-9b7040: #9b7040;
    --color-a85e18: #a85e18;
    --color-b08050: #b08050;
    --color-b3432c: #b3432c;
    --color-b91c1c: #b91c1c;
    --color-c8922a: #c8922a;
    --color-c97c2e: #c97c2e;
    --color-d8c4a5: #d8c4a5;
    --color-dc2626: #dc2626;
    --color-dcfce7: #dcfce7;
    --color-e08930: #e08930;
    --color-e3f5e6: #e3f5e6;
    --color-e5c27a: #e5c27a;
    --color-e8f0fe: #e8f0fe;
    --color-e9e4d9: #e9e4d9;
    --color-eddfc8: #eddfc8;
    --color-f0d898: #f0d898;
    --color-f0e4d0: #f0e4d0;
    --color-f4e7d4: #f4e7d4;
    --color-f6e4b0: #f6e4b0;
    --color-fca5a5: #fca5a5;
    --color-fde8b8: #fde8b8;
    --color-fdf1de: #fdf1de;
    --color-fdf8f3: #fdf8f3;
    --color-fee2e2: #fee2e2;
    --color-fef3e2: #fef3e2;
    --color-fff8ee: #fff8ee;
    --color-fffbee: #fffbee;
    --color-fffdf9: #fffdf9;
  }
  :root[data-theme='dark'] {
    --color-166534: #a0e3b9;
    --color-2a5ab5: #6388cf;
    --color-2f8a4a: #7cc993;
    --color-3d2200: #e8e1d9;
    --color-3d2600: #e8e2d9;
    --color-4b5563: #9ea6b2;
    --color-5c3a1e: #dcbfa8;
    --color-6b4c20: #d9bf9a;
    --color-7a4f10: #e7c28d;
    --color-7a5530: #c9aa8b;
    --color-7a5a10: #e7cc8d;
    --color-8a5f10: #e6c17e;
    --color-991b1b: #db6f6f;
    --color-9b7040: #bd9b75;
    --color-a85e18: #dc9d62;
    --color-b08050: #ccad8f;
    --color-b3432c: #cd7665;
    --color-b91c1c: #d95959;
    --color-c8922a: #e0b96d;
    --color-c97c2e: #dfaa74;
    --color-d8c4a5: #3f3627;
    --color-dc2626: #e87272;
    --color-dcfce7: #162d1e;
    --color-e08930: #eaae71;
    --color-e3f5e6: #192a1b;
    --color-e5c27a: #e4c076;
    --color-e8f0fe: #161e2d;
    --color-e9e4d9: #26231c;
    --color-eddfc8: #433723;
    --color-f0d898: #4a3d1c;
    --color-f0e4d0: #433723;
    --color-f4e7d4: #2c2316;
    --color-f6e4b0: #4a3e1c;
    --color-fca5a5: #4a1c1c;
    --color-fde8b8: #4a3c1c;
    --color-fdf1de: #2d2416;
    --color-fdf8f3: #261c12;
    --color-fee2e2: #2d1616;
    --color-fef3e2: #2d2416;
    --color-fff8ee: #2d2316;
    --color-fffbee: #2d2716;
    --color-fffdf9: #261f12;
  }

  *, *::before, *::after {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  html, body {
    height: 100%;
    -webkit-tap-highlight-color: transparent;
  }

  body {
    font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 16px;
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }

  h1, h2, h3, h4, h5, h6 {
    font-family: Georgia, 'Times New Roman', serif;
    color: var(--text-primary);
  }

  button {
    font-family: inherit;
  }

  /* Hover + press feedback for every button and button-like link. :where()
     keeps the specificity at zero, so any component can still override it. */
  :where(button, [role='button'], a[class*='btn' i]) {
    transition: transform 0.16s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.16s ease,
      filter 0.16s ease, background-color 0.16s ease, border-color 0.16s ease, opacity 0.16s ease;
  }
  :where(button:not(:disabled), [role='button']):hover {
    transform: translateY(-1px);
    filter: brightness(1.06) saturate(1.05);
    box-shadow: 0 4px 12px rgba(120, 53, 15, 0.16);
  }
  :where(button:not(:disabled), [role='button']):active {
    transform: translateY(0) scale(0.96);
    filter: brightness(0.96);
    box-shadow: none;
  }
  :where(button, [role='button']):focus-visible {
    outline: 2px solid var(--amber);
    outline-offset: 2px;
  }
  /* Hover only where there is a real pointer — on touch it would stick after a tap. */
  @media (hover: none) {
    :where(button:not(:disabled), [role='button']):hover {
      transform: none;
      filter: none;
      box-shadow: none;
    }
  }

  input, textarea, select {
    font-family: inherit;
  }

  #root {
    height: 100%;
  }

  /* ── iOS keyboard handling ─────────────────────────────────────────────────
     html.vl-on is added by <ViewportShell> only on iOS/iPadOS WebKit (feature-
     detected). viewport-lock keeps #app-shell exactly as tall as the visible area
     above the keyboard; the page scrolls inside [data-scroll-root], never the window. */
  html.vl-on, html.vl-on body {
    height: 100%;
    overflow: hidden;
  }
  html.vl-on #app-shell {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: var(--vl-height, 100%);
    overflow: hidden;
    /* A transform makes the shell the containing block for position: fixed children,
       so the top bar, bottom nav, chat composer, modals and floating buttons are laid
       out inside the visible area instead of behind the keyboard. */
    transform: translateZ(0);
    /* viewport-lock's README asks for touch-action: none on the container so a drag
       can't shift the viewport while typing. We keep pinch-zoom so users can still
       zoom (accessibility); single-finger drags here still can't move the viewport. */
    touch-action: pinch-zoom;
  }
  html.vl-on [data-scroll-root] {
    height: 100%;
    overflow-x: hidden;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    touch-action: pan-x pan-y pinch-zoom;
    /* The fixed top bar overlaps the top of this area; used when revealing a field. */
    --vl-top-inset: var(--topbar-height, 0px);
  }
  /* While typing, stop a scroll that hits the end from dragging the whole page
     (that drift is what makes iOS jump). Left on otherwise so a zoomed-in user can pan. */
  html.vl-on[data-keyboard-open] [data-scroll-root] {
    overscroll-behavior-y: contain;
  }

  /* iOS zooms into any text field whose font is smaller than 16px. -webkit-touch-callout
     exists only in iOS/iPadOS WebKit, so desktop and Android keep their sizes. Pinch-zoom
     itself stays enabled (the viewport meta tag doesn't disable it). */
  @supports (-webkit-touch-callout: none) {
    input:not([type='checkbox'], [type='radio'], [type='range'], [type='file'], [type='color'],
      [type='button'], [type='submit'], [type='reset'], [type='image'], [type='hidden']),
    textarea,
    select,
    [contenteditable]:not([contenteditable='false']) {
      font-size: max(16px, 1rem) !important;
    }
  }

  /* Colour changes between themes ease instead of snapping. */
  body, header, nav { transition: background-color 0.25s ease, color 0.25s ease; }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }
  }
`;

export default GlobalStyles;