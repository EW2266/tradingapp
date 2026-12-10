import { local } from './localapi.js'

export const api = {
  get: (p) => local('GET', p),
  post: (p, b) => local('POST', p, b ?? {}),
  put: (p, b) => local('PUT', p, b),
  del: (p) => local('DELETE', p),
}

export const money = (v) =>
  v == null ? '–' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
export const pct = (v, d = 1) => (v == null ? '–' : `${(v * 100).toFixed(d)}%`)
export const num = (v, d = 2) => (v == null ? '–' : Number(v).toFixed(d))
export const signed = (v, fmt = money) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v))
