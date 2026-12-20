import { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";

/** The fields of a notification action that can be set when it is created or changed. */
export type NotificationActionSettings = Omit<SDBNotificationAction, "id" | "automationId">;

export interface INotificationActionsRepository {
  getAllAsync(): Promise<SDBNotificationAction[]>;
  getAsync(automationId: number): Promise<SDBNotificationAction[]>;
  addAsync(
    automationId: number,
    action: Pick<NotificationActionSettings, "subject" | "content"> &
      Partial<NotificationActionSettings>,
  ): Promise<number>;
  getNotificationActionByIdAsync(actionId: number): Promise<SDBNotificationAction[]>;
  /** Returns the number of rows changed: 0 when the action does not exist. */
  updateAsync(actionId: number, changes: Partial<NotificationActionSettings>): Promise<number>;
  deleteAsync(actionId: number): Promise<void>;
  /** When each action last sent a "data unavailable" message that has not been followed by "data restored". */
  getDataUnavailableNotifiedAtAsync(): Promise<Map<number, Date>>;
  setDataUnavailableNotifiedAtAsync(actionId: number, notifiedAt: Date | null): Promise<void>;
}
