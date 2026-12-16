import { countUnread, markNotificationsRead } from '../../utils/notifications'

const MAX_IDS = 100

interface ReadBody {
  /** 要標已讀的通知 id；不給 = 全部 */
  ids?: unknown
}

/**
 * 標已讀。只會動到「自己的」通知 —— 就算送來別人的 id 也只是 0 筆，
 * 不會報錯，也就不會洩漏「這個 id 存在」。
 */
export default defineEventHandler(async (event) => {
  const user = await requireDbUser(event)
  const body = await readBody<ReadBody>(event)
  const db = useDb()

  let ids: string[] | undefined

  if (body?.ids !== undefined) {
    if (!Array.isArray(body.ids) || body.ids.length > MAX_IDS) {
      throw createError({ statusCode: 400, statusMessage: 'Invalid ids' })
    }

    ids = [...new Set(body.ids.map(id => requireUuid(id, 'notification id')))]
  }

  const updated = await markNotificationsRead(db, user.id, ids)

  setResponseHeader(event, 'Cache-Control', 'private, no-store')

  return { success: true, updated, unreadCount: await countUnread(db, user.id) }
})
