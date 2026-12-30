<template>
  <el-container class="app-layout" @keydown.esc="dismissMobileMenu">
    <svg class="glass-biz-defs" aria-hidden="true" focusable="false" width="0" height="0">
      <filter id="glass-biz-displacement" x="-15%" y="-45%" width="130%" height="190%" color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.035 0.085" numOctaves="1" seed="8" result="offsets" />
        <feDisplacementMap in="SourceGraphic" in2="offsets" scale="5" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
    <el-aside id="workspace-navigation" :width="asideWidth" class="sidebar" aria-label="主导航"
      :inert="isMobile && !mobileMenuOpen"
      :class="{ 'mobile-open': mobileMenuOpen, narrow: isNarrow }">
      <div class="brand">
        <RouterLink class="brand-link" :to="isAdmin ? '/homepage' : '/customer-debt'" aria-label="应收回款工作台">
          <span class="brand-mark"><el-icon><Money /></el-icon></span>
          <span v-if="!isNarrow" class="brand-title">应收回款工作台</span>
        </RouterLink>
        <button v-if="isMobile" ref="mobileClose" class="mobile-close" type="button"
          aria-label="关闭菜单" @click="dismissMobileMenu"><el-icon><Close /></el-icon></button>
      </div>
      <el-menu router :default-active="$route.path" :collapse="isNarrow"
        :default-openeds="platformRoutes.includes($route.path) ? ['customerplatform'] : []"
        @select="closeMobileMenu">
        <ElMenuItemGroup title="工作台">
          <!-- 2026-12-18 使用者：demo_member（成员）隐藏「工作台首页」 -->
          <el-menu-item v-if="isAdmin" index="/homepage">
            <el-icon><HomeFilled /></el-icon>
            <template #title>工作台首页</template>
          </el-menu-item>
          <el-menu-item index="/detail">
            <el-icon><Document /></el-icon>
            <template #title>明细查询</template>
          </el-menu-item>
          <el-menu-item index="/customer-debt">
            <el-icon><Wallet /></el-icon>
            <template #title>客户欠款总览</template>
          </el-menu-item>
          <el-menu-item index="/collections">
            <el-icon><List /></el-icon>
            <template #title>催款跟进</template>
          </el-menu-item>
        </ElMenuItemGroup>
        <ElMenuItemGroup title="报表与追溯">
          <el-menu-item index="/home">
            <el-icon><DataAnalysis /></el-icon>
            <template #title>数据总览</template>
          </el-menu-item>
          <el-menu-item index="/briefing">
            <el-icon><DataBoard /></el-icon>
            <template #title>回款简报</template>
          </el-menu-item>
          <el-menu-item index="/trace">
            <el-icon><Search /></el-icon>
            <template #title>单号追溯</template>
          </el-menu-item>
          <el-sub-menu index="customerplatform">
            <template #title>
              <el-icon><Collection /></el-icon><span>客户平台未回款</span>
            </template>
            <el-menu-item index="/customer-platform-unpaid">
              <el-icon><DataAnalysis /></el-icon>
              <template #title>平台看板</template>
            </el-menu-item>
            <el-menu-item index="/customer-platform-detail">
              <el-icon><Document /></el-icon>
              <template #title>平台订单明细</template>
            </el-menu-item>
          </el-sub-menu>
        </ElMenuItemGroup>
        <ElMenuItemGroup title="其他业务">
          <!-- 2026-12-18 使用者：demo_member（成员）隐藏「财务小组件」 -->
          <el-menu-item v-if="isAdmin" index="/widgets">
            <el-icon><Grid /></el-icon>
            <template #title>财务小组件</template>
          </el-menu-item>
          <el-menu-item index="/my-performance">
            <el-icon><User /></el-icon>
            <template #title>我的业绩</template>
          </el-menu-item>
          <el-menu-item v-if="isAdmin" index="/system">
            <el-icon><Setting /></el-icon>
            <template #title>系统管理</template>
          </el-menu-item>
        </ElMenuItemGroup>

      </el-menu>
    </el-aside>

    <el-container class="workspace">
      <el-header class="topbar">
        <div class="topbar-title">
          <button v-if="isMobile" ref="mobileTrigger" class="mobile-menu-btn" type="button"
            aria-label="打开菜单" aria-controls="workspace-navigation" :aria-expanded="mobileMenuOpen"
            @click="openMobileMenu"><el-icon><Menu /></el-icon></button>
          <div class="breadcrumb">{{ $route.meta.title }}</div>
        </div>

        <div class="topbar-right">
          <button class="theme-trigger" :title="dark ? '切换浅色模式' : '切换深色模式'"
            :aria-label="dark ? '切换浅色模式' : '切换深色模式'" @click="toggleTheme">
            <el-icon><Sunny v-if="dark" /><Moon v-else /></el-icon>
          </button>
          <!-- 业务类型切换（仅在「未回款/未开票管理看板」下展示） -->
          <el-radio-group
            v-if="['/home', '/detail'].includes($route.path)"
            :model-value="biz.current"
            class="glass-biz glass-segments"
            :class="{ 'is-uninvoiced': biz.current === 'shipped_uninvoiced' }"
            aria-label="业务类型"
            size="small"
            @change="onBizChange"
          >
            <GlassSelection :index="biz.current === 'shipped_uninvoiced' ? 1 : 0" />
            <el-radio-button value="billed_unpaid">已开票</el-radio-button>
            <el-radio-button value="shipped_uninvoiced">未开票</el-radio-button>
          </el-radio-group>

          <el-dropdown v-if="username" trigger="click" popper-class="finance-glass-popover" @command="onCommand">
            <button class="user-trigger" type="button">
              <el-icon><User /></el-icon>
              <span class="account-name">{{ username }}</span>
              <el-tag
                v-if="roleText"
                :type="isAdmin ? 'warning' : 'info'"
                effect="plain"
                size="small"
                class="role-tag"
              >
                {{ roleText }}
              </el-tag>
              <el-icon class="caret"><ArrowDown /></el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item disabled>
                  当前账号：{{ username }}（{{ roleText || '—' }}）
                </el-dropdown-item>
                <el-dropdown-item v-if="isMember" disabled>
                  成员账号：可查看看板、导出 Excel 并改进度反馈，不能同步 / 进系统管理
                </el-dropdown-item>
                <!-- 本机登录过的其他账号：点一下就切过去（免密，但不能提权） -->
                <el-dropdown-item
                  v-for="acc in savedOthers"
                  :key="acc.u"
                  :command="'switch:' + acc.u"
                  divided
                >
                  切换为 {{ acc.u }}{{ roleLabel(acc.r) ? '（' + roleLabel(acc.r) + '）' : '' }}
                </el-dropdown-item>
                <el-dropdown-item command="switch-login" divided>其他账号登录…</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
          <span v-else class="user">未登录</span>
        </div>
      </el-header>

      <el-main class="content">
        <router-view v-slot="{ Component }" :key="biz.current">
          <transition name="page-entry">
            <component :is="Component" />
          </transition>
        </router-view>
      </el-main>
    </el-container>

    <!-- 移动端遮罩层 -->
    <div v-if="mobileMenuOpen" class="mobile-overlay" aria-hidden="true" @click="dismissMobileMenu"></div>
  </el-container>
