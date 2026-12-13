import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { InboxItem } from './inbox';
import type { Deliver } from './service';

/**
 * Local Android notifications via expo-notifications (no push server).
 * The channel is PRIVATE on the lock screen and the visible text omits amounts
 * whenever the user keeps amounts hidden (the default).
 */
const CHANNEL = 'spendi-alerts';
let prepared: Promise<boolean> | null = null;

export function prepareNotifications(askUser = false): Promise<boolean> {
  if (!prepared || askUser) {
    prepared = (async () => {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }),
      });
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync(CHANNEL, {
          name: 'Spendi alerts',
          importance: Notifications.AndroidImportance.DEFAULT,
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
        });
      }
      const current = await Notifications.getPermissionsAsync();
      if (current.granted) return true;
      if (!askUser || !current.canAskAgain) return false;
      return (await Notifications.requestPermissionsAsync()).granted;
    })().catch(() => false);
  }
  return prepared;
}

export const deliverLocal: Deliver = async (items, hideAmounts) => {
  if (!await prepareNotifications(false)) return [];
  const shown: string[] = [];
  for (const item of items) {
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: item.title,
          body: hideAmounts ? item.publicBody : item.body,
          data: { review:item.kind==='missing_narration'||item.kind==='missing_narration_batch', noticeId: item.id, transactionId: item.transactionId ?? null, goalId: item.goalId ?? null },
        },
        trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
      });
      shown.push(item.id);
    } catch {
      // Stays in the in-app inbox.
    }
  }
  return shown;
};

export function onReviewTap(open:(noticeId:string)=>void){
  function handle(response:Notifications.NotificationResponse|null){
    const data=response?.notification.request.content.data;
    if(data?.review===true&&typeof data.noticeId==='string'){
      open(data.noticeId);
      Notifications.clearLastNotificationResponse();
    }
  }
  const sub=Notifications.addNotificationResponseReceivedListener(handle);
  handle(Notifications.getLastNotificationResponse());
  return ()=>sub.remove();
}
