import next from "eslint-config-next";

const config = [
  ...next,
  { ignores: [".next/**", "src/generated/**", "node_modules/**", "uploads-dev/**", "qa-artifacts/**"] },
];
export default config;
