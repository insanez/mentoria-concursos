// Sininho do mentor. Passa pelo mesmo /api/rpc do Worker.
import { rpcCall } from './api';
import type { MentorNotificationList } from './notification-types';

export const notificationsApi = {
  list: () => rpcCall<MentorNotificationList>('listNotifications'),
  /** Sem lista, marca todos como lidos. */
  markRead: (ids?: string[]) => rpcCall<void>('markNotificationsRead', ids ?? null),
};
