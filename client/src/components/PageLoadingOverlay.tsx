import { LoadingOverlay } from "@mantine/core";

/** Covers its surroundings while their data loads. */
export default function PageLoadingOverlay() {
  return (
    <LoadingOverlay
      style={{ height: "100%", pointerEvents: "none" }}
      visible
      zIndex={90}
      overlayProps={{
        backgroundOpacity: 0.92,
        color: "var(--mantine-color-body)",
      }}
      loaderProps={{ color: "teal", type: "bars", size: "lg" }}
    />
  );
}
