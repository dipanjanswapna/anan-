const reactPlugin = require("eslint-plugin-react");
const jsxA11yPlugin = require("eslint-plugin-jsx-a11y");
const nextPlugin = require("@next/eslint-plugin-next");
const tsParser = require("@typescript-eslint/parser");

module.exports = [
  // Next.js detects its ESLint plugin by resolving the config file itself.
  { files: ["eslint.config.js"], plugins: { "@next/next": nextPlugin } },
  {
    files: ["**/*.{ts,tsx}"],
    plugins: { react: reactPlugin, "jsx-a11y": jsxA11yPlugin, "@next/next": nextPlugin },
    languageOptions: {
      parser: tsParser,
      parserOptions: { sourceType: "module", ecmaVersion: 2022, requireConfigFile: false, project: "./tsconfig.json" },
      globals: { window: "readonly", document: "readonly", fetch: "readonly", localStorage: "readonly", console: "readonly" },
    },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      "react/react-in-jsx-scope": "off",
      "react/prop-types": "off",
      "react/jsx-no-target-blank": "off",
      "react/no-unknown-property": "off",
      "jsx-a11y/alt-text": ["warn", { elements: ["img"], img: ["Image"] }],
      "jsx-a11y/aria-props": "warn",
      "jsx-a11y/aria-proptypes": "warn",
      "jsx-a11y/aria-unsupported-elements": "warn",
      "jsx-a11y/role-has-required-aria-props": "warn",
      "jsx-a11y/role-supports-aria-props": "warn",
    },
  },
  { ignores: ["**/node_modules/**", "**/dist/**", "**/cypress/**"] },
];
