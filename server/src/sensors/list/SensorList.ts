import { BME280 } from "../BME280";
import { ESP32_BME280 } from "../ESP32_BME280";
import { DS18B20 } from "../DS18B20";
import { ESP32_DS18B20 } from "../ESP32_DS18B20";
import { ADS1115 } from "../ADS1115";
import { ESP32_ADS1115 } from "../ESP32_ADS1115";
import { CapacitiveMoistureSensor } from "../CapacitiveMoistureSensor";
import { ESP32_CapacitiveMoistureSensor } from "../ESP32_CapacitiveMoistureSensor";
import { ISensorBase } from "@sproot/common/sensors/ISensorBase";
import { SDBSensor } from "@sproot/common/database/SDBSensor";
import { ISensorsRepository } from "../../database/repositories/sensors/ISensorsRepository";
import { ISubcontrollersRepository } from "../../database/repositories/subcontrollers/ISubcontrollersRepository";
import { SensorBase, sensorLogFields } from "../base/SensorBase";
import winston from "winston";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { Models } from "@sproot/common/sensors/Models";
import { ESP32ConnectionRegistry } from "../../esp32/ESP32ConnectionRegistry";
import { SDBSubcontroller } from "@sproot/common/database/SDBSubcontroller";
import { IEventBus } from "../../eventbus/IEventBus";
import { Events } from "../../eventbus/events/Events";
import { SensorModifiedEvent } from "../../eventbus/events/sensors/SensorModifiedEvent";
import { AvailableDevice } from "@sproot/common/outputs/AvailableDevice";
import { settleAllAsync } from "../../utils/settleAll";
import { UpdateQueue } from "../../utils/UpdateQueue";

const BME280_ADDRESSES = ["0x76", "0x77"];
const ADS1115_ADDRESSES = ["0x48", "0x49", "0x4A", "0x4B"];
const ADS1115_PINS = ["0", "1", "2", "3"];

class SensorList {
  #eventBus: IEventBus;
  #sensorsRepository: ISensorsRepository;
  #subcontrollersRepository: ISubcontrollersRepository;
  #esp32Connections: ESP32ConnectionRegistry;
  #sensors: Record<string, SensorBase> = {};
  #logger: winston.Logger;
  #maxCacheSize: number;
  #initialCacheLookback: number;
  #cacheBucketMinutes: number;
  #updates = new UpdateQueue(() => this.#updateSensorsAsync());
  #listenerCleanupFunction: () => void;

  static createInstanceAsync(
    eventBus: IEventBus,
    sensorsRepository: ISensorsRepository,
    subcontrollersRepository: ISubcontrollersRepository,
    esp32Connections: ESP32ConnectionRegistry,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ): Promise<SensorList> {
    const sensorList = new SensorList(
      eventBus,
      sensorsRepository,
      subcontrollersRepository,
      esp32Connections,
      maxCacheSize,
      initialCacheLookback,
      cacheBucketMinutes,
      logger,
    );
    return sensorList.regenerateAsync();
  }

  private constructor(
    eventBus: IEventBus,
    sensorsRepository: ISensorsRepository,
    subcontrollersRepository: ISubcontrollersRepository,
    esp32Connections: ESP32ConnectionRegistry,
    maxCacheSize: number,
    initialCacheLookback: number,
    cacheBucketMinutes: number,
    logger: winston.Logger,
  ) {
    this.#eventBus = eventBus;
    this.#sensorsRepository = sensorsRepository;
    this.#subcontrollersRepository = subcontrollersRepository;
    this.#esp32Connections = esp32Connections;
    this.#maxCacheSize = maxCacheSize;
    this.#initialCacheLookback = initialCacheLookback;
    this.#cacheBucketMinutes = cacheBucketMinutes;
    this.#logger = logger;

    const sensorModifiedListener = async (_event: SensorModifiedEvent) => {
      await this.regenerateAsync();
    };

    const sensorModifiedUnsubscribe = this.#eventBus.subscribe(
      Events.SENSOR_MODIFIED_EVENT,
      sensorModifiedListener,
    );

