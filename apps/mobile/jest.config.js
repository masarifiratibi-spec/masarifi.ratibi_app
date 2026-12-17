/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  transform: {
    '\\.[jt]sx?$': '<rootDir>/scripts/jest-native-cleanup-transform.cjs'
  },
  modulePaths: ['<rootDir>/node_modules'],
  transformIgnorePatterns: [
    'node_modules/(?!(.pnpm|((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg|expo-router|expo-localization|@tanstack/react-query|zustand|react-hook-form|i18next|@testing-library))'
  ],
  setupFilesAfterEnv: ['<rootDir>/src/test-utils/setup.ts'],
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/'],
  moduleNameMapper: {
    '^@masarifi/transaction-parser$': '<rootDir>/../../packages/transaction-parser',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@app/(.*)$': '<rootDir>/app/$1'
  },
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/test-utils/**'
  ]
};
