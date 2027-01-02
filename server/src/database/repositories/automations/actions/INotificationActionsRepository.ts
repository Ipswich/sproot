import { NotificationAction } from "../../../../automation/notifications/NotificationAction";

/** The fields of a notification action that can be set when it is created or changed. */
export type NotificationActionConfiguration = Omit<NotificationAction, "id" | "automationId">;

export interface INotificationActionsRepository {
  getAllAsync(): Promise<NotificationAction[]>;
  getAsync(automationId: number): Promise<NotificationAction[]>;
  addAsync(
    automationId: number,
    action: Pick<NotificationActionConfiguration, "subject" | "content"> &
      Partial<NotificationActionConfiguration>,
  ): Promise<number>;
  getNotificationActionByIdAsync(actionId: number): Promise<NotificationAction[]>;
  /** Returns the number of rows changed: 0 when the action does not exist. */
  updateAsync(actionId: number, changes: Partial<NotificationActionConfiguration>): Promise<number>;
  deleteAsync(actionId: number): Promise<void>;
  /** When each action last sent a "data unavailable" message that has not been followed by "data restored". */
  getDataUnavailableNotifiedAtAsync(): Promise<Map<number, Date>>;
  setDataUnavailableNotifiedAtAsync(actionId: number, notifiedAt: Date | null): Promise<void>;
}
