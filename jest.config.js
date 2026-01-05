export default {
  reporters: [
    'default'
  ],
  testMatch: [
    '**/test/**/*.test.js'
  ],
  transform: {
    '^.+\\.jsx?$': 'babel-jest',
  },
  transformIgnorePatterns: [
    '/node_modules/(?!@garmin/fitsdk)/'
  ],
  testPathIgnorePatterns: [
    '/node_modules/'
  ],
  coverageDirectory: './coverage',
  collectCoverage: true,
  coverageThreshold: {
    global: {
      branches: 0,
      functions: 0,
      lines: 0,
      statements: 0
    }
  },
  verbose: true,
  testTimeout: 30000
};
