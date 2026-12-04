import { createGlobalStyle } from 'styled-components';

/** Theater mode: hide the app's top bar and bottom nav so the class gets the whole screen. */
export const TheaterStyles = createGlobalStyle`
  :root { --topbar-height: 0px !important; --bottomnav-height: 0px !important; }
  header, nav { display: none !important; }
`;
/** High-contrast reading mode: black page, white text, bold borders. Only mounted while the member is in a class. */
export const ContrastStyles = createGlobalStyle`
  :root, :root[data-theme='dark'] { --bg-primary: #000; --bg-card: #000; --bg-secondary: #111; --text-primary: #fff; --text-secondary: #f2f2f2; --text-muted: #d6d6d6; --border: #fff; --brown-dark: #fff; --amber: #ffd23f; --shadow: transparent; }
  body { background: #000 !important; }
`;
