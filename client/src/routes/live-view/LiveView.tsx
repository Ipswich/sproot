import { Fragment, useState } from "react";
import { Select, Stack } from "@mantine/core";
import { useLoaderData } from "react-router-dom";
import { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import ImageOrVideoDisplay from "./components/ImageOrVideoDisplay";
import TimelapseDetails from "./components/TimelapseDetails";

const CAMERA_STORAGE_KEY = "sproot-live-view-camera-id";

export default function LiveView() {
  const { cameraSettings } = useLoaderData() as {
    cameraSettings: SDBCameraSettings[];
  };
  const [chosenCameraId, setChosenCameraId] = useState(() =>
    window.localStorage.getItem(CAMERA_STORAGE_KEY),
  );
  const hasMultipleCameras = cameraSettings.length > 1;

  const selectedCamera =
    cameraSettings.find((camera) => camera.id.toString() === chosenCameraId) ??
    cameraSettings[0];

  return (
    <Fragment>
      <Stack>
        {hasMultipleCameras && (
          <Select
            label="Camera"
            value={selectedCamera?.id.toString() ?? null}
            data={cameraSettings.map((camera) => ({
              value: camera.id.toString(),
              label: camera.name,
            }))}
            allowDeselect={false}
            onChange={(value) => {
              if (!value) {
                return;
              }
              setChosenCameraId(value);
              window.localStorage.setItem(CAMERA_STORAGE_KEY, value);
            }}
          />
        )}
        {selectedCamera && (
          <>
            <ImageOrVideoDisplay camera={selectedCamera} />
            <TimelapseDetails key={selectedCamera.id} camera={selectedCamera} />
          </>
        )}
      </Stack>
    </Fragment>
  );
}
