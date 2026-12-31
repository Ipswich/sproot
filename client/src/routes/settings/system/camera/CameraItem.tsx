import {
  Accordion,
  Alert,
  Button,
  Group,
  Paper,
  Stack,
  Text,
} from "@mantine/core";
import type { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import { IconDeviceFloppy } from "@tabler/icons-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import ConfirmDeleteButton from "../../../../components/ConfirmDeleteButton";
import RequestErrorAlert from "../../../../components/RequestErrorAlert";
import FormButtons from "../../../../components/FormButtons";
import {
  cameraSettingsQuery,
  clearAllImagesAsync,
  createCameraSettingsAsync,
  deleteCameraSettingsAsync,
  updateCameraSettingsAsync,
} from "../../../../requests/camera";
import { useDeviceMutation } from "../../shared/useDeviceMutation";
import CameraFields from "./CameraFields";
import {
  type CameraValues,
  describeSources,
  newCameraValues,
  toCameraRequest,
  toCameraValues,
  validateCamera,
} from "./cameraForm";
import CameraTests from "./CameraTests";

interface CameraItemProps {
  /** Identifies the section in the accordion. */
  value: string;
  /** The saved camera. Without one, the section adds a camera. */
  camera?: SDBCameraSettings;
  /** The name that a new camera starts with. */
  newName?: string;
  onCreated?: (camera: SDBCameraSettings) => void;
  /** Called when a camera that was never saved is deleted. */
  onDiscard?: () => void;
}

/** The section of one camera, which keeps its unsaved changes to itself. */
export default function CameraItem({
  value,
  camera,
  newName = "",
  onCreated,
  onDiscard,
}: CameraItemProps) {
  const queryClient = useQueryClient();
  const [edits, setEdits] = useState<Partial<CameraValues>>({});
  const values: CameraValues = {
    ...(camera ? toCameraValues(camera) : newCameraValues(newName)),
    ...edits,
  };
  const errors = validateCamera(values);

  const { queryKey } = cameraSettingsQuery;
  const save = useDeviceMutation(queryKey, async () => {
    const settings = toCameraRequest(values);
    if (!camera) {
      return createCameraSettingsAsync(settings);
    }
    await updateCameraSettingsAsync(camera.id, settings);
    return { ...settings, id: camera.id };
  });
  const remove = useDeviceMutation(queryKey, async () => {
    if (camera) {
      await deleteCameraSettingsAsync(camera.id);
    }
  });
  const clearImages = useMutation({
    mutationFn: async () => {
      if (camera) {
        await clearAllImagesAsync(camera.id);
      }
    },
  });

  const handleSaved = (saved: SDBCameraSettings) => {
    queryClient.setQueryData(queryKey, (cameras = []) =>
      camera
        ? cameras.map((other) => (other.id === saved.id ? saved : other))
        : [...cameras, saved],
    );
    setEdits({});
    onCreated?.(saved);
  };

  return (
    <Accordion.Item value={value}>
      <Accordion.Control>
        <Stack gap={2}>
          <Text fw={600}>{values.name || "Unnamed camera"}</Text>
          <Text size="sm" c="dimmed">
            {describeSources(values)}
          </Text>
          <Text size="xs" c={errors.length > 0 ? "yellow.7" : "dimmed"}>
            {[
              camera ? null : "New camera",
              errors.length > 0
                ? `${errors.length} issue${errors.length > 1 ? "s" : ""}`
                : null,
            ]
              .filter(Boolean)
              .join(" • ")}
          </Text>
        </Stack>
      </Accordion.Control>
      <Accordion.Panel>
        <Paper withBorder radius="md" p="lg" shadow="xs">
          <Stack gap="md">
            <FormButtons
              negative={
                <ConfirmDeleteButton
                  buttonProps={{ variant: "light" }}
                  loading={remove.isPending}
                  confirmLabel={
                    camera ? "Delete camera and its images" : "Confirm"
                  }
                  onConfirm={() =>
                    camera ? remove.mutate(undefined) : onDiscard?.()
                  }
                />
              }
              positive={
                <Button
                  leftSection={<IconDeviceFloppy size={16} />}
                  variant="light"
                  loading={save.isPending}
                  disabled={errors.length > 0}
                  onClick={() =>
                    save.mutate(undefined, { onSuccess: handleSaved })
                  }
                >
                  Save
                </Button>
              }
            />
            <RequestErrorAlert
              title="Could not save the camera"
              error={save.error}
            />
            <RequestErrorAlert
              title="Could not delete the camera"
              error={remove.error}
            />
            {save.isSuccess && Object.keys(edits).length === 0 ? (
              <Alert color="green">Camera settings updated.</Alert>
            ) : null}
            {errors.length > 0 ? (
              <Alert color="yellow" title="Fix before saving">
                {errors.join(" ")}
              </Alert>
            ) : null}
            <CameraFields
              values={values}
              onChange={(changes) =>
                setEdits((current) => ({ ...current, ...changes }))
              }
              timelapseActions={
                <>
                  <Group justify="space-between">
                    <Text size="sm" c="dimmed">
                      Timelapse captures are organized independently per camera
                      id.
                    </Text>
                    <ConfirmDeleteButton
                      buttonProps={{ variant: "light" }}
                      disabled={!camera}
                      loading={clearImages.isPending}
                      onConfirm={() => clearImages.mutate()}
                    >
                      Clear Timelapse Images
                    </ConfirmDeleteButton>
                  </Group>
                  <RequestErrorAlert
                    title="Could not clear the images"
                    error={clearImages.error}
                  />
                  {clearImages.isSuccess ? (
                    <Alert color="green">Timelapse images cleared.</Alert>
                  ) : null}
                </>
              }
            />
            <CameraTests values={values} />
          </Stack>
        </Paper>
      </Accordion.Panel>
    </Accordion.Item>
  );
}
