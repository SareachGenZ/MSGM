/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/src/**/*.spec.ts"],
  moduleNameMapper: {
    "^@wgms/observability$": "<rootDir>/../../packages/observability/src/index.ts",
    "^@wgms/authz$": "<rootDir>/../../packages/authz/src/index.ts",
    "^@wgms/contracts$": "<rootDir>/../../packages/contracts/src/index.ts",
    "^@wgms/validation$": "<rootDir>/../../packages/validation/src/index.ts",
    "^(\\.{1,2}/.*)\\.js$": "$1",
  },
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        tsconfig: {
          module: "CommonJS",
          moduleResolution: "Node10",
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
        },
      },
    ],
  },
};
