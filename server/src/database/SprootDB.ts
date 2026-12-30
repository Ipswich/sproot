import type { IAutomationsRepository } from "./repositories/automations/IAutomationsRepository";
import type { ICameraRepository } from "./repositories/camera/ICameraRepository";
import type { IDeviceZonesRepository } from "./repositories/device-zones/IDeviceZonesRepository";
import type { IHistoryPurgeRepository } from "./repositories/history-purge/IHistoryPurgeRepository";
import type { IJournalRepository } from "./repositories/journals/IJournalRepository";
import type { INotificationDestinationsRepository } from "./repositories/notifications/INotificationDestinationsRepository";
import type { INotificationEpisodesRepository } from "./repositories/notifications/INotificationEpisodesRepository";
import type { IOutputsRepository } from "./repositories/outputs/IOutputsRepository";
import type { IRetentionRepository } from "./repositories/retention/IRetentionRepository";
import type { ISensorsRepository } from "./repositories/sensors/ISensorsRepository";
import type { ISubcontrollersRepository } from "./repositories/subcontrollers/ISubcontrollersRepository";
import type { ISystemRepository } from "./repositories/system/ISystemRepository";
import type { ISettingsRepository } from "./settings/ISettingsRepository";
import type { ISprootDB, ISprootTransaction } from "./ISprootDB";
import type { IUsersRepository } from "./repositories/users/IUsersRepository";
import { Knex } from "knex";
import { AutomationsRepository } from "./repositories/automations/AutomationsRepository";
import { CameraRepository } from "./repositories/camera/CameraRepository";
import { DeviceZonesRepository } from "./repositories/device-zones/DeviceZonesRepository";
import {
  InvalidCursorError,
  InvalidDownsampleError,
  MultipleReadingTypesError,
} from "./repositories/utils/BaseKnexRepository";
import { HistoryPurgeRepository } from "./repositories/history-purge/HistoryPurgeRepository";
import { JournalsRepository } from "./repositories/journals/JournalsRepository";
import { NotificationDestinationsRepository } from "./repositories/notifications/NotificationDestinationsRepository";
import { NotificationEpisodesRepository } from "./repositories/notifications/NotificationEpisodesRepository";
import { NotificationDeliveriesRepository } from "./repositories/notifications/NotificationDeliveriesRepository";
import type { INotificationDeliveriesRepository } from "./repositories/notifications/INotificationDeliveriesRepository";
import { OutputsRepository } from "./repositories/outputs/OutputsRepository";
import { RetentionRepository } from "./repositories/retention/RetentionRepository";
import { SensorsRepository } from "./repositories/sensors/SensorsRepository";
import { SubcontrollersRepository } from "./repositories/subcontrollers/SubcontrollersRepository";
import { SystemRepository } from "./repositories/system/SystemRepository";
import { SettingsRepository } from "./settings/SettingsRepository";
import { NotificationActionsRepository } from "./repositories/automations/actions/NotificationActionsRepository";
import type { IUserSessionsRepository } from "./repositories/sessions/IUserSessionsRepository";
import { UserSessionsRepository } from "./repositories/sessions/UserSessionsRepository";
import { UsersRepository } from "./repositories/users/UsersRepository";

export class SprootDB implements ISprootDB {
  readonly sensors: ISensorsRepository;
  readonly outputs: IOutputsRepository;
  readonly retention: IRetentionRepository;
  readonly historyPurge: IHistoryPurgeRepository;
  readonly subcontrollers: ISubcontrollersRepository;
  readonly automations: IAutomationsRepository;
  readonly camera: ICameraRepository;
  readonly users: IUsersRepository;
  readonly userSessions: IUserSessionsRepository;
  readonly deviceZones: IDeviceZonesRepository;
  readonly journals: IJournalRepository;
  readonly system: ISystemRepository;
  readonly settings: ISettingsRepository;
  readonly notificationDestinations: INotificationDestinationsRepository;
  readonly notificationEpisodes: INotificationEpisodesRepository;
  readonly notificationDeliveries: INotificationDeliveriesRepository;

  #connection: Knex;

  constructor(connection: Knex) {
    this.#connection = connection;
    this.sensors = new SensorsRepository(connection);
    this.outputs = new OutputsRepository(connection);
    this.retention = new RetentionRepository(connection);
    this.historyPurge = new HistoryPurgeRepository(connection);
    this.subcontrollers = new SubcontrollersRepository(connection);
    this.automations = new AutomationsRepository(connection);
    this.camera = new CameraRepository(connection);
    this.users = new UsersRepository(connection);
    this.userSessions = new UserSessionsRepository(connection);
    this.deviceZones = new DeviceZonesRepository(connection);
    this.journals = new JournalsRepository(connection);
    this.system = new SystemRepository(connection);
    this.settings = new SettingsRepository(connection);
    this.notificationDestinations = new NotificationDestinationsRepository(connection);
    this.notificationEpisodes = new NotificationEpisodesRepository(connection);
    this.notificationDeliveries = new NotificationDeliveriesRepository(connection);
  }

  runInTransactionAsync<T>(work: (transaction: ISprootTransaction) => Promise<T>): Promise<T> {
    return this.#connection.transaction((trx) =>
      work({
        settings: new SettingsRepository(trx),
        retention: new RetentionRepository(trx),
        users: new UsersRepository(trx),
        userSessions: new UserSessionsRepository(trx),
        notificationActions: new NotificationActionsRepository(trx),
        notificationEpisodes: new NotificationEpisodesRepository(trx),
        notificationDestinations: new NotificationDestinationsRepository(trx),
        notificationDeliveries: new NotificationDeliveriesRepository(trx),
      }),
    );
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.#connection.destroy();
  }
}

export { InvalidCursorError, InvalidDownsampleError, MultipleReadingTypesError };
