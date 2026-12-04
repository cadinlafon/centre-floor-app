import { createContext, useContext } from 'react';

export const LiveAdminContext = createContext(null);
export const useLiveAdmin = () => useContext(LiveAdminContext);

export const BroadcastContext = createContext(null);
export const useBroadcast = () => useContext(BroadcastContext);
