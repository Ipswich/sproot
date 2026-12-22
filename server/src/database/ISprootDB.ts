import type { IAutomationsRepository } from "./repositories/automations/IAutomationsRepository";
import type { INotificationActionsRepository } from "./repositories/automations/actions/INotificationActionsRepository";
import type { ICameraRepository } from "./repositories/camera/ICameraRepository";
import type { IDeviceZonesRepository } from "./repositories/device-zones/IDeviceZonesRepository";
import type { IHistoryPurgeRepository } from "./repositories/history-purge/IHistoryPurgeRepository";
import type { IJournalRepository } from "./repositories/journals/IJournalRepository";
import type { INotificationDestinationsRepository } from "./repositories/notifications/INotificationDestinationsRepository";
import type { INotificationEpisodesRepository } from "./repositories/notifications/INotificationEpisodesRepository";
import type { INotificationDeliveriesRepository } from "./repositories/notifications/INotificationDeliveriesRepository";
import type { IOutputsRepository } from "./repositories/outputs/IOutputsRepository";
import type { IRetentionRepository } from "./repositories/retention/IRetentionRepository";
import type { ISensorsRepository } from "./repositories/sensors/ISensorsRepository";
import type { ISubcontrollersRepository } from "./repositories/subcontrollers/ISubcontrollersRepository";
import type { ISystemRepository } from "./repositories/system/ISystemRepository";
import type { IUserSessionsRepository } from "./repositories/sessions/IUserSessionsRepository";
import type { IUsersRepository } from "./repositories/users/IUsersRepository";
import type { ISettingsRepository } from "./settings/ISettingsRepository";

/** The repositories available inside a transaction started by `runInTransactionAsync`. */
export interface ISprootTransaction {
  settings: ISettingsRepository;
  retention: IRetentionRepository;
  users: IUsersRepository;
  userSessions: IUserSessionsRepository;
  notificationActions: INotificationActionsRepository;
  notificationEpisodes: INotificationEpisodesRepository;
  notificationDestinations: INotificationDestinationsRepository;
  notificationDeliveries: INotificationDeliveriesRepository;
}

export interface ISprootDB {
  sensors: ISensorsRepository;
  outputs: IOutputsRepository;
  retention: IRetentionRepository;
  historyPurge: IHistoryPurgeRepository;
  subcontrollers: ISubcontrollersRepository;
  automations: IAutomationsRepository;
  camera: ICameraRepository;
  users: IUsersRepository;
  userSessions: IUserSessionsRepository;
  deviceZones: IDeviceZonesRepository;
  system: ISystemRepository;
  settings: ISettingsRepository;
  journals: IJournalRepository;
  notificationDestinations: INotificationDestinationsRepository;
  notificationEpisodes: INotificationEpisodesRepository;
  notificationDeliveries: INotificationDeliveriesRepository;
  /** Runs the work in one transaction, committing when it resolves and rolling back when it rejects. */
  runInTransactionAsync<T>(work: (transaction: ISprootTransaction) => Promise<T>): Promise<T>;
  [Symbol.asyncDispose](): Promise<void>;
}
