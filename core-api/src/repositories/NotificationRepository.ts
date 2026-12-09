/*******************************************************************************
 * Filename: NotificationRepository.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: May 10th 2026
 * Description: Repository for accessing notification data.
 ******************************************************************************/
import { db } from '../db'
import { pushTokens } from '../db/schema'
import { eq } from 'drizzle-orm'

export class NotificationRepository {

  upsertToken(token: string, userId: number){
    db.insert(pushTokens)
    .values({ userId, token })
    .onConflictDoUpdate({
      target: pushTokens.userId,
      set: { token }
    })
    .run();
  }

  /* Deletes rows holding exactly this token, so a token refreshed since is never removed. Returns rows deleted. */
  deleteToken(token: string): number {
    return db.delete(pushTokens)
      .where(eq(pushTokens.token, token))
      .run()
      .changes;
  }
}
