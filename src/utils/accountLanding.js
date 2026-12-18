// 登录和账号切换统一使用相同的账号首页。
export function accountLanding(username, fallback) {
  if (username === '3905') return '/customer-debt'
  if (username === '4111' && (fallback === '/' || fallback === '/homepage')) return '/widgets'
  return fallback
}
