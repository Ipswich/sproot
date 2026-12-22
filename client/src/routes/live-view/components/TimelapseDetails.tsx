import { Button, Card, Group, Stack, Text } from "@mantine/core";
import {
  downloadTimelapse,
  getTimelapseDaysAsync,
} from "@sproot/sproot-client/src/requests/requests_v2";
import { TimelapseDay } from "@sproot/common/camera/TimelapseDay";
import { SDBCameraSettings } from "@sproot/database/SDBCameraSettings";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useState } from "react";
import PopoverDatePickerInput from "../../../components/PopoverDatePickerInput";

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
  const hasNoVideo = days?.every(({ video }) => video !== "ready") ?? false;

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
          <PopoverDatePickerInput
            label="Dates"
            placeholder="All days"
            value={dateRange}
            onChange={setDateRange}
            allowSingleDateInRange
            clearable
          />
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
