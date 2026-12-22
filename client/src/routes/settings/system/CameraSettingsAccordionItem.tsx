import {
  Accordion,
  Alert,
  Box,
  Button,
  Group,
  Stack,
  Text,
} from "@mantine/core";
import { IconPlus, IconVideo } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import PageLoadingOverlay from "../../../components/PageLoadingOverlay";
import RequestErrorAlert from "../../../components/RequestErrorAlert";
import { cameraSettingsQuery } from "../../../requests/camera";
import { useSolarLunarTimes } from "../../common/useSolarLunarTimes";
import CameraItem from "./camera/CameraItem";
import SettingsAccordionItem from "./SettingsAccordionItem";

const savedKey = (id: number) => `camera-${id}`;

export default function CameraSettingsAccordionItem() {
  const {
    data: cameras = [],
    isLoading,
    error,
  } = useQuery(cameraSettingsQuery);
  const hasSolarLunarTimes = useSolarLunarTimes() !== null;
  /** The cameras that are not saved yet. */
  const [added, setAdded] = useState<{ key: string; name: string }[]>([]);
  const [expanded, setExpanded] = useState<string[]>([]);

  const add = () => {
    const key = crypto.randomUUID?.() ?? `new-${Date.now()}`;
    const name = `Camera ${cameras.length + added.length + 1}`;
    setAdded([...added, { key, name }]);
    setExpanded([...expanded, key]);
  };

  /** Removes a camera that is not saved, and opens the section that takes its place. */
  const drop = (key: string, replacement: string[] = []) => {
    setAdded((current) => current.filter((camera) => camera.key !== key));
    setExpanded((current) => [
      ...current.filter((other) => other !== key),
      ...replacement,
    ]);
  };

  return (
    <SettingsAccordionItem
      value="camera-settings"
      title="Camera Settings"
      icon={<IconVideo />}
    >
      <Box pos="relative">
        {isLoading ? <PageLoadingOverlay /> : null}
        <Stack gap="lg">
          <Group justify="space-between">
            <div>
              <Text fw={600}>External Cameras</Text>
              <Text size="sm" c="dimmed">
                Configure camera, stream, health, and per-camera timelapse
                settings.
              </Text>
            </div>
            <Button
              leftSection={<IconPlus size={16} />}
              variant="light"
              onClick={add}
            >
              Add Camera
            </Button>
          </Group>
          <RequestErrorAlert title="Could not load the cameras" error={error} />
          {hasSolarLunarTimes ? null : (
            <Alert color="yellow" title="Dynamic time points are unavailable">
              Set latitude and longitude in Application Settings to unlock solar
              and lunar timelapse windows.
            </Alert>
          )}
          <Accordion
            multiple
            variant="separated"
            value={expanded}
            onChange={setExpanded}
          >
            {cameras.map((camera) => (
              <CameraItem
                key={camera.id}
                value={savedKey(camera.id)}
                camera={camera}
              />
            ))}
            {added.map(({ key, name }) => (
              <CameraItem
                key={key}
                value={key}
                newName={name}
                onCreated={({ id }) => drop(key, [savedKey(id)])}
                onDiscard={() => drop(key)}
              />
            ))}
          </Accordion>
        </Stack>
      </Box>
    </SettingsAccordionItem>
  );
}
