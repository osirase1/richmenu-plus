const { requestLineApi, lineErrorMessage } = require('./_line');

async function startRichMenuBatch(token, operations) {
  const result = await requestLineApi('/v2/bot/richmenu/batch', 'POST', token, { operations });
  if (result.status !== 202 || !result.requestId) {
    const error = new Error(lineErrorMessage(result.data?.message, result.status >= 400 ? result.status : 502,
      'LINEから個別リンクの受付結果を確認できませんでした。'));
    error.statusCode = result.status >= 400 ? result.status : 502;
    throw error;
  }
  return result.requestId;
}

module.exports = { startRichMenuBatch };
