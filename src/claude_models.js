// Claude 모델 이름과 요청 설정을 한곳에서 정한다. 화면의 모델 목록은 settings.js와 index.html에 있다.
'use strict';

const CLAUDE_MODELS = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' };
const DEFAULT_CLAUDE_MODEL = CLAUDE_MODELS.haiku;

// 요즘 Claude는 답하기 전에 '생각'을 하고, 그 분량도 max_tokens에 들어간다. 답이 잘리지 않게 여유를 더한다.
const THINKING_ROOM = 8000;

// 예전에 저장해 둔 구모델 이름을 같은 계열의 최신 모델로 바꾼다. Claude가 아닌 이름은 그대로 둔다.
function upgradeClaudeModel(model) {
  const name = String(model || '');
  if (!name.startsWith('claude-')) return name;
  const family = Object.keys(CLAUDE_MODELS).find((key) => name.includes(key));
  return family ? CLAUDE_MODELS[family] : name;
}

function claudeParams(model, maxTokens) {
  return {
    model: upgradeClaudeModel(model) || DEFAULT_CLAUDE_MODEL,
    max_tokens: maxTokens + THINKING_ROOM,
    output_config: { effort: 'medium' },
  };
}

// 답 글자가 없을 때 선생님께 보여 줄 이유
function emptyAnswerReason(message) {
  const reason = message && message.stop_reason;
  if (reason === 'refusal') return 'Claude가 안전 기준 때문에 답하지 않았습니다. 내용을 바꿔 다시 시도해 주세요.';
  if (reason === 'max_tokens') return '답이 너무 길어져 끝맺지 못했습니다. 내용을 줄여 다시 시도해 주세요.';
  return '응답이 비어 있습니다.';
}

// 저장된 설정(지금 모델, AI별로 기억해 둔 모델)의 구모델 이름을 최신으로 바꿔 둔다.
function upgradeSavedClaudeModels(db) {
  const current = String(db.getSetting('ai_model', '') || '');
  const next = upgradeClaudeModel(current);
  if (next !== current) db.setSetting('ai_model', next);
  let slots;
  try { slots = JSON.parse(db.getSetting('ai_models', '{}')) || {}; } catch { return; }
  const slot = upgradeClaudeModel(slots.claude);
  if (slots.claude && slot !== slots.claude) db.setSetting('ai_models', JSON.stringify({ ...slots, claude: slot }));
}

module.exports = { CLAUDE_MODELS, DEFAULT_CLAUDE_MODEL, upgradeClaudeModel, claudeParams, emptyAnswerReason, upgradeSavedClaudeModels };
