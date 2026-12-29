import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './app/router'
import './design/base.css'
import './design/compact.css'
import { applyTheme } from './app/theme'

applyTheme()

const app = createApp(App).use(createPinia()).use(router)

router.isReady()
  .then(() => app.mount('#app'))
  .catch(error => {
    console.error('Unable to load the initial page', error)
    window.dispatchEvent(new Event('app-startup-error'))
  })
