import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { localOAuth } from './server/oauth.mjs'

export default defineConfig(({mode})=>({
  plugins:[localOAuth(),react(),tailwind()],
  server:{port:5173,strictPort:true,fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/suunto_sync/**',...(mode==='test'?[]:['**/server/**'])]}}
}))
