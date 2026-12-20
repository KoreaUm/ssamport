// 생기부 문장 "싸게 만들기": Gemini·Claude의 배치 API(일반 요청의 약 절반 가격, 대신 몇 분~최대 24시간 걸림).
// 이 파일은 요청 본문을 만들고 응답을 읽는 일만 한다. 실제 네트워크 호출은 main.js가 한다.
'use strict';

const { claudeParams, emptyAnswerReason } = require('./claude_models');

const PROVIDERS = ['gemini', 'claude'];
const GEMINI_HOST = 'https://generativelanguage.googleapis.com/v1beta';
const CLAUDE_HOST = 'https://api.anthropic.com/v1';

// items: [{ cid, system, user }] → { url, body }
function buildCreate(provider, model, items, displayName) {
  if (provider === 'gemini') {
    const generationConfig = { maxOutputTokens: 2048, responseMimeType: 'application/json' };
    if (/^gemini-2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    return {
      url: `${GEMINI_HOST}/models/${model}:batchGenerateContent`,
      body: {
        batch: {
          displayName: String(displayName || 'record-draft').slice(0, 100),
          inputConfig: {
            requests: {
              requests: items.map(it => ({
                request: {
                  contents: [{ role: 'user', parts: [{ text: it.user }] }],
                  systemInstruction: { parts: [{ text: it.system }] },
                  generationConfig
                },
                metadata: { key: it.cid }
              }))
            }
          }
        }
      }
    };
  }
  if (provider === 'claude') {
    return {
      url: `${CLAUDE_HOST}/messages/batches`,
      body: {
        requests: items.map(it => ({
          custom_id: it.cid,
          params: { ...claudeParams(model, 1600), system: it.system, messages: [{ role: 'user', content: it.user }] }
        }))
      }
    };
  }
  throw new Error('배치는 Gemini와 Claude만 지원합니다.');
}

function headers(provider, apiKey) {
  return provider === 'gemini'
    ? { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }
    : { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
}

// 공급자가 돌려준 오류를 선생님이 알아들을 말로 바꾼다.
function errorMessage(provider, json, statusCode) {
  const err = (json && json.error) || {};
  const msg = String(err.message || (typeof err === 'string' ? err : '') || '');
  const type = String(err.type || err.status || '');
  if (/spending cap|spend cap/i.test(msg)) return 'Gemini 월 지출 한도에 도달했습니다. Google AI Studio(ai.studio/spend)에서 한도를 올리거나, 다음 달까지 기다리거나, 설정 → AI에서 다른 AI를 골라 주세요.';
  if (/API key not valid|API_KEY_INVALID/i.test(msg) || type === 'authentication_error' || statusCode === 401) {
    return `${provider === 'gemini' ? 'Gemini' : 'Claude'} API 키가 올바르지 않습니다. 설정 → AI에서 키를 다시 붙여 넣어 주세요.`;
  }
  if (type === 'not_found_error' || statusCode === 404) return `${provider === 'gemini' ? 'Gemini' : 'Claude'}에서 이 작업이나 모델을 찾을 수 없습니다. ${msg}`.trim();
  if (/quota|RESOURCE_EXHAUSTED|rate_limit/i.test(msg + type) || statusCode === 429) return '사용 한도에 걸렸습니다. 잠시 뒤 다시 시도해 주세요.';
  return `${provider === 'gemini' ? 'Gemini' : 'Claude'} 오류: ${msg || `HTTP ${statusCode || '?'}`}`;
}

// 만들기 응답 → 원격 작업 이름
function parseCreate(provider, json) {
  if (!json || json.error) return null;
  if (provider === 'gemini') return json.name || (json.metadata && json.metadata.name) || null;
  return json.id || null;
}

function statusUrl(provider, remote) {
  return provider === 'gemini' ? `${GEMINI_HOST}/${remote}` : `${CLAUDE_HOST}/messages/batches/${remote}`;
}
function cancelUrl(provider, remote) {
  return provider === 'gemini' ? `${GEMINI_HOST}/${remote}:cancel` : `${CLAUDE_HOST}/messages/batches/${remote}/cancel`;
}

// 상태 응답 → { state: 'running'|'done'|'failed', message, resultsUrl, inline }
// Gemini는 응답 모양이 문서마다 조금씩 달라 알려진 자리를 모두 살핀다.
function parseStatus(provider, json) {
  if (!json) return { state: 'running' };
  if (provider === 'gemini') {
    const meta = json.metadata || {};
    const state = String(meta.state || json.state || (json.response && json.response.state) || '');
    const inline = (json.response && ((json.response.inlinedResponses && json.response.inlinedResponses.inlinedResponses)
      || (json.response.output && json.response.output.inlinedResponses && json.response.output.inlinedResponses.inlinedResponses)))
      || (json.dest && json.dest.inlinedResponses)
      || (meta.output && meta.output.inlinedResponses && meta.output.inlinedResponses.inlinedResponses)
      || null;
    if (/FAILED|CANCELLED|EXPIRED/.test(state) || (json.done && json.error)) {
      return { state: 'failed', message: /EXPIRED/.test(state) ? '48시간 안에 끝나지 않아 공급자가 작업을 취소했습니다.' : /CANCELLED/.test(state) ? '작업이 취소되었습니다.' : String((json.error && json.error.message) || '작업이 실패했습니다.') };
    }
    if (/SUCCEEDED/.test(state) || (json.done && inline)) return { state: 'done', inline: inline || [] };
    return { state: 'running' };
  }
  const st = json.processing_status;
  const c = json.request_counts || {};
  if (st === 'ended') return { state: 'done', resultsUrl: json.results_url, counts: c };
  return { state: 'running', counts: c };
}

// 결과 → [{ cid, text, error }]
function parseResults(provider, data, items) {
  if (provider === 'gemini') {
    const list = Array.isArray(data) ? data : [];
    return list.map((r, i) => {
      const cid = (r && r.metadata && r.metadata.key) || (items[i] && items[i].cid);
      const out = (r && r.response) || null;
      const err = (r && r.error) || null;
      if (err || !out) return { cid, error: String((err && err.message) || '응답이 비어 있습니다.') };
      const text = ((out.candidates && out.candidates[0] && out.candidates[0].content && out.candidates[0].content.parts) || [])
        .filter(p => !p.thought).map(p => p.text || '').join('');
      const blocked = out.promptFeedback && out.promptFeedback.blockReason;
      return text ? { cid, text } : { cid, error: blocked ? `안전 필터 차단: ${blocked}` : '응답이 비어 있습니다.' };
    });
  }
  return String(data || '').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    let row; try { row = JSON.parse(line); } catch { return null; }
    const res = row.result || {};
    if (res.type !== 'succeeded') {
      const why = res.type === 'expired' ? '시간 안에 끝나지 않았습니다.' : res.type === 'canceled' ? '취소되었습니다.' : String((res.error && (res.error.error && res.error.error.message || res.error.message)) || '실패했습니다.');
      return { cid: row.custom_id, error: why };
    }
    const text = ((res.message && res.message.content) || []).filter(c => c.type === 'text').map(c => c.text || '').join('');
    return text ? { cid: row.custom_id, text } : { cid: row.custom_id, error: emptyAnswerReason(res.message) };
  }).filter(Boolean);
}

module.exports = { PROVIDERS, buildCreate, headers, errorMessage, parseCreate, statusUrl, cancelUrl, parseStatus, parseResults };
