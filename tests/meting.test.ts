import assert from 'node:assert/strict';
import test from 'node:test';
import Meting from '../src/thirdparty/meting/meting.ts';

interface MockResponse {
  status?: number;
  body: string;
}

const songItem = (overrides: Record<string, any> = {}) => ({
  mid: '001hs89m3C5p3g',
  name: '小半',
  singer: [{ name: '陈粒' }],
  album: { mid: '004fAhFe0fdHYF', title: '小梦大半' },
  ...overrides
});

const successBody = (items: any[]) => JSON.stringify({
  req_0: { code: 0, data: { body: { item_song: items } } }
});

const blockedBody = JSON.stringify({
  code: 0,
  req_0: { code: 2001, data: { body: { item_song: [] } } }
});

/** 替换真实网络请求，记录实际发往上游的 URL 并返回预设响应 */
function mockTencent(responses: MockResponse[]) {
  const meting = new Meting('tencent');
  meting.format(true);
  const calls: string[] = [];
  meting._curl = async (url: string) => {
    calls.push(url);
    const response = responses.shift();
    assert.ok(response, `unexpected extra request: ${url}`);
    meting.info = { statusCode: response.status ?? 200, headers: {} };
    meting.raw = response.body;
    meting.error = null;
    meting.status = '';
    return meting;
  };
  return { meting, calls };
}

test('腾讯搜索使用可用的 mobile 接口并正确分页格式化', async () => {
  const { meting, calls } = mockTencent([{ body: successBody([songItem()]) }]);

  const raw = await meting.search('陈粒', { limit: 2, page: 2 });
  assert.equal(calls.length, 1);

  const requestUrl = new URL(calls[0]);
  assert.equal(requestUrl.hostname, 'u6.y.qq.com');
  assert.equal(requestUrl.pathname, '/cgi-bin/musicu.fcg');
  assert.equal(requestUrl.searchParams.get('platform'), 'yqq.json');

  const payload = JSON.parse(requestUrl.searchParams.get('data') || '{}');
  assert.equal(payload.req_0.method, 'DoSearchForQQMusicMobile');
  assert.deepEqual(payload.req_0.param, {
    query: '陈粒',
    page_num: 2,
    num_per_page: 2,
    search_type: 0
  });

  assert.deepEqual(JSON.parse(raw), [{
    id: '001hs89m3C5p3g',
    name: '小半',
    artist: ['陈粒'],
    album: '小梦大半',
    pic_id: '004fAhFe0fdHYF',
    url_id: '001hs89m3C5p3g',
    lyric_id: '001hs89m3C5p3g',
    source: 'tencent'
  }]);
});

test('腾讯搜索遇 2001 风控时切换到备用网关', async () => {
  const { meting, calls } = mockTencent([
    { body: blockedBody },
    { body: successBody([songItem()]) }
  ]);

  const raw = await meting.search('陈粒', { limit: 1 });
  assert.equal(calls.length, 2);
  assert.equal(new URL(calls[0]).hostname, 'u6.y.qq.com');
  assert.equal(new URL(calls[1]).hostname, 'u.y.qq.com');
  // 旧 c.y.qq.com 搜索接口已失效，不应再作为回退发出请求
  assert.equal(calls.some(url => url.includes('c.y.qq.com')), false);
  assert.equal(JSON.parse(raw).length, 1);
});

test('腾讯搜索两个网关都受限时返回空列表且不再请求旧接口', async () => {
  const { meting, calls } = mockTencent([
    { body: blockedBody },
    { body: blockedBody }
  ]);

  const raw = await meting.search('陈粒');
  assert.equal(calls.length, 2);
  assert.equal(calls.some(url => url.includes('c.y.qq.com')), false);
  assert.deepEqual(JSON.parse(raw), []);
});

test('腾讯搜索格式化清理高亮标签与 HTML 实体', async () => {
  const { meting } = mockTencent([{
    body: successBody([songItem({
      name: '<em>晴天</em>',
      singer: [{ name: '<em>周杰伦</em>' }],
      album: { mid: '000MkMni19ClKG', title: '<em>周杰伦</em> &amp; Friends' }
    })])
  }]);

  const songs = JSON.parse(await meting.search('周杰伦 晴天'));
  assert.equal(songs[0].name, '晴天');
  assert.deepEqual(songs[0].artist, ['周杰伦']);
  assert.equal(songs[0].album, '周杰伦 & Friends');
});