</template>

<script setup>
import { accountLanding } from '@/utils/accountLanding'
import GlassSelection from '@/components/GlassSelection.vue'
import { ref, computed, onMounted, watch, onUnmounted, nextTick } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMenuItemGroup, ElMessage } from 'element-plus'
import {
  Sunny, Moon, List, DataBoard,
  DataAnalysis,
  Document,
  User,
  Close,
  Collection,
  Wallet,
  Money,
  Setting,
  HomeFilled,
  ArrowDown,
  Grid,
  Menu,
  Search,
} from '@element-plus/icons-vue'
import { useBizStore } from '@/stores/biz'
import { logout, clearAuthToken, getAuthToken, setAuthToken } from '@/api'
import { loadAuth, useAuth, ROLE_LABEL } from '@/composables/useAuth'
import { listSaved, removeAccount } from '@/composables/savedAccounts'

// ------------------------------------------------------------
// 视口分三档，把「网页端」和「手机端」明确分开：
//   ≥1200      完整侧边栏（248px，文字 + 内联展开）
//   768–1199   图标模式（64px，鼠标悬停出子菜单）—— 平板 / 窄窗口仍算网页端
//   <768       手机：侧边栏离屏，汉堡按钮 + 抽屉
// 以前只有「768 以上一律完整、以下一律抽屉」两档，平板竖屏会被当成手机。
// ------------------------------------------------------------
const VIEW_WIDE = 1200
const VIEW_MOBILE = 768

