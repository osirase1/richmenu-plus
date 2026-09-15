function getAppMode() {
  return 'owner';
}

function ensureJapaneseApiError(value, statusCode) {
  const raw = String(value || '').trim();
  const lower = raw.toLowerCase();
  if (lower.includes('failed to fetch') || lower.includes('fetch failed') || lower.includes('network') || lower.includes('econnrefused') || lower.includes('econnreset') || lower.includes('enotfound')) {
    return '外部サーバーへ接続できませんでした。しばらく待ってから、もう一度お試しください。';
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('aborted')) {
    return '通信がタイムアウトしました。しばらく待ってから、もう一度お試しください。';
  }
  if (/[ぁ-んァ-ヶ一-龠々ー]/.test(raw)) return raw;
  if (statusCode === 401) return '認証に失敗しました。チャネルアクセストークンを確認してください。';
  if (statusCode === 403) return 'この操作を実行する権限がありません。LINEチャネルの設定を確認してください。';
  if (statusCode === 404) return '要求されたAPIまたは対象データが見つかりませんでした。';
  if (statusCode === 413) return '送信データが大きすぎます。画像サイズを小さくしてください。';
  if (statusCode === 429) return 'APIの利用回数が上限に達しています。時間を置いてから、もう一度お試しください。';
  if (statusCode >= 500) return 'サーバー処理に失敗しました。しばらく待ってから、もう一度お試しください。';
  return '処理に失敗しました。入力内容を確認して、もう一度お試しください。';
}

function sendJson(res, statusCode, payload) {
  const body = payload && typeof payload === 'object' ? { ...payload } : payload;
  if (body && body.ok === false && body.error) {
    body.error = ensureJapaneseApiError(body.error, statusCode);
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function requireAppAuth() {
  return { ok: true, mode: 'owner' };
}

module.exports = {
  getAppMode,
  sendJson,
  requireAppAuth,
  ensureJapaneseApiError,
};
