import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  // Applied migrations are never edited, so they are not linted.
  globalIgnores(["src/database/migrations/"]),
  js.configs.recommended,
  tseslint.configs.recommended,
);