    this.#listenerCleanupFunction = () => {
      sensorModifiedUnsubscribe();
    };
  }

  get sensors(): Record<string, SensorBase> {
    return this.#sensors;
  }

  get sensorData(): Record<string, ISensorBase> {
    const cleanObject: Record<string, ISensorBase> = {};
    for (const key in this.#sensors) {
      const {
        id,
        name,
        model,
        subcontrollerId,
        address,
        color,
        lastReading,
        lastReadingTime,
        units,
        pin,
        deviceZoneId: deviceZoneId,
        lowCalibrationPoint,
        highCalibrationPoint,
      } = this.#sensors[key] as ISensorBase;
      const displayReading = { ...lastReading };
      for (const readingType in displayReading) {
        const reading = displayReading[readingType as ReadingType];
        if (reading !== undefined) {
          displayReading[readingType as ReadingType] = this.#formatReadingForDisplay(reading);
        }
      }
      cleanObject[key] = {
        id,
        name,
        model,
        subcontrollerId: subcontrollerId ?? null,
        address,
        color,
        lastReading: displayReading,
        lastReadingTime,
        units,
        pin: pin ?? null,
        deviceZoneId: deviceZoneId ?? null,
        lowCalibrationPoint: lowCalibrationPoint ?? null,
        highCalibrationPoint: highCalibrationPoint ?? null,
      } as ISensorBase;
    }
    return cleanObject;
  }

  /** Resolves once every change saved before the call is applied. */
  async regenerateAsync(): Promise<this> {
    await this.#updates.requestAsync();
    return this;
  }

  async #updateSensorsAsync(): Promise<void> {
    const profiler = this.#logger.startTimer();
    const sensorsFromDatabase = await this.#sensorsRepository.getAllAsync();
    const subcontrollersFromDatabase = await this.#subcontrollersRepository.getAllAsync();

    for (const sensor of Object.values(this.#sensors)) {
      const saved = sensorsFromDatabase.find((row) => row.id === sensor.id);
      if (saved && !this.#needsReplacement(sensor, saved)) {
        continue;
      }
      this.#logger.info(
        `${saved ? "Replacing" : "Deleting"} sensor {model: ${sensor.model}, id: ${sensor.id}}`,
      );
      try {
        await this.#disposeSensorAsync(sensor);
      } catch (err) {
        this.#logger.error(saved ? "Could not replace sensor" : "Could not delete sensor", {
          ...sensor.logFields,
          err,
        });
      }
    }

    const newSensors: SDBSensor[] = [];
    for (const saved of sensorsFromDatabase) {
      const sensor = this.#sensors[saved.id];
      if (!sensor) {
        newSensors.push(saved);
      } else if (!this.#needsReplacement(sensor, saved)) {
        this.#applyChanges(sensor, saved, subcontrollersFromDatabase);
      }
    }

    await Promise.all(
      newSensors.map(async (saved) => {
        this.#logger.info(`Creating sensor {model: ${saved.model}, id: ${saved.id}}`);
        try {
          await this.#createSensorAsync(saved);
        } catch (err) {
          this.#logger.error("Could not build sensor", { ...sensorLogFields(saved), err });
        }
      }),
    );

    profiler.done({
      message: "SensorList regenerate time",
      level: "debug",
    });
  }

  /** An instance reads one device, so a change to what identifies the device needs a new instance. */
  #needsReplacement(sensor: SensorBase, saved: SDBSensor): boolean {
    return (
      sensor.model !== saved.model ||
      sensor.address != saved.address ||
      sensor.pin != saved.pin ||
      sensor.subcontrollerId != saved.subcontrollerId
    );
  }

  #applyChanges(sensor: SensorBase, saved: SDBSensor, subcontrollers: SDBSubcontroller[]): void {
    const changeList: string[] = [];

    if (
      sensor instanceof ESP32_BME280 ||
      sensor instanceof ESP32_DS18B20 ||
      sensor instanceof ESP32_ADS1115 ||
      sensor instanceof ESP32_CapacitiveMoistureSensor
    ) {
      const subcontroller = subcontrollers.find((sub) => sub.id == saved.subcontrollerId);
      if (
        subcontroller != null &&
        (sensor.subcontroller.name != subcontroller.name ||
          sensor.subcontroller.hostName != subcontroller.hostName)
      ) {
        changeList.push("Subcontroller Details");
        sensor.subcontroller = subcontroller;
      }
    }

    if (sensor.name != saved.name) {
      changeList.push("Name");
      sensor.updateName(saved.name);
    }

    if (sensor.color != saved.color) {
      changeList.push("Color");
      sensor.updateColor(saved.color);
    }

    if (sensor.deviceZoneId != saved.deviceZoneId) {
      changeList.push("Device Zone");
      sensor.deviceZoneId = saved.deviceZoneId;
    }

    if (
      sensor.lowCalibrationPoint != saved.lowCalibrationPoint ||
      sensor.highCalibrationPoint != saved.highCalibrationPoint
    ) {
      changeList.push("Calibration");
      sensor.lowCalibrationPoint = saved.lowCalibrationPoint;
      sensor.highCalibrationPoint = saved.highCalibrationPoint;
    }

    if (changeList.length > 0) {
      this.#logger.info(
        `Updating sensor {model: ${sensor.model}, id: ${sensor.id}}. Changes: ${changeList.join(", ")}`,
      );
    }
  }

  updateDataStoresAsync = async () => {
    await settleAllAsync(
      Object.values(this.#sensors).map((sensor) => sensor.updateDataStoresAsync()),
      "Could not save the readings of every sensor",
    );
  };

  async [Symbol.asyncDispose]() {
    this.#listenerCleanupFunction();
    await this.#updates.closeAsync();
    await this.#touchAllSensorsAsync(async (sensor) => this.#disposeSensorAsync(sensor));
  }

  async getAvailableDevices(
    model: string,
    address?: string,
    filterUsed: boolean = true,
    subcontrollerId?: number,
  ): Promise<AvailableDevice[]> {
    switch (model) {
      case Models.BME280:
        return this.#getStaticDevices([Models.BME280], BME280_ADDRESSES, null, address, filterUsed);
      case Models.ESP32_BME280:
        return this.#getStaticDevices(
          [Models.ESP32_BME280],
          BME280_ADDRESSES,
          null,
          address,
          filterUsed,
          subcontrollerId,
        );
      case Models.ADS1115:
      case Models.CAPACITIVE_MOISTURE_SENSOR:
        return this.#getStaticDevices(
          [Models.ADS1115, Models.CAPACITIVE_MOISTURE_SENSOR],
          ADS1115_ADDRESSES,
          ADS1115_PINS,
          address,
          filterUsed,
        );
      case Models.ESP32_ADS1115:
      case Models.ESP32_CAPACITIVE_MOISTURE_SENSOR:
        return this.#getStaticDevices(
          [Models.ESP32_ADS1115, Models.ESP32_CAPACITIVE_MOISTURE_SENSOR],
          ADS1115_ADDRESSES,
          ADS1115_PINS,
          address,
          filterUsed,
          subcontrollerId,
        );
      case Models.DS18B20:
        return this.#getDS18B20Devices(Models.DS18B20, address, filterUsed);
      case Models.ESP32_DS18B20:
        return this.#getDS18B20Devices(Models.ESP32_DS18B20, address, filterUsed, subcontrollerId);
      default:
        return [];
    }
  }

  async addSensorAsync(sensor: Omit<SDBSensor, "id">): Promise<number> {
    const newSensorId = await this.#sensorsRepository.addAsync(sensor);
    await this.#eventBus.publishAsync(new SensorModifiedEvent({}));
    return newSensorId;
  }

  async updateSensorAsync(sensor: SDBSensor): Promise<void> {
    await this.#sensorsRepository.updateAsync(sensor);
    await this.#eventBus.publishAsync(new SensorModifiedEvent({}));
  }

  async deleteSensorAsync(sensorId: number): Promise<void> {
    await this.#sensorsRepository.deleteAsync(sensorId);
    await this.#eventBus.publishAsync(new SensorModifiedEvent({}));
  }

  async #touchAllSensorsAsync(fn: (arg0: SensorBase) => Promise<void>): Promise<void> {
    const promises = [];

    for (const key in this.#sensors) {
      promises.push(
        fn(this.#sensors[key] as SensorBase).catch((err) => {
          this.#logger.error("Sensor operation failed", { ...this.#sensors[key]?.logFields, err });
        }),
      );
    }
    await Promise.allSettled(promises);
  }

  async #createSensorAsync(sensor: SDBSensor): Promise<void> {
    let newSensor: SensorBase | null;
    let subcontroller: SDBSubcontroller | undefined;

    switch (sensor.model.toLowerCase()) {
      case Models.BME280.toLowerCase():
        if (!sensor.address) {
          throw new SensorListError("BME280 sensor address cannot be null");
        }
        newSensor = await BME280.createInstanceAsync(
          sensor,
          this.#sensorsRepository,
          this.#maxCacheSize,
          this.#initialCacheLookback,
          this.#cacheBucketMinutes,
          this.#logger,
        );
        break;

      case Models.ESP32_BME280.toLowerCase():
        if (!sensor.subcontrollerId) {
          throw new SensorListError("ESP32 BME280 external address cannot be null");
        }
        if (!sensor.address) {
          throw new SensorListError("ESP32 BME280 sensor address cannot be null");
        }
        subcontroller = (await this.#subcontrollersRepository.getAllAsync()).find(
          (device) => device.id == sensor.subcontrollerId,
        );
        if (!subcontroller) {
          throw new SensorListError(
            `ESP32 BME280 references non-existent subcontrollerId ${sensor.subcontrollerId}.`,
          );
        }
        newSensor = await ESP32_BME280.createInstanceAsync(
          sensor,
          subcontroller,
          this.#sensorsRepository,
          this.#esp32Connections,
          this.#maxCacheSize,
          this.#initialCacheLookback,
          this.#cacheBucketMinutes,
          this.#logger,
        );
        break;

      case Models.DS18B20.toLowerCase():
        if (!sensor.address) {
          throw new SensorListError("DS18B20 sensor address cannot be null");
        }
        newSensor = await DS18B20.createInstanceAsync(
          sensor,
          this.#sensorsRepository,
          this.#maxCacheSize,
          this.#initialCacheLookback,
          this.#cacheBucketMinutes,
          this.#logger,
        );
        break;

      case Models.ESP32_DS18B20.toLowerCase():
        if (!sensor.subcontrollerId) {
          throw new SensorListError("ESP32 DS18B20 external address cannot be null");
        }
        if (!sensor.address) {
          throw new SensorListError("ESP32 DS18B20 sensor address cannot be null");
        }
        subcontroller = (await this.#subcontrollersRepository.getAllAsync()).find(
          (device) => device.id == sensor.subcontrollerId,
        );
        if (!subcontroller) {
          throw new SensorListError(
            `ESP32 DS18B20 references non-existent subcontrollerId ${sensor.subcontrollerId}.`,
          );
        }
        newSensor = await ESP32_DS18B20.createInstanceAsync(
          sensor,
          subcontroller,
          this.#sensorsRepository,
          this.#esp32Connections,
          this.#maxCacheSize,
          this.#initialCacheLookback,
          this.#cacheBucketMinutes,
          this.#logger,
        );
        break;

      case Models.ADS1115.toLowerCase():
        if (!sensor.address) {
          throw new SensorListError("ADS1115 sensor address cannot be null");
        }
        if (!sensor.pin) {
          throw new SensorListError("ADS1115 sensor pin cannot be null");
        }
        newSensor = await ADS1115.createInstanceAsync(
          sensor,
          ReadingType.voltage,
          "1",
          this.#sensorsRepository,
          this.#maxCacheSize,
          this.#initialCacheLookback,
          this.#cacheBucketMinutes,
          this.#logger,
        );
        break;

      case Models.ESP32_ADS1115.toLowerCase():
        if (!sensor.subcontrollerId) {
          throw new SensorListError("ESP32 ADS1115 external address cannot be null");
        }
        if (!sensor.address) {
          throw new SensorListError("ESP32 ADS1115 sensor address cannot be null");
        }
        if (!sensor.pin) {
          throw new SensorListError("ESP32 ADS1115 sensor pin cannot be null");
        }
        subcontroller = (await this.#subcontrollersRepository.getAllAsync()).find(
          (device) => device.id == sensor.subcontrollerId,
        );
        if (!subcontroller) {
          throw new SensorListError(
            `ESP32 ADS1115 references non-existent subcontrollerId ${sensor.subcontrollerId}.`,
          );
        }
        newSensor = await ESP32_ADS1115.createInstanceAsync(
          sensor,
          subcontroller,
          ReadingType.voltage,
          "1",
          this.#sensorsRepository,
          this.#esp32Connections,
          this.#maxCacheSize,
          this.#initialCacheLookback,
          this.#cacheBucketMinutes,
          this.#logger,
        );
        break;

      case Models.CAPACITIVE_MOISTURE_SENSOR.toLowerCase():
        if (!sensor.address) {
          throw new SensorListError("Capacitive Moisture Sensor address cannot be null");
        }
        if (!sensor.pin) {
          throw new SensorListError("Capacitive Moisture Sensor pin cannot be null");
        }
        newSensor = await CapacitiveMoistureSensor.createInstanceAsync(
          sensor,
          this.#sensorsRepository,
          this.#maxCacheSize,
          this.#initialCacheLookback,
          this.#cacheBucketMinutes,
          this.#logger,
        );
        break;

      case Models.ESP32_CAPACITIVE_MOISTURE_SENSOR.toLowerCase():
        if (!sensor.subcontrollerId) {
          throw new SensorListError(
            "ESP32 Capacitive Moisture Sensor external address cannot be null",
          );
        }
        if (!sensor.address) {
          throw new SensorListError("ESP32 Capacitive Moisture Sensor address cannot be null");
        }
        if (!sensor.pin) {
          throw new SensorListError("ESP32 Capacitive Moisture Sensor pin cannot be null");
        }
        subcontroller = (await this.#subcontrollersRepository.getAllAsync()).find(
          (device) => device.id == sensor.subcontrollerId,
        );
        if (!subcontroller) {
          throw new SensorListError(
            `ESP32 Capacitive Moisture Sensor references non-existent subcontrollerId ${sensor.subcontrollerId}.`,
          );
        }
        newSensor = await ESP32_CapacitiveMoistureSensor.createInstanceAsync(
          sensor,
          subcontroller,
          this.#sensorsRepository,
          this.#esp32Connections,
          this.#maxCacheSize,
          this.#initialCacheLookback,
          this.#cacheBucketMinutes,
          this.#logger,
        );
        break;
      default:
        throw new SensorListError(`Unrecognized sensor model ${sensor.model}`);
    }
    if (newSensor) {
      this.#sensors[sensor.id] = newSensor;
    }
  }

  async #disposeSensorAsync(sensor: SensorBase) {
    await this.#sensors[sensor.id]![Symbol.asyncDispose]();
    delete this.#sensors[sensor.id];
  }

  async #getStaticDevices(
    modelGroup: string[],
    allAddresses: string[],
    allPins: string[] | null,
    address?: string,
    filterUsed: boolean = true,
    subcontrollerId?: number,
  ): Promise<AvailableDevice[]> {
    const addresses = address ? [address] : allAddresses;
    const subcontrollerIds = await this.#resolveSubcontrollerIds(modelGroup[0]!, subcontrollerId);

    return subcontrollerIds.flatMap((candidateSubcontrollerId) => {
      return addresses
        .map((candidateAddress) => {
          const usedPins = this.#getUsedPins(
            modelGroup,
            candidateAddress,
            candidateSubcontrollerId,
          );
          const availablePins =
            allPins == null
              ? null
              : filterUsed
                ? allPins.filter((pin) => !usedPins.includes(pin))
                : [...allPins];

          const isUsedWithoutPins =
            allPins == null &&
            filterUsed &&
            this.#isAddressUsed(modelGroup, candidateAddress, candidateSubcontrollerId);

          return {
            alias: null,
            address: candidateAddress,
            pins: availablePins,
            subcontrollerId: candidateSubcontrollerId,
            externalId: null,
            isUsedWithoutPins,
          };
        })
        .filter((device) => {
          if (device.isUsedWithoutPins) {
            return false;
          }
          if (device.pins == null) {
            return true;
          }
          return device.pins.length > 0;
        })
        .map(({ isUsedWithoutPins: _isUsedWithoutPins, ...device }) => device);
    });
  }

  async #getDS18B20Devices(
    model: string,
    address?: string,
    filterUsed: boolean = true,
    subcontrollerId?: number,
  ): Promise<AvailableDevice[]> {
    if (model === Models.DS18B20) {
      const addresses = await DS18B20.getAddressesAsync();
      return addresses
        .filter((candidateAddress) => (address ? candidateAddress === address : true))
        .filter((candidateAddress) => {
          return !filterUsed || !this.#isAddressUsed([Models.DS18B20], candidateAddress, null);
        })
        .map((candidateAddress) => ({
          alias: null,
          address: candidateAddress,
          pins: null,
          subcontrollerId: null,
          externalId: null,
        }));
    }

    const subcontrollers = await this.#subcontrollersRepository.getAllAsync();
    const relevantSubcontrollers = subcontrollerId
      ? subcontrollers.filter((device) => device.id === subcontrollerId)
      : subcontrollers;

    const devices = await Promise.all(
      relevantSubcontrollers.map(async (device) => {
        const addresses = await ESP32_DS18B20.getAddressesAsync(this.#esp32Connections, device.id);
        return addresses
          .filter((candidateAddress) => (address ? candidateAddress === address : true))
          .filter((candidateAddress) => {
            return (
              !filterUsed ||
              !this.#isAddressUsed([Models.ESP32_DS18B20], candidateAddress, device.id)
            );
          })
          .map((candidateAddress) => ({
            alias: device.name,
            address: candidateAddress,
            pins: null,
            subcontrollerId: device.id,
            externalId: null,
          }));
      }),
    );

    return devices.flat();
  }

  async #resolveSubcontrollerIds(
    model: string,
    subcontrollerId?: number,
  ): Promise<Array<number | null>> {
    if (!model.startsWith("ESP32_")) {
      return [null];
    }

    if (subcontrollerId != null) {
      return [subcontrollerId];
    }

    const subcontrollers = await this.#subcontrollersRepository.getAllAsync();
    return subcontrollers.map((device) => device.id);
  }

  #getUsedPins(modelGroup: string[], address: string, subcontrollerId: number | null): string[] {
    return Object.values(this.sensorData)
      .filter((sensor) => modelGroup.includes(sensor.model))
      .filter((sensor) => sensor.address === address)
      .filter((sensor) => (sensor.subcontrollerId ?? null) === subcontrollerId)
      .map((sensor) => sensor.pin)
      .filter((pin): pin is string => pin != null);
  }

  #isAddressUsed(modelGroup: string[], address: string, subcontrollerId: number | null): boolean {
    return Object.values(this.sensorData)
      .filter((sensor) => modelGroup.includes(sensor.model))
      .some(
        (sensor) =>
          sensor.address === address && (sensor.subcontrollerId ?? null) === subcontrollerId,
      );
  }

  #formatReadingForDisplay(data: string): string {
    return parseFloat(data).toFixed(3);
  }
}

class SensorListError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SensorListError";
  }
}

export { SensorList };
