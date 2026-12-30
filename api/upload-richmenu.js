const { requireAppAuth, sendJson } = require('./_auth');
const { readJsonBody, getLineToken, assertLineApi, requestLineApi, lineErrorMessage } = require('./_line');
const { startRichMenuBatch } = require('./_richmenu-batch');
const MAX_IMAGE_BYTES = 1024 * 1024;

async function uploadRichMenuImage(richMenuId, imageBuffer, contentType, token) {
  let response;
  try {
    response = await fetch(`https://api-data.line.me/v2/bot/richmenu/${encodeURIComponent(richMenuId)}/content`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': contentType,
      },
      body: imageBuffer,
    });
  } catch (error) {
    const translated = new Error(lineErrorMessage(error && error.message, 502, 'LINEへ画像を送信できませんでした。'));
    translated.statusCode = 502;
    throw translated;
  }
  let text = '';
  try { text = await response.text(); }
  catch (_) {
    const translated = new Error('LINEから画像送信結果を読み取れませんでした。もう一度お試しください。');
    translated.statusCode = 502;
    throw translated;
  }
  if (!response.ok) {
    let data;
    try { data = JSON.parse(text); } catch (_) { data = { message: text }; }
    const translated = new Error(lineErrorMessage(data.message || text, response.status, 'LINEへの画像送信に失敗しました。'));
    translated.statusCode = response.status;
    throw translated;
  }
}

function parseImageDataUrl(dataUrl) {
  const match = String(dataUrl || '').match(/^data:(image\/(?:png|jpeg|jpg));base64,(.+)$/);
  if (!match) throw new Error('画像データの形式が不正です。JPEGまたはPNGを使用してください。');
  const contentType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error(`画像サイズが1MBを超えています。現在: ${(buffer.length / 1024 / 1024).toFixed(2)}MB`);
  }
  return { buffer, contentType };
}

function validateRichMenu(richMenu, alias = '') {
  if (!richMenu || typeof richMenu !== 'object') throw new Error('リッチメニューJSONがありません。');
  const name = String(richMenu.name || '').trim();
  const chatBarText = String(richMenu.chatBarText || '').trim();
  if (!name) throw new Error('メニュー名がありません。');
  if ([...name].length > 300) throw new Error('メニュー名は300文字以内にしてください。');
  if (!chatBarText) throw new Error('チャットバーテキストがありません。');
  if ([...chatBarText].length > 14) throw new Error('チャットバーテキストは14文字以内にしてください。');
  if (!richMenu.size || !richMenu.size.width || !richMenu.size.height) throw new Error('サイズ指定が不正です。');
  const width = Number(richMenu.size.width);
  const height = Number(richMenu.size.height);
  if (width !== 2500 || ![843, 1686].includes(height)) throw new Error('画像・キャンバス仕様は2500×843または2500×1686を使用してください。');
  if (!Array.isArray(richMenu.areas) || richMenu.areas.length === 0) throw new Error('タップエリアがありません。');
  if (richMenu.areas.length > 20) throw new Error('タップエリアは20個以内にしてください。');
  if (alias && !/^[a-z0-9_-]{1,32}$/i.test(String(alias))) throw new Error('エイリアスIDは32文字以内の半角英数字・_・-で入力してください。');
  richMenu.areas.forEach((area, index) => {
    const bounds = area && area.bounds ? area.bounds : {};
    const x = Number(bounds.x), y = Number(bounds.y), w = Number(bounds.width), h = Number(bounds.height);
    if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > width || y + h > height) {
      throw new Error(`エリア${index + 1}の範囲がキャンバス外です。`);
    }
    const action = area && area.action ? area.action : {};
    const type = String(action.type || '').trim();
    if (!['uri', 'message', 'postback', 'richmenuswitch'].includes(type)) throw new Error(`エリア${index + 1}のアクション種類が正しくありません。`);
    if (type === 'uri' && !String(action.uri || '').trim()) throw new Error(`エリア${index + 1}のURLを入力してください。`);
    if (type === 'message' && !String(action.text || '').trim()) throw new Error(`エリア${index + 1}のメッセージを入力してください。`);
    if (type === 'postback' && !String(action.data || '').trim()) throw new Error(`エリア${index + 1}のPostbackデータを入力してください。`);
    if (type === 'richmenuswitch') {
      const target = String(action.richMenuAliasId || '').trim();
      if (!/^[a-z0-9_-]{1,32}$/i.test(target)) throw new Error(`エリア${index + 1}の切替先エイリアスIDを確認してください。`);
    }
  });
}

