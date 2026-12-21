# Emoji API

> **English** | [简体中文](https://github.com/Motues/PublicAPI/blob/main/doc/emoji/README.zh-CN.md)

OwO-format emoji data endpoint, compatible with custom emoji pack configuration in comment systems such as [Twikoo](https://github.com/imaegoo/twikoo), [Artalk](https://github.com/ArtalkJS/Artalk), and [Waline](https://github.com/walinejs/waline) (reference: [owo.imaegoo.com/owo.json](https://owo.imaegoo.com/owo.json)).

## Endpoints

| Endpoint | Description |
| --- | --- |
| `/emoji/owo.json` | Return all emoji groups |
| `/emoji` | Same as above (alias) |
| `/emoji/owo.json?group=Bilibili` | Return only the specified group |

Example requests: [/emoji/owo.json](/emoji/owo.json), [/emoji/owo.json?group=Emoji](/emoji/owo.json?group=Emoji)

Built-in groups: `颜文字`, `Emoji`, `Bilibili`, `QQ`, `小黑盒`, `小红书`.

## Response Format

The top-level keys are group names. `type` is the emoji type, and `container` is the list of emojis in that group:

```json
{
  "颜文字": {
    "type": "emoticon",
    "container": [
      { "icon": "OωO", "text": "Author: DIYgod" },
      { "icon": "(☆ω☆)", "text": "星星眼" }
    ]
  },
  "Emoji": {
    "type": "emoji",
    "container": [
      { "icon": "😀", "text": "开心" }
    ]
  },
  "Bilibili": {
    "type": "image",
    "container": [
      { "icon": "<img src=\"https://api.example.com/static/emoji/bilibili/6ea59c827c414b4a2955fe79e0f6fd3dcd515e24.png\">", "text": "doge" }
    ]
  }
}
```

### type

- `emoticon`: kaomoji; `icon` is plain text
- `emoji`: emoji characters; `icon` is the character itself
- `image`: image emoji; `icon` is an `<img src="...">` tag whose `src` is the full image URL served by this service

> For text types (`emoticon` / `emoji`), `icon` only neutralizes `<` that could form HTML tags (such as `<img>` or `<script>`); quotes, `&`, `>`, and other characters commonly used in kaomoji are preserved as-is, while `text` is fully HTML-escaped. Consumers can insert them as HTML. Image type only expands same-site `src` values to absolute URLs and does not rewrite them as text.

### group

- Optional. Matches the group name exactly (URL-encode it, e.g. `?group=%E9%A2%9C%E6%96%87%E5%AD%97`)
- If the group does not exist, returns `404` and includes all group names in the response.

## Upgrading and Customization

Emoji data is first generated into `data/config/emoji.json`; from then on, that file is authoritative:

- When a new version includes new built-in groups (for example, `小红书` added in 0.2.1), missing groups are merged into the configuration file automatically when the data is read. The log prints `Merged new emoji groups from built-in data: ...`, so no manual merge is needed.
- Only groups missing from the configuration file are added. Existing groups are never overwritten, and emoji entries you have edited or removed are left untouched.
- To hide a group completely: keep the group and set `container` to an empty array (`[]`). Empty groups are not treated as missing and will not be restored. To bring it back, remove that entry or restore its contents.
- To rebuild from scratch: delete `data/config/emoji.json`. After a restart, it is regenerated from the built-in defaults (this overwrites manual edits made in the admin panel).

Made with ❤️ by [Motues](https://www.motues.top)

If you run into any issues, feel free to [email me](mailto:me@motues.top).
