function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') return resolve(req.body);
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(new Error('送信データが大きすぎます。'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (_) { reject(new Error('JSONの読み込みに失敗しました。')); }
    });
    req.on('error', () => reject(new Error('送信データの受信中にエラーが発生しました。もう一度お試しください。')));
  });
}

function getLineToken(req, { requireHeader = false } = {}) {
  const fromHeader = String(req.headers['x-line-token'] || '').trim();
  if (requireHeader && !fromHeader) {
    const error = new Error('画面でLINEのチャネルアクセストークンを入力してください。');
    error.statusCode = 401;
    throw error;
  }
  const token = fromHeader || process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) {
    throw new Error('チャネルアクセストークンがありません。画面のLINEタブに入力するか、Vercelの環境変数 LINE_CHANNEL_ACCESS_TOKEN に設定してください。');
  }
  return token;
}

function lineErrorMessage(message, status, fallback = 'LINEとの通信に失敗しました。') {
  const raw = String(message || '').trim();
  const lower = raw.toLowerCase();

  if (lower.includes('failed to fetch') || lower.includes('fetch failed') || lower.includes('network') || lower.includes('econnrefused') || lower.includes('econnreset') || lower.includes('enotfound')) {
    return 'LINEのサーバーへ接続できませんでした。しばらく待ってから、もう一度お試しください。';
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('aborted')) {
    return 'LINEとの通信がタイムアウトしました。しばらく待ってから、もう一度お試しください。';
  }
  if (status === 400) return 'LINEへ送信した内容に誤りがあります。メニュー名・エリア設定・アクション内容を確認してください。';
  if (status === 401 || lower.includes('unauthorized') || lower.includes('authentication failed') || lower.includes('invalid access token')) {
    return 'チャネルアクセストークンが正しくありません。LINE Developersで確認して貼り直してください。';
  }
  if (status === 403) return 'LINEチャネルでこの操作を実行する権限がありません。チャネルとアクセストークンの組み合わせを確認してください。';
  if (status === 404) return 'LINE上に対象のリッチメニューまたはユーザー情報が見つかりませんでした。';
  if (status === 409) return 'LINE上の設定と競合しました。最新の状態を確認して、もう一度お試しください。';
  if (status === 413) return 'LINEへ送信する画像データが大きすぎます。画像サイズを小さくしてください。';
  if (status === 429 || lower.includes('too many requests') || lower.includes('rate limit')) {
    return 'LINE APIの利用回数が上限に達しています。時間を置いてから、もう一度お試しください。';
  }
  if (status >= 500) return 'LINE側のサーバーでエラーが発生しました。しばらく待ってから、もう一度お試しください。';
  if (/[ぁ-んァ-ヶ一-龠々ー]/.test(raw)) return raw;
  return fallback;
}

async function requestLineApi(path, method, token, body) {
  const headers = { Authorization: `Bearer ${token}` };
  const options = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(`https://api.line.me${path}`, options);
  } catch (error) {
    const translated = new Error(lineErrorMessage(error && error.message, 502));
    translated.statusCode = 502;
    throw translated;
  }
  let text = '';
  try { text = await response.text(); }
  catch (_) {
    const translated = new Error('LINEからの応答を読み取れませんでした。もう一度お試しください。');
    translated.statusCode = 502;
    throw translated;
  }
  let data;
  try { data = text ? JSON.parse(text) : {}; }
  catch (_) { data = { message: text }; }
  return { ok: response.ok, status: response.status, data, text, requestId: response.headers.get('x-line-request-id') };
}

async function assertLineApi(path, method, token, body) {
  const result = await requestLineApi(path, method, token, body);
  if (!result.ok) {
    const message = result.data && result.data.message ? result.data.message : result.text;
    const translated = new Error(lineErrorMessage(message, result.status));
    translated.statusCode = result.status;
    throw translated;
  }
  return result.data;
}

function normalizeLineError(result, fallback) {
  if (result.status === 404) return null;
  const message = result.data && result.data.message ? result.data.message : result.text;
  return lineErrorMessage(message, result.status, fallback);
}

module.exports = {
  readJsonBody,
  getLineToken,
  requestLineApi,
  assertLineApi,
  normalizeLineError,
  lineErrorMessage,
};
