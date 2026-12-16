import { useSyncExternalStore } from 'react';
import styled from 'styled-components';
import { STUDIO_PATH, chooserIsAsking, closeChooser, subscribeChooser } from '../lib/appChooser';

const Screen = styled.div`
  position: fixed; inset: 0; z-index: 20000; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1.4rem;
  padding: calc(1.2rem + env(safe-area-inset-top)) 1rem calc(1.2rem + env(safe-area-inset-bottom)); background: var(--bg-primary); overflow-y: auto;
  h1 { font-family: Georgia, serif; color: var(--brown-dark); font-size: 1.35rem; margin: 0; text-align: center; }
`;
const Blocks = styled.div`display: grid; grid-template-columns: 1fr 1fr; gap: 0.9rem; width: min(100%, 460px);`;
const Block = styled.button`
  aspect-ratio: 4 / 5; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.6rem; padding: 0.8rem; text-align: center; cursor: pointer; font: inherit;
  background: var(--bg-card); border: 2px solid var(--border); border-radius: 22px; box-shadow: 0 6px 22px var(--shadow); color: var(--text-primary);
  img { width: 72px; height: 72px; border-radius: 18px; }
  b { font-family: Georgia, serif; font-size: 1.1rem; }
  small { color: var(--text-muted); font-size: 0.8rem; }
  &:active { transform: scale(0.97); }
  &:hover, &:focus-visible { border-color: var(--amber); outline: none; }
`;

/** "Member App or Admin?" — only ever shown to admins. */
export default function AppChooser({ isAdmin }) {
  const asking = useSyncExternalStore(subscribeChooser, chooserIsAsking);
  if (!isAdmin || !asking) return null;
  return (
    <Screen role="dialog" aria-modal="true" aria-labelledby="chooser-title">
      <h1 id="chooser-title">Where to?</h1>
      <Blocks>
        <Block type="button" onClick={closeChooser}>
          <img src="/icons/icon-192.png" alt="" />
          <b>Member App</b>
          <small>Main App</small>
        </Block>
        <Block type="button" onClick={() => { closeChooser(); window.location.assign(`${STUDIO_PATH}/`); }}>
          <img src="/icons/icon-admin-192.png" alt="" />
          <b>Admin</b>
          <small>Studio tools</small>
        </Block>
      </Blocks>
    </Screen>
  );
}
