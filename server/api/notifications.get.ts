import { listNotifications, notifySafely, syncFollowNotifications } from '../utils/notifications'

/**
 * 鈴鐺。只回「目前登入者自己的」通知：userId 一律取自 session，
 * 這支端點不接受任何指定使用者的參數。
 *
 * 撈之前先對帳一次追蹤的作品（開賣、開賣前提醒），原因見 syncFollowNotifications。
 * 對帳失敗不影響列表 —— 鈴鐺空著也比整支壞掉好。
 */
export default defineEventHandler(async (event) => {
  const user = await requireDbUser(event)
  const db = useDb()

  await notifySafely('sync-follow-notifications', () => syncFollowNotifications(db, user.id))

  // 每個人的資料、而且隨時在變，不能被中間任何一層快取
  setResponseHeader(event, 'Cache-Control', 'private, no-store')

  return await listNotifications(db, user.id)
})
