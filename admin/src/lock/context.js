import { createContext, useContext } from 'react';

export const AdminLockContext = createContext(null);
export const useAdminLock = () => useContext(AdminLockContext);
