const { requireAppAuth, sendJson } = require('./_auth');
const { readJsonBody, getLineToken, requestLineApi, lineErrorMessage } = require('./_line');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POSTで送信してください。' });
  try {
    requireAppAuth(req);
    const token = getLineToken(req, { requireHeader: true });
    const body = await readJsonBody(req);
    const requestId = String(body.requestId || '').trim();
    if (!requestId || requestId.length > 200) {
      return sendJson(res, 400, { ok: false, error: 'LINEの処理受付IDを確認してください。' });
    }
    const result = await requestLineApi('/v2/bot/richmenu/progress/batch?requestId=' + encodeURIComponent(requestId), 'GET', token);
    if (!result.ok) {
      return sendJson(res, result.status, { ok: false, error: lineErrorMessage(result.data?.message, result.status) });
    }
    const phase = result.data?.phase;
    if (!['ongoing', 'succeeded', 'failed'].includes(phase)) {
      return sendJson(res, 502, { ok: false, error: 'LINEから個別リンクの処理状況を読み取れませんでした。' });
    }
    return sendJson(res, 200, { ok: true, phase });
  } catch (error) {
    return sendJson(res, error.statusCode || 500, { ok: false, error: error.message });
  }
};
