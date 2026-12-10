// AI assistant: explains tickets, research results and concepts using the user's own API key.
// The key is stored only on this device and sent only to the provider the user picked.
import Anthropic from '@anthropic-ai/sdk'

export const PROVIDERS = {
  gemini: { label: 'Google Gemini', model: 'gemini-3.6-flash', keyUrl: 'https://aistudio.google.com/apikey' },
  deepseek: { label: 'DeepSeek', model: 'deepseek-flash', base: 'https://api.deepseek.com', keyUrl: 'https://platform.deepseek.com/api_keys' },
  openai: { label: 'OpenAI', model: 'gpt-5.4-mini', base: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys' },
  anthropic: { label: 'Anthropic Claude', model: 'claude-opus-5-5', keyUrl: 'https://platform.claude.com/settings/keys' },
  custom: { label: 'Other (OpenAI-compatible)', model: '', base: '', keyUrl: '' },
}

export const SYSTEM_PROMPT = `You are the assistant inside "Paper Trader", an educational paper-trading app for a beginner.
The app backtests four textbook strategies (time-series momentum, mean reversion, channel breakout, cointegrated pairs),
keeps only those that pass walk-forward out-of-sample testing, a luck test (permutation test with Benjamini-Hochberg
correction plus deflated Sharpe) and a cost test, then proposes paper trades sized with a GARCH stop-loss, a Monte Carlo
rehearsal, quarter-Kelly and a VaR check. Every trade is simulated; no real money is involved.

Explain things in plain, friendly English with short paragraphs and concrete numbers from the data you're given.
Be honest: backtests are history, not promises, and simple strategies like these rarely beat the market after costs.
Never tell the user to put real money into a trade, and never promise returns. If asked what to do, explain the
trade-offs and say the decision is theirs. If the data you were given doesn't answer the question, say so.`

const loadSettings = () => JSON.parse(localStorage.getItem('ai') || '{}')
export const aiSettings = () => {
  const s = loadSettings(), p = PROVIDERS[s.provider] || null
  return { provider: s.provider || '', apiKey: s.apiKey || '', model: s.model || p?.model || '', baseUrl: s.baseUrl || p?.base || '' }
}
export const saveAiSettings = (s) => localStorage.setItem('ai', JSON.stringify(s))
export const aiReady = () => { const s = aiSettings(); return !!(s.provider && s.apiKey && s.model && (s.provider !== 'custom' || s.baseUrl)) }

async function http(url, headers, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j?.error?.message || j?.message || `${r.status} ${r.statusText}`)
  return j
}

// messages: [{role: 'user'|'assistant', content: string}]
export async function chat(messages) {
  const s = aiSettings()
  if (!aiReady()) throw new Error('Add an AI provider and API key in Settings first.')
  if (s.provider === 'gemini') {
    const j = await http(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(s.model)}:generateContent`,
      { 'x-goog-api-key': s.apiKey },
      { systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })) })
    const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('')
    if (!text) throw new Error(j.promptFeedback?.blockReason ? `Gemini blocked the reply (${j.promptFeedback.blockReason}).` : 'Gemini returned no text.')
    return text
  }
  if (s.provider === 'anthropic') {
    const client = new Anthropic({ apiKey: s.apiKey, dangerouslyAllowBrowser: true })
    const msg = await client.beta.messages.create({
      model: s.model, max_tokens: 16000, system: SYSTEM_PROMPT, messages,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    })
    if (msg.stop_reason === 'refusal') throw new Error('Claude declined to answer this one.')
    return msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('')
  }
  // OpenAI-compatible: DeepSeek, OpenAI, or a custom endpoint (OpenRouter, Groq, a local server, ...)
  const base = s.baseUrl.replace(/\/+$/, '')
  const j = await http(`${base}/chat/completions`, { Authorization: `Bearer ${s.apiKey}` },
    { model: s.model, messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages] })
  const text = j.choices?.[0]?.message?.content
  if (!text) throw new Error('The AI returned no text.')
  return text
}

// Compact JSON context for a ticket / research result / account, so prompts stay small.
export function contextFor(kind, obj) {
  const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (['oos_curve', 'oos_inpos_returns', 'source'].includes(k) ? undefined : v)))
  return `Here is the ${kind} from the app, as JSON:\n\`\`\`json\n${JSON.stringify(strip(obj), null, 1)}\n\`\`\``
}
