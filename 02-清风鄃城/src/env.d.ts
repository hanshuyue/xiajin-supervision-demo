/// <reference types="vite/client" />

declare const __LLM_MODEL__: string
declare const __LLM_ENABLED__: boolean
declare const __SERVER_SESSION__: boolean

interface ImportMetaEnv {
  readonly VITE_AMAP_KEY?: string
  readonly VITE_AMAP_SECURITY_CODE?: string
}

interface Window {
  _AMapSecurityConfig?: {
    securityJsCode?: string
    serviceHost?: string
  }
  AMap?: any
}
