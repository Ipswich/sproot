import { ActionIcon, Group, Stack, Text } from "@mantine/core";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import dayjs from "dayjs";
import { useState } from "react";
import { getTimelapseDayVideoUrl } from "../../../requests/camera";

const MAX_HEIGHT = 360;

/** Plays the videos of the given days, which must not be empty, one after another. */
export default function TimelapsePlayer({
  cameraId,
  days,
}: {
  cameraId: number;
  days: string[];
}) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [failedDay, setFailedDay] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState(16 / 9);

  const index = selectedDay ? Math.max(0, days.indexOf(selectedDay)) : 0;
  const day = days[index]!;
  const previousDay = days[index - 1];
  const nextDay = days[index + 1];
  const dayName = dayjs(day).format("D MMMM YYYY");

  const play = (nextSelectedDay: string) => {
    setFailedDay(null);
    setSelectedDay(nextSelectedDay);
  };

  return (
    <Stack gap="xs">
      <video
        aria-label={`Timelapse of ${dayName}`}
        src={getTimelapseDayVideoUrl(cameraId, day)}
        controls
        autoPlay
        muted
        playsInline
        style={{
          display: "block",
          width: "100%",
          maxHeight: MAX_HEIGHT,
          aspectRatio,
          background: "#111",
          borderRadius: "var(--mantine-radius-sm)",
        }}
        onLoadedMetadata={({ currentTarget: video }) => {
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            setAspectRatio(video.videoWidth / video.videoHeight);
          }
        }}
        onRateChange={({ currentTarget: video }) => {
          // Loading the next day's video resets the speed to the default.
          video.defaultPlaybackRate = video.playbackRate;
        }}
        onEnded={() => {
          if (nextDay) {
            play(nextDay);
          }
        }}
        onError={() => setFailedDay(day)}
      />
      <Group justify="space-between" wrap="nowrap">
        <ActionIcon
          aria-label="Previous day"
          variant="light"
          disabled={!previousDay}
          onClick={() => previousDay && play(previousDay)}
        >
          <IconChevronLeft size={16} />
        </ActionIcon>
        <Text size="sm" ta="center">
          {dayName}
          {days.length > 1 && ` (${index + 1} of ${days.length})`}
        </Text>
        <ActionIcon
          aria-label="Next day"
          variant="light"
          disabled={!nextDay}
          onClick={() => nextDay && play(nextDay)}
        >
          <IconChevronRight size={16} />
        </ActionIcon>
      </Group>
      {failedDay === day && (
        <Text c="red" size="sm" role="alert">
          Could not play the video for {dayName}.
        </Text>
      )}
    </Stack>
  );
}
