<template>
  <div class="login-page">
    <section class="login-shell">
      <div class="brand-panel">
        <div class="brand-mark">票</div>
        <h1>账务辅助</h1>
        <p>发票管理系统</p>
      </div>

      <el-form class="login-form" :model="form" label-position="top" @submit.prevent="handleLogin">
        <div class="form-head">
          <h2>登录</h2>
          <span>默认账号 admin</span>
        </div>

        <el-form-item label="用户名">
          <el-input
            v-model.trim="form.username"
            :prefix-icon="User"
            autocomplete="username"
            size="large"
          />
        </el-form-item>

        <el-form-item label="密码">
          <el-input
            v-model="form.password"
            :prefix-icon="Lock"
            autocomplete="current-password"
            show-password
            size="large"
            type="password"
            @keyup.enter="handleLogin"
          />
        </el-form-item>

        <el-button
          class="login-button"
          type="primary"
          size="large"
          :icon="Right"
          :loading="loading"
          @click="handleLogin"
        >
          登录
        </el-button>
      </el-form>
    </section>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Lock, Right, User } from '@element-plus/icons-vue'
import { LOCAL_ADMIN_USERNAME, loginLocalAdmin } from '@/utils/localAuth'

const route = useRoute()
const router = useRouter()
const loading = ref(false)

const form = reactive({
  username: LOCAL_ADMIN_USERNAME,
  password: '',
})

async function handleLogin() {
  if (loading.value) return
  loading.value = true
  try {
    if (!loginLocalAdmin(form.username, form.password)) {
      ElMessage.error('用户名或密码错误')
      return
    }

    ElMessage.success('登录成功')
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/reimbursement/invoice'
    await router.replace(redirect)
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.login-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  background:
    linear-gradient(135deg, rgba(21, 101, 192, 0.08), rgba(0, 150, 136, 0.08)),
    #f3f6fb;
  box-sizing: border-box;
}

.login-shell {
  width: min(860px, 100%);
  min-height: 420px;
  display: grid;
  grid-template-columns: minmax(260px, 0.85fr) minmax(320px, 1fr);
  overflow: hidden;
  background: #ffffff;
  border: 1px solid #dfe6f1;
  border-radius: 8px;
  box-shadow: 0 18px 45px rgba(31, 45, 61, 0.14);
}

.brand-panel {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 48px;
  color: #ffffff;
  background: linear-gradient(150deg, #174ea6 0%, #0f766e 100%);
}

.brand-mark {
  width: 64px;
  height: 64px;
  display: grid;
  place-items: center;
  margin-bottom: 22px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.16);
  border: 1px solid rgba(255, 255, 255, 0.28);
  font-size: 30px;
  font-weight: 700;
}

.brand-panel h1,
.login-form h2 {
  margin: 0;
  letter-spacing: 0;
}

.brand-panel h1 {
  font-size: 32px;
  font-weight: 700;
}

.brand-panel p {
  margin: 12px 0 0;
  font-size: 16px;
  opacity: 0.88;
}

.login-form {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 48px;
}

.form-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 16px;
  margin-bottom: 26px;
}

.form-head h2 {
  font-size: 24px;
  font-weight: 700;
  color: #1f2d3d;
}

.form-head span {
  color: #7a8797;
  font-size: 13px;
  white-space: nowrap;
}

.login-button {
  width: 100%;
  margin-top: 8px;
}

@media (max-width: 720px) {
  .login-page {
    padding: 20px;
    align-items: stretch;
  }

  .login-shell {
    grid-template-columns: 1fr;
  }

  .brand-panel,
  .login-form {
    padding: 28px;
  }

  .brand-panel {
    min-height: 180px;
  }
}
</style>
