import type { Api } from './shared/types'

declare global {
  /** 打包时写入的版本号 */
  const __APP_VERSION__: string
  interface Window {
    giftlane: Api
  }
}
declare module '@fontsource-variable/unbounded'
declare module '@fontsource-variable/noto-sans-sc'
