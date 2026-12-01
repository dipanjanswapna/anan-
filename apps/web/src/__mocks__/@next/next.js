module.exports = {
  configs: {
    recommended: {
      files: ["**/*.{ts,tsx}"],
      plugins: {
        "@next/next": { rules: { "no-img-element": "off" } },
        import: {},
        react: {},
        "jsx-a11y": {},
        "@typescript-eslint": {},
      },
      languageOptions: {
        parser: require("@typescript-eslint/parser"),
        parserOptions: { sourceType: "module", ecmaVersion: 2022, requireConfigFile: false, project: "./tsconfig.json" },
        globals: { window: "readonly", document: "readonly", fetch: "readonly", localStorage: "readonly", console: "readonly" },
      },
      rules: { "@next/next/no-img-element": "off" },
      settings: { react: { version: "detect" } },
    },
  },
};
