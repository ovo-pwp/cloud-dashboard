// 登录和账号切换统一使用相同的账号首页。
export function accountLanding(username, fallback) {
  if (username && username === import.meta.env.VITE_DEBT_ACCOUNT) return '/customer-debt'
  if (username && username === import.meta.env.VITE_WIDGETS_ACCOUNT && (fallback === '/' || fallback === '/homepage')) return '/widgets'
  return fallback
}