async function readLineMenu(path, token) {
  const result = await requestLineApi(path, 'GET', token);
  if (result.status === 404) return null;
  if (!result.ok || !result.data?.richMenuId) {
    const error = new Error(lineErrorMessage(result.data?.message, result.status >= 400 ? result.status : 502));
    error.statusCode = result.status >= 400 ? result.status : 502;
    throw error;
  }
  return result.data.richMenuId;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'POSTで送信してください。' });
  }

  let token;
  let createdRichMenuId = '';
  let activationStarted = false;
  try {
    requireAppAuth(req);
    token = getLineToken(req, { requireHeader: true });
    const body = await readJsonBody(req, 6 * 1024 * 1024);
    const { richMenu, imageDataUrl, alias = '', oldRichMenuId = '' } = body;

    validateRichMenu(richMenu, alias);
    const image = parseImageDataUrl(imageDataUrl);
    const aliasPath = '/v2/bot/richmenu/alias';
    const aliasEntry = alias ? aliasPath + '/' + encodeURIComponent(alias) : '';
    const defaultPath = '/v2/bot/user/all/richmenu';
    const [aliasTarget, defaultId] = await Promise.all([
      aliasEntry ? readLineMenu(aliasEntry, token) : null,
      readLineMenu(defaultPath, token),
    ]);
    const rememberedIds = Array.isArray(body.previousRichMenuIds) ? body.previousRichMenuIds.slice(0, 20) : [];
    const candidates = new Set([oldRichMenuId, ...rememberedIds].filter(id => typeof id === 'string' && id));
    candidates.delete(aliasTarget);
    const existingIds = await Promise.all(Array.from(candidates, id =>
      readLineMenu('/v2/bot/richmenu/' + encodeURIComponent(id), token)));
    const previousIds = new Set([aliasTarget, ...existingIds].filter(Boolean));
    const setAsDefault = body.setAsDefault === true || previousIds.has(defaultId);
    const created = await assertLineApi('/v2/bot/richmenu', 'POST', token, richMenu);
    createdRichMenuId = created?.richMenuId;
    if (!createdRichMenuId) throw new Error('LINEから新しいリッチメニューIDを取得できませんでした。');
    await uploadRichMenuImage(createdRichMenuId, image.buffer, image.contentType, token);

    activationStarted = true;
    if (aliasEntry) {
      if (aliasTarget) {
        await assertLineApi(aliasEntry, 'POST', token, { richMenuId: createdRichMenuId });
      } else {
        await assertLineApi(aliasPath, 'POST', token, { richMenuAliasId: alias, richMenuId: createdRichMenuId });
      }
    }
    if (setAsDefault) {
      await assertLineApi(defaultPath + '/' + encodeURIComponent(createdRichMenuId), 'POST', token);
    }
    let requestId = '';
    let warning = '';
    if (previousIds.size) {
      try {
        requestId = await startRichMenuBatch(token, Array.from(previousIds, from => ({
          type: 'link', from, to: createdRichMenuId,
        })));
      } catch (error) {
        warning = 'メニューを更新しましたが、個別リンクの差し替えを開始できませんでした。' + error.message;
      }
    }
    return sendJson(res, 200, {
      ok: true, richMenuId: createdRichMenuId, alias: alias || null, isDefault: setAsDefault,
      replaced: previousIds.size > 0, previousRichMenuIds: [...previousIds], requestId, warning,
    });
  } catch (error) {
    if (createdRichMenuId && !activationStarted) {
      try { await assertLineApi('/v2/bot/richmenu/' + encodeURIComponent(createdRichMenuId), 'DELETE', token); }
      catch (_) {}
    }
    const message = activationStarted
      ? '新しいメニューを登録しましたが、切替先または全員表示の更新を確認できませんでした。' + error.message
      : error.message || 'アップロードに失敗しました。';
    return sendJson(res, error.statusCode || 500, { ok: false, error: message });
  }
};
