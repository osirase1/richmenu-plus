const { requireAppAuth, sendJson } = require('./_auth');
const { readJsonBody, getLineToken, requestLineApi, lineErrorMessage } = require('./_line');

const { startRichMenuBatch } = require('./_richmenu-batch');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'POSTで送信してください。' });
  }

  try {
    requireAppAuth(req);
    const body = await readJsonBody(req);
    const token = getLineToken(req, { requireHeader: body.includeUserLinks === true });
    const result = await requestLineApi('/v2/bot/user/all/richmenu', 'DELETE', token);
    if (!result.ok && result.status !== 404) {
      return sendJson(res, result.status, { ok: false, error: lineErrorMessage(result.data?.message, result.status) });
    }
    if (body.includeUserLinks !== true) return sendJson(res, 200, { ok: true, cleared: result.ok });
    try {
      const requestId = await startRichMenuBatch(token, [{ type: 'unlinkAll' }]);
      return sendJson(res, 200, { ok: true, cleared: result.ok, requestId });
    } catch (error) {
      return sendJson(res, error.statusCode || 500, {
        ok: false, error: 'Messaging APIの全員表示は解除しましたが、個別リンクの一括解除を開始できませんでした。' + error.message,
      });
    }
  } catch (error) {
    return sendJson(res, error.statusCode || 500, { ok: false, error: error.message || 'デフォルト解除に失敗しました。' });
  }
};
