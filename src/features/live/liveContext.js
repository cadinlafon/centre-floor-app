import { createContext, useContext } from 'react';

export const LiveContext = createContext(null);

/** The member's live-class connection: { engine, state, sessionDoc, join, leave }. */
export const useLive = () => useContext(LiveContext);
