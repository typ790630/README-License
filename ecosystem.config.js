module.exports = {
  apps: [
    {
      name: "AEGIS-Backend",
      script: "./src/index.js",
      instances: 1,
      exec_mode: "fork",
      watch: false,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: "production",
        PORT: 3001,
        AUTO_TRADING_ENABLED: "true"
      },
      error_file: "logs/backend-error.log",
      out_file: "logs/backend-out.log",
      merge_logs: true
    },
    {
      name: "AEGIS-V4-Worker",
      script: "./scripts/v4_smoke_test.js", // Placeholder for isolated V4 tasks if needed
      instances: 1,
      exec_mode: "fork",
      watch: false,
      env: {
        NODE_ENV: "production"
      },
      error_file: "logs/v4-error.log",
      out_file: "logs/v4-out.log",
      autorestart: false // Only runs once or as needed
    }
  ]
};
