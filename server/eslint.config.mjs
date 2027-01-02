import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  // Applied migrations are never edited, so they are not linted.
  globalIgnores(["src/database/migrations/"]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // Names starting with an underscore mark values that are unused on purpose.
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  {
    files: ["src/**/*.ts"],
    ignores: ["src/database/**", "src/test/RowTypes.spec.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/database/Rows"],
              message: "Row types are for repositories. Use the type that the repository returns.",
            },
          ],
        },
      ],
    },
  },
);
