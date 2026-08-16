import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    fails: "src/fails.ts",
  },
  format: "esm",
  platform: "browser",
  target: "es2022",
  fixedExtension: false,
  dts: true,
  sourcemap: true,
  clean: true,
  deps: {
    neverBundle: ["react", "react/jsx-runtime", "@fails-components/webtransport"],
  },
});
