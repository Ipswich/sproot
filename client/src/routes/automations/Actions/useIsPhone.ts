import { useMediaQuery } from "@mantine/hooks";

/** Whether the window is too narrow for a curve point to fit on one line. */
export default function useIsPhone(): boolean {
  return useMediaQuery("(max-width: 48em)", undefined, {
    getInitialValueInEffect: false,
  });
}
