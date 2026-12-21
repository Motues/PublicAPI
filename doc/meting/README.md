# Meting API

> **English** | [简体中文](https://github.com/Motues/PublicAPI/blob/main/doc/meting/README.zh-CN.md)

API built on [Meting](https://github.com/metowolf/meting), supporting NetEase Cloud Music, QQ Music, and other music platforms.

## Parameters

`/music?server=[server]&type=[type]&id=[id]`

### server

- Optional values: `netease`, `tencent`, `kugou`, `baidu`, `kuwo`
- Defaults to `netease` when omitted.

### id

- Required. Unless stated otherwise, this is the ID of the song.
- For search requests, pass the search keyword. The maximum length is 512 characters, and it must not contain control characters.

### type

- Optional values: `details`, `name`, `artist`, `url`, `cover`, `lyric`, `playlist`, `search`
- Defaults to `details` when omitted.

#### details

Get detailed song information. Example request: [/music?server=netease&type=details&id=30431366](/music?server=netease&type=details&id=30431366)

Response:

```json
{
    "id": 30431366,
    "name": "奇妙能力歌",
    "artist": [ "陈粒" ],
    "album": "如也",
    "pic_id": "7721870161993398",
    "url_id": 30431366,
    "lyric_id": 30431366,
    "source": "netease"
}
```

#### name

Get the song title. Example request: [/music?server=netease&type=name&id=30431366](/music?server=netease&type=name&id=30431366)

Response:

```json
{
  "name": "奇妙能力歌"
}
```

#### artist

Get the song artist(s). Example request: [/music?server=netease&type=artist&id=30431366](/music?server=netease&type=artist&id=30431366)

Response:

```json
{
  "artist": [ "陈粒" ]
}
```

#### url

Get the song URL. Example request: [/music?server=netease&type=url&id=30431366&br=320](/music?server=netease&type=url&id=30431366&br=320)

Use the `br` parameter to set the audio quality. Defaults to `320`.

```json
{
  "url": "http://m702.music.126.net/20260409171442/160cf630622a01f45f7924cf5a81f8b5/jd-musicrep-ts/c91d/1811/14bc/8ed7356baf5f6ca3be9717c28af7b5bc.mp3?vuutv=iczAwnRuckC+Ka/1FzoDMrKAqIya+xRsI1uqLoABbwH3KhEMQP0FGLHK1ZDMW0DiJcvmNltU9O+qr2QflLy0c+qCNR+/02mODvUwKRRkq1RBYm1st6Mg9awWZtyOA7BlpDNsEa5o41FlcUBohi6/+g==",
  "size": 481115,
  "br": 128.012
}
```

> This API currently has VIP access and defaults to `br=320`. If it stops working, please contact the administrator to configure the cookie.

#### cover

Get the song cover. Example request: [/music?server=netease&type=cover&id=30431366&size=300](/music?server=netease&type=cover&id=30431366&size=300)

> **Note**: `id` is the song ID, not the image ID.

Response:

```json
{
    "url": "https://p3.music.126.net/VuJFMbXzpAProbJPoXLv7g==/7721870161993398.jpg?param=300y300"
}
```

#### lyric

Get the lyrics. Example request: [/music?server=netease&type=lyric&id=30431366](/music?server=netease&type=lyric&id=30431366)

Response:

```json
{
  "lyric": "[00:00.000] 作词 : 陈粒\n[00:01.000] 作曲 : 陈粒\n[00:10.312]编曲：燕池\n[00:20.312]我看过沙漠下暴雨\n[00:24.862]看过大海亲吻鲨鱼\n[00:29.113]看过黄昏追逐黎明\n[00:32.263]没看过你\n[00:37.664]我知道美丽会老去\n[00:41.765]生命之外还有生命\n[00:46.266]我知道风里有诗句\n[00:49.617]不知道你\n[00:55.169]我听过荒芜变成热闹\n[00:59.519]听过尘埃掩埋城堡\n[01:03.869]听过天空拒绝飞鸟\n[01:07.170]没听过你\n[01:12.621]我明白眼前都是气泡\n[01:16.721]安静的才是苦口良药\n[01:21.272]明白什么才让我骄傲\n[01:24.472]不明白你\n[01:30.273]我拒绝更好更圆的月亮\n[01:34.573]拒绝未知的疯狂\n[01:38.923]拒绝声色的张扬\n[01:42.240]不拒绝你\n[01:47.574]我变成荒凉的景象\n[01:51.976]变成无所谓的模样\n[01:55.777]变成透明的高墙\n[01:59.528]没能变成你\n[02:07.428]\n[02:39.996]我听过空境的回音\n[02:44.496]雨水浇绿孤山岭\n[02:48.746]听过被诅咒的秘密\n[02:52.490]没听过你\n[02:57.299]我抓住散落的欲望\n[03:01.649]缱绻的馥郁让我紧张\n[03:05.949]我抓住时间的假象\n[03:09.200]没抓住你\n[03:14.650]我包容六月清泉结冰\n[03:19.187]包容不老的生命\n[03:23.489]包容世界的迟疑\n[03:26.789]没包容你\n[03:32.139]我忘了置身濒绝孤岛\n[03:36.640]忘了眼泪不过失效药\n[03:40.990]忘了百年无声口号\n[03:44.490]没能忘记你\n[03:49.791]我想要更好更圆的月亮\n[03:53.742]想要未知的疯狂\n[03:58.592]想要声色的张扬\n[04:02.142]我想要你\n",
  "tlyric": ""
}
```

#### playlist

Get a playlist. Example request: [/music?server=netease&type=playlist&id=2305978163](/music?server=netease&type=playlist&id=2305978163)

> **Note**: `id` is the playlist ID.

Response:

```json
[
  {
    "id": 1442191755,
    "name": "ɪsᴏʟᴀᴛɪᴏɴ",
    "artist": [
      "Stevieboi"
    ],
    "album": "ɪsᴏʟᴀᴛɪᴏɴ",
    "pic_id": "109951164924535851",
    "url_id": 1442191755,
    "lyric_id": 1442191755,
    "source": "netease"
  },
  ...
]
```

#### search

Search for songs. Example request: [/music?server=netease&type=search&id=陈粒&limit=5](/music?server=netease&type=search&id=陈粒&limit=5)

Use the `limit` parameter to set the number of search results. Defaults to `5`.

> **Note**: `id` is the search query.

Response:

```json
[
    {
    "id": 30431366,
    "name": "奇妙能力歌",
    "artist": [ "陈粒" ],
    "album": "如也",
    "pic_id": "7721870161993398",
    "url_id": 30431366,
    "lyric_id": 30431366,
    "source": "netease"
    },
    { }, ...
]
```

Made with ❤️ by [Motues](https://www.motues.top)

If you run into any issues, feel free to [email me](mailto:me@motues.top).
