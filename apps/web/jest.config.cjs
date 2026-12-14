/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: "node",
  testMatch: ["**/*.spec.ts"],
  transform: {
    "^.+\\.[tj]sx?$": [
      "ts-jest",
      {
        tsconfig: {
          allowJs: true,
          module: "CommonJS",
          moduleResolution: "Node10",
        },
      },
    ],
  },
  transformIgnorePatterns: [
    "[\\\\/]node_modules[\\\\/](?!\\.pnpm[\\\\/]|(next-auth|@auth|oauth4webapi|@panva|jose)[\\\\/])",
    "[\\\\/]\\.pnpm[\\\\/](?!(next-auth|@auth\\+core|oauth4webapi|@panva\\+hkdf|jose)@)",
  ],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^@wgms/contracts$": "<rootDir>/../../packages/contracts/src/index.ts",
    "^@wgms/validation$": "<rootDir>/../../packages/validation/src/index.ts",
    "^@wgms/api-client$": "<rootDir>/../../packages/api-client/src/index.ts",
    "^@wgms/ui$": "<rootDir>/../../packages/ui/src/index.ts",
    "^(\\.{1,2}/.*)\\.js$": "$1",
  },
};
