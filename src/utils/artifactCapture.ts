
export const CAPTURE_REQUEST = 'mm:capture';
export const CAPTURE_REPLY = 'mm:captured';
/** html-to-image отдаёт dev-сервер из node_modules (vite.config.ts), CDN не нужен. */
export const CAPTURE_LIB_SRC = '/vendor/html-to-image.js';
/** Сколько iframe ждёт, пока артефакт нарисует #root (сломанный артефакт отвечает ошибкой за это время). */
export const CAPTURE_RENDER_WAIT_MS = 8000;
/** Сколько родитель ждёт ответа. iframe вне видимой области запрос не исполняет, пока его не покажут. */
export const CAPTURE_TIMEOUT_MS = 15000;

const PNG_PREFIX = 'data:image/png;base64,';

/**
 * Классический скрипт для <script> в srcDoc. Берёт html-to-image из `window.htmlToImage`.
 * skipFonts: кросс-ориджинный tokens.css читать нельзя — без флага консоль iframe заполняют ошибки,
 * а веб-шрифтов токены не грузят (Inter, system-ui), так что снимок и экран совпадают.
 * Снимается видимая область (то, что видит ревьюер), а не вся прокрутка.
 */
export const CAPTURE_LISTENER_JS = `(function () {
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (e.source !== window.parent || !d || d.type !== '${CAPTURE_REQUEST}' || typeof d.id !== 'string') return;
    function reply(extra) {
      var m = { type: '${CAPTURE_REPLY}', id: d.id };
      for (var k in extra) m[k] = extra[k];
      window.parent.postMessage(m, '*');
    }
    (async function () {
      try {
        if (!window.htmlToImage) throw new Error('html-to-image is not loaded');
        var root = document.getElementById('root');
        var waited = 0;
        while (!(root && root.childElementCount) && waited < ${CAPTURE_RENDER_WAIT_MS}) {
          await new Promise(function (r) { setTimeout(r, 100); });
          waited += 100;
          root = document.getElementById('root');
        }
        if (!(root && root.childElementCount)) throw new Error('artifact did not render (empty #root)');
        var el = document.documentElement;
        var url = await window.htmlToImage.toPng(el, { width: el.clientWidth, height: el.clientHeight, pixelRatio: 1, skipFonts: true });
        reply({ dataUrl: url });
      } catch (err) {
        reply({ error: String((err && err.message) || err) });
      }
    })();
  });
})();`;

/** Корреляционный id запроса: не секрет (артефакт сам видит запрос), нужен только чтобы не путать ответы. */
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Просит iframe снять себя и возвращает PNG data-URL. Любой сбой — отказ с понятным текстом. */
export function requestCapture(iframe: HTMLIFrameElement | null, timeoutMs: number = CAPTURE_TIMEOUT_MS): Promise<string> {
  const target = iframe?.contentWindow;
  if (!target) return Promise.reject(new Error('artifact iframe is not available'));

  return new Promise<string>((resolve, reject) => {
    const id = newId();
    const finish = (fn: () => void) => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      fn();
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== target) return; // только наш iframe
      const d = e.data;
      if (!d || d.type !== CAPTURE_REPLY || d.id !== id) return;
      if (typeof d.error === 'string') return finish(() => reject(new Error(d.error)));
      if (typeof d.dataUrl !== 'string' || !d.dataUrl.startsWith(PNG_PREFIX)) {
        return finish(() => reject(new Error('iframe did not return a PNG image')));
      }
      finish(() => resolve(d.dataUrl));
    };
    const timer = setTimeout(
      () => finish(() => reject(new Error('capture timed out — is the node in view? Pan it into view and retry'))),
      timeoutMs,
    );
    window.addEventListener('message', onMessage);
    // У sandbox-iframe без allow-same-origin origin = null: targetOrigin может быть только '*' ('null' — невалидный URL).
    // В сообщении нет данных (тип и корреляционный id); ответ принимается лишь от этого окна — см. `e.source !== target`.
    target.postMessage({ type: CAPTURE_REQUEST, id }, '*'); // nosemgrep
  });
}
