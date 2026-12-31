import { Button, Card, Group, Stack, Text } from "@mantine/core";
import {
  downloadTimelapse,
  getTimelapseDaysAsync,
} from "../../../requests/camera";
import { TimelapseDay } from "@sproot/common/camera/TimelapseDay";
import { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useState } from "react";
import DateRangePicker from "../../../components/DateRangePicker";
import TimelapsePlayer from "./TimelapsePlayer";

const API_DATE_FORMAT = "YYYY-MM-DD";

export default function TimelapseDetails({
  camera,
}: {
  camera: SDBCameraSettings;
}) {
  const [dateRange, setDateRange] = useState<[Date | null, Date | null]>([
    null,
    null,
  ]);
  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const daysQuery = useQuery({
    queryKey: ["timelapse-days", camera.id],
    queryFn: () => getTimelapseDaysAsync(camera.id),
    enabled: camera.timelapseEnabled,
    refetchInterval: 60000,
  });

  if (!camera.timelapseEnabled) {
    return null;
  }

  const [from, to] = dateRange;
  const range = {
    ...(from && { from: dayjs(from).format(API_DATE_FORMAT) }),
    ...(to && { to: dayjs(to).format(API_DATE_FORMAT) }),
  };
  const days = daysQuery.data?.filter(
    ({ day }) =>
      (!range.from || day >= range.from) && (!range.to || day <= range.to),
  );
  const playableDays = days
    ?.filter(({ video }) => video === "ready")
    .map(({ day }) => day);
  const hasNoVideo = playableDays?.length === 0;
  const canPlay = playableDays !== undefined && playableDays.length > 0;

  const download = (kind: "archive" | "video") => {
    setError(null);
    downloadTimelapse(camera.id, kind, range, setError);
  };

  return (
    <Card withBorder shadow="sm" radius="md">
      <Card.Section inheritPadding py="sm">
        <Group justify="center">
          <Text fw={500}>{camera.name} Timelapse</Text>
        </Group>
      </Card.Section>
      <Card.Section mx="xs" mb="xs">
        <Stack>
          <DateRangePicker
            label="Dates"
            placeholder="All days"
            value={dateRange}
            onChange={setDateRange}
          />
          <Button
            variant="light"
            disabled={!canPlay}
            aria-expanded={canPlay && isPlayerOpen}
            onClick={() => setIsPlayerOpen(!isPlayerOpen)}
          >
            {canPlay && isPlayerOpen ? "Hide Video" : "Watch Video"}
          </Button>
          {canPlay && isPlayerOpen && (
            <TimelapsePlayer cameraId={camera.id} days={playableDays} />
          )}
          <Group grow>
            <Button
              variant="light"
              disabled={hasNoVideo}
              onClick={() => download("video")}
            >
              Download Video
            </Button>
            <Button variant="light" onClick={() => download("archive")}>
              Download Images
            </Button>
          </Group>
          {days && (
            <Text c="dimmed" size="sm">
              {describeVideos(days)}
            </Text>
          )}
          {error && (
            <Text c="red" size="sm" role="alert">
              {error}
            </Text>
          )}
        </Stack>
      </Card.Section>
    </Card>
  );
}

function describeVideos(days: TimelapseDay[]): string {
  if (days.length === 0) {
    return "There are no timelapse images for these dates.";
  }

  const count = (status: TimelapseDay["video"]) =>
    days.filter(({ video }) => video === status).length;
  const parts = [
    `Video ready for ${count("ready")} of ${days.length} ${days.length === 1 ? "day" : "days"}.`,
  ];
  if (count("pending") > 0) {
    parts.push(`${count("pending")} waiting to be generated.`);
  }
  if (count("recording") > 0) {
    parts.push("The current day's video is made once its last image is taken.");
  }
  return parts.join(" ");
}
