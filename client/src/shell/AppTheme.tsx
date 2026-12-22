import type { ReactNode } from "react";
import {
  MantineProvider,
  createTheme,
  localStorageColorSchemeManager,
} from "@mantine/core";
// All packages except `@mantine/hooks` require styles imports
import "@mantine/core/styles.css";
import "@mantine/dates/styles.css";

const colorSchemeManager = localStorageColorSchemeManager({
  key: "sproot-color-scheme",
});

// The font size prevents zoom on IOS when interacting with form elements.
const theme = createTheme({
  defaultRadius: "md",
  components: {
    Input: {
      defaultProps: {
        autoComplete: "off",
      },
      styles: {
        input: {
          fontSize: "16px",
        },
      },
    },
    TextInput: {
      defaultProps: {
        autoComplete: "off",
      },
    },
    Textarea: {
      defaultProps: {
        autoComplete: "off",
      },
    },
    NumberInput: {
      defaultProps: {
        autoComplete: "off",
      },
    },
    Select: {
      defaultProps: {
        autoComplete: "off",
        comboboxProps: { withinPortal: false },
      },
    },
    ColorInput: {
      defaultProps: {
        autoComplete: "off",
        popoverProps: { withinPortal: false },
      },
    },
  },
});

export default function AppTheme({ children }: { children: ReactNode }) {
  return (
    <MantineProvider
      theme={theme}
      colorSchemeManager={colorSchemeManager}
      defaultColorScheme="light"
    >
      {children}
    </MantineProvider>
  );
}
