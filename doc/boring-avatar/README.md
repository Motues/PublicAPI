# Boring Avatars API

> **English** | [简体中文](https://github.com/Motues/PublicAPI/blob/main/doc/boring-avatar/README.zh-CN.md)

Avatar generation API built on [boring-avatars](https://github.com/boringdesigners/boring-avatars), with integrated Gravatar mirror support (Cravatar and Weavatar).

## Parameters

`/avatar?name=[name]&variant=[variant]&size=[size]&colors=[colors]&square=[square]&mode=[mode]`

### name

- **Required**: the seed string used to generate the avatar, up to 256 characters.
- When using `mode=gravatar`, `mode=weavatar`, or `mode=cravatar`, pass the **MD5 / SHA256 hash of the user's email address** so it matches the Gravatar avatar. Mirrors are used for faster access in mainland China.

### mode

- **Optional**: sets the avatar retrieval mode.
- Values:
  - `generate` (default): render an SVG avatar directly from `name`.
  - `gravatar`, `weavatar`, `cravatar`: hybrid mode. The service first checks whether a custom avatar exists for the user on Gravatar. If it does, it returns the avatar from a mirror, trying Weavatar and then Cravatar. If the user has no custom avatar (the default placeholder is returned), it falls back to a locally generated SVG avatar.

<!-- > `cravatar` mode does not support `SHA256`. If the email is hashed with `SHA256`, choose `gravatar` or `weavatar` to retrieve the Gravatar avatar correctly. -->

### variant

- **Optional**: sets the avatar art style.
- Values: `marble` (default), `beam`, `pixel`, `sunset`, `ring`, `bauhaus`

### size

- **Optional**: sets the avatar size.
- Default: `200`; values outside the `16`–`1024` range are clamped to the nearest bound.

### colors

- **Optional**: custom palette for locally generated avatars.
- Format: multiple hexadecimal color codes separated by commas (the `#` prefix is not required), up to 10; invalid colors are ignored.

---

## Examples

### 1. Hybrid mode (Weavatar / Cravatar)

If an avatar is registered for the email with the upstream mirror, it returns that avatar; otherwise it returns a generated `beam`-style avatar.

- Example request: [/avatar?name=bcd70f6fc01024be21b4df73081d38ee&mode=weavatar&variant=beam](/avatar?name=bcd70f6fc01024be21b4df73081d38ee&mode=weavatar&variant=beam)

### 2. Basic generation mode (Direct Generate)

Generate a pixel-style avatar directly from the name without checking Cravatar.

- Example request: [/avatar?name=Gemini&variant=pixel](/avatar?name=Gemini&variant=pixel)

### 3. Custom colors and shape (Size & Square)

- Example request: [/avatar?name=Motues&size=120&square=true&colors=264653,2a9d8f,e9c46a](/avatar?name=Motues&size=120&square=true&colors=264653,2a9d8f,e9c46a)

Made with ❤️ by [Motues](https://www.motues.top)

If you run into any issues, feel free to [email me](mailto:me@motues.top).
