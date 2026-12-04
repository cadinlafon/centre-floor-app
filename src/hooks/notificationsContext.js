import { createContext, useContext } from 'react';

export const NotificationsContext = createContext({
  items: [],
  unreadCount: 0,
  unreadAnnouncements: 0,
  markAllRead: () => {},
  markItemRead: () => {},
  markAnnouncementsRead: () => {},
});

export function useNotifications() {
  return useContext(NotificationsContext);
}