const mobileMenuOpen = ref(false)
const isMobile = ref(window.innerWidth < VIEW_MOBILE)
const isNarrow = ref(!isMobile.value && window.innerWidth < VIEW_WIDE)
const mobileTrigger = ref(null)
const mobileClose = ref(null)
const platformRoutes = ['/customer-platform-unpaid', '/customer-platform-detail']

async function openMobileMenu() {
  mobileMenuOpen.value = true
  await nextTick()
  mobileClose.value?.focus()
}

async function dismissMobileMenu() {
  if (!mobileMenuOpen.value) return
  closeMobileMenu()
  await nextTick()
  mobileTrigger.value?.focus()
}

function closeMobileMenu() {
  mobileMenuOpen.value = false
}

function syncViewport() {
  const w = window.innerWidth
  isMobile.value = w < VIEW_MOBILE
  // 只有「窄，但不是手机」才收成图标模式
  isNarrow.value = !isMobile.value && w < VIEW_WIDE
  // 回到网页端就把手机抽屉关掉，免得它残留成打开状态
  if (!isMobile.value) mobileMenuOpen.value = false
}

window.addEventListener('resize', syncViewport)
onUnmounted(() => {
  window.removeEventListener('resize', syncViewport)
})

/** 侧边栏宽度：图标模式 64px，其余 248px（手机抽屉固定 248px，见样式） */
const asideWidth = computed(() => (isNarrow.value ? '64px' : '248px'))

// 上一次登录用的用户名（切换账号时给登录页预填用，避免同机换人再敲一遍）
const LAST_USER_KEY = 'cloud-dashboard:last-user'

// 角色权限比较：数字越大权限越高。免密切换只能「平级或降权」，不能提权
const ROLE_RANK = { member: 1, admin: 2 }
const roleRank = (r) => ROLE_RANK[r] || 0
const roleLabel = (r) => ROLE_LABEL[r] || ''

const biz = useBizStore()
const dark = ref(document.documentElement.classList.contains('dark'))
function toggleTheme() {
  dark.value = !dark.value
  document.documentElement.classList.toggle('dark', dark.value)
  try { localStorage.setItem('finance:theme', dark.value ? 'dark' : 'light') } catch { /* 存储被禁用 */ }
}
const router = useRouter()
const route = useRoute()
watch(() => route.path, closeMobileMenu)

const { username, role, roleText, isAdmin, isMember, resetAuth } = useAuth()

// 本机登录过的其他账号（下拉里「切换为 xxx」那些）
const savedOthers = ref([])

function onBizChange(val) {
  biz.setBizType(val)
}

async function onCommand(cmd) {
  // 免密切换：command 形如 switch:demo_member
  if (typeof cmd === 'string' && cmd.startsWith('switch:')) {
    const name = cmd.slice('switch:'.length)
    const target = listSaved().find((a) => a.u === name)
    // 正常情况能取到；万一列表被清了就退化成去登录页
    if (target) await switchTo(target)
    else await switchAccount()
    return
  }
  // 已没有独立的「退出登录」：它和下面这项功能完全重合（都会清掉登录态并落到登录页）
  if (cmd === 'switch-login') await switchAccount()
}

/**
 * 切换账号（重新登录）：点一下直接退出当前登录并回到登录页。
 *
 * 登录页会收到 /login?switch=1，据此预填上一个用户名、全选、光标落在用户名框：
 *   直接敲就是换人，不敲就 Tab 到密码给同一个人重登。
 */
async function switchAccount() {
  rememberLastUser(username.value || '')
  try {
    await logout()
  } catch {
    /* 后端不可达也要能切换 */
  }
  clearAuthToken()
  resetAuth()
  router.replace({ path: '/login', query: { switch: '1' } })
}

/** 记下用户名，登录页会读它做预填 */
function rememberLastUser(name) {
  try {
    localStorage.setItem(LAST_USER_KEY, name || '')
  } catch {
    /* 隐私模式忽略 */
  }
}

/** 回登录页并预填某个用户名（免密切换不满足条件时的退路） */
function goLoginAs(name) {
  rememberLastUser(name)
  clearAuthToken()
  resetAuth()
  router.replace({ path: '/login', query: { switch: '1' } })
}

