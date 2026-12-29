/**
 * The page the server sends when the app itself could not run. It must not depend on anything in the
 * app, so the words (`pageBroken` and the ones around it in `i18n.tsx`) are written out here in both
 * languages. The language saved in the browser decides which is shown; without one it is English.
 */
export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>This page didn't load</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      * { box-sizing: border-box; }
      body { font: 15px/1.5 system-ui, -apple-system, sans-serif; background: #fafafa; color: #111; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1.5rem; }
      .card { max-width: 28rem; width: 100%; text-align: center; padding: 2rem; }
      h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
      p { color: #4b5563; margin: 0 0 1.5rem; }
      .actions { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; }
      a, button { padding: 0.5rem 1rem; border-radius: 0.375rem; font: inherit; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      .primary { background: #111; color: #fff; }
      .secondary { background: #fff; color: #111; border-color: #d1d5db; }
      html:not(.zh) .card[lang="zh-CN"], html.zh .card[lang="en"] { display: none; }
    </style>
    <script>
      try {
        if (localStorage.getItem("mochi-lang") === "zh") {
          document.documentElement.className = "zh";
          document.documentElement.lang = "zh-CN";
          document.title = "页面无法加载";
        }
      } catch (e) {}
    </script>
  </head>
  <body>
    <div class="card" lang="en">
      <h1>This page didn't load</h1>
      <p>Something went wrong on our side. Try again, or go back home.</p>
      <div class="actions">
        <button class="primary" onclick="location.reload()">Try again</button>
        <a class="secondary" href="/">Go home</a>
      </div>
    </div>
    <div class="card" lang="zh-CN">
      <h1>页面无法加载</h1>
      <p>我们这边出了点问题。请重试，或返回首页。</p>
      <div class="actions">
        <button class="primary" onclick="location.reload()">重试</button>
        <a class="secondary" href="/">返回首页</a>
      </div>
    </div>
  </body>
</html>`;
}
