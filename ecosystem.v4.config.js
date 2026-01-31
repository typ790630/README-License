module.exports = {
  apps: [
    {
      name: 'AEGIS-Backend-V4',
      script: 'src/backend/index.js',
      args: '--expose-gc',
      env: {
        NODE_ENV: 'production',
        AEGIS_V4_ENABLED: 'true',
        AEGIS_V4_MODE: 'shadow' // Default to shadow for safety
      },
      env_canary: {
        AEGIS_V4_MODE: 'canary'
      },
      env_full: {
        AEGIS_V4_MODE: 'full'
      },
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      error_file: 'logs/aegis-v4-error.log',
      out_file: 'logs/aegis-v4-out.log',
      combine_logs: true
    },
    {
      name: 'AEGIS-API-V4',
      script: 'src/api/index.js',
      env: {
        NODE_ENV: 'production',
        PORT: 3000
      },
      instances: 1,
      autorestart: true,
      watch: false
    }
  ]
};