/** 刷新「本机登录过的其他账号」列表（排除当前账号自己） */
function refreshSaved() {
  savedOthers.value = listSaved().filter((a) => a.u && a.u !== username.value)
}

/**
 * 免密切换到另一个账号 —— 点一下就进，但**不允许提权**。
 *
 * 判定用的是「拿目标令牌问 /api/me 得到的结果」，而不是本地缓存的旧角色：
 *   1. 令牌失效（过期 / 改过密码 / 后端换密钥）→ 摘掉这条记录，回登录页
 *   2. 目标角色权限高于当前账号（成员→管理员）→ 回登录页输密码
 *   3. 平级或降权（管理员→成员）→ 直接切过去
 * 第 2 条是使用者 2026-09-23 明确要求的规则：能一键，但不能一键拿到管理员权限。
 */
async function switchTo(target) {
  const prevRole = role.value
  setAuthToken(target.t)
  resetAuth()
  await loadAuth()

  // loadAuth 之后 username / role 就是「这个令牌在后端眼里的真实身份」
  if (!username.value) {
    removeAccount(target.u)
    refreshSaved()
    goLoginAs(target.u)
    ElMessage.warning(`${target.u} 的登录已失效，请重新输入密码`)
    return
  }

  if (roleRank(role.value) > roleRank(prevRole)) {
    goLoginAs(target.u)
    ElMessage.info(`切换到${roleLabel(role.value) || '该'}账号需要输入密码`)
    return
  }

  refreshSaved()
  ElMessage.success(`已切换为 ${username.value}`)
  // 与登录页保持一致：成员落到「我的业绩」，其余回首页
  router.replace(accountLanding(username.value, role.value === 'member' ? '/my-performance' : '/'))
}

// 路由守卫把「角色不够」的访问弹回首页时会带上 denied，这里给出明确原因，
// 否则用户只会看到自己莫名其妙回到了首页
watch(
  () => route.query.denied,
  (v) => {
    if (!v) return
    ElMessage.warning(`「${v}」仅管理员可访问，已返回首页`)
    router.replace({ path: route.path })
  },
  { immediate: true }
)

onMounted(async () => {
  // 首屏先按当前窗口宽度定档（宽 / 图标模式 / 手机抽屉）
  syncViewport()
  biz.loadBizTypes()
  // 拉一次 /api/me 填充账号与角色：顶栏显示、菜单显隐（系统管理）、
  // 导出 / 改备注的权限判断全靠它，少这一次调用整站的权限判断就全是空的
  await loadAuth()
  // 知道当前是谁之后，才能把「本机登录过的其他账号」里自己那条排除掉
  refreshSaved()
})

// 账号一变（登录 / 切换 / 退出）就刷新可切换列表
watch(username, refreshSaved)
</script>

