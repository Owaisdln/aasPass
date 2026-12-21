import js from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", ".expo"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: [
      "app/**/*.{ts,tsx}",
      "src/native/**/*.{ts,tsx}",
      "src/features/vendor/api/**/*.ts",
      "src/features/vendor/model.ts",
      "src/features/vendor/rules.ts",
      "src/features/vendor/demo-data.ts",
      "src/features/vendor/session.ts",
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  eslintPluginPrettier,
);
