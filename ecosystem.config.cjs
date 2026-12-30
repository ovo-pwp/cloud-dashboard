module.exports = {
  apps: [
    {
      name: 'cloud-dashboard',
      cwd: __dirname,
      script: 'server/index.js',
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      env: { NODE_ENV: 'production', TZ: 'Asia/Shanghai' },
    },
  ],
}
