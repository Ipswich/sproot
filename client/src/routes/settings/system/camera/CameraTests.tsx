import { Alert, Box, Button, Group, Stack, Text } from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import RequestErrorAlert from "../../../../components/RequestErrorAlert";
import {
  getCameraStreamTestUrl,
  testCameraHealthAsync,
  testCameraLatestImageAsync,
} from "../../../../requests/camera";
import type { CameraValues } from "./cameraForm";

interface Preview {
  kind: "Stream" | "Latest Image";
  src: string;
}

/** Tries out the addresses of a camera, before or after they are saved. */
export default function CameraTests({ values }: { values: CameraValues }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const image = useMutation({
    mutationFn: testCameraLatestImageAsync,
    onSuccess: (src) => setPreview({ kind: "Latest Image", src }),
  });
  const health = useMutation({ mutationFn: testCameraHealthAsync });

  return (
    <Stack gap="xs">
      <Text size="sm" fw={500}>
        Connection Tests
      </Text>
      <Group>
        <Button
          size="xs"
          variant="light"
          disabled={!values.captureUrl.trim()}
          loading={image.isPending}
          onClick={() => image.mutate(values.captureUrl)}
        >
          Test Latest Image
        </Button>
        <Button
          size="xs"
          variant="light"
          disabled={!values.streamUrl.trim()}
          onClick={() =>
            setPreview({
              kind: "Stream",
              src: getCameraStreamTestUrl(values.streamUrl),
            })
          }
        >
          Preview Stream
        </Button>
        <Button
          size="xs"
          variant="light"
          disabled={!values.healthUrl.trim()}
          loading={health.isPending}
          onClick={() => health.mutate(values.healthUrl)}
        >
          Check Health
        </Button>
        {preview ? (
          <Button size="xs" variant="subtle" onClick={() => setPreview(null)}>
            Close Preview
          </Button>
        ) : null}
      </Group>
      <Text size="xs" c="dimmed">
        These tests run through the server so you can verify external camera
        URLs from the same network path used in production.
      </Text>
      <RequestErrorAlert
        title="Could not fetch the image"
        error={image.error}
      />
      <RequestErrorAlert title="Health check failed" error={health.error} />
      {health.data ? (
        <Alert color="green" title="Health endpoint responded">
          {[
            `${health.data.statusCode} ${health.data.statusText}`,
            health.data.contentType,
            health.data.bodyPreview,
          ]
            .filter(Boolean)
            .join(" • ")}
        </Alert>
      ) : null}
      {preview ? (
        <CameraPreview key={preview.src} preview={preview} name={values.name} />
      ) : null}
    </Stack>
  );
}

function CameraPreview({ preview, name }: { preview: Preview; name: string }) {
  const { kind, src } = preview;
  const [failed, setFailed] = useState(false);

  useEffect(
    () => () => {
      if (src.startsWith("blob:")) {
        URL.revokeObjectURL(src);
      }
    },
    [src],
  );

  return (
    <Stack gap="xs">
      <Text size="sm" fw={500}>
        {kind} Preview
      </Text>
      {failed ? (
        <Alert color="red" title="Camera test failed">
          The {kind.toLowerCase()} preview could not be loaded through the
          server.
        </Alert>
      ) : null}
      <Box
        style={{
          overflow: "hidden",
          borderRadius: "var(--mantine-radius-sm)",
          background: "#111",
        }}
      >
        <img
          alt={`${name} test preview`}
          onError={() => setFailed(true)}
          src={src}
          style={{
            display: "block",
            width: "100%",
            maxHeight: 320,
            objectFit: "cover",
          }}
        />
      </Box>
    </Stack>
  );
}