<style scoped>
.app-layout { height: 100vh; height: 100dvh; position: relative; }
.workspace { min-width: 0; flex-direction: column; }
.sidebar {
  color: #dce9ec;
  background: #102935;
  border-right: 1px solid #1c3b48;
  overflow: auto;
}
.brand { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 66px; padding: 12px 15px; border-bottom: 1px solid #2d4652; }
.brand-link { display: flex; align-items: center; gap: 9px; color: #fff; text-decoration: none; min-width: 0; }
.brand-mark { display: grid; place-items: center; width: 32px; height: 32px; color: #eafffa; background: #216864; border-radius: 8px; flex: none; }
.brand-title { font-weight: 650; font-size: 15px; }
.sidebar.narrow .brand { justify-content: center; padding-inline: 0; }
.sidebar :deep(.el-menu) {
  --el-menu-bg-color: #102935;
  --el-menu-text-color: #d0e0e6;
  --el-menu-active-color: #fff;
  --el-menu-hover-bg-color: #20404d;
  --el-menu-base-level-padding: 12px;
  --el-menu-level-padding: 12px;
  border: 0;
}
.sidebar > :deep(.el-menu) { width: auto; padding: 6px 8px 12px; }
.sidebar :deep(.el-menu-item-group__title) { padding: 11px 12px 6px; color: #9eb7c2; font-size: 11px; }
.sidebar :deep(.el-menu-item), .sidebar :deep(.el-sub-menu__title) { height: 38px; line-height: 38px; border-radius: 7px; margin-bottom: 3px; }
.sidebar :deep(.el-menu-item), .sidebar :deep(.el-sub-menu__title) {
  transition: background-color 160ms ease, box-shadow 160ms ease, transform 160ms ease;
}
.sidebar :deep(.el-menu-item.is-active) {
  background: linear-gradient(105deg, #2d6269, #214852);
  box-shadow: inset 3px 0 #82d5c6, inset 0 1px 0 #ffffff22;
  font-weight: 600;
}
.sidebar :deep(.el-menu-item:focus-visible), .sidebar :deep(.el-sub-menu__title:focus-visible) {
  outline: 2px solid #a4e5dc;
  outline-offset: -2px;
}
@media (hover: hover) and (pointer: fine) {
  .sidebar :deep(.el-menu-item:not(.is-active):hover), .sidebar :deep(.el-sub-menu__title:hover) {
    box-shadow: inset 0 1px 0 #ffffff20;
  }
  .sidebar :deep(.el-menu-item:active), .sidebar :deep(.el-sub-menu__title:active) { transform: scale(.985); }
}
.sidebar :deep(.el-menu-item .el-icon), .sidebar :deep(.el-sub-menu__title .el-icon) { margin-right: 9px; }
.sidebar.narrow :deep(.el-menu-item-group__title) { padding: 0; height: 0; overflow: hidden; }
.sidebar.narrow :deep(.el-menu-item-group + .el-menu-item-group) { margin-top: 10px; padding-top: 8px; border-top: 1px solid #2d4652; }
.sidebar.narrow :deep(.el-menu-item > .el-menu-tooltip__trigger), .sidebar.narrow :deep(.el-sub-menu__title) { justify-content: center; padding-inline: 0; }
.sidebar.narrow :deep(.el-menu-item .el-icon), .sidebar.narrow :deep(.el-sub-menu__title .el-icon) { margin-right: 0; }
.topbar { --el-header-height: 58px; display: flex; align-items: center; justify-content: space-between; gap: 12px; background: #fff; border-bottom: 1px solid #dce5e9; padding-inline: 22px; }
.topbar-title, .topbar-right, .user-trigger { display: flex; align-items: center; min-width: 0; }
.topbar-title { gap: 8px; }
.breadcrumb { font-size: 15px; color: #243b49; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.topbar-right { gap: 10px; flex-shrink: 0; }
.theme-trigger {
  display: grid; place-items: center; width: 28px; height: 28px; padding: 0;
  color: #42636d; border: 0; border-radius: 7px; background: transparent;
  font-size: 16px; cursor: pointer;
}
.theme-trigger:hover { background: #e5f2f1; }
@media (prefers-reduced-motion: no-preference) {
  .page-entry-enter-active { transition: opacity 140ms ease-out; }
  .page-entry-enter-from { opacity: .5; }
}
.user-trigger, .mobile-menu-btn, .mobile-close { border: 1px solid transparent; border-radius: 7px; background: transparent; color: inherit; cursor: pointer; }
.user-trigger { gap: 6px; color: #355360; padding: 4px 6px; }
.user-trigger:hover, .mobile-menu-btn:hover { background: #eaf2f4; }
.account-name { max-width: 14ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.caret { font-size: 11px; }
.content { min-width: 0; background: #f1f5f6; padding: clamp(12px, 1.5vw, 24px); }
.content :deep(.el-table td.el-table__cell) { transition: none; }
.mobile-menu-btn, .mobile-close { display: grid; place-items: center; width: 34px; height: 34px; flex: none; }
.mobile-close { color: #fff; }
.mobile-close:hover { background: #20404d; }
.mobile-overlay { position: fixed; inset: 0; background: rgba(10, 30, 41, 0.48); z-index: 999; }
@media (max-width: 767px) {
  .sidebar { position: fixed; inset: 0 auto 0 0; z-index: 1001; transform: translateX(-100%); transition: transform 180ms ease; }
  .sidebar.mobile-open { transform: translateX(0); }
  .topbar { gap: 4px; padding-inline: 8px; }
  .topbar-right { gap: 4px; }
  .breadcrumb { font-size: 13px; }
  .account-name { max-width: 6ch; }
  .role-tag { display: none; }
  .content { padding: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .sidebar, .sidebar :deep(.el-menu-item), .sidebar :deep(.el-sub-menu__title) { transition: none; }
  .sidebar :deep(.el-menu-item:active), .sidebar :deep(.el-sub-menu__title:active) { transform: none; }
}
</style>
