module.exports = {
  apps: [{
    name: 'apiaberta-ev',
    script: 'src/index.js',
    instances: 1,
    exec_mode: 'fork',
    watch: false,
    autorestart: true,
    max_restarts: 10,
    restart_delay: 5000,
    max_memory_restart: '1024M',
    env: {
      NODE_ENV: 'production',
      PORT: 3004,
      MONGO_URI: 'mongodb://localhost:27017/apiaberta-ev',
      GEO_BASE_URL: 'http://localhost:3009/geo',
      NODE_OPTIONS: '--max-old-space-size=768'
    }
  }]
}
