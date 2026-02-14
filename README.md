# Fairypeony Outfit Studio

Static site (no build step). Files are served directly (`index.html`, `app.js`, `products.js`, `styles.css`).

## Deploy To Cloudflare Pages

### Option A: Direct Upload
- Upload this folder as-is (make sure `index.html` is at the top level of what you upload).

### Option B: Git Integration
- Framework preset: `None`
- Build command: *(leave empty)*
- Build output directory: `.`

## Notes
- `_headers` sets basic security headers and conservative browser caching.
- `_redirects` includes a redirect from `/index.html` to `/`.

